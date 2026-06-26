import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  SlashCommandBuilder,
  EmbedBuilder,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type TextChannel,
  type Message,
  ChannelType,
} from "discord.js";
import { logger } from "./logger";
import { getGuildConfig, giveaways } from "./store";
import { registerAntiNuke } from "./antinuke";
import { registerWelcomer, WELCOME_VARS, parseVars } from "./welcomer";
import { startGiveaway, endGiveaway, parseDuration } from "./giveaway";
import {
  handleBan, handleUnban, handleKick, handleMute, handleUnmute,
  handleWarn, handleWarnings, handleClearWarns,
  handlePurge, handleLock, handleUnlock, handleSlowmode,
  handleLockdown, handleUnlockdown,
  handleRole, handleNick,
  handleServerInfo, handleUserInfo, handleRoleInfo, handleBanlist,
  okEmbed, errEmbed, infoEmbed,
} from "./moderation";

let clientInstance: Client | null = null;
let ownerId: string | null = null;

// ─── Owner guard ──────────────────────────────────────────────────────────────

function isOwner(userId: string) {
  return ownerId !== null && userId === ownerId;
}

async function rejectNonOwner(i: ChatInputCommandInteraction) {
  if (isOwner(i.user.id)) return false;
  await i.reply({
    embeds: [new EmbedBuilder().setColor(0xff4757).setTitle("❌ Owner Only").setDescription("This command is restricted to the bot owner.")],
    ephemeral: true,
  });
  return true;
}

// ─── Slash commands ───────────────────────────────────────────────────────────

