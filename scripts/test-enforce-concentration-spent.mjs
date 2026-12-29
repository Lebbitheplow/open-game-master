// Concentration lasts no longer than the spell (src/lib/dm/concentration-upkeep.ts),
// the noise a cast makes ends hiding (src/lib/dm/attack-marks.ts), and a buff
// worded for the party lands on it when nobody is named (src/lib/dm/buff-party.ts).
// Arc run 2026-12-28, #16, #94 and #49: a wizard went on "concentrating" on a
// Hold Person its target had shaken off and was asked for saves to keep it, a
// wizard who threw a Fireball from the road stayed hidden, and Pass without
// Trace covered the druid alone.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { caster, closeTables, enemyOf, FIGHTER, table } from "./lib/enforce-spell-kit.mjs";
import { board, holdTurn } from "./lib/enforce-zones.mjs";

const { test, finish } = suite("test-enforce-concentration-spent");
const { setEnemyConcentration, patchEnemyConditions } = await import("../src/lib/db/encounters.ts");
const { optionFeatureName } = await import("../src/lib/srd/options.ts");
const { MECH_OVERRIDES } = await import("../src/lib/srd/spell-mechanics.ts");

const WIZARD = { name: "Ode", ...caster("wizard", "int", ["Hold Person", "Fear", "Web", "Eyebite", "Suggestion", "Fireball", "Greater Invisibility"], ["Fire Bolt"], 17) };
const DRUID = { name: "Wren", ...caster("druid", "wis", ["Pass without Trace", "Water Breathing"], [], 9) };
const CLERIC = { name: "Ibbeth", ...caster("cleric", "wis", ["Bless", "Beacon of Hope", "Holy Aura", "Shield of Faith"], [], 17), equipment: [{ name: "Reliquary", qty: 1, worth: 1000 }] };
const SARN = { name: "Sarnivax", ...FIGHTER };
const ISK = { name: "Isk", ...FIGHTER };
const keeps = (world, id) => world.sheet(id).concentratingOn ?? null;
const said = (out) => JSON.stringify(out.result ?? out);
const HUMAN = { type: "humanoid" };

async function held(count = 1, level = 2) {
  const at = await table([WIZARD, SARN], count, HUMAN);
  at.world.dice(...new Array(count).fill(1));
  for (const foe of at.enemies) {
    const out = await at.world.invoke("cast_at_enemy", { characterId: at.sheets[0].id, targetEnemyId: foe.id, spell: "Hold Person", level });
    assert.equal(out.ok, true, out.error);
  }
  at.world.clearDice();
  assert.equal(keeps(at.world, at.sheets[0].id), "Hold Person");
  return at;
}

await test("Hold Person its only target saves against holds nobody: the caster is not left concentrating, and the answer says so.", async () => {
  const { world, sheets, enemies } = await table([WIZARD], 1, HUMAN);
  world.dice(20);
  const out = await world.invoke("cast_at_enemy", { characterId: sheets[0].id, targetEnemyId: enemies[0].id, spell: "Hold Person", level: 2 });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.equal(keeps(world, sheets[0].id), null);
});

await test("The held creature's condition cleared by hand ends the concentration in the same call.", async () => {
  const { world, sheets, enemies } = await held();
  const out = await world.invoke("clear_condition", { enemyId: enemies[0].id, condition: "paralyzed" });
  assert.equal(out.ok, true, out.error);
  assert.equal(keeps(world, sheets[0].id), null);
  assert.match(said(out), /no longer concentrating on Hold Person/);
});

await test("The last held creature's death ends it; one of two dying does not.", async () => {
  const { world, sheets, enemies } = await held(2, 3);
  const slay = (id) => world.invoke("damage_enemy", { enemyId: id, amount: 200, damageType: "force", reason: "a fall" });
  const first = await slay(enemies[0].id);
  assert.equal(first.ok, true, first.error);
  assert.equal(keeps(world, sheets[0].id), "Hold Person", "the second soldier is still held");
  const second = await slay(enemies[1].id);
  assert.equal(second.ok, true, second.error);
  assert.equal(keeps(world, sheets[0].id), null);
});

