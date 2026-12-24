/** La synchronisation : deux téléphones finissent toujours avec la même chose, dans n'importe quel ordre */
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "vite";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import fs from "node:fs";
import os from "node:os";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = fs.mkdtempSync(path.join(os.tmpdir(), "bv-test-"));
await build({
  configFile: false,
  logLevel: "error",
  resolve: { alias: [{ find: "@", replacement: path.join(root, "src") }] },
  build: { ssr: path.join(root, "src/lib/family.ts"), outDir: out, rollupOptions: { output: { entryFileNames: "family.mjs" } } },
});
const { merge, pack, isPack } = await import(pathToFileURL(path.join(out, "family.mjs")).href);
test.after(() => fs.rmSync(out, { recursive: true, force: true }));

const part = (partNum, extra = {}) => ({ partNum, name: partNum, colorId: 1, colorName: "Bleu", colorRgb: "0000ff", quantity: 4, missingQty: 0, imgUrl: "", ...extra });
const catalogue = async () => [part("3001"), part("3002"), part("3003")];
const at = (m) => `2026-12-01T10:${String(m).padStart(2, "0")}:00.000Z`;
const set = (id, parts, extra = {}) => ({ id, ownerId: "u1", setNum: "75192-1", name: "Set", year: 2020, numParts: 3, imgUrl: "", manualUrl: "", parts, addedAt: at(0), updatedAt: at(0), source: "catalog", ...extra });
const phone = (sets = [], extra = {}) => ({ version: 1, rev: 1, profiles: [], sets, deleted: {}, ...extra });
const wire = (d) => JSON.parse(JSON.stringify(pack(d)));
const missing = (d) => Object.fromEntries(d.sets.flatMap((s) => s.parts.filter((p) => p.missingQty).map((p) => [`${s.id}/${p.partNum}`, p.missingQty])));
async function exchange(a, b) {
  for (let i = 0; i < 4; i++) {
    const r1 = await merge(b, wire(a), catalogue);
    const r2 = await merge(a, wire(b), catalogue);
    if (typeof r1 === "symbol" && typeof r2 === "symbol") return i;
  }
  assert.fail("les téléphones se répondent sans fin");
}

test("un set officiel voyage sans sa liste de pièces et arrive complet", async () => {
  const a = phone([set("s1", [...(await catalogue())].map((p, i) => (i ? p : { ...p, missingQty: 2, at: at(1) })))]);
  assert.equal(wire(a).sets[0].parts.length, 1);
  const b = phone();
  assert.equal(await exchange(a, b), 1);
  assert.equal(b.sets[0].parts.length, 3);
  assert.deepEqual(missing(b), { "s1/3001": 2 });
});

test("deux personnes trient le même set : les deux changements restent", async () => {
  const a = phone([set("s1", await catalogue())]);
  const b = phone([set("s1", await catalogue())]);
  Object.assign(a.sets[0].parts[0], { missingQty: 1, at: at(5) });
  Object.assign(b.sets[0].parts[1], { missingQty: 3, at: at(6) });
  Object.assign(a.sets[0].parts[2], { missingQty: 4, at: at(7) });
  Object.assign(b.sets[0].parts[2], { missingQty: 0, at: at(8) }); // retrouvée après
  await exchange(a, b);
  assert.deepEqual(missing(a), { "s1/3001": 1, "s1/3002": 3 });
  assert.deepEqual(missing(b), missing(a));
});

test("un set supprimé ne revient pas", async () => {
  const a = phone([], { deleted: { s1: at(9) } });
  const b = phone([set("s1", await catalogue())]);
  await exchange(a, b);
  assert.equal(a.sets.length + b.sets.length, 0);
});

test("la vérification et son annulation se transmettent", async () => {
  const check = { status: "complete", at: at(2), by: "u1" };
  const a = phone([set("s1", await catalogue(), { check, checkAt: at(2) })]);
  const b = phone();
  await exchange(a, b);
  assert.equal(b.sets[0].check.status, "complete");
  delete b.sets[0].check;
  b.sets[0].checkAt = at(4);
  await exchange(a, b);
  assert.equal(a.sets[0].check, undefined);
  // Une pièce marquée ailleurs rend le set incomplet
  a.sets[0].check = check;
  a.sets[0].checkAt = at(5);
  Object.assign(b.sets[0].parts[0], { missingQty: 1, at: at(6) });
  await exchange(a, b);
  assert.equal(a.sets[0].check.status, "incomplete");
  assert.equal(b.sets[0].check.status, "incomplete");
});

test("un set perso garde toutes ses pièces", async () => {
  const a = phone([set("p1", [part("x"), part("y")], { source: "custom", numParts: 0, setNum: "PERSO-1" })]);
  const b = phone();
  await exchange(a, b);
  assert.deepEqual(b.sets[0].parts.map((p) => p.partNum).sort(), ["x", "y"]);
});

test("set inconnu du catalogue : il attend au lieu d'arriver vide", async () => {
  const b = phone();
  await merge(b, wire(phone([set("s1", await catalogue())])), async () => []);
  assert.equal(b.sets.length, 0);
});

test("des données abîmées ou trafiquées ne passent pas", async () => {
  assert.ok(!isPack(null) && !isPack({ v: 2 }) && !isPack({ v: 1, profiles: [], sets: [] }));
  const b = phone();
  const evil = set("s1", [part("3001", { missingQty: 9e9, quantity: 2, imgUrl: "javascript:alert(1)", at: "2999-01-01T00:00:00Z" })], { imgUrl: "http://192.168.1.1/x", full: true });
  await merge(b, { v: 1, profiles: [{ id: "u", name: "x".repeat(500), color: "url(x)" }], deleted: {}, sets: [evil, { id: 3 }] }, catalogue);
  const [p] = b.sets[0].parts;
  assert.equal(p.missingQty, 2);
  assert.equal(p.imgUrl + b.sets[0].imgUrl, "");
  assert.ok(p.at <= new Date().toISOString());
  assert.equal(b.profiles[0].name.length, 30);
  assert.equal(b.profiles[0].color, "#f59e0b");
});
