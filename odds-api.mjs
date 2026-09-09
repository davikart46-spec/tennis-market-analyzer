const BASE_URL = "https://api.the-odds-api.com/v4";
const sportsCache = { at:0, data:[] };
const eventOddsCache = new Map();

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function apiRequest(path, apiKey, params = {}) {
  if (!apiKey) throw new Error("THE_ODDS_API_KEY não configurada");
  const url = new URL(`${BASE_URL}${path}`);
  url.searchParams.set("apiKey", apiKey);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, { signal:AbortSignal.timeout(20_000) });
  let body;
  try { body = await response.json(); } catch { body = null; }
  if (!response.ok) {
    const detail = body?.error_code ?? body?.message ?? `HTTP ${response.status}`;
    throw new Error(`The Odds API: ${detail}`);
  }
  return {
    data: body,
    remaining: Number(response.headers.get("x-requests-remaining")),
  };
}

async function tennisSports(apiKey) {
  if (Date.now() - sportsCache.at < 6 * 60 * 60 * 1000 && sportsCache.data.length) return sportsCache.data;
  const { data } = await apiRequest("/sports/", apiKey);
  sportsCache.at = Date.now();
  sportsCache.data = (Array.isArray(data) ? data : []).filter((sport) =>
    String(sport.group).toLowerCase() === "tennis" && !sport.has_outrights
  );
  return sportsCache.data;
}

export async function getTennisCandidates(apiKey, nowMs, minMinutes, maxMinutes) {
  const sports = await tennisSports(apiKey);
  // The Odds API accepts ISO 8601 here, but rejects fractional seconds.
  const apiTimestamp = (value) => new Date(value).toISOString().replace(/\.\d{3}Z$/, "Z");
  const commenceTimeFrom = apiTimestamp(nowMs + minMinutes * 60_000);
  const commenceTimeTo = apiTimestamp(nowMs + maxMinutes * 60_000);
  const lists = await Promise.all(sports.map(async (sport) => {
    const { data } = await apiRequest(`/sports/${sport.key}/events`, apiKey, {
      dateFormat:"iso",
      commenceTimeFrom,
      commenceTimeTo,
    });
    return (Array.isArray(data) ? data : []).map((event) => ({ ...event, competition:event.sport_title ?? sport.title }));
  }));
  const unique = new Map();
  for (const event of lists.flat()) unique.set(event.id, event);
  return {
    events: [...unique.values()].sort((a, b) => Date.parse(a.commence_time) - Date.parse(b.commence_time)),
    sportCount: sports.length,
  };
}

export async function getEventOdds(apiKey, event) {
  if (eventOddsCache.has(event.id)) return eventOddsCache.get(event.id);
  const response = await apiRequest(`/sports/${event.sport_key}/events/${event.id}/odds`, apiKey, {
    regions:"eu",
    markets:"h2h",
    oddsFormat:"decimal",
    dateFormat:"iso",
  });
  const value = { event:response.data, remaining:response.remaining };
  eventOddsCache.set(event.id, value);
  return value;
}

export function consensusForOddsEvent(event) {
  const firstPlayer = event.home_team;
  const secondPlayer = event.away_team;
  const probabilities = [];
  for (const bookmaker of event.bookmakers ?? []) {
    const market = (bookmaker.markets ?? []).find((item) => item.key === "h2h");
    const firstOdd = Number(market?.outcomes?.find((item) => item.name === firstPlayer)?.price);
    const secondOdd = Number(market?.outcomes?.find((item) => item.name === secondPlayer)?.price);
    if (!(firstOdd > 1.01 && secondOdd > 1.01 && firstOdd < 100 && secondOdd < 100)) continue;
    const rawFirst = 1 / firstOdd;
    const rawSecond = 1 / secondOdd;
    probabilities.push(rawFirst / (rawFirst + rawSecond));
  }
  if (probabilities.length < 3) return null;
  const firstProbability = median(probabilities);
  const dispersion = median(probabilities.map((value) => Math.abs(value - firstProbability)));
  return {
    firstProbability,
    secondProbability: 1 - firstProbability,
    bookCount: probabilities.length,
    dispersion,
    confidence: Math.max(50, Math.min(92, Math.round(58 + probabilities.length * 4 - dispersion * 250))),
  };
}
