// The third family's sites, each through its own door (issue #1064, step 2).
//
// The damage of a cast or an area, and the save it forces, write no sentence
// any more: the site says what the roll is in fields (src/lib/roll-parts.ts
// castParts, areaParts, saveSaid), the door stores the English sentence built
// from them, and a card is worded from the fields in the reader's language
// (src/lib/roll-words.ts). Each case runs a real call and holds every roll of
// the family it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out as the site built it (roll-labels.ts rollAgainst
//     and rollOn for damage, the save's own template for a save);
//   - its parts make its words (`worded`): what was used, whom it is against
//     and how it is aimed for damage; how a save is said, what forces it,
//     whose that is and who rolls it for a save; its notes; and the version
//     of the words they make (a plain cast is the first, a creature's own
//     action the second, every save and every note added with the casts the
//     third);
//   - who it is recorded for is who it was before: a damage roll's roller
//     and the character it concerns, a creature's save on no sheet and for
//     the GM's eyes;
//   - a French table's card reads in French.
//
// A creature's save names the creature in front ("Goblin: DEX save against
// Fireball"); a character's names them only where its site did (a spell
// cast at them alone does, an area, a zone and an aura do not).
//
// The sites:
//   - cast_at_enemy: the creature's save and the spell's damage
//     (src/lib/dm/cast-at-enemy.ts, cast-at-enemy-damage.ts), and the save
//     against a spell that reshapes it (enemy-polymorph.ts);
//   - aoe_damage by a character's spell: the one damage roll, each
//     creature's save, a character's save (aoe-damage.ts, aoe-characters.ts),
//     and a spell of two damage types, whose rolls say their type;
//   - aoe_damage by a creature's own ability, and by a character with no
//     spell named (a breath): the area nobody named;
//   - cast_at_player by a creature's spell, at a character and at a
//     character's pet (pet-save.ts), by a source the GM named in words of
//     their own, and by nothing named (cast-at-player.ts, roll-card.ts
//     castDamage);
//   - a standing zone at a turn's start, on a character, on a character's
//     pet and on a creature, and a zone gear laid (zone-triggers.ts,
//     pet-zones.ts);
//   - an aura at a turn's start, on a creature (spell-aura.ts);
//   - Prismatic Spray: the saves, a ray's damage by its color, and the
//     violet ray's save as its caster's turn starts, a creature's and a
//     character's (prismatic.ts, prismatic-violet.ts);
//   - what a spell deals again at a turn's end, and the save it asks there
//     (spell-turn-end.ts);
//   - a retort and the save one forces (spell-retort.ts), a curse's extra
//     damage, and the curse of will's save at a turn's start (spell-aura.ts);
//   - Sanctuary's save, against the warded character's spell
//     (spell-defenses.ts);
//   - a save made again when the creature is hurt (spell-effects.ts);
//   - a storm that shakes a spell loose: the save to keep concentrating
//     (spell-riders.ts), and the same asked by the storm's standing zone
//     (zone-triggers.ts);
//   - a zone that shakes: the save to keep a spell up in it, and the save
//     at a fissure's edge (zone-quake.ts);
//   - what a casting costs its own caster (spell-self.ts);
//   - a character fighting the party: their own save through the creature's
//     door (forced-save.ts), the save of a spell cast on the unwilling
//     (hostile-buffs.ts), and the party's aura on them (spell-aura.ts);
//   - a creature's and a character's save to break a spell's hold
//     (spell-escape.ts);
//   - a spell that holds and hurts at a turn's start: its save and its
//     damage, on a character and on a creature (spell-aura.ts);
//   - Heat Metal's save to keep hold (spell-riders.ts), and the second throw
//     of a formula's damage (cast-at-enemy-damage.ts);
//   - an area that catches a creature the GM keeps off the board: its
//     damage roll names the creatures the table sees, and the hidden one's
//     save reaches no player's seat.
//
// Every stat block here is written out and set by hand, and every spell is
// one the bundled rules know or one a case writes itself, so the suite reads
// the same with and without a content pack. Where the bundled rules and a
// pack call a spell by two names, its hold is laid by hand under one.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-enforce-cast-roll-words");

