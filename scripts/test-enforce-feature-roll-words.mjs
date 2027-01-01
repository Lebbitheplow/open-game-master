// The fifth family: a feature's saves and checks, each through its own door
// (issue #1064, step 2).
//
// A save or a check a feature rolls writes no sentence any more: the save a
// creature makes against a class feature, a feat, a species' gift, a
// maneuver, an aura or a wild surge, the save a feature has its own
// character roll or roll again, and the check a feature rolls under its own
// name or rolls again. The site says what the roll is in fields
// (src/lib/roll-parts.ts saveSaid, checkSaid, featureUsed, effectUsed,
// skillUsed), the door stores the English sentence built from them, and a
// card is worded from the fields in the reader's language
// (src/lib/roll-words.ts). Each case runs a real call and holds every roll
// of the family it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words: how the roll is said, what it is against,
//     whose that is and who rolls it; the ability or the skill a rule reads
//     back (rollAbility, rollSkill), and what a save resists where its door
//     keeps that (rollResists: a character's save does, a creature's never
//     did); and the version of the words they make, the third where a
//     creature's save is said as a cast's is ("WIS save against Turn the
//     Faithless", the feature where the spell was), the seventh where it is
//     said in a way added with this family (a sentence of its own, the note
//     "banished on a failure", one of the engine's four names for a part of
//     a feature);
//   - who it is recorded for is who it was before: a character's roll on
//     their sheet and for the table, a creature's save on no sheet and for
//     the GM's eyes, a creature's side of a contest and a maneuver's save on
//     no sheet and for the table; against the number it was rolled against,
//     and on the turn of the call that made it;
//   - a French table's card reads in French, and here and there a Spanish
//     one in Spanish. A feature of the engine's own reads by its name in
//     the reader's language where it has one (roll-note-lines.ts), and as
//     written where it has none.
//
// The sites, each by the real call that reaches it (a GM's tool through the
// console's door, or a turn passing; none is called by its own function):
//   - a creature's save against a feature, "{Creature}: {ABILITY} save
//     against {feature}": the Telekinetic feat's shove (ar-wbf-feat-doors.ts),
//     a warlock's ward (ar-wbf-warlock-ward.ts), Alter Memories
//     (ar-ws-alter-memories.ts), a sorcerer's Wild Magic Surge on a creature
//     and on a friend (ar-ws-wild-surge.ts), the four arms of an authored
//     reaction (authored-reactions.ts), Read Thoughts
//     (authored-spend-divine-clr.ts), an authored spend's one save, its
//     burst and its area (authored-spend-effects.ts), Gathered Swarm
//     (authored-spend-more.ts), a Channel Divinity that frightens
//     (channel-fear.ts), Control Undead (command-undead.ts), a counter's
//     save (counter-saves.ts), Death Strike (death-strike.ts), Draconic
//     Presence (draconic-spends.ts), a turning of other creatures than
//     undead (feature-spends.ts), The Flame That Judges
//     (genre-a-dark-fantasy-spends.ts), Message Sent (genre-b-kills.ts), a
//     medium's and a muckraker's plays (genre-b-mystery-spends.ts), the
//     pack's two (genre-b-post-apocalyptic-pack.ts), Explosive Fury and
//     Aspect of the Wyrm (mt-mr-dragon.ts), Rend Mind (mt-mr-spends.ts),
//     Necrotic Shroud (mt-species-spends.ts) and Quivering Palm
//     (srd-feature-spends.ts);
//   - a creature's other saves: a maneuver's, "vs" it (attack-blow.ts), an
//     aura's (aura-menace.ts), the mote's burst (authored-mote.ts), Mortal
//     Bulwark's with what a failure does (mortal-bulwark.ts), an arcane
//     shot's, which names no ability (mt-fb-arcane-shot.ts), the three a
//     barbarian's wild surge throws (mt-fb-wild-surge.ts), and those that
//     say whose feature it is: Magic-User's Nemesis
//     (magic-users-nemesis.ts), Nature's Sanctuary (srd-defenses.ts) and
//     Spell Thief, by the ability's whole name (spell-thief.ts);
//   - a character's saves through rollFeatureSave (contest-roll.ts):
//     Relentless Rage and Strength of the Grave (pc-damage.ts), Indomitable's
//     reroll and Bulwark's (feature-spends.ts), an authored feature's reroll
//     (authored-spend-more.ts), The Final Chapter's and Peer Review's
//     (genre-gh-horror-plays.ts);
//   - a feature's checks: both sides of a contest of skills
//     (authored-spend-effects.ts), a check rolled again
//     (genre-a-cyberpunk-spends.ts, genre-cc-a-checks.ts), Grapnel Ace
//     (genre-gb-aeronaut.ts) and the Rite of Severance
//     (genre-gh-horror-plays.ts);
//   - the readers of stored rolls: a feature that rolls a failed save again
//     finds the save failed last, and its own reroll after it, by the
//     ability in its fields; a feature that rolls a failed check again finds
//     the check by its skill, or by its ability; legendary_resist answers
//     with the sentence of the feature's save a legendary creature failed;
//     and Lucky Footwork still reads "DEX" in the sentence of a feature's
//     save that waits on its card;
//   - a creature the GM keeps off the board: the lead of a table the AI
//     runs, who reads the GM's dice, is sent its save as "someone unseen's",
//     and a seen creature whose name holds the hidden one's keeps its own.
//
// Every stat block here is written out and set by hand, and every class,
// feat, feature and spell is one the bundled rules know, so the suite reads
// the same with and without a content pack.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { settleQueue } from "./lib/enforce-narrator.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-feature-roll-words");

const { CUSTOM_CLASS_FEATURES } = await import("../src/lib/classes/index.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { saveEncounter } = await import("../src/lib/db/encounters.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { optionsForPending } = await import("../src/lib/dm/after-roll.ts");
const { skipCurrentTurn } = await import("../src/lib/dm/encounter-tools.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { ACTION_WORDS_VERSION, ASKED_WORDS_VERSION, CAST_WORDS_VERSION, CHECK_WORDS_VERSION, FEATURE_WORDS_VERSION, makesWords, rollSentence, SAVE_WORDS_VERSION, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat, tablePayloadFor } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

// The seven versions of the words, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION, ASKED_WORDS_VERSION, FEATURE_WORDS_VERSION], [1, 2, 3, 4, 5, 6, 7]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
// A hero of a class and a subclass at a level: the sheet's features come
// from those, so nothing is granted by hand unless the case says so.
const hero = (name, cls, subclass, level, more = {}) => ({ name, class: cls, subclass, level, maxHp: 300, proficiencies: TRAINED, ...more });
// The same with a longsword in hand.
const armed = (name, cls, subclass, level, more = {}) => hero(name, cls, subclass, level, { equipment: GEAR, ...more });
// Every score the same: a save DC is then 8 + proficiency + that score's
// modifier, whatever ability the feature reads.
const scores = (score) => ({ str: score, dex: score, con: score, int: score, wis: score, cha: score });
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
// A sheet of a genre class at a level, with its one subclass once the level
// has it: a genre class is held by any sheet whose class is its id, on a
// table of any theme.
function genre(name, classId, level, more = {}) {
  const features = CUSTOM_CLASS_FEATURES[classId];
  return { name, class: classId, subclass: level >= features.subclassLevel ? features.subclasses[0].name : "", level, maxHp: 300, abilities: scores(14), proficiencies: TRAINED, equipment: GEAR, ...more };
}

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so nothing a case rolled, spent or laid
// reaches the next: the heroes by the sheets given, and a fight of creatures
// by name, each with the dummy's numbers (saves STR +1, CON +1, the others
// +0) and what the case adds to its stat block, on an open floor with nobody
// beside anybody. The first hero holds the floor, the others follow in the
// order given, then the creatures. The creatures come back by their names.
// With no creatures there is no fight.
async function table(heroes, creatures = [], options = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 8 }, ...options });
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
      foes[wanted.name] = kit.setEnemy(enemy.id, { ac: 12, maxHp: hp, currentHp: hp, stats: { ...DUMMY, ...(wanted.stats ?? {}) } });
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
// back.
async function rolled(world, faces, run, { keep = false } = {}) {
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
    assert.equal(out.ok, true, `refused: ${out.error}`);
  }
  assert.equal(unused, 0, `${unused} of the dice named were not rolled`);
  assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  return { out, made: listRecentRolls(world.campaignId, 200).filter((roll) => !known.has(roll.id)) };
}

// A player's spend, as the GM's console makes it.
const spend = (world, sheet, resource, args = {}) => world.invoke("use_resource", { characterId: sheet.id, resource, ...args });
// A creature's club on a character: the d20 (a 16 is 20 with its +4, through
// AC 12), then the club's d6.
const club = (world, enemy, target) => rolled(world, [16, 4], () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target.id }));
// A save a GM asks of a character and they fail: the row a feature that
// rolls a failed save again reads back. The d20 is the face given, against
// DC 15.
const failsSave = (world, who, ability, face, more = {}) =>
  rolled(world, [face], () => world.invoke("request_roll", { characterId: who.id, kind: "saving_throw", ability, dc: 15, reason: "the GM asks", ...more }), { keep: true });

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);
// The one save a call stored, where it stores other rolls beside it.
const saveOf = (made) => {
  const found = made.filter((roll) => roll.kind === "saving_throw");
  assert.equal(found.length, 1, `${found.length} saves were stored: ${made.map((roll) => `${roll.kind} "${roll.detail}"`).join(", ")}`);
  return found[0];
};

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// ---- what a roll is made with, and what it is against ----

const ABILITY = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const SKILL = { athletics: "Athletics", deception: "Deception", insight: "Insight", persuasion: "Persuasion" };
// A skill or an ability as what the roll was made with: what a rule reads
// back.
const byAbility = (id) => ({ kind: "ability", key: id, name: ABILITY[id] });
const bySkill = (id) => ({ kind: "skill", key: id, name: SKILL[id] });
// A feature by the name its row or its code gives it: it has no key.
const feature = (name) => ({ kind: "feature", name });
// The engine's own names for a part of a feature, by their ids.
const MOTES_BURST = { kind: "effect", key: "motes_burst", name: "the mote's burst" };
const TENDRILS = { kind: "effect", key: "tendrils", name: "the tendrils" };
const SPIRITS_BURST = { kind: "effect", key: "spirits_burst", name: "the spirit's burst" };
const BOLT_OF_LIGHT = { kind: "effect", key: "bolt_of_light", name: "the bolt of light" };

// ---- the same in French and in Spanish ----

// The sentences added with this family, written out as the dictionaries key
// them, each held to its French and its Spanish line: a card that fell back
// on English would hold nothing of either.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
assert.equal(says("fr", "{ability} save against {source}'s aura", { ability: "SAG", source: "X" }), "jet de sauvegarde de SAG contre l’aura de X");
assert.equal(says("es", "{ability} save against {source}'s aura", { ability: "SAB", source: "X" }), "salvación de SAB contra el aura de X");
assert.equal(says("fr", "save against the {source}", { source: "X" }), "jet de sauvegarde contre X");
assert.equal(says("es", "save against the {source}", { source: "X" }), "salvación contra X");
assert.equal(says("fr", "{name} save against {source}", { name: "Sagesse", source: "X" }), "jet de sauvegarde de Sagesse contre X");
assert.equal(says("es", "{name} save against {source}", { name: "Sabiduría", source: "X" }), "salvación de Sabiduría contra X");
assert.equal(says("fr", "{ability} save, {source}", { ability: "CON", source: "X" }), "jet de sauvegarde de CON, X");
assert.equal(says("es", "{ability} save, {source}", { ability: "CON", source: "X" }), "salvación de CON, X");
assert.equal(says("fr", "{ability} save, {source} reroll", { ability: "SAG", source: "X" }), "jet de sauvegarde de SAG, relance de X");
assert.equal(says("es", "{ability} save, {source} reroll", { ability: "SAB", source: "X" }), "salvación de SAB, nueva tirada de X");
assert.equal(says("fr", "{name} against {source}", { name: "A", source: "X" }), "A contre X");
assert.equal(says("es", "{name} against {source}", { name: "A", source: "X" }), "A contra X");
assert.equal(says("fr", "{source} reroll", { source: "X" }), "relance de X");
assert.equal(says("es", "{source} reroll", { source: "X" }), "nueva tirada de X");
assert.equal(says("fr", "{source}: {name}, with advantage", { source: "X", name: "Sagesse" }), "X : Sagesse, avec avantage");
assert.equal(says("es", "{source}: {name}, with advantage", { source: "X", name: "Sabiduría" }), "X: Sabiduría, con ventaja");
assert.equal(says("fr", "banished on a failure"), "banni en cas d’échec");
assert.equal(says("es", "banished on a failure"), "desterrado si falla");
assert.equal(says("fr", "the mote's burst"), "l’explosion de la particule");
assert.equal(says("fr", "the tendrils"), "les vrilles");
assert.equal(says("fr", "the spirit's burst"), "l’explosion de l’esprit");
assert.equal(says("fr", "the bolt of light"), "le trait de lumière");
assert.equal(says("es", "the mote's burst"), "el estallido de la mota");
assert.equal(says("es", "the tendrils"), "los zarcillos");
assert.equal(says("es", "the spirit's burst"), "el estallido del espíritu");
assert.equal(says("es", "the bolt of light"), "el rayo de luz");

// What a card says a roll's kind is.
const LABEL = { skill_check: "Skill check", ability_check: "Ability check", saving_throw: "Saving throw" };
// A card: its roller's name in front where the roll is on a sheet, the
// roll's kind, and its words in brackets.
const cardIn = (locale, kind, sheet, words) => `${sheet ? `${sheet.name} · ` : ""}${translate(locale, LABEL[kind])} (${words})`;

