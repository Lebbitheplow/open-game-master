// Exploration as the engine holds it: the march, what the party notices on
// the way, the light they carry, and the weather they walk through.
//
// SRD 5.1, Travel Pace: past 8 hours a character makes a Constitution save
// at the end of each extra hour, DC 10 + 1 for each hour past 8, and gains a
// level of exhaustion on each failure. A fast pace is -5 to passive
// Perception. Vision and Light: dim light gives disadvantage on Perception
// that relies on sight (-5 passive); darkvision sees darkness as dim light.
// Conditions: an unconscious creature is unaware of its surroundings.
// Adventuring Gear: a torch burns for 1 hour, a lantern 6 hours on a flask
// of oil. The weather rules the SRD's Gamemastering section carries: in
// extreme heat a Constitution save each hour, DC 5 rising by 1 an hour, at
// disadvantage in medium or heavy armor; in extreme cold DC 10 each hour.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-exploration");
const world = await openWorld();
const { getDatabase } = await import("../src/lib/db/core.ts");

const profs = (extra = {}) => ({
  saves: [], skills: [], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: [], ...extra,
});
const savesOf = (id) =>
  getDatabase()
    .prepare(`SELECT dc FROM rolls WHERE character_id = ? AND roll_kind = 'saving_throw' ORDER BY created_at, rowid`)
    .all(id)
    .map((row) => row.dc);

// A clear, mild sky, so the weather adds nothing a case did not ask for.
await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });

// A 12-hour march, set out at six in the morning: a march that crossed a
// dawn would roll a new sky, and a cold one adds its own saves to the count.
// A leg of four hours or more rolls a new sky too (src/lib/dm/sky.ts), and a
// frigid or hot one adds an exposure save for every hour on the road. Its
// rolls come from Math.random: 0.5 keeps the clear sky with no drift.
const twelveHours = async (walker, faces) => {
  const { getClock: clockNow, setClockInstant: setInstant } = await import("../src/lib/db/clock.ts");
  setInstant(world.campaignId, (Math.floor(clockNow(world.campaignId).instant / 1440) + 1) * 1440 + 6 * 60);
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  const start = clockNow(world.campaignId).instant;
  world.dice(...faces);
  const random = Math.random;
  Math.random = () => 0.5;
  let out;
  try {
    out = await world.invoke("travel", { hours: 12, pace: "normal", characterIds: [walker.id] });
  } finally {
    Math.random = random;
  }
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  return { out, minutes: clockNow(world.campaignId).instant - start };
};

await test("A 12-hour march is four forced-march hours: four Constitution saves at DC 11, 12, 13 and 14, and a failure at the last is a level of exhaustion.", async () => {
  const walker = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  const { out, minutes } = await twelveHours(walker, [20, 20, 20, 1]);
  assert.deepEqual(savesOf(walker.id), [11, 12, 13, 14]);
  assert.equal(world.sheet(walker.id).exhaustion, 1);
  assert.equal(minutes, 12 * 60);
  assert.equal(out.result.halted, undefined, "the road was done: nothing was left to halt");
});

