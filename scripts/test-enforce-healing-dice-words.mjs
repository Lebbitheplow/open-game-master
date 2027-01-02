// The fifth family, seventh part: a feature's healing and temporary hit
// points, each through its own door (issue #1064, step 2).
//
// The dice a character rolls to heal, to give temporary hit points or to
// raise a hit point maximum write no sentence any more. The site says what
// the roll is in fields (src/lib/roll-parts.ts healingParts, tempHpParts,
// dicedParts, and dieParts with dieSaid), the door stores the English
// sentence built from them (character-roll.ts rollOwnDice, resource-tools.ts
// rollHealing), and a card is worded from the fields in the reader's
// language (src/lib/roll-words.ts). Each case runs a real call and holds the
// roll it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out;
//   - its parts make its words, and are these and nothing more: a die's
//     sentence of the thirteenth version, one of those added with this part,
//     with what heals as what the die names, and whom it is for as the
//     roll's targets where that is somebody else; or a die said plain with
//     the character in front, in the ninth version of the words, which had
//     that sentence already ("Rolf: Rally");
//   - who it is recorded for and whose roll it is are who they were before:
//     the character whose feature, spell or potion it is, whoever is healed
//     (but Talking Cure's hit die, the counselled companion's own, and
//     Triage's d4, the GM's);
//   - a French table's card reads in French, a Spanish and a German one in
//     theirs. A spell and an item read by their names in the reader's
//     language where it has them ("Soins", "Potion de guérison"), a
//     feature too where it has one there, and as written where it has none;
//   - dice a player rolled on a real table say so last, as before:
//     "Potion of Healing on Tam (2d4+2) (physical)".
//
// The sites, each by the real call that reaches it (a GM's tool through the
// console's door):
//   - a pool that heals its holder, a pool's temporary hit points, and the
//     long rests a use stays gone (resource-tools.ts): Second Wind, Fighting
//     Spirit and Limited Wish;
//   - a potion drunk, and one poured for another on physical dice
//     (resource-tools.ts);
//   - a healing spell's dice on another and on its caster (heal-spell.ts),
//     and the Chalice's second healing after it (heal-after-dra.ts);
//   - a healing roll's dice rolled again (ar-ws-empowered-healing.ts);
//   - the Healer feat's kit (stabilize.ts);
//   - one roll shared out, and a roll for each creature
//     (authored-heal-area.ts): Turn the Tide and Balm of Peace;
//   - a monk's healing hand (mt-mr-spends.ts) and Hand of Ultimate Mercy
//     (ultimate-mercy.ts);
//   - a phenomenon's healing (ar-ws-lunar-phenomenon.ts);
//   - a drinker's temporary hit points (authored-spend-divine-dra.ts):
//     Restorative Reagents;
//   - a paladin's temporary hit points (authored-spend-divine.ts):
//     Inspiring Smite;
//   - a spell's temporary hit points and a feast's hit point maximum
//     (cast-buff.ts): False Life and Heroes' Feast;
//   - a maneuver's temporary hit points (maneuver-uses.ts): Rally;
//   - temporary hit points as a turn ends (authored-turns.ts): Twilight
//     Sanctuary;
//   - a pool of dice that heals another, a pool that heals another and a
//     pool's temporary hit points for another (resource-tools.ts): Healing
//     Light, Stim Injector and Inspiring Leader;
//   - the temporary hit points a feature adds to a stim (genre-a-heals.ts):
//     Extraction;
//   - a slot burned to heal a beast's form (mutations.ts): Combat Wild Shape;
//   - a shifter's form (mt-species-spends.ts): Shifting, Beasthide;
//   - a spend's row that heals and one that gives temporary hit points
//     (authored-spend-effects.ts): Field Repair, and Activate Cannon's
//     protector;
//   - a draught (genre-b-cure.ts): Emergency Draught;
//   - the temporary hit points of a spell's variant (cast-buff.ts): Enhance
//     Ability, bear's endurance;
//   - hit points regained as a turn ends (authored-turns.ts): Protective
//     Spirit;
//   - a garden's healing as a turn starts (genre-cc-a-turns.ts): Garden of
//     Grief;
//   - a counselled companion's hit die at a short rest
//     (genre-b-mystery-rest.ts): Talking Cure;
//   - the hit points a stabilized patient wakes with
//     (genre-a-dark-fantasy-vitals.ts): Triage, the one roll here the GM
//     makes, on nobody's sheet and for the GM's eyes;
//   - a drone mended as its rigger's turn starts
//     (genre-a-cyberpunk-drones.ts): Self-Repair Protocol.
// Each of these was changed on its line to say another sentence, and its
// case failed.
//
// Not driven here:
//   - three lines that hand the door a builder's fields and store no roll
//     under the bundled rules, because every row that reaches them gives a
//     flat amount, and a flat amount gets no card (roll-card.ts wordedCard,
//     character-roll.ts rollOwnDice): the temporary hit points a spend's
//     buff lays (authored-spend-effects.ts, case "buff": Symbiotic Entity
//     gives four a level), hit points regained as a turn starts
//     (authored-turns.ts authoredTurnStart: Elder Champion's 10, The Engine
//     Eternal's 5, Autodoc Implant's and The Body Is a Prayer's Wisdom
//     modifier) and Flock's Shepherd (genre-b-post-apocalyptic-spends.ts:
//     the level and the Wisdom modifier). A wrong sentence's id on one of
//     them changes nothing a table sees until a row there rolls dice; a case
//     belongs here the day one does.
//     scripts/test-roll-sentence-sites.mjs holds that a builder's call
//     stands there and no sentence, and scripts/test-roll-words.mjs holds
//     what each builder says with the fields the line gives it;
//   - a buff's temporary hit points for somebody else (resource-tools.ts):
//     Fighting Spirit runs the line for its holder, and no bundled pool's
//     buff gives them to another;
//   - a creature the GM keeps off the board: every roll here is for a
//     character, whom every seat sees. scripts/test-roll-words.mjs holds a
//     hidden creature a healing die names to "someone unseen".
// scripts/test-roll-words.mjs holds every one of these sentences word for
// word, the ones above too.
//
// Every class, feat, feature, spell and item is one the bundled rules know,
// so the suite reads the same with and without a content pack.

import assert from "node:assert/strict";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-enforce-healing-dice-words");
const world = await openWorld({ campaign: { maxPlayers: 40 }, gameSettings: { dicePolicy: "real_allowed" } });
const kit = await combatKit(world);

