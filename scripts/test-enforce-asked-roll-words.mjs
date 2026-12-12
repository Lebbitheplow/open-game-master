// The fourth family's checks a GM or a tool asks for by name, each through
// its own door (issue #1064, step 2).
//
// A roll asked for by name writes no sentence any more: a check, a save and
// initiative a GM asks with request_roll or a player rolls from their sheet,
// the initiative a fight rolls as it opens and for whoever joins it later, a
// group's check, a check to sway someone, a beat between two people,
// stabilizing the dying, the Stealth of an ambush, a creature's own check
// and what the members of a pact roll out of sight. The site says what the
// roll is in fields (src/lib/roll-parts.ts askedParts, initiativeParts,
// checkSaid), the door stores the English sentence built from them, and a
// card is worded from the fields in the reader's language
// (src/lib/roll-words.ts). Each case runs a real call and holds every roll
// of the family it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out as the site built it then: the resolver's own word
//     for a roll asked for by name (the skill's or the ability's id,
//     "initiative"), and a template with the names for a tool's;
//   - its parts make its words, in the sixth version of them: how the roll
//     is said, whom it is about, who rolls it, the number its sentence says
//     and how many roll it as one; the skill or the ability a rule reads
//     back, which initiative does not have; what a save resists; and that
//     the party's Stealth at an ambush is the ambush's own;
//   - who it is recorded for is who it was before: a character's roll on
//     their sheet and for the table, or behind the screen a GM chose; a
//     creature's on no sheet and for the GM's eyes; a pact's on no sheet, or
//     on its player's, as a storyteller's secret that joins no turn; a
//     sabotage's under the name of the one who did it; against the number it
//     was rolled against, and on the turn of the call that made it;
//   - a French table's card reads in French, a skill by the name a French
//     sheet shows and an ability by its three letters, and here and there a
//     Spanish one in Spanish, a skill by its English name as a Spanish sheet
//     shows it.
//
// The sites:
//   - request_roll on the server's dice: a skill check, an ability check, a
//     save and a save against what a trait reads, behind the GM's screen,
//     and initiative in a fight (src/lib/dm/invoke-roll.ts);
//   - the same asked of a seat on its own dice, of a wizard holding a
//     foretold number and of a character whose dice wait on what they hold:
//     the card that waits carries the fields, and the roll that lands says
//     the same;
//   - a roll with an expression of its own, whose words are the GM's and
//     stay a sentence;
//   - a player's own check and save from their sheet, and loose dice from
//     the tray, which say nothing (the rolls route);
//   - a fight opening: each creature's initiative, alone and as a group that
//     rolls as one, at the opening and for reinforcements
//     (encounter-spawn.ts), the characters' as a person's fight asks for it
//     and as an AI GM's fight rolls it (encounter-open.ts);
//   - an ambush: the Stealth of each creature lying in wait, the party's
//     own, and the party's on a seat's own dice (encounter-open.ts);
//   - the initiative of a companion who joins a fight under way
//     (companion-tools.ts), of a character who changes side (combat-sides.ts),
//     of creatures summoned as a group (summon-store.ts), of every creature
//     when the order is reset (initiative.ts), and of the characters the
//     fight then rolls for itself (encounter-tools.ts);
//   - a group's check by a skill and by a bare ability (check-tools.ts), a
//     check to sway someone (social-tools.ts), a beat that rolls a skill
//     (relationship-tools.ts) and stabilizing the dying (stabilize.ts), each
//     on the server's dice and on a seat's own;
//   - a creature's legendary option that makes a check, by a skill and by a
//     bare ability (legendary-steps.ts);
//   - a pact: a recruiter's Persuasion or Deception, a member keeping it
//     hidden, a player playing along (pacts.ts), a player's secret action
//     (pact-players.ts), a theft at the night watch, a false trail and the
//     party keeping to the road (pact-fire.ts);
//   - a companion hiding their unease (conscience-voice.ts);
//   - the mechanism: what the resolver says a roll asked for by name is,
//     beside the fields a rule reads back, which make no words for a caller
//     that writes a sentence of its own (src/lib/dm/rolls.ts);
//   - a creature the GM keeps off the board: the lead of a table the AI
//     runs, who reads the GM's dice, is sent its initiative and its Stealth
//     as "someone unseen", and a seen creature whose name holds the hidden
//     one's keeps its own;
//   - the readers of stored rolls: a creature's Stealth, its own check and a
//     pact's secret check now say their skill in a field, and a feature that
//     rolls a character's last failed check or save again, and the fight
//     that reads back the Stealth a GM already asked, still take the row
//     they took.
//
// Every stat block here is written out and set by hand, every creature that
// is summoned is one the bundled rules know, and nothing is read from a
// content pack, so the suite reads the same with and without one.
import assert from "node:assert/strict";
import fs from "node:fs";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { monsterKit } from "./lib/enforce-monsters.mjs";
import { settleQueue } from "./lib/enforce-narrator.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-asked-roll-words");

