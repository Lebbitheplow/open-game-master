// The picture of a combatant follows the form the engine holds it in
// (src/lib/form-face-logic.ts, src/lib/enemy-face-logic.ts).
//
// Polymorph and True Polymorph at an enemy swap its stat block
// (src/lib/db/enemy-form.ts) and left the row's slug and name alone, and the
// token is found by slug and name, so an ogre turned into a goat still drew
// the ogre. A druid's Wild Shape and a Polymorph on a character are kept on
// the sheet (sheet.wildShape) and were words on the sheet and the party card:
// the board and the tracker drew the druid's portrait on a wolf.
//
// The form is read from where the engine keeps it, the swapped block's
// polymorphedFrom and the sheet's wildShape, so it comes and goes with the
// form by every route that ends one, and it wins over a disguise, a Cast
// portrait and a reveal, which return with the creature's own form.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { castOnOwnTurn, dropMap } from "./lib/enforce-spells.mjs";
import { caster } from "./lib/enforce-spell-kit.mjs";
import { setUsed } from "./lib/enforce-resources.mjs";

const { test, finish } = suite("test-form-face");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { getEnemy, patchEnemyConditions } = await import("../src/lib/db/encounters.ts");
const { enemyFace } = await import("../src/lib/enemy-face-logic.ts");
const { sheetFormFace } = await import("../src/lib/form-face-logic.ts");
const { monsterPlaceholder } = await import("../src/lib/placeholders.ts");

const PORTRAIT = "/uploads/a-painted-face.webp";

// A horror table, where the genre keeps a creature's plate back until the
// name on the card is the creature itself: the hardest place for a form to
// show. The Butcher fights as an ogre and is a man to look at.
async function butcherTable() {
  const world = await openWorld({ campaign: { theme: "horror" }, gameSettings: { genre: "horror" } });
  const wizard = world.addHero(caster("wizard", "int", ["Polymorph", "Bless"], [], 7));
  const fighter = world.addHero({ class: "fighter", level: 7, maxHp: 60 });
  await world.beginFight([{ monster: "ogre", name: "The Butcher", race: "human", gender: "male" }], { heroFaces: { [wizard.id]: 20 } });
  await dropMap(world);
  castOnOwnTurn(world);
  const butcher = world.enemies()[0];
  const genre = world.campaign().genre;
  // What the fight's view carries for him, as the seat running the fight
  // and as a player's seat are sent it.
  const seen = (enemyNumbers = false) => activePublicEncounter(world.campaignId, { enemyNumbers }).enemies.find((entry) => entry.id === butcher.id);
  const face = (enemyNumbers = false) => enemyFace(seen(enemyNumbers), genre);
  // The save die is forced: 1 fails.
  const polymorph = async (beast) => {
    world.dice(1);
    const out = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Polymorph", variant: beast, targetEnemyId: butcher.id });
    world.clearDice();
    assert.equal(out.ok, true, out.error);
    assert.equal(out.result.conditionApplied, "polymorphed", JSON.stringify(out.result).slice(0, 300));
    return out;
  };
  return { world, wizard, fighter, butcher, genre, seen, face, polymorph };
}

await test("an enemy turned into a goat draws the goat on every seat, and the view names the form only while it holds", async () => {
  const { butcher, seen, face, polymorph } = await butcherTable();
  assert.equal(butcher.slug, "ogre");
  assert.equal(Object.hasOwn(seen(), "form"), false, "an enemy in its own form was sent a form");
  assert.match(face(), /\/character-race\/human-masculine\.webp$/, "the disguise the fight opened with");
  await polymorph("goat");
  assert.equal(getEnemy(butcher.id).slug, "ogre", "the row keeps its own stat block's slug");
  assert.equal(seen().form, "Goat");
  assert.equal(seen(true).form, "Goat");
  assert.match(face(), /\/monster\/goat\.webp$/);
  assert.match(face(true), /\/monster\/goat\.webp$/);
});

await test("its own picture returns when the form ends: the condition lifted, the caster's concentration lost, the beast dropped to 0", async () => {
  // The condition taken off (Dispel Magic, the hour, the GM's console).
  const lifted = await butcherTable();
  await lifted.polymorph("goat");
  const off = await lifted.world.invoke("clear_condition", { enemyId: lifted.butcher.id, condition: "polymorphed" });
  assert.equal(off.ok, true, off.error);
  assert.equal(Object.hasOwn(lifted.seen(), "form"), false);
  assert.match(lifted.face(), /\/character-race\/human-masculine\.webp$/);

  // The caster concentrates on something else.
  const dropped = await butcherTable();
  await dropped.polymorph("goat");
  const bless = await dropped.world.invoke("cast_buff", { characterId: dropped.wizard.id, spell: "Bless", targetCharacterIds: [dropped.fighter.id] });
  assert.equal(bless.ok, true, bless.error);
  assert.equal(getEnemy(dropped.butcher.id).stats.polymorphedFrom, undefined, "a second concentration spell left the form standing");
  assert.equal(Object.hasOwn(dropped.seen(), "form"), false);
  assert.match(dropped.face(), /\/character-race\/human-masculine\.webp$/);

  // The goat's four hit points are gone.
  const struck = await butcherTable();
  await struck.polymorph("goat");
  const hit = await struck.world.invoke("apply_damage", { enemyId: struck.butcher.id, amount: 9, type: "slashing", reason: "test" });
  assert.equal(hit.ok, true, hit.error);
  assert.equal(getEnemy(struck.butcher.id).stats.polymorphedFrom, undefined, "the goat outlived its hit points");
  assert.equal(Object.hasOwn(struck.seen(), "form"), false);
  assert.match(struck.face(), /\/character-race\/human-masculine\.webp$/);
});