// Rolled all at once, one "we push on" was seven saves in a row and a hero
// dead of exhaustion with no chance to stop (play-test 2026-12-19). A table
// rolls the ninth hour, and the players stop when it goes badly.
await test("A forced march halts at the first hour a save is failed: the hours marched pass, one level of exhaustion is gained, and the hours left wait on the players.", async () => {
  const walker = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  const { out, minutes } = await twelveHours(walker, [20, 1, 1, 1]);
  assert.deepEqual(savesOf(walker.id), [11, 12], "the eleventh and twelfth hours were never marched");
  assert.equal(world.sheet(walker.id).exhaustion, 1);
  assert.equal(minutes, 10 * 60, "the clock moves the ten hours marched");
  assert.equal(out.result.halted, true, JSON.stringify(out.result));
  assert.equal(out.result.hours, 10);
  assert.equal(out.result.hoursAsked, 12);
  assert.equal(out.result.forcedMarchHours, 2);
  // 24 miles for the day's 8 hours and 3 for each hour past it.
  assert.equal(out.result.miles, 30);
  assert.match(out.result.note, /^Forced march halted: at hour 10 of the day's march \(DC 12\)/);
  assert.match(out.result.note, /after 10 of the 12 hours asked for: 2 hours of the road are left/);
  // Pushing on from there counts the day's hours on: the eleventh, at DC 13.
  world.dice(20, 20);
  const on = await world.invoke("travel", { hours: 2, pace: "normal", characterIds: [walker.id] });
  world.clearDice();
  assert.equal(on.ok, true, on.error);
  assert.deepEqual(savesOf(walker.id), [11, 12, 13, 14]);
  assert.equal(world.sheet(walker.id).exhaustion, 1);
});

// One at 0 hit points is carried: the road's hours roll their death saves,
// and no hour of it is theirs to march.
await test("A traveller carried at 0 hit points rolls no forced-march save.", async () => {
  const walker = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  const carried = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  world.patch(carried.id, { currentHp: 0, deathSaves: { successes: 3, failures: 0, stable: true, dead: false } });
  const { getClock: clockNow, setClockInstant: setInstant } = await import("../src/lib/db/clock.ts");
  setInstant(world.campaignId, (Math.floor(clockNow(world.campaignId).instant / 1440) + 1) * 1440 + 6 * 60);
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
  world.dice(20);
  const out = await world.invoke("travel", { hours: 9, pace: "normal", characterIds: [walker.id, carried.id] });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(savesOf(walker.id), [11]);
  assert.deepEqual(savesOf(carried.id), [], "the one carried rolled a forced-march save");
});

// A march that named no one at the table found out only on its forced
// hours, after the clock, the world, the sky and the water had moved, and
// the retry it asked for moved them all again. Within 8 hours it walked on
// with nobody.
await test("A march naming nobody at the table is refused before anything moves: the clock, the water and the pace stay as they were.", async () => {
  const { getClock: clockNow } = await import("../src/lib/db/clock.ts");
  const before = clockNow(world.campaignId);
  for (const hours of [2, 12]) {
    const out = await world.invoke("travel", { hours, pace: "fast", water: "none", characterIds: ["nobody-at-this-table"] });
    assert.equal(out.ok, false, `${hours} hours: ${JSON.stringify(out.result ?? {})}`);
    assert.match(out.error, /names nobody at this table.*Nothing moved/, `${hours} hours`);
    assert.deepEqual(clockNow(world.campaignId), before, `${hours} hours moved the clock`);
  }
});

// ---- riding aboard (SRD 5.1, Mounts and Vehicles) ----

const clear = () => world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
// The next day at this hour and minute, under a clear sky.
const nextDayAt = async (hour, minute = 0) => {
  const { getClock: clockNow, setClockInstant: setInstant } = await import("../src/lib/db/clock.ts");
  setInstant(world.campaignId, (Math.floor(clockNow(world.campaignId).instant / 1440) + 1) * 1440 + hour * 60 + minute);
  await clear();
};
// A leg of four hours or more, or a dawn, rolls a new sky from Math.random:
// 0.5 keeps the clear one with no drift.
const steadySky = async (run) => {
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    return await run();
  } finally {
    Math.random = random;
  }
};

// The report against 0.35.0: a long rest ending at 21:01, eight hours on
// foot through the night, a quarter hour at an inn, then a wagon, whose first
// hour rolled "CON save vs forced march, hour 9, DC 11": riders aboard were
// counted as marching it.
await test("Riders aboard a wagon are not marching: a wagon boarded after eight hours on foot rolls no forced-march save, keeps its pace's miles, and says why.", async () => {
  const { getClock: clockNow } = await import("../src/lib/db/clock.ts");
  const { forcedMarchSpan } = await import("../src/lib/srd/travel.ts");
  const rider = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  await nextDayAt(13, 1);
  const { walked, wagon, onFoot } = await steadySky(async () => {
    const rest = await world.invoke("take_rest", { kind: "long", characterIds: [rider.id] });
    assert.equal(rest.ok, true, rest.error);
    const walked = await world.invoke("travel", { hours: 8, pace: "normal", characterIds: [rider.id] });
    await world.invoke("pass_time", { amount: 15, unit: "minutes" });
    // The same three hours on foot are the ninth to the eleventh.
    const day = clockNow(world.campaignId);
    const onFoot = forcedMarchSpan(day.marched.filter((leg) => leg.ids.includes(rider.id)), day.instant + 180, 3, day.longRests?.[rider.id]);
    const wagon = await world.invoke("travel", { hours: 3, pace: "normal", aboard: "wagon", characterIds: [rider.id] });
    return { walked, wagon, onFoot };
  });
  assert.equal(walked.result.forcedMarch, false, JSON.stringify(walked.result));
  assert.deepEqual(onFoot, { from: 1, to: 3 }, "walked, the leg would be no forced march");
  assert.equal(wagon.ok, true, wagon.error);
  assert.equal(wagon.result.forcedMarch, false, JSON.stringify(wagon.result));
  assert.equal(wagon.result.aboard, "wagon");
  assert.equal(wagon.result.miles, 9, "a wagon chooses a pace as normal");
  assert.match(wagon.result.note, /not marching/);
  assert.deepEqual(savesOf(rider.id), []);
  assert.equal(world.sheet(rider.id).exhaustion ?? 0, 0);
});