const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { startTurnConditions } = await import("../src/lib/dm/condition-tick.ts");
const { endTurns } = await import("../src/lib/dm/turn-end.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { rollCardLabel, rollKindLabel } = await import("../src/lib/roll-labels.ts");
const { DICE_WORDS_VERSION, HEALING_DICE_VERSION, makesWords, rollSentence } = await import("../src/lib/roll-words.ts");
const submitRoute = await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]");

const reader = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const fr = reader("fr");
const es = reader("es");
const de = reader("de");

// The two versions these rolls are made in, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([DICE_WORDS_VERSION, HEALING_DICE_VERSION], [9, 13]);

// ---- the table ----

const SLOTS = { 1: { max: 4, used: 0 }, 2: { max: 3, used: 0 } };
const POUCH = [{ name: "Potion of Healing", qty: 2 }, { name: "Healer's kit", qty: 1 }];
const brakk = world.addHero({ name: "Brakk", class: "fighter", level: 3, maxHp: 30, abilities: { str: 16, con: 10 }, proficiencies: TRAINED });
const tam = world.addHero({ name: "Tam", class: "rogue", level: 3, maxHp: 30, abilities: { dex: 16, con: 10 }, proficiencies: TRAINED });
const mira = world.addHero({
  name: "Mira", class: "cleric", level: 5, maxHp: 30, abilities: { wis: 16, con: 10 }, proficiencies: TRAINED,
  spellcasting: { ability: "wis", slots: SLOTS, prepared: ["Cure Wounds"], known: [], cantrips: [] }, equipment: POUCH, feats: ["Healer"],
});
const fenn = world.addHero({
  name: "Fenn", class: "cleric", level: 11, maxHp: 30, abilities: { wis: 16, con: 10 }, proficiencies: TRAINED, gold: 1000,
  spellcasting: { ability: "wis", slots: { 6: { max: 1, used: 0 } }, prepared: ["Heroes' Feast"], known: [], cantrips: [] },
});
const oren = world.addHero({ name: "Oren", class: "paladin", subclass: "Oath of the Crown", level: 9, maxHp: 30, abilities: { str: 16, cha: 16, con: 10 }, proficiencies: TRAINED });
const pia = world.addHero({ name: "Pia", class: "cleric", subclass: "Peace Domain", level: 9, maxHp: 30, abilities: { wis: 16, con: 10 }, proficiencies: TRAINED });
const una = world.addHero({ name: "Una", class: "cleric", subclass: "Twilight Domain", level: 9, maxHp: 30, abilities: { wis: 16, con: 10 }, proficiencies: TRAINED });
const rolf = world.addHero({
  name: "Rolf", class: "fighter", subclass: "Battle Master", level: 5, maxHp: 30, abilities: { str: 16, cha: 14, con: 10 }, proficiencies: TRAINED,
  features: [{ name: "Maneuver: Rally", source: "choice" }],
});
const wim = world.addHero({
  name: "Wim", class: "wizard", level: 3, maxHp: 30, abilities: { int: 16, con: 10 }, proficiencies: TRAINED,
  spellcasting: { ability: "int", slots: { 1: { max: 4, used: 0 } }, prepared: ["False Life"], known: [], cantrips: [] },
});
const moe = world.addHero({ name: "Moe", class: "monk", subclass: "Way of Mercy", level: 17, maxHp: 80, abilities: { dex: 16, wis: 16, con: 10 }, proficiencies: TRAINED });
const sela = world.addHero({
  name: "Sela", class: "druid", subclass: "Circle of Stars", level: 6, maxHp: 40, abilities: { wis: 16, con: 10 }, proficiencies: TRAINED,
  spellcasting: { ability: "wis", slots: SLOTS, prepared: ["Cure Wounds"], known: [], cantrips: [] },
});
const ivo = world.addHero({
  name: "Ivo", class: "sorcerer", subclass: "Divine Soul", level: 6, maxHp: 40, abilities: { cha: 16, con: 10 }, proficiencies: TRAINED,
  spellcasting: { ability: "cha", slots: SLOTS, prepared: [], known: ["Cure Wounds"], cantrips: [] },
});
const ada = world.addHero({ name: "Ada", class: "artificer", subclass: "Alchemist", level: 9, maxHp: 40, abilities: { int: 16, con: 10 }, proficiencies: TRAINED });
const luna = world.addHero({ name: "Luna", class: "sorcerer", subclass: "Lunar Sorcery", level: 18, maxHp: 80, abilities: { cha: 16, con: 10 }, proficiencies: TRAINED });
const gale = world.addHero({
  name: "Gale", class: "paladin", subclass: "Oath of Glory", level: 3, maxHp: 40, abilities: { str: 16, cha: 16, con: 10 }, proficiencies: TRAINED,
  equipment: [{ name: "Longsword", qty: 1, equipped: true }],
  spellcasting: { ability: "cha", slots: { 1: { max: 3, used: 0 } }, prepared: [], known: [], cantrips: [] },
});
const sami = world.addHero({ name: "Sami", class: "fighter", subclass: "Samurai", level: 3, maxHp: 30, abilities: { str: 16, con: 10 }, proficiencies: TRAINED });
const nyx = world.addHero({ name: "Nyx", class: "warlock", subclass: "The Genie", level: 14, maxHp: 80, abilities: { cha: 16, con: 10 }, proficiencies: TRAINED });
// The holders of the features a spend's row, a turn and a rest roll for, the
// genre classes' among them: each as its class table builds it at that
// level, with the same scores, so every modifier but Dexterity and
// Constitution (+2) is +3.
const SCORES = { str: 16, dex: 14, con: 14, int: 16, wis: 16, cha: 16 };
const holder = (name, build) => world.addHero({ name, maxHp: 60, abilities: SCORES, proficiencies: TRAINED, ...build });
const cele = holder("Cele", { class: "warlock", subclass: "The Celestial", level: 3 });
const doc = holder("Doc", { class: "trauma_doc", subclass: "Combat Medevac", level: 7 });
const lea = holder("Lea", { class: "fighter", level: 5, feats: ["Inspiring Leader"] });
const lune = holder("Lune", {
  class: "druid", subclass: "Circle of the Moon", level: 2,
  spellcasting: { ability: "wis", slots: { 1: { max: 3, used: 0 } }, prepared: [], known: [], cantrips: [] },
});
const shif = holder("Shif", {
  class: "fighter", level: 5, race: "shifter", racialChoices: { variant: "beasthide" },
  features: [{ name: "Beasthide (shifted: an extra 1d6 temporary hit points and 1 more AC)", source: "race" }],
});
const mack = holder("Mack", { class: "machinist", level: 1 });
const reed = holder("Reed", { class: "paladin", subclass: "Oath of Redemption", level: 15 });
const alma = holder("Alma", { class: "alchemist", subclass: "The Vitriolic School", level: 5 });
const bea = holder("Bea", {
  class: "cleric", level: 5,
  spellcasting: { ability: "wis", slots: SLOTS, prepared: ["Enhance Ability"], known: [], cantrips: [] },
});
const alie = holder("Alie", { class: "alienist", level: 1 });
const plag = holder("Plag", { class: "plague_doctor", subclass: "The Crow Guild", level: 6 });
const grav = holder("Grav", { class: "grave_knight", subclass: "Court of the Wilted Rose", level: 11 });
const arti = holder("Arti", {
  class: "artificer", subclass: "Artillerist", level: 3,
  spellcasting: { ability: "int", slots: { 1: { max: 3, used: 0 } }, prepared: [], known: [], cantrips: [] },
});
const rigg = holder("Rigg", { class: "rigger", subclass: "Drone Jockey", level: 9 });
const HEROES = [brakk, tam, mira, fenn, oren, pia, una, rolf, wim, moe, sela, ivo, ada, luna, gale, sami, nyx, cele, doc, lea, lune, shif, mack, reed, alma, bea, alie, plag, grav, arti, rigg];
const BASE = Object.fromEntries(HEROES.map((hero) => [hero.id, world.sheet(hero.id)]));

