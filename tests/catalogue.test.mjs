import assert from "node:assert/strict";
import test from "node:test";
import { createSplitter, SHARDS, shardOf } from "../src/phone/shards.mjs";

test("chaque ligne du catalogue se retrouve dans son morceau, même coupée en deux", () => {
  const lines = Array.from({ length: 5000 }, (_, i) => `${i * 7},p${i},1,2,False,`);
  const text = `inventory_id,part_num\r\n${lines.join("\r\n")}`;
  const s = createSplitter();
  for (let i = 0; i < text.length; i += 777) s.push(text.slice(i, i + 777));
  const out = s.end();
  assert.equal(out.length, SHARDS);
  assert.equal(out.reduce((a, t) => a + t.split("\n").slice(1).filter(Boolean).length, 0), lines.length);
  for (const [i, l] of lines.entries()) assert.ok(out[shardOf(i * 7)].includes(`\n${l}`));
});