// One save held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `ability`: what it is
// rolled with. `say`, `from`, `of`, `who`: its own words; "against" where
// none is given. `notes`: what follows them in brackets. `resists`: what it
// resists, where its door keeps that. `worded`: the version of the words
// they make; the third where none is given. `sheet`: the character it is
// recorded for; with none it is on no sheet. `visibility`: who may see it,
// where that is not the table for a save on a sheet and the GM alone for any
// other. `dc`: the number it was rolled against. `turn`: the turn of the
// call that made it, or null for a save that joins none. `french`,
// `spanish`: its words on a card.
function holdsSave(roll, { before, ability, say = "against", from, of, who, notes, resists, worded = CAST_WORDS_VERSION, sheet = null, visibility, dc, turn, french, spanish }) {
  assert.ok(roll, `no save "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "saving_throw", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.deepEqual(roll.parts.used, byAbility(ability), `${what}: the ability it is rolled with`);
  assert.deepEqual(roll.parts.save, { say, from, ...(of ? { of } : {}), who }, `${what}: the save's own words`);
  assert.deepEqual(roll.parts.notes, notes, `${what}: its notes`);
  assert.equal(roll.parts.worded, worded, `${what}: the version of its words`);
  // Its parts are these and nothing more.
  assert.deepEqual(
    roll.parts,
    { used: byAbility(ability), ...(resists ? { resists } : {}), save: { say, from, ...(of ? { of } : {}), who }, ...(notes ? { notes } : {}), worded },
    `${what}: its parts, whole`,
  );
  // What a rule reads back of it is what its fields say.
  assert.equal(rollAbility(roll), ability, `${what}: the ability a rule reads back`);
  assert.equal(rollResists(roll), resists, `${what}: what a rule reads it resists`);
  assert.equal(rollSkill(roll), null, `${what}: a save has no skill`);
  assert.equal(roll.attacker, null, `${what}: a save has no attacker`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, visibility ?? (sheet ? "public" : "dm"), `${what}: who may see it`);
  assert.equal(roll.dc, dc, `${what}: the number it was rolled against`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, turn ? [turn] : [], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet?.name), cardIn("fr", "saving_throw", sheet, behindFront(translate, "fr", french, roll, sheet)), `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet?.name), cardIn("es", "saving_throw", sheet, behindFront(translate, "es", spanish, roll, sheet)), `${what}: a Spanish table's card`);
  }
}

// One check held the same way. `kind`: a skill check where none is given.
// `skill`, `ability`: what it is rolled with. `check`: its own words, whole.
// A check is for the table, on its character's sheet or, a creature's side
// of a contest, on none.
function holdsCheck(roll, { before, kind = "skill_check", skill, ability, check, sheet = null, dc = null, turn, french, spanish }) {
  assert.ok(roll, `no check "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  const used = skill ? bySkill(skill) : byAbility(ability);
  // Its parts are these and nothing more, in the seventh version of the
  // words: every check of the family is said in a way of its own.
  assert.deepEqual(roll.parts, { used, check, worded: FEATURE_WORDS_VERSION }, `${what}: its parts, whole`);
  assert.equal(rollSkill(roll), skill ?? null, `${what}: the skill a rule reads back`);
  assert.equal(rollAbility(roll), ability ?? null, `${what}: the ability a rule reads back`);
  assert.equal(roll.attacker, null, `${what}: who it names as its roller`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, "public", `${what}: who may see it`);
  assert.equal(roll.dc, dc, `${what}: the number it was rolled against`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, turn ? [turn] : [], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet?.name), cardIn("fr", kind, sheet, behindFront(translate, "fr", french, roll, sheet)), `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet?.name), cardIn("es", kind, sheet, behindFront(translate, "es", spanish, roll, sheet)), `${what}: a Spanish table's card`);
  }
}

// ---- a creature's save against a feature ----

await test("the Telekinetic feat's shove (use_resource Telekinetic at a creature): the creature's save names it in front and is against the feat by its name, in the third version of the words, as a save against a spell is said, and stores the sentence the site wrote before; a French and a Spanish table read the feat as written", async () => {
  // The sheet holds the feat, a fight is on, and the creature is within 30
  // feet on the holder's own turn.
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria", { feats: ["Telekinetic"], abilities: { str: 16, int: 14 } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 2);
  kit.place(goblin.id, 5, 4);
  // The goblin's d20 (a 2 and its +1 fail DC 13: shoved 5 feet).
  const { out, made } = await rolled(world, [2], () => spend(world, aria, "Telekinetic", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Goblin: STR save against Telekinetic",
    ability: "str",
    from: feature("Telekinetic"),
    who: asEnemy(goblin),
    dc: 13,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de FOR contre Telekinetic",
    spanish: "Goblin: salvación de FUE contra Telekinetic",
  });
  assert.equal(made[0].parts.worded, 3);
  assert.equal(rollCardLabel(fr, made[0], undefined), "Jet de sauvegarde (Goblin : jet de sauvegarde de FOR contre Telekinetic)");
  assert.equal(rollCardLabel(es, made[0], undefined), "Tirada de salvación (Goblin: salvación de FUE contra Telekinetic)");
});