const { CUSTOM_CLASS_FEATURES } = await import("../src/lib/classes/index.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor, setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { companionConscience, saveConscience } = await import("../src/lib/db/companion-conscience.ts");
const { createDmTurn, listOpenPendingRolls, publicPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { listOpenItemProposals } = await import("../src/lib/db/item-proposals.ts");
const { listNpcs, patchNpcAgency } = await import("../src/lib/db/npcs.ts");
const { insertPact, listPacts, savePact } = await import("../src/lib/db/pacts.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { CONTENT } = await import("../src/lib/dm/conscience-logic.ts");
const { ensureInitiativeProgress } = await import("../src/lib/dm/encounter-tools.ts");
const { rollExtrasFor } = await import("../src/lib/dm/forced-save.ts");
const { rerollFailedCheck } = await import("../src/lib/dm/genre-cc-a-checks.ts");
const { resetInitiative } = await import("../src/lib/dm/initiative.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { replan } = await import("../src/lib/dm/pacts.ts");
const { resolveRollExpression } = await import("../src/lib/dm/rolls.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollDecidesSurprise, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { ACTION_WORDS_VERSION, ASKED_WORDS_VERSION, CAST_WORDS_VERSION, CHECK_WORDS_VERSION, makesWords, rollSentence, SAVE_WORDS_VERSION, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { computeSheetDerived } = await import("../src/lib/srd/index.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

// The six versions of the words, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION, ASKED_WORDS_VERSION], [1, 2, 3, 4, 5, 6]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so nothing a case rolled or spent
// reaches the next: the heroes by the sheets given, and a fight of creatures
// by name, each with the dummy's numbers, on an open floor with nobody
// beside anybody. The first hero holds the floor, the others follow in the
// order given, then the creatures. The creatures come back by their names.
// With no creatures there is no fight: the case opens its own, or needs
// none.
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
      foes[wanted.name] = kit.setEnemy(enemy.id, { ac: 12, maxHp: 400, currentHp: 400, stats: { ...DUMMY } });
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

// A table that lets its players roll their own dice: the first hero's seat
// does, and the others are on the server's.
async function ownDiceTable(heroes) {
  const staged = await table(heroes, [], { gameSettings: { dicePolicy: "real_allowed" } });
  setMemberRealDice(staged.world.campaignId, staged.heroes[0].userId, true);
  return staged;
}

// A call with its dice named, and every roll it stored, oldest first. Every
// face named is one the call rolled, and every die it rolled is one named: a
// die left over, or one thrown for real, means the case misread the site.
// `keep`: the rolls already on record stay there, for a call that reads them
// back. `loose`: the call goes on to throw dice of its own after the ones
// named (a night's rest rolls whether it is disturbed), which are left to
// chance.
async function rolled(world, faces, run, { keep = false, loose = false } = {}) {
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
  if (!loose) {
    assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  }
  return { out, made: listRecentRolls(world.campaignId, 200).filter((roll) => !known.has(roll.id)) };
}

// The one card that waits on a seat, of the kind of wait given.
function waiting(world, parkedFor) {
  const [card, ...others] = listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === parkedFor);
  assert.ok(card && !others.length, `one card waits for "${parkedFor}": ${listOpenPendingRolls(world.campaignId).map((pending) => `${pending.kind} (${pending.parkedFor})`).join(", ") || "none does"}`);
  return card;
}

// A seat answers the card that waits on it, and the call that dealt it runs
// on: every roll on record then, oldest first. `answer` is what the seat
// sends (its own dice, the server's instead, or the dice kept as they lie),
// `faces` the dice the server throws once it has.
async function answers(world, card, answer, faces = [], more = "") {
  const route = await world.route(`campaigns/[campaignId]/pending-rolls/[pendingRollId]${more}`);
  world.clearDice();
  world.diceLog();
  world.dice(...faces);
  world.signIn({ id: card.userId });
  const answered = await call(route, "POST", answer, { campaignId: world.campaignId, pendingRollId: card.id });
  assert.equal(answered.status, 200, JSON.stringify(answered.json).slice(0, 200));
  await settleQueue(world.campaignId);
  const unused = world.clearDice();
  const free = world.diceLog().filter((die) => !die.forced);
  assert.equal(unused, 0, `${unused} of the dice named were not rolled`);
  assert.equal(free.length, 0, `dice the case did not name were rolled: ${free.map((die) => `d${die.sides}`).join(", ")}`);
  return listRecentRolls(world.campaignId, 200);
}
const enters = (world, card, face, faces) => answers(world, card, { dice: [face] }, faces);

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });
// Someone of the story, and a creature that has no id yet: by name alone.
const asNpc = (name) => ({ kind: "npc", name });
const byName = (kind, name) => ({ kind, name });

// ---- what a roll is made with, and its names ----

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

// A skill as a French sheet names it, and an ability's three letters in
// French and in Spanish. Spanish has no skill names: a Spanish sheet shows
// the English one.
const skillFr = (id) => skillOf(id).fr;
const codeFr = (ability) => translate("fr", ability.toUpperCase());
const codeEs = (ability) => translate("es", ability.toUpperCase());
// Written out, so the lists' own lines are held and not only read back.
assert.equal(skillFr("athletics"), "Athlétisme");
assert.equal(skillFr("stealth"), "Discrétion");
assert.equal(skillFr("sleight_of_hand"), "Escamotage");
assert.equal(codeFr("wis"), "SAG");
assert.equal(codeEs("str"), "FUE");

// What a card says a roll's kind is, and the mark of dice rolled at the
// table.
const LABEL = { skill_check: "Skill check", ability_check: "Ability check", saving_throw: "Saving throw", initiative: "Initiative", custom: "Roll" };
const physicalIn = (locale) => `(${translate(locale, "physical", { context: "roll.dice" })})`;

// One roll held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `kind`: a skill check
// where none is given. `skill`, `ability`: what it is rolled with; neither
// for initiative. `check`, `save`: its own words, whole. `resists`,
// `purpose`: what a rule reads back besides. `sheet`: the character it is
// recorded for; with none it is on no sheet. `attacker`: who it names as its
// roller, where its site named one. `visibility`: who may see it, where
// that is not the table for a roll on a sheet and the GM alone for any
// other. `by`: who asked for it, where that is not the GM. `dc`: the number
// it was rolled against. `turn`: the turn of the call that made it, or null
// for a roll that joins none. `physical`: the dice were the player's own.
// `french`, `spanish`: its words on a card.
function holds(roll, { before, kind = "skill_check", skill, ability, check, save, resists, purpose, sheet = null, attacker = null, visibility, by = "dm", dc = null, turn, physical = false, french, spanish }) {
  assert.ok(roll, `no roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, physical ? `${before} (physical)` : before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.equal(roll.parts.worded, ASKED_WORDS_VERSION, `${what}: the version of its words`);
  const used = skill ? bySkill(skill) : ability ? byAbility(ability) : undefined;
  assert.deepEqual(roll.parts.used, used, `${what}: what it is rolled with`);
  assert.deepEqual(roll.parts.check, check, `${what}: the check's own words`);
  assert.deepEqual(roll.parts.save, save, `${what}: the save's own words`);
  assert.equal(roll.parts.resists, resists, `${what}: what it resists`);
  assert.equal(roll.parts.purpose, purpose, `${what}: what a rule later asks of it`);
  // Its parts are these and nothing more.
  assert.deepEqual(
    roll.parts,
    { ...(used ? { used } : {}), ...(check ? { check } : {}), ...(save ? { save } : {}), ...(resists ? { resists } : {}), ...(purpose ? { purpose } : {}), ...(physical ? { physical: true } : {}), worded: ASKED_WORDS_VERSION },
    `${what}: its parts, whole`,
  );
  // What a rule reads back of it is what its fields say.
  assert.equal(rollSkill(roll), skill ?? null, `${what}: the skill a rule reads back`);
  assert.equal(rollAbility(roll), ability ?? null, `${what}: the ability a rule reads back`);
  assert.equal(rollResists(roll), resists, `${what}: what a rule reads it resists`);
  assert.equal(rollDecidesSurprise(roll), purpose === "surprise", `${what}: whether it is an ambush's own`);
  assert.deepEqual(roll.attacker, attacker, `${what}: who it names as its roller`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, by, `${what}: who asked for it`);
  assert.equal(roll.visibility, visibility ?? (sheet ? "public" : "dm"), `${what}: who may see it`);
  assert.equal(roll.dc, dc, `${what}: the number it was rolled against`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, turn ? [turn] : [], `${what}: the turn it is on`);
  }
  // A card names its roller in front: who the roll names, else the sheet.
  const front = attacker?.name ?? sheet?.name;
  const card = (locale, words) => `${front ? `${front} · ` : ""}${translate(locale, LABEL[kind])} (${words}${physical ? ` ${physicalIn(locale)}` : ""})`;
  assert.equal(rollCardLabel(fr, roll, sheet?.name), card("fr", behindFront(translate, "fr", french, roll, sheet)), `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet?.name), card("es", behindFront(translate, "es", spanish, roll, sheet)), `${what}: a Spanish table's card`);
  }
}

// A creature or a character as a seat is sent it on a waiting card: by its
// name, with no id. Who rolls keeps theirs where they are the character the
// card is dealt to (`whose`): the card says whose it is, and names them once.
const sent = (target) => (target ? { kind: target.kind, name: target.name } : undefined);
const sentWords = (words, whose) => (words ? { ...words, ...(words.who ? { who: words.who.kind === "sheet" && words.who.id === whose ? words.who : sent(words.who) } : {}), ...(words.of ? { of: sent(words.of) } : {}) } : undefined);

// One waiting card held to its sentence and its parts: what the server
// keeps of it, and what its seat is sent, the fields that make its words and
// no others. `wait`: what it waits on. `reason`: what the card says under
// its title, where that is not its words again.
function holdsCard(card, { before, kind = "skill_check", skill, ability, check, save, resists, purpose, sheet, dc = null, wait, reason, french }) {
  const what = `the card "${card.detail}"`;
  assert.equal(card.kind, kind, `${what}: its kind`);
  assert.equal(card.parkedFor, wait, `${what}: what it waits on`);
  assert.equal(card.characterId, sheet.id, `${what}: whose it is`);
  assert.equal(card.detail, before, `${what}: its sentence is not the one the site wrote before`);
  assert.equal(card.reason, reason ?? before, `${what}: what it says under its title`);
  assert.equal(card.dc, dc, `${what}: the number to reach`);
  const used = skill ? bySkill(skill) : ability ? byAbility(ability) : undefined;
  assert.deepEqual(
    card.parts,
    { ...(used ? { used } : {}), ...(check ? { check } : {}), ...(save ? { save } : {}), ...(resists ? { resists } : {}), ...(purpose ? { purpose } : {}), worded: ASKED_WORDS_VERSION },
    `${what}: it does not say the roll in fields`,
  );
  // What a save resists and what a rule asks of a roll stay on the server.
  const shown = publicPendingRoll(card).parts;
  assert.deepEqual(shown, { ...(used ? { used } : {}), ...(check ? { check: sentWords(check, sheet.id) } : {}), ...(save ? { save: sentWords(save, sheet.id) } : {}), worded: ASKED_WORDS_VERSION }, `${what}: what its seat is sent`);
  assert.equal(rollCardLabel(fr, { kind: card.kind, detail: card.detail, attacker: null, characterId: card.characterId, parts: shown }, sheet.name), `${sheet.name} · ${translate("fr", LABEL[kind])} (${behindFront(translate, "fr", french, { attacker: null, parts: shown }, sheet)})`, `${what}: a French seat's card`);
}

// ---- request_roll ----

const asked = { say: "asked" };
const initiative = { say: "initiative" };

await test("request_roll on the server's dice: a skill check, an ability check and a save are said by the resolver's own word, the skill's or the ability's id, which a French table reads as the skill's name or the ability's letters; a save keeps what it resists, and a roll behind the screen stays there", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  const ask = (args) => world.invoke("request_roll", { characterId: aria.id, reason: "the GM asks", ...args });

  // A skill check: the character's d20.
  const climbs = await rolled(world, [10], () => ask({ kind: "skill_check", skill: "athletics", dc: 12 }));
  assert.deepEqual(kinds(climbs.made), ["skill_check"]);
  holds(climbs.made[0], { before: "athletics", skill: "athletics", check: asked, sheet: aria, dc: 12, turn: climbs.out.turnId, french: skillFr("athletics"), spanish: "Athletics" });
  assert.equal(climbs.made[0].total, 13);
  assert.equal(rollCardLabel(fr, climbs.made[0], aria.name), "Aria · Test de compétence (Athlétisme)");

  // A skill asked for by its name of several words is said by its id.
  const palms = await rolled(world, [10], () => ask({ kind: "skill_check", skill: "Sleight of Hand" }));
  assert.deepEqual(kinds(palms.made), ["skill_check"]);
  holds(palms.made[0], { before: "sleight_of_hand", skill: "sleight_of_hand", check: asked, sheet: aria, turn: palms.out.turnId, french: skillFr("sleight_of_hand"), spanish: "Sleight of Hand" });

  // A bare ability check.
  const balances = await rolled(world, [10], () => ask({ kind: "ability_check", ability: "dex" }));
  assert.deepEqual(kinds(balances.made), ["ability_check"]);
  holds(balances.made[0], { before: "dex", kind: "ability_check", ability: "dex", check: asked, sheet: aria, turn: balances.out.turnId, french: codeFr("dex"), spanish: codeEs("dex") });
  assert.equal(rollCardLabel(es, balances.made[0], aria.name), "Aria · Prueba de característica (DES)");

  // A save, and one against what a trait reads: the row keeps it.
  const dodges = await rolled(world, [10], () => ask({ kind: "saving_throw", ability: "dex", dc: 13 }));
  assert.deepEqual(kinds(dodges.made), ["saving_throw"]);
  holds(dodges.made[0], { before: "dex", kind: "saving_throw", ability: "dex", save: asked, sheet: aria, dc: 13, turn: dodges.out.turnId, french: codeFr("dex"), spanish: codeEs("dex") });
  const steels = await rolled(world, [10], () => ask({ kind: "saving_throw", ability: "wis", dc: 13, against: "frightened" }));
  assert.deepEqual(kinds(steels.made), ["saving_throw"]);
  holds(steels.made[0], { before: "wis", kind: "saving_throw", ability: "wis", save: asked, resists: "frightened", sheet: aria, dc: 13, turn: steels.out.turnId, french: codeFr("wis") });
  assert.equal(rollCardLabel(fr, steels.made[0], aria.name), "Aria · Jet de sauvegarde (SAG)");

  // Behind the GM's screen: on the character's sheet, and the GM's to see.
  const listens = await rolled(world, [10], () => ask({ kind: "skill_check", skill: "perception", visibility: "dm" }));
  assert.deepEqual(kinds(listens.made), ["skill_check"]);
  holds(listens.made[0], { before: "perception", skill: "perception", check: asked, sheet: aria, visibility: "dm", turn: listens.out.turnId, french: skillFr("perception") });
});

await test("request_roll with an expression of its own: the words a GM typed for it stay a sentence, 60 characters of them, shown as written in every language, and its parts make no words; so does its card on a seat's own dice", async () => {
  const { world, heroes: [aria, borin] } = await ownDiceTable([fighter("Aria"), fighter("Borin")]);
  const args = { reason: "which of the six doors the draught comes from, counted from the left wall" };
  assert.ok(args.reason.length > 60);
  const typed = args.reason?.slice(0, 60) ?? "";

  // On the server's dice, for a character and for nobody.
  const counts = await rolled(world, [4], () => world.invoke("request_roll", { characterId: borin.id, kind: "custom", expression: "1d6", ...args }));
  assert.deepEqual(kinds(counts.made), ["custom"]);
  const [roll] = counts.made;
  assert.equal(roll.detail, typed);
  assert.deepEqual(roll.parts, {}, "a roll with words of the GM's own says nothing in fields");
  assert.equal(makesWords(roll.parts), false);
  assert.deepEqual([roll.characterId, roll.visibility, roll.requestedBy, roll.attacker, roll.dc], [borin.id, "public", "dm", null, null]);
  assert.deepEqual(rollHomes(roll.id).turns, [counts.out.turnId]);
  assert.equal(rollCardLabel(fr, roll, borin.name), `Borin · ${translate("fr", "Roll")} (${typed})`);
  const weather = await rolled(world, [4], () => world.invoke("request_roll", { kind: "custom", expression: "1d6", reason: "the weather" }));
  assert.deepEqual(weather.made.map((made) => [made.kind, made.detail, made.characterId, made.parts]), [["custom", "the weather", null, {}]]);
  assert.equal(rollCardLabel(es, weather.made[0], undefined), `${translate("es", "Roll")} (the weather)`);

  // On a seat's own dice: the card says the same words, and no fields.
  const dealt = await rolled(world, [], () => world.invoke("request_roll", { characterId: aria.id, kind: "custom", expression: "1d6", ...args }));
  assert.equal(dealt.out.result.parked, true);
  const card = waiting(world, "real_dice");
  assert.equal(card.detail, typed);
  assert.equal(makesWords(card.parts), false, "the card of a roll with words of the GM's own makes its words from fields");
  const [landed] = await enters(world, card, 3);
  assert.equal(landed.detail, `${typed} (physical)`);
  assert.deepEqual(landed.parts, { physical: true });
});

await test("request_roll of a seat on its own dice: the card that waits says the roll in fields, so it reads in the player's language, and the roll that lands from it is the same roll, entered at the table; a save's card keeps what it resists on the server", async () => {
  const { world, heroes: [aria] } = await ownDiceTable([fighter("Aria")]);
  const ask = (args) => world.invoke("request_roll", { characterId: aria.id, ...args });

  // A skill check: the server throws nothing, and the character's card waits.
  const climbs = await rolled(world, [], () => ask({ kind: "skill_check", skill: "athletics", dc: 12, reason: "over the wall" }));
  assert.equal(climbs.out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(climbs.out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(climbs.made), []);
  let card = waiting(world, "real_dice");
  holdsCard(card, { before: "athletics", skill: "athletics", check: asked, sheet: aria, dc: 12, wait: "real_dice", reason: "over the wall", french: skillFr("athletics") });
  // The player enters their d20.
  let landed = await enters(world, card, 12);
  assert.deepEqual(kinds(landed), ["skill_check"]);
  holds(landed[0], { before: "athletics", skill: "athletics", check: asked, sheet: aria, by: "player", dc: 12, turn: card.turnId, physical: true, french: skillFr("athletics"), spanish: "Athletics" });
  assert.equal(landed[0].detail, "athletics (physical)");
  assert.equal(landed[0].total, 15);
  assert.equal(rollCardLabel(fr, landed[0], aria.name), "Aria · Test de compétence (Athlétisme (dés physiques))");

  // A save against what a trait reads.
  const steels = await rolled(world, [], () => ask({ kind: "saving_throw", ability: "wis", dc: 13, against: "frightened", reason: "a howl" }));
  assert.equal(steels.out.result.parked, true);
  card = waiting(world, "real_dice");
  holdsCard(card, { before: "wis", kind: "saving_throw", ability: "wis", save: asked, resists: "frightened", sheet: aria, dc: 13, wait: "real_dice", reason: "a howl", french: codeFr("wis") });
  landed = await enters(world, card, 12);
  assert.deepEqual(kinds(landed), ["saving_throw"]);
  holds(landed[0], { before: "wis", kind: "saving_throw", ability: "wis", save: asked, resists: "frightened", sheet: aria, by: "player", dc: 13, turn: card.turnId, physical: true, french: codeFr("wis") });
});

await test("a wizard holding a foretold number is dealt the check a GM asks before it is thrown: the card says the check in fields, and the roll the server then throws for it is the same check", async () => {
  const { world, heroes: [tova] } = await table([{ name: "Tova", class: "wizard", subclass: "School of Divination", level: 5, maxHp: 300, abilities: { int: 16 }, proficiencies: TRAINED }]);
  // The numbers a long rest rolled, kept on the sheet.
  world.patch(tova.id, { features: [{ name: "Portent", source: "subclass" }], resources: { sub_portent: { max: 2, used: 0 } }, foretold: [17, 3] });
  const reads = await rolled(world, [], () => world.invoke("request_roll", { characterId: tova.id, kind: "ability_check", ability: "int", dc: 15, reason: "the runes" }));
  assert.equal(reads.out.result.parked, true, `the call did not wait on the wizard: ${JSON.stringify(reads.out.result).slice(0, 200)}`);
  const card = waiting(world, "foretold");
  holdsCard(card, { before: "int", kind: "ability_check", ability: "int", check: asked, sheet: tova, dc: 15, wait: "foretold", reason: "the runes", french: codeFr("int") });
  // The wizard keeps their numbers: the server throws the d20.
  const landed = await answers(world, card, { fallback: "digital" }, [9]);
  assert.deepEqual(kinds(landed), ["ability_check"]);
  holds(landed[0], { before: "int", kind: "ability_check", ability: "int", check: asked, sheet: tova, by: "player", dc: 15, turn: card.turnId, french: codeFr("int"), spanish: codeEs("int") });
  assert.equal(landed[0].total, 12);
});

await test("a check and a save the server threw that wait on what their player holds: the card says the roll in fields with the dice already down, and the roll kept as it lies is the same roll", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { feats: ["Lucky"], resources: { luck_points: { max: 3, used: 0 } } })]);
  const ask = (args) => world.invoke("request_roll", { characterId: aria.id, ...args });
  const keeps = (card) => answers(world, card, { keep: true }, [], "/after-roll");

  // A 2 falls short of the DC, and a luck point could still turn it.
  const climbs = await rolled(world, [2], () => ask({ kind: "skill_check", skill: "athletics", dc: 15, reason: "over the wall" }));
  assert.equal(climbs.out.result.parked, true, `the roll did not wait on its player: ${JSON.stringify(climbs.out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(climbs.made), []);
  let card = waiting(world, "after_roll");
  assert.equal(card.thrown?.outcome.total, 5, "the card's dice are not down");
  holdsCard(card, { before: "athletics", skill: "athletics", check: asked, sheet: aria, dc: 15, wait: "after_roll", reason: "over the wall", french: skillFr("athletics") });
  let landed = await keeps(card);
  assert.deepEqual(kinds(landed), ["skill_check"]);
  holds(landed[0], { before: "athletics", skill: "athletics", check: asked, sheet: aria, by: "player", dc: 15, turn: card.turnId, french: skillFr("athletics") });
  assert.equal(landed[0].total, 5);

  const steels = await rolled(world, [2], () => ask({ kind: "saving_throw", ability: "wis", dc: 15, against: "frightened", reason: "a howl" }));
  assert.equal(steels.out.result.parked, true);
  card = waiting(world, "after_roll");
  holdsCard(card, { before: "wis", kind: "saving_throw", ability: "wis", save: asked, resists: "frightened", sheet: aria, dc: 15, wait: "after_roll", reason: "a howl", french: codeFr("wis") });
  landed = await keeps(card);
  assert.deepEqual(kinds(landed), ["saving_throw"]);
  holds(landed[0], { before: "wis", kind: "saving_throw", ability: "wis", save: asked, resists: "frightened", sheet: aria, by: "player", dc: 15, turn: card.turnId, french: codeFr("wis") });
});

// ---- a player's own rolls ----

await test("a player's own check and save from their sheet are the rolls a GM would ask for, said in the same fields and on no turn; behind their own screen they are theirs alone; and loose dice from the tray say nothing", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  const route = await world.route("campaigns/[campaignId]/rolls");
  world.signIn({ id: aria.userId });
  const rolls = (body) => call(route, "POST", body, { campaignId: world.campaignId });
  const mine = { sheet: aria, by: "player", turn: null };

  const climbs = await rolled(world, [10], () => rolls({ kind: "skill_check", skill: "athletics" }));
  assert.equal(climbs.out.status, 201, JSON.stringify(climbs.out.json).slice(0, 200));
  assert.deepEqual(kinds(climbs.made), ["skill_check"]);
  holds(climbs.made[0], { ...mine, before: "athletics", skill: "athletics", check: asked, french: skillFr("athletics"), spanish: "Athletics" });

  const dodges = await rolled(world, [10], () => rolls({ kind: "saving_throw", ability: "dex" }));
  assert.equal(dodges.out.status, 201);
  assert.deepEqual(kinds(dodges.made), ["saving_throw"]);
  holds(dodges.made[0], { ...mine, before: "dex", kind: "saving_throw", ability: "dex", save: asked, french: codeFr("dex"), spanish: codeEs("dex") });

  const heaves = await rolled(world, [10], () => rolls({ kind: "ability_check", ability: "str", secret: true }));
  assert.equal(heaves.out.status, 201);
  assert.deepEqual(kinds(heaves.made), ["ability_check"]);
  holds(heaves.made[0], { ...mine, before: "str", kind: "ability_check", ability: "str", check: asked, visibility: "self", french: codeFr("str") });

  // Two loose d6: no words, and no fields.
  const tray = await rolled(world, [3, 4], () => rolls({ expression: "2d6" }));
  assert.equal(tray.out.status, 201);
  assert.deepEqual(tray.made.map((roll) => [roll.kind, roll.detail, roll.parts, roll.characterId, roll.requestedBy, roll.visibility, roll.total]), [["custom", "", {}, aria.id, "player", "public", 7]]);
  assert.deepEqual(rollHomes(tray.made[0].id).turns, []);
  assert.equal(rollCardLabel(fr, tray.made[0], aria.name), `Aria · ${translate("fr", "Roll")}`);
});

// ---- a fight opens ----

// A creature's initiative, which names it in front: by its name alone where
// it has no id yet, with how many roll as one where a group does.
const foeInitiative = (who, count) => ({ kind: "initiative", check: { ...initiative, who, ...(count ? { count } : {}) } });
// A character's own, which names nobody: its card names its roller.
const ownInitiative = (sheet) => ({ before: "initiative", kind: "initiative", check: initiative, sheet, french: "initiative", spanish: "iniciativa" });

await test("a fight a person opens: a creature alone rolls initiative under the name it fights by, and a group of one kind rolls once under its kind's name with how many they are, at the opening and for reinforcements, all on the GM's dice; each character's own, which the console then asks for, names nobody", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria"), fighter("Borin")]);
  // One d20 for the boss, one for the three goblins, then each character's.
  const opened = await rolled(world, [5, 6, 15, 12], () => world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin Boss" }, { monster: "goblin", count: 3 }] }));
  assert.deepEqual(kinds(opened.made), ["initiative", "initiative", "initiative", "initiative"]);
  // The names the creatures fight under, and the kind the three are.
  let names = world.enemies().map((enemy) => enemy.displayName);
  assert.deepEqual(names, ["Goblin Boss", "Goblin 1", "Goblin 2", "Goblin 3"]);
  const entry = { name: "Goblin" };
  let index = 0;
  let size = 3;
  holds(opened.made[0], { ...foeInitiative(byName("enemy", "Goblin Boss")), before: `${names[index]}: initiative`, turn: opened.out.turnId, french: "Goblin Boss : initiative", spanish: "Goblin Boss: iniciativa" });
  holds(opened.made[1], { ...foeInitiative(byName("enemy", "Goblin"), 3), before: `${entry.name} (${size}): initiative`, turn: opened.out.turnId, french: "Goblin (3) : initiative", spanish: "Goblin (3): iniciativa" });
  assert.equal(opened.made[1].detail, "Goblin (3): initiative");
  assert.equal(rollCardLabel(fr, opened.made[1], undefined), "Initiative (Goblin (3) : initiative)");
  // The characters', asked by the console as the call ends.
  holds(opened.made[2], { ...ownInitiative(aria), turn: opened.out.turnId });
  holds(opened.made[3], { ...ownInitiative(borin), turn: opened.out.turnId });
  assert.equal(rollCardLabel(fr, opened.made[2], aria.name), "Aria · Initiative (initiative)");
  assert.equal(world.encounter().orderReady, true);

  // Reinforcements: one alone, and two more goblins that roll as one.
  const more = await rolled(world, [7, 8], () => world.invoke("add_enemies", { enemies: [{ monster: "goblin", name: "Wolf" }, { monster: "goblin", count: 2 }] }));
  assert.deepEqual(kinds(more.made), ["initiative", "initiative"]);
  names = world.enemies().map((enemy) => enemy.displayName).slice(4);
  assert.deepEqual(names, ["Wolf", "Goblin 4", "Goblin 5"]);
  index = 0;
  size = 2;
  holds(more.made[0], { ...foeInitiative(byName("enemy", "Wolf")), before: `${names[index]}: initiative`, turn: more.out.turnId, french: "Wolf : initiative" });
  holds(more.made[1], { ...foeInitiative(byName("enemy", "Goblin"), 2), before: `${entry.name} (${size}): initiative`, turn: more.out.turnId, french: "Goblin (2) : initiative" });
});

// One turn of an AI GM, call by call, as the model makes them.
function aiTurn(world) {
  const turn = createDmTurn(world.campaignId, [], "ai");
  return { turn, ai: (name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: turn.id }, { name, args }) };
}

await test("a fight an AI GM opens rolls each character's initiative itself, in the same call: each is on the character's sheet, for the table, and names nobody", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria"), fighter("Borin")]);
  const { turn, ai } = aiTurn(world);
  // The goblin's d20, then each character's.
  const opened = await rolled(world, [1, 15, 12], () => ai("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }] }));
  assert.deepEqual(kinds(opened.made), ["initiative", "initiative", "initiative"]);
  holds(opened.made[0], { ...foeInitiative(byName("enemy", "Goblin")), before: "Goblin: initiative", turn: turn.id, french: "Goblin : initiative" });
  holds(opened.made[1], { ...ownInitiative(aria), turn: turn.id });
  holds(opened.made[2], { ...ownInitiative(borin), turn: turn.id });
  assert.deepEqual(opened.made.slice(1).map((roll) => roll.total), [15, 12]);
  assert.deepEqual(world.encounter().order.map((entry) => entry.name), ["Aria", "Borin", "Goblin"]);
});

await test("a fight a person opens for a seat on its own dice deals that seat its initiative: the card says initiative in fields, and the roll that lands is the same, entered at the table", async () => {
  const { world, heroes: [aria] } = await ownDiceTable([fighter("Aria")]);
  // The goblin's d20; the character's own card waits.
  const opened = await rolled(world, [1], () => world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }] }));
  assert.deepEqual(kinds(opened.made), ["initiative"]);
  const card = waiting(world, "real_dice");
  holdsCard(card, { before: "initiative", kind: "initiative", check: initiative, sheet: aria, wait: "real_dice", french: "initiative" });
  const landed = (await enters(world, card, 14)).filter((roll) => roll.characterId === aria.id);
  assert.deepEqual(kinds(landed), ["initiative"]);
  holds(landed[0], { ...ownInitiative(aria), by: "player", turn: card.turnId, physical: true });
  assert.equal(landed[0].detail, "initiative (physical)");
  assert.equal(rollCardLabel(es, landed[0], aria.name), "Aria · Iniciativa (iniciativa (físicos))");
});

// ---- an ambush ----

// The Stealth a fight's opening rolls for the side lying in wait.
const liesInWait = { say: "lie_in_wait" };
const AMBUSH_DETAIL = "stealth, lying in wait";

await test("creatures lying in wait: each one's Stealth names it in front, by its id, says Stealth in a field and is the GM's to see, on the turn of the call that opened the fight", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria"), fighter("Borin")]);
  // Each creature's initiative, each one's Stealth, then each character's
  // initiative.
  const opened = await rolled(world, [5, 3, 10, 11, 15, 12], () => world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }, { monster: "goblin", name: "Wolf" }], ambush: "enemies" }));
  assert.deepEqual(kinds(opened.made), ["initiative", "initiative", "skill_check", "skill_check", "initiative", "initiative"]);
  const [goblin, wolf] = world.enemies();
  for (const [roll, enemy] of [[opened.made[2], goblin], [opened.made[3], wolf]]) {
    holds(roll, {
      before: `${enemy.displayName}: stealth, lying in wait`,
      skill: "stealth",
      check: { ...liesInWait, who: asEnemy(enemy) },
      turn: opened.out.turnId,
      french: `${enemy.displayName} : ${skillFr("stealth")}, en embuscade`,
      spanish: `${enemy.displayName}: Stealth, al acecho`,
    });
  }
  assert.equal(opened.made[2].detail, "Goblin: stealth, lying in wait");
  assert.equal(rollCardLabel(fr, opened.made[2], undefined), "Test de compétence (Goblin : Discrétion, en embuscade)");
  assert.match(opened.out.result.ambush, /^The enemies' Stealth: \d+, \d+\./);
  assert.deepEqual([aria, borin].map((sheet) => opened.made.find((roll) => roll.characterId === sheet.id)?.detail), ["initiative", "initiative"]);
});

await test("the party lying in wait: each character's Stealth is on their sheet and names nobody, says Stealth in a field and is filed as the ambush's own; on a seat's own dice its card says the same, with what it is filed as kept on the server, and the roll that lands is the same", async () => {
  const { world, heroes: [aria, borin] } = await ownDiceTable([fighter("Aria"), fighter("Borin")]);
  const ambush = (sheet) => ({ before: AMBUSH_DETAIL, skill: "stealth", check: liesInWait, purpose: "surprise", sheet, french: `${skillFr("stealth")}, en embuscade`, spanish: "Stealth, al acecho" });
  const waylay = () => world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }], ambush: "party" });

  // The goblin's initiative is thrown, and the call waits on the seat's own
  // Stealth: nothing is stored, the goblin's roll included.
  const dealt = await rolled(world, [1], waylay);
  assert.equal(dealt.out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(dealt.out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(dealt.made), []);
  const card = waiting(world, "real_dice");
  // The card's number is the Stealth that stays hidden from the goblin.
  holdsCard(card, { ...ambush(aria), dc: card.dc, wait: "real_dice" });
  assert.equal(typeof card.dc, "number");
  // The player enters their d20, and the call runs on: the other
  // character's Stealth, on the server's dice.
  const hides = (await enters(world, card, 12, [9])).filter((roll) => roll.kind === "skill_check");
  assert.deepEqual(hides.map((roll) => roll.characterId), [aria.id, borin.id]);
  holds(hides[0], { ...ambush(aria), turn: card.turnId, physical: true });
  assert.equal(hides[0].detail, "stealth, lying in wait (physical)");
  holds(hides[1], { ...ambush(borin), turn: card.turnId });
  assert.equal(rollCardLabel(fr, hides[1], borin.name), "Borin · Test de compétence (Discrétion, en embuscade)");
  assert.deepEqual(world.encounter().surprisedIds, world.enemies().map((enemy) => enemy.id), "a Stealth of 12 and of 9 did not surprise a goblin whose passive Perception is 9");
});

// ---- joining a fight under way ----

await test("a companion who joins a fight under way rolls initiative on their own sheet, for the table, and the roll names nobody", async () => {
  const { world } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  // The newcomer's d20.
  const joined = await rolled(world, [9], () => world.invoke("add_companion", { name: "Mira", class: "rogue", gender: "Female", personality: "Quiet.", kind: "party" }));
  assert.deepEqual(kinds(joined.made), ["initiative"]);
  const mira = world.sheets().find((sheet) => sheet.name === "Mira");
  holds(joined.made[0], { ...ownInitiative(mira), turn: joined.out.turnId });
  assert.ok(world.encounter().order.some((entry) => entry.characterId === mira.id), "the companion has no place in the order");
});

await test("a character who changes side in a fight whose order is set, and has no place in it yet, is rolled in on the GM's dice: the roll names the character in front and is on no sheet", async () => {
  const { world } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  // One who reached the table after the fight began.
  const fresh = world.addHero(fighter("Corin"));
  const turned = await rolled(world, [9], () => moveToSide(world.campaign(), fresh.id, "foe", { quiet: true }));
  assert.deepEqual(kinds(turned.made), ["initiative"]);
  holds(turned.made[0], { ...foeInitiative(asSheet(fresh)), before: `${fresh.name}: initiative`, turn: null, french: "Corin : initiative", spanish: "Corin: iniciativa" });
  assert.ok(world.encounter().order.some((entry) => entry.characterId === fresh.id), "the character has no place in the order");
});

await test("creatures summoned as a group into a fight whose order is set roll one initiative under their kind's name, on the first one's sheet and for the table", async () => {
  const druid = { name: "Dara", class: "druid", level: 5, maxHp: 300, abilities: { wis: 18 }, proficiencies: TRAINED, spellcasting: { ability: "wis", slots: slotsOf(FULL_CASTER_SLOTS[4]), known: [], prepared: ["Conjure Animals"], cantrips: [] } };
  const { world, kit, heroes: [dara], foes: { Goblin: goblin } } = await table([druid], [{ name: "Goblin" }]);
  kit.place(dara.id, 5, 5);
  kit.place(goblin.id, 15, 5);
  // The pack's one d20.
  const cast = await rolled(world, [9], () => world.invoke("cast_buff", { characterId: dara.id, spell: "Conjure Animals", level: 3, variant: "wolf" }));
  assert.deepEqual(kinds(cast.made), ["initiative"]);
  const form = { name: "Wolf" };
  const created = world.sheets().filter((sheet) => sheet.summon);
  assert.equal(created.length, 8);
  holds(cast.made[0], { ...foeInitiative(byName("sheet", "Wolf"), 8), before: `${form.name} (8): initiative`, sheet: created[0], turn: cast.out.turnId, french: "Wolf (8) : initiative", spanish: "Wolf (8): iniciativa" });
  // Filed under the first of them, whose card names the pack after it.
  assert.equal(created[0].name, "Wolf 1");
  assert.equal(rollCardLabel(fr, cast.made[0], created[0].name), "Wolf 1 · Initiative (Wolf (8) : initiative)");
});

await test("a creature summoned alone into a fight whose order is set rolls initiative under its own name, by its id, on its own sheet: its card names it once", async () => {
  const druid = { name: "Dara", class: "druid", level: 5, maxHp: 300, abilities: { wis: 18 }, proficiencies: TRAINED, spellcasting: { ability: "wis", slots: slotsOf(FULL_CASTER_SLOTS[4]), known: [], prepared: ["Conjure Animals"], cantrips: [] } };
  const { world, kit, heroes: [dara], foes: { Goblin: goblin } } = await table([druid], [{ name: "Goblin" }]);
  kit.place(dara.id, 5, 5);
  kit.place(goblin.id, 15, 5);
  // The one beast's d20.
  const cast = await rolled(world, [9], () => world.invoke("cast_buff", { characterId: dara.id, spell: "Conjure Animals", level: 3, variant: "polar bear" }));
  assert.deepEqual(kinds(cast.made), ["initiative"]);
  const created = world.sheets().filter((sheet) => sheet.summon);
  assert.equal(created.length, 1);
  const [beast] = created;
  assert.equal(beast.name, "Polar Bear");
  holds(cast.made[0], { ...foeInitiative(asSheet(beast)), before: `${beast.name}: initiative`, sheet: beast, turn: cast.out.turnId, french: `${beast.name} : initiative`, spanish: `${beast.name}: iniciativa` });
  const en = Object.assign((key, vars) => translate("en", key, vars), { locale: "en" });
  assert.equal(rollCardLabel(en, cast.made[0], beast.name), "Polar Bear · Initiative (initiative)");
  assert.equal(rollCardLabel(fr, cast.made[0], beast.name), "Polar Bear · Initiative (initiative)");
});

await test("the order reset: every creature rolls again on the GM's dice under its own name, by its id; a character's initiative a GM then asks for by name is the resolver's own word, and the ones the fight rolls for itself are the same, on no turn", async () => {
  const { world, heroes: [aria, borin], foes: { Goblin: enemy } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Goblin" }]);
  // The creature's d20.
  const reset = await rolled(world, [8], () => resetInitiative(world.campaign()));
  assert.deepEqual(kinds(reset.made), ["initiative"]);
  holds(reset.made[0], { ...foeInitiative(asEnemy(enemy)), before: `${enemy.displayName}: initiative`, turn: null, french: "Goblin : initiative", spanish: "Goblin: iniciativa" });
  assert.equal(world.encounter().orderReady, false);

  // The GM asks one character: their d20.
  const again = await rolled(world, [15], () => world.invoke("request_roll", { characterId: aria.id, kind: "initiative", reason: "again" }));
  assert.deepEqual(kinds(again.made), ["initiative"]);
  holds(again.made[0], { ...ownInitiative(aria), turn: again.out.turnId });

  // The fight rolls for whoever is left out, so it cannot wedge: the other's d20.
  const rest = await rolled(world, [12], () => ensureInitiativeProgress(world.campaign()));
  assert.deepEqual(kinds(rest.made), ["initiative"]);
  holds(rest.made[0], { ...ownInitiative(borin), turn: null });
  assert.equal(world.encounter().orderReady, true);
  assert.deepEqual(world.encounter().order.map((entry) => entry.name), ["Aria", "Borin", "Goblin"]);
});

// ---- the checks a tool rolls ----

await test("a group's check: each character's roll names them in front and says the skill, or the bare ability, by its id; on a seat's own dice the card says the same in fields, and the roll that lands is the same", async () => {
  const { world, heroes: [aria, borin, corin] } = await ownDiceTable([fighter("Aria"), fighter("Borin"), fighter("Corin")]);
  const group = (sheet) => ({ say: "group", who: asSheet(sheet) });

  // By a skill, on the server's dice: a d20 each.
  let args = { skill: "stealth", dc: 10, characterIds: [borin.id, corin.id], reason: "creeping by" };
  const creeps = await rolled(world, [10, 11], () => world.invoke("group_check", args));
  assert.deepEqual(kinds(creeps.made), ["skill_check", "skill_check"]);
  for (const [roll, sheet] of [[creeps.made[0], borin], [creeps.made[1], corin]]) {
    holds(roll, {
      before: `${sheet.name}: group ${args.skill ?? args.ability} check`,
      skill: "stealth",
      check: group(sheet),
      sheet,
      dc: 10,
      turn: creeps.out.turnId,
      french: `${sheet.name} : test de groupe de ${skillFr("stealth")}`,
      spanish: `${sheet.name}: prueba de grupo de Stealth`,
    });
  }
  assert.equal(creeps.made[0].detail, "Borin: group stealth check");
  assert.equal(rollCardLabel(fr, creeps.made[0], borin.name), "Borin · Test de compétence (test de groupe de Discrétion)");

  // By a bare ability.
  args = { ability: "str", dc: 10, characterIds: [borin.id, corin.id], reason: "the gate" };
  const heaves = await rolled(world, [10, 11], () => world.invoke("group_check", args));
  assert.deepEqual(kinds(heaves.made), ["ability_check", "ability_check"]);
  holds(heaves.made[0], {
    before: `${borin.name}: group ${args.skill ?? args.ability} check`,
    kind: "ability_check",
    ability: "str",
    check: group(borin),
    sheet: borin,
    dc: 10,
    turn: heaves.out.turnId,
    french: `Borin : test de groupe de ${codeFr("str")}`,
    spanish: `Borin: prueba de grupo de ${codeEs("str")}`,
  });
  assert.equal(heaves.made[0].detail, "Borin: group str check");

  // A skill handed in another spelling than its id is said by its id: the
  // sentence written by hand repeated the spelling ("group Sleight of Hand
  // check").
  const palms = await rolled(world, [10], () => world.invoke("group_check", { skill: "Sleight of Hand", dc: 10, characterIds: [borin.id] }));
  assert.deepEqual(palms.made.map((roll) => roll.detail), ["Borin: group sleight_of_hand check"]);

  // With a seat on its own dice among them: that seat's card waits, and
  // nothing is stored.
  args = { skill: "stealth", dc: 10, characterIds: [aria.id, borin.id], reason: "creeping by" };
  const dealt = await rolled(world, [], () => world.invoke("group_check", args));
  assert.equal(dealt.out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(dealt.out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(dealt.made), []);
  const card = waiting(world, "real_dice");
  const before = `${aria.name}: group ${args.skill ?? args.ability} check`;
  holdsCard(card, { before, skill: "stealth", check: group(aria), sheet: aria, dc: 10, wait: "real_dice", reason: "creeping by", french: `Aria : test de groupe de ${skillFr("stealth")}` });
  // The player enters their d20, and the call runs on: the other's d20.
  const landed = await enters(world, card, 12, [11]);
  assert.deepEqual(kinds(landed), ["skill_check", "skill_check"]);
  holds(landed[0], { before, skill: "stealth", check: group(aria), sheet: aria, dc: 10, turn: card.turnId, physical: true, french: `Aria : test de groupe de ${skillFr("stealth")}` });
  assert.equal(landed[0].detail, "Aria: group stealth check (physical)");
  holds(landed[1], { before: "Borin: group stealth check", skill: "stealth", check: group(borin), sheet: borin, dc: 10, turn: card.turnId, french: `Borin : test de groupe de ${skillFr("stealth")}` });
});

await test("a check to sway someone of the story: it names the character in front and the one they sway after, who has a name and no id, and says the skill of the approach by its id; on a seat's own dice the card says the same in fields", async () => {
  const { world, heroes: [aria, borin] } = await ownDiceTable([fighter("Aria"), fighter("Borin")]);
  const npc = { name: "Mira" };
  assert.equal((await world.invoke("set_npc", { name: npc.name, attitude: "indifferent" })).ok, true);
  const sways = (sheet) => ({ say: "sway", of: asNpc("Mira"), who: asSheet(sheet) });

  // Each approach, on the server's dice: the character's d20.
  for (const [approach, skill] of [["persuade", "persuasion"], ["deceive", "deception"], ["intimidate", "intimidation"]]) {
    const sheet = borin;
    const { out, made } = await rolled(world, [10], () => world.invoke("social_check", { characterId: sheet.id, npc: npc.name, approach, reason: "talking her round" }));
    assert.deepEqual(kinds(made), ["skill_check"]);
    assert.equal(typeof out.result.dc, "number");
    holds(made[0], {
      before: `${sheet.name}: ${skill} on ${npc.name}`,
      skill,
      check: sways(sheet),
      sheet,
      dc: out.result.dc,
      turn: out.turnId,
      french: `Borin : ${skillFr(skill)} sur Mira`,
      spanish: `Borin: ${skillOf(skill).name} sobre Mira`,
    });
  }
  assert.equal(listRecentRolls(world.campaignId, 5).at(-1).detail, "Borin: intimidation on Mira");

  // On a seat's own dice.
  const skill = "persuasion";
  const before = `${aria.name}: ${skill} on ${npc.name}`;
  const dealt = await rolled(world, [], () => world.invoke("social_check", { characterId: aria.id, npc: npc.name, approach: "persuade", reason: "talking her round" }));
  assert.equal(dealt.out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(dealt.out.result).slice(0, 200)}`);
  const card = waiting(world, "real_dice");
  holdsCard(card, { before, skill, check: sways(aria), sheet: aria, dc: card.dc, wait: "real_dice", reason: "talking her round", french: `Aria : ${skillFr("persuasion")} sur Mira` });
  const landed = await enters(world, card, 12);
  assert.deepEqual(kinds(landed), ["skill_check"]);
  holds(landed[0], { before, skill, check: sways(aria), sheet: aria, dc: card.dc, turn: card.turnId, physical: true, french: `Aria : ${skillFr("persuasion")} sur Mira` });
  assert.equal(landed[0].detail, "Aria: persuasion on Mira (physical)");
  assert.equal(rollCardLabel(fr, landed[0], aria.name), "Aria · Test de compétence (Persuasion sur Mira (dés physiques))");
});

