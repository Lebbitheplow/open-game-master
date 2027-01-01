// The fourth family's saves, each through its own door (issue #1064, step 2).
//
// The saves no cast forces write no sentence any more: the one a creature's
// hit asks, the one that ends a condition, the one damage forces on a
// concentrating caster, the one a GM asks before a binding condition lands,
// a rider's to stay mounted, a creature's own traits, a pet's and a mount's,
// and the death save. The site says what the save is in fields
// (src/lib/roll-parts.ts saveSaid, forcedSaveParts, deathSaveParts), the door
// stores the English sentence built from them, and a card is worded from the
// fields in the reader's language (src/lib/roll-words.ts). Each case runs a
// real call and holds every save of the family it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out as the site built it then;
//   - its parts make its words (`worded`): how the save is said, what forces
//     it or what it ends, whose that is and who rolls it; the ability a rule
//     reads back, and that it keeps concentration where it does; and the
//     version of the words they make, the third where the save is said as a
//     cast's is ("CON save vs Wolf's Bite") and the fourth where it is said
//     in a way that version did not have ("WIS save to end frightened");
//   - who it is recorded for is who it was before: a character's save on
//     their sheet and for the table, a creature's on no sheet and for the
//     GM's eyes, a pet's on no sheet and for the table, and on the turn of
//     the GM's call that made it;
//   - a French table's card reads in French, and here and there a Spanish
//     one in Spanish.
//
// A creature's, a pet's and a mount's save names its roller in front ("Rex:
// CON save vs Wolf's Bite"); a character's names them only where its site
// did (a creature's hit and the saddle do, a condition's end does not).
//
// The sites:
//   - a creature's hit that asks a save: of a character (src/lib/dm/
//     enemy-hit.ts), of another creature (enemy-hit-rows.ts), of a
//     character's pet (pet-strike.ts) and of their mount (mount-blow.ts);
//   - a character's natural attack whose hit asks one of a creature, a pet's
//     and a beast form's (natural-onhit.ts);
//   - the save that ends a condition at a turn's end: a character's and a
//     creature's (condition-tick.ts), a pet's (pet-conditions.ts), and a
//     pet's made again when it is hurt (pet-tools.ts);
//   - the save a lasting effect offers: a creature's, a character's, and a
//     character's against an effect the table cannot see, which says no more
//     than its ability (effect-saves.ts);
//   - a character fighting the party, whose save a site hands the creature's
//     door with no words (forced-save.ts);
//   - damage on a concentrating caster: a character's save
//     (concentration.ts), a creature's, and a creature's at disadvantage
//     from a Mage Slayer (enemy-damage.ts);
//   - Undead Fortitude (enemy-damage.ts), and a swallower hurt from inside
//     (swallow.ts);
//   - the save an AI GM's binding condition asks first: of a character
//     (ai-gate.ts) and of a creature (encounter-tools-extra.ts);
//   - a trap and a hazard sprung on a creature (enemy-trap.ts);
//   - a rider knocked prone: a character's save to stay in the saddle
//     (mount-thrown.ts) and a creature's to stay on its mount
//     (enemy-rider-falls.ts);
//   - a pet in a standing zone (pet-zones.ts) and on shaking ground
//     (zone-quake.ts);
//   - a pet and a mount caught in an area beside or under their character:
//     one the GM named in words of their own, one nothing names, a spell's
//     and a creature's (aoe-characters.ts, pet-save.ts, mount-area.ts);
//   - a creature's use, a GM's named source and a source nobody named, aimed
//     at a pet (pet-save.ts);
//   - a death save, alone and with what rode it, and its waiting card on a
//     seat that rolls its own dice (death.ts);
//   - the doors a pet's and a mount's save go through (pet-save-roll.ts,
//     mount-area.ts, mount-blow.ts), by every case above that names one;
//   - a creature the GM keeps off the board whose hit asked a character's
//     save: the table is sent it as "someone unseen's", on a reload and by
//     GET /rolls too, and a seen creature whose name holds the hidden one's
//     keeps its own.
//
// Every stat block here is written out and set by hand, or read off the
// bundled rulebook's own page, and every spell is one the bundled rules know,
// so the suite reads the same with and without a content pack.
import assert from "node:assert/strict";
import fs from "node:fs";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { behindFront } from "./lib/roll-front.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { settleQueue } from "./lib/enforce-narrator.mjs";
import { FULL_CASTER_SLOTS, slotsOf } from "./lib/enforce-spells.mjs";
import { readPage, rowOfBlock } from "./lib/srd-bestiary.mjs";

const { test, finish } = suite("test-enforce-save-roll-words");

const { parseMonster } = await import("../src/lib/bestiary/statblock.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { setMemberRealDice } = await import("../src/lib/db/campaigns.ts");
const { createDmTurn, getDmTurn, listOpenPendingRolls } = await import("../src/lib/db/dm-turns.ts");
const { patchEnemyConditions, setEnemyConcentration } = await import("../src/lib/db/encounters.ts");
const { getMounts, setMount } = await import("../src/lib/db/mounts.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { moveToSide } = await import("../src/lib/dm/combat-sides.ts");
const { skipCurrentTurn } = await import("../src/lib/dm/encounter-tools.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { ACTION_WORDS_VERSION, CAST_WORDS_VERSION, makesWords, rollSentence, SAVE_WORDS_VERSION, WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat, tablePayloadFor } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

// The four versions of the words, by their numbers: rows are never
// rewritten, so a number that moved would strand the ones already stored.
assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION], [1, 2, 3, 4]);

// ---- the table ----

const GEAR = [{ name: "Longsword", qty: 1, equipped: true }];
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: GEAR, ...more });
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

// A character's own creature, kept on their sheet.
const pet = (name, more = {}) => ({ name, kind: "other", form: "mastiff", hp: 300, maxHp: 300, ac: 10, speed: 40, attacks: [], notes: "", ...more });

// A creature's attack, and a hit that asks a save and deals poison besides.
const strike = (name, onHit) => ({ name, toHit: 4, damage: "1d6+2", type: "piercing", mode: "melee", ...(onHit ? { onHit } : {}) });
const venom = (save) => ({ save, dc: 12, damage: "1d4", damageType: "poison" });

// A hold a save ends at the end of each of its holder's turns.
const saveEnds = (ability) => ({ saveEnds: { ability, dc: 13 } });

// A character at 0 hit points, with no death save made yet.
const DYING = { currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 0 } };

const forget = (world) => {
  getDatabase().prepare("DELETE FROM pending_rolls WHERE campaign_id = ?").run(world.campaignId);
  getDatabase().prepare("DELETE FROM rolls WHERE campaign_id = ?").run(world.campaignId);
};

// A table of its own for each case, so no case's conditions, concentration
// or standing spells reach the next: the heroes by the sheets given, and a
// fight of creatures by name, each with the dummy's numbers and what the
// case adds to its stat block, on an open floor with nobody beside anybody.
// The first hero holds the floor, the others follow in the order given, then
// the creatures in the order of their names. The creatures come back by
// their names.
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
      const hp = wanted.hp ?? 400;
      foes[wanted.name] = kit.setEnemy(enemy.id, { ac: 12, maxHp: hp, currentHp: hp, stats: { ...DUMMY, ...(wanted.stats ?? {}) } });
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

// The pointer moves on once, as ending the current turn does: a creature up
// next starts its turn, and one whose turn it was ends it.
const nextTurn = (world) => skipCurrentTurn(world.campaignId);

// One call of an AI GM's turn, as the model makes it.
const aiCall = (world, name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: createDmTurn(world.campaignId, []).id }, { name, args });

// A character gets on a warhorse of the bundled mounts, kept under a name of
// its own and hardy enough to stand through every area a case lays on it.
async function saddle(world, rider) {
  const up = await world.invoke("mount_up", { characterId: rider.id, mount: "Warhorse" });
  assert.equal(up.ok, true, `refused: ${up.error}`);
  setMount(world.campaignId, rider.id, { ...getMounts(world.campaignId)[rider.id], name: "Shadowfax", hp: 200, maxHp: 200 });
  return getMounts(world.campaignId)[rider.id];
}

