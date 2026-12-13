import "./nodeVersion.js";
import Anthropic from "@anthropic-ai/sdk";
import { ServerKeys, validateWithAnthropic } from "./anthropic/serverKeys.js";
import { buildApp, supabaseTokenVerifier } from "./app.js";
import { DiscordChatService } from "./chat/discordChat.js";
import { loadConfig } from "./config.js";
import { Maintenance } from "./jobs.js";
import { LiveWatchService } from "./live/watchService.js";
import { McpDiscordClient, WhispcordInternal } from "./mcp/client.js";
import { RunEvents } from "./runs/events.js";
import { RunService } from "./runs/service.js";
import { SupabaseStore } from "./store/supabase.js";

const config = loadConfig();
if (!config.WHISPCORD_KEY_ENCRYPTION_SECRET || config.WHISPCORD_KEY_ENCRYPTION_SECRET.length < 32) {
  console.error("WHISPCORD_KEY_ENCRYPTION_SECRET must be set (32+ characters). It encrypts each server's Anthropic API key. Generate one with: openssl rand -base64 48");
  process.exit(1);
}
if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required for the API server. For a local test without a database, use `npm run cli`.");
  process.exit(1);
}

const store = new SupabaseStore(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY);
const mcp = new McpDiscordClient(config.DISCORD_MCP_URL, config.WHISPCORD_MCP_SECRET);
const internal = new WhispcordInternal(mcp);
const events = new RunEvents();
// Servers bring their own Anthropic key. Your ANTHROPIC_API_KEY is used only as an opt-in fallback.
const sharedAnthropic = config.ANTHROPIC_SHARED_KEY_FALLBACK && config.ANTHROPIC_API_KEY ? new Anthropic({ apiKey: config.ANTHROPIC_API_KEY }) : null;
const keys = new ServerKeys(store, config.WHISPCORD_KEY_ENCRYPTION_SECRET, sharedAnthropic);
const live = new LiveWatchService({ store, mcp, internal, anthropic: null, keys, config, log: { info: (m) => app.log.info(m), warn: (m) => app.log.warn(m) } });

const runs = new RunService({ store, mcp, internal, anthropic: null, keys, events, config, live, log: (m, e) => app.log.error({ err: e }, m) });
const chat = config.DISCORD_CHAT
  ? new DiscordChatService({ store, runs, events, internal, config, log: { warn: (m) => app.log.warn(m) } })
  : undefined;

const app = await buildApp({
  config,
  store,
  internal,
  events,
  live,
  runs,
  chat,
  keys,
  validateKey: validateWithAnthropic,
  verifyToken: supabaseTokenVerifier(store.db),
});

app.log.info(
  sharedAnthropic
    ? "Servers without their own Anthropic key use ANTHROPIC_API_KEY (ANTHROPIC_SHARED_KEY_FALLBACK=true)."
    : "Each server uses its own Anthropic API key (set in Settings). ANTHROPIC_API_KEY is not used by the API server.",
);

// Runs are executed in-process, so anything mid-flight when we last stopped can't resume.
const interrupted = await store.failInterruptedRuns("Whispcord restarted while this run was in progress. Check your server, then retry or undo.");
if (interrupted) app.log.warn(`Marked ${interrupted} interrupted run(s) as failed`);

// Fail loudly at boot if discord-mcp is unreachable or the fork's Whispcord tools are missing.
try {
  const tools = await mcp.listTools();
  const missing = ["check_member_permissions", "get_bot_status", "get_guild_snapshot"].filter((t) => !tools.some((d) => d.name === t));
  if (missing.length) app.log.warn(`discord-mcp is missing Whispcord tools: ${missing.join(", ")}. Is it running the Whispcord fork?`);
  else app.log.info(`Connected to discord-mcp (${tools.length} tools)`);
} catch (err) {
  app.log.warn(`discord-mcp not reachable at ${config.DISCORD_MCP_URL} yet: ${(err as Error).message}`);
}

const maintenance = new Maintenance(store, internal, config, {
  info: (m) => app.log.info(m),
  warn: (m) => app.log.warn(m),
});
maintenance.start();

// Tells discord-mcp which servers have live watches, then re-syncs every minute.
await live.start().catch((err: Error) => app.log.warn(`Live watch couldn't start yet: ${err.message}`));

await app.listen({ port: config.PORT, host: config.HOST });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    app.log.info(`${signal} received, shutting down`);
    maintenance.stop();
    live.stop();
    await app.close();
    process.exit(0);
  });
}
