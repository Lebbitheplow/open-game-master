// A trap, a poison or a disease written in the workshop runs at the table
// by name, with the numbers its block gives (SRD 5.1, Running the Game:
// Traps, Poisons, Diseases). Before, the engine knew only the SRD's own:
// apply_hazard sized a trap by severity alone, and the afflict tool refused
// any poison or disease the book does not list, so a DM's "Marsh Fever" or
// "Nightshade" was narration with no numbers behind it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-workshop-hazards");
// Line endings as git wrote them: a Windows checkout reads CRLF.
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const { hazardCatalog } = await import("../src/lib/workshop/hazard-catalog.ts");
const { draftFromCatalog } = await import("../src/app/workshop/homebrew/draft.ts");

const world = await openWorld({ campaign: { maxPlayers: 12 } });
const homebrew = await world.route("homebrew");

async function brew(name, data) {
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "hazard", name, data }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.entry;
}

// "Start from" one of the SRD's, renamed.
async function brewCopy(srdName, name) {
  const row = hazardCatalog(srdName).find((entry) => entry.name === srdName);
  assert.ok(row, `${srdName} is not in the catalog`);
  return brew(name, draftFromCatalog("hazard", row).data);
}

const has = (id, name) => world.sheet(id).conditions.map((entry) => entry.toLowerCase()).includes(name);
const withDice = async (faces, run) => {
  world.clearDice();
  world.dice(...faces);
  try {
    return await run();
  } finally {
    world.clearDice();
  }
};

const blade = await brew("Scything Blade", {
  desc: "A blade swings out of the wall.",
  hazardKind: "trap",
  trap: { kind: "mechanical", trigger: "a loose flagstone", spot: { dc: 14, skill: "perception" }, save: { ability: "dex", dc: 14, halfOnSave: true }, damage: { dice: "3d10", type: "slashing" }, summary: "DC 14 Dexterity save, 3d10 slashing, half on a success." },
});
await brewCopy("Poison Needle", "Lockjaw Pin");
await brew("Nightshade", {
  desc: "A bitter tincture.",
  hazardKind: "poison",
  poison: { type: "ingested", dc: 14, damage: "2d8", conditions: ["poisoned"], minutes: 60, summary: "DC 14 CON: 2d8 poison and poisoned for an hour." },
});
await brew("Marsh Fever", {
  desc: "A fever of the fens.",
  hazardKind: "disease",
  disease: {
    condition: "marsh fever",
    infect: { ability: "con", dc: 12 },
    onset: { dice: "1", unit: "days" },
    exhaustion: 1,
    rest: { ability: "con", dc: 12, onSuccess: "recover", onFail: "worsen", successes: 2 },
    summary: "DC 12 CON; a day later a level of exhaustion; two successful rest saves cure it, a failure adds a level.",
  },
});

const hero = world.addHero({ class: "fighter", level: 5, maxHp: 60, abilities: { dex: 10, con: 10 } });

await test("A workshop trap springs by name with its own save and damage.", async () => {
  world.patch(hero.id, { currentHp: 60 });
  const out = await withDice([3, 5, 5, 5], () => world.invoke("apply_hazard", { type: "trap", trap: "Scything Blade", characterIds: [hero.id] }));
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.trap, "Scything Blade");
  assert.equal(world.sheet(hero.id).currentHp, 60 - 15, "a failed DC 14 save did not take 3d10 (5+5+5)");
});

await test("A workshop copy of the Poison Needle pricks for 1 piercing and 2d10 poison, then a DC 15 CON save or poisoned.", async () => {
  world.patch(hero.id, { currentHp: 60, conditions: [] });
  const out = await withDice([4, 6, 2], () => world.invoke("apply_hazard", { type: "trap", trap: "Lockjaw Pin", characterIds: [hero.id] }));
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(hero.id).currentHp, 60 - 1 - 10);
  assert.equal(has(hero.id, "poisoned"), true, "the failed save left no poison");
});

await test("A workshop poison is laid on by name: its DC, its damage and its condition.", async () => {
  world.patch(hero.id, { currentHp: 60, conditions: [] });
  const out = await withDice([5, 4, 4], () => world.invoke("afflict", { characterId: hero.id, kind: "poison", name: "Nightshade" }));
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(hero.id).currentHp, 60 - 8);
  assert.equal(has(hero.id, "poisoned"), true);
});

