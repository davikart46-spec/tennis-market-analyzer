export const DEFAULT_CONFIG = Object.freeze({
  stake: 100,
  feeRate: 0.05,
  minNetEdge: 0.04,
  maxSpread: 0.03,
  maxDataAgeMs: 2_000,
  slippageBuffer: 0.01,
});

export function polymarketFee(stake, price, feeRate = DEFAULT_CONFIG.feeRate) {
  if (!(price > 0 && price < 1) || stake <= 0) throw new Error("stake/price inválidos");
  const shares = stake / price;
  return shares * feeRate * price * (1 - price);
}

export function expectedValue({ stake, price, fairProbability, feeRate, slippageBuffer }) {
  const fee = polymarketFee(stake, price, feeRate);
  const slippage = stake * slippageBuffer;
  const grossWin = (stake / price) * (1 - price);
  const evUsd = fairProbability * grossWin - (1 - fairProbability) * stake - fee - slippage;
  return { fee, slippage, evUsd, evPct: evUsd / stake };
}

export function evaluateSnapshot(snapshot, overrides = {}) {
  const config = { ...DEFAULT_CONFIG, ...overrides };
  const spread = snapshot.askPrice - snapshot.bidPrice;
  const ageMs = snapshot.receivedAt - snapshot.occurredAt;
  const economics = expectedValue({
    stake: config.stake,
    price: snapshot.askPrice,
    fairProbability: snapshot.fairProbability,
    feeRate: config.feeRate,
    slippageBuffer: config.slippageBuffer,
  });
  const reasons = [];
  if (spread > config.maxSpread) reasons.push("spread acima do limite");
  if (ageMs > config.maxDataAgeMs) reasons.push("feed atrasado");
  if (economics.evPct < config.minNetEdge) reasons.push("EV líquido abaixo do filtro");
  if (snapshot.marketSuspended) reasons.push("mercado suspenso");

  const accepted = reasons.length === 0;
  const signaledAt = new Date(snapshot.receivedAt + snapshot.processingMs).toISOString();
  return {
    accepted,
    rejectionReasons: reasons,
    economics,
    signal: accepted ? {
      externalId: snapshot.id,
      mode: "paper",
      sport: snapshot.sport ?? "Tennis",
      competition: snapshot.competition,
      event: snapshot.event,
      market: snapshot.market ?? "Vencedor da partida",
      selection: snapshot.selection,
      gameState: snapshot.gameState ?? "Pre-live",
      entryPrice: snapshot.askPrice,
      maxPrice: Math.min(0.99, snapshot.askPrice + 0.02),
      fairProbability: snapshot.fairProbability,
      confidence: snapshot.confidence,
      stake: config.stake,
      fees: Number(economics.fee.toFixed(2)),
      slippage: Number(economics.slippage.toFixed(2)),
      latencyMs: ageMs + snapshot.processingMs,
      reason: `${snapshot.reason} EV líquido estimado: ${(economics.evPct * 100).toFixed(1)}%.`,
      occurredAt: new Date(snapshot.occurredAt).toISOString(),
      feedReceivedAt: new Date(snapshot.receivedAt).toISOString(),
      signaledAt,
      startsAt: snapshot.startsAt ?? null,
      source: snapshot.source ?? "Polymarket + consenso de casas",
      sourceMarketId: snapshot.sourceMarketId ?? null,
      sourceOutcomeIndex: snapshot.sourceOutcomeIndex ?? null,
      liquidity: snapshot.liquidity ?? null,
      spread: Number(spread.toFixed(4)),
      referenceBooks: snapshot.referenceBooks ?? null,
    } : null,
  };
}

export function settleSignal(signal, won, closingPrice, markout30s) {
  const grossWin = (signal.stake / signal.entryPrice) * (1 - signal.entryPrice);
  const pnl = won ? grossWin - signal.fees - signal.slippage : -signal.stake - signal.fees - signal.slippage;
  return {
    externalId: signal.externalId,
    result: won ? "green" : "red",
    pnl: Number(pnl.toFixed(2)),
    fees: signal.fees,
    slippage: signal.slippage,
    markout30s,
    closingPrice,
    resolvedAt: new Date().toISOString(),
  };
}
