// The fifth family, eighth part: a feature's own die, through the doors
// (issue #1064, step 2).
//
// A die a class feature, a creature's action or a spell rolls that is neither
// its damage nor its healing (a die taken off a blow, a table's die, a
// distance, a number to reach, a pool of hit points) writes no sentence any
// more. The site says what the roll is in fields (src/lib/roll-parts.ts
// ownDieParts, besideParts and echoSaveParts over dieParts with dieSaid), the
// door stores the English sentence built from them, and a card is worded from
// the fields in the reader's language (src/lib/roll-words.ts). Each case runs
// a real call and holds the roll it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words, and are these and nothing more: a die said
//     "plain" in the ninth version of the words, which had its sentence
//     already ("Aria: Stone's Endurance"), or "dice_after" in the thirteenth
//     ("Aria: Bastion of Law (2d8)"); or one of the sentences added with
//     this part, in the fourteenth version, with the feature, the action or
//     the spell as what the die names, whose die it is in front where the
//     sentence names them, a number where it counts one, and a second thing
//     named beside the die (a surge's entry, an ability, a spell) as the
//     roll's `used`;
//   - no rule reads an ability, a skill or a resistance back of it, the
//     ability a drained score and an echo's save name included;
//   - who it is recorded for, whose roll it is, who asked for it and who may
//     see it are who they were before;
//   - a French table's card reads in French, a Spanish and a German one in
//     theirs. A spell reads by its name in the reader's language ("Image
//     miroir"), a creature's action where the reader's language has it, a
//     feature by its name there, or as written where it has none.
//
// The sites, each by the real call that reaches it (a GM's tool through the
// console's door):
//   - a die taken off a blow: Stone's Endurance and Warding Maneuver
//     (reaction-counters.ts), Parry (maneuver-reactions.ts), Deflect
//     Missiles and Cutting Words (reaction-tools.ts), Spirit Shield
//     (authored-reactions.ts, a reduce row), and Bastion of Law's ward
//     (ar-ws-bastion.ts);
//   - a die that says what happens: a sorcerer's Wild Magic Surge, its d20,
//     its table and an entry's own dice (ar-ws-wild-surge.ts); a barbarian's
//     Wild Surge, its d8, the d8 Controlled Surge adds and each entry's dice
//     (mt-fb-wild-surge.ts); Tales from Beyond (spirit-tales.ts);
//     Experimental Elixir's effect (authored-spend-divine-dra.ts); Divine
//     Intervention's d100 (combat-features.ts);
//   - a die that counts: Psychic Teleportation's distance (mt-mr-spends.ts),
//     the long rests Necrotic Husk stays gone (reaction-counters.ts), the arrow
//     and the dice a Piercing Arrow rolls once for all it passes through
//     (mt-fb-arcane-shot.ts);
//   - a spell's own die: Mirror Image (spell-defenses.ts), Blink
//     (spell-planes.ts), Sleep's pool (spell-pool.ts), the ray of Prismatic
//     Spray on a creature and on a character (prismatic.ts), Slow's d20 on a
//     cast (slow-cast.ts), Confusion's d10 for a creature and for a
//     character, and the die that picks whom a confused creature strikes
//     (spell-aura.ts, confusion.ts);
//   - a creature's own die: a score its attack drains (enemy-hit.ts), the
//     d6 that brings a spent ability back (legendary-tools.ts);
//   - the save of a knight's echo an area catches (mt-fb-echo.ts, through
//     aoe-damage.ts);
//   - a creature the GM keeps off the board: a seat that does not see the
//     whole map is sent the ray that strikes it as striking "someone
//     unseen", with neither its name nor its id.
//
// Not driven here, and held by their words alone in
// scripts/test-roll-words.mjs, which holds every sentence above word for
// word too:
//   - the other rows that go through the same calls (Protective Field and
//     the other reduce rows, the rows that add a die to an Armor Class or
//     take one off an attack in authored-reactions.ts): the same line of
//     code with another name;
//   - Orcish Fury's weapon die, Bolstering Magic's slot, One with the Word,
//     Spell Bombardment's die, Mirthful Leaps, a Mote of Potential's die,
//     Call the Wild, a superiority die on a grapple, a creature's Sleep, a
//     creature thrown and a legendary action's own dice
//     (legendary-play.ts, legendary-steps.ts), and a creature's score
//     drained by another creature (creature-drain.ts): each needs a table
//     this suite does not lay (a parked attack answered by a player, a
//     summoned mind, a human GM's legendary card, a stat block read from the
//     rulebook).
//
// Every stat block here is written out and set by hand, and every class,
// feature and spell is one the bundled rules know, so the suite reads the
// same with and without a content pack.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-own-die-words");

const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { DICE_WORDS_VERSION, HEALING_DICE_VERSION, makesWords, OWN_DICE_VERSION, rollSentence, rollWords } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const reader = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const fr = reader("fr");
const es = reader("es");
const de = reader("de");