await test("A workshop disease incubates, shows its symptoms, worsens on a failed rest save and is cured by two successes.", async () => {
  const patient = world.addHero({ class: "fighter", level: 5, maxHp: 44, abilities: { con: 10 } });
  const out = await withDice([2], () => world.invoke("afflict", { characterId: patient.id, kind: "disease", name: "Marsh Fever" }));
  assert.equal(out.ok, true, out.error);
  assert.equal(has(patient.id, "marsh fever"), false, "symptoms before the incubation");
  // Half a day at a time: a whole day waited out ends in a night's long rest,
  // whose save would take the dice queued for the rests below.
  await world.invoke("pass_time", { amount: 12, unit: "hours" });
  await world.invoke("pass_time", { amount: 12, unit: "hours" });
  assert.equal(has(patient.id, "marsh fever"), true, "no symptoms after a day");
  assert.equal(world.sheet(patient.id).exhaustion, 1);
  const rest = async (face) => {
    await world.invoke("pass_time", { amount: 16, unit: "hours" });
    return withDice([face], () => world.invoke("take_rest", { kind: "long" }));
  };
  // The rest takes its own level off (1 to 0); the failed save puts one back.
  await rest(2);
  assert.equal(world.sheet(patient.id).exhaustion, 1, "a failed rest save did not worsen it");
  await rest(18);
  assert.equal(has(patient.id, "marsh fever"), true, "one success cured a disease that takes two");
  await rest(18);
  assert.equal(has(patient.id, "marsh fever"), false, "two successes did not cure it");
});

await test("The SRD's Oil of Taggit and Essence of Ether are found by their own names (an \"of\" in the name hid them).", async () => {
  for (const name of ["Oil of Taggit", "Essence of Ether"]) {
    const victim = world.addHero({ class: "fighter", level: 1, abilities: { con: 10 } });
    const out = await withDice([2], () => world.invoke("afflict", { characterId: victim.id, kind: "poison", name }));
    assert.equal(out.ok, true, `${name}: ${out.error ?? out.result?.error}`);
    assert.equal(has(victim.id, "unconscious"), true, `${name} left its victim awake`);
  }
});

await test("A workshop poison is found by its name however it is written: apostrophe, case, spacing.", async () => {
  await brew("Wyvern's Venom", {
    desc: "Milked from a wyvern's sting.",
    hazardKind: "poison",
    poison: { type: "injury", dc: 15, damage: "7d6", conditions: [], minutes: 0, summary: "DC 15 CON: 7d6 poison, half on a success." },
  });
  for (const name of ["Wyvern's Venom", "wyvern’s  venom", "WYVERN'S VENOM"]) {
    const victim = world.addHero({ class: "fighter", level: 1, abilities: { con: 10 } });
    const out = await withDice([1, 3, 3, 3, 3, 3, 3, 3], () => world.invoke("afflict", { characterId: victim.id, kind: "poison", name }));
    assert.equal(out.ok, true, `${name}: ${out.error ?? out.result?.error}`);
  }
});

await test("A workshop hazard is its author's: another DM's table does not know it.", async () => {
  const other = await openWorld();
  const stranger = other.addHero({ class: "fighter", level: 1 });
  const out = await other.invoke("afflict", { characterId: stranger.id, kind: "poison", name: "Nightshade" });
  assert.ok(out.error, "another table laid on this table's poison");
});

await test("A workshop trap whose failed save restrains with no rounds holds until a STR check against its DC breaks it, not forever.", async () => {
  // Saved by the workshop's form: "On a failure, also restrained", no
  // rounds, no escape picked. Before, the restraint had no end: no rest
  // ends it, clear_condition is refused it, and take_action escape found
  // nothing to break.
  await brew("Grasping Vines", {
    desc: "Vines lash out of the floor.",
    hazardKind: "trap",
    trap: { kind: "magic", trigger: "stepping on the moss", save: { ability: "dex", dc: 12, halfOnSave: false }, condition: "restrained", summary: "DC 12 Dexterity save or restrained." },
  });
  const caught = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, abilities: { dex: 10, str: 10 } });
  const sprung = await withDice([2], () => world.invoke("apply_hazard", { type: "trap", trap: "Grasping Vines", characterIds: [caught.id] }));
  assert.equal(sprung.ok, true, sprung.error);
  assert.equal(has(caught.id, "restrained"), true, "the failed save left no restraint");
  const strain = await withDice([11], () => world.invoke("take_action", { characterId: caught.id, action: "escape" }));
  assert.equal(strain.ok, true, strain.error ?? strain.result?.error);
  assert.equal(strain.result.success, false, "an 11 broke a DC 12 hold");
  const free = await withDice([12], () => world.invoke("take_action", { characterId: caught.id, action: "escape" }));
  assert.equal(free.ok, true, free.error ?? free.result?.error);
  assert.equal(free.result.success, true);
  assert.equal(has(caught.id, "restrained"), false);
});