await test("Hours ridden aboard add nothing to the day's march and are no halt in it: six hours walked, nine ridden and four walked are two forced-march hours, DC 11 and 12.", async () => {
  const { getClock: clockNow } = await import("../src/lib/db/clock.ts");
  const walker = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  await nextDayAt(6);
  const last = await steadySky(async () => {
    await world.invoke("travel", { hours: 6, pace: "normal", characterIds: [walker.id] });
    await world.invoke("travel", { hours: 9, pace: "normal", aboard: "carriage", characterIds: [walker.id] });
    // The ninth hour holds and the tenth, the leg's last, does not.
    world.dice(20, 1);
    try {
      return await world.invoke("travel", { hours: 4, pace: "normal", characterIds: [walker.id] });
    } finally {
      world.clearDice();
    }
  });
  assert.equal(last.ok, true, last.error);
  assert.equal(last.result.forcedMarch, true, JSON.stringify(last.result));
  assert.deepEqual(savesOf(walker.id), [11, 12]);
  assert.equal(world.sheet(walker.id).exhaustion, 1);
  // The clock keeps the ride as a carried leg (src/lib/dm/march-state.ts).
  assert.deepEqual(clockNow(world.campaignId).marched.filter((leg) => leg.ids.includes(walker.id)).map((leg) => leg.carried === true), [false, true, false]);
});

await test("A ship makes her own speed whatever the pace or the ground, with no fast-pace penalty and no forced march: ten hours aboard a sailing ship are 20 miles and no save.", async () => {
  const { getClock: clockNow } = await import("../src/lib/db/clock.ts");
  const sailor = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  await nextDayAt(6);
  const out = await steadySky(() => world.invoke("travel", { hours: 10, pace: "fast", terrain: "difficult", aboard: "sailing ship", characterIds: [sailor.id] }));
  assert.equal(out.ok, true, out.error);
  assert.equal(out.result.miles, 20, JSON.stringify(out.result));
  assert.equal(out.result.passivePerceptionMod, 0, "a vessel takes no fast-pace penalty");
  assert.equal(out.result.forcedMarch, false);
  assert.deepEqual(savesOf(sailor.id), []);
  // No slow-pace stealth either: the pace the clock keeps is a normal one's.
  assert.equal(clockNow(world.campaignId).travelPace, "normal");
  const leg = await steadySky(() => world.invoke("travel", { miles: 9, aboard: "galley", characterIds: [sailor.id] }));
  assert.equal(leg.result.hours, 3, "9 miles at a galley's 4 mph take 3 hours");
});

await test("A journey of days aboard a crewed ship sails on through the night, the rest taken aboard; a rowboat puts in at dusk as walkers camp.", async () => {
  const { getClock: clockNow } = await import("../src/lib/db/clock.ts");
  const sailor = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  await nextDayAt(6);
  const start = clockNow(world.campaignId).instant;
  const voyage = await steadySky(() => world.invoke("travel", { days: 2, aboard: "sailing ship", characterIds: [sailor.id] }));
  assert.equal(voyage.ok, true, voyage.error);
  assert.deepEqual(voyage.result.legs.map((leg) => leg.hours), [16, 16], JSON.stringify(voyage.result));
  assert.equal(voyage.result.legs[0].miles, 32);
  assert.equal(voyage.result.nights[0].sailedOn, 16, JSON.stringify(voyage.result.nights));
  assert.equal(clockNow(world.campaignId).instant - start, 40 * 60, "16 hours, the night's 8, and 16 more");
  assert.deepEqual(savesOf(sailor.id), []);
  const rower = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  await nextDayAt(6);
  const from = clockNow(world.campaignId).instant;
  const crossing = await steadySky(() => world.invoke("travel", { days: 2, aboard: "rowboat", characterIds: [rower.id] }));
  assert.equal(crossing.ok, true, crossing.error);
  assert.deepEqual(crossing.result.legs.map((leg) => leg.miles), [12, 12], JSON.stringify(crossing.result));
  assert.equal(clockNow(world.campaignId).instant - from, 32 * 60, "8 hours, the camp's 16, and 8 more");
});

