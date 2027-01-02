// The sounds the app plays by itself (src/lib/dm/table-sounds.ts), both ways:
// what happened is heard, once, and what did not happen, or was not for the
// table to know, is not. And the storyteller's own play_sting: a plain word
// finds its sound, and nothing is heard twice.
import assert from "node:assert/strict";
import { suite } from "./lib/enforce-harness.mjs";
import { hasPack, openWorld } from "./lib/enforce-world.mjs";
import { caster, field, FIGHTER, table } from "./lib/enforce-spell-kit.mjs";
import { layMap, onTurnOf } from "./lib/enforce-spells.mjs";
import { on, scene } from "./lib/moving-parts-world.mjs";

const { test, finish } = suite("test-enforce-table-sounds");
const { subscribe } = await import("../src/lib/events.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createDmTurn, getDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { handlePlaySting } = await import("../src/lib/dm/ambience-tools.ts");
const { insertLoreEntry } = await import("../src/lib/db/lore.ts");
const { firePart } = await import("../src/lib/dm/moving-parts-run.ts");
const { enterSetTrap, setTrapAt } = await import("../src/lib/dm/set-traps.ts");
const { liveZones } = await import("../src/lib/dm/zone-store.ts");
const { getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
const { publishFx, soundOffBoard } = await import("../src/lib/dm/fx.ts");
const { planAttackFx } = await import("../src/lib/battlemap/fx-plan.ts");
const { playMoment } = await import("../src/lib/dm/table-sounds.ts");

// Everything a seat is sent to play while `act` runs, on the board or off it.
// `fresh` forgets what the table heard before, as a quarter of an hour does.
async function heard(world, act, fresh = true) {
  if (fresh) globalThis.__odmSoundsHeard?.clear();
  const cues = [];
  const stop = subscribe(world.campaignId, (chunk) => {
    const type = /event: (\S+)/.exec(chunk)?.[1];
    const data = JSON.parse(/data: (.*)/.exec(chunk)?.[1] ?? "{}");
    if (type === "ambience_sting") cues.push(data.cue);
    if (type === "fx" && data.sting) cues.push(data.sting);
  });
  const out = await act();
  stop();
  return { cues, out };
}
async function hears(world, cues, act, fresh) {
  const got = await heard(world, act, fresh);
  assert.deepEqual(got.cues, cues, JSON.stringify(got.out)?.slice(0, 600));
  return got.out;
}
const landed = async (promise) => {
  const out = await promise;
  assert.equal(out.ok, true, JSON.stringify(out));
  return out;
};
const PURSE = { maxHp: 400, gold: 500, equipment: [{ name: "Potion of Healing", qty: 9 }, { name: "Torch", qty: 9 }, { name: "Scroll of Detect Magic", qty: 1, spell: "Detect Magic" }, { name: "Longsword", qty: 1 }, { name: "Shortbow", qty: 1 }, { name: "Arrows", qty: 40 }] };
const open = async (gameSettings = {}) => {
  const world = await openWorld({ gameSettings });
  return { world, hero: world.addHero({ ...FIGHTER, ...PURSE }) };
};
// A fight told without a map.
function boardless(world) {
  const db = getDatabase();
  const fight = world.encounter().id;
  db.prepare("DELETE FROM battle_tokens WHERE map_id IN (SELECT id FROM battle_maps WHERE encounter_id = ?)").run(fight);
  db.prepare("DELETE FROM battle_maps WHERE encounter_id = ?").run(fight);
  db.prepare("UPDATE encounter_enemies SET max_hp = 100, current_hp = 100 WHERE encounter_id = ?").run(fight);
}
// The storyteller's model, on a turn of its own, as the turn hands its call
// over (invoke-dispatch.ts).
const newTurn = (world) => getDmTurn(createDmTurn(world.campaignId, []).id);
function plays(world, cue, turn = newTurn(world)) {
  const out = handlePlaySting(world.campaign(), JSON.stringify({ cue }), turn);
  assert.equal(out.ok, true, JSON.stringify(out));
  return out;
}

await test("A potion is drunk and heals: both are heard. A torch used up is not.", async () => {
  const { world, hero } = await open();
  world.patch(hero.id, { currentHp: 5 });
  await hears(world, ["drink", "heal"], () => landed(world.invoke("use_item", { characterId: hero.id, item: "Potion of Healing" })));
  await hears(world, [], () => landed(world.invoke("use_item", { characterId: hero.id, item: "Torch" })));
  // Read by someone who can; to the fighter it is unintelligible.
  const scroll = [{ name: "Scroll of Detect Magic", qty: 1, spell: "Detect Magic" }];
  const priest = world.addHero({ ...caster("cleric", "wis", []), equipment: scroll });
  await hears(world, ["parchment_unroll"], () => landed(world.invoke("use_item", { characterId: priest.id, item: "Scroll of Detect Magic" })));
  await hears(world, [], async () => assert.equal((await world.invoke("use_item", { characterId: hero.id, item: "Scroll of Detect Magic" })).ok, false));
  await hears(world, [], async () => assert.equal((await world.invoke("use_item", { characterId: hero.id, item: "Elixir of Nothing" })).ok, false));
});

await test("Coins are heard when a purse changes, once for a whole reward, and not for a price they cannot pay.", async () => {
  const { world, hero } = await open();
  const mate = world.addHero({ ...FIGHTER, ...PURSE });
  await hears(world, ["coin"], async () => {
    await landed(world.invoke("modify_gold", { characterId: hero.id, delta: 5 }));
    await landed(world.invoke("modify_gold", { characterId: mate.id, delta: 5 }));
  });
  await hears(world, ["coin"], () => landed(world.invoke("purchase", { characterId: hero.id, item: "Rope", price: 1, qty: 1, action: "buy" })));
  await hears(world, [], async () => assert.equal((await world.invoke("purchase", { characterId: hero.id, item: "Crown", price: 9000, qty: 1, action: "buy" })).ok, false));
});

await test("A trap goes off and its harm follows, as a dart and not as a spell; a fall is a fall; one nobody was caught by is not heard.", async () => {
  const { world, hero } = await open();
  const darts = await heard(world, () => landed(world.invoke("apply_hazard", { type: "trap", trap: "Poison Darts", characterIds: [hero.id] })));
  assert.equal(darts.cues[0], "trap_trigger");
  assert.ok(!darts.cues.includes("magic_cast"), String(darts.cues));
  const blade = await heard(world, () => landed(world.invoke("apply_hazard", { type: "trap", severity: "setback", damageType: "slashing", characterIds: [hero.id] })));
  assert.deepEqual(blade.cues, ["trap_trigger", "hit_melee"], JSON.stringify(blade.out));
  const fall = await heard(world, () => landed(world.invoke("apply_hazard", { type: "falling", feet: 10, characterIds: [hero.id] })));
  assert.ok(!fall.cues.includes("trap_trigger") && fall.cues.length === 1, String(fall.cues));
  await hears(world, [], async () => assert.equal((await world.invoke("apply_hazard", { type: "trap", trap: "Poison Darts", characterIds: ["nobody"] })).ok, false));
});

await test("A spell is heard as it is cast, by what it is. Silence is silent, and a try that spends nothing is no spell.", async () => {
  if (!hasPack) return;
  const { world } = await open();
  const priest = world.addHero(caster("cleric", "wis", ["Bless", "Silence", "Shield of Faith", "Dispel Magic", "Cure Wounds"]));
  for (const [spell, level, cues] of [["Bless", 1, ["divine_presence"]], ["Shield of Faith", 1, ["spell_shield"]], ["Silence", 2, []], ["Dispel Magic", 3, ["spell_dispel"]]]) {
    await hears(world, cues, () => landed(world.invoke("use_spell_slot", { characterId: priest.id, level, spell })));
  }
  await hears(world, [], () => world.invoke("use_spell_slot", { characterId: priest.id, level: 1, spell: "Bless", dryRun: true }));
  await hears(world, [], async () => assert.equal((await world.invoke("use_spell_slot", { characterId: priest.id, level: 7, spell: "Bless" })).ok, false));
});

await test("A thing broken sounds of what it was made of; one only dented does not.", async () => {
  const { world } = await open();
  await hears(world, ["glass_break"], () => landed(world.invoke("damage_object", { name: "the window", material: "glass", size: "small", damage: "60", damageType: "bludgeoning" })));
  await hears(world, ["wood_break"], () => landed(world.invoke("damage_object", { name: "the crate", material: "wood", size: "small", damage: "60", damageType: "bludgeoning" })));
  await hears(world, [], () => landed(world.invoke("damage_object", { name: "the gate", material: "iron", size: "large", hp: 60, damage: "1", damageType: "bludgeoning" })));
});

await test("Irons are heard going on and their lock being picked; a pick that slips is not.", async () => {
  const thief = { ...FIGHTER, proficiencies: { ...FIGHTER.proficiencies, tools: ["Thieves' tools"] }, equipment: [{ name: "Thieves' tools", qty: 1 }] };
  const { world, sheets: [hero, mate] } = await table([thief, FIGHTER], 1);
  await layMap(world, field(), { [hero.id]: { x: 2, y: 2 }, [mate.id]: { x: 3, y: 2 } });
  const pick = (face) => onTurnOf(world, hero.id, () => {
    world.patch(mate.id, { conditions: ["restrained"], conditionMeta: { restrained: { source: "manacles" } } });
    world.clearDice();
    world.dice(face);
    return landed(world.invoke("take_action", { characterId: hero.id, action: "use_object", item: "Thieves' tools", targetCharacterId: mate.id }));
  });
  await hears(world, [], () => pick(2));
  await hears(world, ["lock_unlock"], () => pick(20));
});

await test("A paper laid before everyone is heard; one for some players is not, for the others would know of it.", async () => {
  const { world, hero } = await open();
  const page = (title, more) => insertLoreEntry({ campaignId: world.campaignId, title, body: "Come at midnight.", visibility: "party", category: "history", tags: [], style: "letter", ...more });
  const all = page("The letter", {});
  const one = page("The note", { audience: [hero.userId] });
  await hears(world, ["parchment_unroll"], () => landed(world.invoke("show_handout", { loreId: all.id })));
  await hears(world, [], () => landed(world.invoke("show_handout", { loreId: one.id })));
});

await test("A wall that slides is heard where the party can see it, and not from behind another.", async () => {
  const rows = ["############", "#....#.....#", "#....#.....#", "#....#.....#", "#....#.....#", "############"];
  const wall = (id, x) => on("wall", { id, tiles: [{ x, y: 2 }] });
  const { world } = await scene([wall("near", 4), wall("far", 9)], { rows });
  const near = await heard(world, () => firePart(world.campaign(), "near"));
  assert.equal(near.cues.length, 1, JSON.stringify(near));
  await hears(world, [], () => firePart(world.campaign(), "far"));
});

await test("A fight with no map is heard: a hit, a miss, a fall, and a blow rolled in secret is not.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([{ ...FIGHTER, ...PURSE }], 2);
  boardless(world);
  const swing = (face, more = {}) => onTurnOf(world, hero.id, () => {
    world.clearDice();
    world.dice(face, 1);
    return landed(world.invoke("pc_attack", { characterId: hero.id, targetEnemyId: foe.id, weapon: "Longsword", ...more }));
  });
  await hears(world, ["hit_melee"], () => swing(19));
  await hears(world, ["swing_miss"], () => swing(2));
  getDatabase().prepare("UPDATE encounter_enemies SET current_hp = 1 WHERE id = ?").run(foe.id);
  const end = await heard(world, () => swing(19));
  assert.equal(end.cues.length, 2, "the blow and the fall");
  assert.equal(end.cues[0], "hit_melee");
});

await test("With a map up, what the board was not shown is not heard off it.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([{ ...FIGHTER, ...PURSE }], 2);
  const plan = (nowhere) => planAttackFx({ from: nowhere, to: nowhere, hit: true, crit: false, ranged: false });
  await layMap(world, field(), { [hero.id]: { x: 2, y: 2 }, [foe.id]: { x: 3, y: 2 } });
  await hears(world, [], () => soundOffBoard(world.campaignId, plan));
  boardless(world);
  await hears(world, ["hit_melee"], () => soundOffBoard(world.campaignId, plan));
  await hears(world, [], () => soundOffBoard(world.campaignId, (nowhere) => planAttackFx({ from: nowhere, to: nowhere, hit: true, crit: false, ranged: false, visibility: "gm" })));
});