// A creature of the bundled rulebook, read off its page as the engine reads
// a pack's row.
const book = JSON.parse(fs.readFileSync(new URL("../src/lib/rulebook/srd-5.1.json", import.meta.url), "utf8"));
function srd(title) {
  const page = book.pages.find((entry) => entry.title === title && entry.kind === "monster");
  const parsed = parseMonster(rowOfBlock(title, readPage(page.md)));
  return parsed.stats ?? parsed;
}

// The kinds of the rolls a call stored, in the order it made them.
const kinds = (made) => made.map((roll) => roll.kind);
// The one save of a call that names this roller in front, or names nobody
// (null), where a call stores several in an order the case does not count on.
const saveOf = (made, who) => {
  const found = made.filter((roll) => roll.kind === "saving_throw" && (roll.parts?.save?.who?.name ?? null) === who);
  assert.equal(found.length, 1, `${found.length} saves were stored with ${who ? `"${who}"` : "nobody"} named in front`);
  return found[0];
};

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });
// A character's own creature has a name and no id.
const asPet = (name) => ({ kind: "pet", name });
const asMount = (name) => ({ kind: "mount", name });

// What a save is against, or what it ends, as its site says it. A spell's
// key is its name in lower case, for every spell named here; a creature's
// own action and a GM's own words have none.
const spell = (name) => ({ kind: "spell", key: name.toLowerCase(), name });
const action = (name) => ({ kind: "action", name });
const named = (name) => ({ kind: "effect", name });
// A condition the engine enforces has its id as its key.
const condition = (name) => ({ kind: "condition", key: name, name });
// What nobody named, by the engine's own names for it.
const AREA = { kind: "effect", key: "area", name: "area effect" };
const THE_AREA = { kind: "effect", key: "the_area", name: "the area" };
const THE_EFFECT = { kind: "effect", key: "the_effect", name: "the effect" };

// A save's ability, as what the roll was made with: what a rule reads back.
const ABILITY = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

// ---- the same in French and in Spanish ----

// The saves' sentences by their ids, written out as the dictionaries key
// them.
const SENTENCES = {
  vs: "{ability} save vs {source}",
  against: "{ability} save against {source}",
  plain: "{ability} save",
  end: "{ability} save to end {source}",
  end_hurt: "{ability} save to end {source}, hurt",
  keep_on: "{ability} save to keep concentration ({source})",
  concentration: "concentration on {source} ({ability} save)",
  concentration_slain: "concentration on {source} ({ability} save, Mage Slayer: disadvantage)",
  being: "{ability} save against being {source}",
  saddle: "{ability} save to stay in the saddle",
  stay_on: "{ability} save to stay on {source}",
  fortitude: "Undead Fortitude ({ability} save)",
  swallowed: "holding down what it swallowed ({ability} save)",
  morale: "holding its nerve ({ability} save)",
  rally: "finding its nerve again ({ability} save)",
  death: "death save",
};
const wordsIn = (locale) => (say, ability, source = "") => translate(locale, SENTENCES[say], { ability: ability ? translate(locale, ability.toUpperCase()) : "", source });
const sayFr = wordsIn("fr");
const sayEs = wordsIn("es");
const inFrontFr = (who, words) => translate("fr", "{who}: {words}", { who, words });
const inFrontEs = (who, words) => translate("es", "{who}: {words}", { who, words });
const ownedFr = (owner, thing) => translate("fr", "{owner}'s {thing}", { owner, thing });
const ownedEs = (owner, thing) => translate("es", "{owner}'s {thing}", { owner, thing });
// A spell's French name. Every spell named here has one: a card that read
// its spell in English would hold nothing of the French.
const spellFr = (name) => {
  const found = contentName("spells", name, "fr");
  assert.notEqual(found, name, `the spells' French names have no "${name}"`);
  return found;
};
// A creature's own action by its name: the creature attack names, then the
// weapons and the spells, and as written where none has it.
const actionFr = (name) => ["actions", "weapons", "spells"].map((names) => contentName(names, name, "fr")).find((found) => found !== name) ?? name;
// Written out, so the dictionaries' own lines are held and not only read
// back: here a save against something, a save that ends something and the
// death save; in the cases, the sentences each site has to itself.
assert.equal(sayFr("vs", "con", "X"), "jet de sauvegarde de CON contre X");
assert.equal(sayFr("against", "con", "X"), "jet de sauvegarde de CON contre X");
assert.equal(sayFr("end", "wis", "X"), "jet de sauvegarde de SAG pour mettre fin à X");
assert.equal(sayFr("death"), "jet de sauvegarde contre la mort");
assert.equal(sayEs("vs", "con", "X"), "salvación de CON contra X");
assert.equal(sayEs("end", "wis", "X"), "salvación de SAB para terminar X");
assert.equal(actionFr("Bite"), "Morsure");

