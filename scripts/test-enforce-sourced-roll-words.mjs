// The fifth family, fourth part: the rolls nobody made, each through its own
// door (issue #1064, step 2).
//
// A roll no creature and no character made writes no sentence any more: a
// trap's attack and what its hit, its failed save or its jaws deal, a fall's
// damage, a poisoned draught's turn by turn, the damage of a hazard a GM
// named and of a spell with no caster at the table, the GM's own dice for
// harm on a character, a creature or an object, and an area nobody made. The
// site says what was thrown in fields (src/lib/roll-parts.ts thrownSaid),
// the door adds whom it lands on (src/lib/dm/roll-card.ts sourceDamage,
// sourceDamageThrown, sourceAttack), the English sentence is built from them,
// and a card is worded from the fields in the reader's language
// (src/lib/roll-words.ts THROWN_WORDS). The source is the roll's roller, as
// it was, and goes in front of its card. Each case runs a real call and holds
// every such roll it stored to:
//
//   - its stored sentence is the one the site wrote by hand before, which
//     the case writes out (but for a creature the GM keeps off the board
//     under an AI GM's dice, which lost a capital: that case says so);
//   - its parts make its words, and are what was thrown, whom it lands on
//     and how the two are joined, and nothing more, in the tenth version of
//     the words, which no earlier reader has;
//   - its roller is its source, by what the source is and the name it was
//     given, and who it is recorded for is who it was before: a character it
//     lands on, and nobody where it lands on a creature or an object;
//   - the whole table sees it, and it is on one turn or one line;
//   - a French table's card reads in French and a Spanish one in Spanish:
//     the fall, the GM and a trap of the engine's own in front in the
//     reader's language, a trap of the table's own, a draught and a GM's own
//     words as they were named, a kind of harm by its
//     word, and a spell a source throws by its row's name;
//   - a creature the GM keeps off the board is "someone unseen" to a seat
//     not owed it, and neither its name nor its id is sent.
//
// Not driven here: a fall into a fissure (src/lib/dm/zone-quake.ts), which
// scripts/test-enforce-cast-roll-words.mjs drives with the quake that opens
// it and holds to its fields; and the damage of a cast whose caster has left
// the table (src/lib/dm/roll-card.ts castersWordedDamage with neither a sheet nor a
// creature: a curse's later damage, Acid Arrow's second burn, a feature's
// damage on a creature that comes back), which needs a sheet deleted in the
// middle of its own spell. Nor the GM's own dice on a character's pet or on
// a target its call names nobody for (src/lib/dm/ai-gate.ts), each the same
// call as a row here with another target, nor an object nobody named.
// scripts/test-roll-words.mjs holds each of these word for word.

import assert from "node:assert/strict";
import { openWorld, seedDice } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, DUMMY, TRAINED } from "./lib/enforce-combat.mjs";
import { homeProblem } from "./lib/roll-homes.mjs";

const { test, finish } = suite("test-enforce-sourced-roll-words");

const { setTokenHidden } = await import("../src/lib/db/battle-maps.ts");
const { capsFor } = await import("../src/lib/db/campaigns.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { listRecentRolls, listRollsVisibleTo } = await import("../src/lib/db/rolls.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
const { rollCardLabel } = await import("../src/lib/roll-labels.ts");
const { rollAbility, rollKeepsConcentration, rollResists, rollSkill } = await import("../src/lib/roll-parts.ts");
const { makesWords, rollSentence, THROWN_WORDS, THROWN_WORDS_VERSION } = await import("../src/lib/roll-words.ts");
const { hiddenFromSeat } = await import("../src/lib/table-delivery.ts");

const fr = Object.assign((key, vars) => translate("fr", key, vars), { locale: "fr" });
const es = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });

assert.equal(THROWN_WORDS_VERSION, 10);

// ---- the table ----

// Every score a 10 but Strength, and armor class 12.
const fighter = (name, more = {}) => ({ name, class: "fighter", level: 5, maxHp: 300, abilities: { str: 16 }, proficiencies: TRAINED, equipment: [{ name: "Longsword", qty: 1, equipped: true }], ...more });

// A table of its own for each case: the heroes by the sheets given and, with
// creatures named, a fight of them, each with the dummy's numbers and armor
// class 12, on an open floor with nobody beside anybody. The first hero
// holds the floor. The creatures come back by their names.
async function table(heroes, creatures = []) {
  const world = await openWorld({ campaign: { maxPlayers: 8 } });
  const kit = await combatKit(world);
  const sheets = heroes.map((entry) => world.addHero(entry));
  const foes = {};
  if (creatures.length) {
    const heroFaces = Object.fromEntries(sheets.map((sheet, index) => [sheet.id, 19 - 4 * index]));
    await world.beginFight(creatures.map((name) => ({ monster: "goblin", name })), { heroFaces });
    for (const enemy of world.enemies()) {
      assert.ok(creatures.includes(enemy.displayName), `the fight opened with a creature named "${enemy.displayName}", which the case did not name`);
      foes[enemy.displayName] = kit.setEnemy(enemy.id, { ac: 12, maxHp: 400, currentHp: 400, stats: { ...DUMMY } });
    }
    kit.openField();
    kit.scatter();
    kit.giveTurn(sheets[0].id);
    kit.freshRound();
  }
  return { world, kit, heroes: sheets, foes };
}