await test("A trap a hidden creature walked into is not heard; a hero's is.", async () => {
  const { world, sheets: [hero], enemies: [foe] } = await table([{ ...FIGHTER, ...PURSE }], 1);
  const spots = { [hero.id]: { x: 2, y: 2 }, [foe.id]: { x: 9, y: 2 } };
  const walks = async (kind, who) => {
    await layMap(world, field(), spots);
    if (kind === "enemy") getDatabase().prepare("UPDATE battle_tokens SET hidden = 1 WHERE ref_id = ?").run(who.id);
    const at = { x: 5, y: 2 };
    const laid = setTrapAt(world.campaign(), { name: "Poison Darts", at, by: { kind: "enemy", id: foe.id, name: "Dummy" }, hidden: true });
    assert.ok(!("error" in laid), JSON.stringify(laid));
    const laidOn = getBattleMapForEncounter(world.encounter().id);
    const zone = liveZones(laidOn, world.encounter()).at(-1);
    return enterSetTrap(world.campaign(), newTurn(world), world.encounter(), laidOn, zone, { kind, id: who.id }, spots[who.id], [at]);
  };
  const seen = await heard(world, () => walks("pc", hero));
  assert.equal(seen.cues[0], "trap_trigger", JSON.stringify(seen.out));
  const unseen = await heard(world, () => walks("enemy", foe));
  assert.ok(unseen.out.lines.length, "it sprang");
  assert.ok(!unseen.cues.includes("trap_trigger"), String(unseen.cues));
});

