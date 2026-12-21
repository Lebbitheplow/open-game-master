// A Cast creature's regional effects are facts of its home while it lives
// (src/lib/dm/regional-marks.ts): the GM's until the party stands in the
// region, out of the prompt while the party is elsewhere, and fading on the
// in-world clock after the creature dies (SRD 5.1's dragons: "over the course
// of 1d10 days"). No model call does any of it.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-regional-effects");
const world = await openWorld();
const { createHomebrewMonster } = await import("../src/lib/bestiary/homebrew-monsters.ts");
const { draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");
const { upsertNpc, getNpcById, setNpcState, setNpcPlace } = await import("../src/lib/db/npcs.ts");
const { insertKnownLocation, upsertCurrentLocation, setLocationParent, getLocationByName } = await import("../src/lib/db/locations.ts");
const { getFactById, listFactsVisibleTo } = await import("../src/lib/db/facts.ts");
const { getClock, setClock } = await import("../src/lib/db/clock.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { settleRegionalMarks } = await import("../src/lib/dm/regional-marks.ts");
const { listRegionalMarks } = await import("../src/lib/db/regional-marks.ts");
const { planRegionalMarks, standsIn } = await import("../src/lib/dm/regional-marks-logic.ts");
const { MINUTES_PER_DAY } = await import("../src/lib/dm/calendar.ts");

const DAY = MINUTES_PER_DAY;

await test("The plan: a living holder opens, a death fades, a revival stops the fading, the end of the fading or a move closes.", () => {
  const regional = { effects: ["Springs run hot."], fadeDays: "1d10" };
  const holder = { npcId: "n1", name: "Wyrm", place: "Ashvale", dead: false, regional };
  const mark = { id: "m1", npcId: "n1", place: "Ashvale", effects: ["Springs run hot."], factIds: ["f1"], fadesAt: null, seen: false };
  assert.deepEqual(planRegionalMarks([holder], [], 0).open, [holder]);
  assert.deepEqual(planRegionalMarks([{ ...holder, dead: true }], [], 0).open, [], "a creature dead before it marked anything marks nothing");
  const quiet = planRegionalMarks([holder], [mark], 0);
  assert.deepEqual([quiet.open, quiet.close, quiet.fade, quiet.revive], [[], [], [], []]);
  assert.deepEqual(planRegionalMarks([{ ...holder, dead: true }], [mark], 0).fade, [{ mark, fadeDays: "1d10" }]);
  const fading = { ...mark, fadesAt: 5 * DAY };
  assert.deepEqual(planRegionalMarks([{ ...holder, dead: true }], [fading], 4 * DAY).close, []);
  assert.deepEqual(planRegionalMarks([{ ...holder, dead: true }], [fading], 5 * DAY).close, [fading]);
  assert.deepEqual(planRegionalMarks([holder], [fading], 1).revive, [fading]);
  const moved = planRegionalMarks([{ ...holder, place: "Greyfen" }], [mark], 0);
  assert.deepEqual([moved.close, moved.open.map((entry) => entry.place)], [[mark], ["Greyfen"]]);
  assert.deepEqual(planRegionalMarks([], [mark], 0).close, [mark], "gone from the Cast, its facts go");
  // The region: the place, inside it, or the bigger place it is part of.
  const parents = { "Wyrm Cave": "Ashvale", "Ashvale Inn": "Ashvale" };
  const parentOf = (name) => parents[name] ?? null;
  assert.equal(standsIn("Wyrm Cave", ["Ashvale Inn", "Ashvale"], parentOf), true);
  assert.equal(standsIn("Wyrm Cave", ["Wyrm Cave", "Ashvale"], parentOf), true);
  assert.equal(standsIn("Wyrm Cave", ["Greyfen"], parentOf), false);
  assert.equal(standsIn("Wyrm Cave", [], parentOf), false);
});

// The table's dragon, its lair filed under the valley it marks.
const monster = createHomebrewMonster(world.owner.id, {
  ...draftFromCr("Ember Wyrm", 10),
  stats: { ...draftFromCr("Ember Wyrm", 10).stats, regional: { effects: ["Springs within a mile run hot.", "Ash falls like snow at dusk."], fadeDays: "1d10" } },
}, "");
upsertCurrentLocation({ campaignId: world.campaignId, name: "Millbrook" });
insertKnownLocation({ campaignId: world.campaignId, name: "Ashvale" });
insertKnownLocation({ campaignId: world.campaignId, name: "Wyrm Cave" });
setLocationParent(world.campaignId, getLocationByName(world.campaignId, "Wyrm Cave").id, "Ashvale");
const npc = upsertNpc({ campaignId: world.campaignId, name: "Cinderjaw", location: "Wyrm Cave" });
getDatabase().prepare(`UPDATE npcs SET stat_block = ? WHERE id = ?`).run(monster.slug, npc.id);

const facts = () => listRegionalMarks(world.campaignId).flatMap((mark) => mark.factIds.map((id) => getFactById(id)));

await test("While it lives its effects are the GM's facts of its home, and cost the prompt nothing while the party is elsewhere.", () => {
  const away = settleRegionalMarks(world.campaign());
  const made = facts();
  assert.deepEqual(made.map((fact) => [fact.category, fact.subject, fact.fact, fact.knownBy, fact.status]), [
    ["location", "wyrm cave", "Springs within a mile run hot.", "dm", "active"],
    ["location", "wyrm cave", "Ash falls like snow at dusk.", "dm", "active"],
  ]);
  assert.deepEqual([...away].sort(), made.map((fact) => fact.id).sort());
  assert.ok(made.every((fact) => fact.pinned), "pinned, so a chapter's extraction does not supersede them");
  // Settling again changes nothing.
  settleRegionalMarks(world.campaign());
  assert.equal(listRegionalMarks(world.campaignId).length, 1);
  assert.equal(facts().length, 2);
  assert.equal(listFactsVisibleTo(world.campaignId, [], false).filter((fact) => fact.subject === "wyrm cave").length, 0, "the players do not see them yet");
});

await test("The party standing in the region sees them: they become the party's facts and reach the prompt.", () => {
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Ashvale" });
  const away = settleRegionalMarks(world.campaign());
  assert.equal(away.size, 0);
  assert.deepEqual(facts().map((fact) => fact.knownBy), ["party", "party"]);
  assert.equal(listFactsVisibleTo(world.campaignId, [], false).filter((fact) => fact.subject === "wyrm cave").length, 2);
  // Leaving again keeps what they saw, and keeps it out of the prompt.
  upsertCurrentLocation({ campaignId: world.campaignId, name: "Millbrook" });
  assert.equal(settleRegionalMarks(world.campaign()).size, 2);
  assert.deepEqual(facts().map((fact) => fact.knownBy), ["party", "party"]);
});

await test("After it dies its effects fade over 1d10 days on the clock, then are retired.", () => {
  const start = getClock(world.campaignId).instant;
  setNpcState(npc.id, { ...getNpcById(npc.id).state, condition: "dead" });
  settleRegionalMarks(world.campaign());
  const [mark] = listRegionalMarks(world.campaignId);
  assert.ok(mark.fadesAt >= start + DAY && mark.fadesAt <= start + 10 * DAY, `fades in 1 to 10 days, not ${(mark.fadesAt - start) / DAY}`);
  assert.deepEqual(facts().map((fact) => fact.fact), ["Springs within a mile run hot. (fading now)", "Ash falls like snow at dusk. (fading now)"]);
  const ids = mark.factIds;
  setClock(world.campaignId, { ...getClock(world.campaignId), instant: mark.fadesAt - 1 });
  settleRegionalMarks(world.campaign());
  assert.equal(listRegionalMarks(world.campaignId).length, 1, "not yet");
  setClock(world.campaignId, { ...getClock(world.campaignId), instant: mark.fadesAt });
  settleRegionalMarks(world.campaign());
  assert.equal(listRegionalMarks(world.campaignId).length, 0);
  assert.deepEqual(ids.map((id) => getFactById(id).status), ["retired", "retired"]);
  // A dead creature marks nothing afresh.
  settleRegionalMarks(world.campaign());
  assert.equal(listRegionalMarks(world.campaignId).length, 0);
});

await test("A creature that moves takes its mark with it, and one that comes back marks its home again.", () => {
  setNpcState(npc.id, { ...getNpcById(npc.id).state, condition: "up" });
  settleRegionalMarks(world.campaign());
  const [first] = listRegionalMarks(world.campaignId);
  assert.equal(first.place, "Wyrm Cave");
  setNpcPlace(npc.id, { location: "Greyfen" });
  settleRegionalMarks(world.campaign());
  const [second] = listRegionalMarks(world.campaignId);
  assert.equal(second.place, "Greyfen");
  assert.deepEqual(first.factIds.map((id) => getFactById(id).status), ["retired", "retired"]);
});

await test("A creature with no regional effects, or no home, marks nothing.", () => {
  const plain = createHomebrewMonster(world.owner.id, draftFromCr("Plain Ogre", 2), "");
  const ogre = upsertNpc({ campaignId: world.campaignId, name: "Grub", location: "Millbrook" });
  getDatabase().prepare(`UPDATE npcs SET stat_block = ? WHERE id = ?`).run(plain.slug, ogre.id);
  const homeless = upsertNpc({ campaignId: world.campaignId, name: "Drifter Wyrm" });
  getDatabase().prepare(`UPDATE npcs SET stat_block = ? WHERE id = ?`).run(monster.slug, homeless.id);
  settleRegionalMarks(world.campaign());
  assert.deepEqual(listRegionalMarks(world.campaignId).map((mark) => mark.npcId), [npc.id]);
});

finish();