await test("a beat between two people that rolls a skill: the check names the character in front and the one it is toward after, by name, and says the skill by its id; on a seat's own dice the card says the same in fields", async () => {
  const { world, heroes: [aria, borin] } = await ownDiceTable([fighter("Aria"), fighter("Borin")]);
  const subject = { name: "Mira" };
  assert.equal((await world.invoke("set_npc", { name: subject.name, attitude: "indifferent" })).ok, true);
  // A gift is given with Persuasion.
  const spec = { skill: "persuasion" };
  const gives = (sheet) => world.invoke("relationship_beat", { characterId: sheet.id, subject: subject.name, beat: "gift", note: "a ribbon" });
  const toward = (sheet) => ({ say: "toward", of: asNpc("Mira"), who: asSheet(sheet) });

  // On the server's dice: the character's d20.
  let sheet = borin;
  const { out, made } = await rolled(world, [10], () => gives(sheet));
  assert.deepEqual(kinds(made), ["skill_check"]);
  assert.equal(typeof out.result.dc, "number");
  holds(made[0], {
    before: `${sheet.name}: ${spec.skill} toward ${subject.name}`,
    skill: "persuasion",
    check: toward(sheet),
    sheet,
    dc: out.result.dc,
    turn: out.turnId,
    french: `Borin : ${skillFr("persuasion")} envers Mira`,
    spanish: "Borin: Persuasion hacia Mira",
  });
  assert.equal(made[0].detail, "Borin: persuasion toward Mira");

  // On a seat's own dice.
  sheet = aria;
  const before = `${sheet.name}: ${spec.skill} toward ${subject.name}`;
  const dealt = await rolled(world, [], () => gives(sheet));
  assert.equal(dealt.out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(dealt.out.result).slice(0, 200)}`);
  const card = waiting(world, "real_dice");
  holdsCard(card, { before, skill: "persuasion", check: toward(aria), sheet: aria, dc: card.dc, wait: "real_dice", french: `Aria : ${skillFr("persuasion")} envers Mira` });
  const landed = await enters(world, card, 12);
  assert.deepEqual(kinds(landed), ["skill_check"]);
  holds(landed[0], { before, skill: "persuasion", check: toward(aria), sheet: aria, dc: card.dc, turn: card.turnId, physical: true, french: `Aria : ${skillFr("persuasion")} envers Mira` });
});

await test("stabilizing the dying: the healer's Medicine check says whom it steadies, by their id, and names nobody in front, since its card names the healer; on a seat's own dice the card says the same in fields", async () => {
  const { world, heroes: [aria, borin] } = await ownDiceTable([fighter("Aria"), fighter("Borin")]);
  const STABILIZE_DC = 10;
  const dying = (sheet) => world.patch(sheet.id, { currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 1 } });
  const whole = (sheet) => world.patch(sheet.id, { currentHp: 300, conditions: [], deathSaves: null });
  const tends = (healer, sheet) => world.invoke("stabilize", { characterId: sheet.id, healerId: healer.id, method: "check", reason: "stopping the bleeding" });
  const steadies = (sheet) => ({ say: "stabilize", of: asSheet(sheet) });

  // On the server's dice: the healer's d20 (a 5 misses).
  let sheet = aria;
  dying(sheet);
  const { out, made } = await rolled(world, [5], () => tends(borin, sheet));
  assert.deepEqual(kinds(made), ["skill_check"]);
  holds(made[0], {
    before: `medicine, to stabilize ${sheet.name}`,
    skill: "medicine",
    check: steadies(sheet),
    sheet: borin,
    dc: STABILIZE_DC,
    turn: out.turnId,
    french: `${skillFr("medicine")}, pour stabiliser Aria`,
    spanish: "Medicine, para estabilizar a Aria",
  });
  assert.equal(made[0].detail, "medicine, to stabilize Aria");
  assert.equal(rollCardLabel(fr, made[0], borin.name), "Borin · Test de compétence (Médecine, pour stabiliser Aria)");
  whole(sheet);

  // On a seat's own dice.
  sheet = borin;
  dying(sheet);
  const before = `medicine, to stabilize ${sheet.name}`;
  const dealt = await rolled(world, [], () => tends(aria, sheet));
  assert.equal(dealt.out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(dealt.out.result).slice(0, 200)}`);
  const card = waiting(world, "real_dice");
  holdsCard(card, { before, skill: "medicine", check: steadies(borin), sheet: aria, dc: STABILIZE_DC, wait: "real_dice", french: `${skillFr("medicine")}, pour stabiliser Borin` });
  const landed = await enters(world, card, 5);
  assert.deepEqual(kinds(landed), ["skill_check"]);
  holds(landed[0], { before, skill: "medicine", check: steadies(borin), sheet: aria, dc: STABILIZE_DC, turn: card.turnId, physical: true, french: `${skillFr("medicine")}, pour stabiliser Borin` });
});

