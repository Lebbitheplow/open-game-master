// The fifth family, third part: the dice the world rolls, each through its
// own door (issue #1064, step 2).
//
// A die that is no save and no check writes no sentence any more: what a
// poison, a burning flask or a wounding blade deals as time passes, the
// hours a poison or a potion lasts, the days before a disease shows, a
// madness and its length, an item's charges, the hours a creature knocked
// out stays down, a hoard's gold. The site says what the die is in fields
// (src/lib/roll-parts.ts dieSaid, dieParts), the door stores the English
// sentence built from them, and a card is worded from the fields in the
// reader's language (src/lib/roll-words.ts DIE_WORDS). Each case runs a real
// call and holds the die it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words, and are a die and nothing more: how it is
//     said, what it names, who rolls it where the sentence names them, and
//     the number or the dice its sentence says; in the ninth version of the
//     words, which no earlier reader has;
//   - who it is recorded for is who it was before: a character's on their
//     sheet, a creature's on none, the GM's own for the GM's eyes;
//   - a French table's card reads in French, and a Spanish one in Spanish:
//     the engine's own names in the reader's language, a poison and a
//     disease of the table's own as written, and an item by the name its row
//     has in French where it is carried under that row's name.
//
// Not driven here: what a swallowed creature takes inside its swallower
// (src/lib/dm/swallow.ts), which scripts/test-enforce-swallow.mjs drives and
// holds the stored roll of; the charges an item is found to hold, which is
// rolled only for a line that has none counted, and every sheet written
// since charges were kept has them; and charges back on a 20 after the last
// (src/lib/dm/item-use.ts), an item whose charges come back at dusk, and the
// hours of a disease of the table's own, each the same call as a row above
// with another id. scripts/test-roll-words.mjs holds each word for word.

import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { rollHomes } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-world-dice-words");

const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { DICE_WORDS_VERSION, makesWords, rollSentence } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

assert.equal(DICE_WORDS_VERSION, 9);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
// Every score a 10 but Strength, and no save the class is proficient in
// counted: a save's total is its d20.
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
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
// A disease of the table's own, caught on a failed save of the ability given
// against DC 12, whose onset is the one given.
const marshFever = (ability, onset) => ({
  desc: "A fever of the fens.",
  hazardKind: "disease",
  disease: {
    condition: "marsh fever",
    infect: { ability, dc: 12 },
    onset,
    exhaustion: 1,
    rest: { ability: "con", dc: 12, onSuccess: "recover", onFail: "worsen", successes: 2 },
    summary: "DC 12; later a level of exhaustion; two successful rest saves cure it, a failure adds a level.",
  },
});
// The GM's afflict tool.
const afflict = (world, sheet, args) => world.invoke("afflict", { characterId: sheet.id, ...args });
// One of the SRD's diseases laid with no save and its symptoms at once. The
// d4 of its incubation is thrown all the same.
const sickWith = (world, sheet, name) => rolled(world, [3], () => afflict(world, sheet, { kind: "disease", name, save: false, symptomsNow: true }));

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// ---- what a die names ----

// The engine's own name, by its id.
const engine = (key, name) => ({ kind: "effect", key, name });
// What a table named in its own words: a disease of its workshop.
const named = (name) => ({ kind: "effect", name });
// A poison, by the name its row gives it: it has no key.
const poison = (name) => ({ kind: "item", name });
// A carried item: the name it is carried under, and its content row as its key.
const item = (name, row = name) => ({ kind: "item", key: row.toLowerCase().replaceAll("-", " "), name });

// The dice of a call that are no save, no check, no attack and no damage.
const diceOf = (made) => made.filter((roll) => roll.kind === "custom");

// A card: its roller's name in front where the roll is on a sheet, "Roll",
// and its words in brackets.
const cardIn = (locale, sheet, words) => `${sheet ? `${sheet.name} · ` : ""}${translate(locale, "Roll")} (${words})`;

