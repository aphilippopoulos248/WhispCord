import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import type { Server, Store } from "../store/types.js";

/**
 * Bring-your-own-key: each server can store its own Anthropic API key, so planning, message
 * search and live watches on that server are billed to its owner's Anthropic account.
 *
 * Keys are encrypted with AES-256-GCM before they reach the database (the key comes from
 * WHISPCORD_KEY_ENCRYPTION_SECRET, which only the orchestrator has). The plaintext is never
 * returned by the API, logged, or sent anywhere except to Anthropic as the API key.
 */

const VERSION = "v1";

function deriveKey(secret: string): Buffer {
  return createHash("sha256").update(`whispcord-api-key:${secret}`).digest();
}

export function encryptApiKey(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveKey(secret), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decryptApiKey(blob: string, secret: string): string {
  const [version, iv, tag, data] = blob.split(".");
  if (version !== VERSION || !iv || !tag || !data) throw new Error("Unrecognized API key format");
  const decipher = createDecipheriv("aes-256-gcm", deriveKey(secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

/** Last four characters, shown in Settings so owners can tell which key is in use. */
export const keyHint = (key: string) => key.slice(-4);

/** Loose shape check; the real test is the validation call to Anthropic. */
export function looksLikeAnthropicKey(key: string): boolean {
  return /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key);
}

/** Checks a key with a free API call (listing models). Returns an error message, or null if it works. */
export type KeyValidator = (apiKey: string) => Promise<string | null>;

export const validateWithAnthropic: KeyValidator = async (apiKey) => {
  try {
    await new Anthropic({ apiKey, maxRetries: 0, timeout: 15_000 }).models.list({ limit: 1 });
    return null;
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) return "Anthropic rejected that API key.";
    if (err instanceof Anthropic.PermissionDeniedError) return "That API key doesn't have permission to use the API.";
    if (err instanceof Anthropic.APIError) return `Anthropic couldn't check that key: ${err.message}`;
    return "Couldn't reach Anthropic to check that key. Try again.";
  }
};

export interface ServerKeyStatus {
  /** This server has its own key. */
  configured: boolean;
  hint: string | null;
  updatedAt: string | null;
  /** No key of its own, but the instance's shared key will be used. */
  usingSharedKey: boolean;
}

export class ServerKeys {
  private clients = new Map<string, { blob: string; client: Anthropic }>();

  constructor(
    private readonly store: Store,
    private readonly secret: string,
    /** The instance's own key, used only when ANTHROPIC_SHARED_KEY_FALLBACK=true. */
    private readonly shared: Anthropic | null = null,
  ) {
    if (!secret) throw new Error("WHISPCORD_KEY_ENCRYPTION_SECRET is required to store per-server API keys.");
  }

  /** The client to bill for this server: its own key, else the shared fallback, else null. */
  async clientFor(server: Pick<Server, "id">): Promise<Anthropic | null> {
    const row = await this.store.getServerApiKey(server.id);
    if (!row) {
      this.clients.delete(server.id);
      return this.shared;
    }
    const cached = this.clients.get(server.id);
    if (cached && cached.blob === row.ciphertext) return cached.client;
    const client = new Anthropic({ apiKey: decryptApiKey(row.ciphertext, this.secret) });
    this.clients.set(server.id, { blob: row.ciphertext, client });
    return client;
  }

  async status(server: Pick<Server, "id">): Promise<ServerKeyStatus> {
    const row = await this.store.getServerApiKey(server.id);
    return {
      configured: Boolean(row),
      hint: row?.hint ?? null,
      updatedAt: row?.updatedAt ?? null,
      usingSharedKey: !row && this.shared !== null,
    };
  }

  async set(server: Pick<Server, "id">, apiKey: string, profileId: string): Promise<void> {
    await this.store.setServerApiKey(server.id, { ciphertext: encryptApiKey(apiKey, this.secret), hint: keyHint(apiKey), setBy: profileId });
    this.clients.delete(server.id);
  }

  async remove(server: Pick<Server, "id">): Promise<void> {
    await this.store.setServerApiKey(server.id, null);
    this.clients.delete(server.id);
  }
}

/** Turns Anthropic billing/auth errors into something a server owner can act on. */
export function explainAnthropicError(err: unknown): string | null {
  if (err instanceof Anthropic.AuthenticationError) {
    return "This server's Anthropic API key was rejected. The server owner can update it in Settings.";
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return "This server's Anthropic API key isn't allowed to use this model. The server owner can check it in the Anthropic Console.";
  }
  if (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.apiMessage ?? err.message)) {
    return "This server's Anthropic account is out of credit. The server owner can add credit in the Anthropic Console.";
  }
  return null;
}