// A call, and every roll it stored, oldest first. `faces`: the first dice it
// rolls, which decide what happens (a hit, a failed save); the rest come off
// a seeded generator, so a case stores the same rolls on every run, and no
// sentence here says a total.
async function rolled(world, faces, run) {
  const known = new Set(listRecentRolls(world.campaignId, 300).map((roll) => roll.id));
  world.clearDice();
  seedDice(1064);
  world.dice(...faces);
  const out = await run();
  world.clearDice();
  assert.equal(out?.ok, true, `refused: ${out?.error}`);
  return { out, made: listRecentRolls(world.campaignId, 300).filter((roll) => !known.has(roll.id)) };
}
// The engine as an AI GM reaches it, on a turn of its own: the gate that
// rolls the model's dice for harm stands at that door alone.
const asAi = (world, name, args) => invokeEngine(world.campaign(), { kind: "ai", turnId: createDmTurn(world.campaignId, []).id }, { name, args });

const asEnemy = (enemy) => ({ kind: "enemy", id: enemy.id, name: enemy.displayName });
const asSheet = (sheet) => ({ kind: "sheet", id: sheet.id, name: sheet.name });

// ---- a source, and a card ----

const by = (hazard, name) => ({ kind: "hazard", id: null, name, hazard });
const THE_FALL = by("fall", "the fall");
// What stands in front of a card: the two sources the server names itself
// and the traps and spells of the engine's own in the reader's language, and
// any other as it was named.
const SOURCE_SAID = {
  "Burning Hands": { fr: "Mains brûlantes" },
  "Fire-Breathing Statue": { fr: "Statue au souffle de feu", es: "Estatua que escupe fuego" },
  "Hunting Trap": { fr: "Piège à mâchoires", es: "Trampa de caza" },
  "Poison Darts": { fr: "Fléchettes empoisonnées", es: "Dardos envenenados" },
  "Spiked Pit": { fr: "Fosse hérissée de pieux", es: "Pozo con pinchos" },
};
const inFront = (locale, source) => (source.hazard === "fall" ? translate(locale, "The fall") : source.hazard === "gm" ? translate(locale, "The GM") : (SOURCE_SAID[source.name]?.[locale] ?? source.name));
const KIND_SAID = { attack: "Attack roll", damage: "Damage" };
const card = (locale, source, kind, words) => `${inFront(locale, source)} · ${translate(locale, KIND_SAID[kind])} (${words})`;

// The rolls of a call that a source made: its attacks and their damage.
const sourced = (made) => made.filter((roll) => (roll.kind === "attack" || roll.kind === "damage") && roll.attacker?.kind === "hazard");

// One roll held to its sentence, its parts, its source, who it is recorded
// for and its card. `before`: the sentence the site wrote by hand. `thrown`:
// what was thrown, whole. `on`: whom it lands on, each as the roll's own row
// has them. `source`: its roller. `sheet`: the character it is recorded for;
// with none it is on no sheet. `french`, `spanish`: its words on a card.
function holds(roll, { kind = "damage", before, thrown, on, source, sheet = null, french, spanish }) {
  assert.ok(roll, `no roll "${before}" was stored`);
  const what = `${roll.kind} "${roll.detail}"`;
  assert.equal(roll.kind, kind, `${what}: its kind`);
  assert.equal(roll.detail, before, `${what}: the stored sentence is not the one the site wrote before`);
  assert.equal(makesWords(roll.parts), true, `${what}: its parts do not make its words, so its site wrote the sentence`);
  assert.equal(rollSentence({ parts: roll.parts }), roll.detail, `${what}: the stored sentence is not the one its parts make`);
  // Its parts are these and nothing more, in the tenth version.
  assert.deepEqual(roll.parts, { thrown, targets: on, aim: kind === "attack" ? "vs" : "on", worded: THROWN_WORDS_VERSION }, `${what}: its parts, whole`);
  assert.ok(Object.hasOwn(THROWN_WORDS, thrown.say), `${what}: "${thrown.say}" is no sentence of a source's roll`);
  // No rule reads anything back of it.
  assert.equal(rollAbility(roll), null, `${what}: it has no ability`);
  assert.equal(rollSkill(roll), null, `${what}: it has no skill`);
  assert.equal(rollResists(roll), undefined, `${what}: it resists nothing`);
  assert.equal(rollKeepsConcentration(roll), false, `${what}: it keeps no spell up`);
  assert.deepEqual(roll.attacker, source, `${what}: its source`);
  assert.equal(roll.characterId, sheet ? sheet.id : null, `${what}: the character it is recorded for`);
  assert.equal(roll.requestedBy, "dm", `${what}: who asked for it`);
  assert.equal(roll.visibility, "public", `${what}: who may see it`);
  assert.equal(homeProblem(roll.id), null, `${what}: it is on one turn or one line`);
  // The source is in front of the card and is not said again in its words.
  assert.equal(rollCardLabel(fr, roll, sheet?.name), card("fr", source, kind, french), `${what}: a French table's card`);
  assert.equal(rollCardLabel(es, roll, sheet?.name), card("es", source, kind, spanish), `${what}: a Spanish table's card`);
  if (source.hazard !== "fall" && source.hazard !== "gm") {
    assert.equal(roll.detail.includes(source.name), false, `${what}: its words say its source a second time`);
  }
}

