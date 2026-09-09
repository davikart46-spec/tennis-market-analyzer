import test from "node:test";
import assert from "node:assert/strict";
import { consensusForOddsEvent } from "./odds-api.mjs";

test("retira a margem e cria consenso de odds de tênis", () => {
  const event = {
    home_team:"Jogador A",
    away_team:"Jogador B",
    bookmakers:[
      { markets:[{ key:"h2h", outcomes:[{ name:"Jogador A", price:1.80 }, { name:"Jogador B", price:2.05 }] }] },
      { markets:[{ key:"h2h", outcomes:[{ name:"Jogador A", price:1.85 }, { name:"Jogador B", price:2.00 }] }] },
      { markets:[{ key:"h2h", outcomes:[{ name:"Jogador A", price:1.82 }, { name:"Jogador B", price:2.02 }] }] },
    ],
  };
  const result = consensusForOddsEvent(event);
  assert.equal(result.bookCount, 3);
  assert.ok(result.firstProbability > .52 && result.firstProbability < .54);
  assert.ok(Math.abs(result.firstProbability + result.secondProbability - 1) < 1e-10);
});

test("exige pelo menos três casas válidas", () => {
  const event = { home_team:"A", away_team:"B", bookmakers:[] };
  assert.equal(consensusForOddsEvent(event), null);
});