// ---- a creature's own check ----

// A creature whose legendary options are checks, written out as a pack row
// prints one.
const WARDEN = {
  name: "Warden", size: "Large", type: "Giant", armor_class: 15, hit_points: 200, cr: 10,
  strength: 20, dexterity: 12, constitution: 18, intelligence: 10, wisdom: 14, charisma: 10,
  skills: { perception: 6 },
  actions: [{ name: "Slam", desc: "Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 14 (2d8 + 5) bludgeoning damage.", attack_bonus: 9, damage_dice: "2d8", damage_bonus: 5 }],
  legendary_desc: "The warden can take 3 legendary actions, choosing from the options below.",
  legendary_actions: [
    { name: "Detect", desc: "The warden makes a Wisdom (Perception) check." },
    { name: "Heave", desc: "The warden makes a Strength check." },
    { name: "Palm", desc: "The warden makes a Dexterity (Sleight of Hand) check." },
    { name: "Recall", desc: "The warden makes an Intelligence (History of Magic) check." },
  ],
};
// The abilities' names, as the site's own line writes them.
const ABILITY_WORD = ABILITY;

await test("a creature's legendary option that makes a check: by a skill, the check says the ability its line names, whole, and the skill in brackets, which a French table reads in French; by a bare ability it says the ability alone; each names the creature in front and is the GM's to see", async () => {
  const { world, kit, heroes: [aria], foes: { Warden: enemy } } = await table([fighter("Aria")], [{ name: "Warden" }]);
  const stager = await monsterKit(world, kit);
  stager.stage(enemy.id, WARDEN);
  kit.giveTurn(aria.id);
  // The end of another turn: its legendary actions are whole again.
  const nextTurn = () => {
    const encounter = world.encounter();
    kit.saveEncounter({ ...encounter, round: encounter.round + 1, legendary: { ...encounter.legendary, pools: {} } });
  };
  const spends = (action) => rolled(world, [10], () => world.invoke("legendary_action", { enemyId: enemy.id, action }));
  // What the site's own line calls the check: the ability's name, and the
  // skill with a capital on each word.
  const named = (step) => `${ABILITY_WORD[step.ability] ?? step.ability}${step.skill ? ` (${step.skill.replace(/\b\w/g, (letter) => letter.toUpperCase())})` : ""}`;

  let step = { ability: "wis", skill: "perception" };
  let what = named(step);
  const detects = await spends("Detect");
  assert.deepEqual(kinds(detects.made), ["skill_check"]);
  holds(detects.made[0], {
    before: `${enemy.displayName}: ${what} check`,
    skill: "perception",
    check: { say: "skill_with", from: byAbility("wis"), who: asEnemy(enemy) },
    turn: detects.out.turnId,
    french: `Warden : test de ${translate("fr", "Wisdom")} (${skillFr("perception")})`,
    spanish: `Warden: prueba de ${translate("es", "Wisdom")} (Perception)`,
  });
  assert.equal(detects.made[0].detail, "Warden: Wisdom (Perception) check");
  assert.equal(detects.out.result.check, "Warden's Wisdom (Perception) check: 16.");
  assert.equal(rollCardLabel(fr, detects.made[0], undefined), "Test de compétence (Warden : test de Sagesse (Perception))");

  nextTurn();
  step = { ability: "str", skill: null };
  what = named(step);
  const heaves = await spends("Heave");
  assert.deepEqual(kinds(heaves.made), ["ability_check"]);
  holds(heaves.made[0], {
    before: `${enemy.displayName}: ${what} check`,
    kind: "ability_check",
    ability: "str",
    check: { say: "ability_check", who: asEnemy(enemy) },
    turn: heaves.out.turnId,
    french: `Warden : test de ${translate("fr", "Strength")}`,
    spanish: `Warden: prueba de ${translate("es", "Strength")}`,
  });
  assert.equal(heaves.made[0].detail, "Warden: Strength check");
  assert.equal(rollCardLabel(fr, heaves.made[0], undefined), "Test de caractéristique (Warden : test de Force)");

  // A skill of several words says the skill's own name, as the skills' list
  // has it: the sentence written by hand gave every word a capital ("Sleight
  // Of Hand"). The call's answer to the GM says it the same way as the roll.
  nextTurn();
  const palms = await spends("Palm");
  assert.deepEqual(palms.made.map((roll) => [roll.kind, roll.detail, rollSkill(roll)]), [["skill_check", "Warden: Dexterity (Sleight of Hand) check", "sleight_of_hand"]]);
  assert.equal(named({ ability: "dex", skill: "sleight of hand" }), "Dexterity (Sleight Of Hand)");
  assert.match(palms.out.result.check, /^Warden's Dexterity \(Sleight of Hand\) check: \d+\.$/);

  // A skill the skills' list lacks (a homebrew creature's line) is said as
  // the line wrote it, a capital on each word, which is the sentence the
  // site wrote by hand; it has no id, so no rule reads it back as a skill,
  // and a French table reads the ability in French and the skill as written.
  nextTurn();
  const recalls = await spends("Recall");
  assert.deepEqual(recalls.made.map((roll) => [roll.kind, roll.detail, rollSkill(roll), rollAbility(roll)]), [["skill_check", `${enemy.displayName}: ${named({ ability: "int", skill: "history of magic" })} check`, null, null]]);
  assert.equal(recalls.made[0].detail, "Warden: Intelligence (History Of Magic) check");
  assert.deepEqual(recalls.made[0].parts, { used: { kind: "skill", name: "History Of Magic" }, check: { say: "skill_with", from: byAbility("int"), who: asEnemy(enemy) }, worded: ASKED_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, recalls.made[0], undefined), `Test de compétence (Warden : test de ${translate("fr", "Intelligence")} (History Of Magic))`);
  assert.match(recalls.out.result.check, /^Warden's Intelligence \(History Of Magic\) check: \d+\.$/);
});

// ---- a pact ----

const EVEN = { drive: 0, diligence: 0, boldness: 0, warmth: 0, empathy: 0, composure: 0 };

// A table where companions talk among themselves: Aria, who leads it, and
// Borin, another player, with lasting companions of an even temper, Mira
// the paladin and Corin, under a clear, mild sky, so a road rolls nothing of
// its own.
async function pactTable({ aria = {}, borin = {}, corin = {}, companions = ["Mira", "Corin"] } = {}) {
  const world = await openWorld({ gameSettings: { companions: "full" } });
  const lead = world.addHero({ name: "Aria", gender: "Female", ...aria });
  const other = world.addUser("player");
  const second = world.addHero({ user: other, name: "Borin", gender: "Male", ...borin });
  const cast = { Mira: { class: "paladin", alignment: "LG", gender: "Female" }, Corin: { class: "rogue", gender: "Male", ...corin } };
  const row = (name) => listNpcs(world.campaignId).find((npc) => npc.name === name);
  for (const name of companions) {
    const added = await world.invoke("add_companion", { name, personality: "Quiet.", kind: "party", ...cast[name] });
    assert.equal(added.ok, true, added.error);
    patchNpcAgency(row(name).id, { personality: EVEN });
  }
  const sky = await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  assert.equal(sky.ok, true, sky.error);
  forget(world);
  return {
    world,
    aria: lead,
    borin: second,
    borinUser: other,
    row,
    axes: (name, values) => patchNpcAgency(row(name).id, { personality: { ...EVEN, ...values } }),
    // How far down the ladder a companion's conscience has walked.
    rung: (name, held) => saveConscience(row(name).id, { ...CONTENT, held, shown: held }),
    companion: (name) => world.sheets().find((sheet) => sheet.name === name),
    rests: (faces) => rolled(world, faces, () => world.invoke("take_rest", { kind: "long" }), { loose: true }),
  };
}

// A storyteller's secret: on no sheet unless it is a player's own, read by
// the storyteller alone, and on no turn.
const secret = { visibility: "secret", turn: null };

await test("a wavering companion recruits at the night watch: the roll names the recruiter in front and the one they turn after, each by their id, and says its number to reach; by Persuasion where that is the better, by Deception where that is; each member's Deception to keep the pact hidden names the member; all three are storyteller's secrets on no sheet and no turn", async () => {
  for (const liar of [false, true]) {
    const t = await pactTable();
    const mira = t.companion("Mira");
    const corin = t.companion("Corin");
    if (liar) {
      // A recruiter better at lying than at persuading.
      t.world.patch(mira.id, { proficiencies: { ...mira.proficiencies, skills: ["deception"], expertise: ["deception"] } });
    }
    const { persuasion, deception } = computeSheetDerived(t.world.sheet(mira.id)).skills;
    assert.equal(deception > persuasion, liar, `the recruiter's Persuasion is ${persuasion} and their Deception ${deception}`);
    const skill = liar ? "deception" : "persuasion";
    t.rung("Mira", 1);
    // The recruiter's d20, then each member's.
    const { made } = await t.rests([20, 20, 20]);
    const hidden = made.filter((roll) => roll.visibility === "secret");
    assert.deepEqual(kinds(hidden), ["skill_check", "skill_check", "skill_check"]);
    const recruiter = { sheet: mira };
    const target = { sheet: corin };
    const dc = 13;
    holds(hidden[0], {
      ...secret,
      before: `${recruiter.sheet.name}: ${skill === "persuasion" ? "Persuasion" : "Deception"} to turn ${target.sheet.name} (DC ${dc})`,
      skill,
      check: { say: "turn", of: asSheet(corin), who: asSheet(mira), dc: 13 },
      dc: 13,
      french: `Mira : ${skillFr(skill)} pour rallier Corin (DD 13)`,
      spanish: `Mira: ${skillOf(skill).name} para convencer a Corin (CD 13)`,
    });
    assert.equal(hidden[0].detail, liar ? "Mira: Deception to turn Corin (DC 13)" : "Mira: Persuasion to turn Corin (DC 13)");
    assert.equal(listPacts(t.world.campaignId).length, 1, "no pact formed");
    for (const [roll, companion] of [[hidden[1], mira], [hidden[2], corin]]) {
      holds(roll, {
        ...secret,
        before: `${companion.name}: Deception, keeping the pact hidden`,
        skill: "deception",
        check: { say: "keep_pact", who: asSheet(companion) },
        french: `${companion.name} : ${skillFr("deception")}, pour garder le pacte caché`,
        spanish: `${companion.name}: Deception, manteniendo el pacto oculto`,
      });
    }
  }
});

// A pact approaches the player who said it may, at the night watch: no other
// companion to turn, so the wavering one goes to them. The offer comes back.
async function approached(options = {}) {
  const t = await pactTable({ companions: ["Mira"], ...options });
  t.rung("Mira", 1);
  const post = async (route, method, body, extra = {}) => {
    t.world.signIn(t.borinUser);
    return call(await t.world.route(route), method, body, { campaignId: t.world.campaignId, ...extra });
  };
  assert.equal((await post("campaigns/[campaignId]/sheet/pacts", "PUT", { characterId: t.borin.id, open: true })).status, 200);
  // The companion's own Deception, read by the player she did not approach.
  await t.rests([20]);
  const [offer] = listOpenItemProposals(t.world.campaignId).filter((entry) => entry.toolName === "pact_approach");
  assert.ok(offer, "the player was not approached");
  const answer = async (choice) => {
    const said = await post("campaigns/[campaignId]/item-proposals/[proposalId]", "POST", { action: "approve", choice }, { proposalId: offer.id });
    assert.equal(said.status, 200, JSON.stringify(said.json).slice(0, 200));
  };
  return { ...t, post, answer };
}

await test("a player playing along with a pact: the Deception that keeps their cover names the character in front, by their id, and is a storyteller's secret on no sheet", async () => {
  const t = await approached({ borin: { abilities: { cha: 6 } } });
  await t.answer("play_along");
  assert.equal((await t.world.invoke("pass_time", { amount: 24, unit: "hours" })).ok, true);
  const sheet = t.borin;
  // The companion's Deception, then the player character's.
  const { made } = await t.rests([20, 20]);
  const plays = made.filter((roll) => roll.parts.check?.say === "play_along");
  assert.equal(plays.length, 1, `the rest stored ${made.map((roll) => `"${roll.detail}"`).join(", ") || "nothing"}`);
  holds(plays[0], {
    ...secret,
    before: `${sheet.name}: Deception, playing along with the pact`,
    skill: "deception",
    check: { say: "play_along", who: asSheet(sheet) },
    french: `Borin : ${skillFr("deception")}, en jouant le jeu du pacte`,
    spanish: "Borin: Deception, siguiéndole el juego al pacto",
  });
  assert.equal(plays[0].detail, "Borin: Deception, playing along with the pact");
});

await test("a player's secret action: the check names nobody, since its card names the character, says its skill by its name, and is that player's and the storyteller's alone, on the character's sheet and no turn", async () => {
  const t = await approached({ aria: { equipment: [{ name: "Spyglass", qty: 1 }] } });
  await t.answer("join");
  const SKILL_WORD = { stealth: "Stealth", sleight_of_hand: "Sleight of Hand", deception: "Deception" };
  for (const [skill, body, french, spanish] of [
    ["stealth", { kind: "scheme", text: "loosen the wheel of the cart", skill: "stealth" }, `${skillFr("stealth")}, en secret`, "Stealth, en secreto"],
    ["deception", { kind: "scheme", text: "a lie about the map", skill: "deception" }, `${skillFr("deception")}, en secret`, "Deception, en secreto"],
    ["sleight_of_hand", { kind: "steal", targetId: t.aria.id, item: "Spyglass" }, `${skillFr("sleight_of_hand")}, en secret`, "Sleight of Hand, en secreto"],
  ]) {
    // The character's d20: a 20, which nobody catches.
    const { out, made } = await rolled(t.world, [20], () => t.post("campaigns/[campaignId]/actions", "POST", { secret: body }));
    assert.equal(out.status, 200, JSON.stringify(out.json).slice(0, 200));
    assert.equal(out.json.caught, false);
    assert.deepEqual(kinds(made), ["skill_check"]);
    holds(made[0], { ...secret, before: `${SKILL_WORD[skill]}, in secret`, skill, check: { say: "in_secret" }, sheet: t.borin, french, spanish });
  }
  assert.equal(listRecentRolls(t.world.campaignId, 5).at(-1).detail, "Sleight of Hand, in secret");
  assert.equal(rollCardLabel(fr, listRecentRolls(t.world.campaignId, 5).at(-1), t.borin.name), "Borin · Test de compétence (Escamotage, en secret)");
});

// A pact already formed and ready to act, as recruiting would have left it:
// both companions at their breaking point, the one who leads it driven.
function readyPact(t) {
  t.axes("Corin", { drive: 2 });
  t.rung("Mira", 2);
  t.rung("Corin", 2);
  const members = ["Corin", "Mira"].map((name) => ({ kind: "companion", npcId: t.row(name).id, name, sheetId: t.companion(name).id }));
  const pact = insertPact({ campaignId: t.world.campaignId, leaderNpcId: members[0].npcId, members, plan: "leave", tactic: null, trigger: "night_watch", createdAt: getClock(t.world.campaignId).instant });
  return savePact(replan(t.world.campaign(), pact));
}

await test("a pact's sabotage: a theft at the night watch, a false trail and the party keeping to the road are each rolled under the name of the one who rolls them, on their sheet, for the table, and name them in front, by their id", async () => {
  // The thief's Sleight of Hand against the watch.
  const night = await pactTable({ aria: { equipment: [{ name: "Spyglass", qty: 1, worth: 1000 }] } });
  assert.equal(readyPact(night).tactic, "theft");
  const thief = night.companion("Corin");
  const stolen = await night.rests([20]);
  const taken = stolen.made.filter((roll) => roll.kind === "skill_check");
  assert.equal(taken.length, 1, `the rest stored ${stolen.made.map((roll) => `"${roll.detail}"`).join(", ") || "nothing"}`);
  holds(taken[0], {
    before: `${thief.name}: Sleight of Hand, in the night`,
    skill: "sleight_of_hand",
    check: { say: "in_the_night", who: asSheet(thief) },
    sheet: thief,
    attacker: asSheet(thief),
    turn: stolen.out.turnId,
    french: `Corin : ${skillFr("sleight_of_hand")}, dans la nuit`,
    spanish: "Corin: Sleight of Hand, en la noche",
  });
  assert.equal(taken[0].detail, "Corin: Sleight of Hand, in the night");
  assert.equal(rollCardLabel(fr, taken[0], thief.name), "Corin · Test de compétence (Escamotage, dans la nuit)");

  // A guide's Survival against the party's best.
  const road = await pactTable({ corin: { class: "ranger" } });
  assert.equal(readyPact(road).tactic, "false_trail");
  const guide = road.companion("Corin");
  // The guide's d20, then the party's.
  const led = await rolled(road.world, [20, 1], () => road.world.invoke("travel", { hours: 3 }));
  assert.deepEqual(kinds(led.made), ["skill_check", "skill_check"]);
  holds(led.made[0], {
    before: `${guide.name}: Survival, a false trail`,
    skill: "survival",
    check: { say: "false_trail", who: asSheet(guide) },
    sheet: guide,
    attacker: asSheet(guide),
    turn: led.out.turnId,
    french: `Corin : ${skillFr("survival")}, une fausse piste`,
    spanish: "Corin: Survival, una pista falsa",
  });
  const tracker = road.world.sheets().find((sheet) => sheet.id === led.made[1].characterId);
  assert.ok([road.aria.id, road.borin.id].includes(tracker?.id), "the party's Survival is not a player character's");
  holds(led.made[1], {
    before: `${tracker.name}: Survival, keeping to the road`,
    skill: "survival",
    check: { say: "keep_to_road", who: asSheet(tracker) },
    sheet: tracker,
    attacker: asSheet(tracker),
    turn: led.out.turnId,
    french: `${tracker.name} : ${skillFr("survival")}, pour rester sur la route`,
    spanish: `${tracker.name}: Survival, para seguir en el camino`,
  });
});

await test("a companion who keeps their unease in: the Deception that hides it names the companion in front, by their id, and is a storyteller's secret on no sheet and no turn", async () => {
  // A table a person runs, two players, and a composed companion.
  const world = await openWorld({ gameSettings: { dmMode: "human", companions: "full" } });
  const aria = world.addHero({ user: world.addUser("player"), name: "Aria", gender: "Female" });
  world.addHero({ user: world.addUser("player"), name: "Borin", gender: "Male" });
  const added = await world.invoke("add_companion", { name: "Mira", class: "paladin", gender: "Female", alignment: "LG", personality: "Stern.", kind: "party" });
  assert.equal(added.ok, true, added.error);
  const companion = world.sheets().find((sheet) => sheet.name === "Mira");
  const row = listNpcs(world.campaignId).find((npc) => npc.companionSheetId === companion.id);
  patchNpcAgency(row.id, { personality: { ...EVEN, composure: 2 } });
  // A deed that troubles her, done in front of her: her d20.
  const { made } = await rolled(world, [10], () => world.invoke("relationship_beat", { characterId: aria.id, subject: "Mira", beat: "cruelty" }));
  assert.deepEqual(kinds(made), ["skill_check"]);
  holds(made[0], {
    ...secret,
    before: `${companion.name}: Deception, hiding their unease`,
    skill: "deception",
    check: { say: "hide_unease", who: asSheet(companion) },
    french: `Mira : ${skillFr("deception")}, pour cacher son malaise`,
    spanish: "Mira: Deception, ocultando su inquietud",
  });
  assert.equal(made[0].detail, "Mira: Deception, hiding their unease");
  assert.deepEqual(companionConscience(row.id).concealed?.pending, false, "the unease was not read");
});

// ---- the mechanism ----

await test("the resolver hands what a roll asked for by name says beside the fields a rule reads back: those fields are unchanged and make no words, what the roll says is the same fields with how it is said, in the sixth version, and a roll with an expression of its own says the words typed for it; the last caller that wrote a sentence of its own beside the fields says its check in fields too", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { level: 9 })]);
  const sheet = world.sheet(aria.id);
  const resolve = (args) => resolveRollExpression(args, sheet, rollExtrasFor(world.campaign(), sheet, args.kind));

  const check = resolve({ kind: "skill_check", skill: "athletics" });
  assert.equal(check.detail, "athletics");
  assert.deepEqual(check.parts, { used: bySkill("athletics") });
  assert.equal(makesWords(check.parts), false, "the fields a rule reads back make words");
  assert.deepEqual(check.said, { parts: { used: bySkill("athletics"), check: { say: "asked" }, worded: 6 } });

  const bare = resolve({ kind: "ability_check", ability: "dex" });
  assert.equal(bare.detail, "dex");
  assert.deepEqual(bare.parts, { used: byAbility("dex") });
  assert.equal(makesWords(bare.parts), false);
  assert.deepEqual(bare.said, { parts: { used: byAbility("dex"), check: { say: "asked" }, worded: 6 } });

  const save = resolve({ kind: "saving_throw", ability: "wis", against: "frightened" });
  assert.equal(save.detail, "wis");
  assert.deepEqual(save.parts, { used: byAbility("wis"), resists: "frightened" });
  assert.equal(makesWords(save.parts), false);
  assert.deepEqual(save.said, { parts: { used: byAbility("wis"), resists: "frightened", save: { say: "asked" }, worded: 6 } });

  // Initiative names no ability: no rule reads one back of it.
  const first = resolve({ kind: "initiative" });
  assert.equal(first.detail, "initiative");
  assert.equal(first.parts, undefined);
  assert.deepEqual(first.said, { parts: { check: { say: "initiative" }, worded: 6 } });

  const custom = resolve({ kind: "custom", expression: "1d6", reason: "the weather" });
  assert.equal(custom.detail, "the weather");
  assert.equal(custom.parts, undefined);
  assert.deepEqual(custom.said, { detail: "the weather" });

  // No caller writes a sentence of its own beside the resolver's fields any
  // more. The last was The Final Chapter, which with no save of the
  // character's to roll again rolls their last check again through the
  // resolver (src/lib/dm/genre-gh-horror-plays.ts, by contest-roll.ts
  // rollCharacterCheck): it says the check as every feature's reroll is said.
  // (A shop's haggle stood here before it:
  // scripts/test-enforce-world-roll-words.mjs. So did a feature's reroll of
  // a save: scripts/test-enforce-feature-roll-words.mjs.)
  const occultist = CUSTOM_CLASS_FEATURES.occultist;
  const { world: study, heroes: [vera] } = await table([{ name: "Vera", class: "occultist", subclass: occultist.subclasses[0].name, level: 18, maxHp: 300, proficiencies: TRAINED, equipment: GEAR }]);
  // The check a GM asks of her: its d20 (a 2 fails DC 15).
  const pitch = await rolled(study, [2], () => study.invoke("request_roll", { characterId: vera.id, kind: "skill_check", skill: "persuasion", dc: 15, reason: "the pitch" }));
  assert.deepEqual(pitch.made.map((roll) => [roll.kind, roll.detail, makesWords(roll.parts)]), [["skill_check", "persuasion", true]]);
  // The reroll's d20.
  const again = await rolled(study, [18], () => study.invoke("use_resource", { characterId: vera.id, resource: "The Final Chapter" }), { keep: true });
  assert.equal(again.out.ok, true, JSON.stringify(again.out));
  assert.deepEqual(kinds(again.made), ["skill_check"]);
  const [reroll] = again.made;
  // The feature and "reroll", then what the resolver says the roll is.
  assert.equal(reroll.detail, "The Final Chapter reroll: persuasion");
  assert.deepEqual(reroll.parts.used, bySkill("persuasion"), "the fields a rule reads back of the check are not the resolver's");
  assert.equal(makesWords(reroll.parts), true, "the reroll does not say its words in fields");
  assert.equal(reroll.characterId, vera.id);
  assert.equal(reroll.dc, 15);
  // It is read in the reader's language.
  assert.equal(rollCardLabel(fr, reroll, vera.name), "Vera · Test de compétence (relance de The Final Chapter : Persuasion)");
});