await test("What outlasts its first blow holds on: Mislead's double after its bard is seen, Branding Smite's glow after the hit.", async () => {
  for (const [who, spell, level] of [[{ name: "Lark", ...caster("bard", "cha", ["Mislead"], [], 17) }, "Mislead", 5], [{ name: "Aldis", ...caster("paladin", "cha", ["Branding Smite"], [], 17) }, "Branding Smite", 2]]) {
    const { world, sheets, enemies } = await table([who], 1, { ac: 5, maxHp: 100, currentHp: 100 });
    const cast = await world.invoke("cast_buff", { characterId: sheets[0].id, spell, level });
    assert.equal(cast.ok, true, cast.error);
    world.clearDice();
    holdTurn(world, sheets[0].id);
    world.dice(15, 1, 1, 1);
    const hit = await world.invoke("pc_attack", { characterId: sheets[0].id, targetEnemyId: enemies[0].id, weapon: "Unarmed Strike" });
    world.clearDice();
    assert.equal(hit.ok, true, hit.error);
    assert.deepEqual(world.sheet(sheets[0].id).conditions, [], `${spell}'s own mark is spent by the blow`);
    assert.equal(keeps(world, sheets[0].id), spell);
  }
});

await test("One casting shared out a creature a call keeps its concentration while a share is left to spend.", async () => {
  const { world, sheets, enemies } = await table([WIZARD], 2, HUMAN);
  world.dice(20, 1);
  // As it is: the kit's own cast starts a fresh turn, and a casting is shared inside one.
  holdTurn(world, sheets[0].id);
  const cast = (foe) => world.invokeAsIs("cast_at_enemy", { characterId: sheets[0].id, targetEnemyId: foe.id, spell: "Hold Person", level: 3 });
  assert.equal((await cast(enemies[0])).ok, true);
  const second = await cast(enemies[1]);
  world.clearDice();
  assert.equal(second.ok, true, second.error);
  assert.equal(keeps(world, sheets[0].id), "Hold Person");
  assert.equal(world.sheet(sheets[0].id).spellcasting.slots["3"].used, 1, "one slot paid for both");
});

await test("A spell used again each turn, and one that lies on the ground, go on with nobody caught.", async () => {
  const eye = await table([WIZARD], 1, HUMAN);
  eye.world.dice(20);
  const gaze = await eye.world.invoke("cast_at_enemy", { characterId: eye.sheets[0].id, targetEnemyId: eye.enemies[0].id, spell: "Eyebite", level: 6, condition: "frightened" });
  eye.world.clearDice();
  assert.equal(gaze.ok, true, gaze.error);
  assert.equal(keeps(eye.world, eye.sheets[0].id), "Eyebite");
  const web = await board([WIZARD], { 0: { x: 2, y: 2 }, e0: { x: 11, y: 4 } });
  web.world.dice(20);
  const spun = await web.world.invoke("aoe_damage", { casterCharacterId: web.sheets[0].id, spell: "Web", level: 2, enemyIds: [web.enemies[0].id], atX: 11, atY: 4 });
  web.world.clearDice();
  assert.equal(spun.ok, true, spun.error);
  assert.equal(keeps(web.world, web.sheets[0].id), "Web");
});

await test("A creature's own spell the hero has thrown off leaves it free of concentration too.", async () => {
  const { world, sheets, enemies } = await table([SARN], 1, HUMAN);
  setEnemyConcentration(enemies[0].id, "Hold Person");
  world.patch(sheets[0].id, { conditions: ["paralyzed"], conditionMeta: { paralyzed: { spell: "Hold Person", source: enemies[0].id } } });
  const other = await world.invoke("set_condition", { characterId: sheets[0].id, condition: "prone" });
  assert.equal(other.ok, true, other.error);
  assert.equal(enemyOf(world, enemies[0].id).concentration, "Hold Person");
  const out = await world.invoke("clear_condition", { characterId: sheets[0].id, condition: "paralyzed" });
  assert.equal(out.ok, true, out.error);
  assert.equal(enemyOf(world, enemies[0].id).concentration ?? null, null);
  patchEnemyConditions(enemies[0].id, [], {});
});

const hide = (world, id) => world.patch(id, { conditions: ["hidden"], conditionMeta: { hidden: { stealth: 22 } } });

await test("A Fireball thrown from hiding is heard: the caster is no longer hidden, and the answer says so.", async () => {
  const { world, sheets, enemies } = await board([WIZARD], { 0: { x: 2, y: 4 }, e0: { x: 14, y: 4 } });
  hide(world, sheets[0].id);
  const out = await world.invoke("aoe_damage", { casterCharacterId: sheets[0].id, spell: "Fireball", level: 3, enemyIds: [enemies[0].id], atX: 14, atY: 4 });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(world.sheet(sheets[0].id).conditions, []);
  assert.match(said(out), /speaks the spell aloud and is no longer hidden/);
});