// One die held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `die`: its own words,
// whole. `sheet`: the character it is recorded for; with none it is on no
// sheet. `seen`: who may see it; the table where none is given. `turn`: the
// turn of the call that made it. `french`, `spanish`: its words on a card.
function holdsDie(roll, { before, die, sheet = null, seen = "public", turn, french, spanish }) {
  assert.ok(roll, `no die "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "custom", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  // Its parts are these and nothing more: a die, in the ninth version.
  assert.deepEqual(roll.parts, { die, worded: DICE_WORDS_VERSION }, `${what}: its parts, whole`);
  // No rule reads anything back of it.
  assert.equal(rollAbility(roll), null, `${what}: a die has no ability`);
  assert.equal(rollSkill(roll), null, `${what}: a die has no skill`);
  assert.equal(rollResists(roll), undefined, `${what}: a die resists nothing`);
  assert.equal(roll.attacker, null, `${what}: a die has no attacker`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, seen, `${what}: who may see it`);
  assert.equal(roll.dc, null, `${what}: a die is rolled against no number`);
  if (turn !== undefined) {
    assert.deepEqual(rollHomes(roll.id).turns, [turn], `${what}: the turn it is on`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet?.name), cardIn("fr", sheet, behindFront(translate, "fr", french, roll, sheet)), `${what}: a French table's card`);
  assert.equal(rollCardLabel(es, roll, sheet?.name), cardIn("es", sheet, behindFront(translate, "es", spanish, roll, sheet)), `${what}: a Spanish table's card`);
}

// ---- a poison ----

await test("what a poison deals and the hours it lasts (afflict Serpent Venom, afflict Torpor): \"Aria: Serpent Venom\" and \"Aria: hours of Torpor\", the poison by its name with no key, which a French table reads \"heures de Torpor\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The d20 (a 2 fails DC 11), then the venom's 3d6.
  const venom = await rolled(world, [2, 4, 4, 4], () => afflict(world, aria, { kind: "poison", name: "Serpent Venom" }));
  assert.deepEqual(kinds(venom.made), ["saving_throw", "custom"]);
  holdsDie(venom.made[1], {
    before: "Aria: Serpent Venom",
    die: { say: "plain", from: poison("Serpent Venom"), who: asSheet(aria) },
    sheet: aria,
    turn: venom.out.turnId,
    french: "Aria : Serpent Venom",
    spanish: "Aria: Serpent Venom",
  });
  // The d20 (a 2 fails DC 15), then the 4d6 hours it lasts.
  const torpor = await rolled(world, [2, 3, 3, 3, 3], () => afflict(world, aria, { kind: "poison", name: "Torpor" }));
  assert.deepEqual(kinds(torpor.made), ["saving_throw", "custom"]);
  holdsDie(torpor.made[1], {
    before: "Aria: hours of Torpor",
    die: { say: "hours_of", from: poison("Torpor"), who: asSheet(aria) },
    sheet: aria,
    turn: torpor.out.turnId,
    french: "Aria : heures de Torpor",
    spanish: "Aria: horas de Torpor",
  });
});

// ---- a disease ----