// ---- a creature the table has not seen ----

await test("a creature the GM keeps off the board: on record its Stealth lying in wait and its initiative name it, and the lead of a table the AI runs, who reads the GM's dice, is sent each as \"someone unseen\", with neither its name nor its id, on a reload and by GET /rolls; a creature the table sees whose name holds the hidden one's keeps its own", async () => {
  const { world, kit, heroes: [aria] } = await table([fighter("Aria"), fighter("Borin")]);
  // Each creature's initiative, on faces that keep them apart, each one's
  // Stealth, then each character's initiative.
  await rolled(world, [5, 3, 10, 11, 15, 12], () => world.invoke("start_encounter", { enemies: [{ monster: "goblin", name: "Bandit" }, { monster: "goblin", name: "Bandit Captain" }], ambush: "enemies" }));
  const [bandit, captain] = world.enemies();
  assert.deepEqual([bandit.displayName, captain.displayName], ["Bandit", "Bandit Captain"]);
  setTokenHidden(kit.token(bandit.id).id, true);
  // Every creature rolls again: the reset names each by its id.
  await rolled(world, [9, 4], () => resetInitiative(world.campaign()), { keep: true });
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  const ofTheGm = (rolls) => rolls.filter((roll) => roll.visibility === "dm");

  // On record every one names its creature, for the seats owed it.
  const record = ofTheGm(listRecentRolls(world.campaignId, 40));
  assert.deepEqual(record.map((roll) => roll.detail), [
    "Bandit: initiative",
    "Bandit Captain: initiative",
    "Bandit: stealth, lying in wait",
    "Bandit Captain: stealth, lying in wait",
    "Bandit: initiative",
    "Bandit Captain: initiative",
  ]);
  holds(record[2], { before: "Bandit: stealth, lying in wait", skill: "stealth", check: { ...liesInWait, who: asEnemy(bandit) }, french: `Bandit : ${skillFr("stealth")}, en embuscade` });
  holds(record[4], { ...foeInitiative(asEnemy(bandit)), before: "Bandit: initiative", turn: null, french: "Bandit : initiative" });

  // The lead of a table the AI runs steers the story and reads the GM's
  // dice, and does not see the whole map.
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.deepEqual([caps.steersStory, caps.fullMap], [true, false]);
  const unseen = (rolls, where) => {
    const mine = ofTheGm(rolls);
    assert.deepEqual(
      mine.map((roll) => roll.detail),
      ["Someone unseen: initiative", "Bandit Captain: initiative", "Someone unseen: stealth, lying in wait", "Bandit Captain: stealth, lying in wait", "Someone unseen: initiative", "Bandit Captain: initiative"],
      `${where}: the sentences`,
    );
    assert.equal(leaks(rolls), false, `${where}: a roll names the hidden creature`);
    const [, , stealth, seen, again, other] = mine;
    assert.deepEqual(stealth.parts, { used: bySkill("stealth"), check: { ...liesInWait, who: { kind: "unseen" } }, worded: ASKED_WORDS_VERSION }, `${where}: the Stealth's parts`);
    assert.equal(rollCardLabel(fr, stealth, undefined), "Test de compétence (Quelqu’un hors de vue : Discrétion, en embuscade)", `${where}: a French table's card of the Stealth`);
    assert.deepEqual(again.parts, { check: { ...initiative, who: { kind: "unseen" } }, worded: ASKED_WORDS_VERSION }, `${where}: the initiative's parts`);
    assert.equal(rollCardLabel(fr, again, undefined), "Initiative (Quelqu’un hors de vue : initiative)", `${where}: a French table's card of the initiative`);
    assert.equal(rollCardLabel(es, again, undefined), "Iniciativa (Alguien fuera de la vista: iniciativa)", `${where}: a Spanish table's card of the initiative`);
    // The captain, whom the table sees, is still the captain.
    assert.deepEqual(seen.parts.check.who, asEnemy(captain), `${where}: the creature the table sees was taken for the hidden one`);
    assert.deepEqual(other.parts.check.who, asEnemy(captain), `${where}: the creature the table sees was taken for the hidden one`);
    assert.equal(rollCardLabel(fr, seen, undefined), "Test de compétence (Bandit Captain : Discrétion, en embuscade)");
  };
  // What a page's first load hands the lead.
  const visible = listRollsVisibleTo(world.campaignId, caps, [aria.id], 40);
  assert.equal(leaks(ofTheGm(visible)), true, "the rolls on record do not name the creature");
  unseen(hiddenFromSeat(world.campaignId, caps.fullMap, visible), "a reload");
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  // And GET /rolls.
  world.signIn({ id: world.owner.id });
  const got = await call(await world.route("campaigns/[campaignId]/rolls"), "GET", undefined, { campaignId: world.campaignId });
  assert.equal(got.status, 200, JSON.stringify(got.json).slice(0, 200));
  unseen(got.json.rolls, "GET /rolls");
});

