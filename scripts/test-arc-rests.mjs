// Rests that give what they should, and say what they gave (arc run
// 2026-12-26, item #28 with F52, F99, F106, F151, F203).
//
// - Three of the run's long rests came too soon after the last and gave
//   nothing at all: 24 hours in bed with no feature back and hit dice refused
//   as "not resting now". The answer never said when a long rest would count.
// - "Wait until 11 at night" had no call: pass_time took an amount only.
// - take_rest used Arcane Recovery itself, and the storyteller's own
//   use_resource for it was then refused as spent.
// - A hero's hit dice, named by their player in the turn, took a second call.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";
import { cleric, packAnswers, wizard } from "./lib/enforce-spells.mjs";

const { clockTimeFrom, clockTimeOf, minutesUntil } = await import("../src/lib/dm/scene-time-logic.ts");
const { getClock, inShortRestWindow } = await import("../src/lib/db/clock.ts");
const { breakDown, GENERIC_CALENDAR } = await import("../src/lib/dm/calendar.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { subscribe } = await import("../src/lib/events.ts");

const { test, finish } = suite("test-arc-rests");
await packAnswers();

await test("a clock time is read as people say it", () => {
  assert.equal(clockTimeOf("23:00"), 23 * 60);
  assert.equal(clockTimeOf("11pm"), 23 * 60);
  assert.equal(clockTimeOf("11 PM"), 23 * 60);
  assert.equal(clockTimeOf("11:30 p.m."), 23 * 60 + 30);
  assert.equal(clockTimeOf("6am"), 6 * 60);
  assert.equal(clockTimeOf("12am"), 0);
  assert.equal(clockTimeOf("12pm"), 12 * 60);
  assert.equal(clockTimeOf("23h"), 23 * 60);
  assert.equal(clockTimeOf("23.30"), 23 * 60 + 30);
  assert.equal(clockTimeOf("midnight"), 0);
  assert.equal(clockTimeOf("noon"), 12 * 60);
  for (const junk of ["25:00", "13pm", "soon", "", "11:75", "dusk"]) {
    assert.equal(clockTimeOf(junk), null, junk);
  }
  // 16:30 to 23:00 the same day; 23:00 to 06:00 the next; a whole day to the same minute.
  assert.equal(minutesUntil(16 * 60 + 30, 23 * 60), 390);
  assert.equal(minutesUntil(1440 + 23 * 60, 6 * 60), 420);
  assert.equal(minutesUntil(9 * 60, 9 * 60), 1440);
  assert.equal(clockTimeFrom(GENERIC_CALENDAR, 16 * 60 + 30, 19 * 60 + 10), "19:10");
  assert.equal(clockTimeFrom(GENERIC_CALENDAR, 16 * 60 + 30, 1440 + 3 * 60 + 10), "03:10 tomorrow");
  assert.equal(clockTimeFrom(GENERIC_CALENDAR, 16 * 60 + 30, 1440 + 3 * 60 + 10, true), "03:10");
});

const world = await openWorld();
const model = await fakeModel();
await model.pointAt(world);
const player = world.addUser("grusha");
const grusha = world.addHero({ user: player, name: "Grusha", class: "barbarian", level: 3, maxHp: 32 });
const ilvane = world.addHero(wizard(3, { name: "Ilvane" }));
const tobin = world.addHero(cleric(3, { name: "Tobin" }));
// Grusha's player is at the table: their events stream is open.
// And every title card the table is shown.
const cards = [];
const leave = subscribe(world.campaignId, (chunk) => {
  const title = /title_card/.test(chunk) ? /"title":"([^"]+)"/.exec(chunk)?.[1] : null;
  if (title) {
    cards.push(title);
  }
}, player.id);
const now = () => getClock(world.campaignId).instant;
const hourOf = (instant) => {
  const date = breakDown(getClock(world.campaignId).calendar, instant);
  return `${String(date.hour).padStart(2, "0")}:${String(date.minute).padStart(2, "0")}`;
};
const systemLines = () => listRecentMessages(world.campaignId, 40).filter((entry) => entry.authorType === "system").map((entry) => entry.content);
const spendSlots = (id) => {
  const sheet = world.sheet(id);
  world.patch(id, { spellcasting: { ...sheet.spellcasting, slots: Object.fromEntries(Object.entries(sheet.spellcasting.slots).map(([level, slot]) => [level, { max: slot.max, used: slot.max }])) } });
};
const useUp = (id, resource) => {
  const sheet = world.sheet(id);
  world.patch(id, { resources: { ...sheet.resources, [resource]: { ...sheet.resources[resource], used: sheet.resources[resource].max } } });
};

await test("pass_time waits until a clock time, the sum done by the server", async () => {
  const until = await world.invoke("pass_time", { until: "23:00", reason: "waiting for night" });
  assert.equal(until.ok, true, until.error);
  assert.equal(hourOf(now()), "23:00");
  const evening = await world.invoke("pass_time", { until: "6am" });
  assert.equal(evening.ok, true, evening.error);
  assert.equal(hourOf(now()), "06:00");
  const before = now();
  const junk = await world.invoke("pass_time", { until: "when the moon is up" });
  assert.equal(junk.ok, false);
  assert.match(junk.error, /clock time such as "23:00"/);
  const nothing = await world.invoke("pass_time", {});
  assert.equal(nothing.ok, false);
  assert.equal(now(), before, "a refused call moved the clock");
  const amount = await world.invoke("pass_time", { amount: 30, unit: "minutes" });
  assert.equal(amount.ok, true, amount.error);
  assert.equal(now(), before + 30);
});