await test("Shield of Faith on a friend is spoken too; Subtle Spell keeps the caster hidden.", async () => {
  const { world, sheets } = await table([{ ...CLERIC }, SARN]);
  hide(world, sheets[0].id);
  const out = await world.invoke("cast_buff", { characterId: sheets[0].id, spell: "Shield of Faith", targetCharacterIds: [sheets[1].id] });
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(sheets[0].id).conditions.includes("hidden"), false);
  assert.match(said(out), /no longer hidden/);

  const quiet = await table([{ name: "Veydra", ...caster("sorcerer", "cha", [], [], 9), spellcasting: { ...caster("sorcerer", "cha", [], [], 9).spellcasting, known: ["Fireball"] } }]);
  quiet.world.patch(quiet.sheets[0].id, { features: [...quiet.world.sheet(quiet.sheets[0].id).features, { name: optionFeatureName("metamagic", "Subtle Spell"), source: "class" }] });
  hide(quiet.world, quiet.sheets[0].id);
  const paid = await quiet.world.invoke("use_resource", { characterId: quiet.sheets[0].id, resource: "sorcery_points", variant: "Subtle Spell" });
  assert.equal(paid.ok, true, paid.error);
  const cast = await quiet.world.invoke("aoe_damage", { casterCharacterId: quiet.sheets[0].id, spell: "Fireball", level: 3, enemyIds: [quiet.enemies[0].id] });
  assert.equal(cast.ok, true, cast.error);
  assert.equal(quiet.world.sheet(quiet.sheets[0].id).conditions.includes("hidden"), true);
});

const buffed = (world, sheets, name) => sheets.filter((sheet) => world.sheet(sheet.id).conditions.some((entry) => entry.toLowerCase() === name)).map((sheet) => sheet.name);

await test("Pass without Trace with nobody named, or the druid alone, covers the party within 30 feet and leaves out whoever is further.", async () => {
  for (const named of [{}, { self: true }]) {
    const { world, sheets } = await board([DRUID, SARN, ISK], { 0: { x: 2, y: 4 }, 1: { x: 6, y: 4 }, 2: { x: 15, y: 4 }, e0: { x: 22, y: 1 } });
    const out = await world.invoke("cast_buff", { characterId: sheets[0].id, spell: "Pass without Trace", ...(named.self ? { targetCharacterIds: [sheets[0].id] } : {}) });
    assert.equal(out.ok, true, out.error);
    assert.deepEqual(buffed(world, sheets, "pass without trace"), ["Wren", "Sarnivax"]);
    assert.match(said(out), /took in the party/);
  }
});

await test("Off the board it is the whole party; every buff worded \"each creature within\" or \"any number\" does the same.", async () => {
  const rows = Object.entries(MECH_OVERRIDES).filter(([, mech]) => mech.buff?.target === "allies" && !mech.targets && mech.buff.condition !== "polymorphed");
  assert.deepEqual(rows.map(([name]) => name).sort(), ["beacon of hope", "holy aura", "pass without trace"], "a new row of this shape belongs in this test");
  for (const [name, mech] of rows) {
    const world = await openWorld();
    const sheets = [{ ...(name === "pass without trace" ? DRUID : CLERIC) }, SARN, ISK].map((hero) => world.addHero(hero));
    const out = await world.invoke("cast_buff", { characterId: sheets[0].id, spell: name });
    assert.equal(out.ok, true, `${name}: ${out.error}`);
    assert.equal(buffed(world, sheets, mech.buff.condition).length, 3, name);
  }
});

await test("A counted buff with nobody named takes the party when the count holds it, and asks who when it does not.", async () => {
  const few = await openWorld();
  const three = [CLERIC, SARN, ISK].map((hero) => few.addHero(hero));
  const out = await few.invoke("cast_buff", { characterId: three[0].id, spell: "Bless" });
  assert.equal(out.ok, true, out.error);
  assert.equal(buffed(few, three, "blessed").length, 3);
  const many = await openWorld();
  const four = [CLERIC, SARN, ISK, { ...DRUID }].map((hero) => many.addHero(hero));
  const asked = await many.invoke("cast_buff", { characterId: four[0].id, spell: "Bless" });
  assert.equal(asked.ok, false);
  assert.match(String(asked.error), /reaches 3 creatures.*4 are in reach: Ibbeth, Sarnivax, Isk, Wren/);
  assert.equal(many.sheet(four[0].id).spellcasting.slots["1"].used, 0);
});

closeTables();
finish();
