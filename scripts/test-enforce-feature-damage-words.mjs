// The fifth family, fifth part: a feature's damage, each through its own
// door (issue #1064, step 2).
//
// The damage a feature deals writes no sentence any more: what a class
// feature, a feat, a species' gift, a reaction or a spend rolls onto a
// creature, onto everyone it catches or onto its own holder, a caught
// missile thrown back, a blade's coat of poison, and what a character
// improvised. The site says what the roll is in fields
// (src/lib/roll-parts.ts featureParts, featureOnParts, namedAfter, and
// dieParts with dieSaid where the sentence is more than the feature and whom
// it strikes), the door stores the English sentence built from them, and a
// card is worded from the fields in the reader's language
// (src/lib/roll-words.ts). Each case runs a real call and holds the roll it
// stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words, and are these and nothing more: what was
//     used, whom, and "vs" or "on" between them, in the first version of the
//     words, which every build reads ("Quivering Palm vs Goblin", "Explosive
//     Fury", "Catalyst Stone on Goblin"); or a die's sentence, in the ninth
//     version where it says nothing new ("Aria: Necrotic Husk") and the
//     eleventh where it is one of the eight added with this part (onto,
//     hit_harder, hit_harder_on, critical_dice, backlash, ends, ends_inside,
//     brambles_moving), with whom the damage lands on as the roll's targets;
//   - who it is recorded for and whose roll it is are who they were before:
//     the feature's holder on their own sheet, a steel defender on its own,
//     a critical's dice on the sheet of the character struck as the
//     creature's roll; damage, or the attack of a missile thrown back; for
//     the table, against no number, and on the turn of the call that made
//     it;
//   - a French table's card reads in French, and here and there a Spanish
//     and a German one in theirs. A feature or a poison of the engine's own
//     reads by its name in the reader's language where it has one
//     (roll-note-lines.ts), and as written where it has none.
//
// The sites, each by the real call that reaches it (a GM's tool through the
// console's door, a turn passing, or the player's own End Turn):
//   - a feature and whom it strikes: Quivering Palm
//     (srd-feature-spends.ts), Hurl Through Hell and a blade's coat of
//     poison (attack-onhit.ts), a missile caught and thrown back, its attack
//     and its damage (reaction-tools.ts), a reaction that strikes back
//     (authored-reactions.ts), a spend's damage on one creature
//     (authored-spend-effects.ts damageDice, by Hand of Harm), what a held
//     feature deals whoever hits its holder, Flames of Phlegethos and Order's
//     Wrath (authored-hooks.ts), an aura's damage as a creature's turn
//     starts (authored-turns.ts), a drake's Infused Strikes and a steel
//     defender's Deflect Attack (summon-reactions.ts), and a medium's
//     procession (genre-b-mystery-spends.ts);
//   - a feature alone: Explosive Fury (mt-mr-dragon.ts), Overchannel's price
//     (caster-features.ts), Searing Vengeance (searing-vengeance.ts), a
//     counter's one roll for every creature caught (counter-saves.ts), a
//     spend's area (authored-spend-effects.ts), a wild surge's burst
//     (ar-ws-wild-surge.ts), Bleeding Power's price
//     (genre-a-horror-casts.ts), a whirl with the weapon in hand after it
//     (genre-a-cyberpunk-spends.ts), and what a character improvised, in the
//     player's own words (improvise.ts);
//   - what a feature adds to a spell that landed, "on" its creature
//     (genre-a-cyberpunk-spell-hits.ts, genre-b-spell-hits.ts);
//   - a die's sentence: Counter-Intrusion (genre-a-cyberpunk-defenses.ts)
//     and The Crown Descends (genre-cc-a-turns.ts), Violent Attraction on a
//     character's hit and on a creature's (arcane-triggered.ts), the dice a
//     hit made into a critical rolls again (critical-raise.ts), Overcharge's
//     backlash (genre-b-spell-hits.ts), Full Throttle ending
//     (genre-b-steampunk-ends.ts), a spirit whose turn ends inside a
//     creature (spirit-projection.ts), the Grasping Arrow's brambles
//     (mt-fb-arrow-riders.ts) and Necrotic Husk (reaction-counters.ts);
//   - a creature the GM keeps off the board: a seat that does not see the
//     whole map is sent a feature's damage on it as on "someone unseen",
//     with neither its name nor its id.
//
// Not driven here:
//   - Mote of Potential's own roll (authored-mote.ts): the burst deals what
//     the mote's die showed on the attack roll that spent it, and rolls a
//     die of its own only where the attack's dice did not keep that apart,
//     which no attack this suite can make does;
//   - a counter's damage on the creature just hit (counter-saves.ts
//     resolveCounterHit): its one row, Fury of the Small, deals the goblin's
//     level, a number with no dice, and the door stores no roll of one;
//   - Neural Spike, the same call as Lethal Payload below with a row that
//     deals a modifier and no dice; and either feature on a spell that rolls
//     to hit, whose die is rolled inside the spell's own damage;
//   - Violent Attraction on a trap's hit, the same call as on a creature's
//     with a source's record;
//   - a feature whose character has left the table (roll-card.ts
//     castersWordedDamage with no caster), which goes through the door of a
//     roll nobody made.
// scripts/test-roll-words.mjs holds every one of these sentences word for
// word, the ones above too.
//
// Every stat block here is written out and set by hand, and every class,
// feat, feature and spell is one the bundled rules know, so the suite reads
// the same with and without a content pack.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-feature-damage-words");

