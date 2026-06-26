import {
  EmbedBuilder,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type TextChannel,
  type Role,
  ChannelType,
} from "discord.js";
import { getWarnings, addWarning, clearWarnings } from "./store";

const COLOR = { ok: 0x5865f2, err: 0xff4757, info: 0x2f3136, warn: 0xffa502 } as const;

export function okEmbed(title: string, desc?: string) {
  const e = new EmbedBuilder().setColor(COLOR.ok).setTitle(`✅ ${title}`);
  if (desc) e.setDescription(desc);
  return e;
}
export function errEmbed(title: string, desc?: string) {
  const e = new EmbedBuilder().setColor(COLOR.err).setTitle(`❌ ${title}`);
  if (desc) e.setDescription(desc);
  return e;
}
export function infoEmbed(title: string, desc?: string) {
  const e = new EmbedBuilder().setColor(COLOR.info).setTitle(title);
  if (desc) e.setDescription(desc);
  return e;
}
export function warnEmbed(title: string, desc?: string) {
  const e = new EmbedBuilder().setColor(COLOR.warn).setTitle(`⚠️ ${title}`);
  if (desc) e.setDescription(desc);
  return e;
}

function parseDurationStr(str: string): number | null {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const n = parseInt(match[1]);
  const max = 28 * 86_400_000;
  let ms = 0;
  switch (match[2].toLowerCase()) {
    case "s": ms = n * 1000; break;
    case "m": ms = n * 60_000; break;
    case "h": ms = n * 3_600_000; break;
    case "d": ms = n * 86_400_000; break;
  }
  return ms > max ? null : ms;
}