// Passive Perception exactly 15: WIS 16 (+3) and proficiency (+2).
const lookout = world.addHero({ user: world.owner, class: "ranger", level: 1, race: "human", abilities: { wis: 16 }, proficiencies: profs({ skills: ["perception"] }) });
// The clock set to an hour of the next day, so a case reads the light it
// means to.
const { getClock, setClockInstant } = await import("../src/lib/db/clock.ts");
const at = async (hour) => {
  const day = Math.floor(getClock(world.campaignId).instant / 1440) + 1;
  setClockInstant(world.campaignId, day * 1440 + hour * 60);
  // A new day would roll a new sky; the case wants a clear one.
  await world.invoke("set_weather", { sky: "clear", temperature: "mild", wind: "calm" });
};
let lastNotice = "";
const notice = async (dc = 15) => {
  const out = await world.invoke("check_notice", { dc, characterIds: [lookout.id] });
  assert.equal(out.ok, true, out.error);
  lastNotice = JSON.stringify(out.result.applied ?? []);
  return out.result.noticedBy.includes(world.sheet(lookout.id).name);
};

await test("A fast travel pace is -5 to passive Perception until the party stops: a passive 15 misses a DC 15 thing at a fast pace and catches it at a normal one.", async () => {
  await at(9);
  await world.invoke("travel", { hours: 1, pace: "normal", characterIds: [lookout.id] });
  assert.equal(await notice(), true);
  await world.invoke("travel", { hours: 1, pace: "fast", characterIds: [lookout.id] });
  assert.equal(await notice(), false);
  await world.invoke("pass_time", { amount: 10, unit: "minutes" });
  assert.equal(await notice(), true);
});

await test("Off the board, night is darkness: a character without darkvision or a light sees nothing, a torch gives back full sight, and darkvision sees the dark as dim light (-5).", async () => {
  await at(23);
  assert.equal(await notice(5), false, `in the dark: ${lastNotice}`);
  // Lit: a torch still in the pack lights nothing (W07).
  world.patch(lookout.id, { equipment: [{ name: "Torch", qty: 1 }] });
  await world.invoke("use_item", { characterId: lookout.id, item: "Torch" });
  assert.equal(await notice(), true, `with a torch: ${lastNotice}`);
  world.patch(lookout.id, { equipment: [], features: [{ name: "Darkvision", source: "race" }] });
  assert.equal(await notice(10), true, `with darkvision: ${lastNotice}`);
  assert.equal(await notice(15), false, `with darkvision: ${lastNotice}`);
  world.patch(lookout.id, { features: [] });
  await at(12);
  assert.equal(await notice(), true, `at noon: ${lastNotice}`);
});

await test("An unconscious character notices nothing, however high their passive Perception.", async () => {
  const sleeper = world.addHero({ user: world.owner, class: "ranger", level: 5, abilities: { wis: 20 }, proficiencies: profs({ skills: ["perception"] }) });
  world.patch(sleeper.id, { currentHp: 0, conditions: ["unconscious"], deathSaves: { successes: 0, failures: 0, stable: true, dead: false } });
  const out = await world.invoke("check_notice", { dc: 10, characterIds: [sleeper.id] });
  assert.deepEqual(out.result.noticedBy, []);
  assert.deepEqual(out.result.missedBy, [world.sheet(sleeper.id).name]);
  assert.ok((out.result.applied ?? []).includes(`${world.sheet(sleeper.id).name}: unconscious: unaware of their surroundings`), `the result does not say why: ${JSON.stringify(out.result)}`);
});

