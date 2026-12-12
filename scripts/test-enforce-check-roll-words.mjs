// The fourth family's checks, each through its own door (issue #1064, step 2).
//
// The checks a tool rolls inside itself write no sentence any more: the
// Stealth of a Hide, the Athletics of a grapple, a shove or a pin and the
// creature's side of each, an escape and the hold it is made against, an
// improvised action, a jump's landing, manacles, a net, a trap's, a
// creature's and a spell's hold, alchemist's fire, a search, a sword's
// wounds, Counterspell, Dispel Magic, a contest's other side and a scene's
// check. The site says what the check is in fields (src/lib/roll-parts.ts
// checkSaid), the door stores the English sentence built from them, and a
// card is worded from the fields in the reader's language
// (src/lib/roll-words.ts). Each case runs a real call and holds every check
// of the family it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out as the site built it then. A character's check
//     went through one helper (src/lib/dm/contest-roll.ts
//     rollCharacterCheck), which wrote the skill's or the ability's id after
//     the site's words and kept 120 characters; a creature's had no such
//     tail;
//   - its parts make its words, in the fifth version of them: how the check
//     is said, what it is against, whose that is, who rolls it, the number
//     its sentence says, that it is a side thrown again, and that its id is
//     written after it; and the skill or the ability a rule reads back,
//     which a creature's side that takes the better of two skills, and a
//     creature breaking free of a spell, do not have;
//   - who it is recorded for is who it was before: a character's check on
//     their sheet and for the table; a creature's on no sheet, for the table
//     where it is its side of a grapple, a shove, a pin or an escape, or its
//     try at flames, and for the GM's eyes where it went through the GM's
//     dice or is the other side of a check a GM asked; of the kind it was,
//     and on the turn of the GM's call that made it;
//   - a French table's card reads in French, a skill by the name a French
//     sheet shows, and here and there a Spanish one in Spanish, a skill by
//     its English name as a Spanish sheet shows it.
//
// The sites:
//   - a Hide, a grapple and a shove with the creature's side of each, and
//     both sides thrown again by a Chronal Shift
//     (src/lib/dm/combat-actions.ts);
//   - the door a creature's side of a contest goes through, and a character
//     fighting the party on that side, who checks as the character they are
//     (action-common.ts rollEnemyContest);
//   - an escape against the number a creature's stat block prints and in a
//     contest, the creature and the character holding on, both sides thrown
//     again, and a creature's own escape with the character holding it
//     (grapple.ts);
//   - a Grappler's pin, the creature's side, and both thrown again
//     (grappler-pin.ts);
//   - an improvised action against a DC, by a skill and by a bare ability,
//     and against a creature (improvise.ts);
//   - landing a jump in difficult terrain (jump-move.ts);
//   - manacles: the lock picked on a character and on a creature, a
//     character slipping and breaking a set, and a creature doing each
//     (manacles.ts);
//   - a net over a character and over a creature (net-hold.ts);
//   - a trap's hold on a character (trap-escape.ts) and on a creature, and
//     the door a creature's ability check goes through, by both its roads: a
//     creature's on the GM's dice, and a character fighting the party
//     (enemy-trap.ts rollEnemyAbilityCheck);
//   - a creature's own hold, its webbing, on a character and on a creature
//     (creature-hold.ts);
//   - a spell that lets the held try with a check, on a character and on a
//     creature (spell-escape.ts);
//   - alchemist's fire put out by a character and by a creature
//     (gear-weapon-hit.ts);
//   - a search, by Perception and by Investigation (object-actions.ts);
//   - a Sword of Wounding's wounds tended (sword-wounding.ts);
//   - a character's Counterspell against a higher spell
//     (reaction-spells.ts), a creature's (enemy-reactions.ts), and Dispel
//     Magic against one (dispel.ts);
//   - the other side of a check a GM asked against someone: a creature of
//     the fight's by a skill and by a bare ability, a monster named out of a
//     fight, and a character fighting the party (roll-gates.ts rollContest);
//   - a scene's check under the GM's own title (scene-tools.ts);
//   - a creature the GM keeps off the board that a character shoves, or
//     whose grapple they escape: the table is sent it as "someone unseen",
//     on a reload and by GET /rolls too, and a seen creature whose name
//     holds the hidden one's keeps its own;
//   - a seat on its own dice: the card that waits carries the fields, and
//     the roll that lands says the same with the dice's mark after it;
//   - the readers of stored rolls: a creature's check now says its skill or
//     its ability in a field, and a feature that rolls a character's last
//     failed check again, and the gate that lets an AI GM lift a trap's hold
//     after the character's own check, still take the character's row.
//
// Every stat block here is written out and set by hand, every trap is one
// of the bundled ones and every spell one the bundled rules know, so the
// suite reads the same with and without a content pack.
import assert from "node:assert/strict";
import fs from "node:fs";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { settleQueue } from "./lib/enforce-narrator.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";

const { test, finish } = suite("test-enforce-check-roll-words");

const { contentName } = await import("../src/lib/content/names.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { createDmTurn, getDmTurn, listOpenPendingRolls, publicPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { armShift, disarmShift } = await import("../src/lib/dm/chronal-shift.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { enemyTrapEscape } = await import("../src/lib/dm/enemy-trap.ts");
const { rerollFailedCheck } = await import("../src/lib/dm/genre-cc-a-checks.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { sheetFoeView } = await import("../src/lib/dm/sheet-foe.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollSkill } = await import("../src/lib/roll-parts.ts");
const { ACTION_WORDS_VERSION, CAST_WORDS_VERSION, CHECK_WORDS_VERSION, makesWords, rollSentence, SAVE_WORDS_VERSION, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat, tablePayloadFor } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

// The five versions of the words, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION], [1, 2, 3, 4, 5]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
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

// A table of its own for each case, so no case's conditions or spent
// actions reach the next: the heroes by the sheets given, and a fight of
// creatures by name, each with the dummy's numbers and what the case adds to
// its stat block, on an open floor with nobody beside anybody. The first
// hero holds the floor, the others follow in the order given, then the
// creatures in the order of their names. The creatures come back by their
// names.
async function table(heroes, creatures = [], options = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 8 }, ...options });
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
async function rolled(world, faces, run) {
  forget(world);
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
  return { out, made: listRecentRolls(world.campaignId, 80) };
}

// A character's own turn, new: the action the last call spent is theirs
// again.
const turnOf = (kit, sheet) => kit.giveTurn(sheet.id);
// A creature's own turn, in a new round: it is due, with its action unspent.
const turnOfFoe = (kit, enemy) => {
  kit.freshRound();
  kit.enemyTurn(enemy.id);
};
// What holds a creature, laid by hand as its site lays it.
const lay = (kit, enemy, conditions, conditionMeta = {}) => kit.setEnemy(enemy.id, { conditions, conditionMeta });

// A character's action on their own turn, and a creature's on its own.
const act = (world, sheet, args) => world.invoke("take_action", { characterId: sheet.id, ...args });
const foeEscapes = (world, enemy, args = {}) => world.invoke("take_action", { action: "escape", escapingEnemyId: enemy.id, ...args });

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// What a check is against, as its site says it. A spell's key is its name in
// lower case, for every spell named here; a trap's name and a GM's own words
// have none.
const spell = (name) => ({ kind: "spell", key: name.toLowerCase(), name });
const trap = (name) => ({ kind: "trap", name });
const named = (name) => ({ kind: "effect", name });

// ---- what a check is rolled with, and its names ----

const SKILLS = JSON.parse(fs.readFileSync(new URL("../src/lib/srd/skills.json", import.meta.url), "utf8")).skills;
const skillOf = (id) => {
  const found = SKILLS.find((entry) => entry.id === id);
  assert.ok(found, `the skills have no "${id}"`);
  return found;
};
const ABILITY = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
// A skill or an ability as what the roll was made with: what a rule reads
// back.
const bySkill = (id) => ({ kind: "skill", key: id, name: skillOf(id).name });
const byAbility = (id) => ({ kind: "ability", key: id, name: ABILITY[id] });

// A skill as a French sheet names it, and an ability's three letters and its
// whole name in French and in Spanish. Spanish has no skill names: a Spanish
// sheet shows the English one.
const skillFr = (id) => skillOf(id).fr;
const codeFr = (ability) => translate("fr", ability.toUpperCase());
const codeEs = (ability) => translate("es", ability.toUpperCase());
// A spell's French name. Every spell named here has one: a card that read
// its spell in English would hold nothing of the French.
const spellFr = (name) => {
  const found = contentName("spells", name, "fr");
  assert.notEqual(found, name, `the spells' French names have no "${name}"`);
  return found;
};
// Written out, so the lists' own lines are held and not only read back.
assert.equal(skillFr("stealth"), "Discrétion");
assert.equal(skillFr("athletics"), "Athlétisme");
assert.equal(codeFr("str"), "FOR");
assert.equal(codeEs("dex"), "DES");
assert.equal(translate("fr", "Strength"), "Force");

// What the helper every character's check goes through wrote: the site's
// words, the skill's or the ability's id after them, and 120 characters of
// the whole.
const viaHelper = (words, id) => `${words}: ${id}`.slice(0, 120);