const { contentName } = await import("../src/lib/content/names.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { saveEncounter, setEnemyConcentration } = await import("../src/lib/db/encounters.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { petRef } = await import("../src/lib/battlemap/pet-ref.ts");
const { settleBoard } = await import("../src/lib/dm/board-settle.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { skipCurrentTurn } = await import("../src/lib/dm/encounter-tools.ts");
const { layOnEnemy } = await import("../src/lib/dm/spell-riders.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
const { rollAgainst, rollCardLabel, rollOn } = await import("../src/lib/roll-labels.ts");
const { ACTION_WORDS_VERSION, CAST_WORDS_VERSION, makesWords, rollSentence, THROWN_WORDS_VERSION, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });

// The three versions of the words, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION], [1, 2, 3]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
// A full caster with the slots the SRD gives its level and the spells its
// case casts.
const caster = (name, cls, ability, level, prepared, cantrips = [], more = {}) => ({
  name,
  class: cls,
  level,
  maxHp: 300,
  abilities: { [ability]: 18 },
  proficiencies: TRAINED,
  ...more,
  spellcasting: { ability, slots: slotsOf(FULL_CASTER_SLOTS[level - 1]), known: [], prepared, cantrips },
});

// A character's own creature, kept on their sheet.
const pet = (name) => ({ name, kind: "other", form: "mastiff", hp: 300, maxHp: 300, ac: 10, speed: 40, attacks: [], notes: "" });

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so no case's slots, concentration or
// standing spells reach the next: the heroes by the sheets given, and a
// fight of creatures by name, each with the dummy's numbers and what the
// case adds to its stat block, on an open floor with nobody beside anybody.
// The first hero holds the floor, the others follow in the order given, then
// the creatures in theirs. The creatures come back by their names.
async function table(heroes, creatures = []) {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const kit = await combatKit(world);
  const sheets = heroes.map((hero) => world.addHero(hero));
  const foes = {};
  if (creatures.length) {
    // Each hero's initiative die is lower than the one before, and all are
    // above the creatures' 1.
    const heroFaces = Object.fromEntries(sheets.map((sheet, index) => [sheet.id, 19 - 4 * index]));
    await world.beginFight(creatures.map(({ name }) => ({ monster: "goblin", name })), { heroFaces });
    for (const enemy of world.enemies()) {
      const wanted = creatures.find((creature) => creature.name === enemy.displayName);
      assert.ok(wanted, `the fight opened with a creature named "${enemy.displayName}", which the case did not name`);
      foes[wanted.name] = kit.setEnemy(enemy.id, { ac: 12, maxHp: 400, currentHp: 400, stats: { ...DUMMY, ...(wanted.stats ?? {}) } });
    }
    assert.deepEqual(world.encounter().order.map((entry) => entry.name), [...sheets.map((sheet) => sheet.name), ...creatures.map((creature) => creature.name)], "the order of the fight is not the one the cases count turns by");
    kit.openField();
    kit.scatter();
    kit.giveTurn(sheets[0].id);
    kit.freshRound();
  }
  forget(world);
  world.clearDice();
  world.diceLog();
  return { world, kit, heroes: sheets, foes };
}

// A call with its dice named, and every roll it stored, oldest first. Every
// face named is one the call rolled, and every die it rolled is one named: a
// die left over, or one thrown for real, means the case misread the site.
// `refused`: the call is one the engine turns down once its dice are thrown
// (Sanctuary's ward).
async function rolled(world, faces, run, { refused = false } = {}) {
  forget(world);
  world.clearDice();
  world.diceLog();
  world.dice(...faces);
  const out = await run();
  const unused = world.clearDice();
  const free = world.diceLog().filter((die) => !die.forced);
  if (out && typeof out === "object" && "ok" in out) {
    assert.equal(out.ok, !refused, refused ? "the call went through" : `refused: ${out.error}`);
  }
  assert.equal(unused, 0, `${unused} of the dice named were not rolled`);
  assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  return { out, made: listRecentRolls(world.campaignId, 80) };
}

// The pointer moves on once, as ending the current turn does: a creature up
// next starts its turn, and one whose turn it was ends it.
const nextTurn = (world) => skipCurrentTurn(world.campaignId);

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);
const damage = (made) => made.filter((roll) => roll.kind === "damage");
// The one save of a call that is this character's (a creature's, with none)
// and is said this way, where a call stores several in an order the case
// does not count on.
const saveOf = (made, sheet, say) => {
  const found = made.filter((roll) => roll.kind === "saving_throw" && roll.characterId === (sheet ? sheet.id : null) && roll.parts?.save?.say === say);
  assert.equal(found.length, 1, `${found.length} saves said "${say}" were stored for ${sheet ? sheet.name : "a creature"}`);
  return found[0];
};

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// A spell as what a roll was made with, or what a save is against: its key
// is its name in lower case, for every spell named here.
const spell = (name) => ({ kind: "spell", key: name.toLowerCase(), name });
// What nobody named, by the engine's own name for it.
const AREA = { kind: "effect", key: "area", name: "area effect" };
const THE_EFFECT = { kind: "effect", key: "the_effect", name: "the effect" };

// A save's ability, as what the roll was made with: what a rule reads back.
const ABILITY = { dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom" };

// ---- the sentences the sites wrote by hand before, as each built them ----

// A save against what forces it; a creature's named the creature in front.
const saveAgainstWas = (ability, source) => `${ability.toUpperCase()} save against ${source}`;
const inFront = (name, words) => `${name}: ${words}`;
// An area's damage said its type where the spell deals two, or where nobody
// named the area (aoe-damage.ts).
const areaWas = (areaName, type, split, caught) => rollOn(`${areaName ?? "area effect"}${type && (split || !areaName) ? ` (${type})` : ""}`, caught);

// ---- the same in French ----

// A spell's French name. Every spell named here has one: a card that read
// its spell in English would hold nothing of the French.
const spellFr = (name) => {
  const found = contentName("spells", name, "fr");
  assert.notEqual(found, name, `the spells' French names have no "${name}"`);
  return found;
};
// A creature's own action by its name: the creature attack names, then the
// weapons and the spells, and as written where none has it.
const actionFr = (name) => ["actions", "weapons", "spells"].map((names) => contentName(names, name, "fr")).find((found) => found !== name) ?? name;
const noteFr = (words) => translate("fr", words, { context: "roll.note" });
const saveFr = (sentence, ability, source) => translate("fr", sentence, { ability: translate("fr", ability.toUpperCase()), source });
const AGAINST = "{ability} save against {source}";
const VS = "{ability} save vs {source}";
const inFrontFr = (who, words) => translate("fr", "{who}: {words}", { who, words });
const ownedFr = (owner, thing) => translate("fr", "{owner}'s {thing}", { owner, thing });
// Written out, so the dictionary's own lines are held and not only read
// back: here a Dexterity save against something, and Fireball; in the cases
// the area and the effect nobody named ("effet de zone", "l’effet") and the
// words that join what was used to whom it is against ("c/", "sur").
const DEX_AGAINST = "jet de sauvegarde de DEX contre";
assert.equal(saveFr(AGAINST, "dex", "X"), `${DEX_AGAINST} X`);
assert.equal(saveFr(VS, "dex", "X"), `${DEX_AGAINST} X`);
assert.equal(spellFr("Fireball"), "Boule de feu");

// One damage roll held to its sentence, its parts, its roller and its card.
// `before`: the sentence the site wrote by hand. `french`: its words on a
// French table's card, after the roller's name.
function holdsDamage(roll, { before, used, targets, aim = "vs", notes, worded = WORDS_VERSION, attacker, characterId, french, total }) {
  assert.ok(roll, `no damage roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "damage", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.deepEqual(roll.parts.used, used, `${what}: what was used`);
  assert.deepEqual(roll.parts.targets, targets, `${what}: whom it is against`);
  assert.equal(roll.parts.aim, aim, `${what}: how it is aimed`);
  assert.deepEqual(roll.parts.notes, notes, `${what}: its notes`);
  assert.equal(roll.parts.save, undefined, `${what}: a damage roll says no save`);
  assert.equal(roll.parts.worded, worded, `${what}: the version of its words`);
  assert.deepEqual(roll.attacker, attacker, `${what}: who made it`);
  assert.equal(roll.characterId, characterId, `${what}: the character it concerns`);
  assert.equal(roll.visibility, "public", `${what}: who may see it`);
  if (total !== undefined) {
    assert.equal(roll.total, total, `${what}: its total`);
  }
  assert.equal(rollCardLabel(fr, roll, undefined), `${attacker.name} · ${translate("fr", "Damage")} (${french})`, `${what}: a French table's card`);
}

// One save held the same way. `ability`: what it is rolled with. `say`,
// `from`, `of`, `who`: its own words. `sheet`: the character whose save it
// is; a creature's has none, is on no sheet and is for the GM's eyes.
function holdsSave(roll, { before, ability, say = "against", from, of, who, purpose, notes, sheet = null, french }) {
  assert.ok(roll, `no save "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "saving_throw", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.deepEqual(roll.parts.used, { kind: "ability", key: ability, name: ABILITY[ability] }, `${what}: the ability it is rolled with`);
  assert.deepEqual(roll.parts.save, { say, ...(from ? { from } : {}), ...(of ? { of } : {}), ...(who ? { who } : {}) }, `${what}: the save's own words`);
  assert.equal(roll.parts.purpose, purpose, `${what}: what a rule later asks of it`);
  assert.deepEqual(roll.parts.notes, notes, `${what}: its notes`);
  assert.equal(roll.parts.targets, undefined, `${what}: a save is against nobody`);
  assert.equal(roll.parts.worded, CAST_WORDS_VERSION, `${what}: the version of its words`);
  assert.equal(roll.attacker, null, `${what}: a save has no attacker`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it concerns`);
  assert.equal(roll.visibility, sheet ? "public" : "dm", `${what}: who may see it`);
  assert.equal(rollCardLabel(fr, roll, sheet?.name), `${sheet ? `${sheet.name} · ` : ""}${translate("fr", "Saving throw")} (${behindFront(translate, "fr", french, roll, sheet)})`, `${what}: a French table's card`);
}

await test("cast_at_enemy with a save spell that deals damage: the creature's save names it in front and says the spell it is against, the damage says the spell and the creature by its id, and both store the sentences the site wrote before; a spell that reshapes a creature asks its save the same way", async () => {
  const { world, kit, heroes: [priest, wizard], foes: { Goblin: goblin, Orc: orc } } = await table([caster("Odo", "cleric", "wis", 5, [], ["Sacred Flame"]), caster("Merle", "wizard", "int", 9, ["Polymorph"])], [{ name: "Goblin" }, { name: "Orc" }]);
  kit.place(priest.id, 5, 5);
  kit.place(wizard.id, 4, 5);
  kit.place(goblin.id, 5, 7);
  kit.place(orc.id, 4, 7);
  // The creature's d20 (a 1 fails), then the cantrip's two d8s at 5th level.
  const { made } = await rolled(world, [1, 4, 4], () => world.invoke("cast_at_enemy", { characterId: priest.id, targetEnemyId: goblin.id, spell: "Sacred Flame" }));
  assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
  holdsSave(made[0], {
    before: `${goblin.displayName}: ${"dex".toUpperCase()} save against ${"Sacred Flame"}`,
    ability: "dex",
    from: spell("Sacred Flame"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, `${DEX_AGAINST} ${spellFr("Sacred Flame")}`),
  });
  holdsDamage(made[1], {
    before: rollAgainst("Sacred Flame", goblin.displayName),
    used: spell("Sacred Flame"),
    targets: [asEnemy(goblin)],
    attacker: asSheet(priest),
    characterId: priest.id,
    french: `${spellFr("Sacred Flame")} c/ ${goblin.displayName}`,
    total: 8,
  });

  // The wizard's turn: Polymorph, with the beast named. The creature's d20
  // (a 1 fails), from the site that reshapes it (enemy-polymorph.ts).
  kit.giveTurn(wizard.id);
  const shaped = await rolled(world, [1], () => world.invoke("cast_at_enemy", { characterId: wizard.id, targetEnemyId: orc.id, spell: "Polymorph", variant: "Cat", level: 4 }));
  assert.deepEqual(kinds(shaped.made), ["saving_throw"]);
  holdsSave(shaped.made[0], {
    before: `${orc.displayName}: WIS save against ${"Polymorph"}`,
    ability: "wis",
    from: spell("Polymorph"),
    who: asEnemy(orc),
    french: inFrontFr(orc.displayName, saveFr(AGAINST, "wis", spellFr("Polymorph"))),
  });
});

await test("aoe_damage by a character's spell: one damage roll \"on\" every creature and character caught, each creature's save with the creature in front, and the character's save against the area nobody named, with no name in front; a spell of two damage types rolls each apart, and each roll says its type as one of the engine's own notes", async () => {
  const { world, kit, heroes: [wizard, priest, aria], foes: { Goblin: goblin, Orc: orc } } = await table([caster("Merle", "wizard", "int", 9, ["Fireball"]), caster("Odo", "cleric", "wis", 9, ["Flame Strike"]), fighter("Aria")], [{ name: "Goblin" }, { name: "Orc" }]);
  kit.place(wizard.id, 2, 2);
  kit.place(priest.id, 2, 3);
  kit.place(goblin.id, 8, 2);
  kit.place(orc.id, 9, 2);
  kit.place(aria.id, 8, 3);
  // Fireball's 8d6, then a d20 for each creature and the character.
  const { made } = await rolled(world, [...new Array(8).fill(3), 1, 1, 1], () => world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", level: 3, enemyIds: [goblin.id, orc.id], characterIds: [aria.id] }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw", "saving_throw", "saving_throw"]);
  // A spell of one type that has a name said no type.
  holdsDamage(made[0], {
    before: areaWas("Fireball", "fire", null, [goblin.displayName, orc.displayName, aria.name]),
    used: spell("Fireball"),
    targets: [asEnemy(goblin), asEnemy(orc), asSheet(aria)],
    aim: "on",
    attacker: asSheet(wizard),
    characterId: null,
    french: `Boule de feu sur ${goblin.displayName}, ${orc.displayName}, ${aria.name}`,
    total: 24,
  });
  assert.equal(made[0].detail, "Fireball on Goblin, Orc, Aria");
  for (const [roll, foe] of [[made[1], goblin], [made[2], orc]]) {
    holdsSave(roll, {
      before: `${foe.displayName}: ${"dex".toUpperCase()} save against ${"Fireball"}`,
      ability: "dex",
      from: spell("Fireball"),
      who: asEnemy(foe),
      french: `${foe.displayName} : jet de sauvegarde de DEX contre Boule de feu`,
    });
  }
  holdsSave(made[3], {
    before: `${"dex".toUpperCase()} save vs area effect`,
    ability: "dex",
    say: "vs",
    from: AREA,
    sheet: aria,
    french: "jet de sauvegarde de DEX contre effet de zone",
  });

  // The priest's turn: Flame Strike, whose dice are of two types. 4d6 fire,
  // 4d6 radiant, then the creature's d20 and the character's. Each roll says
  // its type, which tells the two apart: "Flame Strike (fire) on ...". The orc
  // has walked off: beside the goblin the cylinder would hold it too.
  kit.place(orc.id, 14, 2);
  kit.giveTurn(priest.id);
  const strike = await rolled(world, [...new Array(4).fill(2), ...new Array(4).fill(5), 1, 1], () => world.invoke("aoe_damage", { casterCharacterId: priest.id, spell: "Flame Strike", level: 5, enemyIds: [goblin.id], characterIds: [aria.id] }));
  assert.deepEqual(kinds(strike.made), ["damage", "damage", "saving_throw", "saving_throw"]);
  const caught = [goblin.displayName, aria.name];
  const said = { used: spell("Flame Strike"), targets: [asEnemy(goblin), asSheet(aria)], aim: "on", attacker: asSheet(priest), characterId: null };
  holdsDamage(strike.made[0], { ...said, before: areaWas("Flame Strike", "fire", true, caught), notes: [{ engine: "fire" }], french: `${spellFr("Flame Strike")} (${noteFr("fire")}) sur ${caught.join(", ")}`, total: 8 });
  holdsDamage(strike.made[1], { ...said, before: areaWas("Flame Strike", "radiant", true, caught), notes: [{ engine: "radiant" }], french: `${spellFr("Flame Strike")} (${noteFr("radiant")}) sur ${caught.join(", ")}`, total: 20 });
  assert.equal(strike.made[0].detail, "Flame Strike (fire) on Goblin, Aria");
  holdsSave(strike.made[2], {
    before: inFront(goblin.displayName, saveAgainstWas("dex", "Flame Strike")),
    ability: "dex",
    from: spell("Flame Strike"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, `${DEX_AGAINST} ${spellFr("Flame Strike")}`),
  });
  holdsSave(strike.made[3], { before: "DEX save vs area effect", ability: "dex", say: "vs", from: AREA, sheet: aria, french: `${DEX_AGAINST} effet de zone` });
});

await test("aoe_damage by a creature's own ability is the creature's action, under the name its use gives and in the second version of the words; a character's area that names no spell is the area nobody named, with its type; and the character caught saves against the area either way", async () => {
  const { world, kit, heroes: [aria], foes: { Drake: drake } } = await table([fighter("Aria")], [{ name: "Drake" }]);
  kit.place(aria.id, 5, 5);
  kit.place(drake.id, 5, 6);
  // A character's own area with no spell behind it (a breath): its 2d6, then
  // the creature's d20, which no site records for an area with no spell.
  const breath = await rolled(world, [3, 3, 1], () => world.invoke("aoe_damage", { casterCharacterId: aria.id, damage: "2d6", type: "fire", saveAbility: "dex", dc: 12, halfOnSave: true, enemyIds: [drake.id] }));
  assert.deepEqual(kinds(breath.made), ["damage"]);
  holdsDamage(breath.made[0], {
    before: areaWas(null, "fire", null, [drake.displayName]),
    used: AREA,
    targets: [asEnemy(drake)],
    aim: "on",
    notes: [{ engine: "fire" }],
    attacker: asSheet(aria),
    characterId: null,
    french: `effet de zone (${noteFr("fire")}) sur ${drake.displayName}`,
    total: 6,
  });
  assert.equal(breath.made[0].detail, "area effect (fire) on Drake");

  // The creature's turn: its own breath, by the name the call gives it.
  kit.enemyTurn(drake.id);
  const { made } = await rolled(world, [3, 3, 1], () => world.invoke("aoe_damage", { casterEnemyId: drake.id, enemyAbility: "Fire Breath", damage: "2d6", type: "fire", saveAbility: "dex", dc: 12, halfOnSave: true, characterIds: [aria.id] }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holdsDamage(made[0], {
    before: areaWas("Fire Breath", "fire", null, [aria.name]),
    used: { kind: "action", name: "Fire Breath" },
    targets: [asSheet(aria)],
    aim: "on",
    worded: ACTION_WORDS_VERSION,
    attacker: asEnemy(drake),
    characterId: null,
    french: `${actionFr("Fire Breath")} sur ${aria.name}`,
    total: 6,
  });
  assert.equal(made[0].detail, "Fire Breath on Aria");
  holdsSave(made[1], { before: `${"dex".toUpperCase()} save vs area effect`, ability: "dex", say: "vs", from: AREA, sheet: aria, french: `${DEX_AGAINST} effet de zone` });
});

await test("cast_at_player by a creature's spell: the character's save names them in front and says whose spell it is against, with the creature by its id, and the damage is the creature's roll of that spell against the character, or against the character's pet by its name", async () => {
  // The spell is on the creature's block, which gives its save and its dice.
  const { world, kit, heroes: [aria], foes: { Shaman: shaman } } = await table([fighter("Aria")], [{ name: "Shaman", stats: { spells: ["Sacred Flame"] } }]);
  kit.place(aria.id, 5, 5);
  kit.place(shaman.id, 5, 7);
  kit.enemyTurn(shaman.id);
  // The character's d20, then the cantrip's d8.
  const { made } = await rolled(world, [1, 4], () => world.invoke("cast_at_player", { characterId: aria.id, casterEnemyId: shaman.id, spell: "Sacred Flame", dc: 12 }));
  assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
  const source = `${shaman.displayName}'s ${"Sacred Flame"}`;
  holdsSave(made[0], {
    before: `${aria.name}: ${"dex".toUpperCase()} save vs ${source}`,
    ability: "dex",
    say: "vs",
    // What the creature used is said as its own action, by its name.
    from: { kind: "action", name: "Sacred Flame" },
    of: asEnemy(shaman),
    who: asSheet(aria),
    sheet: aria,
    french: inFrontFr(aria.name, `${DEX_AGAINST} ${ownedFr(shaman.displayName, spellFr("Sacred Flame"))}`),
  });
  assert.equal(made[0].detail, "Aria: DEX save vs Shaman's Sacred Flame");
  // The damage says the creature's use the same way: its own action by its
  // name, in the second version of the words, as its save's source is.
  holdsDamage(made[1], {
    before: rollAgainst("Sacred Flame", aria.name),
    used: { kind: "action", name: "Sacred Flame" },
    worded: ACTION_WORDS_VERSION,
    targets: [asSheet(aria)],
    attacker: asEnemy(shaman),
    characterId: aria.id,
    french: `${spellFr("Sacred Flame")} c/ ${aria.name}`,
    total: 4,
  });

  // The same spell at the character's own creature, a round on: the pet's
  // d20, then the d8. The damage names the pet, which has a name and no id,
  // and is on no sheet (pet-save.ts). The pet's save is its own site's.
  world.patch(aria.id, { pets: [pet("Rex")] });
  kit.freshRound();
  kit.enemyTurn(shaman.id);
  const atPet = await rolled(world, [1, 4], () => world.invoke("cast_at_player", { characterId: aria.id, petName: "Rex", casterEnemyId: shaman.id, spell: "Sacred Flame", dc: 12 }));
  assert.deepEqual(kinds(atPet.made), ["saving_throw", "damage"]);
  holdsDamage(atPet.made[1], {
    before: rollAgainst("Sacred Flame", "Rex"),
    used: { kind: "action", name: "Sacred Flame" },
    worded: ACTION_WORDS_VERSION,
    targets: [{ kind: "pet", name: "Rex" }],
    attacker: asEnemy(shaman),
    characterId: null,
    french: `${spellFr("Sacred Flame")} c/ Rex`,
    total: 4,
  });
});

await test("cast_at_player with no creature behind it: a source in the GM's own words is shown as written, in French too, and one nobody named is \"the effect\", \"l’effet\"; the damage of either is its source's roll, which says what it threw in fields", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  const hazard = { characterId: aria.id, saveAbility: "dex", dc: 12, damage: "2d6", damageType: "fire", halfOnSave: true };
  // The character's d20, then the 2d6.
  const named = await rolled(world, [1, 3, 3], () => world.invoke("cast_at_player", { ...hazard, source: "a gout of flame" }));
  assert.deepEqual(kinds(named.made), ["saving_throw", "damage"]);
  holdsSave(named.made[0], {
    before: `${aria.name}: ${"dex".toUpperCase()} save vs ${"a gout of flame"}`,
    ability: "dex",
    say: "vs",
    // A person's words have no key: nothing looks them up.
    from: { kind: "effect", name: "a gout of flame" },
    who: asSheet(aria),
    sheet: aria,
    french: inFrontFr(aria.name, `${DEX_AGAINST} a gout of flame`),
  });
  // A source's damage says what it threw, as every source's roll does, in
  // fields of its own family's (scripts/test-enforce-sourced-roll-words.mjs
  // holds that family): the sentence is the one its site wrote before.
  const thrown = (roll, source) => {
    assert.equal(roll.detail, "2d6 fire on Aria");
    assert.equal(makesWords(roll.parts), true, "a source's damage is said in fields");
    assert.deepEqual(roll.parts, { thrown: { say: "plain", dice: "2d6", type: "fire" }, targets: [asSheet(aria)], aim: "on", worded: THROWN_WORDS_VERSION });
    assert.equal(rollSentence({ parts: roll.parts }), roll.detail);
    assert.deepEqual(roll.attacker, source);
    assert.equal(roll.characterId, aria.id);
    assert.equal(roll.total, 6);
  };
  thrown(named.made[1], { kind: "hazard", id: null, name: "a gout of flame", hazard: "named" });

  const unnamed = await rolled(world, [1, 3, 3], () => world.invoke("cast_at_player", hazard));
  assert.deepEqual(kinds(unnamed.made), ["saving_throw", "damage"]);
  holdsSave(unnamed.made[0], {
    before: `${aria.name}: ${"dex".toUpperCase()} save vs ${"the effect"}`,
    ability: "dex",
    say: "vs",
    from: THE_EFFECT,
    who: asSheet(aria),
    sheet: aria,
    french: inFrontFr(aria.name, `${DEX_AGAINST} l’effet`),
  });
  thrown(unnamed.made[1], { kind: "hazard", id: null, name: "the effect", hazard: "gm" });
});

await test("a standing zone at a turn's start: a character's save against the spell has no name in front and a creature's has the creature, and the damage on each is the zone's caster's roll of the spell against them; on a character's pet it names the pet, whose own save names the pet in front", async () => {
  const { world, kit, heroes: [druid, aria], foes: { Goblin: goblin } } = await table([caster("Wren", "druid", "wis", 5, ["Moonbeam"]), fighter("Aria")], [{ name: "Goblin" }]);
  world.patch(aria.id, { pets: [pet("Rex")] });
  kit.place(druid.id, 2, 2);
  kit.place(goblin.id, 8, 2);
  kit.place(aria.id, 8, 3);
  // The character's pet stands in the beam too, on a square of its own.
  settleBoard(world.campaignId);
  kit.place(petRef(aria.id, "Rex"), 9, 2);
  const cast = await rolled(world, [], () => world.invoke("use_spell_slot", { characterId: druid.id, spell: "Moonbeam", level: 2, atX: 8, atY: 2 }));
  assert.deepEqual(kinds(cast.made), []);
  const zone = kit.map().spellZones.find((entry) => entry.spell === "Moonbeam");
  assert.ok(zone, "the beam does not stand");

  // The druid's turn ends and the character's starts in the beam: their d20,
  // then the beam's 2d10; then the same for the pet beside them.
  const onCharacter = await rolled(world, [1, 5, 5, 1, 5, 5], () => nextTurn(world));
  assert.deepEqual(kinds(onCharacter.made), ["saving_throw", "damage", "saving_throw", "damage"]);
  holdsSave(onCharacter.made[0], {
    before: `${"con".toUpperCase()} save against ${zone.spell}`,
    ability: "con",
    from: spell("Moonbeam"),
    sheet: aria,
    french: saveFr(AGAINST, "con", spellFr("Moonbeam")),
  });
  holdsDamage(onCharacter.made[1], {
    before: rollAgainst(zone.spell, aria.name),
    used: spell("Moonbeam"),
    targets: [asSheet(aria)],
    attacker: asSheet(druid),
    characterId: aria.id,
    french: `${spellFr("Moonbeam")} c/ ${aria.name}`,
    total: 10,
  });
  // The pet's save is its own site's, which moved with the saves no cast
  // forces (scripts/test-enforce-save-roll-words.mjs holds it): the pet in
  // front, by the name its owner's sheet keeps it under. The beam's damage
  // on it names the pet, which has a name and no id, and is on no sheet
  // (pet-zones.ts).
  assert.equal(onCharacter.made[2].detail, "Rex: CON save vs Moonbeam");
  assert.equal(makesWords(onCharacter.made[2].parts), true, "a pet's save is a sentence its site wrote");
  assert.deepEqual(onCharacter.made[2].parts.save, { say: "vs", from: spell("Moonbeam"), who: { kind: "pet", name: "Rex" } });
  holdsDamage(onCharacter.made[3], {
    before: rollAgainst(zone.spell, "Rex"),
    used: spell("Moonbeam"),
    targets: [{ kind: "pet", name: "Rex" }],
    attacker: asSheet(druid),
    characterId: null,
    french: `${spellFr("Moonbeam")} c/ Rex`,
    total: 10,
  });

  // The character's turn ends and the creature's starts in it.
  const onCreature = await rolled(world, [1, 5, 5], () => nextTurn(world));
  assert.deepEqual(kinds(onCreature.made), ["saving_throw", "damage"]);
  holdsSave(onCreature.made[0], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save against ${zone.spell}`,
    ability: "con",
    from: spell("Moonbeam"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "con", spellFr("Moonbeam"))),
  });
  // The roll concerns the character whose spell it is.
  holdsDamage(onCreature.made[1], {
    before: rollAgainst(zone.spell, goblin.displayName),
    used: spell("Moonbeam"),
    targets: [asEnemy(goblin)],
    attacker: asSheet(druid),
    characterId: druid.id,
    french: `${spellFr("Moonbeam")} c/ ${goblin.displayName}`,
    total: 10,
  });
});

await test("a zone gear laid is no spell: a creature's save against caltrops says them as an item with no key, by the name the zone has, and a French table reads \"Chausse-trappes\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria", { equipment: [...GEAR, { name: "Caltrops (bag of 20)", qty: 1 }] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 9, 5);
  const spread = await rolled(world, [], () => world.invoke("use_item", { characterId: aria.id, item: "Caltrops (bag of 20)" }));
  assert.deepEqual(kinds(spread.made), []);
  const board = kit.map();
  const [zone] = board.spellZones;
  assert.equal(zone?.spell, "Caltrops", `nothing lies on the board: ${JSON.stringify(spread.out.result).slice(0, 200)}`);
  const square = { x: zone.cells[0] % board.width, y: Math.floor(zone.cells[0] / board.width) };
  // The creature walks onto the square on its own turn: its d20 (a 2 fails).
  // What a failure deals is a flat 1, which rolls no dice and has no card.
  kit.place(goblin.id, square.x + 2, square.y);
  kit.enemyTurn(goblin.id);
  const { made } = await rolled(world, [2], () => world.invoke("move_token", { token: goblin.id, x: square.x, y: square.y, reason: "it charges" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: `${goblin.displayName}: ${"dex".toUpperCase()} save against ${zone.spell}`,
    ability: "dex",
    from: { kind: "item", name: "Caltrops" },
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, `${DEX_AGAINST} Chausse-trappes`),
  });
});

await test("an aura at a turn's start: the creature's save against the spell and the aura's damage, the caster's roll, each made with no GM call around it", async () => {
  const { world, kit, heroes: [priest], foes: { Goblin: goblin } } = await table([caster("Odo", "cleric", "wis", 9, ["Spirit Guardians"])], [{ name: "Goblin" }]);
  kit.place(priest.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  const cast = await rolled(world, [], () => world.invoke("cast_buff", { characterId: priest.id, spell: "Spirit Guardians", level: 3 }));
  assert.deepEqual(kinds(cast.made), []);
  // The priest's turn ends and the creature's starts in the aura: its d20,
  // then the aura's 3d8.
  const { made } = await rolled(world, [1, 4, 4, 4], () => nextTurn(world));
  assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
  holdsSave(made[0], {
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against ${"Spirit Guardians"}`,
    ability: "wis",
    from: spell("Spirit Guardians"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", spellFr("Spirit Guardians"))),
  });
  holdsDamage(made[1], {
    before: rollAgainst("Spirit Guardians", goblin.displayName),
    used: spell("Spirit Guardians"),
    targets: [asEnemy(goblin)],
    attacker: asSheet(priest),
    characterId: priest.id,
    french: `${spellFr("Spirit Guardians")} c/ ${goblin.displayName}`,
    total: 12,
  });
});

await test("Prismatic Spray: every save against the spray, a ray's damage with its color as a note of the engine's own, in the third version of the words, and the violet ray's save as its caster's next turn starts, a creature's with the creature in front and a character's with no name", async () => {
  const { world, kit, heroes: [wizard, aria, borin], foes: { Goblin: goblin, Orc: orc } } = await table([caster("Merle", "wizard", "int", 13, ["Prismatic Spray"]), fighter("Aria"), fighter("Borin")], [{ name: "Goblin" }, { name: "Orc" }]);
  kit.place(wizard.id, 2, 2);
  kit.place(goblin.id, 4, 2);
  kit.place(orc.id, 5, 2);
  kit.place(aria.id, 4, 3);
  kit.place(borin.id, 5, 3);
  // Each creature in turn, then each character: the d20 of its save (a 1
  // fails), the d8 that picks its ray, and a damaging ray's 10d6. The goblin
  // draws the red ray (1), the orc the violet (7), one character the yellow
  // (3) and the other the violet.
  const faces = [1, 1, ...new Array(10).fill(2), 1, 7, 1, 3, ...new Array(10).fill(2), 1, 7];
  const { made } = await rolled(world, faces, () => world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Prismatic Spray", level: 7, enemyIds: [goblin.id, orc.id], characterIds: [aria.id, borin.id] }));
  // The d8 that picks a ray is a card of its own, which is no part of this family.
  assert.deepEqual(kinds(made), ["saving_throw", "custom", "damage", "saving_throw", "custom", "saving_throw", "custom", "damage", "saving_throw", "custom"]);
  const spray = spellFr("Prismatic Spray");
  for (const [roll, foe] of [[made[0], goblin], [made[3], orc]]) {
    holdsSave(roll, {
      before: `${foe.displayName}: DEX save against Prismatic Spray`,
      ability: "dex",
      from: spell("Prismatic Spray"),
      who: asEnemy(foe),
      french: inFrontFr(foe.displayName, `${DEX_AGAINST} ${spray}`),
    });
  }
  holdsSave(made[5], { before: "DEX save against Prismatic Spray", ability: "dex", from: spell("Prismatic Spray"), sheet: aria, french: `${DEX_AGAINST} ${spray}` });
  // On a creature the roll concerns the caster; on a character, the
  // character the ray hits.
  holdsDamage(made[2], {
    before: rollAgainst(`Prismatic Spray (${"red"})`, goblin.displayName),
    used: spell("Prismatic Spray"),
    targets: [asEnemy(goblin)],
    notes: [{ engine: "red" }],
    worded: CAST_WORDS_VERSION,
    attacker: asSheet(wizard),
    characterId: wizard.id,
    french: `${spray} (${noteFr("red")}) c/ ${goblin.displayName}`,
    total: 20,
  });
  holdsDamage(made[7], {
    before: rollAgainst(`Prismatic Spray (${"yellow"})`, aria.name),
    used: spell("Prismatic Spray"),
    targets: [asSheet(aria)],
    notes: [{ engine: "yellow" }],
    worded: CAST_WORDS_VERSION,
    attacker: asSheet(wizard),
    characterId: aria.id,
    french: `${spray} (${noteFr("yellow")}) c/ ${aria.name}`,
    total: 20,
  });
  assert.notEqual(noteFr("red"), "red", "the ray's color has no French");

  // The round comes back to the caster: the character before them ends their
  // turn, the creatures between end theirs unplayed, and the two the violet
  // ray blinded make their Wisdom saves (a 1 fails), the orc and then the
  // character.
  kit.giveTurn(borin.id);
  const violet = await rolled(world, [1, 1], () => {
    nextTurn(world);
    kit.handOnEnemies();
  });
  assert.deepEqual(kinds(violet.made), ["saving_throw", "saving_throw"]);
  const violetFr = saveFr("{ability} save against {source}'s violet ray", "wis", spray);
  holdsSave(saveOf(violet.made, null, "violet_ray"), {
    before: `${orc.displayName}: WIS save against Prismatic Spray's violet ray`,
    ability: "wis",
    say: "violet_ray",
    from: spell("Prismatic Spray"),
    who: asEnemy(orc),
    french: inFrontFr(orc.displayName, violetFr),
  });
  holdsSave(saveOf(violet.made, borin, "violet_ray"), {
    before: "WIS save against Prismatic Spray's violet ray",
    ability: "wis",
    say: "violet_ray",
    from: spell("Prismatic Spray"),
    sheet: borin,
    french: violetFr,
  });
});

await test("what a spell deals again at a turn's end: Acid Arrow's second burn says so as a note of the engine's own, in the third version of the words, and a spell that asks a save there stores the save and its damage as its cast did", async () => {
  const { world, kit, heroes: [wizard], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 9, ["Acid Arrow", "Phantasmal Killer"])], [{ name: "Goblin" }]);
  kit.place(wizard.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  // The arrow's d20 and its 4d4: a character's own attack, the first family's.
  const arrow = await rolled(world, [15, 1, 1, 1, 1], () => world.invoke("pc_attack", { characterId: wizard.id, targetEnemyId: goblin.id, spell: "Acid Arrow", level: 2 }));
  assert.deepEqual(kinds(arrow.made), ["attack", "damage"]);
  // The creature's turn starts, with nothing to roll; it ends, and the acid
  // burns again for 2d4.
  assert.deepEqual(kinds((await rolled(world, [], () => nextTurn(world))).made), []);
  const burn = await rolled(world, [2, 2], () => nextTurn(world));
  assert.deepEqual(kinds(burn.made), ["damage"]);
  holdsDamage(burn.made[0], {
    before: rollAgainst("Acid Arrow (second burn)", goblin.displayName),
    used: spell("Acid Arrow"),
    targets: [asEnemy(goblin)],
    notes: [{ engine: "second_burn" }],
    worded: CAST_WORDS_VERSION,
    attacker: asSheet(wizard),
    characterId: wizard.id,
    french: `${spellFr("Acid Arrow")} (${noteFr("second burn")}) c/ ${goblin.displayName}`,
    total: 4,
  });
  assert.notEqual(noteFr("second burn"), "second burn", "the second burn has no French");

  // The round is the wizard's again: Phantasmal Killer, whose failed save (a
  // 1) leaves the creature a save at the end of each of its turns, and 4d10
  // on a failure.
  kit.giveTurn(wizard.id);
  const save = {
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against ${"Phantasmal Killer"}`,
    ability: "wis",
    from: spell("Phantasmal Killer"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", spellFr("Phantasmal Killer"))),
  };
  const cast = await rolled(world, [1], () => world.invoke("cast_at_enemy", { characterId: wizard.id, targetEnemyId: goblin.id, spell: "Phantasmal Killer", level: 4 }));
  assert.deepEqual(kinds(cast.made), ["saving_throw"]);
  holdsSave(cast.made[0], save);
  assert.deepEqual(kinds((await rolled(world, [], () => nextTurn(world))).made), []);
  const end = await rolled(world, [1, 5, 5, 5, 5], () => nextTurn(world));
  assert.deepEqual(kinds(end.made), ["saving_throw", "damage"]);
  holdsSave(end.made[0], save);
  holdsDamage(end.made[1], {
    before: rollAgainst("Phantasmal Killer", goblin.displayName),
    used: spell("Phantasmal Killer"),
    targets: [asEnemy(goblin)],
    attacker: asSheet(wizard),
    characterId: wizard.id,
    french: `${spellFr("Phantasmal Killer")} c/ ${goblin.displayName}`,
    total: 20,
  });
});

await test("a retort: Fire Shield's burn on the creature that hit its bearer is the bearer's roll of the spell against it, and a fiend that hits a creature under Holy Aura makes its save against the aura", async () => {
  const shield = await table([caster("Merle", "wizard", "int", 9, ["Fire Shield"])], [{ name: "Goblin" }]);
  {
    const { world, kit, heroes: [wizard], foes: { Goblin: goblin } } = shield;
    kit.place(wizard.id, 5, 5);
    kit.place(goblin.id, 5, 6);
    const cast = await world.invoke("cast_buff", { characterId: wizard.id, spell: "Fire Shield", variant: "fire shield (cold)", level: 4 });
    assert.equal(cast.ok, true, `refused: ${cast.error}`);
    // The creature's d20 (a hit), its club's d6, then the shield's 2d8.
    const { made } = await rolled(world, [19, 3, 4, 4], () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: wizard.id }));
    assert.deepEqual(kinds(made), ["attack", "damage", "damage"]);
    holdsDamage(made[2], {
      before: rollAgainst("Fire Shield", goblin.displayName),
      used: spell("Fire Shield"),
      targets: [asEnemy(goblin)],
      attacker: asSheet(wizard),
      characterId: wizard.id,
      french: `${spellFr("Fire Shield")} c/ ${goblin.displayName}`,
      total: 8,
    });
  }

  // Holy Aura's material is a reliquary of worth, which the priest carries.
  const aura = await table([caster("Odo", "cleric", "wis", 15, ["Holy Aura"], [], { equipment: [{ name: "Reliquary", qty: 1, worth: 1000 }] })], [{ name: "Imp", stats: { type: "fiend" } }]);
  {
    const { world, kit, heroes: [priest], foes: { Imp: imp } } = aura;
    kit.place(priest.id, 5, 5);
    kit.place(imp.id, 5, 6);
    const cast = await world.invoke("cast_buff", { characterId: priest.id, spell: "Holy Aura", targetCharacterIds: [priest.id], level: 8 });
    assert.equal(cast.ok, true, `refused: ${cast.error}`);
    // The fiend's swing at disadvantage (two d20s), its club's d6, the
    // priest's save to keep the aura up at advantage (two d20s), then the
    // fiend's Constitution save (a 1 fails).
    const { made } = await rolled(world, [19, 19, 3, 20, 20, 1], () => world.invoke("enemy_attack", { enemyId: imp.id, targetCharacterId: priest.id }));
    // The priest's own save to keep concentrating is another family's.
    assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw", "saving_throw"]);
    holdsSave(made[3], {
      before: `${imp.displayName}: CON save against Holy Aura`,
      ability: "con",
      from: spell("Holy Aura"),
      who: asEnemy(imp),
      french: inFrontFr(imp.displayName, saveFr(AGAINST, "con", spellFr("Holy Aura"))),
    });
  }
});

await test("Bestow Curse: the creature's save against the curse, and the extra damage the curse deals when its caster's spell harms the creature, which is the caster's roll of the curse against it", async () => {
  const { world, kit, heroes: [priest], foes: { Goblin: goblin } } = await table([caster("Odo", "cleric", "wis", 9, ["Bestow Curse"], ["Sacred Flame"])], [{ name: "Goblin" }]);
  kit.place(priest.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The creature's d20 (a 1 fails): the curse that adds necrotic damage.
  const curse = await rolled(world, [1], () => world.invoke("cast_at_enemy", { characterId: priest.id, targetEnemyId: goblin.id, spell: "Bestow Curse", condition: "necrotic", level: 3 }));
  assert.deepEqual(kinds(curse.made), ["saving_throw"]);
  holdsSave(curse.made[0], {
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against ${"Bestow Curse"}`,
    ability: "wis",
    from: spell("Bestow Curse"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", spellFr("Bestow Curse"))),
  });
  // The priest's next turn: Sacred Flame's save and its 2d8 at 9th level,
  // then the curse's d8.
  kit.freshTurn();
  const { made } = await rolled(world, [1, 5, 5, 3], () => world.invoke("cast_at_enemy", { characterId: priest.id, targetEnemyId: goblin.id, spell: "Sacred Flame" }));
  assert.deepEqual(kinds(made), ["saving_throw", "damage", "damage"]);
  holdsDamage(made[2], {
    before: rollAgainst("Bestow Curse", goblin.displayName),
    used: spell("Bestow Curse"),
    targets: [asEnemy(goblin)],
    attacker: asSheet(priest),
    characterId: priest.id,
    french: `${spellFr("Bestow Curse")} c/ ${goblin.displayName}`,
    total: 3,
  });

  // The curse cast again as the one of will (a 1 fails): the creature saves
  // against it at the start of each of its turns, with no GM call around the
  // roll (spell-aura.ts).
  kit.freshTurn();
  const will = await rolled(world, [1], () => world.invoke("cast_at_enemy", { characterId: priest.id, targetEnemyId: goblin.id, spell: "Bestow Curse", condition: "will", level: 3 }));
  assert.deepEqual(kinds(will.made), ["saving_throw"]);
  assert.ok(kit.enemy(goblin.id).conditions.includes("cursed (will)"), "the curse of will did not land");
  const start = await rolled(world, [1], () => nextTurn(world));
  assert.deepEqual(kinds(start.made), ["saving_throw"]);
  holdsSave(start.made[0], {
    before: `${goblin.displayName}: WIS save against Bestow Curse`,
    ability: "wis",
    from: spell("Bestow Curse"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", spellFr("Bestow Curse"))),
  });
});

await test("Sanctuary: a creature that attacks the warded character saves against that character's Sanctuary, the character by their id as whose it is, and a French table reads \"Sanctuary of Aria\" in its own order", async () => {
  const { world, kit, heroes: [priest, aria], foes: { Goblin: goblin } } = await table([caster("Odo", "cleric", "wis", 9, ["Sanctuary"]), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(priest.id, 5, 5);
  kit.place(aria.id, 6, 5);
  kit.place(goblin.id, 6, 6);
  const cast = await world.invoke("cast_buff", { characterId: priest.id, spell: "Sanctuary", targetCharacterIds: [aria.id], level: 1 });
  assert.equal(cast.ok, true, `refused: ${cast.error}`);
  // The creature's d20 (a 1 fails): the ward turns its attack away, so the
  // call is refused, with the save on record.
  const { out, made } = await rolled(world, [1], () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: aria.id }), { refused: true });
  assert.match(out.error, /Sanctuary/);
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: `${goblin.displayName}: WIS save against ${aria.name}'s Sanctuary`,
    ability: "wis",
    from: spell("Sanctuary"),
    of: asSheet(aria),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", ownedFr(aria.name, spellFr("Sanctuary")))),
  });
  assert.equal(made[0].detail, "Goblin: WIS save against Aria's Sanctuary");
});

await test("a save a spell lets a creature make again when it is hurt says so as a note of the engine's own, after the save's words", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  // The spell's hold, laid by hand as its cast lays it: a content pack and
  // the bundled rules call this spell by two names, and the save says the
  // one its condition was laid under.
  const laid = layOnEnemy(goblin.id, [["incapacitated", { spell: "Hideous Laughter", source: aria.id, rounds: 10, saveOnDamage: { ability: "wis", dc: 13, advantage: true } }]]);
  assert.deepEqual(laid, ["incapacitated"]);
  // A flat 3 rolls no dice; the save it gives is at advantage, two d20s.
  const { made } = await rolled(world, [1, 1], () => world.invoke("damage_enemy", { enemyId: goblin.id, amount: 3, type: "force", reason: "a thrown stone" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against ${"Hideous Laughter"} (hurt)`,
    ability: "wis",
    from: spell("Hideous Laughter"),
    who: asEnemy(goblin),
    notes: [{ engine: "hurt" }],
    french: `${inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", spellFr("Hideous Laughter")))} (${noteFr("hurt")})`,
  });
  assert.notEqual(noteFr("hurt"), "hurt", "the note has no French");
});

await test("a storm that shakes a spell loose: a creature and a character holding a spell each save to keep concentrating, the creature and the character both named in front, and a rule reads either back as the save that keeps concentration", async () => {
  const { world, kit, heroes: [wizard, aria], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 9, ["Sleet Storm"]), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(wizard.id, 2, 2);
  kit.place(goblin.id, 8, 2);
  kit.place(aria.id, 8, 3);
  // Each holds a spell of its own for the storm to shake.
  setEnemyConcentration(goblin.id, "Hold Person");
  world.patch(aria.id, { concentratingOn: "Bless" });
  // The storm deals no damage: the creature's d20 against it and the
  // character's, then each one's d20 to keep its spell (spell-riders.ts).
  const { made } = await rolled(world, [1, 1, 1, 1], () => world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Sleet Storm", level: 3, enemyIds: [goblin.id], characterIds: [aria.id] }));
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw", "saving_throw", "saving_throw"]);
  holdsSave(saveOf(made, null, "against"), {
    before: inFront(goblin.displayName, saveAgainstWas("dex", "Sleet Storm")),
    ability: "dex",
    from: spell("Sleet Storm"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, `${DEX_AGAINST} ${spellFr("Sleet Storm")}`),
  });
  holdsSave(saveOf(made, aria, "vs"), { before: "DEX save vs area effect", ability: "dex", say: "vs", from: AREA, sheet: aria, french: `${DEX_AGAINST} effet de zone` });
  // The sentence says no source: the spell is not among the save's words.
  const keepFr = translate("fr", "{ability} save to keep concentrating", { ability: translate("fr", "CON") });
  holdsSave(saveOf(made, null, "keep"), {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save to keep concentrating`,
    ability: "con",
    say: "keep",
    who: asEnemy(goblin),
    purpose: "concentration",
    french: inFrontFr(goblin.displayName, keepFr),
  });
  holdsSave(saveOf(made, aria, "keep"), {
    before: `${aria.name}: ${"con".toUpperCase()} save to keep concentrating`,
    ability: "con",
    say: "keep",
    who: asSheet(aria),
    purpose: "concentration",
    sheet: aria,
    french: inFrontFr(aria.name, keepFr),
  });
  assert.notEqual(keepFr, "CON save to keep concentrating", "the sentence has no French");

  // The storm stands, and asks the same of whoever starts a turn in it: the
  // save against it, then the save to keep a spell up in it, which names the
  // storm (zone-triggers.ts). Both lost their spells and their feet above;
  // each holds one again and stands.
  assert.ok(kit.map().spellZones.some((zone) => zone.spell === "Sleet Storm"), "the storm does not stand");
  world.patch(aria.id, { concentratingOn: "Bless", conditions: [], conditionMeta: {} });
  kit.setEnemy(goblin.id, { conditions: [], conditionMeta: {} });
  setEnemyConcentration(goblin.id, "Hold Person");
  const keepInFr = saveFr("{ability} save to keep concentration in {source}", "con", spellFr("Sleet Storm"));
  // The wizard's turn ends and the character's starts: two d20s.
  const onCharacter = await rolled(world, [1, 1], () => nextTurn(world));
  assert.deepEqual(kinds(onCharacter.made), ["saving_throw", "saving_throw"]);
  holdsSave(onCharacter.made[0], { before: saveAgainstWas("dex", "Sleet Storm"), ability: "dex", from: spell("Sleet Storm"), sheet: aria, french: `${DEX_AGAINST} ${spellFr("Sleet Storm")}` });
  holdsSave(onCharacter.made[1], {
    before: `CON save to keep concentration in ${"Sleet Storm"}`,
    ability: "con",
    say: "keep_in",
    from: spell("Sleet Storm"),
    purpose: "concentration",
    sheet: aria,
    french: keepInFr,
  });
  // The character's turn ends and the creature's starts.
  const onCreature = await rolled(world, [1, 1], () => nextTurn(world));
  assert.deepEqual(kinds(onCreature.made), ["saving_throw", "saving_throw"]);
  holdsSave(onCreature.made[0], {
    before: inFront(goblin.displayName, saveAgainstWas("dex", "Sleet Storm")),
    ability: "dex",
    from: spell("Sleet Storm"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, `${DEX_AGAINST} ${spellFr("Sleet Storm")}`),
  });
  holdsSave(onCreature.made[1], {
    before: `${goblin.displayName}: CON save to keep concentration in ${"Sleet Storm"}`,
    ability: "con",
    say: "keep_in",
    from: spell("Sleet Storm"),
    who: asEnemy(goblin),
    purpose: "concentration",
    french: inFrontFr(goblin.displayName, keepInFr),
  });
});

await test("a zone that shakes: the save against the quake, the save to keep a spell up in it, which a rule reads back as the one that keeps concentration, and the save at a fissure's edge, each with a creature in front and a character not", async () => {
  const { world, kit, heroes: [priest, aria], foes: { Goblin: goblin } } = await table([caster("Odo", "cleric", "wis", 15, ["Earthquake"]), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(priest.id, 2, 8);
  kit.place(aria.id, 12, 5);
  kit.place(goblin.id, 12, 4);
  // The creature holds a spell of its own, so the quake asks it to keep it.
  setEnemyConcentration(goblin.id, "Hold Person");
  const quake = spellFr("Earthquake");
  const against = { before: saveAgainstWas("dex", "Earthquake"), ability: "dex", from: spell("Earthquake"), french: `${DEX_AGAINST} ${quake}` };
  const keeping = {
    before: `CON save to keep concentration in ${"Earthquake"}`,
    ability: "con",
    say: "keep_in",
    from: spell("Earthquake"),
    purpose: "concentration",
    french: saveFr("{ability} save to keep concentration in {source}", "con", quake),
  };
  // The ground shakes as the spell is cast: each creature on it saves or
  // falls, and the two holding a spell (the priest, this one; the creature,
  // its own) save to keep it. Every d20 is a 20, so the quake goes on.
  const cast = await rolled(world, new Array(5).fill(20), () => world.invoke("use_spell_slot", { characterId: priest.id, spell: "Earthquake", level: 8, atX: 12, atY: 4 }));
  assert.deepEqual(kinds(cast.made), new Array(5).fill("saving_throw"));
  holdsSave(saveOf(cast.made, priest, "against"), { ...against, sheet: priest });
  holdsSave(saveOf(cast.made, priest, "keep_in"), { ...keeping, sheet: priest });
  holdsSave(saveOf(cast.made, aria, "against"), { ...against, sheet: aria });
  holdsSave(saveOf(cast.made, null, "against"), { ...against, before: inFront(goblin.displayName, against.before), who: asEnemy(goblin), french: inFrontFr(goblin.displayName, against.french) });
  holdsSave(saveOf(cast.made, null, "keep_in"), { ...keeping, before: inFront(goblin.displayName, keeping.before), who: asEnemy(goblin), french: inFrontFr(goblin.displayName, keeping.french) });
  assert.equal(saveOf(cast.made, null, "keep_in").detail, "Goblin: CON save to keep concentration in Earthquake");

  // The caster's next turn starts, a round on: one fissure (d6 = 1) across
  // the area (d2 = 1) through rows 4 and 5 (the row die's 5), 10 feet deep
  // (d10 = 1). The character and the creature stand on it: each fails the
  // save (a 1) and falls 10 feet (1d6). The fall's damage is the fall's own
  // roll, and the save it costs the creature for its spell is another
  // family's.
  const encounter = world.encounter();
  saveEncounter({ ...encounter, round: encounter.round + 1 });
  kit.giveTurn(aria.id);
  const opened = await rolled(world, [1, 1, 5, 1, 1, 6, 1, 6, 20], () => {
    nextTurn(world);
    kit.handOnEnemies();
  });
  assert.deepEqual(kinds(opened.made).sort(), ["damage", "damage", "saving_throw", "saving_throw", "saving_throw"]);
  const fissure = {
    before: `DEX save against a fissure of ${"Earthquake"}`,
    ability: "dex",
    say: "fissure",
    from: spell("Earthquake"),
    french: saveFr("{ability} save against a fissure of {source}", "dex", quake),
  };
  holdsSave(saveOf(opened.made, aria, "fissure"), { ...fissure, sheet: aria });
  holdsSave(saveOf(opened.made, null, "fissure"), { ...fissure, before: inFront(goblin.displayName, fissure.before), who: asEnemy(goblin), french: inFrontFr(goblin.displayName, fissure.french) });
  // Each fall says its depth and where it ends in fields, as a source's roll
  // does (scripts/test-enforce-sourced-roll-words.mjs holds that family).
  const falls = damage(opened.made);
  assert.deepEqual(falls.map((fall) => fall.detail).sort(), ["10 ft into a fissure, 1d6 bludgeoning on Aria", "10 ft into a fissure, 1d6 bludgeoning on Goblin"]);
  for (const fall of falls) {
    assert.equal(fall.attacker?.hazard, "fall", `"${fall.detail}" is not the fall's roll`);
    assert.equal(makesWords(fall.parts), true, `"${fall.detail}": a fall's damage is said in fields`);
    const on = fall.characterId ? asSheet(aria) : asEnemy(goblin);
    assert.deepEqual(fall.parts, { thrown: { say: "fall_fissure", at: 10, dice: "1d6", type: "bludgeoning" }, targets: [on], aim: "on", worded: THROWN_WORDS_VERSION });
    assert.equal(rollSentence({ parts: fall.parts }), fall.detail);
    assert.equal(rollCardLabel(fr, fall, fall.characterId ? aria.name : undefined), `La chute · Dégâts (3 m dans une crevasse, 1d6 contondant sur ${on.name})`);
  }
});

await test("what a casting costs its own caster: Contact Other Plane's save says the spell with nobody in front, and its damage is the caster's roll of the spell against nobody", async () => {
  const { world, heroes: [wizard] } = await table([caster("Merle", "wizard", "int", 9, ["Contact Other Plane"])]);
  // The caster's d20 (a 1 fails), then the 6d6 the other plane deals.
  const { made } = await rolled(world, [1, ...new Array(6).fill(1)], () => world.invoke("use_spell_slot", { characterId: wizard.id, spell: "Contact Other Plane", level: 5 }));
  assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
  const named = "Contact Other Plane";
  holdsSave(made[0], { before: `INT save against ${named}`, ability: "int", from: spell(named), sheet: wizard, french: saveFr(AGAINST, "int", spellFr(named)) });
  // The site wrote the spell's name and nothing else.
  holdsDamage(made[1], { before: named, used: spell(named), targets: [], attacker: asSheet(wizard), characterId: wizard.id, french: spellFr(named), total: 6 });
});

await test("a character fighting the party: a spell cast at them as at a foe asks their own save, named in front and theirs by id as a character; a spell cast on the unwilling asks the save its text gives, named in front; and the party's aura at their turn's start asks one with no name in front and deals its caster's roll against them", async () => {
  const { world, kit, heroes: [priest, wizard, aldric], foes: { Goblin: goblin } } = await table(
    [caster("Odo", "cleric", "wis", 9, ["Spirit Guardians"], ["Sacred Flame"]), caster("Merle", "wizard", "int", 9, ["Polymorph"]), fighter("Aldric")],
    [{ name: "Goblin" }],
  );
  const turned = moveToSide(world.campaign(), aldric.id, "foe", { quiet: true });
  assert.equal(turned.ok, true, `the character did not change sides: ${JSON.stringify(turned).slice(0, 200)}`);
  kit.place(priest.id, 5, 5);
  kit.place(wizard.id, 4, 5);
  kit.place(aldric.id, 5, 6);
  kit.place(goblin.id, 12, 8);

  // The priest's Sacred Flame at the turncoat, as at any foe: the save is
  // the character's own, through the creature's door (forced-save.ts), a 1,
  // then the cantrip's 2d8.
  const flame = await rolled(world, [1, 4, 4], () => world.invoke("cast_at_enemy", { characterId: priest.id, targetEnemyId: aldric.id, spell: "Sacred Flame" }));
  assert.deepEqual(kinds(flame.made), ["saving_throw", "damage"]);
  holdsSave(flame.made[0], {
    before: `${aldric.name}: ${"dex".toUpperCase()} save against ${"Sacred Flame"}`,
    ability: "dex",
    from: spell("Sacred Flame"),
    who: asSheet(aldric),
    sheet: aldric,
    french: inFrontFr(aldric.name, `${DEX_AGAINST} ${spellFr("Sacred Flame")}`),
  });
  holdsDamage(flame.made[1], {
    before: rollAgainst("Sacred Flame", aldric.name),
    used: spell("Sacred Flame"),
    targets: [asSheet(aldric)],
    attacker: asSheet(priest),
    characterId: priest.id,
    french: `${spellFr("Sacred Flame")} c/ ${aldric.name}`,
    total: 8,
  });

  // The priest's next turn: the aura goes up, with nothing to roll.
  kit.freshTurn();
  const aura = await rolled(world, [], () => world.invoke("cast_buff", { characterId: priest.id, spell: "Spirit Guardians", level: 3 }));
  assert.deepEqual(kinds(aura.made), []);

  // The wizard's turn: Polymorph on the unwilling turncoat, who makes the
  // Wisdom save its text gives (a 20) and keeps their shape (hostile-buffs.ts).
  kit.giveTurn(wizard.id);
  const shape = await rolled(world, [20], () => world.invoke("cast_buff", { characterId: wizard.id, spell: "Polymorph", variant: "Wolf", targetCharacterIds: [aldric.id] }));
  assert.deepEqual(kinds(shape.made), ["saving_throw"]);
  holdsSave(shape.made[0], {
    before: `${aldric.name}: ${"wis".toUpperCase()} save against ${"Polymorph"}`,
    ability: "wis",
    from: spell("Polymorph"),
    who: asSheet(aldric),
    sheet: aldric,
    french: inFrontFr(aldric.name, saveFr(AGAINST, "wis", spellFr("Polymorph"))),
  });

  // The wizard's turn ends and the turncoat's starts in the priest's aura:
  // their d20 (a 1 fails), then the aura's 3d8 (spell-aura.ts).
  const inAura = await rolled(world, [1, 4, 4, 4], () => nextTurn(world));
  assert.deepEqual(kinds(inAura.made), ["saving_throw", "damage"]);
  holdsSave(inAura.made[0], {
    before: `${"wis".toUpperCase()} save against ${"Spirit Guardians"}`,
    ability: "wis",
    from: spell("Spirit Guardians"),
    sheet: aldric,
    french: saveFr(AGAINST, "wis", spellFr("Spirit Guardians")),
  });
  holdsDamage(inAura.made[1], {
    before: rollAgainst("Spirit Guardians", aldric.name),
    used: spell("Spirit Guardians"),
    targets: [asSheet(aldric)],
    attacker: asSheet(priest),
    characterId: aldric.id,
    french: `${spellFr("Spirit Guardians")} c/ ${aldric.name}`,
    total: 12,
  });
});

await test("breaking a spell's hold with a save: a creature's action and a character's each buy the save against the spell that holds them, the creature's with the creature in front and the character's with no name", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  // The dance, laid by hand on each as its cast lays it: the bundled rules
  // and a content pack call this spell by two names, and the save says the
  // one its condition was laid under.
  const dance = { spell: "Irresistible Dance", source: aria.id, rounds: 10 };
  assert.deepEqual(layOnEnemy(goblin.id, [["dancing", dance]]), ["dancing"]);
  world.patch(aria.id, { conditions: ["dancing"], conditionMeta: { dancing: dance } });
  const danceFr = saveFr(AGAINST, "wis", spellFr("Irresistible Dance"));

  // The character's action on their own turn: their d20 (a 1 fails).
  const own = await rolled(world, [1], () => world.invoke("take_action", { characterId: aria.id, action: "escape" }));
  assert.deepEqual(kinds(own.made), ["saving_throw"]);
  holdsSave(own.made[0], {
    before: `${"wis".toUpperCase()} save against ${dance.spell}`,
    ability: "wis",
    from: spell("Irresistible Dance"),
    sheet: aria,
    french: danceFr,
  });

  // The creature's action on its turn.
  kit.enemyTurn(goblin.id);
  const its = await rolled(world, [1], () => world.invoke("take_action", { action: "escape", escapingEnemyId: goblin.id }));
  assert.deepEqual(kinds(its.made), ["saving_throw"]);
  holdsSave(its.made[0], {
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against ${dance.spell}`,
    ability: "wis",
    from: spell("Irresistible Dance"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, danceFr),
  });
});

await test("a spell that holds a creature and hurts it as its turn starts: the save against it and its damage, on a character with no name in front and on a creature with the creature, by a spell of the table's own making, whose name a French table reads as written", async () => {
  const { world, kit, heroes: [wizard, aria], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 9, []), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(wizard.id, 2, 2);
  kit.place(goblin.id, 8, 2);
  kit.place(aria.id, 8, 5);
  // No published spell asks a save at a turn's start to stop its damage, so
  // the table writes one: its player's own spell, with its rule written out.
  world.signIn({ id: wizard.userId });
  const brewed = await call(await world.route("homebrew"), "POST", {
    kind: "spell",
    name: "Night Terror",
    data: { desc: "A dream that bites until it is mastered.", level: 2, mech: { resolution: "save", save: "wis", condition: { name: "frightened", rounds: 10, turnStart: { dice: "2d6", baseLevel: 2, type: "psychic" } } } },
  });
  assert.equal(brewed.status, 201, JSON.stringify(brewed.json).slice(0, 200));
  // Its hold, laid by hand on each as its cast lays it, by the wizard.
  const terror = { spell: "Night Terror", source: wizard.id, rounds: 10 };
  assert.deepEqual(layOnEnemy(goblin.id, [["frightened", terror]]), ["frightened"]);
  world.patch(aria.id, { conditions: ["frightened"], conditionMeta: { frightened: terror } });
  // A spell no content row names has a key of its own name and no French.
  const used = spell("Night Terror");
  assert.equal(contentName("spells", "Night Terror", "fr"), "Night Terror");

  // The wizard's turn ends and the character's starts: their d20 (a 1
  // fails), then the spell's 2d6.
  const onCharacter = await rolled(world, [1, 3, 3], () => nextTurn(world));
  assert.deepEqual(kinds(onCharacter.made), ["saving_throw", "damage"]);
  holdsSave(onCharacter.made[0], {
    before: `${"wis".toUpperCase()} save against ${"Night Terror"}`,
    ability: "wis",
    from: used,
    sheet: aria,
    french: saveFr(AGAINST, "wis", "Night Terror"),
  });
  holdsDamage(onCharacter.made[1], {
    before: rollAgainst("Night Terror", aria.name),
    used,
    targets: [asSheet(aria)],
    attacker: asSheet(wizard),
    characterId: aria.id,
    french: `Night Terror c/ ${aria.name}`,
    total: 6,
  });

  // The character's turn ends and the creature's starts.
  const onCreature = await rolled(world, [1, 3, 3], () => nextTurn(world));
  assert.deepEqual(kinds(onCreature.made), ["saving_throw", "damage"]);
  holdsSave(onCreature.made[0], {
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against ${"Night Terror"}`,
    ability: "wis",
    from: used,
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "wis", "Night Terror")),
  });
  // The roll concerns the character whose spell it is.
  holdsDamage(onCreature.made[1], {
    before: rollAgainst("Night Terror", goblin.displayName),
    used,
    targets: [asEnemy(goblin)],
    attacker: asSheet(wizard),
    characterId: wizard.id,
    french: `Night Terror c/ ${goblin.displayName}`,
    total: 6,
  });
});

await test("cast_at_enemy's other rolls: Heat Metal's holder saves against the spell to keep hold of the searing thing, and an alchemist's Catalyst Stone throws a formula's damage a second time, each throw a roll of the spell against the creature", async () => {
  const { world, kit, heroes: [druid, alchemist], foes: { Goblin: goblin, Orc: orc } } = await table(
    [
      caster("Wren", "druid", "wis", 5, ["Heat Metal"]),
      { name: "Alma", class: "alchemist", level: 15, maxHp: 300, abilities: { int: 18 }, proficiencies: TRAINED, spellcasting: { ability: "int", slots: {}, known: [], prepared: [], cantrips: ["Acid Splash"] } },
    ],
    [{ name: "Goblin" }, { name: "Orc" }],
  );
  kit.place(druid.id, 5, 5);
  kit.place(alchemist.id, 4, 5);
  kit.place(goblin.id, 5, 7);
  kit.place(orc.id, 4, 7);

  // Heat Metal hits with no roll: its 2d8, then the holder's d20 (a 1 fails)
  // to keep hold (spell-riders.ts).
  const heat = await rolled(world, [4, 4, 1], () => world.invoke("cast_at_enemy", { characterId: druid.id, targetEnemyId: goblin.id, spell: "Heat Metal", level: 2 }));
  assert.deepEqual(kinds(heat.made), ["damage", "saving_throw"]);
  holdsDamage(heat.made[0], {
    before: rollAgainst("Heat Metal", goblin.displayName),
    used: spell("Heat Metal"),
    targets: [asEnemy(goblin)],
    attacker: asSheet(druid),
    characterId: druid.id,
    french: `${spellFr("Heat Metal")} c/ ${goblin.displayName}`,
    total: 8,
  });
  holdsSave(heat.made[1], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save against ${"Heat Metal"}`,
    ability: "con",
    from: spell("Heat Metal"),
    who: asEnemy(goblin),
    french: inFrontFr(goblin.displayName, saveFr(AGAINST, "con", spellFr("Heat Metal"))),
  });

  // The alchemist's turn: the stone's reroll card, then Acid Splash, 3d6 at
  // 15th level. The creature's d20 (a 1 fails), three 1s, and the stone's
  // second throw, three 6s (cast-at-enemy-damage.ts).
  assert.ok(world.sheet(alchemist.id).features.some((feature) => feature.name === "Stone of the Magnum Opus"), "the alchemist holds no Stone of the Magnum Opus");
  kit.giveTurn(alchemist.id);
  const card = await world.invoke("use_resource", { characterId: alchemist.id, resource: "Catalyst Stone (reroll)", reason: "the formula must not fail" });
  assert.equal(card.ok, true, `refused: ${card.error}`);
  const splash = await rolled(world, [1, 1, 1, 1, 6, 6, 6], () => world.invoke("cast_at_enemy", { characterId: alchemist.id, targetEnemyId: orc.id, spell: "Acid Splash" }));
  assert.deepEqual(kinds(splash.made), ["saving_throw", "damage", "damage"]);
  const thrown = {
    before: rollAgainst("Acid Splash", orc.displayName),
    used: spell("Acid Splash"),
    targets: [asEnemy(orc)],
    attacker: asSheet(alchemist),
    characterId: alchemist.id,
    french: `${spellFr("Acid Splash")} c/ ${orc.displayName}`,
  };
  holdsDamage(splash.made[1], { ...thrown, total: 3 });
  holdsDamage(splash.made[2], { ...thrown, total: 18 });
});

await test("an area that catches a creature the GM keeps off the board: its damage roll names the creatures the table sees and leaves the hidden one out, as its site did, and the hidden creature's save is a GM's row that reaches no player's seat, on a reload or by GET /rolls; the seat that reads the GM's rows without the whole map is sent it as \"someone unseen\"", async () => {
  const { world, kit, heroes: [wizard, aria], foes: { Bandit: bandit, "Bandit Captain": captain } } = await table([caster("Merle", "wizard", "int", 9, ["Fireball"]), fighter("Aria")], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  kit.place(wizard.id, 2, 2);
  kit.place(bandit.id, 8, 2);
  kit.place(captain.id, 9, 2);
  kit.place(aria.id, 8, 3);
  setTokenHidden(kit.token(bandit.id).id, true);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  const { made } = await rolled(world, [...new Array(8).fill(3), 1, 1, 1], () => world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", level: 3, enemyIds: [bandit.id, captain.id], characterIds: [aria.id] }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw", "saving_throw", "saving_throw"]);

  // The damage roll is the table's to see: nothing of the hidden creature is
  // on its row at all, in its words or beside them.
  holdsDamage(made[0], {
    before: areaWas("Fireball", "fire", null, [captain.displayName, aria.name]),
    used: spell("Fireball"),
    targets: [asEnemy(captain), asSheet(aria)],
    aim: "on",
    attacker: asSheet(wizard),
    characterId: null,
    french: `Boule de feu sur ${captain.displayName}, ${aria.name}`,
    total: 24,
  });
  assert.equal(leaks(made[0]), false, "the hidden creature rode the area's damage roll");

  // On record the hidden creature's save names it, for the seats owed it:
  // the GM's row, as every creature's save is.
  const savedBy = (foe) => ({
    before: `${foe.displayName}: ${"dex".toUpperCase()} save against ${"Fireball"}`,
    ability: "dex",
    from: spell("Fireball"),
    who: asEnemy(foe),
    french: `${foe.displayName} : jet de sauvegarde de DEX contre Boule de feu`,
  });
  holdsSave(made[1], savedBy(bandit));
  holdsSave(made[2], savedBy(captain));
  holdsSave(made[3], { before: "DEX save vs area effect", ability: "dex", say: "vs", from: AREA, sheet: aria, french: `${DEX_AGAINST} effet de zone` });

  // What a page's first load and GET /rolls hand a player: the damage roll
  // and their own save. A creature's save is for the GM's eyes ("dm"), so no
  // player's seat is sent one at all, the hidden creature's or the seen
  // one's: there is no row there to carry its name or its id.
  const visible = listRollsVisibleTo(world.campaignId, { adjudicates: false, steersStory: false }, [aria.id], 20);
  assert.deepEqual(visible.map((roll) => roll.detail), ["Fireball on Bandit Captain, Aria", "DEX save vs area effect"]);
  const forPlayer = hiddenFromSeat(world.campaignId, false, visible);
  assert.deepEqual(forPlayer.map((roll) => roll.detail), ["Fireball on Bandit Captain, Aria", "DEX save vs area effect"]);
  assert.equal(leaks(forPlayer), false, "a reload names the hidden creature");
  const rollsRoute = await world.route("campaigns/[campaignId]/rolls");
  world.signIn({ id: aria.userId });
  const got = await call(rollsRoute, "GET", undefined, { campaignId: world.campaignId });
  assert.equal(got.status, 200, JSON.stringify(got.json).slice(0, 200));
  assert.deepEqual(got.json.rolls.map((roll) => [roll.kind, roll.detail]), [["damage", "Fireball on Bandit Captain, Aria"], ["saving_throw", "DEX save vs area effect"]]);
  assert.equal(leaks(got.json.rolls), false, "GET /rolls names the hidden creature to a player");

  // The lead of a table the AI runs reads the GM's rows and does not see the
  // whole map: the hidden creature's save reaches that seat as someone
  // unseen's, with neither its name nor its id, and the captain's keeps the
  // captain, whose name holds the hidden one's.
  world.signIn({ id: wizard.userId });
  const lead = await call(rollsRoute, "GET", undefined, { campaignId: world.campaignId });
  assert.equal(lead.status, 200, JSON.stringify(lead.json).slice(0, 200));
  assert.deepEqual(kinds(lead.json.rolls), ["damage", "saving_throw", "saving_throw", "saving_throw"]);
  assert.equal(leaks(lead.json.rolls), false, "GET /rolls names the hidden creature to a seat that does not see the whole map");
  const [, unseen, seen] = lead.json.rolls;
  assert.equal(unseen.detail, "Someone unseen: DEX save against Fireball");
  assert.deepEqual(unseen.parts.save, { say: "against", from: spell("Fireball"), who: { kind: "unseen" } });
  assert.equal(rollCardLabel(fr, unseen, undefined), `${translate("fr", "Saving throw")} (Quelqu’un hors de vue : jet de sauvegarde de DEX contre Boule de feu)`);
  assert.equal(seen.detail, "Bandit Captain: DEX save against Fireball");
  assert.deepEqual(seen.parts.save.who, asEnemy(captain));
  // The seat that sees the whole map is kept from nothing.
  assert.equal(hiddenFromSeat(world.campaignId, true, made), made);
});

await finish();