// ---- the readers of stored rolls ----

await test("a feature that rolls a character's last failed check again still takes the character's own: creatures lying in wait after it, whose Stealth now says Stealth in a field, are never the check it rolls again", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria"), fighter("Borin")]);
  // A Stealth check a GM asked, which a 2 fails.
  const crept = await rolled(world, [2], () => world.invoke("request_roll", { characterId: aria.id, kind: "skill_check", skill: "stealth", dc: 15, reason: "creeping up" }));
  const [failed] = crept.made;
  assert.ok(failed.dc !== null && failed.total < failed.dc, "the character's check did not fail");
  // Two creatures then lie in wait: their initiative, each one's Stealth,
  // each character's initiative.
  const opened = await rolled(world, [1, 10, 11, 15, 12], () => world.invoke("start_encounter", { enemies: [{ monster: "goblin", count: 2 }], ambush: "enemies" }), { keep: true });
  const theirs = opened.made.filter((roll) => roll.kind === "skill_check");
  assert.deepEqual(theirs.map((roll) => [roll.characterId, rollSkill(roll, ["stealth"])]), [[null, "stealth"], [null, "stealth"]], "a creature's Stealth does not say its skill");
  assert.ok(theirs.every((roll) => roll.id !== failed.id));

  // The reroll (src/lib/dm/genre-cc-a-checks.ts): the character's d20 again.
  world.dice(18);
  const again = rerollFailedCheck(world.campaign(), world.sheet(aria.id), "Silver Tongue", ["stealth"]);
  assert.equal(world.clearDice(), 0, "the reroll threw no die");
  assert.equal(again.error, undefined, `refused: ${again.error}`);
  assert.equal(again.result.reroll, `Silver Tongue: the Stealth check is rolled again, 18 against DC ${failed.dc}: it succeeds.`);
  const last = listRecentRolls(world.campaignId, 40).at(-1);
  assert.deepEqual([last.characterId, last.kind, last.dc, last.total], [aria.id, "skill_check", 15, 18]);
});

