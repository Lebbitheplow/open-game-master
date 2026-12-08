// The fifth family, last part: the GM's own dice, through the doors
// (issue #1064, step 2).
//
// The dice the table's own rules roll with no feature behind them (a table
// of the GM's own, the hit die of a level gained, the hit dice of a short
// rest, the hours a stabilized creature waits, whether someone of the story
// agrees, a stranger's reaction, healing the GM's dice roll) write no
// sentence any more. The site says what the roll is in fields
// (src/lib/roll-parts.ts ownDieParts, featureParts, and dieParts with
// dieSaid), the door stores the English sentence built from them, and a card
// is worded from the fields in the reader's language (src/lib/roll-words.ts
// GM_DICE, PLUS_DICE). Each case runs a real call and holds the roll it
// stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words, and are these and nothing more: a die said
//     "plain" in the ninth version of the words for a table by its name; a
//     thing and whom it is for in the first version for healing the GM named
//     in words; and for the rest the fifteenth version, a die's sentence
//     added with this part (with the number it counts, the dice it says,
//     whom it names, and the dice it says after itself as a list of the
//     engine's own ids), or the engine's own "Healing" for healing nobody
//     named;
//   - no rule reads an ability, a skill or a resistance back of it;
//   - who it is recorded for, whose roll it is, who asked for it, who may
//     see it and the turn or the line it is on are what they were before;
//   - a French table's card reads in French, a Spanish and a German one in
//     theirs. A table's name, a GM's words for healing and a feature's name
//     are shown as written.
//
// The sites, each by the real call that reaches it:
//   - a table of the GM's own (the roll-tables route's POST, as the GM of a
//     table a person runs): one rolled behind the screen, and one that deals
//     without replacement shown to the table, whose die is what is left;
//   - the hit die of a level gained (the sheet route's PATCH at a table
//     whose hit points are rolled);
//   - healing the GM's dice roll (ai-gate.ts, the `heal` tool sent with
//     dice): from the console and from an AI GM's turn, with the GM's words
//     for it and with none, words longer than the sixty characters kept, on
//     a character's pet, on nobody the call names, and on a creature of the
//     fight (the last two calls are refused by the tool behind the gate,
//     which heals characters only; the gate has rolled and recorded by
//     then, as it did before);
//   - the hours a stabilized creature waits (death.ts rollStableTimer):
//     after `stabilize` (on the call's turn), after a third death save
//     succeeds as a turn starts (on the line the save posts), and after a
//     blow that knocks out (`enemy_attack` with nonlethal);
//   - a short rest's hit dice (hit-dice.ts, both doors): one die, several,
//     with a bard's Song of Rest, with a Chef's meal, with both, and inside
//     a genie's Sanctuary Vessel, spent by the GM's `take_rest` on the
//     server's dice; a player's own spend through the sheet's hit-dice
//     route, with the dice they rolled at the table and on the server's
//     dice; and the GM's spend for a player on physical dice, which deals a
//     waiting card (held to its own sentence and fields) and lands as that
//     player's dice;
//   - whether someone of the story agrees (`romance_advance`), behind the
//     screen;
//   - a stranger's reaction (`npc_reaction`), bare and with a modifier;
//   - a creature the GM keeps off the board: healing dice sent for one are
//     "someone unseen" on the roll's own row, and a roll that named it while
//     it was in sight is sent to a seat that does not see the whole map with
//     neither its name nor its id.
//
// Not driven here:
//   - Rage Beyond Death's fall as the rage ends (mt-fb-rage-death.ts) and a
//     Periapt of Wound Closure at a turn's start (death.ts): the same
//     rollStableTimer, reached here three ways;
//   - Dwarven Fortitude's hit die and a genre cure's (action-tools.ts,
//     genre-b-cure.ts): the same spendHitDice with no song and no meal,
//     which stores "short rest: 1 hit die" as the rest's own spend does;
//   - a short rest's default spend with no `spend` named (rest-tools.ts):
//     the same spendHitDice by the same arguments;
//   - someone of the story whose name is a hidden creature's ("Someone
//     unseen: whether they agree"), a table or healing words that hold a
//     hidden creature's name, and a reader that does not know the fifteenth
//     version: held by their words alone in scripts/test-roll-words.mjs,
//     which holds every sentence above word for word too.
//
// Healing's sentences are not what the site wrote by hand, in two ways.
// The site wrote "Healing vs Aria", as an attack's sentence does; healing
// lands "on" whom it heals now, "Healing on Aria" (upstream issue #1275),
// so each healing case's `before` is the sentence as it reads today. And
// for healing dice sent for a creature the GM keeps off the board, the
// hand-written line took the creature's name from board-hidden.ts
// shownName, which says "Someone unseen" with a capital, and stored
// "Healing vs Someone unseen"; the fields name it as every other roll's
// target does, and store "Healing on someone unseen". Its case says so.
//
// Every class, subclass, feature and feat here is one the bundled rules
// know, and every creature is set by hand, so the suite reads the same with
// and without a content pack.

import assert from "node:assert/strict";
import { call as callRoute } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { patchSheetAs, XP_BY_LEVEL } from "./lib/enforce-srd-progression.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-gm-dice-words");

