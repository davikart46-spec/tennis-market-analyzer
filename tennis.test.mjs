import test from "node:test";
import assert from "node:assert/strict";
import { consensusForMatch, fixtureStartMs, isSupportedSingles, selectPreliveFixtures } from "./tennis.mjs";

const fixture = {
  event_key: "101",
  event_date: "2026-09-08",
  event_time: "15:00",
  event_type_type: "ATP Singles",
  tournament_round: "Round of 32",
  event_qualification: "False",
  event_live: "0",
  event_status: "",
};

test("aceita ATP/WTA simples e rejeita duplas/qualifying", () => {
  assert.equal(isSupportedSingles(fixture), true);
  assert.equal(isSupportedSingles({ ...fixture, event_type_type:"ATP Doubles" }), false);
  assert.equal(isSupportedSingles({ ...fixture, event_qualification:"True" }), false);
});

test("seleciona apenas a janela pré-live", () => {
  const now = Date.parse("2026-09-08T13:00:00Z");
  assert.equal(fixtureStartMs(fixture), Date.parse("2026-09-08T15:00:00Z"));
  assert.equal(selectPreliveFixtures([fixture], now, 30, 180).length, 1);
  assert.equal(selectPreliveFixtures([fixture], now, 130, 180).length, 0);
});

test("calcula consenso retirando a margem de cada casa", () => {
  const odds = { "101": { "Home/Away": {
    Home: { A:"1.80", B:"1.85", C:"1.82" },
    Away: { A:"2.05", B:"2.00", C:"2.02" },
  } } };
  const result = consensusForMatch(odds, "101");
  assert.equal(result.bookCount, 3);
  assert.ok(result.homeProbability > .52 && result.homeProbability < .54);
  assert.ok(Math.abs(result.homeProbability + result.awayProbability - 1) < 1e-10);
});

test("não cria consenso com menos de três casas", () => {
  const odds = { "101": { "Home/Away": { Home:{ A:"1.8" }, Away:{ A:"2.0" } } } };
  assert.equal(consensusForMatch(odds, "101"), null);
});
