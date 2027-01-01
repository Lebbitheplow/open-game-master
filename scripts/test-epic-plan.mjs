// A plan worth an epic: what the planners of a long campaign are held to, and
// what the server puts right when they do not hold to it. The sentences are
// those of an epic run played over three acts (arc run 2027-01-01), where an
// act without a fight was kept over one with three, a woman kept for the last
// part sat in the first scene, and a hero's sister was planned as somebody
// else's daughter.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { renderArcPrompt, normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { actPlanProblems, betterDraft, planWeight, repairPlannedBeats, stepFault, withActDanger, withoutKept } = await import("../src/lib/dm/arc-plan-check.ts");
const { callsPerson, samePerson } = await import("../src/lib/dm/person-name-logic.ts");
const { keptOnStage, keptPeople } = await import("../src/lib/dm/plan-people-logic.ts");
const { keptForNote, keptMark } = await import("../src/lib/dm/arc-secrets-logic.ts");

const ok = (what) => console.log(`ok  ${what}`);
const step = (kind, text) => ({ kind, text, done: false });
const planned = (text, ...waypoints) => ({ text, waypoints });
const boss = (name, detail = "", kind = "humanoid") => ({ name, detail, kind });

const facts = (more = {}) => ({ heroes: ["Hedda Karrow", "Fen Oakapple", "Vesper Ilmarin", "Jory Quill"], gone: [], held: [], company: [], fights: true, kept: [], language: "english", ...more });

// The outline of the run: one woman is the last part's boss.
const QUEST = {
  title: "The Chart and the Tide",
  stakes: "",
  finale: "",
  finaleBoss: boss("Muriella Lightfoot"),
  parts: [
    { part: 1, title: "The Ferry to Candlewick", goal: "Find out what vanished", boss: boss("Harbourmaster Teague"), acts: 5, status: "now" },
    { part: 2, title: "The Feast of the Keel", goal: "Understand the burning", boss: boss("The Salt-Singers of Threepenny"), acts: 5, status: "ahead" },
    { part: 3, title: "Amberley Stair", goal: "Get her to come down", boss: boss("The Keeper of the Narrows", "", "monstrosity"), acts: 5, status: "ahead" },
    { part: 4, title: "The Island That Asked", goal: "Ask it to return", boss: boss("Muriella Lightfoot"), acts: 5, status: "ahead" },
  ],
};
const sketch = (act, name, place) => ({ act, title: `Act ${act}`, place, milestone: `Act ${act} is settled`, boss: name ? boss(name) : null, allies: [], hooks: [], status: act === 1 ? "detailed" : "sketch" });
const SKETCHES = [sketch(1, null, "The night ferry crossing"), sketch(2, "Grim Halric", "Candlewick's lower town"), sketch(3, null, "The poor quarter"), sketch(4, "The Plate-Thief", "The custom-house archive"), sketch(5, "Harbourmaster Teague", "The harbourmaster's hall")];
const FERRY = [
  planned(
    "The ferry cabin holds new orders and a bone-setter who clutches a bundle of dried sea-rope that never leaves her waist.",
    step("place", "Night ferry cabin crossing the channel to Candlewick"),
    step("npc", "Muriella Lightfoot, a bone-setter from Threepenny who boarded the same ferry"),
    step("item", "Muriella's bundle of dried sea-rope tied around her waist"),
  ),
  planned("The harbour is sealed.", step("place", "Candlewick quay with red harbour lights"), step("fight", "Corporal Brand of the Candlewick harbour guard")),
  planned("The lower town goes quiet after dark.", step("place", "A lane in the lower town"), step("fight", "Dockside men in harbour colours")),
];
const MEETING = { kind: "npc_encounter", name: "Muriella Lightfoot", detail: "A bone-setter from Threepenny who boarded the same ferry", trigger: "The party shares the cabin with her", actHint: 1 };
const arcOf = (more = {}) =>
  normalizeStoryArc({
    version: 3,
    premise: "Places vanish from every chart.",
    stakes: "War.",
    antagonist: "Harbourmaster Teague of Candlewick, who hanged a man for a song",
    villain: { name: "The Tide-Singers of Eelpie", kind: "group", face: "", goal: "Keep what asked to be let go", reason: "The sea remembers", steps: ["Gullsay hides"], successor: "Muriella Lightfoot" },
    mainQuest: QUEST,
    beats: FERRY.map((entry, index) => ({ ...entry, act: 1, status: index ? "pending" : "active" })),
    acts: 1,
    finale: "",
    saga: { title: "The Ferry", plannedActs: 5, sketches: SKETCHES, finaleBoss: boss("Harbourmaster Teague"), sagaIndex: 1, priorSagas: [] },
    cast: [
      { id: "np1", name: "Muriella Lightfoot", role: "Bone-setter from Threepenny", agenda: "Find out why Gullsay vanished", stance: "neutral", status: "active" },
      { id: "np2", name: "Dock-Reeve Oswin Pike", role: "Takes the tolls twice", agenda: "Keep his purse", stance: "enemy", status: "active" },
    ],
    events: [{ id: "ev1", ...MEETING, status: "pending" }],
    subArcs: [],
    ...more,
  });