const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor, setDmMode, setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { createDmTurn, listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const relationships = await import("../src/lib/db/relationships.ts");
const { insertRollTable } = await import("../src/lib/db/roll-tables.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { subscribe } = await import("../src/lib/events.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { DICE_WORDS_VERSION, GM_DICE_VERSION, makesWords, rollSentence, rollWords, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const reader = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const fr = reader("fr");
const es = reader("es");
const de = reader("de");

// The three versions these rolls are made in, by their numbers: rows are
// never rewritten, so a number that moved would strand the ones already
// stored.
assert.deepEqual([WORDS_VERSION, DICE_WORDS_VERSION, GM_DICE_VERSION], [1, 9, 15]);

// ---- the table ----

const FIGHTER = { class: "fighter", level: 4, maxHp: 40, abilities: { con: 14 }, proficiencies: TRAINED };
const fighter = (name, more = {}) => ({ ...FIGHTER, name, ...more });
// Hurt, with every hit die to spend: a fighter's d10 heals with
// Constitution's 2.
const hurt = (world, sheet) => world.patch(sheet.id, { currentHp: 5, hitDice: { die: "d10", total: 4, spent: 0 } });

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A fight of creatures by name against the heroes of a world, each creature
// with the dummy's numbers (a club at +4 for 1d6+2, AC 12), on an open floor
// with nobody beside anybody. The first hero holds the floor and the others
// follow in the order given, then the creatures, which come back by their
// names.
async function fight(world, kit, sheets, names) {
  const heroFaces = Object.fromEntries(sheets.map((sheet, index) => [sheet.id, 19 - 4 * index]));
  await world.beginFight(names.map((name) => ({ monster: "goblin", name })), { heroFaces });
  const foes = {};
  for (const enemy of world.enemies()) {
    assert.ok(names.includes(enemy.displayName), `the fight opened with a creature named "${enemy.displayName}", which the case did not name`);
    foes[enemy.displayName] = kit.setEnemy(enemy.id, { ac: 12, maxHp: 400, currentHp: 400, stats: { ...DUMMY } });
  }
  kit.openField();
  kit.scatter();
  kit.giveTurn(sheets[0].id);
  kit.freshRound();
  return foes;
}

// A call with its dice named, and every roll it stored, oldest first. Every
// face named is one the call rolled, and every die it rolled is one named: a
// die left over, or one thrown for real, means the case misread the site.
// `keep`: the rolls already on record stay there. `refused`: the tool behind
// the gate refuses the call, and the gate's roll is stored all the same. A
// route answers with a status, which is 200.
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
  if (out && typeof out === "object" && "status" in out) {
    assert.equal(out.status, 200, `the route answered ${out.status}: ${JSON.stringify(out.json).slice(0, 300)}`);
  }
  assert.equal(unused, 0, `${unused} of the dice named were not rolled`);
  assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  return { out, made: listRecentRolls(world.campaignId, 200).filter((roll) => !known.has(roll.id)) };
}

// The one roll a call stored under a sentence.
const oneOf = (made, detail) => {
  const found = made.filter((roll) => roll.detail === detail);
  assert.equal(found.length, 1, `${found.length} rolls say "${detail}": ${made.map((roll) => `${roll.kind} "${roll.detail}"`).join(", ")}`);
  return found[0];
};

const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });
const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });

// An AI GM's turn: every call in it shares the turn, as the model's do.
function aiTurn(world) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  return { id: turn.id, call: (name, args = {}) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args }) };
}

// ---- what these rolls say ----

// A die of this part, in the fifteenth version: how it is said, and what its
// sentence counts, says and names.
const gm = (say, more = {}) => ({ die: { say, ...more }, worded: GM_DICE_VERSION });
// A table by the name its GM gave it: a die said plain that names it, shown
// as written, in the ninth version of the words, which had the sentence
// already.
const tableDie = (name) => ({ die: { say: "plain", from: { kind: "effect", name } }, worded: DICE_WORDS_VERSION });
// Healing the GM's dice roll: the GM's words for it, shown as written, in
// the first version of the words ("X on Y"), or the engine's own "Healing"
// by its id in the fifteenth, and whom it lands on as the roll's target.
const healing = (reason, onto) => ({ used: reason ? { kind: "effect", name: reason } : { kind: "effect", key: "healing", name: "Healing" }, targets: [onto], aim: "on", worded: reason ? WORDS_VERSION : GM_DICE_VERSION });

// The sentences added with this part, written out as the dictionaries key
// them, each held to its French line: a card that fell back on English would
// hold nothing of it.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
assert.equal(says("fr", "level {at}: hit die {dice}", { at: 3, dice: "d10" }), "niveau 3 : dé de vie d10");
assert.equal(says("fr", "short rest: {at} hit die", { at: 1 }), "repos court : 1 dé de vie");
assert.equal(says("fr", "short rest: {at} hit dice", { at: 2 }), "repos court : 2 dés de vie");
assert.equal(says("fr", "hours until {source} regains 1 hit point (1d4)", { source: "X" }), "heures avant que X récupère 1 point de vie (1d4)");
assert.equal(says("fr", "whether they agree", {}), "accepte ou non");
assert.equal(says("fr", "Reaction roll for {source}", { source: "X" }), "Jet de réaction pour X");
assert.equal(says("fr", "Sanctuary Vessel {at} a die", { at: 4 }), "Sanctuary Vessel 4 par dé");
assert.equal(says("es", "Sanctuary Vessel {at} a die", { at: 4 }), "Sanctuary Vessel 4 por dado");
assert.equal(says("de", "whether they agree", {}), "Zustimmung");
assert.equal(says("fr", "Healing", {}), "Soin");

const PRINT = process.env.GM_DICE_PRINT === "1";