await test("A workshop hazard under an SRD trap's, poison's or disease's name is refused with the reason, since the SRD's is always the one found.", async () => {
  const { publishedNameProblem } = await import("../src/lib/homebrew/published-names.ts");
  for (const name of ["Wyvern Poison", "poison needle", "Sewer Plague"]) {
    assert.match(publishedNameProblem("hazard", name) ?? "", /name of its own/, `${name} was not refused in the editor`);
  }
  assert.equal(publishedNameProblem("hazard", "Grave Moss"), null);
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", {
    method: "POST",
    body: JSON.stringify({ kind: "hazard", name: "Wyvern Poison", data: { desc: "", hazardKind: "poison", poison: { type: "injury", dc: 9, damage: "1d4", summary: "" } } }),
  }));
  assert.equal(response.status, 400, "the server saved a poison the SRD's Wyvern Poison would hide");
  assert.match((await response.json()).error, /SRD/);
});

await test("A new hazard switched to a poison or a disease saves with the values its form shows, with nothing picked again.", async () => {
  const { blankDraft, withHazardKind } = await import("../src/app/workshop/homebrew/draft.ts");
  const poison = withHazardKind(blankDraft("hazard").data, "poison");
  poison.poison = { ...poison.poison, damage: "2d6" };
  await brew("Grave Moss Tincture", poison);
  const disease = withHazardKind(blankDraft("hazard").data, "disease");
  disease.disease = { ...disease.disease, condition: "grey cough" };
  await brew("Grey Cough", disease);
  const back = withHazardKind(withHazardKind(poison, "trap"), "poison");
  assert.equal(back.poison.damage, "2d6", "switching kinds back and forth dropped what was written");
});

