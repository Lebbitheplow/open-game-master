// How a side is led, as its author says (issue 1500, step 4;
// src/lib/dm/lead-ways-logic.ts): the three answers as they are stored, the
// nearest source winning answer by answer, and what each answer changes in
// the rules that read it: who leads now (morale-logic.ts leaderNow), whether
// the leader's fall tests the side (moraleTest), whether the party can tell
// who leads (leader-logic.ts leaderFacts), and who may rally and lift the
// side's wits (rally-logic.ts, intent.ts). Pure: no database, no dice.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const ways = await import("../src/lib/dm/lead-ways-logic.ts");
const morale = await import("../src/lib/dm/morale-logic.ts");
const leader = await import("../src/lib/dm/leader-logic.ts");
const rally = await import("../src/lib/dm/rally-logic.ts");
const intent = await import("../src/lib/dm/intent.ts");
const { normalizeTemplateExtras, EMPTY_TEMPLATE_EXTRAS } = await import("../src/lib/dm/encounter-template-logic.ts");
const { remapExtras } = await import("../src/lib/workshop/fit-fight-logic.ts");
const { checkMonsterDraft, draftFromCr } = await import("../src/lib/bestiary/monster-draft.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const { leadWays, saysLeadWays, nearestLeadWays } = ways;

test("an answer is one of its own short list, and anything else is as usual", () => {
  assert.deepEqual(ways.LEAD_SHOWS, ["plain", "found"]);
  assert.deepEqual(ways.LEAD_STANDS, ["front", "behind"]);
  assert.deepEqual(ways.LEAD_FALLS, ["break", "next", "hold"]);
  assert.deepEqual(leadWays({ shows: "plain", stands: "front", falls: "next" }), { shows: "plain", stands: "front", falls: "next" });
  assert.deepEqual(leadWays({ shows: "front", stands: "plain", falls: "usual" }), {}, "an answer of another question is not this one's");
  assert.deepEqual(leadWays({ falls: "hold", rally: "bonus action", shows: 1 }), { falls: "hold" }, "what this list does not know is dropped");
  for (const junk of [null, undefined, "", "plain", 3, [], ["plain"], { shows: null }, { shows: "" }, { stands: ["front"] }]) {
    assert.deepEqual(leadWays(junk), {}, JSON.stringify(junk));
  }
});

test("a block that says none of the three says nothing", () => {
  assert.equal(saysLeadWays({}), false);
  assert.equal(saysLeadWays(null), false);
  assert.equal(saysLeadWays(undefined), false);
  assert.equal(saysLeadWays({ stands: "behind" }), true);
});

test("the nearest source wins, answer by answer", () => {
  const fight = { stands: "front" };
  const creature = { shows: "plain", stands: "behind", falls: "hold" };
  const faction = { falls: "next", shows: "found" };
  assert.deepEqual(nearestLeadWays([fight, creature, faction]), { shows: "plain", stands: "front", falls: "hold" });
  assert.deepEqual(nearestLeadWays([{}, null, faction]), { shows: "found", falls: "next" }, "a source that says nothing is passed over");
  assert.deepEqual(nearestLeadWays([null, undefined, {}]), {});
  assert.deepEqual(nearestLeadWays([]), {});
});

// A goblin unless told otherwise.
const one = (id, patch = {}) => ({ id, name: id, cr: 0.25, currentHp: 7, maxHp: 7, standing: true, broken: false, seen: true, kind: "humanoid", size: "Small", rallied: false, hears: true, ...patch });
const down = (creature) => ({ ...creature, standing: false, currentHp: 0 });
const band = () => [one("boss", { cr: 2 }), one("sergeant", { cr: 1 }), one("a"), one("b")];
const fell = (id) => [{ id, hpBefore: 7, stoodBefore: true }];
const after = (side, ...ids) => side.map((creature) => (ids.includes(creature.id) ? down(creature) : creature));

test("who leads now: as fielded, unless the next one takes over", () => {
  const side = band();
  for (const falls of [undefined, "break", "hold", "next"]) {
    assert.equal(morale.leaderNow(side, falls), "boss", `${falls}: the leader stands`);
  }
  const without = after(side, "boss");
  assert.equal(morale.leaderNow(without), "boss", "left unsaid, the side keeps the one it was fielded with, fallen or not");
  assert.equal(morale.leaderNow(without, "break"), "boss");
  assert.equal(morale.leaderNow(without, "hold"), "boss");
  assert.equal(morale.leaderNow(without, "next"), "sergeant", "the strongest still standing");
  assert.equal(morale.leaderNow(after(side, "boss", "sergeant"), "next"), "a", "then the first of equals, as the side was fielded");
  assert.equal(morale.leaderNow(after(side, "boss", "sergeant", "a", "b"), "next"), null, "nobody stands to lead");
  assert.equal(morale.leaderNow([one("a"), one("b"), one("c")], "next"), null, "a side that had no leader gains none");
  const named = [one("ogre", { cr: 2 }), one("shaman", { cr: 0.5, leads: true }), one("a")];
  assert.equal(morale.leaderNow(named, "next"), "shaman", "the one its prepared fight names leads first");
  assert.equal(morale.leaderNow(after(named, "shaman"), "next"), "ogre");
});

test("left unsaid and for 'they break', the leader's fall is the harder save, as before", () => {
  for (const falls of [undefined, "break"]) {
    const test = morale.moraleTest(after(band(), "boss"), fell("boss"), falls);
    assert.equal(test?.cause, "leader", String(falls));
    assert.equal(test.dc, morale.MORALE_DC_LEADER_FELL);
    assert.deepEqual(test.rollers, ["sergeant", "a", "b"]);
  }
});

test("for 'they fight on' and 'the next one takes over', the leader's fall tests nobody", () => {
  for (const falls of ["hold", "next"]) {
    assert.equal(morale.moraleTest(after(band(), "boss"), fell("boss"), falls), null, falls);
  }
});

test("its fall still counts toward half the side, at the plain number", () => {
  for (const falls of ["hold", "next"]) {
    // One of four was down already: the leader's fall makes it half.
    const side = after(band(), "b", "boss");
    const test = morale.moraleTest(side, fell("boss"), falls);
    assert.equal(test?.cause, "half", falls);
    assert.equal(test.dc, morale.MORALE_DC);
    assert.deepEqual(test.rollers, ["sergeant", "a"]);
  }
  // Left unsaid, the same blow is the leader's fall, as before.
  assert.equal(morale.moraleTest(after(band(), "b", "boss"), fell("boss"))?.cause, "leader");
});

test("the one who took over falls like any other: no harder save follows it", () => {
  const side = after(band(), "boss", "sergeant");
  // Two of four down is half, and the sergeant's fall is what made it so.
  assert.equal(morale.moraleTest(side, fell("sergeant"), "next")?.cause, "half");
  const five = [...band(), one("c"), one("d")];
  assert.equal(morale.moraleTest(after(five, "boss", "sergeant"), fell("sergeant"), "next"), null, "two of six, and no leader's save");
  // Left unsaid, the sergeant was never the leader either.
  assert.equal(morale.moraleTest(after(five, "boss", "sergeant"), fell("sergeant")), null);
});

test("the last one standing, badly hurt, is tested whatever the side's rule", () => {
  for (const falls of [undefined, "break", "hold", "next"]) {
    const side = [down(one("boss", { cr: 2 })), one("a", { currentHp: 1 })];
    const test = morale.moraleTest(side, [{ id: "a", hpBefore: 7, stoodBefore: true }], falls);
    assert.equal(test?.cause, "lone", String(falls));
  }
});

const { READ_NOTHING } = leader;

test("whether the leader is plain to see: the author's word in place of its kind's", () => {
  const alike = band();
  assert.equal(leader.leaderFacts(alike, READ_NOTHING).shows, false, "one goblin among goblins does not show");
  assert.equal(leader.leaderFacts(alike, READ_NOTHING, { shows: "plain" }).shows, true);
  assert.equal(leader.leaderFacts(alike, READ_NOTHING, { shows: "plain" }).known, true, "so it is marked from the start");
  assert.equal(leader.leaderFacts(alike, READ_NOTHING, { shows: "plain" }).open, false, "and there is nothing to study");
  const tall = [one("boss", { cr: 2, size: "Large" }), one("a"), one("b")];
  assert.equal(leader.leaderFacts(tall, READ_NOTHING).shows, true, "a bigger one shows");
  const hidden = leader.leaderFacts(tall, READ_NOTHING, { shows: "found" });
  assert.deepEqual([hidden.shows, hidden.known, hidden.open], [false, false, true], "unless its author says the party has to find it");
  assert.equal(leader.leaderFacts(tall, "boss", { shows: "found" }).known, true, "which a study still does");
  assert.equal(leader.leaderFacts(tall.map((creature) => ({ ...creature, seen: creature.id !== "boss" })), READ_NOTHING, { shows: "plain" }).known, false, "a plain leader kept off the party's board is not marked");
});

test("the next one to take over is the leader the party sees, or has to find again", () => {
  const side = after(band(), "boss");
  assert.equal(leader.leaderFacts(side, "boss").leaderId, null, "left unsaid, nobody leads once the leader is down");
  const next = leader.leaderFacts(side, "boss", { falls: "next" });
  assert.equal(next.leaderId, "sergeant");
  assert.deepEqual([next.known, next.open], [false, true], "what the party read of the old leader says nothing of the new one");
  assert.equal(leader.leaderFacts(side, "sergeant", { falls: "next" }).known, true);
  assert.equal(leader.leaderFacts(side, READ_NOTHING, { falls: "next", shows: "plain" }).known, true, "a side whose leader is plain to see marks the new one too");
  assert.equal(leader.studyBar(side, "boss", { falls: "next" }), null, "so a study has something to read");
  assert.deepEqual(leader.studyOutcome(side, "boss", leader.LEADER_DC, { falls: "next" }), { found: "leader", id: "sergeant", name: "sergeant" });
  assert.deepEqual(leader.studyOutcome(side, "boss", leader.LEADER_DC), { found: "nobody" }, "left unsaid, it reads a side nobody leads");
});

test("the one who took over may rally, and a side that fights on has nobody to", () => {
  const side = after(band(), "boss").map((creature) => (creature.id === "a" ? { ...creature, broken: true } : creature));
  assert.equal(rally.rallyLeader(side), null);
  assert.equal(rally.rallyLeader(side, "hold"), null);
  assert.equal(rally.rallyLeader(side, "next"), "sergeant");
  assert.deepEqual(rally.rallyPlan(side, "sergeant", true), { ok: false, why: "not_leader", leader: null });
  assert.deepEqual(rally.rallyPlan(side, "sergeant", true, "next"), { ok: true, rollers: ["a"], unheard: [] });
  assert.deepEqual(rally.rallyPlan(side, "b", true, "next"), { ok: false, why: "not_leader", leader: "sergeant" });
  const brokenNext = side.map((creature) => (creature.id === "sergeant" ? { ...creature, broken: true } : creature));
  assert.equal(rally.rallyLeader(brokenNext, "next"), null, "one whose own nerve broke rallies nobody");
});

test("the one who took over lifts the side's wits in its turn", () => {
  const side = after(band(), "boss");
  assert.equal(intent.standingLeader(side), null);
  assert.equal(intent.standingLeader(side, "hold"), null);
  assert.equal(intent.standingLeader(side, "next"), "sergeant");
  assert.equal(intent.standingLeader(side.map((creature) => (creature.id === "sergeant" ? { ...creature, helpless: true } : creature)), "next"), null);
});

test("a prepared fight keeps what its author said, and says nothing when nothing was said", () => {
  assert.ok(!("leadWays" in EMPTY_TEMPLATE_EXTRAS));
  assert.ok(!("leadWays" in normalizeTemplateExtras({}, 4)), "an older plan says nothing");
  assert.deepEqual(normalizeTemplateExtras({ leadWays: { stands: "front", falls: "next" } }, 4).leadWays, { stands: "front", falls: "next" });
  assert.ok(!("leadWays" in normalizeTemplateExtras({ leadWays: { stands: "sideways" } }, 4)), "nothing it knows");
  assert.ok(!("leadWays" in normalizeTemplateExtras({ leadWays: { stands: "front" } }, 1)), "one creature leads nobody");
  assert.deepEqual(normalizeTemplateExtras({ leadWays: { shows: "plain" } }).leadWays, { shows: "plain" }, "read back with no roster to hand");
  for (const junk of [null, "front", 3, [], ["front"]]) {
    assert.ok(!("leadWays" in normalizeTemplateExtras({ leadWays: junk }, 4)), JSON.stringify(junk));
  }
});

test("a fight refitted to a party keeps it: it speaks of the side, not of a slot", () => {
  const extras = { leader: { slot: 2 }, leadWays: { shows: "found", falls: "hold" }, hidden: [], placements: [] };
  assert.deepEqual(remapExtras(extras, (slot) => slot + 3).leadWays, { shows: "found", falls: "hold" });
  assert.deepEqual(normalizeTemplateExtras(remapExtras(extras, () => -1), 4).leadWays, { shows: "found", falls: "hold" }, "even when the named leader was cut");
});

test("a Workshop creature keeps what its author said, and a block that says nothing has no such field", () => {
  // A draft is checked flat, the way the editor sends it.
  const made = draftFromCr("Line Captain", 2);
  const base = { name: made.name, ...made.stats };
  const plain = checkMonsterDraft(base);
  assert.ok("draft" in plain, JSON.stringify(plain).slice(0, 300));
  assert.ok(!("leadWays" in plain.draft.stats));
  const said = checkMonsterDraft({ ...base, leadWays: { shows: "plain", stands: "behind", falls: "next", more: "x" } });
  assert.ok("draft" in said, JSON.stringify(said).slice(0, 300));
  assert.deepEqual(said.draft.stats.leadWays, { shows: "plain", stands: "behind", falls: "next" });
  const junk = checkMonsterDraft({ ...base, leadWays: { falls: "flee" } });
  assert.ok("draft" in junk && !("leadWays" in junk.draft.stats));
});

console.log(`\n${passed} lead ways tests passed`);