// One check held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `kind`: a skill
// check where none is given. `skill`, `ability`: what it is rolled with;
// neither where its site names none. `say`, `from`, `of`, `who`, `dc`,
// `again`: its own words. `sheet`: the character it is recorded for; with
// none it is on no sheet, and its id is not written after its words, which
// only the characters' helper does. `visibility`: who may see it, where that
// is not the table for a check on a sheet and the GM alone for any other.
// `turn`: the turn of the GM's call that made it. `french`, `spanish`: its
// words on a card.
function holdsCheck(roll, { before, kind = "skill_check", skill, ability, say, from, of, who, dc, again, sheet = null, visibility, turn, french, spanish }) {
  assert.ok(roll, `no check "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.equal(roll.parts.worded, CHECK_WORDS_VERSION, `${what}: the version of its words`);
  assert.deepEqual(roll.parts.used, skill ? bySkill(skill) : ability ? byAbility(ability) : undefined, `${what}: what it is rolled with`);
  assert.deepEqual(
    roll.parts.check,
    { say, ...(from ? { from } : {}), ...(of ? { of } : {}), ...(who ? { who } : {}), ...(dc === undefined ? {} : { dc }), ...(again ? { again: true } : {}), ...(sheet ? { tail: true } : {}) },
    `${what}: the check's own words`,
  );
  // What a rule reads back of it is what its fields say, and nothing more.
  assert.equal(rollSkill(roll), skill ?? null, `${what}: the skill a rule reads back`);
  assert.equal(rollAbility(roll), ability ?? null, `${what}: the ability a rule reads back`);
  assert.deepEqual([roll.parts.save, roll.parts.targets, roll.parts.notes, roll.parts.purpose], [undefined, undefined, undefined, undefined], `${what}: a check says nothing else`);
  assert.equal(roll.attacker, null, `${what}: a check has no attacker`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.visibility, visibility ?? (sheet ? "public" : "dm"), `${what}: who may see it`);
  if (turn) {
    assert.ok(getDmTurn(turn).rollIds.includes(roll.id), `${what}: it is not on the turn of the call that made it`);
  }
  const label = kind === "skill_check" ? "Skill check" : "Ability check";
  assert.equal(rollCardLabel(fr, roll, sheet?.name), `${sheet ? `${sheet.name} · ` : ""}${translate("fr", label)} (${behindFront(translate, "fr", french, roll, sheet)})`, `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet?.name), `${sheet ? `${sheet.name} · ` : ""}${translate("es", label)} (${behindFront(translate, "es", spanish, roll, sheet)})`, `${what}: a Spanish table's card`);
  }
}

await test("a Hide: the Stealth names the character in front and says its skill by its id after the words, as the helper wrote it, and a French table reads the skill as a French sheet names it", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  // Nobody hides from a creature that sees them clearly: this one sees nothing.
  lay(kit, goblin, ["blinded"]);
  const { out, made } = await rolled(world, [10], () => act(world, aria, { action: "hide" }));
  assert.deepEqual(kinds(made), ["skill_check"]);
  holdsCheck(made[0], {
    before: viaHelper(`${aria.name}: Stealth to hide`, "stealth"),
    skill: "stealth",
    say: "hide",
    who: asSheet(aria),
    sheet: aria,
    turn: out.turnId,
    french: `Aria : ${skillFr("stealth")} pour se cacher : ${skillFr("stealth")}`,
    spanish: "Aria: Stealth para esconderse: Stealth",
  });
  assert.equal(made[0].detail, "Aria: Stealth to hide: stealth");
  assert.equal(rollCardLabel(fr, made[0], aria.name), "Aria · Test de compétence (Discrétion pour se cacher : Discrétion)");
});

await test("a shove and a grapple: the character's Athletics says the creature it is aimed at, by its id, and the creature's side names the creature in front and no skill, since it takes the better of two; the creature's side is on no sheet and the table's to see, as before", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  for (const [action, french, against, spanish, againstEs] of [
    ["shove", "pour bousculer", "test opposé à la bousculade", "para empujar a", "prueba enfrentada contra el empujón"],
    ["grapple", "pour empoigner", "test opposé à l’empoignade", undefined, undefined],
  ]) {
    turnOf(kit, aria);
    lay(kit, goblin, []);
    // The character's d20 (13 with their Athletics), then the creature's.
    const { out, made } = await rolled(world, [10, 10], () => act(world, aria, { action, targetEnemyId: goblin.id, ...(action === "shove" ? { shove: "prone" } : {}) }));
    assert.deepEqual(kinds(made), ["skill_check", "skill_check"]);
    holdsCheck(made[0], {
      before: viaHelper(`${aria.name}: Athletics to ${action} ${goblin.displayName}`, "athletics"),
      skill: "athletics",
      say: action,
      of: asEnemy(goblin),
      who: asSheet(aria),
      sheet: aria,
      turn: out.turnId,
      french: `Aria : ${skillFr("athletics")} ${french} Goblin : ${skillFr("athletics")}`,
      ...(spanish ? { spanish: `Aria: Athletics ${spanish} Goblin: Athletics` } : {}),
    });
    holdsCheck(made[1], {
      before: `${goblin.displayName}: contest against the ${action}`,
      say: `against_${action}`,
      who: asEnemy(goblin),
      visibility: "public",
      turn: out.turnId,
      french: `Goblin : ${against}`,
      ...(againstEs ? { spanish: `Goblin: ${againstEs}` } : {}),
    });
  }
});

// A wizard whose Chronal Shift a watch stop arms for one side of a contest.
const CHRONURGIST = { name: "Tova", class: "wizard", subclass: "Chronurgy Magic", level: 5, maxHp: 300, abilities: { int: 16 }, proficiencies: TRAINED };
const SHIFTS = "sub_chronal_shift";
// One call with a Chronal Shift armed for a side of its contest, as the
// watch stop before it arms one (src/lib/dm/chronal-shift.ts): the wizard
// has the use and the reaction it costs. The line the shift leaves comes
// back with the rolls.
async function shifted(world, kit, wizard, side, faces, run) {
  const resources = world.sheet(wizard.id).resources;
  assert.ok(resources[SHIFTS], "the wizard has no Chronal Shift to spend");
  world.patch(wizard.id, { resources: { ...resources, [SHIFTS]: { ...resources[SHIFTS], used: 0 } } });
  kit.saveEncounter({ ...world.encounter(), reactionsUsed: [] });
  armShift(world.campaignId, { wizardId: wizard.id, rolls: [side] });
  let line = null;
  try {
    return { ...(await rolled(world, faces, run)), line: () => line };
  } finally {
    line = disarmShift(world.campaignId);
  }
}
// The character's side, thrown again where it lost; the creature's, where it
// won.
const mineAgain = (sheet) => ({ tag: { roller: "hero", kind: "check", who: sheet.name }, reverse: "failure" });
const theirsAgain = (enemy) => ({ tag: { roller: "enemy", kind: "check", who: enemy.displayName }, reverse: "success" });
// The character's d20 (a 2), the creature's (an 18, which wins), then the
// side a Chronal Shift throws again.
const LOST = [2, 18];

