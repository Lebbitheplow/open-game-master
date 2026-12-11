// The fifth family, sixth part: the attacks a feature turns or rolls again,
// each through its own door (issue #1064, step 2).
//
// An attack a feature turns onto another creature, an attack's d20 a feature
// rolls again, and a creature's attack at what a character left on the board
// (a knight's echo, the body a projected spirit left) write no sentence any
// more. The site says what the roll is in fields (src/lib/roll-parts.ts
// namedAfter over actionParts, rolledAgainParts, and dieParts with dieSaid),
// the door stores the English sentence built from them, and a card is worded
// from the fields in the reader's language (src/lib/roll-words.ts). Each case
// runs a real call and holds the roll it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words, and are these and nothing more: the
//     creature's attack, whom it lands on by their id and the feature after
//     it in brackets, in the second version of the words, which had a
//     creature's action already ("Club (Tipsy Sway) vs Wolf"); or a die's
//     sentence of the twelfth version, one of the six added with this part
//     (again, again_disadvantage, at_ac, at_ac_unconscious, at,
//     at_critical), with the attack as what the die names, whom it is
//     against as the roll's targets and the creature that swings in front
//     where the sentence names it ("Club again, at disadvantage (Protection)
//     vs Rook", "Goblin: Club at Aria's echo (AC 17)");
//   - who it is recorded for and whose roll it is are who they were before:
//     no character's sheet, and the creature whose attack it is (or the
//     character, where a character fighting the party swung); an attack roll
//     or damage; for the table, against no number, and on the turn of the
//     call that made it;
//   - a French table's card reads in French, a Spanish and a German one in
//     theirs. A creature's attack reads by the creature attack names where
//     the reader's language has it ("Gourdin"), a character's weapon by the
//     row the hit's record kept ("Épée longue"), and a feature's name as
//     written. A record that kept the weapon's name alone (one written
//     before it kept more) reads as written, and so does a weapon carried
//     under another name than its row's ("Longsword +1"). An opportunity
//     attack rolled again says so in the engine's note for it.
//
// The sites, each by the real call that reaches it (a GM's tool through the
// console's door):
//   - a miss turned onto another creature, its damage: Stand Against the
//     Tide (srd-reactions.ts), Tipsy Sway (authored-reactions-more.ts
//     redirectMiss), and Instinctive Charm on an attack that missed
//     (ar-ws-charm-miss.ts landTurnedMiss), onto a creature and onto a
//     character;
//   - an attack's d20 rolled again: Stand Against the Tide's repeated attack
//     (srd-reactions.ts), Protection (reaction-tools.ts), Shadowy Dodge and a
//     steel defender's Deflect Attack (authored-reactions.ts
//     rollHitAgainAtDisadvantage), and Runic Shield (authored-reactions.ts
//     resolve, a reroll_hit row), on a creature's attack and on that of a
//     character fighting the party, each on its turn and as an opportunity
//     attack (opportunity.ts, opportunity-strike.ts);
//   - a creature's attack at a knight's echo (mt-fb-echo.ts
//     enemyStrikesEcho), and at the body a projected spirit left, its attack
//     and its damage, plain and critical (spirit-projection.ts
//     enemyStrikesBody);
//   - a creature the GM keeps off the board: a seat that does not see the
//     whole map is sent a turned attack that lands on it as on "someone
//     unseen", with neither its name nor its id; and the sentence and the
//     parts of an attack of its own rolled again name nothing of it. Whose
//     roll that is (the roll's attacker, which the door writes on every
//     roll and no part of the words) is read beside the creature's own
//     attack and held only to be the same.
//
// Not driven here:
//   - a trap's attack rolled again (roll-parts.ts recordedUsed with a
//     hazard's record): no attack on record has a hazard behind it today
//     (last-hit.ts rerollAttacker says so), so no call reaches it;
//   - the other rows that go through the same three calls (Warding Flare,
//     Entropic Ward, Prophetic State and the genre classes' rows through
//     rollHitAgainAtDisadvantage; Chronal Shift and The Final Chapter
//     through the reroll): the same line of code with another name in the
//     brackets.
// scripts/test-roll-words.mjs holds every one of these sentences word for
// word, the ones above too.
//
// Every stat block here is written out and set by hand, and every class,
// feature and style is one the bundled rules know, so the suite reads the
// same with and without a content pack.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-turned-attack-words");

