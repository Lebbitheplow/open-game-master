// A reaction answers what happened (src/lib/srd/trigger-table.ts, the door in
// src/lib/dm/reaction-triggers.ts, the records in src/lib/dm/last-save.ts):
// SRD 5.1, Reactions, "an instant response to a trigger of some kind". With
// nothing on record it is refused and nothing is spent; with its trigger open
// it is taken, and the Hand deals its card then and only then.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { combatKit, TRAINED } from "./lib/enforce-combat.mjs";

const { test, finish } = suite("test-reaction-triggers");
const { openFor, triggerSpecFor, eventOfRecord } = await import("../src/lib/srd/trigger-table.ts");

// ---- the table, pure ----

const near = () => true;
const ctx = (holderId, extra = {}) => ({ holderId, near, quarry: () => null, label: `x@${holderId}`, ...extra });

test("a death opens Tokens of the Departed within its 30 feet, and nothing else does", () => {
  const spec = triggerSpecFor("Tokens of the Departed");
  const died = eventOfRecord({ id: "d1", kind: "death", characterId: "", ability: "con", forcerId: "e1", forcer: "Goblin", creatureType: "humanoid" });
  const hit = eventOfRecord({ id: "s1", kind: "save", characterId: "h1", ability: "wis", forcerId: "e1", forcer: "Goblin", success: true });
  assert.equal(openFor(spec, [died], ctx("h1")).length, 1);
  assert.equal(openFor(spec, [hit], ctx("h1")).length, 0);
  assert.equal(openFor(spec, [died], ctx("h1", { near: () => false })).length, 0, "beyond 30 feet");
  assert.equal(openFor(spec, [{ ...died, answered: ["x@h1"] }], ctx("h1")).length, 0, "answered once by this holder");
});

test("Skirmisher answers an enemy's turn ending beside the scout, not an ally's", () => {
  const spec = triggerSpecFor("Skirmisher");
  const enemyEnd = eventOfRecord({ id: "t1", kind: "turn_end", characterId: "", ability: "con", forcerId: "e1", forcer: "Goblin", enemy: true });
  const allyEnd = eventOfRecord({ id: "t2", kind: "turn_end", characterId: "", ability: "con", forcerId: "h2", forcer: "Ally", enemy: false });
  assert.equal(openFor(spec, [enemyEnd], ctx("h1")).length, 1);
  assert.equal(openFor(spec, [allyEnd], ctx("h1")).length, 0);
});

test("Slayer's Counter answers only the save its prey forced", () => {
  const spec = triggerSpecFor("Slayer's Counter");
  const save = eventOfRecord({ id: "s1", kind: "save", characterId: "h1", ability: "wis", forcerId: "e1", forcer: "Goblin", success: false });
  assert.equal(openFor(spec, [save], ctx("h1", { quarry: () => "e1" })).length, 1);
  assert.equal(openFor(spec, [save], ctx("h1", { quarry: () => "e2" })).length, 0);
});

test("the names are found as the engine names them (textKey): apostrophes and Raging Storm's environments", () => {
  assert.ok(triggerSpecFor("Slayer's Counter"));
  assert.ok(triggerSpecFor("Raging Storm", { gateCondition: "storm aura (desert)" }));
  assert.equal(triggerSpecFor("Uncanny Dodge"), null, "a hit reaction answers its own hit lookup");
});

// ---- the engine and the Hand ----