// Every sheet as it was made, at its full hit points but for the ones a
// case names, who stand at 5; nobody on physical dice, no card open, no roll
// on record and no die named.
function reset(hurt = [tam]) {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
  const low = new Set(hurt.map((hero) => hero.id));
  for (const hero of HEROES) {
    setMemberRealDice(world.campaignId, hero.userId, false);
    const base = BASE[hero.id];
    world.patch(hero.id, {
      currentHp: low.has(hero.id) ? 5 : base.maxHp, maxHp: base.maxHp, tempHp: 0, conditions: [], conditionMeta: {}, deathSaves: null,
      resources: base.resources, equipment: base.equipment, spellcasting: base.spellcasting,
    });
  }
  world.clearDice();
  world.diceLog();
}

// A call with its dice named, and every roll it stored, oldest first. Every
// face named is one the call rolled, and every die it rolled is one named.
// `keep`: the rolls already on record stay there, for a call that reads them
// back.
async function rolled(faces, run) {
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
  return { out, made: listRecentRolls(world.campaignId, 200).filter((roll) => !known.has(roll.id)).reverse() };
}

const spend = (sheet, resource, args = {}) => world.invoke("use_resource", { characterId: sheet.id, resource, ...args });

const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });
const feature = (name) => ({ kind: "feature", name });
const spell = (key, name) => ({ kind: "spell", key, name });
// A die's sentence of the thirteenth version: how it is said and what it
// names, and whom it is for where that is somebody else.
const die = (said, target = null) => ({ die: said, ...(target ? { targets: [asSheet(target)] } : {}), worded: HEALING_DICE_VERSION });

// The sentences this suite's rolls are said in, written out as the
// dictionaries key them, each held to its French line: a card that fell back
// on English would hold nothing of it.
const says = (locale, sentence, vars) => translate(locale, sentence, vars);
assert.equal(says("fr", "{source}: healing", { source: "X" }), "X : soins");
assert.equal(says("fr", "{source}: healing on {target}", { source: "X", target: "Y" }), "X : soins sur Y");
assert.equal(says("fr", "{source}: temporary hit points", { source: "X" }), "X : points de vie temporaires");
assert.equal(says("fr", "{source}: temporary hit points on {target}", { source: "X", target: "Y" }), "X : points de vie temporaires sur Y");
assert.equal(says("fr", "{source} on {target}", { source: "X", target: "Y" }), "X sur Y");
assert.equal(says("fr", "{source} on {target} ({dice})", { source: "X", target: "Y", dice: "1d4" }), "X sur Y (1d4)");
assert.equal(says("fr", "{thing}: {owner}'s hit point maximum", { thing: "X", owner: "Y" }), "X : maximum de points de vie de Y");

// One roll held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `parts`: its fields,
// whole. `sheet`: the character whose roll it is, or `gm: true` for dice the
// GM rolls, on nobody's sheet and for the GM's eyes. `french`, `spanish`,
// `german`: its words on a card.
function holds(roll, { before, parts, sheet, gm = false, french, spanish, german }) {
  assert.ok(roll, `no roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "custom", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  // Its parts are these and nothing more.
  assert.deepEqual(roll.parts, parts, `${what}: its parts, whole`);
  assert.equal(roll.characterId, gm ? null : sheet.id, `${what}: the character it is recorded for`);
  assert.equal(roll.visibility, gm ? "dm" : "public", `${what}: who may see it`);
  assert.equal(roll.dc, null, `${what}: it is rolled against no number`);
  for (const [t, words, table] of [[fr, french, "French"], [es, spanish, "Spanish"], [de, german, "German"]]) {
    if (words !== undefined) {
      assert.equal(rollCardLabel(t, roll, sheet?.name), `${gm ? "" : `${sheet.name} · `}${rollKindLabel(t, "custom")} (${behindFront(translate, t.locale, words, roll, gm ? null : sheet)})`, `${what}: a ${table} table's card`);
    }
  }
}

// The card a seat on physical dice is dealt, answered with the faces given.
async function enter(hero, faces) {
  const [pending, ...more] = listOpenPendingRolls(world.campaignId).filter((entry) => entry.userId === hero.userId);
  assert.ok(pending, `no roll card went to ${hero.name}'s seat: the server threw the dice`);
  assert.equal(more.length, 0, "one card at a time");
  world.signIn({ id: hero.userId });
  const landed = await call(submitRoute, "POST", { dice: faces }, { campaignId: world.campaignId, pendingRollId: pending.id });
  assert.equal(landed.status, 200, `the dice were not taken: ${JSON.stringify(landed.json).slice(0, 200)}`);
  return pending;
}

// ---- dice said with what rolled them, and the dice after ----

