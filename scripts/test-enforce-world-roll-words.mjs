// The fifth family: the saves and checks the world asks for, each through
// its own door (issue #1064, step 2).
//
// A save or a check an item, a shop, a disease, a poison, the weather or the
// road asks of somebody writes no sentence any more. The site says what the
// roll is in fields (src/lib/roll-parts.ts saveSaid, checkSaid, itemUsed,
// gearUsed, diseaseUsed, effectUsed), the door stores the English sentence
// built from them, and a card is worded from the fields in the reader's
// language (src/lib/roll-words.ts). Each case runs a real call and holds
// every roll of the family it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words: how the roll is said, what it is against,
//     who rolls it, and the round, the turn, the hour or the minute its
//     sentence counts, or the number it says it is against; the ability or
//     the skill a rule reads back (rollAbility, rollSkill), and what a save
//     resists where its resolver was told (rollResists); and the version of
//     the words they make, the third where the save is said as a cast's is
//     and names nothing by a key ("CON save vs Serpent Venom", the poison
//     where the spell was), the eighth where it is said in a way added with
//     this family (a sentence of its own, one of the engine's names for a
//     disease, a madness, the weather or the road, or an item by its key);
//   - who it is recorded for is who it was before: a character's roll on
//     their sheet and for the table, a creature's save on no sheet and for
//     the GM's eyes; against the number it was rolled against;
//   - a French table's card reads in French, and a Spanish one in Spanish:
//     the engine's own names in the reader's language, a disease or a
//     poison of the table's own and a shop as written, and an item by the
//     name its row has in French where it is carried under that row's name.
//
// The sites, each by the real call that reaches it (a GM's tool through the
// console's door; none is called by its own function):
//   - a disease: caught from the workshop's own and from the SRD's three
//     (afflict), a workshop disease's, cackle fever's and sewer plague's
//     save after a long rest (take_rest), cackle fever's laughter and a
//     madness's confusion under a blow (apply_damage), a madness resisted
//     (afflict), and the daily save against a disease a creature's hit left
//     (enemy_attack, then pass_time): afflictions.ts, hit-disease.ts;
//   - a poison: its first save, Burnt Othur Fumes round by round (afflict),
//     Midnight Tears at midnight and Pale Tincture day by day (pass_time):
//     affliction-poisons.ts; a Potion of Poison drunk, and its turns
//     (use_item): consumables.ts;
//   - the weather and the road: the cold and the heat hour by hour, frigid
//     water minute by minute (apply_hazard), a forced march (travel), a day
//     on half the water (pass_time) and three days recuperating (downtime):
//     hazard-tools.ts, world-tools.ts, supplies.ts, lifestyle.ts, each save
//     through endurance.ts or between-io.ts;
//   - an item: a Ring of X-ray Vision used again before a long rest and the
//     check an Amulet of the Planes waits on (use_item, item-use.ts), the
//     flash of an artificer's Radiant Weapon (use_reaction,
//     infusion-reactions.ts) and the wounds of a Sword of Wounding as its
//     creature's turn starts (pc_attack, then end_turn, sword-wounding.ts);
//   - a scroll read above the reader's own slots (use_item, consumables.ts)
//     and copied into a spellbook (learn_spell, scroll-copy.ts);
//   - a price haggled over (haggle, shop-tools.ts);
//   - the readers of stored rolls: a feature that rolls a failed save again
//     finds one of these by the ability in its fields and keeps what it
//     resisted; Lucky Footwork still reads "DEX" in the sentence of a
//     disease's save that waits on its card; legendary_resist answers with
//     the sentence of the save a legendary creature failed against the
//     sword's wounds, and the server spends the resistance itself against
//     the flash, which would bind it;
//   - a seat on its own dice: the card that waits carries the fields, and
//     the roll that lands says the same with the dice's mark after it;
//   - a creature the GM keeps off the board: the lead of a table the AI
//     runs is sent its save as "someone unseen's", and an item carried under
//     that creature's name is sent with the words that stand for it, capital
//     kept where the item follows the roller's colon, with its row's key
//     where that says nothing of the creature and with no key where the key
//     is made from the name;
//   - an item of the table's workshop: its line is no published row, so the
//     item has no key and reads as written.
//
// Every stat block here is written out and set by hand, and every disease,
// poison, item and spell is one the bundled rules know or one the case
// writes in the workshop, so the suite reads the same with and without a
// content pack.
import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { settleQueue } from "./lib/enforce-narrator.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-world-roll-words");

const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor, setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const { listOpenPendingRolls, publicPendingRoll } = await import("../src/lib/db/dm-turns.ts");
const { saveEncounter } = await import("../src/lib/db/encounters.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { optionsForPending } = await import("../src/lib/dm/after-roll.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { ACTION_WORDS_VERSION, ASKED_WORDS_VERSION, CAST_WORDS_VERSION, CHECK_WORDS_VERSION, FEATURE_WORDS_VERSION, makesWords, rollSentence, SAVE_WORDS_VERSION, WORDS_VERSION, WORLD_WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

// The eight versions of the words, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION, ASKED_WORDS_VERSION, FEATURE_WORDS_VERSION, WORLD_WORDS_VERSION], [1, 2, 3, 4, 5, 6, 7, 8]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
// Every score a 10 but Strength, and no save the class is proficient in
// counted: a save's total is its d20.
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
// A wizard of 5th level, Intelligence 16, whose highest slot is the 3rd.
const wizard = (name, more = {}) => ({
  name,
  class: "wizard",
  level: 5,
  maxHp: 300,
  abilities: { int: 16 },
  proficiencies: TRAINED,
  ...more,
  spellcasting: { ability: "int", slots: slotsOf(FULL_CASTER_SLOTS[4]), known: [], prepared: [], cantrips: [], spellbook: ["Magic Missile"] },
});
// A scroll of a spell, as a sheet carries one.
const scroll = (spell) => ({ name: `Spell Scroll (${spell})`, qty: 1, tags: ["consumable", "scroll", "carried"], spell });

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A fight of creatures by name on a table already seated, each with the
// dummy's numbers (saves STR +1, CON +1, the others +0) and what the case
// adds to its stat block, on an open floor with nobody beside anybody. The
// first hero holds the floor, the others follow in the order given, then the
// creatures. The creatures come back by their names.
async function fight({ world, kit, heroes }, creatures) {
  const foes = {};
  // Each hero's initiative die is lower than the one before, and all are
  // above the creatures' 1.
  const heroFaces = Object.fromEntries(heroes.map((sheet, index) => [sheet.id, 19 - 4 * index]));
  await world.beginFight(creatures.map(({ name }) => ({ monster: "goblin", name })), { heroFaces });
  for (const enemy of world.enemies()) {
    const wanted = creatures.find((creature) => creature.name === enemy.displayName);
    assert.ok(wanted, `the fight opened with a creature named "${enemy.displayName}", which the case did not name`);
    const hp = wanted.hp ?? 400;
    foes[wanted.name] = kit.setEnemy(enemy.id, { ac: 12, maxHp: hp, currentHp: hp, stats: { ...DUMMY, ...(wanted.stats ?? {}) } });
  }
  kit.openField();
  kit.scatter();
  kit.giveTurn(heroes[0].id);
  kit.freshRound();
  forget(world);
  world.clearDice();
  world.diceLog();
  return foes;
}

// A table of its own for each case, so nothing a case rolled, spent or laid
// reaches the next: the heroes by the sheets given, and with creatures named
// a fight of them. With no creatures there is no fight.
async function table(heroes, creatures = [], options = {}) {
  const world = await openWorld({ campaign: { maxPlayers: 8 }, ...options });
  const kit = await combatKit(world);
  const staged = { world, kit, heroes: heroes.map((entry) => world.addHero(entry)) };
  const foes = creatures.length ? await fight(staged, creatures) : {};
  forget(world);
  world.clearDice();
  world.diceLog();
  return { ...staged, foes };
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

// The sky a long stretch of the clock rolls comes from Math.random
// (src/lib/dm/sky.ts): 0.5 keeps the clear one with no drift, so no cold or
// heat adds saves of its own to the ones a case names.
async function steadySky(run) {
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    return await run();
  } finally {
    Math.random = random;
  }
}
// Six in the morning of the next day, under a clear and mild sky.
async function morning(world) {
  setClockInstant(world.campaignId, (Math.floor(getClock(world.campaignId).instant / 1440) + 1) * 1440 + 6 * 60);
  const set = await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  assert.equal(set.ok, true, set.error);
}
// The clock moved by a GM, under that sky.
const pass = (world, amount, unit, more = {}) => steadySky(() => world.invoke("pass_time", { amount, unit, ...more }));

// A hazard written in the table's workshop, by the table's owner.
async function brew(world, name, data) {
  const homebrew = await world.route("homebrew");
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "hazard", name, data }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.entry;
}
// A disease of the table's own: caught on a failed save of the ability
// given against DC 12, symptoms a day later, and a DC 12 Constitution save
// after each long rest.
const marshFever = (ability) => ({
  desc: "A fever of the fens.",
  hazardKind: "disease",
  disease: {
    condition: "marsh fever",
    infect: { ability, dc: 12 },
    onset: { dice: "1", unit: "days" },
    exhaustion: 1,
    rest: { ability: "con", dc: 12, onSuccess: "recover", onFail: "worsen", successes: 2 },
    summary: "DC 12; a day later a level of exhaustion; two successful rest saves cure it, a failure adds a level.",
  },
});
// The GM's afflict tool.
const afflict = (world, sheet, args) => world.invoke("afflict", { characterId: sheet.id, ...args });
// One of the SRD's diseases laid with no save and its symptoms at once. The
// d4 of its incubation is thrown all the same.
const sickWith = (world, sheet, name) => rolled(world, [3], () => afflict(world, sheet, { kind: "disease", name, save: false, symptomsNow: true }));

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);
// The saves a call stored, where it stores other rolls beside them.
const savesOf = (made) => made.filter((roll) => roll.kind === "saving_throw");
// The one save a call stored.
const saveOf = (made) => {
  const found = savesOf(made);
  assert.equal(found.length, 1, `${found.length} saves were stored: ${made.map((roll) => `${roll.kind} "${roll.detail}"`).join(", ")}`);
  return found[0];
};

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// ---- what a roll is made with, and what it is against ----

const ABILITY = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const SKILL = { arcana: "Arcana", deception: "Deception", intimidation: "Intimidation", persuasion: "Persuasion" };
// A skill or an ability as what the roll was made with: what a rule reads
// back.
const byAbility = (id) => ({ kind: "ability", key: id, name: ABILITY[id] });
const bySkill = (id) => ({ kind: "skill", key: id, name: SKILL[id] });
// The engine's own name for a disease, a madness, the weather or the road,
// by its id.
const engine = (key, name) => ({ kind: "effect", key, name });
// What a table named in its own words: a disease of its workshop, a shop.
// It has no key.
const named = (name) => ({ kind: "effect", name });
// A poison, by the name its row or its workshop entry gives it: the items'
// rows hold no poison, so it has no key.
const poison = (name) => ({ kind: "item", name });
// A carried item: the name it is carried under, and its content row as its
// key.
const item = (name, row = name) => ({ kind: "item", key: row.toLowerCase().replaceAll("-", " "), name });
// A spell, by its key.
const spell = (name) => ({ kind: "spell", key: name.toLowerCase(), name });
// A feature by the name its row gives it: it has no key.
const feature = (name) => ({ kind: "feature", name });

