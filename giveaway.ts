import { type Client, EmbedBuilder, type TextChannel, type Message } from "discord.js";
import { giveaways, type Giveaway } from "./store";

const REACT = "🎉";

export function parseDuration(str: string): number | null {
  const match = str.match(/^(\d+)(s|m|h|d)$/i);
  if (!match) return null;
  const n = parseInt(match[1]);
  switch (match[2].toLowerCase()) {
    case "s": return n * 1000;
    case "m": return n * 60_000;
    case "h": return n * 3_600_000;
    case "d": return n * 86_400_000;
    default: return null;
  }
}

function formatTime(ms: number): string {
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  return `${Math.floor(h / 24)}d`;
}

export function giveawayEmbed(g: Giveaway, ended = false) {
  return new EmbedBuilder()
    .setColor(ended ? 0x636e72 : 0xf9ca24)
    .setTitle(`${REACT} ${ended ? "Giveaway Ended" : "Giveaway"} ${REACT}`)
    .setDescription([
      `**Prize:** ${g.prize}`,
      `**Winners:** ${g.winnersCount}`,
      `**Hosted by:** <@${g.hostId}>`,
      ended ? "**Status:** Ended" : `**Ends:** <t:${Math.floor(g.endTime / 1000)}:R>`,
      "",
      ended ? "" : `React with ${REACT} to enter!`,
    ].join("\n"))
    .setTimestamp(new Date(g.endTime))
    .setFooter(ended ? null : { text: `Ends in ${formatTime(g.endTime - Date.now())}` });
}

async function pickWinners(client: Client, g: Giveaway, count: number): Promise<string[]> {
  const channel = await client.channels.fetch(g.channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || channel.isDMBased()) return [];
  const msg = await (channel as TextChannel).messages.fetch(g.messageId).catch(() => null);
  if (!msg) return [];
  const reaction = msg.reactions.cache.get(REACT);
  if (!reaction) return [];
  const users = await reaction.users.fetch();
  const eligible = users.filter((u) => !u.bot && u.id !== client.user?.id).map((u) => u.id);
  return eligible.sort(() => Math.random() - 0.5).slice(0, Math.min(count, eligible.length));
}

export async function endGiveaway(client: Client, g: Giveaway, reroll = false): Promise<void> {
  g.ended = true;
  giveaways.set(g.messageId, g);

  const channel = await client.channels.fetch(g.channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || channel.isDMBased()) return;
  const tc = channel as TextChannel;
  const msg = await tc.messages.fetch(g.messageId).catch(() => null);
  const winners = await pickWinners(client, g, g.winnersCount);

  if (msg) await msg.edit({ embeds: [giveawayEmbed(g, true)] }).catch(() => null);

  if (winners.length === 0) {
    await tc.send({ embeds: [new EmbedBuilder().setColor(0xff4757).setDescription(`${REACT} **No valid entries** for **${g.prize}**.`)] });
    return;
  }

  const mention = winners.map((id) => `<@${id}>`).join(", ");
  await tc.send({
    content: mention,
    embeds: [new EmbedBuilder()
      .setColor(0x2ecc71)
      .setTitle(`${REACT} ${reroll ? "Giveaway Rerolled" : "Giveaway Winners"}`)
      .setDescription(`${reroll ? "Rerolled" : "Congratulations"} ${mention}! You won **${g.prize}**!`)
      .setTimestamp()],
  });
}

export function scheduleGiveaway(client: Client, g: Giveaway) {
  const delay = Math.max(0, g.endTime - Date.now());
  setTimeout(() => { void endGiveaway(client, g, false); }, delay);
}

export async function startGiveaway(
  client: Client,
  channel: TextChannel,
  opts: { guildId: string; prize: string; winnersCount: number; durationMs: number; hostId: string },
): Promise<Message> {
  const endTime = Date.now() + opts.durationMs;
  const partial = { channelId: channel.id, guildId: opts.guildId, prize: opts.prize, winnersCount: opts.winnersCount, endTime, hostId: opts.hostId, ended: false };
  const msg = await channel.send({ embeds: [giveawayEmbed({ ...partial, messageId: "pending" })] });
  await msg.react(REACT);
  const g: Giveaway = { ...partial, messageId: msg.id };
  giveaways.set(msg.id, g);
  scheduleGiveaway(client, g);
  await msg.edit({ embeds: [giveawayEmbed(g)] });
  return msg;
}