// One save held to its sentence, its parts, who it is recorded for and its
// card. `before`: the sentence the site wrote by hand. `ability`: what it
// is rolled with; a death save has none. `say`, `from`, `of`, `who`: its
// own words. `worded`: the version of the words they make. `sheet`: the
// character it is recorded for; with none it is on no sheet. `visibility`:
// who may see it, where that is not the table for a save on a sheet and the
// GM alone for any other. `turn`: the turn of the GM's call that made it.
// `french`, `spanish`: its words on a card, after the roller's name.
function holdsSave(roll, { before, ability, say, from, of, who, purpose, notes, worded, sheet = null, visibility, turn, french, spanish }) {
  assert.ok(roll, `no save "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, "saving_throw", `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  assert.deepEqual(roll.parts.used, ability ? { kind: "ability", key: ability, name: ABILITY[ability] } : undefined, `${what}: the ability it is rolled with`);
  assert.deepEqual(roll.parts.save, { say, ...(from ? { from } : {}), ...(of ? { of } : {}), ...(who ? { who } : {}) }, `${what}: the save's own words`);
  assert.equal(roll.parts.purpose, purpose, `${what}: what a rule later asks of it`);
  assert.deepEqual(roll.parts.notes, notes, `${what}: its notes`);
  assert.equal(roll.parts.targets, undefined, `${what}: a save is against nobody`);
  assert.equal(roll.parts.worded, worded, `${what}: the version of its words`);
  assert.equal(roll.attacker, null, `${what}: a save has no attacker`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.visibility, visibility ?? (sheet ? "public" : "dm"), `${what}: who may see it`);
  if (turn) {
    assert.ok(getDmTurn(turn).rollIds.includes(roll.id), `${what}: it is not on the turn of the call that made it`);
  }
  assert.equal(rollCardLabel(fr, roll, sheet?.name), `${sheet ? `${sheet.name} · ` : ""}${translate("fr", "Saving throw")} (${behindFront(translate, "fr", french, roll, sheet)})`, `${what}: a French table's card`);
  if (spanish !== undefined) {
    assert.equal(rollCardLabel(es, roll, sheet?.name), `${sheet ? `${sheet.name} · ` : ""}${translate("es", "Saving throw")} (${behindFront(translate, "es", spanish, roll, sheet)})`, `${what}: a Spanish table's card`);
  }
}

await test("a creature's hit that asks a save of a character: the save names the character in front and says whose attack it is against, the creature by its id and the attack as the stat block names it, in the third version of the words, and stores the sentence the site wrote before", async () => {
  const { world, kit, heroes: [aria], foes: { Wolf: wolf } } = await table([fighter("Aria")], [{ name: "Wolf", stats: { attacks: [strike("Bite", venom("con"))] } }]);
  kit.place(aria.id, 5, 5);
  kit.place(wolf.id, 5, 6);
  // The d20 (19 against the character's armor), the bite's d6, the
  // character's d20 (a 1 fails), then the poison's d4.
  const { out, made } = await rolled(world, [15, 3, 1, 2], () => world.invoke("enemy_attack", { enemyId: wolf.id, targetCharacterId: aria.id }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw", "damage"]);
  holdsSave(made[2], {
    before: `${aria.name}: ${"con".toUpperCase()} save vs ${wolf.displayName}'s ${"Bite"}`,
    ability: "con",
    say: "vs",
    from: action("Bite"),
    of: asEnemy(wolf),
    who: asSheet(aria),
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    turn: out.turnId,
    french: inFrontFr(aria.name, sayFr("vs", "con", ownedFr(wolf.displayName, actionFr("Bite")))),
    spanish: inFrontEs(aria.name, sayEs("vs", "con", ownedEs(wolf.displayName, "Bite"))),
  });
  assert.equal(made[2].detail, "Aria: CON save vs Wolf's Bite");
  assert.equal(rollCardLabel(fr, made[2], aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de CON contre Morsure de Wolf)");
  assert.equal(rollCardLabel(es, made[2], aria.name), "Aria · Tirada de salvación (salvación de CON contra Bite de Wolf)");
});

await test("a creature's hit that asks a save of another creature of the fight: the save names the creature struck in front and the striker as whose attack it is, both by their ids, and is a GM's row on no sheet", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin, Raider: raider } } = await table([fighter("Aria")], [{ name: "Goblin" }, { name: "Raider", stats: { attacks: [strike("Scimitar", venom("con"))] } }]);
  // The raider fights for the party (Dominate Person) and strikes the goblin.
  patchEnemyConditions(raider.id, ["charmed"], { charmed: { spell: "Dominate Person", source: aria.id } });
  kit.place(raider.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  // The d20, the scimitar's d6, the goblin's d20 (a 1 fails), the poison's d4.
  const { out, made } = await rolled(world, [15, 3, 1, 2], () => world.invoke("enemy_attack", { enemyId: raider.id, targetCharacterId: goblin.id }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw", "damage"]);
  holdsSave(made[2], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save vs ${raider.displayName}'s ${"Scimitar"}`,
    ability: "con",
    say: "vs",
    from: action("Scimitar"),
    of: asEnemy(raider),
    who: asEnemy(goblin),
    worded: CAST_WORDS_VERSION,
    turn: out.turnId,
    // A goblin's "Scimitar" is the weapon, by the weapons' names.
    french: inFrontFr(goblin.displayName, sayFr("vs", "con", ownedFr(raider.displayName, actionFr("Scimitar")))),
  });
  assert.equal(made[2].detail, "Goblin: CON save vs Raider's Scimitar");
  assert.notEqual(actionFr("Scimitar"), "Scimitar", "the weapons' French names have no scimitar");
});

await test("a creature's hit that asks a save of a character's pet and of their mount: each save names the pet or the mount in front, by the name it is kept under and with no id, the pet's \"vs\" the creature's attack and the mount's \"against\" it, as each site wrote it; the pet's is on no sheet and the mount's is filed under its rider, and the table sees both", async () => {
  const { world, kit, heroes: [aria], foes: { Wolf: wolf } } = await table([fighter("Aria")], [{ name: "Wolf", stats: { attacks: [strike("Bite", venom("con"))] } }]);
  world.patch(aria.id, { pets: [pet("Rex")] });
  kit.place(aria.id, 5, 5);
  kit.place(wolf.id, 5, 6);
  // The d20, the bite's d6, the pet's d20 (a 1 fails), the poison's d4.
  const atPet = await rolled(world, [15, 3, 1, 2], () => world.invoke("enemy_attack", { enemyId: wolf.id, targetCharacterId: aria.id, targetPet: "Rex" }));
  assert.deepEqual(kinds(atPet.made), ["attack", "damage", "saving_throw", "damage"]);
  holdsSave(atPet.made[2], {
    before: `${"Rex"}: ${"con".toUpperCase()} save vs ${`${wolf.displayName}'s ${"Bite"}`}`,
    ability: "con",
    say: "vs",
    from: action("Bite"),
    of: asEnemy(wolf),
    who: asPet("Rex"),
    worded: CAST_WORDS_VERSION,
    visibility: "public",
    turn: atPet.out.turnId,
    french: inFrontFr("Rex", sayFr("vs", "con", ownedFr(wolf.displayName, "Morsure"))),
    spanish: inFrontEs("Rex", sayEs("vs", "con", ownedEs(wolf.displayName, "Bite"))),
  });
  assert.equal(atPet.made[2].detail, "Rex: CON save vs Wolf's Bite");

  // The same bite at the mount under the character, a round on.
  const mount = await saddle(world, aria);
  kit.freshRound();
  const atMount = await rolled(world, [15, 3, 1, 2], () => world.invoke("enemy_attack", { enemyId: wolf.id, targetCharacterId: aria.id, targetMount: true }));
  assert.deepEqual(kinds(atMount.made), ["attack", "damage", "saving_throw", "damage"]);
  holdsSave(atMount.made[2], {
    before: `${mount.name}: ${"con".toUpperCase()} save against ${wolf.displayName}'s ${"Bite"}`,
    ability: "con",
    say: "against",
    from: action("Bite"),
    of: asEnemy(wolf),
    who: asMount(mount.name),
    worded: CAST_WORDS_VERSION,
    // The mount's save is filed under its rider, as before.
    sheet: aria,
    turn: atMount.out.turnId,
    french: inFrontFr(mount.name, sayFr("against", "con", ownedFr(wolf.displayName, "Morsure"))),
  });
  assert.equal(atMount.made[2].detail, "Shadowfax: CON save against Wolf's Bite");
  assert.equal(rollCardLabel(fr, atMount.made[2], aria.name), "Aria · Jet de sauvegarde (Shadowfax : jet de sauvegarde de CON contre Morsure de Wolf)");
});

// A druid in a wolf's shape, with the form's attack written out.
const WOLF_FORM = { form: "Wolf", beastHp: 40, beastMaxHp: 40, beastAc: 13, attacks: [{ name: "Bite", toHit: 4, damage: "2d4+2", type: "piercing", onHit: venom("con") }] };

await test("a character's natural attack whose hit asks a save of a creature: the save is against the attack as its own roll said it, carried under the pet's name or the form's with the attack as its key, so a French table reads the attack in French where it stands and the pet's and the form's names as written", async () => {
  const { world, kit, heroes: [aria, druid], foes: { Goblin: goblin } } = await table([fighter("Aria"), caster("Wren", "druid", "wis", 5, [])], [{ name: "Goblin" }]);
  world.patch(aria.id, { pets: [pet("Rex", { attacks: [{ name: "Bite", toHit: 5, damage: "1d6+2", type: "piercing", onHit: venom("con") }] })] });
  world.patch(druid.id, { wildShape: WOLF_FORM });
  kit.place(aria.id, 5, 5);
  kit.place(druid.id, 6, 6);
  kit.place(goblin.id, 5, 6);
  // The pet's d20, its bite's d6, the goblin's d20 (a 1 fails), the poison's d4.
  const byPet = await rolled(world, [15, 3, 1, 2], () => world.invoke("pet_attack", { characterId: aria.id, petName: "Rex", targetEnemyId: goblin.id }));
  assert.deepEqual(kinds(byPet.made), ["attack", "damage", "saving_throw", "damage"]);
  const petsBite = `${"Rex"}'s ${"Bite"}`;
  holdsSave(byPet.made[2], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save vs ${petsBite}`,
    ability: "con",
    say: "vs",
    from: { kind: "action", key: "bite", name: "Rex's Bite" },
    who: asEnemy(goblin),
    worded: CAST_WORDS_VERSION,
    turn: byPet.out.turnId,
    french: inFrontFr(goblin.displayName, sayFr("vs", "con", "Rex's Morsure")),
  });
  assert.equal(byPet.made[2].detail, "Goblin: CON save vs Rex's Bite");

  // The druid's turn: the form's bite through pc_attack. The d20 and the one
  // its Pack Tactics adds (Aria stands beside the goblin), the bite's two d4s,
  // the goblin's d20, the poison's d4.
  kit.giveTurn(druid.id);
  const byForm = await rolled(world, [15, 4, 2, 2, 1, 2], () => kit.attack(druid.id, goblin.id, { weapon: "Bite" }));
  assert.deepEqual(kinds(byForm.made), ["attack", "damage", "saving_throw", "damage"]);
  holdsSave(byForm.made[2], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save vs ${"Wolf Bite"}`,
    ability: "con",
    say: "vs",
    from: { kind: "action", key: "bite", name: "Wolf Bite" },
    who: asEnemy(goblin),
    worded: CAST_WORDS_VERSION,
    turn: byForm.out.turnId,
    french: inFrontFr(goblin.displayName, sayFr("vs", "con", "Wolf Morsure")),
  });
});

await test("the save that ends a condition at a turn's end: a character's with no name in front, their pet's with the pet, and a creature's with the creature, each in the fourth version of the words; a condition the engine enforces is said by its id and reads in French, and one of the table's own is shown as written", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  // Each hold laid by hand, as a save-ends effect lays it.
  world.patch(aria.id, { conditions: ["frightened"], conditionMeta: { frightened: saveEnds("wis") }, pets: [pet("Rex", { conditions: ["frightened"], conditionMeta: { frightened: saveEnds("wis") } })] });
  kit.setEnemy(goblin.id, { conditions: ["frightened", "dazzled"], conditionMeta: { frightened: saveEnds("wis"), dazzled: saveEnds("con") } });
  const ended = { ability: "wis", say: "end", from: condition("frightened"), worded: SAVE_WORDS_VERSION };

  // The character's turn ends: their d20, then their pet's (a 1 fails).
  const own = await rolled(world, [1, 1], () => nextTurn(world));
  assert.deepEqual(kinds(own.made), ["saving_throw", "saving_throw"]);
  holdsSave(saveOf(own.made, null), {
    ...ended,
    before: `${"wis".toUpperCase()} save to end ${"frightened"}`,
    sheet: aria,
    french: "jet de sauvegarde de SAG pour mettre fin à effrayé",
    spanish: "salvación de SAB para terminar asustado",
  });
  holdsSave(saveOf(own.made, "Rex"), {
    ...ended,
    before: `${"Rex"}: ${"wis".toUpperCase()} save to end ${"frightened"}`,
    who: asPet("Rex"),
    visibility: "public",
    french: "Rex : jet de sauvegarde de SAG pour mettre fin à effrayé",
  });

  // The creature's turn, ended unplayed: a d20 for each of its two holds.
  const its = await rolled(world, [1, 1], () => kit.handOnEnemies());
  assert.deepEqual(kinds(its.made), ["saving_throw", "saving_throw"]);
  holdsSave(its.made[0], {
    ...ended,
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save to end ${"frightened"}`,
    who: asEnemy(goblin),
    french: "Goblin : jet de sauvegarde de SAG pour mettre fin à effrayé",
  });
  // A hold under a name the engine does not enforce has no key.
  holdsSave(its.made[1], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save to end ${"dazzled"}`,
    ability: "con",
    say: "end",
    from: { kind: "condition", name: "dazzled" },
    who: asEnemy(goblin),
    worded: SAVE_WORDS_VERSION,
    french: inFrontFr(goblin.displayName, sayFr("end", "con", "dazzled")),
  });
});

await test("a pet hurt under a hold that gives a save when hurt: the save says so in its own sentence, with the pet in front and the condition it ends by its id", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The hold, laid by hand as its spell lays it on a pet.
  const hold = { spell: "Hideous Laughter", source: aria.id, rounds: 10, saveOnDamage: { ability: "wis", dc: 13, advantage: true } };
  world.patch(aria.id, { pets: [pet("Rex", { conditions: ["incapacitated"], conditionMeta: { incapacitated: hold } })] });
  // A flat 3 rolls no dice; the save it gives is at advantage, two d20s.
  const { out, made } = await rolled(world, [1, 1], () => world.invoke("apply_damage", { characterId: aria.id, petName: "Rex", amount: 3, type: "force", reason: "a thrown stone" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: `${"Rex"}: ${"wis".toUpperCase()} save to end ${"incapacitated"}, hurt`,
    ability: "wis",
    say: "end_hurt",
    from: condition("incapacitated"),
    who: asPet("Rex"),
    worded: SAVE_WORDS_VERSION,
    visibility: "public",
    turn: out.turnId,
    french: "Rex : jet de sauvegarde de SAG pour mettre fin à neutralisé, blessé",
    spanish: "Rex: salvación de SAB para terminar incapacitado, herido",
  });
});

await test("a character hurt under a hold that gives a save when hurt: the save is against the spell, with the character in front and that they were hurt as a note, as a creature's is", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  // The hold, laid by hand as its spell lays it on a character.
  const hold = { spell: "Hideous Laughter", source: aria.id, rounds: 10, saveOnDamage: { ability: "wis", dc: 13, advantage: true } };
  world.patch(aria.id, { conditions: ["incapacitated"], conditionMeta: { incapacitated: hold } });
  // A flat 3 rolls no dice; the save it gives is at advantage, two d20s.
  const { made } = await rolled(world, [1, 1], () => world.invoke("apply_damage", { characterId: aria.id, amount: 3, type: "force", reason: "a thrown stone" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  // The clock's and an affliction's door (between-io.ts characterSave) took
  // the site's fields: its other callers still hand it their sentences.
  holdsSave(made[0], {
    before: `${aria.name}: ${"wis".toUpperCase()} save against ${hold.spell ?? "incapacitated"} (hurt)`,
    ability: "wis",
    say: "against",
    from: spell("Hideous Laughter"),
    who: asSheet(aria),
    notes: [{ engine: "hurt" }],
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    french: `${inFrontFr(aria.name, `jet de sauvegarde de SAG contre ${spellFr("Hideous Laughter")}`)} (blessé)`,
    spanish: "Aria: salvación de SAB contra Hideous Laughter (herido)",
  });
});

await test("the save a lasting effect offers at a turn's end: a character's says the effect by the GM's name for it, as written in French too; against an effect the table cannot see it says no more than its ability; and a creature's names the creature in front", async () => {
  const { world, heroes: [, aria], foes: { Goblin: goblin } } = await table([fighter("Borin"), fighter("Aria")], [{ name: "Goblin" }]);
  const curse = { name: "Curse of Weakness", field: "attack", mode: "add", value: -2, duration: "manual", saveAbility: "con", saveDc: 13 };
  for (const args of [{ ...curse, characterId: aria.id, visible: true }, { ...curse, name: "Whispering Doubt", saveAbility: "wis", characterId: aria.id, visible: false }, { ...curse, enemyId: goblin.id, visible: true }]) {
    const laid = await world.invoke("set_effect", args);
    assert.equal(laid.ok, true, `refused: ${laid.error}`);
  }
  // The first character's turn ends, with nothing to roll.
  assert.deepEqual(kinds((await rolled(world, [], () => nextTurn(world))).made), []);
  // The cursed character's turn ends: a d20 for each effect (a 1 fails).
  const hers = await rolled(world, [1, 1], () => nextTurn(world));
  assert.deepEqual(kinds(hers.made), ["saving_throw", "saving_throw"]);
  holdsSave(hers.made[0], {
    before: `${"con".toUpperCase()} save to end ${"Curse of Weakness"}`,
    ability: "con",
    say: "end",
    from: named("Curse of Weakness"),
    worded: SAVE_WORDS_VERSION,
    sheet: aria,
    french: "jet de sauvegarde de CON pour mettre fin à Curse of Weakness",
  });
  // The hidden effect is not named to the table: neither its name nor
  // anything else of it is among the save's words.
  holdsSave(hers.made[1], {
    before: `${"wis".toUpperCase()} save`,
    ability: "wis",
    say: "plain",
    worded: SAVE_WORDS_VERSION,
    sheet: aria,
    french: "jet de sauvegarde de SAG",
    spanish: "salvación de SAB",
  });
  assert.equal(JSON.stringify(hers.made[1]).includes("Whispering Doubt"), false, "the save names the effect the table cannot see");
  // The creature's turn ends: its d20.
  const its = await rolled(world, [1], () => nextTurn(world));
  assert.deepEqual(kinds(its.made), ["saving_throw"]);
  holdsSave(its.made[0], {
    before: `${goblin.displayName}: ${"con".toUpperCase()} save to end ${"Curse of Weakness"}`,
    ability: "con",
    say: "end",
    from: named("Curse of Weakness"),
    who: asEnemy(goblin),
    worded: SAVE_WORDS_VERSION,
    french: inFrontFr(goblin.displayName, sayFr("end", "con", "Curse of Weakness")),
  });
});

await test("a character fighting the party, asked a save by a site that hands the creature's door no words: the save is their own, on their sheet and for the table, and says their name and its ability and nothing else", async () => {
  const monk = { name: "Moss", class: "monk", level: 5, maxHp: 300, abilities: { dex: 16, wis: 14 }, proficiencies: TRAINED };
  const { world, kit, heroes: [moss, aldric], foes: { Goblin: goblin } } = await table([monk, fighter("Aldric")], [{ name: "Goblin" }]);
  const turned = moveToSide(world.campaign(), aldric.id, "foe", { quiet: true });
  assert.equal(turned.ok, true, `the character did not change sides: ${JSON.stringify(turned).slice(0, 200)}`);
  kit.place(moss.id, 5, 5);
  kit.place(aldric.id, 5, 6);
  kit.place(goblin.id, 12, 8);
  // A monk's Stunning Strike records no words for a creature's save. The
  // d20, the strike's d6, then the turncoat's own d20 (a 1 fails).
  const { out, made } = await rolled(world, [15, 3, 1], () => kit.attack(moss.id, aldric.id, { weapon: "unarmed strike", stunningStrike: true }));
  assert.deepEqual(kinds(made), ["attack", "damage", "saving_throw"]);
  holdsSave(made[2], {
    before: `${aldric.name}: ${"con".toUpperCase()} save`,
    ability: "con",
    say: "plain",
    who: asSheet(aldric),
    worded: SAVE_WORDS_VERSION,
    sheet: aldric,
    turn: out.turnId,
    french: "Aldric : jet de sauvegarde de CON",
    spanish: "Aldric: salvación de CON",
  });
});

await test("damage on a concentrating caster: a character's save says the spell it keeps in brackets, a creature's names the spell first, and one a Mage Slayer forces says its disadvantage; a rule reads each back as the save that keeps concentration", async () => {
  const { world, kit, heroes: [aria, borin], foes: { Goblin: goblin } } = await table([fighter("Aria"), fighter("Borin", { feats: ["Mage Slayer"] })], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(borin.id, 6, 6);
  kit.place(goblin.id, 5, 6);
  world.patch(aria.id, { concentratingOn: "Bless" });
  // A flat 6 rolls no dice: the character's d20 (a 1 fails).
  const hers = await rolled(world, [1], () => world.invoke("apply_damage", { characterId: aria.id, amount: 6, type: "fire", reason: "a burst pipe" }));
  assert.deepEqual(kinds(hers.made), ["saving_throw"]);
  holdsSave(hers.made[0], {
    before: `CON save to keep concentration (${"Bless"})`,
    ability: "con",
    say: "keep_on",
    from: spell("Bless"),
    purpose: "concentration",
    worded: SAVE_WORDS_VERSION,
    sheet: aria,
    turn: hers.out.turnId,
    french: `jet de sauvegarde de CON pour maintenir la concentration (${spellFr("Bless")})`,
    spanish: "salvación de CON para mantener la concentración (Bless)",
  });

  // The creature holds a spell of its own: its d20 (a 20 keeps it).
  setEnemyConcentration(goblin.id, "Hold Person");
  const its = await rolled(world, [20], () => world.invoke("damage_enemy", { enemyId: goblin.id, amount: 3, type: "force", reason: "a thrown stone" }));
  assert.deepEqual(kinds(its.made), ["saving_throw"]);
  holdsSave(its.made[0], {
    before: `${goblin.displayName}: concentration on ${"Hold Person"} (CON save${false ? ", Mage Slayer: disadvantage" : ""})`,
    ability: "con",
    say: "concentration",
    from: spell("Hold Person"),
    who: asEnemy(goblin),
    purpose: "concentration",
    worded: SAVE_WORDS_VERSION,
    turn: its.out.turnId,
    french: `Goblin : concentration sur ${spellFr("Hold Person")} (jet de sauvegarde de CON)`,
  });
  assert.equal(its.made[0].detail, "Goblin: concentration on Hold Person (CON save)");

  // The Mage Slayer's turn: the d20, the longsword's d8, then the creature's
  // save at disadvantage, two d20s.
  kit.giveTurn(borin.id);
  const slain = await rolled(world, [15, 4, 20, 20], () => kit.attack(borin.id, goblin.id));
  assert.deepEqual(kinds(slain.made), ["attack", "damage", "saving_throw"]);
  holdsSave(slain.made[2], {
    before: `${goblin.displayName}: concentration on ${"Hold Person"} (CON save${true ? ", Mage Slayer: disadvantage" : ""})`,
    ability: "con",
    say: "concentration_slain",
    from: spell("Hold Person"),
    who: asEnemy(goblin),
    purpose: "concentration",
    worded: SAVE_WORDS_VERSION,
    turn: slain.out.turnId,
    french: `Goblin : concentration sur ${spellFr("Hold Person")} (jet de sauvegarde de CON, Mage Slayer : désavantage)`,
    spanish: "Goblin: concentración en Hold Person (salvación de CON, Mage Slayer: desventaja)",
  });
});

await test("Undead Fortitude: the save damage that would drop the creature forces says the trait by a sentence of its own, with the creature in front and nothing it is against", async () => {
  const fortitude = "Undead Fortitude: If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken.";
  const { world, kit, heroes: [aria], foes: { Zombie: zombie } } = await table([fighter("Aria")], [{ name: "Zombie", hp: 5, stats: { type: "undead", traits: [fortitude] } }]);
  kit.place(aria.id, 5, 5);
  kit.place(zombie.id, 5, 6);
  // A flat 6 rolls no dice: the zombie's d20 (a 20 keeps it up).
  const { out, made } = await rolled(world, [20], () => world.invoke("damage_enemy", { enemyId: zombie.id, amount: 6, type: "force", reason: "a thrown stone" }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: `${zombie.displayName}: Undead Fortitude (CON save)`,
    ability: "con",
    say: "fortitude",
    who: asEnemy(zombie),
    worded: SAVE_WORDS_VERSION,
    turn: out.turnId,
    french: "Zombie : Robustesse de la non-vie (jet de sauvegarde de CON)",
    spanish: "Zombie: Fortaleza de muerto viviente (salvación de CON)",
  });
});

await test("a swallower hurt from inside: its save at the turn's end says what it is holding down, with the creature in front", async () => {
  const { world, kit, heroes: [aria], foes: { Worm: worm } } = await table([fighter("Aria", { abilities: { str: 18 }, equipment: [{ name: "Greatsword", qty: 1, equipped: true }] })], [{ name: "Worm" }]);
  // The rulebook's own purple worm, under the name the case gave it.
  const stats = srd("Purple Worm");
  kit.setEnemy(worm.id, { ac: stats.ac, maxHp: stats.maxHp, stats });
  kit.place(aria.id, 5, 5);
  kit.place(worm.id, 6, 5);
  // The bite lands and the character fails its save: swallowed.
  world.dice(19, 1, 1, 1, 1);
  const bitten = await world.invoke("enemy_attack", { enemyId: worm.id, targetCharacterId: aria.id, attack: "Bite" });
  world.clearDice();
  assert.equal(bitten.ok, true, `refused: ${bitten.error}`);
  assert.ok(world.sheet(aria.id).conditions.includes("swallowed"), `the worm swallowed nobody: ${JSON.stringify(bitten.result).slice(0, 300)}`);
  // Two greatsword hits from inside, blinded and restrained: more than the
  // 30 that make the worm save.
  for (const swing of [1, 2]) {
    const hit = await kit.swing(aria.id, worm.id, [19, 19, 6, 6]);
    assert.equal(hit.error, undefined, `swing ${swing}: ${JSON.stringify(hit.out).slice(0, 300)}`);
  }
  // The character's turn ends: the worm's d20 (a 2 fails).
  const { made } = await rolled(world, [2], () => world.invoke("end_turn", { characterId: aria.id }));
  assert.deepEqual(kinds(made), ["saving_throw"]);
  holdsSave(made[0], {
    before: `${worm.displayName}: holding down what it swallowed (CON save)`,
    ability: "con",
    say: "swallowed",
    who: asEnemy(worm),
    worded: SAVE_WORDS_VERSION,
    french: "Worm : garde ce qu’il a englouti (jet de sauvegarde de CON)",
    spanish: "Worm: retiene lo que tragó (salvación de CON)",
  });
});

await test("an AI GM's binding condition: the save rolled first says the condition it keeps off by its id, a character's with no name in front and a creature's with the creature, and a French table reads the condition in French", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 6);
  const wanted = "paralyzed";
  const bound = { ability: "wis", say: "being", from: condition(wanted), worded: SAVE_WORDS_VERSION };
  // The character's d20 (a 20 holds the condition off).
  const hers = await rolled(world, [20], () => aiCall(world, "set_condition", { characterId: aria.id, condition: wanted, saveAbility: "wis", saveDc: 13 }));
  assert.deepEqual(kinds(hers.made), ["saving_throw"]);
  holdsSave(hers.made[0], {
    ...bound,
    before: `${"wis".toUpperCase()} save against being ${wanted}`,
    sheet: aria,
    turn: hers.out.turnId,
    french: "jet de sauvegarde de SAG pour ne pas être paralysé",
    spanish: "salvación de SAB para no quedar paralizado",
  });
  // The creature's d20.
  const its = await rolled(world, [20], () => aiCall(world, "set_condition", { enemyId: goblin.id, condition: wanted, saveAbility: "wis", saveDc: 13 }));
  assert.deepEqual(kinds(its.made), ["saving_throw"]);
  holdsSave(its.made[0], {
    ...bound,
    before: `${goblin.displayName}: ${"wis".toUpperCase()} save against being ${wanted}`,
    who: asEnemy(goblin),
    turn: its.out.turnId,
    french: "Goblin : jet de sauvegarde de SAG pour ne pas être paralysé",
  });
});

await test("a trap or a hazard sprung on a creature: its save is against the trap by the name its rolls carry in front, a bundled trap's, read in French, or the GM's own words, shown as written there too, in the third version of the words", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], [{ name: "Goblin" }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 5, 7);
  const sprung = (name) => ({ say: "against", from: { kind: "trap", name }, who: asEnemy(goblin), worded: CAST_WORDS_VERSION });
  // A bundled trap: the needle's 2d10 poison (its 1 piercing rolls no
  // dice), then the creature's d20 (a 1 fails).
  const needle = await rolled(world, [5, 5, 1], () => world.invoke("apply_hazard", { type: "trap", trap: "Poison Needle", enemyIds: [goblin.id] }));
  assert.deepEqual(kinds(needle.made), ["damage", "saving_throw"]);
  holdsSave(needle.made[1], {
    ...sprung("Poison Needle"),
    before: `${goblin.displayName}: ${"con".toUpperCase()} save against ${"Poison Needle"}`,
    ability: "con",
    turn: needle.out.turnId,
    french: inFrontFr(goblin.displayName, sayFr("against", "con", "Aiguille empoisonnée")),
  });
  // A hazard of the GM's own: the creature's d20, then its 2d6.
  const pipe = await rolled(world, [1, 3, 3], () => world.invoke("apply_hazard", { type: "generic", enemyIds: [goblin.id], saveAbility: "dex", dc: 13, damage: "2d6", damageType: "fire", reason: "a burst pipe" }));
  assert.deepEqual(kinds(pipe.made), ["saving_throw", "damage"]);
  holdsSave(pipe.made[0], {
    ...sprung("a burst pipe"),
    before: `${goblin.displayName}: ${"dex".toUpperCase()} save against ${"a burst pipe"}`,
    ability: "dex",
    turn: pipe.out.turnId,
    french: "Goblin : jet de sauvegarde de DEX contre a burst pipe",
  });
});

