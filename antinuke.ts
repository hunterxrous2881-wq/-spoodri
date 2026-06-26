import { type Client, type Guild, AuditLogEvent, EmbedBuilder } from "discord.js";
import { getGuildConfig } from "./store";
import { sendLog } from "./modlog";
import { logger } from "./logger";

const WINDOW_MS = 10_000;
const BAN_THRESHOLD = 3;
const CHANNEL_DEL_THRESHOLD = 3;
const ROLE_DEL_THRESHOLD = 3;

interface ActionLog { timestamps: number[] }

const banLogs = new Map<string, ActionLog>();
const channelDelLogs = new Map<string, ActionLog>();
const roleDelLogs = new Map<string, ActionLog>();

function key(guildId: string, userId: string) { return `${guildId}:${userId}`; }

function record(map: Map<string, ActionLog>, k: string): number {
  const now = Date.now();
  if (!map.has(k)) map.set(k, { timestamps: [] });
  const log = map.get(k)!;
  log.timestamps.push(now);
  log.timestamps = log.timestamps.filter((t) => now - t < WINDOW_MS);
  return log.timestamps.length;
}

async function getAuditExecutor(guild: Guild, event: AuditLogEvent, targetId?: string): Promise<string | null> {
  try {
    const logs = await guild.fetchAuditLogs({ type: event, limit: 3 });
    const entry = targetId ? logs.entries.find((e) => e.targetId === targetId) : logs.entries.first();
    if (!entry || Date.now() - entry.createdTimestamp > 5000) return null;
    return entry.executorId ?? null;
  } catch { return null; }
}

async function punish(guild: Guild, executorId: string, reason: string, client: Client) {
  const cfg = getGuildConfig(guild.id);
  if (cfg.whitelist.has(executorId) || executorId === client.user?.id || executorId === guild.ownerId) return;

  logger.warn({ guildId: guild.id, executorId, reason }, "Anti-nuke triggered");

  try {
    const member = await guild.members.fetch(executorId).catch(() => null);
    if (member) {
      const me = guild.members.me;
      if (me && me.roles.highest.comparePositionTo(member.roles.highest) > 0)
        await member.roles.set([], `Anti-nuke: ${reason}`).catch(() => null);
    }
    await guild.bans.create(executorId, { reason: `Anti-nuke: ${reason}` });
  } catch (err) { logger.error({ err }, "Failed to punish nuker"); }

  const embed = new EmbedBuilder()
    .setColor(0xff0000).setTitle("🛡️ Anti-Nuke Triggered")
    .addFields(
      { name: "Action", value: reason },
      { name: "Executor", value: `<@${executorId}> (${executorId})` },
      { name: "Punishment", value: "Roles stripped + Banned" },
    ).setTimestamp();
  await sendLog(client, guild.id, embed);
}