await test("A table with the library off, or whose GM sets the sound by hand, hears none of them.", async () => {
  for (const gameSettings of [{ ambienceEnabled: false }, { ambienceAuto: false }]) {
    const { world, hero } = await open(gameSettings);
    await hears(world, [], () => landed(world.invoke("modify_gold", { characterId: hero.id, delta: 5 })));
    const trap = await heard(world, () => landed(world.invoke("apply_hazard", { type: "trap", trap: "Falling Net", characterIds: [hero.id] })));
    assert.ok(!trap.cues.includes("trap_trigger"));
  }
});

await test("The storyteller's words find their sound, and words with none cost the turn nothing.", async () => {
  const { world } = await open();
  await hears(world, ["bell"], () => plays(world, "a bell tolling"));
  await hears(world, ["thunder"], () => plays(world, "thunder"));
  const none = await hears(world, [], () => plays(world, "a rubber duck squeaking"));
  assert.equal(none.played, "nothing");
  assert.equal(none.error, undefined);
});

await test("The storyteller does not play again what the app played, before its turn or in it; another sound it does.", async () => {
  const { world, hero } = await open();
  await hears(world, ["coin", "bell"], async () => {
    await landed(world.invoke("modify_gold", { characterId: hero.id, delta: 5 }));
    const turn = newTurn(world);
    assert.equal(plays(world, "coins clinking", turn).played, "nothing");
    plays(world, "bell tolling", turn);
  });
  // Coins paid an hour ago are no reason to keep these quiet.
  await hears(world, ["coin", "coin"], async () => {
    await landed(world.invoke("modify_gold", { characterId: hero.id, delta: 5 }));
    for (const entry of globalThis.__odmSoundsHeard.get(world.campaignId)) entry.at -= 120_000;
    plays(world, "coins clinking");
  });
  // The other way about: asked for first, then done.
  await hears(world, ["coin"], async () => {
    plays(world, "coins clinking");
    await landed(world.invoke("modify_gold", { characterId: hero.id, delta: 5 }));
  });
});