// One roll held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `parts`: its fields,
// whole. `sheet`: the character it is recorded for, none for a roll of the
// GM's own. `asked`: who asked for it, the GM where none is given. `seen`:
// who may see it, the table where none is given. `turn`: the turn it is on,
// none for a roll made at no turn. `line`: it is on the line its site posted
// and on no turn. `french`, `spanish`, `german`: its words on a card. No
// roll here is anybody's attack, so none names a roller.
function holds(roll, { before, parts, sheet = null, asked = "dm", seen = "public", turn = null, line = false, french, spanish, german }) {
  assert.ok(roll, `no roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  if (PRINT) {
    console.log(`@@ ${what}\n   parts=${JSON.stringify(roll.parts)}\n   by=${JSON.stringify(roll.attacker)} sheet=${roll.characterId} asked=${roll.requestedBy} seen=${roll.visibility} homes=${JSON.stringify(rollHomes(roll.id))} dc=${roll.dc}\n   fr=${JSON.stringify(rollWords(fr, roll.parts))}\n   es=${JSON.stringify(rollWords(es, roll.parts))}\n   de=${JSON.stringify(rollWords(de, roll.parts))}\n   card=${JSON.stringify(rollCardLabel(fr, roll, undefined))}`);
    return;
  }
  assert.equal(roll.kind, "custom", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.equal(roll.parts.worded, parts.worded, `${what}: the version of its words`);
  // Its parts are these and nothing more.
  assert.deepEqual(roll.parts, parts, `${what}: its parts, whole`);
  // No rule reads anything back of it.
  assert.equal(rollAbility(roll), null, `${what}: the GM's own die has no ability a rule reads`);
  assert.equal(rollSkill(roll), null, `${what}: the GM's own die has no skill`);
  assert.equal(rollResists(roll), undefined, `${what}: the GM's own die resists nothing`);
  assert.equal(roll.attacker, null, `${what}: it is nobody's attack and names no roller`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, asked, `${what}: who asked for it`);
  assert.equal(roll.visibility, seen, `${what}: who may see it`);
  assert.equal(roll.dc, null, `${what}: it is rolled against no number`);
  const homes = rollHomes(roll.id);
  assert.deepEqual(homes.turns, turn ? [turn] : [], `${what}: the turn it is on`);
  assert.equal(homes.lines.length, line ? 1 : 0, `${what}: the line it is on`);
  assert.equal(rollWords(fr, roll.parts), french, `${what}: a French table's words`);
  assert.equal(rollWords(es, roll.parts), spanish, `${what}: a Spanish table's words`);
  assert.equal(rollWords(de, roll.parts), german, `${what}: a German table's words`);
  // The card: the roll's kind, and its words in brackets.
  assert.equal(rollCardLabel(fr, roll, undefined), `Lancer (${french})`, `${what}: a French table's card`);
}

// Words that read the same in every language: a name shown as written.
const same = (words) => ({ before: words, french: words, spanish: words, german: words });

// ---- a table of the GM's own ----

// A table a person runs, whose GM rolls on a table of their own.
async function gmTable() {
  const world = await openWorld();
  assert.ok(setDmMode(world.campaignId, "human", world.owner.id)?.dmUserId, "the owner takes the GM's seat");
  world.addHero({ user: world.addUser("p"), name: "Rook" });
  const route = await world.route("campaigns/[campaignId]/dm/roll-tables/[tableId]/roll");
  world.signIn({ id: world.owner.id });
  const roll = (table, body = {}) => callRoute(route, "POST", body, { campaignId: world.campaignId, tableId: table.id });
  return { world, roll };
}

await test("a table of the GM's own (the roll-tables route): the die is \"Wandering Monsters\", the table's name and nothing more, a die said plain that names it as written, in the ninth version of the words; the GM's own roll behind the screen, on no sheet and no turn", async () => {
  const { world, roll } = await gmTable();
  const table = insertRollTable({ campaignId: world.campaignId, name: "Wandering Monsters", entries: [{ min: 1, max: 3, text: "Wolves" }, { min: 4, max: 6, text: "Nothing stirs" }], createdByUserId: world.owner.id });
  const { out, made } = await rolled(world, [5], () => roll(table));
  assert.equal(made.length, 1);
  holds(made[0], { ...same("Wandering Monsters"), parts: tableDie("Wandering Monsters"), seen: "dm" });
  assert.equal(made[0].expression, "1d6");
  assert.equal(out.json.entry.text, "Nothing stirs");
});

await test("a table that deals without replacement, shown to the table (the roll-tables route): each draw is \"Omens\" on the die of what is left, the same fields, for the table to see", async () => {
  const { world, roll } = await gmTable();
  const table = insertRollTable({ campaignId: world.campaignId, name: "Omens", entries: [{ min: 1, max: 1, text: "A crow" }, { min: 2, max: 2, text: "A comet" }, { min: 3, max: 3, text: "A cold wind" }], noReplacement: true, createdByUserId: world.owner.id });
  const first = await rolled(world, [2], () => roll(table, { visibility: "public" }));
  assert.equal(first.made.length, 1);
  holds(first.made[0], { ...same("Omens"), parts: tableDie("Omens") });
  assert.equal(first.made[0].expression, "1d3");
  const second = await rolled(world, [2], () => roll(table, { visibility: "public" }));
  assert.equal(second.made.length, 1);
  holds(second.made[0], { ...same("Omens"), parts: tableDie("Omens") });
  assert.equal(second.made[0].expression, "1d2");
  assert.equal(second.out.json.remaining, 1);
});

// ---- the hit die of a level gained ----

await test("the hit die of a level gained (the sheet route's PATCH at a table that rolls its hit points): the d10 is \"level 2: hit die d10\", a sentence of this part with the level it counts and the die as rolled, in the fifteenth version; on the character's sheet, for the table, on no turn", async () => {
  const world = await openWorld({ gameSettings: { hpMethod: "rolled" } });
  const sheetRoute = await world.route("campaigns/[campaignId]/sheet");
  const aria = world.addHero({ name: "Aria", class: "fighter", level: 1, maxHp: 12, abilities: { str: 16, dex: 12, con: 14 } });
  const earned = await world.invoke("award_xp", { characterIds: [aria.id], amount: XP_BY_LEVEL[1], reason: "earned" });
  assert.equal(earned.ok, true, earned.error);
  const before = world.sheet(aria.id);
  const { made } = await rolled(world, [7], () => patchSheetAs(world, sheetRoute, world.owner, { level: 2, maxHp: before.maxHp + 8, currentHp: before.currentHp + 8, hitDice: { ...before.hitDice, total: 2 }, hpChoice: "roll" }));
  assert.equal(world.sheet(aria.id).maxHp, 12 + 7 + 2, "the 7 rolled and Constitution's 2");
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "level 2: hit die d10",
    parts: gm("level_hit_die", { at: 2, dice: "d10" }),
    sheet: aria,
    french: "niveau 2 : dé de vie d10",
    spanish: "nivel 2: dado de golpe d10",
    german: "Stufe 2: Trefferwürfel d10",
  });
  assert.equal(made[0].expression, "1d10");
});