await test("a rider knocked prone: a character's save to stay in the saddle names them in front and says nothing it is against, and a creature's names the mount it stays on, by its id and with nothing of the mount's own beside it, each in the fourth version of the words", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin, Wolf: wolf } } = await table([fighter("Aria")], [{ name: "Goblin", stats: { size: "Small" } }, { name: "Wolf", stats: { size: "Large" } }]);
  kit.place(aria.id, 5, 5);
  kit.place(goblin.id, 9, 9);
  kit.place(wolf.id, 9, 10);
  await saddle(world, aria);
  // The character's d20 (a 1 fails).
  const hers = await rolled(world, [1], () => world.invoke("set_condition", { characterId: aria.id, condition: "prone" }));
  assert.deepEqual(kinds(hers.made), ["saving_throw"]);
  holdsSave(hers.made[0], {
    before: `${aria.name}: DEX save to stay in the saddle`,
    ability: "dex",
    say: "saddle",
    who: asSheet(aria),
    worded: SAVE_WORDS_VERSION,
    sheet: aria,
    turn: hers.out.turnId,
    french: "Aria : jet de sauvegarde de DEX pour rester en selle",
    spanish: inFrontEs(aria.name, sayEs("saddle", "dex")),
  });

  // The goblin gets on the wolf beside it on its own turn, and is knocked
  // prone: its d20.
  kit.enemyTurn(goblin.id);
  const on = await world.invoke("mount_up", { characterId: goblin.id, mount: wolf.displayName });
  assert.equal(on.ok, true, `refused: ${on.error}`);
  const its = await rolled(world, [1], () => world.invoke("set_condition", { enemyId: goblin.id, condition: "prone" }));
  assert.deepEqual(kinds(its.made), ["saving_throw"]);
  holdsSave(its.made[0], {
    before: `${goblin.displayName}: DEX save to stay on ${wolf.displayName}`,
    ability: "dex",
    say: "stay_on",
    of: asEnemy(wolf),
    who: asEnemy(goblin),
    worded: SAVE_WORDS_VERSION,
    turn: its.out.turnId,
    french: "Goblin : jet de sauvegarde de DEX pour rester sur Wolf",
    spanish: inFrontEs(goblin.displayName, sayEs("stay_on", "dex", wolf.displayName)),
  });
  assert.notEqual(sayEs("stay_on", "dex", "X"), "DEX save to stay on X", "the sentence has no Spanish");
});