// ---- the same in French and in Spanish ----

// The sentences and the names added with this family, written out as the
// dictionaries key them, each held to its French and its Spanish line: a
// card that fell back on English would hold nothing of either.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
for (const [sentence, vars, french, spanish] of [
  ["{ability} save vs {source}, round {at}", { ability: "CON", source: "X", at: 2 }, "jet de sauvegarde de CON contre X, round 2", "salvación de CON contra X, asalto 2"],
  ["{ability} save vs {source}, turn {at}", { ability: "CON", source: "X", at: 2 }, "jet de sauvegarde de CON contre X, tour 2", "salvación de CON contra X, turno 2"],
  ["{ability} save vs {source}, hour {at}", { ability: "CON", source: "X", at: 9 }, "jet de sauvegarde de CON contre X, heure 9", "salvación de CON contra X, hora 9"],
  ["{ability} save vs {source}, minute {at}", { ability: "CON", source: "X", at: 11 }, "jet de sauvegarde de CON contre X, minute 11", "salvación de CON contra X, minuto 11"],
  ["{ability} save vs {source} at midnight", { ability: "CON", source: "X" }, "jet de sauvegarde de CON contre X à minuit", "salvación de CON contra X a medianoche"],
  ["daily {ability} save vs {source}", { ability: "CON", source: "X" }, "jet de sauvegarde quotidien de CON contre X", "salvación diaria de CON contra X"],
  ["daily {ability} save against the disease", { ability: "CON" }, "jet de sauvegarde quotidien de CON contre la maladie", "salvación diaria de CON contra la enfermedad"],
  ["{ability} save vs {source} after a long rest", { ability: "CON", source: "X" }, "jet de sauvegarde de CON contre X après un repos long", "salvación de CON contra X tras un descanso largo"],
  ["{ability} save after recuperating", { ability: "CON" }, "jet de sauvegarde de CON après la récupération", "salvación de CON tras recuperarse"],
  ["{ability} save on half water", { ability: "CON" }, "jet de sauvegarde de CON avec une demi-ration d’eau", "salvación de CON con media ración de agua"],
  ["{source} used again before a long rest, {name} save", { source: "X", name: "N" }, "X, nouvel usage avant un repos long, jet de sauvegarde de N", "X, nuevo uso antes de un descanso largo, salvación de N"],
  ["{name} save against {source}'s flash", { source: "X", name: "N" }, "jet de sauvegarde de N contre l’éclat de X", "salvación de N contra el destello de X"],
  ["{ability} save vs {source} (DC {dc})", { ability: "CON", source: "X", dc: 15 }, "jet de sauvegarde de CON contre X (DD 15)", "salvación de CON contra X (CD 15)"],
  ["reading a scroll of {source}", { source: "X" }, "lecture d’un parchemin de X", "lectura de un pergamino de X"],
  ["{id}, to copy {source} from a scroll into the spellbook", { id: "I", source: "X" }, "I, pour copier X d’un parchemin dans le grimoire", "I, para copiar X de un pergamino al libro de conjuros"],
  ["{source}, {name} check", { source: "X", name: "N" }, "X, test de N", "X, prueba de N"],
  ["haggling at {source} ({name})", { source: "X", name: "N" }, "marchandage à X (N)", "regateo en X (N)"],
  ["Cackle Fever", undefined, "Fièvre rieuse", "Fiebre de la risa"],
  ["Sewer Plague", undefined, "Peste des égouts", "Peste de las cloacas"],
  ["Sight Rot", undefined, "Pourriture oculaire", "Podredumbre ocular"],
  ["cackle fever", undefined, "la fièvre rieuse", "la fiebre de la risa"],
  ["cackle fever's laughter", undefined, "le rire de la fièvre rieuse", "el ataque de risa de la fiebre de la risa"],
  ["sewer plague", undefined, "la peste des égouts", "la peste de las cloacas"],
  ["madness", undefined, "la folie", "la locura"],
  ["madness's confusion", undefined, "la confusion de la folie", "la confusión de la locura"],
  ["the cold", undefined, "le froid", "el frío"],
  ["the heat", undefined, "la chaleur", "el calor"],
  ["the frigid water", undefined, "l’eau glaciale", "el agua gélida"],
  ["forced march", undefined, "la marche forcée", "la marcha forzada"],
]) {
  assert.equal(says("fr", sentence, vars), french, `the French of "${sentence}"`);
  assert.equal(says("es", sentence, vars), spanish, `the Spanish of "${sentence}"`);
}

// What a card says a roll's kind is.
const LABEL = { skill_check: "Skill check", ability_check: "Ability check", saving_throw: "Saving throw" };
// The mark of a roll made on the player's own dice.
const physicalIn = (locale) => `(${translate(locale, "physical", { context: "roll.dice" })})`;
// A card: its roller's name in front where the roll is on a sheet, the
// roll's kind, and its words in brackets, with the dice's mark after them
// where the dice were the player's own.
const cardIn = (locale, kind, sheet, words, physical = false) => `${sheet ? `${sheet.name} · ` : ""}${translate(locale, LABEL[kind])} (${words}${physical ? ` ${physicalIn(locale)}` : ""})`;

// One save held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `ability`: what it is
// rolled with; Constitution where none is given. `say`, `from`, `who`: its
// own words; "vs" where none is given. `at`: the round, the turn, the hour
// or the minute its sentence counts. `said`: the number its sentence says
// it is against. `resists`: what its resolver was told it resists.
// `worded`: the version of the words they make; the eighth where none is
// given. `sheet`: the character it is recorded for; with none it is on no
// sheet and for the GM alone. `dc`: the number it was rolled against.
// `turn`: the turn of the call that made it. `physical`: the dice were the
// player's own. `french`, `spanish`: its words on a card.
function holdsSave(roll, { before, ability = "con", say = "vs", from, who, at, said, resists, worded = WORLD_WORDS_VERSION, sheet = null, dc, turn, physical = false, french, spanish }) {
  assert.ok(roll, `no save "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "saving_throw", `${what}: its kind`);
  assert.equal(roll.detail, physical ? `${before} (physical)` : before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  const save = { say, ...(from ? { from } : {}), who, ...(at === undefined ? {} : { at }), ...(said === undefined ? {} : { dc: said }) };
  assert.deepEqual(roll.parts.used, byAbility(ability), `${what}: the ability it is rolled with`);
  assert.deepEqual(roll.parts.save, save, `${what}: the save's own words`);
  assert.equal(roll.parts.worded, worded, `${what}: the version of its words`);
  // Its parts are these and nothing more.
  assert.deepEqual(roll.parts, { used: byAbility(ability), ...(resists ? { resists } : {}), save, worded, ...(physical ? { physical: true } : {}) }, `${what}: its parts, whole`);
  // What a rule reads back of it is what its fields say.
  assert.equal(rollAbility(roll), ability, `${what}: the ability a rule reads back`);
  assert.equal(rollResists(roll), resists, `${what}: what a rule reads it resists`);
  assert.equal(rollSkill(roll), null, `${what}: a save has no skill`);
  assert.equal(roll.attacker, null, `${what}: a save has no attacker`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, sheet ? "public" : "dm", `${what}: who may see it`);
  assert.equal(roll.dc, dc, `${what}: the number it was rolled against`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, [turn], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet?.name), cardIn("fr", "saving_throw", sheet, behindFront(translate, "fr", french, roll, sheet), physical), `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet?.name), cardIn("es", "saving_throw", sheet, behindFront(translate, "es", spanish, roll, sheet), physical), `${what}: a Spanish table's card`);
  }
}

// One check held the same way. `kind`: an ability check where none is
// given. `skill`, `ability`: what it is rolled with. `check`: its own
// words, whole. Every check of the family is on its character's sheet, for
// the table, and said in a way of its own: the eighth version of the words.
function holdsCheck(roll, { before, kind = "ability_check", skill, ability, check, sheet, dc, turn, physical = false, french, spanish }) {
  assert.ok(roll, `no check "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, physical ? `${before} (physical)` : before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  const used = skill ? bySkill(skill) : byAbility(ability);
  assert.deepEqual(roll.parts, { used, check, worded: WORLD_WORDS_VERSION, ...(physical ? { physical: true } : {}) }, `${what}: its parts, whole`);
  assert.equal(rollSkill(roll), skill ?? null, `${what}: the skill a rule reads back`);
  assert.equal(rollAbility(roll), ability ?? null, `${what}: the ability a rule reads back`);
  assert.equal(roll.attacker, null, `${what}: who it names as its roller`);
  assert.equal(roll.characterId, sheet.id, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, "public", `${what}: who may see it`);
  assert.equal(roll.dc, dc, `${what}: the number it was rolled against`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, [turn], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet.name), cardIn("fr", kind, sheet, behindFront(translate, "fr", french, roll, sheet), physical), `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet.name), cardIn("es", kind, sheet, behindFront(translate, "es", spanish, roll, sheet), physical), `${what}: a Spanish table's card`);
  }
}

// ---- a disease ----

await test("a disease of the table's own caught (afflict with a disease written in the workshop): the save names the character in front and is \"vs\" the disease as its workshop entry named it, in the third version of the words, as a save against a spell is said, with the ability its entry asks; a French and a Spanish table read the disease as written", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await brew(world, "Marsh Fever", marshFever("dex"));
  // The d20 (a 2 fails DC 12). The incubation is a day flat: no die.
  const { out, made } = await rolled(world, [2], () => afflict(world, aria, { kind: "disease", name: "Marsh Fever" }));
  assert.equal(out.result.infected, "Marsh Fever");
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: DEX save vs Marsh Fever",
    ability: "dex",
    from: named("Marsh Fever"),
    who: asSheet(aria),
    resists: "disease",
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    dc: 12,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de DEX contre Marsh Fever",
    spanish: "Aria: salvación de DES contra Marsh Fever",
  });
  assert.equal(made[0].parts.worded, 3);
  assert.equal(rollCardLabel(fr, made[0], aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de DEX contre Marsh Fever)");
});

await test("a workshop disease's save after a long rest (afflict lays it with its symptoms, then take_rest): \"Aria: CON save vs Marsh Fever after a long rest\", a sentence of its own in the eighth version of the words, and a French table reads \"après un repos long\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await brew(world, "Marsh Fever", marshFever("con"));
  const laid = await rolled(world, [], () => afflict(world, aria, { kind: "disease", name: "Marsh Fever", save: false, symptomsNow: true }));
  assert.deepEqual(kinds(laid.made), []);
  // The rest's save: the d20 (a 2 fails DC 12, and adds a level).
  const { out, made } = await rolled(world, [2], () => steadySky(() => world.invoke("take_rest", { kind: "long" })));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs Marsh Fever after a long rest",
    say: "after_rest",
    from: named("Marsh Fever"),
    who: asSheet(aria),
    resists: "disease",
    sheet: aria,
    dc: 12,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre Marsh Fever après un repos long",
    spanish: "Aria: salvación de CON contra Marsh Fever tras un descanso largo",
  });
  assert.equal(made[0].parts.worded, 8);
  assert.deepEqual(out.result.afflictions, ["Aria worsens with Marsh Fever: a level of exhaustion."]);
});