// A roll as a seat that does not see the whole map is sent it.
function sentTo(world, sheet, roll) {
  const caps = capsFor(world.campaign(), world.owner.id);
  assert.equal(caps.fullMap, false);
  const sent = hiddenFromSeat(world.campaignId, caps.fullMap, listRollsVisibleTo(world.campaignId, caps, [sheet.id], 80)).find((entry) => entry.id === roll.id);
  assert.ok(sent, `the seat is not sent "${roll.detail}"`);
  return sent;
}

// ---- a trap ----

// Poison Darts, as the bundled list has it: four darts at +8, each a d4 of
// piercing, and 2d10 of poison on a failed save. A dart that rolls a 20
// throws its d4 twice.
const DARTS = by("trap", "Poison Darts");
const DART_DAMAGE = {
  "1d4": ["piercing", "1d4 perforant", "1d4 perforante"],
  "1d4+1d4": ["piercing", "1d4+1d4 perforant", "1d4+1d4 perforante"],
  "2d10": ["poison", "2d10 poison", "2d10 veneno"],
};
function holdsDarts(made, on, name, sheet) {
  const rolls = sourced(made);
  assert.equal(rolls.filter((roll) => roll.kind === "attack").length, 4, "each of the four darts is an attack roll");
  assert.ok(rolls.some((roll) => roll.expression === "1d4+1d4"), "the dart that rolled a 20 threw its die twice");
  assert.ok(rolls.some((roll) => roll.expression === "2d10"), "no dart's poison was rolled");
  for (const roll of rolls) {
    if (roll.kind === "attack") {
      holds(roll, { kind: "attack", before: `Attack vs ${name}, AC 12`, thrown: { say: "attack", at: 12 }, on: [on], source: DARTS, sheet, french: `Attaque c/ ${name}, CA 12`, spanish: `Ataque contra ${name}, CA 12` });
      continue;
    }
    const [type, french, spanish] = DART_DAMAGE[roll.expression] ?? [];
    assert.ok(type, `"${roll.detail}": dice the darts do not throw`);
    holds(roll, { before: `${roll.expression} ${type} on ${name}`, thrown: { say: "plain", dice: roll.expression, type }, on: [on], source: DARTS, sheet, french: `${french} sur ${name}`, spanish: `${spanish} sobre ${name}` });
  }
}

await test("a trap's attack and what its hit deals (apply_hazard with Poison Darts, on a character and on a creature): \"Attack vs Aria, AC 12\" and \"1d4 piercing on Aria\", the trap in front and not said again, which a French table reads \"Attaque c/ Aria, CA 12\" and \"1d4 perforant sur Aria\"", async () => {
  const { world, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], ["Goblin"]);
  // Each dart's d20 is a 20 where it is named: a hit whatever the armour.
  const onAria = await rolled(world, [20], () => world.invoke("apply_hazard", { type: "trap", trap: "Poison Darts", characterIds: [aria.id] }));
  holdsDarts(onAria.made, asSheet(aria), "Aria", aria);
  const onGoblin = await rolled(world, [20], () => world.invoke("apply_hazard", { type: "trap", trap: "Poison Darts", enemyIds: [goblin.id] }));
  holdsDarts(onGoblin.made, asEnemy(goblin), "Goblin", null);
});

await test("what a trap's failed save deals (apply_hazard with Fire-Breathing Statue, on a character and on a creature): \"4d10 fire on Aria\", which a French table reads \"4d10 feu sur Aria\" and a Spanish one \"4d10 fuego sobre Aria\"", async () => {
  const { world, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], ["Goblin"]);
  const statue = by("trap", "Fire-Breathing Statue");
  // The d20 of the save: a 1 fails it.
  const onAria = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "trap", trap: "Fire-Breathing Statue", characterIds: [aria.id] }));
  assert.equal(sourced(onAria.made).length, 1);
  holds(sourced(onAria.made)[0], { before: "4d10 fire on Aria", thrown: { say: "plain", dice: "4d10", type: "fire" }, on: [asSheet(aria)], source: statue, sheet: aria, french: "4d10 feu sur Aria", spanish: "4d10 fuego sobre Aria" });
  const onGoblin = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "trap", trap: "Fire-Breathing Statue", enemyIds: [goblin.id] }));
  assert.equal(sourced(onGoblin.made).length, 1);
  holds(sourced(onGoblin.made)[0], { before: "4d10 fire on Goblin", thrown: { say: "plain", dice: "4d10", type: "fire" }, on: [asEnemy(goblin)], source: statue, french: "4d10 feu sur Goblin", spanish: "4d10 fuego sobre Goblin" });
});

// A trap written in the table's workshop, by the table's owner.
async function brew(world, name, data) {
  const homebrew = await world.route("homebrew");
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "hazard", name, data }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  return body.entry;
}

