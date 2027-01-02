// A repeated try keeps its DC, a miss says what it means, and the same
// question is not asked a fourth time (arc run 2026-12-26, #33, #29, #55,
// #85).
//
// In one campaign a rite was DC 20 at two tries and DC 25 at the third, just
// when the party had brought what was asked for: a 24 failed. Failed checks
// were told as successes, as certainty and as hints; a group that failed its
// swim went on unharmed; one lore question was missed four times, each
// ending in "the gap stays a gap"; and 22 of 80 checks were sent with no
// difficulty at all.
//   - the same task (same skill, a reason sharing its main words) keeps the
//     DC it had when the GM sends a higher one, unless the call says what
//     made it harder, and then the table is told;
//   - a missed check's answer says what the miss gives and must not be told
//     as, by the kind of check, and a deed's or a group's miss names a price;
//   - the second miss at a question says to offer another way, the third
//     that it is not rolled again and the story goes on at a price;
//   - a check with no difficulty is read against the ladder.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { call, fakeModel, reply } from "./lib/enforce-narrator.mjs";

const { test, finish } = suite("test-enforce-check-memory");
const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const { listRecentRolls } = await import("../src/lib/db/rolls.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getCheckMemory, setCheckMemory } = await import("../src/lib/db/check-memory.ts");
const memoryLogic = await import("../src/lib/dm/check-memory-logic.ts");
const { checkKey, guardsBeat, keptDc, keptDcNote, missesBefore, normalizeCheckMemory, priorTry, raisedDcLine, rememberCheck, sameTask, taskStems } = memoryLogic;
const { checkFamily, ladderReading, outcomeMeans } = await import("../src/lib/dm/check-outcome-logic.ts");
const { CAMPAIGN_SNAPSHOT_COLUMNS } = await import("../src/lib/dm/rollback-logic.ts");

const ilvane = world.addHero({ name: "Ilvane Merrow", class: "wizard", level: 3, abilities: { int: 16 } });
const tobin = world.addHero({ name: "Tobin Brackenhelm", class: "cleric", level: 3, abilities: { wis: 16 } });

const model = await fakeModel();
model.pointAt(world);

const lastRoll = () => listRecentRolls(world.campaignId, 1)[0];
const rollResult = (index = 1) => model.results(model.requests[index]).at(-1)?.result ?? {};
const systemLines = () => listRecentMessages(world.campaignId, 12).filter((message) => message.authorType === "system").map((message) => message.content);
let told = 0;
async function rolled(line, sheet, args, face) {
  model.script([reply({ calls: [call("request_roll", { kind: "skill_check", characterId: sheet.id, ...args })] }), reply({ text: `The chapel holds its breath, moment ${(told += 1)}.` })]);
  model.claims([]);
  world.dice([face]);
  await model.turn(world, line, sheet.id, sheet.userId);
  world.clearDice();
  return rollResult();
}

// ---- the same task (pure) ----

const NAMES = ["Ilvane Merrow", "Tobin Brackenhelm", "Pip Tansy", "Grusha Ashtusk"];
const words = (reason) => taskStems(reason, "english", NAMES);
// The run's reasons, as its GM wrote them.
const RITE = [
  "Ilvane continues the binding rite aloud from Osseth's altar, reading the next line at the rising Tidefather",
  "Ilvane forces the next line of the binding rite through the roar of the fight, kneeling on Osseth's mark at the altar",
  "Ilvane speaks the binding rite's last line through the tide-relic at Osseth's altar mark, trying to bind the Tidefather",
];
const OTHER_AT_THE_ALTAR = "Ilvane follows the dead sigil-band to the gap at the altar and reads what broke the ward: worn away, never finished, or cut on purpose";

await test("The same task is told in the same main words from one try to the next; another task in the same place is not it.", () => {
  assert.equal(sameTask(words(RITE[0]), words(RITE[1])), true);
  assert.equal(sameTask(words(RITE[1]), words(RITE[2])), true);
  assert.equal(sameTask(words(RITE[0]), words(RITE[2])), true);
  assert.equal(sameTask(words(RITE[2]), words(OTHER_AT_THE_ALTAR)), false);
  assert.equal(sameTask(words("Ilvane reads the bell and the still water: what holds it and what is still working"), words(RITE[0])), false);
  // The roller's own name is no part of the task.
  assert.equal(sameTask(words("Ilvane climbs the wet wall"), words("Ilvane reads the old ledger")), false);
  assert.ok(!words(RITE[0]).some((stem) => stem.startsWith("ilvan")));
  // The lore question the run missed again and again.
  assert.equal(
    sameTask(
      words("Ilvane compares the gap in the rite with the tide-relic's sigil and the ward-chain, and reads the relic's sigil as the missing word of the binding"),
      words("Ilvane reads the sigil on the tide-relic and the ward-chain against the gap in the rite, working out which word the rite is NOT using"),
    ),
    true,
  );
});

const memo = (reason, more = {}) => ({ check: "skill:arcana", reason, stems: words(reason), dc: 20, success: false, total: 14, characterId: "c1", turnId: "t1", at: "2026-12-26T10:00:00.000Z", ...more });

await test("A repeated try keeps its DC unless the call says what made it harder; an easier DC is taken as sent.", () => {
  const prior = memo(RITE[1]);
  const kept = keptDc(prior, 25, undefined);
  assert.equal(kept.dc, 20);
  assert.match(keptDcNote(kept), /^rolled at DC 20, not the 25 sent: this is the same task as before \("Ilvane forces the next line of the binding rite/);
  assert.equal(raisedDcLine(kept), null);
  const raised = keptDc(prior, 25, "the Tidefather has torn the tag from the altar.");
  assert.equal(raised.dc, 25);
  assert.equal(keptDcNote(raised), null);
  assert.equal(raisedDcLine(raised), "This is harder than it was (DC 20 before, DC 25 now): the Tidefather has torn the tag from the altar.");
  assert.deepEqual(keptDc(prior, 15, undefined), { dc: 15 });
  assert.deepEqual(keptDc(prior, 20, undefined), { dc: 20 });
  assert.deepEqual(keptDc(null, 25, undefined), { dc: 25 });
  assert.equal(priorTry([memo(RITE[0]), memo(OTHER_AT_THE_ALTAR, { dc: 15 })], "skill:arcana", words(RITE[2])).dc, 20);
  assert.equal(priorTry([memo(RITE[0])], "skill:religion", words(RITE[2])), null, "another skill is another check");
  assert.equal(checkKey({ skill: "arcana" }), "skill:arcana");
  assert.equal(checkKey({ ability: "dex", tool: "Thieves' Tools" }), "tool:thieves' tools");
});

await test("Misses are counted against the question, back to its last success; a lore question missed with one lore skill is the same question for another.", () => {
  const question = "Tobin reads the rite inscriptions on the cradle and bell rim, with Vesh correcting the temple's false copies";
  const again = "Tobin reads Osseth's rite inscriptions aloud on the bell rim, line by line";
  const tries = [memo(question, { check: "skill:religion" }), memo(again, { check: "skill:religion" })];
  assert.equal(missesBefore(tries, "skill:religion", words(again)), 2);
  assert.equal(missesBefore(tries, "skill:arcana", words(again)), 2, "arcana on the same lore question");
  assert.equal(missesBefore(tries, "skill:athletics", words(again)), 0);
  assert.equal(missesBefore([...tries, memo(again, { check: "skill:religion", success: true })], "skill:religion", words(again)), 0, "a success starts the count again");
  assert.equal(missesBefore([memo(question, { check: "skill:religion", success: null })], "skill:religion", words(again)), 0, "dice still out count for nothing");
  assert.equal(rememberCheck(Array.from({ length: 30 }, () => memo(RITE[0])), memo(RITE[1])).length, 24);
  assert.deepEqual(normalizeCheckMemory("nonsense"), []);
  assert.equal(normalizeCheckMemory([memo(RITE[0]), { check: 3 }]).length, 1);
});

await test("What a miss means, by the kind of check, and when the same question has been missed before.", () => {
  const lore = outcomeMeans({ check: { skill: "arcana" }, success: false, missesBefore: 0, guardsBeat: false });
  assert.match(lore, /^A miss: they do not know\. .*Never the answer or a hunch of it, and never that there is nothing to know/);
  assert.match(outcomeMeans({ check: { skill: "investigation" }, success: false, missesBefore: 0, guardsBeat: false }), /^A miss: they cannot tell\. Say what they went through, and that they cannot say whether there is anything there\. Never that the place is clear, safe, honest or empty .*never the find or a hint of it/);
  assert.match(outcomeMeans({ check: { skill: "insight" }, success: false, missesBefore: 0, guardsBeat: false }), /Never what is hidden, never that the person is honest or hides nothing, and the person does not give it away/);
  assert.match(outcomeMeans({ check: { skill: "stealth" }, success: false, missesBefore: 0, guardsBeat: false }), /^A miss costs something now: seen or heard.*Name that price once.*apply_hazard or apply_damage for harm, pass_time for time lost.*Whoever is alerted acts on it in this same telling/);
  // The whisper cast beside a failed creep still arrives (B21).
  assert.match(outcomeMeans({ check: { skill: "stealth" }, success: false, missesBefore: 0, guardsBeat: false }), /Only what was rolled for failed: a spell cast, a word spoken and anything else their post did still happens/);
  assert.equal(outcomeMeans({ check: { skill: "stealth" }, success: true, missesBefore: 0, guardsBeat: false }), null);
  assert.match(outcomeMeans({ check: { skill: "persuasion" }, success: false, missesBefore: 0, guardsBeat: false }), /the person is not moved\. Show their answer/);
  assert.match(outcomeMeans({ check: { skill: "athletics" }, success: false, missesBefore: 0, guardsBeat: false, group: true }), /^A failed group check costs the group something now/);
  // A success states a fact (arc run 2026-12-28, #57); a deed's or a word's
  // success is what happens next, and needs no line of its own.
  const hit = (skill, untold) => outcomeMeans({ check: { skill }, success: true, missesBefore: 3, guardsBeat: true, untold });
  assert.match(hit("perception"), /^A success: they find something\. State outright what it is and where.*not that they would have to look closer\.$/);
  assert.match(hit("nature"), /^A success\..*state outright one new fact/);
  assert.match(hit("insight", "If it fits here, X."), /what the person wants, fears or keeps back.* If it fits here, X\.$/);
  assert.equal(hit("stealth"), null);
  assert.equal(hit("persuasion", "If it fits here, X."), null);
  assert.match(outcomeMeans({ check: { skill: "arcana" }, success: false, missesBefore: 1, guardsBeat: false }), /This is the second miss at the same question: do not ask for the same check again unless something has changed\. Offer another way\.$/);
  assert.match(outcomeMeans({ check: { skill: "arcana" }, success: false, missesBefore: 2, guardsBeat: false }), /^A miss that does not stop the story: they get the answer they were after, at a price .*This is miss 3 at the same question: it is not rolled again\.$/);
  assert.match(outcomeMeans({ check: { skill: "arcana" }, success: false, missesBefore: 0, guardsBeat: true }), /^A miss that does not stop the story: they get the answer they were after, at a price/);
  // A check that guards the story gets the price and nothing that pulls the
  // other way (epic run 2027-01-01, #5).
  for (const skill of ["arcana", "investigation", "insight", "persuasion", "stealth"]) {
    for (const guarded of [{ missesBefore: 0, guardsBeat: true }, { missesBefore: 2, guardsBeat: false }, { missesBefore: 1, guardsBeat: true }]) {
      const only = outcomeMeans({ check: { skill }, success: false, ...guarded });
      assert.doesNotMatch(only, /cannot tell|they do not know|not moved|the attempt fails|Never /, `${skill}: two instructions in one note`);
      assert.equal(only.match(/name the price once/g).length, 1);
    }
  }
  assert.match(hit("survival"), /never "a number they can use"/);
  assert.deepEqual([checkFamily({ ability: "dex", tool: "thieves' tools" }), checkFamily({ ability: "int" }), checkFamily({ ability: "wis" }), checkFamily({ ability: "cha" }), checkFamily({ skill: "survival" })], ["deed", "lore", "search", "sway", "search"]);
  assert.equal(guardsBeat(words(RITE[2]), ["The party binds the Tidefather at Osseth's altar in the drowned chapel"], "english"), true);
  assert.equal(guardsBeat(words("Pip counts the coins in the purse"), ["The party binds the Tidefather at Osseth's altar in the drowned chapel"], "english"), false);
});

await test("A card dealt with no DC, before every check had one, is read against the ladder.", () => {
  assert.equal(ladderReading(14), "No difficulty was set, so judge the total against the ladder: 14 meets easy (DC 10) and falls short of moderate (DC 15). Decide how hard the task is and narrate what that gives; next time send difficulty with the roll.");
  assert.match(ladderReading(3), /3 meets nothing on it and falls short of very easy \(DC 5\)/);
  assert.match(ladderReading(31), /31 meets nearly impossible \(DC 30\)\. Decide/);
});

// ---- at the table ----

await test("F194: the rite at DC 20, DC 20, then sent at 25 is rolled at 20, and a total that would have failed at 25 binds it.", async () => {
  const first = await rolled("Ilvane reads the next line of the rite. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: RITE[0] }, 10);
  assert.deepEqual([first.dc, first.success], [20, false]);
  assert.equal(first.dcNote, undefined);
  assert.match(first.means, /^A miss: they do not know/);
  const second = await rolled("Ilvane forces the next line through the roar. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: RITE[1] }, 9);
  assert.deepEqual([second.dc, second.success], [20, false]);
  assert.match(second.means, /This is the second miss at the same question/);
  const third = await rolled("Ilvane speaks the last line through the tide-relic. (Arcana)", ilvane, { skill: "arcana", difficulty: "very_hard", reason: RITE[2] }, 19);
  assert.equal(third.dc, 20, `the repeated try was rolled at DC ${third.dc}`);
  assert.ok(third.total >= 20 && third.total < 25, `the total ${third.total} does not sit between the two DCs`);
  assert.equal(third.success, true);
  assert.match(third.dcNote, /^rolled at DC 20, not the 25 sent/);
  assert.equal(lastRoll().dc, 20, "the roll on record carries the DC it was judged at");
  assert.match(third.means, /^A success\. If they were working something, it works/);
});

await test("With what made it harder said, the higher DC stands, and the table is told why.", async () => {
  const harder = await rolled("Ilvane tries the line once more as the altar cracks. (Arcana)", ilvane, { skill: "arcana", difficulty: "very_hard", harder: "the altar has cracked across Osseth's mark", reason: RITE[2] }, 19);
  assert.equal(harder.dc, 25);
  assert.equal(harder.success, false);
  assert.equal(harder.dcNote, undefined);
  assert.ok(systemLines().includes("This is harder than it was (DC 20 before, DC 25 now): the altar has cracked across Osseth's mark."), systemLines().join(" | "));
  assert.equal(getCheckMemory(world.campaignId).at(-1).raisedFrom, 20);
});

await test("An easier DC is taken as sent, another task at the same place keeps its own, and a person at the console rules freely.", async () => {
  const easier = await rolled("Ilvane steadies herself and reads it plain. (Arcana)", ilvane, { skill: "arcana", difficulty: "moderate", reason: RITE[2] }, 2);
  assert.equal(easier.dc, 15);
  const other = await rolled("Ilvane looks at what broke the ward. (Arcana)", ilvane, { skill: "arcana", difficulty: "very_hard", reason: OTHER_AT_THE_ALTAR }, 2);
  assert.equal(other.dc, 25, "a different task was held to the rite's DC");
  world.dice([10]);
  const console = await world.invoke("request_roll", { kind: "skill_check", skill: "arcana", characterId: ilvane.id, difficulty: "nearly_impossible", reason: RITE[2] });
  world.clearDice();
  assert.equal(console.result.dc, 30);
});

await test("F127: the third miss at one lore question says it is not rolled again and the story goes on at a price.", async () => {
  setCheckMemory(world.campaignId, []);
  const question = (n) => `Tobin reads the rite inscriptions on the bell rim, try ${n}, with Vesh correcting the temple's false copies`;
  const one = await rolled("Tobin reads the inscriptions. (Religion)", tobin, { skill: "religion", difficulty: "hard", reason: question("one") }, 2);
  assert.match(one.means, /^A miss: they do not know/);
  assert.doesNotMatch(one.means, /miss \d|second miss/);
  const two = await rolled("Tobin reads them again. (Religion)", tobin, { skill: "religion", difficulty: "hard", reason: question("two") }, 3);
  assert.match(two.means, /second miss at the same question/);
  const three = await rolled("And once more, by the lamp. (Arcana)", ilvane, { skill: "arcana", difficulty: "hard", reason: question("three").replace("Tobin", "Ilvane") }, 2);
  assert.match(three.means, /^A miss that does not stop the story: .*This is miss 3 at the same question: it is not rolled again\.$/);
});

await test("B16: a check sent with no difficulty is rolled at moderate, and its second try at the same task at the DC it had.", async () => {
  setCheckMemory(world.campaignId, []);
  const reason = "Tobin feels for the carved hinge on the other side of the door";
  const loose = await rolled("Tobin lays a palm on the wood. (Religion)", tobin, { skill: "religion", reason }, 9);
  assert.equal(loose.dc, 15);
  assert.equal(loose.success, loose.total >= 15);
  assert.equal(loose.ladder, undefined);
  assert.match(loose.difficultyNote, /^No difficulty was sent, so it was judged at moderate \(DC 15\)/);
  assert.equal(lastRoll().dc, 15, "the card shows the DC it was judged by");
  assert.equal(getCheckMemory(world.campaignId).length, 1);
  setCheckMemory(world.campaignId, [{ ...getCheckMemory(world.campaignId)[0], dc: 20 }]);
  const again = await rolled("Tobin lays a palm on the wood again. (Religion)", tobin, { skill: "religion", reason }, 12);
  assert.equal(again.dc, 20);
  assert.match(again.difficultyNote, /judged at DC 20, where the same task stood before/);
});

await test("B16: so has a save, and a group's second try keeps the group's DC.", async () => {
  const save = await rolled("Tobin braces. (Constitution)", tobin, { kind: "saving_throw", skill: undefined, ability: "con", reason: "the cold water" }, 9);
  assert.equal(save.dc, 15);
  assert.equal(typeof save.success, "boolean");
  setCheckMemory(world.campaignId, []);
  const swim = (more) => call("group_check", { skill: "athletics", reason: "The party hauls the sunken bell up the shaft", ...more });
  for (const [more, dc] of [[{ difficulty: "hard" }, 20], [{}, 20]]) {
    model.script([reply({ calls: [swim(more)] }), reply({ text: "The chain groans." })]);
    model.claims([]);
    world.dice([2, 3]);
    await model.turn(world, "We haul the bell up the shaft.", tobin.id, tobin.userId);
    world.clearDice();
    assert.equal(rollResult().dc, dc);
  }
});

await test("F57: a failed group check names a price, and its repeated try keeps the DC too.", async () => {
  const swim = (difficulty) => call("group_check", { skill: "athletics", difficulty, reason: "The party swims the flooded passage on a rope" });
  model.script([reply({ calls: [swim("moderate")] }), reply({ text: "The current takes them one by one." })]);
  model.claims([]);
  world.dice([2, 3]);
  await model.turn(world, "We swim the flooded passage on the rope.", tobin.id, tobin.userId);
  world.clearDice();
  const failed = rollResult();
  assert.equal(failed.passed, false);
  assert.match(failed.means, /^A failed group check costs the group something now: harm, exhaustion, time or gear lost.*apply_hazard or apply_damage for harm/);
  model.script([reply({ calls: [swim("very_hard")] }), reply({ text: "They go in again, hand over hand on the rope." })]);
  model.claims([]);
  world.dice([18, 18]);
  await model.turn(world, "We try the swim again along the rope.", tobin.id, tobin.userId);
  world.clearDice();
  const again = rollResult();
  assert.equal(again.dc, 15, "the group's repeated swim got harder");
  assert.match(again.dcNote, /^rolled at DC 15, not the 25 sent.*A task that has changed is told as the new task it is in reason\.$/);
  assert.equal(again.passed, true);
});

await test("The tries are rewound with the chapter they were made in.", () => {
  assert.ok(CAMPAIGN_SNAPSHOT_COLUMNS.includes("check_memory_json"));
});

// Turn b2d1fc of the run: 26, 24 and 13 at the depot, all successes, and the
// table was told the song was "something the party will have to walk closer to
// hear".
await test("#57: a find is a fact, and the storyteller is handed the plan's own nearest clue for it, or its next step", async () => {
  const { insertStoryClue, setStoryClueDelivered } = await import("../src/lib/db/story-clues.ts");
  const { setStoryArc } = await import("../src/lib/db/campaigns.ts");
  setStoryArc(world.campaignId, { premise: "The Waste wakes.", stakes: "All water.", acts: 1, beats: [{ act: 1, text: "Follow the seam.", status: "active", waypoints: [{ kind: "place", text: "The depot's flooded cellar", done: false }] }, { act: 1, text: "Go on east.", status: "pending" }] });
  const search = () => rolled("What grew over the depot's walls?", tobin, { skill: "perception", difficulty: "hard", reason: "Tobin studies the lattice grown over the depot walls" }, 20);
  assert.match((await search()).means, /^A success: they find something\..*let it point the way to the story's next step: "The depot's flooded cellar"\.$/);
  const cave = insertStoryClue(world.campaignId, { revelationId: "r1", text: "A drowned bell rings in the well", target: null });
  const wall = insertStoryClue(world.campaignId, { revelationId: "r1", text: "The lattice on the depot walls grew from Mother Quill's song", target: null });
  assert.ok((await search()).means.endsWith(`make it this prepared clue, then story_mark it: "${wall.text}" [clue ${wall.id}].`));
  for (const clue of [cave, wall]) setStoryClueDelivered(world.campaignId, clue.id, new Date().toISOString(), "told");
  assert.doesNotMatch((await search()).means, /prepared clue/);
});

// Turn 698af1: nobody noticed the Curator, and the table read a paragraph on
// "a figure" in the fourth niche.
await test("#56: what nobody noticed is answered with what stays untold, from whom, and what to tell instead", async () => {
  const { unnoticedNote } = await import("../src/lib/dm/check-outcome-logic.ts");
  await world.invoke("set_npc", { name: "The Curator", attitude: "hostile", trait: "Bronze armor, seven lamps under her skin." });
  world.dice(20);
  const missed = (await world.invoke("check_notice", { sense: "perception", againstMonster: "The Curator", light: "bright", reason: "The Curator waits in the fourth niche" })).result;
  world.clearDice();
  assert.deepEqual(missed.noticedBy, []);
  assert.match(missed.note, /^No one notices The Curator: .*The Curator is hidden from Ilvane Merrow, Tobin Brackenhelm: leave them out of the narration altogether\. No figure, no shape, no voice.*Tell the scene as it looks without them\..*request_roll perception, DC \d+/);
  const plain = (await world.invoke("check_notice", { dc: 30, reason: "a draught behind the shelves" })).result;
  assert.match(plain.note, /It is hidden from .*unnamed and undescribed, with no hint that something was overlooked/);
  assert.match(unnoticedNote({ sense: "insight", dc: 14, why: "every passive insight is under DC 14", missedBy: ["Pip"], hidden: "Marla" }), /No one sees through Marla.*Pip takes it as it was said/);
});

model.close();
await finish();
