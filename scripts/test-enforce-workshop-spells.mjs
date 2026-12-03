// A spell written in the workshop resolves by the block it carries, the
// same way a published spell resolves by the SRD's (SRD 5.1, Spellcasting:
// Saving Throws, Attack Rolls, Areas of Effect, Combining Magical Effects).
// The homebrew boundary used to keep five fields of a spell's mechanics, and
// a copy of a published spell started with none of them: a renamed Web was
// read from its prose alone and lost its escape check, and the escape, the
// turn-end saves and the auras of a homebrew spell were looked up without
// the table's authors, so they found nothing. A monster built in the
// workshop that knew a homebrew spell could not cast it at all.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster, closeTables, enemyOf, field, FIGHTER, table } from "./lib/enforce-spell-kit.mjs";
import { layMap } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-enforce-workshop-spells");
const { spellMechanicsFor } = await import("../src/lib/content/index.ts");
const { draftFromCatalog } = await import("../src/app/workshop/homebrew/draft.ts");
const { checkSpellMech } = await import("../src/lib/homebrew/spell-mech-schema.ts");
const { spellDamageFor, findSpellByName, searchSpells } = await import("../src/lib/content/index.ts");
const { createHomebrew } = await import("../src/lib/db/homebrew.ts");

// The SRD 5.1 text of Web, as the content pack stores it.
const WEB = {
  name: "Web",
  level: 2,
  school: "conjuration",
  data: {
    desc: "You conjure a mass of thick, sticky webbing at a point of your choice within range. The webs fill a 20-foot cube from that point for the duration. The webs are difficult terrain and lightly obscure their area.\n\nIf the webs aren't anchored between two solid masses (such as walls or trees) or layered across a floor, wall, or ceiling, the conjured web collapses on itself, and the spell ends at the start of your next turn. Webs layered over a flat surface have a depth of 5 feet.\n\nEach creature that starts its turn in the webs or that enters them during its turn must make a Dexterity saving throw. On a failed save, the creature is restrained as long as it remains in the webs or until it breaks free.\n\nA creature restrained by the webs can use its action to make a Strength check against your spell save DC. If it succeeds, it is no longer restrained.\n\nThe webs are flammable. Any 5-foot cube of webs exposed to fire burns away in 1 round, dealing 2d4 fire damage to any creature that starts its turn in the fire.",
    level_int: 2,
    classes: [{ name: "Sorcerer" }, { name: "Wizard" }],
    concentration: true,
    casting_time: "1 action",
    range: "60 feet",
    components: "V, S, M",
    duration: "Up to 1 hour",
  },
};

// The copy a DM gets from "start from" Web, renamed: what CatalogStart hands
// draftFromCatalog, the published block included.
function silkbindData() {
  const mech = spellMechanicsFor({ spell: "Web" })?.mech;
  assert.ok(mech, "the engine has no block for Web");
  const draft = draftFromCatalog("spell", { ...WEB, mech });
  return draft.data;
}

async function brew(world, name, data) {
  const route = await world.route("homebrew");
  world.signIn(world.owner);
  return call(route, "POST", { kind: "spell", name, data });
}