await test("a form wins over a reveal and a disguise, and each returns when the form ends", async () => {
  const { world, butcher, seen, face, polymorph } = await butcherTable();
  const revealed = await world.invoke("reveal_enemy", { enemyId: butcher.id });
  assert.equal(revealed.ok, true, revealed.error);
  assert.match(face(), /\/monster\/ogre\.webp$/, "the reveal draws the creature he fights as");
  await polymorph("goat");
  assert.equal(seen().revealed, true, "the reveal is still on his row");
  assert.match(face(), /\/monster\/goat\.webp$/, "a revealed ogre turned into a goat still drew the ogre");
  patchEnemyConditions(butcher.id, getEnemy(butcher.id).conditions.filter((name) => name !== "polymorphed"));
  assert.match(face(), /\/monster\/ogre\.webp$/, "the reveal did not come back with his own form");
});

await test("a form wins over a Cast portrait, which returns with the creature's own form", () => {
  // The fields a screen is handed for a Cast villain the table knows.
  const anne = { name: "Sister Anne", type: "beast", cr: 2, slug: "ogre", race: "elf", gender: "female", face: PORTRAIT };
  assert.equal(enemyFace(anne, "horror"), PORTRAIT);
  assert.match(enemyFace({ ...anne, form: "Goat" }, "horror"), /\/monster\/goat\.webp$/);
  assert.match(enemyFace({ ...anne, form: "Goat", revealed: true }, "horror"), /\/monster\/goat\.webp$/);
});

await test("a form nobody has painted draws its creature type, never the creature it was", () => {
  // A beast the form table does not list, as Wild Shape may name one.
  const strider = enemyFace({ name: "The Butcher", type: "beast", cr: 2, slug: "ogre", race: "human", gender: "male", revealed: true, form: "Marsh Strider" }, "horror");
  assert.doesNotMatch(strider, /ogre|character-race/);
  assert.equal(strider, monsterPlaceholder("beast", { genre: "horror", seed: "The Butcher" }));
  assert.equal(sheetFormFace({ name: "Wren Hale", wildShape: { form: "Marsh Strider" } }, "horror"), monsterPlaceholder("beast", { genre: "horror", seed: "Wren Hale" }));
});

await test("a druid in Wild Shape draws the beast over their own portrait, and the portrait again once they are back", async () => {
  const world = await openWorld();
  const druid = world.addHero({ class: "druid", level: 4, name: "Wren Hale", portrait: { url: PORTRAIT } });
  setUsed(world, druid.id, { wild_shape: 0 });
  const genre = world.campaign().genre;
  assert.equal(sheetFormFace(world.sheet(druid.id), genre), null, "a druid in their own body has no form to draw");
  const shaped = await world.invoke("use_resource", { characterId: druid.id, resource: "Wild Shape", form: "wolf" });
  assert.equal(shaped.ok, true, shaped.error);
  assert.equal(world.sheet(druid.id).portrait?.url, PORTRAIT, "the portrait is still theirs");
  assert.match(sheetFormFace(world.sheet(druid.id), genre), /\/monster\/wolf\.webp$/);
  const back = await world.invoke("use_resource", { characterId: druid.id, resource: "Wild Shape" });
  assert.equal(back.ok, true, back.error);
  assert.equal(sheetFormFace(world.sheet(druid.id), genre), null);

  // Dropped out of the form by damage: the wolf's 11 hit points and more.
  await world.invoke("use_resource", { characterId: druid.id, resource: "Wild Shape", form: "wolf" });
  assert.match(sheetFormFace(world.sheet(druid.id), genre), /\/monster\/wolf\.webp$/);
  await world.invoke("apply_damage", { characterId: druid.id, amount: 14, reason: "test" });
  assert.equal(world.sheet(druid.id).wildShape, null);
  assert.equal(sheetFormFace(world.sheet(druid.id), genre), null);
});