await test("the hours or the days before a disease shows (afflict Cackle Fever and Sewer Plague, and a disease written in the workshop): \"Cackle Fever: hours until symptoms\", the disease in front by the engine's own name for it, which a French table reads \"Fièvre gloussante : heures avant les symptômes\"; a table's own is said as its workshop entry named it", async () => {
  const { world, heroes: [aria, borin, cato] } = await table([fighter("Aria"), fighter("Borin"), fighter("Cato")]);
  // No save: the d4 of its incubation.
  const fever = await rolled(world, [3], () => afflict(world, aria, { kind: "disease", name: "Cackle Fever", save: false }));
  assert.deepEqual(kinds(fever.made), ["custom"]);
  holdsDie(fever.made[0], {
    before: "Cackle Fever: hours until symptoms",
    die: { say: "symptoms_hours", from: engine("disease_cackle_fever", "Cackle Fever") },
    sheet: aria,
    turn: fever.out.turnId,
    french: "Fièvre gloussante : heures avant les symptômes",
    spanish: "Fiebre de la risa: horas hasta los síntomas",
  });
  const plague = await rolled(world, [2], () => afflict(world, borin, { kind: "disease", name: "Sewer Plague", save: false }));
  assert.deepEqual(kinds(plague.made), ["custom"]);
  holdsDie(plague.made[0], {
    before: "Sewer Plague: days until symptoms",
    die: { say: "symptoms_days", from: engine("disease_sewer_plague", "Sewer Plague") },
    sheet: borin,
    turn: plague.out.turnId,
    french: "Peste des égouts : jours avant les symptômes",
    spanish: "Peste de las cloacas: días hasta los síntomas",
  });
  // A disease of the table's own whose onset is rolled.
  await brew(world, "Marsh Fever", marshFever("con", { dice: "1d4", unit: "days" }));
  const marsh = await rolled(world, [2], () => afflict(world, cato, { kind: "disease", name: "Marsh Fever", save: false }));
  assert.deepEqual(kinds(marsh.made), ["custom"]);
  holdsDie(marsh.made[0], {
    before: "Marsh Fever: days until symptoms",
    die: { say: "symptoms_days", from: named("Marsh Fever") },
    sheet: cato,
    turn: marsh.out.turnId,
    french: "Marsh Fever : jours avant les symptômes",
    spanish: "Marsh Fever: días hasta los síntomas",
  });
});

await test("cackle fever's number falling and its mad laughter (afflict Cackle Fever, then take_rest, then apply_damage): \"Aria: cackle fever's DC drops\" and \"Aria: cackle fever's mad laughter\", which a French table reads \"baisse du DD de la fièvre gloussante\" and \"le fou rire de la fièvre gloussante\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  await sickWith(world, aria, "Cackle Fever");
  // The rest's save: the d20 (an 18 makes DC 13), then the d6 off the DC.
  const rest = await rolled(world, [18, 3], () => steadySky(() => world.invoke("take_rest", { kind: "long" })));
  assert.deepEqual(kinds(rest.made), ["saving_throw", "custom"]);
  holdsDie(rest.made[1], {
    before: "Aria: cackle fever's DC drops",
    die: { say: "cackle_dc", who: asSheet(aria) },
    sheet: aria,
    turn: rest.out.turnId,
    french: "Aria : baisse du DD de la fièvre gloussante",
    spanish: "Aria: baja la CD de la fiebre de la risa",
  });
  // Under a blow: the d20 (a 2 fails DC 10), then the laughter's d10.
  const blow = await rolled(world, [2, 6], () => world.invoke("apply_damage", { characterId: aria.id, amount: 5, type: "slashing", reason: "a blade" }));
  assert.deepEqual(kinds(blow.made), ["saving_throw", "custom"]);
  holdsDie(blow.made[1], {
    before: "Aria: cackle fever's mad laughter",
    die: { say: "cackle_mad_laughter", who: asSheet(aria) },
    sheet: aria,
    turn: blow.out.turnId,
    french: "Aria : le fou rire de la fièvre gloussante",
    spanish: "Aria: la risa enloquecida de la fiebre de la risa",
  });
});

const DISEASED_BITE = { attacks: [{ name: "Bite", toHit: 6, damage: "2d8+3", type: "piercing", mode: "melee", reach: 5, onHit: { save: "con", dc: 15, condition: "poisoned", lasting: true, disease: { dice: "1d10" } } }] };