await test("Second Wind (use_resource): the d10 and the fighter's level is \"Second Wind (1d10+3)\", the feature and its dice, in the thirteenth version of the words, which a French table reads \"Second souffle\"", async () => {
  reset([brakk]);
  const { made } = await rolled([4], () => spend(brakk, "Second Wind"));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Second Wind (1d10+3)",
    parts: die({ say: "dice_after", from: feature("Second Wind"), dice: "1d10+3" }),
    sheet: brakk,
    french: "Second souffle (1d10+3)",
    spanish: "Second Wind (1d10+3)",
    german: "Second Wind (1d10+3)",
  });
  assert.equal(world.sheet(brakk.id).currentHp, 12);
});

await test("a pool's temporary hit points (use_resource Fighting Spirit): \"Fighting Spirit (temporary HP) (5)\", the feature, that the hit points are temporary, and what it gives where its dice would stand", async () => {
  reset([]);
  const { made } = await rolled([], () => spend(sami, "Fighting Spirit"));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Fighting Spirit (temporary HP) (5)",
    parts: die({ say: "temporary_dice", from: feature("Fighting Spirit"), dice: "5" }),
    sheet: sami,
    french: "Fighting Spirit (PV temporaires) (5)",
    spanish: "Fighting Spirit (PG temporales) (5)",
    german: "Fighting Spirit (temporäre TP) (5)",
  });
  assert.equal(world.sheet(sami.id).tempHp, 5);
});

await test("the long rests a use stays gone (use_resource Limited Wish): the d4 is \"Limited Wish: long rests until it returns (1d4)\", the feature and its dice", async () => {
  reset([]);
  const { made } = await rolled([2], () => spend(nyx, "Limited Wish"));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Limited Wish: long rests until it returns (1d4)",
    parts: die({ say: "rests_until_returns", from: feature("Limited Wish"), dice: "1d4" }),
    sheet: nyx,
    french: "Limited Wish : repos longs avant son retour (1d4)",
    spanish: "Limited Wish: descansos largos hasta que vuelva (1d4)",
    german: "Limited Wish: lange Rasten bis zur Rückkehr (1d4)",
  });
});

await test("a potion drunk (use_item Potion of Healing): its 2d4+2 is \"Potion of Healing (2d4+2)\", the potion an item by its key, which a French table reads by its French name", async () => {
  reset([mira]);
  const { made } = await rolled([1, 2], () => world.invoke("use_item", { characterId: mira.id, item: "Potion of Healing" }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Potion of Healing (2d4+2)",
    parts: die({ say: "dice_after", from: { kind: "item", key: "potion of healing", name: "Potion of Healing" }, dice: "2d4+2" }),
    sheet: mira,
    french: "Potion de guérison (2d4+2)",
    spanish: "Potion of Healing (2d4+2)",
    german: "Heiltrank (2d4+2)",
  });
  assert.equal(world.sheet(mira.id).currentHp, 10);
});

await test("a potion poured for another, on physical dice (use_item with targetCharacterId, then the dice entered): \"Potion of Healing on Tam (2d4+2) (physical)\", whom it is for by their id, and that the dice were the player's own said last, as before", async () => {
  reset();
  setMemberRealDice(world.campaignId, mira.userId, true);
  const out = await world.invoke("use_item", { characterId: mira.id, item: "Potion of Healing", targetCharacterId: tam.id });
  assert.equal(out.ok, true, `refused: ${out.error}`);
  assert.equal(out.result.parked, true, `the call did not wait: ${JSON.stringify(out.result).slice(0, 200)}`);
  const pending = await enter(mira, [1, 2]);
  assert.equal(pending.detail, "Potion of Healing on Tam (2d4+2)", "the card the seat was dealt");
  const made = listRecentRolls(world.campaignId, 40);
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Potion of Healing on Tam (2d4+2) (physical)",
    parts: { ...die({ say: "dice_after_on", from: { kind: "item", key: "potion of healing", name: "Potion of Healing" }, dice: "2d4+2" }, tam), physical: true },
    sheet: mira,
    french: "Potion de guérison sur Tam (2d4+2) (dés physiques)",
  });
  assert.equal(world.sheet(tam.id).currentHp, 10);
});

await test("a healing spell (heal with casterId and spell): \"Cure Wounds on Tam (1d8+3)\", the spell by its key and whom it heals by their id, which a French table reads \"Soins sur Tam (1d8+3)\"; cast on its caster it names them too, as before", async () => {
  reset([tam, mira]);
  const other = await rolled([5], () => world.invoke("heal", { characterId: tam.id, casterId: mira.id, spell: "Cure Wounds", reason: "a hand on the wound" }));
  assert.equal(other.made.length, 1);
  holds(other.made[0], {
    before: "Cure Wounds on Tam (1d8+3)",
    parts: die({ say: "dice_after_on", from: spell("cure wounds", "Cure Wounds"), dice: "1d8+3" }, tam),
    sheet: mira,
    french: "Soins sur Tam (1d8+3)",
    spanish: "Cure Wounds sobre Tam (1d8+3)",
    german: "Cure Wounds auf Tam (1d8+3)",
  });
  const own = await rolled([5], () => world.invoke("heal", { characterId: mira.id, casterId: mira.id, spell: "Cure Wounds", reason: "a hand on her own wound" }));
  assert.equal(own.made.length, 1);
  holds(own.made[0], {
    before: "Cure Wounds on Mira (1d8+3)",
    parts: die({ say: "dice_after_on", from: spell("cure wounds", "Cure Wounds"), dice: "1d8+3" }, mira),
    sheet: mira,
    french: "Soins sur Mira (1d8+3)",
  });
});

await test("Empowered Healing (heal, then use_resource Empowered Healing): the die rolled again is \"Cure Wounds on Tam (1d8) (Empowered Healing)\", the spell's own sentence with the feature after it in brackets, where the site wrote \"Empowered Healing: Cure Wounds on Tam (1d8)\" before", async () => {
  reset();
  await rolled([1], () => world.invoke("heal", { characterId: tam.id, casterId: ivo.id, spell: "Cure Wounds", reason: "a hand on the wound" }));
  const { made } = await rolled([8], () => spend(ivo, "Empowered Healing"));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Cure Wounds on Tam (1d8) (Empowered Healing)",
    parts: { ...die({ say: "dice_after_on", from: spell("cure wounds", "Cure Wounds"), dice: "1d8" }, tam), notes: [{ typed: "Empowered Healing" }] },
    sheet: ivo,
    french: "Soins sur Tam (1d8) (Empowered Healing)",
    spanish: "Cure Wounds sobre Tam (1d8) (Empowered Healing)",
    german: "Cure Wounds auf Tam (1d8) (Empowered Healing)",
  });
  assert.equal(world.sheet(tam.id).currentHp, 16, "the 1 rolled again as an 8");
});