// A hero killed by six levels of exhaustion (a frigid march, issue #570's
// flaky ADV-06) missed a DC 5 thing with no applied line, and the note said
// their passive Perception was under DC 5.
await test("A dead character notices nothing, and the result says so instead of blaming a passive score that was never compared.", async () => {
  const fallen = world.addHero({ user: world.owner, class: "ranger", level: 5, abilities: { wis: 20 }, proficiencies: profs({ skills: ["perception"] }) });
  world.patch(fallen.id, { currentHp: 0, exhaustion: 6, deathSaves: { successes: 0, failures: 0, stable: false, dead: true } });
  const name = world.sheet(fallen.id).name;
  const out = await world.invoke("check_notice", { dc: 5, characterIds: [fallen.id] });
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(out.result.missedBy, [name]);
  assert.ok((out.result.applied ?? []).includes(`${name}: dead: notices nothing`), `the result does not say why: ${JSON.stringify(out.result)}`);
  assert.doesNotMatch(out.result.note, /under DC/, `the note blames the passive score: ${out.result.note}`);
  // Beside someone who was scored, the note names both reasons.
  const mixed = await world.invoke("check_notice", { dc: 30, characterIds: [fallen.id, lookout.id] });
  assert.match(mixed.result.note, /applied says why some cannot notice it, and every other passive perception is under DC 30/, mixed.result.note);
});

await test("Three hours of extreme heat are three Constitution saves at DC 5, 6 and 7, at disadvantage in medium armor, each failure a level of exhaustion.", async () => {
  const trekker = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Scale Mail", qty: 1 }] });
  world.diceLog();
  world.dice(1, 1, 1, 1, 1, 1);
  const out = await world.invoke("apply_hazard", { type: "extreme_heat", hours: 3, characterIds: [trekker.id] });
  world.clearDice();
  assert.equal(out.ok, true, out.error);
  assert.deepEqual(savesOf(trekker.id), [5, 6, 7]);
  assert.equal(world.diceLog().filter((die) => die.sides === 20).length, 6, "each save rolled at disadvantage");
  assert.equal(world.sheet(trekker.id).exhaustion, 3);
});

await test("Two hours of extreme cold are two Constitution saves at DC 10; cold weather gear shrugs them off.", async () => {
  const trekker = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  world.dice(1, 1);
  await world.invoke("apply_hazard", { type: "extreme_cold", hours: 2, characterIds: [trekker.id] });
  world.clearDice();
  assert.deepEqual(savesOf(trekker.id), [10, 10]);
  const bundled = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Cold Weather Gear", qty: 1 }] });
  await world.invoke("apply_hazard", { type: "extreme_cold", hours: 2, characterIds: [bundled.id] });
  assert.deepEqual(savesOf(bundled.id), []);
  assert.equal(world.sheet(bundled.id).exhaustion ?? 0, 0);
});

// ---- light that burns down ----

const bearer = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Torch", qty: 1 }, { name: "Rope", qty: 1 }] });