const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { freshLastHit, writeLastHit } = await import("../src/lib/dm/last-hit.ts");
const { resolveOpportunityAttacks } = await import("../src/lib/dm/opportunity.ts");
const { summonsOf } = await import("../src/lib/dm/summon-store.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { ACTION_WORDS_VERSION, makesWords, rollSentence, TURNED_DICE_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const reader = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const fr = reader("fr");
const es = reader("es");
const de = reader("de");

// The two versions these rolls are made in, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([ACTION_WORDS_VERSION, TURNED_DICE_VERSION], [2, 12]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
// A hero of a class and a subclass at a level: the sheet's features come
// from those, so nothing is granted by hand unless the case says so.
const hero = (name, cls, subclass, level, more = {}) => ({ name, class: cls, subclass, level, maxHp: 300, proficiencies: TRAINED, ...more });
// Every score the same.
const scores = (score) => ({ str: score, dex: score, con: score, int: score, wis: score, cha: score });

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so nothing a case rolled, spent or laid
// reaches the next: the heroes by the sheets given, and a fight of creatures
// by name, each with the dummy's numbers (a club at +4 for 1d6+2, AC 12) and
// what the case adds to its stat block, on an open floor with nobody beside
// anybody. The first hero holds the floor, the others follow in the order
// given, then the creatures. The creatures come back by their names.
// `early`: what a case needs done before initiative is rolled, since a
// creature called to a character's side, and a companion who turns on the
// party, take their places in the order as the fight opens.
async function table(heroes, creatures = [], { early } = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const kit = await combatKit(world);
  const sheets = heroes.map((entry) => world.addHero(entry));
  const more = early ? ((await early(world, sheets)) ?? {}) : {};
  const foes = {};
  if (creatures.length) {
    // Each hero's initiative die is lower than the one before, and all are
    // above the creatures' 1.
    const heroFaces = { ...Object.fromEntries(sheets.map((sheet, index) => [sheet.id, 19 - 4 * index])), ...(more.heroFaces ?? {}) };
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
// A feature a builder's pick records: the sheet holds it by its name.
const pick = (world, sheet, ...names) => world.patch(sheet.id, { features: [...world.sheet(sheet.id).features, ...names.map((name) => ({ name, description: "" }))] });
// An Armor Class no club reaches, for the character an attack must miss.
const untouchable = (world, sheet) => world.patch(sheet.id, { ac: 30, acOverride: true });
// A creature's attack on a character, on the creature's own turn, with its
// dice named: the d20 and, on a hit, the damage. What is on record stays
// there for the reaction that answers it.
const swings = (world, kit, enemy, target, faces, args = {}) => {
  kit.enemyTurn(enemy.id);
  kit.freshRound();
  return rolled(world, faces, () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target.id, ...args }), { keep: true });
};
// Its club that hits: a 16 is 20 with its +4, through any AC a case leaves
// as it is, then the club's d6.
const club = (world, kit, enemy, target) => swings(world, kit, enemy, target, [16, 4]);
// Its club that misses a character no club reaches: a 10 is 14, and a miss
// rolls no damage.
const misses = (world, kit, enemy, target) => swings(world, kit, enemy, target, [10]);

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

// ---- what these rolls say ----

// A creature's attack by the name its stat block gives it, which a reader's
// language may have a name for.
const action = (name) => ({ kind: "action", name });
// The dummy's one attack.
const CLUB = action("Club");
// An attack turned onto another, its damage, "Club (Tipsy Sway) vs Wolf":
// the attack, whom it lands on, "vs" between them and the feature after the
// attack in brackets, in the second version of the words.
const turned = (feature, target, used = CLUB) => ({ used, targets: [target], aim: "vs", worded: ACTION_WORDS_VERSION, notes: [{ typed: feature }] });
// An attack's d20 rolled again, "Club again (Runic Shield) vs Borin": a die
// said "again", or "again_disadvantage" where the new die is rolled to keep
// the lower, the attack what it names, and whom the attack is against, in
// the twelfth version of the words. `note`: the engine's note the attack was
// rolled under, before the feature.
const again = (say, feature, target, from = CLUB, note = null) => ({ die: { say, from }, targets: [target], notes: [...(note ? [{ engine: note }] : []), { typed: feature }], aim: "vs", worded: TURNED_DICE_VERSION });
// A creature's attack at what a character left on the board, "Goblin: Club
// at Aria's echo (AC 17)": how the die is said, the attack, the number its
// sentence counts where it has one, and the creature in front as its roller.
// What it is aimed at is furniture of the board, named with no id.
const aimed = (say, enemy, thing, at) => ({ die: { say, from: CLUB, ...(at === undefined ? {} : { at }), who: asEnemy(enemy) }, targets: [{ kind: "npc", name: thing }], worded: TURNED_DICE_VERSION });

// The six sentences added with this part, written out as the dictionaries
// key them, each held to its French line: a card that fell back on English
// would hold nothing of it.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
assert.equal(says("fr", "{source} again", { source: "X" }), "X à nouveau");
assert.equal(says("fr", "{source} again, at disadvantage", { source: "X" }), "X à nouveau, avec désavantage");
assert.equal(says("fr", "{source} at {target} (AC {at})", { source: "X", target: "Y", at: 16 }), "X sur Y (CA 16)");
assert.equal(says("fr", "{source} at {target} (AC {at}, unconscious: advantage)", { source: "X", target: "Y", at: 16 }), "X sur Y (CA 16, inconscient : avantage)");
assert.equal(says("fr", "{source} at {target}", { source: "X", target: "Y" }), "X sur Y");
assert.equal(says("fr", "{source} at {target} (critical)", { source: "X", target: "Y" }), "X sur Y (critique)");

// What a card says a roll's kind is.
const LABEL = { attack: "Attack roll", damage: "Damage" };
// A card: its roller's name in front, the roll's kind, and its words in
// brackets.
const cardIn = (locale, kind, by, words) => `${by.name} · ${translate(locale, LABEL[kind])} (${words})`;

// One roll held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `parts`: its fields,
// whole. `kind`: damage where none is given. `by`: whose roll it is, the
// creature's or the character's whose attack it is. `turn`: the turn of the
// call that made it. `french`, `spanish`, `german`: its words on a card.
function holds(roll, { before, parts, kind = "damage", by, turn, french, spanish, german }) {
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
  assert.equal(rollAbility(roll), null, `${what}: a turned attack has no ability`);
  assert.equal(rollSkill(roll), null, `${what}: a turned attack has no skill`);
  assert.equal(rollResists(roll), undefined, `${what}: a turned attack resists nothing`);
  assert.deepEqual(roll.attacker, by, `${what}: whose roll it is`);
  // On no character's sheet: it is the attacker's roll, and the attacker is
  // named on it.
  assert.equal(roll.characterId, null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, "public", `${what}: who may see it`);
  assert.equal(roll.dc, null, `${what}: it is rolled against no number`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, turn ? [turn] : [], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, undefined), cardIn("fr", kind, by, behindFront(translate, "fr", french, roll, null)), `${what}: a French table's card`);
  assert.equal(rollCardLabel(es, roll, undefined), cardIn("es", kind, by, behindFront(translate, "es", spanish, roll, null)), `${what}: a Spanish table's card`);
  assert.equal(rollCardLabel(de, roll, undefined), cardIn("de", kind, by, behindFront(translate, "de", german, roll, null)), `${what}: a German table's card`);
}

