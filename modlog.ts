import { type Client, EmbedBuilder, type TextChannel } from "discord.js";
import { getGuildConfig } from "./store";

export async function sendLog(client: Client, guildId: string, embed: EmbedBuilder): Promise<void> {
  const cfg = getGuildConfig(guildId);
  if (!cfg.logChannelId) return;
  try {
    const channel = await client.channels.fetch(cfg.logChannelId);
    if (!channel || !channel.isTextBased() || channel.isDMBased()) return;
    await (channel as TextChannel).send({ embeds: [embed] });
  } catch { /* channel may have been deleted */ }
}