await test("a disease a creature's hit left eating the hit point maximum (enemy_attack with a bite that diseases, then pass_time a day): \"Aria: the disease eats the hit point maximum\", which a French table reads \"la maladie ronge le maximum de points de vie\"", async () => {
  const { world, kit, heroes: [aria], foes: { Otyugh: otyugh } } = await table([fighter("Aria")], [{ name: "Otyugh", stats: DISEASED_BITE }]);
  kit.place(aria.id, 5, 5);
  kit.place(otyugh.id, 6, 5);
  kit.enemyTurn(otyugh.id);
  // The bite's d20, its 2d8, then the character's d20 against the disease.
  await rolled(world, [19, 4, 4, 2], () => world.invoke("enemy_attack", { enemyId: otyugh.id, targetCharacterId: aria.id, attack: "Bite" }));
  await rolled(world, [], () => world.invoke("end_encounter", { outcome: "truce" }));
  // A day on: the d20 (a 3 fails DC 15), then the d10 off the maximum.
  const { out, made } = await rolled(world, [3, 7], () => pass(world, 24, "hours"));
  assert.deepEqual(kinds(made), ["saving_throw", "custom"]);
  holdsDie(made[1], {
    before: "Aria: the disease eats the hit point maximum",
    die: { say: "eats_maximum", who: asSheet(aria) },
    sheet: aria,
    turn: out.turnId,
    french: "Aria : la maladie ronge le maximum de points de vie",
    spanish: "Aria: la enfermedad consume el máximo de puntos de golpe",
  });
});

// ---- a madness ----

await test("a madness and how long it lasts (afflict madness, short, long and indefinite): the table's d100 is \"Aria: short-term madness\" and its length \"Aria: minutes of short-term madness\", which a French table reads \"folie passagère\"; a long one that blinds or deafens rolls \"Aria: blinded on a 1, deafened otherwise\"", async () => {
  const { world, heroes: [aria, borin, cato, dara] } = await table([fighter("Aria"), fighter("Borin"), fighter("Cato"), fighter("Dara")]);
  const die = (say, who) => ({ say, who: asSheet(who) });
  // The d100, then the d10 of minutes.
  const short = await rolled(world, [50, 4], () => afflict(world, aria, { kind: "madness", duration: "short" }));
  assert.deepEqual(kinds(short.made), ["custom", "custom"]);
  holdsDie(short.made[0], { before: "Aria: short-term madness", die: die("madness_short", aria), sheet: aria, turn: short.out.turnId, french: "Aria : folie passagère", spanish: "Aria: locura a corto plazo" });
  holdsDie(short.made[1], { before: "Aria: minutes of short-term madness", die: die("madness_minutes", aria), sheet: aria, turn: short.out.turnId, french: "Aria : minutes de folie passagère", spanish: "Aria: minutos de locura a corto plazo" });
  // The d100 (86 to 90), then the d10 of tens of hours.
  const long = await rolled(world, [88, 2], () => afflict(world, borin, { kind: "madness", duration: "long" }));
  assert.deepEqual(kinds(long.made), ["custom", "custom"]);
  holdsDie(long.made[0], { before: "Borin: long-term madness", die: die("madness_long", borin), sheet: borin, turn: long.out.turnId, french: "Borin : folie persistante", spanish: "Borin: locura a largo plazo" });
  holdsDie(long.made[1], { before: "Borin: tens of hours of long-term madness", die: die("madness_hours", borin), sheet: borin, turn: long.out.turnId, french: "Borin : dizaines d’heures de folie persistante", spanish: "Borin: decenas de horas de locura a largo plazo" });
  // The d100 (56 to 65: blinded or deafened), the d4 that says which, then
  // the d10 of tens of hours.
  const blind = await rolled(world, [60, 1, 2], () => afflict(world, cato, { kind: "madness", duration: "long" }));
  assert.deepEqual(kinds(blind.made), ["custom", "custom", "custom"]);
  holdsDie(blind.made[1], { before: "Cato: blinded on a 1, deafened otherwise", die: die("blinded_or_deafened", cato), sheet: cato, turn: blind.out.turnId, french: "Cato : aveuglé sur un 1, assourdi sinon", spanish: "Cato: cegado con un 1, ensordecido en otro caso" });
  assert.ok(world.sheet(cato.id).conditions.some((name) => name.includes("blinded")), world.sheet(cato.id).conditions.join(", "));
  // An indefinite one: the d100 alone.
  const flaw = await rolled(world, [50], () => afflict(world, dara, { kind: "madness", duration: "indefinite" }));
  assert.deepEqual(kinds(flaw.made), ["custom"]);
  holdsDie(flaw.made[0], { before: "Dara: indefinite-term madness", die: die("madness_indefinite", dara), sheet: dara, turn: flaw.out.turnId, french: "Dara : folie permanente", spanish: "Dara: locura indefinida" });
});