await test("the jaws that bite whoever a trap holds (apply_hazard with Hunting Trap, then take_action escape): \"1d4 piercing on Aria\" as it springs on a character and on a creature; the bundled trap's bite on a failed check to break free is a number and no dice, and stores no roll", async () => {
  const { world, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], ["Goblin"]);
  const bite = (trap, name) => ({ before: `1d4 piercing on ${name}`, thrown: { say: "plain", dice: "1d4", type: "piercing" }, source: by("trap", trap), french: `1d4 perforant sur ${name}`, spanish: `1d4 perforante sobre ${name}` });
  // The d20 of the save: a 1 fails it, and the jaws close.
  const sprung = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "trap", trap: "Hunting Trap", characterIds: [aria.id] }));
  assert.equal(sourced(sprung.made).length, 1);
  holds(sourced(sprung.made)[0], { ...bite("Hunting Trap", "Aria"), on: [asSheet(aria)], sheet: aria });
  // The d20 of the check to break free: a 1 fails it. The bundled trap's
  // bite is 1 piercing, a number and no dice, so no roll is stored for it.
  const held = await rolled(world, [1], () => world.invoke("take_action", { characterId: aria.id, action: "escape" }));
  assert.deepEqual(held.made.map((roll) => roll.kind), ["ability_check"]);
  const caught = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "trap", trap: "Hunting Trap", enemyIds: [goblin.id] }));
  assert.equal(sourced(caught.made).length, 1);
  holds(sourced(caught.made)[0], { ...bite("Hunting Trap", "Goblin"), on: [asEnemy(goblin)] });
});

await test("a trap of the table's own whose jaws bite for dice (a workshop trap, apply_hazard, then take_action escape): each failed check to break free stores \"1d4 piercing on Aria\", the trap in front as the workshop named it, for a character and for a creature", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], ["Goblin"]);
  await brew(world, "Bear Jaws", {
    desc: "Iron jaws under the leaves.",
    hazardKind: "trap",
    trap: {
      kind: "mechanical",
      trigger: "a step on the plate",
      save: { ability: "dex", dc: 13, halfOnSave: false },
      damage: { dice: "1d4", type: "piercing" },
      condition: "caught in bear jaws",
      heldOnFail: true,
      escape: { ability: "str", dc: 13 },
      escapeHurts: { dice: "1d4", type: "piercing" },
      summary: "Iron jaws: a DC 13 Dexterity save or 1d4 piercing and held; each failed DC 13 Strength check to break free deals 1d4 piercing.",
    },
  });
  const bite = (name) => ({ before: `1d4 piercing on ${name}`, thrown: { say: "plain", dice: "1d4", type: "piercing" }, source: by("trap", "Bear Jaws"), french: `1d4 perforant sur ${name}`, spanish: `1d4 perforante sobre ${name}` });
  // The d20 of the save, then of the check to break free: a 1 fails each.
  const sprung = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "trap", trap: "Bear Jaws", characterIds: [aria.id] }));
  assert.equal(sourced(sprung.made).length, 1);
  holds(sourced(sprung.made)[0], { ...bite("Aria"), on: [asSheet(aria)], sheet: aria });
  const held = await rolled(world, [1], () => world.invoke("take_action", { characterId: aria.id, action: "escape" }));
  assert.deepEqual(held.made.map((roll) => roll.kind), ["ability_check", "damage"]);
  holds(held.made[1], { ...bite("Aria"), on: [asSheet(aria)], sheet: aria });

  const caught = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "trap", trap: "Bear Jaws", enemyIds: [goblin.id] }));
  assert.equal(sourced(caught.made).length, 1);
  holds(sourced(caught.made)[0], { ...bite("Goblin"), on: [asEnemy(goblin)] });
  kit.enemyTurn(goblin.id);
  const pulls = await rolled(world, [1], () => world.invoke("take_action", { enemyId: goblin.id, action: "escape" }));
  assert.deepEqual(pulls.made.map((roll) => roll.kind), ["ability_check", "damage"]);
  holds(pulls.made[1], { ...bite("Goblin"), on: [asEnemy(goblin)] });
});

// ---- a fall ----

await test("a fall (apply_hazard falling on a character and on a creature, and damage_enemy with a height): \"30 ft, 3d6 bludgeoning on Aria\", the fall in front, which a French table reads \"La chute · Dégâts (9 m, 3d6 contondant sur Aria)\"", async () => {
  const { world, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], ["Goblin"]);
  const fall = (feet, dice, name) => ({ before: `${feet} ft, ${dice} bludgeoning on ${name}`, thrown: { say: "fall", at: feet, dice, type: "bludgeoning" }, source: THE_FALL, french: `${Math.round(feet * 3) / 10} m, ${dice} contondant sur ${name}`, spanish: `${Math.round(feet * 3) / 10} m, ${dice} contundente sobre ${name}` });
  const hers = await rolled(world, [], () => world.invoke("apply_hazard", { type: "falling", feet: 30, characterIds: [aria.id] }));
  assert.equal(sourced(hers.made).length, 1);
  holds(sourced(hers.made)[0], { ...fall(30, "3d6", "Aria"), on: [asSheet(aria)], sheet: aria });
  assert.equal(rollCardLabel(fr, sourced(hers.made)[0], aria.name), "La chute · Dégâts (9 m, 3d6 contondant sur Aria)");
  assert.equal(rollCardLabel(es, sourced(hers.made)[0], aria.name), "La caída · Daño (9 m, 3d6 contundente sobre Aria)");
  const its = await rolled(world, [], () => world.invoke("apply_hazard", { type: "falling", feet: 20, enemyIds: [goblin.id] }));
  assert.equal(sourced(its.made).length, 1);
  holds(sourced(its.made)[0], { ...fall(20, "2d6", "Goblin"), on: [asEnemy(goblin)] });
  const pushed = await rolled(world, [], () => world.invoke("damage_enemy", { enemyId: goblin.id, source: "hazard", fallFeet: 40 }));
  assert.equal(sourced(pushed.made).length, 1);
  holds(sourced(pushed.made)[0], { ...fall(40, "4d6", "Goblin"), on: [asEnemy(goblin)] });
});