await test("one of the SRD's three diseases caught (afflict Sewer Plague, Cackle Fever, Sight Rot): the save is \"vs\" the disease by the engine's own name for it, by its id, so a French table reads \"Peste des égouts\" and a Spanish one \"Peste de las cloacas\", in the eighth version of the words", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The d20 (a 2 fails DC 11), then the d4 of days until symptoms.
  const { out, made } = await rolled(world, [2, 3], () => afflict(world, aria, { kind: "disease", name: "Sewer Plague" }));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs Sewer Plague",
    from: engine("disease_sewer_plague", "Sewer Plague"),
    who: asSheet(aria),
    resists: "disease",
    sheet: aria,
    dc: 11,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre Peste des égouts",
    spanish: "Aria: salvación de CON contra Peste de las cloacas",
  });
  assert.equal(made[0].parts.worded, 8);
  // The other two, each resisted on an 18: no die of incubation follows.
  for (const [name, id, dc, french, spanish] of [
    ["Cackle Fever", "disease_cackle_fever", 10, "Fièvre rieuse", "Fiebre de la risa"],
    ["Sight Rot", "disease_sight_rot", 15, "Pourriture oculaire", "Podredumbre ocular"],
  ]) {
    const other = await rolled(world, [18], () => afflict(world, aria, { kind: "disease", name }));
    assert.equal(other.out.result.resisted, true);
    assert.deepEqual(kinds(other.made), ["saving_throw"]);
    holdsSave(other.made[0], {
      before: `Aria: CON save vs ${name}`,
      from: engine(id, name),
      who: asSheet(aria),
      resists: "disease",
      sheet: aria,
      dc,
      turn: other.out.turnId,
      french: `Aria : jet de sauvegarde de CON contre ${french}`,
      spanish: `Aria: salvación de CON contra ${spanish}`,
    });
  }
});

await test("a madness resisted (afflict madness with a save DC, by Wisdom and by Charisma): \"Aria: WIS save against madness\", the madness by the engine's own name for it, which a French table reads \"la folie\"; the save resists nothing its resolver was told", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  for (const [saveAbility, ability, before, french, spanish] of [
    [undefined, "wis", "Aria: WIS save against madness", "Aria : jet de sauvegarde de SAG contre la folie", "Aria: salvación de SAB contra la locura"],
    ["cha", "cha", "Aria: CHA save against madness", "Aria : jet de sauvegarde de CHA contre la folie", "Aria: salvación de CAR contra la locura"],
  ]) {
    // The d20 (an 18 makes DC 12: no madness, so no d100 follows).
    const { out, made } = await rolled(world, [18], () => afflict(world, aria, { kind: "madness", duration: "short", saveDc: 12, ...(saveAbility ? { saveAbility } : {}) }));
    assert.equal(out.result.resisted, true);
    assert.deepEqual(kinds(made), ["saving_throw"]);
    holdsSave(made[0], { before, ability, say: "against", from: engine("madness", "madness"), who: asSheet(aria), sheet: aria, dc: 12, turn: out.turnId, french, spanish });
  }
});

await test("cackle fever's save after a long rest (afflict Cackle Fever, then take_rest): \"Aria: CON save vs cackle fever after a long rest\", the fever in lower case as the sentence said it in passing, which a French table reads \"la fièvre rieuse\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await sickWith(world, aria, "Cackle Fever");
  // The rest's save: the d20 (a 2 fails DC 13, so no d6 lowers the DC).
  const { out, made } = await rolled(world, [2], () => steadySky(() => world.invoke("take_rest", { kind: "long" })));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs cackle fever after a long rest",
    say: "after_rest",
    from: engine("cackle_fever", "cackle fever"),
    who: asSheet(aria),
    resists: "disease",
    sheet: aria,
    dc: 13,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre la fièvre rieuse après un repos long",
    spanish: "Aria: salvación de CON contra la fiebre de la risa tras un descanso largo",
  });
});

await test("sewer plague's save after a long rest (afflict Sewer Plague, then take_rest): \"Aria: CON save vs sewer plague after a long rest\", which a French table reads \"la peste des égouts après un repos long\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await sickWith(world, aria, "Sewer Plague");
  // The rest's save: the d20 (a 2 fails DC 11, and adds a level).
  const { out, made } = await rolled(world, [2], () => steadySky(() => world.invoke("take_rest", { kind: "long" })));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs sewer plague after a long rest",
    say: "after_rest",
    from: engine("sewer_plague", "sewer plague"),
    who: asSheet(aria),
    resists: "disease",
    sheet: aria,
    dc: 11,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre la peste des égouts après un repos long",
    spanish: "Aria: salvación de CON contra la peste de las cloacas tras un descanso largo",
  });
});

await test("cackle fever's laughter under a blow (afflict Cackle Fever, then apply_damage): \"Aria: CON save vs cackle fever's laughter\", the laughter by the engine's own name for it, which a French table reads \"le rire de la fièvre rieuse\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await sickWith(world, aria, "Cackle Fever");
  // The d20 (a 2 fails DC 13), then the laughter's d10 psychic.
  const { out, made } = await rolled(world, [2, 6], () => world.invoke("apply_damage", { characterId: aria.id, amount: 5, type: "slashing", reason: "a blade" }));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs cackle fever's laughter",
    from: engine("cackle_laughter", "cackle fever's laughter"),
    who: asSheet(aria),
    resists: "disease",
    sheet: aria,
    dc: 13,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre le rire de la fièvre rieuse",
    spanish: "Aria: salvación de CON contra el ataque de risa de la fiebre de la risa",
  });
  assert.ok(world.sheet(aria.id).conditions.includes("incapacitated"), "the failed save leaves them laughing");
});

await test("a madness's confusion under a blow (afflict a long-term madness whose d100 is an 88, then apply_damage): \"Aria: WIS save against madness's confusion\", which a French table reads \"la confusion de la folie\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The table's d100 (86 to 90: confused whenever they take damage), then
  // the d10 of tens of hours.
  await rolled(world, [88, 2], () => afflict(world, aria, { kind: "madness", duration: "long" }));
  assert.deepEqual(world.sheet(aria.id).conditions, ["madness: confusion on damage"]);
  // The d20 (a 2 fails DC 15: confused for a minute).
  const { out, made } = await rolled(world, [2], () => world.invoke("apply_damage", { characterId: aria.id, amount: 5, type: "slashing", reason: "a blade" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: WIS save against madness's confusion",
    ability: "wis",
    say: "against",
    from: engine("madness_confusion", "madness's confusion"),
    who: asSheet(aria),
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de SAG contre la confusion de la folie",
    spanish: "Aria: salvación de SAB contra la confusión de la locura",
  });
  assert.ok(world.sheet(aria.id).conditions.includes("confused"));
});

// A creature whose bite leaves a disease, as the reader of a stat block
// gives the SRD's otyugh its Bite: a DC 15 Constitution save or poisoned
// until the disease is cured, the save again every 24 hours, 1d10 off the
// hit point maximum on a failure.
const DISEASED_BITE = { attacks: [{ name: "Bite", toHit: 6, damage: "2d8+3", type: "piercing", mode: "melee", reach: 5, onHit: { save: "con", dc: 15, condition: "poisoned", lasting: true, disease: { dice: "1d10" } } }] };

await test("the daily save against a disease a creature's hit left (enemy_attack with a bite that diseases, then pass_time a day): \"Aria: daily CON save against the disease\", which names no disease, and a French table reads \"jet de sauvegarde quotidien de CON contre la maladie\"", async () => {
  const { world, kit, heroes: [aria], foes: { Otyugh: otyugh } } = await table([fighter("Aria")], [{ name: "Otyugh", stats: DISEASED_BITE }]);
  kit.place(aria.id, 5, 5);
  kit.place(otyugh.id, 6, 5);
  kit.enemyTurn(otyugh.id);
  // The bite's d20, its 2d8, then the character's d20 against the disease
  // (a 2 fails DC 15).
  const bite = await rolled(world, [19, 4, 4, 2], () => world.invoke("enemy_attack", { enemyId: otyugh.id, targetCharacterId: aria.id, attack: "Bite" }));
  assert.deepEqual(kinds(bite.made), ["attack", "damage", "saving_throw"]);
  assert.ok(world.sheet(aria.id).conditions.includes("diseased (otyugh)"), `the bite left no disease: ${world.sheet(aria.id).conditions.join(", ")}`);
  await rolled(world, [], () => world.invoke("end_encounter", { outcome: "truce" }));
  // A day on: the d20 (a 3 fails DC 15), then the d10 off the maximum.
  const { out, made } = await rolled(world, [3, 7], () => pass(world, 24, "hours"));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsSave(made[0], {
    before: "Aria: daily CON save against the disease",
    say: "daily_disease",
    who: asSheet(aria),
    resists: "disease",
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde quotidien de CON contre la maladie",
    spanish: "Aria: salvación diaria de CON contra la enfermedad",
  });
});

// ---- a poison ----

await test("a poison's first save (afflict Serpent Venom, and a poison written in the workshop): \"Aria: CON save vs Serpent Venom\", the poison by its name with no key, since the items' rows hold no poison, in the third version of the words; a French and a Spanish table read the engine's poison by their own name for it and the workshop's as written", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The d20 (a 2 fails DC 11), then the venom's 3d6.
  const { out, made } = await rolled(world, [2, 4, 4, 4], () => afflict(world, aria, { kind: "poison", name: "Serpent Venom" }));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs Serpent Venom",
    from: poison("Serpent Venom"),
    who: asSheet(aria),
    resists: "poison",
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    dc: 11,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre Venin de serpent",
    spanish: "Aria: salvación de CON contra Ponzoña de serpiente",
  });
  assert.equal(made[0].parts.worded, 3);
  assert.equal("key" in made[0].parts.save.from, false, "a poison has a key");

  await brew(world, "Nightshade", { desc: "A bitter tincture.", hazardKind: "poison", poison: { type: "ingested", dc: 14, damage: "2d8", conditions: ["poisoned"], minutes: 60, summary: "DC 14 CON: 2d8 poison and poisoned for an hour." } });
  // The d20 (a 5 fails DC 14), then the 2d8.
  const own = await rolled(world, [5, 4, 4], () => afflict(world, aria, { kind: "poison", name: "Nightshade" }));
  holdsSave(saveOf(own.made), {
    before: "Aria: CON save vs Nightshade",
    from: poison("Nightshade"),
    who: asSheet(aria),
    resists: "poison",
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    dc: 14,
    turn: own.out.turnId,
    french: "Aria : jet de sauvegarde de CON contre Nightshade",
  });
});