// ---- a miss turned onto another creature ----

// A Hunter with the pick that turns a miss.
const hunter = (name) => hero(name, "ranger", "Hunter", 15, { abilities: { dex: 16 } });
const TIDE = "Superior Hunter's Defense: Stand Against the Tide";

await test("Stand Against the Tide (enemy_attack misses a Hunter, use_reaction names another creature): the attack rolled again is \"Club again (Stand Against the Tide) vs Wolf\", a die said \"again\" with the creature's attack what it names and the other creature the roll's target by its id, in the twelfth version of the words; its damage is \"Club (Stand Against the Tide) vs Wolf\", the attack and the creature in the second version; both are the attacker's rolls on no sheet, and a French table reads \"Gourdin à nouveau\" and \"c/\"", async () => {
  const { world, kit, heroes: [hale], foes: { Goblin: goblin, Wolf: wolf } } = await table([hunter("Hale")], [{ name: "Goblin" }, { name: "Wolf", ac: 5 }]);
  pick(world, hale, TIDE);
  untouchable(world, hale);
  kit.place(hale.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.place(wolf.id, 4, 5);
  await misses(world, kit, goblin, hale);
  // The club's d20 again (an 18 is 22 through AC 5), then its d6.
  const { out, made } = await rolled(world, [18, 5], () => react(world, hale, "Stand Against the Tide", { targetEnemyId: wolf.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack", "damage"]);
  holds(made[0], {
    kind: "attack",
    before: "Club again (Stand Against the Tide) vs Wolf",
    parts: again("again", "Stand Against the Tide", asEnemy(wolf)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin à nouveau (Stand Against the Tide) c/ Wolf",
    spanish: "Club otra vez (Stand Against the Tide) contra Wolf",
    german: "Knüppel erneut (Stand Against the Tide) gegen Wolf",
  });
  assert.equal(made[0].expression, "1d20+4");
  holds(made[1], {
    before: "Club (Stand Against the Tide) vs Wolf",
    parts: turned("Stand Against the Tide", asEnemy(wolf)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin (Stand Against the Tide) c/ Wolf",
    spanish: "Club (Stand Against the Tide) contra Wolf",
    german: "Knüppel (Stand Against the Tide) gegen Wolf",
  });
  assert.equal(kit.enemy(wolf.id).currentHp, 400 - 7, "the club's 5 and 2 land on the other creature");
});

await test("Tipsy Sway (enemy_attack misses a Drunken Master, use_reaction names another creature within 5 feet): the damage of the miss turned is \"Club (Tipsy Sway) vs Wolf\", the attacker's roll", async () => {
  const { world, kit, heroes: [mae], foes: { Goblin: goblin, Wolf: wolf } } = await table([hero("Mae", "monk", "Way of the Drunken Master", 6, { abilities: { dex: 16, wis: 14 }, equipment: [] })], [{ name: "Goblin" }, { name: "Wolf" }]);
  untouchable(world, mae);
  kit.place(mae.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.place(wolf.id, 4, 5);
  await misses(world, kit, goblin, mae);
  // The club's d6: the miss rolled none.
  const { out, made } = await rolled(world, [5], () => react(world, mae, "Tipsy Sway", { targetEnemyId: wolf.id }), { keep: true });
  assert.deepEqual(kinds(made), ["damage"]);
  holds(made[0], {
    before: "Club (Tipsy Sway) vs Wolf",
    parts: turned("Tipsy Sway", asEnemy(wolf)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin (Tipsy Sway) c/ Wolf",
    spanish: "Club (Tipsy Sway) contra Wolf",
    german: "Knüppel (Tipsy Sway) gegen Wolf",
  });
  assert.equal(kit.enemy(wolf.id).currentHp, 400 - 7);
});

// An enchanter, who holds Instinctive Charm from 6th level.
const enchanter = (name) => hero(name, "wizard", "School of Enchantment", 6, { abilities: { int: 16 } });

await test("Instinctive Charm on an attack that missed (enemy_attack misses an enchanter, use_reaction, and the attacker fails its save): the miss lands on the creature closest to the attacker as \"Club (Instinctive Charm) vs Wolf\", the creature by its id; where a character is closest it is \"Club (Instinctive Charm) vs Borin\", the character by theirs", async () => {
  {
    const { world, kit, heroes: [enna], foes: { Goblin: goblin, Wolf: wolf } } = await table([enchanter("Enna")], [{ name: "Goblin" }, { name: "Wolf" }]);
    untouchable(world, enna);
    kit.place(enna.id, 5, 5);
    kit.place(goblin.id, 5, 6);
    kit.place(wolf.id, 5, 7);
    await misses(world, kit, goblin, enna);
    // The goblin's d20 (a 2 fails), then the club's d6: the 14 that missed
    // the enchanter hits AC 12.
    const { out, made } = await rolled(world, [2, 5], () => react(world, enna, "Instinctive Charm"), { keep: true });
    assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
    holds(made[1], {
      before: "Club (Instinctive Charm) vs Wolf",
      parts: turned("Instinctive Charm", asEnemy(wolf)),
      by: asEnemy(goblin),
      turn: out.turnId,
      french: "Gourdin (Instinctive Charm) c/ Wolf",
      spanish: "Club (Instinctive Charm) contra Wolf",
      german: "Knüppel (Instinctive Charm) gegen Wolf",
    });
    assert.equal(kit.enemy(wolf.id).currentHp, 400 - 7);
  }
  {
    const { world, kit, heroes: [enna, borin], foes: { Goblin: goblin } } = await table([enchanter("Enna"), fighter("Borin", { ac: 12, acOverride: true })], [{ name: "Goblin" }]);
    untouchable(world, enna);
    kit.place(enna.id, 5, 5);
    kit.place(goblin.id, 5, 6);
    kit.place(borin.id, 5, 7);
    await misses(world, kit, goblin, enna);
    const { out, made } = await rolled(world, [2, 5], () => react(world, enna, "Instinctive Charm"), { keep: true });
    assert.deepEqual(kinds(made), ["saving_throw", "damage"]);
    holds(made[1], {
      before: "Club (Instinctive Charm) vs Borin",
      parts: turned("Instinctive Charm", asSheet(borin)),
      by: asEnemy(goblin),
      turn: out.turnId,
      french: "Gourdin (Instinctive Charm) c/ Borin",
      spanish: "Club (Instinctive Charm) contra Borin",
      german: "Knüppel (Instinctive Charm) gegen Borin",
    });
    assert.equal(world.sheet(borin.id).currentHp, 300 - 7);
  }
});

// ---- an attack's d20 rolled again ----

// A fighter with a shield on their arm and the style that covers an ally.
const shielded = (name) => fighter(name, { level: 3, equipment: [...GEAR, { name: "Shield", qty: 1, equipped: true }] });

await test("Protection (enemy_attack hits an ally beside a fighter with the style and a shield, use_reaction names the ally): the d20 rolled to keep the lower is \"Club again, at disadvantage (Protection) vs Rook\", a die said \"again_disadvantage\", the creature's roll on no sheet, which a French table reads \"Gourdin à nouveau, avec désavantage\", a Spanish one \"otra vez, con desventaja\" and a German one \"erneut, mit Nachteil\"", async () => {
  const { world, kit, heroes: [garr, rook], foes: { Goblin: goblin } } = await table([shielded("Garr"), hero("Rook", "rogue", "", 5, { abilities: { dex: 16 } })], [{ name: "Goblin" }]);
  pick(world, garr, "Fighting Style: Protection");
  kit.place(garr.id, 5, 4);
  kit.place(rook.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, rook);
  // The club's d20 again: a 2 is kept, and misses.
  const { out, made } = await rolled(world, [2], () => react(world, garr, "Protection", { targetCharacterId: rook.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Club again, at disadvantage (Protection) vs Rook",
    parts: again("again_disadvantage", "Protection", asSheet(rook)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin à nouveau, avec désavantage (Protection) c/ Rook",
    spanish: "Club otra vez, con desventaja (Protection) contra Rook",
    german: "Knüppel erneut, mit Nachteil (Protection) gegen Rook",
  });
  assert.equal(made[0].expression, "1d20");
  assert.equal(world.sheet(rook.id).currentHp, 300, "the hit points the club took come back");
});

await test("Shadowy Dodge (enemy_attack hits a Gloom Stalker, use_reaction): the d20 a reaction of the feature tables lays disadvantage on is \"Club again, at disadvantage (Shadowy Dodge) vs Sable\", the holder the roll's target by their id", async () => {
  const { world, kit, heroes: [sable], foes: { Goblin: goblin } } = await table([hero("Sable", "ranger", "Gloom Stalker", 15, { abilities: { dex: 16, wis: 14 } })], [{ name: "Goblin" }]);
  pick(world, sable, "Shadowy Dodge");
  kit.place(sable.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, sable);
  const { out, made } = await rolled(world, [2], () => react(world, sable, "Shadowy Dodge"), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Club again, at disadvantage (Shadowy Dodge) vs Sable",
    parts: again("again_disadvantage", "Shadowy Dodge", asSheet(sable)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin à nouveau, avec désavantage (Shadowy Dodge) c/ Sable",
    spanish: "Club otra vez, con desventaja (Shadowy Dodge) contra Sable",
    german: "Knüppel erneut, mit Nachteil (Shadowy Dodge) gegen Sable",
  });
});

await test("a steel defender's Deflect Attack (use_resource Steel Defender, enemy_attack hits the artificer, use_reaction Deflect Attack by the defender): the d20 is \"Club again, at disadvantage (Deflect Attack) vs Bryn's Steel Defender\", against the defender whose reaction it is, as before", async () => {
  const { world, kit, heroes: [bryn], foes: { Goblin: goblin } } = await table([hero("Bryn", "artificer", "Battle Smith", 3, { abilities: { int: 16 }, equipment: GEAR })], [{ name: "Goblin" }], {
    early: async (world, [bryn]) => {
      await rolled(world, [], () => spend(world, bryn, "Steel Defender"));
    },
  });
  const defender = world.sheet(summonsOf(world.campaignId, bryn.id)[0].id);
  kit.place(bryn.id, 5, 5);
  kit.place(defender.id, 6, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, kit, goblin, bryn);
  const { out, made } = await rolled(world, [3], () => react(world, defender, "Deflect Attack", { targetCharacterId: bryn.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  const before = `Club again, at disadvantage (Deflect Attack) vs ${defender.name}`;
  holds(made[0], {
    kind: "attack",
    before,
    parts: again("again_disadvantage", "Deflect Attack", asSheet(defender)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: `Gourdin à nouveau, avec désavantage (Deflect Attack) c/ ${defender.name}`,
    spanish: `Club otra vez, con desventaja (Deflect Attack) contra ${defender.name}`,
    german: `Knüppel erneut, mit Nachteil (Deflect Attack) gegen ${defender.name}`,
  });
});

// A Rune Knight, who holds Runic Shield from 7th level.
const runeKnight = (name) => hero(name, "fighter", "Rune Knight", 7, { abilities: scores(16) });

await test("Runic Shield (enemy_attack hits an ally, use_reaction names the ally): the one d20 in place of the die that counted is \"Club again (Runic Shield) vs Borin\", a die said \"again\", which a French table reads \"Gourdin à nouveau (Runic Shield) c/ Borin\"", async () => {
  const { world, kit, heroes: [kara, borin], foes: { Goblin: goblin } } = await table([runeKnight("Kara"), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(kara.id, 5, 5);
  kit.place(borin.id, 5, 7);
  kit.place(goblin.id, 5, 8);
  await club(world, kit, goblin, borin);
  // The d20 again: a 3 is 7, and misses.
  const { out, made } = await rolled(world, [3], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Club again (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin)),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin à nouveau (Runic Shield) c/ Borin",
    spanish: "Club otra vez (Runic Shield) contra Borin",
    german: "Knüppel erneut (Runic Shield) gegen Borin",
  });
  assert.equal(made[0].expression, "1d20");
  assert.equal(world.sheet(borin.id).currentHp, 300);
});

// A companion turned on the party beside the ally they strike, a Rune Knight
// two squares off, and the goblin out of everyone's way. `gear`: what the
// turncoat carries.
async function turncoatTable(gear = GEAR) {
  const { world, kit, heroes: [kara, borin, aldric], foes: { Goblin: goblin } } = await table([runeKnight("Kara"), fighter("Borin"), fighter("Aldric", { level: 3, equipment: gear })], [{ name: "Goblin" }]);
  moveToSide(world.campaign(), aldric.id, "foe");
  kit.place(kara.id, 5, 5);
  kit.place(borin.id, 5, 7);
  kit.place(aldric.id, 5, 8);
  kit.place(goblin.id, 12, 12);
  return { world, kit, kara, borin, aldric, goblin };
}
// The turncoat's weapon hits the ally on the turncoat's turn: its d20 and
// its d8.
async function turncoatHits(world, kit, aldric, borin) {
  kit.giveTurn(aldric.id);
  kit.freshRound();
  await rolled(world, [16, 4], () => world.invoke("pc_attack", { characterId: aldric.id, targetEnemyId: borin.id }), { keep: true });
}
const LONGSWORD = { kind: "weapon", key: "longsword", name: "Longsword" };

await test("Runic Shield on the attack of a character fighting the party (a companion turned on the party, pc_attack hits an ally with a longsword, use_reaction names the ally): \"Longsword again (Runic Shield) vs Borin\", the weapon by its row as the hit's record kept it, which a French table reads \"Épée longue à nouveau (Runic Shield) c/ Borin\", and the character's roll", async () => {
  const { world, kit, kara, borin, aldric } = await turncoatTable();
  await turncoatHits(world, kit, aldric, borin);
  // The record keeps what the attack was made with beside its name.
  const record = freshLastHit(world.campaignId, borin.id);
  assert.equal(record.attack, "Longsword");
  assert.deepEqual(record.used, LONGSWORD);
  assert.equal("note" in record, false);
  // A seat is sent the hit by its name, as before, and nothing of what the
  // record keeps beside it.
  const [sent] = activePublicEncounter(world.campaignId).lastHits;
  assert.equal(sent.attack, "Longsword");
  assert.deepEqual([sent.used, sent.note], [undefined, undefined]);
  const { out, made } = await rolled(world, [2], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Longsword again (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin), LONGSWORD),
    by: asSheet(aldric),
    turn: out.turnId,
    french: "Épée longue à nouveau (Runic Shield) c/ Borin",
    spanish: "Longsword otra vez (Runic Shield) contra Borin",
    german: "Langschwert erneut (Runic Shield) gegen Borin",
  });
});

await test("a hit's record written before it kept what was used (the same hit, its record stored with the weapon's name alone): Runic Shield's d20 names the weapon as an effect by that name, shown as written in every language, as it did", async () => {
  const { world, kit, kara, borin, aldric } = await turncoatTable();
  await turncoatHits(world, kit, aldric, borin);
  const { used, ...before } = freshLastHit(world.campaignId, borin.id);
  assert.deepEqual(used, LONGSWORD);
  writeLastHit(world.campaignId, before);
  assert.equal("used" in freshLastHit(world.campaignId, borin.id), false);
  const { out, made } = await rolled(world, [2], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Longsword again (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin), { kind: "effect", name: "Longsword" }),
    by: asSheet(aldric),
    turn: out.turnId,
    french: "Longsword à nouveau (Runic Shield) c/ Borin",
    spanish: "Longsword otra vez (Runic Shield) contra Borin",
    german: "Longsword erneut (Runic Shield) gegen Borin",
  });
});

await test("Runic Shield on a weapon carried under another name than its row's (the turncoat's \"Longsword +1\"): the record keeps the name with the row's key, and the d20 rolled again reads \"Longsword +1\" as written in every language, as the attack's own roll does", async () => {
  const { world, kit, kara, borin, aldric } = await turncoatTable([{ name: "Longsword +1", qty: 1, equipped: true }]);
  await turncoatHits(world, kit, aldric, borin);
  const carried = { kind: "weapon", key: "longsword", name: "Longsword +1" };
  assert.deepEqual(freshLastHit(world.campaignId, borin.id).used, carried);
  const { out, made } = await rolled(world, [2], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Longsword +1 again (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin), carried),
    by: asSheet(aldric),
    turn: out.turnId,
    french: "Longsword +1 à nouveau (Runic Shield) c/ Borin",
    spanish: "Longsword +1 otra vez (Runic Shield) contra Borin",
    german: "Longsword +1 erneut (Runic Shield) gegen Borin",
  });
});

await test("Runic Shield on a turncoat's opportunity attack (the ally walks out of the turncoat's reach, their player's own move; use_reaction names the ally): the record keeps the weapon and the engine's note beside the name \"Longsword (opportunity attack)\", and the d20 is \"Longsword again (opportunity attack) (Runic Shield) vs Borin\", which a French table reads \"Épée longue à nouveau (attaque d’opportunité) (Runic Shield) c/ Borin\"", async () => {
  const { world, kit, kara, borin, aldric } = await turncoatTable();
  kit.giveTurn(borin.id);
  kit.freshRound();
  // The turncoat's d20 and the longsword's d8 as Borin walks off.
  const route = await world.route("campaigns/[campaignId]/battle-map/move");
  world.signIn({ id: borin.userId });
  await rolled(world, [16, 4], async () => {
    const response = await route.POST(new Request("http://odm.test/move", { method: "POST", body: JSON.stringify({ x: 5, y: 4 }) }), { params: Promise.resolve({ campaignId: world.campaignId }) });
    assert.equal(response.status, 200, await response.clone().text());
  }, { keep: true });
  const record = freshLastHit(world.campaignId, borin.id);
  assert.equal(record.attack, "Longsword (opportunity attack)");
  assert.deepEqual(record.used, LONGSWORD);
  assert.equal(record.note, "opportunity");
  const { out, made } = await rolled(world, [2], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Longsword again (opportunity attack) (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin), LONGSWORD, "opportunity"),
    by: asSheet(aldric),
    turn: out.turnId,
    french: "Épée longue à nouveau (attaque d’opportunité) (Runic Shield) c/ Borin",
    spanish: "Longsword otra vez (ataque de oportunidad) (Runic Shield) contra Borin",
    german: "Langschwert erneut (Gelegenheitsangriff) (Runic Shield) gegen Borin",
  });
});

await test("Runic Shield on a creature's opportunity attack (the ally walks out of the goblin's reach; use_reaction names the ally): the record keeps the creature's action and the engine's note beside the name \"Club (opportunity attack)\", and the d20 is \"Club again (opportunity attack) (Runic Shield) vs Borin\", the club read through the creature attack names, which a French table reads \"Gourdin à nouveau (attaque d’opportunité) (Runic Shield) c/ Borin\"", async () => {
  const { world, kit, heroes: [kara, borin], foes: { Goblin: goblin } } = await table([runeKnight("Kara"), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(kara.id, 5, 5);
  kit.place(borin.id, 5, 7);
  kit.place(goblin.id, 5, 8);
  kit.giveTurn(borin.id);
  kit.freshRound();
  // The club's d20 and its d6 as Borin walks off.
  await rolled(world, [16, 4], () => resolveOpportunityAttacks(world.campaign(), borin.id, { x: 5, y: 7 }, { x: 5, y: 5 }, false, [{ x: 5, y: 6 }, { x: 5, y: 5 }]), { keep: true });
  const record = freshLastHit(world.campaignId, borin.id);
  assert.equal(record.attack, "Club (opportunity attack)");
  assert.deepEqual(record.used, CLUB);
  assert.equal(record.note, "opportunity");
  const { out, made } = await rolled(world, [3], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Club again (opportunity attack) (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin), CLUB, "opportunity"),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Gourdin à nouveau (attaque d’opportunité) (Runic Shield) c/ Borin",
    spanish: "Club otra vez (ataque de oportunidad) (Runic Shield) contra Borin",
    german: "Knüppel erneut (Gelegenheitsangriff) (Runic Shield) gegen Borin",
  });
});

// Protection reads the hit's record through the same two functions as Runic
// Shield (reaction-tools.ts protection), so a turncoat's weapon is said by
// its row there too.
await test("Protection on the attack of a character fighting the party (pc_attack hits an ally beside a fighter with the style and a shield, use_reaction names the ally): \"Longsword again, at disadvantage (Protection) vs Borin\", the weapon by its row as the hit's record kept it, which a French table reads \"Épée longue à nouveau, avec désavantage (Protection) c/ Borin\"", async () => {
  const { world, kit, heroes: [garr, borin, aldric] } = await table([shielded("Garr"), fighter("Borin"), fighter("Aldric", { level: 3 })], [{ name: "Goblin" }]);
  pick(world, garr, "Fighting Style: Protection");
  moveToSide(world.campaign(), aldric.id, "foe");
  kit.place(garr.id, 5, 6);
  kit.place(borin.id, 5, 7);
  kit.place(aldric.id, 5, 8);
  kit.place(world.enemies()[0].id, 12, 12);
  await turncoatHits(world, kit, aldric, borin);
  assert.deepEqual(freshLastHit(world.campaignId, borin.id).used, LONGSWORD);
  // The longsword's d20 again: a 2 is kept, and misses.
  const { out, made } = await rolled(world, [2], () => react(world, garr, "Protection", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Longsword again, at disadvantage (Protection) vs Borin",
    parts: again("again_disadvantage", "Protection", asSheet(borin), LONGSWORD),
    by: asSheet(aldric),
    turn: out.turnId,
    french: "Épée longue à nouveau, avec désavantage (Protection) c/ Borin",
    spanish: "Longsword otra vez, con desventaja (Protection) contra Borin",
    german: "Langschwert erneut, mit Nachteil (Protection) gegen Borin",
  });
});

// A turncoat's spell attack is a spell on the hit's record, by its row, as
// the attack's own roll said it.
await test("Runic Shield on a spell attack of a character fighting the party (pc_attack hits an ally with Fire Bolt, use_reaction names the ally): the record keeps the spell as the attack's own roll was worded from it, and the d20 rolled again is \"Fire Bolt again (Runic Shield) vs Borin\", which a French table reads in French", async () => {
  const mage = hero("Aldric", "wizard", "", 3, { abilities: { int: 16 }, spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 } }, known: [], prepared: [], cantrips: ["Fire Bolt"] } });
  const { world, kit, heroes: [kara, borin, aldric] } = await table([runeKnight("Kara"), fighter("Borin"), mage], [{ name: "Goblin" }]);
  moveToSide(world.campaign(), aldric.id, "foe");
  kit.place(kara.id, 5, 5);
  kit.place(borin.id, 5, 7);
  kit.place(aldric.id, 5, 12);
  kit.place(world.enemies()[0].id, 15, 15);
  kit.giveTurn(aldric.id);
  kit.freshRound();
  // Fire Bolt's d20 and its d10.
  const cast = await rolled(world, [16, 4], () => world.invoke("pc_attack", { characterId: aldric.id, targetEnemyId: borin.id, spell: "Fire Bolt" }), { keep: true });
  const own = cast.made.find((roll) => roll.kind === "attack");
  assert.ok(own, "the spell attack rolled no d20");
  const record = freshLastHit(world.campaignId, borin.id);
  assert.equal(record.attack, "Fire Bolt");
  assert.equal(record.used.kind, "spell");
  assert.deepEqual(record.used, own.parts.used);
  const { out, made } = await rolled(world, [2], () => react(world, kara, "Runic Shield", { targetCharacterId: borin.id }), { keep: true });
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Fire Bolt again (Runic Shield) vs Borin",
    parts: again("again", "Runic Shield", asSheet(borin), own.parts.used),
    by: asSheet(aldric),
    turn: out.turnId,
    french: "Trait de feu à nouveau (Runic Shield) c/ Borin",
    spanish: "Fire Bolt otra vez (Runic Shield) contra Borin",
    german: "Fire Bolt erneut (Runic Shield) gegen Borin",
  });
});

// ---- a creature's attack at what a character left on the board ----

await test("a creature's attack at a knight's echo (use_resource Manifest Echo, enemy_attack names \"Aria's echo\"): \"Goblin: Club at Aria's echo (AC 17)\", a die said \"at_ac\" with the attack, the echo's Armor Class and the creature in front by its id, the echo furniture of the board with no id, which a French table reads \"Goblin : Gourdin sur Aria's echo (CA 17)\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([hero("Aria", "fighter", "Echo Knight", 5, { abilities: { str: 16 }, equipment: GEAR })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 9, 9);
  await rolled(world, [], () => spend(world, aria, "Manifest Echo"));
  kit.enemyTurn(goblin.id);
  kit.freshRound();
  // The club's d20: a 15 is 19 through AC 14 and the knight's +3. A hit
  // destroys the echo and rolls no damage.
  const { out, made } = await rolled(world, [15], () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: "Aria's echo" }));
  assert.deepEqual(kinds(made), ["attack"]);
  holds(made[0], {
    kind: "attack",
    before: "Goblin: Club at Aria's echo (AC 17)",
    parts: aimed("at_ac", goblin, "Aria's echo", 17),
    by: asEnemy(goblin),
    turn: out.turnId,
    french: "Goblin : Gourdin sur Aria's echo (CA 17)",
    spanish: "Goblin: Club contra Aria's echo (CA 17)",
    german: "Goblin: Knüppel auf Aria's echo (RK 17)",
  });
  assert.equal(made[0].expression, "1d20+4");
});

