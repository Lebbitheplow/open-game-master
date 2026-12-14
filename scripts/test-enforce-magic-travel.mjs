// Travel by spell, paid and rolled on the server (issue 1352, Phase 3). A
// travel spell cast through the slot path leaves a passage on the clock; the
// AI's next move_party names where the party goes and the server settles it:
// Teleport's familiarity table (SRD 5.1) with its mishaps, the plane each
// spell may reach and how many it carries, the sigils a Teleportation Circle
// needs, Plane Shift's attuned rod, Word of Recall's sanctuary, a plant seen
// before, a Gate's plane and a Forbiddance in the way. A costly component is
// bought only where something is sold. What still rests with the GM is a
// gap() row, so docs/rules-enforcement-ledger.md shows it.
import assert from "node:assert/strict";
import { register } from "node:module";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { wizard, cleric, FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";

register("./lib/register-alias.mjs", import.meta.url);

const { test, gap, finish } = suite("test-enforce-magic-travel");

const logic = await import("../src/lib/realms/passage-logic.ts");
const realms = await import("../src/lib/db/realms.ts");
const { getCurrentLocation, getLocationByName, insertKnownLocation } = await import("../src/lib/db/locations.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { moveBesideSpell, teleportFamiliarity } = await import("../src/lib/dm/magic-arrival.ts");
const turns = await import("../src/lib/db/dm-turns.ts");

// A table at a market town, the world simulation off so nothing found on the
// road takes a die, with a high-level wizard and a fighter of means.
async function table({ heroes: extra = 1 } = {}) {
  const world = await openWorld({ gameSettings: { worldSimulation: false }, campaign: { maxPlayers: 12 } });
  const mage = world.addHero(
    wizard(17, {
      name: "Isolde",
      spellcasting: { prepared: ["Teleport", "Teleportation Circle", "Plane Shift", "Gate", "Find the Path", "Forbiddance", "Revivify"], slots: slotsOf(FULL_CASTER_SLOTS[16]) },
    }),
  );
  const others = Array.from({ length: extra }, (_, at) => world.addHero({ name: `Companion ${at + 1}` }));
  for (const hero of [mage, ...others]) {
    world.patch(hero.id, { gold: 6000, copper: 0 });
  }
  const asAi = (name, args) => {
    const turn = turns.createDmTurn(world.campaignId, [], "ai");
    return invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
  };
  const cast = (hero, spell, extraArgs = {}) => world.invoke("use_spell_slot", { characterId: hero.id, spell, ...extraArgs });
  const moved = await asAi("move_party", { name: "Gullhaven", visionClear: false });
  assert.equal(moved.ok, true, moved.error);
  return { world, mage, others, asAi, cast, here: () => getCurrentLocation(world.campaignId) };
}

const slotsUsed = (sheet, level) => sheet.spellcasting.slots[String(level)].used;

// ---- the rules, pure ----

await test("Teleport's familiarity table, band by band, as SRD 5.1 prints it", () => {
  const { teleportOutcome } = logic;
  assert.equal(teleportOutcome("permanent circle", 1), "on");
  assert.equal(teleportOutcome("associated object", 1), "on");
  assert.deepEqual([5, 6, 13, 14, 24, 25].map((roll) => teleportOutcome("very familiar", roll)), ["mishap", "similar", "similar", "off", "off", "on"]);
  assert.deepEqual([33, 34, 43, 44, 53, 54].map((roll) => teleportOutcome("seen casually", roll)), ["mishap", "similar", "similar", "off", "off", "on"]);
  assert.deepEqual([43, 44, 53, 54, 73, 74].map((roll) => teleportOutcome("viewed once", roll)), ["mishap", "similar", "similar", "off", "off", "on"]);
  assert.deepEqual([43, 54, 74].map((roll) => teleportOutcome("description", roll)), ["mishap", "off", "on"]);
  assert.deepEqual([50, 51, 100].map((roll) => teleportOutcome("false destination", roll)), ["mishap", "similar", "similar"]);
  // A mishap rolls the table again, as many times as it comes up.
  const faces = [3, 4, 90];
  const roll = logic.rollTeleport("very familiar", () => faces.shift());
  assert.deepEqual(roll, { rolls: [3, 4, 90], mishaps: 2, outcome: "on" });
  // Off target: 1d10 x 1d10 percent, a d8 for the compass.
  assert.deepEqual(logic.offTarget(5, 3, 3), { percent: 15, direction: "east" });
});

await test("familiarity comes from play: visited often, visited, seen from next door, only heard of", () => {
  const base = { circle: false, object: false, visits: 0, visited: false, glimpsed: false };
  assert.equal(logic.familiarityFrom({ ...base, visits: logic.VERY_OFTEN }), "very familiar");
  assert.equal(logic.familiarityFrom({ ...base, visits: 1 }), "seen casually");
  assert.equal(logic.familiarityFrom({ ...base, visited: true }), "seen casually");
  assert.equal(logic.familiarityFrom({ ...base, glimpsed: true }), "viewed once");
  assert.equal(logic.familiarityFrom(base), "description");
  assert.equal(logic.familiarityFrom({ ...base, object: true }), "associated object");
  assert.equal(logic.familiarityFrom({ ...base, circle: true, visits: 9 }), "permanent circle");
});

await test("a rod is attuned to the plane its name names; sigils and sanctuaries are read off the sheet", () => {
  assert.deepEqual(logic.rodPlanes(["Forked rod attuned to the Plane of Fire", "Rod of the Elemental Plane of Water", "Iron rod"]), ["Plane of Fire", "Plane of Water"]);
  assert.equal(logic.planeNamed("a gate to the Nine Hells"), "Nine Hells");
  assert.equal(logic.planeNamed("the Glimmering Vale", ["Glimmering Vale"]), "Glimmering Vale");
  assert.equal(logic.knowsSigil(["Sigil sequence: Tower of Vell"], "Tower of Vell"), true);
  assert.equal(logic.knowsSigil(["Scroll with the sigil of the Brass Hall"], "Brass Hall"), true);
  assert.equal(logic.knowsSigil(["Map of Tower of Vell"], "Tower of Vell"), false);
  assert.equal(logic.sanctuaryOf(["Word of Recall sanctuary: Old Chapel"]), "Old Chapel");
  assert.equal(logic.passageRuleFor("Word of Recall").others, 5);
  assert.equal(logic.passageRuleFor("Teleport").others, 8);
  assert.equal(logic.passageRuleFor("Fireball"), null);
});

await test("a move sent in the same reply as the travel spell waits for it, because the turn runs moves before casts", () => {
  const waits = moveBesideSpell([
    { name: "use_spell_slot", rawArguments: JSON.stringify({ characterId: "x", spell: "Teleport" }) },
    { name: "move_party", rawArguments: JSON.stringify({ name: "Mirefield" }) },
  ]);
  assert.equal(waits.retry, true);
  assert.match(waits.error, /waits for the travel spell/);
  assert.equal(moveBesideSpell([{ name: "use_spell_slot", rawArguments: JSON.stringify({ spell: "Fireball" }) }]), null);
});

// ---- Teleport ----

await test("Teleport rolls the table when move_party names the place: a place visited once is seen casually, and 90 lands on target", async () => {
  const { world, mage, asAi, cast, here } = await table();
  assert.equal((await asAi("move_party", { name: "Mirefield", visionClear: false })).ok, true);
  assert.equal((await asAi("move_party", { name: "Gullhaven", visionClear: false })).ok, true);
  const out = await cast(mage, "Teleport");
  assert.equal(out.ok, true, out.error);
  assert.match(String(out.result.passage), /move_party/);
  assert.equal(slotsUsed(world.sheet(mage.id), 7), 1, "the 7th-level slot was not spent");
  world.dice(90);
  const landed = await asAi("move_party", { name: "Mirefield", visionClear: false });
  world.clearDice();
  assert.equal(landed.ok, true, landed.error);
  assert.equal(here().name, "Mirefield");
  assert.match(landed.result.note, /seen casually/);
  assert.match(landed.result.note, /On target/);
  assert.equal(getClock(world.campaignId).passage, undefined, "the passage was not spent");
});

await test("a mishap deals 3d10 force to every traveller through the damage path and the table is rolled again", async () => {
  const { world, mage, others, asAi, cast, here } = await table();
  await asAi("move_party", { name: "Mirefield", visionClear: false });
  await asAi("move_party", { name: "Gullhaven", visionClear: false });
  await cast(mage, "Teleport");
  const before = [mage, ...others].map((hero) => world.sheet(hero.id).currentHp);
  // 10 is a mishap for a place seen casually; 90 is on target; 7 + 8 + 9 force.
  world.dice(10, 90, 7, 8, 9);
  const landed = await asAi("move_party", { name: "Mirefield", visionClear: false });
  world.clearDice();
  assert.equal(landed.ok, true, landed.error);
  assert.equal(here().name, "Mirefield");
  assert.match(landed.result.note, /24 force/);
  [mage, ...others].forEach((hero, at) => assert.equal(world.sheet(hero.id).currentHp, before[at] - 24, `${hero.name} took no mishap damage`));
});

await test("a similar area lands at another place of the realm, and off target with none beside it makes one", async () => {
  {
    const { world, mage, asAi, cast, here } = await table();
    insertKnownLocation({ campaignId: world.campaignId, name: "Reedmoor" });
    insertKnownLocation({ campaignId: world.campaignId, name: "Thornby" });
    await cast(mage, "Teleport");
    // Reedmoor is known only by name: "description"; 50 is a similar area.
    world.dice(50);
    const landed = await asAi("move_party", { name: "Reedmoor", visionClear: false });
    world.clearDice();
    assert.equal(landed.ok, true, landed.error);
    assert.equal(here().name, "Thornby");
    assert.match(landed.result.note, /Similar area/);
  }
  {
    const { world, mage, asAi, cast, here } = await table();
    insertKnownLocation({ campaignId: world.campaignId, name: "Reedmoor" });
    await cast(mage, "Teleport");
    // 60 is off target; 5 x 3 percent, to the east.
    world.dice(60, 5, 3, 3);
    const landed = await asAi("move_party", { name: "Reedmoor", visionClear: false });
    world.clearDice();
    assert.equal(landed.ok, true, landed.error);
    assert.equal(here().name, "Wilds near Reedmoor");
    assert.match(landed.result.note, /15 percent/);
    assert.match(landed.result.note, /east/);
  }
});

await test("Teleport stays on its plane: a place on another plane is refused and the spell waits; a continent of the same world is reached", async () => {
  const { world, mage, asAi, cast, here } = await table();
  const fire = realms.createRealm(world.campaignId, { name: "Plane of Fire", kind: "plane" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Brass Hall", realmId: fire.id });
  const east = realms.createRealm(world.campaignId, { name: "The Eastern Reach", kind: "continent" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Kesh", realmId: east.id });
  await cast(mage, "Teleport");
  const refused = await asAi("move_party", { name: "Brass Hall", visionClear: false });
  assert.equal(refused.ok, false);
  assert.match(refused.error, /only a place on the plane/);
  assert.equal(here().name, "Gullhaven");
  assert.ok(getClock(world.campaignId).passage, "a refused destination spent the spell");
  world.dice(99);
  const landed = await asAi("move_party", { name: "Kesh", visionClear: false });
  world.clearDice();
  assert.equal(landed.ok, true, landed.error);
  assert.equal(here().realmId, east.id);
  assert.equal(getClock(world.campaignId).arrival, undefined, "the crossing credit was not spent");
});

await test("without a spell cast, the AI still cannot step into another realm; a passage the clock has moved past is gone", async () => {
  const { world, mage, asAi, cast, here } = await table();
  const east = realms.createRealm(world.campaignId, { name: "The Eastern Reach", kind: "continent" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Kesh", realmId: east.id });
  await cast(mage, "Teleport");
  const waited = await asAi("pass_time", { amount: 1, unit: "hours" });
  assert.equal(waited.ok, true, waited.error);
  const stepped = await asAi("move_party", { name: "Kesh", visionClear: false });
  assert.equal(stepped.ok, false, "an hour-old Teleport carried the party");
  assert.equal(here().name, "Gullhaven");
  assert.equal(getClock(world.campaignId).passage, undefined);
});

// ---- Teleportation Circle ----

await test("a circle needs its sigil: a caster learns one by standing at the circle, and the 50 gp of chalk is bought in town but not in a dungeon", async () => {
  const { world, mage, asAi, cast, here } = await table();
  const isle = realms.createRealm(world.campaignId, { name: "Isle of Vey", kind: "island" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Tower of Vell", realmId: isle.id, layoutDescription: "A round hall around a permanent teleportation circle." });
  await cast(mage, "Teleportation Circle");
  const unknown = await asAi("move_party", { name: "Tower of Vell", visionClear: false });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /sigil sequence/);
  // The GM at the console carries the party there once; the wizard studies the circle.
  const there = await world.invoke("move_party", { name: "Tower of Vell", visionClear: false });
  assert.equal(there.ok, true, there.error);
  assert.match(there.result.note, /commits the sigil sequence/);
  assert.ok(world.sheet(mage.id).features.some((feature) => feature.name === "Sigil sequence: Tower of Vell"));
  await world.invoke("move_party", { name: "Gullhaven", visionClear: false });
  const gold = world.sheet(mage.id).gold;
  const opened = await cast(mage, "Teleportation Circle");
  assert.equal(opened.ok, true, opened.error);
  assert.equal(world.sheet(mage.id).gold, gold - 50, "the chalks and inks were not paid for");
  const landed = await asAi("move_party", { name: "Tower of Vell", visionClear: false });
  assert.equal(landed.ok, true, landed.error);
  assert.equal(here().name, "Tower of Vell");
  const circle = realms.listCrossings(world.campaignId).find((crossing) => crossing.kind === "circle");
  assert.ok(circle && circle.known, "the circle reached is no crossing the table knows");
  // Deep in a dungeon nobody sells chalk.
  await world.invoke("move_party", { name: "Sunken Vault", scene: "dungeon", visionClear: false });
  const broke = await cast(mage, "Teleportation Circle");
  assert.equal(broke.ok, false);
  assert.match(broke.error, /Nobody sells one at Sunken Vault/);
});

// ---- Plane Shift ----

await test("Plane Shift needs a rod attuned to a plane; with one it lands in or near a new place on that plane, made a realm the first time", async () => {
  const { world, mage, asAi, cast, here } = await table();
  await asAi("move_party", { name: "Mirefield", visionClear: false });
  await asAi("move_party", { name: "Gullhaven", visionClear: false });
  const bare = await cast(mage, "Plane Shift");
  assert.equal(bare.ok, false);
  assert.match(bare.error, /attuned/);
  assert.equal(slotsUsed(world.sheet(mage.id), 7), 0, "a refused Plane Shift spent the slot");
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Forked rod attuned to the Plane of Fire", qty: 1, worth: 250 }] });
  const out = await cast(mage, "Plane Shift");
  assert.equal(out.ok, true, out.error);
  assert.match(String(out.result.passage), /Plane of Fire/);
  // The rod's plane, not this one.
  const stay = await asAi("move_party", { name: "Mirefield", visionClear: false });
  assert.equal(stay.ok, false);
  assert.match(stay.error, /different plane/);
  const landed = await asAi("move_party", { name: "Street of Embers", visionClear: false });
  assert.equal(landed.ok, true, landed.error);
  const fire = realms.getRealmByName(world.campaignId, "Plane of Fire");
  assert.ok(fire && fire.kind === "plane", "no plane realm was made");
  assert.equal(here().name, "Street of Embers");
  assert.equal(here().realmId, fire.id);
  assert.equal(fire.discovered, true);
});

// A live table's GM granted "Forked Brass Rod" for the rod the player took
// "attuned to the Plane of Fire" (2026-12-13), and the spell the story set up
// was refused.
await test("a bare rod is attuned by its first Plane Shift to the plane the cast names, for good; with no plane named the cast asks which", async () => {
  const { world, mage, cast } = await table();
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Forked Brass Rod", qty: 1, worth: 250 }] });
  const unsaid = await cast(mage, "Plane Shift", { reason: "away from here" });
  assert.equal(unsaid.ok, false);
  assert.match(unsaid.error, /which plane/);
  assert.equal(slotsUsed(world.sheet(mage.id), 7), 0, "a Plane Shift with no plane spent the slot");
  const first = await cast(mage, "Plane Shift", { reason: "Plane Shift to the Plane of Fire" });
  assert.equal(first.ok, true, first.error);
  assert.match(String(first.result.passage), /Plane of Fire/);
  assert.ok(world.sheet(mage.id).equipment.some((item) => item.name === "Forked Brass Rod (attuned to the Plane of Fire)"), "the rod's plane was not written into its name");
  // Attuned now: the same rod does not go to the Feywild.
  const again = await cast(mage, "Plane Shift", { reason: "to the Feywild", level: 8 });
  assert.equal(again.ok, true, again.error);
  assert.match(String(again.result.passage), /Plane of Fire/);
});

// The live table cast it through cast_buff, whose pre-check never saw the
// reason: three casts naming the Plane of Fire were each asked which plane.
await test("Plane Shift cast through cast_buff reads its reason too: a bare rod is attuned to the plane the cast names", async () => {
  const { world, mage, others } = await table();
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Forked Brass Rod", qty: 1, worth: 250 }] });
  const cast = await world.invoke("cast_buff", { characterId: mage.id, spell: "Plane Shift", level: 7, targetCharacterIds: [mage.id], reason: "casting to travel to Plane of Fire" });
  assert.equal(cast.ok, true, cast.error);
  assert.ok(world.sheet(mage.id).equipment.some((item) => item.name === "Forked Brass Rod (attuned to the Plane of Fire)"), "cast_buff did not attune the rod");
  // A party member put in targetEnemyId is a willing traveller, not a foe.
  const ally = await world.invoke("cast_buff", { characterId: mage.id, spell: "Plane Shift", level: 8, targetEnemyId: others[0].id, reason: "transport my friend" });
  assert.equal(ally.ok, true, ally.error);
  assert.match(String(ally.result.passage), /Plane of Fire/);
});

// The live table's GM granted the temple's rod with no worth on its line, and
// told only "carries none" it narrated the spell failing.
await test("a rod given with no worth is not Plane Shift's 250 gp component, and the refusal says to grant it again with its worth", async () => {
  const { world, mage } = await table();
  world.patch(mage.id, { gold: 0, copper: 0, equipment: [...world.sheet(mage.id).equipment, { name: "Forked Brass Rod", qty: 1 }] });
  const cast = await world.invoke("cast_buff", { characterId: mage.id, spell: "Plane Shift", level: 7, targetCharacterIds: [mage.id], reason: "to the Plane of Fire" });
  assert.equal(cast.ok, false);
  assert.match(cast.error, /grant_item it again with worth 250/);
  assert.equal(slotsUsed(world.sheet(mage.id), 7), 0);
});

// The live table's exact grant: the temple's rod given with no worth. It now
// takes Plane Shift's SRD price, the audit line says whose price it is, and
// the spell the story set up goes. The component's words ("a forked, metal
// rod") come from the content pack, so a server without it prices nothing
// and the grant stays unpriced, as src/lib/dm/component-worth.ts says.
const { contentPackInstalled } = await import("../src/lib/content/db.ts");
await test("a rod granted with no worth takes Plane Shift's SRD price, the audit says so, and the spell goes", async () => {
  const { world, mage, asAi } = await table();
  world.patch(mage.id, { gold: 0, copper: 0 });
  const granted = await asAi("grant_item", { characterId: mage.id, items: [{ item: "Forked Brass Rod", qty: 1, tags: [] }], reason: "Gift from the high priest" });
  assert.equal(granted.ok, true, granted.error);
  const rod = world.sheet(mage.id).equipment.find((item) => item.name === "Forked Brass Rod");
  if (!contentPackInstalled()) {
    assert.equal(rod?.worth, undefined, "without the pack the rod was priced");
    return;
  }
  assert.equal(rod?.worth, 250, "the rod took no worth");
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const line = getDatabase().prepare(`SELECT reason FROM sheet_audit WHERE character_id = ? AND kind = 'grant_item' ORDER BY rowid DESC LIMIT 1`).get(mage.id);
  assert.match(String(line?.reason ?? ""), /the SRD price of the component of Plane Shift/);
  const cast = await world.invoke("cast_buff", { characterId: mage.id, spell: "Plane Shift", level: 7, targetCharacterIds: [mage.id], reason: "to the Plane of Fire" });
  assert.equal(cast.ok, true, cast.error);
  assert.match(String(cast.result.passage), /Plane of Fire/);
});

await test("a diamond granted with no worth stays unpriced: several spells price it differently", async () => {
  const { world, mage, asAi } = await table();
  const granted = await asAi("grant_item", { characterId: mage.id, items: [{ item: "Diamond", qty: 1, tags: [] }], reason: "found in the vault" });
  assert.equal(granted.ok, true, granted.error);
  assert.equal(world.sheet(mage.id).equipment.find((item) => item.name === "Diamond")?.worth, undefined);
});

await test("Plane Shift carries its caster and eight others, no more", async () => {
  const { world, mage, others, asAi, cast, here } = await table({ heroes: 9 });
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Forked rod attuned to the Feywild", qty: 1, worth: 250 }] });
  await cast(mage, "Plane Shift");
  const crowd = await asAi("move_party", { name: "Glimmer Wood", visionClear: false });
  assert.equal(crowd.ok, false);
  assert.match(crowd.error, /up to 8 others, and 9 would go/);
  const eight = await asAi("move_party", { name: "Glimmer Wood", visionClear: false, characterIds: [mage.id, ...others.slice(0, 8).map((hero) => hero.id)] });
  assert.equal(eight.ok, true, eight.error);
  assert.equal(here().name, "Glimmer Wood");
});

// ---- Word of Recall, Transport via Plants, Gate, Find the Path, Forbiddance ----

await test("Word of Recall sets its sanctuary by being cast there, then goes there and nowhere else", async () => {
  const world = await openWorld({ gameSettings: { worldSimulation: false } });
  const priest = world.addHero(cleric(17, { name: "Brother Aldo", spellcasting: { prepared: ["Word of Recall"], slots: slotsOf(FULL_CASTER_SLOTS[16]) } }));
  const asAi = (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turns.createDmTurn(world.campaignId, [], "ai").id }, { name, args });
  await asAi("move_party", { name: "Chapel of Dawn", visionClear: false });
  const set = await world.invoke("use_spell_slot", { characterId: priest.id, spell: "Word of Recall" });
  assert.equal(set.ok, true, set.error);
  assert.match(String(set.result.passage), /sanctuary/);
  assert.ok(world.sheet(priest.id).features.some((feature) => feature.name === "Word of Recall sanctuary: Chapel of Dawn"));
  await asAi("move_party", { name: "Goblin Warren", visionClear: false });
  const recall = await world.invoke("use_spell_slot", { characterId: priest.id, spell: "Word of Recall", level: 7 });
  assert.equal(recall.ok, true, recall.error);
  const astray = await asAi("move_party", { name: "Gullhaven", visionClear: false });
  assert.equal(astray.ok, false);
  assert.match(astray.error, /only to Brother Aldo's sanctuary, Chapel of Dawn/);
  const home = await asAi("move_party", { name: "Chapel of Dawn", visionClear: false });
  assert.equal(home.ok, true, home.error);
  assert.equal(getCurrentLocation(world.campaignId).name, "Chapel of Dawn");
});

await test("Transport via Plants reaches only a place the caster has been", async () => {
  const world = await openWorld({ gameSettings: { worldSimulation: false } });
  const druid = world.addHero({ ...cleric(11), class: "druid", name: "Wren", spellcasting: { ability: "wis", known: [], cantrips: [], prepared: ["Transport via Plants"], slots: slotsOf(FULL_CASTER_SLOTS[10]) } });
  const asAi = (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turns.createDmTurn(world.campaignId, [], "ai").id }, { name, args });
  await asAi("move_party", { name: "Old Oak Grove", visionClear: false });
  await asAi("move_party", { name: "Gullhaven", visionClear: false });
  insertKnownLocation({ campaignId: world.campaignId, name: "Far Orchard" });
  const out = await world.invoke("use_spell_slot", { characterId: druid.id, spell: "Transport via Plants" });
  assert.equal(out.ok, true, out.error);
  const unseen = await asAi("move_party", { name: "Far Orchard", visionClear: false });
  assert.equal(unseen.ok, false);
  assert.match(unseen.error, /seen or touched/);
  const grove = await asAi("move_party", { name: "Old Oak Grove", visionClear: false });
  assert.equal(grove.ok, true, grove.error);
  assert.equal(getCurrentLocation(world.campaignId).name, "Old Oak Grove");
});

await test("Gate opens on the plane its reason names, and only on another plane", async () => {
  const { world, mage, asAi, cast, here } = await table();
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Diamond", qty: 1, worth: 5000 }] });
  const out = await cast(mage, "Gate", { reason: "a gate to the Nine Hells" });
  assert.equal(out.ok, true, out.error);
  const landed = await asAi("move_party", { name: "Iron Causeway", visionClear: false });
  assert.equal(landed.ok, true, landed.error);
  assert.equal(here().realmId, realms.getRealmByName(world.campaignId, "Nine Hells").id);
});

await test("Find the Path is refused, nothing spent, for a place on another plane", async () => {
  const { world, mage, cast } = await table();
  const fire = realms.createRealm(world.campaignId, { name: "Plane of Fire", kind: "plane" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Brass Hall", realmId: fire.id });
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Divinatory bones", qty: 1, worth: 100 }] });
  const out = await cast(mage, "Find the Path", { reason: "the way to Brass Hall" });
  assert.equal(out.ok, false);
  assert.match(out.error, /another/);
  assert.equal(slotsUsed(world.sheet(mage.id), 6), 0);
});

await test("Forbiddance wards a place for a day: a Teleport into it is turned aside, spent, and nobody moves", async () => {
  const { world, mage, asAi, cast, here } = await table();
  await asAi("move_party", { name: "Mirefield", visionClear: false });
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Powdered ruby and incense", qty: 1, worth: 1000 }] });
  const warded = await cast(mage, "Forbiddance");
  assert.equal(warded.ok, true, warded.error);
  assert.match(String(warded.result.passage), /wards Mirefield/);
  await asAi("move_party", { name: "Gullhaven", visionClear: false });
  await cast(mage, "Teleport");
  const turned = await asAi("move_party", { name: "Mirefield", visionClear: false });
  assert.equal(turned.ok, false);
  assert.match(turned.error, /Forbiddance wards Mirefield/);
  assert.equal(here().name, "Gullhaven");
  assert.equal(getClock(world.campaignId).passage, undefined, "the turned-aside spell was not spent");
});

// ---- what still rests with the GM ----

await gap("teleport-object-six-months", {
  rule: "An associated object counts for Teleport only if it was taken from the place within the last six months (SRD 5.1, Teleport).",
  where: "src/lib/dm/magic-arrival.ts teleportFamiliarity",
  severity: "low",
}, async () => {
  const { world, mage } = await table();
  insertKnownLocation({ campaignId: world.campaignId, name: "Royal Suite" });
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Bed linen from the Royal Suite", qty: 1 }] });
  const item = world.sheet(mage.id).equipment.find((line) => /linen/i.test(line.name));
  assert.ok(item.takenAt, "an item keeps no record of when it was taken, so a years-old keepsake counts as an associated object");
});

await gap("teleport-false-destination", {
  rule: "A place that no longer exists, or was only an illusion, is a false destination for Teleport (SRD 5.1).",
  where: "src/lib/dm/magic-arrival.ts teleportFamiliarity",
  severity: "low",
}, async () => {
  const { world, mage } = await table();
  insertKnownLocation({ campaignId: world.campaignId, name: "Burned Abbey", layoutDescription: "Razed to the ground years ago; nothing stands." });
  assert.equal(teleportFamiliarity(world.campaignId, [], [world.sheet(mage.id)], "Burned Abbey"), "false destination", "a place has no mark that it is gone, so it reads as known by description");
});

await gap("teleport-off-target-distance", {
  rule: "Off target, Teleport lands 1d10 x 1d10 percent of the distance away in a d8 direction (SRD 5.1); the server lands at another place of the realm and reports the share, since the region map keeps no scale.",
  where: "src/lib/dm/magic-arrival.ts elsewhereIn",
  severity: "low",
}, async () => {
  const { world } = await table();
  assert.ok(getLocationByName(world.campaignId, "Gullhaven").milesFrom, "places keep no distances between them to measure the miss by");
});

await gap("circle-starting-sigils", {
  rule: "A caster who first gains Teleportation Circle learns the sigil sequences of two circles on the Material Plane, chosen by the GM (SRD 5.1).",
  where: "src/lib/dm/magic-arrival.ts afterArrival",
  severity: "low",
}, async () => {
  const { world, mage } = await table();
  const sigils = world.sheet(mage.id).features.filter((feature) => feature.name.startsWith(logic.SIGIL_PREFIX));
  assert.equal(sigils.length, 2, "the two starting sigils are the GM's to grant (a story feature or a found item naming the circle)");
});

await gap("recall-sanctuary-deity", {
  rule: "Word of Recall's sanctuary must be a place dedicated to or strongly linked to the caster's deity (SRD 5.1).",
  where: "src/lib/dm/magic-passage.ts openPassage",
  severity: "low",
}, async () => {
  const world = await openWorld({ gameSettings: { worldSimulation: false } });
  const priest = world.addHero(cleric(11, { spellcasting: { prepared: ["Word of Recall"], slots: slotsOf(FULL_CASTER_SLOTS[10]) } }));
  await world.invoke("move_party", { name: "The Drunken Goat Tavern", visionClear: false });
  await world.invoke("use_spell_slot", { characterId: priest.id, spell: "Word of Recall" });
  assert.equal(world.sheet(priest.id).features.some((feature) => feature.name.includes("Drunken Goat")), false, "any place becomes a sanctuary: nothing records which places are a deity's");
});

await gap("forbiddance-portals", {
  rule: "Forbiddance also stops creatures entering the area through portals and by way of the Ethereal or Astral Plane (SRD 5.1).",
  where: "src/lib/dm/realm-travel.ts planCrossing",
  severity: "medium",
}, async () => {
  const { world, mage, asAi, cast, here } = await table();
  const glade = realms.createRealm(world.campaignId, { name: "The Feywild", kind: "plane" });
  insertKnownLocation({ campaignId: world.campaignId, name: "Thorn Arch", realmId: glade.id });
  realms.createCrossing(world.campaignId, { kind: "portal", fromRealm: "", toRealm: glade.id, fromPlace: "Gullhaven", toPlace: "Thorn Arch" });
  await world.invoke("move_party", { name: "Thorn Arch", visionClear: false });
  world.patch(mage.id, { equipment: [...world.sheet(mage.id).equipment, { name: "Powdered ruby and incense", qty: 1, worth: 1000 }] });
  await cast(mage, "Forbiddance");
  await world.invoke("move_party", { name: "Gullhaven", visionClear: false });
  await asAi("travel", { to: "Thorn Arch", by: "portal" });
  assert.equal(here().name, "Gullhaven", "a portal still opens into a warded place");
});

await gap("gate-planar-rulers", {
  rule: "A deity or planar ruler can keep a Gate from opening in their presence or their domain (SRD 5.1, Gate).",
  where: "src/lib/dm/magic-arrival.ts passageMove",
  severity: "low",
}, async () => {
  const { world } = await table();
  const hells = realms.createRealm(world.campaignId, { name: "Nine Hells", kind: "plane" });
  assert.ok("barsGates" in hells, "a realm records no ruler who bars Gate");
});

await finish();
