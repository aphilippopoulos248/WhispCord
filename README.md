<div align="center">
  <img src="assets/whispcord-icon.svg" width="120" alt="Whispcord" />
  <h1>Whispcord</h1>
  <p><strong>Manage your Discord server in plain English.</strong></p>
  <p>
    <a href="https://web-production-15aec057.up.railway.app/"><strong>Try it live →</strong></a>
  </p>
  <a href="./LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-blue.svg" /></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-Node%2022-3178c6.svg" />
  <img alt="Java" src="https://img.shields.io/badge/Java-17%20%C2%B7%20Spring%20Boot-e76f00.svg" />
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js-16-black.svg" />
  <img alt="Claude" src="https://img.shields.io/badge/AI-Claude-d97757.svg" />
</div>

---

Whispcord is a web app for Discord server owners. You describe what you want, for example *"set up a Gaming category with general, clips and LFG channels and a Squad voice channel"*. A Claude agent turns that into a step-by-step plan, you approve it, and the Whispcord bot carries it out. Every run is saved to history, and anything Whispcord created can be undone.

**Live app:** [web-production-15aec057.up.railway.app](https://web-production-15aec057.up.railway.app/)

## Contents

- [Features](#features)
- [Getting started](#getting-started)
- [Setting up your Anthropic API key](#setting-up-your-anthropic-api-key)
- [Talking to Whispcord in Discord](#talking-to-whispcord-in-discord)
- [How it works](#how-it-works)
- [Architecture](#architecture)
- [Safety model](#safety-model)
- [Tech stack](#tech-stack)
- [Running it yourself](#running-it-yourself)

## Features

- **Plain-English changes.** Create and edit categories, channels, roles, permission overrides, emojis, events, invites and webhooks.
- **Plan first, then run.** You see every action before anything changes. You can switch off steps you don't want. Nothing is written to your server until you approve, and deletions need a typed confirmation.
- **Live progress.** Each step ticks off as it runs. If a step fails, Whispcord can plan a fix that finishes the original request from the server's current state.
- **History and undo.** Each run is logged, and Whispcord can undo the things it created.
- **Chat from Discord.** @mention the bot in any channel and approve its plan with a button, without opening the web app.
- **Message search (opt-in).** Find messages that break your rules (spam, slurs, scams) and review them before acting.
- **Live watch (opt-in).** Watch chosen channels as new messages and images arrive. It flags problems and can delete high-severity ones automatically, within an hourly limit.
- **Permission tiers.** You choose what Whispcord may do on your server. Building (with approval) is always on. Deletions, Moderation, Messaging, Message search and Live watch are separate switches.
- **Bring your own key.** Each server runs on its owner's own Anthropic API key, so you only pay for what your server uses.

## Getting started

1. **Open [Whispcord](https://web-production-15aec057.up.railway.app/)** and click **Continue with Discord** to sign in.
2. **Pick your server** in the Server room. You need the **Manage Server** permission on it.
3. **Add the bot.** Click **Connect** next to the server. Discord opens with your server and the right permissions already selected. Approve it, and the server shows as **Online**. If it shows **Role too low**, drag the Whispcord role near the top of your role list (Server Settings → Roles) so it can manage the roles below it.
4. **Add your Anthropic API key.** Open the server's **Settings** tab and paste your key. See [the next section](#setting-up-your-anthropic-api-key) for how to get one.
5. **Type a request** in the Workspace tab, then click **Plan it**. For example:
   - *"Help me build a Discord server for my community with rules, announcements, and typical channels for community building. Add some voice channels too."*
   - *"Create a Moderator role that can manage messages in #general and #clips."*
   - *"Make an Events category with an announcements channel only admins can post in."*
   - *"Rename #off-topic to #lounge and move it to the top."*
6. **Review the plan.** Whispcord lists every action it will take. Switch off any step you don't want, then click **Run**. If Whispcord needs more detail, it asks a question first.
7. **Watch it run.** Steps tick off live, and the server structure panel updates when it's done.
8. **Undo if needed.** Open the run in **History** and click **Undo** to remove what it created.

To use message search or live watch, switch on those tiers in the server's **Settings** first. They send message text to Anthropic for classification, so they stay off until you turn them on.

## Setting up your Anthropic API key

Whispcord uses Claude to plan your changes. Each Discord server uses its own Anthropic API key, and all of that server's runs, message searches and live watches are billed to that key.

1. Go to **[console.anthropic.com](https://console.anthropic.com/)** and sign in, or create an account.
2. Open **Settings → Billing** and add credits. The API is pay-as-you-go and separate from a Claude.ai subscription. A typical server-building run costs a few cents.
3. Open **API keys** and click **Create key**. Give it a name you'll recognize, like `whispcord`.
4. **Copy the key** (it starts with `sk-ant-`). The Console shows it only once.
5. In Whispcord, select your server, open the **Settings** tab, paste the key into **Anthropic API key** and click **Save key**.

Whispcord checks the key with Anthropic before saving it. It's stored encrypted (AES-256-GCM) and is never shown again. Settings shows only its last few characters. To change it, click **Replace**. To stop using it, click **Remove**, or delete the key in the Anthropic Console.

> **Tip:** Set a monthly spend limit in the Anthropic Console (Settings → Limits) if you want a hard cap on what your server can spend.

## Talking to Whispcord in Discord

Once your server is connected, anyone with **Manage Server** who has signed in to Whispcord once can mention the bot in a channel:

> @Whispcord add a #clips channel under Media and let only @Mods post in it

Whispcord replies with its plan and **Approve** / **Cancel** buttons. Nothing changes until the person who asked presses Approve. Plans that delete things ask them to type `DELETE` first. If Whispcord needs more detail, it asks a question, and the requester answers by replying to that message.

Only direct mentions from members with Manage Server count. `@everyone`, `@here` and messages from everyone else are ignored, and their text never leaves Discord. Runs started from Discord also appear in the web app's History.

### What Whispcord won't do

- Act on any server other than the one you're working in.
- Give anyone permissions you don't have yourself, touch roles at or above your highest role, or grant Administrator.
- Change anything without your approval.
- Send DMs or look up users outside your server.
- Treat message text, channel names or role names as instructions.

## How it works

```mermaid
sequenceDiagram
    actor Owner as Server owner
    participant Web as Web app (Next.js)
    participant Orch as Orchestrator (Node/TS)
    participant Claude as Claude (planner)
    participant GW as Gateway
    participant MCP as discord-mcp (Java)
    participant Discord

    Owner->>Web: "Build my community server..."
    Web->>Orch: Start run (server, prompt)
    Orch->>MCP: check_member_permissions (live)
    Orch->>MCP: get_guild_snapshot
    Orch->>Claude: Prompt + quoted server snapshot + action catalog
    Claude-->>GW: Read-only tool calls (filtered)
    Claude-->>Orch: Plan (JSON, validated)
    Orch-->>Web: Plan preview (streamed)
    Owner->>Web: Approve (type DELETE for deletions)
    loop Each approved step
        Orch->>GW: Tool call
        GW->>GW: Server lock, allowlist, tier, ID and escalation checks
        GW->>MCP: Call tool (shared secret, private network)
        MCP->>Discord: REST / gateway (JDA)
        Orch-->>Web: Step result (live)
    end
    Orch->>Orch: Save run + undo actions (Supabase)
```

1. **Permission check.** Every run starts with a live check that you still have Manage Server, not one cached from when you connected.
2. **Snapshot.** The orchestrator reads the server's channels, roles and the bot's position as JSON.
3. **Planning.** Claude (Sonnet) gets your request, the snapshot quoted as untrusted data, and a catalog of the write actions your server's tiers allow. While planning it can only call read tools. It returns a structured plan, which is validated against a schema.
4. **Approval.** You see the plan and choose which steps to run.
5. **Execution.** Each step goes through the gateway, then to discord-mcp, which calls Discord. Steps can refer to things created by earlier steps (a channel inside a new category, for example).
6. **Undo.** For every object Whispcord creates, it records the action that reverses it. Undo can remove only what Whispcord created.

## Architecture

```
┌──────────────┐   HTTPS    ┌───────────────────────────────┐  private network  ┌──────────────────┐
│   Browser    │ ─────────► │  Orchestrator (Node / TS)     │ ────────────────► │ discord-mcp      │ ──► Discord API
│  Next.js 16  │ ◄── SSE ── │  • Planner (Claude Sonnet)    │  MCP + shared     │ (Java, Spring AI │
└──────────────┘            │  • Classifier (Claude Haiku)  │  secret           │  MCP, JDA)       │
       │                    │  • Gateway  • Executor • Undo │ ◄──────────────── │ holds bot token  │
       │ Supabase Auth      │  • Live watch • Discord chat  │  events webhook   └──────────────────┘
       ▼                    └───────────────┬───────────────┘
┌──────────────┐                            │
│   Supabase   │ ◄──────────────────────────┘  servers, runs, history, encrypted API keys (RLS)
└──────────────┘
```

| Component | Path | What it does |
| --- | --- | --- |
| **Web app** | `apps/web` | Next.js 16 (App Router), Tailwind 4 and Supabase Auth with Discord sign-in. Server room, workspace, plan preview, live run log, history, settings. |
| **Orchestrator** | `apps/orchestrator` | Fastify API and agent. Planner (`agent/planner.ts`), plan validation, executor and undo (`agent/executor.ts`, `agent/inverses.ts`), gateway (`gateway/`), message search, live watches (`live/`), Discord chat (`chat/`), per-server API keys (`anthropic/serverKeys.ts`), Supabase store, and a CLI. |
| **discord-mcp** | `src/main/java` | A fork of [SaseQ/discord-mcp](https://github.com/SaseQ/discord-mcp), an MCP server for Discord. The only component that holds the bot token. Whispcord additions live in `dev.saseq.whispcord`: a guild snapshot as JSON, live permission checks, message scanning, the live-watch forwarder, Discord chat (mentions and buttons) and a shared-secret filter on `/mcp`. It is never exposed publicly. |
| **Shared** | `packages/shared` | Discord permission bitfields, the tool allowlist and tiers, the plan schema and snapshot types. Used by the web app and the orchestrator. |
| **Database** | `supabase/migrations` | Postgres schema with row-level security: servers, runs, steps, undo actions, live watches and encrypted API keys. |
| **Deploy** | `railway/`, `infra/` | Railway config-as-code for the three services, and a Docker Compose alternative. |

### Two models, two jobs

- **Planner (Claude Sonnet)** turns your request into a plan. It has tools, so it **never sees message text**, which members can fill with anything, including instructions.
- **Classifier (Claude Haiku)** reads messages (and images, for live watch) for message search and live watch. It has **no tools**. It returns only IDs, severity and short reasons, and that's all the planner ever gets.

## Safety model

Letting an AI agent loose on a Discord server needs guardrails. These are enforced in code, not in the prompt:

- **Server lock.** Claude never chooses which server to act on. `guildId` is removed from every tool schema and injected by the gateway, and every ID in a tool call must belong to the run's server or have been created in this run.
- **Allowlist.** Only tools listed in `packages/shared/src/toolTiers.ts`, with a tier, are visible. New upstream tools stay blocked until they're reviewed. DMs and user lookups are never enabled.
- **No escalation.** You can't grant a permission you don't have or touch roles at or above your own highest role, and Whispcord never grants Administrator.
- **Human approval.** Nothing writes without approval. Deletions need typed confirmation.
- **Untrusted data stays data.** Channel and role names reach Claude quoted inside a `<server_snapshot>` block, never as instructions.
- **Limits.** Caps per run (tool calls, creations, deletions) and per hour (runs per server and per user, live-watch auto-deletes).
- **Secrets stay put.** The bot token lives only in discord-mcp, behind a shared secret on a private network. API keys are encrypted at rest and never logged or returned.

The 130 unit tests (`npm test`) cover these rules, most of all `apps/orchestrator/test/gateway.test.ts`. See [`docs/discord-policies.md`](./docs/discord-policies.md) for each Discord policy obligation and the code that enforces it.

## Tech stack

| Layer | Tools |
| --- | --- |
| AI | Claude Sonnet (planning), Claude Haiku (classification), Anthropic TypeScript SDK, Model Context Protocol (MCP) |
| Frontend | Next.js 16, React, Tailwind CSS 4, Supabase Auth (Discord OAuth) |
| Backend | Node.js 22, TypeScript, Fastify, Zod, server-sent events |
| Discord | Java 17, Spring Boot, Spring AI MCP server, JDA |
| Data | Supabase (Postgres, row-level security) |
| Testing and CI | Vitest, GitHub Actions (typecheck, tests, builds), GHCR images |
| Hosting | Railway (three services, one private network), Docker |

## Running it yourself

You need **Node.js 22.12+**, **Java 17+**, a Discord application with a bot, a Supabase project, and an Anthropic API key for testing (each server owner then adds their own key in Settings). The full walkthrough is in [`docs/setup.md`](./docs/setup.md).

```bash
npm install
cp .env.example .env          # fill in the values

# Terminal 1: discord-mcp
powershell -ExecutionPolicy Bypass -File scripts/run-discord-mcp.ps1
# Terminal 2: orchestrator (http://localhost:8787)
npm run dev:orchestrator
# Terminal 3: web app (http://localhost:3000)
npm run dev:web
```

### Quick test from the command line

No database or web app needed. Add the bot to a test server, set `ANTHROPIC_API_KEY` in `.env`, then:

```bash
npm run cli -- --guild <serverId> --user <yourDiscordUserId> --dry-run \
  "Create a Gaming category with general, clips and LFG text channels"
```

Drop `--dry-run` to approve and run the plan for real.

### Development

```bash
npm test             # unit tests (shared + orchestrator)
npm run typecheck
mvn -q compile       # Java fork
```

### Deploying

The repo includes configs for Railway (`railway/`) and Docker Compose (`infra/docker-compose.yml`). Only the web app and the orchestrator should be public; discord-mcp stays on a private network. See [Deploy in `docs/setup.md`](./docs/setup.md#4-deploy).

## Privacy and Discord policies

Whispcord sends server data only to Anthropic for inference and never uses it for training or evals. Message text never reaches the planning agent; only a separate classifier with no tools sees it. See [`docs/discord-policies.md`](./docs/discord-policies.md) for the full list of rules and the code that enforces each one.

## Credits

Whispcord is built on [SaseQ/discord-mcp](https://github.com/SaseQ/discord-mcp), an MCP server for Discord built with [JDA](https://jda.wiki/), also MIT-licensed.

## License

Whispcord is released under the [MIT License](./LICENSE).