await test("the Healer feat's kit (use_item Healer's kit on another): \"Healer: a healer's kit use on Tam (1d6 + 4 + 3 Hit Dice)\", a sentence of its own with the Hit Dice it counts", async () => {
  reset();
  const { made } = await rolled([2], () => world.invoke("use_item", { characterId: mira.id, item: "Healer's kit", targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Healer: a healer's kit use on Tam (1d6 + 4 + 3 Hit Dice)",
    parts: die({ say: "healers_kit", at: 3 }, tam),
    sheet: mira,
    french: "Soigneur : une utilisation de trousse de soins sur Tam (1d6 + 4 + 3 dés de vie)",
    spanish: "Sanador: un uso de kit de sanador sobre Tam (1d6 + 4 + 3 Dados de Golpe)",
    german: "Heiler: eine Anwendung eines Heilersets auf Tam (1d6 + 4 + 3 Trefferwürfel)",
  });
  assert.equal(world.sheet(tam.id).currentHp, 14);
});

// ---- a feature's healing ----

await test("one roll shared out (use_resource Channel Divinity, turn the tide): \"Turn the Tide: healing\", the feature and nobody", async () => {
  reset([tam, brakk]);
  const { made } = await rolled([4], () => spend(oren, "Channel Divinity", { variant: "turn the tide" }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Turn the Tide: healing",
    parts: die({ say: "healing", from: feature("Turn the Tide") }),
    sheet: oren,
    french: "Turn the Tide : soins",
    spanish: "Turn the Tide: curación",
    german: "Turn the Tide: Heilung",
  });
});

await test("a roll for each creature (use_resource Channel Divinity, balm of peace): \"Balm of Peace: healing on Tam\" and \"... on Brakk\", each creature by its id", async () => {
  reset([tam, brakk]);
  const { made } = await rolled([1, 1, 6, 6], () => spend(pia, "Channel Divinity", { variant: "balm of peace" }));
  assert.equal(made.length, 2);
  for (const roll of made) {
    const healed = [tam, brakk].find((hero) => roll.detail.endsWith(hero.name));
    assert.ok(healed, `"${roll.detail}" names neither creature`);
    holds(roll, {
      before: `Balm of Peace: healing on ${healed.name}`,
      parts: die({ say: "healing_on", from: feature("Balm of Peace") }, healed),
      sheet: pia,
      french: `Balm of Peace : soins sur ${healed.name}`,
      spanish: `Balm of Peace: curación sobre ${healed.name}`,
      german: `Balm of Peace: Heilung auf ${healed.name}`,
    });
  }
  assert.notEqual(made[0].detail, made[1].detail);
});

await test("a monk's healing hand (use_resource Hand of Healing): \"Hand of Healing: healing on Tam\"", async () => {
  reset();
  const { made } = await rolled([6], () => spend(moe, "Hand of Healing", { targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], { before: "Hand of Healing: healing on Tam", parts: die({ say: "healing_on", from: feature("Hand of Healing") }, tam), sheet: moe, french: "Hand of Healing : soins sur Tam" });
  assert.equal(world.sheet(tam.id).currentHp, 14);
});

await test("Hand of Ultimate Mercy (use_resource on a dead character): \"Moe: Hand of Ultimate Mercy on Tam\", the monk in front, the feature and whom it brings back", async () => {
  reset([]);
  world.patch(tam.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  const { made } = await rolled([5, 5, 5, 5], () => spend(moe, "Hand of Ultimate Mercy", { targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Moe: Hand of Ultimate Mercy on Tam",
    parts: { die: { say: "on_target", from: feature("Hand of Ultimate Mercy"), who: asSheet(moe) }, targets: [asSheet(tam)], worded: HEALING_DICE_VERSION },
    sheet: moe,
    french: "Moe : Hand of Ultimate Mercy sur Tam",
    spanish: "Moe: Hand of Ultimate Mercy sobre Tam",
    german: "Moe: Hand of Ultimate Mercy auf Tam",
  });
  assert.equal(world.sheet(tam.id).currentHp, 23);
});

await test("the Chalice's second healing (heal by a druid in Starry Form: Chalice): after the spell's own \"Cure Wounds on Tam (1d8+3)\" comes \"Starry Form (Chalice): healing on Brakk\"", async () => {
  reset([tam, brakk]);
  world.patch(sela.id, { conditions: ["Starry Form: Chalice"] });
  const { made } = await rolled([4, 2], () => world.invoke("heal", { characterId: tam.id, casterId: sela.id, spell: "Cure Wounds", reason: "starlight on the wound" }));
  assert.deepEqual(made.map((roll) => roll.detail).sort(), ["Cure Wounds on Tam (1d8+3)", "Starry Form (Chalice): healing on Brakk"]);
  holds(made.find((roll) => roll.detail.startsWith("Starry Form")), {
    before: "Starry Form (Chalice): healing on Brakk",
    parts: die({ say: "healing_on", from: feature("Starry Form (Chalice)") }, brakk),
    sheet: sela,
    french: "Starry Form (Chalice) : soins sur Brakk",
  });
});

await test("a phenomenon's healing (use_resource Lunar Phenomenon, full moon): \"Lunar Phenomenon: healing on Tam\"", async () => {
  reset();
  const phase = await spend(luna, "Lunar Phase", { variant: "Full Moon" });
  assert.ok(phase.ok || /already/.test(phase.error ?? ""), phase.error);
  const { made } = await rolled([4, 4, 4], () => spend(luna, "Lunar Phenomenon", { variant: "full moon", targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], { before: "Lunar Phenomenon: healing on Tam", parts: die({ say: "healing_on", from: feature("Lunar Phenomenon") }, tam), sheet: luna, french: "Lunar Phenomenon : soins sur Tam" });
});

// ---- temporary hit points and a hit point maximum ----

await test("a drinker's temporary hit points (use_resource Experimental Elixir on another): \"Restorative Reagents: temporary hit points on Tam\"", async () => {
  reset();
  // The d6 for the elixir's effect (a 2 is swiftness), then the 2d6.
  const { made } = await rolled([2, 4, 5], () => spend(ada, "Experimental Elixir", { targetCharacterId: tam.id }));
  const roll = made.find((entry) => entry.detail.startsWith("Restorative Reagents"));
  holds(roll, {
    before: "Restorative Reagents: temporary hit points on Tam",
    parts: die({ say: "temporary_hp_on", from: feature("Restorative Reagents") }, tam),
    sheet: ada,
    french: "Restorative Reagents : points de vie temporaires sur Tam",
    spanish: "Restorative Reagents: puntos de golpe temporales sobre Tam",
    german: "Restorative Reagents: temporäre Trefferpunkte auf Tam",
  });
  assert.equal(world.sheet(tam.id).tempHp, 12);
});

await test("a spell's temporary hit points (cast_buff False Life): \"False Life: temporary hit points\", the spell by its key, which a French table reads by its French name", async () => {
  reset();
  const { made } = await rolled([3], () => world.invoke("cast_buff", { characterId: wim.id, spell: "False Life" }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "False Life: temporary hit points",
    parts: die({ say: "temporary_hp", from: spell("false life", "False Life") }),
    sheet: wim,
    french: "Simulacre de vie : points de vie temporaires",
    spanish: "False Life: puntos de golpe temporales",
    german: "False Life: temporäre Trefferpunkte",
  });
  assert.equal(world.sheet(wim.id).tempHp, 7);
});

await test("a feast's hit point maximum (cast_buff Heroes' Feast over one diner): \"Heroes' Feast: Brakk's hit point maximum\", the spell and whose maximum it raises", async () => {
  reset([]);
  const { made } = await rolled([5, 5], () => world.invoke("cast_buff", { characterId: fenn.id, spell: "Heroes' Feast", targetCharacterIds: [brakk.id], level: 6 }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Heroes' Feast: Brakk's hit point maximum",
    parts: die({ say: "hp_maximum", from: spell("heroes feast", "Heroes' Feast"), of: asSheet(brakk) }),
    sheet: fenn,
    french: "Festin des héros : maximum de points de vie de Brakk",
    spanish: "Heroes' Feast: máximo de puntos de golpe de Brakk",
    german: "Heroes' Feast: Trefferpunktemaximum von Brakk",
  });
});

await test("a maneuver's temporary hit points (use_resource Superiority Dice, rally): \"Rolf: Rally\", a die said plain with the fighter in front, in the ninth version of the words, which had its sentence already", async () => {
  reset();
  const { made } = await rolled([5], () => spend(rolf, "Superiority Dice", { variant: "rally", targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Rolf: Rally",
    parts: { die: { say: "plain", from: feature("Rally"), who: asSheet(rolf) }, worded: DICE_WORDS_VERSION },
    sheet: rolf,
    french: "Rolf : Ralliement",
    spanish: "Rolf: Rally",
    german: "Rolf: Rally",
  });
  assert.equal(world.sheet(tam.id).tempHp, 7);
});

await test("a paladin's temporary hit points (pc_attack with a smite, then use_resource Channel Divinity, inspiring smite): \"Inspiring Smite: temporary hit points\"", async () => {
  reset();
  await kit.fight(1, { heroFaces: Object.fromEntries(world.sheets().map((sheet) => [sheet.id, sheet.id === gale.id ? 19 : 3])) });
  const [enemy] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 300, currentHp: 300 });
  kit.place(gale.id, 5, 5);
  kit.place(enemy.id, 6, 5);
  kit.place(tam.id, 4, 5);
  kit.giveTurn(gale.id);
  kit.freshRound();
  const smite = await kit.swing(gale.id, enemy.id, [18, 4, 4, 4], { smite: 1 });
  assert.equal(smite.ok, true, `the smite was refused: ${smite.error}`);
  const { made } = await rolled([5, 5], () => spend(gale, "Channel Divinity", { variant: "inspiring smite", targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Inspiring Smite: temporary hit points",
    parts: die({ say: "temporary_hp", from: feature("Inspiring Smite") }),
    sheet: gale,
    french: "Inspiring Smite : points de vie temporaires",
  });
  await kit.endFight();
});

await test("temporary hit points as a turn ends (use_resource Channel Divinity, twilight sanctuary, then a character's turn ends in the sphere): \"Channel Divinity: Twilight Sanctuary: temporary hit points\", the feature as its row names it, and the cleric's roll", async () => {
  reset([]);
  await kit.fight(1, { heroFaces: Object.fromEntries(world.sheets().map((sheet) => [sheet.id, sheet.id === una.id ? 19 : 3])) });
  kit.place(una.id, 5, 5);
  kit.place(tam.id, 5, 6);
  kit.giveTurn(una.id);
  kit.freshRound();
  await rolled([], () => spend(una, "Channel Divinity", { variant: "twilight sanctuary" }));
  const { made } = await rolled([3], () => endTurns(world.campaign(), world.encounter().id, [tam.id]));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Channel Divinity: Twilight Sanctuary: temporary hit points",
    parts: die({ say: "temporary_hp", from: feature("Channel Divinity: Twilight Sanctuary") }),
    sheet: una,
    french: "Channel Divinity: Twilight Sanctuary : points de vie temporaires",
    spanish: "Channel Divinity: Twilight Sanctuary: puntos de golpe temporales",
    german: "Channel Divinity: Twilight Sanctuary: temporäre Trefferpunkte",
  });
  assert.equal(world.sheet(tam.id).tempHp, 3 + 9);
  await kit.endFight();
});

// ---- a pool for another, a spend's row, a turn and a rest ----

// A fight with one character on their turn, Tam beside them and the creature
// far off, for as long as the case runs. The fight ends when the case fails
// too: left open, it would fail the cases after it for the open fight and
// hide what their own rolls say.
async function inFight(hero, run) {
  await kit.fight(1, { heroFaces: Object.fromEntries(world.sheets().map((sheet) => [sheet.id, sheet.id === hero.id ? 19 : 3])) });
  try {
    const [enemy] = world.enemies();
    kit.place(hero.id, 5, 5);
    kit.place(tam.id, 4, 5);
    kit.place(enemy.id, 12, 12);
    kit.giveTurn(hero.id);
    kit.freshRound();
    return await run();
  } finally {
    await kit.endFight();
  }
}

await test("a pool of dice that heals another (use_resource Healing Light with an amount): \"Healing Light on Tam (2d6)\", the feature, whom it heals by their id and the dice spent", async () => {
  reset();
  const { made } = await rolled([3, 4], () => spend(cele, "Healing Light", { targetCharacterId: tam.id, amount: 2 }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Healing Light on Tam (2d6)",
    parts: die({ say: "dice_after_on", from: feature("Healing Light"), dice: "2d6" }, tam),
    sheet: cele,
    french: "Healing Light sur Tam (2d6)",
    spanish: "Healing Light sobre Tam (2d6)",
    german: "Healing Light auf Tam (2d6)",
  });
  assert.equal(world.sheet(tam.id).currentHp, 12);
});

await test("a pool that heals another, and the temporary hit points a feature adds to it (use_resource Stim Injector by a trauma doc with Extraction): \"Stim Injector on Tam (2d6+3)\", then \"Extraction: temporary hit points\", the feature and nobody, as before", async () => {
  reset();
  // The stim's 2d6, then Extraction's d6.
  const { made } = await rolled([2, 3, 4], () => spend(doc, "Stim Injector", { targetCharacterId: tam.id }));
  assert.equal(made.length, 2);
  holds(made.find((roll) => roll.detail.startsWith("Stim Injector")), {
    before: "Stim Injector on Tam (2d6+3)",
    parts: die({ say: "dice_after_on", from: feature("Stim Injector"), dice: "2d6+3" }, tam),
    sheet: doc,
    french: "Stim Injector sur Tam (2d6+3)",
    spanish: "Stim Injector sobre Tam (2d6+3)",
    german: "Stim Injector auf Tam (2d6+3)",
  });
  holds(made.find((roll) => roll.detail.startsWith("Extraction")), {
    before: "Extraction: temporary hit points",
    parts: die({ say: "temporary_hp", from: feature("Extraction") }),
    sheet: doc,
    french: "Extraction : points de vie temporaires",
    spanish: "Extraction: puntos de golpe temporales",
    german: "Extraction: temporäre Trefferpunkte",
  });
  assert.equal(world.sheet(tam.id).currentHp, 13);
  assert.equal(world.sheet(tam.id).tempHp, 4);
});

await test("a pool's temporary hit points for another (use_resource Inspiring Leader): \"Inspiring Leader (temporary HP) on Tam (8)\", what it gives where its dice would stand and whom it is for", async () => {
  reset([]);
  const { made } = await rolled([], () => spend(lea, "Inspiring Leader", { targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Inspiring Leader (temporary HP) on Tam (8)",
    parts: die({ say: "temporary_dice_on", from: feature("Inspiring Leader"), dice: "8" }, tam),
    sheet: lea,
    french: "Leader inspirant (PV temporaires) sur Tam (8)",
    spanish: "Inspiring Leader (PG temporales) sobre Tam (8)",
    german: "Inspiring Leader (temporäre TP) auf Tam (8)",
  });
  assert.equal(world.sheet(tam.id).tempHp, 8);
});

await test("Combat Wild Shape (use_spell_slot by a Moon druid in a beast's form): the slot's d8 is \"Combat Wild Shape (1d8)\", the feature and its dice", async () => {
  reset([]);
  const { made } = await inFight(lune, async () => {
    await rolled([], () => spend(lune, "Wild Shape", { form: "wolf" }));
    kit.freshTurn();
    world.patch(lune.id, { wildShape: { ...world.sheet(lune.id).wildShape, beastHp: 1 } });
    const healed = await rolled([4], () => world.invoke("use_spell_slot", { characterId: lune.id, level: 1, spell: "Combat Wild Shape" }));
    assert.equal(world.sheet(lune.id).wildShape.beastHp, 5);
    return healed;
  });
  world.patch(lune.id, { wildShape: BASE[lune.id].wildShape });
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Combat Wild Shape (1d8)",
    parts: die({ say: "dice_after", from: feature("Combat Wild Shape"), dice: "1d8" }),
    sheet: lune,
    french: "Combat Wild Shape (1d8)",
    spanish: "Combat Wild Shape (1d8)",
    german: "Combat Wild Shape (1d8)",
  });
});

await test("Shifting (use_resource by a Beasthide shifter): the level and Constitution with the subtype's d6 is \"Shif: Shifting (Beasthide) temporary hit points\", the shifter in front and the form what it names", async () => {
  reset([]);
  const { made } = await rolled([4], () => spend(shif, "Shifting"));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Shif: Shifting (Beasthide) temporary hit points",
    parts: { die: { say: "temporary_hp_of", from: feature("Shifting (Beasthide)"), who: asSheet(shif) }, worded: HEALING_DICE_VERSION },
    sheet: shif,
    french: "Shif : Shifting (Beasthide), points de vie temporaires",
    spanish: "Shif: Shifting (Beasthide), puntos de golpe temporales",
    german: "Shif: Shifting (Beasthide), temporäre Trefferpunkte",
  });
  assert.equal(world.sheet(shif.id).tempHp, 5 + 2 + 4);
});