const COMMANDS = [
  new SlashCommandBuilder()
    .setName("dmall").setDescription("DM every member in this server")
    .addStringOption((o) => o.setName("message").setDescription("Message to send").setRequired(true).setMaxLength(2000))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("rename-channel").setDescription("Rename a channel")
    .addChannelOption((o) => o.setName("channel").setDescription("Channel to rename").setRequired(true))
    .addStringOption((o) => o.setName("name").setDescription("New name").setRequired(true).setMaxLength(100))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("setprefix").setDescription("Change the text command prefix")
    .addStringOption((o) => o.setName("prefix").setDescription("New prefix").setRequired(true).setMaxLength(5))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("noprefix").setDescription("Toggle no-prefix mode for text commands")
    .addBooleanOption((o) => o.setName("enabled").setDescription("Enable or disable").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("setlog").setDescription("Set the moderation log channel")
    .addChannelOption((o) => o.setName("channel").setDescription("Log channel").setRequired(true).addChannelTypes(ChannelType.GuildText))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("welcome").setDescription("Configure the welcome system")
    .addSubcommand((s) => s.setName("channel").setDescription("Set welcome channel")
      .addChannelOption((o) => o.setName("channel").setDescription("Welcome channel").setRequired(true).addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((s) => s.setName("message").setDescription("Set welcome message")
      .addStringOption((o) => o.setName("text").setDescription("Welcome text").setRequired(true)))
    .addSubcommand((s) => s.setName("color").setDescription("Set embed color (hex)")
      .addStringOption((o) => o.setName("hex").setDescription("Hex color e.g. 5865f2").setRequired(true)))
    .addSubcommand((s) => s.setName("banner").setDescription("Set banner image URL")
      .addStringOption((o) => o.setName("url").setDescription("Image URL or 'none' to remove").setRequired(true)))
    .addSubcommand((s) => s.setName("toggle").setDescription("Toggle embed mode")
      .addBooleanOption((o) => o.setName("embed").setDescription("Use embed?").setRequired(true)))
    .addSubcommand((s) => s.setName("test").setDescription("Preview the welcome message"))
    .addSubcommand((s) => s.setName("vars").setDescription("List available welcome variables"))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("giveaway").setDescription("Manage giveaways")
    .addSubcommand((s) => s.setName("start").setDescription("Start a giveaway")
      .addStringOption((o) => o.setName("duration").setDescription("Duration e.g. 10m, 1h, 2d").setRequired(true))
      .addStringOption((o) => o.setName("prize").setDescription("What are you giving away?").setRequired(true))
      .addIntegerOption((o) => o.setName("winners").setDescription("Number of winners").setRequired(true).setMinValue(1).setMaxValue(20))
      .addChannelOption((o) => o.setName("channel").setDescription("Channel (defaults to current)").addChannelTypes(ChannelType.GuildText)))
    .addSubcommand((s) => s.setName("end").setDescription("End a giveaway early")
      .addStringOption((o) => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)))
    .addSubcommand((s) => s.setName("reroll").setDescription("Reroll winners")
      .addStringOption((o) => o.setName("message_id").setDescription("Giveaway message ID").setRequired(true)))
    .addSubcommand((s) => s.setName("list").setDescription("List active giveaways"))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("ban").setDescription("Ban a user")
    .addUserOption((o) => o.setName("user").setDescription("User to ban").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason"))
    .addIntegerOption((o) => o.setName("delete_days").setDescription("Days of messages to delete (0-7)").setMinValue(0).setMaxValue(7))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  new SlashCommandBuilder()
    .setName("unban").setDescription("Unban a user by ID")
    .addStringOption((o) => o.setName("user_id").setDescription("User ID").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason"))
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  new SlashCommandBuilder()
    .setName("kick").setDescription("Kick a member")
    .addUserOption((o) => o.setName("user").setDescription("User to kick").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason"))
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers),

  new SlashCommandBuilder()
    .setName("mute").setDescription("Timeout a member")
    .addUserOption((o) => o.setName("user").setDescription("User to mute").setRequired(true))
    .addStringOption((o) => o.setName("duration").setDescription("Duration e.g. 10m, 1h, 7d (max 28d)").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason"))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName("unmute").setDescription("Remove timeout from a member")
    .addUserOption((o) => o.setName("user").setDescription("User to unmute").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName("warn").setDescription("Issue a warning")
    .addUserOption((o) => o.setName("user").setDescription("User to warn").setRequired(true))
    .addStringOption((o) => o.setName("reason").setDescription("Reason").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName("warnings").setDescription("View a user's warnings")
    .addUserOption((o) => o.setName("user").setDescription("User").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName("clearwarns").setDescription("Clear all warnings for a user")
    .addUserOption((o) => o.setName("user").setDescription("User").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers),

  new SlashCommandBuilder()
    .setName("purge").setDescription("Bulk delete messages (1-100)")
    .addIntegerOption((o) => o.setName("amount").setDescription("Number of messages").setRequired(true).setMinValue(1).setMaxValue(100))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName("lock").setDescription("Lock a channel")
    .addChannelOption((o) => o.setName("channel").setDescription("Channel (defaults to current)").addChannelTypes(ChannelType.GuildText))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

  new SlashCommandBuilder()
    .setName("unlock").setDescription("Unlock a channel")
    .addChannelOption((o) => o.setName("channel").setDescription("Channel (defaults to current)").addChannelTypes(ChannelType.GuildText))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

  new SlashCommandBuilder()
    .setName("slowmode").setDescription("Set slowmode on a channel")
    .addIntegerOption((o) => o.setName("seconds").setDescription("Seconds (0 = off)").setRequired(true).setMinValue(0).setMaxValue(21600))
    .addChannelOption((o) => o.setName("channel").setDescription("Channel (defaults to current)").addChannelTypes(ChannelType.GuildText))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels),

  new SlashCommandBuilder()
    .setName("lockdown").setDescription("🔒 Lock ALL text channels")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("unlockdown").setDescription("🔓 Unlock ALL text channels")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("role").setDescription("Add or remove a role from a member")
    .addStringOption((o) => o.setName("action").setDescription("Add or remove").setRequired(true)
      .addChoices({ name: "add", value: "add" }, { name: "remove", value: "remove" }))
    .addUserOption((o) => o.setName("user").setDescription("Target member").setRequired(true))
    .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageRoles),

  new SlashCommandBuilder()
    .setName("nick").setDescription("Change or reset a member's nickname")
    .addUserOption((o) => o.setName("user").setDescription("Target member").setRequired(true))
    .addStringOption((o) => o.setName("nickname").setDescription("New nickname (blank to reset)").setMaxLength(32))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageNicknames),

  new SlashCommandBuilder().setName("serverinfo").setDescription("Display server information"),

  new SlashCommandBuilder()
    .setName("userinfo").setDescription("Display user information")
    .addUserOption((o) => o.setName("user").setDescription("User (defaults to you)")),

  new SlashCommandBuilder()
    .setName("roleinfo").setDescription("Display role information")
    .addRoleOption((o) => o.setName("role").setDescription("Role").setRequired(true)),

  new SlashCommandBuilder()
    .setName("banlist").setDescription("List all banned users")
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers),

  new SlashCommandBuilder()
    .setName("antinuke").setDescription("Toggle anti-nuke protection")
    .addBooleanOption((o) => o.setName("enabled").setDescription("Enable or disable").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("whitelist").setDescription("Manage anti-nuke whitelist")
    .addStringOption((o) => o.setName("action").setDescription("Add or remove").setRequired(true)
      .addChoices({ name: "add", value: "add" }, { name: "remove", value: "remove" }))
    .addUserOption((o) => o.setName("user").setDescription("User").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("addreact").setDescription("Add a reaction trigger")
    .addStringOption((o) => o.setName("trigger").setDescription("Keyword").setRequired(true))
    .addStringOption((o) => o.setName("emoji").setDescription("Emoji to react with").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("removereact").setDescription("Remove a reaction trigger")
    .addStringOption((o) => o.setName("trigger").setDescription("Keyword to remove").setRequired(true))
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  new SlashCommandBuilder()
    .setName("listreacts").setDescription("List all reaction triggers")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
].map((c) => c.toJSON());

// ─── Interaction router ───────────────────────────────────────────────────────

async function handleWelcome(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const sub = i.options.getSubcommand();
  const cfg = getGuildConfig(i.guildId!);
  const w = cfg.welcome;

  if (sub === "channel") {
    w.channelId = i.options.getChannel("channel", true).id;
    await i.reply({ embeds: [okEmbed("Welcome Channel Set", `<#${w.channelId}>`)], ephemeral: true });
  } else if (sub === "message") {
    w.message = i.options.getString("text", true);
    await i.reply({ embeds: [okEmbed("Welcome Message Updated", `\`\`\`${w.message}\`\`\``)], ephemeral: true });
  } else if (sub === "color") {
    const hex = i.options.getString("hex", true).replace("#", "");
    const n = parseInt(hex, 16);
    if (isNaN(n)) { await i.reply({ embeds: [errEmbed("Invalid hex")], ephemeral: true }); return; }
    w.color = n;
    await i.reply({ embeds: [okEmbed("Color Updated", `**#${hex.toUpperCase()}**`)], ephemeral: true });
  } else if (sub === "banner") {
    const url = i.options.getString("url", true);
    w.bannerUrl = url.toLowerCase() === "none" ? null : url;
    await i.reply({ embeds: [okEmbed("Banner Updated", w.bannerUrl ? "Set." : "Removed.")], ephemeral: true });
  } else if (sub === "toggle") {
    w.useEmbed = i.options.getBoolean("embed", true);
    await i.reply({ embeds: [okEmbed(`Embed ${w.useEmbed ? "Enabled" : "Disabled"}`)], ephemeral: true });
  } else if (sub === "vars") {
    await i.reply({ embeds: [infoEmbed("Welcome Variables", WELCOME_VARS)], ephemeral: true });
  } else if (sub === "test") {
    const member = i.guild!.members.cache.get(i.user.id)!;
    const text = parseVars(w.message, member);
    if (!w.useEmbed) { await i.reply({ content: `**Preview:**\n${text}`, ephemeral: true }); return; }
    const embed = new EmbedBuilder().setColor(w.color).setDescription(text).setTimestamp();
    if (w.showAvatar) {
      embed.setThumbnail(i.user.displayAvatarURL({ size: 256 }));
      embed.setAuthor({ name: i.user.tag, iconURL: i.user.displayAvatarURL({ size: 64 }) });
    }
    if (w.bannerUrl) embed.setImage(w.bannerUrl);
    embed.setFooter({ text: `${i.guild!.name} • Member #${i.guild!.memberCount}` });
    await i.reply({ content: "**Preview:**", embeds: [embed], ephemeral: true });
  }
}

async function handleGiveaway(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const sub = i.options.getSubcommand();

  if (sub === "start") {
    const durationMs = parseDuration(i.options.getString("duration", true));
    if (!durationMs) { await i.reply({ embeds: [errEmbed("Invalid duration", "Use: 10s, 5m, 1h, 2d")], ephemeral: true }); return; }
    const channelId = i.options.getChannel("channel")?.id ?? i.channelId;
    const channel = await i.guild?.channels.fetch(channelId) as TextChannel | null;
    if (!channel) { await i.reply({ embeds: [errEmbed("Channel not found")], ephemeral: true }); return; }
    await i.reply({ embeds: [okEmbed("Giveaway Started!", `🎉 In <#${channelId}>`)], ephemeral: true });
    await startGiveaway(getClient(), channel, {
      guildId: i.guildId!, prize: i.options.getString("prize", true),
      winnersCount: i.options.getInteger("winners", true), durationMs, hostId: i.user.id,
    });
  } else if (sub === "end") {
    const g = giveaways.get(i.options.getString("message_id", true));
    if (!g) { await i.reply({ embeds: [errEmbed("Giveaway not found")], ephemeral: true }); return; }
    if (g.ended) { await i.reply({ embeds: [errEmbed("Already ended")], ephemeral: true }); return; }
    await i.reply({ embeds: [okEmbed("Ending…")], ephemeral: true });
    await endGiveaway(getClient(), g, false);
  } else if (sub === "reroll") {
    const g = giveaways.get(i.options.getString("message_id", true));
    if (!g) { await i.reply({ embeds: [errEmbed("Giveaway not found")], ephemeral: true }); return; }
    await i.reply({ embeds: [okEmbed("Rerolling…")], ephemeral: true });
    await endGiveaway(getClient(), g, true);
  } else if (sub === "list") {
    const active = [...giveaways.values()].filter((g) => !g.ended && g.guildId === i.guildId);
    if (!active.length) { await i.reply({ embeds: [infoEmbed("No active giveaways.")], ephemeral: true }); return; }
    await i.reply({
      embeds: [infoEmbed(`🎉 Active Giveaways (${active.length})`,
        active.map((g) => `**${g.prize}** — <#${g.channelId}> — ends <t:${Math.floor(g.endTime / 1000)}:R>`).join("\n"))],
      ephemeral: true,
    });
  }
}

async function handleDmAll(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const message = i.options.getString("message", true);
  if (!i.guild) { await i.reply({ embeds: [errEmbed("Server only")], ephemeral: true }); return; }
  await i.deferReply({ ephemeral: true });
  try {
    const members = await i.guild.members.fetch();
    const humans: GuildMember[] = [];
    members.forEach((m) => { if (!m.user.bot) humans.push(m); });
    await i.editReply({ embeds: [infoEmbed(`📨 Sending to ${humans.length} members…`)] });
    let ok = 0, fail = 0;
    for (const m of humans) {
      try { await m.send(message); ok++; } catch { fail++; }
      await new Promise((r) => setTimeout(r, 500));
    }
    await i.editReply({ embeds: [okEmbed("Done!").addFields({ name: "✅ Sent", value: String(ok), inline: true }, { name: "❌ Failed", value: String(fail), inline: true })] });
  } catch (err) { await i.editReply({ embeds: [errEmbed("Failed", String(err))] }); }
}

async function dispatchInteraction(i: ChatInputCommandInteraction) {
  switch (i.commandName) {
    case "dmall":          return handleDmAll(i);
    case "rename-channel": return handleRenameChannel(i);
    case "setprefix":      return handleSetPrefix(i);
    case "noprefix":       return handleNoPrefix(i);
    case "setlog":         return handleSetLog(i);
    case "welcome":        return handleWelcome(i);
    case "giveaway":       return handleGiveaway(i);
    case "antinuke":       return handleAntiNuke(i);
    case "whitelist":      return handleWhitelist(i);
    case "addreact":       return handleAddReact(i);
    case "removereact":    return handleRemoveReact(i);
    case "listreacts":     return handleListReacts(i);
    case "ban":            return handleBan(i);
    case "unban":          return handleUnban(i);
    case "kick":           return handleKick(i);
    case "mute":           return handleMute(i);
    case "unmute":         return handleUnmute(i);
    case "warn":           return handleWarn(i);
    case "warnings":       return handleWarnings(i);
    case "clearwarns":     return handleClearWarns(i);
    case "purge":          return handlePurge(i);
    case "lock":           return handleLock(i);
    case "unlock":         return handleUnlock(i);
    case "slowmode":       return handleSlowmode(i);
    case "lockdown":       return handleLockdown(i);
    case "unlockdown":     return handleUnlockdown(i);
    case "role":           return handleRole(i);
    case "nick":           return handleNick(i);
    case "serverinfo":     return handleServerInfo(i);
    case "userinfo":       return handleUserInfo(i);
    case "roleinfo":       return handleRoleInfo(i);
    case "banlist":        return handleBanlist(i);
  }
}

// ─── Simple owner-only handlers ───────────────────────────────────────────────

async function handleRenameChannel(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const ch = i.options.getChannel("channel", true);
  const name = i.options.getString("name", true);
  try {
    const gch = await i.guild?.channels.fetch(ch.id);
    if (!gch || !("setName" in gch)) { await i.reply({ embeds: [errEmbed("Invalid channel")], ephemeral: true }); return; }
    const old = gch.name;
    await (gch as TextChannel).setName(name);
    await i.reply({ embeds: [okEmbed("Renamed", `**${old}** → **${name}**`)], ephemeral: true });
  } catch (err) { await i.reply({ embeds: [errEmbed("Failed", String(err))], ephemeral: true }); }
}

async function handleSetPrefix(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const cfg = getGuildConfig(i.guildId!);
  cfg.prefix = i.options.getString("prefix", true);
  await i.reply({ embeds: [okEmbed("Prefix Updated", `\`${cfg.prefix}\``)], ephemeral: true });
}

async function handleNoPrefix(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const cfg = getGuildConfig(i.guildId!);
  cfg.noPrefix = i.options.getBoolean("enabled", true);
  await i.reply({ embeds: [okEmbed(`No-Prefix ${cfg.noPrefix ? "Enabled" : "Disabled"}`)], ephemeral: true });
}

async function handleSetLog(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  getGuildConfig(i.guildId!).logChannelId = i.options.getChannel("channel", true).id;
  await i.reply({ embeds: [okEmbed("Log Channel Set", `<#${getGuildConfig(i.guildId!).logChannelId}>`)], ephemeral: true });
}

async function handleAntiNuke(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const enabled = i.options.getBoolean("enabled", true);
  getGuildConfig(i.guildId!).antinukeEnabled = enabled;
  await i.reply({ embeds: [okEmbed(`Anti-Nuke ${enabled ? "Enabled 🛡️" : "Disabled"}`)], ephemeral: true });
}

async function handleWhitelist(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const action = i.options.getString("action", true) as "add" | "remove";
  const user = i.options.getUser("user", true);
  const wl = getGuildConfig(i.guildId!).whitelist;
  if (action === "add") { wl.add(user.id); await i.reply({ embeds: [okEmbed("Whitelisted", `${user.tag} is now exempt.`)], ephemeral: true }); }
  else { wl.delete(user.id); await i.reply({ embeds: [okEmbed("Removed", `${user.tag} is no longer exempt.`)], ephemeral: true }); }
}

async function handleAddReact(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const trigger = i.options.getString("trigger", true).toLowerCase();
  const emoji = i.options.getString("emoji", true);
  getGuildConfig(i.guildId!).reactTriggers.set(trigger, emoji);
  await i.reply({ embeds: [okEmbed("React Trigger Added", `\`${trigger}\` → ${emoji}`)], ephemeral: true });
}

async function handleRemoveReact(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const trigger = i.options.getString("trigger", true).toLowerCase();
  const cfg = getGuildConfig(i.guildId!);
  if (!cfg.reactTriggers.has(trigger)) { await i.reply({ embeds: [errEmbed("Not found")], ephemeral: true }); return; }
  cfg.reactTriggers.delete(trigger);
  await i.reply({ embeds: [okEmbed("Removed", `\`${trigger}\` deleted`)], ephemeral: true });
}

async function handleListReacts(i: ChatInputCommandInteraction) {
  if (await rejectNonOwner(i)) return;
  const entries = [...getGuildConfig(i.guildId!).reactTriggers.entries()];
  await i.reply({ embeds: [infoEmbed("⚡ Reaction Triggers", entries.length ? entries.map(([t, e]) => `\`${t}\` → ${e}`).join("\n") : "None set.")], ephemeral: true });
}

// ─── Message handler (no-prefix + react triggers) ────────────────────────────

const TEXT_CMDS = ["dmall", "setprefix", "noprefix", "antinuke", "rename", "setlog"];

async function handleMessage(message: Message) {
  if (message.author.bot || !message.guild) return;
  const cfg = getGuildConfig(message.guild.id);

  // React triggers — run for everyone
  const lower = message.content.toLowerCase();
  for (const [trigger, emoji] of cfg.reactTriggers) {
    if (lower.includes(trigger)) await message.react(emoji).catch(() => null);
  }

  if (!isOwner(message.author.id)) return;

  let cmd: string | undefined;
  let args: string[];

  if (cfg.noPrefix) {
    const parts = message.content.trim().split(/\s+/);
    const first = parts[0]?.toLowerCase();
    if (!first || !TEXT_CMDS.includes(first)) return;
    cmd = first; args = parts.slice(1);
  } else {
    if (!message.content.startsWith(cfg.prefix)) return;
    const parts = message.content.slice(cfg.prefix.length).trim().split(/\s+/);
    cmd = parts.shift()?.toLowerCase(); args = parts;
  }

  if (!cmd) return;
  const guild = message.guild;

  if (cmd === "dmall") {
    const text = args.join(" ");
    if (!text) { await message.reply("Usage: `dmall <message>`"); return; }
    const members = await guild.members.fetch();
    const humans: GuildMember[] = [];
    members.forEach((m) => { if (!m.user.bot) humans.push(m); });
    const status = await message.reply(`📨 Sending to **${humans.length}** members…`);
    let ok = 0, fail = 0;
    for (const m of humans) { try { await m.send(text); ok++; } catch { fail++; } await new Promise((r) => setTimeout(r, 500)); }
    await status.edit(`✅ **${ok}** sent, **${fail}** failed.`);
  } else if (cmd === "setprefix") {
    if (!args[0]) { await message.reply("Usage: `setprefix <new>`"); return; }
    cfg.prefix = args[0]; await message.reply(`✅ Prefix → \`${args[0]}\``);
  } else if (cmd === "noprefix") {
    cfg.noPrefix = args[0]?.toLowerCase() === "on";
    await message.reply(`✅ No-prefix ${cfg.noPrefix ? "enabled" : "disabled"}.`);
  } else if (cmd === "antinuke") {
    cfg.antinukeEnabled = args[0]?.toLowerCase() === "on";
    await message.reply(`🛡️ Anti-nuke ${cfg.antinukeEnabled ? "enabled" : "disabled"}.`);
  } else if (cmd === "rename") {
    const id = args[0]?.replace(/[<#>]/g, "");
    const name = args.slice(1).join("-");
    if (!id || !name) { await message.reply("Usage: `rename #channel new-name`"); return; }
    const ch = await guild.channels.fetch(id).catch(() => null);
    if (!ch || !("setName" in ch)) { await message.reply("Channel not found."); return; }
    const old = ch.name;
    await (ch as TextChannel).setName(name);
    await message.reply(`✅ **${old}** → **${name}**`);
  } else if (cmd === "setlog") {
    const id = args[0]?.replace(/[<#>]/g, "");
    if (!id) { await message.reply("Usage: `setlog #channel`"); return; }
    cfg.logChannelId = id; await message.reply(`✅ Log channel → <#${id}>`);
  }
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

async function registerCommands(token: string, clientId: string, guildIds: string[]) {
  const rest = new REST().setToken(token);
  for (const guildId of guildIds) {
    try {
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: COMMANDS });
      logger.info({ guildId }, `Registered ${COMMANDS.length} commands`);
    } catch (err) { logger.warn({ err, guildId }, "Failed to register commands"); }
  }
}

export function getClient(): Client {
  if (!clientInstance) {
    clientInstance = new Client({
      intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
      ],
    });
  }
  return clientInstance;
}

export async function startBot(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) throw new Error("DISCORD_BOT_TOKEN environment variable is required");

  const c = getClient();

  c.on("interactionCreate", async (interaction) => {
    if (!interaction.isChatInputCommand()) return;
    try {
      await dispatchInteraction(interaction as ChatInputCommandInteraction);
    } catch (err) {
      logger.error({ err, command: (interaction as ChatInputCommandInteraction).commandName }, "Command error");
    }
  });

  c.on("messageCreate", (msg) => { void handleMessage(msg); });

  registerAntiNuke(c);
  registerWelcomer(c);

  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Login timed out after 15s")), 15000);
    c.once("clientReady", async (ready) => {
      clearTimeout(timeout);
      try {
        await ready.application.fetch();
        const owner = ready.application.owner;
        if (owner && "id" in owner) ownerId = owner.id;
      } catch { logger.warn("Could not fetch application owner"); }
      logger.info({ user: ready.user.tag, ownerId, guilds: ready.guilds.cache.size }, "Bot ready ✅");
      resolve();
    });
    c.once("error", (err) => { clearTimeout(timeout); reject(err); });
  });

  await c.login(token);

  const guildIds = c.guilds.cache.map((g: Guild) => g.id);
  if (guildIds.length) await registerCommands(token, c.user!.id, guildIds);
}
