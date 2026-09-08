import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSnapshot, expectedValue, polymarketFee, settleSignal } from "./engine.mjs";

test("calcula taxa e EV líquido", () => {
  assert.equal(Number(polymarketFee(100, .5).toFixed(2)), 2.5);
  const result = expectedValue({ stake:100, price:.47, fairProbability:.56, feeRate:.05, slippageBuffer:.01 });
  assert.ok(result.evUsd > 15);
});

test("rejeita spread e feed atrasado", () => {
  const base = { id:"x", competition:"C", event:"A x B", selection:"A", gameState:"1-1", bidPrice:.40, askPrice:.46, fairProbability:.60, confidence:70, occurredAt:0, receivedAt:3000, processingMs:100, marketSuspended:false, reason:"teste" };
  const decision = evaluateSnapshot(base);
  assert.equal(decision.accepted, false);
  assert.deepEqual(decision.rejectionReasons.slice(0,2), ["spread acima do limite", "feed atrasado"]);
});

test("liquida green e red com stake fixa", () => {
  const signal = { externalId:"x", stake:100, entryPrice:.5, fees:2.5, slippage:1 };
  assert.equal(settleSignal(signal, true, 1, .6).pnl, 96.5);
  assert.equal(settleSignal(signal, false, 0, .4).pnl, -103.5);
});
