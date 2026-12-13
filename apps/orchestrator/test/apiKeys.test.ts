import Anthropic from "@anthropic-ai/sdk";
import { beforeEach, describe, expect, it } from "vitest";
import { ServerKeys, decryptApiKey, encryptApiKey, explainAnthropicError } from "../src/anthropic/serverKeys.js";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { WhispcordInternal } from "../src/mcp/client.js";
import { RunEvents } from "../src/runs/events.js";
import { HttpError, RunService } from "../src/runs/service.js";
import { MemoryStore } from "../src/store/memory.js";
import { FakeMcp, GUILD, MEMBER, USER } from "./fakes.js";

const ENC = "test-encryption-secret-0123456789abcdef";
const KEY = "sk-ant-api03-" + "A".repeat(40) + "wxyz";

describe("API key encryption", () => {
  it("round-trips, never stores the plaintext, and fails with the wrong secret", () => {
    const blob = encryptApiKey(KEY, ENC);
    expect(blob).not.toContain(KEY);
    expect(blob).not.toContain("sk-ant");
    expect(decryptApiKey(blob, ENC)).toBe(KEY);
    expect(encryptApiKey(KEY, ENC)).not.toBe(blob); // random IV
    expect(() => decryptApiKey(blob, "another-secret-another-secret-xx")).toThrow();
  });

  it("detects tampering", () => {
    const [v, iv, tag, data] = encryptApiKey(KEY, ENC).split(".");
    const flipped = Buffer.from(data!, "base64url");
    flipped[0] = flipped[0]! ^ 1;
    expect(() => decryptApiKey([v, iv, tag, flipped.toString("base64url")].join("."), ENC)).toThrow();
  });
});