await test("A lit torch burns for an hour and is then used up: the pack loses the torch, and the next board gives no light.", async () => {
  // At night, so the board lights the torch as it is laid.
  await nextDayAt(23);
  const fight = await world.beginFight([{ monster: "goblin", count: 1 }]);
  const { getTokenByRef, getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
  const token = () => getTokenByRef(getBattleMapForEncounter(fight.id).id, bearer.id);
  assert.ok(token().lightRadius > 0, "the torch was never lit");
  const moved = await world.invoke("pass_time", { amount: 61, unit: "minutes" });
  assert.equal(moved.ok, true, moved.error);
  assert.equal(token().lightRadius, 0);
  assert.deepEqual(world.sheet(bearer.id).equipment.map((item) => item.name), ["Rope"]);
  await world.invoke("end_encounter", { outcome: "truce" });
  const { carriedLight } = await import("../src/lib/dm/light-timers.ts");
  assert.equal(carriedLight(world.sheet(bearer.id)).radius, 0);
});

// Play-test 2026-12-18: a fight at noon on an open road lit the party's
// torches as the board was laid, an hour of each burned for nothing. Under a
// bright sky a torch not yet lit stays in the pack; one already lit is
// carried as it burns.
await test("At noon under a clear sky, an outdoor board lights no torch: the token sheds nothing and the torch is still unlit in the pack.", async () => {
  const carrier = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Torch", qty: 1 }] });
  await nextDayAt(12);
  const fight = await world.beginFight([{ monster: "goblin", count: 1 }]);
  const { getTokenByRef, getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
  const map = getBattleMapForEncounter(fight.id);
  assert.equal(map.outdoors, true, "the board is not under the sky");
  assert.equal(getTokenByRef(map.id, carrier.id).lightRadius, 0, "the torch was lit at noon");
  const { unlitLightNote } = await import("../src/lib/dm/light-timers.ts");
  assert.match(unlitLightNote(world.sheet(carrier.id)) ?? "", /Torch not lit/);
  await world.invoke("end_encounter", { outcome: "truce" });
});

// A cloudy noon is bright light too ("Even gloomy days provide bright
// light", SRD 5.1): read as dim, it lit the torch and burned its hour.
await test("At noon under an overcast sky, an outdoor board lights no torch either.", async () => {
  const carrier = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Torch", qty: 1 }] });
  await nextDayAt(12);
  await world.invoke("set_weather", { sky: "overcast", temperature: "mild", wind: "calm" });
  const fight = await world.beginFight([{ monster: "goblin", count: 1 }]);
  const { getTokenByRef, getBattleMapForEncounter } = await import("../src/lib/db/battle-maps.ts");
  const map = getBattleMapForEncounter(fight.id);
  assert.equal(map.outdoors, true, "the board is not under the sky");
  assert.equal(getTokenByRef(map.id, carrier.id).lightRadius, 0, "the torch was lit under a cloudy noon");
  await world.invoke("end_encounter", { outcome: "truce" });
  await clear();
});

await test("a lantern burns on its flask of oil: with none carried it gives no light", async () => {
  const { carriedLight } = await import("../src/lib/dm/light-timers.ts");
  assert.equal(carriedLight({ equipment: [{ name: "Hooded Lantern", qty: 1 }] }).radius, 0);
  assert.ok(carriedLight({ equipment: [{ name: "Hooded Lantern", qty: 1 }, { name: "Flask of Oil", qty: 2 }] }).radius > 0);
});

// Play-test 2026-12-19 (campaign 2): a rogue carrying a hooded lantern and
// two flasks of oil could not light it: use_item refused the lantern as gear
// that is "kept, not consumed" before it reached the light, though the
// lantern's own note says use_item lights it. A turn later use_item on a
// candle spent the candle and lit nothing, because the lighting picked the
// pack's first light (the oiled lantern), not the candle named. Two
// darkness failures on Investigation followed.
await test("use_item lights the light it names: a lantern with oil, or a candle beside a lantern; a lantern with no oil says so", async () => {
  const { carriedLight } = await import("../src/lib/dm/light-timers.ts");
  const rogue = world.addHero({ user: world.owner, class: "rogue", level: 3, maxHp: 24 });
  const pack = () => world.sheet(rogue.id).equipment;
  const row = (name) => pack().find((item) => item.name === name);
  world.patch(rogue.id, { equipment: [{ name: "Lantern, Hooded", qty: 1 }, { name: "Flask of Oil", qty: 2 }, { name: "Candle", qty: 5 }] });
  const lantern = await world.invoke("use_item", { characterId: rogue.id, item: "Lantern, Hooded" });
  assert.equal(lantern.ok, true, lantern.error);
  assert.equal(lantern.result.lit, true);
  assert.ok(row("Lantern, Hooded").litAt !== undefined, "the lantern is not lit");
  assert.equal(row("Flask of Oil").qty, 2, "the oil burns down on the clock, not at once");
  assert.ok(carriedLight(world.sheet(rogue.id)).radius > 0);
  // Put out again, then the candle beside it: the candle is what is lit.
  assert.equal((await world.invoke("use_item", { characterId: rogue.id, item: "Lantern, Hooded" })).result.lit, false);
  const candle = await world.invoke("use_item", { characterId: rogue.id, item: "Candle" });
  assert.equal(candle.ok, true, candle.error);
  assert.equal(candle.result.used, "Candle");
  assert.equal(candle.result.lit, true);
  assert.equal(row("Candle").qty, 5, "the candle burns down on the clock, not at once");
  assert.ok(row("Candle").litAt !== undefined, "the candle is not lit");
  assert.equal(row("Lantern, Hooded").litAt, undefined, "the lantern was lit instead");
  // A lantern with no oil cannot be lit, and the refusal says why.
  world.patch(rogue.id, { equipment: [{ name: "Lantern, Hooded", qty: 1 }] });
  const dry = await world.invoke("use_item", { characterId: rogue.id, item: "Lantern, Hooded" });
  assert.equal(dry.ok, false);
  assert.match(dry.error, /oil/i);
  assert.deepEqual(pack().map((item) => item.name), ["Lantern, Hooded"]);
});

// The same two failures with a light already burning: a pack burns one light
// at a time, so a second one named was passed over. With the lantern lit, a
// candle or a torch was used up and nothing was lit; with a torch lit, the
// lantern was refused as gear that is kept, to be narrated.
await test("use_item on a second light while one burns spends nothing and says which one is lit", async () => {
  const bearer = world.addHero({ user: world.owner, class: "rogue", level: 3, maxHp: 24 });
  const row = (name) => world.sheet(bearer.id).equipment.find((item) => item.name === name);
  world.patch(bearer.id, { equipment: [{ name: "Lantern, Hooded", qty: 1 }, { name: "Flask of Oil", qty: 2 }, { name: "Candle", qty: 5 }, { name: "Torch", qty: 3 }] });
  assert.equal((await world.invoke("use_item", { characterId: bearer.id, item: "Lantern, Hooded" })).result.lit, true);
  for (const second of ["Candle", "Torch"]) {
    const qty = row(second).qty;
    const out = await world.invoke("use_item", { characterId: bearer.id, item: second });
    assert.equal(out.ok, false, `${second} was used beside the lit lantern`);
    assert.equal(out.refused, "rules");
    assert.match(out.error, /lit Lantern, Hooded/);
    assert.equal(row(second).qty, qty, `a ${second} was used up`);
    assert.equal(row(second).litAt, undefined);
  }
  assert.ok(row("Lantern, Hooded").litAt !== undefined, "the lantern went out");
  // The other way round: the lantern named while a torch burns.
  assert.equal((await world.invoke("use_item", { characterId: bearer.id, item: "Lantern, Hooded" })).result.lit, false);
  assert.equal((await world.invoke("use_item", { characterId: bearer.id, item: "Torch" })).result.lit, true);
  const lantern = await world.invoke("use_item", { characterId: bearer.id, item: "Lantern, Hooded" });
  assert.equal(lantern.ok, false);
  assert.equal(lantern.refused, "rules", lantern.error);
  assert.match(lantern.error, /lit Torch/);
  // Put out, the lantern lights.
  assert.equal((await world.invoke("use_item", { characterId: bearer.id, item: "Torch" })).result.lit, false);
  assert.equal((await world.invoke("use_item", { characterId: bearer.id, item: "Lantern, Hooded" })).result.lit, true);
});

// A flask of oil names its lantern to light it (the one way to light one
// before the lantern itself could be named). With the lantern already
// burning, the same call put it out: oil poured out for a trap left the
// party in the dark and spent no oil.
await test("use_item on a flask of oil lights an unlit lantern, and beside a lit one the flask is used and the lantern burns on", async () => {
  const bearer = world.addHero({ user: world.owner, class: "rogue", level: 3, maxHp: 24 });
  const row = (name) => world.sheet(bearer.id).equipment.find((item) => item.name === name);
  world.patch(bearer.id, { equipment: [{ name: "Lantern, Hooded", qty: 1 }, { name: "Flask of Oil", qty: 2 }] });
  const lit = await world.invoke("use_item", { characterId: bearer.id, item: "Flask of Oil" });
  assert.equal(lit.result?.lit, true, lit.error);
  assert.equal(row("Flask of Oil").qty, 2);
  const poured = await world.invoke("use_item", { characterId: bearer.id, item: "Flask of Oil" });
  assert.equal(poured.ok, true, poured.error);
  assert.ok(row("Lantern, Hooded").litAt !== undefined, "the lantern was put out");
  assert.equal(row("Flask of Oil").qty, 1, "the flask was not used");
});

// In a fight the same lantern sent to take_action use_object spent the
// action and lit nothing: a lantern is gear that is kept, so Use an Object
// took it as a lever or a rope is taken. It is sent to use_item, as a torch is.
await test("take_action use_object on an unlit lantern is sent to use_item, with the action unspent and the lantern still to light", async () => {
  const bearer = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40, equipment: [{ name: "Lantern, Hooded", qty: 1 }, { name: "Flask of Oil", qty: 1 }] });
  const lantern = () => world.sheet(bearer.id).equipment.find((item) => item.name === "Lantern, Hooded");
  // At noon, so the board lights nothing as it is laid.
  await nextDayAt(12);
  await world.beginFight([{ monster: "goblin", count: 1 }], { heroFaces: { [bearer.id]: 20 } });
  assert.equal(lantern().litAt, undefined);
  const object = await world.invoke("take_action", { characterId: bearer.id, action: "use_object", item: "Lantern, Hooded" });
  assert.equal(object.ok, false, "Use an Object took the lantern");
  assert.equal(object.retry, true);
  assert.match(object.error, /use_item/);
  const lit = await world.invoke("use_item", { characterId: bearer.id, item: "Lantern, Hooded" });
  assert.equal(lit.ok, true, lit.error);
  assert.equal(lit.result.lit, true);
  assert.ok(lantern().litAt !== undefined);
  await world.invoke("end_encounter", { outcome: "truce" });
});