// ---- what burns and what bleeds, turn by turn ----

const wounder = (name) => fighter(name, { equipment: [{ name: "Sword of Wounding", qty: 1, equipped: true, attuned: true }] });

await test("the wounds of a Sword of Wounding as its creature's turn starts (pc_attack with the sword, then end_turn): the d4 it bleeds is \"Goblin: Sword of Wounding\", on no sheet and for the table, the sword an item by its row, which a French table reads \"Goblin : Épée mordante\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([wounder("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  await rolled(world, [15, 4], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: goblin.id, weapon: "Sword of Wounding" }));
  assert.ok(kit.enemy(goblin.id).conditions.includes("sword wound"));
  // The goblin's turn starts: the wound's d4, then its d20.
  const { made } = await rolled(world, [3, 5], () => world.invoke("end_turn", { characterId: aria.id }));
  assert.deepEqual(kinds(made), ["custom", "saving_throw"]);
  holdsDie(made[0], {
    before: "Goblin: Sword of Wounding",
    die: { say: "plain", from: item("Sword of Wounding"), who: asEnemy(goblin) },
    french: "Goblin : Épée mordante",
    spanish: "Goblin: Sword of Wounding",
  });
});

await test("a creature the GM keeps off the board that bleeds from a Sword of Wounding (pc_attack with the sword, the creature then hidden, end_turn): on record the die names it, and a seat that does not see the whole map is sent \"Someone unseen: Sword of Wounding\", with neither its name nor its id", async () => {
  const { world, kit, heroes: [aria], foes: { Bandit: bandit } } = await table([wounder("Aria")], [{ name: "Bandit" }, { name: "Bandit Captain" }]);
  kit.place(aria.id, 5, 5);
  kit.place(bandit.id, 5, 6);
  await rolled(world, [15, 4], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: bandit.id, weapon: "Sword of Wounding" }));
  setTokenHidden(kit.token(bandit.id).id, true);
  const { made } = await rolled(world, [3, 5], () => world.invoke("end_turn", { characterId: aria.id }));
  const [bleed] = diceOf(made);
  assert.equal(bleed.detail, "Bandit: Sword of Wounding");
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const sent = hiddenFromSeat(world.campaignId, caps.fullMap, listRollsVisibleTo(world.campaignId, caps, [aria.id], 40)).find((roll) => roll.id === bleed.id);
  assert.ok(sent, "the seat is not sent the die");
  assert.equal(sent.detail, "Someone unseen: Sword of Wounding");
  assert.deepEqual(sent.parts, { die: { say: "plain", from: item("Sword of Wounding"), who: { kind: "unseen" } }, worded: DICE_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, sent, undefined), cardIn("fr", null, "Quelqu’un hors de vue : Épée mordante"));
  assert.equal(JSON.stringify(sent).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(sent)), false, "the die sent names the hidden creature");
});