await test("A workshop trap renamed after it was set on a board is still the trap on that square, under its new name.", async () => {
  const { updateHomebrewCarried } = await import("../src/lib/db/homebrew-rename.ts");
  const { getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
  const { trapAt } = await import("../src/lib/srd/table-hazards.ts");
  await world.beginFight([{ monster: "goblin", count: 1 }]);
  const map = () => getBattleMapForEncounter(world.encounter().id);
  const open = map().terrain.split("").findIndex((tile, cell) => tile === "." && cell > map().width);
  const at = { fromX: open % map().width, fromY: Math.floor(open / map().width) };
  const placed = await world.invoke("apply_hazard", { type: "trap", trap: "Scything Blade", place: true, ...at });
  assert.equal(placed.ok, true, placed.error ?? placed.result?.error);
  const { forgetTableHazards } = await import("../src/lib/db/table-hazards.ts");
  // As the Homebrew route saves it: the rename, then the table's hazards read again.
  updateHomebrewCarried(world.owner.id, blade.id, { name: "Reaping Blade" });
  forgetTableHazards();
  const zones = map().spellZones.filter((zone) => /blade/i.test(zone.spell));
  assert.deepEqual(zones.map((zone) => zone.spell), ["Reaping Blade"], "the set trap still names the old trap");
  assert.ok(trapAt(zones[0].spell, world.campaignId), "the set trap's name finds no trap");
});

await test("A workshop trap with no save deals the damage its form holds to everyone it catches, where it dealt nothing.", async () => {
  await brew("Falling Blades", {
    desc: "Blades drop from the ceiling.",
    hazardKind: "trap",
    trap: { kind: "mechanical", trigger: "opening the door", damage: { dice: "2d6", type: "slashing" }, summary: "2d6 slashing to whoever opens the door." },
  });
  const struck = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  const out = await withDice([4, 5], () => world.invoke("apply_hazard", { type: "trap", trap: "Falling Blades", characterIds: [struck.id] }));
  assert.equal(out.ok, true, out.error ?? out.result?.error);
  assert.equal(world.sheet(struck.id).currentHp, 40 - 9, "the trap's damage with no save was never dealt");
});

await test("The hazard form says which of its fields are notes for the GM, since the table reads none of them.", () => {
  const source = read("src/app/workshop/homebrew/HazardFields.tsx");
  for (const field of ["Trigger", "Disarmed by", "Price (gp)"]) {
    const at = source.indexOf(`label={t("${field}")}`);
    assert.ok(at >= 0, field);
    assert.match(source.slice(at, source.indexOf("/>", at)), /hint=\{t\("(?:For the GM|A note for the GM)/, `${field} is not labelled as a note for the GM`);
  }
});

await test("A workshop trap edited from a restraint to a poisoning keeps no hold its first save worked out, so escape finds nothing to break.", async () => {
  const entry = await brew("Choking Spores", {
    desc: "A puff of spores.",
    hazardKind: "trap",
    trap: { kind: "mechanical", trigger: "lifting the lid", save: { ability: "con", dc: 12, halfOnSave: false }, condition: "restrained", summary: "DC 12 Constitution save or restrained." },
  });
  assert.equal(entry.data.trap.heldOnFail, undefined, "the save wrote down a hold the editor never shows");
  // The editor sends the stored block back with its condition changed.
  const one = await world.route("homebrew/[id]");
  world.signIn(world.owner);
  const response = await one.PATCH(
    new Request("http://test/", { method: "PATCH", body: JSON.stringify({ data: { ...entry.data, trap: { ...entry.data.trap, condition: "poisoned", rounds: 10 } } }) }),
    { params: Promise.resolve({ id: entry.id }) },
  );
  assert.equal(response.status, 200, JSON.stringify(await response.clone().json()));
  const { forgetTableHazards } = await import("../src/lib/db/table-hazards.ts");
  forgetTableHazards();
  const caught = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, abilities: { con: 10, str: 10 } });
  const sprung = await withDice([2], () => world.invoke("apply_hazard", { type: "trap", trap: "Choking Spores", characterIds: [caught.id] }));
  assert.equal(sprung.ok, true, sprung.error);
  assert.equal(has(caught.id, "poisoned"), true);
  // What take_action escape asks (a fight from above is still running, so
  // the hero's turn is not now).
  const { trapHoldOn } = await import("../src/lib/dm/trap-escape.ts");
  assert.equal(trapHoldOn(world.campaign(), world.sheet(caught.id)), null, "a poisoning became a Strength-check hold");
});

await test("A workshop trap with no save and four rows of unsaved damage saves a second time and deals its save's damage too; taking a save away never drops a row.", async () => {
  const four = [{ dice: "1", type: "acid" }, { dice: "1", type: "cold" }, { dice: "1", type: "fire" }, { dice: "1", type: "thunder" }];
  const entry = await brew("Alchemist's Cabinet", {
    desc: "Every vial breaks at once.",
    hazardKind: "trap",
    trap: { kind: "mechanical", trigger: "opening the cabinet", hit: four, damage: { dice: "2", type: "piercing" }, summary: "Glass and worse." },
  });
  assert.equal(entry.data.trap.hit.length, 4, "the save stored a fifth row the next save refuses");
  const one = await world.route("homebrew/[id]");
  world.signIn(world.owner);
  const again = await one.PATCH(new Request("http://test/", { method: "PATCH", body: JSON.stringify({ data: entry.data }) }), { params: Promise.resolve({ id: entry.id }) });
  assert.equal(again.status, 200, JSON.stringify(await again.clone().json()));
  const { forgetTableHazards } = await import("../src/lib/db/table-hazards.ts");
  forgetTableHazards();
  const struck = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  const out = await world.invoke("apply_hazard", { type: "trap", trap: "Alchemist's Cabinet", characterIds: [struck.id] });
  assert.equal(out.ok, true, out.error ?? out.result?.error);
  assert.equal(world.sheet(struck.id).currentHp, 40 - 6, "four rows and the save's damage");
  // The editor's "Save: none": the damage takes a free row, joins one of
  // its type when the four are taken, and otherwise the save stays with the
  // reason, never cut to four.
  const { trapWithoutSave } = await import("../src/app/workshop/homebrew/draft.ts");
  const saved = { save: { ability: "dex", dc: 12, halfOnSave: true }, damage: { dice: "2d6", type: "fire" }, condition: "prone" };
  assert.deepEqual(trapWithoutSave({ ...saved, hit: four.slice(0, 3) }).patch.hit.at(-1), { dice: "2d6", type: "fire" });
  assert.deepEqual(trapWithoutSave({ ...saved, hit: four }).patch.hit.find((part) => part.type === "fire"), { dice: "1+2d6", type: "fire" });
  assert.deepEqual(trapWithoutSave({ ...saved, damage: { dice: "2d6", type: "poison" }, hit: four }), { full: "damage" });
  assert.deepEqual(trapWithoutSave({ ...saved, conditionsAlways: ["blinded", "deafened", "poisoned", "restrained"] }), { full: "condition" });
  assert.deepEqual(trapWithoutSave(saved).patch.conditionsAlways, ["prone"]);
});

await test("A workshop trap's failed save that blinds with no rounds blinds for a minute, and only a restraint or a grapple is a hold broken by a check.", async () => {
  const { failureHolds, failureLapses, playableTrap } = await import("../src/lib/srd/trap-specs.ts");
  const save = { ability: "dex", dc: 12, halfOnSave: false };
  for (const condition of ["restrained", "grappled"]) {
    assert.equal(failureHolds({ save, condition }), true, condition);
  }
  for (const condition of ["poisoned", "blinded", "frightened", "charmed", "paralyzed", "unconscious", "prone"]) {
    assert.equal(failureHolds({ save, condition }), false, `${condition} became a Strength-check hold`);
  }
  assert.equal(failureLapses({ save, condition: "prone" }), false, "standing up ends prone");
  assert.equal(playableTrap({ kind: "magic", trigger: "", save, condition: "frightened", summary: "" }).rounds, 10);
  assert.equal(playableTrap({ kind: "magic", trigger: "", save, condition: "restrained", summary: "" }).rounds, undefined);
  await brew("Blinding Dust", {
    desc: "A cloud of grit.",
    hazardKind: "trap",
    trap: { kind: "mechanical", trigger: "opening the chest", save: { ability: "con", dc: 12, halfOnSave: false }, condition: "blinded", summary: "DC 12 Constitution save or blinded." },
  });
  const caught = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, abilities: { con: 10 } });
  const sprung = await withDice([2], () => world.invoke("apply_hazard", { type: "trap", trap: "Blinding Dust", characterIds: [caught.id] }));
  assert.equal(sprung.ok, true, sprung.error);
  assert.equal(has(caught.id, "blinded"), true);
  assert.match(JSON.stringify(sprung.result), /blinded for 1 minute/, JSON.stringify(sprung.result));
  const { trapHoldOn } = await import("../src/lib/dm/trap-escape.ts");
  assert.equal(trapHoldOn(world.campaign(), world.sheet(caught.id)), null, "a blinding became a Strength-check hold");
  // The form shows the minute in the rounds field rather than leaving it empty.
  const source = read("src/app/workshop/homebrew/HazardFields.tsx");
  assert.match(source, /label=\{t\("For \(rounds\)"\)\} value=\{num\(block\.rounds, 0\) \|\| \(lapses \? TRAP_CONDITION_ROUNDS : ""\)\}/);
});