await test("a fall into a pit and its spikes (apply_hazard with Spiked Pit): a character's fall names the pit it ends in, \"10 ft into Spiked Pit, 1d6 bludgeoning on Aria\", the trap by its name in the reader's language, and the spikes are the pit's own roll; a creature's fall says its height alone, as it did", async () => {
  const { world, heroes: [aria], foes: { Goblin: goblin } } = await table([fighter("Aria")], ["Goblin"]);
  const pit = by("trap", "Spiked Pit");
  const hers = await rolled(world, [], () => world.invoke("apply_hazard", { type: "trap", trap: "Spiked Pit", characterIds: [aria.id] }));
  const [fall, spikes, ...more] = sourced(hers.made);
  assert.deepEqual(more, []);
  holds(fall, {
    before: "10 ft into Spiked Pit, 1d6 bludgeoning on Aria",
    // The trap has no key: its name is what a reader's language knows it by.
    thrown: { say: "fall_into", from: { kind: "trap", name: "Spiked Pit" }, at: 10, dice: "1d6", type: "bludgeoning" },
    on: [asSheet(aria)],
    source: THE_FALL,
    sheet: aria,
    french: "3 m dans Fosse hérissée de pieux, 1d6 contondant sur Aria",
    spanish: "3 m en Pozo con pinchos, 1d6 contundente sobre Aria",
  });
  holds(spikes, { before: "2d10 piercing on Aria", thrown: { say: "plain", dice: "2d10", type: "piercing" }, on: [asSheet(aria)], source: pit, sheet: aria, french: "2d10 perforant sur Aria", spanish: "2d10 perforante sobre Aria" });
  const its = await rolled(world, [], () => world.invoke("apply_hazard", { type: "trap", trap: "Spiked Pit", enemyIds: [goblin.id] }));
  const [drop, points, ...rest] = sourced(its.made);
  assert.deepEqual(rest, []);
  holds(drop, { before: "10 ft, 1d6 bludgeoning on Goblin", thrown: { say: "fall", at: 10, dice: "1d6", type: "bludgeoning" }, on: [asEnemy(goblin)], source: THE_FALL, french: "3 m, 1d6 contondant sur Goblin", spanish: "3 m, 1d6 contundente sobre Goblin" });
  holds(points, { before: "2d10 piercing on Goblin", thrown: { say: "plain", dice: "2d10", type: "piercing" }, on: [asEnemy(goblin)], source: pit, french: "2d10 perforant sur Goblin", spanish: "2d10 perforante sobre Goblin" });
});

// ---- a draught ----

await test("a Potion of Poison drunk (use_item): \"3d6 poison on Aria\" as it goes down, then \"turn 1, 3d6 poison on Aria\" turn by turn with its dice falling, the potion in front, which a French table reads \"tour 1, 3d6 poison sur Aria\" and a Spanish one \"turno 1, 3d6 veneno sobre Aria\"", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria", { equipment: [{ name: "Potion of Poison", qty: 1 }] })]);
  const potion = by("item", "Potion of Poison");
  // The 3d6 as it goes down, then the d20 of the save: a 1 fails it, and the
  // poison runs its course.
  const { made } = await rolled(world, [3, 3, 3, 1], () => world.invoke("use_item", { characterId: aria.id, item: "Potion of Poison" }));
  const [first, ...turns] = sourced(made);
  holds(first, { before: "3d6 poison on Aria", thrown: { say: "plain", dice: "3d6", type: "poison" }, on: [asSheet(aria)], source: potion, sheet: aria, french: "3d6 poison sur Aria", spanish: "3d6 veneno sobre Aria" });
  assert.ok(turns.length >= 3, `the poison ran ${turns.length} turns: it takes three saves to end it`);
  let dice = 3;
  for (const [index, roll] of turns.entries()) {
    const turn = index + 1;
    const now = Number(roll.expression[0]);
    assert.match(roll.expression, /^[123]d6$/);
    assert.ok(now === dice || now === dice - 1, `turn ${turn} threw ${roll.expression} after ${dice}d6`);
    dice = now;
    holds(roll, {
      before: `turn ${turn}, ${roll.expression} poison on Aria`,
      thrown: { say: "at_turn", at: turn, dice: roll.expression, type: "poison" },
      on: [asSheet(aria)],
      source: potion,
      sheet: aria,
      french: `tour ${turn}, ${roll.expression} poison sur Aria`,
      spanish: `turno ${turn}, ${roll.expression} veneno sobre Aria`,
    });
  }
  assert.equal(dice, 1, "the poison ended before its dice fell to one");
});