await test("a spend's row that heals (use_resource Field Repair on another): \"Field Repair: healing on Tam\"", async () => {
  reset();
  const { made } = await rolled([5], () => spend(mack, "Field Repair", { targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Field Repair: healing on Tam",
    parts: die({ say: "healing_on", from: feature("Field Repair") }, tam),
    sheet: mack,
    french: "Field Repair : soins sur Tam",
    spanish: "Field Repair: curación sobre Tam",
    german: "Field Repair: Heilung auf Tam",
  });
  assert.equal(world.sheet(tam.id).currentHp, 13);
});

await test("a draught (use_resource Emergency Draught, drunk by another): \"Emergency Draught: healing\", the feature and nobody, as before", async () => {
  reset();
  const { made } = await rolled([2, 3], () => spend(alma, "Emergency Draught", { targetCharacterId: tam.id }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Emergency Draught: healing",
    parts: die({ say: "healing", from: feature("Emergency Draught") }),
    sheet: alma,
    french: "Emergency Draught : soins",
    spanish: "Emergency Draught: curación",
    german: "Emergency Draught: Heilung",
  });
  assert.equal(world.sheet(tam.id).currentHp, 13);
});

await test("the temporary hit points of a spell's variant (cast_buff Enhance Ability, bear's endurance, on another): \"enhance ability (bear's endurance): temporary hit points on Tam\", named by the condition it lays, as before", async () => {
  reset([]);
  const { made } = await rolled([3, 4], () => world.invoke("cast_buff", { characterId: bea.id, spell: "Enhance Ability", variant: "bear's endurance", targetCharacterIds: [tam.id] }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "enhance ability (bear's endurance): temporary hit points on Tam",
    parts: die({ say: "temporary_hp_on", from: feature("enhance ability (bear's endurance)") }, tam),
    sheet: bea,
    french: "enhance ability (bear's endurance) : points de vie temporaires sur Tam",
    spanish: "enhance ability (bear's endurance): puntos de golpe temporales sobre Tam",
    german: "enhance ability (bear's endurance): temporäre Trefferpunkte auf Tam",
  });
  assert.equal(world.sheet(tam.id).tempHp, 7);
});

await test("hit points regained as a turn ends (a Redemption paladin below half their hit points ends a turn): \"Protective Spirit: hit points regained\", the feature as its row names it", async () => {
  reset([]);
  const { made } = await inFight(reed, async () => {
    world.patch(reed.id, { currentHp: 5 });
    const ended = await rolled([4], () => endTurns(world.campaign(), world.encounter().id, [reed.id]));
    // The d6 and half the paladin's level.
    assert.equal(world.sheet(reed.id).currentHp, 5 + 4 + 7);
    return ended;
  });
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Protective Spirit: hit points regained",
    parts: die({ say: "regained", from: feature("Protective Spirit") }),
    sheet: reed,
    french: "Protective Spirit : points de vie récupérés",
    spanish: "Protective Spirit: puntos de golpe recuperados",
    german: "Protective Spirit: zurückgewonnene Trefferpunkte",
  });
});

