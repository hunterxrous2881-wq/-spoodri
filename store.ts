export interface WelcomeConfig {
  channelId: string | null;
  message: string;
  useEmbed: boolean;
  color: number;
  showAvatar: boolean;
  bannerUrl: string | null;
}

export interface GuildConfig {
  prefix: string;
  noPrefix: boolean;
  antinukeEnabled: boolean;
  whitelist: Set<string>;
  reactTriggers: Map<string, string>;
  logChannelId: string | null;
  welcome: WelcomeConfig;
}

export interface Giveaway {
  messageId: string;
  channelId: string;
  guildId: string;
  prize: string;
  winnersCount: number;
  endTime: number;
  hostId: string;
  ended: boolean;
}

export interface Warning {
  id: number;
  reason: string;
  moderatorId: string;
  timestamp: number;
}

// ─── Guild configs ─────────────────────────────────────────────────────────────
const configs = new Map<string, GuildConfig>();

function defaultConfig(): GuildConfig {
  return {
    prefix: "!",
    noPrefix: true,
    antinukeEnabled: false,
    whitelist: new Set(),
    reactTriggers: new Map(),
    logChannelId: null,
    welcome: {
      channelId: null,
      message: "Welcome {user.mention} to **{server}**! You are member #{server.count} 🎉",
      useEmbed: true,
      color: 0x5865f2,
      showAvatar: true,
      bannerUrl: null,
    },
  };
}

export function getGuildConfig(guildId: string): GuildConfig {
  if (!configs.has(guildId)) configs.set(guildId, defaultConfig());
  return configs.get(guildId)!;
}

// ─── Giveaways ─────────────────────────────────────────────────────────────────
export const giveaways = new Map<string, Giveaway>();

// ─── Warnings ──────────────────────────────────────────────────────────────────
const warnings = new Map<string, Warning[]>();

function warnKey(guildId: string, userId: string) {
  return `${guildId}:${userId}`;
}

export function getWarnings(guildId: string, userId: string): Warning[] {
  return warnings.get(warnKey(guildId, userId)) ?? [];
}

export function addWarning(guildId: string, userId: string, reason: string, moderatorId: string): Warning {
  const key = warnKey(guildId, userId);
  const list = warnings.get(key) ?? [];
  const warn: Warning = { id: list.length + 1, reason, moderatorId, timestamp: Date.now() };
  list.push(warn);
  warnings.set(key, list);
  return warn;
}

export function clearWarnings(guildId: string, userId: string): number {
  const key = warnKey(guildId, userId);
  const count = warnings.get(key)?.length ?? 0;
  warnings.delete(key);
  return count;
}
