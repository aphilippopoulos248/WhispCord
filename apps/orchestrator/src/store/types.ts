import type {
  ActionStatus,
  CreatedObjectType,
  LiveFlag,
  LiveWatch,
  MessageFinding,
  MessageSearchStats,
  RunStatus,
  Tier,
  ValidatedPlan,
} from "@whispcord/shared";

export interface ManageableGuild {
  id: string;
  name: string;
  icon: string | null;
  owner: boolean;
}

export interface Profile {
  id: string;
  discordUserId: string;
  username: string | null;
  manageableGuilds: ManageableGuild[];
}

export type ServerStatus = "pending" | "connected" | "disconnected";

export interface Server {
  id: string;
  guildId: string;
  name: string;
  icon: string | null;
  ownerProfileId: string;
  status: ServerStatus;
  enabledTiers: Tier[];
  botRoleOk: boolean;
  connectedAt: string | null;
  statusChangedAt: string | null;
}

export interface ConnectAttempt {
  id: string;
  profileId: string;
  guildId: string;
  state: string;
  expiresAt: string;
  usedAt: string | null;
}

export type RunKind = "prompt" | "undo" | "fix";

/** Results of every find_messages call in a run. Contains message excerpts; never sent to Claude. */
export interface RunMessageSearch {
  findings: MessageFinding[];
  searches: Array<MessageSearchStats & { criteria: string }>;
  classifierTokens: { input: number; output: number };
}

export interface Run {
  id: string;
  serverId: string;
  profileId: string;
  kind: RunKind;
  parentRunId: string | null;
  prompt: string;
  status: RunStatus;
  plan: ValidatedPlan | null;
  /** Anthropic message history, stored so clarifying answers continue the same conversation. */
  conversation: unknown[] | null;
  pendingQuestion: { toolUseId: string | null; question: string; partialResults: unknown[] } | null;
  approvedStepIds: string[] | null;
  /** Set when the run ended by answering instead of planning (report_findings). */
  report: string | null;
  messageSearch: RunMessageSearch | null;
  error: string | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  createdAt: string;
}

export interface InverseAction {
  tool: string;
  args: Record<string, string>;
}

export interface RunAction {
  id: string;
  runId: string;
  stepId: string;
  stepIndex: number;
  tool: string;
  args: Record<string, string>;
  resultText: string | null;
  status: ActionStatus;
  error: string | null;
  createdObjectId: string | null;
  createdObjectType: CreatedObjectType | null;
  beforeSnapshot: string | null;
  inverseAction: InverseAction | null;
  durationMs: number | null;
}

/** A server's own Anthropic API key, encrypted (see anthropic/serverKeys.ts). Never sent to the browser. */
export interface ServerApiKey {
  ciphertext: string;
  /** Last four characters, for display. */
  hint: string;
  setBy: string;
  updatedAt: string;
}

export interface NewWatch {
  serverId: string;
  runId: string | null;
  createdBy: string;
  /** Discord user ID of the creator, for the live permission check before each auto-delete. */
  createdByDiscordId: string;
  criteria: string;
  channelIds: string[];
  autoDelete: boolean;
}

export interface Store {
  getProfileByAuthUser(authUserId: string): Promise<Profile | null>;
  /** For Discord chat: the Whispcord account linked to this Discord user, if they ever signed in. */
  getProfileByDiscordUserId(discordUserId: string): Promise<Profile | null>;
  setManageableGuilds(profileId: string, guilds: ManageableGuild[]): Promise<void>;

  getServerByGuildId(guildId: string): Promise<Server | null>;
  getServerById(id: string): Promise<Server | null>;
  upsertConnectedServer(input: {
    guildId: string;
    name: string;
    icon: string | null;
    profileId: string;
    botRoleOk: boolean;
  }): Promise<Server>;
  updateServer(guildId: string, patch: Partial<Pick<Server, "status" | "enabledTiers" | "botRoleOk" | "name" | "icon">>): Promise<void>;
  isServerMember(serverId: string, profileId: string): Promise<boolean>;
  removeServerMember(serverId: string, profileId: string): Promise<void>;
  getServerApiKey(serverId: string): Promise<ServerApiKey | null>;
  /** null removes the key. */
  setServerApiKey(serverId: string, key: Omit<ServerApiKey, "updatedAt"> | null): Promise<void>;

  createConnectAttempt(input: { profileId: string; guildId: string; state: string; expiresAt: Date }): Promise<void>;
  /** Atomically marks the attempt used; returns null if missing, used or expired. */
  consumeConnectAttempt(state: string): Promise<ConnectAttempt | null>;

  createRun(input: { serverId: string; profileId: string; kind: RunKind; parentRunId?: string | null; prompt: string; model: string }): Promise<Run>;
  getRun(id: string): Promise<Run | null>;
  updateRun(id: string, patch: Partial<Omit<Run, "id" | "serverId" | "profileId" | "createdAt">>): Promise<void>;
  countRunsSince(serverId: string, since: Date): Promise<number>;
  countRunsByProfileSince(profileId: string, since: Date): Promise<number>;
  /** Marks runs left in planning/running (e.g. by a restart) as failed. Returns how many. */
  failInterruptedRuns(message: string): Promise<number>;

  insertAction(input: Omit<RunAction, "id">): Promise<RunAction>;
  updateAction(id: string, patch: Partial<Omit<RunAction, "id" | "runId">>): Promise<void>;
  listActions(runId: string): Promise<RunAction[]>;

  recordUsage(profileId: string, delta: { runs?: number; actions?: number; tokens?: number }): Promise<void>;

  // ---- live watches ----
  createWatch(input: NewWatch): Promise<LiveWatch>;
  getWatch(id: string): Promise<LiveWatch | null>;
  /** Newest first. */
  listWatches(serverId: string, limit?: number): Promise<LiveWatch[]>;
  /** Active watches on every server (to rebuild the live-watch cache at boot). */
  listActiveWatches(): Promise<LiveWatch[]>;
  stopWatch(id: string): Promise<void>;
  /** Returns null when this watch already flagged this message. */
  insertFlag(input: Omit<LiveFlag, "id" | "flaggedAt">): Promise<LiveFlag | null>;
  getFlag(id: string): Promise<LiveFlag | null>;
  updateFlag(id: string, patch: Pick<LiveFlag, "action"> & Partial<Pick<LiveFlag, "actionError">>): Promise<LiveFlag | null>;
  /** Newest first. */
  listFlags(serverId: string, limit: number): Promise<LiveFlag[]>;
  /** Deletes flags (they hold message excerpts) flagged before `before`. Returns how many. */
  purgeFlagsBefore(before: Date): Promise<number>;

  // ---- maintenance & data deletion ----
  listConnectedServers(): Promise<Server[]>;
  /** Deletes servers disconnected before `before`, with their runs and actions. Returns how many. */
  purgeDisconnectedServers(before: Date): Promise<number>;
  purgeExpiredConnectAttempts(): Promise<number>;
  /** Clears message-search results (they contain message excerpts) from runs created before `before`. */
  clearMessageSearchBefore(before: Date): Promise<number>;
  /**
   * Deletes everything tied to a user: their runs, the servers they connected (with those
   * servers' history), memberships, usage and the profile/auth account itself.
   */
  deleteAccount(profileId: string): Promise<void>;
}
