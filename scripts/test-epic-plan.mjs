// A plan worth an epic: what the planners of a long campaign are held to, and
// what the server puts right when they do not hold to it. The sentences are
// those of an epic run played over three acts (arc run 2027-01-01), where an
// act without a fight was kept over one with three, a woman kept for the last
// part sat in the first scene, and a hero's sister was planned as somebody
// else's daughter.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { applyActDetail, applyArcDelta, applySagaChain, renderArcPrompt, normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { actPlanProblems, betterDraft, planWeight, repairPlannedBeats, stepFault, withActDanger, withoutKept } = await import("../src/lib/dm/arc-plan-check.ts");
const { callsPerson, samePerson } = await import("../src/lib/dm/person-name-logic.ts");
const { keptOnStage, keptPeople } = await import("../src/lib/dm/plan-people-logic.ts");
const { parseQuestOutline, questOutlineProblems, villainProblems, villainStep, withFace } = await import("../src/lib/dm/main-quest-logic.ts");
const { sameGoal } = await import("../src/lib/dm/quest-goal-logic.ts");
const { checkedFacts, hookProblems } = await import("../src/lib/dm/hero-facts-check.ts");
const { factsKey, heroTold } = await import("../src/lib/dm/hero-facts-logic.ts");
const { heroKin, kinLine, kinProblems } = await import("../src/lib/dm/hero-kin-logic.ts");
const { doubleQuestProblems, growthProblems, movedPeopleProblems } = await import("../src/lib/dm/act-ground-logic.ts");
const { keptForNote, keptMark } = await import("../src/lib/dm/arc-secrets-logic.ts");

const { applyReplot, enemyOfPart, lengthProfile, parseActDetailJson, parseArcDeltaJson, parseReplotJson, partEnemyProblems, parseOpeningActJson, parseSagaPlanJson, sagaWithOpeningAct } = await import("../src/lib/dm/arc-logic.ts");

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
  assert.match(both, /^- Muriella Lightfoot \(MAY BE MET; who they really are stays hidden until PART 4 OF THE MAIN QUEST\)/m);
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
  // Whom the act itself brought in, before the great name of the first act.
  const newcomer = { ...thin, cast: [...thin.cast, { id: "np9", name: "Siren Vell", role: "Wrecker", agenda: "", stance: "enemy", status: "active" }] };
  assert.ok(withActDanger(newcomer, facts({ kept }), 1, 2).beats[2].waypoints.some((entry) => entry.text === "Siren Vell"));
  // Nobody is invented: with no enemy in the plan, the act stays as written.
  const alone = { ...thin, cast: [], villain: undefined };
  assert.equal(withActDanger(alone, facts({ kept }), 1, 2), alone);
  ok("an act a fight short gets one against an enemy the plan already has");
}

