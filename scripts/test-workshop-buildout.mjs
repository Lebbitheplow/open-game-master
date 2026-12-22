// The workshop build-out's pieces together: what only holds once option
// pools (#1504), feature actions (#1515), import from other tools' files
// (#1513, #1518), export for them (#1514), version history and safety
// copies (#1509), secrets and clocks (#1508), co-authors (#1510) and the
// balance advisor (#1505) are in one tree. Each piece has its own suite;
// this one checks the seams between them.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { openCreation } from "./lib/enforce-creation.mjs";

const { test, finish } = suite("test-workshop-buildout");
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

// ---- Version history and safety copies cover the new kinds ----

const { inviteCoauthor, answerInvite } = await import("../src/lib/db/workshop-coauthors.ts");
const { takeWorkshopSnapshot, restoreWorkshopSnapshot, SNAPSHOT_REASONS } = await import("../src/lib/db/workshop-snapshots.ts");
const { getStoryClue } = await import("../src/lib/db/story-clues.ts");
const cluesRoute = await world.route("campaigns/[campaignId]/dm/clues");
const clueRoute = await world.route("campaigns/[campaignId]/dm/clues/[clueId]");
const clocksRoute = await world.route("campaigns/[campaignId]/dm/clocks");
const clockRoute = await world.route("campaigns/[campaignId]/dm/clocks/[clockId]");
const versionsRoute = await world.route("campaigns/[campaignId]/versions");
const entryRoute = await world.route("homebrew/[id]");
const prep = createWorkshop(owner.id, { title: "Shared ash prep" });
const partner = world.addUser("partner");
assert.ok(!("error" in inviteCoauthor(prep.id, owner.id, partner.username)));
assert.ok(answerInvite(prep.id, partner.id, true));
const as = (user) => world.signIn(user);
// The versions route reads its record from the address.
async function versionsOf(kind, id) {
  const response = await versionsRoute.GET(new Request(`http://test/?kind=${kind}&id=${encodeURIComponent(id)}`), { params: Promise.resolve({ campaignId: prep.id }) });
  return { status: response.status, json: await response.json() };
}
let clue;
let clock;

await test("A clue and a clock keep earlier versions, each saying which author wrote it", async () => {
  as(owner);
  const madeClue = await call(cluesRoute, "POST", { text: "Soot on the bishop's sleeve." }, { campaignId: prep.id });
  assert.equal(madeClue.status, 201, JSON.stringify(madeClue.json));
  clue = madeClue.json.clue;
  as(partner);
  const edited = await call(clueRoute, "PATCH", { text: "Soot and ash on the bishop's sleeve." }, { campaignId: prep.id, clueId: clue.id });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  as(owner);
  await call(clueRoute, "PATCH", { text: "Ash on the bishop's sleeve." }, { campaignId: prep.id, clueId: clue.id });
  const listed = await versionsOf("clue", clue.id);
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  const [newest, oldest] = listed.json.versions;
  assert.equal(newest.data.text, "Soot and ash on the bishop's sleeve.");
  assert.equal(newest.savedBy.username, partner.username, "the co-author's words, with their name");
  assert.equal(oldest.data.text, "Soot on the bishop's sleeve.");
  assert.equal(oldest.savedBy.username, owner.username);
  assert.match(newest.summary, /bishop/);

  const madeClock = await call(clocksRoute, "POST", { name: "The ash tide", segments: 6, attachKind: "threat", attachId: "", fills: "The coast burns.", pace: "manual" }, { campaignId: prep.id });
  assert.equal(madeClock.status, 201, JSON.stringify(madeClock.json));
  clock = madeClock.json.clock;
  as(partner);
  await call(clockRoute, "PATCH", { name: "The ash tide rises", segments: 8 }, { campaignId: prep.id, clockId: clock.id });
  const clockVersions = await versionsOf("clock", clock.id);
  assert.equal(clockVersions.json.versions[0].data.name, "The ash tide");
  assert.equal(clockVersions.json.versions[0].data.segments, 6);
  assert.equal(clockVersions.json.versions[0].savedBy.username, owner.username);
  assert.match(clockVersions.json.versions[0].summary, /6 segments/);
});

