-- Bring-your-own-key: each server can store its own Anthropic API key, so its runs, message
-- searches and live watches are billed to the server owner's Anthropic account.
--
-- The key is encrypted by the orchestrator (AES-256-GCM, WHISPCORD_KEY_ENCRYPTION_SECRET) before
-- it is stored. RLS is on with no policies and no grants: only the service role (the
-- orchestrator) can read or write this table, never the browser. Rows go with their server.

create table public.server_api_keys (
  server_id uuid primary key references public.servers (id) on delete cascade,
  ciphertext text not null,
  key_hint text not null check (char_length(key_hint) <= 8),
  set_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.server_api_keys enable row level security;
revoke all on public.server_api_keys from anon, authenticated;