await test("a character's pet in a standing zone as their turn starts, and on ground a spell shakes as it is cast: each save names the pet in front and is \"vs\" the spell by its key, so a French table reads the spell in French", async () => {
  const { world, kit, heroes: [druid, aria], foes: { Goblin: goblin } } = await table([caster("Wren", "druid", "wis", 15, ["Moonbeam", "Earthquake"]), fighter("Aria")], [{ name: "Goblin" }]);
  // The character's pet stands where they stand.
  world.patch(aria.id, { pets: [pet("Rex")] });
  kit.place(druid.id, 2, 2);
  kit.place(aria.id, 8, 3);
  kit.place(goblin.id, 14, 12);
  const cast = await rolled(world, [], () => world.invoke("use_spell_slot", { characterId: druid.id, spell: "Moonbeam", level: 2, atX: 8, atY: 3 }));
  assert.deepEqual(kinds(cast.made), []);
  const inZone = (name) => ({ say: "vs", from: spell(name), who: asPet("Rex"), worded: CAST_WORDS_VERSION, visibility: "public" });
  // The druid's turn ends and the character's starts in the beam: their d20,
  // then the beam's 2d10; then the same for the pet beside them.
  const inBeam = await rolled(world, [1, 5, 5, 1, 5, 5], () => nextTurn(world));
  assert.deepEqual(kinds(inBeam.made), ["saving_throw", "damage", "saving_throw", "damage"]);
  holdsSave(inBeam.made[2], {
    ...inZone("Moonbeam"),
    before: `${"Rex"}: ${"con".toUpperCase()} save vs ${"Moonbeam"}`,
    ability: "con",
    french: inFrontFr("Rex", sayFr("vs", "con", spellFr("Moonbeam"))),
  });

  // The druid's turn again: the ground shakes as Earthquake is cast. A d20
  // for the character, their pet, the druid twice (the quake, and the spell
  // it holds) and the creature; every one a 20, so nobody falls.
  kit.giveTurn(druid.id);
  const quake = await rolled(world, new Array(5).fill(20), () => world.invoke("use_spell_slot", { characterId: druid.id, spell: "Earthquake", level: 8, atX: 8, atY: 3 }));
  assert.deepEqual(kinds(quake.made), new Array(5).fill("saving_throw"));
  holdsSave(saveOf(quake.made, "Rex"), {
    ...inZone("Earthquake"),
    before: `${"Rex"}: DEX save vs ${"Earthquake"}`,
    ability: "dex",
    french: inFrontFr("Rex", sayFr("vs", "dex", spellFr("Earthquake"))),
  });
});