describe("ServerKeys", () => {
  it("uses the server's own key, and the shared key only as an explicit fallback", async () => {
    const store = new MemoryStore();
    const server = { id: "s1" };
    const none = new ServerKeys(store, ENC, null);
    expect(await none.clientFor(server)).toBeNull();
    expect((await none.status(server)).usingSharedKey).toBe(false);

    const shared = new Anthropic({ apiKey: "sk-ant-shared" });
    const withFallback = new ServerKeys(store, ENC, shared);
    expect(await withFallback.clientFor(server)).toBe(shared);
    expect((await withFallback.status(server)).usingSharedKey).toBe(true);

    await withFallback.set(server, KEY, "p1");
    const own = await withFallback.clientFor(server);
    expect(own).not.toBe(shared);
    expect(own?.apiKey).toBe(KEY);
    expect(await withFallback.status(server)).toMatchObject({ configured: true, hint: "wxyz", usingSharedKey: false });
    expect(store.apiKeys.get("s1")?.ciphertext).not.toContain(KEY);

    await withFallback.remove(server);
    expect(await withFallback.clientFor(server)).toBe(shared);
  });

  it("explains billing and auth failures in terms an owner can act on", () => {
    const headers = new Headers();
    expect(explainAnthropicError(new Anthropic.AuthenticationError(401, { error: {} }, "invalid x-api-key", headers))).toMatch(/rejected/);
    expect(explainAnthropicError(new Anthropic.BadRequestError(400, { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low to access the Anthropic API." } }, undefined, headers))).toMatch(/out of credit/);
    expect(explainAnthropicError(new Error("boom"))).toBeNull();
  });
});

async function setup(validate: (k: string) => Promise<string | null> = async () => null) {
  const config = loadConfig({ WHISPCORD_MCP_SECRET: "test-secret-test-secret", WEB_ORIGIN: "http://localhost:3000", RECONCILE_INTERVAL_MINUTES: "0" } as NodeJS.ProcessEnv);
  const store = new MemoryStore();
  store.addProfile({ id: "p-owner", authUserId: "u-owner", discordUserId: USER, username: "owner", manageableGuilds: [{ id: GUILD, name: "Test", icon: null, owner: true }] });
  store.addProfile({ id: "p-member", authUserId: "u-member", discordUserId: MEMBER, username: "member", manageableGuilds: [] });
  const server = await store.upsertConnectedServer({ guildId: GUILD, name: "Test", icon: null, profileId: "p-owner", botRoleOk: true });
  store.members.add(`${server.id}:p-member`);
  const mcp = new FakeMcp();
  const internal = new WhispcordInternal(mcp);
  const events = new RunEvents();
  const keys = new ServerKeys(store, ENC, null);
  const runs = new RunService({ store, mcp, internal, anthropic: null, keys, events, config });
  const validated: string[] = [];
  const app = await buildApp({
    config, store, internal, events, runs, keys,
    validateKey: async (k) => { validated.push(k); return validate(k); },
    verifyToken: async (t) => (t.startsWith("tok-") ? t.slice(4) : null),
  });
  return { app, store, runs, server, validated };
}

const auth = (user: string) => ({ authorization: `Bearer tok-${user}` });
const URL_ = `/servers/${GUILD}/api-key`;

describe("API key routes", () => {
  let ctx: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    ctx = await setup();
  });

  it("lets the owner set a key after checking it, and never returns the key", async () => {
    expect((await ctx.app.inject({ method: "GET", url: URL_, headers: auth("u-owner") })).json()).toMatchObject({ configured: false });

    const res = await ctx.app.inject({ method: "POST", url: URL_, headers: auth("u-owner"), payload: { apiKey: `  ${KEY} ` } });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain(KEY);
    expect(res.json()).toMatchObject({ configured: true, hint: "wxyz" });
    expect(ctx.validated).toEqual([KEY]);

    const get = await ctx.app.inject({ method: "GET", url: URL_, headers: auth("u-member") });
    expect(get.body).not.toContain(KEY);
    expect(get.json()).toMatchObject({ configured: true, hint: "wxyz" });

    const del = await ctx.app.inject({ method: "DELETE", url: URL_, headers: auth("u-owner") });
    expect(del.json()).toMatchObject({ configured: false });
    expect(ctx.store.apiKeys.size).toBe(0);
  });

  it("only the owner can change it, and only for a server they belong to", async () => {
    expect((await ctx.app.inject({ method: "POST", url: URL_, headers: auth("u-member"), payload: { apiKey: KEY } })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "DELETE", url: URL_, headers: auth("u-member") })).statusCode).toBe(403);
    expect((await ctx.app.inject({ method: "POST", url: `/servers/100000000000000999/api-key`, headers: auth("u-owner"), payload: { apiKey: KEY } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: "GET", url: URL_ })).statusCode).toBe(401);
    expect(ctx.store.apiKeys.size).toBe(0);
  });

  it("rejects malformed keys without calling Anthropic, and keys Anthropic rejects", async () => {
    const bad = await ctx.app.inject({ method: "POST", url: URL_, headers: auth("u-owner"), payload: { apiKey: "hello" } });
    expect(bad.statusCode).toBe(400);
    expect(ctx.validated).toEqual([]);

    const rejecting = await setup(async () => "Anthropic rejected that API key.");
    const res = await rejecting.app.inject({ method: "POST", url: URL_, headers: auth("u-owner"), payload: { apiKey: KEY } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/rejected/);
    expect(rejecting.store.apiKeys.size).toBe(0);
  });
});

describe("runs need the server's own key", () => {
  it("refuses to start a run on a server without a key", async () => {
    const { runs, store, server } = await setup();
    const profile = (await store.getProfileByAuthUser("u-owner"))!;
    await expect(runs.startRun(server, profile, "make a channel")).rejects.toMatchObject({ status: 402 });
    await expect(runs.startRun(server, profile, "make a channel")).rejects.toBeInstanceOf(HttpError);
    expect(store.runs.size).toBe(0);
  });

  it("bills each server to its own key", async () => {
    const { runs, store, server } = await setup();
    const keys = new ServerKeys(store, ENC, null);
    await keys.set(server, KEY, "p-owner");
    const other = await store.upsertConnectedServer({ guildId: "100000000000000002", name: "Other", icon: null, profileId: "p-owner", botRoleOk: true });
    expect((await runs.clientFor(server))?.apiKey).toBe(KEY);
    expect(await runs.clientFor(other)).toBeNull();
  });
});