let longRestFrom = "";
await test("a long rest too soon after the last counts as a short rest, and says from when a long one will count", async () => {
  cards.length = 0;
  const first = await world.invoke("take_rest", { kind: "long" });
  assert.equal(first.ok, true, first.error);
  assert.equal(first.result.rested.length, 3);
  assert.equal(cards.length, 1, `a long rest shows its card: ${JSON.stringify(cards)}`);
  // A morning's work: slots and features spent, a wound taken.
  await world.invoke("pass_time", { amount: 2, unit: "hours" });
  spendSlots(ilvane.id);
  useUp(tobin.id, "channel_divinity");
  world.patch(grusha.id, { currentHp: 10 });
  const started = now();
  const again = await world.invoke("take_rest", { kind: "long", reason: "Eight hours of sleep behind the barred door" });
  assert.equal(again.ok, true, again.error);
  const out = again.result;
  assert.deepEqual(out.rested, [], "nobody gains a long rest two hours after the last");
  assert.equal(now(), started + 480, "the hours pass all the same");
  assert.match(out.shortRestInstead ?? "", /Grusha, Ilvane, Tobin: too soon for another long rest \(one in 24 hours\), so these 8 hours count as a short rest/);
  assert.match(out.unaffected ?? "", /Grusha \(finished a long rest less than 24 hours ago\)/, "the long rest's own refusal is still said");
  // What a short rest gives came back, named by feature.
  assert.ok((out.slotsRecovered ?? []).some((line) => /Ilvane \(Arcane Recovery\)/.test(line)), JSON.stringify(out.slotsRecovered));
  const slotsLeft = Object.values(world.sheet(ilvane.id).spellcasting.slots).reduce((sum, slot) => sum + slot.max - slot.used, 0);
  assert.ok(slotsLeft > 0, "Arcane Recovery returned no slot");
  assert.ok((out.resourcesRefilled ?? []).some((line) => /^Tobin: .*Channel Divinity/.test(line)), JSON.stringify(out.resourcesRefilled));
  assert.equal(world.sheet(tobin.id).resources.channel_divinity.used, 0);
  // And the hit dice are theirs to spend: the window is open.
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), true, "hit dice refused as not resting now");
  // From when a long rest counts: a day after the last one ended, less its
  // eight hours. The first ended at `started - 120`.
  const countsFrom = started - 120 + 1440 - 480;
  assert.match(out.longRestFrom ?? "", new RegExp(`A long rest begun at ${hourOf(countsFrom)} or later will count for them`));
  assert.match(out.longRestFrom ?? "", new RegExp(`pass_time \\{"until":"${hourOf(countsFrom)}"\\}, then take_rest long`));
  longRestFrom = hourOf(countsFrom);
  // No "Dawn" card over a rest that was no new day for anyone.
  assert.equal(cards.length, 1, `a rest too soon showed a card: ${JSON.stringify(cards)}`);
  const told = systemLines().find((line) => /Too soon for another long rest/.test(line)) ?? "";
  assert.match(told, /Too soon for another long rest for Grusha, Ilvane, Tobin \(one in 24 hours\): the hours count as a short rest for them\. A long rest begun at \d\d:\d\d or later will count\./);
  assert.doesNotMatch(told, /No benefit from it for/);
});

await test("waiting until the hour named, the long rest counts", async () => {
  const waited = await world.invoke("pass_time", { until: longRestFrom });
  assert.equal(waited.ok, true, waited.error);
  const rested = await world.invoke("take_rest", { kind: "long" });
  assert.equal(rested.ok, true, rested.error);
  assert.equal(rested.result.rested.length, 3, JSON.stringify(rested.result).slice(0, 300));
  assert.equal(rested.result.shortRestInstead, undefined);
  assert.equal(world.sheet(grusha.id).currentHp, 32);
});

await test("the card a long rest ends on names the hour it ended in", async () => {
  // Eight in the morning of a day far enough on (set by the GM's own hand,
  // which rests nobody), then eight hours of sleep.
  const { setClockInstant } = await import("../src/lib/db/clock.ts");
  const dayOn = (days, hour) => setClockInstant(world.campaignId, (Math.floor(now() / 1440) + days) * 1440 + hour * 60);
  dayOn(3, 8);
  cards.length = 0;
  const rested = await world.invoke("take_rest", { kind: "long" });
  assert.equal(rested.ok, true, rested.error);
  assert.equal(hourOf(now()), "16:00");
  assert.deepEqual(cards, ["Afternoon"], "a rest that ended at four in the afternoon is told as dawn");
  dayOn(3, 22);
  cards.length = 0;
  await world.invoke("take_rest", { kind: "long" });
  assert.equal(hourOf(now()), "06:00");
  assert.deepEqual(cards, ["Dawn"]);
});