// ---- a hazard a GM named, and a spell with no caster ----

await test("a hazard in a GM's own words (apply_hazard generic) and a spell cast at a character with no creature behind it (cast_at_player): the hazard's words in front as written and its dice in the reader's language; a spell a named source or a trap throws stands in front of the dice by its row's name, \"Mains brûlantes, 3d6 feu sur Aria\", and a spell that is the source itself is not said twice", async () => {
  const { world, heroes: [aria] } = await table([fighter("Aria")]);
  const on = [asSheet(aria)];
  const hands = { kind: "spell", key: "burning hands", name: "Burning Hands" };
  const handsFr = contentName("spells", "Burning Hands", "fr");
  assert.notEqual(handsFr, "Burning Hands", "Burning Hands has no French name");
  const save = { saveAbility: "dex", dc: 25, halfOnSave: true };
  // The d20 of each save: a 1 fails it.
  const pipe = await rolled(world, [1], () => world.invoke("apply_hazard", { type: "generic", characterIds: [aria.id], ...save, damage: "2d6", damageType: "fire", reason: "a burst pipe" }));
  assert.equal(sourced(pipe.made).length, 1);
  holds(sourced(pipe.made)[0], { before: "2d6 fire on Aria", thrown: { say: "plain", dice: "2d6", type: "fire" }, on, source: by("named", "a burst pipe"), sheet: aria, french: "2d6 feu sur Aria", spanish: "2d6 fuego sobre Aria" });
  assert.equal(rollCardLabel(fr, sourced(pipe.made)[0], aria.name), "a burst pipe · Dégâts (2d6 feu sur Aria)");

  const glyph = await rolled(world, [1], () => world.invoke("cast_at_player", { characterId: aria.id, spell: "Burning Hands", source: "a glyph on the door", ...save, damage: "3d6", damageType: "fire" }));
  assert.equal(sourced(glyph.made).length, 1);
  holds(sourced(glyph.made)[0], {
    before: "Burning Hands, 3d6 fire on Aria",
    thrown: { say: "cast", from: hands, dice: "3d6", type: "fire" },
    on,
    source: by("named", "a glyph on the door"),
    sheet: aria,
    french: `${handsFr}, 3d6 feu sur Aria`,
    spanish: "Burning Hands, 3d6 fuego sobre Aria",
  });
  const alone = await rolled(world, [1], () => world.invoke("cast_at_player", { characterId: aria.id, spell: "Burning Hands", ...save, damage: "3d6", damageType: "fire" }));
  assert.equal(sourced(alone.made).length, 1);
  // The spell is the source: it is in front of the card, and its dice alone
  // are its words.
  const effect = by("effect", "Burning Hands");
  assert.deepEqual(sourced(alone.made)[0].attacker, effect);
  assert.deepEqual(sourced(alone.made)[0].parts, { thrown: { say: "plain", dice: "3d6", type: "fire" }, targets: on, aim: "on", worded: THROWN_WORDS_VERSION });
  assert.equal(sourced(alone.made)[0].detail, "3d6 fire on Aria");
  assert.equal(rollCardLabel(fr, sourced(alone.made)[0], aria.name), card("fr", effect, "damage", "3d6 feu sur Aria"));

  const rune = await rolled(world, [1], () => world.invoke("cast_at_player", { characterId: aria.id, spell: "Fireball", source: "a rune trap", hazard: "trap", ...save, damage: "8d6", damageType: "fire" }));
  assert.equal(sourced(rune.made).length, 1);
  holds(sourced(rune.made)[0], {
    before: "Fireball, 8d6 fire on Aria",
    thrown: { say: "cast", from: { kind: "spell", key: "fireball", name: "Fireball" }, dice: "8d6", type: "fire" },
    on,
    source: by("trap", "a rune trap"),
    sheet: aria,
    french: `${contentName("spells", "Fireball", "fr")}, 8d6 feu sur Aria`,
    spanish: "Fireball, 8d6 fuego sobre Aria",
  });
});

// ---- the GM's own dice ----