await test("a fight that opens on the party's ambush reads back the Stealth a GM asked of a character in the same turn: that check, said in fields now, still stands for the ambush and no second card is rolled for it, while the ambush's own Stealth, filed as its own, is never taken for the GM's ask when a fight opens again in that turn", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria"), fighter("Borin")]);
  const { turn, ai } = aiTurn(world);
  const waylay = () => ai("start_encounter", { enemies: [{ monster: "goblin", name: "Goblin" }], ambush: "party" });
  const ambushOwn = (made) => made.filter((roll) => roll.kind === "skill_check").map((roll) => [roll.characterId, roll.detail, roll.parts.purpose, roll.total]);

  // The GM asks one character for Stealth: their d20.
  const crept = await rolled(world, [14], () => ai("request_roll", { characterId: aria.id, kind: "skill_check", skill: "stealth", dc: 12, reason: "creeping up" }));
  holds(crept.made[0], { before: "stealth", skill: "stealth", check: asked, sheet: aria, dc: 12, turn: turn.id, french: skillFr("stealth") });
  assert.equal(rollDecidesSurprise(crept.made[0]), false);

  // The fight opens in the same turn: the goblin's initiative, the other
  // character's Stealth, then each initiative. Nothing is rolled for the
  // character whose check stands.
  const opened = await rolled(world, [1, 9, 15, 12], waylay, { keep: true });
  assert.deepEqual(ambushOwn(opened.made), [[borin.id, AMBUSH_DETAIL, "surprise", 9]]);
  assert.equal(opened.out.result.ambush.startsWith("The party's Stealth: 14, 9 (Aria's Stealth check of this turn stands: it was not rolled again)."), true, opened.out.result.ambush);

  // The fight ends and another opens, still in that turn: the GM's ask
  // stands again, and the first ambush's own Stealth does not, so its
  // character rolls anew.
  assert.equal((await ai("end_encounter", { outcome: "truce" })).ok, true);
  const second = await rolled(world, [1, 7, 15, 12], waylay, { keep: true });
  assert.deepEqual(ambushOwn(second.made), [[borin.id, AMBUSH_DETAIL, "surprise", 7]]);
  assert.equal(second.out.result.ambush.startsWith("The party's Stealth: 14, 7 (Aria's Stealth check of this turn stands: it was not rolled again)."), true, second.out.result.ambush);
});

await test("Indomitable still rolls again the save failed last where that is one a GM asked for by name: it is found by its ability and rolled against what it resisted, though its row now says how it is said in a field", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { level: 9 })]);
  const ask = (args) => world.invoke("request_roll", { characterId: aria.id, kind: "saving_throw", reason: "the GM asks", ...args });
  // Two saves a GM asked, each failed on a 2: Dexterity long before, then
  // Wisdom against fear.
  await rolled(world, [2], () => ask({ ability: "dex", dc: 11 }));
  const feared = await rolled(world, [2], () => ask({ ability: "wis", dc: 15, against: "frightened" }), { keep: true });
  assert.deepEqual(feared.made[0].parts.save, asked);
  // The reroll's d20.
  const again = await rolled(world, [18], () => world.invoke("use_resource", { characterId: aria.id, resource: "Indomitable" }), { keep: true });
  assert.equal(again.out.result.indomitable.startsWith("The reroll succeeds (WIS 18 vs DC 15)"), true, again.out.result.indomitable);
  assert.deepEqual(again.made.map((roll) => [roll.kind, rollAbility(roll), rollResists(roll), roll.dc, roll.total]), [["saving_throw", "wis", "frightened", 15, 18]]);
});

await finish();
