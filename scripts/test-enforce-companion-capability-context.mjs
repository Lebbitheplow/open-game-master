import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

await import("../src/lib/i18n/de-catalog.ts");
const { getClock } = await import("../src/lib/db/clock.ts");
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const world = await openWorld({ gameSettings: { ttsEnabled: false, tableLanguage: "german" } });
const model = await fakeModel();
await model.pointAt(world);

const hero = world.addHero({ name: "Avery", level: 1 });
async function companion(name, klass, spells, unprepared = []) {
  const joined = await world.invoke("add_companion", { name, class: klass, race: "human", gender: "Unknown", level: 1, personality: "Practical", kind: "party" });
  assert.equal(joined.ok, true, joined.error);
  const c = world.sheet(joined.result.characterId);
  world.patch(c.id, {
    spellcasting: { ...c.spellcasting, known: [], prepared: spells, spellbook: [...spells, ...unprepared], slots: { 1: { max: 2, used: 0 } } },
  });
  return c.id;
}
const rowan = await companion("Rowan", "wizard", ["Detect Magic"], ["Identify"]);
const ash = await companion("Ash", "cleric", ["Purify Food and Drink", "Cure Wounds"]);
async function cue(line, calls = []) {
  model.script([...(calls.length ? [reply({ calls })] : []), reply({ text: "Die Frage wurde gehört." })]);
  await model.turn(world, line, hero.id, hero.userId);
  const messages = model.requests.flatMap((request) => request.messages);
  if (calls.length) {
    const refusals = messages.filter(({ role }) => role === "tool").map(({ content }) => String(content)).join("\n");
    assert.match(refusals, /asked about capability, not for a cast/);
    assert.match(refusals, /nothing was rolled/);
  }
  return messages.map(({ content }) => String(content)).join("\n").split(/\r?\n/).filter((text) => text.startsWith("[Companion capability]")).join("\n");
}

try {
  // Told time: the few minutes each scene takes by itself are not a cast
  // (src/lib/dm/calendar.ts toldInstant; arc run 2026-12-26 #27).
  const { toldInstant } = await import("../src/lib/dm/calendar.ts");
  const start = toldInstant(getClock(world.campaignId));
  const addressed = await cue("„Ash, stimmt das mit den zehn Minuten? Kannst du selbst Magie entdecken wirken?“");
  assert.match(addressed, /\[Companion capability\] Ash cannot cast Detect Magic themselves, either normally or as a ritual/);
  assert.match(addressed, /Answer no; do not say they can prepare or cast it here/);
  assert.match(addressed, /answer as Ash.*do not cast or roll/is);
  const wizard = await cue("„Rowan, stimmt das mit den zehn Minuten? Kannst du selbst Magie entdecken wirken?“", [
    call("use_spell_slot", { characterId: rowan, spell: "Detect Magic", ritual: true }),
    call("request_roll", { characterId: rowan, kind: "skill_check", skill: "arcana", dc: 10, reason: "try casting" }),
  ]);
  assert.match(wizard, /\[Companion capability\] Rowan.*Detect Magic.*standard or ritual/);
  const book = await cue("„Rowan, kennst du Identify?“");
  assert.match(book, /\[Companion capability\] Rowan.*Identify.*ritual only/);

  for (const skips of [
    "„Kannst du Magie entdecken wirken?“",
    "„Ash, kannst du Magie entdecken oder Identify wirken?“",
    "„Ash, kannst du Magie entdecken wirken? Rowan, kannst du Identify wirken?“",
    "„Ash, kannst du Magie entdecken jetzt wirken?“",
    "„Ash, kannst du bitte Magie entdecken wirken?“",
    "„Rowan, wirke Magie entdecken als Ritual.“",
  ]) {
    assert.doesNotMatch(await cue(skips), /\[Companion capability\]/, skips);
  }
  assert.equal(toldInstant(getClock(world.campaignId)), start);
  assert.deepEqual([rowan, ash].map((id) => world.sheet(id).spellcasting.slots[1].used), [0, 0]);
  assert.equal(listRecentRolls(world.campaignId).length, 0);
} finally {
  model.close();
  world.close();
}
console.log("Companion capability context: addressed questions, spell options and no resource changes verified.");