await test("An option pool keeps earlier versions on the shelf, with the author of each", async () => {
  as(owner);
  const changed = await call(entryRoute, "PATCH", { data: { ...pool.data, desc: "Secrets of the ash, revised." } }, { id: pool.id });
  assert.equal(changed.status, 200, JSON.stringify(changed.json));
  const { listVersions } = await import("../src/lib/db/homebrew-versions.ts");
  const versions = listVersions(pool.id);
  assert.equal(versions[0].data.desc, "Secrets of the ash.");
  assert.equal(versions[0].data.options.length, 2);
});

await test("A safety copy holds the workshop's clues and clocks and puts them back; a document merged in has its own reason", async () => {
  assert.ok(SNAPSHOT_REASONS.includes("document-merge"));
  const copy = takeWorkshopSnapshot(prep.id, "document-merge", "Before merging in Ash notes");
  assert.equal(copy.counts.story_clues, 1);
  assert.equal(copy.counts.story_clocks, 1);
  as(owner);
  const gone = await call(clueRoute, "DELETE", undefined, { campaignId: prep.id, clueId: clue.id });
  assert.equal(gone.status, 200, JSON.stringify(gone.json));
  assert.equal(getStoryClue(prep.id, clue.id), null);
  const restored = restoreWorkshopSnapshot(prep.id, copy.id);
  assert.ok(restored);
  assert.equal(getStoryClue(prep.id, clue.id).text, "Ash on the bishop's sleeve.");
});

// ---- The balance advisor reads feature actions ----

await test("The balance advisor weighs a feat's and an item's feature actions as the spells they play as", async () => {
  const { adviseHomebrew, BALANCE_BASELINES } = await import("../src/lib/workshop/balance-advice.ts");
  const { readFeat, featWorth } = await import("../src/lib/workshop/balance-feat-logic.ts");
  const { readItem } = await import("../src/lib/workshop/balance-item-logic.ts");
  const bare = { desc: "Fire answers you.", prerequisite: "", uses: USES };
  const withActions = { ...bare, actions: [SEAR, WAVE] };
  const without = featWorth(readFeat(bare, BALANCE_BASELINES.spells));
  const parts = readFeat(withActions, BALANCE_BASELINES.spells);
  const actions = parts.find((part) => part.id === "actions");
  assert.ok(actions && actions.worth > 0 && actions.count === 2, JSON.stringify(parts));
  assert.ok(featWorth(parts) > without);
  // An at-will action that hits like a 3rd-level spell is far past a feat.
  const big = { ...WAVE, steps: [WAVE.steps[0], { kind: "damage", dice: "8d6", type: "fire" }] };
  const onUses = featWorth(readFeat({ ...bare, actions: [big] }, BALANCE_BASELINES.spells));
  const atWill = featWorth(readFeat({ ...bare, actions: [{ ...big, cost: { kind: "none" } }] }, BALANCE_BASELINES.spells));
  assert.ok(atWill > 2 && onUses > without, `${atWill} ${onUses}`);
  const advice = adviseHomebrew("feat", "Ashborn Adept", withActions);
  assert.ok(advice.factors.some((factor) => factor.id === "actions" && /Actions it gives/.test(factor.label)), JSON.stringify(advice.factors.map((factor) => factor.id)));
  // An item: its action is the spell it casts, a level higher at will.
  const wand = { desc: "A charred wand.", itemKind: "magic_item", rarity: "uncommon", charges: { max: 3, recharge: "dawn" }, actions: [{ ...WAVE, cost: { kind: "use" } }] };
  const read = readItem(wand, "Charred Wand", BALANCE_BASELINES.spells);
  assert.ok(read.spellLevel >= 1, JSON.stringify(read));
  assert.equal(read.weighed, true);
  const free = readItem({ ...wand, actions: [{ ...WAVE, cost: { kind: "none" } }] }, "Charred Wand", BALANCE_BASELINES.spells);
  assert.equal(free.spellLevel, read.spellLevel + 1);
  assert.equal(readItem(wand, "Charred Wand").spellLevel, 0, "the content pack's items, read with no comparison set, are as before");
  // An action the author has only named so far (the editor holds it while
  // they pick its shape) weighs nothing and breaks no readout.
  const half = { ...withActions, actions: [SEAR, { name: "Ember Snap" }] };
  assert.equal(readFeat(half, BALANCE_BASELINES.spells).find((part) => part.id === "actions").count, 1);
  assert.ok(adviseHomebrew("feat", "Ashborn Adept", { ...bare, actions: [{ name: "Ember Snap" }] }));
  assert.ok(adviseHomebrew("item", "Charred Wand", { ...wand, actions: [{ name: "Ember Snap" }] }));
});

finish();