await test("In a fight the storyteller's blows are left to the blows; what else it hears is played.", async () => {
  const { world } = await table([{ ...FIGHTER, ...PURSE }], 1);
  await hears(world, [], () => plays(world, "hit_melee"));
  await hears(world, [], () => plays(world, "sword swing"));
  await hears(world, ["horn"], () => plays(world, "horn"));
});

await test("A person's button always plays, twice running too, and a wrong name is told so.", async () => {
  const { world, hero } = await open({ ambienceAuto: false });
  await hears(world, ["coin", "coin", "hit_melee"], async () => {
    await landed(world.invoke("play_sting", { cue: "coin" }));
    await landed(world.invoke("play_sting", { cue: "coin" }));
    await landed(world.invoke("play_sting", { cue: "hit_melee" }));
  });
  await hears(world, [], async () => assert.equal((await world.invoke("play_sting", { cue: "a bell tolling" })).ok, false));
  assert.ok(hero);
});

await test("What the board played is remembered: the storyteller's fireball is the one just seen.", async () => {
  const { world } = await open();
  await hears(world, ["spell_fire"], async () => {
    publishFx(world.campaignId, { id: "x", kind: "burst", sting: "spell_fire", at: Date.now() });
    playMoment(world.campaign(), "spell_fire");
    plays(world, "fiery explosion");
  });
});

await finish();
