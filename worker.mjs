import { evaluateSnapshot, settleSignal } from "./engine.mjs";
import { replaySnapshots } from "./replay-data.mjs";
import { resolveSignal, saveSignal, sendTelegram, telegramText } from "./adapters.mjs";

const bool = (value, fallback) => value === undefined ? fallback : value.toLowerCase() === "true";
const config = {
  stake: Number(process.env.PAPER_STAKE_USD ?? 100),
  minNetEdge: Number(process.env.MIN_NET_EDGE ?? .04),
  maxSpread: Number(process.env.MAX_SPREAD ?? .03),
  maxDataAgeMs: Number(process.env.MAX_DATA_AGE_MS ?? 2000),
  slippageBuffer: Number(process.env.SLIPPAGE_BUFFER ?? .01),
  dryRun: bool(process.env.DRY_RUN, true),
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_CHAT_ID,
  dashboardUrl: process.env.DASHBOARD_INGEST_URL,
  sitesBypassToken: process.env.SITES_BYPASS_TOKEN,
};

async function discoverChatId() {
  if (!config.telegramToken || config.telegramChatId) return;
  const response = await fetch(`https://api.telegram.org/bot${config.telegramToken}/getUpdates`);
  if (!response.ok) throw new Error(`Telegram getUpdates: ${response.status}`);
  const data = await response.json();
  const chat = data.result?.at(-1)?.message?.chat;
  if (chat?.id) console.log(`TELEGRAM_CHAT_ID encontrado: ${chat.id} (${chat.title ?? chat.username ?? chat.first_name ?? "chat"})`);
  else console.log("TELEGRAM_CHAT_ID ainda não encontrado. Envie /start no grupo e reinicie o serviço.");
}

async function runReplayOnce() {
  let accepted = 0;
  for (const original of replaySnapshots) {
    const snapshot = { ...original, id: `railway-${Date.now()}-${original.id}` };
    const decision = evaluateSnapshot(snapshot, config);
    if (!decision.accepted) continue;
    accepted++;
    await saveSignal(decision.signal, config);
    await sendTelegram(telegramText(decision.signal, decision.economics.evPct), config);
    await resolveSignal(settleSignal(decision.signal, snapshot.won, snapshot.closingPrice, snapshot.markout30s), config);
  }
  console.log(`Replay inicial concluído: ${accepted} sinais aceitos.`);
}

console.log("PolyEdge Bot iniciado em modo paper.");
console.log(`DRY_RUN=${config.dryRun}; GRID=${process.env.GRID_API_KEY ? "configurada" : "aguardando"}.`);
await discoverChatId();
if (bool(process.env.RUN_REPLAY_ON_START, false)) await runReplayOnce();

setInterval(() => {
  console.log(`heartbeat ${new Date().toISOString()} — aguardando feed GRID`);
}, 60_000);