await test("a shove and a grapple with a side thrown again by a Chronal Shift: the second roll of the character's side, and of the creature's, says so in a field, and its sentence ends \", rolled again\" before the id", async () => {
  const { world, kit, heroes: [aria, tova], foes: { Goblin: goblin } } = await table([fighter("Aria"), CHRONURGIST], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.place(tova.id, 7, 5);

  // The character's shove, lost and thrown again.
  let action = "shove";
  const mine = await shifted(world, kit, tova, mineAgain(aria), [...LOST, 15], () => act(world, aria, { action, targetEnemyId: goblin.id, shove: "prone" }));
  assert.deepEqual(kinds(mine.made), ["skill_check", "skill_check", "skill_check"]);
  assert.match(mine.line() ?? "", /Aria rolled its side of the contest again/);
  holdsCheck(mine.made[2], {
    before: viaHelper(`${aria.name}: Athletics to ${action} ${goblin.displayName}, rolled again`, "athletics"),
    skill: "athletics",
    say: action,
    of: asEnemy(goblin),
    who: asSheet(aria),
    again: true,
    sheet: aria,
    turn: mine.out.turnId,
    french: `Aria : ${skillFr("athletics")} pour bousculer Goblin, relancé : ${skillFr("athletics")}`,
    spanish: "Aria: Athletics para empujar a Goblin, repetida: Athletics",
  });
  assert.equal(mine.made[2].detail, "Aria: Athletics to shove Goblin, rolled again: athletics");

  // The creature's side of a grapple, won and thrown again.
  action = "grapple";
  turnOf(kit, aria);
  lay(kit, goblin, []);
  const theirs = await shifted(world, kit, tova, theirsAgain(goblin), [...LOST, 1], () => act(world, aria, { action, targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(theirs.made), ["skill_check", "skill_check", "skill_check"]);
  assert.match(theirs.line() ?? "", /Goblin rolled its side of the contest again/);
  holdsCheck(theirs.made[2], {
    before: `${goblin.displayName}: contest against the ${action}, rolled again`,
    say: `against_${action}`,
    who: asEnemy(goblin),
    again: true,
    visibility: "public",
    turn: theirs.out.turnId,
    french: "Goblin : test opposé à l’empoignade, relancé",
  });
});

await test("an escape from a creature's grapple: against the number its stat block prints the check says whose grapple it is and that number, and in a contest it says neither; the skill is said by its id, in lower case, as the site wrote it; and the creature holding on says Athletics, which a rule reads back", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The better of the character's Athletics and Acrobatics.
  const skill = "athletics";
  const holderName = goblin.displayName;

  // The creature's printed number: no contest, the character's d20 alone.
  const held = { escapeDc: 12 };
  world.patch(aria.id, { conditions: ["grappled"], conditionMeta: { grappled: { source: goblin.id, sourceName: holderName, escapeDc: held.escapeDc } } });
  const printed = await rolled(world, [2], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(printed.made), ["skill_check"]);
  holdsCheck(printed.made[0], {
    before: viaHelper(`${aria.name}: ${skill} to escape ${holderName}'s grapple (DC ${held.escapeDc})`, skill),
    skill,
    say: "escape_from",
    of: asEnemy(goblin),
    who: asSheet(aria),
    dc: 12,
    sheet: aria,
    turn: printed.out.turnId,
    french: `Aria : ${skillFr(skill)} pour se libérer de l’empoignade de Goblin (DD 12) : ${skillFr(skill)}`,
    spanish: "Aria: Athletics para zafarse del agarre de Goblin (CD 12): Athletics",
  });
  assert.equal(printed.made[0].detail, "Aria: athletics to escape Goblin's grapple (DC 12): athletics");

  // A hold with no number: the character's d20, then the creature's.
  turnOf(kit, aria);
  world.patch(aria.id, { conditions: ["grappled"], conditionMeta: { grappled: { source: goblin.id, sourceName: holderName } } });
  const contest = await rolled(world, [2, 18], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(contest.made), ["skill_check", "skill_check"]);
  holdsCheck(contest.made[0], {
    before: viaHelper(`${aria.name}: ${skill} to escape the grapple`, skill),
    skill,
    say: "escape",
    who: asSheet(aria),
    sheet: aria,
    turn: contest.out.turnId,
    french: `Aria : ${skillFr(skill)} pour se libérer de l’empoignade : ${skillFr(skill)}`,
  });
  holdsCheck(contest.made[1], {
    before: `${holderName}: Athletics to hold the grapple`,
    skill: "athletics",
    say: "hold",
    who: asEnemy(goblin),
    visibility: "public",
    turn: contest.out.turnId,
    french: `Goblin : ${skillFr("athletics")} pour maintenir l’empoignade`,
  });
});

await test("an escape with a side thrown again by a Chronal Shift: the character's second escape and the creature's second hold each end \", rolled again\"", async () => {
  const { world, kit, heroes: [aria, tova], foes: { Goblin: goblin } } = await table([fighter("Aria"), CHRONURGIST], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  kit.place(tova.id, 7, 5);
  const skill = "athletics";
  const holderName = goblin.displayName;
  const grappled = () => world.patch(aria.id, { conditions: ["grappled"], conditionMeta: { grappled: { source: goblin.id, sourceName: holderName } } });

  grappled();
  const mine = await shifted(world, kit, tova, mineAgain(aria), [...LOST, 15], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(mine.made), ["skill_check", "skill_check", "skill_check"]);
  holdsCheck(mine.made[2], {
    before: viaHelper(`${aria.name}: ${skill} to escape the grapple, rolled again`, skill),
    skill,
    say: "escape",
    who: asSheet(aria),
    again: true,
    sheet: aria,
    turn: mine.out.turnId,
    french: `Aria : ${skillFr(skill)} pour se libérer de l’empoignade, relancé : ${skillFr(skill)}`,
  });

  turnOf(kit, aria);
  grappled();
  const theirs = await shifted(world, kit, tova, theirsAgain(goblin), [...LOST, 1], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(theirs.made), ["skill_check", "skill_check", "skill_check"]);
  holdsCheck(theirs.made[2], {
    before: `${holderName}: Athletics to hold the grapple, rolled again`,
    skill: "athletics",
    say: "hold",
    who: asEnemy(goblin),
    again: true,
    visibility: "public",
    turn: theirs.out.turnId,
    french: `Goblin : ${skillFr("athletics")} pour maintenir l’empoignade, relancé`,
  });
  assert.equal(theirs.made[2].detail, "Goblin: Athletics to hold the grapple, rolled again");
});

await test("a character holding another character, and a creature's own escape from a character's grapple: the holder's Athletics names the holder in front and is on the holder's sheet, and the creature's try names no skill", async () => {
  const { world, kit, heroes: [aria, borin], foes: { Wolf: wolf } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Wolf" }]);
  kit.place(aria.id, 5, 5);
  kit.place(borin.id, 6, 5);
  kit.place(wolf.id, 5, 6);

  // One character holds the other: the escaper's d20, then the holder's.
  const holderName = borin.name;
  world.patch(aria.id, { conditions: ["grappled"], conditionMeta: { grappled: { source: borin.id, sourceName: holderName } } });
  const friendly = await rolled(world, [2, 18], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(friendly.made), ["skill_check", "skill_check"]);
  holdsCheck(friendly.made[1], {
    before: viaHelper(`${holderName}: Athletics to hold the grapple`, "athletics"),
    skill: "athletics",
    say: "hold",
    who: asSheet(borin),
    sheet: borin,
    turn: friendly.out.turnId,
    french: `Borin : ${skillFr("athletics")} pour maintenir l’empoignade : ${skillFr("athletics")}`,
  });

  // The creature a character holds tries to get away on its own turn: its
  // d20, then the holder's.
  world.patch(aria.id, { conditions: [], conditionMeta: {} });
  lay(kit, wolf, ["grappled"], { grappled: { source: aria.id, sourceName: aria.name } });
  turnOfFoe(kit, wolf);
  const holder = aria;
  const its = await rolled(world, [2, 18], () => foeEscapes(world, wolf));
  assert.deepEqual(kinds(its.made), ["skill_check", "skill_check"]);
  holdsCheck(its.made[0], {
    before: `${wolf.displayName}: escape the grapple`,
    say: "escape_grapple",
    who: asEnemy(wolf),
    visibility: "public",
    turn: its.out.turnId,
    french: "Wolf : se libérer de l’empoignade",
  });
  holdsCheck(its.made[1], {
    before: viaHelper(`${holder.name}: Athletics to hold the grapple`, "athletics"),
    skill: "athletics",
    say: "hold",
    who: asSheet(aria),
    sheet: aria,
    turn: its.out.turnId,
    french: `Aria : ${skillFr("athletics")} pour maintenir l’empoignade : ${skillFr("athletics")}`,
  });
});

await test("a Grappler's pin: the character's Athletics says the creature it pins, the creature's side names no skill, and each side thrown again by a Chronal Shift says so", async () => {
  const { world, kit, heroes: [aria, tova], foes: { Wolf: wolf } } = await table([fighter("Aria", { feats: ["Grappler"] }), CHRONURGIST], [{ name: "Wolf" }]);
  kit.place(aria.id, 5, 5);
  kit.place(wolf.id, 5, 6);
  kit.place(tova.id, 7, 5);
  // The creature in the character's grapple and neither of them pinned, as
  // each try finds them.
  const grappling = () => {
    turnOf(kit, aria);
    world.patch(aria.id, { conditions: [], conditionMeta: {} });
    lay(kit, wolf, ["grappled"], { grappled: { source: aria.id, sourceName: aria.name } });
  };
  const pin = () => act(world, aria, { action: "pin", targetEnemyId: wolf.id });
  const pins = { skill: "athletics", say: "pin", of: asEnemy(wolf), who: asSheet(aria), sheet: aria };
  const resists = { say: "against_pin", who: asEnemy(wolf), visibility: "public" };

  grappling();
  const plain = await rolled(world, LOST, pin);
  assert.deepEqual(kinds(plain.made), ["skill_check", "skill_check"]);
  holdsCheck(plain.made[0], {
    ...pins,
    before: viaHelper(`${aria.name}: Athletics to pin ${wolf.displayName}`, "athletics"),
    turn: plain.out.turnId,
    french: `Aria : ${skillFr("athletics")} pour immobiliser Wolf : ${skillFr("athletics")}`,
  });
  holdsCheck(plain.made[1], {
    ...resists,
    before: `${wolf.displayName}: contest against the pin`,
    turn: plain.out.turnId,
    french: "Wolf : test opposé à l’immobilisation",
  });

  grappling();
  const mine = await shifted(world, kit, tova, mineAgain(aria), [...LOST, 15], pin);
  assert.deepEqual(kinds(mine.made), ["skill_check", "skill_check", "skill_check"]);
  holdsCheck(mine.made[2], {
    ...pins,
    before: viaHelper(`${aria.name}: Athletics to pin ${wolf.displayName}, rolled again`, "athletics"),
    again: true,
    turn: mine.out.turnId,
    french: `Aria : ${skillFr("athletics")} pour immobiliser Wolf, relancé : ${skillFr("athletics")}`,
  });

  grappling();
  const theirs = await shifted(world, kit, tova, theirsAgain(wolf), [...LOST, 1], pin);
  assert.deepEqual(kinds(theirs.made), ["skill_check", "skill_check", "skill_check"]);
  holdsCheck(theirs.made[2], {
    ...resists,
    before: `${wolf.displayName}: contest against the pin, rolled again`,
    again: true,
    turn: theirs.out.turnId,
    french: "Wolf : test opposé à l’immobilisation, relancé",
  });
});

await test("an improvised action: against a DC the check says its skill by its name, or its ability by its whole name where it has no skill, which French says whole too; against a creature it says the creature, whose own side is the other side of a contest, a GM's row", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);

  // By a skill: the character's d20.
  let checkName = "Athletics";
  const bySkillAlone = await rolled(world, [10], () => act(world, aria, { action: "improvise", skill: "athletics", difficulty: "easy", reason: "swinging from the chandelier" }));
  assert.deepEqual(kinds(bySkillAlone.made), ["skill_check"]);
  holdsCheck(bySkillAlone.made[0], {
    before: viaHelper(`${aria.name}: ${checkName} to improvise`, "athletics"),
    skill: "athletics",
    say: "improvise",
    who: asSheet(aria),
    sheet: aria,
    turn: bySkillAlone.out.turnId,
    french: `Aria : ${skillFr("athletics")} pour improviser : ${skillFr("athletics")}`,
  });

  // By a bare ability.
  turnOf(kit, aria);
  checkName = "Strength";
  const bare = await rolled(world, [10], () => act(world, aria, { action: "improvise", ability: "str", difficulty: "easy", reason: "heaving the table over" }));
  assert.deepEqual(kinds(bare.made), ["ability_check"]);
  holdsCheck(bare.made[0], {
    before: viaHelper(`${aria.name}: ${checkName} to improvise`, "str"),
    kind: "ability_check",
    ability: "str",
    say: "improvise",
    who: asSheet(aria),
    sheet: aria,
    turn: bare.out.turnId,
    french: `Aria : ${translate("fr", "Strength")} pour improviser : ${codeFr("str")}`,
    spanish: `Aria: ${translate("es", "Strength")} para improvisar: ${codeEs("str")}`,
  });
  assert.equal(bare.made[0].detail, "Aria: Strength to improvise: str");
  assert.equal(rollCardLabel(fr, bare.made[0], aria.name), "Aria · Test de caractéristique (Force pour improviser : FOR)");

  // Against a creature: its d20 first, then the character's.
  turnOf(kit, aria);
  checkName = "Athletics";
  const against = await rolled(world, [2, 18], () => act(world, aria, { action: "improvise", skill: "athletics", targetEnemyId: goblin.id, reason: "tipping the table onto it" }));
  assert.deepEqual(kinds(against.made), ["skill_check", "skill_check"]);
  holdsCheck(against.made[1], {
    before: viaHelper(`${aria.name}: ${checkName} to improvise against ${goblin.displayName}`, "athletics"),
    skill: "athletics",
    say: "improvise_against",
    of: asEnemy(goblin),
    who: asSheet(aria),
    sheet: aria,
    turn: against.out.turnId,
    french: `Aria : ${skillFr("athletics")} pour improviser contre Goblin : ${skillFr("athletics")}`,
  });
  // The creature resists with the same skill: the other side of a contest.
  holdsCheck(against.made[0], {
    before: `${goblin.displayName}: ${"Athletics"} (contest)`.slice(0, 200),
    skill: "athletics",
    say: "contest",
    who: asEnemy(goblin),
    turn: against.out.turnId,
    french: `Goblin : ${skillFr("athletics")} (test opposé)`,
  });
});

await test("landing a jump in difficult terrain: the Acrobatics the move asks says the number to reach in its sentence, names the jumper in front, and is on their sheet", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(goblin.id, 15, 1);
  // Rubble where the jump comes down, three squares on, after a run of ten
  // feet.
  kit.openField([[5, 3, ","]]);
  kit.place(aria.id, 5, 6, 2);
  const route = await world.route("campaigns/[campaignId]/battle-map/move");
  world.signIn({ id: aria.userId });
  // The jumper's d20.
  const { out, made } = await rolled(world, [10], () => call(route, "POST", { x: 5, y: 3, jump: true }, { campaignId: world.campaignId }));
  assert.equal(out.status, 200, JSON.stringify(out.json).slice(0, 200));
  assert.deepEqual(kinds(made), ["skill_check"]);
  holdsCheck(made[0], {
    before: viaHelper(`${aria.name}: Acrobatics to land the jump (DC 10)`, "acrobatics"),
    skill: "acrobatics",
    say: "land_jump",
    who: asSheet(aria),
    dc: 10,
    sheet: aria,
    french: `Aria : ${skillFr("acrobatics")} pour réussir la réception du saut (DD 10) : ${skillFr("acrobatics")}`,
  });
});

// A set of manacles on a creature, as the set's own action lays it.
const MANACLED = [["restrained"], { restrained: { source: "manacles" } }];

await test("manacles: the lock picked on a character and on a creature says whose set it is, each by what they are; a character slipping a set says Dexterity and breaking it Strength; and a creature's try, on the GM's dice, names the creature in front and is the GM's to see", async () => {
  const thief = fighter("Borin", { proficiencies: { ...TRAINED, tools: ["Thieves' tools"] }, equipment: [...GEAR, { name: "Thieves' tools", qty: 1 }] });
  const { world, kit, heroes: [aria, borin], foes: { Goblin: goblin } } = await table([fighter("Aria"), thief], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(borin.id, 6, 5);
  kit.place(goblin.id, 5, 6);
  const bound = () => world.patch(aria.id, { conditions: MANACLED[0], conditionMeta: MANACLED[1] });

  // The character in the set twists, then strains: a d20 each (a 5 fails).
  for (const ability of ["dex", "str"]) {
    bound();
    turnOf(kit, aria);
    const own = await rolled(world, [5], () => act(world, aria, { action: "escape", ability }));
    assert.deepEqual(kinds(own.made), ["ability_check"]);
    holdsCheck(own.made[0], {
      before: viaHelper(`${aria.name}: ${ability.toUpperCase()} check to ${ability === "dex" ? "slip" : "break"} the manacles`, ability),
      kind: "ability_check",
      ability,
      say: ability === "dex" ? "slip_manacles" : "break_manacles",
      who: asSheet(aria),
      sheet: aria,
      turn: own.out.turnId,
      french: ability === "dex" ? `Aria : test de ${codeFr("dex")} pour se glisser hors des menottes : ${codeFr("dex")}` : `Aria : test de ${codeFr("str")} pour briser les menottes : ${codeFr("str")}`,
    });
  }

  // Another character works the lock with thieves' tools (a 2 fails): on the
  // character, then on a creature in a set of its own.
  lay(kit, goblin, ...MANACLED);
  for (const [target, name, args] of [
    [asSheet(aria), aria.name, { targetCharacterId: aria.id }],
    [asEnemy(goblin), goblin.displayName, { targetEnemyId: goblin.id }],
  ]) {
    turnOf(kit, borin);
    const picked = await rolled(world, [2], () => act(world, borin, { action: "use_object", item: "Thieves' tools", ...args }));
    assert.deepEqual(kinds(picked.made), ["ability_check"]);
    holdsCheck(picked.made[0], {
      before: viaHelper(`${borin.name}: DEX check with thieves' tools to pick the manacles on ${name}`, "dex"),
      kind: "ability_check",
      ability: "dex",
      say: "pick_manacles",
      of: target,
      who: asSheet(borin),
      sheet: borin,
      turn: picked.out.turnId,
      french: `Borin : test de ${codeFr("dex")} avec des outils de voleur pour crocheter les menottes de ${name} : ${codeFr("dex")}`,
      spanish: `Borin: prueba de ${codeEs("dex")} con herramientas de ladrón para abrir los grilletes de ${name}: ${codeEs("dex")}`,
    });
  }

  // The creature in its set, on its own turns: a d20 each.
  for (const ability of ["dex", "str"]) {
    lay(kit, goblin, ...MANACLED);
    turnOfFoe(kit, goblin);
    const its = await rolled(world, [5], () => foeEscapes(world, goblin, { ability }));
    assert.deepEqual(kinds(its.made), ["ability_check"]);
    holdsCheck(its.made[0], {
      before: `${goblin.displayName}: ${ability.toUpperCase()} check to ${ability === "dex" ? "slip" : "break"} the manacles`,
      kind: "ability_check",
      ability,
      say: ability === "dex" ? "slip_manacles" : "break_manacles",
      who: asEnemy(goblin),
      turn: its.out.turnId,
      french: ability === "dex" ? `Goblin : test de ${codeFr("dex")} pour se glisser hors des menottes` : `Goblin : test de ${codeFr("str")} pour briser les menottes`,
    });
  }
});

await test("a net: the Strength check that breaks it names its roller in front, a character's on their sheet with its id after it, and a creature's on the GM's dice with none", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  const netted = [["restrained"], { restrained: { source: "net" } }];
  world.patch(aria.id, { conditions: netted[0], conditionMeta: netted[1] });
  // The character's d20 (a 5 fails).
  const own = await rolled(world, [5], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(own.made), ["ability_check"]);
  holdsCheck(own.made[0], {
    before: viaHelper(`${aria.name}: STR check to break free of the net`, "str"),
    kind: "ability_check",
    ability: "str",
    say: "net",
    who: asSheet(aria),
    sheet: aria,
    turn: own.out.turnId,
    french: `Aria : test de ${codeFr("str")} pour se libérer du filet : ${codeFr("str")}`,
  });
  lay(kit, goblin, ...netted);
  turnOfFoe(kit, goblin);
  const its = await rolled(world, [5], () => foeEscapes(world, goblin));
  assert.deepEqual(kinds(its.made), ["ability_check"]);
  holdsCheck(its.made[0], {
    before: `${goblin.displayName}: STR check to break free of the net`,
    kind: "ability_check",
    ability: "str",
    say: "net",
    who: asEnemy(goblin),
    turn: its.out.turnId,
    french: "Goblin : test de FOR pour se libérer du filet",
    spanish: `Goblin: prueba de ${codeEs("str")} para liberarse de la red`,
  });
  assert.equal(its.made[0].detail, "Goblin: STR check to break free of the net");
});

await test("a trap's hold: the check that breaks it says the trap by the name its rolls carry, shown as written in French too; a character's is on their sheet, a creature's on the GM's dice, and a character fighting the party makes it as the character they are, on their sheet and for the table", async () => {
  const { world, kit, heroes: [aria, aldric], foes: { Goblin: goblin } } = await table([fighter("Aria"), fighter("Aldric")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  kit.place(aldric.id, 9, 9);
  // A falling net, one of the bundled traps, laid by hand on each as the
  // trap lays it: its own rule is a DC 10 Strength check.
  const hold = { ability: "str", trap: "Falling Net" };
  const caught = [["restrained"], { restrained: { source: hold.trap } }];
  const breaks = { kind: "ability_check", ability: "str", say: "break_free_the", from: trap("Falling Net") };

  world.patch(aria.id, { conditions: caught[0], conditionMeta: caught[1] });
  // The character's d20 (a 5 fails).
  const own = await rolled(world, [5], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(own.made), ["ability_check"]);
  holdsCheck(own.made[0], {
    ...breaks,
    before: viaHelper(`${aria.name}: ${hold.ability.toUpperCase()} check to break free of the ${hold.trap}`, "str"),
    who: asSheet(aria),
    sheet: aria,
    turn: own.out.turnId,
    french: `Aria : test de ${codeFr("str")} pour se libérer de Falling Net : ${codeFr("str")}`,
  });

  lay(kit, goblin, ...caught);
  turnOfFoe(kit, goblin);
  const its = await rolled(world, [5], () => foeEscapes(world, goblin));
  assert.deepEqual(kinds(its.made), ["ability_check"]);
  holdsCheck(its.made[0], {
    ...breaks,
    before: `${goblin.displayName}: ${hold.ability.toUpperCase()} check to break free of the ${hold.trap}`,
    who: asEnemy(goblin),
    turn: its.out.turnId,
    french: `Goblin : test de ${codeFr("str")} pour se libérer de Falling Net`,
  });

  // A character turned against the party, caught in the same net. No tool
  // names such a character as an escaping creature (an escape of theirs is
  // a character's, above), so the creature's own escape is called as its
  // door calls it, with the character as the foe a fight reads them as.
  const turned = moveToSide(world.campaign(), aldric.id, "foe", { quiet: true });
  assert.equal(turned.ok, true, `the character did not change sides: ${JSON.stringify(turned).slice(0, 200)}`);
  world.patch(aldric.id, { conditions: caught[0], conditionMeta: caught[1] });
  const turn = createDmTurn(world.campaignId, []);
  const enemy = sheetFoeView(world.encounter().id, world.sheet(aldric.id));
  const theirs = await rolled(world, [5], () => enemyTrapEscape(world.campaign(), turn, enemy));
  assert.deepEqual(kinds(theirs.made), ["ability_check"]);
  holdsCheck(theirs.made[0], {
    ...breaks,
    before: viaHelper(`${enemy.displayName}: ${hold.ability.toUpperCase()} check to break free of the ${hold.trap}`, "str"),
    who: asSheet(aldric),
    sheet: aldric,
    turn: turn.id,
    french: `Aldric : test de ${codeFr("str")} pour se libérer de Falling Net : ${codeFr("str")}`,
  });
  assert.equal(theirs.made[0].detail, "Aldric: STR check to break free of the Falling Net: str");
});

await test("a creature's own hold, its webbing: the check that bursts it says the hold by the name the stat block prints, with its article in English, on a character and on a creature", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  // A giant spider's webbing, as its hit lays it with the restraint.
  const hold = { name: "webbing", check: { ability: "str", dc: 12 }, ac: 10, hp: 5 };
  const bursts = { kind: "ability_check", ability: "str", say: "break_free_the", from: named("webbing") };

  world.patch(aria.id, { conditions: ["restrained"], conditionMeta: { restrained: { source: goblin.id, hold } } });
  // The character's d20 (a 5 fails).
  const own = await rolled(world, [5], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(own.made), ["ability_check"]);
  holdsCheck(own.made[0], {
    ...bursts,
    before: viaHelper(`${aria.name}: ${hold.check.ability.toUpperCase()} check to break free of the ${hold.name}`, "str"),
    who: asSheet(aria),
    sheet: aria,
    turn: own.out.turnId,
    french: `Aria : test de ${codeFr("str")} pour se libérer de webbing : ${codeFr("str")}`,
  });

  lay(kit, goblin, ["restrained"], { restrained: { source: aria.id, hold } });
  turnOfFoe(kit, goblin);
  const its = await rolled(world, [5], () => foeEscapes(world, goblin));
  assert.deepEqual(kinds(its.made), ["ability_check"]);
  holdsCheck(its.made[0], {
    ...bursts,
    before: `${goblin.displayName}: ${hold.check.ability.toUpperCase()} check to break free of the ${hold.name}`,
    who: asEnemy(goblin),
    turn: its.out.turnId,
    french: `Goblin : test de ${codeFr("str")} pour se libérer de webbing`,
  });
});

await test("a spell that lets the held try with a check: a character's says its ability and the spell by its key, so a French table reads the spell in French; a creature's, which takes the better of the abilities the spell allows, says no ability, on the GM's dice", async () => {
  const { world, kit, heroes: [aria, borin], foes: { Goblin: goblin } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  // Web, laid by hand on each as its cast lays it: a Strength check against
  // the caster's DC breaks it.
  const hold = { spell: "Web" };
  const webbed = [["restrained"], { restrained: { spell: hold.spell, source: borin.id, rounds: 10 } }];

  world.patch(aria.id, { conditions: webbed[0], conditionMeta: webbed[1] });
  const ability = "str";
  // The character's d20 (a 2 fails).
  const own = await rolled(world, [2], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(own.made), ["ability_check"]);
  holdsCheck(own.made[0], {
    before: viaHelper(`${aria.name}: ${ability.toUpperCase()} check to break free of ${hold.spell}`, ability),
    kind: "ability_check",
    ability,
    say: "break_free",
    from: spell("Web"),
    who: asSheet(aria),
    sheet: aria,
    turn: own.out.turnId,
    french: `Aria : test de ${codeFr("str")} pour se libérer de ${spellFr("Web")} : ${codeFr("str")}`,
  });

  lay(kit, goblin, ...webbed);
  turnOfFoe(kit, goblin);
  const its = await rolled(world, [2], () => foeEscapes(world, goblin));
  assert.deepEqual(kinds(its.made), ["ability_check"]);
  holdsCheck(its.made[0], {
    before: `${goblin.displayName}: breaking free of ${hold.spell}`,
    kind: "ability_check",
    say: "breaking_free",
    from: spell("Web"),
    who: asEnemy(goblin),
    turn: its.out.turnId,
    french: `Goblin : se libérer de ${spellFr("Web")}`,
    spanish: "Goblin: liberarse de Web",
  });
});

await test("alchemist's fire: the Dexterity check that puts it out says the number to reach in its sentence; a character's is on their sheet, and a creature's is on no sheet and the table's to see, as before", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  const EXTINGUISH_DC = 10;
  const burning = [["burning"], { burning: { source: "Alchemist's Fire" } }];
  const puts = { kind: "ability_check", ability: "dex", say: "put_out", dc: 10 };

  world.patch(aria.id, { conditions: burning[0], conditionMeta: burning[1] });
  // The character's d20 (a 5 fails).
  const own = await rolled(world, [5], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(own.made), ["ability_check"]);
  holdsCheck(own.made[0], {
    ...puts,
    before: viaHelper(`${aria.name}: DEX check to put out the alchemist's fire (DC ${EXTINGUISH_DC})`, "dex"),
    who: asSheet(aria),
    sheet: aria,
    turn: own.out.turnId,
    french: `Aria : test de ${codeFr("dex")} pour éteindre le feu grégeois (DD 10) : ${codeFr("dex")}`,
  });

  lay(kit, goblin, ...burning);
  turnOfFoe(kit, goblin);
  const its = await rolled(world, [5], () => foeEscapes(world, goblin));
  assert.deepEqual(kinds(its.made), ["ability_check"]);
  holdsCheck(its.made[0], {
    ...puts,
    before: `${goblin.displayName}: DEX check to put out the alchemist's fire (DC ${EXTINGUISH_DC})`,
    who: asEnemy(goblin),
    visibility: "public",
    turn: its.out.turnId,
    french: `Goblin : test de ${codeFr("dex")} pour éteindre le feu grégeois (DD 10)`,
  });
});

await test("a search: the check says the skill it is made with in brackets, Perception or Investigation, and a French table reads each as a French sheet names it", async () => {
  const { world, kit, heroes: [aria] } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  for (const skill of ["perception", "investigation"]) {
    turnOf(kit, aria);
    // The character's d20.
    const { out, made } = await rolled(world, [10], () => act(world, aria, { action: "search", skill }));
    assert.deepEqual(kinds(made), ["skill_check"]);
    holdsCheck(made[0], {
      before: viaHelper(`${aria.name}: Search (${skill === "perception" ? "Perception" : "Investigation"})`, skill),
      skill,
      say: "search",
      who: asSheet(aria),
      sheet: aria,
      turn: out.turnId,
      french: `Aria : Chercher (${skillFr(skill)}) : ${skillFr(skill)}`,
    });
  }
});

await test("a Sword of Wounding's wounds tended: the Medicine check says whose wounds they are, the creature by its id", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // One wound, laid by hand as the blade's hit lays it.
  lay(kit, goblin, ["sword wound"], { "sword wound": { source: aria.id, stacks: 1 } });
  // The character's d20 (a 2 fails).
  const { out, made } = await rolled(world, [2], () => act(world, aria, { action: "improvise", skill: "medicine", targetEnemyId: goblin.id, reason: "binding its wounds" }));
  assert.deepEqual(kinds(made), ["skill_check"]);
  holdsCheck(made[0], {
    before: viaHelper(`${aria.name}: Medicine to close ${goblin.displayName}'s wounds`, "medicine"),
    skill: "medicine",
    say: "close_wounds",
    of: asEnemy(goblin),
    who: asSheet(aria),
    sheet: aria,
    turn: out.turnId,
    french: `Aria : ${skillFr("medicine")} pour refermer les plaies de Goblin : ${skillFr("medicine")}`,
  });
});

// A creature that casts: its spells and its slots, as its stat block gives
// them.
const casts = (spells, slots) => ({ spellcasting: { dc: 13, attack: 5, ability: "int", slots, spells } });

await test("a character's Counterspell against a higher spell: the check says the spell it answers by its key and names the caster in front, with the ability's id after it", async () => {
  const { world, kit, heroes: [merle], foes: { Shaman: shaman } } = await table([caster("Merle", "wizard", "int", 9, ["Counterspell"])], [{ name: "Shaman", stats: casts([{ name: "Cone of Cold", level: 5 }], { 5: 1 }) }]);
  kit.place(merle.id, 5, 5);
  kit.place(shaman.id, 5, 8);
  const counter = { spell: "Cone of Cold" };
  // A 3rd-level slot against a 5th-level spell: the wizard's d20.
  const { out, made } = await rolled(world, [2], () => world.invoke("use_reaction", { characterId: merle.id, feature: "Counterspell", targetEnemyId: shaman.id, spell: counter.spell }));
  assert.deepEqual(kinds(made), ["ability_check"]);
  holdsCheck(made[0], {
    before: viaHelper(`${merle.name}: Counterspell against ${counter.spell}`, "int"),
    kind: "ability_check",
    ability: "int",
    say: "counterspell",
    from: spell("Cone of Cold"),
    who: asSheet(merle),
    sheet: merle,
    turn: out.turnId,
    french: `Merle : Contresort contre ${spellFr("Cone of Cold")} : ${codeFr("int")}`,
  });
  assert.equal(made[0].detail, "Merle: Counterspell against Cone of Cold: int");
});

await test("a creature's Counterspell against a higher spell: its check, on the GM's dice, says the spell, its ability and the number to reach in one sentence, with the creature in front", async () => {
  const { world, kit, heroes: [merle], foes: { Goblin: goblin, Shaman: shaman } } = await table([caster("Merle", "wizard", "int", 9, ["Hold Person"])], [{ name: "Goblin" }, { name: "Shaman", stats: casts([{ name: "Counterspell", level: 3 }], { 3: 2 }) }]);
  kit.place(merle.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  kit.place(shaman.id, 8, 5);
  const spellCast = "Hold Person";
  const ability = "int";
  const dc = 14;
  // Hold Person from a 4th-level slot, which the creature's 3rd-level slot
  // does not stop outright: its d20 (a 10 falls short), then the target's
  // save.
  const { out, made } = await rolled(world, [10, 1], () => world.invoke("cast_at_enemy", { characterId: merle.id, targetEnemyId: goblin.id, spell: spellCast, saveAbility: "wis", level: 4 }));
  assert.deepEqual(kinds(made), ["ability_check", "saving_throw"]);
  holdsCheck(made[0], {
    before: `${shaman.displayName}: Counterspell against ${spellCast} (${ability.toUpperCase()} check, DC ${dc})`,
    kind: "ability_check",
    ability: "int",
    say: "counterspell_dc",
    from: spell("Hold Person"),
    who: asEnemy(shaman),
    dc: 14,
    turn: out.turnId,
    french: `Shaman : Contresort contre ${spellFr("Hold Person")} (test de ${codeFr("int")}, DD 14)`,
    spanish: `Shaman: Contrahechizo contra Hold Person (prueba de ${codeEs("int")}, CD 14)`,
  });
  assert.equal(made[0].detail, "Shaman: Counterspell against Hold Person (INT check, DC 14)");
});

await test("Dispel Magic against a spell cast from a higher slot: the check says the spell it would end and names nobody in front, as its site wrote it, with the ability's id after it", async () => {
  const { world, kit, heroes: [merle, aria], foes: { Goblin: goblin } } = await table([caster("Merle", "wizard", "int", 9, ["Dispel Magic"]), fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(merle.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  // Hold Person on the creature from a 4th-level slot, laid by hand as its
  // cast lays it.
  const entry = { spell: "Hold Person" };
  lay(kit, goblin, ["paralyzed"], { paralyzed: { spell: entry.spell, source: aria.id, rounds: 10, slotLevel: 4 } });
  // A 3rd-level Dispel Magic: the wizard's d20 (a 2 fails).
  const { out, made } = await rolled(world, [2], () => world.invoke("cast_at_enemy", { characterId: merle.id, targetEnemyId: goblin.id, spell: "Dispel Magic", level: 3 }));
  assert.deepEqual(kinds(made), ["ability_check"]);
  holdsCheck(made[0], {
    before: viaHelper(`Check to dispel ${entry.spell}`, "int"),
    kind: "ability_check",
    ability: "int",
    say: "dispel",
    from: spell("Hold Person"),
    sheet: merle,
    turn: out.turnId,
    french: `Test pour dissiper ${spellFr("Hold Person")} : ${codeFr("int")}`,
  });
  assert.equal(made[0].detail, "Check to dispel Hold Person: int");
});

await test("the other side of a check a GM asks against a creature: a creature of the fight's is a GM's row that names it by its id, by its skill's name or its ability's three letters; a monster named out of a fight has a name and no id", async () => {
  const { world, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  const opponent = { name: goblin.displayName };
  const other = { who: asEnemy(goblin) };

  // A character's Stealth against the creature's Perception: the creature's
  // d20, then the character's.
  let label = "Perception";
  const bySkillAsked = await rolled(world, [10, 10], () => world.invoke("request_roll", { characterId: aria.id, kind: "skill_check", skill: "stealth", againstEnemyId: goblin.id, reason: "slipping past" }));
  assert.deepEqual(kinds(bySkillAsked.made), ["skill_check", "skill_check"]);
  holdsCheck(bySkillAsked.made[0], {
    ...other,
    before: `${opponent.name}: ${label} (contest)`.slice(0, 200),
    skill: "perception",
    say: "contest",
    turn: bySkillAsked.out.turnId,
    french: `Goblin : ${skillFr("perception")} (test opposé)`,
    spanish: "Goblin: Perception (prueba enfrentada)",
  });

  // A bare Strength check against it: its side is filed as a skill check,
  // as before, and says its ability by its three letters.
  label = "str".toUpperCase();
  const bare = await rolled(world, [10, 10], () => world.invoke("request_roll", { characterId: aria.id, kind: "ability_check", ability: "str", againstEnemyId: goblin.id, reason: "arm wrestling" }));
  assert.deepEqual(kinds(bare.made), ["skill_check", "ability_check"]);
  holdsCheck(bare.made[0], {
    ...other,
    before: `${opponent.name}: ${label} (contest)`.slice(0, 200),
    ability: "str",
    say: "contest_ability",
    turn: bare.out.turnId,
    french: `Goblin : ${codeFr("str")} (test opposé)`,
  });
  assert.equal(bare.made[0].detail, "Goblin: STR (contest)");

  // Out of a fight, a monster by the name of its stat block.
  const quiet = await table([fighter("Cora")]);
  const [cora] = quiet.heroes;
  const outside = await rolled(quiet.world, [10, 10], () => quiet.world.invoke("request_roll", { characterId: cora.id, kind: "skill_check", skill: "stealth", againstMonster: "goblin", reason: "slipping past" }));
  assert.deepEqual(kinds(outside.made), ["skill_check", "skill_check"]);
  const monster = outside.made[0].parts?.check?.who;
  assert.deepEqual(monster, { kind: "enemy", name: monster?.name }, "a monster named out of a fight has no id");
  assert.match(monster.name, /goblin/i);
  holdsCheck(outside.made[0], {
    before: `${monster.name}: ${"Perception"} (contest)`.slice(0, 200),
    skill: "perception",
    say: "contest",
    who: { kind: "enemy", name: monster.name },
    turn: outside.out.turnId,
    french: `${monster.name} : ${skillFr("perception")} (test opposé)`,
  });
});

await test("a character fighting the party, on the other side of a shove and of a check a GM asks against them: each check is their own, on their sheet and for the table, with their name in front and the skill's or the ability's id after it, as the helper wrote it", async () => {
  // Quicker than strong: the better of their two skills is Acrobatics.
  const { world, kit, heroes: [aria, aldric], foes: { Goblin: goblin } } = await table([fighter("Aria"), fighter("Aldric", { abilities: { str: 10, dex: 16 } })], [{ name: "Goblin" }]);
  const turned = moveToSide(world.campaign(), aldric.id, "foe", { quiet: true });
  assert.equal(turned.ok, true, `the character did not change sides: ${JSON.stringify(turned).slice(0, 200)}`);
  kit.place(aria.id, 5, 5);
  kit.place(aldric.id, 5, 6);
  kit.place(goblin.id, 12, 8);
  const enemy = { displayName: aldric.name };
  const theirs = { who: asSheet(aldric), sheet: aldric };

  // The shove: the character's d20, then the turncoat's.
  const action = "shove";
  const shoved = await rolled(world, [10, 10], () => act(world, aria, { action, targetEnemyId: aldric.id, shove: "prone" }));
  assert.deepEqual(kinds(shoved.made), ["skill_check", "skill_check"]);
  // The one shoved is a character, and the shove says so.
  assert.deepEqual(shoved.made[0].parts.check.of, asSheet(aldric));
  holdsCheck(shoved.made[1], {
    ...theirs,
    before: viaHelper(`${enemy.displayName}: contest against the ${action}`, "acrobatics"),
    skill: "acrobatics",
    say: "against_shove",
    turn: shoved.out.turnId,
    french: `Aldric : test opposé à la bousculade : ${skillFr("acrobatics")}`,
  });
  assert.equal(shoved.made[1].detail, "Aldric: contest against the shove: acrobatics");

  // A lie told to them: their Insight first, then the liar's Deception.
  const opponent = { name: aldric.name };
  let label = "Insight";
  const lied = await rolled(world, [10, 10], () => world.invoke("request_roll", { characterId: aria.id, kind: "skill_check", skill: "deception", againstEnemyId: aldric.id, reason: "a bluff" }));
  assert.deepEqual(kinds(lied.made), ["skill_check", "skill_check"]);
  holdsCheck(lied.made[0], {
    ...theirs,
    before: viaHelper(`${opponent.name}: ${label} (contest)`, "insight"),
    skill: "insight",
    say: "contest",
    turn: lied.out.turnId,
    french: `Aldric : ${skillFr("insight")} (test opposé) : ${skillFr("insight")}`,
  });

  // A bare Strength check against them.
  label = "str".toUpperCase();
  const wrestled = await rolled(world, [10, 10], () => world.invoke("request_roll", { characterId: aria.id, kind: "ability_check", ability: "str", againstEnemyId: aldric.id, reason: "arm wrestling" }));
  assert.deepEqual(kinds(wrestled.made), ["ability_check", "ability_check"]);
  holdsCheck(wrestled.made[0], {
    ...theirs,
    before: viaHelper(`${opponent.name}: ${label} (contest)`, "str"),
    kind: "ability_check",
    ability: "str",
    say: "contest_ability",
    turn: wrestled.out.turnId,
    french: `Aldric : ${codeFr("str")} (test opposé) : ${codeFr("str")}`,
  });
});

await test("a scene's check: its words are the GM's own, the scene's title and the approach taken cut to 80 characters, shown as written in French too, with nobody named in front and the skill's or the ability's id after them", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria"), fighter("Borin")]);
  const title = "The long chase over the rooftops of the old quarter to the river gate";
  const started = await world.invoke("start_scene", { kind: "chase", title });
  assert.equal(started.ok, true, `refused: ${started.error}`);
  const tracker = { title: started.result.scene };
  assert.equal(tracker.title, title);

  // With an approach, which runs past the 80: the character's d20.
  let args = { approach: "through the sewers" };
  const first = await rolled(world, [10], () => world.invoke("scene_check", { characterId: aria.id, skill: "athletics", dc: 10, ...args }));
  assert.deepEqual(kinds(first.made), ["skill_check"]);
  let words = `${tracker.title}${args.approach ? ` (${args.approach})` : ""}`.slice(0, 80);
  assert.equal(words.length, 80);
  assert.equal(words.endsWith(")"), false, "the approach was not cut");
  holdsCheck(first.made[0], {
    before: viaHelper(words, "athletics"),
    skill: "athletics",
    say: "named",
    from: named(words),
    sheet: aria,
    turn: first.out.turnId,
    french: `${words} : ${skillFr("athletics")}`,
  });

  // With none, by a bare ability: the title alone.
  args = {};
  const second = await rolled(world, [10], () => world.invoke("scene_check", { characterId: borin.id, ability: "wis", dc: 10, ...args }));
  assert.deepEqual(kinds(second.made), ["ability_check"]);
  words = `${tracker.title}${args.approach ? ` (${args.approach})` : ""}`.slice(0, 80);
  holdsCheck(second.made[0], {
    before: viaHelper(words, "wis"),
    kind: "ability_check",
    ability: "wis",
    say: "named",
    from: named(title),
    sheet: borin,
    turn: second.out.turnId,
    french: `${title} : ${codeFr("wis")}`,
  });
  assert.equal(second.made[0].detail, "The long chase over the rooftops of the old quarter to the river gate: wis");
});

await test("a creature the GM keeps off the board that a character shoves, or whose grapple they escape: on record each check names it, and the table is sent it as \"someone unseen\", with neither its name nor its id, as it lands, on a reload and by GET /rolls; a creature the table sees whose name holds the hidden one's keeps its own", async () => {
  const { world, kit, heroes: [aria, borin], foes: { Bandit: bandit, "Bandit Captain": captain } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  kit.place(aria.id, 5, 5);
  kit.place(bandit.id, 5, 6);
  kit.place(captain.id, 6, 5);
  kit.place(borin.id, 12, 9);
  setTokenHidden(kit.token(bandit.id).id, true);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  const checks = (rolls) => rolls.filter((roll) => roll.kind === "skill_check");
  const sent = (roll) => tablePayloadFor(world.campaignId, "roll_result", { roll, source: "digital" }).roll;

  // The hidden bandit is shoved: the character's d20, then the bandit's.
  const shoved = await rolled(world, [10, 10], () => act(world, aria, { action: "shove", targetEnemyId: bandit.id, shove: "prone" }));
  assert.deepEqual(kinds(shoved.made), ["skill_check", "skill_check"]);
  const [hers, its] = shoved.made;
  // On record both name the creature, for the seats owed it.
  holdsCheck(hers, {
    before: viaHelper(`${aria.name}: Athletics to shove ${bandit.displayName}`, "athletics"),
    skill: "athletics",
    say: "shove",
    of: asEnemy(bandit),
    who: asSheet(aria),
    sheet: aria,
    french: `Aria : ${skillFr("athletics")} pour bousculer Bandit : ${skillFr("athletics")}`,
  });
  holdsCheck(its, {
    before: `${bandit.displayName}: contest against the shove`,
    say: "against_shove",
    who: asEnemy(bandit),
    visibility: "public",
    french: "Bandit : test opposé à la bousculade",
  });
  const unseen = ([shove, side], where) => {
    assert.equal(shove.detail, "Aria: Athletics to shove someone unseen: athletics", `${where}: the shove's sentence`);
    assert.deepEqual(shove.parts.check, { say: "shove", of: { kind: "unseen" }, who: asSheet(aria), tail: true }, `${where}: the shove's own words`);
    assert.equal(rollCardLabel(fr, shove, aria.name), "Aria · Test de compétence (Athlétisme pour bousculer quelqu’un hors de vue : Athlétisme)", `${where}: a French table's card of the shove`);
    // The creature's own side opens with the words, which take their capital.
    assert.equal(side.detail, "Someone unseen: contest against the shove", `${where}: the other side's sentence`);
    assert.deepEqual(side.parts.check, { say: "against_shove", who: { kind: "unseen" } }, `${where}: the other side's own words`);
    assert.equal(rollCardLabel(fr, side, undefined), "Test de compétence (Quelqu’un hors de vue : test opposé à la bousculade)", `${where}: a French table's card of the other side`);
    assert.equal(leaks([shove, side]), false, `${where}: a check names the hidden creature`);
  };
  // What the table is sent and the log keeps (src/lib/table-delivery.ts).
  unseen([sent(hers), sent(its)], "the table");
  // What a page's first load hands another player.
  const visible = listRollsVisibleTo(world.campaignId, { adjudicates: false, steersStory: false }, [borin.id], 20);
  assert.equal(leaks(checks(visible)), true, "the checks on record do not name the creature");
  const reloaded = checks(hiddenFromSeat(world.campaignId, false, visible));
  assert.equal(reloaded.length, 2);
  unseen(reloaded, "a reload");
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  // And GET /rolls.
  world.signIn({ id: borin.userId });
  const got = await call(await world.route("campaigns/[campaignId]/rolls"), "GET", undefined, { campaignId: world.campaignId });
  assert.equal(got.status, 200, JSON.stringify(got.json).slice(0, 200));
  const fetched = checks(got.json.rolls);
  assert.equal(fetched.length, 2);
  unseen(fetched, "GET /rolls");

  // The hidden bandit's grapple, against the number its block prints: the
  // escape says whose grapple it is, and the table is sent "someone
  // unseen's".
  turnOf(kit, aria);
  lay(kit, bandit, []);
  world.patch(aria.id, { conditions: ["grappled"], conditionMeta: { grappled: { source: bandit.id, sourceName: bandit.displayName, escapeDc: 12 } } });
  const escaped = await rolled(world, [2], () => act(world, aria, { action: "escape" }));
  assert.deepEqual(kinds(escaped.made), ["skill_check"]);
  assert.equal(escaped.made[0].detail, "Aria: athletics to escape Bandit's grapple (DC 12): athletics");
  const shown = sent(escaped.made[0]);
  assert.equal(shown.detail, "Aria: athletics to escape someone unseen's grapple (DC 12): athletics");
  assert.deepEqual(shown.parts.check, { say: "escape_from", of: { kind: "unseen" }, who: asSheet(aria), dc: 12, tail: true });
  assert.equal(rollCardLabel(fr, shown, aria.name), "Aria · Test de compétence (Athlétisme pour se libérer de l’empoignade de quelqu’un hors de vue (DD 12) : Athlétisme)");
  assert.equal(leaks(shown), false, "the escape names the hidden creature");

  // The captain, whom the table sees, is still the captain: the bandit's
  // name inside its own is not what is hidden.
  world.patch(aria.id, { conditions: [], conditionMeta: {} });
  turnOf(kit, aria);
  const seen = await rolled(world, [10, 10], () => act(world, aria, { action: "shove", targetEnemyId: captain.id, shove: "prone" }));
  assert.deepEqual(kinds(seen.made), ["skill_check", "skill_check"]);
  const [shove, side] = seen.made.map(sent);
  assert.equal(shove.detail, "Aria: Athletics to shove Bandit Captain: athletics");
  assert.deepEqual(shove.parts.check.of, asEnemy(captain), "the creature the table sees was taken for the hidden one");
  assert.equal(side.detail, "Bandit Captain: contest against the shove");
  assert.deepEqual(side.parts.check.who, asEnemy(captain));
  assert.equal(rollCardLabel(fr, side, undefined), "Test de compétence (Bandit Captain : test opposé à la bousculade)");
  const again = checks(hiddenFromSeat(world.campaignId, false, listRollsVisibleTo(world.campaignId, { adjudicates: false, steersStory: false }, [borin.id], 20)));
  assert.deepEqual(again.map((roll) => roll.detail), ["Aria: Athletics to shove Bandit Captain: athletics", "Bandit Captain: contest against the shove"], "a reload renamed the creature the table sees");
});

await test("a Hide on a seat that rolls its own dice: the card that waits says the check in fields, so it reads in the player's language, and the roll that lands from it is the same check, entered at the table", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }], { gameSettings: { dicePolicy: "real_allowed" } });
  setMemberRealDice(world.campaignId, aria.userId, true);
  lay(kit, goblin, ["blinded"]);
  const before = viaHelper(`${aria.name}: Stealth to hide`, "stealth");
  const hides = { say: "hide", who: asSheet(aria), tail: true };
  // The server throws nothing, and the character's card waits.
  const { out, made } = await rolled(world, [], () => act(world, aria, { action: "hide" }));
  assert.equal(out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(made), []);
  const [card, ...others] = listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === "real_dice");
  assert.ok(card && !others.length, "one card waits on the seat's own dice");
  assert.equal(card.kind, "skill_check");
  assert.equal(card.characterId, aria.id);
  assert.equal(card.detail, before, "the card's sentence is not the one the site wrote before");
  assert.equal(card.reason, before);
  assert.deepEqual(card.parts, { used: bySkill("stealth"), check: hides, worded: CHECK_WORDS_VERSION }, "the card does not say the check in fields");
  // What the seat is sent of it: the fields that make its words, and no id
  // but the one the card is dealt to, who rolls: the card says whose it is,
  // and names them once, in front.
  assert.deepEqual(publicPendingRoll(card).parts, { used: bySkill("stealth"), check: hides, worded: CHECK_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, { kind: card.kind, detail: card.detail, attacker: null, characterId: card.characterId, parts: publicPendingRoll(card).parts }, aria.name), "Aria · Test de compétence (Discrétion pour se cacher : Discrétion)");

  // The player enters their d20.
  world.signIn({ id: aria.userId });
  const entered = await call(await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]"), "POST", { dice: [12] }, { campaignId: world.campaignId, pendingRollId: card.id });
  assert.equal(entered.status, 200, JSON.stringify(entered.json).slice(0, 200));
  await settleQueue(world.campaignId);
  const landed = listRecentRolls(world.campaignId, 20);
  assert.deepEqual(kinds(landed), ["skill_check"]);
  const [roll] = landed;
  assert.equal(roll.detail, `${before} (physical)`);
  assert.equal(roll.detail, "Aria: Stealth to hide: stealth (physical)");
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, "the stored sentence is not the one its parts make");
  assert.deepEqual(roll.parts, { used: bySkill("stealth"), check: hides, worded: CHECK_WORDS_VERSION, physical: true });
  assert.equal(roll.characterId, aria.id);
  assert.equal(roll.visibility, "public");
  assert.equal(roll.total, 12);
  assert.equal(rollCardLabel(fr, roll, aria.name), `Aria · Test de compétence (Discrétion pour se cacher : Discrétion (${translate("fr", "physical", { context: "roll.dice" })}))`);
});