await test("dice an AI GM sends for harm (apply_damage with dice, at the AI's door): on a character under the words given for it, with a kind of harm of the model's own shown as written, and on a creature; a creature the GM keeps off the board is \"someone unseen\" on the roll's own row, which holds neither its name nor its id", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin, Bandit: bandit } } = await table([fighter("Aria")], ["Goblin", "Bandit"]);
  const rubble = await rolled(world, [], () => asAi(world, "apply_damage", { characterId: aria.id, dice: "2d6", type: "bludgeoning", reason: "falling rubble" }));
  assert.equal(sourced(rubble.made).length, 1);
  holds(sourced(rubble.made)[0], { before: "2d6 bludgeoning on Aria", thrown: { say: "plain", dice: "2d6", type: "bludgeoning" }, on: [asSheet(aria)], source: by("named", "falling rubble"), sheet: aria, french: "2d6 contondant sur Aria", spanish: "2d6 contundente sobre Aria" });
  // No words for it, and a kind of harm that is none of the thirteen: the
  // GM's own dice, and the kind as the model wrote it.
  const rift = await rolled(world, [], () => asAi(world, "apply_damage", { characterId: aria.id, dice: "2d6+3", type: "eldritch" }));
  assert.equal(sourced(rift.made).length, 1);
  holds(sourced(rift.made)[0], { before: "2d6+3 eldritch on Aria", thrown: { say: "plain", dice: "2d6+3", type: "eldritch" }, on: [asSheet(aria)], source: by("gm", "the harm"), sheet: aria, french: "2d6+3 eldritch sur Aria", spanish: "2d6+3 eldritch sobre Aria" });
  assert.equal(rollCardLabel(fr, sourced(rift.made)[0], aria.name), "Le MJ · Dégâts (2d6+3 eldritch sur Aria)");

  const ice = { source: "hazard", dice: "1d6", type: "cold", reason: "the ice gives way" };
  const cold = (name) => ({ thrown: { say: "plain", dice: "1d6", type: "cold" }, source: by("named", "the ice gives way"), french: `1d6 froid sur ${name}`, spanish: `1d6 frío sobre ${name}` });
  const seen = await rolled(world, [], () => asAi(world, "apply_damage", { enemyId: goblin.id, ...ice }));
  assert.equal(sourced(seen.made).length, 1);
  holds(sourced(seen.made)[0], { ...cold("Goblin"), before: "1d6 cold on Goblin", on: [asEnemy(goblin)] });
  setTokenHidden(kit.token(bandit.id).id, true);
  const unseen = await rolled(world, [], () => asAi(world, "apply_damage", { enemyId: bandit.id, ...ice }));
  assert.equal(sourced(unseen.made).length, 1);
  // The one sentence here that is not the old one, word for word: the site
  // wrote "1d6 cold on Someone unseen", with the capital of a name that
  // opens a line, in the middle of its words.
  holds(sourced(unseen.made)[0], { ...cold("someone unseen"), before: "1d6 cold on someone unseen", on: [{ kind: "unseen" }], french: "1d6 froid sur quelqu’un hors de vue", spanish: "1d6 frío sobre alguien fuera de la vista" });
  const stored = JSON.stringify([sourced(unseen.made)[0].detail, sourced(unseen.made)[0].parts, sourced(unseen.made)[0].attacker]);
  assert.equal(stored.includes(bandit.id) || /Bandit/.test(stored), false, "the roll on record names the hidden creature");
});

await test("the GM's dice on an object (damage_object with dice): \"2d6 fire on the oak door\", the object as it was named in every language, the GM in front, \"Le MJ\", or the words given for the harm; with no kind of harm the dice alone", async () => {
  const { world } = await table([fighter("Aria")]);
  const door = [{ kind: "object", name: "the oak door" }];
  const fire = await rolled(world, [], () => world.invoke("damage_object", { name: "the oak door", material: "wood", size: "medium", damage: "2d6", damageType: "fire" }));
  assert.equal(sourced(fire.made).length, 1);
  holds(sourced(fire.made)[0], { before: "2d6 fire on the oak door", thrown: { say: "plain", dice: "2d6", type: "fire" }, on: door, source: by("gm", "the GM"), french: "2d6 feu sur the oak door", spanish: "2d6 fuego sobre the oak door" });
  assert.equal(rollCardLabel(fr, sourced(fire.made)[0], undefined), "Le MJ · Dégâts (2d6 feu sur the oak door)");
  const block = await rolled(world, [], () => world.invoke("damage_object", { name: "the oak door", material: "wood", size: "medium", damage: "3d6", reason: "a falling block" }));
  assert.equal(sourced(block.made).length, 1);
  holds(sourced(block.made)[0], { before: "3d6 on the oak door", thrown: { say: "plain", dice: "3d6" }, on: door, source: by("named", "a falling block"), french: "3d6 sur the oak door", spanish: "3d6 sobre the oak door" });
});

// ---- an area nobody made ----

await test("an area with no caster (aoe_damage with dice and no creature behind it): one roll that names everyone it catches, \"2d6 fire on Goblin, Aria\", recorded for no one character; a creature the GM keeps off the board is left out of it, and an area that caught only such creatures names nobody", async () => {
  const { world, kit, heroes: [aria], foes: { Goblin: goblin, Bandit: bandit } } = await table([fighter("Aria")], ["Goblin", "Bandit"]);
  const area = { damage: "2d6", type: "fire", saveAbility: "dex", dc: 25, halfOnSave: true };
  const fire = (names) => ({ before: `2d6 fire${names ? ` on ${names}` : ""}`, thrown: { say: "plain", dice: "2d6", type: "fire" }, french: `2d6 feu${names ? ` sur ${names}` : ""}`, spanish: `2d6 fuego${names ? ` sobre ${names}` : ""}` });
  const oil = await rolled(world, [1], () => world.invoke("aoe_damage", { ...area, enemyIds: [goblin.id], characterIds: [aria.id], reason: "a vat of oil catches" }));
  assert.equal(sourced(oil.made).length, 1);
  holds(sourced(oil.made)[0], { ...fire("Goblin, Aria"), on: [asEnemy(goblin), asSheet(aria)], source: by("named", "a vat of oil catches") });
  const both = await rolled(world, [], () => world.invoke("aoe_damage", { ...area, enemyIds: [goblin.id, bandit.id] }));
  assert.equal(sourced(both.made).length, 1);
  holds(sourced(both.made)[0], { ...fire("Goblin, Bandit"), on: [asEnemy(goblin), asEnemy(bandit)], source: by("gm", "the GM") });
  setTokenHidden(kit.token(bandit.id).id, true);
  const one = await rolled(world, [], () => world.invoke("aoe_damage", { ...area, enemyIds: [goblin.id, bandit.id] }));
  assert.equal(sourced(one.made).length, 1);
  holds(sourced(one.made)[0], { ...fire("Goblin"), on: [asEnemy(goblin)], source: by("gm", "the GM") });
  const none = await rolled(world, [], () => world.invoke("aoe_damage", { ...area, enemyIds: [bandit.id] }));
  assert.equal(sourced(none.made).length, 1);
  holds(sourced(none.made)[0], { ...fire(""), on: [], source: by("gm", "the GM") });
  for (const roll of [...sourced(one.made), ...sourced(none.made)]) {
    assert.equal(JSON.stringify(roll).includes(bandit.id) || /Bandit/.test(JSON.stringify(roll)), false, `"${roll.detail}" names the hidden creature`);
  }
});