// A warlock of The Undead, who projects their spirit from 14th level.
const undead = (name) => hero(name, "warlock", "The Undead", 20, { abilities: { cha: 16 }, ac: 14, acOverride: true });

await test("a creature's attack at the body a projected spirit left (use_resource Spirit Projection, the spirit moved off, enemy_attack names \"Aria's body\"): the attack is \"Goblin: Club at Aria's body (AC 14, unconscious: advantage)\", two d20 keeping the higher; its damage from 10 feet off is \"Goblin: Club at Aria's body\", and from beside the body \"Goblin: Club at Aria's body (critical)\", each a die with the creature in front, which a French table reads \"inconscient : avantage\" and \"critique\"", async () => {
  // Its club reaches 10 feet, so the swing from 10 feet off is made from
  // there: a club of 5 feet walks in beside the body first, as it does to
  // anyone (enemy-prop-approach.ts), and every hit from there is a critical.
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([undead("Aria")], [{ name: "Goblin", stats: { attacks: [{ ...DUMMY.attacks[0], mode: "melee", reach: 10 }] } }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  await rolled(world, [], () => spend(world, aria, "Spirit Projection"));
  // The spirit walks off; the body stays on its square.
  kit.place(aria.id, 1, 1);
  const strike = () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: "Aria's body" });
  kit.enemyTurn(goblin.id);
  kit.freshRound();
  // The two d20 (the 12 is kept: 16 through AC 14), the club's d6, then the
  // d20 that keeps the projection up through the damage.
  const far = await rolled(world, [3, 12, 4, 20], strike);
  assert.deepEqual(kinds(far.made).slice(0, 2), ["attack", "damage"]);
  holds(far.made[0], {
    kind: "attack",
    before: "Goblin: Club at Aria's body (AC 14, unconscious: advantage)",
    parts: aimed("at_ac_unconscious", goblin, "Aria's body", 14),
    by: asEnemy(goblin),
    turn: far.out.turnId,
    french: "Goblin : Gourdin sur Aria's body (CA 14, inconscient : avantage)",
    spanish: "Goblin: Club contra Aria's body (CA 14, inconsciente: ventaja)",
    german: "Goblin: Knüppel auf Aria's body (RK 14, bewusstlos: Vorteil)",
  });
  assert.equal(far.made[0].expression, "2d20kh1+4");
  holds(far.made[1], {
    before: "Goblin: Club at Aria's body",
    parts: aimed("at", goblin, "Aria's body"),
    by: asEnemy(goblin),
    turn: far.out.turnId,
    french: "Goblin : Gourdin sur Aria's body",
    spanish: "Goblin: Club contra Aria's body",
    german: "Goblin: Knüppel auf Aria's body",
  });
  assert.equal(far.made[1].expression, "1d6+2");
  assert.equal(world.sheet(aria.id).currentHp, 300 - 3, "the blow lands on the warlock's own hit points, halved: a projected spirit resists a club");

  // From beside the body, any hit is a critical: the club's dice twice.
  kit.place(goblin.id, 5, 6);
  kit.enemyTurn(goblin.id);
  kit.freshRound();
  const near = await rolled(world, [3, 12, 4, 4, 20], strike);
  assert.deepEqual(kinds(near.made).slice(0, 2), ["attack", "damage"]);
  holds(near.made[1], {
    before: "Goblin: Club at Aria's body (critical)",
    parts: aimed("at_critical", goblin, "Aria's body"),
    by: asEnemy(goblin),
    turn: near.out.turnId,
    french: "Goblin : Gourdin sur Aria's body (critique)",
    spanish: "Goblin: Club contra Aria's body (crítico)",
    german: "Goblin: Knüppel auf Aria's body (kritisch)",
  });
  assert.equal(near.made[1].expression, "1d6+1d6+2");
});