// ---- #30: the villain is somebody, and does things somewhere -------------------------------
{
  // The outline of the run as it was written and kept.
  const outlineOf = (villain = {}) =>
    parseQuestOutline(
      JSON.stringify({
        title: "The Chart and the Tide",
        premise: "Every spring the charts have begun to lie.",
        stakes: "War over the vanished places.",
        villain: {
          name: "The Tide-Singers of Eelpie",
          kind: "group",
          face: "",
          goal: "Enforce the old rule",
          reason: "The sea remembers what is asked of it",
          steps: [
            "Gullsay has chosen to hide; the island will not return until Dorrit's own wish changes.",
            "The tide-notations Muriella carries are the key to the rule.",
            "Each harbourmaster who tries to force the island's return will fail.",
            "When the Houses meet to declare war, more will be lost to the sea that Gullsay chose.",
          ],
          successor: "Muriella Lightfoot",
          ...villain,
        },
        parts: [
          { title: "The Ferry to Candlewick", place: "The night ferry crossing and Candlewick harbour", goal: "Find out what vanished", boss: boss("Harbourmaster Teague") },
          { title: "The Feast of the Keel", place: "Saltmere, during its spring festival", goal: "Understand the burning", boss: boss("The Salt-Singers of Threepenny") },
          { title: "Amberley Stair", place: "The carved cliff-steps above the northern sea", goal: "Get her to come down", boss: boss("The Keeper of the Narrows", "", "monstrosity") },
          { title: "The Island That Asked", place: "The waters around Eelpie and the threshold where Gullsay surfaces", goal: "Ask it to return", boss: boss("Muriella Lightfoot") },
        ],
        finale: "The Tide-Singers demand that the island stay hidden.",
        finaleBoss: boss("Muriella Lightfoot"),
      }),
      [5, 5, 5, 4],
    );
  const written = outlineOf();
  const problems = questOutlineProblems(written, 4);
  assert.equal(problems.length, 2, problems.join(" | "));
  assert.match(problems[0], /is a group with nobody at its head/);
  assert.match(problems[1], /^No step of the villain's plan happens in "The night ferry crossing and Candlewick harbour", "Saltmere, during its spring festival", "The carved cliff-steps above the northern sea"\. A step is one thing/);
  // Written as it is now asked for.
  const deeds = ["The singers of Eelpie buy the charts out of Candlewick harbour", "They burn the last chart-ship at Saltmere", "They cut the carved cliff-steps above the northern sea", "They sing Gullsay under for good"];
  assert.deepEqual(questOutlineProblems(outlineOf({ face: "Mother Ysolde Reed", steps: deeds }), 4), []);
  assert.equal(planWeight([problems[1]]), 1, "a step without a place is asked about, and costs no better plan");

  // Nobody at its head after the second ask: the plan's own people.
  const led = withFace(written.villain, written.quest.finaleBoss);
  assert.deepEqual([led.face, led.successor], ["Muriella Lightfoot", undefined], "whom the quest ends on, who cannot follow themselves");
  assert.equal(withFace(written.villain, boss("The Tide-Singers of Eelpie")).face, "Muriella Lightfoot", "else whoever was to follow");
  assert.equal(withFace({ ...written.villain, successor: undefined }, null).face, undefined, "and nobody is invented");
  const person = { name: "Queen Maelis", kind: "person", goal: "a", reason: "b", steps: [] };
  assert.equal(withFace(person, boss("Sexton Grale")), person);

  // The steps of a single saga are spread over its acts as they always were.
  const saga = { finale: "Queen Maelis falls.", finaleBoss: null, sketches: [{ boss: null }] };
  assert.deepEqual(villainProblems({ ...person, steps: ["Threepenny's wells are fouled", "Her anger grows"] }, saga), []);
  // The step the GM is shown is the one where the story is.
  const arc = arcOf({ mainQuest: undefined, villain: { ...person, steps: ["The quay of the night ferry crossing is watched", "The poor quarter is shut off"] }, antagonist: "Queen Maelis, who wants the crown" });
  assert.match(villainStep(arc), /^The quay/);
  assert.match(villainStep(arc, 3), /^The poor quarter/);
  assert.match(villainStep(arc, 4), /^The poor quarter/, "where no step names the act's place, they are spread over the acts");
  assert.deepEqual(villainProblems({ ...person, steps: ["井戸に毒を入れる", "門を閉じる"] }, { ...saga, parts: [{ place: "" }] }), [], "a part that names no place is not asked for a step there");
  ok("a villain is somebody who can be met, and their plan happens where the party will be");
}

// ---- #33: a log a table can follow ---------------------------------------------------------
{
  const RUN = {
    nailed: { name: "What Nailed the Doors", goal: "Find out who nailed the customs house from the inside and what was sealed in the inner office beyond the dark door" },
    second: { name: "The Second Verse", goal: "Find out who nailed the customs house from the inside and what was sealed in the inner office beyond the dark door." },
    undoes: { name: "The Song That Undoes", goal: "Write the song that undoes what the first song about Teague cost, and look Tam Fennimore's mother in the eye" },
    mother: { name: "Tam's Mother's Song", goal: "Deliver the second verse to Tam Fennimore's mother and hear her say the hanged man was innocent" },
    whistled: { name: "The Song the Hanged Man Whistled", goal: "Reconstruct the second verse Jory never wrote down from the tide-charmers' memory of the song the hanged man was whistling" },
    bells: { name: "The Tide-Bells", goal: "Find out where Teague's men shipped the tide-bells and what they are used for on the Grey Passage." },
    cargo: { name: "The Grey Coat's Cargo", goal: "Board the Grey Passage and recover the survey pages, ledger, and sleeping crew before the cargo is moved or destroyed" },
    vanished: { name: "The Vanished Places", goal: "Find out what happened to the islands, sandbanks and lighthouses that have disappeared from every chart" },
    mark: { name: "The Tide-Kept Mark", goal: "Follow the labourer in the clay-spatched coat ashore to learn what the tide-kept mark means and why the bells ring with the chain at a different time than the honest chart shows" },
  };
  const same = (a, b) => sameGoal(a, b, "english");
  assert.ok(same(RUN.nailed, RUN.second), "one locked door under two names");
  assert.ok(same(RUN.undoes, RUN.mother), "one song owed to one mother");
  for (const [a, b] of [["bells", "cargo"], ["nailed", "vanished"], ["bells", "mark"], ["second", "whistled"], ["undoes", "vanished"], ["cargo", "mark"]]) {
    assert.ok(!same(RUN[a], RUN[b]), `${a} and ${b} are two quests`);
  }
  assert.ok(sameGoal({ name: "Das Lied der Mutter", goal: "Bringt der Mutter von Tam die zweite Strophe des Liedes" }, { name: "Die zweite Strophe", goal: "Die zweite Strophe des Liedes zur Mutter von Tam bringen" }, "german"), "read in the table's own language");

  const thread = (id, quest, status = "active") => ({ id, ...quest, hook: "", beats: [], status });
  const arc = arcOf({ subArcs: [thread("sa1", RUN.nailed), thread("sa2", RUN.undoes)] });
  const delta = (...newSubArcs) => ({ beatsDone: [], beatsSkipped: [], beatAnnotations: [], activeBeat: null, subArcUpdates: [], newSubArcs: newSubArcs.map((quest) => ({ ...quest, hook: "", beats: [] })), eventsFired: [], eventsDropped: [], newEvents: [], castUpdates: [], newCast: [] });
  const names = (next) => next.subArcs.map((subArc) => subArc.name);
  assert.deepEqual(names(applyArcDelta(arc, delta(RUN.second, RUN.bells), same)), ["What Nailed the Doors", "The Song That Undoes", "The Tide-Bells"], "a second name for an open quest opens nothing");
  const settled = arcOf({ subArcs: [thread("sa1", RUN.nailed, "resolved"), thread("sa2", RUN.undoes)] });
  assert.ok(names(applyArcDelta(settled, delta(RUN.second), same)).includes("The Second Verse"), "one that is over may come back");
  const full = arcOf({ subArcs: [thread("sa1", RUN.nailed), thread("sa2", RUN.undoes), thread("sa3", RUN.bells), thread("sa4", RUN.vanished)] });
  assert.equal(applyArcDelta(full, delta(RUN.mark, RUN.cargo), same).subArcs.length, 4, "four are open: a fifth waits");
  const closing = { ...delta(RUN.mark, RUN.cargo), subArcUpdates: [{ id: "sa1", status: "resolved", resolution: "Brand did" }] };
  assert.deepEqual(applyArcDelta(full, closing, same).subArcs.filter((subArc) => subArc.status === "active").length, 4, "until one is settled");

  const act = (sideQuest) => ({ beats: ["a", "b"], finale: "", bossEvent: null, newEvents: [], newCast: [], sideQuest: { ...sideQuest, hook: "", beats: [] } });
  assert.deepEqual(names(applyActDetail(arc, act(RUN.mother), same)), ["What Nailed the Doors", "The Song That Undoes"]);
  assert.deepEqual(names(applyActDetail(arc, act(RUN.cargo), same)).at(-1), "The Grey Coat's Cargo");
  assert.match(doubleQuestProblems(RUN.mother, arc.subArcs, same)[0], /^The side quest "Tam's Mother's Song" asks for what "The Song That Undoes" asks, which is a quest the party has open already\./);
  assert.deepEqual(doubleQuestProblems(RUN.cargo, arc.subArcs, same), []);

  // The next part of the quest: what is open stays open, under its own id.
  const part = arcOf({ subArcs: [thread("sa1", RUN.cargo), thread("sa2", RUN.mother), thread("sa3", RUN.mark), thread("sa4", RUN.whistled)] });
  const chained = applySagaChain(arc, part, "", same);
  assert.deepEqual(chained.subArcs.map((subArc) => [subArc.id, subArc.name]), [["sa3", "The Grey Coat's Cargo"], ["sa1", "What Nailed the Doors"], ["sa2", "The Song That Undoes"], ["sa4", "The Tide-Kept Mark"]]);
  const crowded = applySagaChain(arcOf({ subArcs: [...full.subArcs, thread("sa5", RUN.whistled)] }), part, "", same);
  assert.deepEqual(names(crowded), ["The Grey Coat's Cargo", "What Nailed the Doors", "The Song That Undoes", "The Tide-Bells", "The Vanished Places", "The Song the Hanged Man Whistled"], "five open ones are kept, and the new story brings one");
  ok("the party never has two quests for one thing, nor more of them than a table can follow");
}

// ---- #33: an act grows out of what was played ----------------------------------------------
{
  const person = (name, more = {}) => ({ name, aliases: [], gender: "", note: "", attitude: "friendly", location: "", dead: false, withParty: false, captive: false, ...more });
  const MAREN = person("Maren Vess", { note: "Apothecary who sells blue cure-water against the salt-rot", location: "The Middle Terrace, Threepenny" });
  const WENDEL = person("Wendel Ash", { note: "Retired chart-keeper of thirty-one years", withParty: true, location: "The Spring's Run" });
  const MATTIS = person("Mattis Rennick", { withParty: true, captive: true });
  // Act IV of the run, as it was planned.
  const act = [
    planned("The party returns to Candlewick with spring-chamber proof in hand, and Hedda's old guard contacts reveal that Teague has placed a bounty on anyone carrying Threepenny notation south.", step("place", "The lower town taverns and back lanes near the old guard quarter")),
    planned("A contact in the physician quarter reveals that Sable Cray is hiding in the poor quarter.", step("place", "The physician hall or a cure-water woman's shop in the poor quarter"), step("npc", "Maren Vess, the apothecary who sells blue cure-water against the salt-rot")),
  ];
  const PLACE = "Candlewick's physician hall and the poor quarter";
  assert.match(growthProblems(act, [MAREN, WENDEL, MATTIS])[0], /^The party comes into this act with Wendel Ash, Mattis Rennick \(their prisoner\), and no beat has anything for them\./);
  assert.deepEqual(growthProblems([...act, planned("Wendel reads the plates at the custom-house")], [WENDEL, MATTIS]), []);
  assert.deepEqual(growthProblems(act, [MAREN]), [], "a party that goes alone is asked for nobody");
  const moved = movedPeopleProblems(act, [MAREN, WENDEL], PLACE);
  assert.equal(moved.length, 1);
  assert.match(moved[0], /^Beat 2 meets Maren Vess, who is at The Middle Terrace, Threepenny, and this act is set in Candlewick's physician hall and the poor quarter\./);
  assert.deepEqual(movedPeopleProblems([planned("They sail back to Threepenny", step("npc", "Maren Vess"))], [MAREN], PLACE), [], "the beat goes where she is");
  assert.deepEqual(movedPeopleProblems(act, [MAREN], "The terraces of Threepenny"), [], "the act is set where she lives");
  assert.deepEqual(movedPeopleProblems(act, [{ ...MAREN, attitude: "hostile" }], PLACE), [], "an enemy goes where they like");
  assert.deepEqual(movedPeopleProblems(act, [{ ...MAREN, location: "" }], PLACE), []);
  assert.equal(planWeight([...moved, ...growthProblems(act, [WENDEL])]), 2, "asked about once, and no reason to take a worse act");
  ok("a new act has something for whoever came along, and meets people where they live");
}

// ---- #34: a backstory is told as it happened -----------------------------------------------
{
  const HEDDA = { name: "Hedda Karrow", told: "Hedda was a sergeant of the Candlewick harbour guard. She refused an order to fire on a grain boat and was put off the roll the same night. The boat sank anyway." };
  const VESPER = { name: "Vesper Ilmarin", told: "Vesper sold shares in ships that did not exist until one of the ships came into port. Its crew knew her name and thanked her for the voyage." };
  const hooked = (text) => hookProblems([{ act: 2, text }], [HEDDA, VESPER], "english");
  assert.match(hooked("Vesper recognises Teague's seal on forged shipping passes she once sold shares against")[0], /^Act 2's hook ".*" tells Vesper Ilmarin's past otherwise than it is: Vesper sold shares in ships that did not exist/);
  for (const hook of [
    "Vesper realises the ships she sold shares in were bought with Teague's chart-plates",
    "Hedda gets the order \u2014 the voice that told her to fire \u2014 named in his own defence",
    "Hedda's old sergeant's instincts spot the harbour guard's new orders posted inside the ferry cabin",
    "Vesper's eye for forged documents spots the ledger's true entries hidden beneath plausible ones",
    "The harbour bell rings at the turn of the tide",
  ]) {
    assert.deepEqual(hooked(hook), [], hook);
  }
  // The live run of 2027-01-01: "still" puts nothing into the fact.
  const JORYS = { name: "Jory Quill", told: "Jory wrote a mocking song about Harbourmaster Teague and it was sung in forty taverns. Teague hanged a man who was only whistling it." };
  for (const hook of ["Jory's mocking song about Harbourmaster Teague is still sung by a whistler in a corner of the ferry station"]) {
    assert.deepEqual(hookProblems([{ act: 1, text: hook }], [JORYS], "english"), [], hook);
  }
  for (const hook of [
    "Hedda's old order to fire is known to the harbour guard",
  ]) {
    assert.deepEqual(hooked(hook), [], hook);
  }
  assert.equal(planWeight(hooked("Vesper recognises Teague's seal on forged shipping passes she once sold shares against")), 1, "asked about, never held against a better plan");

  // Whose sister she is.
  const FEN = { name: "Fen Oakapple", told: "One morning the gulls were gone, and so was the island he grew up on, with his two sisters on it.\nTo find the island of Gullsay and his sisters Pim and Dorrit, and to have an animal of his own beside him." };
  const JORY = { name: "Jory Quill", told: "To write the song that undoes what the first one did, and to look Tam Fennimore's mother in the eye." };
  const kin = heroKin([FEN, JORY], "english");
  assert.deepEqual(kin.map((entry) => `${entry.name}, ${entry.kin} of ${entry.hero}`), ["Pim, sister of Fen Oakapple", "Dorrit, sister of Fen Oakapple"]);
  assert.equal(kinLine(kin), "Kin of the heroes, and nobody else's: Pim (Fen Oakapple's sister), Dorrit (Fen Oakapple's sister).");
  assert.equal(kinLine([]), "");
  const PITCH = "Muriella did it because her daughter Dorrit \u2014 Fen's sister \u2014 is dying of something that medicine cannot touch.";
  assert.match(kinProblems(PITCH, kin, "english")[0], /^Dorrit is Fen Oakapple's sister, and is called a daughter here\./);
  assert.deepEqual(kinProblems("Fen's sister Dorrit is alive. Pim, his sister, keeps the light. Muriella wants her daughter home.", kin, "english"), []);
  assert.deepEqual(kinProblems("Fen sucht seine Schwester Dorrit.", heroKin([{ name: "Fen", told: "Fen sucht seine Schwestern Pim und Dorrit." }], "german"), "german"), []);
  assert.match(kinProblems("Muriella trauert um ihre Tochter Dorrit.", heroKin([{ name: "Fen", told: "Fen sucht seine Schwestern Pim und Dorrit." }], "german"), "german")[0], /called a daughter/);
  assert.match(kinProblems("Dorrit, la hija de Muriella, se muere.", heroKin([{ name: "Fen", told: "Fen busca a sus hermanas Pim y Dorrit." }], "spanish"), "spanish")[0], /called a daughter/);
  assert.equal(heroKin([{ name: "Fen", told: "Fen kardeşi Dorrit için döndü." }], "turkish")[0].kin, "sibling");
  assert.deepEqual(kinProblems("Fen kız kardeşi Dorrit", [{ name: "Dorrit", kin: "sister", hero: "Fen" }], "turkish"), [], "a word that does not say which agrees with either");

  // A page of backstory as its facts: nobody it names is lost (issue 429).
  const PAGE =
    "Ilsabet Thorne grew up in the salt town of Morrow, the youngest of a cooper's children, and she remembers the smell of wet oak better than she remembers her mother's voice. She learned her letters from Brother Aldous at the chapel of Saint Merrin, who let her read the forbidden ledgers by candle when the others slept. When she was 14 the reeve Corwin Vane burned the cooperage for a debt her father had already paid. She walked nine days through the winter with nothing but a hoop iron and a grudge, and she has kept both. Years afterwards she heard that her brother Tobin had taken the reeve's coin and wears his badge now.";
  const WRITTEN = ["Ilsabet Thorne is a cooper's youngest child from the salt town of Morrow.", "Brother Aldous of the chapel of Saint Merrin taught her letters from forbidden ledgers.", "When she was 14 the reeve Corwin Vane burned the cooperage for a debt her father had already paid."];
  const facts = checkedFacts(PAGE, WRITTEN, "english");
  assert.deepEqual(facts.slice(0, 3), WRITTEN);
  assert.match(facts.at(-1), /her brother Tobin had taken the reeve's coin/, "the last line names somebody, and is kept as it stands");
  assert.ok(facts.join(" ").length < PAGE.length * 0.8);
  assert.ok(!checkedFacts(PAGE, [...WRITTEN, "Duke Halric hunts her for the murder of a priest."], "english").some((fact) => /Halric/.test(fact)), "what the backstory does not say is no fact of it");
  assert.ok(!checkedFacts(PAGE, [...WRITTEN, "She was 40 when the reeve burned the cooperage."], "english").some((fact) => /40/.test(fact)));
  assert.equal(checkedFacts(PAGE, [], "english"), null, "an answer with nothing in it leaves the text whole");
  assert.equal(checkedFacts("彼女は塩の町で育った。".repeat(40), ["彼女は塩の町で育った。", "彼女は町で育った。"], "english"), null, "and so does a script with no capitals to tell a name by");

  const known = [{ of: factsKey(PAGE), facts }];
  assert.equal(heroTold(PAGE, known), facts.join(" "));
  assert.equal(heroTold(`${PAGE} She has since married.`, known), `${PAGE} She has since married.`, "an edited backstory is read whole until it is made into facts again");
  assert.equal(heroTold(HEDDA.told, known), HEDDA.told, "a short one is its own facts");
  const stored = normalizeStoryArc(JSON.parse(JSON.stringify(arcOf({ heroFacts: known }))));
  assert.deepEqual(stored.heroFacts, known);
  assert.deepEqual(applySagaChain(stored, arcOf({}), "").heroFacts, known, "they go on into the next part");
  assert.equal(normalizeStoryArc(JSON.parse(JSON.stringify(arcOf({})))).heroFacts, undefined);
  ok("a hero's past is a few facts that stay as they are, and their kin is nobody else's");
}

{
  // #38. Three acts' treasure dropped out of the line that closed the act.
  const opening = { beats: [planned("The ferry crosses", step("place", "Candlewick quay")), planned("The custom-house is searched", step("place", "The custom-house")), planned("The harbourmaster is faced", step("fight", "Harbourmaster Teague"))], treasure: "the agent's sea chest, in the custom-house loft", events: [] };
  const plan = { title: "The Ferry to Candlewick", premise: "An island is gone.", stakes: "The rest of them.", antagonist: "Harbourmaster Teague, who sells passes", actPlan: [1, 2, 3].map((act) => ({ title: `Act ${act}`, place: `Place ${act}`, milestone: `Milestone ${act}`, boss: null, allies: [], hooks: [] })), finale: "He is faced.", finaleBoss: boss("Harbourmaster Teague"), cast: [], subArcs: [] };
  const standard = lengthProfile("short");
  let arc = sagaWithOpeningAct(parseSagaPlanJson(JSON.stringify(plan), standard), parseOpeningActJson(JSON.stringify(opening)), standard);
  assert.equal(arc.saga.sketches[0].treasure, opening.treasure);
  const turning = (told, treasure = true) => renderArcPrompt(told, undefined, { turningApart: true, play: { met: [], treasure } });
  assert.match(turning(arc).turning, /This act's treasure, not found yet: the agent's sea chest, in the custom-house loft\. When the party comes to it, call roll_treasure/);
  assert.doesNotMatch(turning(arc).text, /sea chest/, "what play changes is read with the turn");
  assert.doesNotMatch(turning(arc, false).turning, /treasure/);
  assert.doesNotMatch(renderArcPrompt(arc).text, /sea chest/, "the planners are not told to hand it out");
  const older = { ...arc, saga: { ...arc.saga, sketches: arc.saga.sketches.map((sketch) => ({ ...sketch, treasure: undefined })) } };
  assert.match(turning(older).turning, /not found yet: The custom-house\. When/, "a plan without one has it at the last place of the act");
  arc = normalizeStoryArc(JSON.parse(JSON.stringify({ ...arc, beats: arc.beats.map((beat) => ({ ...beat, status: "done" })) })));
  const next = { beats: [planned("The cliff path", step("place", "The cliff path")), planned("The keel is burned", step("place", "The slipway"))], treasure: "a tarred cask under the slipway", title: "The Keel", milestone: "The keel burns", finale: "", bossEvent: null, newEvents: [], newCast: [], sideQuest: null };
  arc = applyActDetail(arc, parseActDetailJson(JSON.stringify(next)));
  assert.match(turning(arc).turning, /not found yet: a tarred cask under the slipway\./);
  ok("an act's treasure lies somewhere, and the GM reads where until the party has found it");
}

{
  // What stands in a plan as a name is somebody's name, and what stands in a
  // step is one thing. The run's own.
  const detail = parseActDetailJson(JSON.stringify({
    beats: [
      planned("The spring is tasted", step("narrative", "The spring's water tastes of the salt-rot \u2014 proof that Threepenny and Eelpie share a water source"), step("narrative", "She confirms a grey-coated man boards on Tuesdays and Thursdays; the bell removals left her lane dark")),
      planned("The hall is opened", step("place", "The physician's hall \u2014 Amberley Street"), step("narrative", "Peen \u2014 the clerk \u2014 is heard out")),
    ],
    title: "unchanged", milestone: "unchanged", finale: "Unchanged", treasure: "unchanged",
    bossEvent: { kind: "setpiece", name: "unchanged", detail: "d", trigger: "t", actHint: 2 },
    newEvents: [], newCast: [{ name: ": The Plate-Thief", role: "thief", agenda: "plates" }, { name: "unchanged", role: "", agenda: "" }], sideQuest: null,
  }));
  assert.deepEqual(detail.beatWaypoints.flat().map((one) => one.text), ["The spring's water tastes of the salt-rot", "She confirms a grey-coated man boards on Tuesdays and Thursdays", "The physician's hall \u2014 Amberley Street", "Peen \u2014 the clerk \u2014 is heard out"]);
  assert.deepEqual([detail.title, detail.milestone, detail.finale, detail.treasure, detail.bossEvent], [undefined, undefined, "", undefined, null], "what is left as planned is not written over the plan");
  assert.deepEqual(detail.newCast.map((one) => one.name), ["The Plate-Thief"]);
  const delta = parseArcDeltaJson(JSON.stringify({ sketchUpdates: [{ act: 3, milestone: "m", boss: { name: "unchanged", detail: "unchanged", kind: "humanoid" } }], company: [{ name: "Mate Vane", with: true, where: "" }, { name: "Nell" }, { with: false }] }));
  assert.equal(delta.sketchUpdates[0].boss, undefined, "the planned boss stands");
  assert.deepEqual(delta.company, [{ name: "Mate Vane", with: true, where: "" }]);
  ok("a word for as planned is nobody's name, and a step holds one fact");
}

{
  // The re-plot of the run (0968): its antagonist was the first act's boss by
  // another name, and the part was taken for won when he fell.
  const AGENT = "The Eelpie buyer's agent aboard the Grey Passage \u2014 a silent man in oilskin who collects chart-plates";
  const acts = (...names) => names.map((name, index) => ({ milestone: `m${index}`, title: `t${index}`, place: `p${index}`, boss: name ? boss(name, `${name} fights`) : null, allies: [], hooks: [] }));
  const RUN = acts("The Grey Passage Agent", "The Salt-Charmer", null, "First Mate Kessla");
  assert.equal(partEnemyProblems(AGENT, RUN, null).length, 1);
  assert.match(partEnemyProblems(AGENT, RUN, null)[0], /one named person, by name first/);
  assert.match(partEnemyProblems("The Salt-Charmer, who wants the bundle", RUN, null)[0], /not the boss of an act before it/);
  assert.deepEqual(partEnemyProblems("Siren Vell, who buys the charts", RUN, null), []);
  assert.match(partEnemyProblems("Siren Vell, who buys the charts", acts("The Agent", null), null)[0], /ends on nobody/);
  assert.equal(enemyOfPart(AGENT, RUN, null), "First Mate Kessla, First Mate Kessla fights");
  assert.equal(enemyOfPart(AGENT, acts(null, null), null), AGENT, "with nobody named the line stands");
  const part = arcOf({ mainQuest: QUEST, villain: undefined, antagonist: "Harbourmaster Teague, who sells passes" });
  const replot = parseReplotJson(JSON.stringify({ stakes: "unchanged", antagonist: AGENT, actPlan: RUN.slice(-2), finale: "f", finaleBoss: null, keepEvents: [], newCast: [] }), 2);
  const turned = applyReplot(part, replot, 3);
  assert.match(turned.antagonist, /^First Mate Kessla/);
  assert.equal(turned.saga.finaleBoss.name, "First Mate Kessla");
  assert.equal(turned.stakes, part.stakes, "stakes left as planned are not written over");
  ok("a re-plotted part is against somebody named who stands until its last act");
}

console.log("\nAll epic plan checks passed.");