const world = await openWorld({ campaign: { maxPlayers: 10 } });
const kit = await combatKit(world);
const { reactionCards } = await import("../src/lib/battlemap/hand-react.ts");
const { FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { activePublicEncounter } = await import("../src/lib/db/encounter-view.ts");
const { closeHitsAtTurnEnd } = await import("../src/lib/dm/last-hit.ts");

const hero = (extra) => world.addHero({ level: 17, maxHp: 80, proficiencies: TRAINED, portrait: { url: "/uploads/test.png" }, ...extra });
const phantom = hero({ class: "rogue", subclass: "Phantom" });
const warlock = hero({ class: "warlock", subclass: "The Archfey", spellcasting: { ability: "cha", slots: {}, pact: { level: 5, max: 3, used: 0 }, prepared: [], known: ["Hellish Rebuke"], cantrips: [] } });
const scout = hero({ class: "rogue", subclass: "Scout" });

async function stage() {
  await kit.endFight();
  // Two foes, so the fight goes on when one of them dies.
  await kit.fight(2, { heroFaces: { [phantom.id]: 19, [warlock.id]: 3, [scout.id]: 2 } });
  const [enemy, other] = world.enemies();
  kit.setEnemy(enemy.id, { maxHp: 300, currentHp: 300 });
  kit.setEnemy(other.id, { maxHp: 300, currentHp: 300 });
  kit.place(other.id, 15, 15);
  kit.place(phantom.id, 5, 5);
  kit.place(warlock.id, 4, 5);
  kit.place(scout.id, 6, 5);
  kit.place(enemy.id, 5, 6);
  kit.giveTurn(phantom.id);
  return enemy;
}
const view = () => activePublicEncounter(world.campaignId);
const cards = (who, name) => reactionCards(world.sheet(who.id), { ...FRESH_TURN, myTurn: false }, view()?.lastHits ?? [], world.sheets(), "you", undefined, view()?.lastSaves ?? []).filter((card) => card.name === name);
const react = (who, feature, args = {}) => world.invoke("use_reaction", { characterId: who.id, feature, ...args });

await test("Tokens of the Departed: refused with nobody dead, taken once a creature dies within 30 feet", async () => {
  const enemy = await stage();
  const before = world.encounter().reactionsUsed.length;
  const idle = await react(phantom, "Tokens of the Departed");
  assert.equal(idle.ok, false);
  assert.equal(idle.refused, "rules");
  assert.equal(world.encounter().reactionsUsed.length, before, "the refusal spent nothing");
  assert.equal(cards(phantom, "Tokens of the Departed").length, 0, "no card with nobody dead");
  kit.setEnemy(enemy.id, { currentHp: 1 });
  kit.giveTurn(scout.id);
  world.dice(19, 5);
  const killed = await world.invoke("pc_attack", { characterId: scout.id, targetEnemyId: enemy.id });
  world.clearDice();
  assert.equal(killed.ok, true, killed.error);
  assert.equal(cards(phantom, "Tokens of the Departed").length, 1, "the death deals the card");
  const out = await react(phantom, "Tokens of the Departed");
  assert.equal(out.ok, true, out.error);
  assert.ok(world.sheet(phantom.id).conditions.includes("soul trinket"));
});

await test("Hellish Rebuke answers a creature's damage through a failed save, and its card comes up for it", async () => {
  const enemy = await stage();
  assert.equal(cards(warlock, "Hellish Rebuke").length, 0);
  world.dice(1, 3, 3);
  const forced = await world.invoke("cast_at_player", { characterId: warlock.id, casterEnemyId: enemy.id, saveAbility: "wis", dc: 25, damage: "2d6", damageType: "psychic" });
  world.clearDice();
  assert.equal(forced.ok, true, forced.error);
  const [card] = cards(warlock, "Hellish Rebuke");
  assert.ok(card, "the save's damage deals Hellish Rebuke");
  assert.equal(card.answers?.attackerId, enemy.id);
  world.dice(2, 5, 5, 5);
  const out = await react(warlock, "Hellish Rebuke", { targetEnemyId: enemy.id });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
});

await test("Misty Escape waits for damage: no own-turn spend with nothing taken, accepted after a hit", async () => {
  const enemy = await stage();
  const idle = await world.invoke("use_resource", { characterId: warlock.id, resource: "Misty Escape" });
  assert.equal(idle.ok, false);
  assert.equal(world.sheet(warlock.id).resources.sub_misty_escape.used, 0);
  world.dice(19, 4);
  assert.equal((await world.invoke("enemy_attack", { enemyId: enemy.id, targetCharacterId: warlock.id })).ok, true);
  world.clearDice();
  const out = await react(warlock, "Misty Escape");
  assert.equal(out.ok, true, out.error);
  assert.equal(world.sheet(warlock.id).resources.sub_misty_escape.used, 1);
});

await test("Skirmisher answers an enemy ending its turn beside the scout, and refuses one ending it farther off", async () => {
  const enemy = await stage();
  kit.place(enemy.id, 6, 6);
  const encounter = world.encounter();
  closeHitsAtTurnEnd(world.campaignId, encounter, encounter.order.find((entry) => entry.enemyId === enemy.id));
  const out = await react(scout, "Skirmisher", { x: 7, y: 3 });
  assert.equal(out.ok, true, out.error);
  const again = await stage();
  kit.place(again.id, 9, 9);
  const live = world.encounter();
  closeHitsAtTurnEnd(world.campaignId, live, live.order.find((entry) => entry.enemyId === again.id));
  const far = await react(scout, "Skirmisher", { x: 7, y: 3 });
  assert.equal(far.ok, false);
  assert.match(far.error, /beyond 5 feet/);
});

// Halo of Spores answers "a creature you can see" starting its turn within
// 10 feet (authored sees: "attacker", refused in authored-reactions.ts): the
// Hand deals no card for a creature the druid cannot see, as the engine
// refuses it.
await test("Halo of Spores: no card for a creature the druid cannot see starting its turn beside them", async () => {
  const { triggerCards } = await import("../src/lib/battlemap/hand-react-triggers.ts");
  const druid = hero({ class: "druid", subclass: "Circle of Spores" });
  const sheet = world.sheet(druid.id);
  const began = { id: "ts1", kind: "turn_start", characterId: "", ability: "con", forcerId: "e9", forcer: "Goblin", enemy: true };
  const offTurn = { ...FRESH_TURN, myTurn: false };
  const halo = (unseen) => triggerCards(sheet, offTurn, [], [began], () => true, unseen).filter((card) => card.name === "Halo of Spores");
  assert.equal(halo(undefined).length, 1, "a seen goblin starting its turn beside the druid deals the card");
  assert.equal(halo({ has: () => false }).length, 1);
  assert.equal(halo({ has: (id) => id === "e9" }).length, 0, "an unseen goblin deals none");
});

await test("Perfected Armor: no card for a Gargantuan creature ending its turn near the armorer, as the engine refuses to pull it", async () => {
  const armorer = hero({ class: "artificer", subclass: "Armorer" });
  const chosen = world.sheet(armorer.id);
  world.patch(armorer.id, { features: chosen.features.map((entry) => (entry.name === "Armor Model" ? { ...entry, choice: "guardian", name: "Armor Model (Guardian)" } : entry)) });
  const offered = async (size) => {
    const enemy = await stage();
    kit.place(armorer.id, 7, 6);
    kit.setEnemy(enemy.id, { stats: { size } });
    const encounter = world.encounter();
    closeHitsAtTurnEnd(world.campaignId, encounter, encounter.order.find((entry) => entry.enemyId === enemy.id));
    return [cards(armorer, "Perfected Armor").length, await react(armorer, "Perfected Armor")];
  };
  const [huge] = await offered("Huge");
  assert.equal(huge, 1, "a Huge one is pulled");
  const [gargantuan, refused] = await offered("Gargantuan");
  assert.match(refused.error ?? "", /takes a Huge or smaller creature\. Nothing was spent\./);
  assert.equal(gargantuan, 0);
});

await test("Vigilant Rebuke: no card for an ally's save the paladin cannot see", async () => {
  const watcher = hero({ class: "paladin", subclass: "Oath of the Watchers" });
  const made = { id: "sv1", kind: "save", characterId: scout.id, ability: "wis", forcerId: "e9", forcer: "Goblin", success: true };
  const rebuke = (save, unseen) => reactionCards(world.sheet(watcher.id), { ...FRESH_TURN, myTurn: false }, [], world.sheets(), "you", undefined, [save], undefined, unseen).filter((card) => card.name === "Vigilant Rebuke").length;
  assert.equal(rebuke(made, undefined), 1);
  assert.equal(rebuke(made, new Set([scout.id])), 0, "a friend behind a wall");
  assert.equal(rebuke({ ...made, characterId: watcher.id }, new Set([scout.id])), 1, "their own save");
});

// ---- a death is measured from where the creature died ----
//
// A dead creature's token leaves the board, and a creature with no token was
// near to everyone: "a beast or humanoid that dies within 10 feet" was taken
// 50 feet off. Its death record keeps the square it died on (enemy-damage.ts),
// and the reach is measured to there, each feature by its own distance.

const spores = hero({ class: "druid", subclass: "Circle of Spores" });
const whisperer = hero({ class: "bard", subclass: "College of Whispers" });
const hexblade = hero({ class: "warlock", subclass: "The Hexblade", equipment: [{ name: "Longbow", qty: 1, equipped: true }, { name: "Arrow", qty: 20 }] });
const maps = await import("../src/lib/db/battle-maps.ts");
const reacted = (who) => world.encounter().reactionsUsed.includes(who.id);
const usedOf = (who, counter) => world.sheet(who.id).resources[counter].used;
// Every counter whole again: each staging is a fresh day.
const rested = (who) => world.patch(who.id, { resources: Object.fromEntries(Object.entries(world.sheet(who.id).resources).map(([key, state]) => [key, { ...state, used: 0 }])) });

// The goblin dies at (12, 5) by the scout beside it; `at` puts each holder.
async function deathAt(at, { token = true, size = null, killer = [13, 5] } = {}) {
  const enemy = await stage();
  for (const who of [phantom, warlock, spores, whisperer, hexblade]) {
    kit.place(who.id, 1, 14);
    rested(who);
  }
  for (const [who, x, y] of at) kit.place(who.id, x, y);
  kit.place(enemy.id, 12, 5);
  kit.place(scout.id, ...killer);
  kit.setEnemy(enemy.id, { currentHp: 1, ...(size ? { stats: { size } } : {}) });
  // A creature that never stood on the board dies on no square.
  if (!token) maps.removeTokenByRef(kit.map().id, enemy.id);
  kit.giveTurn(scout.id);
  world.dice(19, 5);
  const killed = await world.invoke("pc_attack", { characterId: scout.id, targetEnemyId: enemy.id });
  world.clearDice();
  assert.equal(killed.ok, true, killed.error);
  assert.equal(kit.enemy(enemy.id).status, "dead");
  return enemy;
}

await test("a death beyond a feature's own reach is refused with nothing spent: 10 feet for Fungal Infestation, 30 for Mantle of Whispers and Tokens of the Departed", async () => {
  // 15 feet from the druid, 30 from the bard, 35 from the phantom.
  await deathAt([[spores, 9, 5], [whisperer, 6, 5], [phantom, 5, 5]]);
  const fungal = await react(spores, "Fungal Infestation");
  assert.equal(fungal.ok, false, "15 feet is beyond Fungal Infestation's 10");
  assert.match(fungal.error, /beyond 10 feet/);
  assert.deepEqual([usedOf(spores, "sub_fungal_infestation"), reacted(spores)], [0, false], "nothing spent");
  const tokens = await react(phantom, "Tokens of the Departed");
  assert.equal(tokens.ok, false, "35 feet is beyond Tokens of the Departed's 30");
  assert.match(tokens.error, /beyond 30 feet/);
  assert.deepEqual([world.sheet(phantom.id).conditions.includes("soul trinket"), reacted(phantom)], [false, false], "no trinket, nothing spent");
  const mantle = await react(whisperer, "Mantle of Whispers");
  assert.equal(mantle.ok, true, `30 feet is within Mantle of Whispers' 30: ${mantle.error}`);
  assert.equal(usedOf(whisperer, "sub_mantle_of_whispers"), 1);
});

await test("a death within the reach is taken as before: 10 feet from the druid, 30 from the phantom", async () => {
  await deathAt([[spores, 10, 5], [phantom, 6, 5]]);
  const fungal = await react(spores, "Fungal Infestation");
  assert.equal(fungal.ok, true, fungal.error);
  assert.equal(usedOf(spores, "sub_fungal_infestation"), 1);
  const tokens = await react(phantom, "Tokens of the Departed");
  assert.equal(tokens.ok, true, tokens.error);
});

// The Hand deals by the same measure, from the board view's own feet and
// sight (reaction-sight.ts): a creature with no token was open to every card.
const { buildPlayerMapView } = await import("../src/lib/battlemap/view.ts");
function dealt(who, name) {
  const { feet, unseen } = buildPlayerMapView(world.campaignId, world.sheet(who.id).userId);
  return reactionCards(world.sheet(who.id), { ...FRESH_TURN, myTurn: false }, view()?.lastHits ?? [], world.sheets(), "you", feet, view()?.lastSaves ?? [], undefined, unseen && new Set(unseen)).filter((card) => card.name === name).length;
}

await test("the Hand deals a death's card inside the feature's reach and none beyond it", async () => {
  await deathAt([[spores, 9, 5], [whisperer, 6, 5], [phantom, 5, 5]]);
  assert.equal(dealt(spores, "Fungal Infestation"), 0, "15 feet off, and the engine refuses it");
  assert.equal(dealt(whisperer, "Mantle of Whispers"), 1, "30 feet off");
  assert.equal(dealt(phantom, "Tokens of the Departed"), 0, "35 feet off");
  await deathAt([[spores, 10, 5], [phantom, 6, 5]]);
  assert.equal(dealt(spores, "Fungal Infestation"), 1, "10 feet off");
  assert.equal(dealt(phantom, "Tokens of the Departed"), 1, "30 feet off");
});

await test("a Large creature's death is measured to the nearest square it filled", async () => {
  // It fills (12, 5) to (13, 6), and the druid stands 10 feet from its near side.
  await deathAt([[spores, 15, 6]], { size: "Large", killer: [11, 5] });
  assert.equal(dealt(spores, "Fungal Infestation"), 1);
  const fungal = await react(spores, "Fungal Infestation");
  assert.equal(fungal.ok, true, `10 feet from its space: ${fungal.error}`);
});

// A wall down one column of the board, or the open ground again.
let ground = null;
function walled(column) {
  const map = kit.map();
  ground ??= map.terrain;
  maps.setBattleMapTerrain(map.id, column === null ? ground : [...ground].map((glyph, at) => (at % map.width === column ? "#" : glyph)).join(""));
}

await test("Tokens of the Departed wants a creature the rogue can see die: a blinded phantom, or one behind a wall, is refused and dealt nothing", async () => {
  await deathAt([[phantom, 9, 5]]);
  world.patch(phantom.id, { conditions: ["blinded"] });
  assert.equal(dealt(phantom, "Tokens of the Departed"), 0);
  const blind = await react(phantom, "Tokens of the Departed");
  assert.equal(blind.refused, "rules");
  assert.match(blind.error, /is blinded\), and Tokens of the Departed answers a creature they can see\. Nothing was spent\./);
  assert.equal(reacted(phantom), false);
  world.patch(phantom.id, { conditions: [] });
  walled(10);
  const behind = await react(phantom, "Tokens of the Departed");
  assert.equal(behind.refused, "rules", behind.error);
  assert.match(behind.error, /no line of sight/);
  assert.equal(dealt(phantom, "Tokens of the Departed"), 0);
  walled(null);
  assert.equal(dealt(phantom, "Tokens of the Departed"), 1);
});