await test("Burnt Othur Fumes, round by round (afflict Burnt Othur Fumes): the first save is said as any poison's, and each one after it counts its round, \"Aria: CON save vs Burnt Othur Fumes, round 2\", the round a field, in the eighth version of the words; a French table reads \"round 2\" and a Spanish one \"asalto 2\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The first d20 (an 18 makes DC 13: the first of three successes), round
  // 2's (an 18), round 3's (a 2 fails, and the fumes' d6 follows), round 4's
  // (an 18: the third success).
  const { out, made } = await rolled(world, [18, 18, 2, 3, 18], () => afflict(world, aria, { kind: "poison", name: "Burnt Othur Fumes" }));
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw", "saving_throw", "custom", "saving_throw"]);
  const [first, ...later] = savesOf(made);
  const fumes = { from: poison("Burnt Othur Fumes"), who: asSheet(aria), resists: "poison", sheet: aria, dc: 13, turn: out.turnId };
  holdsSave(first, { ...fumes, before: "Aria: CON save vs Burnt Othur Fumes", worded: CAST_WORDS_VERSION, french: "Aria : jet de sauvegarde de CON contre Fumées d’othur" });
  holdsSave(later[0], {
    ...fumes,
    before: "Aria: CON save vs Burnt Othur Fumes, round 2",
    say: "at_round",
    at: 2,
    french: "Aria : jet de sauvegarde de CON contre Fumées d’othur, round 2",
    spanish: "Aria: salvación de CON contra Vapores de othur quemado, asalto 2",
  });
  holdsSave(later[1], { ...fumes, before: "Aria: CON save vs Burnt Othur Fumes, round 3", say: "at_round", at: 3, french: "Aria : jet de sauvegarde de CON contre Fumées d’othur, round 3" });
  holdsSave(later[2], { ...fumes, before: "Aria: CON save vs Burnt Othur Fumes, round 4", say: "at_round", at: 4, french: "Aria : jet de sauvegarde de CON contre Fumées d’othur, round 4" });
  assert.equal(later[0].parts.worded, 8);
});

await test("Midnight Tears at midnight (afflict Midnight Tears in the morning, then pass_time past midnight): \"Aria: CON save vs Midnight Tears at midnight\", which a French table reads \"à minuit\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await morning(world);
  // Nothing until midnight: no die.
  const drunk = await rolled(world, [], () => afflict(world, aria, { kind: "poison", name: "Midnight Tears" }));
  assert.deepEqual(kinds(drunk.made), []);
  // Nineteen hours on: the d20 (a 2 fails DC 17), then the 9d6.
  const { out, made } = await rolled(world, [2, ...new Array(9).fill(1)], () => pass(world, 19, "hours"));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsSave(made[0], {
    before: "Aria: CON save vs Midnight Tears at midnight",
    say: "at_midnight",
    from: poison("Midnight Tears"),
    who: asSheet(aria),
    resists: "poison",
    sheet: aria,
    dc: 17,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON contre Larmes de minuit à minuit",
    spanish: "Aria: salvación de CON contra Lágrimas de medianoche a medianoche",
  });
});

await test("Pale Tincture, day by day (afflict Pale Tincture, then pass_time a day in two halves): the first save is said as any poison's, and the one a day later is \"Aria: daily CON save vs Pale Tincture\", which a French table reads \"jet de sauvegarde quotidien de CON contre Teinture pâle\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await morning(world);
  // The d20 (a 2 fails DC 16), then the tincture's d6.
  const first = await rolled(world, [2, 3], () => afflict(world, aria, { kind: "poison", name: "Pale Tincture" }));
  holdsSave(saveOf(first.made), {
    before: "Aria: CON save vs Pale Tincture",
    from: poison("Pale Tincture"),
    who: asSheet(aria),
    resists: "poison",
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    dc: 16,
    turn: first.out.turnId,
    french: "Aria : jet de sauvegarde de CON contre Teinture pâle",
  });
  // Half a day at a time: a whole day waited out ends in a night's long
  // rest. The first half rolls nothing.
  const half = await rolled(world, [], () => pass(world, 12, "hours"));
  assert.deepEqual(kinds(half.made), []);
  // The day is up: the d20 (a 2 fails), then the d6.
  const { out, made } = await rolled(world, [2, 3], () => pass(world, 12, "hours"));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsSave(made[0], {
    before: "Aria: daily CON save vs Pale Tincture",
    say: "daily",
    from: poison("Pale Tincture"),
    who: asSheet(aria),
    resists: "poison",
    sheet: aria,
    dc: 16,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde quotidien de CON contre Teinture pâle",
    spanish: "Aria: salvación diaria de CON contra Tintura pálida",
  });
});

// A Potion of Poison drunk to its end: the 3d6 at once, the drinker's d20 (a
// 2 fails DC 13), then turn by turn the dice left (3d6, 2d6, 1d6), each
// followed by a d20 that makes the save (an 18) and takes a die away.
const POISONED_DRAUGHT = [3, 3, 3, 2, 2, 2, 2, 18, 2, 2, 18, 2, 18];

await test("a Potion of Poison drunk (use_item Potion of Poison): the first save is \"vs\" the potion, an item by its row as its key, which makes the eighth version of the words though the sentence is a cast's, and each turn's save counts its turn, \"Aria: CON save vs Potion of Poison, turn 1\"; a French table reads the potion by its French name, \"Potion toxique\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { equipment: [{ name: "Potion of Poison", qty: 1 }] })]);
  const { out, made } = await rolled(world, POISONED_DRAUGHT, () => world.invoke("use_item", { characterId: aria.id, item: "Potion of Poison" }));
  assert.deepEqual(kinds(made), ["damage", "saving_throw", "damage", "saving_throw", "damage", "saving_throw", "damage", "saving_throw"]);
  const [first, ...turns] = savesOf(made);
  const potion = { from: item("Potion of Poison"), who: asSheet(aria), sheet: aria, dc: 13, turn: out.turnId };
  holdsSave(first, {
    ...potion,
    before: "Aria: CON save vs Potion of Poison",
    french: "Aria : jet de sauvegarde de CON contre Potion toxique",
    spanish: "Aria: salvación de CON contra Potion of Poison",
  });
  assert.deepEqual(first.parts.save.from, { kind: "item", key: "potion of poison", name: "Potion of Poison" });
  assert.equal(first.parts.worded, 8);
  holdsSave(turns[0], {
    ...potion,
    before: "Aria: CON save vs Potion of Poison, turn 1",
    say: "at_turn",
    at: 1,
    french: "Aria : jet de sauvegarde de CON contre Potion toxique, tour 1",
    spanish: "Aria: salvación de CON contra Potion of Poison, turno 1",
  });
  holdsSave(turns[1], { ...potion, before: "Aria: CON save vs Potion of Poison, turn 2", say: "at_turn", at: 2, french: "Aria : jet de sauvegarde de CON contre Potion toxique, tour 2" });
  holdsSave(turns[2], { ...potion, before: "Aria: CON save vs Potion of Poison, turn 3", say: "at_turn", at: 3, french: "Aria : jet de sauvegarde de CON contre Potion toxique, tour 3" });
  assert.equal(rollCardLabel(fr, turns[0], aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de CON contre Potion toxique, tour 1)");
});

await test("the same potion carried under another name than its row's (use_item on a line named \"Murky Draught\" that says it is a Potion of Poison): the saves store the name as carried, with the row as the item's key, so the first is in the eighth version of the words too, and a French table reads the name as written", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { equipment: [{ name: "Murky Draught", srdName: "Potion of Poison", qty: 1 }] })]);
  const { out, made } = await rolled(world, POISONED_DRAUGHT, () => world.invoke("use_item", { characterId: aria.id, item: "Murky Draught" }));
  const [first, turn1] = savesOf(made);
  const draught = { from: item("Murky Draught", "Potion of Poison"), who: asSheet(aria), sheet: aria, dc: 13, turn: out.turnId };
  holdsSave(first, { ...draught, before: "Aria: CON save vs Murky Draught", french: "Aria : jet de sauvegarde de CON contre Murky Draught", spanish: "Aria: salvación de CON contra Murky Draught" });
  assert.deepEqual(first.parts.save.from, { kind: "item", key: "potion of poison", name: "Murky Draught" });
  assert.equal(first.parts.worded, 8);
  holdsSave(turn1, { ...draught, before: "Aria: CON save vs Murky Draught, turn 1", say: "at_turn", at: 1, french: "Aria : jet de sauvegarde de CON contre Murky Draught, tour 1" });
});

// ---- the weather and the road ----

await test("three days recuperating (downtime, activity recuperating): \"Aria: CON save after recuperating\", which is against nothing named and resists nothing, and a French table reads \"après la récupération\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await morning(world);
  // Three days are one save: the d20 (a 15 makes DC 15).
  const { out, made } = await rolled(world, [15], () => steadySky(() => world.invoke("downtime", { days: 3, characterId: aria.id, activity: "recuperating" })));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CON save after recuperating",
    say: "recuperating",
    who: asSheet(aria),
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON après la récupération",
    spanish: "Aria: salvación de CON tras recuperarse",
  });
  assert.ok(world.sheet(aria.id).conditions.includes("recuperated"));
});

// The variant rules, each off but the supplies a day asks for.
const SUPPLIES = { flanking: false, criticalFumbles: false, encumbrance: false, lingeringInjuries: false, powerfulCritical: false, criticalDamageMods: false, ammunition: false, restVariant: "standard", supplies: true };

await test("a day on half the water (pass_time with water half, on a table that counts supplies, until the next dawn): \"Aria: CON save on half water\", which resists exhaustion, and a French table reads \"avec une demi-ration d’eau\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { equipment: [{ name: "Rations (1 day)", qty: 4 }, { name: "Waterskin", qty: 1 }] })], [], { gameSettings: { variantRules: SUPPLIES } });
  await morning(world);
  // Half a day at a time: a whole day waited out ends in a night's long
  // rest. No dawn comes in the first half.
  const dusk = await rolled(world, [], () => pass(world, 12, "hours", { water: "half" }));
  assert.deepEqual(kinds(dusk.made), []);
  // The dawn: the d20 (a 5 fails DC 15).
  const { out, made } = await rolled(world, [5], () => pass(world, 12, "hours"));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CON save on half water",
    say: "half_water",
    who: asSheet(aria),
    resists: "exhaustion",
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON avec une demi-ration d’eau",
    spanish: "Aria: salvación de CON con media ración de agua",
  });
  assert.equal(world.sheet(aria.id).exhaustion, 1);
});