// ---- healing the GM's dice roll ----

await test("healing the GM's dice roll, named in words (heal with dice and a reason, from the console): \"a healing draught on Aria\", the GM's words what the roll was made with, shown as written, and the character its target by their id, in the first version of the words; on their sheet and the call's turn", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  hurt(world, aria);
  const { out, made } = await rolled(world, [2, 3], () => world.invoke("heal", { characterId: aria.id, dice: "2d4+2", reason: "a healing draught" }));
  assert.equal(world.sheet(aria.id).currentHp, 12);
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "a healing draught on Aria",
    parts: healing("a healing draught", asSheet(aria)),
    sheet: aria,
    turn: out.turnId,
    french: "a healing draught sur Aria",
    spanish: "a healing draught sobre Aria",
    german: "a healing draught auf Aria",
  });
  assert.equal(made[0].expression, "2d4+2");
});

await test("healing the GM's dice roll, with no words for it (heal with dice, from the console and on an AI GM's turn): \"Healing on Aria\", the engine's own name by its id, so a French table reads \"Soin\", in the fifteenth version", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  const read = { before: "Healing on Aria", parts: healing("", asSheet(aria)), sheet: aria, french: "Soin sur Aria", spanish: "Curación sobre Aria", german: "Heilung auf Aria" };
  hurt(world, aria);
  const console_ = await rolled(world, [2, 3], () => world.invoke("heal", { characterId: aria.id, dice: "2d4+2" }));
  assert.equal(console_.made.length, 1);
  holds(console_.made[0], { ...read, turn: console_.out.turnId });
  hurt(world, aria);
  const ai = aiTurn(world);
  const model = await rolled(world, [2, 3], () => ai.call("heal", { characterId: aria.id, dice: "2d4+2" }));
  assert.equal(world.sheet(aria.id).currentHp, 12);
  assert.equal(model.made.length, 1);
  holds(model.made[0], { ...read, turn: ai.id });
});

await test("an AI GM's words for healing are kept to sixty characters, as before, a space at the cut included (heal with dice on an AI GM's turn)", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  const ai = aiTurn(world);
  hurt(world, aria);
  // Sixty-eight characters: the cut falls inside "knits".
  const cut = await rolled(world, [2, 3], () => ai.call("heal", { characterId: aria.id, dice: "2d4+2", reason: "the warm light of the shrine washes over the wounded and knits flesh" }));
  assert.equal(cut.made.length, 1);
  holds(cut.made[0], {
    before: "the warm light of the shrine washes over the wounded and kni on Aria",
    parts: healing("the warm light of the shrine washes over the wounded and kni", asSheet(aria)),
    sheet: aria,
    turn: ai.id,
    french: "the warm light of the shrine washes over the wounded and kni sur Aria",
    spanish: "the warm light of the shrine washes over the wounded and kni sobre Aria",
    german: "the warm light of the shrine washes over the wounded and kni auf Aria",
  });
  hurt(world, aria);
  // The sixtieth character is the space after "knight": it is kept, as the
  // hand-written line kept it, so two spaces stand before "vs".
  const kept = "the warm light of the shrine washes over the wounded knight ";
  assert.equal(kept.length, 60);
  const spaced = await rolled(world, [2, 3], () => ai.call("heal", { characterId: aria.id, dice: "2d4+2", reason: "the warm light of the shrine washes over the wounded knight and mends him" }));
  assert.equal(spaced.made.length, 1);
  holds(spaced.made[0], {
    before: "the warm light of the shrine washes over the wounded knight  on Aria",
    parts: healing(kept, asSheet(aria)),
    sheet: aria,
    turn: ai.id,
    french: "the warm light of the shrine washes over the wounded knight  sur Aria",
    spanish: "the warm light of the shrine washes over the wounded knight  sobre Aria",
    german: "the warm light of the shrine washes over the wounded knight  auf Aria",
  });
});

await test("healing the GM's dice roll for a character's pet (heal with dice and petName, on an AI GM's turn): \"Healing on Rex\", the pet the roll's target by the name it is kept under, on its owner's sheet", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  world.patch(aria.id, { pets: [{ name: "Rex", kind: "other", form: "mastiff", hp: 3, maxHp: 30, ac: 10, speed: 40, attacks: [], notes: "" }] });
  const ai = aiTurn(world);
  const { made } = await rolled(world, [2, 3], () => ai.call("heal", { characterId: aria.id, petName: "Rex", dice: "2d4+2" }));
  assert.equal(world.sheet(aria.id).pets[0].hp, 10);
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Healing on Rex",
    parts: healing("", { kind: "pet", name: "Rex" }),
    sheet: aria,
    turn: ai.id,
    french: "Soin sur Rex",
    spanish: "Curación sobre Rex",
    german: "Heilung auf Rex",
  });
});