// ---- a creature the GM keeps off the board ----

await test("a creature the GM keeps off the board that falls, or that a trap springs on (damage_enemy with a height, apply_hazard with Poison Darts): on record each roll names it, and a seat that does not see the whole map is sent \"20 ft, 2d6 bludgeoning on someone unseen\" and \"Attack vs someone unseen, AC 12\", with neither its name nor its id, while a creature whose name holds its name is still named", async () => {
  const { world, kit, heroes: [aria], foes: { Bandit: bandit, "Bandit Captain": captain } } = await table([fighter("Aria")], ["Bandit", "Bandit Captain"]);
  setTokenHidden(kit.token(bandit.id).id, true);
  const clean = (sent) => assert.equal(JSON.stringify(sent).includes(bandit.id) || /Bandit(?! Captain)/.test(JSON.stringify(sent)), false, `"${sent.detail}", as it is sent, names the hidden creature`);
  const fell = await rolled(world, [], () => world.invoke("damage_enemy", { enemyId: bandit.id, source: "hazard", fallFeet: 20 }));
  const [fall] = sourced(fell.made);
  // The record is the GM's: it names the creature.
  holds(fall, { before: "20 ft, 2d6 bludgeoning on Bandit", thrown: { say: "fall", at: 20, dice: "2d6", type: "bludgeoning" }, on: [asEnemy(bandit)], source: THE_FALL, french: "6 m, 2d6 contondant sur Bandit", spanish: "6 m, 2d6 contundente sobre Bandit" });
  const sentFall = sentTo(world, aria, fall);
  assert.equal(sentFall.detail, "20 ft, 2d6 bludgeoning on someone unseen");
  assert.deepEqual(sentFall.parts, { thrown: { say: "fall", at: 20, dice: "2d6", type: "bludgeoning" }, targets: [{ kind: "unseen" }], aim: "on", worded: THROWN_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, sentFall, undefined), "La chute · Dégâts (6 m, 2d6 contondant sur quelqu’un hors de vue)");
  assert.equal(rollCardLabel(es, sentFall, undefined), "La caída · Daño (6 m, 2d6 contundente sobre alguien fuera de la vista)");
  clean(sentFall);

  const darts = await rolled(world, [20], () => world.invoke("apply_hazard", { type: "trap", trap: "Poison Darts", enemyIds: [bandit.id] }));
  const rolls = sourced(darts.made);
  assert.ok(rolls.some((roll) => roll.kind === "attack") && rolls.some((roll) => roll.kind === "damage"));
  for (const roll of rolls) {
    const sent = sentTo(world, aria, roll);
    assert.deepEqual(sent.parts.targets, [{ kind: "unseen" }], `"${roll.detail}", as it is sent`);
    assert.equal(sent.detail, roll.kind === "attack" ? "Attack vs someone unseen, AC 12" : `${roll.expression} ${roll.parts.thrown.type} on someone unseen`);
    assert.deepEqual(sent.parts.thrown, roll.parts.thrown);
    assert.deepEqual(sent.attacker, DARTS);
    clean(sent);
  }
  const attack = sentTo(world, aria, rolls.find((roll) => roll.kind === "attack"));
  assert.equal(rollCardLabel(fr, attack, undefined), "Fléchettes empoisonnées · Jet d’attaque (Attaque c/ quelqu’un hors de vue, CA 12)");
  assert.equal(rollCardLabel(es, attack, undefined), `Dardos envenenados · ${translate("es", "Attack roll")} (Ataque contra alguien fuera de la vista, CA 12)`);

  // A creature the table sees, whose name holds the hidden one's.
  const seen = await rolled(world, [], () => world.invoke("damage_enemy", { enemyId: captain.id, source: "hazard", fallFeet: 10 }));
  const sentSeen = sentTo(world, aria, sourced(seen.made)[0]);
  assert.equal(sentSeen.detail, "10 ft, 1d6 bludgeoning on Bandit Captain");
  assert.deepEqual(sentSeen.parts.targets, [asEnemy(captain)]);
});

await finish();
