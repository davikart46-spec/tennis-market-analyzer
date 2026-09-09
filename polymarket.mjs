const SEARCH_URL = "https://gamma-api.polymarket.com/public-search";
const BOOK_URL = "https://clob.polymarket.com/book";

export function normalizeName(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function surname(value) {
  return normalizeName(value).split(" ").filter(Boolean).at(-1) ?? "";
}

function parseArray(value) {
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value ?? "[]"); } catch { return []; }
}

function isMatchWinnerMarket(market) {
  const text = normalizeName(`${market.question ?? ""} ${market.groupItemTitle ?? ""} ${market.sportsMarketType ?? ""}`);
  if (/set 1|first set|1st set|handicap|spread|total|over|under|games/.test(text)) return false;
  return !market.closed && market.active !== false && market.acceptingOrders !== false;
}

function eventMatchScore(event, firstPlayer, secondPlayer) {
  const title = normalizeName(event.title);
  const first = surname(firstPlayer);
  const second = surname(secondPlayer);
  return (title.includes(first) ? 1 : 0) + (title.includes(second) ? 1 : 0);
}

function eventStartMs(event) {
  for (const value of [event.startDate, event.startTime, event.eventDate, event.endDate]) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export async function findTennisEvent(firstPlayer, secondPlayer, expectedStartMs = null) {
  const query = `${surname(firstPlayer)} ${surname(secondPlayer)}`;
  const url = new URL(SEARCH_URL);
  url.searchParams.set("q", query);
  url.searchParams.set("events_status", "active");
  url.searchParams.set("keep_closed_markets", "0");
  url.searchParams.set("limit_per_type", "20");
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Polymarket search: HTTP ${response.status}`);
  const body = await response.json();
  const events = (body.events ?? [])
    .filter((event) => eventMatchScore(event, firstPlayer, secondPlayer) === 2)
    .filter((event) => {
      if (!Number.isFinite(expectedStartMs)) return true;
      const listedStartMs = eventStartMs(event);
      return Number.isFinite(listedStartMs) && Math.abs(listedStartMs - expectedStartMs) <= 36 * 60 * 60 * 1000;
    })
    .sort((a, b) => Number(b.liquidity ?? 0) - Number(a.liquidity ?? 0));
  return events[0] ?? null;
}

function outcomeIndexFor(market, player) {
  const outcomes = parseArray(market.outcomes);
  const target = surname(player);
  let index = outcomes.findIndex((outcome) => normalizeName(outcome).includes(target));
  if (index >= 0) return index;
  if (outcomes.map(normalizeName).includes("yes") && normalizeName(market.question).includes(target)) {
    return outcomes.map(normalizeName).indexOf("yes");
  }
  return -1;
}

async function getBook(tokenId) {
  const url = new URL(BOOK_URL);
  url.searchParams.set("token_id", tokenId);
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Polymarket book: HTTP ${response.status}`);
  const book = await response.json();
  const asks = (book.asks ?? []).map((item) => Number(item.price)).filter(Number.isFinite);
  const bids = (book.bids ?? []).map((item) => Number(item.price)).filter(Number.isFinite);
  return {
    askPrice: asks.length ? Math.min(...asks) : null,
    bidPrice: bids.length ? Math.max(...bids) : null,
  };
}

export async function quotePlayer(event, player) {
  const markets = (event.markets ?? []).filter(isMatchWinnerMarket);
  const candidates = markets.map((market) => ({ market, outcomeIndex: outcomeIndexFor(market, player) }))
    .filter(({ outcomeIndex }) => outcomeIndex >= 0)
    .sort((a, b) => Number(b.market.liquidityNum ?? b.market.liquidity ?? 0) - Number(a.market.liquidityNum ?? a.market.liquidity ?? 0));
  const selected = candidates[0];
  if (!selected) return null;
  const tokens = parseArray(selected.market.clobTokenIds);
  const tokenId = tokens[selected.outcomeIndex];
  if (!tokenId) return null;
  const book = await getBook(tokenId);
  if (!(book.askPrice > 0 && book.askPrice < 1 && book.bidPrice >= 0)) return null;
  return {
    ...book,
    marketId: String(selected.market.id),
    outcomeIndex: selected.outcomeIndex,
    liquidity: Number(selected.market.liquidityNum ?? selected.market.liquidity ?? event.liquidity ?? 0),
    tokenId,
  };
}

export async function resolvedMarket(marketId, outcomeIndex) {
  const response = await fetch(`https://gamma-api.polymarket.com/markets/${marketId}`, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) return null;
  const market = await response.json();
  if (!market.closed) return null;
  const prices = parseArray(market.outcomePrices).map(Number);
  const price = prices[outcomeIndex];
  if (price >= 0.99) return { won: true, closingPrice: price };
  if (price <= 0.01) return { won: false, closingPrice: price };
  return null;
}
