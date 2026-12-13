"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export interface ApiKeyStatus {
  configured: boolean;
  hint: string | null;
  updatedAt: string | null;
  usingSharedKey: boolean;
}

/**
 * The server's own Anthropic API key. Write-only: the orchestrator encrypts it and only ever
 * returns whether one is set and its last four characters.
 */
export function ApiKeyPanel({ guildId, isOwner }: { guildId: string; isOwner: boolean }) {
  const [status, setStatus] = useState<ApiKeyStatus | null>(null);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    api<ApiKeyStatus>(`/servers/${guildId}/api-key`).then(setStatus, (e: Error) => setError(e.message));
  }, [guildId]);

  async function save() {
    setBusy(true);
    setError(null);
    try {
      setStatus(await api<ApiKeyStatus>(`/servers/${guildId}/api-key`, { body: { apiKey: value } }));
      setValue("");
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      setStatus(await api<ApiKeyStatus>(`/servers/${guildId}/api-key`, { method: "DELETE" }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const showForm = isOwner && (editing || (status !== null && !status.configured));

  return (
    <section className="grid gap-2.5 rounded-[14px] border border-[#333949] bg-gradient-to-b from-[#1c2029] to-[#14171d] p-4" aria-labelledby="apikey-title">
      <div className="flex items-center justify-between gap-2">
        <h2 id="apikey-title" className="label-caps">Anthropic API key</h2>
        <span className={`led ${status?.configured || status?.usingSharedKey ? "led-ok" : status ? "led-warn" : ""}`} aria-hidden />
      </div>
      <p className="text-[13px] text-muted">
        Whispcord uses Claude with this server&apos;s own key, so planning, message search and live watches are billed to your Anthropic account.
      </p>

      {status?.configured && (
        <p className="font-mono text-xs text-ok">
          &gt; KEY SET: sk-ant-…{status.hint}
          {status.updatedAt && <span className="text-dim"> ({new Date(status.updatedAt).toLocaleDateString()})</span>}
        </p>
      )}
      {status && !status.configured && (
        <p className={`font-mono text-xs ${status.usingSharedKey ? "text-dim" : "text-warn"}`}>
          {status.usingSharedKey ? "> NO KEY: using this instance's shared key" : "> NO KEY: Whispcord can't plan or watch here until one is added"}
        </p>
      )}

      {showForm && (
        <form
          className="grid gap-2"
          onSubmit={(e) => { e.preventDefault(); if (value.trim()) void save(); }}
        >
          <input
            className="input"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="sk-ant-..."
            aria-label="Anthropic API key"
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <div className="flex gap-2">
            <button className="btn-primary" type="submit" disabled={busy || !value.trim()}>{busy ? "Checking…" : "Save key"}</button>
            {editing && <button className="btn-ghost" type="button" onClick={() => { setEditing(false); setValue(""); }}>Cancel</button>}
          </div>
          <p className="text-[11.5px] text-muted">
            Create one at console.anthropic.com. It&apos;s checked with Anthropic, stored encrypted, and never shown again.
          </p>
        </form>
      )}

      {isOwner && status?.configured && !editing && (
        <div className="flex gap-2">
          <button className="btn-ghost" disabled={busy} onClick={() => setEditing(true)}>Replace</button>
          <button className="btn-ghost" disabled={busy} onClick={remove}>Remove</button>
        </div>
      )}
      {!isOwner && <p className="text-[12px] text-muted">Only the person who connected this server can change its key.</p>}
      {error && <p className="text-[12.5px] text-danger" role="alert">{error}</p>}
    </section>
  );
}