await test("healing dice sent for nobody the call names, and for a creature of the fight (heal with dice on an AI GM's turn, which the tool behind the gate refuses: it heals characters only): the gate's roll is stored as before, \"Healing on the target\" with a target that has no name, and \"Healing on Goblin\" with the creature by its id; on no sheet", async () => {
  const world = await openWorld();
  const kit = await combatKit(world);
  const aria = world.addHero(fighter("Aria"));
  const { Goblin: goblin } = await fight(world, kit, [aria], ["Goblin"]);
  const ai = aiTurn(world);
  const nobody = await rolled(world, [2, 3], () => ai.call("heal", { characterId: "nobody-at-all", dice: "2d4+2" }), { refused: true });
  assert.equal(nobody.made.length, 1);
  holds(nobody.made[0], {
    before: "Healing on the target",
    parts: healing("", { kind: "unnamed" }),
    turn: ai.id,
    french: "Soin sur la cible",
    spanish: "Curación sobre el objetivo",
    german: "Heilung auf das Ziel",
  });
  const creature = await rolled(world, [2, 3], () => ai.call("heal", { characterId: goblin.id, dice: "2d4+2" }), { refused: true });
  assert.equal(creature.made.length, 1);
  holds(creature.made[0], {
    before: "Healing on Goblin",
    parts: healing("", asEnemy(goblin)),
    turn: ai.id,
    french: "Soin sur Goblin",
    spanish: "Curación sobre Goblin",
    german: "Heilung auf Goblin",
  });
});

// ---- the hours a stabilized creature waits ----

const HOURS = (sheet) => ({
  before: `hours until ${sheet.name} regains 1 hit point (1d4)`,
  parts: gm("regains_hp", { of: asSheet(sheet) }),
  sheet,
  french: `heures avant que ${sheet.name} récupère 1 point de vie (1d4)`,
  spanish: `horas hasta que ${sheet.name} recupere 1 punto de golpe (1d4)`,
  german: `Stunden, bis ${sheet.name} 1 Trefferpunkt zurückerhält (1d4)`,
});

await test("the hours a stabilized creature waits (stabilize, a Medicine check that meets DC 10): the d4 is \"hours until Aria regains 1 hit point (1d4)\", a sentence of this part with the character it names by their id; on their sheet, for the table, on the call's turn", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  const borin = world.addHero(fighter("Borin"));
  world.patch(aria.id, { currentHp: 0, deathSaves: { successes: 0, failures: 1, stable: false, dead: false } });
  // The healer's d20, then the d4 of hours.
  const { out, made } = await rolled(world, [10, 3], () => world.invoke("stabilize", { characterId: aria.id, healerId: borin.id, method: "check" }));
  assert.equal(world.sheet(aria.id).deathSaves.stable, true);
  assert.equal(made.length, 2);
  const hours = oneOf(made, "hours until Aria regains 1 hit point (1d4)");
  assert.equal(hours.detail, "hours until Aria regains 1 hit point (1d4)");
  holds(hours, { ...HOURS(aria), turn: out.turnId });
  assert.equal(hours.expression, "1d4");
  assert.equal(hours.total, 3);
});

await test("the hours after a third death save succeeds (end_turn into a dying character's turn): the same sentence and fields, on the line the save posts and on no turn", async () => {
  const world = await openWorld();
  const kit = await combatKit(world);
  const borin = world.addHero(fighter("Borin"));
  const aria = world.addHero(fighter("Aria"));
  await fight(world, kit, [borin, aria], ["Goblin"]);
  world.patch(aria.id, { currentHp: 0, deathSaves: { successes: 2, failures: 0, stable: false, dead: false } });
  // The death save's d20, then the d4 of hours.
  const { made } = await rolled(world, [15, 3], () => world.invoke("end_turn", { characterId: borin.id }));
  assert.equal(world.sheet(aria.id).deathSaves.stable, true);
  holds(oneOf(made, "hours until Aria regains 1 hit point (1d4)"), { ...HOURS(aria), line: true });
});

await test("the hours after a blow that knocks out (enemy_attack with nonlethal drops a character): the same sentence and fields, on the call's turn", async () => {
  const world = await openWorld();
  const kit = await combatKit(world);
  const borin = world.addHero(fighter("Borin"));
  const cade = world.addHero(fighter("Cade"));
  const { Goblin: goblin } = await fight(world, kit, [borin, cade], ["Goblin"]);
  kit.place(borin.id, 1, 1);
  kit.place(cade.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  world.patch(cade.id, { currentHp: 3 });
  kit.enemyTurn(goblin.id);
  kit.freshRound();
  // The club's d20 (20 with its +4), its d6, then the d4 of hours.
  const { out, made } = await rolled(world, [16, 4, 2], () => world.invoke("enemy_attack", { enemyId: goblin.id, targetCharacterId: cade.id, nonlethal: true }));
  assert.equal(world.sheet(cade.id).currentHp, 0);
  assert.equal(world.sheet(cade.id).deathSaves.stable, true);
  holds(oneOf(made, "hours until Cade regains 1 hit point (1d4)"), { ...HOURS(cade), turn: out.turnId });
});

// ---- a short rest's hit dice ----

// The GM's short rest that spends a character's hit dice, on the server's
// dice: nobody's player is at the table, so no roll waits.
const rests = (world, sheet, count, faces) => rolled(world, faces, () => world.invoke("take_rest", { kind: "short", spend: [{ characterId: sheet.id, dice: count }] }));

await test("a short rest's hit dice, one and several (take_rest with a spend): \"short rest: 1 hit die\" and \"short rest: 3 hit dice\", two sentences of this part with how many they count, in the fifteenth version; on the character's sheet, asked for by the GM, on the call's turn", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  hurt(world, aria);
  const one = await rests(world, aria, 1, [4]);
  assert.equal(world.sheet(aria.id).currentHp, 11);
  assert.equal(one.made.length, 1);
  holds(one.made[0], {
    before: "short rest: 1 hit die",
    parts: gm("short_rest_die", { at: 1 }),
    sheet: aria,
    turn: one.out.turnId,
    french: "repos court : 1 dé de vie",
    spanish: "descanso corto: 1 dado de golpe",
    german: "kurze Rast: 1 Trefferwürfel",
  });
  assert.equal(one.made[0].expression, "1d10+2");
  hurt(world, aria);
  const three = await rests(world, aria, 3, [4, 4, 4]);
  assert.equal(three.made.length, 1);
  holds(three.made[0], {
    before: "short rest: 3 hit dice",
    parts: gm("short_rest_dice", { at: 3 }),
    sheet: aria,
    turn: three.out.turnId,
    french: "repos court : 3 dés de vie",
    spanish: "descanso corto: 3 dados de golpe",
    german: "kurze Rast: 3 Trefferwürfel",
  });
  assert.equal(three.made[0].expression, "3d10+6");
});

