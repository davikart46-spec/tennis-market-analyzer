import { evaluateSnapshot, settleSignal } from "./engine.mjs";
import { replaySnapshots } from "./replay-data.mjs";
import { resolveSignal, saveSignal, sendTelegram, telegramText } from "./adapters.mjs";
import { consensusForMatch, fixtureStartMs, getTennisWindow, selectPreliveFixtures } from "./tennis.mjs";
import { findTennisEvent, quotePlayer, resolvedMarket } from "./polymarket.mjs";

const bool = (value, fallback) => value === undefined ? fallback : value.toLowerCase() === "true";
const number = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const config = {
  stake: number(process.env.PAPER_STAKE_USD, 100),
  minNetEdge: number(process.env.MIN_NET_EDGE, .04),
  maxSpread: number(process.env.MAX_SPREAD, .03),
  maxDataAgeMs: number(process.env.MAX_DATA_AGE_MS, 30_000),
  slippageBuffer: number(process.env.SLIPPAGE_BUFFER, .01),
  minLiquidity: number(process.env.MIN_LIQUIDITY_USD, 5_000),
  entryWindowMin: number(process.env.TENNIS_ENTRY_WINDOW_MIN, 30),
  entryWindowMax: number(process.env.TENNIS_ENTRY_WINDOW_MAX, 180),
  pollIntervalMs: Math.max(60_000, number(process.env.TENNIS_POLL_INTERVAL_MS, 300_000)),
  dryRun: bool(process.env.DRY_RUN, true),
  apiTennisKey: process.env.API_TENNIS_KEY,
  telegramToken: process.env.TELEGRAM_BOT_TOKEN,
  telegramChatId: process.env.TELEGRAM_CHAT_ID,
  dashboardUrl: process.env.DASHBOARD_INGEST_URL,
  sitesBypassToken: process.env.SITES_BYPASS_TOKEN,
};

const pending = new Map();
let cycleRunning = false;

async function discoverChatId() {
  if (!config.telegramToken || config.telegramChatId) return;
  const response = await fetch(`https://api.telegram.org/bot${config.telegramToken}/getUpdates`);
  if (!response.ok) throw new Error(`Telegram getUpdates: ${response.status}`);
  const data = await response.json();
  const chat = data.result?.at(-1)?.message?.chat;
  if (chat?.id) console.log(`TELEGRAM_CHAT_ID encontrado: ${chat.id} (${chat.title ?? chat.username ?? chat.first_name ?? "chat"})`);
  else console.log("TELEGRAM_CHAT_ID ainda não encontrado. Envie /start no grupo e reinicie o serviço.");
}

async function publishDecision(decision, quote) {
  if (!decision.accepted) return false;
  const saved = await saveSignal(decision.signal, config);
  if (!saved.duplicate) await sendTelegram(telegramText(decision.signal, decision.economics.evPct), config);
  pending.set(decision.signal.externalId, {
    signal: decision.signal,
    marketId: quote.marketId,
    outcomeIndex: quote.outcomeIndex,
  });
  return !saved.duplicate;
}

async function analyzeFixture(fixture, allOdds, nowMs) {
  const consensus = consensusForMatch(allOdds, fixture.event_key);
  if (!consensus) return 0;
  const startMs = fixtureStartMs(fixture);
  const event = await findTennisEvent(fixture.event_first_player, fixture.event_second_player, startMs);
  if (!event) return 0;

  const minutes = Math.max(0, Math.round((startMs - nowMs) / 60_000));
  const sides = [
    { key:"first", player:fixture.event_first_player, playerKey:fixture.first_player_key, probability:consensus.homeProbability },
    { key:"second", player:fixture.event_second_player, playerKey:fixture.second_player_key, probability:consensus.awayProbability },
  ];
  let published = 0;
  for (const side of sides) {
    const quoteStartedAt = Date.now();
    const quote = await quotePlayer(event, side.player);
    if (!quote || quote.liquidity < config.minLiquidity) continue;
    const receivedAt = Date.now();
    const snapshot = {
      id: `tennis-${fixture.event_key}-${side.playerKey ?? side.key}`,
      sport: "Tennis",
      competition: `${fixture.tournament_name ?? "Torneio"}${fixture.tournament_round ? ` • ${fixture.tournament_round}` : ""}`,
      event: `${fixture.event_first_player} x ${fixture.event_second_player}`,
      market: "Vencedor da partida",
      selection: `${side.player} vence`,
      gameState: `Pré-live • começa em aproximadamente ${minutes} min`,
      bidPrice: quote.bidPrice,
      askPrice: quote.askPrice,
      fairProbability: side.probability,
      confidence: consensus.confidence,
      occurredAt: quoteStartedAt,
      receivedAt,
      processingMs: 0,
      marketSuspended: false,
      startsAt: new Date(startMs).toISOString(),
      source: "Polymarket + consenso sem margem API-Tennis",
      sourceMarketId: quote.marketId,
      sourceOutcomeIndex: quote.outcomeIndex,
      liquidity: quote.liquidity,
      referenceBooks: consensus.bookCount,
      reason: `Consenso sem margem de ${consensus.bookCount} casas; dispersão ${(consensus.dispersion * 100).toFixed(1)} p.p.`,
    };
    const decision = evaluateSnapshot(snapshot, config);
    if (await publishDecision(decision, quote)) published++;
  }
  return published;
}

async function settlePending() {
  for (const [id, item] of pending) {
    try {
      const result = await resolvedMarket(item.marketId, item.outcomeIndex);
      if (!result) continue;
      await resolveSignal(settleSignal(item.signal, result.won, result.closingPrice, null), config);
      pending.delete(id);
      console.log(`Sinal liquidado: ${id} (${result.won ? "green" : "red"}).`);
    } catch (error) {
      console.error(`Falha ao liquidar ${id}:`, error.message);
    }
  }
}

async function runTennisCycle() {
  if (cycleRunning) return;
  cycleRunning = true;
  try {
    if (!config.apiTennisKey) {
      console.log("API_TENNIS_KEY ausente; aguardando configuração.");
      return;
    }
    const nowMs = Date.now();
    const { fixtures, odds, oddsMode } = await getTennisWindow(
      config.apiTennisKey,
      new Date(nowMs),
      config.entryWindowMin,
      config.entryWindowMax,
    );
    const candidates = selectPreliveFixtures(fixtures, nowMs, config.entryWindowMin, config.entryWindowMax).slice(0, 30);
    let published = 0;
    for (const fixture of candidates) {
      try { published += await analyzeFixture(fixture, odds, nowMs); }
      catch (error) { console.error(`Falha no evento ${fixture.event_key}:`, error.message); }
    }
    await settlePending();
    console.log(`Ciclo Tennis: ${candidates.length} candidatos; ${published} novos sinais; ${pending.size} pendentes; odds=${oddsMode}.`);
  } catch (error) {
    console.error("Falha no ciclo Tennis:", error.message);
  } finally {
    cycleRunning = false;
  }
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

console.log("PolyEdge Tennis iniciado em modo paper pré-live.");
console.log(`DRY_RUN=${config.dryRun}; API Tennis=${config.apiTennisKey ? "configurada" : "aguardando"}; janela=${config.entryWindowMin}-${config.entryWindowMax}min.`);
await discoverChatId();
if (bool(process.env.RUN_REPLAY_ON_START, false)) await runReplayOnce();
await runTennisCycle();
setInterval(runTennisCycle, config.pollIntervalMs);