await test("the cold and the heat, hour by hour (apply_hazard extreme_cold and extreme_heat for two hours): \"Aria: CON save vs the cold, hour 1\", the weather by the engine's own name for it and the hour a field; a French table reads \"contre le froid, heure 1\" and \"contre la chaleur\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // Each hour's d20: a 2 fails DC 10, an 18 makes it.
  const cold = await rolled(world, [2, 18], () => world.invoke("apply_hazard", { type: "extreme_cold", characterIds: [aria.id], hours: 2, reason: "the pass" }));
  assert.deepEqual(kinds(cold.made), ["saving_throw", "saving_throw"]);
  const freezing = { say: "at_hour", from: engine("the_cold", "the cold"), who: asSheet(aria), sheet: aria, dc: 10, turn: cold.out.turnId };
  holdsSave(cold.made[0], {
    ...freezing,
    before: "Aria: CON save vs the cold, hour 1",
    at: 1,
    french: "Aria : jet de sauvegarde de CON contre le froid, heure 1",
    spanish: "Aria: salvación de CON contra el frío, hora 1",
  });
  holdsSave(cold.made[1], { ...freezing, before: "Aria: CON save vs the cold, hour 2", at: 2, french: "Aria : jet de sauvegarde de CON contre le froid, heure 2" });
  assert.equal(cold.made[0].parts.worded, 8);

  // The heat's DC is 5 for the first hour and one higher each hour after.
  const heat = await rolled(world, [2, 18], () => world.invoke("apply_hazard", { type: "extreme_heat", characterIds: [aria.id], hours: 2, reason: "the dunes" }));
  assert.deepEqual(kinds(heat.made), ["saving_throw", "saving_throw"]);
  const burning = { say: "at_hour", from: engine("the_heat", "the heat"), who: asSheet(aria), sheet: aria, turn: heat.out.turnId };
  holdsSave(heat.made[0], {
    ...burning,
    before: "Aria: CON save vs the heat, hour 1",
    at: 1,
    dc: 5,
    french: "Aria : jet de sauvegarde de CON contre la chaleur, heure 1",
    spanish: "Aria: salvación de CON contra el calor, hora 1",
  });
  holdsSave(heat.made[1], { ...burning, before: "Aria: CON save vs the heat, hour 2", at: 2, dc: 6, french: "Aria : jet de sauvegarde de CON contre la chaleur, heure 2" });
});

await test("frigid water, minute by minute (apply_hazard frigid_water for twelve minutes, Constitution 10): the saves count the minutes past the ten that are free, \"Aria: CON save vs the frigid water, minute 11\", which a French table reads \"contre l’eau glaciale, minute 11\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The eleventh minute's d20 (a 2 fails DC 10), then the twelfth's.
  const { out, made } = await rolled(world, [2, 18], () => world.invoke("apply_hazard", { type: "frigid_water", characterIds: [aria.id], minutes: 12, reason: "the lake" }));
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw"]);
  const water = { say: "at_minute", from: engine("frigid_water", "the frigid water"), who: asSheet(aria), sheet: aria, dc: 10, turn: out.turnId };
  holdsSave(made[0], {
    ...water,
    before: "Aria: CON save vs the frigid water, minute 11",
    at: 11,
    french: "Aria : jet de sauvegarde de CON contre l’eau glaciale, minute 11",
    spanish: "Aria: salvación de CON contra el agua gélida, minuto 11",
  });
  holdsSave(made[1], { ...water, before: "Aria: CON save vs the frigid water, minute 12", at: 12, french: "Aria : jet de sauvegarde de CON contre l’eau glaciale, minute 12" });
});

await test("a forced march (travel for ten hours at a normal pace): the saves count the hours of the day's march, \"Aria: CON save vs forced march, hour 9\", against 11 and then 12, and a French table reads \"contre la marche forcée, heure 9\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // Setting out at six, so no dawn comes on the road.
  await morning(world);
  // The ninth hour's d20 (an 18 makes DC 11), then the tenth's (a 2 fails
  // DC 12): a ninth hour failed halts the march before the tenth.
  const { out, made } = await rolled(world, [18, 2], () => steadySky(() => world.invoke("travel", { hours: 10, pace: "normal", characterIds: [aria.id] })));
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw"]);
  const march = { say: "at_hour", from: engine("forced_march", "forced march"), who: asSheet(aria), sheet: aria, turn: out.turnId };
  holdsSave(made[0], {
    ...march,
    before: "Aria: CON save vs forced march, hour 9",
    at: 9,
    dc: 11,
    french: "Aria : jet de sauvegarde de CON contre la marche forcée, heure 9",
    spanish: "Aria: salvación de CON contra la marcha forzada, hora 9",
  });
  holdsSave(made[1], { ...march, before: "Aria: CON save vs forced march, hour 10", at: 10, dc: 12, french: "Aria : jet de sauvegarde de CON contre la marche forcée, heure 10" });
});

// ---- an item ----

// A ring worn and attuned.
const worn = (row) => ({ qty: 1, equipped: true, attuned: true, ...row });

await test("a Ring of X-ray Vision used again before a long rest (use_item twice): the second use asks \"Aria: Ring of X-ray Vision used again before a long rest, Constitution save\", the ring in front of the save and the ability by its whole name, which a French table reads with the ring's French name; a ring carried under another name stores that name and reads as written", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria", { equipment: [worn({ name: "Ring of X-ray Vision" })] }), fighter("Borin", { equipment: [worn({ name: "Grandmother's Ring", srdName: "Ring of X-ray Vision" })] })]);
  const use = (who, name) => world.invoke("use_item", { characterId: who.id, item: name });
  // The first use is free: no die.
  const first = await rolled(world, [], () => use(aria, "Ring of X-ray Vision"));
  assert.deepEqual(kinds(first.made), []);
  // The second: the d20 (a 5 fails DC 15, a level of exhaustion).
  const { out, made } = await rolled(world, [5], () => use(aria, "Ring of X-ray Vision"));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: Ring of X-ray Vision used again before a long rest, Constitution save",
    say: "used_again",
    from: item("Ring of X-ray Vision"),
    who: asSheet(aria),
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : Anneau de rayons X, nouvel usage avant un repos long, jet de sauvegarde de Constitution",
    spanish: "Aria: Ring of X-ray Vision, nuevo uso antes de un descanso largo, salvación de Constitución",
  });
  assert.deepEqual(made[0].parts.save.from, { kind: "item", key: "ring of x ray vision", name: "Ring of X-ray Vision" });
  assert.equal(world.sheet(aria.id).exhaustion, 1);

  await rolled(world, [], () => use(borin, "Grandmother's Ring"));
  const other = await rolled(world, [5], () => use(borin, "Grandmother's Ring"));
  assert.deepEqual(kinds(other.made), ["saving_throw"]);
  holdsSave(other.made[0], {
    before: "Borin: Grandmother's Ring used again before a long rest, Constitution save",
    say: "used_again",
    from: item("Grandmother's Ring", "Ring of X-ray Vision"),
    who: asSheet(borin),
    sheet: borin,
    dc: 15,
    turn: other.out.turnId,
    french: "Borin : Grandmother's Ring, nouvel usage avant un repos long, jet de sauvegarde de Constitution",
    spanish: "Borin: Grandmother's Ring, nuevo uso antes de un descanso largo, salvación de Constitución",
  });
  assert.deepEqual(other.made[0].parts.save.from, { kind: "item", key: "ring of x ray vision", name: "Grandmother's Ring" });
});

// A magic item as the workshop writes one: a single use between long rests,
// and a DC 15 Constitution save for each use past it, as the published ring
// asks.
const ONE_USE = { itemKind: "magic_item", requiresAttunement: true, charges: { max: 1, regain: "all", regainOn: "long_rest", unit: "use", overuseSave: { ability: "con", dc: 15 } } };

await test("an item of the table's workshop that asks the same save (a magic item written in the workshop, carried and used twice with use_item): its line is the workshop entry's and no published row, so the save's item has no key, and a French and a Spanish table read its name as written", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  const homebrew = await world.route("homebrew");
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "item", name: "Seer's Lens", data: ONE_USE }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  // The line names its entry by its slug, as a line picked from the
  // workshop's shelf does. The entry's block is laid on the line when the
  // sheet is read; one more write derives what follows from it, as every GM
  // tool does.
  world.patch(aria.id, { equipment: [worn({ name: "Seer's Lens", slug: `homebrew:${body.entry.id}` })] });
  world.patch(aria.id, {});
  const [line] = world.sheet(aria.id).equipment;
  assert.equal(String(line.slug).startsWith("homebrew:"), true, `the line is not the workshop entry's: ${JSON.stringify(line)}`);
  const use = () => world.invoke("use_item", { characterId: aria.id, item: "Seer's Lens" });
  const first = await rolled(world, [], use);
  assert.deepEqual(kinds(first.made), []);
  // The second use's d20 (a 5 fails DC 15).
  const { out, made } = await rolled(world, [5], use);
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: Seer's Lens used again before a long rest, Constitution save",
    say: "used_again",
    from: { kind: "item", name: "Seer's Lens" },
    who: asSheet(aria),
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : Seer's Lens, nouvel usage avant un repos long, jet de sauvegarde de Constitution",
    spanish: "Aria: Seer's Lens, nuevo uso antes de un descanso largo, salvación de Constitución",
  });
  assert.equal("key" in made[0].parts.save.from, false, "a workshop entry's line has a published row's key");
});

// An artificer of 6th level, Intelligence 18: a spell save DC of 15.
const artificer = (name, equipment) => ({ name, class: "artificer", level: 6, maxHp: 300, abilities: { int: 18 }, proficiencies: TRAINED, equipment, spellcasting: { ability: "int", slots: slotsOf([4, 2]), prepared: [], known: [], cantrips: [] } });
// The artificer with a Radiant Weapon laid in the weapon given, in a fight
// with the creatures named. The infusion is known by a feature set on the
// sheet, as the builder writes a player's pick; it is laid by Infuse Item
// before the fight, which refuses one once a fight is on; and its line is
// marked attuned by hand, since attuning takes a short rest.
async function radiant(row, creatures) {
  const staged = await table([artificer("Aria", [row])]);
  const { world, heroes: [aria] } = staged;
  world.patch(aria.id, { features: [...world.sheet(aria.id).features, { name: "Infusion: Radiant Weapon", source: "choice" }] });
  const laid = await rolled(world, [], () => world.invoke("use_resource", { characterId: aria.id, resource: "Infuse Item", variant: "Radiant Weapon", item: row.name }));
  assert.equal(laid.out.result.infused, "Radiant Weapon");
  world.patch(aria.id, { equipment: world.sheet(aria.id).equipment.map((entry) => (entry.infusion ? { ...entry, attuned: true } : entry)) });
  return { ...staged, foes: await fight(staged, creatures) };
}
// A creature's club on a character: the d20 (a 16 is 20 with its +4, through
// AC 12), then the club's d6.
const club = (world, enemy, target) => rolled(world, [16, 4], () => world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: target.id }));