await test("the dead and the fallen are still told apart from those it was only too soon for", async () => {
  await world.invoke("pass_time", { amount: 1, unit: "hours" });
  world.patch(tobin.id, { currentHp: 0, deathSaves: { successes: 0, failures: 3, stable: false, dead: true } });
  const again = await world.invoke("take_rest", { kind: "long" });
  assert.equal(again.ok, true, again.error);
  assert.match(again.result.unaffected ?? "", /Tobin \(dead\)/);
  assert.doesNotMatch(again.result.shortRestInstead ?? "", /Tobin/);
  assert.match(again.result.shortRestInstead ?? "", /Grusha, Ilvane/);
  world.patch(tobin.id, { currentHp: 20, deathSaves: null });
});

// The run's turn e016a9: take_rest used Arcane Recovery, and the same
// reply's own use_resource for it came back "0/1 left ... not available".
await test("the storyteller's use_resource for a feature the rest just used is answered as done", async () => {
  await world.invoke("pass_time", { amount: 1, unit: "days" });
  spendSlots(ilvane.id);
  model.script([
    reply({ calls: [call("take_rest", { kind: "short", reason: "An hour on the dry flagstones" })] }),
    reply({ calls: [call("use_resource", { characterId: ilvane.id, resource: "Arcane Recovery" })] }),
    reply({ text: "An hour on the dry flagstones; Ilvane's book gives back a little of what the night took." }),
  ]);
  await model.turn(world, "We rest an hour. Ilvane studies her spellbook to recover a slot.", ilvane.id, ilvane.userId);
  const results = model.results(model.requests.at(-1));
  const rest = results.find((entry) => entry.result.kind === "short")?.result;
  assert.ok(rest, "the rest ran");
  assert.ok((rest.slotsRecovered ?? []).some((line) => /Ilvane \(Arcane Recovery\)/.test(line)));
  assert.match(rest.slotsRecoveredNote ?? "", /do not call use_resource/);
  const spent = results.find((entry) => entry.result.resource === "Arcane Recovery" || /Arcane Recovery/.test(entry.result.error ?? ""))?.result;
  assert.ok(spent, "use_resource was answered");
  assert.equal(spent.error, undefined, `refused: ${spent.error}`);
  assert.match(spent.alreadyDone ?? "", /The rest just taken used Ilvane's Arcane Recovery itself/);
  assert.equal(world.sheet(ilvane.id).resources.arcane_recovery.used, 1, "the use is spent once, not twice");
});

// The run's turns e016a9 and d0455d: "Grusha spends a hit die", the first
// take_rest's spend put aside, a second call needed.
await test("hit dice a player named this turn are spent by the same take_rest", async () => {
  await world.invoke("pass_time", { amount: 3, unit: "hours" });
  world.patch(grusha.id, { currentHp: 12, hitDice: { die: "d12", total: 3, spent: 0 } });
  model.script([
    reply({ calls: [call("take_rest", { kind: "short", spend: [{ characterId: grusha.id, dice: 1 }], reason: "An hour on the dry ledge" })] }),
    reply({ text: "An hour on the ledge. Grusha binds the arm and breathes." }),
  ]);
  await model.turn(world, "We take a short rest. Grusha spends one hit die.", grusha.id, grusha.userId);
  const rest = model.results(model.requests.at(-1)).find((entry) => entry.result.kind === "short")?.result;
  assert.ok(rest, "the rest ran");
  assert.equal(rest.notSpent, undefined, `put aside: ${rest.notSpent}`);
  assert.ok(Array.isArray(rest.results) && rest.results.some((row) => row.name === "Grusha" && row.diceSpent === 1), JSON.stringify(rest.results));
  assert.equal(world.sheet(grusha.id).hitDice.spent, 1);
  assert.ok(world.sheet(grusha.id).currentHp > 12);
  assert.equal(inShortRestWindow(world.campaignId, grusha.id), true, "she may still spend another on her sheet");
});

await test("a spend for a hero whose player said no number still waits for them", async () => {
  await world.invoke("pass_time", { amount: 3, unit: "hours" });
  world.patch(grusha.id, { currentHp: 12, hitDice: { die: "d12", total: 3, spent: 0 } });
  model.script([
    reply({ calls: [call("take_rest", { kind: "short", spend: [{ characterId: grusha.id, dice: 2 }], reason: "A breather" })] }),
    reply({ text: "They sit a while. How many hit dice does Grusha spend?" }),
  ]);
  await model.turn(world, "Ilvane suggests a short rest.", ilvane.id, ilvane.userId);
  const rest = model.results(model.requests.at(-1)).find((entry) => entry.result.kind === "short")?.result;
  assert.ok(rest, "the rest ran");
  assert.match(rest.notSpent ?? "", /Grusha: the player chooses their own hit dice and has not said a number this turn/);
  assert.equal(world.sheet(grusha.id).hitDice.spent, 0, "the storyteller chose a player's hit dice for them");
});

leave();
await model.close?.();
world.close();
finish();