await test("a death that kept no square is measured by nobody, as before: the GM judges it", async () => {
  await deathAt([[spores, 2, 5]], { token: false });
  const fungal = await react(spores, "Fungal Infestation");
  assert.equal(fungal.ok, true, `no square on record, so no distance to refuse by: ${fungal.error}`);
});

// Accursed Specter (Hexblade 6): "its spirit rises as a specter ... in an
// unoccupied space near the corpse". It rose beside the warlock.
async function slainAt(square) {
  const enemy = await stage();
  rested(hexblade);
  kit.place(hexblade.id, 2, 5);
  kit.place(enemy.id, square.x, square.y);
  kit.setEnemy(enemy.id, { currentHp: 1 });
  kit.giveTurn(hexblade.id);
  world.dice(19, 5);
  const killed = await world.invoke("pc_attack", { characterId: hexblade.id, targetEnemyId: enemy.id, weapon: "Longbow" });
  world.clearDice();
  assert.equal(killed.ok, true, killed.error);
  assert.equal(kit.enemy(enemy.id).status, "dead");
}
const specterAt = (out) => {
  const token = kit.token(out.result.summoned.characterId);
  return token ? [token.x, token.y] : null;
};
const apart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

await test("Accursed Specter rises on the square the humanoid died on, 50 feet from the warlock", async () => {
  await slainAt({ x: 12, y: 5 });
  const out = await world.invoke("use_resource", { characterId: hexblade.id, resource: "Accursed Specter" });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(specterAt(out), [12, 5]);
});

await test("Accursed Specter takes the nearest open square when the corpse's is taken", async () => {
  await slainAt({ x: 12, y: 5 });
  // The scout steps onto the square before the spirit rises.
  kit.place(scout.id, 12, 5);
  const out = await world.invoke("use_resource", { characterId: hexblade.id, resource: "Accursed Specter" });
  assert.equal(out.ok, true, out.error);
  const at = specterAt(out);
  assert.ok(at, "the specter stands on the board");
  assert.equal(apart(at, [12, 5]), 1, `beside the corpse's square, not on it and not by the warlock: ${at}`);
});

world.close();
finish();