export function registerAntiNuke(client: Client) {
  client.on("guildBanAdd", async (ban) => {
    const executorId = await getAuditExecutor(ban.guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    const embed = new EmbedBuilder().setColor(0xff6b6b).setTitle("🔨 Member Banned")
      .addFields(
        { name: "User", value: `${ban.user.tag} (${ban.user.id})` },
        { name: "Executor", value: executorId ? `<@${executorId}>` : "Unknown" },
        { name: "Reason", value: ban.reason ?? "No reason provided" },
      ).setTimestamp();
    await sendLog(client, ban.guild.id, embed);

    const cfg = getGuildConfig(ban.guild.id);
    if (!cfg.antinukeEnabled || !executorId) return;
    const count = record(banLogs, key(ban.guild.id, executorId));
    if (count >= BAN_THRESHOLD) await punish(ban.guild, executorId, `Mass ban (${count} in 10s)`, client);
  });

  client.on("guildBanRemove", async (ban) => {
    const executorId = await getAuditExecutor(ban.guild, AuditLogEvent.MemberBanRemove, ban.user.id);
    const embed = new EmbedBuilder().setColor(0x2ecc71).setTitle("✅ Member Unbanned")
      .addFields(
        { name: "User", value: `${ban.user.tag} (${ban.user.id})` },
        { name: "Executor", value: executorId ? `<@${executorId}>` : "Unknown" },
      ).setTimestamp();
    await sendLog(client, ban.guild.id, embed);
  });

  client.on("guildMemberRemove", async (member) => {
    const executorId = await getAuditExecutor(member.guild, AuditLogEvent.MemberKick, member.id);
    if (!executorId) return;
    const embed = new EmbedBuilder().setColor(0xf39c12).setTitle("👢 Member Kicked")
      .addFields(
        { name: "User", value: `${member.user.tag} (${member.id})` },
        { name: "Executor", value: `<@${executorId}>` },
      ).setTimestamp();
    await sendLog(client, member.guild.id, embed);
  });

  client.on("guildMemberAdd", async (member) => {
    const embed = new EmbedBuilder().setColor(0x00b894).setTitle("📥 Member Joined")
      .addFields(
        { name: "User", value: `${member.user.tag} (${member.id})` },
        { name: "Account Created", value: `<t:${Math.floor(member.user.createdTimestamp / 1000)}:R>` },
      ).setTimestamp();
    await sendLog(client, member.guild.id, embed);
  });

  client.on("channelCreate", async (channel) => {
    if (channel.isDMBased() || !channel.guild) return;
    const executorId = await getAuditExecutor(channel.guild, AuditLogEvent.ChannelCreate, channel.id);
    const embed = new EmbedBuilder().setColor(0x74b9ff).setTitle("📢 Channel Created")
      .addFields(
        { name: "Channel", value: `${channel.name} (${channel.id})` },
        { name: "Executor", value: executorId ? `<@${executorId}>` : "Unknown" },
      ).setTimestamp();
    await sendLog(client, channel.guild.id, embed);
  });

  client.on("channelDelete", async (channel) => {
    if (channel.isDMBased() || !channel.guild) return;
    const cfg = getGuildConfig(channel.guild.id);
    const executorId = await getAuditExecutor(channel.guild, AuditLogEvent.ChannelDelete, channel.id);
    const embed = new EmbedBuilder().setColor(0xe17055).setTitle("🗑️ Channel Deleted")
      .addFields(
        { name: "Channel", value: `#${channel.name} (${channel.id})` },
        { name: "Executor", value: executorId ? `<@${executorId}>` : "Unknown" },
      ).setTimestamp();
    await sendLog(client, channel.guild.id, embed);

    if (!cfg.antinukeEnabled || !executorId) return;
    const count = record(channelDelLogs, key(channel.guild.id, executorId));
    if (count >= CHANNEL_DEL_THRESHOLD) await punish(channel.guild, executorId, `Mass channel delete (${count} in 10s)`, client);
  });

  client.on("roleCreate", async (role) => {
    const executorId = await getAuditExecutor(role.guild, AuditLogEvent.RoleCreate, role.id);
    const embed = new EmbedBuilder().setColor(0xa29bfe).setTitle("🎭 Role Created")
      .addFields(
        { name: "Role", value: `${role.name} (${role.id})` },
        { name: "Executor", value: executorId ? `<@${executorId}>` : "Unknown" },
      ).setTimestamp();
    await sendLog(client, role.guild.id, embed);
  });

  client.on("roleDelete", async (role) => {
    const cfg = getGuildConfig(role.guild.id);
    const executorId = await getAuditExecutor(role.guild, AuditLogEvent.RoleDelete, role.id);
    const embed = new EmbedBuilder().setColor(0xd63031).setTitle("🗑️ Role Deleted")
      .addFields(
        { name: "Role", value: `${role.name} (${role.id})` },
        { name: "Executor", value: executorId ? `<@${executorId}>` : "Unknown" },
      ).setTimestamp();
    await sendLog(client, role.guild.id, embed);

    if (!cfg.antinukeEnabled || !executorId) return;
    const count = record(roleDelLogs, key(role.guild.id, executorId));
    if (count >= ROLE_DEL_THRESHOLD) await punish(role.guild, executorId, `Mass role delete (${count} in 10s)`, client);
  });

  client.on("messageDelete", async (message) => {
    if (!message.guild || !message.author || message.author.bot) return;
    const embed = new EmbedBuilder().setColor(0x636e72).setTitle("🗑️ Message Deleted")
      .addFields(
        { name: "Author", value: `${message.author.tag} (${message.author.id})` },
        { name: "Channel", value: `<#${message.channelId}>` },
        { name: "Content", value: message.content?.slice(0, 1024) || "*Unknown*" },
      ).setTimestamp();
    await sendLog(client, message.guild.id, embed);
  });

  client.on("messageUpdate", async (oldMsg, newMsg) => {
    if (!newMsg.guild || !newMsg.author || newMsg.author.bot) return;
    if (oldMsg.content === newMsg.content) return;
    const embed = new EmbedBuilder().setColor(0xfdcb6e).setTitle("✏️ Message Edited")
      .setURL(newMsg.url)
      .addFields(
        { name: "Author", value: `${newMsg.author.tag} (${newMsg.author.id})` },
        { name: "Channel", value: `<#${newMsg.channelId}>` },
        { name: "Before", value: oldMsg.content?.slice(0, 512) || "*Unknown*" },
        { name: "After", value: newMsg.content?.slice(0, 512) || "*Unknown*" },
      ).setTimestamp();
    await sendLog(client, newMsg.guild.id, embed);
  });
}