await test("a pet beside its character and the mount under them, caught in an area: the pet's save is \"vs\" the GM's own words for the area, the spell it is, the creature's use, or \"the area\" where nothing names it; the mount's is \"vs\" the GM's words, or \"area effect\" where the GM gave none; each names the pet or the mount in front, is on no sheet and is the table's to see", async () => {
  const { world, kit, heroes: [wizard, aria], foes: { Drake: drake } } = await table([caster("Merle", "wizard", "int", 9, ["Fireball"]), fighter("Aria")], [{ name: "Drake" }]);
  world.patch(aria.id, { pets: [pet("Rex")] });
  kit.place(wizard.id, 2, 2);
  kit.place(aria.id, 8, 3);
  kit.place(drake.id, 8, 6);
  kit.giveTurn(aria.id);
  const mount = await saddle(world, aria);
  kit.giveTurn(wizard.id);
  const area = { damage: "2d6", type: "fire", saveAbility: "dex", dc: 12, halfOnSave: true, characterIds: [aria.id] };
  const caught = { ability: "dex", say: "vs", worded: CAST_WORDS_VERSION, visibility: "public" };
  const petSave = (source, from, french) => ({ ...caught, before: `${"Rex"}: ${"dex".toUpperCase()} save vs ${source}`, from, who: asPet("Rex"), french: inFrontFr("Rex", sayFr("vs", "dex", french)) });
  const mountSave = (source, from, french) => ({ ...caught, before: `${mount.name}: DEX save vs ${source}`, from, who: asMount(mount.name), french: inFrontFr(mount.name, sayFr("vs", "dex", french)) });
  // Every area here: its dice, then a d20 for the character, the mount under
  // them and the pet beside them (a 1 fails).
  const saves = [1, 1, 1];

  // An area the GM named in words of their own.
  const pipe = await rolled(world, [3, 3, ...saves], () => world.invoke("aoe_damage", { ...area, reason: "a burst pipe" }));
  assert.deepEqual(kinds(pipe.made), ["damage", "saving_throw", "saving_throw", "saving_throw"]);
  holdsSave(saveOf(pipe.made, "Rex"), { ...petSave("a burst pipe", named("a burst pipe"), "a burst pipe"), turn: pipe.out.turnId });
  holdsSave(saveOf(pipe.made, mount.name), { ...mountSave("a burst pipe", named("a burst pipe"), "a burst pipe"), turn: pipe.out.turnId });
  assert.equal(saveOf(pipe.made, mount.name).detail, "Shadowfax: DEX save vs a burst pipe");

  // An area nothing names: the engine's own name for it, which is one for a
  // pet and another for a mount, as the two sites wrote them.
  const bare = await rolled(world, [3, 3, ...saves], () => world.invoke("aoe_damage", area));
  assert.deepEqual(kinds(bare.made), ["damage", "saving_throw", "saving_throw", "saving_throw"]);
  holdsSave(saveOf(bare.made, "Rex"), petSave("the area", THE_AREA, "la zone"));
  holdsSave(saveOf(bare.made, mount.name), mountSave("area effect", AREA, "effet de zone"));
  assert.equal(saveOf(bare.made, "Rex").detail, "Rex: DEX save vs the area");
  assert.equal(rollCardLabel(es, saveOf(bare.made, "Rex"), undefined), `Tirada de salvación (${inFrontEs("Rex", sayEs("vs", "dex", "el área"))})`);

  // A character's spell: Fireball's 8d6. The pet's save says the spell; the
  // mount's said the GM's words or "area effect" and nothing else.
  const ball = await rolled(world, [...new Array(8).fill(3), ...saves], () => world.invoke("aoe_damage", { casterCharacterId: wizard.id, spell: "Fireball", level: 3, characterIds: [aria.id] }));
  assert.deepEqual(kinds(ball.made), ["damage", "saving_throw", "saving_throw", "saving_throw"]);
  holdsSave(saveOf(ball.made, "Rex"), petSave("Fireball", spell("Fireball"), spellFr("Fireball")));
  holdsSave(saveOf(ball.made, mount.name), mountSave("area effect", AREA, "effet de zone"));

  // A creature's own ability, by the name its use gives.
  kit.enemyTurn(drake.id);
  const breath = await rolled(world, [3, 3, ...saves], () => world.invoke("aoe_damage", { ...area, casterEnemyId: drake.id, enemyAbility: "Fire Breath" }));
  assert.deepEqual(kinds(breath.made), ["damage", "saving_throw", "saving_throw", "saving_throw"]);
  holdsSave(saveOf(breath.made, "Rex"), petSave("Fire Breath", action("Fire Breath"), actionFr("Fire Breath")));
});