await test("a Circle of the Moon druid of 10th level draws the elemental, and a polymorphed character the beast", async () => {
  const world = await openWorld();
  const moon = world.addHero({ class: "druid", level: 10, subclass: "Circle of the Moon" });
  setUsed(world, moon.id, { wild_shape: 0 });
  const fire = await world.invoke("use_resource", { characterId: moon.id, resource: "Wild Shape", form: "fire elemental" });
  assert.equal(fire.ok, true, fire.error);
  assert.match(sheetFormFace(world.sheet(moon.id), world.campaign().genre), /\/monster\/fire-elemental\.webp$/);

  const wizard = world.addHero(caster("wizard", "int", ["Polymorph"], [], 7));
  const fighter = world.addHero({ class: "fighter", level: 7, maxHp: 60 });
  const cast = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Polymorph", variant: "brown bear", targetCharacterIds: [fighter.id] });
  assert.equal(cast.ok, true, cast.error);
  assert.match(sheetFormFace(world.sheet(fighter.id), world.campaign().genre), /\/monster\/brown-bear\.webp$/);
});

await test("a character under Gaseous Form draws the mist over their portrait and over a beast form, and their own picture when the spell ends", async () => {
  const world = await openWorld();
  const wizard = world.addHero(caster("wizard", "int", ["Gaseous Form", "Bless"], [], 7));
  const fighter = world.addHero({ class: "fighter", level: 7, maxHp: 60, name: "Kell Brand", portrait: { url: PORTRAIT } });
  const genre = world.campaign().genre;
  assert.equal(sheetFormFace(world.sheet(fighter.id), genre), null);
  const cast = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Gaseous Form", targetCharacterIds: [fighter.id] });
  assert.equal(cast.ok, true, cast.error);
  assert.match(sheetFormFace(world.sheet(fighter.id), genre), /\/monster\/mist-form\.webp$/);
  // The caster concentrates on something else, and the mist goes.
  const bless = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Bless", targetCharacterIds: [wizard.id] });
  assert.equal(bless.ok, true, bless.error);
  assert.equal(sheetFormFace(world.sheet(fighter.id), genre), null, "the mist outlived the spell");

  // A wolf turned to mist is mist, and a wolf again after.
  assert.match(sheetFormFace({ name: "Wren Hale", wildShape: { form: "Wolf", type: "beast" }, conditions: ["gaseous form"] }, genre), /\/monster\/mist-form\.webp$/);
  assert.match(sheetFormFace({ name: "Wren Hale", wildShape: { form: "Wolf", type: "beast" }, conditions: ["Wind Walk"] }, genre), /\/monster\/mist-form\.webp$/);
  assert.match(sheetFormFace({ name: "Wren Hale", wildShape: { form: "Wolf", type: "beast" }, conditions: [] }, genre), /\/monster\/wolf\.webp$/);
});

await test("an enemy turned to mist draws the cloud, a vampire its own red one, and a vampire behind another face gives nothing away", async () => {
  // One world a fight: two vampires are more than the harness's party may meet.
  const fight = async (enemies) => {
    const world = await openWorld({ campaign: { theme: "horror" }, gameSettings: { genre: "horror" } });
    for (let hero = 0; hero < 3; hero += 1) world.addHero({ class: "fighter", level: 12, maxHp: 120 });
    await world.beginFight(enemies);
    const genre = world.campaign().genre;
    const face = (id) => enemyFace(activePublicEncounter(world.campaignId, { enemyNumbers: false }).enemies.find((entry) => entry.id === id), genre);
    const mist = async (id) => {
      const out = await world.invoke("set_condition", { enemyId: id, condition: "gaseous form", reason: "test", rounds: 10 });
      assert.equal(out.ok, true, out.error);
    };
    const clear = async (id) => {
      const out = await world.invoke("clear_condition", { enemyId: id, condition: "gaseous form" });
      assert.equal(out.ok, true, out.error);
    };
    return { world, face, mist, clear, enemies: world.enemies() };
  };

  const open = await fight([{ monster: "vampire", name: "Vampire" }, { monster: "ogre", name: "Ogre" }]);
  const [vampire, ogre] = open.enemies;
  assert.match(open.face(vampire.id), /\/monster\/vampire\.webp$/);
  await open.mist(vampire.id);
  await open.mist(ogre.id);
  assert.match(open.face(vampire.id), /\/monster\/vampire-mist\.webp$/);
  assert.match(open.face(ogre.id), /\/monster\/mist-form\.webp$/);
  await open.clear(vampire.id);
  await open.clear(ogre.id);
  assert.match(open.face(vampire.id), /\/monster\/vampire\.webp$/);
  assert.match(open.face(ogre.id), /\/monster\/ogre\.webp$/);

  const hidden = await fight([{ monster: "vampire", name: "The Old Family", race: "human", gender: "male" }]);
  const [family] = hidden.enemies;
  assert.doesNotMatch(hidden.face(family.id), /vampire/);
  await hidden.mist(family.id);
  assert.match(hidden.face(family.id), /\/monster\/mist-form\.webp$/, "the mist gave the disguised vampire away");
  // Seen for what it is, its mist is the vampire's.
  const revealed = await hidden.world.invoke("reveal_enemy", { enemyId: family.id });
  assert.equal(revealed.ok, true, revealed.error);
  assert.match(hidden.face(family.id), /\/monster\/vampire-mist\.webp$/);
  await hidden.clear(family.id);
  assert.match(hidden.face(family.id), /\/monster\/vampire\.webp$/);
});

finish();
