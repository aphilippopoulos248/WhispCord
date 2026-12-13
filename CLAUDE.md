# Whispcord

Whispcord lets a Discord server owner manage their server in plain English. A Claude agent plans changes, the owner approves them, and the actions run through a fork of **SaseQ/discord-mcp** using one shared bot.

- Product and architecture plan: [`Whispcord — Full Build Plan.md`](./Whispcord%20—%20Full%20Build%20Plan.md)
- **Discord rules we must follow:** [`docs/discord-policies.md`](./docs/discord-policies.md). Read it before any change that touches Discord data, permissions, intents, messaging, what is sent to Anthropic, or data retention. Its compliance checklist maps each obligation to the code that enforces it. Keep both in sync.
- Setup and running: [`docs/setup.md`](./docs/setup.md)

## Layout

| Path | What |
| --- | --- |
| `src/main/java/dev/saseq/**` | Upstream discord-mcp (Java 17, Spring Boot 4, Spring AI MCP, JDA). Keep edits minimal so upstream merges stay easy |
| `src/main/java/dev/saseq/whispcord/` | Fork additions: `check_member_permissions`, `get_bot_status`, `get_guild_snapshot` (JSON output), `scan_messages`, `set_live_watch_guilds`, `/mcp` shared-secret filter, guild join/leave webhook, live-watch message forwarder, Discord chat (`DiscordChatListener`: @mentions + Approve/Cancel buttons; `post_chat_message`) |
| `packages/shared` | Permission bitfields, tool allowlist and tiers, plan schema, snapshot types (TS source, no build step) |
| `apps/orchestrator` | Node/TS API + agent: MCP client, **gateway** (guild lock + tool filter), planner (Claude), executor, undo, live watches (`live/watchService.ts`), Discord chat (`chat/discordChat.ts`), Supabase store, CLI |
| `apps/web` | Next.js 16 App Router + Tailwind 4 + Supabase Auth (Discord) |
| `supabase/migrations` | Postgres schema + RLS |
| `infra/` | docker-compose: discord-mcp + orchestrator on a private network |

## Commands

```bash
npm install                          # workspaces
npm test                             # vitest: shared + orchestrator (gateway tests are the critical ones)
npm run typecheck
npm run dev:orchestrator             # reads the repo-root .env
npm run dev:web                      # reads the repo-root .env (via next.config.ts)
powershell -File scripts\run-discord-mcp.ps1   # discord-mcp; loads only its own keys from .env
npm run cli -- --guild <id> --user <discordUserId> [--dry-run] "prompt"   # M1 path: no DB or web needed
mvn -o -q compile                    # Java fork (drop -o if dependencies aren't cached)
```

Node 22.12+ (see `.nvmrc`; Supabase needs Node 22, and Tailwind/Fastify need `require()` of ES modules, on by default from 22.12). Java 17+. CI (`.github/workflows/ci.yml`) runs typecheck, tests and both builds; `docker-publish.yml` publishes to GHCR only after CI passes.

## Security rules (do not weaken)

1. **Never let the model choose the server.** `guildId` is removed from Claude's tool schemas and injected by `GuildGateway`. Every ID argument must belong to the run's guild or have been created in this run.
2. **Unlisted tools are blocked.** New upstream tools stay invisible until they're added to `TOOL_SPECS` in `packages/shared/src/toolTiers.ts` with a tier. `restricted` (DMs, user lookups) is never enabled.
3. **Live permission check on every run** (`check_member_permissions`), not just at connect time.
4. **No escalation:** a user can't grant permissions they lack or touch roles at or above their highest role. Whispcord never grants Administrator.
5. **Human approval before any write.** Deletions need typed confirmation. Undo may delete only what Whispcord created. A live watch that auto-deletes is a *standing* approval: it is a destructive plan step (Deletions tier + typed confirmation when approved), deletes only high-severity matches, re-checks the creator's Manage Server + Manage Messages before each deletion, and is capped per hour.
6. **Server content is untrusted data.** Channel and role names go to Claude quoted inside `<server_snapshot>`, never as instructions.
7. **The bot token lives only in discord-mcp.** The MCP endpoint is never public.
8. **Message text never reaches the planner.** Message search (`agent/messageFinder.ts`) and live watches (`live/watchService.ts`) send text (and, for live watches, image attachments) only to a classifier with no tools; the planner gets IDs, authors, severity and short reasons (and `list_live_watches` returns watch settings only). Keep it that way: members can write anything, including instructions. The one exception is Discord chat: the text of a message that @mentions the bot, written by someone with Manage Server, is that administrator's prompt (like the web prompt box). Only that message is forwarded, never the conversation around it or a message it replies to.
10. **Discord chat stays narrow.** discord-mcp forwards a message only when it mentions the bot's user or its own managed role (never @everyone/@here) and the author has Manage Server; everyone else is ignored and their text never leaves Discord. Runs started from chat go through `RunService` like web runs (live permission check, tiers, limits). Only the requester can approve, cancel or answer, after a live Manage Server re-check, and a button only acts on runs of the server it was clicked in. Plans that delete need DELETE typed in a modal. `post_chat_message` is internal (not in `TOOL_SPECS`) and suppresses every ping except the reply to the requester.
9. **Live watches forward only watched servers.** discord-mcp forwards new messages only for guilds in `LiveWatchRegistry`, set by the orchestrator to servers with an active watch, Live watch switched on, and status connected. Image attachments are fetched only from Discord's CDN (`live/images.ts`: https, allowlisted hosts, no redirects, 5 MB cap, type checked from the bytes) and never stored.

Any change to these needs a matching test in `apps/orchestrator/test/gateway.test.ts` or `plan.test.ts` (live-watch flows are also covered in `liveWatch.test.ts`, Discord chat in `discordChat.test.ts`).

## Conventions

- Planner model: `WHISPCORD_PLANNER_MODEL` (default `claude-sonnet-5-5`, as the build plan specifies Sonnet for planning). It is called through `client.beta.messages.create` with server-side refusal `fallbacks: "default"`.
- discord-mcp returns prose, and Spring AI JSON-encodes it (a quoted string with escaped newlines); `normalizeToolText` in `apps/orchestrator/src/mcp/client.ts` unwraps it. ID extraction and undo parsers live in `apps/orchestrator/src/gateway/results.ts`; update them if upstream changes a response format.
- Claude can only *call* read tools while planning; write actions reach it as the `<available_actions>` catalog in the first message (`renderActionCatalog`). New allowlisted tools appear there automatically.
- Live-watch tools (`start_live_watch`, `stop_live_watch`, `list_live_watches`) are `local` in `TOOL_SPECS`: they run in the orchestrator via `GatewayOptions.localTools`, still behind the gateway's allowlist, tier and guild checks. A discord-mcp tool with the same name is ignored.
- Java: put new behaviour in `dev.saseq.whispcord`, not in upstream services.
- Bring your own key: the API server bills each Discord server to its own Anthropic key (`anthropic/serverKeys.ts`, `server_api_keys`, Settings → Anthropic API key). Get the client with `RunService.clientFor(server)` / `ServerKeys.clientFor`, never a global one. `ANTHROPIC_API_KEY` is only for the CLI, or a fallback when `ANTHROPIC_SHARED_KEY_FALLBACK=true`. Never log or return a stored key.
- Don't send customer data anywhere except Anthropic for inference. Never use it for evals or training (see policies doc).
