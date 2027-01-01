// The long main quest and the villain behind it. Two campaigns played from
// start to end on the longer settings were over far sooner than a table that
// chose "epic" was promised: one saga of six to eight acts, a party at level 8
// when it ended, acts closed after nine replies, and a villain the plan could
// leave out.
//
// 1. pure: a villain read, told, beaten early and followed; a quest sized by
//    the levels left to gain; its outline held to its shape; one part put
//    right against it; the next part begun.
// 2. pure: what used to end an act or a story early and no longer does.
// 3. with a database and a scripted model: an epic campaign played from its
//    first act to its last.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-main-quest-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
register("./lib/register-alias.mjs", import.meta.url);

const arcLogic = await import("../src/lib/dm/arc-logic.ts");
const {
  applyActDetail, applyReplot, applySagaChain, arcExhausted, completeBeat, courseFromCheck, fallenBosses, holdSpoilerThreads, lengthProfile, normalizeStoryArc, parseActDetailJson,
  parseCourseCheckJson, parseOpeningActJson, parseReplotJson, parseSagaPlanJson, plannedBossesAhead, provenCourse, questVillainFell, recordActRecap, renderArcForPrompt, restSaga, sagaComplete,
  sagaPlanProblems, sagaWithOpeningAct, storyComplete, storyRests,
} = arcLogic;
const quest = await import("../src/lib/dm/main-quest-logic.ts");
const { actPlanProblems, repairPlannedBeats, villainFactProblems, villainSignProblems } = await import("../src/lib/dm/arc-plan-check.ts");
const { keptMark } = await import("../src/lib/dm/arc-secrets-logic.ts");
const { skipsAllowed } = await import("../src/lib/dm/waypoint-logic.ts");
const { courseUnproven } = await import("../src/lib/dm/story-evidence-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}
const text = (value) => JSON.stringify(value);
const step = (kind, words) => ({ kind, text: words });
const boss = (name, detail = "Serves the crown") => ({ name, detail, kind: "humanoid" });

const VILLAIN = {
  name: "Queen Maelis",
  kind: "person",
  face: "",
  goal: "to crown herself over the living and the dead",
  reason: "her own children were left unburied",
  steps: ["The graves of Willowmere are emptied", "The river Tarn is closed to every boat", "The bells of the high cloisters are silenced", "The crown is raised in the barrow city"],
  successor: "Chancellor Orrin",
};
const PARTS = [
  { title: "The Empty Graves", place: "Willowmere", goal: "Find who is emptying the graves", boss: boss("Sexton Grale") },
  { title: "The Sealed River", place: "The river Tarn", goal: "Break the blockade of the river towns", boss: boss("Admiral Voss") },
  { title: "The Silent Bells", place: "The high cloisters", goal: "Ring the bells that hold the dead", boss: boss("Abbess Ineth") },
  { title: "The Winter Crown", place: "The barrow city", goal: "Keep the crown from her head", boss: boss("Queen Maelis") },
];
const OUTLINE = {
  title: "The Unburied Crown",
  premise: "The dead of Willowmere walk out of their graves and north.",
  stakes: "The living bow to a dead court.",
  villain: VILLAIN,
  parts: PARTS,
  finale: "Queen Maelis is faced on the barrow throne.",
  finaleBoss: boss("Queen Maelis"),
};

// ---- pure: who the story is against -------------------------------------------------------
{
  const villain = quest.normalizeVillain(VILLAIN);
  assert.equal(villain.face, undefined, "a person leads nobody but themselves");
  assert.equal(quest.villainLine(villain), "Queen Maelis: to crown herself over the living and the dead. Why: her own children were left unburied.");
  assert.equal(arcLogic.antagonistName(quest.villainLine(villain)), "Queen Maelis", "every reader of the antagonist line still finds the name");
  assert.equal(quest.normalizeVillain({ name: "  " }), null);
  assert.deepEqual(quest.normalizeVillain("Vicar Osseth, who wants the god reborn."), { name: "Vicar Osseth", kind: "person", goal: "who wants the god reborn", reason: "", steps: [] }, "an older plan's line is read for its name");

  const heir = quest.villainFell(villain);
  assert.equal(heir.name, "Chancellor Orrin", "beaten early, the one named to follow has the plan");
  assert.deepEqual(heir.steps, villain.steps);
  assert.equal(heir.successor, undefined, "and nobody follows them");
  assert.equal(quest.villainFell(heir).fallen, true);

  const guild = quest.normalizeVillain({ ...VILLAIN, name: "The Ashen Concord", kind: "group", face: "Mother Sable" });
  assert.equal(quest.villainFace(guild), "Mother Sable");
  assert.equal(quest.villainAmong(guild, ["Ashen Concord Acolyte"]), false, "an acolyte cut down on the road is not the end of the group");
  assert.equal(quest.villainAmong(guild, ["Mother Sable"]), true);
  const led = quest.villainFell(guild);
  assert.deepEqual([led.name, led.face], ["The Ashen Concord", "Chancellor Orrin"], "a group outlives whoever led it");
  assert.deepEqual(quest.villainAfter("The Ashen Concord, led by Chancellor Orrin now", guild), led, "a plan that writes the group with its next leader has handed it on");
  assert.equal(quest.villainAfter(quest.villainLine(guild), guild), guild);

  assert.deepEqual(quest.villainProblems(villain, OUTLINE), []);
  assert.match(quest.villainProblems(null, OUTLINE)[0], /names no villain/);
  assert.deepEqual(quest.villainProblems(null, { finale: "The fair opens.", finaleBoss: null, sketches: [{ boss: null }] }), [], "a peaceful premise is not asked for one");
  assert.match(quest.villainProblems({ ...villain, steps: [] }, OUTLINE)[0], /has no plan under way/);
  assert.match(quest.villainProblems(villain, { finale: "The dragon Kesh falls.", finaleBoss: boss("Kesh", "A dragon") })[0], /finale has nothing to do with the villain/);

  assert.deepEqual(villainSignProblems(["Queen Maelis"], { beats: [{ text: "A shroud bears the mark of Maelis" }], events: [] }, "english"), []);
  assert.equal(villainSignProblems(["Queen Maelis"], { beats: [{ text: "A cow is missing" }], events: [] }, "english").length, 1, "act 1 shows a sign of them");
  const cast = { heroes: ["Bram Oakley", "Rose"], gone: ["Sexton Grale", "Cultist 2"] };
  assert.match(villainFactProblems(["Bram"], cast)[0], /^Bram is a player's hero/);
  assert.match(villainFactProblems(["Bram Oakley, Undying"], cast)[0], /is a player's hero/);
  assert.match(villainFactProblems(["Sexton Grale", undefined, "Sexton Grale"], cast).join("|"), /^Sexton Grale is dead or gone[^|]*$/);
  assert.deepEqual(villainFactProblems(["Rose Blackthorn", "Queen Maelis", "The Cultist"], cast), []);
  ok("a villain is a person or a group with a goal, a reason, a plan and somebody to follow them");
}

// ---- pure: how long it is -----------------------------------------------------------------
{
  const sum = (sizes) => sizes.reduce((total, size) => total + size, 0);
  assert.deepEqual(quest.questSizes(1), [5, 5, 5, 4], "from level 1, nineteen acts: an act's end is a level");
  for (let level = 1; level <= 20; level += 1) {
    const sizes = quest.questSizes(level);
    assert.ok(sizes.length >= 2 && sizes.length <= 4 && sizes.every((size) => size >= 3 && size <= 6), `level ${level}: ${sizes}`);
    assert.ok(level + sum(sizes) >= 20, `a party of level ${level} can reach level 20 by the end`);
  }

  const sizes = quest.questSizes(1);
  const outline = quest.parseQuestOutline(text(OUTLINE), sizes);
  assert.deepEqual(outline.quest.parts.map((part) => [part.part, part.acts, part.status]), [[1, 5, "now"], [2, 5, "ahead"], [3, 5, "ahead"], [4, 4, "ahead"]]);
  assert.deepEqual(quest.questOutlineProblems(outline, 4), []);
  assert.equal(quest.parseQuestOutline(text({ ...OUTLINE, villain: null }), sizes), null, "no villain, no quest");
  const short = quest.parseQuestOutline(text({ ...OUTLINE, parts: PARTS.slice(1) }), sizes);
  assert.match(quest.questOutlineProblems(short, 4)[0], /has 3 parts\. Write exactly 4/);
  assert.equal(sum(short.quest.parts.map((part) => part.acts)), 18, "a part short, the acts are spread over the ones it has");
  const early = quest.parseQuestOutline(text({ ...OUTLINE, parts: PARTS.map((part, index) => (index === 1 ? { ...part, boss: boss("Queen Maelis") } : part)) }), sizes);
  assert.ok(quest.questOutlineProblems(early, 4).some((line) => /Part 2 ends on Queen Maelis, the villain\. The villain is beaten in the last part only/.test(line)));
  const telling = quest.parseQuestOutline(text({ ...OUTLINE, title: "The Crown of Maelis", parts: PARTS.map((part, index) => (index === 2 ? { ...part, title: "Maelis Rising" } : part)) }), sizes);
  assert.deepEqual(quest.questOutlineProblems(telling, 4).map((line) => line.split(" names ")[0]), ['The quest\'s title ("The Crown of Maelis")', 'Part 3\'s title ("Maelis Rising")'], "the titles are read out to the players, and name no villain");
  assert.deepEqual(quest.normalizeMainQuest(JSON.parse(text(outline.quest))), outline.quest, "it reads back from storage as it was written");
  ok("a quest is as many acts as the heroes have levels to gain, in two to four parts, and the villain is met in the last");
}

// ---- an act and a part, written as a planner would -----------------------------------------
const WORDS = ["Alder", "Birch", "Cedar", "Dogwood", "Elder", "Fir", "Gorse", "Hazel", "Ivy", "Juniper", "Larch", "Maple", "Nettle", "Oak", "Poplar", "Rowan", "Sorrel", "Thistle", "Willow", "Yew", "Aspen", "Bramble", "Clover", "Fern"];
const word = (part, act) => WORDS[((part - 1) * 6 + act - 1) % WORDS.length];
const beatsOf = (part, act, foe) => {
  const at = word(part, act);
  return [
    { text: `The road to ${at} is watched by the servants of Maelis`, waypoints: [step("place", `${at} road`)] },
    { text: `The widow of ${at} has to be won over`, waypoints: [step("npc", `Widow ${at}`)] },
    { text: `A trail through ${at} turns out false`, waypoints: [step("fight", `${at} bandits`)] },
    { text: `The mill at ${at} burns`, waypoints: [step("place", `${at} mill`)] },
    { text: `${foe} is faced at ${at}`, waypoints: [step("fight", foe)] },
  ];
};
const foeOf = (part, act, acts) => (act === acts ? PARTS[part - 1].boss.name : `Captain ${word(part, act)}`);
const partPlan = (part, acts) => ({
  previousResolution: part > 1 ? `${PARTS[part - 2].boss.name} was beaten.` : "",
  title: PARTS[part - 1].title,
  premise: `The trouble at ${PARTS[part - 1].place}.`,
  stakes: `${PARTS[part - 1].place} is lost.`,
  antagonist: `${PARTS[part - 1].boss.name}, who does the queen's work.`,
  actPlan: Array.from({ length: acts }, (_, index) => ({ title: `At ${word(part, index + 1)}`, place: `${word(part, index + 1)} hold`, milestone: `${word(part, index + 1)} is freed`, boss: boss(foeOf(part, index + 1, acts)), allies: [], hooks: [] })),
  finale: `${PARTS[part - 1].boss.name} is faced.`,
  finaleBoss: PARTS[part - 1].boss,
  cast: [{ name: `Warden ${word(part, 1)}`, role: "guide", agenda: "see home again" }],
  subArcs: [{ name: `The ${word(part, 1)} Letter`, goal: `Carry the letter of ${word(part, 1)} home`, hook: "It names a servant of the queen", beats: ["Find the sender"] }],
});

const epic = lengthProfile("epic");
const outline = quest.parseQuestOutline(text(OUTLINE), quest.questSizes(1));
function partOne() {
  const plan = parseSagaPlanJson(text(partPlan(1, 5)), quest.partProfile(epic, 5), (record) => quest.settledPartRecord(record, outline.quest, outline.villain));
  const arc = sagaWithOpeningAct(plan, parseOpeningActJson(text({ beats: beatsOf(1, 1, "Captain Alder"), events: [] })), quest.partProfile(epic, 5));
  return normalizeStoryArc({ ...arc, villain: outline.villain, mainQuest: outline.quest });
}
const finishAct = (arc) => {
  let next = arc;
  while (next.beats.some((beat) => beat.status === "active")) {
    next = completeBeat(next, next.beats.findIndex((beat) => beat.status === "active") + 1).arc;
  }
  return next;
};
const detailOf = (part, act, acts, more = {}) =>
  parseActDetailJson(text({ beats: beatsOf(part, act, foeOf(part, act, acts)), title: `At ${word(part, act)}`, milestone: `${word(part, act)} is freed`, finale: "On.", bossEvent: null, newEvents: [], newCast: [], sideQuest: null, ...more }));

// ---- pure: one part against the whole -----------------------------------------------------
{
  // A small model shown the whole quest makes its villain every part's enemy.
  const wrong = { ...partPlan(1, 5), villain: VILLAIN, antagonist: "Queen Maelis, who wants the crown", finaleBoss: boss("Queen Maelis") };
  wrong.actPlan = wrong.actPlan.map((act, index) => (index === 1 || index === 4 ? { ...act, boss: boss("Queen Maelis") } : act));
  const raw = parseSagaPlanJson(text(wrong), quest.partProfile(epic, 5));
  assert.equal(quest.partPlanProblems(raw, outline.quest, outline.villain).length, 2);
  const settled = parseSagaPlanJson(text(wrong), quest.partProfile(epic, 5), (record) => quest.settledPartRecord(record, outline.quest, outline.villain));
  assert.equal(settled.finaleBoss.name, "Sexton Grale", "the part ends on its own boss");
  assert.match(settled.antagonist, /^Sexton Grale, who serves Queen Maelis/);
  assert.deepEqual(settled.sketches.map((sketch) => sketch.boss?.name ?? null), ["Captain Alder", null, "Captain Cedar", "Captain Dogwood", "Sexton Grale"], "and the villain is fought in none of its acts");
  assert.deepEqual(quest.partPlanProblems(settled, outline.quest, outline.villain), []);

  const arc = partOne();
  assert.equal(arc.villain.name, "Queen Maelis");
  assert.deepEqual(plannedBossesAhead(arc)[0], { name: "Queen Maelis", act: null, villain: true });
  const render = renderArcForPrompt(arc);
  assert.match(render, /^Main quest: "The Unburied Crown", part 1 of 4: "The Empty Graves", act 1 of 5 planned\.$/m);
  assert.match(render, /^The villain behind it all: Queen Maelis: .* \| SECRET, their plan now: The graves of Willowmere are emptied$/m);
  assert.doesNotMatch(render, /Admiral Voss|Abbess Ineth|high cloisters/, "the parts ahead are not in the GM's prompt");
  assert.deepEqual(keptMark(arc, "Queen Maelis"), { until: "part 4 of the main quest", met: false });
  assert.deepEqual(keptMark(arc, "Admiral Voss"), { until: "part 2 of the main quest", met: false });
  assert.deepEqual(keptMark(arc, "Sexton Grale"), { until: "act 5", met: false }, "this part's own enemy is kept for its last act");
  assert.equal(keptMark(arc, "Captain Alder"), null, "and this act's is this act's to meet");
  ok("one part is planned against its own enemy, whatever its planner writes, and the GM reads the part in play and the villain behind it");
}

// ---- pure: from one part to the next -------------------------------------------------------
{
  let arc = partOne();
  for (let act = 2; act <= 5; act += 1) {
    arc = applyActDetail(finishAct(arc), detailOf(1, act, 5));
  }
  arc = finishAct(recordActRecap(arc, { act: 1, sagaIndex: 1, title: "At Alder", recap: "You freed Alder." }));
  assert.equal(sagaComplete(arc), true, "the part is played out");
  assert.equal(storyComplete(arc), false, "and the story is not");
  assert.equal(restSaga(arc, 9), arc, "so it does not come to rest");
  assert.equal(storyRests(arc), false);
  const waiting = renderArcForPrompt(arc);
  assert.match(waiting, /This part of the main quest is won; the next part will be planned at the chapter break/);
  assert.match(waiting, /Queen Maelis, who is behind it, is still at large/);
  assert.doesNotMatch(waiting, /nothing new is planned unless the party lead asks/);

  const after = quest.questAfterPart(arc.mainQuest, arc.villain, null, ["Sexton Grale"], 6);
  assert.equal(after.villain.name, "Queen Maelis");
  assert.deepEqual(after.quest.parts.map((part) => part.acts), [5, 5, 5, 4], "sized for the level the party is at");
  const ahead = quest.questAfterPart(arc.mainQuest, arc.villain, null, [], 10);
  assert.deepEqual(ahead.quest.parts.map((part) => part.acts), [5, 4, 3, 3], "a party ahead of the pace has fewer acts left");

  // The villain is dead, or was won over, and the reply still names them.
  const revision = quest.parseQuestRevision(text({ villain: VILLAIN, stakes: "s", parts: PARTS.slice(1), finale: OUTLINE.finale, finaleBoss: OUTLINE.finaleBoss }), quest.partsAhead(arc));
  assert.match(quest.questRevisionProblems(revision, quest.partsAhead(arc), ["Queen Maelis"])[0], /is no longer the villain/);
  const turned = quest.questAfterPart(arc.mainQuest, arc.villain, revision, ["Queen Maelis", "Admiral Voss"], 6);
  assert.equal(turned.villain.name, "Chancellor Orrin");
  assert.equal(turned.quest.finaleBoss.name, "Chancellor Orrin", "the last part ends on who carries it on");
  assert.equal(turned.quest.parts[1].boss, null, "and no part on somebody who is gone");

  // Both of them dead before the plan was written again.
  const nobody = quest.questAfterPart(arc.mainQuest, arc.villain, null, ["Queen Maelis", "Chancellor Orrin"], 6);
  assert.deepEqual([nobody.villain.name, nobody.villain.fallen, nobody.villain.successor], ["Queen Maelis", true, undefined], "a dead successor takes nothing up");
  assert.equal(nobody.quest.finaleBoss, null, "and nobody dead is what the quest ends on");
  assert.equal(questVillainFell(arc, ["Queen Maelis"], ["Chancellor Orrin"]).villain.fallen, true);

  const next = quest.nextPartBegun(after.quest);
  assert.deepEqual(next.parts.map((part) => part.status), ["done", "now", "ahead", "ahead"]);
  const saga = sagaWithOpeningAct(parseSagaPlanJson(text(partPlan(2, 5)), quest.partProfile(epic, 5)), parseOpeningActJson(text({ beats: beatsOf(2, 1, "Captain Gorse"), events: [] })), quest.partProfile(epic, 5));
  const chained = applySagaChain(arc, { ...saga, villain: after.villain, mainQuest: next }, "Grale was beaten.");
  assert.equal(chained.saga.sagaIndex, 2);
  assert.deepEqual(chained.actRecaps.map((recap) => recap.recap), ["You freed Alder."], "what the table was told of the acts behind it stays");
  assert.equal(quest.villainStep(chained), "The river Tarn is closed to every boat", "and the villain's plan has moved on");
  ok("a part's end is not the story's: the next begins from what the table did, with the villain or whoever follows them");
}

// ---- pure: what no longer ends an act or a story early -------------------------------------
{
  // The course check, at its word: a villain wounded read as a villain beaten.
  const play = [
    { seq: 1, who: "GM", content: "Captain Alder reels back from the blow and Sexton Grale laughs in the dark." },
    { seq: 2, who: "Player", content: "Sexton Grale is dead at last." },
    { seq: 3, who: "GM", content: "Sexton Grale lies dead among the empty graves." },
  ];
  const grale = { about: "Sexton Grale, who empties the graves", names: ["Grale"] };
  const unproven = (quote) => courseUnproven(grale, quote, { play, language: "english" });
  assert.equal(unproven(""), "no quote");
  assert.equal(unproven("Sexton Grale crumbles to ash."), "not in the play");
  assert.equal(unproven("Sexton Grale is dead at last."), "only wanted", "what a player says is not what happened");
  assert.equal(unproven("Sexton Grale lies dead among the empty graves."), null);

  const check = parseCourseCheckJson(text({ antagonist: "defeated", stakes: "settled", acts: [{ act: 2, state: "done" }], note: "n" }));
  const nothing = provenCourse(check, { antagonist: () => false, stakes: () => false, act: () => false });
  assert.equal(courseFromCheck(partOne(), nothing), "holds");
  assert.equal(courseFromCheck(partOne(), check), "overtaken", "with acts still ahead and a villain behind them, a beaten lieutenant does not end the part");

  // A standard story: the villain falls in act 1 and their successor takes the plan up; once.
  const standard = lengthProfile("standard");
  const own = { ...partPlan(1, 5), antagonist: undefined, villain: VILLAIN, finale: OUTLINE.finale, finaleBoss: OUTLINE.finaleBoss };
  own.actPlan = own.actPlan.map((act, index) => (index === 4 ? { ...act, boss: boss("Queen Maelis") } : act));
  const saga = sagaWithOpeningAct(parseSagaPlanJson(text(own), standard), parseOpeningActJson(text({ beats: beatsOf(1, 1, "Captain Alder"), events: [] })), standard);
  assert.equal(courseFromCheck(saga, check), "overtaken");
  assert.equal(courseFromCheck({ ...saga, villain: quest.villainFell(saga.villain) }, check), "concluded", "a successor has none of their own: a table that beat both has ended it");

  // The plan written again after that fall, by a planner that keeps the dead
  // queen, or says nothing of who the story is against now.
  const rewritten = (more) => parseReplotJson(text({ stakes: "The court goes on.", actPlan: own.actPlan.slice(1), finale: "The throne is empty.", finaleBoss: boss("Queen Maelis"), keepEvents: [], newCast: [], ...more }), 4);
  for (const more of [{}, { antagonist: "Queen Maelis, who wants the crown still" }]) {
    const turned = applyReplot(saga, rewritten(more), 3, true);
    assert.equal(turned.villain.name, "Chancellor Orrin", "the one named to follow takes the plan up");
    assert.match(turned.antagonist, /^Chancellor Orrin: /);
    assert.equal(turned.saga.finaleBoss.name, "Chancellor Orrin", "and is who it ends on");
    assert.equal(turned.saga.sketches.at(-1).boss.name, "Chancellor Orrin");
    assert.match(quest.beatenProblems(saga, more.antagonist ?? saga.antagonist, boss("Queen Maelis"))[0], /^Queen Maelis has been beaten.* Chancellor Orrin takes the plan up/);
  }
  assert.equal(applyReplot(saga, rewritten({}), 3).villain.name, "Queen Maelis", "a villain still at large stays the villain of a plan written again");
  const avenger = "Chancellor Orrin, who would avenge Queen Maelis";
  assert.deepEqual(quest.beatenProblems(saga, avenger, boss("Chancellor Orrin")), []);
  assert.equal(applyReplot(saga, rewritten({ antagonist: avenger }), 3, true).antagonist, avenger, "a planner that wrote them is taken at its word");
  assert.equal(applyReplot(partOne(), rewritten({}), 3, true).villain.name, "Queen Maelis", "a part's beaten lieutenant is not the villain behind it");

  // The villain of a quest killed three parts early.
  const arc = partOne();
  assert.deepEqual(fallenBosses(arc, ["Queen Maelis"]).map((entry) => entry.villain), [true]);
  assert.equal(questVillainFell(arc, ["Grave robber"]), arc);
  assert.equal(questVillainFell(arc, ["Queen Maelis"]).villain.name, "Chancellor Orrin");

  // The refresh's skips: a whole act called moot on nothing.
  const begun = completeBeat(arc, 1).arc;
  assert.deepEqual(skipsAllowed(begun, [2, 3, 4, 5], 1), [2, 3, 4], "the act's climax stays to be played");
  assert.deepEqual(skipsAllowed(begun, [2, 3], 1), [2, 3]);
  // An act half played, or three chapters long, was let go with its goal still
  // to reach (full campaign of 2027-01-01): its last beat waits for its steps.
  const half = [2, 3].reduce((at, beat) => completeBeat(at, beat).arc, begun);
  assert.deepEqual(skipsAllowed(begun, [2, 3, 4, 5], 3), [2, 3, 4], "the act's goal is open");
  assert.deepEqual(skipsAllowed(half, [4, 5], 1), [4]);
  const reached = (from) => ({ ...from, beats: from.beats.map((beat, at) => (at === 4 ? { ...beat, waypoints: beat.waypoints.map((step) => ({ ...step, done: true })) } : beat)) });
  assert.deepEqual(skipsAllowed(reached(begun), [2, 3, 4, 5], 3), [2, 3, 4, 5], "an act told over three chapters may be let go once its goal is reached");
  assert.deepEqual(skipsAllowed(reached(half), [4, 5], 1), [4, 5], "or one the table played most of");

  // Beats with nothing to show closed on the GM's word, and thin acts were taken as they came.
  const facts = { heroes: [], gone: [], held: [], company: [], fights: true, language: "english" };
  const bare = normalizeStoryArc({ premise: "p", beats: [{ text: "The mill burns", act: 1, status: "active" }, { text: "A storyboard's own beat", act: 1, status: "pending", cardId: "card-1" }] });
  const gated = repairPlannedBeats(bare, facts);
  assert.deepEqual(gated.beats[0].waypoints, [{ kind: "narrative", text: "The mill burns", done: false }]);
  assert.equal(gated.beats[1].waypoints, undefined, "a beat a person wrote is theirs");
  assert.match(actPlanProblems(beatsOf(1, 1, "x").slice(0, 2), facts, epic)[0], /The act has 2 beats\. Write 5 to 7\./);
  const oneFight = beatsOf(1, 1, "x").map((beat, index) => (index === 2 ? { ...beat, waypoints: [step("place", "the wood")] } : beat));
  assert.match(actPlanProblems(oneFight, facts, epic)[0], /^Only one beat of the act has a fight step/);
  assert.deepEqual(actPlanProblems(oneFight, { ...facts, fights: false }, epic), [], "a table that asked for few fights is let be");
  assert.match(sagaPlanProblems(parseSagaPlanJson(text({ ...own, actPlan: own.actPlan.slice(2) }), standard), standard.minActs)[0], /The plan has 3 acts\. Write at least 5/);
  ok("an act or a story ends on what was played: not on a bare word, a skipped act, a beat with no steps or a plan too short");
}

// ---- pure: an act's own side quest ---------------------------------------------------------
{
  const arc = finishAct(partOne());
  const side = { name: "The Ferry Debt", goal: "Pay what the ferryman owes", hook: "The lender serves the queen", beats: ["Find the lender"] };
  const taken = applyActDetail(arc, detailOf(1, 2, 5, { sideQuest: side }));
  const joined = taken.subArcs.find((thread) => thread.name === side.name);
  assert.equal(joined.status, "active");
  const spoiled = applyActDetail(arc, detailOf(1, 2, 5, { sideQuest: { ...side, goal: "Find the tomb of Captain Dogwood" } }));
  const held = holdSpoilerThreads(spoiled, "", new Set([spoiled.subArcs.at(-1).id]));
  assert.deepEqual(held.subArcs.at(-1).heldFor, ["captain dogwood", "dogwood"], "one that names a later act's boss waits off the log");
  assert.equal(held.subArcs[0].status, "active");

  // The cast of a long campaign: the thirteenth person joins, and the people of the act in play are the ones shown.
  let crowd = taken;
  for (let index = 0; index < 14; index += 1) {
    crowd = arcLogic.applyArcDelta(crowd, arcLogic.parseArcDeltaJson(text({ newCast: [{ name: `Pilgrim ${WORDS[index]}son`, role: "pilgrim", agenda: "walk on" }] })));
  }
  assert.ok(crowd.cast.length <= 12);
  assert.ok(crowd.cast.some((npc) => npc.name === "Pilgrim Oakson"), "the latest is in the cast");
  assert.match(renderArcForPrompt(crowd), /^- Pilgrim Oakson/m, "and in front of the GM");
  ok("an act brings a side quest that spoils nothing, and a long campaign's new people are taken in");
}

// ---- a scripted model --------------------------------------------------------------------------
const requests = [];
const script = { part: 1, act: 1, revisions: 0, heroVillain: false };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    if (!req.url.endsWith("/chat/completions")) {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    const system = String(body.messages?.[0]?.content ?? "");
    const user = String(body.messages?.[1]?.content ?? "");
    const kinds = [
      ["You plan the main quest", "outline"],
      ["has just finished one part", "revision"],
      ["You plan one part of the secret main quest", "part"],
      ["writing the opening act", "opening"],
      ["has finished the current act", "detail"],
      ["Plot the SEQUEL saga", "sequel"],
      ["checking the secret story plan", "course"],
      ["maintain the AI GM's secret story arc", "refresh"],
      ["closing a chapter", "chapter"],
      ["closing an act", "recap"],
    ];
    const kind = kinds.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, system, user, size: system.length + user.length });
    const sizeAsked = Number(system.match(/actPlan: exactly (\d+) acts/)?.[1] ?? 5);
    const replies = {
      outline: () => (script.heroVillain && !user.includes("is a player's hero") ? { ...OUTLINE, villain: { ...VILLAIN, name: "Bram" } } : OUTLINE),
      revision: () => ({ villain: VILLAIN, stakes: OUTLINE.stakes, parts: PARTS.slice(script.part - 1), finale: OUTLINE.finale, finaleBoss: OUTLINE.finaleBoss }),
      part: () => {
        const plan = partPlan(script.part, sizeAsked);
        return { ...plan, subArcs: [...plan.subArcs, { name: `The ${plan.finaleBoss.name} Matter`, goal: `Find out what ${plan.finaleBoss.name} is hiding`, hook: "", beats: ["Ask around"] }] };
      },
      opening: () => ({ beats: beatsOf(script.part, 1, foeOf(script.part, 1, 9)), events: [] }),
      detail: () => ({ beats: beatsOf(script.part, script.act, foeOf(script.part, script.act, script.acts)), title: `At ${word(script.part, script.act)}`, milestone: `${word(script.part, script.act)} is freed`, finale: "On.", bossEvent: null, newEvents: [], newCast: [], sideQuest: null }),
      course: () => ({ antagonist: "at large", stakes: "open", acts: [], note: "" }),
      refresh: () => ({}),
      chapter: () => ({ title: "On the road", summary: "The party went on.", highlights: ["The party went on."], facts: [] }),
      recap: () => ({ title: "Freed", recap: "You freed the hold." }),
      sequel: () => ({}),
      other: () => ({}),
    };
    const content = text(replies[kind]());
    if (body.stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${text({ choices: [{ index: 0, delta: { content }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${text({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings, allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { createSheet, getSheetById } = await import("../src/lib/db/sheets.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { listQuests } = await import("../src/lib/db/quests.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { insertCampaignMessage, listMessagesPage } = await import("../src/lib/db/messages.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { maybeCloseChapter } = await import("../src/lib/dm/chapter-close.ts");
const { chapterUpkeepSettled } = await import("../src/lib/dm/chapter-upkeep.ts");
const { generateStoryArc } = await import("../src/lib/dm/arc.ts");
const { levelForXp } = await import("../src/lib/srd/index.ts");

try {
  const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
  const campaign = createCampaign(lead.id, { title: "A long road", description: "The graves of a quiet town stand open.", theme: "a cold valley", maxPlayers: 2, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false, campaignLength: "epic" } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${server.address().port}/v1`, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const sheet = createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Bram", race: "human", class: "fighter", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 }, maxHp: 12, ac: 16,
    hitDice: { die: "d10", total: 1, spent: 0 },
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], languages: ["common"], tools: [], armor: [], weapons: [] },
  }));
  ensureOpenChapter(campaign.id);
  const arcNow = () => getCampaignById(campaign.id).storyArc;
  const sent = (kind) => requests.filter((request) => request.kind === kind);
  const play = (lines) => {
    for (let index = 0; index < lines; index += 1) {
      const gm = index % 2 === 1;
      insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: gm ? "dm" : "player", userId: gm ? null : lead.id, characterId: gm ? null : sheet.id, content: gm ? "The road goes on under a grey sky." : "We go on." });
    }
  };

  const { insertFaction } = await import("../src/lib/db/factions.ts");
  const { updateWorldEntity } = await import("../src/lib/db/world-forge.ts");
  insertFaction(campaign.id, { name: "The Salt League", goal: "Hold the passes" });
  insertFaction(campaign.id, { name: "The Pale Hand", goal: "Wake the queen", hidden: true });
  const gone = insertFaction(campaign.id, { name: "The Old Watch", goal: "Guard the graves" });
  assert.ok(!updateWorldEntity(campaign.id, `faction:${gone.id}`, { canon: "retired" }).error);

  // What bears out a group's defeat: the end of whoever leads it.
  const { courseProof } = await import("../src/lib/dm/course-proof.ts");
  const { setNpcState, upsertNpc } = await import("../src/lib/db/npcs.ts");
  const table = createCampaign(lead.id, { title: "Ash", description: "", theme: "", maxPlayers: 2, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false } });
  const concord = quest.normalizeVillain({ ...VILLAIN, name: "Ashen Concord", kind: "group", face: "Mother Sable" });
  const against = normalizeStoryArc({ ...partOne(), mainQuest: null, villain: concord, antagonist: quest.villainLine(concord) });
  const dies = (name) => {
    const npc = upsertNpc({ campaignId: table.id, name });
    setNpcState(npc.id, { ...npc.state, condition: "dead" });
  };
  const proved = () => courseProof(getCampaignById(table.id), against, []).antagonist("");
  dies("Ashen Concord Acolyte");
  assert.equal(proved(), false, "an acolyte's death does not prove the group beaten");
  dies("Mother Sable");
  assert.equal(proved(), true, "its leader's does");
  ok("a group is beaten with whoever leads it, and not with one of its servants");

  // A planner that makes a villain of the players' own hero is asked again.
  script.heroVillain = true;
  await generateStoryArc(campaign.id);
  assert.match(sent("outline")[0].user, /Factions of this world, by their exact names: (?=.*The Salt League \(Hold the passes\))(?=.*The Pale Hand \(the party has not heard of it; Wake the queen\))/);
  assert.doesNotMatch(sent("outline")[0].user, /The Old Watch/, "a faction its author retired is offered as a villain");
  ok("the planner is offered the world's factions by name, told which the party has not heard of, and none that is retired");
  assert.equal(sent("outline").length, 2);
  assert.equal(arcNow().villain.name, "Queen Maelis");
  ok("a player's hero is never the villain");
  script.heroVillain = false;
  requests.length = 0;
  await generateStoryArc(campaign.id, { force: true });
  assert.deepEqual(["outline", "part", "opening"].map((kind) => sent(kind).length), [1, 1, 1], "an outline, then its first part, then act 1: nothing asked twice");
  assert.match(sent("part")[0].user, /Plan part 1, "The Empty Graves", and nothing of the others: exactly 5 acts/);
  assert.equal(arcNow().mainQuest.parts.length, 4);
  ok("an epic campaign begins as the outline of one quest, its first part and its first act");

  let acts = 0;
  const sizes = [];
  for (let guard = 0; guard < 40 && !storyRests(arcNow()); guard += 1) {
    const arc = arcNow();
    acts += 1;
    sizes.push(renderArcForPrompt(arc).length);
    const lastOfPart = arc.acts === arc.saga.plannedActs;
    if (!lastOfPart) {
      script.act = arc.acts + 1;
      script.acts = arc.saga.plannedActs;
    } else {
      script.part = Math.min(4, quest.partNow(arc.mainQuest).part + 1);
    }
    setStoryArc(campaign.id, finishAct(arc));
    play(20);
    await maybeCloseChapter(campaign.id, { beatCompleted: true, beatGated: true, manual: true });
    await chapterUpkeepSettled(campaign.id);
    const next = arcNow();
    if (lastOfPart && quest.partsAhead(arc).length) {
      assert.equal(next.saga.rest, undefined, "no part's end asks the lead whether the story should stop");
      assert.equal(quest.partNow(next.mainQuest).part, script.part, `part ${script.part} begins at that close`);
      assert.equal(arcExhausted(next), false, "with a scene to play toward");
      assert.equal(next.villain.name, "Queen Maelis", "against the same villain");
      const log = listQuests(campaign.id).filter((entry) => entry.status !== "hidden").map((entry) => `${entry.title} ${text(entry)}`).join("\n");
      assert.ok(log.includes(`The ${word(script.part, 1)} Letter`), "its opening quest is on the party's log");
      assert.ok(!log.includes(PARTS[script.part - 1].boss.name), "and one that names whom the part ends on is not");
    }
    // The player levels up from the sheet when the act pays for it.
    const level = levelForXp(getSheetById(sheet.id).xp);
    getDatabase().prepare("UPDATE character_sheets SET level = ? WHERE id = ?").run(level, sheet.id);
  }
  assert.equal(acts, 19, "nineteen acts");
  assert.equal(getSheetById(sheet.id).level, 20, "from level 1 to level 20");
  assert.equal(storyRests(arcNow()), true, "and the story rests when the villain's own part is over, not before");
  assert.equal(arcNow().saga.sagaIndex, 4);
  assert.equal(sent("revision").length, 3, "what was left of the quest was written again after each part but the last");
  assert.equal(sent("sequel").length, 0);
  assert.ok(Math.max(...sizes) < sizes[0] * 1.3, `the GM reads as much of the plan in act 19 as in act 1 (${Math.min(...sizes)} to ${Math.max(...sizes)} characters)`);
  const told = listMessagesPage(campaign.id, 0, 2_000).filter((message) => message.authorType === "system").map((message) => message.content).join("\n");
  assert.match(told, /and with it part 1 of 4 of "The Unburied Crown": "The Empty Graves"/);
  assert.match(told, /begins: part 2 of 4 of "The Unburied Crown", "The Sealed River"/);
  assert.match(told, /and with it the saga of "The Winter Crown"/);
  ok(`an epic campaign played from act 1 to act 19: level 1 to 20, four parts, one villain, one ending`);
  console.log(`test-main-quest: ${passed} checks passed`);
} finally {
  server.close();
  removeTempDir(dir);
}