await test("a warlock's ward (enemy_attack by an undead at a warlock of The Undying): the attacker's save is against the feature the ward is, Among the Dead", async () => {
  // The target holds the ward, and the attacker's stat block says undead.
  const { world, kit, heroes: [wyn], foes: { Ghoul: ghoul } } = await table([hero("Wyn", "warlock", "The Undying", 3, { abilities: { cha: 16 } })], [{ name: "Ghoul", stats: { type: "undead" } }]);
  kit.place(wyn.id, 5, 2);
  kit.place(ghoul.id, 5, 3);
  // The ghoul's d20 (a 2 fails DC 13: the attack is lost, so no attack die
  // follows).
  const { out, made } = await rolled(world, [2], () => world.invoke("enemy_attack", { enemyId: ghoul.id, targetCharacterId: wyn.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Ghoul: WIS save against Among the Dead", ability: "wis", from: feature("Among the Dead"), who: asEnemy(ghoul), dc: 13, turn: out.turnId, french: "Ghoul : jet de sauvegarde de SAG contre Among the Dead" });
});

await test("Alter Memories (use_resource Alter Memories at a creature the wizard charmed): the creature's Intelligence save is against the spend by its name, and so is the Wisdom save Hypnotic Gaze asked of it first", async () => {
  const { world, kit, heroes: [enna], foes: { Goblin: goblin } } = await table([hero("Enna", "wizard", "School of Enchantment", 14, { abilities: { int: 16, cha: 14 } })], [{ name: "Goblin" }]);
  kit.place(enna.id, 5, 2);
  kit.place(goblin.id, 5, 3);
  // Hypnotic Gaze, an authored spend's one save: the goblin's d20 (a 2 fails
  // DC 16: charmed).
  const gaze = await rolled(world, [2], () => spend(world, enna, "Hypnotic Gaze", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(gaze.made), ["saving_throw"]);
  holdsSave(gaze.made[0], { before: "Goblin: WIS save against Hypnotic Gaze", ability: "wis", from: feature("Hypnotic Gaze"), who: asEnemy(goblin), dc: 16, turn: gaze.out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Hypnotic Gaze" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("charmed"));
  // The gaze took the turn's action, and so does the next.
  kit.freshTurn();
  // The goblin's d20 (a 2 fails DC 16: three hours gone).
  const { out, made } = await rolled(world, [2], () => spend(world, enna, "Alter Memories", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Goblin: INT save against Alter Memories",
    ability: "int",
    from: feature("Alter Memories"),
    who: asEnemy(goblin),
    dc: 16,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de INT contre Alter Memories",
    spanish: "Goblin: salvación de INT contra Alter Memories",
  });
});

await test("a sorcerer's Wild Magic Surge that coughs a thunderclap (use_spell_slot, then use_resource Wild Magic Surge): the creature caught saves against the surge by its name, on no sheet and for the GM, and the friend caught does too, named in front, on their own sheet and for the table", async () => {
  // Below 14th level, where the table would be rolled twice. A sorcerer's
  // spell of 1st level or higher leaves the chance of a surge for a round.
  const sorcerer = caster("Aria", "sorcerer", "cha", 13, [], [], { subclass: "Wild Magic" });
  sorcerer.spellcasting.known = ["Mage Armor"];
  const { world, kit, heroes: [aria, borin], foes: { Goblin: goblin } } = await table([sorcerer, fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  kit.place(borin.id, 4, 5);
  const cast = await rolled(world, [], () => world.invoke("use_spell_slot", { characterId: aria.id, spell: "Mage Armor", level: 1 }));
  assert.match(String(cast.out.result.wildMagicSurge), /roll a d20/);
  // The d20 (a 1 surges), the table's d10 (a 4 is Thunderclap Hiccup: every
  // other creature within 10 feet makes a Constitution save), its 2d8, the
  // goblin's d20 (a 1 fails), then Borin's (a 2 fails).
  const { out, made } = await rolled(world, [1, 4, 6, 5, 1, 2], () => spend(world, aria, "Wild Magic Surge"));
  assert.equal(out.result.surge?.name, "Thunderclap Hiccup");
  assert.deepEqual(kinds(made), ["custom", "custom", "damage", "saving_throw", "saving_throw"]);
  // The two saves, in the order made: the creature's, then the friend's.
  const [, , , its, his] = made;
  holdsSave(its, {
    before: "Goblin: CON save against Wild Magic Surge",
    ability: "con",
    from: feature("Wild Magic Surge"),
    who: asEnemy(goblin),
    dc: 17,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de CON contre Wild Magic Surge",
  });
  holdsSave(his, {
    before: "Borin: CON save against Wild Magic Surge",
    ability: "con",
    from: feature("Wild Magic Surge"),
    who: asSheet(borin),
    sheet: borin,
    dc: 17,
    turn: out.turnId,
    french: "Borin : jet de sauvegarde de CON contre Wild Magic Surge",
    spanish: "Borin: salvación de CON contra Wild Magic Surge",
  });
  assert.equal(rollCardLabel(fr, his, borin.name), "Borin · Jet de sauvegarde (jet de sauvegarde de CON contre Wild Magic Surge)");
});

// ---- the four arms of an authored reaction ----

await test("a reaction that turns a blow's damage back on its attacker (use_reaction Rebuke the Violent, after enemy_attack hits an ally): the attacker's save is against the reaction by its name", async () => {
  // A hit that dealt damage on another character, its attacker within 30
  // feet of the paladin, a Channel Divinity use left.
  const { world, kit, heroes: [bram, aria], foes: { Goblin: goblin } } = await table([hero("Bram", "paladin", "Oath of Redemption", 5, { abilities: { cha: 16 } }), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(bram.id, 5, 2);
  kit.place(aria.id, 7, 2);
  kit.place(goblin.id, 8, 2);
  await club(world, goblin, aria);
  // The goblin's d20 (a 2 fails: it takes what its club dealt).
  const { out, made } = await rolled(world, [2], () => world.invoke("use_reaction", { characterId: bram.id, feature: "Rebuke the Violent", targetCharacterId: aria.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Goblin: WIS save against Rebuke the Violent",
    ability: "wis",
    from: feature("Rebuke the Violent"),
    who: asEnemy(goblin),
    dc: 14,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre Rebuke the Violent",
    spanish: "Goblin: salvación de SAB contra Rebuke the Violent",
  });
});

await test("a reaction that strikes back with a save for half (use_reaction Wrath of the Storm, after a melee enemy_attack hits the cleric): the creature's Dexterity save is against the reaction", async () => {
  const { world, kit, heroes: [cora], foes: { Goblin: goblin } } = await table([hero("Cora", "cleric", "Tempest Domain", 5, { abilities: { wis: 16 } })], [{ name: "Goblin" }]);
  kit.place(cora.id, 5, 2);
  kit.place(goblin.id, 5, 3);
  await club(world, goblin, cora);
  // The 2d8 lightning, then the goblin's d20 (a 2 fails: the whole 8).
  const { out, made } = await rolled(world, [4, 4, 2], () => world.invoke("use_reaction", { characterId: cora.id, feature: "Wrath of the Storm" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holdsSave(made[1], { before: "Goblin: DEX save against Wrath of the Storm", ability: "dex", from: feature("Wrath of the Storm"), who: asEnemy(goblin), dc: 14, turn: out.turnId, french: "Goblin : jet de sauvegarde de DEX contre Wrath of the Storm" });
});

await test("a reaction that lays a condition on a failed save (use_reaction Beguiling Defenses, after a creature's charm with cast_at_player): the creature's save is against the reaction, and the row keeps no word of the charm it resists, as a creature's save never did", async () => {
  // The reaction answers a creature's attempt to charm the warlock: a hit by
  // its club would be refused.
  const { world, kit, heroes: [wyn], foes: { Goblin: goblin } } = await table([hero("Wyn", "warlock", "The Archfey", 10, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  kit.place(wyn.id, 5, 2);
  kit.place(goblin.id, 5, 3);
  // The goblin's charm: the warlock's own d20 (a 12 fails DC 15; Beguiling
  // Defenses makes them immune, so no condition lands).
  await rolled(world, [12], () => world.invoke("cast_at_player", { characterId: wyn.id, casterEnemyId: goblin.id, saveAbility: "wis", dc: 15, condition: "charmed" }));
  // The goblin's d20 (a 2 fails DC 15: charmed for a minute).
  const { out, made } = await rolled(world, [2], () => world.invoke("use_reaction", { characterId: wyn.id, feature: "Beguiling Defenses" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Beguiling Defenses", ability: "wis", from: feature("Beguiling Defenses"), who: asEnemy(goblin), dc: 15, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Beguiling Defenses" });
  assert.equal(rollResists(made[0]), undefined);
  assert.ok(kit.enemy(goblin.id).conditions.includes("charmed"));
});

await test("a reaction that turns an attack onto another (use_reaction Instinctive Charm, after enemy_attack hits the wizard): the attacker's save is against the reaction", async () => {
  // Another creature stands beside the attacker for the blow to turn onto.
  const { world, kit, heroes: [enna, aria], foes: { Goblin: goblin } } = await table([hero("Enna", "wizard", "School of Enchantment", 6, { abilities: { int: 16 } }), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(enna.id, 5, 2);
  kit.place(goblin.id, 5, 3);
  kit.place(aria.id, 5, 4);
  await club(world, goblin, enna);
  // The goblin's d20 (a 2 fails: the blow turns onto Aria).
  const { out, made } = await rolled(world, [2], () => world.invoke("use_reaction", { characterId: enna.id, feature: "Instinctive Charm" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Instinctive Charm", ability: "wis", from: feature("Instinctive Charm"), who: asEnemy(goblin), dc: 14, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Instinctive Charm" });
});

// ---- an authored spend ----

await test("an authored spend that asks one creature's save (use_resource Channel Divinity, variant nature's wrath): the save is against the option by its name, with the ability the creature likes better", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "paladin", "Oath of the Ancients", 9, { abilities: scores(16) })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The goblin's d20, with Strength, its better of the two (a 2 fails).
  const { out, made } = await rolled(world, [2], () => spend(world, aria, "Channel Divinity", { variant: "nature's wrath", targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: STR save against Nature's Wrath", ability: "str", from: feature("Nature's Wrath"), who: asEnemy(goblin), dc: 15, turn: out.turnId, french: "Goblin : jet de sauvegarde de FOR contre Nature's Wrath" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("restrained"), "a failed save restrains it");
});

await test("an authored spend that bursts around its character (use_resource Hour of Reaping): each creature within reach saves against the spend by its name, and one out of reach rolls nothing", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin, Orc: orc } } = await table([hero("Aria", "monk", "Way of the Long Death", 11, { abilities: scores(16) })], [{ name: "Goblin" }, { name: "Orc" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // 50 feet off.
  kit.place(orc.id, 15, 5);
  // The goblin's d20 (a 2 fails).
  const { out, made } = await rolled(world, [2], () => spend(world, aria, "Hour of Reaping"));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Hour of Reaping", ability: "wis", from: feature("Hour of Reaping"), who: asEnemy(goblin), dc: 15, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Hour of Reaping" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("frightened"));
});

// A cleric of the Light Domain, whose Radiance of the Dawn is an area.
const dawn = () => hero("Aria", "cleric", "Light Domain", 5, { abilities: scores(16), spellcasting: { ability: "wis", slots: {}, known: [], prepared: [], cantrips: [] } });

await test("an authored spend that is an area (use_resource Channel Divinity, variant radiance of the dawn): each creature's save is against the option by its name", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([dawn()], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The 2d10, rolled once, then the goblin's d20 (a 1 fails).
  const { out, made } = await rolled(world, [5, 5, 1], () => spend(world, aria, "Channel Divinity", { variant: "radiance of the dawn" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holdsSave(made[1], {
    before: "Goblin: CON save against Radiance of the Dawn",
    ability: "con",
    from: feature("Radiance of the Dawn"),
    who: asEnemy(goblin),
    dc: 14,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de CON contre Radiance of the Dawn",
    spanish: "Goblin: salvación de CON contra Radiance of the Dawn",
  });
  assert.equal(kit.enemy(goblin.id).currentHp, 400 - 15, "5 + 5 + the cleric's level, whole on a failed save");
});

await test("Read Thoughts (use_resource Channel Divinity, variant read thoughts): the creature's save is against the option by its name", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "cleric", "Knowledge Domain", 6, { abilities: scores(16), spellcasting: { ability: "wis", slots: {}, known: [], prepared: [], cantrips: [] } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The goblin's d20 (a 1 fails).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "Channel Divinity", { variant: "read thoughts", targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Read Thoughts", ability: "wis", from: feature("Read Thoughts"), who: asEnemy(goblin), dc: 14, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Read Thoughts" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("read thoughts"));
});

await test("Gathered Swarm moving the creature just hit (pc_attack, then use_resource Gathered Swarm, variant push): the creature's Strength save is against the swarm by its name", async () => {
  // The ranger's weapon hit on the creature this turn, the turn's first.
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([armed("Aria", "ranger", "Swarmkeeper", 11, { abilities: scores(16) })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The hit: the d20, the longsword's d8, the swarm's d8.
  const hit = await rolled(world, [18, 4, 4], () => world.invoke("pc_attack", { characterId: aria.id, enemyId: goblin.id, targetEnemyId: goblin.id, weapon: "Longsword" }));
  assert.deepEqual(kinds(hit.made), ["attack", "damage"]);
  // The goblin's d20 (a 1 fails).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "Gathered Swarm", { variant: "push", targetEnemyId: goblin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: STR save against Gathered Swarm", ability: "str", from: feature("Gathered Swarm"), who: asEnemy(goblin), dc: 15, turn: out.turnId, french: "Goblin : jet de sauvegarde de FOR contre Gathered Swarm" });
});

// ---- the classes' own ----

await test("a Channel Divinity that frightens (use_resource Channel Divinity, variant conquering presence, and variant abjure enemy at a fiend): each creature's save is against the option by its name, the fiend's on the lower of two d20s", async () => {
  const conquest = await table([armed("Aria", "paladin", "Oath of Conquest", 9, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  conquest.kit.place(conquest.heroes[0].id, 5, 5);
  conquest.kit.place(conquest.foes.Goblin.id, 5, 6);
  // The goblin's d20 (a 2 fails DC 15).
  const presence = await rolled(conquest.world, [2], () => spend(conquest.world, conquest.heroes[0], "Channel Divinity", { variant: "conquering presence" }));
  assert.deepEqual(kinds(presence.made), ["saving_throw"]);
  holdsSave(presence.made[0], {
    before: "Goblin: WIS save against Conquering Presence",
    ability: "wis",
    from: feature("Conquering Presence"),
    who: asEnemy(conquest.foes.Goblin),
    dc: 15,
    turn: presence.out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre Présence conquérante",
  });
  assert.ok(conquest.kit.enemy(conquest.foes.Goblin.id).conditions.includes("frightened"), "the failed save frightens it");

  const { world, kit, heroes: [aria], foes: { Imp: imp } } = await table([armed("Aria", "paladin", "Oath of Vengeance", 9, { abilities: { cha: 16 } })], [{ name: "Imp", stats: { type: "fiend" } }]);
  kit.place(aria.id, 5, 5);
  kit.place(imp.id, 5, 6);
  // The imp's two d20s at disadvantage: the 3 is kept, short of DC 15.
  const { out, made } = await rolled(world, [18, 3], () => spend(world, aria, "Channel Divinity", { variant: "abjure enemy", targetEnemyId: imp.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Imp: WIS save against Abjure Enemy", ability: "wis", from: feature("Abjure Enemy"), who: asEnemy(imp), dc: 15, turn: out.turnId, french: "Imp : jet de sauvegarde de SAG contre Abjuration d’ennemi" });
  assert.equal(made[0].total, 3);
});

await test("Control Undead (use_resource Channel Divinity, variant control undead, at an undead): the undead's save is against the feature by the name the code gives it", async () => {
  const { world, kit, heroes: [aria], foes: { Zombie: zombie } } = await table([armed("Aria", "paladin", "Oathbreaker", 5, { abilities: { cha: 16 } })], [{ name: "Zombie", stats: { type: "undead" } }]);
  kit.place(aria.id, 5, 5);
  kit.place(zombie.id, 5, 6);
  // The zombie's d20 (a 2 fails DC 14).
  const { out, made } = await rolled(world, [2], () => spend(world, aria, "Channel Divinity", { variant: "control undead", targetEnemyId: zombie.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Zombie: WIS save against Control Undead", ability: "wis", from: feature("Control Undead"), who: asEnemy(zombie), dc: 14, turn: out.turnId, french: "Zombie : jet de sauvegarde de SAG contre Contrôle des morts-vivants" });
  assert.ok(kit.enemy(zombie.id).conditions.includes("charmed"), "the failed save hands it to the paladin");
});

await test("a turning of other creatures than undead (use_resource Channel Divinity, variant turn the faithless, a fiend in reach): the fiend's save is against the option by its name; plain Turn Undead throws its die and stores no roll, as before", async () => {
  const { world, kit, heroes: [aria], foes: { Imp: imp } } = await table([armed("Aria", "paladin", "Oath of the Ancients", 9, { abilities: { cha: 16 } })], [{ name: "Imp", stats: { type: "fiend" } }]);
  kit.place(aria.id, 5, 5);
  kit.place(imp.id, 5, 6);
  // The imp's d20 (a 2 fails DC 15).
  const { out, made } = await rolled(world, [2], () => spend(world, aria, "Channel Divinity", { variant: "turn the faithless" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Imp: WIS save against Turn the Faithless",
    ability: "wis",
    from: feature("Turn the Faithless"),
    who: asEnemy(imp),
    dc: 15,
    turn: out.turnId,
    french: "Imp : jet de sauvegarde de SAG contre Turn the Faithless",
    spanish: "Imp: salvación de SAB contra Turn the Faithless",
  });
  assert.ok(kit.enemy(imp.id).conditions.includes("turned"));

  // A cleric's Turn Undead goes through the same line with no record handed.
  const plain = await table([caster("Mira", "cleric", "wis", 3, [])], [{ name: "Zombie", stats: { type: "undead" } }]);
  plain.kit.place(plain.heroes[0].id, 5, 5);
  plain.kit.place(plain.foes.Zombie.id, 5, 6);
  // The zombie's d20 (a 2 fails DC 14).
  const turned = await rolled(plain.world, [2], () => spend(plain.world, plain.heroes[0], "Channel Divinity", { variant: "turn undead" }));
  assert.ok(plain.kit.enemy(plain.foes.Zombie.id).conditions.includes("turned"), "the undead is turned");
  assert.deepEqual(kinds(turned.made), [], "plain Turn Undead stores no roll");
});

await test("a counter whose use makes creatures save (use_resource Breath Weapon at a creature): the creature's save is against the counter by its name", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria", { race: "dragonborn", abilities: { str: 16, con: 14 } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The breath's 2d6, rolled once, then the goblin's d20 (a 1 fails).
  const { out, made } = await rolled(world, [3, 4, 1], () => spend(world, aria, "Breath Weapon", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holdsSave(made[1], { before: "Goblin: DEX save against Breath Weapon", ability: "dex", from: feature("Breath Weapon"), who: asEnemy(goblin), dc: 13, turn: out.turnId, french: "Goblin : jet de sauvegarde de DEX contre Souffle" });
});

await test("Death Strike (pc_attack by an Assassin that hits a surprised creature): the creature's save is against the feature, after the blow's own two rolls", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "rogue", "Assassin", 17, { abilities: { dex: 16 }, equipment: [{ name: "Rapier", qty: 1, equipped: true }] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The surprise is set on the fight's own row: an ambush rolls Stealth
  // against every passive Perception, which a case this small cannot pin.
  saveEncounter({ ...world.encounter(), surprisedIds: [goblin.id] });
  // Assassinate's two d20s (advantage on a surprised creature, and a hit on
  // one is a critical hit), the critical's dice (the rapier's 2d8, then
  // Sneak Attack's 18d6, every one a 2), and last the goblin's d20 (a 2 and
  // its +1 fail DC 17).
  const { out, made } = await rolled(world, [15, 15, ...new Array(20).fill(2), 2], () => world.invoke("pc_attack", { characterId: aria.id, enemyId: goblin.id, targetEnemyId: goblin.id, weapon: "Rapier" }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw"]);
  holdsSave(made[2], { before: "Goblin: CON save against Death Strike", ability: "con", from: feature("Death Strike"), who: asEnemy(goblin), dc: 17, turn: out.turnId, french: "Goblin : jet de sauvegarde de CON contre Death Strike" });
  assert.equal(kit.enemy(goblin.id).currentHp, 400 - 2 * made[1].total, "the failed save doubles the blow");
});

await test("Draconic Presence (use_resource raises the aura, end_turn starts the turn of a creature inside it): the creature's save is against the feature", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([caster("Aria", "sorcerer", "cha", 18, [], [], { subclass: "Draconic Bloodline" })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  // Raising the aura throws no die.
  const raised = await rolled(world, [], () => spend(world, aria, "Draconic Presence", { variant: "fear" }));
  assert.deepEqual(kinds(raised.made), []);
  assert.equal(world.sheet(aria.id).concentratingOn, "Draconic Presence");
  // The goblin's d20 as its turn starts (a 1 fails DC 18).
  const { out, made } = await rolled(world, [1], () => world.invoke("end_turn", { characterId: aria.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Draconic Presence", ability: "wis", from: feature("Draconic Presence"), who: asEnemy(goblin), dc: 18, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Présence draconique" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("frightened"), "the failed save frightens it");
});

await test("Quivering Palm (pc_attack unarmed, use_resource sets the vibrations, use_resource again ends them): the creature's save is against the feature", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "monk", "Way of the Open Hand", 17, { abilities: { dex: 16, wis: 16 }, equipment: [] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The unarmed strike's d20 and its martial arts die.
  const hit = await rolled(world, [18, 4], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: goblin.id, weapon: "unarmed strike" }));
  assert.equal(hit.out.result.hit, true);
  const set = await rolled(world, [], () => spend(world, aria, "Quivering Palm", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(set.made), []);
  kit.freshTurn();
  // The goblin's d20 (a 1 fails: it drops to 0, and no 10d10 is rolled).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "Quivering Palm", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: CON save against Quivering Palm", ability: "con", from: feature("Quivering Palm"), who: asEnemy(goblin), dc: 17, turn: out.turnId, french: "Goblin : jet de sauvegarde de CON contre Paume vibratoire" });
  assert.equal(kit.enemy(goblin.id).currentHp, 0, "the failed save drops it to 0");
});

await test("an aasimar's Necrotic Shroud (use_resource Celestial Revelation, variant necrotic shroud): each creature within 10 feet saves against the shroud by its name", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria", { race: "aasimar", abilities: { str: 16, cha: 14 } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The goblin's d20 (a 1 fails).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "Celestial Revelation", { variant: "necrotic shroud" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: CHA save against Necrotic Shroud", ability: "cha", from: feature("Necrotic Shroud"), who: asEnemy(goblin), dc: 13, turn: out.turnId, french: "Goblin : jet de sauvegarde de CHA contre Necrotic Shroud" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("frightened"));
});

// An Ascendant Dragon monk at a level.
const dragonMonk = (name, level) => hero(name, "monk", "Way of the Ascendant Dragon", level, { abilities: scores(16), equipment: [] });

await test("Explosive Fury (use_resource Aspect of the Wyrm at 17th level, variant ward fire): the creature's Dexterity save is against the fury by the name the code gives it, not the spend's", async () => {
  const { world, kit, heroes: [mira], foes: { Goblin: goblin } } = await table([dragonMonk("Mira", 17)], [{ name: "Goblin" }]);
  kit.place(mira.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The fury's 3d10, then the goblin's d20 (a 1 fails DC 17).
  const { out, made } = await rolled(world, [2, 3, 4, 1], () => spend(world, mira, "Aspect of the Wyrm", { variant: "ward fire" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holdsSave(made[1], { before: "Goblin: DEX save against Explosive Fury", ability: "dex", from: feature("Explosive Fury"), who: asEnemy(goblin), dc: 17, turn: out.turnId, french: "Goblin : jet de sauvegarde de DEX contre Explosive Fury" });
});

await test("Aspect of the Wyrm's frightening aura (use_resource raises it, the creature's turn then starts beside the monk): the creature's save is against the feature, and joins no turn, as before", async () => {
  // At 11th level there is no Explosive Fury, so raising the aura throws
  // nothing.
  const { world, kit, heroes: [mira], foes: { Goblin: goblin } } = await table([dragonMonk("Mira", 11)], [{ name: "Goblin" }]);
  kit.place(mira.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  const up = await rolled(world, [], () => spend(world, mira, "Aspect of the Wyrm", { variant: "frighten" }));
  assert.deepEqual(kinds(up.made), []);
  // The pointer moves on, as ending the monk's turn does: the goblin's d20
  // as its turn starts (a 1 fails DC 15).
  const { made } = await rolled(world, [1], () => skipCurrentTurn(world.campaignId));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Aspect of the Wyrm", ability: "wis", from: feature("Aspect of the Wyrm"), who: asEnemy(goblin), dc: 15, turn: null, french: "Goblin : jet de sauvegarde de SAG contre Aspect of the Wyrm" });
  assert.ok(kit.enemy(goblin.id).conditions.some((entry) => entry.startsWith("frightened")));
});

await test("Rend Mind (pc_attack with a psychic blade that lands a Sneak Attack, then use_resource Rend Mind): the creature's save is against the spend by its name", async () => {
  const { world, kit, heroes: [sable], foes: { Goblin: goblin } } = await table([hero("Sable", "rogue", "Soulknife", 17, { abilities: scores(16), equipment: [] })], [{ name: "Goblin" }]);
  kit.place(sable.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // Prone and 5 feet off: the blade has the advantage Sneak Attack needs.
  kit.setEnemy(goblin.id, { conditions: ["prone"] });
  // The blade's two d20s, its d6, then Sneak Attack's 9d6.
  await rolled(world, [15, 15, ...new Array(10).fill(2)], () => world.invoke("pc_attack", { characterId: sable.id, enemyId: goblin.id, targetEnemyId: goblin.id, weapon: "psychic blade" }));
  // The goblin's d20 (a 2 fails DC 17).
  const { out, made } = await rolled(world, [2], () => spend(world, sable, "Rend Mind", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against Rend Mind", ability: "wis", from: feature("Rend Mind"), who: asEnemy(goblin), dc: 17, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Rend Mind" });
  assert.ok(kit.enemy(goblin.id).conditions.some((entry) => entry.startsWith("stunned")));
});

// ---- the genre classes' own ----

await test("The Flame That Judges (a witch hunter's use_resource): each foe within 30 feet saves against the spend by its name, and one farther off rolls nothing", async () => {
  const { world, kit, heroes: [aria], foes } = await table([genre("Aria", "witch_hunter", 15)], [{ name: "Goblin" }, { name: "Far Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(foes.Goblin.id, 7, 5);
  // 75 feet off.
  kit.place(foes["Far Goblin"].id, 20, 5);
  // The goblin's d20 (a 1 fails: it is branded).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "The Flame That Judges"));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { before: "Goblin: WIS save against The Flame That Judges", ability: "wis", from: feature("The Flame That Judges"), who: asEnemy(foes.Goblin), dc: 15, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre The Flame That Judges" });
});

await test("Message Sent (an enforcer's pc_attack drops one creature while another watches): the watcher's save is against the feature by its row's name", async () => {
  const { world, kit, heroes: [aria], foes } = await table([genre("Aria", "enforcer", 14)], [{ name: "Goblin", hp: 1 }, { name: "Watcher" }]);
  kit.place(aria.id, 5, 5);
  kit.place(foes.Goblin.id, 6, 5);
  kit.place(foes.Watcher.id, 12, 5);
  // The d20, the longsword's d8, then the watcher's d20 (a 1 fails).
  const { out, made } = await rolled(world, [15, 4, 1], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: foes.Goblin.id }));
  holdsSave(saveOf(made), { before: "Watcher: WIS save against Message Sent", ability: "wis", from: feature("Message Sent"), who: asEnemy(foes.Watcher), dc: 15, turn: out.turnId, french: "Watcher : jet de sauvegarde de SAG contre Message Sent" });
  assert.ok(kit.enemy(foes.Watcher.id).conditions.includes("frightened"));
});

await test("a medium's and a muckraker's plays (use_resource Queen of the Quiet Court, Doorstep Ambush, and Ferrywoman's Due at an undead and for a possessed character): each creature's save is against the spend by its name, with Wisdom or Charisma as its caller asks", async () => {
  const court = await table([genre("Aria", "spirit_medium", 20)], [{ name: "Goblin" }]);
  court.kit.place(court.heroes[0].id, 5, 5);
  court.kit.place(court.foes.Goblin.id, 7, 5);
  // The goblin's d20 (a 1 fails), then the spirits' 2d8.
  const procession = await rolled(court.world, [1, 3, 4], () => spend(court.world, court.heroes[0], "Queen of the Quiet Court", { targetEnemyId: court.foes.Goblin.id }));
  assert.deepEqual(kinds(procession.made), ["saving_throw", "damage"]);
  holdsSave(procession.made[0], {
    before: "Goblin: WIS save against Queen of the Quiet Court",
    ability: "wis",
    from: feature("Queen of the Quiet Court"),
    who: asEnemy(court.foes.Goblin),
    dc: 16,
    turn: procession.out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre Queen of the Quiet Court",
  });

  const press = await table([genre("Aria", "muckraker", 5)], [{ name: "Goblin" }]);
  press.kit.place(press.heroes[0].id, 5, 5);
  press.kit.place(press.foes.Goblin.id, 7, 5);
  // The goblin's d20 (a 1 fails: it answers).
  const question = await rolled(press.world, [1], () => spend(press.world, press.heroes[0], "Doorstep Ambush", { targetEnemyId: press.foes.Goblin.id }));
  assert.deepEqual(kinds(question.made), ["saving_throw"]);
  holdsSave(question.made[0], { before: "Goblin: WIS save against Doorstep Ambush", ability: "wis", from: feature("Doorstep Ambush"), who: asEnemy(press.foes.Goblin), dc: 13, turn: question.out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Doorstep Ambush" });

  const shore = await table([genre("Aria", "spirit_medium", 13)], [{ name: "Ghost", stats: { type: "undead" } }]);
  shore.kit.place(shore.heroes[0].id, 5, 5);
  shore.kit.place(shore.foes.Ghost.id, 7, 5);
  // The ghost's d20 (a 1 fails: it is laid to rest).
  const rest = await rolled(shore.world, [1], () => spend(shore.world, shore.heroes[0], "Ferrywoman's Due", { targetEnemyId: shore.foes.Ghost.id }));
  assert.equal(rest.out.result.laidToRest, "Ghost");
  holdsSave(saveOf(rest.made), {
    before: "Ghost: CHA save against Ferrywoman's Due",
    ability: "cha",
    from: feature("Ferrywoman's Due"),
    who: asEnemy(shore.foes.Ghost),
    dc: 15,
    turn: rest.out.turnId,
    french: "Ghost : jet de sauvegarde de CHA contre Ferrywoman's Due",
    spanish: "Ghost: salvación de CAR contra Ferrywoman's Due",
  });

  // The same play for a possessed character: the living possessor saves. The
  // possession is set on the sheet, since no tool of the suite's lays one.
  const { world, heroes: [aria, borin], foes: { Ghost: ghost } } = await table([genre("Aria", "spirit_medium", 13), fighter("Borin")], [{ name: "Ghost" }]);
  world.patch(borin.id, { conditions: ["possessed"], conditionMeta: { possessed: { source: ghost.id } } });
  // The ghost's d20 (a 1 fails: Borin is released).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "Ferrywoman's Due", { targetCharacterId: borin.id }));
  holdsSave(saveOf(made), { before: "Ghost: CHA save against Ferrywoman's Due", ability: "cha", from: feature("Ferrywoman's Due"), who: asEnemy(ghost), dc: 15, turn: out.turnId, french: "Ghost : jet de sauvegarde de CHA contre Ferrywoman's Due" });
  assert.deepEqual(world.sheet(borin.id).conditions, []);
});

// The packmaster's beast, bonded in the fight: a sheet of its own on the
// board.
async function bond(world, master) {
  const { out } = await rolled(world, [], () => spend(world, master, "Bonded Beast"));
  const beast = (out.summoned ?? out.result?.summoned ?? [])[0];
  assert.ok(beast, `no beast was bonded: ${JSON.stringify(out).slice(0, 300)}`);
  return world.sheet(beast.characterId);
}

await test("the pack's two (the packmaster's pc_attack and then the beast's on one creature; use_resource Legend of the Pack and then the beast's pc_attack): the creature's Strength save is against Coordinated Takedown and its Wisdom save against Legend of the Pack, each by the name the code gives it", async () => {
  const pack = await table([genre("Aria", "packmaster", 15)], [{ name: "Goblin" }]);
  const hound = await bond(pack.world, pack.heroes[0]);
  pack.kit.place(pack.heroes[0].id, 5, 5);
  pack.kit.place(pack.foes.Goblin.id, 6, 5);
  pack.kit.place(hound.id, 6, 4);
  pack.kit.giveTurn(pack.heroes[0].id);
  // The packmaster's two d20s and the longsword's d8.
  await rolled(pack.world, [15, 15, 4], () => pack.world.invoke("pc_attack", { characterId: pack.heroes[0].id, targetEnemyId: pack.foes.Goblin.id }));
  pack.kit.giveTurn(hound.id);
  // The beast's two d20s, its bite's two dice, then the goblin's d20 (a 1
  // and its +1 fail).
  const down = await rolled(pack.world, [15, 15, 3, 3, 1], () => pack.world.invoke("pc_attack", { characterId: hound.id, targetEnemyId: pack.foes.Goblin.id }));
  holdsSave(saveOf(down.made), {
    before: "Goblin: STR save against Coordinated Takedown",
    ability: "str",
    from: feature("Coordinated Takedown"),
    who: asEnemy(pack.foes.Goblin),
    dc: 15,
    turn: down.out.turnId,
    french: "Goblin : jet de sauvegarde de FOR contre Coordinated Takedown",
  });

  // The packmaster has not hit this goblin in the round: no takedown beside
  // the legend's save.
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([genre("Aria", "packmaster", 15)], [{ name: "Goblin" }]);
  const beast = await bond(world, aria);
  kit.place(aria.id, 15, 5);
  kit.place(goblin.id, 6, 5);
  kit.place(beast.id, 6, 4);
  kit.giveTurn(aria.id);
  await rolled(world, [], () => spend(world, aria, "Legend of the Pack"));
  kit.giveTurn(beast.id);
  // The beast's d20, its bite's four dice, then the goblin's d20 (a 1 fails).
  const { out, made } = await rolled(world, [15, 3, 3, 3, 3, 1], () => world.invoke("pc_attack", { characterId: beast.id, targetEnemyId: goblin.id }));
  holdsSave(saveOf(made), { before: "Goblin: WIS save against Legend of the Pack", ability: "wis", from: feature("Legend of the Pack"), who: asEnemy(goblin), dc: 15, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Legend of the Pack" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("frightened"));
});

// ---- a creature's other saves ----

// A Battle Master who knows the maneuvers named, as the builder writes a
// player's picks, beside a goblin.
async function masterTable(picks) {
  const staged = await table([armed("Aria", "fighter", "battle_master", 5, { abilities: { str: 16, dex: 12 } })], [{ name: "Goblin" }]);
  const { world, kit, heroes: [aria], foes } = staged;
  const sheet = world.sheet(aria.id);
  world.patch(aria.id, { features: [...sheet.features.filter((entry) => !/^Maneuver: /.test(entry.name)), ...picks.map((name) => ({ name: `Maneuver: ${name}`, source: "choice" }))] });
  kit.place(aria.id, 5, 5);
  kit.place(foes.Goblin.id, 5, 6);
  return staged;
}

await test("a maneuver's save (pc_attack with a maneuver that hits): the creature's save is \"vs\" the maneuver by its name, for the table as the site recorded it by hand, with the ability the maneuver asks, and a French table reads \"contre\"", async () => {
  const trip = await masterTable(["Trip Attack", "Menacing Attack"]);
  // The d20 to hit, the longsword's d8, the Superiority Die, then the
  // goblin's d20 (a 2 and its +1 fail DC 14).
  const tripped = await rolled(trip.world, [15, 4, 5, 2], () => trip.world.invoke("pc_attack", { characterId: trip.heroes[0].id, enemyId: trip.foes.Goblin.id, targetEnemyId: trip.foes.Goblin.id, weapon: "Longsword", maneuver: "Trip Attack" }));
  assert.deepEqual(kinds(tripped.made), ["attack", "damage", "saving_throw"]);
  holdsSave(tripped.made[2], {
    before: "Goblin: STR save vs Trip Attack",
    ability: "str",
    say: "vs",
    from: feature("Trip Attack"),
    who: asEnemy(trip.foes.Goblin),
    visibility: "public",
    dc: 14,
    turn: tripped.out.turnId,
    french: "Goblin : jet de sauvegarde de FOR contre Trip Attack",
    spanish: "Goblin: salvación de FUE contra Trip Attack",
  });
  assert.ok(trip.kit.enemy(trip.foes.Goblin.id).conditions.includes("prone"));

  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await masterTable(["Trip Attack", "Menacing Attack"]);
  // The same dice: the goblin's 2 fails DC 14 with Wisdom's +0.
  const { out, made } = await rolled(world, [15, 4, 5, 2], () => world.invoke("pc_attack", { characterId: aria.id, enemyId: goblin.id, targetEnemyId: goblin.id, weapon: "Longsword", maneuver: "Menacing Attack" }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw"]);
  holdsSave(made[2], { before: "Goblin: WIS save vs Menacing Attack", ability: "wis", say: "vs", from: feature("Menacing Attack"), who: asEnemy(goblin), visibility: "public", dc: 14, turn: out.turnId, french: "Goblin : jet de sauvegarde de SAG contre Menacing Attack" });
  assert.ok(kit.enemy(goblin.id).conditions.includes("frightened"));
});

// A paladin of the Oath of Vengeance at 20th level, whose Avenging Angel is
// the one feature with an aura a creature saves against as it comes in.
const avenger = (name) => armed(name, "paladin", "Oath of Vengeance", 20, { abilities: { str: 16, cha: 20 }, spellcasting: { ability: "cha", slots: slotsOf([4, 3, 3, 3, 2]), known: [], prepared: [], cantrips: [] } });

await test("an aura a creature comes into (use_resource Avenging Angel, then move_token moves the creature in; and end_turn starts its turn inside): the save is against the feature's aura, in a sentence of its own and the seventh version of the words, and a French table reads \"contre l’aura de\"", async () => {
  const walk = await table([avenger("Aria")], [{ name: "Goblin" }]);
  walk.kit.place(walk.heroes[0].id, 5, 5);
  walk.kit.place(walk.foes.Goblin.id, 15, 5);
  // Nobody stands within 30 feet as the wings open: no die.
  const opened = await rolled(walk.world, [], () => spend(walk.world, walk.heroes[0], "Avenging Angel"));
  assert.deepEqual(kinds(opened.made), []);
  // The goblin's d20 as it comes within 15 feet (a 1 fails).
  const walked = await rolled(walk.world, [1], () => walk.world.invoke("move_token", { token: walk.foes.Goblin.id, x: 8, y: 5 }));
  assert.deepEqual(kinds(walked.made), ["saving_throw"]);
  holdsSave(walked.made[0], {
    before: "Goblin: WIS save against Avenging Angel's aura",
    ability: "wis",
    say: "aura",
    from: feature("Avenging Angel"),
    who: asEnemy(walk.foes.Goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 19,
    turn: walked.out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre l’aura de Avenging Angel",
    spanish: "Goblin: salvación de SAB contra el aura de Avenging Angel",
  });
  assert.equal(walked.made[0].parts.worded, 7);
  assert.equal(rollCardLabel(fr, walked.made[0], undefined), "Jet de sauvegarde (Goblin : jet de sauvegarde de SAG contre l’aura de Avenging Angel)");
  assert.ok(walk.kit.enemy(walk.foes.Goblin.id).conditions.includes("frightened"));

  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([avenger("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 15, 5);
  await rolled(world, [], () => spend(world, aria, "Avenging Angel"));
  // Set down inside the aura without a move, so nothing has asked it yet.
  kit.place(goblin.id, 8, 5);
  // The goblin's d20 as its turn starts (a 1 fails).
  const { out, made } = await rolled(world, [1], () => world.invoke("end_turn", { characterId: aria.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Goblin: WIS save against Avenging Angel's aura",
    ability: "wis",
    say: "aura",
    from: feature("Avenging Angel"),
    who: asEnemy(goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 19,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre l’aura de Avenging Angel",
  });
});

await test("the burst of a mote of starlight (use_resource Bardic Inspiration by a Creation bard, then the holder's pc_attack spends the die): the creature's save is against the burst by the engine's own name for it, which a French and a Spanish table read in their language, in the seventh version of the words", async () => {
  const { world, kit, heroes: [lyra, aria], foes: { Goblin: goblin } } = await table([hero("Lyra", "bard", "College of Creation", 3, { abilities: { cha: 16 } }), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(lyra.id, 3, 2);
  kit.place(aria.id, 5, 2);
  kit.place(goblin.id, 5, 3);
  // The bard's bonus action on her own turn: no dice.
  await rolled(world, [], () => spend(world, lyra, "Bardic Inspiration", { targetCharacterId: aria.id }));
  kit.giveTurn(aria.id);
  // Aria's d20, the inspiration d6 on the attack roll, the longsword's d8,
  // then the goblin's d20 (a 2 and its +1 fail DC 13: it takes the d6's 5
  // in thunder, with no die of its own).
  const { out, made } = await rolled(world, [11, 5, 4, 2], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw"]);
  holdsSave(made[2], {
    before: "Goblin: CON save against the mote's burst",
    ability: "con",
    from: MOTES_BURST,
    who: asEnemy(goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 13,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de CON contre l’explosion de la particule",
    spanish: "Goblin: salvación de CON contra el estallido de la mota",
  });
  assert.equal(rollCardLabel(es, made[2], undefined), "Tirada de salvación (Goblin: salvación de CON contra el estallido de la mota)");
});

// A paladin of the Oath of the Watchers at 20th level, who holds Mortal
// Bulwark.
const watcher = (name) => armed(name, "paladin", "Oath of the Watchers", 20, { abilities: { str: 16, cha: 20 }, spellcasting: { ability: "cha", slots: slotsOf([4, 3, 3, 3, 2]), known: [], prepared: [], cantrips: [] } });
// What Mortal Bulwark's save says a failure does: one of the engine's notes.
const BANISHED = [{ engine: "banished" }];

await test("Mortal Bulwark's banishment (use_resource Mortal Bulwark, then pc_attack hits a fiend): the fiend's save is against the feature as the paladin's own, the paladin by their id, with what a failure does as a note in brackets, in the seventh version of the words; a French and a Spanish table read the note in their language", async () => {
  const { world, kit, heroes: [aria], foes: { Imp: imp } } = await table([watcher("Aria")], [{ name: "Imp", stats: { type: "fiend" } }]);
  kit.place(aria.id, 5, 5);
  kit.place(imp.id, 5, 6);
  const spent = await rolled(world, [], () => spend(world, aria, "Mortal Bulwark"));
  assert.deepEqual(kinds(spent.made), []);
  // Two d20s (the bulwark's advantage against a fiend), the longsword's d8,
  // Improved Divine Smite's d8, then the imp's d20 (a 1 fails DC 19).
  const { out, made } = await rolled(world, [15, 15, 4, 4, 1], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: imp.id }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw"]);
  holdsSave(made[2], {
    before: "Imp: CHA save against Aria's Mortal Bulwark (banished on a failure)",
    ability: "cha",
    from: feature("Mortal Bulwark"),
    of: asSheet(aria),
    who: asEnemy(imp),
    notes: BANISHED,
    worded: FEATURE_WORDS_VERSION,
    dc: 19,
    turn: out.turnId,
    french: "Imp : jet de sauvegarde de CHA contre Mortal Bulwark de Aria (banni en cas d’échec)",
    spanish: "Imp: salvación de CAR contra Mortal Bulwark de Aria (desterrado si falla)",
  });
  assert.equal(rollCardLabel(fr, made[2], undefined), "Jet de sauvegarde (Imp : jet de sauvegarde de CHA contre Mortal Bulwark de Aria (banni en cas d’échec))");
  assert.equal(kit.enemy(imp.id).status, "fled", "the failed save sends it home");
});

// An Arcane Archer who holds the shots named, 15 feet from a goblin: out of
// melee, where a bow shoots with no disadvantage.
async function archery(shots) {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "fighter", "Arcane Archer", 7, { abilities: scores(16), equipment: [{ name: "Longbow", qty: 1, equipped: true }, { name: "Arrows", qty: 20 }] })], [{ name: "Goblin" }]);
  const sheet = world.sheet(aria.id);
  world.patch(aria.id, { features: [...sheet.features, ...shots.map((shot) => ({ name: `Arcane Shot: ${shot} Arrow`, source: "class" }))] });
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 8, 5);
  return { world, kit, aria, goblin };
}
// The arrow that hits: the d20, then the longbow's d8.
const arrow = (world, aria, goblin) => rolled(world, [15, 4], () => world.invoke("pc_attack", { characterId: aria.id, enemyId: goblin.id, targetEnemyId: goblin.id, weapon: "Longbow" }));

await test("an arcane shot's save (pc_attack with a longbow, then use_resource Arcane Shot; and the shot that takes no attack roll): the save names no ability in its sentence, \"save against the Banishing Arrow\", and keeps the one it is rolled with in a field a rule reads back, in the seventh version of the words; a French and a Spanish card say the arrow as written, with no article", async () => {
  const banishing = await archery(["Banishing", "Shadow"]);
  await arrow(banishing.world, banishing.aria, banishing.goblin);
  // Banishing deals nothing below 18th level: the goblin's d20 (a 1 fails
  // DC 14).
  const banished = await rolled(banishing.world, [1], () => spend(banishing.world, banishing.aria, "Arcane Shot", { variant: "banishing", targetEnemyId: banishing.goblin.id }));
  assert.deepEqual(kinds(banished.made), ["saving_throw"]);
  holdsSave(banished.made[0], {
    before: "Goblin: save against the Banishing Arrow",
    ability: "cha",
    say: "shot",
    from: feature("Banishing Arrow"),
    who: asEnemy(banishing.goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 14,
    turn: banished.out.turnId,
    french: "Goblin : jet de sauvegarde contre Banishing Arrow",
    spanish: "Goblin: salvación contra Banishing Arrow",
  });
  assert.equal(rollCardLabel(fr, banished.made[0], undefined), "Jet de sauvegarde (Goblin : jet de sauvegarde contre Banishing Arrow)");
  assert.ok(banishing.kit.enemy(banishing.goblin.id).conditions.some((entry) => entry.startsWith("banished")));

  const shadow = await archery(["Banishing", "Shadow"]);
  await arrow(shadow.world, shadow.aria, shadow.goblin);
  // The shot's 2d6 psychic, then the goblin's d20 (a 1 fails DC 14).
  const dimmed = await rolled(shadow.world, [3, 4, 1], () => spend(shadow.world, shadow.aria, "Arcane Shot", { variant: "shadow", targetEnemyId: shadow.goblin.id }));
  assert.deepEqual(kinds(dimmed.made), ["custom", "saving_throw"]);
  holdsSave(dimmed.made[1], {
    before: "Goblin: save against the Shadow Arrow",
    ability: "wis",
    say: "shot",
    from: feature("Shadow Arrow"),
    who: asEnemy(shadow.goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 14,
    turn: dimmed.out.turnId,
    french: "Goblin : jet de sauvegarde contre Shadow Arrow",
  });

  // Seeking takes one attack of the Attack action itself, with no roll to
  // hit: no arrow first.
  const { world, aria, goblin } = await archery(["Seeking", "Shadow"]);
  // The arrow's d8, the shot's d6, then the goblin's d20 (a 1 fails DC 14).
  const { out, made } = await rolled(world, [5, 4, 1], () => spend(world, aria, "Arcane Shot", { variant: "seeking", targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["custom", "custom", "saving_throw"]);
  holdsSave(made[2], { before: "Goblin: save against the Seeking Arrow", ability: "dex", say: "shot", from: feature("Seeking Arrow"), who: asEnemy(goblin), worded: FEATURE_WORDS_VERSION, dc: 14, turn: out.turnId, french: "Goblin : jet de sauvegarde contre Seeking Arrow" });
});

// A barbarian of the Path of Wild Magic below 14th level, where two d8s
// would be rolled and a choice waited on, beside a goblin: the rage begins
// with a d8 that names the surge.
async function surging() {
  const { world, kit, heroes: [bryn], foes: { Goblin: goblin } } = await table([hero("Bryn", "barbarian", "Path of Wild Magic", 3, { abilities: scores(16), equipment: [{ name: "Greataxe", qty: 1, equipped: true }] })], [{ name: "Goblin" }]);
  kit.place(bryn.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  return { world, kit, bryn, goblin };
}

await test("a barbarian's wild surge, shadowy tendrils (use_resource Rage, the surge's d8 a 1): the creature's save is against the tendrils by the engine's own name for them, which a French and a Spanish table read in their language, in the seventh version of the words", async () => {
  const { world, bryn, goblin } = await surging();
  // The surge's d8, the tendrils' d12, the goblin's d20 (a 2 and its +1 fail
  // DC 13), then the temporary hit points' d12.
  const { out, made } = await rolled(world, [1, 5, 2, 7], () => spend(world, bryn, "Rage"));
  holdsSave(saveOf(made), {
    before: "Goblin: CON save against the tendrils",
    ability: "con",
    from: TENDRILS,
    who: asEnemy(goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 13,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de CON contre les vrilles",
    spanish: "Goblin: salvación de CON contra los zarcillos",
  });
});

await test("a barbarian's wild surge, the spirit that bursts (use_resource Rage, the surge's d8 a 3; and use_resource Wild Surge Spirit on a later turn of the rage): the creature's Dexterity save is against the spirit's burst by the engine's own name for it", async () => {
  const { world, kit, bryn, goblin } = await surging();
  // The surge's d8, the burst's d6, then the goblin's d20 (a 2 fails DC 13).
  const { out, made } = await rolled(world, [3, 4, 2], () => spend(world, bryn, "Rage"));
  holdsSave(saveOf(made), {
    before: "Goblin: DEX save against the spirit's burst",
    ability: "dex",
    from: SPIRITS_BURST,
    who: asEnemy(goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 13,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de DEX contre l’explosion de l’esprit",
    spanish: "Goblin: salvación de DES contra el estallido del espíritu",
  });
  // A fresh turn for the barbarian: the rage took this one's bonus action.
  kit.saveEncounter({ ...world.encounter(), turnBudget: null });
  // The burst's d6, then the goblin's d20 (a 2 fails DC 13).
  const again = await rolled(world, [4, 2], () => spend(world, bryn, "Wild Surge Spirit", { targetEnemyId: goblin.id }));
  holdsSave(saveOf(again.made), {
    before: "Goblin: DEX save against the spirit's burst",
    ability: "dex",
    from: SPIRITS_BURST,
    who: asEnemy(goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 13,
    turn: again.out.turnId,
    french: "Goblin : jet de sauvegarde de DEX contre l’explosion de l’esprit",
  });
});

await test("a barbarian's wild surge, the bolt of light (use_resource Rage, the surge's d8 an 8): the creature's save is against the bolt by the engine's own name for it, and the failed save blinds it", async () => {
  const { world, kit, bryn, goblin } = await surging();
  // The surge's d8, the bolt's d6, then the goblin's d20 (a 2 and its +1
  // fail DC 13).
  const { out, made } = await rolled(world, [8, 3, 2], () => spend(world, bryn, "Rage"));
  holdsSave(saveOf(made), {
    before: "Goblin: CON save against the bolt of light",
    ability: "con",
    from: BOLT_OF_LIGHT,
    who: asEnemy(goblin),
    worded: FEATURE_WORDS_VERSION,
    dc: 13,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de CON contre le trait de lumière",
    spanish: "Goblin: salvación de CON contra el rayo de luz",
  });
  assert.ok(kit.enemy(goblin.id).conditions.includes("blinded"));
});

// ---- a creature's save against a character's own feature ----

// A Monster Slayer of 11th level, who holds Magic-User's Nemesis.
const slayer = (name) => armed(name, "ranger", "Monster Slayer", 11, { abilities: { dex: 16, wis: 16 }, spellcasting: { ability: "wis", slots: slotsOf([4, 3, 3]), known: [], prepared: [], cantrips: [] } });

await test("Magic-User's Nemesis (use_resource Magic-User's Nemesis answering a creature's casting, and a teleport on record): the creature's save is against the feature as the ranger's own, \"Aria's Magic-User's Nemesis\", the ranger by their id, in the third version of the words, and a French table reads \"de Aria\"", async () => {
  const casting = await table([slayer("Aria")], [{ name: "Goblin", stats: { spells: ["Sacred Flame"] } }]);
  casting.kit.place(casting.heroes[0].id, 5, 5);
  casting.kit.place(casting.foes.Goblin.id, 5, 8);
  // The goblin's d20 (a 1 fails: its spell is wasted).
  const foiled = await rolled(casting.world, [1], () => spend(casting.world, casting.heroes[0], "Magic-User's Nemesis", { targetEnemyId: casting.foes.Goblin.id, variant: "Sacred Flame" }));
  assert.deepEqual(kinds(foiled.made), ["saving_throw"]);
  holdsSave(foiled.made[0], {
    before: "Goblin: WIS save against Aria's Magic-User's Nemesis",
    ability: "wis",
    from: feature("Magic-User's Nemesis"),
    of: asSheet(casting.heroes[0]),
    who: asEnemy(casting.foes.Goblin),
    dc: 15,
    turn: foiled.out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre Magic-User's Nemesis de Aria",
    spanish: "Goblin: salvación de SAB contra Magic-User's Nemesis de Aria",
  });

  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([slayer("Aria")], [{ name: "Goblin", stats: { spells: ["Misty Step"] } }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  const jumped = await rolled(world, [], () => world.invoke("move_token", { token: goblin.id, x: 8, y: 8, teleport: true, spell: "Misty Step" }));
  assert.deepEqual(kinds(jumped.made), []);
  // The goblin's d20 (a 1 fails: it is back where it stood).
  const { out, made } = await rolled(world, [1], () => spend(world, aria, "Magic-User's Nemesis", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Goblin: WIS save against Aria's Magic-User's Nemesis",
    ability: "wis",
    from: feature("Magic-User's Nemesis"),
    of: asSheet(aria),
    who: asEnemy(goblin),
    dc: 15,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de SAG contre Magic-User's Nemesis de Aria",
  });
  assert.deepEqual([kit.token(goblin.id).x, kit.token(goblin.id).y], [5, 8]);
});

// A druid of the Circle of the Land at 14th level, who holds Nature's
// Sanctuary.
const landDruid = (name) => caster(name, "druid", "wis", 14, [], [], { subclass: "Circle of the Land" });

await test("Nature's Sanctuary (enemy_attack by a beast at a Land druid): the beast's save is against the feature as the druid's own, and stays on record though the failed save refuses the attack", async () => {
  const { world, kit, heroes: [aria], foes: { Wolf: wolf } } = await table([landDruid("Aria")], [{ name: "Wolf", stats: { type: "beast" } }]);
  kit.place(aria.id, 5, 5);
  kit.place(wolf.id, 5, 6);
  // The wolf's d20 (a 1 fails DC 17): no attack is rolled, and the call is
  // refused, so its answer is handed back whole.
  const { out, made } = await rolled(world, [1], async () => ({ answer: await world.invoke("enemy_attack", { enemyId: wolf.id, targetCharacterId: aria.id }) }));
  assert.equal(out.answer.ok, false, "the failed save turns the attack away");
  assert.match(out.answer.error, /fails its WIS save \(DC 17\) against Aria's Nature's Sanctuary/);
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Wolf: WIS save against Aria's Nature's Sanctuary",
    ability: "wis",
    from: feature("Nature's Sanctuary"),
    of: asSheet(aria),
    who: asEnemy(wolf),
    dc: 17,
    french: "Wolf : jet de sauvegarde de SAG contre Sanctuaire de dame Nature de Aria",
    spanish: "Wolf: salvación de SAB contra Nature's Sanctuary de Aria",
  });
  assert.equal(rollHomes(made[0].id).turns.length, 1, "the save is on the turn of the call that made it");
});

// An Arcane Trickster of 17th level, who holds Spell Thief.
const trickster = (name) => hero(name, "rogue", "Arcane Trickster", 17, { abilities: { dex: 16, int: 16 }, equipment: [{ name: "Rapier", qty: 1, equipped: true }], spellcasting: { ability: "int", slots: slotsOf([4, 3, 3, 1]), prepared: [], known: [], cantrips: [] } });

await test("Spell Thief (cast_at_player by a creature, then use_resource Spell Thief): the caster's save says its casting ability by its whole name, \"Intelligence save against Aria's Spell Thief\", in a sentence of its own and the seventh version of the words, with the ability a rule reads back in its field; a French table reads \"Sagesse\" and a Spanish one \"Carisma\"", async () => {
  const cases = [
    { abilities: { int: 14 }, ability: "int", before: "Goblin: Intelligence save against Aria's Spell Thief", french: "Goblin : jet de sauvegarde de Intelligence contre Spell Thief de Aria", spanish: "Goblin: salvación de Inteligencia contra Spell Thief de Aria" },
    { abilities: { wis: 16 }, ability: "wis", before: "Goblin: Wisdom save against Aria's Spell Thief", french: "Goblin : jet de sauvegarde de Sagesse contre Spell Thief de Aria", spanish: "Goblin: salvación de Sabiduría contra Spell Thief de Aria" },
    { abilities: { cha: 16 }, ability: "cha", before: "Goblin: Charisma save against Aria's Spell Thief", french: "Goblin : jet de sauvegarde de Charisme contre Spell Thief de Aria", spanish: "Goblin: salvación de Carisma contra Spell Thief de Aria" },
  ];
  for (const { abilities, ability, before, french, spanish } of cases) {
    // The save's ability is the caster's best mental score, Intelligence
    // where they tie.
    const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([trickster("Aria")], [{ name: "Goblin", stats: { spells: ["Burning Hands"], abilities: { ...scores(10), ...abilities } } }]);
    kit.place(aria.id, 5, 5);
    kit.place(goblin.id, 5, 6);
    // The rogue's own d20 (a 1 fails), then the spell's 3d6.
    await rolled(world, [1, 4, 4, 4], () => world.invoke("cast_at_player", { characterId: aria.id, casterEnemyId: goblin.id, spell: "Burning Hands", level: 1, saveAbility: "dex", dc: 15, damage: "3d6", damageType: "fire" }));
    // The goblin's d20 (a 1 fails: the spell is undone and stolen).
    const { out, made } = await rolled(world, [1], () => spend(world, aria, "Spell Thief"));
    assert.deepEqual(kinds(made), ["saving_throw"]);
    holdsSave(made[0], { before, ability, say: "whole", from: feature("Spell Thief"), of: asSheet(aria), who: asEnemy(goblin), worded: FEATURE_WORDS_VERSION, dc: 17, turn: out.turnId, french, spanish });
  }
});

// ---- a character's save a feature has them roll ----

await test("Relentless Rage (apply_damage drops a raging barbarian, and enemy_attack drops them again): the save names the character in front and the feature after it, \"Aria: CON save, Relentless Rage\", on their sheet and for the table, in a sentence of its own and the seventh version of the words", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([armed("Aria", "barbarian", "", 11, { abilities: { str: 16, con: 14 } })], [{ name: "Goblin" }]);
  const raging = (currentHp) => world.patch(aria.id, { currentHp, deathSaves: null, conditions: ["raging"], conditionMeta: { raging: { rounds: 10 } } });
  raging(5);
  // The save's d20 (a 2 and Constitution's +2 fail DC 10).
  const fell = await rolled(world, [2], () => world.invoke("apply_damage", { characterId: aria.id, amount: 20, type: "slashing" }));
  assert.deepEqual(kinds(fell.made), ["saving_throw"]);
  holdsSave(fell.made[0], {
    before: "Aria: CON save, Relentless Rage",
    ability: "con",
    say: "with",
    from: feature("Relentless Rage"),
    who: asSheet(aria),
    worded: FEATURE_WORDS_VERSION,
    sheet: aria,
    dc: 10,
    turn: fell.out.turnId,
    french: "Aria : jet de sauvegarde de CON, Rage implacable",
    spanish: "Aria: salvación de CON, Relentless Rage",
  });
  assert.equal(rollCardLabel(fr, fell.made[0], aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de CON, Rage implacable)");
  assert.equal(world.sheet(aria.id).currentHp, 0, "the failed save lets them fall");

  // Up again and raging, the goblin beside them: the second use is against
  // DC 15.
  raging(1);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.freshRound();
  // The club's d20, its d6, then the save's d20 (a 15 and its +2 make DC 15).
  const held = await rolled(world, [16, 6, 15], () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: aria.id }));
  holdsSave(saveOf(held.made), {
    before: "Aria: CON save, Relentless Rage",
    ability: "con",
    say: "with",
    from: feature("Relentless Rage"),
    who: asSheet(aria),
    worded: FEATURE_WORDS_VERSION,
    sheet: aria,
    dc: 15,
    turn: held.out.turnId,
    french: "Aria : jet de sauvegarde de CON, Rage implacable",
  });
  assert.equal(world.sheet(aria.id).currentHp, 1, "the save made leaves them at 1");
});

await test("Strength of the Grave (apply_damage drops a Shadow Magic sorcerer): the save names the character in front and the feature after it, against 5 and the damage taken", async () => {
  const { world, heroes: [aria] } = await table([caster("Aria", "sorcerer", "cha", 5, [], [], { subclass: "Shadow Magic" })]);
  world.patch(aria.id, { currentHp: 5 });
  // The save's d20 (a 1 fails DC 15).
  const { out, made } = await rolled(world, [1], () => world.invoke("apply_damage", { characterId: aria.id, amount: 10, type: "slashing" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CHA save, Strength of the Grave",
    ability: "cha",
    say: "with",
    from: feature("Strength of the Grave"),
    who: asSheet(aria),
    worded: FEATURE_WORDS_VERSION,
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CHA, Strength of the Grave",
  });
  assert.equal(world.sheet(aria.id).currentHp, 0);
});

// ---- a failed save a feature rolls again ----

await test("Indomitable (request_roll fails a Dexterity save and then a Wisdom save against fear; use_resource Indomitable, twice): the save failed last is the one rolled again, \"Aria: WIS save, Indomitable reroll\", against the same number and with what it resisted; and when the reroll fails too, its own row, said in fields, is the save a second use finds and rolls again", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { level: 13 })]);
  // Each asked save's d20: a 3, then a 2, both short of DC 15.
  await failsSave(world, aria, "dex", 3);
  await failsSave(world, aria, "wis", 2, { against: "frightened" });
  // The first reroll's d20 (a 4 fails again).
  const first = await rolled(world, [4], () => spend(world, aria, "Indomitable"), { keep: true });
  assert.deepEqual(kinds(first.made), ["saving_throw"]);
  const reroll = {
    before: "Aria: WIS save, Indomitable reroll",
    ability: "wis",
    say: "rerolled",
    from: feature("Indomitable"),
    who: asSheet(aria),
    resists: "frightened",
    worded: FEATURE_WORDS_VERSION,
    sheet: aria,
    dc: 15,
    french: "Aria : jet de sauvegarde de SAG, relance de Inflexible",
    spanish: "Aria: salvación de SAB, nueva tirada de Indomitable",
  };
  holdsSave(first.made[0], { ...reroll, turn: first.out.turnId });
  assert.equal(rollCardLabel(fr, first.made[0], aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de SAG, relance de Inflexible)");
  assert.ok(first.made[0].total < first.made[0].dc, "the reroll did not fail");
  // The second reroll's d20 (a 19 makes it). The save failed last is now the
  // first reroll's own row: a use that read no ability of it would be
  // refused, and would not fall back on the save the GM asked.
  const second = await rolled(world, [19], () => spend(world, aria, "Indomitable"), { keep: true });
  assert.equal(second.out.result.indomitable.startsWith("The reroll succeeds (WIS 19 vs DC 15)"), true, second.out.result.indomitable);
  assert.deepEqual(kinds(second.made), ["saving_throw"]);
  holdsSave(second.made[0], { ...reroll, turn: second.out.turnId });
});

await test("Bulwark (request_roll fails an ally's Wisdom save and the fighter's; use_resource Indomitable by a Banneret): the ally rolls again too, \"Borin: WIS save, Bulwark reroll\", on the ally's own sheet", async () => {
  const { world, heroes: [aria, borin] } = await table([armed("Aria", "fighter", "Banneret", 18), fighter("Borin")]);
  // The ally's failed save first, then the fighter's: each d20 a 2.
  await failsSave(world, borin, "wis", 2, { against: "frightened" });
  await failsSave(world, aria, "wis", 2, { against: "frightened" });
  // The fighter's reroll, then the ally's: both d20s a 19.
  const { out, made } = await rolled(world, [19, 19], () => spend(world, aria, "Indomitable"), { keep: true });
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: WIS save, Indomitable reroll",
    ability: "wis",
    say: "rerolled",
    from: feature("Indomitable"),
    who: asSheet(aria),
    resists: "frightened",
    worded: FEATURE_WORDS_VERSION,
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de SAG, relance de Inflexible",
  });
  holdsSave(made[1], {
    before: "Borin: WIS save, Bulwark reroll",
    ability: "wis",
    say: "rerolled",
    from: feature("Bulwark"),
    who: asSheet(borin),
    resists: "frightened",
    worded: FEATURE_WORDS_VERSION,
    sheet: borin,
    dc: 15,
    turn: out.turnId,
    french: "Borin : jet de sauvegarde de SAG, relance de Bulwark",
    spanish: "Borin: salvación de SAB, nueva tirada de Bulwark",
  });
});

await test("an authored feature that rolls the save failed last again (use_resource Rage, request_roll fails a save, use_resource Fanatical Focus): the reroll is said by the spend's name, finds the failed save by the ability in its fields, and keeps what that save resisted, or nothing where it named nothing", async () => {
  for (const against of [undefined, "frightened"]) {
    const { world, heroes: [aria] } = await table([hero("Aria", "barbarian", "Path of the Zealot", 6, { abilities: scores(16) })]);
    // Once a rage, so the barbarian rages first.
    assert.equal((await spend(world, aria, "Rage")).ok, true, "the barbarian does not rage");
    // The asked save's d20 (a 2 fails DC 15).
    const asked = await rolled(world, [2], () => world.invoke("request_roll", { characterId: aria.id, kind: "saving_throw", ability: "wis", dc: 15, ...(against ? { against } : {}), reason: "a howl" }));
    assert.deepEqual(asked.made.map((roll) => [rollAbility(roll), rollResists(roll)]), [["wis", against]]);
    // The reroll's d20 (an 18 makes it).
    const { out, made } = await rolled(world, [18], () => spend(world, aria, "Fanatical Focus"), { keep: true });
    assert.deepEqual(kinds(made), ["saving_throw"]);
    holdsSave(made[0], {
      before: "Aria: WIS save, Fanatical Focus reroll",
      ability: "wis",
      say: "rerolled",
      from: feature("Fanatical Focus"),
      who: asSheet(aria),
      resists: against,
      worded: FEATURE_WORDS_VERSION,
      sheet: aria,
      dc: 15,
      turn: out.turnId,
      french: "Aria : jet de sauvegarde de SAG, relance de Fanatical Focus",
      spanish: "Aria: salvación de SAB, nueva tirada de Fanatical Focus",
    });
  }
});

await test("The Final Chapter and Peer Review (request_roll fails a save; use_resource The Final Chapter for the occultist's own and for another character's, use_resource Peer Review for an ally's): each reroll names the character whose save it is in front and the spend after it, on that character's sheet, and is read back as a save of its ability against what the first resisted", async () => {
  const howl = (world, who) => rolled(world, [2], () => world.invoke("request_roll", { characterId: who.id, kind: "saving_throw", ability: "wis", dc: 15, against: "frightened", reason: "a howl" }));
  const again = (who, play) => ({
    ability: "wis",
    say: "rerolled",
    from: feature(play),
    who: asSheet(who),
    resists: "frightened",
    worded: FEATURE_WORDS_VERSION,
    sheet: who,
    dc: 15,
  });

  // The occultist's own save: a 2 fails, then the reroll's d20.
  const alone = await table([genre("Aria", "occultist", 18)]);
  const failed = await howl(alone.world, alone.heroes[0]);
  assert.deepEqual(failed.made.map((roll) => [rollAbility(roll), rollResists(roll)]), [["wis", "frightened"]]);
  const own = await rolled(alone.world, [18], () => spend(alone.world, alone.heroes[0], "The Final Chapter"), { keep: true });
  assert.deepEqual(kinds(own.made), ["saving_throw"]);
  holdsSave(own.made[0], {
    ...again(alone.heroes[0], "The Final Chapter"),
    before: "Aria: WIS save, The Final Chapter reroll",
    turn: own.out.turnId,
    french: "Aria : jet de sauvegarde de SAG, relance de The Final Chapter",
    spanish: "Aria: salvación de SAB, nueva tirada de The Final Chapter",
  });

  // Another character's.
  const pair = await table([genre("Aria", "occultist", 18), fighter("Borin")]);
  await howl(pair.world, pair.heroes[1]);
  const theirs = await rolled(pair.world, [18], () => spend(pair.world, pair.heroes[0], "The Final Chapter", { targetCharacterId: pair.heroes[1].id }), { keep: true });
  assert.deepEqual(kinds(theirs.made), ["saving_throw"]);
  holdsSave(theirs.made[0], { ...again(pair.heroes[1], "The Final Chapter"), before: "Borin: WIS save, The Final Chapter reroll", turn: theirs.out.turnId, french: "Borin : jet de sauvegarde de SAG, relance de The Final Chapter" });

  // Peer Review rolls an ally's again, never its holder's own.
  const { world, heroes: [aria, borin] } = await table([genre("Aria", "parapsychologist", 6), fighter("Borin")]);
  await howl(world, borin);
  const { out, made } = await rolled(world, [18], () => spend(world, aria, "Peer Review", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], { ...again(borin, "Peer Review"), before: "Borin: WIS save, Peer Review reroll", turn: out.turnId, french: "Borin : jet de sauvegarde de SAG, relance de Peer Review" });
});

// ---- a feature's checks ----

await test("a feature's contest of one skill against another's (use_resource Insightful Fighting): the character's side names them in front, says the creature's skill and whose it is, and writes its own skill's id after, \"Aria: Insight against Goblin's Deception: insight\"; the creature's side names the creature and is on no sheet, for the table; a French table reads both skills in French, and a Spanish one by the names a Spanish sheet shows", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "rogue", "Inquisitive", 9, { abilities: scores(16) })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The rogue's d20, then the goblin's (a 2): she reads it.
  const { out, made } = await rolled(world, [18, 2], () => spend(world, aria, "Insightful Fighting", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["skill_check", "skill_check"]);
  // In the order made: hers, then its.
  holdsCheck(made[0], {
    before: "Aria: Insight against Goblin's Deception: insight",
    skill: "insight",
    check: { say: "against_skill", from: bySkill("deception"), of: asEnemy(goblin), who: asSheet(aria), tail: true },
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Perspicacité contre Tromperie de Goblin : Perspicacité",
    spanish: "Aria: Insight contra Deception de Goblin: Insight",
  });
  assert.equal(rollCardLabel(fr, made[0], aria.name), "Aria · Test de compétence (Perspicacité contre Tromperie de Goblin : Perspicacité)");
  holdsCheck(made[1], {
    before: "Goblin: Deception against Aria's Insight",
    skill: "deception",
    check: { say: "against_skill", from: bySkill("insight"), of: asSheet(aria), who: asEnemy(goblin) },
    turn: out.turnId,
    french: "Goblin : Tromperie contre Perspicacité de Aria",
    spanish: "Goblin: Deception contra Insight de Aria",
  });
  assert.equal(rollCardLabel(fr, made[1], undefined), "Test de compétence (Goblin : Tromperie contre Perspicacité de Aria)");
  assert.ok(kit.enemy(goblin.id).conditions.includes("insightful fighting"));
});

await test("the same contest by a row that names other skills (use_resource Panache): Persuasion against the creature's Insight, each side said with the skills its row gives", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "rogue", "Swashbuckler", 9, { abilities: scores(16) })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The rogue's d20, then the goblin's (a 2): it is goaded.
  const { out, made } = await rolled(world, [18, 2], () => spend(world, aria, "Panache", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["skill_check", "skill_check"]);
  holdsCheck(made[0], {
    before: "Aria: Persuasion against Goblin's Insight: persuasion",
    skill: "persuasion",
    check: { say: "against_skill", from: bySkill("insight"), of: asEnemy(goblin), who: asSheet(aria), tail: true },
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Persuasion contre Perspicacité de Goblin : Persuasion",
  });
  holdsCheck(made[1], {
    before: "Goblin: Insight against Aria's Persuasion",
    skill: "insight",
    check: { say: "against_skill", from: bySkill("persuasion"), of: asSheet(aria), who: asEnemy(goblin) },
    turn: out.turnId,
    french: "Goblin : Perspicacité contre Persuasion de Aria",
  });
  assert.ok(kit.enemy(goblin.id).conditions.includes("goaded"));
});

const CHA_SKILLS = ["persuasion", "deception", "intimidation", "performance"];

await test("a failed Charisma check a feature rolls again (request_roll fails a Persuasion check, and a bare Charisma check; use_resource Grease the Wheels): the failed check is found by its skill, or with none by its ability, and the reroll says the feature and writes the skill's id or the ability's after it, \"Grease the Wheels reroll: persuasion\", against the same number", async () => {
  const bribe = await table([genre("Aria", "fixer", 1)]);
  // The check's d20 (a 2 fails DC 15).
  const refused = await rolled(bribe.world, [2], () => bribe.world.invoke("request_roll", { characterId: bribe.heroes[0].id, kind: "skill_check", skill: "persuasion", dc: 15, reason: "the bribe" }));
  assert.equal(rollSkill(refused.made[0], CHA_SKILLS), "persuasion");
  // The reroll's d20.
  const greased = await rolled(bribe.world, [18], () => spend(bribe.world, bribe.heroes[0], "Grease the Wheels"), { keep: true });
  assert.deepEqual(kinds(greased.made), ["skill_check"]);
  holdsCheck(greased.made[0], {
    before: "Grease the Wheels reroll: persuasion",
    skill: "persuasion",
    check: { say: "rerolled", from: feature("Grease the Wheels"), tail: true },
    sheet: bribe.heroes[0],
    dc: 15,
    turn: greased.out.turnId,
    french: "relance de Grease the Wheels : Persuasion",
    spanish: "nueva tirada de Grease the Wheels: Persuasion",
  });
  assert.equal(rollCardLabel(fr, greased.made[0], "Aria"), "Aria · Test de compétence (relance de Grease the Wheels : Persuasion)");

  // A bare Charisma check: no skill on it, so it is taken by its ability.
  const { world, heroes: [aria] } = await table([genre("Aria", "fixer", 1)]);
  const failed = await rolled(world, [2], () => world.invoke("request_roll", { characterId: aria.id, kind: "ability_check", ability: "cha", dc: 15, reason: "the room" }));
  assert.deepEqual([failed.made[0].kind, rollSkill(failed.made[0], CHA_SKILLS), rollAbility(failed.made[0], ["cha"])], ["ability_check", null, "cha"]);
  const { out, made } = await rolled(world, [18], () => spend(world, aria, "Grease the Wheels"), { keep: true });
  assert.deepEqual(kinds(made), ["ability_check"]);
  holdsCheck(made[0], {
    before: "Grease the Wheels reroll: cha",
    kind: "ability_check",
    ability: "cha",
    check: { say: "rerolled", from: feature("Grease the Wheels"), tail: true },
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "relance de Grease the Wheels : CHA",
    spanish: "nueva tirada de Grease the Wheels: CAR",
  });
});

await test("a failed Deception or Persuasion check a feature rolls again (request_roll fails a Persuasion check; use_resource Silver Tongue): the failed check is found by its skill, and the reroll says the feature, \"Silver Tongue reroll: persuasion\", and is itself read back as a check of that skill", async () => {
  const { world, heroes: [aria] } = await table([genre("Aria", "grifter", 1)]);
  // The check's d20 (a 2 fails DC 15).
  const failed = await rolled(world, [2], () => world.invoke("request_roll", { characterId: aria.id, kind: "skill_check", skill: "persuasion", dc: 15, reason: "the pitch" }));
  assert.equal(rollSkill(failed.made[0], ["deception", "persuasion"]), "persuasion");
  // The reroll's d20.
  const { out, made } = await rolled(world, [18], () => spend(world, aria, "Silver Tongue"), { keep: true });
  assert.equal(out.result.reroll, "Silver Tongue: the Persuasion check is rolled again, 20 against DC 15: it succeeds.");
  assert.deepEqual(kinds(made), ["skill_check"]);
  holdsCheck(made[0], {
    before: "Silver Tongue reroll: persuasion",
    skill: "persuasion",
    check: { say: "rerolled", from: feature("Silver Tongue"), tail: true },
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "relance de Silver Tongue : Persuasion",
  });
  assert.equal(rollSkill(made[0], ["deception", "persuasion"]), "persuasion");
});

await test("a check a feature rolls under its own name (use_resource Grapnel Trip): \"Grapnel Ace: athletics\", the feature and the skill's id after it, and a French table reads the skill in French", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([genre("Aria", "aeronaut", 15)], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 9, 5);
  // The aeronaut's d20, then the goblin's Strength d20, kept on no row.
  const { out, made } = await rolled(world, [18, 2], () => spend(world, aria, "Grapnel Trip", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["skill_check"]);
  holdsCheck(made[0], {
    before: "Grapnel Ace: athletics",
    skill: "athletics",
    check: { say: "feature", from: feature("Grapnel Ace"), tail: true },
    sheet: aria,
    turn: out.turnId,
    french: "Grapnel Ace : Athlétisme",
    spanish: "Grapnel Ace: Athletics",
  });
  assert.equal(rollCardLabel(fr, made[0], aria.name), "Aria · Test de compétence (Grapnel Ace : Athlétisme)");
  assert.ok(kit.enemy(goblin.id).conditions.includes("prone"));
});

await test("the Rite of Severance (use_resource Rite of Severance for a possessed ally, out of a fight and in one): \"Rite of Severance: Wisdom, with advantage: wis\", the ability by its whole name inside the sentence and by its id after it, which a French table reads as \"Sagesse, avec avantage : SAG\"", async () => {
  const quiet = await table([genre("Aria", "exorcist", 15), fighter("Borin")]);
  // The possession is set on the sheet, since no tool of the suite's lays
  // one.
  quiet.world.patch(quiet.heroes[1].id, { conditions: ["possessed"], conditionMeta: {} });
  // The exorcist's two d20s (advantage: the 18 is kept), then the entity's,
  // kept on no row.
  const severed = await rolled(quiet.world, [18, 3, 2], () => spend(quiet.world, quiet.heroes[0], "Rite of Severance", { targetCharacterId: quiet.heroes[1].id }));
  assert.deepEqual(kinds(severed.made), ["ability_check"]);
  const rite = {
    before: "Rite of Severance: Wisdom, with advantage: wis",
    kind: "ability_check",
    ability: "wis",
    check: { say: "feature_advantage", from: feature("Rite of Severance"), tail: true },
    french: "Rite of Severance : Sagesse, avec avantage : SAG",
    spanish: "Rite of Severance: Sabiduría, con ventaja: SAB",
  };
  holdsCheck(severed.made[0], { ...rite, sheet: quiet.heroes[0], turn: severed.out.turnId });
  assert.equal(rollCardLabel(fr, severed.made[0], "Aria"), "Aria · Test de caractéristique (Rite of Severance : Sagesse, avec avantage : SAG)");
  assert.deepEqual(quiet.world.sheet(quiet.heroes[1].id).conditions, []);

  // In a fight, the possessor a creature of it.
  const { world, kit, heroes: [aria, borin], foes: { Ghost: ghost } } = await table([genre("Aria", "exorcist", 15), fighter("Borin")], [{ name: "Ghost" }]);
  kit.place(aria.id, 5, 5);
  kit.place(borin.id, 6, 5);
  world.patch(borin.id, { conditions: ["possessed"], conditionMeta: { possessed: { source: ghost.id } } });
  // The exorcist's two d20s, then the ghost's.
  const { out, made } = await rolled(world, [18, 3, 10], () => spend(world, aria, "Rite of Severance", { targetCharacterId: borin.id }));
  assert.deepEqual(kinds(made), ["ability_check"]);
  holdsCheck(made[0], { ...rite, sheet: aria, turn: out.turnId });
});

// ---- the readers of stored rolls ----

await test("legendary_resist after a legendary creature fails a feature's save (use_resource Channel Divinity, variant radiance of the dawn, then legendary_resist): the failure the fight keeps for it is the save's sentence in English, made from its fields, and the tool answers with that sentence, once", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([dawn()], [{ name: "Goblin", stats: { traits: ["Legendary Resistance (3/Day): If the creature fails a saving throw, it can choose to succeed instead."] } }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // A fight gives a pool only to a creature whose block was legendary as it
  // opened, and the table's creatures get their stats after: the pool is set
  // on the fight's own row.
  const encounter = world.encounter();
  saveEncounter({ ...encounter, legendary: { ...encounter.legendary, pools: { ...encounter.legendary.pools, [goblin.id]: { actions: 0, resistances: 3 } } } });
  // The 2d10, then the goblin's d20 (a 1 fails). The area lays no condition,
  // so the server spends no resistance of its own and the failure is kept.
  const { made } = await rolled(world, [5, 5, 1], () => spend(world, aria, "Channel Divinity", { variant: "radiance of the dawn" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  assert.equal(made[1].detail, "Goblin: CON save against Radiance of the Dawn");
  assert.equal(makesWords(made[1].parts), true);
  assert.equal(world.encounter().legendary.pools[goblin.id].resistances, 3);
  assert.equal(world.encounter().legendary.failedSave.detail, "Goblin: CON save against Radiance of the Dawn");
  // No dice.
  const resisted = await rolled(world, [], () => world.invoke("legendary_resist", { enemyId: goblin.id }), { keep: true });
  assert.equal(resisted.out.result.save, "Goblin: CON save against Radiance of the Dawn");
  assert.equal(resisted.out.result.remaining, 2);
  assert.deepEqual(resisted.made, [], "legendary_resist stores no roll");
  // One failure is answered once.
  assert.equal((await world.invoke("legendary_resist", { enemyId: goblin.id })).ok, false);
});

await test("Lucky Footwork's reader and a feature's save that waits on its card (request_roll fails a Dexterity save; use_resource Indomitable falls 3 short): the reroll waits on a card whose sentence is the one the site wrote before, the reader finds the save's ability in the card's fields and offers the d4, and the roll that lands from the card is the same save", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { level: 9, race: "rabbitfolk" })]);
  // The suite's sheet takes no trait from its race: the trait is set on it.
  world.patch(aria.id, { features: [...world.sheet(aria.id).features.filter((entry) => entry.name !== "Lucky Footwork"), { name: "Lucky Footwork", source: "race" }] });
  // The asked save's d20: a 3, too far short of DC 15 for a d4 to carry, so
  // it does not wait.
  await failsSave(world, aria, "dex", 3);
  // The reroll's d20: a 12, 3 short.
  const { out, made } = await rolled(world, [12], () => spend(world, aria, "Indomitable"), { keep: true });
  assert.equal(out.result?.parked, true, "the reroll did not wait");
  assert.deepEqual(kinds(made), [], "a roll was stored while its card waits");
  const [card, ...others] = listOpenPendingRolls(world.campaignId);
  assert.ok(card && !others.length, "one card waits");
  assert.deepEqual([card.kind, card.parkedFor, card.characterId, card.dc], ["saving_throw", "after_roll", aria.id, 15]);
  assert.equal(card.detail, "Aria: DEX save, Indomitable reroll");
  assert.deepEqual(card.parts, { used: byAbility("dex"), save: { say: "rerolled", from: feature("Indomitable"), who: asSheet(aria) }, worded: FEATURE_WORDS_VERSION });
  // The rule reads the save's ability from the card's fields.
  assert.equal(rollAbility(card), "dex");
  assert.ok(card.thrown.options.some((option) => option.id === "lucky_footwork"), "the card as thrown does not offer Lucky Footwork");
  assert.ok(optionsForPending(card, card.thrown.outcome).some((option) => option.id === "lucky_footwork"), "the card read again does not offer Lucky Footwork");
  // The same card as a release older than a door's fields dealt it, still
  // waiting across an upgrade: a sentence, and fields that are empty or
  // none. It is read by its words.
  for (const parts of [{}, null]) {
    assert.ok(optionsForPending({ ...card, parts }, card.thrown.outcome).some((option) => option.id === "lucky_footwork"), `a card with ${parts ? "empty" : "no"} fields does not offer Lucky Footwork by its sentence`);
  }

  // The player takes it: the d4 (a 3) carries the save.
  const route = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]/after-roll");
  const known = new Set(listRecentRolls(world.campaignId, 200).map((roll) => roll.id));
  world.clearDice();
  world.diceLog();
  world.dice(3);
  world.signIn({ id: card.userId });
  const answered = await call(route, "POST", { use: "lucky_footwork" }, { campaignId: world.campaignId, pendingRollId: card.id });
  assert.equal(answered.status, 200, JSON.stringify(answered.json).slice(0, 300));
  await settleQueue(world.campaignId);
  assert.equal(world.clearDice(), 0, "the d4 was not rolled");
  assert.equal(world.diceLog().filter((die) => !die.forced).length, 0, "a die the case did not name was rolled");
  const landed = listRecentRolls(world.campaignId, 200).filter((roll) => !known.has(roll.id));
  assert.deepEqual(landed.map((roll) => [roll.kind, roll.detail, roll.characterId, roll.dc, roll.total, rollAbility(roll)]), [["saving_throw", "Aria: DEX save, Indomitable reroll", aria.id, 15, 15, "dex"]]);
  assert.deepEqual(landed[0].parts.save, { say: "rerolled", from: feature("Indomitable"), who: asSheet(aria) });
  assert.equal(rollCardLabel(fr, landed[0], aria.name).startsWith("Aria · Jet de sauvegarde (jet de sauvegarde de DEX, relance de Inflexible"), true, rollCardLabel(fr, landed[0], aria.name));
});

// ---- a creature the table has not seen ----

await test("a creature the GM keeps off the board that rolls a feature's save (use_resource Celestial Revelation, variant necrotic shroud, with a hidden creature and a seen one in reach): on record the save names it, and the lead of a table the AI runs, who reads the GM's dice, is sent it as \"someone unseen's\", with neither its name nor its id, on a reload and by GET /rolls; a creature the table sees whose name holds the hidden one's keeps its own", async () => {
  const { world, kit, heroes: [aria], foes: { Bandit: bandit, "Bandit Captain": captain } } = await table([fighter("Aria", { race: "aasimar", abilities: { str: 16, cha: 14 } })], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  kit.place(aria.id, 5, 5);
  kit.place(bandit.id, 5, 6);
  kit.place(captain.id, 6, 5);
  setTokenHidden(kit.token(bandit.id).id, true);
  // Each creature's d20 (a 1 fails).
  const { made } = await rolled(world, [1, 1], () => spend(world, aria, "Celestial Revelation", { variant: "necrotic shroud" }));
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw"]);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  const byWho = (rolls, kind, name) => rolls.find((roll) => roll.kind === "saving_throw" && roll.parts?.save?.who?.kind === kind && (name === undefined || roll.parts.save.who.name === name));

  // On record the save names its creature, for the seats owed it.
  const hidden = byWho(made, "enemy", "Bandit");
  holdsSave(hidden, { before: "Bandit: CHA save against Necrotic Shroud", ability: "cha", from: feature("Necrotic Shroud"), who: asEnemy(bandit), dc: 13, french: "Bandit : jet de sauvegarde de CHA contre Necrotic Shroud" });

  // The lead of a table the AI runs steers the story and reads the GM's
  // dice, and does not see the whole map.
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.deepEqual([caps.steersStory, caps.fullMap], [true, false]);
  const unseen = (rolls, where) => {
    assert.equal(leaks(rolls), false, `${where}: a roll names the hidden creature`);
    const save = byWho(rolls, "unseen");
    assert.ok(save, `${where}: no save is sent as someone unseen's`);
    assert.equal(save.id, hidden.id, `${where}: the save sent as someone unseen's is another's`);
    assert.equal(save.detail, "Someone unseen: CHA save against Necrotic Shroud", `${where}: the save's sentence`);
    assert.deepEqual(save.parts, { used: byAbility("cha"), save: { say: "against", from: feature("Necrotic Shroud"), who: { kind: "unseen" } }, worded: CAST_WORDS_VERSION }, `${where}: the save's parts`);
    assert.equal(rollCardLabel(fr, save, undefined), "Jet de sauvegarde (Quelqu’un hors de vue : jet de sauvegarde de CHA contre Necrotic Shroud)", `${where}: a French table's card`);
    assert.equal(rollCardLabel(es, save, undefined), "Tirada de salvación (Alguien fuera de la vista: salvación de CAR contra Necrotic Shroud)", `${where}: a Spanish table's card`);
    // The captain, whom the table sees, is still the captain.
    const seen = byWho(rolls, "enemy", "Bandit Captain");
    assert.ok(seen, `${where}: the creature the table sees was taken for the hidden one`);
    assert.equal(seen.detail, "Bandit Captain: CHA save against Necrotic Shroud", `${where}: the seen creature's sentence`);
    assert.deepEqual(seen.parts.save.who, asEnemy(captain), `${where}: the seen creature's own name and id`);
  };
  // What a page's first load hands the lead.
  const visible = listRollsVisibleTo(world.campaignId, caps, [aria.id], 40);
  assert.equal(leaks(visible), true, "the rolls on record do not name the creature");
  unseen(hiddenFromSeat(world.campaignId, caps.fullMap, visible), "a reload");
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  // And GET /rolls.
  world.signIn({ id: world.owner.id });
  const got = await call(await world.route("campaigns/[campaignId]/rolls"), "GET", undefined, { campaignId: world.campaignId });
  assert.equal(got.status, 200, JSON.stringify(got.json).slice(0, 200));
  unseen(got.json.rolls, "GET /rolls");
  // What the table's own log keeps of a GM's row says no more: its sentence
  // with the creature out of it, and no fields.
  const logged = tablePayloadFor(world.campaignId, "roll_result", { roll: hidden, source: "digital" }).roll;
  assert.equal(logged.detail, "Someone unseen: CHA save against Necrotic Shroud");
  assert.equal(leaks(logged), false, "the table's log names the hidden creature");
});

await test("a hidden creature's save against a character's own feature (use_resource Mortal Bulwark, then pc_attack hits a hidden fiend; enemy_attack by a hidden beast at a Land druid): the lead is sent \"Someone unseen: CHA save against Aria's Mortal Bulwark (banished on a failure)\", the character whose feature it is still named and the note kept, and a French table reads it so", async () => {
  // A second creature keeps the fight on once the fiend is banished: outside
  // a fight nobody is unseen.
  const { world, kit, heroes: [aria], foes: { Quasit: quasit } } = await table([watcher("Aria")], [{ name: "Quasit", stats: { type: "fiend" } }, { name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(quasit.id, 5, 6);
  await rolled(world, [], () => spend(world, aria, "Mortal Bulwark"));
  setTokenHidden(kit.token(quasit.id).id, true);
  // Two d20s, the longsword's d8, Improved Divine Smite's d8, then the
  // hidden quasit's d20 (a 1 fails DC 19).
  const { made } = await rolled(world, [15, 15, 4, 4, 1], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: quasit.id }));
  const save = saveOf(made);
  assert.equal(save.detail, "Quasit: CHA save against Aria's Mortal Bulwark (banished on a failure)");
  assert.ok(world.encounter(), "the fight ended with the fiend");
  const caps = capsFor(world.campaign(), world.owner.id);
  const sentTo = (campaignId, heroId, row) => hiddenFromSeat(campaignId, caps.fullMap, listRollsVisibleTo(campaignId, caps, [heroId], 40)).find((roll) => roll.id === row.id);
  const mine = sentTo(world.campaignId, aria.id, save);
  assert.equal(mine.detail, "Someone unseen: CHA save against Aria's Mortal Bulwark (banished on a failure)");
  assert.deepEqual(mine.parts, { used: byAbility("cha"), save: { say: "against", from: feature("Mortal Bulwark"), of: asSheet(aria), who: { kind: "unseen" } }, notes: BANISHED, worded: FEATURE_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, mine, undefined), "Jet de sauvegarde (Quelqu’un hors de vue : jet de sauvegarde de CHA contre Mortal Bulwark de Aria (banni en cas d’échec))");
  assert.equal(JSON.stringify(mine).includes(quasit.id) || JSON.stringify(mine).includes("Quasit"), false, "the save sent names the hidden creature");

  const wild = await table([landDruid("Aria")], [{ name: "Wolf", stats: { type: "beast" } }]);
  wild.kit.place(wild.heroes[0].id, 5, 5);
  wild.kit.place(wild.foes.Wolf.id, 5, 6);
  setTokenHidden(wild.kit.token(wild.foes.Wolf.id).id, true);
  // The hidden wolf's d20 (a 1 fails).
  const turned = await rolled(wild.world, [1], async () => ({ answer: await wild.world.invoke("enemy_attack", { enemyId: wild.foes.Wolf.id, targetCharacterId: wild.heroes[0].id }) }));
  assert.equal(turned.out.answer.ok, false);
  assert.equal(saveOf(turned.made).detail, "Wolf: WIS save against Aria's Nature's Sanctuary");
  const theirs = sentTo(wild.world.campaignId, wild.heroes[0].id, saveOf(turned.made));
  assert.equal(theirs.detail, "Someone unseen: WIS save against Aria's Nature's Sanctuary");
  assert.deepEqual(theirs.parts.save, { say: "against", from: feature("Nature's Sanctuary"), of: asSheet(wild.heroes[0]), who: { kind: "unseen" } });
  assert.equal(rollCardLabel(fr, theirs, undefined), "Jet de sauvegarde (Quelqu’un hors de vue : jet de sauvegarde de SAG contre Sanctuaire de dame Nature de Aria)");
});

await finish();