await test("A workshop trap renamed while it holds an enemy is still the hold escape breaks, as it is for a character and the trap a character carries.", async () => {
  const snare = await brew("Snare Wire", {
    desc: "A noose of wire.",
    hazardKind: "trap",
    trap: { kind: "mechanical", trigger: "a step in the loop", save: { ability: "dex", dc: 12, halfOnSave: false }, condition: "restrained", summary: "DC 12 Dexterity save or restrained." },
  });
  const caught = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, abilities: { dex: 10 }, equipment: [{ name: "Snare Wire", qty: 1 }] });
  const sprung = await withDice([2], () => world.invoke("apply_hazard", { type: "trap", trap: "Snare Wire", characterIds: [caught.id] }));
  assert.equal(sprung.ok, true, sprung.error);
  const { getDatabase } = await import("../src/lib/db/core.ts");
  const { getEnemy, listEnemies } = await import("../src/lib/db/encounters.ts");
  const foe = listEnemies(world.encounter().id)[0];
  getDatabase().prepare(`UPDATE encounter_enemies SET conditions_json = ?, condition_meta_json = ? WHERE id = ?`).run(JSON.stringify(["restrained"]), JSON.stringify({ restrained: { source: "Snare Wire" } }), foe.id);
  const { updateHomebrewCarried } = await import("../src/lib/db/homebrew-rename.ts");
  const { forgetTableHazards } = await import("../src/lib/db/table-hazards.ts");
  const { trapHoldOn } = await import("../src/lib/dm/trap-escape.ts");
  updateHomebrewCarried(world.owner.id, snare.id, { name: "Snare Line" });
  forgetTableHazards();
  assert.equal(trapHoldOn(world.campaign(), world.sheet(caught.id))?.trap, "Snare Line", "the hold still names the old trap, so escape finds nothing to break");
  const held = getEnemy(foe.id);
  assert.equal(trapHoldOn(world.campaign(), held)?.trap, "Snare Line", "an enemy's hold still names the old trap");
  assert.deepEqual(world.sheet(caught.id).equipment.map((item) => item.name).filter((name) => /snare/i.test(name)), ["Snare Line"], "the carried trap kept the old name");
});

finish();