await test("the flash of an artificer's Radiant Weapon (enemy_attack hits the artificer, then use_reaction Radiant Weapon): the attacker's save says its ability by its whole name and the weapon whose flash it is, \"Goblin: Constitution save against Mace's flash\", on no sheet and for the GM, and a French table reads the weapon by its French name; a weapon carried under another name stores that name and reads as written", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await radiant({ name: "Mace", qty: 1, equipped: true }, [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await club(world, goblin, aria);
  // The goblin's d20 (a 1 and its +1 fail DC 15: blinded).
  const { out, made } = await rolled(world, [1], () => world.invoke("use_reaction", { characterId: aria.id, feature: "Radiant Weapon" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Goblin: Constitution save against Mace's flash",
    say: "flash",
    from: item("Mace"),
    who: asEnemy(goblin),
    dc: 15,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de Constitution contre l’éclat de Masse d’armes",
    spanish: "Goblin: salvación de Constitución contra el destello de Mace",
  });
  assert.equal(rollCardLabel(fr, made[0], undefined), "Jet de sauvegarde (Goblin : jet de sauvegarde de Constitution contre l’éclat de Masse d’armes)");
  assert.ok(kit.enemy(goblin.id).conditions.includes("blinded"));

  const renamed = await radiant({ name: "Dawnbreaker", srdName: "Mace", qty: 1, equipped: true }, [{ name: "Goblin" }]);
  renamed.kit.place(renamed.heroes[0].id, 5, 5);
  renamed.kit.place(renamed.foes.Goblin.id, 5, 6);
  await club(renamed.world, renamed.foes.Goblin, renamed.heroes[0]);
  const flash = await rolled(renamed.world, [1], () => renamed.world.invoke("use_reaction", { characterId: renamed.heroes[0].id, feature: "Radiant Weapon" }));
  assert.deepEqual(kinds(flash.made), ["saving_throw"]);
  holdsSave(flash.made[0], {
    before: "Goblin: Constitution save against Dawnbreaker's flash",
    say: "flash",
    from: item("Dawnbreaker", "Mace"),
    who: asEnemy(renamed.foes.Goblin),
    dc: 15,
    turn: flash.out.turnId,
    french: "Goblin : jet de sauvegarde de Constitution contre l’éclat de Dawnbreaker",
    spanish: "Goblin: salvación de Constitución contra el destello de Dawnbreaker",
  });
  assert.deepEqual(flash.made[0].parts.save.from, { kind: "item", key: "mace", name: "Dawnbreaker" });
});

// A fighter attuned to a Sword of Wounding.
const wounder = (name) => fighter(name, { equipment: [{ name: "Sword of Wounding", qty: 1, equipped: true, attuned: true }] });
// The sword's hit: the d20, then its d8. It leaves one wound.
const wound = (world, hero, enemy) => rolled(world, [15, 4], () => world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: enemy.id, weapon: "Sword of Wounding" }));

await test("the wounds of a Sword of Wounding as its creature's turn starts (pc_attack with the sword, then end_turn): \"Goblin: CON save vs Sword of Wounding (DC 15)\", the number it is against a field of its sentence, on no sheet and for the GM, and a French table reads the sword by its French name and \"(DD 15)\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([wounder("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await wound(world, aria, goblin);
  assert.ok(kit.enemy(goblin.id).conditions.includes("sword wound"));
  // The goblin's turn starts: the wound's d4, then its d20 (a 5 and its +1
  // fail DC 15).
  const { made } = await rolled(world, [3, 5], () => world.invoke("end_turn", { characterId: aria.id }));
  assert.deepEqual(kinds(made), ["custom", "saving_throw"]);
  holdsSave(made[1], {
    before: "Goblin: CON save vs Sword of Wounding (DC 15)",
    say: "vs_dc",
    from: item("Sword of Wounding"),
    who: asEnemy(goblin),
    said: 15,
    dc: 15,
    french: "Goblin : jet de sauvegarde de CON contre Épée mordante (DD 15)",
    spanish: "Goblin: salvación de CON contra Sword of Wounding (CD 15)",
  });
  assert.deepEqual(made[1].parts.save.from, { kind: "item", key: "sword of wounding", name: "Sword of Wounding" });
  // The save is kept on a short turn of its own, as the hooks of a turn's
  // start keep theirs.
  assert.equal(rollHomes(made[1].id).turns.length, 1, "the save is on one turn");
  assert.equal(rollCardLabel(fr, made[1], undefined), "Jet de sauvegarde (Goblin : jet de sauvegarde de CON contre Épée mordante (DD 15))");
  assert.ok(kit.enemy(goblin.id).conditions.includes("sword wound"), "the failed save leaves the wound open");
});

// ---- a scroll, an amulet and a shop ----

await test("a scroll read above the reader's own slots (use_item on a scroll of Disintegrate by a wizard of 5th level): \"Aria: reading a scroll of Disintegrate\", the spell by its key, so a French table reads \"lecture d’un parchemin de Désintégration\", with the casting ability a rule reads back in its field", async () => {
  const { world, heroes: [aria] } = await table([wizard("Aria", { equipment: [scroll("Disintegrate")] })]);
  // The d20 (a 2 and Intelligence's +3 fail DC 16: the scroll is lost).
  const { out, made } = await rolled(world, [2], () => world.invoke("use_item", { characterId: aria.id, item: "Spell Scroll (Disintegrate)", spell: "Disintegrate" }));
  assert.equal(out.result.spellCast, false);
  assert.deepEqual(kinds(made), ["ability_check"]);
  holdsCheck(made[0], {
    before: "Aria: reading a scroll of Disintegrate",
    ability: "int",
    check: { say: "read_scroll", from: spell("Disintegrate"), who: asSheet(aria) },
    sheet: aria,
    dc: 16,
    turn: out.turnId,
    french: "Aria : lecture d’un parchemin de Désintégration",
    spanish: "Aria: lectura de un pergamino de Disintegrate",
  });
  assert.equal(made[0].parts.worded, 8);
  assert.equal(rollCardLabel(fr, made[0], aria.name), "Aria · Test de caractéristique (lecture d’un parchemin de Désintégration)");
});

await test("a scroll copied into a spellbook (learn_spell from a scroll): \"arcana, to copy See Invisibility from a scroll into the spellbook\", which names nobody in front and opens with the skill's id, and a French table reads the skill and the spell in French", async () => {
  const { world, heroes: [aria] } = await table([wizard("Aria", { gold: 300, equipment: [scroll("See Invisibility")] })]);
  // The d20 (a 9 and its +3 meet DC 12).
  const { out, made } = await rolled(world, [9], () => world.invoke("learn_spell", { characterId: aria.id, action: "add", spell: "See Invisibility", from: "scroll" }));
  assert.equal(out.result.learned, "See Invisibility");
  assert.deepEqual(kinds(made), ["skill_check"]);
  holdsCheck(made[0], {
    before: "arcana, to copy See Invisibility from a scroll into the spellbook",
    kind: "skill_check",
    skill: "arcana",
    check: { say: "copy_scroll", from: spell("See Invisibility") },
    sheet: aria,
    dc: 12,
    turn: out.turnId,
    french: "Arcanes, pour copier Détection de l’invisibilité d’un parchemin dans le grimoire",
    spanish: "Arcana, para copiar See Invisibility de un pergamino al libro de conjuros",
  });
  assert.equal(rollCardLabel(fr, made[0], aria.name), "Aria · Test de compétence (Arcanes, pour copier Détection de l’invisibilité d’un parchemin dans le grimoire)");
});

await test("the check an Amulet of the Planes waits on (use_item Amulet of the Planes): \"Aria: Amulet of the Planes, Intelligence check\", the amulet an item by its row and the ability by its whole name, which a French table reads \"Amulette des plans, test de Intelligence\"; an amulet carried under another name stores that name and reads as written", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria", { equipment: [worn({ name: "Amulet of the Planes" })] }), fighter("Borin", { equipment: [worn({ name: "The Wanderer's Eye", srdName: "Amulet of the Planes" })] })]);
  // The d20 (a 4 fails DC 15: no plane shift).
  const { out, made } = await rolled(world, [4], () => world.invoke("use_item", { characterId: aria.id, item: "Amulet of the Planes" }));
  assert.equal(out.result.spellCast, false);
  assert.deepEqual(kinds(made), ["ability_check"]);
  holdsCheck(made[0], {
    before: "Aria: Amulet of the Planes, Intelligence check",
    ability: "int",
    check: { say: "item_check", from: item("Amulet of the Planes"), who: asSheet(aria) },
    sheet: aria,
    dc: 15,
    turn: out.turnId,
    french: "Aria : Amulette des plans, test de Intelligence",
    spanish: "Aria: Amulet of the Planes, prueba de Inteligencia",
  });
  assert.deepEqual(made[0].parts.check.from, { kind: "item", key: "amulet of the planes", name: "Amulet of the Planes" });

  const other = await rolled(world, [4], () => world.invoke("use_item", { characterId: borin.id, item: "The Wanderer's Eye" }));
  assert.deepEqual(kinds(other.made), ["ability_check"]);
  holdsCheck(other.made[0], {
    before: "Borin: The Wanderer's Eye, Intelligence check",
    ability: "int",
    check: { say: "item_check", from: item("The Wanderer's Eye", "Amulet of the Planes"), who: asSheet(borin) },
    sheet: borin,
    dc: 15,
    turn: other.out.turnId,
    french: "Borin : The Wanderer's Eye, test de Intelligence",
    spanish: "Borin: The Wanderer's Eye, prueba de Inteligencia",
  });
});

await test("a price haggled over (open_shop, then haggle by Persuasion, by Intimidation and by Deception): \"Aria: haggling at The Brass Scale (Persuasion)\", the shop as its table named it and the skill by the name a sheet shows, so a French table reads \"marchandage à The Brass Scale (Tromperie)\"", async () => {
  const { world, heroes: [aria, borin, cato] } = await table([fighter("Aria"), fighter("Borin"), fighter("Cato")]);
  const opened = await rolled(world, [], () => world.invoke("open_shop", { name: "The Brass Scale", kind: "general", size: "town" }));
  assert.deepEqual(kinds(opened.made), []);
  for (const [who, skill, before, french, spanish] of [
    [aria, undefined, "Aria: haggling at The Brass Scale (Persuasion)", "Aria : marchandage à The Brass Scale (Persuasion)", "Aria: regateo en The Brass Scale (Persuasion)"],
    [borin, "intimidation", "Borin: haggling at The Brass Scale (Intimidation)", "Borin : marchandage à The Brass Scale (Intimidation)", "Borin: regateo en The Brass Scale (Intimidation)"],
    [cato, "deception", "Cato: haggling at The Brass Scale (Deception)", "Cato : marchandage à The Brass Scale (Tromperie)", "Cato: regateo en The Brass Scale (Deception)"],
  ]) {
    // The d20 (an 18 makes a town's DC 13).
    const { out, made } = await rolled(world, [18], () => world.invoke("haggle", { characterId: who.id, shop: "The Brass Scale", ...(skill ? { skill } : {}) }));
    assert.equal(out.result.success, true);
    assert.deepEqual(kinds(made), ["skill_check"]);
    holdsCheck(made[0], {
      before,
      kind: "skill_check",
      skill: skill ?? "persuasion",
      check: { say: "haggle", from: named("The Brass Scale"), who: asSheet(who) },
      sheet: who,
      dc: 13,
      turn: out.turnId,
      french,
      spanish,
    });
    assert.equal(made[0].parts.worded, 8);
  }
});

// ---- the readers of stored rolls ----