await test("A renamed copy of Web keeps the published block: restrained on a failed DEX save, no fire, and a STR check to break free.", async () => {
  const data = silkbindData();
  assert.deepEqual(data.mech.condition.escape, ["str"], "the copy did not carry Web's escape check");
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", ["Silkbind"])]);
  const made = await brew(world, "Silkbind", data);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.deepEqual(made.json.entry.data.mech.condition.escape, ["str"]);
  world.dice(1, 4, 4);
  const out = await world.invoke("cast_at_enemy", { characterId: wizard.id, targetEnemyId: goblin.id, spell: "Silkbind", saveAbility: "dex", level: 2 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  const held = enemyOf(world, goblin.id);
  assert.ok(held.conditions.includes("restrained"), "Silkbind did not restrain");
  assert.equal(held.currentHp, held.maxHp, "Silkbind dealt damage");
  assert.equal(held.conditionMeta.restrained?.spell, "Silkbind");
  const { enemySpellHold } = await import("../src/lib/dm/spell-escape.ts");
  assert.equal(enemySpellHold(world.campaign(), held), true, "the hold was not read from the homebrew spell");
});

await test("A monster built in the workshop casts the table's homebrew spell from its own list, at its own DC.", async () => {
  const data = silkbindData();
  const { world, sheets: [wizard], enemies: [goblin] } = await table([caster("wizard", "int", [])]);
  assert.equal((await brew(world, "Silkbind", data)).status, 201);
  const stats = {
    ...goblin.stats,
    spells: ["Silkbind"],
    spellcasting: { dc: 14, attack: 6, ability: "int", casterLevel: 5, slots: { 2: 2 }, spells: [{ name: "Silkbind", level: 2 }] },
  };
  // Stage the block the way start_encounter writes one (enforce-combat's setEnemy).
  const { combatKit } = await import("./lib/enforce-combat.mjs");
  const kit = await combatKit(world);
  kit.setEnemy(goblin.id, { stats });
  kit.freshRound();
  world.dice(1);
  const out = await world.invoke("cast_at_player", { characterId: wizard.id, casterEnemyId: goblin.id, spell: "Silkbind", saveAbility: "wis", dc: 5 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.ok(world.sheet(wizard.id).conditions.includes("restrained"), "the homebrew spell did not restrain");
});

await test("A spell block the engine could not run is refused when it is saved, naming the field.", async () => {
  const { world } = await table([caster("wizard", "int", [])]);
  const bad = await brew(world, "Broken Bolt", {
    desc: "A bolt.",
    level: 1,
    mech: { resolution: "save", save: "dex", dice: { base: "banana", baseLevel: 1 } },
  });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /dice\.base/);
  assert.ok("error" in checkSpellMech({ resolution: "save", save: "dex", aura: { radiusFeet: 10, save: "wis", dice: "9d999x", baseLevel: 3, type: "fire", halfOnSave: true } }));
});

await test("A workshop copy keeps every field of the engine's own row: Witch Bolt's later beam, Destructive Wave's choice of type.", () => {
  // The schema's parse drops a key it does not name; a copy of Witch Bolt
  // lost repeatDice and its later turns dealt nothing.
  const bolt = checkSpellMech({ resolution: "attack", attack: "ranged", damageType: "lightning", repeat: "action", repeatDice: "1d12" });
  assert.ok("mech" in bolt, JSON.stringify(bolt));
  assert.equal(bolt.mech.repeatDice, "1d12");
  assert.ok("error" in checkSpellMech({ resolution: "attack", repeat: "action", repeatDice: "1d999x" }), "dice the table cannot roll are refused");
});

// ---- a spell the DM wrote, cast by a player at the table ----

// The DM's spell attack, with its dice in the block and none in the words,
// so nothing but the block can tell pc_attack what to roll.
const FROST_LANCE = {
  desc: "A lance of frost streaks toward a creature within range.",
  level: 1,
  classes: ["wizard"],
  school: "evocation",
  casting_time: "1 action",
  range: "60 feet",
  mech: { resolution: "attack", attack: "ranged", damageType: "cold", dice: { base: "2d8", perSlotLevel: "1d8", baseLevel: 1 } },
};

// A fighter first, so the wizard is a second player's sheet, not the owner's.
async function playerTable(prepared, cantrips = []) {
  const { world, sheets: [, wizard], enemies } = await table([FIGHTER, caster("wizard", "int", prepared, cantrips)]);
  assert.notEqual(wizard.userId, world.owner.id, "the wizard is the owner's own sheet");
  return { world, wizard, enemies };
}

await test("A player casts the DM's spell attack from the Hand, which sends no dice: pc_attack rolls the block's.", async () => {
  const { world, wizard, enemies: [goblin] } = await playerTable(["Frost Lance"]);
  assert.equal((await brew(world, "Frost Lance", FROST_LANCE)).status, 201);
  const out = await world.invoke("pc_attack", { characterId: wizard.id, attacker: wizard.name, targetEnemyId: goblin.id, spell: "Frost Lance", level: 1 });
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.error, undefined, out.result.error);
  assert.match(JSON.stringify(out.result), /2d8/, "the block's dice were not rolled");
});

await test("learn_spell files the DM's cantrip among a player's cantrips, not against their spell allowance.", async () => {
  const { world, wizard } = await playerTable([]);
  assert.equal((await brew(world, "Frost Flick", { ...FROST_LANCE, level: 0, mech: { ...FROST_LANCE.mech, dice: { base: "1d8", baseLevel: 0 } } })).status, 201);
  const out = await world.invoke("learn_spell", { characterId: wizard.id, spell: "Frost Flick", action: "add", reason: "taught by the GM" });
  assert.equal(out.ok, true, out.error ?? JSON.stringify(out.result));
  const spells = world.sheet(wizard.id).spellcasting;
  assert.ok(spells.cantrips.includes("Frost Flick"), "the cantrip is not among the cantrips");
  assert.ok(!spells.prepared.includes("Frost Flick") && !spells.known.includes("Frost Flick"), "the cantrip was filed as a levelled spell");
});

await test("A spell moved to another level after its dice were typed counts its upcast from its new level, saved or stored.", async () => {
  const { world } = await table([caster("wizard", "int", [])]);
  // The editor stamped the level the dice were first typed at (1st), and the
  // DM then made it a 3rd level spell.
  const stale = { ...FROST_LANCE, level: 3, mech: { ...FROST_LANCE.mech, aura: { radiusFeet: 10, save: "wis", dice: "1d6", perSlotLevel: "1d6", baseLevel: 1, type: "cold", halfOnSave: true } } };
  const saved = await brew(world, "Rime Spear", stale);
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  assert.equal(saved.json.entry.data.mech.dice.baseLevel, 3);
  assert.equal(saved.json.entry.data.mech.aura.baseLevel, 3);
  assert.equal(spellDamageFor({ spell: "Rime Spear", userId: world.owner.id, casterLevel: 9, slotLevel: 3 })?.dice, "2d8", "a 3rd level spell rolled extra dice from its own slot");
  // A row stored before the save rebased it reads back at its own level.
  createHomebrew(world.owner.id, { kind: "spell", name: "Old Rime", data: stale });
  assert.equal(spellDamageFor({ spell: "Old Rime", userId: world.owner.id, casterLevel: 9, slotLevel: 3 })?.dice, "2d8");
  assert.equal(spellDamageFor({ spell: "Old Rime", userId: world.owner.id, casterLevel: 9, slotLevel: 4 })?.dice, "3d8");
});

await test("A duration of \"Concentration, up to 1 minute\" asks for concentration though the box was left empty.", async () => {
  const { world } = await table([caster("wizard", "int", [])]);
  const saved = await brew(world, "Frost Shackle", { ...FROST_LANCE, duration: "Concentration, up to 1 minute" });
  assert.equal(saved.status, 201, JSON.stringify(saved.json));
  assert.equal(saved.json.entry.data.concentration, true);
  // A row stored before the save read the duration reads it now too.
  createHomebrew(world.owner.id, { kind: "spell", name: "Old Shackle", data: { ...FROST_LANCE, duration: "Concentration, up to 1 minute" } });
  assert.equal(findSpellByName("Old Shackle", world.owner.id)?.concentration, true);
});

await test("A feat that asks for an attack cantrip offers the DM's cantrip whose block makes a spell attack, whatever its words.", async () => {
  const { world } = await table([caster("wizard", "int", [])]);
  createHomebrew(world.owner.id, { kind: "spell", name: "Frost Flick", data: { ...FROST_LANCE, level: 0 } });
  const offered = searchSpells({ q: "Frost Flick", userIds: [world.owner.id], level: 0, exactLevel: true, attack: true, limit: 10 });
  assert.ok(offered.some((entry) => entry.name === "Frost Flick"), "the attack cantrip was not offered");
});

await test("A player's spell attack the DM set to melee (touch) with a touch range reaches only a creature beside them; one with 30 feet keeps its reach.", async () => {
  const { world, wizard, enemies: [goblin] } = await playerTable(["Grave Grip", "Vine Lash"]);
  assert.equal((await brew(world, "Grave Grip", { ...FROST_LANCE, range: "Touch", mech: { ...FROST_LANCE.mech, attack: "melee" } })).status, 201);
  assert.equal((await brew(world, "Vine Lash", { ...FROST_LANCE, range: "30 feet", mech: { ...FROST_LANCE.mech, attack: "melee" } })).status, 201);
  const fighter = world.sheets().find((entry) => entry.id !== wizard.id);
  // Thirty feet apart: well inside the text's 60 feet, out of a touch's reach.
  await layMap(world, field(20), { [wizard.id]: { x: 2, y: 2 }, [goblin.id]: { x: 8, y: 2 }, [fighter.id]: { x: 15, y: 4 } });
  const far = await world.invoke("pc_attack", { characterId: wizard.id, attacker: wizard.name, targetEnemyId: goblin.id, spell: "Grave Grip", level: 1 });
  assert.notEqual(far.ok, true, `a touch reached 30 feet: ${JSON.stringify(far)}`);
  assert.doesNotMatch(String(far.error ?? far.result?.error ?? ""), /damage dice|unknown spell/i, "refused for another reason than its reach");
  // A copy of a reach spell (Thorn Whip's 30 feet) reaches the goblin 30 feet away.
  const lash = await world.invoke("pc_attack", { characterId: wizard.id, attacker: wizard.name, targetEnemyId: goblin.id, spell: "Vine Lash", level: 1 });
  assert.equal(lash.ok, true, lash.error ?? lash.result?.error);
  await layMap(world, field(20), { [wizard.id]: { x: 2, y: 2 }, [goblin.id]: { x: 3, y: 2 }, [fighter.id]: { x: 15, y: 4 } });
  const near = await world.invoke("pc_attack", { characterId: wizard.id, attacker: wizard.name, targetEnemyId: goblin.id, spell: "Grave Grip", level: 1 });
  assert.equal(near.ok, true, near.error ?? near.result?.error);
});

await test("The Hand's lookup of a spell already on a sheet finds the DM's archived homebrew spell, which still casts.", async () => {
  const { world } = await table([caster("wizard", "int", [])]);
  const made = await brew(world, "Frost Lance", FROST_LANCE);
  assert.equal(made.status, 201);
  const { archiveHomebrew } = await import("../src/lib/db/homebrew.ts");
  assert.equal(archiveHomebrew(world.owner.id, made.json.entry.id), true);
  const route = await world.route("content/[kind]");
  world.signIn(world.owner);
  const ask = (extra) => call(route, "GET", undefined, { kind: "spells" }, `http://test/api/content/spells?q=Frost%20Lance&limit=8&campaign=${world.campaignId}${extra}`);
  const held = await ask("&held=1");
  assert.equal(held.status, 200, JSON.stringify(held.json));
  assert.ok(held.json.results.some((row) => row.name === "Frost Lance"), "the archived spell on a sheet has no card");
  const picker = await ask("");
  assert.ok(!picker.json.results.some((row) => row.name === "Frost Lance"), "an archived spell is offered to new pickers");
});

await test("The engine lays the area the card lays: the block's shape first, then the spell a copy runs as, then the words.", async () => {
  const { world } = await table([caster("wizard", "int", [])]);
  const { spellAreaShape } = await import("../src/lib/dm/aoe-shape.ts");
  const mech = { resolution: "save", save: "dex", halfOnSave: true, damageType: "cold", area: true, areaFeet: 15, areaShape: "cone" };
  createHomebrew(world.owner.id, { kind: "spell", name: "Frost Fan", data: { ...FROST_LANCE, range: "Self", desc: "Frost bursts from your hands.", mech } });
  assert.deepEqual(spellAreaShape("Frost Fan", [world.owner.id]), { shape: "cone", feet: 15, self: true });
  // A copy of Cone of Cold whose words were rewritten to a sphere still lays
  // Cone of Cold's cone, as its card does.
  createHomebrew(world.owner.id, { kind: "spell", name: "Winter's Breath", data: { ...FROST_LANCE, level: 5, range: "Self", runsAs: "Cone of Cold", desc: "Each creature in a 20-foot-radius sphere must make a Constitution saving throw.", mech: { resolution: "save", save: "con", halfOnSave: true, area: true } } });
  const { blastShape } = await import("../src/lib/battlemap/area-shape.ts");
  assert.deepEqual(spellAreaShape("Winter's Breath", [world.owner.id]), blastShape("Cone of Cold"));
  assert.equal(spellAreaShape("Winter's Breath", [world.owner.id])?.shape, "cone");
  // A copy of Fireball that says 40 feet keeps Fireball's sphere at its own 40.
  createHomebrew(world.owner.id, { kind: "spell", name: "Greater Fireball", data: { ...FROST_LANCE, level: 4, range: "150 feet", runsAs: "Fireball", desc: "Each creature in a 40-foot-radius sphere centered on that point must make a Dexterity saving throw.", mech: { resolution: "save", save: "dex", halfOnSave: true } } });
  assert.deepEqual(spellAreaShape("Greater Fireball", [world.owner.id]), { ...blastShape("Fireball"), feet: 40 });
  // Its block's size wins over its words.
  createHomebrew(world.owner.id, { kind: "spell", name: "Wide Fireball", data: { ...FROST_LANCE, level: 4, range: "150 feet", runsAs: "Fireball", desc: "Each creature in a 40-foot-radius sphere must make a Dexterity saving throw.", mech: { resolution: "save", save: "dex", halfOnSave: true, area: true, areaFeet: 30 } } });
  assert.equal(spellAreaShape("Wide Fireball", [world.owner.id])?.feet, 30);
  // A shape kept after "Fills an area" was unticked lays nothing of its own.
  createHomebrew(world.owner.id, { kind: "spell", name: "Frost Point", data: { ...FROST_LANCE, desc: "A shard strikes one creature.", mech: { ...mech, area: undefined } } });
  assert.equal(spellAreaShape("Frost Point", [world.owner.id]), null);
});

await closeTables();
finish();