// Fork PR 1019 (2026-11-17): a storm set at noon held through every short
// step to the next day, since the sky was rolled again only at dawn.
await test("A storm blows over in hours: rough weather is rolled again at each two-hour mark, fair weather waits for dawn.", async () => {
  const { skyIsDue } = await import("../src/lib/dm/sky.ts");
  const storm = { sky: "storm", temperature: "cold", wind: "gale", precipitation: 3 };
  const rain = { sky: "rain", temperature: "mild", wind: "calm", precipitation: 1 };
  const clear = { sky: "clear", temperature: "mild", wind: "calm", precipitation: 0 };
  const at = (instant, weather) => ({ calendar: "harptos", instant, weather });
  assert.equal(skyIsDue(at(600, storm), at(610, storm), 10), false, "ten minutes inside the mark");
  assert.equal(skyIsDue(at(710, storm), at(720, storm), 10), true, "the two-hour mark crossed");
  assert.equal(skyIsDue(at(710, rain), at(730, rain), 20), true, "rain too");
  assert.equal(skyIsDue(at(710, clear), at(720, clear), 10), false, "a clear sky waits for dawn");
  assert.equal(skyIsDue(at(1430, clear), at(1450, clear), 20), true, "a dawn still rolls every sky");
});

// Fork PR 1019 (2026-11-17): a compass dropped on a raft's deck stayed at the
// sandbank when the raft beached somewhere else.
await test("What lies on a boat's deck goes where the boat goes: after a leg ridden aboard, or when move_party says aboard, and not otherwise.", async () => {
  const { insertDroppedItem, listDroppedItems } = await import("../src/lib/db/dropped-items.ts");
  const placeOf = (id) => listDroppedItems(world.campaignId).find((item) => item.id === id)?.place;
  const drop = (place, name, x = null) =>
    insertDroppedItem({ campaignId: world.campaignId, mapId: null, x, y: x, place, item: { name, qty: 1 }, droppedBy: "test" }).id;
  const rower = world.addHero({ user: world.owner, class: "fighter", level: 3, maxHp: 40 });
  await nextDayAt(8);
  assert.equal((await world.invoke("move_party", { name: "The Rowboat", visionClear: true })).ok, true);
  const compass = drop("The Rowboat", "Brass Compass");
  const stuck = drop("The Rowboat", "Grappling Hook", 2);
  // The leg ridden aboard (travel's aboard), then the landing: the deck comes.
  const leg = await steadySky(() => world.invoke("travel", { hours: 1, aboard: "rowboat", characterIds: [rower.id] }));
  assert.equal(leg.ok, true, leg.error);
  const landed = await world.invoke("move_party", { name: "The Sandbank", visionClear: true });
  assert.equal(landed.ok, true, landed.error);
  assert.equal(placeOf(compass), "The Sandbank");
  assert.match(landed.result.note, /1 thing\(s\) lying aboard came along/);
  assert.equal(placeOf(stuck), "The Rowboat", "a thing on a board square stays where it fell");
  // Time passed ashore: walking on leaves what lies here.
  await world.invoke("pass_time", { amount: 30, unit: "minutes" });
  assert.equal((await world.invoke("move_party", { name: "The Dunes", visionClear: true })).ok, true);
  assert.equal(placeOf(compass), "The Sandbank", "walked away from, it stays");
  // The model says the party went aboard (a raft drifting, no travel call).
  const oar = drop("The Dunes", "Spare Oar");
  const drifted = await world.invoke("move_party", { name: "Driftwood Isle", visionClear: true, aboard: true });
  assert.equal(drifted.ok, true, drifted.error);
  assert.equal(placeOf(oar), "Driftwood Isle");
});

world.close();
finish();