await test("a feature that rolls a character's last failed check again still takes the character's own: a creature's check of the same skill, which now says that skill in a field, rolled in the same call and in a later one, is never the check it rolls again", async () => {
  const { world, kit, heroes: [aria, borin], foes: { Goblin: goblin } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(borin.id, 6, 5);
  kit.place(goblin.id, 5, 6);
  // A feint with a lie against a creature that answers with one of its own:
  // the creature's d20, then the character's, a 2 against the attempt's DC.
  const feint = (sheet, more = {}) => act(world, sheet, { action: "improvise", skill: "deception", contestSkill: "deception", targetEnemyId: goblin.id, reason: "a feint", ...more });
  const hers = await rolled(world, [10, 2], () => feint(aria, { difficulty: "moderate" }));
  assert.deepEqual(kinds(hers.made), ["skill_check", "skill_check"]);
  const failed = hers.made[1];
  assert.equal(failed.characterId, aria.id);
  assert.ok(failed.dc !== null && failed.total < failed.dc, "the character's check did not fail");
  // Another character's feint right after: the creature's check again, then
  // theirs, with no DC to fail.
  turnOf(kit, borin);
  world.dice(10, 18);
  const his = await feint(borin);
  assert.equal(his.ok, true, `refused: ${his.error}`);
  assert.equal(world.clearDice(), 0);
  const record = listRecentRolls(world.campaignId, 20);
  assert.deepEqual(record.map((roll) => roll.characterId), [null, aria.id, null, borin.id]);
  // Each of the creature's checks says Deception in a field, as the
  // character's does: only whose it is tells them apart.
  for (const roll of record) {
    assert.equal(rollSkill(roll, ["deception", "persuasion"]), "deception", `"${roll.detail}" does not say its skill`);
  }
  assert.equal(record[2].detail, "Goblin: Deception (contest)");

  // The reroll (src/lib/dm/genre-cc-a-checks.ts): the character's d20 again.
  world.dice(18);
  const again = rerollFailedCheck(world.campaign(), world.sheet(aria.id), "Silver Tongue", ["deception", "persuasion"]);
  assert.equal(world.clearDice(), 0, "the reroll threw no die");
  assert.equal(again.error, undefined, `refused: ${again.error}`);
  assert.equal(again.result.reroll, `Silver Tongue: the Deception check is rolled again, 18 against DC ${failed.dc}: it succeeds.`);
  const last = listRecentRolls(world.campaignId, 20).at(-1);
  assert.deepEqual([last.characterId, last.kind, last.dc, last.total], [aria.id, "skill_check", failed.dc, 18]);
});

await test("an AI GM lifts a trap's hold only after the character's own check: a creature's Strength check on the same turn, which now says Strength in a field and reaches the trap's number, pays for nothing", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 8);
  // A falling net over the character: their d20 against its own save.
  world.dice(1);
  const net = await world.invoke("apply_hazard", { type: "trap", trap: "Falling Net", characterIds: [aria.id], reason: "the crypt stair" });
  assert.equal(net.ok, true, `refused: ${net.error}`);
  assert.equal(world.clearDice(), 0);
  assert.ok(world.sheet(aria.id).conditions.includes("restrained"));
  // A thrown net over the creature, which it breaks on its own turn.
  lay(kit, goblin, ["restrained"], { restrained: { source: "net" } });
  turnOfFoe(kit, goblin);
  forget(world);

  // One turn of an AI GM, call by call, as the model makes them.
  const turn = createDmTurn(world.campaignId, [], "ai");
  const ai = (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args });
  const lift = () => ai("clear_condition", { characterId: aria.id, condition: "restrained", reason: "the net comes off" });

  // The creature's d20: 20 with its Strength, past the trap's DC 10.
  world.dice(19);
  const its = await ai("take_action", { action: "escape", escapingEnemyId: goblin.id });
  assert.equal(its.ok, true, `refused: ${its.error}`);
  assert.equal(world.clearDice(), 0);
  const [check] = listRecentRolls(world.campaignId, 20);
  assert.equal(check.detail, "Goblin: STR check to break free of the net");
  assert.equal(rollAbility(check, ["str"]), "str", "the creature's check does not say its ability");
  assert.ok(check.total >= 10);
  assert.ok(getDmTurn(turn.id).rollIds.includes(check.id), "the creature's check is not on the turn");
  // The gate reads the character's own asked check, and there is none yet.
  const early = await lift();
  assert.equal(early.ok, false, "the creature's check lifted the character's net");
  assert.ok(world.sheet(aria.id).conditions.includes("restrained"));
  assert.deepEqual(getDmTurn(turn.id).paidRollIds, []);

  // The character's own Strength check, asked by that GM: their d20.
  world.dice(15);
  const asked = await ai("request_roll", { characterId: aria.id, kind: "ability_check", ability: "str", dc: 10, reason: "heaving the net off" });
  assert.equal(asked.ok, true, `refused: ${asked.error}`);
  assert.equal(world.clearDice(), 0);
  const late = await lift();
  assert.equal(late.ok, true, `refused: ${late.error}`);
  assert.equal(world.sheet(aria.id).conditions.includes("restrained"), false);
  const own = listRecentRolls(world.campaignId, 20).at(-1);
  assert.equal(own.characterId, aria.id);
  assert.deepEqual(getDmTurn(turn.id).paidRollIds, [own.id], "the check that paid for the lift is not the character's own");
});

await finish();