await test("a garden's healing as a turn starts (use_resource Garden of Grief, then an ally's turn starts among the roses): \"Garden of Grief: Tam's hit points regained\", whose hit points by their id, and the knight's roll", async () => {
  reset([]);
  const { made } = await inFight(grav, async () => {
    world.patch(tam.id, { currentHp: 5 });
    await rolled([], () => spend(grav, "Garden of Grief"));
    const started = await rolled([4], () => startTurnConditions(world.campaign(), world.encounter(), [tam.id]));
    assert.equal(world.sheet(tam.id).currentHp, 9);
    return started;
  });
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Garden of Grief: Tam's hit points regained",
    parts: die({ say: "owner_regained", from: feature("Garden of Grief"), of: asSheet(tam) }),
    sheet: grav,
    french: "Jardin du chagrin : points de vie récupérés par Tam",
    spanish: "Jardín de la aflicción: puntos de golpe recuperados por Tam",
    german: "Garten der Trauer: von Tam zurückgewonnene Trefferpunkte",
  });
});

await test("a counselled companion's hit die (take_rest, short, with an alienist at the table): \"Tam: Talking Cure (a hit die)\", the companion in front, on their own sheet", async () => {
  // Above half their hit points, so the rest spends none of the companion's
  // own hit dice for them.
  reset([]);
  world.patch(tam.id, { currentHp: 20 });
  const { made } = await rolled([6], () => world.invoke("take_rest", { kind: "short" }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Tam: Talking Cure (a hit die)",
    parts: { die: { say: "a_hit_die", from: feature("Talking Cure"), who: asSheet(tam) }, worded: HEALING_DICE_VERSION },
    sheet: tam,
    french: "Tam : Talking Cure (un dé de vie)",
    spanish: "Tam: Talking Cure (un Dado de Golpe)",
    german: "Tam: Talking Cure (ein Trefferwürfel)",
  });
  assert.equal(world.sheet(tam.id).currentHp, 26);
});