await test("a failed save of the world's rolled again by a feature (afflict Serpent Venom fails, then use_resource Indomitable; apply_hazard extreme_cold fails its second hour, then Indomitable): the reroll finds the failed save by the ability in its fields, is against the same number, and keeps what the save resisted, poison for the venom and nothing for the cold", async () => {
  const venom = await table([fighter("Aria", { level: 9 })]);
  // The d20 (a 2 fails DC 11), then the venom's 3d6.
  const bitten = await rolled(venom.world, [2, 4, 4, 4], () => afflict(venom.world, venom.heroes[0], { kind: "poison", name: "Serpent Venom" }));
  assert.deepEqual([rollAbility(saveOf(bitten.made)), rollResists(saveOf(bitten.made))], ["con", "poison"]);
  // The reroll's d20 (a 4 fails again).
  const again = await rolled(venom.world, [4], () => venom.world.invoke("use_resource", { characterId: venom.heroes[0].id, resource: "Indomitable" }), { keep: true });
  assert.equal(again.out.result.indomitable, "The reroll fails too (CON 4 vs DC 11); the failure stands.");
  assert.deepEqual(kinds(again.made), ["saving_throw"]);
  holdsSave(again.made[0], {
    before: "Aria: CON save, Indomitable reroll",
    say: "rerolled",
    from: feature("Indomitable"),
    who: asSheet(venom.heroes[0]),
    resists: "poison",
    worded: FEATURE_WORDS_VERSION,
    sheet: venom.heroes[0],
    dc: 11,
    turn: again.out.turnId,
    french: "Aria : jet de sauvegarde de CON, relance de Inflexible",
  });

  const { world, heroes: [aria] } = await table([fighter("Aria", { level: 9 })]);
  // The first hour's d20 makes DC 10, the second's fails it: the save
  // failed last is the second hour's.
  const cold = await rolled(world, [18, 2], () => world.invoke("apply_hazard", { type: "extreme_cold", characterIds: [aria.id], hours: 2, reason: "the pass" }));
  assert.deepEqual(cold.made.map((roll) => [roll.detail, rollAbility(roll), rollResists(roll)]), [["Aria: CON save vs the cold, hour 1", "con", undefined], ["Aria: CON save vs the cold, hour 2", "con", undefined]]);
  // The reroll's d20 (a 19 makes it).
  const { out, made } = await rolled(world, [19], () => world.invoke("use_resource", { characterId: aria.id, resource: "Indomitable" }), { keep: true });
  assert.equal(out.result.indomitable.startsWith("The reroll succeeds (CON 19 vs DC 10)"), true, out.result.indomitable);
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: "Aria: CON save, Indomitable reroll",
    say: "rerolled",
    from: feature("Indomitable"),
    who: asSheet(aria),
    worded: FEATURE_WORDS_VERSION,
    sheet: aria,
    dc: 10,
    turn: out.turnId,
    french: "Aria : jet de sauvegarde de CON, relance de Inflexible",
  });
});

await test("Lucky Footwork's reader and a disease's Dexterity save that waits on its card (afflict with a workshop disease caught on a Dexterity save, 3 short): the save waits on a card whose sentence is the one the site wrote before, the reader finds the save's ability in the card's fields and offers the d4, and the roll that lands from the card is the same save", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { race: "rabbitfolk" })]);
  // The suite's sheet takes no trait from its race: the trait is set on it.
  world.patch(aria.id, { features: [...world.sheet(aria.id).features.filter((entry) => entry.name !== "Lucky Footwork"), { name: "Lucky Footwork", source: "race" }] });
  await brew(world, "Marsh Fever", marshFever("dex"));
  // The d20: a 9, 3 short of DC 12, which a d4 could carry.
  const { out, made } = await rolled(world, [9], () => afflict(world, aria, { kind: "disease", name: "Marsh Fever" }));
  assert.equal(out.result?.parked, true, "the save did not wait");
  assert.deepEqual(kinds(made), [], "a roll was stored while its card waits");
  const [card, ...others] = listOpenPendingRolls(world.campaignId);
  assert.ok(card && !others.length, "one card waits");
  assert.deepEqual([card.kind, card.parkedFor, card.characterId, card.dc], ["saving_throw", "after_roll", aria.id, 12]);
  assert.equal(card.detail, "Aria: DEX save vs Marsh Fever");
  const fields = { used: byAbility("dex"), resists: "disease", save: { say: "vs", from: named("Marsh Fever"), who: asSheet(aria) }, worded: CAST_WORDS_VERSION };
  assert.deepEqual(card.parts, fields);
  // The rule reads the save's ability from the card's fields.
  assert.equal(rollAbility(card), "dex");
  assert.ok(card.thrown.options.some((option) => option.id === "lucky_footwork"), "the card as thrown does not offer Lucky Footwork");
  assert.ok(optionsForPending(card, card.thrown.outcome).some((option) => option.id === "lucky_footwork"), "the card read again does not offer Lucky Footwork");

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
  assert.deepEqual(landed.map((roll) => [roll.kind, roll.detail, roll.characterId, roll.dc, roll.total, rollAbility(roll), rollResists(roll)]), [["saving_throw", "Aria: DEX save vs Marsh Fever", aria.id, 12, 12, "dex", "disease"]]);
  assert.deepEqual(landed[0].parts.save, fields.save);
  assert.equal(rollCardLabel(fr, landed[0], aria.name).startsWith("Aria · Jet de sauvegarde (jet de sauvegarde de DEX contre Marsh Fever"), true, rollCardLabel(fr, landed[0], aria.name));
  // The save made, nothing took hold.
  assert.equal((getClock(world.campaignId).afflictions?.[aria.id] ?? []).length, 0);
});

// A creature with Legendary Resistance. A fight gives a pool only to a
// creature whose block was legendary as it opened, and the table's creatures
// get their stats after: the pool is set on the fight's own row.
const LEGENDARY = { traits: ["Legendary Resistance (3/Day): If the creature fails a saving throw, it can choose to succeed instead."] };
function resistances(world, enemy) {
  const encounter = world.encounter();
  saveEncounter({ ...encounter, legendary: { ...encounter.legendary, pools: { ...encounter.legendary.pools, [enemy.id]: { actions: 0, resistances: 3 } } } });
}

