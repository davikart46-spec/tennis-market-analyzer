import test from "node:test";
import assert from "node:assert/strict";
import { normalizeName } from "./polymarket.mjs";

test("normaliza acentos e pontuação para casar nomes", () => {
  assert.equal(normalizeName("João Fonseca Jr."), "joao fonseca jr");
});