await test("a character and a creature burning with alchemist's fire as their turns start (the burning condition, then end_turn): \"Goblin: alchemist's fire\", the fire by the engine's own name for it, which a French table reads \"le feu grégeois\"", async () => {
  const { world, kit, heroes: [aria, borin], foes: { Goblin: goblin } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(borin.id, 1, 1);
  kit.place(goblin.id, 9, 9);
  world.patch(borin.id, { conditions: ["burning"] });
  kit.setEnemy(goblin.id, { conditions: ["burning"] });
  // Borin's turn starts: his d4 of fire.
  const first = await rolled(world, [2], () => world.invoke("end_turn", { characterId: aria.id }));
  const [mine] = diceOf(first.made);
  holdsDie(mine, {
    before: "Borin: alchemist's fire",
    die: { say: "plain", from: engine("alchemists_fire", "alchemist's fire"), who: asSheet(borin) },
    sheet: borin,
    french: "Borin : le feu grégeois",
    spanish: "Borin: el fuego de alquimista",
  });
  // Then the goblin's: its d4, on no sheet.
  const second = await rolled(world, [3], () => world.invoke("end_turn", { characterId: borin.id }));
  const [burn] = diceOf(second.made);
  holdsDie(burn, {
    before: "Goblin: alchemist's fire",
    die: { say: "plain", from: engine("alchemists_fire", "alchemist's fire"), who: asEnemy(goblin) },
    french: "Goblin : le feu grégeois",
    spanish: "Goblin: el fuego de alquimista",
  });
});

await test("a creature knocked out (pc_attack, nonlethal, that drops it): the d4 of hours it stays down is \"Goblin: hours until they come to\", on the GM's own card, which a French table reads \"heures avant le réveil\"", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin", hp: 3 }, { name: "Hobgoblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The d20, the longsword's d8, then the d4 of hours.
  const { out, made } = await rolled(world, [15, 6, 2], () => world.invoke("pc_attack", { characterId: aria.id, targetEnemyId: goblin.id, weapon: "Longsword", nonlethal: true }));
  const [hours] = diceOf(made);
  holdsDie(hours, {
    before: "Goblin: hours until they come to",
    die: { say: "come_to", who: asEnemy(goblin) },
    seen: "dm",
    turn: out.turnId,
    french: "Goblin : heures avant le réveil",
    spanish: "Goblin: horas hasta que vuelva en sí",
  });
});

// ---- an item ----

const worn = (row) => ({ qty: 1, equipped: true, attuned: true, ...row });
// The dice of each call below, in the order it rolls them.
const LAST_CHARGE = [10];
const DAWN = [3, 3];

await test("the hours a potion lasts (use_item Potion of Growth): \"Potion of Growth: hours it lasts\", the potion in front, an item by its row, which a French table reads by its French name", async () => {
  const { world, heroes: [aria, borin] } = await table([fighter("Aria", { equipment: [{ name: "Potion of Growth", qty: 1 }] }), fighter("Borin", { equipment: [{ name: "Tall Tonic", srdName: "Potion of Growth", qty: 1 }] })]);
  const { out, made } = await rolled(world, [3], () => world.invoke("use_item", { characterId: aria.id, item: "Potion of Growth" }));
  assert.deepEqual(kinds(made), ["custom"]);
  holdsDie(made[0], {
    before: "Potion of Growth: hours it lasts",
    die: { say: "hours_lasts", from: item("Potion of Growth") },
    sheet: aria,
    turn: out.turnId,
    french: "Potion d’agrandissement : heures d’effet",
    spanish: "Potion of Growth: horas que dura",
  });
  // Carried under another name than its row's: stored as carried, with the
  // row as its key, and read as written.
  const other = await rolled(world, [2], () => world.invoke("use_item", { characterId: borin.id, item: "Tall Tonic" }));
  holdsDie(other.made[0], {
    before: "Tall Tonic: hours it lasts",
    die: { say: "hours_lasts", from: item("Tall Tonic", "Potion of Growth") },
    sheet: borin,
    turn: other.out.turnId,
    french: "Tall Tonic : heures d’effet",
    spanish: "Tall Tonic: horas que dura",
  });
});