await test("legendary_resist after a legendary creature fails its save against a Sword of Wounding's wounds (pc_attack with the sword, end_turn, then legendary_resist): the failure the fight keeps for it is the save's sentence in English, made from its fields, and the tool answers with that sentence, once", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([wounder("Aria")], [{ name: "Goblin", stats: LEGENDARY }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  resistances(world, goblin);
  await wound(world, aria, goblin);
  // The wound's d4, then the goblin's d20 (a 5 fails DC 15). The wounds take
  // nothing a resistance is spent on unasked, so the failure is kept.
  const { made } = await rolled(world, [3, 5], () => world.invoke("end_turn", { characterId: aria.id }));
  const save = saveOf(made);
  assert.equal(save.detail, "Goblin: CON save vs Sword of Wounding (DC 15)");
  assert.equal(makesWords(save.parts), true);
  assert.equal(world.encounter().legendary.pools[goblin.id].resistances, 3);
  assert.equal(world.encounter().legendary.failedSave.detail, "Goblin: CON save vs Sword of Wounding (DC 15)");
  // No dice.
  const resisted = await rolled(world, [], () => world.invoke("legendary_resist", { enemyId: goblin.id }), { keep: true });
  assert.equal(resisted.out.result.save, "Goblin: CON save vs Sword of Wounding (DC 15)");
  assert.equal(resisted.out.result.remaining, 2);
  assert.deepEqual(resisted.made, [], "legendary_resist stores no roll");
  // One failure is answered once.
  assert.equal((await world.invoke("legendary_resist", { enemyId: goblin.id })).ok, false);
});

await test("a legendary creature's save against the flash of a Radiant Weapon (enemy_attack by it, then use_reaction Radiant Weapon): the failed save would blind it, so the server spends a resistance itself; the save is on record with its sentence all the same, and legendary_resist then has no failure to answer", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await radiant({ name: "Mace", qty: 1, equipped: true }, [{ name: "Goblin", stats: LEGENDARY }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  resistances(world, goblin);
  await club(world, goblin, aria);
  // The goblin's d20 (a 1 fails DC 15).
  const { out, made } = await rolled(world, [1], () => world.invoke("use_reaction", { characterId: aria.id, feature: "Radiant Weapon" }));
  assert.equal(out.result.save, "Goblin rolled 2 against DC 15: not blinded");
  holdsSave(saveOf(made), {
    before: "Goblin: Constitution save against Mace's flash",
    say: "flash",
    from: item("Mace"),
    who: asEnemy(goblin),
    dc: 15,
    turn: out.turnId,
    french: "Goblin : jet de sauvegarde de Constitution contre l’éclat de Masse d’armes",
  });
  assert.equal(world.encounter().legendary.pools[goblin.id].resistances, 2);
  assert.equal(kit.enemy(goblin.id).conditions.includes("blinded"), false);
  assert.equal(world.encounter().legendary.failedSave, undefined);
  const asked = await world.invoke("legendary_resist", { enemyId: goblin.id });
  assert.equal(asked.ok, false);
  assert.match(asked.error, /no failed save to turn into a success/);
});

// ---- a seat on its own dice ----

// A table that lets its players roll their own dice, the first hero's seat
// on them.
async function ownDice(heroes) {
  const staged = await table(heroes, [], { gameSettings: { dicePolicy: "real_allowed" } });
  setMemberRealDice(staged.world.campaignId, staged.heroes[0].userId, true);
  return staged;
}
// The one card that waits on the seat's own dice.
function waiting(world) {
  const [card, ...others] = listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === "real_dice");
  assert.ok(card && !others.length, "one card waits on the seat's own dice");
  return card;
}
// The player enters their d20, and the roll that lands.
async function enters(world, sheet, card, face) {
  world.signIn({ id: sheet.userId });
  const entered = await call(await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]"), "POST", { dice: [face] }, { campaignId: world.campaignId, pendingRollId: card.id });
  assert.equal(entered.status, 200, JSON.stringify(entered.json).slice(0, 200));
  await settleQueue(world.campaignId);
  const landed = listRecentRolls(world.campaignId, 20);
  assert.equal(landed.length, 1, `${landed.length} rolls landed: ${landed.map((roll) => `${roll.kind} "${roll.detail}"`).join(", ")}`);
  return landed[0];
}

await test("a poison's save on a seat that rolls its own dice (afflict Drow Poison): the card that waits says the save in fields, so it reads in the player's language, and the roll that lands from it is the same save, entered at the table", async () => {
  const { world, heroes: [aria] } = await ownDice([fighter("Aria")]);
  // The server throws nothing, and the character's card waits.
  const { out, made } = await rolled(world, [], () => afflict(world, aria, { kind: "poison", name: "Drow Poison" }));
  assert.equal(out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(made), []);
  const card = waiting(world);
  assert.deepEqual([card.kind, card.characterId, card.dc], ["saving_throw", aria.id, 13]);
  assert.equal(card.detail, "Aria: CON save vs Drow Poison", "the card's sentence is not the one the site wrote before");
  assert.equal(card.reason, "Aria: CON save vs Drow Poison");
  const save = { say: "vs", from: poison("Drow Poison"), who: asSheet(aria) };
  assert.deepEqual(card.parts, { used: byAbility("con"), resists: "poison", save, worded: CAST_WORDS_VERSION }, "the card does not say the save in fields");
  // What the seat is sent of it: the fields that make its words, and no id
  // but the one the card is dealt to, who rolls: the card says whose it is,
  // and names them once, in front.
  assert.deepEqual(publicPendingRoll(card).parts.save, save);
  assert.equal(rollCardLabel(fr, { kind: card.kind, detail: card.detail, attacker: null, characterId: card.characterId, parts: publicPendingRoll(card).parts }, aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de CON contre Poison drow)");

  // The player enters their d20: a 12, one short of DC 13.
  const roll = await enters(world, aria, card, 12);
  holdsSave(roll, {
    before: "Aria: CON save vs Drow Poison",
    from: poison("Drow Poison"),
    who: asSheet(aria),
    resists: "poison",
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    dc: 13,
    physical: true,
    french: "Aria : jet de sauvegarde de CON contre Poison drow",
    spanish: "Aria: salvación de CON contra Veneno de drow",
  });
  assert.equal(roll.detail, "Aria: CON save vs Drow Poison (physical)");
  assert.equal(roll.total, 12);
  assert.ok(world.sheet(aria.id).conditions.includes("poisoned"), "the failed save poisons them");
});

await test("a haggle on a seat that rolls its own dice (open_shop, then haggle): the card that waits says the check in fields, and the roll that lands from it is the same check with the dice's mark after it, which a French table reads \"marchandage à The Brass Scale (Persuasion) (dés physiques)\"", async () => {
  const { world, heroes: [aria] } = await ownDice([fighter("Aria")]);
  await rolled(world, [], () => world.invoke("open_shop", { name: "The Brass Scale", kind: "general", size: "town" }));
  const { out, made } = await rolled(world, [], () => world.invoke("haggle", { characterId: aria.id, shop: "The Brass Scale" }));
  assert.equal(out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(made), []);
  const card = waiting(world);
  assert.deepEqual([card.kind, card.characterId, card.dc], ["skill_check", aria.id, 13]);
  assert.equal(card.detail, "Aria: haggling at The Brass Scale (Persuasion)", "the card's sentence is not the one the site wrote before");
  const check = { say: "haggle", from: named("The Brass Scale"), who: asSheet(aria) };
  assert.deepEqual(card.parts, { used: bySkill("persuasion"), check, worded: WORLD_WORDS_VERSION }, "the card does not say the check in fields");
  assert.equal(rollCardLabel(fr, { kind: card.kind, detail: card.detail, attacker: null, characterId: card.characterId, parts: publicPendingRoll(card).parts }, aria.name), "Aria · Test de compétence (marchandage à The Brass Scale (Persuasion))");

  // The player enters their d20: a 12, one short of a town's DC 13.
  const roll = await enters(world, aria, card, 12);
  holdsCheck(roll, {
    before: "Aria: haggling at The Brass Scale (Persuasion)",
    kind: "skill_check",
    skill: "persuasion",
    check,
    sheet: aria,
    dc: 13,
    physical: true,
    french: "Aria : marchandage à The Brass Scale (Persuasion)",
    spanish: "Aria: regateo en The Brass Scale (Persuasion)",
  });
  assert.equal(roll.detail, "Aria: haggling at The Brass Scale (Persuasion) (physical)");
  assert.equal(rollCardLabel(fr, roll, aria.name), "Aria · Test de compétence (marchandage à The Brass Scale (Persuasion) (dés physiques))");
});

// ---- a creature the table has not seen ----

await test("a creature the GM keeps off the board that saves against a Sword of Wounding's wounds (pc_attack with the sword, the creature then hidden, end_turn): on record the save names it, and the lead of a table the AI runs, who reads the GM's dice, is sent \"Someone unseen: CON save vs Sword of Wounding (DC 15)\", with neither its name nor its id, the sword and the number kept", async () => {
  // A second creature keeps the round going after the hidden one.
  const { world, kit, heroes: [aria], foes: { Bandit: bandit } } = await table([wounder("Aria")], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  kit.place(aria.id, 5, 5);
  kit.place(bandit.id, 5, 6);
  await wound(world, aria, bandit);
  setTokenHidden(kit.token(bandit.id).id, true);
  // The wound's d4, then the bandit's d20 (a 5 fails DC 15).
  const { made } = await rolled(world, [3, 5], () => world.invoke("end_turn", { characterId: aria.id }));
  const save = saveOf(made);
  assert.equal(save.detail, "Bandit: CON save vs Sword of Wounding (DC 15)");
  // The lead of a table the AI runs steers the story and reads the GM's
  // dice, and does not see the whole map.
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.deepEqual([caps.steersStory, caps.fullMap], [true, false]);
  const sent = hiddenFromSeat(world.campaignId, caps.fullMap, listRollsVisibleTo(world.campaignId, caps, [aria.id], 40)).find((roll) => roll.id === save.id);
  assert.ok(sent, "the lead is not sent the save");
  assert.equal(sent.detail, "Someone unseen: CON save vs Sword of Wounding (DC 15)");
  assert.deepEqual(sent.parts, { used: byAbility("con"), save: { say: "vs_dc", from: item("Sword of Wounding"), who: { kind: "unseen" }, dc: 15 }, worded: WORLD_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, sent, undefined), "Jet de sauvegarde (Quelqu’un hors de vue : jet de sauvegarde de CON contre Épée mordante (DD 15))");
  assert.equal(rollCardLabel(es, sent, undefined), "Tirada de salvación (Alguien fuera de la vista: salvación de CON contra Sword of Wounding (CD 15))");
  assert.equal(JSON.stringify(sent).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(sent)), false, "the save sent names the hidden creature");
});

await test("an item kept from the table by its name (use_item, twice, on a ring carried as \"Bandit's Ring\", and on an amulet carried as \"Bandit Eye\", while a creature named Bandit is off the board): on record each roll names its item as carried, and the lead is sent \"Aria: Someone unseen's Ring used again before a long rest, Constitution save\" and \"Aria: Someone unseen Eye, Intelligence check\", the words that stand for the creature with their capital after the roller's colon, as the sentence had them, and each item with no key, though its key was a published row's: a key goes with a name that was replaced, whatever it says; and an item whose own name is its key, under a name a key cannot be rewritten from (\"Half-Ogre's Ring\", a creature named Half-Ogre off the board), is sent with no key at all, so nothing sent says the name", async () => {
  const { world, kit, heroes: [aria], foes: { Bandit: bandit } } = await table([fighter("Aria", { equipment: [worn({ name: "Bandit's Ring", srdName: "Ring of X-ray Vision" }), worn({ name: "Bandit Eye", srdName: "Amulet of the Planes" })] })], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  setTokenHidden(kit.token(bandit.id).id, true);
  // The ring's first use is free. Each use after it takes a new turn's
  // action.
  await rolled(world, [], () => world.invoke("use_item", { characterId: aria.id, item: "Bandit's Ring" }));
  kit.freshTurn();
  // The second use's d20 (a 5 fails DC 15).
  const ring = await rolled(world, [5], () => world.invoke("use_item", { characterId: aria.id, item: "Bandit's Ring" }));
  kit.freshTurn();
  // The amulet's check, at disadvantage for the level of exhaustion the
  // ring just cost: two d20s (a 4 fails DC 15).
  const amulet = await rolled(world, [4, 4], () => world.invoke("use_item", { characterId: aria.id, item: "Bandit Eye" }), { keep: true });
  const save = saveOf(ring.made);
  const [check] = amulet.made;
  assert.equal(save.detail, "Aria: Bandit's Ring used again before a long rest, Constitution save");
  assert.equal(check.detail, "Aria: Bandit Eye, Intelligence check");
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const sent = hiddenFromSeat(world.campaignId, caps.fullMap, listRollsVisibleTo(world.campaignId, caps, [aria.id], 40));
  const mine = (roll) => sent.find((entry) => entry.id === roll.id);
  assert.equal(mine(save).detail, "Aria: Someone unseen's Ring used again before a long rest, Constitution save");
  // The item is sent with no key, though its key was the published row's:
  // once the name beside it is replaced the key is left out, whatever it
  // says, since a line's row may name the creature in another language than
  // the name carried. Nothing reads differently for it: an item is read by
  // its key only under its row's own name.
  assert.deepEqual(save.parts.save.from, item("Bandit's Ring", "Ring of X-ray Vision"));
  assert.deepEqual(mine(save).parts.save, { say: "used_again", from: { kind: "item", name: "Someone unseen's Ring" }, who: asSheet(aria) });
  assert.equal("key" in mine(save).parts.save.from, false);
  assert.equal(rollSentence({ parts: mine(save).parts }), mine(save).detail, "the sentence sent is not the one the parts sent make");
  assert.equal(mine(check).detail, "Aria: Someone unseen Eye, Intelligence check");
  assert.deepEqual(check.parts.check.from, item("Bandit Eye", "Amulet of the Planes"));
  assert.deepEqual(mine(check).parts.check, { say: "item_check", from: { kind: "item", name: "Someone unseen Eye" }, who: asSheet(aria) });
  assert.equal("key" in mine(check).parts.check.from, false);
  assert.equal(rollSentence({ parts: mine(check).parts }), mine(check).detail, "the sentence sent is not the one the parts sent make");
  assert.equal(/Bandit(?! Captain)/.test(JSON.stringify([mine(save), mine(check)])), false, "a roll sent names the hidden creature");

  // A ring of the table's workshop, carried by its name with no slug, as a
  // line typed on a sheet is: the entry's block is laid on it by that name,
  // and its row is its own name, so its key is that name without its capitals
  // and its punctuation. The words that stand for a hidden creature replace
  // "Half-Ogre" in a name and cannot find it in "half ogre s ring".
  const staged = await table([fighter("Aria")]);
  const homebrew = await staged.world.route("homebrew");
  staged.world.signIn(staged.world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "item", name: "Half-Ogre's Ring", data: ONE_USE }) }));
  assert.equal(response.status, 201, JSON.stringify(await response.json()));
  const [wearer] = staged.heroes;
  staged.world.patch(wearer.id, { equipment: [worn({ name: "Half-Ogre's Ring" })] });
  staged.world.patch(wearer.id, {});
  const { "Half-Ogre": ogre } = await fight(staged, [{ name: "Half-Ogre" }, { name: "Goblin" }]);
  setTokenHidden(staged.kit.token(ogre.id).id, true);
  const wear = () => staged.world.invoke("use_item", { characterId: wearer.id, item: "Half-Ogre's Ring" });
  await rolled(staged.world, [], wear);
  staged.kit.freshTurn();
  // The second use's d20 (a 5 fails DC 15).
  const worn2 = await rolled(staged.world, [5], wear);
  const kept = saveOf(worn2.made);
  assert.equal(kept.detail, "Aria: Half-Ogre's Ring used again before a long rest, Constitution save");
  assert.deepEqual(kept.parts.save.from, { kind: "item", key: "half ogre s ring", name: "Half-Ogre's Ring" });
  const seat = capsFor(staged.world.campaign(), staged.world.owner.id);
  assert.equal(seat.fullMap, false);
  const told = hiddenFromSeat(staged.world.campaignId, seat.fullMap, listRollsVisibleTo(staged.world.campaignId, seat, [wearer.id], 40)).find((entry) => entry.id === kept.id);
  assert.ok(told, "the lead is not sent the save");
  assert.equal(told.detail, "Aria: Someone unseen's Ring used again before a long rest, Constitution save");
  assert.deepEqual(told.parts.save, { say: "used_again", from: { kind: "item", name: "Someone unseen's Ring" }, who: asSheet(wearer) });
  assert.equal("key" in told.parts.save.from, false, "the item sent keeps a key made from the hidden creature's name");
  assert.equal(rollSentence({ parts: told.parts }), told.detail, "the sentence sent is not the one the parts sent make");
  assert.equal(/half[\s-]?ogre/i.test(JSON.stringify(told)) || JSON.stringify(told).includes(ogre.id), false, `the save sent names the hidden creature: ${JSON.stringify(told)}`);
});

await finish();
