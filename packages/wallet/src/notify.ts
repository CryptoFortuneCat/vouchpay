// Owner alerts via a Discord webhook (DISCORD_WEBHOOK_URL). No-op when unset.
export async function notify(title: string, lines: string[], link?: string, color = 0xd29922) {
  const url = process.env.DISCORD_WEBHOOK_URL;
  if (!url) return false;
  const body = { username: "VouchPay", embeds: [{ title, description: lines.join("\n") + (link ? `\n\n[Open VouchPay →](${link})` : ""), color }] };
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return !!r?.ok;
}