await test("with a bard's Song of Rest, and then a Chef's meal too (take_rest with a spend, a bard of 2nd level in the party, who then holds the Chef feat): \"short rest: 2 hit dice + Song of Rest d6\" and \"short rest: 1 hit die + Song of Rest d6 + Chef d8\", what the dice say after themselves a list of the engine's own ids with the die each adds, in the order said", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria"));
  const lyra = world.addHero({ name: "Lyra", class: "bard", level: 2, maxHp: 15 });
  hurt(world, aria);
  // The two d10s, then the song's d6.
  const song = await rests(world, aria, 2, [4, 4, 3]);
  assert.equal(song.made.length, 1);
  holds(song.made[0], {
    before: "short rest: 2 hit dice + Song of Rest d6",
    parts: gm("short_rest_dice", { at: 2, plus: [{ say: "song_of_rest", dice: "d6" }] }),
    sheet: aria,
    turn: song.out.turnId,
    french: "repos court : 2 dés de vie + Song of Rest d6",
    spanish: "descanso corto: 2 dados de golpe + Song of Rest d6",
    german: "kurze Rast: 2 Trefferwürfel + Song of Rest d6",
  });
  assert.equal(song.made[0].expression, "2d10+4+1d6");
  world.patch(lyra.id, { feats: ["Chef"] });
  hurt(world, aria);
  // The d10, the song's d6, then the meal's d8.
  const both = await rests(world, aria, 1, [4, 3, 8]);
  assert.equal(both.made.length, 1);
  holds(both.made[0], {
    before: "short rest: 1 hit die + Song of Rest d6 + Chef d8",
    parts: gm("short_rest_die", { at: 1, plus: [{ say: "song_of_rest", dice: "d6" }, { say: "chef", dice: "d8" }] }),
    sheet: aria,
    turn: both.out.turnId,
    french: "repos court : 1 dé de vie + Song of Rest d6 + Chef d8",
    spanish: "descanso corto: 1 dado de golpe + Song of Rest d6 + Chef d8",
    german: "kurze Rast: 1 Trefferwürfel + Song of Rest d6 + Chef d8",
  });
  assert.equal(both.made[0].expression, "1d10+2+1d6+1d8");
});

await test("with a Chef's meal alone (take_rest with a spend, by a character who holds the Chef feat): \"short rest: 1 hit die + Chef d8\"", async () => {
  const world = await openWorld();
  const aria = world.addHero(fighter("Aria", { feats: ["Chef"] }));
  hurt(world, aria);
  // The d10, then the meal's d8.
  const { out, made } = await rests(world, aria, 1, [4, 8]);
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "short rest: 1 hit die + Chef d8",
    parts: gm("short_rest_die", { at: 1, plus: [{ say: "chef", dice: "d8" }] }),
    sheet: aria,
    turn: out.turnId,
    french: "repos court : 1 dé de vie + Chef d8",
    spanish: "descanso corto: 1 dado de golpe + Chef d8",
    german: "kurze Rast: 1 Trefferwürfel + Chef d8",
  });
});

await test("inside a genie's Sanctuary Vessel (take_rest with a spend, for a character inside the vessel of a warlock of The Genie of 10th level): \"short rest: 2 hit dice + Sanctuary Vessel 4 a die\", the warlock's proficiency bonus the number it counts, with nothing in it to roll", async () => {
  const world = await openWorld();
  const zara = world.addHero({ name: "Zara", class: "warlock", subclass: "The Genie", level: 10, maxHp: 60, abilities: { cha: 18 } });
  assert.ok(world.sheet(zara.id).features.some((feature) => feature.name === "Sanctuary Vessel"), "the bundled rules give a warlock of The Genie Sanctuary Vessel at 10th level");
  const cade = world.addHero(fighter("Cade"));
  const inside = { conditions: ["in the genie's vessel"], conditionMeta: { "in the genie's vessel": { source: zara.id } } };
  world.patch(zara.id, inside);
  world.patch(cade.id, inside);
  hurt(world, cade);
  // The two d10s: 4 and 4, 2 for each from Constitution, and 4 for each
  // from the vessel.
  const { out, made } = await rests(world, cade, 2, [4, 4]);
  assert.equal(world.sheet(cade.id).currentHp, 5 + 8 + 4 + 8);
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "short rest: 2 hit dice + Sanctuary Vessel 4 a die",
    parts: gm("short_rest_dice", { at: 2, plus: [{ say: "sanctuary_vessel", at: 4 }] }),
    sheet: cade,
    turn: out.turnId,
    french: "repos court : 2 dés de vie + Sanctuary Vessel 4 par dé",
    spanish: "descanso corto: 2 dados de golpe + Sanctuary Vessel 4 por dado",
    german: "kurze Rast: 2 Trefferwürfel + Sanctuary Vessel 4 pro Würfel",
  });
  assert.equal(made[0].expression, "2d10+4");
});