await test("cast_at_player at a character's pet: the pet's save is \"vs\" the creature's use as its own action, the creature by its id as whose it is; \"vs\" a source in the GM's own words, trimmed and shown as written; and \"vs\" the effect where nobody named one, \"l’effet\" in French", async () => {
  // The spell is on the creature's block, which gives its save and its dice.
  const { world, kit, heroes: [aria], foes: { Shaman: shaman } } = await table([fighter("Aria")], [{ name: "Shaman", stats: { spells: ["Sacred Flame"] } }]);
  world.patch(aria.id, { pets: [pet("Rex")] });
  kit.place(aria.id, 5, 5);
  kit.place(shaman.id, 5, 7);
  kit.enemyTurn(shaman.id);
  const aimed = { ability: "dex", say: "vs", who: asPet("Rex"), worded: CAST_WORDS_VERSION, visibility: "public" };
  // The pet's d20 (a 1 fails), then the cantrip's d8.
  const flame = await rolled(world, [1, 4], () => world.invoke("cast_at_player", { characterId: aria.id, petName: "Rex", casterEnemyId: shaman.id, spell: "Sacred Flame", dc: 12 }));
  assert.deepEqual(kinds(flame.made), ["saving_throw", "damage"]);
  holdsSave(flame.made[0], {
    ...aimed,
    before: `${"Rex"}: ${"dex".toUpperCase()} save vs ${`${shaman.displayName}'s ${"Sacred Flame"}`}`,
    from: action("Sacred Flame"),
    of: asEnemy(shaman),
    turn: flame.out.turnId,
    french: inFrontFr("Rex", sayFr("vs", "dex", ownedFr(shaman.displayName, spellFr("Sacred Flame")))),
  });
  assert.equal(flame.made[0].detail, "Rex: DEX save vs Shaman's Sacred Flame");

  // A hazard with no creature behind it: the pet's d20, then the 2d6.
  const hazard = { characterId: aria.id, petName: "Rex", saveAbility: "dex", dc: 12, damage: "2d6", damageType: "fire", halfOnSave: true };
  const dart = await rolled(world, [1, 3, 3], () => world.invoke("cast_at_player", { ...hazard, source: " a dart " }));
  assert.deepEqual(kinds(dart.made), ["saving_throw", "damage"]);
  holdsSave(dart.made[0], {
    ...aimed,
    before: `${"Rex"}: ${"dex".toUpperCase()} save vs ${" a dart ".trim()}`,
    // A person's words have no key: nothing looks them up.
    from: named("a dart"),
    french: "Rex : jet de sauvegarde de DEX contre a dart",
  });
  const unnamed = await rolled(world, [1, 3, 3], () => world.invoke("cast_at_player", hazard));
  assert.deepEqual(kinds(unnamed.made), ["saving_throw", "damage"]);
  holdsSave(unnamed.made[0], {
    ...aimed,
    before: `${"Rex"}: ${"dex".toUpperCase()} save vs ${"the effect"}`,
    from: THE_EFFECT,
    french: "Rex : jet de sauvegarde de DEX contre l’effet",
  });
});

await test("a death save names no ability and nobody in front: alone it is \"death save\", and what rode it follows in brackets as the site joined it, one note shown as written", async () => {
  const { world, heroes: [borin, aria, cora] } = await table([fighter("Borin"), fighter("Aria"), fighter("Cora", { feats: ["Diehard"] })], [{ name: "Goblin" }]);
  world.patch(aria.id, DYING);
  world.patch(cora.id, DYING);
  // The first character's turn ends and the two dying ones' pass, each a
  // death save: a d20, then two for the one a feat gives advantage.
  const { made } = await rolled(world, [12, 12, 12], () => world.invoke("end_turn", { characterId: borin.id }));
  assert.deepEqual(kinds(made), ["saving_throw", "saving_throw"]);
  const death = { say: "death", worded: SAVE_WORDS_VERSION };
  holdsSave(made[0], {
    ...death,
    before: "death save",
    sheet: aria,
    french: "jet de sauvegarde contre la mort",
    spanish: "tirada de salvación contra muerte",
  });
  const notes = ["Diehard: advantage"];
  holdsSave(made[1], {
    ...death,
    before: `death save${notes.length ? ` (${notes.join("; ")})` : ""}`,
    // The feature's sentence is the engine's English until features say
    // theirs in fields: a French table reads it as written.
    notes: [{ typed: notes.join("; ") }],
    sheet: cora,
    french: "jet de sauvegarde contre la mort (Diehard: advantage)",
  });
  assert.equal(made[1].detail, "death save (Diehard: advantage)");
});