export async function handleBan(i: ChatInputCommandInteraction) {
  const target = i.options.getUser("user", true);
  const reason = i.options.getString("reason") ?? "No reason provided";
  const delDays = i.options.getInteger("delete_days") ?? 0;
  try {
    await i.guild!.bans.create(target.id, { reason: `${i.user.tag}: ${reason}`, deleteMessageSeconds: delDays * 86400 });
    await i.reply({ embeds: [okEmbed("Banned", `**${target.tag}** banned.\n**Reason:** ${reason}`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleUnban(i: ChatInputCommandInteraction) {
  const userId = i.options.getString("user_id", true);
  const reason = i.options.getString("reason") ?? "No reason provided";
  try {
    await i.guild!.bans.remove(userId, `${i.user.tag}: ${reason}`);
    await i.reply({ embeds: [okEmbed("Unbanned", `<@${userId}> unbanned.`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleKick(i: ChatInputCommandInteraction) {
  const target = i.options.getMember("user") as GuildMember | null;
  const reason = i.options.getString("reason") ?? "No reason provided";
  if (!target) { await i.reply({ embeds: [errEmbed("User not in server")], ephemeral: true }); return; }
  try {
    await target.kick(`${i.user.tag}: ${reason}`);
    await i.reply({ embeds: [okEmbed("Kicked", `**${target.user.tag}** kicked.\n**Reason:** ${reason}`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleMute(i: ChatInputCommandInteraction) {
  const target = i.options.getMember("user") as GuildMember | null;
  const duration = i.options.getString("duration", true);
  const reason = i.options.getString("reason") ?? "No reason provided";
  if (!target) { await i.reply({ embeds: [errEmbed("User not in server")], ephemeral: true }); return; }
  const ms = parseDurationStr(duration);
  if (!ms) { await i.reply({ embeds: [errEmbed("Invalid duration", "Use: 10s, 5m, 1h, 1d (max 28d)")], ephemeral: true }); return; }
  try {
    await target.timeout(ms, `${i.user.tag}: ${reason}`);
    await i.reply({ embeds: [okEmbed("Muted", `**${target.user.tag}** muted for **${duration}**.\n**Reason:** ${reason}`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleUnmute(i: ChatInputCommandInteraction) {
  const target = i.options.getMember("user") as GuildMember | null;
  if (!target) { await i.reply({ embeds: [errEmbed("User not in server")], ephemeral: true }); return; }
  try {
    await target.timeout(null);
    await i.reply({ embeds: [okEmbed("Unmuted", `**${target.user.tag}** unmuted.`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleWarn(i: ChatInputCommandInteraction) {
  const target = i.options.getUser("user", true);
  const reason = i.options.getString("reason", true);
  const warn = addWarning(i.guildId!, target.id, reason, i.user.id);
  await i.reply({
    embeds: [warnEmbed("Warning Issued").addFields(
      { name: "User", value: `${target.tag} (${target.id})`, inline: true },
      { name: "Warning #", value: String(warn.id), inline: true },
      { name: "Reason", value: reason },
    )],
  });
  try { await target.send({ embeds: [warnEmbed(`You were warned in **${i.guild!.name}**`, `**Reason:** ${reason}\n**Warning #${warn.id}**`)] }); } catch { /* DMs off */ }
}

export async function handleWarnings(i: ChatInputCommandInteraction) {
  const target = i.options.getUser("user", true);
  const warns = getWarnings(i.guildId!, target.id);
  if (warns.length === 0) { await i.reply({ embeds: [infoEmbed(`No warnings for ${target.tag}`)], ephemeral: true }); return; }
  const embed = infoEmbed(`⚠️ Warnings — ${target.tag}`).setThumbnail(target.displayAvatarURL());
  for (const w of warns) {
    embed.addFields({ name: `#${w.id} — <t:${Math.floor(w.timestamp / 1000)}:R>`, value: `**Reason:** ${w.reason}\n**By:** <@${w.moderatorId}>` });
  }
  await i.reply({ embeds: [embed], ephemeral: true });
}

export async function handleClearWarns(i: ChatInputCommandInteraction) {
  const target = i.options.getUser("user", true);
  const count = clearWarnings(i.guildId!, target.id);
  await i.reply({ embeds: [okEmbed("Warnings Cleared", `Cleared **${count}** warnings from **${target.tag}**.`)] });
}

export async function handlePurge(i: ChatInputCommandInteraction) {
  const amount = i.options.getInteger("amount", true);
  try {
    const deleted = await (i.channel as TextChannel).bulkDelete(amount, true);
    await i.reply({ embeds: [okEmbed("Purge Complete", `Deleted **${deleted.size}** messages.`)], ephemeral: true });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleLock(i: ChatInputCommandInteraction) {
  const ch = (i.options.getChannel("channel") ?? i.channel) as TextChannel;
  try {
    await ch.permissionOverwrites.edit(i.guild!.roles.everyone, { SendMessages: false });
    await i.reply({ embeds: [okEmbed("Channel Locked", `🔒 <#${ch.id}> locked.`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleUnlock(i: ChatInputCommandInteraction) {
  const ch = (i.options.getChannel("channel") ?? i.channel) as TextChannel;
  try {
    await ch.permissionOverwrites.edit(i.guild!.roles.everyone, { SendMessages: null });
    await i.reply({ embeds: [okEmbed("Channel Unlocked", `🔓 <#${ch.id}> unlocked.`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleSlowmode(i: ChatInputCommandInteraction) {
  const seconds = i.options.getInteger("seconds", true);
  const ch = (i.options.getChannel("channel") ?? i.channel) as TextChannel;
  try {
    await ch.setRateLimitPerUser(seconds);
    await i.reply({ embeds: [okEmbed("Slowmode Updated", seconds === 0 ? `Disabled in <#${ch.id}>.` : `Set to **${seconds}s** in <#${ch.id}>.`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleLockdown(i: ChatInputCommandInteraction) {
  await i.deferReply();
  const textChannels = i.guild!.channels.cache.filter((c) => c.type === ChannelType.GuildText);
  let locked = 0;
  for (const [, ch] of textChannels) {
    try { await (ch as TextChannel).permissionOverwrites.edit(i.guild!.roles.everyone, { SendMessages: false }); locked++; } catch { /* skip */ }
  }
  await i.editReply({ embeds: [okEmbed("🔒 Server Lockdown", `Locked **${locked}** channels.`)] });
}

export async function handleUnlockdown(i: ChatInputCommandInteraction) {
  await i.deferReply();
  const textChannels = i.guild!.channels.cache.filter((c) => c.type === ChannelType.GuildText);
  let unlocked = 0;
  for (const [, ch] of textChannels) {
    try { await (ch as TextChannel).permissionOverwrites.edit(i.guild!.roles.everyone, { SendMessages: null }); unlocked++; } catch { /* skip */ }
  }
  await i.editReply({ embeds: [okEmbed("🔓 Server Unlocked", `Unlocked **${unlocked}** channels.`)] });
}

export async function handleRole(i: ChatInputCommandInteraction) {
  const action = i.options.getString("action", true) as "add" | "remove";
  const target = i.options.getMember("user") as GuildMember | null;
  const role = i.options.getRole("role", true) as Role;
  if (!target) { await i.reply({ embeds: [errEmbed("User not in server")], ephemeral: true }); return; }
  try {
    if (action === "add") { await target.roles.add(role); await i.reply({ embeds: [okEmbed("Role Added", `${role} added to **${target.user.tag}**.`)] }); }
    else { await target.roles.remove(role); await i.reply({ embeds: [okEmbed("Role Removed", `${role} removed from **${target.user.tag}**.`)] }); }
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleNick(i: ChatInputCommandInteraction) {
  const target = i.options.getMember("user") as GuildMember | null;
  const nick = i.options.getString("nickname");
  if (!target) { await i.reply({ embeds: [errEmbed("User not in server")], ephemeral: true }); return; }
  try {
    await target.setNickname(nick);
    await i.reply({ embeds: [okEmbed("Nickname Updated", nick ? `**${target.user.tag}** → \`${nick}\`` : `Reset for **${target.user.tag}**.`)] });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

export async function handleServerInfo(i: ChatInputCommandInteraction) {
  const guild = i.guild! as Guild;
  await guild.fetch();
  const embed = infoEmbed(`📊 ${guild.name}`)
    .setThumbnail(guild.iconURL({ size: 256 }))
    .addFields(
      { name: "Owner", value: `<@${guild.ownerId}>`, inline: true },
      { name: "Members", value: String(guild.memberCount), inline: true },
      { name: "Channels", value: String(guild.channels.cache.size), inline: true },
      { name: "Roles", value: String(guild.roles.cache.size), inline: true },
      { name: "Boosts", value: String(guild.premiumSubscriptionCount ?? 0), inline: true },
      { name: "Boost Level", value: String(guild.premiumTier), inline: true },
      { name: "Created", value: `<t:${Math.floor(guild.createdTimestamp / 1000)}:R>`, inline: true },
      { name: "ID", value: guild.id, inline: true },
    ).setImage(guild.bannerURL({ size: 1024 }));
  await i.reply({ embeds: [embed] });
}

export async function handleUserInfo(i: ChatInputCommandInteraction) {
  const target = i.options.getUser("user") ?? i.user;
  const member = i.guild!.members.cache.get(target.id);
  const warns = getWarnings(i.guildId!, target.id);
  const embed = infoEmbed(`👤 ${target.tag}`)
    .setThumbnail(target.displayAvatarURL({ size: 256 }))
    .addFields(
      { name: "ID", value: target.id, inline: true },
      { name: "Bot", value: target.bot ? "Yes" : "No", inline: true },
      { name: "Account Created", value: `<t:${Math.floor(target.createdTimestamp / 1000)}:R>`, inline: true },
    );
  if (member) {
    embed.addFields(
      { name: "Joined Server", value: `<t:${Math.floor(member.joinedTimestamp! / 1000)}:R>`, inline: true },
      { name: "Nickname", value: member.nickname ?? "None", inline: true },
      { name: "Warnings", value: String(warns.length), inline: true },
      { name: "Top Role", value: String(member.roles.highest), inline: true },
    );
  }
  await i.reply({ embeds: [embed] });
}

export async function handleRoleInfo(i: ChatInputCommandInteraction) {
  const role = i.options.getRole("role", true) as Role;
  await i.reply({
    embeds: [infoEmbed(`🎭 ${role.name}`)
      .setColor(role.color || 0x2f3136)
      .addFields(
        { name: "ID", value: role.id, inline: true },
        { name: "Color", value: role.hexColor, inline: true },
        { name: "Members", value: String(role.members.size), inline: true },
        { name: "Mentionable", value: role.mentionable ? "Yes" : "No", inline: true },
        { name: "Hoisted", value: role.hoist ? "Yes" : "No", inline: true },
        { name: "Position", value: String(role.position), inline: true },
        { name: "Created", value: `<t:${Math.floor(role.createdTimestamp / 1000)}:R>`, inline: true },
      )],
  });
}

export async function handleBanlist(i: ChatInputCommandInteraction) {
  const bans = await i.guild!.bans.fetch();
  if (bans.size === 0) { await i.reply({ embeds: [infoEmbed("No bans in this server.")], ephemeral: true }); return; }
  const list = bans.map((b) => `**${b.user.tag}** — ${b.reason ?? "No reason"}`).slice(0, 20);
  await i.reply({
    embeds: [infoEmbed(`🔨 Ban List (${bans.size})`, list.join("\n") + (bans.size > 20 ? `\n*...and ${bans.size - 20} more*` : ""))],
    ephemeral: true,
  });
}