// A table that lets its players roll their own dice, with a player at it
// who does.
async function realDiceTable() {
  const world = await openWorld({ gameSettings: { dicePolicy: "real_allowed" } });
  world.addHero(fighter("Gim"));
  const roller = world.addUser("roller");
  const brakk = world.addHero(fighter("Brakk", { user: roller }));
  setMemberRealDice(world.campaignId, roller.id, true);
  // At the table: their event stream is open.
  const leave = subscribe(world.campaignId, () => {}, roller.id);
  return { world, roller, brakk, leave, params: { campaignId: world.campaignId } };
}

await test("a player's own hit die (the sheet's hit-dice route, inside the window take_rest opens): with the die they rolled at the table it is \"short rest: 1 hit die (physical)\", the same fields marked physical, and on the server's dice \"short rest: 1 hit die\"; asked for by the player, on their sheet, on no turn", async () => {
  const { world, roller, brakk, leave, params } = await realDiceTable();
  const hitDice = await world.route("campaigns/[campaignId]/sheet/hit-dice");
  hurt(world, brakk);
  const rest = await world.invoke("take_rest", { kind: "short" });
  assert.equal(rest.ok, true, rest.error);
  world.signIn(roller);
  const own = await rolled(world, [], () => callRoute(hitDice, "POST", { dice: 1, characterId: brakk.id, faces: [7] }, params));
  assert.equal(world.sheet(brakk.id).currentHp, 14);
  assert.equal(own.made.length, 1);
  holds(own.made[0], {
    before: "short rest: 1 hit die (physical)",
    parts: { ...gm("short_rest_die", { at: 1 }), physical: true },
    sheet: brakk,
    asked: "player",
    french: "repos court : 1 dé de vie (dés physiques)",
    spanish: "descanso corto: 1 dado de golpe (físicos)",
    german: "kurze Rast: 1 Trefferwürfel (echte Würfel)",
  });
  const served = await rolled(world, [4], () => callRoute(hitDice, "POST", { dice: 1, characterId: brakk.id }, params));
  assert.equal(served.made.length, 1);
  holds(served.made[0], {
    before: "short rest: 1 hit die",
    parts: gm("short_rest_die", { at: 1 }),
    sheet: brakk,
    asked: "player",
    french: "repos court : 1 dé de vie",
    spanish: "descanso corto: 1 dado de golpe",
    german: "kurze Rast: 1 Trefferwürfel",
  });
  world.signIn({ id: world.owner.id });
  leave();
});

await test("the GM's spend for a player on physical dice (take_rest with a spend, then the pending-rolls route): the card that waits says \"short rest: 2 hit dice\" from the same fields, which word it in French, and nothing is on record until the player's dice land as \"short rest: 2 hit dice (physical)\", asked for by the GM, on the turn that waited", async () => {
  const { world, roller, brakk, leave, params } = await realDiceTable();
  const submit = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");
  hurt(world, brakk);
  const parked = await rolled(world, [], () => world.invoke("take_rest", { kind: "short", spend: [{ characterId: brakk.id, dice: 2 }] }));
  assert.equal(parked.out.result.parked, true, "the rest did not wait on the player's dice");
  assert.equal(parked.made.length, 0, "a roll went on record before the player's dice were in");
  const open = listOpenPendingRolls(world.campaignId);
  assert.equal(open.length, 1);
  const [card] = open;
  if (!PRINT) {
    assert.equal(card.userId, roller.id);
    assert.equal(card.kind, "custom");
    assert.equal(card.expression, "2d10+4");
    assert.equal(card.detail, "short rest: 2 hit dice", "the waiting card's sentence is not the one the site wrote before");
    assert.deepEqual(card.parts, gm("short_rest_dice", { at: 2 }), "the waiting card's fields");
    assert.equal(makesWords(card.parts), true);
    assert.equal(rollSentence({ parts: card.parts }), card.detail);
    assert.equal(rollWords(fr, card.parts), "repos court : 2 dés de vie");
    assert.equal(rollWords(es, card.parts), "descanso corto: 2 dados de golpe");
    assert.equal(rollWords(de, card.parts), "kurze Rast: 2 Trefferwürfel");
  }
  world.signIn(roller);
  const landed = await rolled(world, [], () => callRoute(submit, "POST", { dice: [3, 4] }, { ...params, pendingRollId: card.id }), { keep: true });
  world.signIn({ id: world.owner.id });
  assert.equal(world.sheet(brakk.id).currentHp, 5 + 3 + 4 + 4);
  assert.equal(landed.made.length, 1);
  holds(landed.made[0], {
    before: "short rest: 2 hit dice (physical)",
    parts: { ...gm("short_rest_dice", { at: 2 }), physical: true },
    sheet: brakk,
    turn: parked.out.turnId,
    french: "repos court : 2 dés de vie (dés physiques)",
    spanish: "descanso corto: 2 dados de golpe (físicos)",
    german: "kurze Rast: 2 Trefferwürfel (echte Würfel)",
  });
  assert.equal(listOpenPendingRolls(world.campaignId).length, 0);
  leave();
});