await test("a death save on a seat that rolls its own dice: the card that waits says the save in fields, so it reads in the player's language, and the roll that lands from it is the same save, entered at the table", async () => {
  const { world, heroes: [borin, aria] } = await table([fighter("Borin"), fighter("Aria")], [{ name: "Goblin" }], { gameSettings: { dicePolicy: "real_allowed" } });
  setMemberRealDice(world.campaignId, aria.userId, true);
  world.patch(aria.id, DYING);
  // The turn passes to the dying character: the server throws nothing, and
  // their card waits.
  const { out, made } = await rolled(world, [], () => world.invoke("end_turn", { characterId: borin.id }));
  assert.equal(out.result.parked, true, `the call did not wait on the seat: ${JSON.stringify(out.result).slice(0, 200)}`);
  assert.deepEqual(kinds(made), []);
  const [card, ...others] = listOpenPendingRolls(world.campaignId).filter((pending) => pending.parkedFor === "real_dice");
  assert.ok(card && !others.length, "one card waits on the seat's own dice");
  assert.equal(card.kind, "saving_throw");
  assert.equal(card.characterId, aria.id);
  assert.equal(card.detail, "death save", "the card's sentence is not the one the site wrote before");
  assert.equal(card.reason, "death save");
  assert.deepEqual(card.parts, { save: { say: "death" }, worded: SAVE_WORDS_VERSION }, "the card does not say the save in fields");
  assert.equal(rollCardLabel(fr, { kind: card.kind, detail: card.detail, attacker: null, parts: card.parts }, aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde contre la mort)");

  // The player enters their d20.
  world.signIn({ id: aria.userId });
  const entered = await call(await world.route("campaigns/[campaignId]/pending-rolls/[pendingRollId]"), "POST", { dice: [12] }, { campaignId: world.campaignId, pendingRollId: card.id });
  assert.equal(entered.status, 200, JSON.stringify(entered.json).slice(0, 200));
  await settleQueue(world.campaignId);
  const landed = listRecentRolls(world.campaignId, 20);
  assert.deepEqual(kinds(landed), ["saving_throw"]);
  const [roll] = landed;
  assert.equal(roll.detail, "death save (physical)");
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, "the stored sentence is not the one its parts make");
  assert.deepEqual(roll.parts, { save: { say: "death" }, worded: SAVE_WORDS_VERSION, physical: true });
  assert.equal(roll.characterId, aria.id);
  assert.equal(roll.visibility, "public");
  assert.equal(roll.total, 12);
  assert.equal(rollCardLabel(fr, roll, aria.name), `Aria · Jet de sauvegarde (jet de sauvegarde contre la mort (${translate("fr", "physical", { context: "roll.dice" })}))`);
});

await test("a creature the GM keeps off the board whose hit asks a character's save: on record the save names it, and the table is sent it as \"someone unseen's\", with neither its name nor its id, as it lands, on a reload and by GET /rolls; a creature the table sees whose name holds the hidden one's keeps its own", async () => {
  const bite = { attacks: [strike("Bite", venom("con"))] };
  const { world, kit, heroes: [aria, borin], foes: { Bandit: bandit, "Bandit Captain": captain } } = await table([fighter("Aria"), fighter("Borin")], [{ name: "Bandit", stats: bite }, { name: "Bandit Captain", stats: bite }]);
  kit.place(aria.id, 5, 5);
  kit.place(bandit.id, 5, 6);
  kit.place(captain.id, 6, 5);
  kit.place(borin.id, 12, 9);
  setTokenHidden(kit.token(bandit.id).id, true);
  const leaks = (value) => JSON.stringify(value).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(value));
  const saved = (rolls) => rolls.filter((roll) => roll.kind === "saving_throw");

  // The hidden bandit bites: the d20, the bite's d6, the character's d20,
  // the poison's d4.
  const byHidden = await rolled(world, [15, 3, 1, 2], () => world.invoke("enemy_attack", { enemyId: bandit.id, targetCharacterId: aria.id }));
  assert.deepEqual(kinds(byHidden.made), ["attack", "damage", "saving_throw", "damage"]);
  const save = byHidden.made[2];
  // On record the save names the creature, for the seats owed it.
  holdsSave(save, {
    before: `${aria.name}: CON save vs ${bandit.displayName}'s Bite`,
    ability: "con",
    say: "vs",
    from: action("Bite"),
    of: asEnemy(bandit),
    who: asSheet(aria),
    worded: CAST_WORDS_VERSION,
    sheet: aria,
    french: "Aria : jet de sauvegarde de CON contre Morsure de Bandit",
  });
  const unseen = (roll, where) => {
    assert.equal(roll.detail, "Aria: CON save vs someone unseen's Bite", `${where}: the save's sentence`);
    assert.deepEqual(roll.parts.save, { say: "vs", from: action("Bite"), of: { kind: "unseen" }, who: asSheet(aria) }, `${where}: the save's own words`);
    assert.equal(leaks(roll), false, `${where}: the save names the hidden creature`);
    assert.equal(rollCardLabel(fr, roll, aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de CON contre Morsure de quelqu’un hors de vue)", `${where}: a French table's card`);
  };
  // What the table is sent and the log keeps (src/lib/table-delivery.ts).
  unseen(tablePayloadFor(world.campaignId, "roll_result", { roll: save, source: "digital" }).roll, "the table");
  // What a page's first load hands another player.
  const visible = listRollsVisibleTo(world.campaignId, { adjudicates: false, steersStory: false }, [borin.id], 20);
  assert.equal(leaks(saved(visible)), true, "the save on record does not name the creature");
  const reloaded = saved(hiddenFromSeat(world.campaignId, false, visible));
  assert.equal(reloaded.length, 1);
  unseen(reloaded[0], "a reload");
  assert.equal(hiddenFromSeat(world.campaignId, true, visible), visible, "the seat that sees the whole map was kept from it");
  // And GET /rolls.
  world.signIn({ id: borin.userId });
  const got = await call(await world.route("campaigns/[campaignId]/rolls"), "GET", undefined, { campaignId: world.campaignId });
  assert.equal(got.status, 200, JSON.stringify(got.json).slice(0, 200));
  const fetched = saved(got.json.rolls);
  assert.equal(fetched.length, 1);
  unseen(fetched[0], "GET /rolls");

  // The captain, whom the table sees, is still the captain: the bandit's
  // name inside its own is not what is hidden.
  kit.freshRound();
  const bySeen = await rolled(world, [15, 3, 1, 2], () => world.invoke("enemy_attack", { enemyId: captain.id, targetCharacterId: aria.id }));
  assert.deepEqual(kinds(bySeen.made), ["attack", "damage", "saving_throw", "damage"]);
  const shown = tablePayloadFor(world.campaignId, "roll_result", { roll: bySeen.made[2], source: "digital" }).roll;
  assert.equal(shown.detail, "Aria: CON save vs Bandit Captain's Bite");
  assert.deepEqual(shown.parts.save.of, asEnemy(captain), "the creature the table sees was taken for the hidden one");
  assert.equal(rollCardLabel(fr, shown, aria.name), "Aria · Jet de sauvegarde (jet de sauvegarde de CON contre Morsure de Bandit Captain)");
  const again = saved(hiddenFromSeat(world.campaignId, false, listRollsVisibleTo(world.campaignId, { adjudicates: false, steersStory: false }, [borin.id], 20)));
  assert.deepEqual(again.map((roll) => roll.detail), ["Aria: CON save vs Bandit Captain's Bite"], "a reload renamed the creature the table sees");
});

await finish();