// ---- a creature the GM keeps off the board ----

await test("a creature the GM keeps off the board that a turned attack lands on, and one whose own attack is rolled again (Stand Against the Tide onto a hidden creature; a hidden creature's hit on a Gloom Stalker, then Shadowy Dodge): on record each roll names it, and a seat that does not see the whole map is sent \"Club again (Stand Against the Tide) vs someone unseen\", \"Club (Stand Against the Tide) vs someone unseen\" with neither its name nor its id, and the second roll of the hidden creature's club in words that name nothing of it", async () => {
  const { world, kit, heroes: [hale, sable], foes: { Goblin: goblin, Bandit: bandit } } = await table([hunter("Hale"), hero("Sable", "ranger", "Gloom Stalker", 15, { abilities: { dex: 16, wis: 14 } })], [{ name: "Goblin" }, { name: "Bandit", ac: 5 }, { name: "Bandit Captain" }]);
  pick(world, hale, TIDE);
  pick(world, sable, "Shadowy Dodge");
  untouchable(world, hale);
  kit.place(hale.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.place(bandit.id, 4, 5);
  kit.place(sable.id, 3, 5);
  setTokenHidden(kit.token(bandit.id).id, true);
  await misses(world, kit, goblin, hale);
  const tide = await rolled(world, [18, 5], () => react(world, hale, "Stand Against the Tide", { targetEnemyId: bandit.id }), { keep: true });
  // The hidden creature's own club on the stalker, then the stalker's dodge.
  const blow = await club(world, kit, bandit, sable);
  const struck = oneOf(blow.made, "Club vs Sable", "attack");
  const dodge = await rolled(world, [2], () => react(world, sable, "Shadowy Dodge"), { keep: true });

  // On record each names its creature, for the seats owed it.
  const repeated = oneOf(tide.made, "Club again (Stand Against the Tide) vs Bandit", "attack");
  const landed = oneOf(tide.made, "Club (Stand Against the Tide) vs Bandit");
  const dodged = oneOf(dodge.made, "Club again, at disadvantage (Shadowy Dodge) vs Sable", "attack");
  assert.deepEqual(repeated.parts, again("again", "Stand Against the Tide", asEnemy(bandit)));
  assert.deepEqual(landed.parts, turned("Stand Against the Tide", asEnemy(bandit)));
  assert.deepEqual(dodged.attacker, asEnemy(bandit));

  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const visible = listRollsVisibleTo(world.campaignId, caps, [hale.id, sable.id], 40);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  assert.equal(leaks(visible), true, "the rolls on record do not name the creature");
  const seat = hiddenFromSeat(world.campaignId, caps.fullMap, visible);
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  const sent = (roll) => seat.find((entry) => entry.id === roll.id);
  assert.ok(sent(repeated) && sent(landed) && sent(dodged), "the seat is not sent the three rolls");
  assert.equal(leaks([sent(repeated), sent(landed)]), false, "a turned attack sent to the seat names the hidden creature");

  assert.equal(sent(repeated).detail, "Club again (Stand Against the Tide) vs someone unseen");
  assert.deepEqual(sent(repeated).parts, again("again", "Stand Against the Tide", { kind: "unseen" }));
  assert.equal(rollCardLabel(fr, sent(repeated), undefined), "Goblin · Jet d’attaque (Gourdin à nouveau (Stand Against the Tide) c/ quelqu’un hors de vue)");

  assert.equal(sent(landed).detail, "Club (Stand Against the Tide) vs someone unseen");
  assert.deepEqual(sent(landed).parts, turned("Stand Against the Tide", { kind: "unseen" }));
  assert.equal(rollCardLabel(fr, sent(landed), undefined), "Goblin · Dégâts (Gourdin (Stand Against the Tide) c/ quelqu’un hors de vue)");
  assert.equal(rollCardLabel(es, sent(landed), undefined), `Goblin · Daño (Club (Stand Against the Tide) contra ${translate("es", "someone unseen")})`);

  // The hidden creature's own attack rolled again: its sentence and its
  // parts name the club and the stalker, and nothing of the creature. Whose
  // roll it is reads as on the creature's own attack before it, the name
  // "Someone unseen": that field is the door's, the same on every roll, and
  // not this family's to hold.
  assert.equal(sent(dodged).detail, "Club again, at disadvantage (Shadowy Dodge) vs Sable");
  assert.deepEqual(sent(dodged).parts, again("again_disadvantage", "Shadowy Dodge", asSheet(sable)));
  assert.equal(leaks([sent(dodged).detail, sent(dodged).parts]), false, "the words of a hidden creature's attack rolled again name it");
  assert.equal(sent(dodged).attacker.name, "Someone unseen");
  assert.deepEqual(sent(dodged).attacker, sent(struck).attacker, "whose roll the second d20 is, beside the first");
  assert.ok(rollCardLabel(fr, sent(dodged), undefined).endsWith(" · Jet d’attaque (Gourdin à nouveau, avec désavantage (Shadowy Dodge) c/ Sable)"), rollCardLabel(fr, sent(dodged), undefined));
});

await finish();