// ---- whether someone of the story agrees ----

await test("whether someone of the story agrees (romance_advance): the d20 is \"Ivo: whether they agree\", a sentence of this part with them in front by the name the story gives them and no id; the GM's own roll behind the screen, on no sheet, on the call's turn", async () => {
  const world = await openWorld();
  const vex = world.addHero({ name: "Vex", gender: "Female" });
  const set = await world.invoke("set_npc", { name: "Ivo", gender: "Male", location: "Highmoor", drawnTo: ["women"] });
  assert.equal(set.ok, true, set.error);
  npcs.patchNpcAgency(npcs.getNpcByName(world.campaignId, "Ivo").id, { personality: { drive: 0, diligence: 0, boldness: 0, warmth: 0, empathy: 0, composure: 0 } });
  const bond = relationships.ensureRelationship({ campaignId: world.campaignId, characterId: vex.id, characterName: vex.name, subjectKind: "npc", subjectName: "Ivo" });
  relationships.patchRelationship(bond.id, { approval: 100 });
  const { out, made } = await rolled(world, [12], () => world.invoke("romance_advance", { characterId: vex.id, subject: "Ivo", to: "interested" }));
  assert.equal(out.result.accepted, true);
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Ivo: whether they agree",
    parts: gm("whether_agree", { who: { kind: "npc", name: "Ivo" } }),
    seen: "dm",
    turn: out.turnId,
    french: "Ivo : accepte ou non",
    spanish: "Ivo: si acepta",
    german: "Ivo: Zustimmung",
  });
  assert.equal(made[0].expression, "1d20");
});

// ---- a stranger's reaction ----

await test("a stranger's reaction (npc_reaction, bare and with a modifier): the 2d6 are \"Reaction roll for Mira\", a sentence of this part that names them by the name the call gave and no id; the GM's roll for the table, on no sheet, on the call's turn", async () => {
  const world = await openWorld();
  world.addHero({ name: "Vex" });
  const bare = await rolled(world, [3, 4], () => world.invoke("npc_reaction", { name: "Mira", gender: "Female" }));
  assert.equal(bare.made.length, 1);
  holds(bare.made[0], {
    before: "Reaction roll for Mira",
    parts: gm("reaction_roll", { of: { kind: "npc", name: "Mira" } }),
    turn: bare.out.turnId,
    french: "Jet de réaction pour Mira",
    spanish: "Tirada de reacción para Mira",
    german: "Reaktionswurf für Mira",
  });
  assert.equal(bare.made[0].expression, "2d6");
  const wary = await rolled(world, [3, 4], () => world.invoke("npc_reaction", { name: "Old Tam", gender: "Male", modifier: -2 }));
  assert.equal(wary.made.length, 1);
  holds(wary.made[0], {
    before: "Reaction roll for Old Tam",
    parts: gm("reaction_roll", { of: { kind: "npc", name: "Old Tam" } }),
    turn: wary.out.turnId,
    french: "Jet de réaction pour Old Tam",
    spanish: "Tirada de reacción para Old Tam",
    german: "Reaktionswurf für Old Tam",
  });
  assert.equal(wary.made[0].expression, "2d6-2");
});

// ---- a creature the GM keeps off the board ----

await test("a creature the GM keeps off the board (heal with dice sent for a creature, on an AI GM's turn): dice sent while its token is hidden are \"Healing on someone unseen\" on the roll's own row, with neither its name nor its id (the hand-written line said \"Someone unseen\" here, with a capital); and a roll that named it while it was in sight is sent to a seat that does not see the whole map as \"Healing on someone unseen\" too, the seat that sees the whole map kept from nothing", async () => {
  const world = await openWorld();
  const kit = await combatKit(world);
  const aria = world.addHero(fighter("Aria"));
  const { Bandit: bandit } = await fight(world, kit, [aria], ["Bandit"]);
  const ai = aiTurn(world);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit/.test(JSON.stringify(value));
  const seen = await rolled(world, [2, 3], () => ai.call("heal", { characterId: bandit.id, dice: "2d4+2" }), { refused: true });
  const named = oneOf(seen.made, "Healing on Bandit");
  setTokenHidden(kit.token(bandit.id).id, true);
  const unseen = await rolled(world, [2, 3], () => ai.call("heal", { characterId: bandit.id, dice: "2d4+2" }), { keep: true, refused: true });
  assert.equal(unseen.made.length, 1);
  holds(unseen.made[0], {
    before: "Healing on someone unseen",
    parts: healing("", { kind: "unseen" }),
    turn: ai.id,
    french: "Soin sur quelqu’un hors de vue",
    spanish: "Curación sobre alguien fuera de la vista",
    german: "Heilung auf jemand Ungesehenes",
  });
  assert.equal(leaks(unseen.made[0]), false, "the roll's own row names the hidden creature");
  // The roll that named it before it was hidden, as each seat is sent it.
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const visible = listRollsVisibleTo(world.campaignId, caps, [aria.id], 40);
  assert.equal(leaks(visible.filter((roll) => roll.id === named.id)), true, "the roll on record does not name the creature");
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  const sent = hiddenFromSeat(world.campaignId, caps.fullMap, visible).find((roll) => roll.id === named.id);
  assert.ok(sent, "the seat is not sent the roll");
  assert.equal(leaks(sent), false, "the roll sent to the seat names the hidden creature");
  assert.equal(sent.detail, "Healing on someone unseen");
  assert.deepEqual(sent.parts, healing("", { kind: "unseen" }));
  assert.equal(rollWords(fr, sent.parts), "Soin sur quelqu’un hors de vue");
});

await finish();