const { CUSTOM_CLASS_FEATURES } = await import("../src/lib/classes/index.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { summonsOf } = await import("../src/lib/dm/summon-store.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { DICE_WORDS_VERSION, FEATURE_DICE_VERSION, makesWords, rollSentence, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const reader = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const fr = reader("fr");
const es = reader("es");
const de = reader("de");

// The three versions a feature's damage is made in, by their numbers: rows
// are never rewritten, so a number that moved would strand the ones already
// stored.
assert.deepEqual([WORDS_VERSION, DICE_WORDS_VERSION, FEATURE_DICE_VERSION], [1, 9, 11]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
// A hero of a class and a subclass at a level: the sheet's features come
// from those, so nothing is granted by hand unless the case says so.
const hero = (name, cls, subclass, level, more = {}) => ({ name, class: cls, subclass, level, maxHp: 300, proficiencies: TRAINED, ...more });
// The same with a longsword in hand.
const armed = (name, cls, subclass, level, more = {}) => hero(name, cls, subclass, level, { equipment: GEAR, ...more });
// Every score the same.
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
// The cantrips a genre caster's case casts, with the pouch a spell's
// materials come from.
const cantrips = (ability, ...names) => ({ equipment: [...GEAR, { name: "Component Pouch", qty: 1 }], spellcasting: { ability, slots: { 1: { max: 4, used: 0 } }, known: [], prepared: [], cantrips: names } });

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so nothing a case rolled, spent or laid
// reaches the next: the heroes by the sheets given, and a fight of creatures
// by name, each with the dummy's numbers (saves STR +1, CON +1, the others
// +0, and a club at +4 for 1d6+2) and what the case adds to its stat block,
// on an open floor with nobody beside anybody. The first hero holds the
// floor, the others follow in the order given, then the creatures. The
// creatures come back by their names. With no creatures there is no fight.
// `early`: what a case needs done before initiative is rolled, since a
// creature called to a character's side takes its place in the order as the
// fight opens.
async function table(heroes, creatures = [], { early } = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const kit = await combatKit(world);
  const sheets = heroes.map((entry) => world.addHero(entry));
  if (early) {
    await early(world, sheets);
  }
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

// A player's spend and a player's reaction, as the GM's console makes them.
const spend = (world, sheet, resource, args = {}) => world.invoke("use_resource", { characterId: sheet.id, resource, ...args });
const react = (world, sheet, feature, args = {}) => world.invoke("use_reaction", { characterId: sheet.id, feature, ...args });
// A character's attack on a creature, with the weapon in hand where none is
// named.
const strikes = (world, sheet, enemy, args = {}) => world.invoke("pc_attack", { characterId: sheet.id, targetEnemyId: enemy.id, ...args });
// A creature's club on a character, on the creature's own turn: the d20 (a
// 16 is 20 with its +4, through any AC here), the club's d6, then whatever
// the hit sets off. What is on record stays there for the reaction that
// answers the hit.
const club = (world, kit, enemy, target, more = []) => {
  kit.enemyTurn(enemy.id);
  kit.freshRound();
  return rolled(world, [16, 4, ...more], () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target.id }), { keep: true });
};
// The player's own End Turn, until the order comes back to the character:
// the creatures' turns between are handed on unplayed.
function roundTo(world, kit, sheet) {
  for (let step = 0; step < 12 && kit.current().characterId !== sheet.id; step += 1) {
    assert.ok(kit.endTurn(world.sheet(kit.current().characterId).userId));
  }
  assert.equal(kit.current().characterId, sheet.id, "the order never came back to the character");
}

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);
// The one roll of a kind a call stored under a sentence, where it stores
// other rolls beside it.
const oneOf = (made, detail, kind = "damage") => {
  const found = made.filter((roll) => roll.kind === kind && roll.detail === detail);
  assert.equal(found.length, 1, `${found.length} rolls of ${kind} say "${detail}": ${made.map((roll) => `${roll.kind} "${roll.detail}"`).join(", ")}`);
  return found[0];
};

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// ---- what a feature's damage says ----

// A feature by the name its row or its code gives it: it has no key.
const feature = (name) => ({ kind: "feature", name });
// A feature's damage on one creature, "Quivering Palm vs Goblin": what was
// used, whom, and "vs" between them, in the first version of the words.
// `used`: what its site says it is where that is no feature.
const versus = (name, target, used = feature(name)) => ({ used, targets: [target], aim: "vs", worded: WORDS_VERSION });
// One roll for everyone a feature catches, or what it costs its holder: the
// feature and nobody, "Explosive Fury".
const alone = (name, used = feature(name)) => ({ used, targets: [], aim: "vs", worded: WORDS_VERSION });
// What a feature adds to a spell that landed, "Catalyst Stone on Goblin".
const landed = (name, target) => ({ used: feature(name), targets: [target], aim: "on", worded: WORDS_VERSION });
// A die's sentence of the eleventh version: how it is said and what it
// names, and whom the damage lands on where the sentence names them.
const die = (said, targets = []) => ({ die: said, ...(targets.length ? { targets } : {}), worded: FEATURE_DICE_VERSION });

// The eight sentences added with this part, written out as the dictionaries
// key them, each held to its French line: a card that fell back on English
// would hold nothing of it.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
assert.equal(says("fr", "{source}: {target}", { source: "X", target: "Y" }), "X : Y");
assert.equal(says("fr", "{thing}: {owner}'s hit", { thing: "X", owner: "Y" }), "X : le coup de Y");
assert.equal(says("fr", "{thing}: {owner}'s hit on {target}", { thing: "X", owner: "Y", target: "Z" }), "X : le coup de Y sur Z");
assert.equal(says("fr", "{source}: the critical's dice", { source: "X" }), "X : les dés du coup critique");
assert.equal(says("fr", "{source} backlash", { source: "X" }), "contrecoup de X");
assert.equal(says("fr", "{source} ends", { source: "X" }), "fin de X");
assert.equal(says("fr", "the turn ends inside {source}", { source: "X" }), "le tour s’achève à l’intérieur de X");
assert.equal(says("fr", "the Grasping Arrow's brambles as it moves"), "les ronces de Grasping Arrow pendant son déplacement");

// What a card says a roll's kind is.
const LABEL = { attack: "Attack roll", damage: "Damage" };
// A card: its roller's name in front, the roll's kind, and its words in
// brackets.
const cardIn = (locale, kind, by, words) => `${by.name} · ${translate(locale, LABEL[kind])} (${words})`;
// A feature and whom it strikes on a French card: "c/" where the sentence
// says "vs" and "sur" where it says "on", the feature by its French name where it has one.
// What a player typed reads as stored.
const NAMED_FR = {
  "Basic poison": "Poison standard",
  "Breath Weapon": "Souffle",
  "Dread Lord": "Seigneur de l’effroi",
  "Hurl Through Hell": "Traversée des enfers",
  Overchannel: "Surcharge magique",
};
function inFrench(parts, before) {
  if (!parts.used || !parts.targets.length) {
    return NAMED_FR[before] ?? before;
  }
  const [english, french] = parts.aim === "on" ? [" on ", " sur "] : [" vs ", " c/ "];
  const at = before.lastIndexOf(english);
  const name = before.slice(0, at);
  return `${NAMED_FR[name] ?? name}${french}${before.slice(at + english.length)}`;
}

// One roll held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `parts`: its fields,
// whole. `kind`: damage where none is given. `sheet`: the character it is
// recorded for, whose roll it also is where `by` names no other. `turn`: the
// turn of the call that made it, or null for a roll that joins none; left
// out where the roll is on a turn of its own. `french`, `spanish`, `german`:
// its words on a card.
function holds(roll, { before, parts, kind = "damage", sheet, by = asSheet(sheet), turn, french = inFrench(parts, before), spanish, german }) {
  assert.ok(roll, `no roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.equal(roll.parts.worded, parts.worded, `${what}: the version of its words`);
  // Its parts are these and nothing more.
  assert.deepEqual(roll.parts, parts, `${what}: its parts, whole`);
  // No rule reads anything back of it.
  assert.equal(rollAbility(roll), null, `${what}: a feature's damage has no ability`);
  assert.equal(rollSkill(roll), null, `${what}: a feature's damage has no skill`);
  assert.equal(rollResists(roll), undefined, `${what}: a feature's damage resists nothing`);
  assert.deepEqual(roll.attacker, by, `${what}: whose roll it is`);
  assert.equal(roll.characterId, sheet.id, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, "public", `${what}: who may see it`);
  assert.equal(roll.dc, null, `${what}: it is rolled against no number`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, turn ? [turn] : [], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet.name), cardIn("fr", kind, by, behindFront(translate, "fr", french, roll, sheet)), `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet.name), cardIn("es", kind, by, behindFront(translate, "es", spanish, roll, sheet)), `${what}: a Spanish table's card`);
  }
  if (german !== undefined) {
    assert.equal(rollCardLabel(de, roll, sheet.name), cardIn("de", kind, by, behindFront(translate, "de", german, roll, sheet)), `${what}: a German table's card`);
  }
}

// ---- a feature and whom it strikes ----

await test("Quivering Palm (pc_attack unarmed, use_resource sets the vibrations, use_resource again ends them, and the creature makes its save): the 10d10 is \"Quivering Palm vs Goblin\", the feature and the creature by its id, in the first version of the words, which a French table reads \"c/\", a Spanish one \"contra\" and a German one \"gegen\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "monk", "Way of the Open Hand", 17, { abilities: { dex: 16, wis: 16 }, equipment: [] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The unarmed strike's d20 and its martial arts die.
  await rolled(world, [18, 4], () => strikes(world, aria, goblin, { weapon: "unarmed strike" }));
  await rolled(world, [], () => spend(world, aria, "Quivering Palm", { targetEnemyId: goblin.id }));
  kit.freshTurn();
  // The goblin's d20 (a 20 makes DC 17), then the palm's 10d10.
  const { out, made } = await rolled(world, [20, ...new Array(10).fill(5)], () => spend(world, aria, "Quivering Palm", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
  holds(made[1], {
    before: "Quivering Palm vs Goblin",
    parts: versus("Quivering Palm", asEnemy(goblin)),
    sheet: aria,
    turn: out.turnId,
    french: "Paume vibratoire c/ Goblin",
    spanish: "Quivering Palm contra Goblin",
    german: "Quivering Palm gegen Goblin",
  });
  assert.equal(kit.enemy(goblin.id).currentHp, 400 - 7 - 50, "the made save takes the 10d10");
});

await test("Hurl Through Hell (pc_attack with hurlThroughHell, then the warlock's own End Turn twice over a round): the 10d10 as the creature comes back is \"Hurl Through Hell vs Goblin\", the warlock's roll on their sheet, and on no turn, as before", async () => {
  // A second creature keeps the fight on while the first is gone.
  const { world, kit, heroes: [wren], foes: { Goblin: goblin } } = await table([hero("Wren", "warlock", "The Fiend", 14, { abilities: { str: 14, cha: 16 }, equipment: [{ name: "Mace", qty: 1, equipped: true }] })], [{ name: "Goblin" }, { name: "Hobgoblin" }]);
  // The feature is a builder's pick, with its one use.
  world.patch(wren.id, { features: [...world.sheet(wren.id).features, { name: "Hurl Through Hell", description: "" }], resources: { ...world.sheet(wren.id).resources, hurl_through_hell: { max: 1, used: 0 } } });
  kit.place(wren.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The mace's d20 and its d6.
  await rolled(world, [15, 3], () => strikes(world, wren, goblin, { weapon: "Mace", hurlThroughHell: true }));
  assert.ok(kit.enemy(goblin.id).conditions.includes("hurled through hell"));
  assert.ok(kit.endTurn(world.sheet(wren.id).userId));
  roundTo(world, kit, wren);
  // The end of the warlock's next turn: the 10d10.
  const { made } = await rolled(world, new Array(10).fill(5), () => kit.endTurn(world.sheet(wren.id).userId));
  holds(oneOf(made, "Hurl Through Hell vs Goblin"), { before: "Hurl Through Hell vs Goblin", parts: versus("Hurl Through Hell", asEnemy(goblin)), sheet: wren, turn: null });
});

await test("a blade's coat of poison (use_item Poison, basic (vial), then pc_attack hits and the creature fails its save): the poison's d4 is \"Basic poison vs Goblin\", the poison an item by the name its row gives it, with no key", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria", { equipment: [...GEAR, { name: "Poison, basic (vial)", qty: 1 }] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [], () => world.invoke("use_item", { characterId: aria.id, item: "Poison, basic (vial)" }));
  kit.freshTurn();
  // The longsword's d20 and its d8, the goblin's d20 (a 1 fails DC 10), then
  // the poison's d4.
  const { out, made } = await rolled(world, [15, 4, 1, 3], () => strikes(world, aria, goblin));
  assert.deepEqual(kinds(made), ["attack", "damage", "damage"]);
  holds(made[2], { before: "Basic poison vs Goblin", parts: versus("Basic poison", asEnemy(goblin), { kind: "item", name: "Basic poison" }), sheet: aria, turn: out.turnId, french: "Poison standard c/ Goblin", spanish: "Veneno básico contra Goblin" });
});

await test("a missile caught and thrown back (enemy_attack with a shortbow hits a monk, use_reaction Deflect Missiles names the archer): the attack and its damage are both \"Caught missile vs Goblin\", the monk's rolls, and a French card says an attack roll and damage", async () => {
  const { world, kit, heroes: [mae], foes: { Goblin: goblin } } = await table([hero("Mae", "monk", "", 5, { abilities: { dex: 16, wis: 14 } })], [{ name: "Goblin", stats: { attacks: [{ name: "Shortbow", toHit: 4, damage: "1d6+2", type: "piercing" }] } }]);
  kit.place(mae.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  kit.enemyTurn(goblin.id);
  // The shortbow's d20 and its d6: 8 piercing.
  await rolled(world, [15, 6], () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: mae.id }));
  // The d10 that takes the missile's damage to nothing, then the throw's d20
  // and the missile's d6.
  const { out, made } = await rolled(world, [10, 15, 4], () => react(world, mae, "Deflect Missiles", { targetEnemyId: goblin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["custom", "attack", "damage"]);
  const parts = versus("Caught missile", asEnemy(goblin));
  holds(made[1], { kind: "attack", before: "Caught missile vs Goblin", parts, sheet: mae, turn: out.turnId, french: "Caught missile c/ Goblin", german: "Caught missile gegen Goblin" });
  holds(made[2], { before: "Caught missile vs Goblin", parts, sheet: mae, turn: out.turnId });
  assert.equal(rollCardLabel(fr, made[1], mae.name), "Mae · Jet d’attaque (Caught missile c/ Goblin)");
  assert.equal(rollCardLabel(fr, made[2], mae.name), "Mae · Dégâts (Caught missile c/ Goblin)");
});

await test("a reaction that strikes back (enemy_attack hits a Tempest cleric, use_reaction Wrath of the Storm): the 2d8 is \"Wrath of the Storm vs Goblin\", rolled before the creature's save", async () => {
  const { world, kit, heroes: [cora], foes: { Goblin: goblin } } = await table([hero("Cora", "cleric", "Tempest Domain", 5, { abilities: { wis: 16 } })], [{ name: "Goblin" }]);
  kit.place(cora.id, 5, 2);
  kit.place(goblin.id, 5, 3);
  await club(world, kit, goblin, cora);
  // The 2d8 lightning, then the goblin's d20 (a 2 fails).
  const { out, made } = await rolled(world, [4, 4, 2], () => react(world, cora, "Wrath of the Storm"), { keep: true });
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holds(made[0], { before: "Wrath of the Storm vs Goblin", parts: versus("Wrath of the Storm", asEnemy(goblin)), sheet: cora, turn: out.turnId });
});

await test("a spend's damage on the creature just hit (pc_attack unarmed by a Mercy monk, then use_resource Hand of Harm): the martial arts die is \"Hand of Harm vs Goblin\"", async () => {
  const { world, kit, heroes: [mae], foes: { Goblin: goblin } } = await table([hero("Mae", "monk", "Way of Mercy", 6, { abilities: { dex: 16, wis: 16 }, equipment: [] })], [{ name: "Goblin" }]);
  kit.place(mae.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [18, 4], () => strikes(world, mae, goblin, { weapon: "unarmed strike" }));
  // The hand's d6.
  const { out, made } = await rolled(world, [4], () => spend(world, mae, "Hand of Harm", { targetEnemyId: goblin.id, variant: "no poison" }), { keep: true });
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], { before: "Hand of Harm vs Goblin", parts: versus("Hand of Harm", asEnemy(goblin)), sheet: mae, turn: out.turnId });
});

await test("what a held feature deals whoever hits its holder in melee (enemy_attack hits an aether channeler who holds Lightning Rod): the d8 is \"Lightning Rod vs Goblin\", the holder's roll, on the turn of the creature's attack", async () => {
  const { world, kit, heroes: [ada], foes: { Goblin: goblin } } = await table([genre("Ada", "aether_channeler", 17)], [{ name: "Goblin" }]);
  kit.place(ada.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The club's two dice, then the rod's d8.
  const { out, made } = await club(world, kit, goblin, ada, [5]);
  assert.deepEqual(kinds(made), ["attack", "damage", "damage"]);
  holds(made[2], { before: "Lightning Rod vs Goblin", parts: versus("Lightning Rod", asEnemy(goblin)), sheet: ada, turn: out.turnId });
});

await test("Flames of Phlegethos (pc_attack with Fire Bolt by a tiefling who has the feat, then enemy_attack hits them in melee): the d4 is \"Flames of Phlegethos vs Goblin\", the caster's roll", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([caster("Aria", "wizard", "int", 4, [], ["Fire Bolt"], { race: "tiefling", feats: ["Flames of Phlegethos"] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  // 20 feet off, so the bolt is not shot at disadvantage.
  kit.place(goblin.id, 9, 5);
  // The bolt's d20, its d10 on a 1, which the feat rolls again.
  await rolled(world, [15, 1, 7], () => strikes(world, aria, goblin, { spell: "Fire Bolt" }));
  assert.ok(world.sheet(aria.id).conditions.includes("flames of phlegethos"));
  kit.place(goblin.id, 6, 5);
  // The club's two dice, then the flames' d4.
  const { out, made } = await club(world, kit, goblin, aria, [3]);
  assert.deepEqual(kinds(made), ["attack", "damage", "damage"]);
  holds(made[2], { before: "Flames of Phlegethos vs Goblin", parts: versus("Flames of Phlegethos", asEnemy(goblin)), sheet: aria, turn: out.turnId });
});

await test("Order's Wrath (pc_attack by an Order cleric lands Divine Strike, then an ally's pc_attack hits the creature): the 2d8 is \"Order's Wrath vs Goblin\", the cleric's roll on the cleric's sheet, though the ally's blow rolls it", async () => {
  const { world, kit, heroes: [cora, borin], foes: { Goblin: goblin } } = await table([hero("Cora", "cleric", "Order Domain", 17, { abilities: { str: 16, wis: 16 }, equipment: [{ name: "Mace", qty: 1, equipped: true }] }), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(cora.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.place(borin.id, 4, 6);
  // The mace's d20 and its d6, then Divine Strike's 2d8.
  await rolled(world, [18, 4, 5, 5], () => strikes(world, cora, goblin));
  kit.giveTurn(borin.id);
  // The longsword's d20 and its d8, then the wrath's 2d8.
  const { out, made } = await rolled(world, [18, 4, 5, 5], () => strikes(world, borin, goblin));
  assert.deepEqual(kinds(made), ["attack", "damage", "damage"]);
  holds(made[2], { before: "Order's Wrath vs Goblin", parts: versus("Order's Wrath", asEnemy(goblin)), sheet: cora, turn: out.turnId });
});

await test("an aura's damage as a creature's turn starts (use_resource Dread Lord, a creature frightened of the oathbreaker within 30 feet, end_turn): the 4d10 is \"Dread Lord vs Goblin\", the paladin's roll", async () => {
  const { world, kit, heroes: [mal], foes: { Goblin: goblin } } = await table([armed("Mal", "paladin", "Oathbreaker", 20, { abilities: { str: 16, cha: 16 } })], [{ name: "Goblin" }]);
  kit.place(mal.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  await rolled(world, [], () => spend(world, mal, "Dread Lord"));
  // The fear is laid on the creature's own row: the aura burns only a
  // creature frightened of the paladin, and nothing here frightens one.
  kit.setEnemy(goblin.id, { conditions: ["frightened"], conditionMeta: { frightened: { source: mal.id, rounds: 10 } } });
  // The goblin's turn starts: the aura's 4d10.
  const { out, made } = await rolled(world, [5, 5, 5, 5], () => world.invoke("end_turn", { characterId: mal.id }));
  holds(oneOf(made, "Dread Lord vs Goblin"), { before: "Dread Lord vs Goblin", parts: versus("Dread Lord", asEnemy(goblin)), sheet: mal, turn: out.turnId });
});

await test("a drake's Infused Strikes (summon_pet, the ranger's pc_attack hits, use_reaction Infused Strikes): the d6 is \"Ember's Infused Strikes vs Goblin\", the drake's name and the feature one name as written, on the ranger's sheet", async () => {
  const { world, kit, heroes: [rhea], foes: { Goblin: goblin } } = await table([armed("Rhea", "ranger", "Drakewarden", 3, { abilities: { str: 16, wis: 14 } })], [{ name: "Goblin" }], {
    early: (world, [rhea]) => rolled(world, [], () => world.invoke("summon_pet", { characterId: rhea.id, kind: "drake", form: "drake", essence: "fire", name: "Ember" })),
  });
  kit.place(rhea.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [18, 4], () => strikes(world, rhea, goblin));
  // The drake's d6.
  const { out, made } = await rolled(world, [4], () => react(world, rhea, "Infused Strikes", { targetEnemyId: goblin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], { before: "Ember's Infused Strikes vs Goblin", parts: versus("Ember's Infused Strikes", asEnemy(goblin)), sheet: rhea, turn: out.turnId });
});

await test("a steel defender's Deflect Attack at 15th level (use_resource Steel Defender, enemy_attack hits the artificer, use_reaction Deflect Attack by the defender): the d4 is \"Deflect Attack (Improved Defender) vs Goblin\", the defender's roll on the defender's own sheet", async () => {
  const { world, kit, heroes: [bryn], foes: { Goblin: goblin } } = await table([armed("Bryn", "artificer", "Battle Smith", 15, { abilities: { int: 16 } })], [{ name: "Goblin" }], {
    early: (world, [bryn]) => rolled(world, [], () => spend(world, bryn, "Steel Defender")),
  });
  const defender = world.sheet(summonsOf(world.campaignId, bryn.id)[0].id);
  kit.place(bryn.id, 5, 5);
  kit.place(defender.id, 6, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, bryn);
  // The club's d20 again, at disadvantage (a 3 misses now), then the d4.
  const { out, made } = await rolled(world, [3, 2], () => react(world, defender, "Deflect Attack", { targetCharacterId: bryn.id }), { keep: true });
  holds(oneOf(made, "Deflect Attack (Improved Defender) vs Goblin"), { before: "Deflect Attack (Improved Defender) vs Goblin", parts: versus("Deflect Attack (Improved Defender)", asEnemy(goblin)), sheet: defender, turn: out.turnId });
});

await test("a medium's procession (use_resource Queen of the Quiet Court at a creature that fails its save): the 2d8 is \"Queen of the Quiet Court vs Goblin\"", async () => {
  const { world, kit, heroes: [ida], foes: { Goblin: goblin } } = await table([genre("Ida", "spirit_medium", 20)], [{ name: "Goblin" }]);
  kit.place(ida.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The goblin's d20 (a 1 fails), then the 2d8.
  const { out, made } = await rolled(world, [1, 4, 4], () => spend(world, ida, "Queen of the Quiet Court", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
  holds(made[1], { before: "Queen of the Quiet Court vs Goblin", parts: versus("Queen of the Quiet Court", asEnemy(goblin)), sheet: ida, turn: out.turnId });
});

// ---- a feature alone ----

await test("Explosive Fury (use_resource Aspect of the Wyrm at 17th level, variant ward fire): the 3d10 rolled once for everyone caught is \"Explosive Fury\", the feature and nobody, which every language reads as written", async () => {
  const { world, kit, heroes: [mira], foes: { Goblin: goblin } } = await table([hero("Mira", "monk", "Way of the Ascendant Dragon", 17, { abilities: scores(16), equipment: [] })], [{ name: "Goblin" }]);
  kit.place(mira.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The fury's 3d10, then the goblin's d20.
  const { out, made } = await rolled(world, [2, 3, 4, 1], () => spend(world, mira, "Aspect of the Wyrm", { variant: "ward fire" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holds(made[0], { before: "Explosive Fury", parts: alone("Explosive Fury"), sheet: mira, turn: out.turnId, french: "Explosive Fury", spanish: "Explosive Fury", german: "Explosive Fury" });
});

await test("Overchannel's price (aoe_damage Fireball with overchannel, twice before a long rest): the 2d12 for each level of the spell is \"Overchannel\", the wizard's roll on their own sheet", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([caster("Aria", "wizard", "int", 14, ["Fireball"])], [{ name: "Goblin" }]);
  world.patch(aria.id, { features: [...world.sheet(aria.id).features, { name: "Overchannel", description: "" }] });
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 12);
  const fireball = () => world.invoke("aoe_damage", { casterCharacterId: aria.id, spell: "Fireball", enemyIds: [goblin.id], saveAbility: "dex", dc: 15, level: 3, overchannel: true });
  // The first is free: the goblin's d20, and the fireball at its maximum.
  const free = await rolled(world, [1], fireball);
  assert.deepEqual(kinds(free.made), ["damage", "saving_throw"]);
  kit.freshTurn();
  // The second costs 6d12 necrotic, rolled before the goblin's d20.
  const { out, made } = await rolled(world, [2, 2, 2, 2, 2, 2, 1], fireball);
  assert.deepEqual(kinds(made), ["damage", "damage", "saving_throw"]);
  holds(made[0], { before: "Overchannel", parts: alone("Overchannel"), sheet: aria, turn: out.turnId });
});

await test("Searing Vengeance (end_turn brings the floor to a Celestial warlock at 0 hit points): the 2d8 and Charisma for every creature near is \"Searing Vengeance\"", async () => {
  const { world, kit, heroes: [tamsin, ilsa], foes: { Goblin: goblin } } = await table([fighter("Tamsin"), hero("Ilsa", "warlock", "The Celestial", 14, { abilities: { cha: 18 } })], [{ name: "Goblin" }]);
  kit.place(tamsin.id, 1, 1);
  kit.place(ilsa.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  world.patch(ilsa.id, { currentHp: 0, deathSaves: { successes: 0, failures: 0, stable: false, dead: false }, conditions: ["unconscious", "prone"], conditionMeta: {} });
  // The 2d8, in place of the death save's d20.
  const { out, made } = await rolled(world, [4, 4], () => world.invoke("end_turn", { characterId: tamsin.id }));
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], { before: "Searing Vengeance", parts: alone("Searing Vengeance"), sheet: ilsa, turn: out.turnId });
  assert.equal(kit.enemy(goblin.id).currentHp, 400 - 12, "2d8 and Charisma +4");
});

await test("a counter's one roll for every creature caught (use_resource Breath Weapon at a creature): the 2d6 is \"Breath Weapon\", rolled before the creature's save", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria", { race: "dragonborn", abilities: { str: 16, con: 14 } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The breath's 2d6, then the goblin's d20.
  const { out, made } = await rolled(world, [3, 4, 1], () => spend(world, aria, "Breath Weapon", { targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holds(made[0], { before: "Breath Weapon", parts: alone("Breath Weapon"), sheet: aria, turn: out.turnId });
});

await test("a spend's area (use_resource Channel Divinity, variant radiance of the dawn): the 2d10 rolled once is \"Radiance of the Dawn\", the option by its name", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "cleric", "Light Domain", 5, { abilities: scores(16), spellcasting: { ability: "wis", slots: {}, known: [], prepared: [], cantrips: [] } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  // The 2d10, then the goblin's d20.
  const { out, made } = await rolled(world, [5, 5, 1], () => spend(world, aria, "Channel Divinity", { variant: "radiance of the dawn" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw"]);
  holds(made[0], { before: "Radiance of the Dawn", parts: alone("Radiance of the Dawn"), sheet: aria, turn: out.turnId });
});

await test("a wild surge's burst (use_spell_slot, then use_resource Wild Magic Surge, the table's d10 a 4): the 2d8 is \"Wild Magic Surge: Thunderclap Hiccup\", the spend and the surge's name one name as written", async () => {
  // Below 14th level, where the table would be rolled twice.
  const sorcerer = caster("Aria", "sorcerer", "cha", 13, [], [], { subclass: "Wild Magic" });
  sorcerer.spellcasting.known = ["Mage Armor"];
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([sorcerer], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  await rolled(world, [], () => world.invoke("use_spell_slot", { characterId: aria.id, spell: "Mage Armor", level: 1 }));
  // The d20 (a 1 surges), the table's d10, the burst's 2d8, then the
  // goblin's d20.
  const { out, made } = await rolled(world, [1, 4, 6, 5, 1], () => spend(world, aria, "Wild Magic Surge"));
  assert.deepEqual(kinds(made), ["custom", "custom", "damage", "saving_throw"]);
  holds(made[2], { before: "Wild Magic Surge: Thunderclap Hiccup", parts: alone("Wild Magic Surge: Thunderclap Hiccup"), sheet: aria, turn: out.turnId, french: "Wild Magic Surge: Thunderclap Hiccup" });
});

await test("Bleeding Power's price (an apostate's use_resource): the d4 the apostate takes is \"Bleeding Power\", the spend by its name", async () => {
  const { world, heroes: [sol] } = await table([genre("Sol", "apostate", 2)], [{ name: "Goblin" }]);
  const { out, made } = await rolled(world, [3], () => spend(world, sol, "Bleeding Power"));
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], { before: "Bleeding Power", parts: alone("Bleeding Power"), sheet: sol, turn: out.turnId });
  assert.equal(world.sheet(sol.id).currentHp, 300 - 3);
});

await test("a whirl with the weapon in hand (a street samurai's use_resource Whirl of Edges): \"Whirl of Edges (Longsword)\", the feature alone and the weapon after it in brackets, a name as written", async () => {
  const { world, kit, heroes: [kai], foes: { Goblin: goblin } } = await table([genre("Kai", "street_samurai", 7)], [{ name: "Goblin" }]);
  kit.place(kai.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The longsword's d8.
  const { out, made } = await rolled(world, [5], () => spend(world, kai, "Whirl of Edges"));
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], {
    before: "Whirl of Edges (Longsword)",
    parts: { ...alone("Whirl of Edges"), notes: [{ typed: "Longsword" }] },
    sheet: kai,
    turn: out.turnId,
    french: "Whirl of Edges (Longsword)",
    spanish: "Whirl of Edges (Longsword)",
  });
});

await test("what a character improvised (take_action improvise at a creature, with damage): the damage is said in the player's own words, \"drops the chandelier\", an effect with no key and nobody named, and read as typed in every language; words past 120 letters are cut there, as before", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  world.say("dm", "A chandelier hangs low over the hall on a single rope.");
  const improvise = (reason) => world.invoke("take_action", { characterId: aria.id, action: "improvise", reason, skill: "athletics", difficulty: "easy", scene: "the chandelier", targetEnemyId: goblin.id, damage: "1d10", damageType: "bludgeoning" });
  // The creature's d20, the character's, then the d10.
  const { out, made } = await rolled(world, [1, 20, 6], () => improvise("drops the chandelier"));
  assert.deepEqual(kinds(made), ["skill_check", "skill_check", "damage"]);
  holds(made[2], {
    before: "drops the chandelier",
    parts: alone("drops the chandelier", { kind: "effect", name: "drops the chandelier" }),
    sheet: aria,
    turn: out.turnId,
    french: "drops the chandelier",
    spanish: "drops the chandelier",
    german: "drops the chandelier",
  });
  kit.freshTurn();
  const long = `cuts the rope and ${"swings the chandelier round ".repeat(6)}onto it`;
  assert.ok(long.length > 120);
  const again = await rolled(world, [1, 20, 6], () => improvise(long));
  holds(again.made[2], { before: long.slice(0, 120), parts: alone(long.slice(0, 120), { kind: "effect", name: long.slice(0, 120) }), sheet: aria, turn: again.out.turnId });
});

// ---- what a feature adds to a spell that landed ----

await test("a rider on a spell that asks a save (cast_at_enemy Acid Splash by a netrunner who holds Lethal Payload): the d8 is \"Lethal Payload on Goblin\", \"on\" where an attack says \"vs\", which a French table reads \"sur\", a Spanish one \"sobre\" and a German one \"auf\"", async () => {
  const { world, kit, heroes: [nyx], foes: { Goblin: goblin } } = await table([genre("Nyx", "netrunner", 2, cantrips("int", "Acid Splash"))], [{ name: "Goblin" }]);
  kit.place(nyx.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The goblin's d20 (a 1 fails), the splash's d6, then the payload's d8.
  const { out, made } = await rolled(world, [1, 3, 3], () => world.invoke("cast_at_enemy", { characterId: nyx.id, targetEnemyId: goblin.id, spell: "Acid Splash" }));
  holds(oneOf(made, "Lethal Payload on Goblin"), {
    before: "Lethal Payload on Goblin",
    parts: landed("Lethal Payload", asEnemy(goblin)),
    sheet: nyx,
    turn: out.turnId,
    french: "Lethal Payload sur Goblin",
    spanish: "Lethal Payload sobre Goblin",
    german: "Lethal Payload auf Goblin",
  });
});

await test("a spent stone on a spell (an alchemist's use_resource Catalyst Stone, then cast_at_enemy Acid Splash): the d4 is \"Catalyst Stone on Goblin\"", async () => {
  const { world, kit, heroes: [ada], foes: { Goblin: goblin } } = await table([genre("Ada", "alchemist", 1, cantrips("int", "Acid Splash"))], [{ name: "Goblin" }]);
  kit.place(ada.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [], () => spend(world, ada, "Catalyst Stone"));
  // The goblin's d20, the splash's d6, then the stone's d4.
  const { out, made } = await rolled(world, [1, 3, 2], () => world.invoke("cast_at_enemy", { characterId: ada.id, targetEnemyId: goblin.id, spell: "Acid Splash", saveAbility: "dex" }));
  holds(oneOf(made, "Catalyst Stone on Goblin"), { before: "Catalyst Stone on Goblin", parts: landed("Catalyst Stone", asEnemy(goblin)), sheet: ada, turn: out.turnId, french: "Catalyst Stone sur Goblin" });
});

// ---- a die's sentence ----

// A creature that casts: Burning Hands at DC 14.
const CASTS = { spellcasting: { dc: 14, attack: 6, ability: "int", slots: { 1: 4 }, spells: [{ name: "Burning Hands", level: 1 }] } };

await test("Counter-Intrusion (cast_at_player by a creature at a netrunner who makes the save): the 2d8 on the caster is \"Counter-Intrusion: Goblin\", a die said \"onto\", the feature what it names and the caster the roll's target by its id, in the eleventh version of the words, which a French table reads \"Counter-Intrusion : Goblin\"", async () => {
  const { world, kit, heroes: [nyx], foes: { Goblin: goblin } } = await table([genre("Nyx", "netrunner", 6)], [{ name: "Goblin", stats: CASTS }]);
  kit.place(nyx.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.enemyTurn(goblin.id);
  // The netrunner's d20 (a 20 makes DC 14), the 2d8 on the caster, then the
  // hands' 3d6.
  const { out, made } = await rolled(world, [20, 4, 4, 4, 4, 4], () => world.invoke("cast_at_player", { characterId: nyx.id, casterEnemyId: goblin.id, spell: "Burning Hands" }));
  holds(oneOf(made, "Counter-Intrusion: Goblin"), {
    before: "Counter-Intrusion: Goblin",
    parts: die({ say: "onto", from: feature("Counter-Intrusion") }, [asEnemy(goblin)]),
    sheet: nyx,
    turn: out.turnId,
    french: "Counter-Intrusion : Goblin",
    spanish: "Counter-Intrusion: Goblin",
    german: "Counter-Intrusion: Goblin",
  });
  assert.equal(kit.enemy(goblin.id).currentHp, 400 - 8);
});

await test("The Crown Descends (a vermin lord's use_resource, then end_turn starts the turn of a creature in the swarm): the d6 is \"The Crown Descends: Goblin\", said \"onto\" as Counter-Intrusion is", async () => {
  const { world, kit, heroes: [vex], foes: { Goblin: goblin } } = await table([genre("Vex", "vermin_lord", 15)], [{ name: "Goblin" }]);
  kit.place(vex.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  await rolled(world, [], () => spend(world, vex, "The Crown Descends"));
  assert.ok(kit.enemy(goblin.id).conditions.includes("swarmed"));
  // The goblin's turn starts: the swarm's d6.
  const { out, made } = await rolled(world, [4], () => world.invoke("end_turn", { characterId: vex.id }));
  holds(oneOf(made, "The Crown Descends: Goblin"), {
    before: "The Crown Descends: Goblin",
    parts: die({ say: "onto", from: feature("The Crown Descends") }, [asEnemy(goblin)]),
    sheet: vex,
    turn: out.turnId,
    french: "The Crown Descends : Goblin",
  });
});

// A Graviturgy wizard, who holds Violent Attraction from 10th level.
const graviturgist = (name) => hero(name, "wizard", "Graviturgy Magic", 10, { abilities: { int: 16 } });

await test("Violent Attraction on a character's hit and on a creature's (pc_attack by an ally, then the wizard's use_resource; enemy_attack on an ally, then the same): \"Violent Attraction: Borin's hit on Goblin\", the character whose hit it is by their id and the creature struck the roll's target, and \"Violent Attraction: Goblin's hit\", with no target; a French table reads \"le coup de Borin sur Goblin\"", async () => {
  const mine = await table([fighter("Borin"), graviturgist("Gwen")], [{ name: "Goblin" }]);
  {
    const { world, kit, heroes: [borin, gwen], foes: { Goblin: goblin } } = mine;
    kit.place(borin.id, 5, 5);
    kit.place(gwen.id, 5, 3);
    kit.place(goblin.id, 5, 6);
    await rolled(world, [15, 3], () => strikes(world, borin, goblin));
    // The wizard's d10.
    const { out, made } = await rolled(world, [7], () => spend(world, gwen, "Violent Attraction"), { keep: true });
    assert.deepEqual(kinds(made), ["damage"]);
    holds(made[0], {
      before: "Violent Attraction: Borin's hit on Goblin",
      parts: die({ say: "hit_harder_on", from: feature("Violent Attraction"), of: asSheet(borin) }, [asEnemy(goblin)]),
      sheet: gwen,
      turn: out.turnId,
      french: "Violent Attraction : le coup de Borin sur Goblin",
      spanish: "Violent Attraction: el golpe de Borin sobre Goblin",
      german: "Violent Attraction: Treffer von Borin auf Goblin",
    });
  }
  // A table of its own for the creature's hit: the character's hit above
  // stays the one the wizard's reaction would answer.
  const theirs = await table([fighter("Borin"), graviturgist("Gwen")], [{ name: "Goblin" }]);
  {
    const { world, kit, heroes: [borin, gwen], foes: { Goblin: goblin } } = theirs;
    kit.place(borin.id, 5, 5);
    kit.place(gwen.id, 5, 3);
    kit.place(goblin.id, 5, 6);
    await club(world, kit, goblin, borin);
    const { out, made } = await rolled(world, [7], () => spend(world, gwen, "Violent Attraction"), { keep: true });
    assert.deepEqual(kinds(made), ["damage"]);
    holds(made[0], {
      before: "Violent Attraction: Goblin's hit",
      parts: die({ say: "hit_harder", from: feature("Violent Attraction"), of: asEnemy(goblin) }),
      sheet: gwen,
      turn: out.turnId,
      french: "Violent Attraction : le coup de Goblin",
      spanish: "Violent Attraction: el golpe de Goblin",
      german: "Violent Attraction: Treffer von Goblin",
    });
  }
});

await test("the dice a hit made into a critical rolls again (enemy_attack hits an ally, use_reaction Runic Shield rolls the d20 again on a 20): \"Club: the critical's dice (Runic Shield)\", the creature's attack by its name and the feature after it in brackets, the creature's roll on the sheet of the character struck, which a French table reads \"Gourdin : les dés du coup critique (Runic Shield)\"", async () => {
  const { world, kit, heroes: [kara, borin], foes: { Goblin: goblin } } = await table([hero("Kara", "fighter", "Rune Knight", 20, { abilities: scores(16) }), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(kara.id, 5, 5);
  kit.place(borin.id, 5, 7);
  kit.place(goblin.id, 5, 8);
  await club(world, kit, goblin, borin);
  // The d20 again (a 20), then the critical's copy of the club's d6.
  const { out, made } = await rolled(world, [20, 5], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  holds(oneOf(made, "Club: the critical's dice (Runic Shield)"), {
    before: "Club: the critical's dice (Runic Shield)",
    parts: { ...die({ say: "critical_dice", from: { kind: "action", name: "Club" } }), notes: [{ typed: "Runic Shield" }] },
    sheet: borin,
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin : les dés du coup critique (Runic Shield)",
  });
});

await test("Overcharge's backlash (an aether channeler's use_resource Overcharge, then cast_at_enemy Acid Splash): the d10 the channeler takes is \"Overcharge backlash\", the feature what the die names, which a French table reads \"contrecoup de Overcharge\"", async () => {
  const { world, kit, heroes: [ada], foes: { Goblin: goblin } } = await table([genre("Ada", "aether_channeler", 13, cantrips("cha", "Acid Splash"))], [{ name: "Goblin" }]);
  kit.place(ada.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [], () => spend(world, ada, "Overcharge"));
  // The goblin's d20, then the backlash's d10: the splash's own dice are at
  // their maximum and roll nothing.
  const { out, made } = await rolled(world, [1, 4], () => world.invoke("cast_at_enemy", { characterId: ada.id, targetEnemyId: goblin.id, spell: "Acid Splash", saveAbility: "dex" }));
  holds(oneOf(made, "Overcharge backlash"), {
    before: "Overcharge backlash",
    parts: die({ say: "backlash", from: feature("Overcharge") }),
    sheet: ada,
    turn: out.turnId,
    french: "contrecoup de Overcharge",
    spanish: "contragolpe de Overcharge",
    german: "Rückschlag von Overcharge",
  });
});

await test("Full Throttle ending (a steam knight's use_resource, then pass_time two minutes): the 3d10 is \"Full Throttle ends\", which a French table reads \"fin de Full Throttle\" and a German one \"Full Throttle endet\"", async () => {
  const { world, heroes: [rook] } = await table([genre("Rook", "steam_knight", 18)]);
  await rolled(world, [], () => spend(world, rook, "Full Throttle"));
  // The boiler's 3d10 as the minute runs out. The clock rolls it on a turn
  // of its own, not the call's.
  const { made } = await rolled(world, [4, 4, 4], () => world.invoke("pass_time", { amount: 2, unit: "minutes" }));
  holds(oneOf(made, "Full Throttle ends"), {
    before: "Full Throttle ends",
    parts: die({ say: "ends", from: feature("Full Throttle") }),
    sheet: rook,
    french: "fin de Full Throttle",
    spanish: "fin de Full Throttle",
    german: "Full Throttle endet",
  });
});

await test("a spirit whose turn ends inside a creature (use_resource Spirit Projection, the spirit moved onto a creature's square, end_turn): the d10 is \"the turn ends inside Goblin\", the creature by its id, which a French table reads \"le tour s’achève à l’intérieur de Goblin\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "warlock", "The Undead", 20, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 6, 5);
  await rolled(world, [], () => spend(world, aria, "Spirit Projection"));
  kit.place(aria.id, 6, 5);
  // The d10 of force, then the d20 that keeps the projection up. The roll is
  // on a turn of its own, opened for it.
  const { made } = await rolled(world, [7, 20], () => world.invoke("end_turn", { characterId: aria.id }));
  holds(oneOf(made, "the turn ends inside Goblin"), {
    before: "the turn ends inside Goblin",
    parts: die({ say: "ends_inside", of: { kind: "enemy", id: goblin.id, name: "Goblin" } }),
    sheet: aria,
    french: "le tour s’achève à l’intérieur de Goblin",
    spanish: "el turno termina dentro de Goblin",
    german: "der Zug endet in Goblin",
  });
});

await test("the Grasping Arrow's brambles (pc_attack with a longbow, use_resource Arcane Shot, variant grasping, then move_token moves the creature on its turn): the 2d6 is \"Goblin: the Grasping Arrow's brambles as it moves\", the creature in front as the die's roller, the archer's roll on the archer's sheet, which a French table reads \"Goblin : les ronces de Grasping Arrow pendant son déplacement\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "fighter", "Arcane Archer", 7, { abilities: { dex: 16, int: 14 }, equipment: [{ name: "Longbow", qty: 1, equipped: true }, { name: "Arrows", qty: 20 }] })], [{ name: "Goblin" }]);
  // The one option the archer knows, as the builder records a pick.
  world.patch(aria.id, { features: [...world.sheet(aria.id).features.filter((entry) => !entry.name.startsWith("Arcane Shot: ")), { name: "Arcane Shot: Grasping Arrow", description: "" }] });
  kit.place(aria.id, 5, 5);
  // Out of melee, where a bow shoots with no disadvantage.
  kit.place(goblin.id, 8, 5);
  await rolled(world, [15, 4], () => strikes(world, aria, goblin, { weapon: "Longbow" }));
  // The arrow's 2d6 poison, a die of its own.
  await rolled(world, [3, 4], () => spend(world, aria, "Arcane Shot", { variant: "grasping", targetEnemyId: goblin.id }), { keep: true });
  // The floor on the creature, whose first move of the turn tears it.
  const encounter = world.encounter();
  kit.saveEncounter({ ...encounter, turnIndex: encounter.order.findIndex((entry) => entry.enemyId === goblin.id), turnBudget: null });
  const { out, made } = await rolled(world, [3, 4], () => world.invoke("move_token", { token: goblin.id, x: 9, y: 5 }));
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], {
    before: "Goblin: the Grasping Arrow's brambles as it moves",
    parts: { die: { say: "brambles_moving", who: asEnemy(goblin) }, worded: FEATURE_DICE_VERSION },
    sheet: aria,
    turn: out.turnId,
    french: "Goblin : les ronces de Grasping Arrow pendant son déplacement",
    spanish: "Goblin: las zarzas de Grasping Arrow mientras se mueve",
    german: "Goblin: die Ranken von Grasping Arrow, während es sich bewegt",
  });
});

await test("Necrotic Husk (enemy_attack drops a warlock of The Undead, use_reaction Necrotic Husk): the 2d10 and the warlock's level is \"Aria: Necrotic Husk\", a die said plain with the warlock in front, in the ninth version of the words, which had its sentence already", async () => {
  // Another character holds the floor: the reaction answers a blow off the
  // warlock's own turn.
  const { world, kit, heroes: [borin, aria], foes: { Goblin: goblin } } = await table([fighter("Borin"), hero("Aria", "warlock", "The Undead", 20, { abilities: { cha: 16 } })], [{ name: "Goblin" }]);
  kit.place(borin.id, 1, 1);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  world.patch(aria.id, { currentHp: 5 });
  await club(world, kit, goblin, aria);
  assert.equal(world.sheet(aria.id).currentHp, 0);
  // The d4 of long rests before it comes back, then the 2d10.
  const { out, made } = await rolled(world, [2, 5, 5], () => react(world, aria, "Necrotic Husk"), { keep: true });
  assert.deepEqual(kinds(made), ["custom", "damage"]);
  holds(made[1], {
    before: "Aria: Necrotic Husk",
    parts: { die: { say: "plain", from: feature("Necrotic Husk"), who: asSheet(aria) }, worded: DICE_WORDS_VERSION },
    sheet: aria,
    turn: out.turnId,
    french: "Aria : Necrotic Husk",
    spanish: "Aria: Necrotic Husk",
    german: "Aria: Necrotic Husk",
  });
  assert.equal(made[1].expression, "2d10+20");
});

// ---- a creature the GM keeps off the board ----

await test("a creature the GM keeps off the board that a feature's damage lands on (the creature hidden, pc_attack with a coated blade, then the wizard's use_resource Violent Attraction): on record both rolls name it, and a seat that does not see the whole map is sent \"Basic poison vs someone unseen\" and \"Violent Attraction: Borin's hit on someone unseen\", with neither its name nor its id; the character whose hit it is keeps their name", async () => {
  const { world, kit, heroes: [borin, gwen], foes: { Bandit: bandit } } = await table([fighter("Borin", { equipment: [...GEAR, { name: "Poison, basic (vial)", qty: 1 }] }), graviturgist("Gwen")], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  kit.place(borin.id, 5, 5);
  kit.place(gwen.id, 5, 3);
  kit.place(bandit.id, 5, 6);
  await rolled(world, [], () => world.invoke("use_item", { characterId: borin.id, item: "Poison, basic (vial)" }));
  kit.freshTurn();
  setTokenHidden(kit.token(bandit.id).id, true);
  const blow = await rolled(world, [15, 4, 1, 3], () => strikes(world, borin, bandit));
  const pull = await rolled(world, [7], () => spend(world, gwen, "Violent Attraction"), { keep: true });
  // On record each names its creature, for the seats owed it.
  const poison = oneOf(blow.made, "Basic poison vs Bandit");
  const harder = oneOf(pull.made, "Violent Attraction: Borin's hit on Bandit");
  holds(poison, { before: "Basic poison vs Bandit", parts: versus("Basic poison", asEnemy(bandit), { kind: "item", name: "Basic poison" }), sheet: borin });
  holds(harder, {
    before: "Violent Attraction: Borin's hit on Bandit",
    parts: die({ say: "hit_harder_on", from: feature("Violent Attraction"), of: asSheet(borin) }, [asEnemy(bandit)]),
    sheet: gwen,
    french: "Violent Attraction : le coup de Borin sur Bandit",
  });

  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const visible = listRollsVisibleTo(world.campaignId, caps, [borin.id, gwen.id], 40);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  assert.equal(leaks(visible), true, "the rolls on record do not name the creature");
  const seat = hiddenFromSeat(world.campaignId, caps.fullMap, visible);
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  const sent = (roll) => seat.find((entry) => entry.id === roll.id);
  // Only these two are held to it: the blade's own damage beside them is not
  // this family's roll.
  assert.equal(leaks([sent(poison), sent(harder)]), false, "a feature's damage sent to the seat names the hidden creature");

  assert.ok(sent(poison), "the seat is not sent the poison's damage");
  assert.equal(sent(poison).detail, "Basic poison vs someone unseen");
  assert.deepEqual(sent(poison).parts, { used: { kind: "item", name: "Basic poison" }, targets: [{ kind: "unseen" }], aim: "vs", worded: WORDS_VERSION });
  assert.equal(rollCardLabel(fr, sent(poison), borin.name), "Borin · Dégâts (Poison standard c/ quelqu’un hors de vue)");

  assert.ok(sent(harder), "the seat is not sent the wizard's die");
  assert.equal(sent(harder).detail, "Violent Attraction: Borin's hit on someone unseen");
  assert.deepEqual(sent(harder).parts, { die: { say: "hit_harder_on", from: feature("Violent Attraction"), of: asSheet(borin) }, targets: [{ kind: "unseen" }], worded: FEATURE_DICE_VERSION });
  assert.equal(rollCardLabel(fr, sent(harder), gwen.name), "Gwen · Dégâts (Violent Attraction : le coup de Borin sur quelqu’un hors de vue)");
  assert.equal(rollCardLabel(es, sent(harder), gwen.name), `Gwen · Daño (Violent Attraction: el golpe de Borin sobre ${translate("es", "someone unseen")})`);
});

await finish();