// ---- whose name a line says ----------------------------------------------------------------
{
  assert.equal(callsPerson("Muriella, still on the rail", "Muriella Lightfoot"), true, "a plan shortens a name");
  assert.equal(callsPerson("Old Muriella", "Muriella Lightfoot"), true);
  assert.equal(callsPerson("Muriella's bundle of dried sea-rope", "Muriella Lightfoot"), false, "what is hers is not her");
  assert.equal(callsPerson("Muriella Crane", "Muriella Lightfoot"), false, "another family's");
  assert.equal(callsPerson("Harbourmaster Corl of Saltmere", "Harbourmaster Teague"), false, "the same office, another man");
  assert.equal(callsPerson("Harbourmaster Teague himself", "Harbourmaster Teague"), true);
  assert.equal(callsPerson("the grey coat on the stair", "The Grey Coat"), true);
  assert.equal(callsPerson("The Grey Ferryman", "The Grey Coat"), false);
  assert.equal(callsPerson("灯の番人", "灯の番人"), true, "a script without capitals is read by the whole name");
  assert.equal(samePerson("Muriella", "Muriella Lightfoot"), true);
  ok("a line is about somebody when it calls them by name, and not when it shares a word with them");
}

// ---- #31: somebody kept for later is on no stage before it ---------------------------------
{
  const arc = arcOf();
  const plan = { ...arc.saga, villain: arc.villain, mainQuest: arc.mainQuest };
  const kept = keptPeople(plan, 1);
  assert.deepEqual(kept.map((one) => [one.name, one.until]), [
    ["Grim Halric", "act 2"],
    ["The Plate-Thief", "act 4"],
    ["Harbourmaster Teague", "act 5"],
    ["The Salt-Singers of Threepenny", "part 2 of the main quest"],
    ["The Keeper of the Narrows", "part 3 of the main quest"],
    ["Muriella Lightfoot", "part 4 of the main quest"],
  ]);
  assert.ok(!keptPeople(plan, 1, ["Muriella Lightfoot"]).some((one) => one.name.startsWith("Muriella")), "nobody the table has met is kept from it");
  assert.ok(!keptPeople(plan, 2).some((one) => one.name === "Grim Halric"), "an act's own boss is that act's to meet");

  const known = facts({ kept });
  assert.equal(stepFault(FERRY[0].waypoints[1], known), "kept");
  assert.equal(stepFault(step("fight", "Grim Halric and his dockers"), known), "kept");
  assert.equal(stepFault(FERRY[0].waypoints[2], known), null, "a trace of them may be found");
  assert.equal(stepFault(step("narrative", "Muriella's name stands in the passenger book"), known), null, "and their name heard");
  assert.equal(stepFault(FERRY[1].waypoints[1], known), null);
  const problems = actPlanProblems(FERRY, known, { minBeats: 3, minFights: 2, events: [MEETING], act: 1 });
  assert.equal(problems.length, 2, problems.join(" | "));
  assert.match(problems[0], /Muriella Lightfoot, a bone-setter.*brings on somebody the plan keeps for later/);
  assert.match(problems[1], /The event "Muriella Lightfoot".*waits for part 4 of the main quest/);
  assert.equal(keptOnStage({ ...MEETING, kind: "discovery" }, kept, 1), undefined, "a find that speaks of them is no meeting");
  assert.equal(keptOnStage({ kind: "ally", name: "Halric turns", detail: "Grim Halric comes over", actHint: 2 }, kept, 1), undefined, "nor is one planned for their own act");

  const settled = withoutKept(repairPlannedBeats(arc, known, 1), known, 1);
  assert.deepEqual(settled.beats[0].waypoints.map((entry) => entry.kind), ["place", "item"]);
  assert.deepEqual(settled.events, []);
  assert.deepEqual(settled.cast.map((npc) => npc.name), ["Dock-Reeve Oswin Pike"], "a later part's people are not this part's cast");
  ok("whoever a later act or part ends on is in no step, meeting or cast list before it, even after a planner kept them in");

  // The GM never reads both orders. On this old plan she is on stage in the act in play.
  const both = renderArcPrompt(arc, undefined, { play: { met: [] } }).text;
  assert.match(both, /^- Muriella Lightfoot \(MET; who they really are stays hidden until PART 4 OF THE MAIN QUEST\)/m);
  assert.match(keptForNote(arc, "Muriella Lightfoot"), /The party may meet them now\. Who they really are stays hidden until part 4/);
  assert.match(both, /^Antagonist \(KEEP FOR ACT 5: until then heard of, never met\): Harbourmaster Teague/m);
  // Off stage she is kept, until the table meets her all the same.
  const away = arcOf({ beats: FERRY.slice(1).map((entry, index) => ({ ...entry, act: 1, status: index ? "pending" : "active" })), events: [] });
  assert.deepEqual(keptMark(away, "Muriella Lightfoot"), { until: "part 4 of the main quest", met: false });
  assert.deepEqual(keptMark(away, "Muriella"), { until: "part 4 of the main quest", met: false });
  assert.deepEqual(keptMark(away, "Muriella Lightfoot", ["Muriella Lightfoot"]), { until: "part 4 of the main quest", met: true });
  assert.match(keptForNote(away, "Muriella Lightfoot"), /The plan keeps them for part 4 of the main quest: until then/);
  // A sign of the villain by name is no meeting, and lifts nothing.
  const sign = arcOf({ beats: [{ text: "A poster bears Teague's seal and Harbourmaster Teague's name.", act: 1, status: "active", waypoints: [step("place", "The quay")] }, { text: "The lower town", act: 1, status: "pending" }], events: [] });
  assert.deepEqual(keptMark(sign, "Harbourmaster Teague"), { until: "act 5", met: false });
  ok("the GM reads one order about them: keep them, or they are met and hide who they are");
}