// The three versions these rolls are made in, by their numbers: rows are
// never rewritten, so a number that moved would strand the ones already
// stored.
assert.deepEqual([DICE_WORDS_VERSION, HEALING_DICE_VERSION, OWN_DICE_VERSION], [9, 13, 14]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
// A hero of a class and a subclass at a level: the sheet's features come
// from those, so nothing is granted by hand unless the case says so.
const hero = (name, cls, subclass, level, more = {}) => ({ name, class: cls, subclass, level, maxHp: 300, proficiencies: TRAINED, ...more });
// Every score the same.
const scores = (score) => ({ str: score, dex: score, con: score, int: score, wis: score, cha: score });
// A full caster with the slots the SRD gives its level and the spells its
// case casts.
const caster = (name, cls, ability, level, prepared, more = {}) => ({
  name,
  class: cls,
  level,
  maxHp: 300,
  abilities: { [ability]: 18 },
  proficiencies: TRAINED,
  ...more,
  spellcasting: { ability, slots: slotsOf(FULL_CASTER_SLOTS[level - 1]), known: [], prepared, cantrips: [] },
});

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so nothing a case rolled, spent or laid
// reaches the next: the heroes by the sheets given, and a fight of creatures
// by name, each with the dummy's numbers (a club at +4 for 1d6+2, AC 12) and
// what the case adds to its stat block, on an open floor with nobody beside
// anybody. The first hero holds the floor, the others follow in the order
// given, then the creatures. The creatures come back by their names. With
// no creatures there is no fight.
async function table(heroes, creatures = []) {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const kit = await combatKit(world);
  const sheets = heroes.map((entry) => world.addHero(entry));
  const foes = {};
  if (creatures.length) {
    // Each hero's initiative die is lower than the one before, and all are
    // above the creatures' 1.
    const heroFaces = Object.fromEntries(sheets.map((sheet, index) => [sheet.id, 19 - 4 * index]));
    await world.beginFight(creatures.map(({ name }) => ({ monster: "goblin", name })), { heroFaces });
    for (const enemy of world.enemies()) {
      const wanted = creatures.find((creature) => creature.name === enemy.displayName);
      assert.ok(wanted, `the fight opened with a creature named "${enemy.displayName}", which the case did not name`);
      const hp = wanted.hp ?? 400;
      foes[wanted.name] = kit.setEnemy(enemy.id, { ac: wanted.ac ?? 12, maxHp: hp, currentHp: hp, stats: { ...DUMMY, ...(wanted.stats ?? {}) } });
    }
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
// `keep`: the rolls already on record stay there, for a call that reads them
// back. `refused`: the call answers with a refusal that is the rule's own
// (Slow holding a cast back), and its roll is stored all the same.
async function rolled(world, faces, run, { keep = false, refused = false } = {}) {
  if (!keep) {
    forget(world);
  }
  const known = new Set(listRecentRolls(world.campaignId, 200).map((roll) => roll.id));
  world.clearDice();
  world.diceLog();
  world.dice(...faces);
  const out = await run();
  const unused = world.clearDice();
  const free = world.diceLog().filter((die) => !die.forced);
  if (out && typeof out === "object" && "ok" in out) {
    assert.equal(out.ok, !refused, refused ? "the call was not refused" : `refused: ${out.error}`);
  }
  assert.equal(unused, 0, `${unused} of the dice named were not rolled`);
  assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  return { out, made: listRecentRolls(world.campaignId, 200).filter((roll) => !known.has(roll.id)) };
}

// A player's spend and a player's reaction, as the GM's console makes them.
const spend = (world, sheet, resource, args = {}) => world.invoke("use_resource", { characterId: sheet.id, resource, ...args });
const react = (world, sheet, feature, args = {}) => world.invoke("use_reaction", { characterId: sheet.id, feature, ...args });
// A feature a builder's pick records: the sheet holds it by its name.
const pick = (world, sheet, ...names) => world.patch(sheet.id, { features: [...world.sheet(sheet.id).features, ...names.map((name) => ({ name, description: "" }))] });
// A creature's attack on a character, on the creature's own turn, with its
// dice named. What is on record stays there for the reaction that answers
// it.
const swings = (world, kit, enemy, target, faces) => {
  kit.enemyTurn(enemy.id);
  kit.freshRound();
  return rolled(world, faces, () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target.id }), { keep: true });
};
// Its club that hits: a 16 is 20 with its +4, then the club's d6, for 6.
const club = (world, kit, enemy, target) => swings(world, kit, enemy, target, [16, 4]);
// The turn in hand ends, with the dice the next one's start rolls.
const ends = (world, who, faces = []) => rolled(world, faces, () => world.invoke("end_turn", who.displayName ? { enemyId: who.id } : { characterId: who.id }), { keep: true });

// The rolls of a kind a call stored, and the one it stored under a sentence.
const customs = (made) => made.filter((roll) => roll.kind === "custom");
const oneOf = (made, detail, kind = "custom") => {
  const found = made.filter((roll) => roll.kind === kind && roll.detail === detail);
  assert.equal(found.length, 1, `${found.length} rolls of ${kind} say "${detail}": ${made.map((roll) => `${roll.kind} "${roll.detail}"`).join(", ")}`);
  return found[0];
};

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// ---- what these rolls say ----

const feature = (name) => ({ kind: "feature", name });
const spell = (name) => ({ kind: "spell", key: name.toLowerCase(), name });
const action = (name) => ({ kind: "action", name });
const ABILITY = { str: "Strength", dex: "Dexterity" };
const ability = (key) => ({ kind: "ability", key, name: ABILITY[key] });
// A die said plain, "Aria: Parry": what it names and whose it is, in the
// ninth version of the words, which had the sentence already.
const plain = (from, who) => ({ die: { say: "plain", from, who }, worded: DICE_WORDS_VERSION });
// A die of this part, in the fourteenth version: how it is said, what it
// names, and what else its sentence counts or names.
const own = (say, from, more = {}, rest = {}) => ({ die: { say, ...(from ? { from } : {}), ...more }, ...rest, worded: OWN_DICE_VERSION });

// Some of the sentences added with this part, written out as the
// dictionaries key them, each held to its French line: a card that fell back
// on English would hold nothing of it.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
assert.equal(says("fr", "{source}, the wild magic table", { source: "X" }), "X, la table de magie sauvage");
assert.equal(says("fr", "{source}: distance", { source: "X" }), "X : distance");
assert.equal(says("fr", "{source} ({at} or higher turns the attack)", { source: "X", at: 6 }), "X (6 ou plus détourne l’attaque)");
assert.equal(says("fr", "recharge", {}), "recharge");
assert.equal(says("es", "{source}: its effect", { source: "X" }), "X: su efecto");
assert.equal(says("de", "{source}, the arrow", { source: "X" }), "X, der Pfeil");

// What a card says a roll's kind is.
const LABEL = { custom: "Roll", ability_check: "Ability check" };
const PRINT = process.env.OWN_DIE_PRINT === "1";

// One roll held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `parts`: its fields,
// whole. `kind`: custom where none is given. `sheet`: the character it is
// recorded for, none for a creature's own die. `by`: whose roll the door
// wrote it as, where it wrote one. `seen`: who may see it, the table where
// none is given. `turn`: the turn of the call that made it, none for a die a
// turn's start or end rolls. `french`, `spanish`, `german`: its words on a
// card.
function holds(roll, { before, parts, kind = "custom", sheet = null, by = null, seen = "public", turn = null, french, spanish, german }) {
  assert.ok(roll, `no roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  if (PRINT) {
    console.log(`@@ ${what}\n   parts=${JSON.stringify(roll.parts)}\n   by=${JSON.stringify(roll.attacker)} sheet=${roll.characterId} seen=${roll.visibility} turns=${JSON.stringify(rollHomes(roll.id).turns)} dc=${roll.dc}\n   fr=${JSON.stringify(rollWords(fr, roll.parts))}\n   es=${JSON.stringify(rollWords(es, roll.parts))}\n   de=${JSON.stringify(rollWords(de, roll.parts))}\n   card=${JSON.stringify(rollCardLabel(fr, roll, undefined))}`);
    return;
  }
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.equal(roll.parts.worded, parts.worded, `${what}: the version of its words`);
  // Its parts are these and nothing more.
  assert.deepEqual(roll.parts, parts, `${what}: its parts, whole`);
  // No rule reads anything back of it, an ability named beside it included.
  assert.equal(rollAbility(roll), null, `${what}: a feature's own die has no ability a rule reads`);
  assert.equal(rollSkill(roll), null, `${what}: a feature's own die has no skill`);
  assert.equal(rollResists(roll), undefined, `${what}: a feature's own die resists nothing`);
  assert.deepEqual(roll.attacker, by, `${what}: whose roll it is`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, seen, `${what}: who may see it`);
  assert.equal(roll.dc, null, `${what}: it is rolled against no number`);
  assert.deepEqual(rollHomes(roll.id).turns, turn ? [turn] : [], `${what}: the turn it is on`);
  assert.equal(rollWords(fr, roll.parts), french, `${what}: a French table's words`);
  assert.equal(rollWords(es, roll.parts), spanish, `${what}: a Spanish table's words`);
  assert.equal(rollWords(de, roll.parts), german, `${what}: a German table's words`);
  // The card: whose roll it is in front where the door wrote one, the
  // roll's kind, and its words in brackets.
  assert.equal(rollCardLabel(fr, roll, undefined), `${by ? `${by.name} · ` : ""}${translate("fr", LABEL[kind])} (${behindFront(translate, "fr", french, roll, null)})`, `${what}: a French table's card`);
}

// A die said plain with its roller in front reads the same in Spanish and
// German as in English, and with a space before the colon in French. `said`:
// the feature's name in each language that has one.
const named = (who, name, said = {}) => ({ before: `${who}: ${name}`, french: `${who} : ${said.french ?? name}`, spanish: `${who}: ${said.spanish ?? name}`, german: `${who}: ${said.german ?? name}` });

// ---- a die taken off a blow ----

await test("Stone's Endurance (enemy_attack hits, use_reaction): the d12 is \"Aria: Stone's Endurance\", a die said plain with the feature what it names and the character in front by their id, in the ninth version of the words, on their sheet and for the table", async () => {
  const { world, kit, heroes: [borin, aria], foes: { Goblin: goblin } } = await table([fighter("Borin"), fighter("Aria")], [{ name: "Goblin" }]);
  pick(world, aria, "Stone's Endurance");
  kit.place(borin.id, 1, 1);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, aria);
  const { out, made } = await rolled(world, [5], () => react(world, aria, "Stone's Endurance"), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Aria", "Stone's Endurance"), parts: plain(feature("Stone's Endurance"), asSheet(aria)), sheet: aria, turn: out.turnId });
  assert.equal(made[0].expression, "1d12+0");
});

await test("Parry (enemy_attack hits a Battle Master, use_reaction): the superiority die and the Dexterity modifier are \"Aria: Parry\"", async () => {
  const { world, kit, heroes: [borin, aria], foes: { Goblin: goblin } } = await table([fighter("Borin"), hero("Aria", "fighter", "Battle Master", 5, { abilities: scores(14), equipment: GEAR })], [{ name: "Goblin" }]);
  pick(world, aria, "Maneuver: Parry");
  kit.place(borin.id, 1, 1);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, aria);
  const { out, made } = await rolled(world, [5], () => react(world, aria, "Parry"), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Aria", "Parry"), parts: plain(feature("Parry"), asSheet(aria)), sheet: aria, turn: out.turnId });
  assert.equal(made[0].expression, "1d8+2");
});

await test("Deflect Missiles (enemy_attack with a shortbow hits a monk, use_reaction): the d10 is \"Mae: Deflect Missiles\"", async () => {
  const { world, kit, heroes: [borin, mae], foes: { Goblin: goblin } } = await table([fighter("Borin"), hero("Mae", "monk", "", 5, { abilities: { dex: 16, wis: 14 } })], [{ name: "Goblin", stats: { attacks: [{ name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing" }] } }]);
  kit.place(borin.id, 1, 1);
  kit.place(mae.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  // The shortbow's d20 and its d6: 8 piercing.
  await swings(world, kit, goblin, mae, [15, 6]);
  // A 1 and the monk's 3 and 5 leave a point of the 8: nothing is caught.
  const { out, made } = await rolled(world, [1], () => react(world, mae, "Deflect Missiles"), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Mae", "Deflect Missiles", { french: "Parade de projectiles" }), parts: plain(feature("Deflect Missiles"), asSheet(mae)), sheet: mae, turn: out.turnId });
});

await test("Cutting Words (enemy_attack hits another character, use_reaction by a Lore bard): the Bardic Inspiration die is \"Lyra: Cutting Words\", the bard's roll on the bard's sheet", async () => {
  const { world, kit, heroes: [borin, lyra], foes: { Goblin: goblin } } = await table([fighter("Borin"), hero("Lyra", "bard", "College of Lore", 5, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  kit.place(borin.id, 5, 5);
  kit.place(lyra.id, 7, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, borin);
  const { out, made } = await rolled(world, [3], () => react(world, lyra, "Cutting Words", { targetCharacterId: borin.id }), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Lyra", "Cutting Words", { french: "Mots cinglants" }), parts: plain(feature("Cutting Words"), asSheet(lyra)), sheet: lyra, turn: out.turnId });
});

await test("Warding Maneuver (enemy_attack hits another character, use_reaction by a Cavalier beside them): the d8 is \"Cade: Warding Maneuver\"", async () => {
  const { world, kit, heroes: [borin, cade], foes: { Goblin: goblin } } = await table([fighter("Borin"), hero("Cade", "fighter", "Cavalier", 7, { abilities: scores(14), equipment: GEAR })], [{ name: "Goblin" }]);
  kit.place(borin.id, 5, 5);
  kit.place(cade.id, 4, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, borin);
  const { out, made } = await rolled(world, [8], () => react(world, cade, "Warding Maneuver", { targetCharacterId: borin.id }), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Cade", "Warding Maneuver"), parts: plain(feature("Warding Maneuver"), asSheet(cade)), sheet: cade, turn: out.turnId });
});

await test("Spirit Shield (a raging Ancestral Guardian, enemy_attack hits another character, use_reaction): a row of the authored reactions that takes dice off a blow, \"Bryn: Spirit Shield\", by the row's own name", async () => {
  const { world, kit, heroes: [bryn, borin], foes: { Goblin: goblin } } = await table([hero("Bryn", "barbarian", "Path of the Ancestral Guardian", 6, { abilities: scores(16), equipment: [{ name: "Greataxe", qty: 1, equipped: true }] }), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(borin.id, 5, 5);
  kit.place(bryn.id, 3, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [], () => spend(world, bryn, "Rage"));
  await club(world, kit, goblin, borin);
  const { out, made } = await rolled(world, [2, 3], () => react(world, bryn, "Spirit Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Bryn", "Spirit Shield"), parts: plain(feature("Spirit Shield"), asSheet(bryn)), sheet: bryn, turn: out.turnId });
  assert.equal(made[0].expression, "2d6");
});

await test("Bastion of Law's ward (use_resource lays it, enemy_attack hits, use_resource variant reduce): the dice spent are \"Aria: Bastion of Law (2d8)\", a die said \"dice_after\" with the dice it counts, in the thirteenth version of the words, which had its sentence already", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([caster("Aria", "sorcerer", "cha", 6, [], { subclass: "Clockwork Soul" })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [], () => spend(world, aria, "Bastion of Law", { amount: 2, targetCharacterId: aria.id }));
  await club(world, kit, goblin, aria);
  const { out, made } = await rolled(world, [5, 6], () => spend(world, aria, "Bastion of Law", { variant: "reduce", amount: 2 }), { keep: true });
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Aria: Bastion of Law (2d8)",
    parts: { die: { say: "dice_after", from: feature("Bastion of Law"), dice: "2d8", who: asSheet(aria) }, worded: HEALING_DICE_VERSION },
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Bastion of Law (2d8)",
    spanish: "Aria: Bastion of Law (2d8)",
    german: "Aria: Bastion of Law (2d8)",
  });
});

// ---- a die that says what happens ----

// A Wild Magic sorcerer below 14th level, where the table would be rolled
// twice, who has just cast a spell of 1st level.
async function surgingSorcerer() {
  const sorcerer = caster("Aria", "sorcerer", "cha", 13, [], { subclass: "Wild Magic" });
  sorcerer.spellcasting.known = ["Mage Armor"];
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([sorcerer], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  await rolled(world, [], () => world.invoke("use_spell_slot", { characterId: aria.id, spell: "Mage Armor", level: 1 }));
  return { world, aria };
}

await test("a sorcerer's Wild Magic Surge (use_spell_slot, then use_resource): the d20 is \"Aria: Wild Magic Surge (on a 1 the magic surges)\" and the table's d10 \"Aria: Wild Magic Surge, the wild magic table\", two sentences of this part with the feature what they name and the sorcerer in front; an entry's own dice are \"Aria: Wild Magic Surge, Loose Change\", the entry beside the die as the roll's `used`, a name as written", async () => {
  const { world, aria } = await surgingSorcerer();
  // The d20 (a 1 surges), the table's d10 (a 2 is Loose Change), its d4.
  const { out, made } = await rolled(world, [1, 2, 3], () => spend(world, aria, "Wild Magic Surge"));
  assert.deepEqual(made.map((roll) => roll.kind), ["custom", "custom", "custom"]);
  const surge = feature("Wild Magic Surge");
  holds(made[0], {
    before: "Aria: Wild Magic Surge (on a 1 the magic surges)",
    parts: own("surges_on_1", surge, { who: asSheet(aria) }),
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Wild Magic Surge (sur un 1, la magie déferle)",
    spanish: "Aria: Wild Magic Surge (con un 1, la magia se desata)",
    german: "Aria: Wild Magic Surge (bei einer 1 bricht die Magie aus)",
  });
  holds(made[1], {
    before: "Aria: Wild Magic Surge, the wild magic table",
    parts: own("wild_table", surge, { who: asSheet(aria) }),
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Wild Magic Surge, la table de magie sauvage",
    spanish: "Aria: Wild Magic Surge, la tabla de magia salvaje",
    german: "Aria: Wild Magic Surge, die Tabelle der wilden Magie",
  });
  holds(made[2], {
    before: "Aria: Wild Magic Surge, Loose Change",
    parts: own("part", surge, { who: asSheet(aria) }, { used: feature("Loose Change") }),
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Wild Magic Surge, Loose Change",
    spanish: "Aria: Wild Magic Surge, Loose Change",
    german: "Aria: Wild Magic Surge, Loose Change",
  });
  assert.equal(made[2].expression, "1d4");
});

// A barbarian of the Path of Wild Magic beside a creature.
async function surgingBarbarian(level = 3) {
  const { world, kit, heroes: [bryn], foes: { Goblin: goblin } } = await table([hero("Bryn", "barbarian", "Path of Wild Magic", level, { abilities: scores(16), equipment: [{ name: "Greataxe", qty: 1, equipped: true }] })], [{ name: "Goblin" }]);
  kit.place(bryn.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  return { world, bryn };
}
const WILD_SURGE = feature("Wild Surge");

await test("a barbarian's Wild Surge, shadowy tendrils (use_resource Rage, the surge's d8 a 1): the d8 is \"Bryn: Wild Surge\", a die said plain; the tendrils' d12 and the temporary hit points' d12 are two sentences of this part, read in the reader's language; all three are the barbarian's rolls, as the door wrote them", async () => {
  const { world, bryn } = await surgingBarbarian();
  // The surge's d8, the tendrils' d12, the goblin's d20, then the temporary
  // hit points' d12.
  const { out, made } = await rolled(world, [1, 5, 2, 7], () => spend(world, bryn, "Rage"));
  const [die, tendrils, temporary] = customs(made);
  assert.equal(customs(made).length, 3);
  holds(die, { ...named("Bryn", "Wild Surge", { french: "Déferlement sauvage", spanish: "Oleada salvaje", german: "Wilde Woge" }), parts: plain(WILD_SURGE, asSheet(bryn)), sheet: bryn, by: asSheet(bryn), turn: out.turnId });
  holds(tendrils, {
    before: "Bryn: Wild Surge, shadowy tendrils",
    parts: own("shadowy_tendrils", WILD_SURGE, { who: asSheet(bryn) }),
    sheet: bryn,
    by: asSheet(bryn),
    turn: out.turnId,
    french: "Bryn : Déferlement sauvage, vrilles d’ombre",
    spanish: "Bryn: Oleada salvaje, zarcillos de sombra",
    german: "Bryn: Wilde Woge, Schattenranken",
  });
  holds(temporary, {
    before: "Bryn: Wild Surge, temporary hit points",
    parts: own("surge_temporary_hp", WILD_SURGE, { who: asSheet(bryn) }),
    sheet: bryn,
    by: asSheet(bryn),
    turn: out.turnId,
    french: "Bryn : Déferlement sauvage, points de vie temporaires",
    spanish: "Bryn: Oleada salvaje, puntos de golpe temporales",
    german: "Bryn: Wilde Woge, temporäre Trefferpunkte",
  });
});

await test("a barbarian's Wild Surge, the spirit that bursts and the bolt of light (use_resource Rage, the surge's d8 a 3, and an 8): \"Bryn: Wild Surge, the spirit's burst\" and \"Bryn: Wild Surge, bolt of light\"", async () => {
  const spirit = await surgingBarbarian();
  // The surge's d8, the burst's d6, then the goblin's d20.
  const burst = await rolled(spirit.world, [3, 4, 2], () => spend(spirit.world, spirit.bryn, "Rage"));
  holds(customs(burst.made)[1], {
    before: "Bryn: Wild Surge, the spirit's burst",
    parts: own("spirits_burst", WILD_SURGE, { who: asSheet(spirit.bryn) }),
    sheet: spirit.bryn,
    by: asSheet(spirit.bryn),
    turn: burst.out.turnId,
    french: "Bryn : Déferlement sauvage, l’explosion de l’esprit",
    spanish: "Bryn: Oleada salvaje, el estallido del espíritu",
    german: "Bryn: Wilde Woge, die Explosion des Geistes",
  });
  const light = await surgingBarbarian();
  // The surge's d8, the bolt's d6, then the goblin's d20.
  const bolt = await rolled(light.world, [8, 3, 2], () => spend(light.world, light.bryn, "Rage"));
  holds(customs(bolt.made)[1], {
    before: "Bryn: Wild Surge, bolt of light",
    parts: own("bolt_of_light", WILD_SURGE, { who: asSheet(light.bryn) }),
    sheet: light.bryn,
    by: asSheet(light.bryn),
    turn: bolt.out.turnId,
    french: "Bryn : Déferlement sauvage, trait de lumière",
    spanish: "Bryn: Oleada salvaje, rayo de luz",
    german: "Bryn: Wilde Woge, Lichtstrahl",
  });
});

await test("Controlled Surge (use_resource Rage at 14th level): the second d8 is \"Bryn: Wild Surge (Controlled Surge)\", the same die said plain with the feature that adds it after it in brackets, a name as written", async () => {
  const { world, bryn } = await surgingBarbarian(14);
  // The two d8s, which are left for the barbarian to choose between.
  const { out, made } = await rolled(world, [3, 5], () => spend(world, bryn, "Rage"));
  assert.equal(made.length, 2);
  holds(customs(made)[1], {
    before: "Bryn: Wild Surge (Controlled Surge)",
    parts: { ...plain(WILD_SURGE, asSheet(bryn)), notes: [{ typed: "Controlled Surge" }] },
    sheet: bryn,
    by: asSheet(bryn),
    turn: out.turnId,
    french: "Bryn : Déferlement sauvage (Controlled Surge)",
    spanish: "Bryn: Oleada salvaje (Controlled Surge)",
    german: "Bryn: Wilde Woge (Controlled Surge)",
  });
});

await test("Tales from Beyond (use_resource by a bard of the College of Spirits): the Bardic Inspiration die rolled on the table is \"Lyra: Tales from Beyond\"", async () => {
  const { world, heroes: [lyra] } = await table([hero("Lyra", "bard", "College of Spirits", 6, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  const { out, made } = await rolled(world, [3], () => spend(world, lyra, "Tales from Beyond"));
  assert.equal(made.length, 1);
  holds(made[0], { ...named("Lyra", "Tales from Beyond"), parts: plain(feature("Tales from Beyond"), asSheet(lyra)), sheet: lyra, turn: out.turnId });
});

await test("Experimental Elixir (use_resource by an Alchemist): the d6 that picks the elixir is \"Experimental Elixir: its effect\", the spend what it names and nobody in front", async () => {
  const { world, heroes: [ada] } = await table([hero("Ada", "artificer", "Alchemist", 5, { abilities: { int: 16 } })], [{ name: "Goblin" }]);
  const { out, made } = await rolled(world, [3], () => spend(world, ada, "Experimental Elixir"));
  holds(customs(made)[0], {
    before: "Experimental Elixir: its effect",
    parts: own("its_effect", feature("Experimental Elixir")),
    sheet: ada,
    turn: out.turnId,
    french: "Experimental Elixir : son effet",
    spanish: "Experimental Elixir: su efecto",
    german: "Experimental Elixir: Wirkung",
  });
});

await test("Divine Intervention (use_resource by a cleric of 10th level): the d100 is \"Cora: Divine Intervention (at or under 10)\", an ability check as before, with the number to roll under what the sentence counts", async () => {
  const { world, heroes: [cora] } = await table([hero("Cora", "cleric", "Life Domain", 10, { abilities: { wis: 16 } })]);
  const { out, made } = await rolled(world, [10], () => spend(world, cora, "Divine Intervention"));
  assert.equal(made.length, 1);
  holds(made[0], {
    kind: "ability_check",
    before: "Cora: Divine Intervention (at or under 10)",
    parts: own("at_or_under", feature("Divine Intervention"), { at: 10, who: asSheet(cora) }),
    sheet: cora,
    turn: out.turnId,
    french: "Cora : Intervention divine (10 ou moins)",
    spanish: "Cora: Divine Intervention (10 o menos)",
    german: "Cora: Divine Intervention (10 oder weniger)",
  });
});

// ---- a die that counts ----

await test("Psychic Teleportation (use_resource by a Soulknife): the Psionic Energy die is \"Psychic Teleportation: distance\"", async () => {
  const { world, heroes: [nyx] } = await table([hero("Nyx", "rogue", "Soulknife", 9, { abilities: scores(14) })], [{ name: "Goblin" }]);
  const { out, made } = await rolled(world, [5], () => spend(world, nyx, "Psychic Teleportation"));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Psychic Teleportation: distance",
    parts: own("distance", feature("Psychic Teleportation")),
    sheet: nyx,
    turn: out.turnId,
    french: "Psychic Teleportation : distance",
    spanish: "Psychic Teleportation: distancia",
    german: "Psychic Teleportation: Entfernung",
  });
});

await test("Necrotic Husk (enemy_attack drops a warlock of The Undead, use_reaction): the d4 of long rests before it comes back is \"Aria: Necrotic Husk recharge (long rests)\"", async () => {
  const { world, kit, heroes: [borin, aria], foes: { Goblin: goblin } } = await table([fighter("Borin"), hero("Aria", "warlock", "The Undead", 20, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  kit.place(borin.id, 1, 1);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  world.patch(aria.id, { currentHp: 5 });
  await club(world, kit, goblin, aria);
  // The d4 of long rests, then the husk's 2d10.
  const { out, made } = await rolled(world, [2, 5, 5], () => react(world, aria, "Necrotic Husk"), { keep: true });
  holds(customs(made)[0], {
    before: "Aria: Necrotic Husk recharge (long rests)",
    parts: own("recharge_rests", feature("Necrotic Husk"), { who: asSheet(aria) }),
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Necrotic Husk, recharge (repos longs)",
    spanish: "Aria: Necrotic Husk, recarga (descansos largos)",
    german: "Aria: Necrotic Husk, Aufladung (lange Rasten)",
  });
});

await test("a Piercing Arrow (use_resource Arcane Shot, variant piercing): the arrow's damage rolled once for all it passes through is \"Aria: Piercing Arrow, the arrow\", and the shot's own dice \"Aria: Piercing Arrow\", the archer's rolls as the door wrote them", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "fighter", "Arcane Archer", 7, { abilities: scores(16), equipment: [{ name: "Longbow", qty: 1, equipped: true }, { name: "Arrows", qty: 20 }] })], [{ name: "Goblin" }]);
  world.patch(aria.id, { features: [...world.sheet(aria.id).features, { name: "Arcane Shot: Piercing Arrow", source: "class" }] });
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 8, 5);
  // The longbow's d8, the shot's d6, then the goblin's d20.
  const { out, made } = await rolled(world, [4, 3, 1], () => spend(world, aria, "Arcane Shot", { variant: "piercing", targetEnemyId: goblin.id }));
  const [arrow, more] = customs(made);
  holds(arrow, {
    before: "Aria: Piercing Arrow, the arrow",
    parts: own("the_arrow", feature("Piercing Arrow"), { who: asSheet(aria) }),
    sheet: aria,
    by: asSheet(aria),
    turn: out.turnId,
    french: "Aria : Piercing Arrow, la flèche",
    spanish: "Aria: Piercing Arrow, la flecha",
    german: "Aria: Piercing Arrow, der Pfeil",
  });
  holds(more, { ...named("Aria", "Piercing Arrow"), parts: plain(feature("Piercing Arrow"), asSheet(aria)), sheet: aria, by: asSheet(aria), turn: out.turnId });
});

// ---- a spell's own die ----

await test("Mirror Image (cast_buff, then enemy_attack): the d20 is \"Mirror Image (6 or higher turns the attack)\", the spell what it names by its key, so a French table reads its French name, with the number to reach; on the caster's sheet and on no turn", async () => {
  const { world, kit, heroes: [merle], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 5, ["Mirror Image"])], [{ name: "Goblin" }]);
  kit.place(merle.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [], () => world.invoke("cast_buff", { characterId: merle.id, spell: "Mirror Image", level: 2 }));
  // The club's d20, the d20 of the images (a 2 turns nothing), the club's d6.
  const { out, made } = await swings(world, kit, goblin, merle, [16, 2, 4]);
  holds(customs(made)[0], {
    before: "Mirror Image (6 or higher turns the attack)",
    parts: own("turns_attack", spell("Mirror Image"), { at: 6 }),
    sheet: merle,
    turn: out.turnId,
    french: "Image miroir (6 ou plus détourne l’attaque)",
    spanish: "Mirror Image (6 o más desvía el ataque)",
    german: "Mirror Image (6 oder mehr lenkt den Angriff ab)",
  });
});

await test("Blink (cast_buff, then end_turn): the d20 as the caster's turn ends is \"Blink (11 or higher: to the Ethereal Plane)\"", async () => {
  const { world, heroes: [merle] } = await table([caster("Merle", "wizard", "int", 5, ["Blink"]), fighter("Borin")], [{ name: "Goblin" }]);
  await rolled(world, [], () => world.invoke("cast_buff", { characterId: merle.id, spell: "Blink", level: 3 }));
  const { out, made } = await ends(world, merle, [15]);
  holds(customs(made)[0], {
    before: "Blink (11 or higher: to the Ethereal Plane)",
    parts: own("to_ethereal", spell("Blink")),
    sheet: merle,
    turn: out.turnId,
    french: "Clignotement (11 ou plus : vers le Plan Éthéré)",
    spanish: "Blink (11 o más: al Plano Etéreo)",
    german: "Blink (11 oder mehr: auf die Ätherebene)",
  });
});

await test("Sleep (aoe_damage): the pool is \"Sleep: hit points it can affect\", on the caster's sheet", async () => {
  const { world, kit, heroes: [merle], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 5, ["Sleep"])], [{ name: "Goblin", hp: 10 }]);
  kit.place(merle.id, 2, 2);
  kit.place(goblin.id, 4, 2);
  const { out, made } = await rolled(world, [4, 4, 4, 4, 4], () => world.invoke("aoe_damage", { casterCharacterId: merle.id, spell: "Sleep", level: 1, enemyIds: [goblin.id] }));
  const pool = customs(made)[0];
  holds(pool, {
    before: "Sleep: hit points it can affect",
    parts: own("can_affect", spell("Sleep")),
    sheet: merle,
    turn: out.turnId,
    french: "Sommeil : points de vie affectés",
    spanish: "Sleep: puntos de golpe afectados",
    german: "Schlaf: betroffene Trefferpunkte",
  });
  assert.equal(pool.expression, "5d8");
});

await test("Prismatic Spray (aoe_damage on a creature and a character): the d8 that picks a ray is \"Prismatic Spray: the ray that strikes Goblin\", whom it strikes the roll's target by its id, a creature and a character alike", async () => {
  const { world, kit, heroes: [merle, aria], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 13, ["Prismatic Spray"]), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(merle.id, 2, 2);
  kit.place(goblin.id, 4, 2);
  kit.place(aria.id, 4, 3);
  // For each, the d20 of its save and the d8 of its ray: the violet, which
  // deals nothing now.
  const { out, made } = await rolled(world, [1, 7, 1, 7], () => world.invoke("aoe_damage", { casterCharacterId: merle.id, spell: "Prismatic Spray", level: 7, enemyIds: [goblin.id], characterIds: [aria.id] }));
  const spray = spell("Prismatic Spray");
  holds(oneOf(made, "Prismatic Spray: the ray that strikes Goblin"), {
    before: "Prismatic Spray: the ray that strikes Goblin",
    parts: own("ray_strikes", spray, {}, { targets: [asEnemy(goblin)] }),
    sheet: merle,
    turn: out.turnId,
    french: "Embruns prismatiques : rayon qui frappe Goblin",
    spanish: "Prismatic Spray: rayo que alcanza a Goblin",
    german: "Prismatic Spray: Strahl, der Goblin trifft",
  });
  holds(oneOf(made, "Prismatic Spray: the ray that strikes Aria"), {
    before: "Prismatic Spray: the ray that strikes Aria",
    parts: own("ray_strikes", spray, {}, { targets: [asSheet(aria)] }),
    sheet: aria,
    turn: out.turnId,
    french: "Embruns prismatiques : rayon qui frappe Aria",
    spanish: "Prismatic Spray: rayo que alcanza a Aria",
    german: "Prismatic Spray: Strahl, der Aria trifft",
  });
});

await test("Slow on a caster (use_spell_slot by a slowed wizard): the d20 is \"Slow: Merle casts Mage Armor (11 or higher and it waits for their next turn)\", Slow what it names, the caster by their id and the spell cast beside the die as the roll's `used`, both spells by their keys", async () => {
  const { world, heroes: [merle] } = await table([caster("Merle", "wizard", "int", 5, ["Mage Armor"])], [{ name: "Goblin" }]);
  world.patch(merle.id, { conditions: ["slowed"], conditionMeta: { slowed: { rounds: 10 } } });
  // A 15 holds the spell back: the call says so, and its roll is stored.
  const { made } = await rolled(world, [15], () => world.invoke("use_spell_slot", { characterId: merle.id, spell: "Mage Armor", level: 1 }), { refused: true });
  assert.equal(made.length, 1);
  // A refusal names no turn: the roll is on the one turn of the call.
  const turns = rollHomes(made[0].id).turns;
  assert.equal(turns.length, 1);
  holds(made[0], {
    before: "Slow: Merle casts Mage Armor (11 or higher and it waits for their next turn)",
    parts: own("slow_cast", spell("Slow"), { of: asSheet(merle) }, { used: spell("Mage Armor") }),
    sheet: merle,
    turn: turns[0],
    french: "Lenteur : Merle lance Armure du mage (11 ou plus : le sort attend son prochain tour)",
    spanish: "Slow: Merle lanza Mage Armor (11 o más: el conjuro espera a su próximo turno)",
    german: "Slow: Merle wirkt Magierrüstung (11 oder mehr: der Zauber wartet bis zum nächsten Zug)",
  });
});

await test("Confusion on a creature (aoe_damage, then the turns up to its own): the d10 is \"Goblin: Confusion\", a die said plain with the spell and the creature in front by its id, and the die that picks whom it strikes \"Goblin: Confusion picks who it attacks\"; both are the GM's own, on no sheet", async () => {
  const { world, kit, heroes: [merle, borin, cade], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 9, ["Confusion"]), fighter("Borin"), fighter("Cade")], [{ name: "Goblin" }]);
  kit.place(merle.id, 1, 1);
  kit.place(borin.id, 5, 5);
  kit.place(cade.id, 6, 6);
  kit.place(goblin.id, 5, 6);
  // The goblin's d20 fails the save.
  await rolled(world, [1], () => world.invoke("aoe_damage", { casterCharacterId: merle.id, spell: "Confusion", enemyIds: [goblin.id], saveAbility: "wis", dc: 15, level: 4 }));
  await ends(world, merle);
  await ends(world, borin);
  // As its turn starts: the d10 (an 8 strikes a creature in reach), then
  // the d2 that picks one of the two beside it.
  const { out, made } = await ends(world, cade, [8, 1]);
  const confusion = spell("Confusion");
  holds(oneOf(made, "Goblin: Confusion"), {
    ...named("Goblin", "Confusion"),
    parts: plain(confusion, asEnemy(goblin)),
    seen: "dm",
    turn: out.turnId,
  });
  holds(oneOf(made, "Goblin: Confusion picks who it attacks"), {
    before: "Goblin: Confusion picks who it attacks",
    parts: own("picks_target", confusion, { who: asEnemy(goblin) }),
    seen: "dm",
    turn: out.turnId,
    french: "Goblin : Confusion choisit sa cible",
    spanish: "Goblin: Confusion elige a su objetivo",
    german: "Goblin: Confusion wählt das Ziel",
  });
});

await test("Confusion on a character (end_turn into a confused character's turn): the d10 is \"Cade: Confusion\", on their sheet and for the table", async () => {
  const { world, heroes: [borin, cade] } = await table([fighter("Borin"), fighter("Cade")], [{ name: "Goblin" }]);
  world.patch(cade.id, { conditions: ["confused"], conditionMeta: { confused: { rounds: 10 } } });
  // A 2: no action this turn.
  const { out, made } = await ends(world, borin, [2]);
  holds(oneOf(made, "Cade: Confusion"), { ...named("Cade", "Confusion"), parts: plain(spell("Confusion"), asSheet(cade)), sheet: cade, turn: out.turnId });
});

// ---- a creature's own die ----

await test("a creature's attack that drains a score (enemy_attack by a creature whose attack drains Strength): the d4 is \"Shadow's Strength Drain: STR drained from Borin\", the attack what it names, the creature its owner and the character the roll's target by their ids, and the score beside the die as the roll's `used`, which no rule reads back; the GM's own roll", async () => {
  const drain = { name: "Strength Drain", toHit: 4, damage: "2d6+2", type: "necrotic", onHit: { scoreDrain: { ability: "str", dice: "1d4", diesAtZero: true, until: "short" } } };
  const { world, kit, heroes: [borin], foes: { Shadow: shadow } } = await table([fighter("Borin")], [{ name: "Shadow", stats: { attacks: [drain] } }]);
  kit.place(borin.id, 5, 5);
  kit.place(shadow.id, 5, 6);
  // The attack's d20, its 2d6, then the d4 drained.
  const { out, made } = await swings(world, kit, shadow, borin, [16, 3, 3, 2]);
  holds(customs(made)[0], {
    before: "Shadow's Strength Drain: STR drained from Borin",
    parts: own("drained_from", action("Strength Drain"), { of: asEnemy(shadow) }, { targets: [asSheet(borin)], used: ability("str") }),
    seen: "dm",
    turn: out.turnId,
    french: "Ponction de force de Shadow : FOR drainée à Borin",
    spanish: "Strength Drain de Shadow: FUE drenada a Borin",
    german: "Strength Drain von Shadow: ST von Borin entzogen",
  });
});

await test("a spent ability's recharge (aoe_damage with a creature's breath, then the turns round to its next): the d6 is \"Drake: recharge\", a die that names nothing with the creature in front by its id; the GM's own roll", async () => {
  const breath = "Fire Breath (Recharge 5-6). The drake exhales fire in a 15-foot cone. Each creature in that area must make a DC 12 Dexterity saving throw, taking 7 (2d6) fire damage on a failed save, or half as much damage on a successful one.";
  const { world, kit, heroes: [borin], foes: { Drake: drake } } = await table([fighter("Borin")], [{ name: "Drake", stats: { traits: [breath] } }]);
  kit.place(borin.id, 5, 5);
  kit.place(drake.id, 5, 6);
  kit.enemyTurn(drake.id);
  kit.freshRound();
  // The breath's 2d6, then the character's d20.
  await rolled(world, [3, 3, 10], () => world.invoke("aoe_damage", { characterIds: [borin.id], casterEnemyId: drake.id, enemyAbility: "Fire Breath", damage: "2d6", saveAbility: "dex", dc: 12 }));
  kit.giveTurn(borin.id);
  // As the drake's turn starts: a 4 does not bring the breath back.
  const { out, made } = await ends(world, borin, [4]);
  holds(oneOf(made, "Drake: recharge"), {
    before: "Drake: recharge",
    parts: own("recharge", null, { who: asEnemy(drake) }),
    seen: "dm",
    turn: out.turnId,
    french: "Drake : recharge",
    spanish: "Drake: recarga",
    german: "Drake: Aufladung",
  });
});

// ---- a knight's echo in an area ----

await test("the save of a knight's echo (use_resource Manifest Echo, then aoe_damage lays Fireball over it): \"Aria's echo: DEX save against Fireball\", the spell what it names by its key, the knight its owner by their id, and the ability beside the die as the roll's `used`, which no rule reads back as a saving throw's; on the knight's sheet", async () => {
  const { world, kit, heroes: [aria, merle], foes: { Goblin: goblin } } = await table([hero("Aria", "fighter", "Echo Knight", 5, { abilities: { str: 16 }, equipment: GEAR }), caster("Merle", "wizard", "int", 5, ["Fireball"])], [{ name: "Goblin" }]);
  kit.place(aria.id, 1, 1);
  kit.place(merle.id, 1, 12);
  kit.place(goblin.id, 3, 1);
  await rolled(world, [], () => spend(world, aria, "Manifest Echo"));
  kit.giveTurn(merle.id);
  kit.freshRound();
  // Fireball's 8d6, then a d20 each for the goblin, the knight and the echo.
  const { out, made } = await rolled(world, [3, 3, 3, 3, 3, 3, 3, 3, 10, 10, 10], () => world.invoke("aoe_damage", { casterCharacterId: merle.id, spell: "Fireball", level: 3, atX: 2, atY: 1 }));
  const save = customs(made)[0];
  holds(save, {
    before: "Aria's echo: DEX save against Fireball",
    parts: own("echo_save", spell("Fireball"), { of: asSheet(aria) }, { used: ability("dex") }),
    sheet: aria,
    turn: out.turnId,
    french: "Écho de Aria : sauvegarde de DEX contre Boule de feu",
    spanish: "Eco de Aria: salvación de DES contra Fireball",
    german: "Echo von Aria: GE-Rettungswurf (Fireball)",
  });
  assert.equal(save.expression, "1d20+0");
});

// ---- a creature the GM keeps off the board ----

await test("a creature the GM keeps off the board (aoe_damage with Prismatic Spray on a creature whose token is hidden): the seat that does not see the whole map is sent the ray as striking \"someone unseen\", with neither the creature's name nor its id, and the seat that sees the whole map is kept from nothing", async () => {
  const { world, kit, heroes: [merle], foes: { Bandit: bandit } } = await table([caster("Merle", "wizard", "int", 13, ["Prismatic Spray"])], [{ name: "Bandit" }]);
  kit.place(merle.id, 2, 2);
  kit.place(bandit.id, 4, 2);
  setTokenHidden(kit.token(bandit.id).id, true);
  const { made } = await rolled(world, [1, 7], () => world.invoke("aoe_damage", { casterCharacterId: merle.id, spell: "Prismatic Spray", level: 7, enemyIds: [bandit.id] }));
  const ray = oneOf(made, "Prismatic Spray: the ray that strikes Bandit");
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const visible = listRollsVisibleTo(world.campaignId, caps, [merle.id], 40);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit/.test(JSON.stringify(value));
  assert.equal(leaks(visible.filter((roll) => roll.id === ray.id)), true, "the roll on record does not name the creature");
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  const sent = hiddenFromSeat(world.campaignId, caps.fullMap, visible).find((roll) => roll.id === ray.id);
  assert.ok(sent, "the seat is not sent the ray's roll");
  assert.equal(leaks(sent), false, "the ray sent to the seat names the hidden creature");
  assert.equal(sent.detail, "Prismatic Spray: the ray that strikes someone unseen");
  assert.deepEqual(sent.parts, own("ray_strikes", spell("Prismatic Spray"), {}, { targets: [{ kind: "unseen" }] }));
  assert.equal(rollWords(fr, sent.parts), "Embruns prismatiques : rayon qui frappe quelqu’un hors de vue");
});

await finish();