await test("the hit points a patient wakes with (stabilize by a plague doctor with Triage): after the Medicine check comes \"Triage: hit points Tam wakes with (1d4)\", the GM's dice, on nobody's sheet and for the GM's eyes, as before", async () => {
  reset([]);
  world.patch(tam.id, { currentHp: 0, conditions: ["unconscious", "prone"], conditionMeta: {}, deathSaves: { successes: 0, failures: 0, stable: false, dead: false } });
  // The Medicine check's d20, then the d4.
  const { made } = await rolled([15, 3], () => world.invoke("stabilize", { characterId: tam.id, healerId: plag.id }));
  assert.equal(made.length, 2);
  holds(made.find((roll) => roll.detail.startsWith("Triage")), {
    before: "Triage: hit points Tam wakes with (1d4)",
    parts: die({ say: "wakes_with", from: feature("Triage"), of: asSheet(tam), dice: "1d4" }),
    gm: true,
    french: "Triage : points de vie de Tam au réveil (1d4)",
    spanish: "Triage: puntos de golpe con los que despierta Tam (1d4)",
    german: "Triage: Trefferpunkte, mit denen Tam erwacht (1d4)",
  });
  assert.ok(world.sheet(tam.id).conditions.includes("triaged (3)"), "the d4's 3 is what the patient wakes with");
});

// The two cases that leave a creature of their own at the table come last.

await test("a spend's row that gives temporary hit points (use_resource Eldritch Cannon, then Activate Cannon, protector): \"Activate Cannon: temporary hit points\", the spend as its row names it, one roll for everybody near the cannon", async () => {
  reset([]);
  await rolled([], () => spend(arti, "Eldritch Cannon"));
  const { made } = await rolled([5], () => spend(arti, "Activate Cannon", { variant: "protector" }));
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Activate Cannon: temporary hit points",
    parts: die({ say: "temporary_hp", from: feature("Activate Cannon") }),
    sheet: arti,
    french: "Activate Cannon : points de vie temporaires",
    spanish: "Activate Cannon: puntos de golpe temporales",
    german: "Activate Cannon: temporäre Trefferpunkte",
  });
  assert.equal(world.sheet(tam.id).tempHp, 8);
});

await test("a drone mended as its rigger's turn starts (use_resource Drone Companion, then the rigger's turn starts with a drone hurt): \"Self-Repair Protocol: Drone regains\", the drone by its id, and the rigger's roll", async () => {
  reset([]);
  const built = await rolled([], () => spend(rigg, "Drone Companion"));
  const [drone] = built.out.result.summoned;
  const { made } = await inFight(rigg, async () => {
    world.patch(drone.characterId, { currentHp: 2 });
    const started = await rolled([3, 4], () => startTurnConditions(world.campaign(), world.encounter(), [rigg.id]));
    assert.equal(world.sheet(drone.characterId).currentHp, 9);
    return started;
  });
  assert.equal(made.length, 1);
  holds(made[0], {
    before: "Self-Repair Protocol: Drone regains",
    parts: die({ say: "owner_regains", from: feature("Self-Repair Protocol"), of: { kind: "sheet", id: drone.characterId, name: "Drone" } }),
    sheet: rigg,
    french: "Self-Repair Protocol : Drone récupère",
    spanish: "Self-Repair Protocol: Drone recupera",
    german: "Self-Repair Protocol: Drone gewinnt zurück",
  });
});

world.close();
finish();
