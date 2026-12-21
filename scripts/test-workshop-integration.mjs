// The workshop build-out's pieces together: what only holds once option
// pools (#1504), feature actions (#1515), import from other tools' files
// (#1513, #1518), export for them (#1514), version history and safety
// copies (#1509), secrets and clocks (#1508), co-authors (#1510) and the
// balance advisor (#1505) are in one tree. Each piece has its own suite;
// this one checks the seams between them.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openCreation } from "./lib/enforce-creation.mjs";

const { test, finish } = suite("test-workshop-integration");
const { world, call } = await openCreation({ campaign: { maxPlayers: 8 } });
const homebrewRoute = await world.route("homebrew");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { readBundle } = await import("../src/lib/workshop/bundle.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { listHomebrew } = await import("../src/lib/db/homebrew.ts");
const { runExport } = await import("../src/lib/entry-export/export-run-logic.ts");
const { exportEntriesOf, entryStatus } = await import("../src/lib/entry-export/shelf-entries-logic.ts");
const { readImportFile } = await import("../src/lib/format-import/read-file-logic.ts");

const owner = world.owner;
const context = { title: "Ash Coast", author: "A GM", now: new Date("2026-12-21T10:00:00Z") };
const noPause = () => Promise.resolve();

async function brew(kind, name, data) {
  world.signIn(owner);
  const made = await call(homebrewRoute, "POST", { kind, name, data });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  return made.json.entry;
}

const USES = { count: 2, recharge: "short", action: "bonus", effect: { kind: "none" } };
const SEAR = { name: "Searing Brand", activation: "bonus", cost: { kind: "use" }, range: { kind: "feet", feet: 30 }, target: { kind: "creature", count: 1 }, steps: [{ kind: "attack", reach: "ranged", style: "spell", ability: "cha", proficient: true }, { kind: "damage", dice: "2d6", type: "fire" }, { kind: "condition", condition: "blinded", rounds: 1 }] };
const WAVE = { name: "Cinder Wave", activation: "action", cost: { kind: "use" }, range: { kind: "self" }, target: { kind: "area", shape: "cone", feet: 15 }, steps: [{ kind: "save", ability: "dex", dc: { from: "cha" }, onSuccess: "half" }, { kind: "damage", dice: "3d6", type: "fire" }] };
const MEND = { name: "Ember Mend", activation: "action", cost: { kind: "none" }, range: { kind: "touch" }, target: { kind: "creature", count: 1 }, steps: [{ kind: "heal", dice: "1d8", addAbility: "wis" }] };

let feat;
let pool;
await test("A feat's actions and a pool whose option holds an action are saved through the one door", async () => {
  feat = await brew("feat", "Ashborn Adept", { desc: "Fire answers you.", prerequisite: "", uses: USES, actions: [SEAR, WAVE] });
  assert.equal(feat.data.actions.length, 2);
  pool = await brew("option_pool", "Ember Secrets", {
    desc: "Secrets of the ash.",
    noun: "Eldritch Invocation",
    options: [
      { name: "Ash Sight", d: "You see through smoke." },
      { name: "Ember Hands", d: "Your touch mends.", req: { level: 5 }, actions: [MEND] },
    ],
  });
  assert.equal(pool.data.options[1].actions[0].name, "Ember Mend");
});

await test("OGM's own bundle carries a pool's options and every feature action, and they land the same on another shelf", () => {
  const workshop = createWorkshop(owner.id, { title: "Ash Coast prep" });
  const result = exportWorkshopBundle(workshop.id, { name: "Ash Coast", blurb: "x", inspiredBy: "x", shelf: "all" });
  assert.ok(result.bundle, result.error);
  const read = readBundle(JSON.stringify(result.bundle));
  assert.ok(!("error" in read), read.error);
  const other = world.addUser("bundle-reader");
  const landed = importWorkshopBundle(other.id, read.bundle, { isAdmin: true });
  assert.ok(!("error" in landed), landed.error);
  const theirs = listHomebrew(other.id);
  const theirFeat = theirs.find((entry) => entry.kind === "feat" && entry.name === "Ashborn Adept");
  const theirPool = theirs.find((entry) => entry.kind === "option_pool" && entry.name === "Ember Secrets");
  assert.ok(theirFeat && theirPool, theirs.map((entry) => `${entry.kind}:${entry.name}`).join(", "));
  assert.deepEqual(theirFeat.data.actions, feat.data.actions);
  assert.deepEqual(theirPool.data.options.map((option) => option.name), ["Ash Sight", "Ember Hands"]);
  assert.deepEqual(theirPool.data.options[1].actions, pool.data.options[1].actions);
  assert.equal(theirPool.data.options[1].req.level, 5);
});

const entries = () => exportEntriesOf(listHomebrew(owner.id).map((entry) => ({ id: entry.id, kind: entry.kind, name: entry.name, data: entry.data })));

await test("Foundry: each feature action is its own activity (attack, save, heal) with its activation, range, target and the use it spends; what Foundry keeps elsewhere is listed", () => {
  const adept = entries().find((entry) => entry.name === "Ashborn Adept");
  const result = runExport("foundry", [adept], context);
  const doc = JSON.parse(result.files[0].text);
  const list = Object.values(doc.system.activities);
  const brand = list.find((activity) => activity.name === "Searing Brand");
  assert.equal(brand.type, "attack");
  assert.equal(brand.activation.type, "bonus");
  assert.equal(brand.attack.type.classification, "spell");
  assert.equal(brand.range.value, "30");
  assert.equal(brand.target.affects.count, "1");
  assert.equal(brand.damage.parts[0].number, 2);
  assert.equal(brand.consumption.targets[0].type, "itemUses");
  const wave = list.find((activity) => activity.name === "Cinder Wave");
  assert.equal(wave.type, "save");
  assert.deepEqual(wave.save.ability, ["dex"]);
  assert.equal(wave.save.dc.calculation, "cha");
  assert.equal(wave.damage.onSave, "half");
  assert.equal(wave.target.template.type, "cone");
  assert.equal(wave.target.template.size, "15");
  assert.equal(doc.system.uses.max, "2");
  assert.ok(result.lost[0].what.some((line) => /Searing Brand leaves the blinded condition/.test(line)), JSON.stringify(result.lost));
  // An option list has no place in Foundry's files: the picker says so.
  const secrets = entries().find((entry) => entry.name === "Ember Secrets");
  assert.equal(entryStatus(secrets, "foundry").state, "elsewhere");
  assert.equal(entryStatus(secrets, "5etools").state, "ready");
});

await test("5etools: a pool is the format's optional features under the books' list code, and reads back through the file import as the same pool; a feat's actions are written as named entries", async () => {
  const picked = entries().filter((entry) => ["Ember Secrets", "Ashborn Adept"].includes(entry.name));
  const result = runExport("5etools", picked, context);
  const json = JSON.parse(result.files[0].text);
  assert.equal(json.optionalfeature.length, 2);
  assert.deepEqual(json.optionalfeature[0].featureType, ["EI"]);
  assert.deepEqual(json.optionalfeature[1].prerequisite, [{ level: 5 }]);
  const adept = json.feat.find((entry) => entry.name === "Ashborn Adept");
  assert.ok(adept.entries.some((entry) => entry.type === "entries" && entry.name === "Cinder Wave" && /Dexterity saving throw/.test(entry.entries[0])), JSON.stringify(adept.entries));
  assert.ok(result.lost.some((row) => row.name === "Ashborn Adept" && row.what.some((line) => /actions are written as text/.test(line))));
  assert.ok(result.lost.some((row) => row.name === "Ember Secrets" && row.what.some((line) => /Ember Hands's actions are written as text/.test(line))));
  // Back through #1513/#1518's reader: the same list, the same options.
  const read = await readImportFile("ash-coast.json", result.files[0].text, noPause);
  const back = read.entries.find((entry) => entry.kind === "option_pool");
  assert.ok(back, JSON.stringify(read.entries.map((entry) => entry.kind)));
  assert.equal(back.data.noun, "Eldritch Invocation");
  assert.deepEqual(back.data.options.map((option) => option.name), ["Ash Sight", "Ember Hands"]);
  assert.equal(back.data.options[1].req.level, 5);
  assert.match(back.data.options[1].d, /Ember Mend/, "the action came back as its words");
});

await test("Homebrewery: a feat's actions are lines of words under it, and the export says they roll nothing there", () => {
  const adept = entries().find((entry) => entry.name === "Ashborn Adept");
  const result = runExport("homebrewery", [adept], context);
  assert.match(result.files[0].text, /\*\*\*Searing Brand\.\*\*\* \(a bonus action; spends one use; range 30 feet; one creature\)\. ranged spell attack/);
  assert.ok(result.lost[0].what.some((line) => /rolls none of them/.test(line)));
});

finish();