// ---- #12: an act has real fights, and the better draft is kept -----------------------------
{
  // Act III of the run, both drafts, with what the facts of that day found wrong.
  const company = facts({ company: ["Mattis Rennick"] });
  const first = [
    planned("The party takes the Grey Passage south.", step("npc", "Mattis Rennick confirms the Grey Passage runs south"), step("place", "The tide-kept chain")),
    planned("A grey-coat cutter offers a fair price to turn back.", step("place", "The chain's third bell marker"), step("fight", "Grey-Coat Cutter Crew")),
    planned("The hearing turns violent.", step("npc", "Jory performs the song about Teague"), step("fight", "Rival Tide-Charmer Crew")),
    planned("A boarding party arrives from Candlewick.", step("place", "Threepenny's fog harbour"), step("fight", "Grey-Coat Boarding Party")),
  ];
  const second = [
    planned("The party finds Threepenny.", step("place", "Threepenny's lower harbour")),
    planned("Lobb Sedge calls the party into his net-loft.", step("npc", "Lobb Sedge, an older tide-charmer")),
    planned("Sela Crone's crew tries to seize the bundle.", step("fight", "Sela Crone's tide-charmer crew")),
    planned("Muriella has to choose.", step("npc", "Muriella Lightfoot, who must decide")),
  ];
  const size = { minBeats: 4, maxBeats: 7, minFights: 2 };
  const [one, two] = [actPlanProblems(first, company, size), actPlanProblems(second, company, size)];
  // "Jory performs" is written as a step to speak with a person, and as a script.
  assert.deepEqual([one.length, two.length], [2, 1], "the worse act has the fewer faults");
  assert.ok(planWeight(one) < planWeight(two));
  assert.equal(betterDraft(two, one), false, "three fights stand over one");
  assert.equal(betterDraft(one, two), true);
  assert.equal(betterDraft([], one), true);
  assert.equal(betterDraft(one, one), false, "the first is kept where the second is no better");
  // A fight about to be taken out is none the act has.
  assert.match(actPlanProblems([planned("A", step("fight", "Grim Halric")), planned("B", step("place", "B"))], facts({ gone: ["Grim Halric"] }), {}).join("|"), /The act has no fight step/);
  ok("of two drafts the better one is kept, not the one with the shorter list of faults");

  // One fight where the length asks for two: the plan's own enemy makes the second.
  const thin = arcOf({ beats: FERRY.slice(0, 2).concat([planned("Wendel Ash shows a stub.", step("npc", "Wendel Ash")), planned("The quay is left.", step("place", "The lower town"))]).map((entry, index) => ({ ...entry, act: 1, status: index ? "pending" : "active" })) });
  const kept = keptPeople({ ...thin.saga, villain: thin.villain, mainQuest: thin.mainQuest }, 1);
  const fights = (arc) => arc.beats.filter((beat) => beat.waypoints?.some((entry) => entry.kind === "fight")).length;
  const two2 = withActDanger(thin, facts({ kept }), 1, 2);
  assert.equal(fights(two2), 2);
  assert.deepEqual(two2.beats[2].waypoints.map((entry) => entry.text), ["Wendel Ash", "Dock-Reeve Oswin Pike"], "on the way there, neither first nor last");
  assert.equal(withActDanger(thin, facts({ kept, fights: false }), 1, 2), thin, "a table that asked for few fights is let be");
  assert.equal(withActDanger(thin, facts({ kept }), 1), thin, "and so is a short campaign's act with its one");
  // Nobody is invented: with no enemy in the plan, the act stays as written.
  const alone = { ...thin, cast: [], villain: undefined };
  assert.equal(withActDanger(alone, facts({ kept }), 1, 2), alone);
  ok("an act a fight short gets one against an enemy the plan already has");
}

console.log("\nAll epic plan checks passed.");
