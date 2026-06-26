import { type Client, type GuildMember, EmbedBuilder, type TextChannel } from "discord.js";
import { getGuildConfig } from "./store";

export function parseVars(template: string, member: GuildMember): string {
  const guild = member.guild;
  return template
    .replace(/\{user\.mention\}/g, `<@${member.id}>`)
    .replace(/\{user\.tag\}/g, member.user.tag)
    .replace(/\{user\.id\}/g, member.id)
    .replace(/\{user\}/g, member.user.username)
    .replace(/\{server\.count\}/g, String(guild.memberCount))
    .replace(/\{server\.id\}/g, guild.id)
    .replace(/\{server\}/g, guild.name);
}

export const WELCOME_VARS = [
  "`{user}` — username",
  "`{user.mention}` — @mention",
  "`{user.tag}` — user#1234",
  "`{user.id}` — user ID",
  "`{server}` — server name",
  "`{server.count}` — member count",
  "`{server.id}` — server ID",
].join("\n");

export function registerWelcomer(client: Client) {
  client.on("guildMemberAdd", async (member) => {
    const cfg = getGuildConfig(member.guild.id);
    const w = cfg.welcome;
    if (!w.channelId) return;

    const channel = await client.channels.fetch(w.channelId).catch(() => null);
    if (!channel || !channel.isTextBased() || channel.isDMBased()) return;
    const tc = channel as TextChannel;
    const text = parseVars(w.message, member);

    if (!w.useEmbed) { await tc.send(text).catch(() => null); return; }

    const embed = new EmbedBuilder().setColor(w.color).setDescription(text).setTimestamp();
    if (w.showAvatar) {
      embed.setThumbnail(member.user.displayAvatarURL({ size: 256 }));
      embed.setAuthor({ name: member.user.tag, iconURL: member.user.displayAvatarURL({ size: 64 }) });
    }
    if (w.bannerUrl) embed.setImage(w.bannerUrl);
    embed.setFooter({ text: `${member.guild.name} • Member #${member.guild.memberCount}` });
    await tc.send({ embeds: [embed] }).catch(() => null);
  });
}