await test("an item's charges (use_item on a Wand of Magic Missiles down to its last charge, a Wind Fan used twice, and a wand at dawn): \"Wand of Magic Missiles: the last charge\", \"Wind Fan: used again before dawn\" and \"Wand of Magic Missiles regains charges at dawn\", each with the item by its row", async () => {
  const { world, heroes: [aria, cato, dara] } = await table([
    fighter("Aria", { equipment: [worn({ name: "Wand of Magic Missiles", charges: 1 })] }),
    fighter("Cato", { equipment: [worn({ name: "Wind Fan" })] }),
    fighter("Dara", { equipment: [worn({ name: "Wand of Magic Missiles", charges: 2 })] }),
  ]);
  const last = await rolled(world, LAST_CHARGE, () => world.invoke("use_item", { characterId: aria.id, item: "Wand of Magic Missiles" }));
  holdsDie(diceOf(last.made).at(-1), {
    before: "Wand of Magic Missiles: the last charge",
    die: { say: "last_charge", from: item("Wand of Magic Missiles") },
    sheet: aria,
    french: "Baguette de projectiles magiques : la dernière charge",
    spanish: "Wand of Magic Missiles: la última carga",
  });
  await rolled(world, [], () => world.invoke("use_item", { characterId: cato.id, item: "Wind Fan" }));
  const again = await rolled(world, [50], () => world.invoke("use_item", { characterId: cato.id, item: "Wind Fan" }));
  holdsDie(diceOf(again.made)[0], {
    before: "Wind Fan: used again before dawn",
    die: { say: "used_before_dawn", from: item("Wind Fan") },
    sheet: cato,
    french: "Éventail enchanté : nouvel usage avant l’aube",
    spanish: "Wind Fan: nuevo uso antes del amanecer",
  });
  // Past the next dawn: Dara's wand rolls 1d6+1 (Aria's is gone or full).
  const dawn = await rolled(world, DAWN, () => pass(world, 24, "hours"));
  const regained = diceOf(dawn.made).filter((roll) => roll.characterId === dara.id);
  holdsDie(regained[0], {
    before: "Wand of Magic Missiles regains charges at dawn",
    die: { say: "regains_dawn", from: item("Wand of Magic Missiles") },
    sheet: dara,
    french: "Baguette de projectiles magiques récupère des charges à l’aube",
    spanish: "Wand of Magic Missiles recupera cargas al amanecer",
  });
});

await test("a Ring of Regeneration's minutes (a hurt wearer, then pass_time half an hour): \"Ring of Regeneration: 30 minutes\", the ring an item by its row and the minutes a number of its sentence, which a French table reads \"Anneau de régénération : 30 minutes\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { equipment: [worn({ name: "Ring of Regeneration" })] })]);
  world.patch(aria.id, { currentHp: 100 });
  const { made } = await rolled(world, [2, 2, 2], () => pass(world, 30, "minutes"));
  const [ring] = diceOf(made);
  holdsDie(ring, {
    before: "Ring of Regeneration: 30 minutes",
    die: { say: "for_minutes", from: item("Ring of Regeneration"), at: 30 },
    sheet: aria,
    french: "Anneau de régénération : 30 minutes",
    spanish: "Ring of Regeneration: 30 minutos",
  });
});

// ---- a hoard ----

await test("a hoard's gold (roll_treasure for a hoard and for one foe's pocket): \"Treasure: gold (4d6 × 10)\" and \"Treasure: gold (4d6)\", the dice and the multiplier fields of the sentence, which a French table reads \"Trésor : or (4d6 × 10)\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  const hoard = await rolled(world, [3, 3, 3, 3], () => world.invoke("roll_treasure", { cr: 2, characterIds: [aria.id], reason: "a chest" }));
  assert.deepEqual(kinds(hoard.made), ["custom"]);
  holdsDie(hoard.made[0], {
    before: "Treasure: gold (4d6 × 10)",
    die: { say: "treasure_times", at: 10, dice: "4d6" },
    turn: hoard.out.turnId,
    french: "Trésor : or (4d6 × 10)",
    spanish: "Tesoro: oro (4d6 × 10)",
  });
  const pocket = await rolled(world, [3, 3, 3, 3], () => world.invoke("roll_treasure", { cr: 2, characterIds: [aria.id], individual: true, reason: "a goblin's purse" }));
  holdsDie(pocket.made[0], {
    before: "Treasure: gold (4d6)",
    die: { say: "treasure", dice: "4d6" },
    turn: pocket.out.turnId,
    french: "Trésor : or (4d6)",
    spanish: "Tesoro: oro (4d6)",
  });
});

await finish();
