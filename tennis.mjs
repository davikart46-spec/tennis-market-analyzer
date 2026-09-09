const BASE_URL = "https://api.api-tennis.com/tennis/";

function ymd(date) {
  return date.toISOString().slice(0, 10);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

async function apiTennis(method, apiKey, params = {}) {
  if (!apiKey) throw new Error("API_TENNIS_KEY não configurada");
  const url = new URL(BASE_URL);
  url.searchParams.set("method", method);
  url.searchParams.set("APIkey", apiKey);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`API Tennis ${method}: HTTP ${response.status}`);
  const body = await response.json();
  if (Number(body.success) !== 1) {
    const detail = [body.message, body.description, body.error_message, body.error_description, body.error]
      .filter((value) => typeof value === "string" || typeof value === "number")
      .join(" | ");
    throw new Error(`API Tennis ${method}: ${detail || "resposta inválida"}`);
  }
  return body.result;
}

export function isSupportedSingles(fixture) {
  const type = String(fixture.event_type_type ?? "");
  const round = String(fixture.tournament_round ?? "");
  const qualification = String(fixture.event_qualification ?? "").toLowerCase() === "true";
  return /\b(atp|wta)\b/i.test(type)
    && /singles/i.test(type)
    && !/doubles|challenger|itf|exhibition|junior/i.test(type)
    && !qualification
    && !/qualif/i.test(round);
}

export function fixtureStartMs(fixture) {
  const rawTime = String(fixture.event_time ?? "00:00");
  const time = /^\d{2}:\d{2}$/.test(rawTime) ? `${rawTime}:00` : rawTime;
  return Date.parse(`${fixture.event_date}T${time}Z`);
}

export function selectPreliveFixtures(fixtures, nowMs, minMinutes, maxMinutes) {
  return fixtures.filter((fixture) => {
    if (!isSupportedSingles(fixture)) return false;
    if (String(fixture.event_live) === "1" || String(fixture.event_status).toLowerCase() === "finished") return false;
    const minutes = (fixtureStartMs(fixture) - nowMs) / 60_000;
    return Number.isFinite(minutes) && minutes >= minMinutes && minutes <= maxMinutes;
  });
}

export async function getTennisWindow(apiKey, now = new Date(), minMinutes = 30, maxMinutes = 180) {
  const tomorrow = new Date(now.getTime() + 86_400_000);
  const dateParams = { date_start: ymd(now), date_stop: ymd(tomorrow) };
  const result = await apiTennis("get_fixtures", apiKey, { ...dateParams, timezone: "UTC" });
  const fixtures = Array.isArray(result) ? result : [];
  try {
    const odds = await apiTennis("get_odds", apiKey, dateParams);
    return { fixtures, odds: odds ?? {}, oddsMode:"date-range" };
  } catch (batchError) {
    const candidates = selectPreliveFixtures(fixtures, now.getTime(), minMinutes, maxMinutes).slice(0, 20);
    if (candidates.length === 0) return { fixtures, odds:{}, oddsMode:"no-candidates" };
    const odds = {};
    let successfulResponses = 0;
    for (const fixture of candidates) {
      try {
        const matchOdds = await apiTennis("get_odds", apiKey, { match_key:fixture.event_key });
        Object.assign(odds, matchOdds ?? {});
        successfulResponses++;
      } catch (error) {
        if (!error.message.endsWith(": 1")) throw error;
      }
    }
    if (successfulResponses === 0) throw batchError;
    return { fixtures, odds, oddsMode:"per-match-fallback" };
  }
}

export function consensusForMatch(allOdds, eventKey) {
  const match = allOdds?.[String(eventKey)] ?? allOdds?.[Number(eventKey)];
  const home = match?.["Home/Away"]?.Home ?? {};
  const away = match?.["Home/Away"]?.Away ?? {};
  const probabilities = [];
  for (const book of Object.keys(home)) {
    if (!(book in away)) continue;
    const homeOdd = Number(home[book]);
    const awayOdd = Number(away[book]);
    if (!(homeOdd > 1.01 && awayOdd > 1.01 && homeOdd < 100 && awayOdd < 100)) continue;
    const rawHome = 1 / homeOdd;
    const rawAway = 1 / awayOdd;
    probabilities.push(rawHome / (rawHome + rawAway));
  }
  if (probabilities.length < 3) return null;
  const homeProbability = median(probabilities);
  const deviations = probabilities.map((value) => Math.abs(value - homeProbability));
  const dispersion = median(deviations);
  return {
    homeProbability,
    awayProbability: 1 - homeProbability,
    bookCount: probabilities.length,
    dispersion,
    confidence: Math.max(50, Math.min(92, Math.round(58 + probabilities.length * 4 - dispersion * 250))),
  };
}

export function resolvedWinner(fixture) {
  if (String(fixture.event_status).toLowerCase() !== "finished") return null;
  if (fixture.event_winner === "First Player") return "first";
  if (fixture.event_winner === "Second Player") return "second";
  return null;
}
