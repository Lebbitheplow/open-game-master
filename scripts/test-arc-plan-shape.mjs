// Act plans that hold together (the full campaign run of 2026-12-26).
//
// Act 3's plan came back with the opening of two beats left out. The lenient
// reader closed the reply at the first brace it met and dropped what was
// left; what it had read made an act whose beats were three waypoints, with
// no beat at the chapel and none that faced the villain. This suite holds
// the reply as the model wrote it and what the parsers now make of it, and
// the checks a plan is held to before it is kept: pure, no database.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-arc-plan-shape-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
register("./lib/register-alias.mjs", import.meta.url);

const { parseJsonLeniently } = await import("../src/lib/dm/lenient-json.ts");
const {
  applyActDetail,
  completeBeat,
  parseActDetailJson,
  parseArcDeltaJson,
  parseArcExtensionJson,
  parseArcJson,
  parseOpeningActJson,
  parseSagaJson,
  parseSagaPlanJson,
  renderArcForPrompt,
  renderArcPrompt,
  sagaWithOpeningAct,
  lengthProfile,
} = await import("../src/lib/dm/arc-logic.ts");
const { PLAN_SCHEMAS } = await import("../src/lib/dm/arc-schemas.ts");
const { actPlanProblems, heroCalls, repairPlannedBeats, soundSteps, stepFault, stepProblems } = await import("../src/lib/dm/arc-plan-check.ts");
const { unsupportedParamFromError } = await import("../src/lib/dm/sampling-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}

const text = (value) => JSON.stringify(value);
const step = (kind, words) => ({ kind, text: words });

// The reply of the run, cut to its shape: beat 1 whole, then the steps of
// beats 2 and 3 with the beats' own opening (`{"text": ..., "waypoints": [`)
// left out, each group still closed by the `]}` of the beat it had.
const BROKEN_ACT_3 =
  '{"beats": [{"text": "Ascending from the undercroft, the party finds Harrowmere already under water attack and encounters a thrall wearing Orsk\'s face walking the shore at night.", "waypoints": [{"kind": "place", "text": "The surface lake and Harrowmere\'s waterfront, reached from the undercroft entrance"}, {"kind": "npc", "text": "Alderman Besskara, who knows Orsk is among the missing"}, {"kind": "fight", "text": "The thrall wearing Orsk Ashtusk\'s form"}, {"kind": "narrative", "text": "Grusha discovers her brother Orsk is already gone"}]}, ' +
  '{"kind": "place", "text": "Pip locates the tide-relic anchor hidden in the thrall\'s chest cavity and destroys it"}, {"kind": "npc", "text": "Ferryman Corl, who rows the party back to the chapel site with knowledge of the bell\'s location"}, {"kind": "item", "text": "Maerin\'s final letter confirming she tried to free the Tidefather, not bind it"}]}, ' +
  '{"kind": "place", "text": "The chapel exterior above the drowned quarter, its entrance identified from the surface"}, {"kind": "narrative", "text": "The party realizes the ward has a gap"}, {"kind": "objective", "text": "Reach the shattered chapel and its bell chamber, where the Tidefather\'s prison lies below"}]}], ' +
  '"title": "The Tide Rises", "milestone": "Confront the thrall wearing Orsk\'s form, then reach the shattered chapel for the final choice", "finale": "The party holds the binding rite and decides the Tidefather\'s fate.", "bossEvent": {"kind": "setpiece", "name": "The Thrall of Orsk", "detail": "A shape wearing Grusha\'s brother\'s face walks the shoreline at dusk.", "trigger": "The first time the party sees a familiar face walking into the water", "actHint": 3}, "newEvents": [], "newCast": []}';

// ---- the reply of the run is not patched into an act --------------------------------
{
  assert.throws(() => JSON.parse(BROKEN_ACT_3));
  assert.equal(parseJsonLeniently(BROKEN_ACT_3), undefined, "steps left over after the object closed belong to beats the reply never opened");
  assert.equal(parseActDetailJson(BROKEN_ACT_3), null, "so the act is asked for again, not made of what was read");
  ok("the run's broken act 3 reply is unreadable, where it used to make an act with no ending");
}

// ---- the lenient reader reads to the end ----------------------------------------------
{
  // The root's brace closing one member early: the rest are still its keys.
  const earlyClose = '{"beats":[{"text":"One","waypoints":[]},{"text":"Two","waypoints":[]}]},"title":"The Tide Rises","finale":"x"}';
  assert.throws(() => JSON.parse(earlyClose));
  assert.deepEqual(parseJsonLeniently(earlyClose), { beats: [{ text: "One", waypoints: [] }, { text: "Two", waypoints: [] }], title: "The Tide Rises", finale: "x" });
  // Closers with nothing behind them lose nothing.
  assert.deepEqual(parseJsonLeniently('{"title":"x","hooks":[]}}'), { title: "x", hooks: [] });
  assert.deepEqual(parseJsonLeniently('{"title":"x","hooks":[]}],}'), { title: "x", hooks: [] });
  // Prose after the object is not the object's.
  assert.deepEqual(parseJsonLeniently('{"title":"x",} I hope this {helps}'), { title: "x" });
  // Structure nobody owns is a loss, whatever it is.
  assert.equal(parseJsonLeniently('{"beats":[]}, {"kind":"place","text":"The chapel"}]}'), undefined);
  assert.equal(parseJsonLeniently('{"beats":[]} ["a", "b"]}'), undefined);
  assert.equal(parseJsonLeniently('{"beats":[]} "title": "x"}'), undefined, "a key with no comma before it is not read on as one");
  ok("what follows the object is read on when it is its own keys, and makes the reply unreadable when it is anyone else's");
}

// ---- a waypoint is never a beat -------------------------------------------------------
{
  const beat = (words, ...steps) => ({ text: words, waypoints: steps });
  const good = [beat("The thrall walks the shore", step("fight", "The thrall")), beat("The chapel is reached", step("place", "The chapel"))];
  const withLoose = [...good, step("npc", "Ferryman Corl, who rows the party back")];
  const detail = (beats) => text({ beats, title: "The Tide Rises", milestone: "m", finale: "f", bossEvent: null, newEvents: [], newCast: [] });

  assert.equal(parseActDetailJson(detail(good)).beats.length, 2);
  assert.equal(parseActDetailJson(detail(withLoose)), null, "valid JSON with a step among its beats is still no act");
  assert.equal(parseArcExtensionJson(text({ beats: withLoose, finale: "f" })), null);
  assert.equal(parseOpeningActJson(text({ beats: withLoose, events: [] })), null);
  assert.equal(parseSagaJson(text({ premise: "p", act1Beats: withLoose, actPlan: [] }), lengthProfile("short")), null);
  assert.equal(parseArcJson(text({ premise: "p", acts: [{ beats: withLoose }] })), null, "nor inside the older nested shape");
  // A step written as a string of JSON is the same step.
  assert.equal(parseActDetailJson(detail([...good, text(step("item", "Maerin's final letter"))])), null);

  // What is still a beat: a bare sentence, a beat with no steps, and a beat
  // whose model wrote a kind beside its own steps.
  assert.deepEqual(parseActDetailJson(detail(["The thrall walks the shore", "The chapel is reached"])).beats, ["The thrall walks the shore", "The chapel is reached"]);
  assert.equal(parseActDetailJson(detail([{ text: "No steps" }, { text: "Nor here" }])).beats.length, 2);
  assert.equal(parseActDetailJson(detail([{ kind: "narrative", text: "Kind and steps", waypoints: [step("place", "The chapel")] }, good[1]])).beats.length, 2);
  assert.equal(parseActDetailJson(detail([{ kind: "scene", text: "A kind that is no waypoint's" }, good[1]])).beats.length, 2);
  ok("a beats entry with a waypoint's kind and no steps of its own makes the plan unreadable, in every parser that reads beats");
}

const boss = (name) => ({ name, detail: "x", kind: "undead" });
const actPlan = [
  { title: "Water Walkers", place: "Harrowmere and the black lake", milestone: "The party finds the undercroft", boss: boss("The Tide-Spawn"), allies: [], hooks: [] },
  { title: "The Flooded Quarter", place: "The drowned old quarter", milestone: "The party learns the rite", boss: boss("The Wardenless"), allies: [], hooks: [] },
  { title: "The Shattered Chapel", place: "The chapel above the prison", milestone: "The final choice is made", boss: boss("The Tidefather"), allies: [], hooks: [] },
];
const plan = {
  title: "The Drowned Bell of Harrowmere",
  premise: "A bell that should be silent has begun to ring beneath the black lake.",
  stakes: "When the ward breaks, the Tidefather will rise.",
  antagonist: "The Tidefather, a deathless being bound beneath the drowned chapel.",
  actPlan,
  finale: "In the shattered chapel the party must choose.",
  finaleBoss: boss("The Tidefather"),
  cast: [{ name: "Ferryman Corl", role: "old ferryman", agenda: "row one last passenger across", stance: "neutral" }],
  subArcs: [{ name: "The Ferry Job", goal: "Find out what is pulling people into the water", hook: "The bell is a signal", beats: ["Talk to the families", "Row out at the hour the bell rings"] }],
};
const opening = {
  beats: [
    { text: "The party arrives on the evening ferry", waypoints: [step("place", "Harrowmere ferry house"), step("npc", "Ferryman Corl")] },
    { text: "The residue on the lake points above the old chapel", waypoints: [step("place", "Open lake above the old quarter")] },
    { text: "Three drowned corpses drag swimmers under", waypoints: [step("fight", "The Tide-Spawn")] },
  ],
  treasure: "Orsk's tin box, under the boards of the net loft",
  events: [{ kind: "ally", name: "Ferryman Corl", detail: "He rows the party out", trigger: "the first time the party asks", actHint: 1 }],
};
// Act 3 as the model should have written it.
const act3 = {
  beats: [
    { text: "A thrall wearing a lost face walks the shore at night", waypoints: [step("place", "Harrowmere waterfront"), step("fight", "The thrall wearing Orsk's face")] },
    { text: "Ferryman Corl rows the party back over the chapel", waypoints: [step("npc", "Ferryman Corl"), step("place", "The shattered chapel")] },
    { text: "The Tidefather rises through the gap in the ward", waypoints: [step("place", "The chapel altar"), step("fight", "The Tidefather")] },
  ],
  treasure: "the offering chest behind the chapel altar",
  title: "The Tide Rises",
  milestone: "The final choice is made",
  finale: "The party decides the Tidefather's fate.",
  bossEvent: { kind: "setpiece", name: "The Tidefather", detail: "It rises through the gap in the ward", trigger: "when the party stands at the altar", actHint: 3 },
  newEvents: [],
  newCast: [],
};
// And act 2, which ends on its own boss and only shows the villain's mark.
const act2 = {
  ...act3,
  beats: [
    { text: "The Tidefather's mark is found on the drowned quarter's gate", waypoints: [step("place", "The drowned quarter's gate")] },
    { text: "Ferryman Corl tells what the rite needs", waypoints: [step("npc", "Ferryman Corl")] },
    { text: "The Wardenless bars the way to the rite", waypoints: [step("place", "The flooded archive"), step("fight", "The Wardenless")] },
  ],
  title: "The Flooded Quarter",
  milestone: "The party learns the rite",
  bossEvent: null,
};

// The saga with its first `acts` acts played out and the next still a sketch.
function playedThroughPure(acts) {
  let arc = sagaWithOpeningAct(parseSagaPlanJson(text(plan), lengthProfile("short")), parseOpeningActJson(text(opening)), lengthProfile("short"));
  const finish = () => {
    while (arc.beats.some((beat) => beat.status === "active")) {
      arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
    }
  };
  finish();
  for (let act = 2; act <= acts; act += 1) {
    arc = applyActDetail(arc, parseActDetailJson(text({ ...act3, title: actPlan[act - 1].title, bossEvent: null, beats: act3.beats.map((entry) => ({ ...entry, text: `${entry.text} (act ${act})` })) })));
    finish();
  }
  return arc;
}

// ---- steps nothing can tick: the run's own, and the ones beside them that are sound -----
const HEROES = ["Grusha Ashtusk", "Tobin Brackenhelm", "Ilvane Merrow", "Pip Tansy"];
const facts = (more = {}) => ({ heroes: HEROES, gone: [], held: [], language: "english", ...more });
{
  assert.deepEqual(heroCalls(["Ilvane Merrow", "Pip"]), ["Ilvane Merrow", "Ilvane", "Pip"], "a hero is called by the sheet's name and by its first word");
  const fault = (kind, words, more) => stepFault(step(kind, words), facts(more));

  // Scripted: the step opens on a hero as the one who acts. Every one of
  // these stood in a plan of the run.
  for (const [kind, words] of [
    ["npc", "Ilvane examines the residue with her sage knowledge"],
    ["narrative", "Ilvane identifies the binding-sigil pattern and names it a ward, not a haunting"],
    ["narrative", "Pip recognizes the smuggling marks from his criminal past"],
    ["narrative", "Ilvane finds Maerin's last letter hidden inside her own spellbook"],
    ["npc", "Tobin reads chapel inscriptions aloud with Vesh confirming translations"],
    ["narrative", "Grusha discovers her brother Orsk is already gone"],
    ["place", "Pip locates the tide-relic anchor hidden in the thrall's chest cavity and destroys it"],
    ["objective", "Pip destroys the tide-relic anchor and the thrall collapses"],
    ["narrative", "Ilvane or Tobin reads the ward-gap sigil and names what broke it"],
    ["narrative", "Tobin senses the ward thinning through his divine connection to Osseth's oath"],
    ["narrative", "Ilvane Merrow recognises Maerin's handwriting in Vesh's reconstruction notes"],
  ]) {
    assert.equal(fault(kind, words), "scripted", words);
  }
  // A person to speak with who is a hero.
  assert.equal(fault("npc", "Talk to Pip and the thrall wearing Orsk's face about the chest cavity"), "hero");
  assert.equal(fault("narrative", "Talk to Pip and the thrall wearing Orsk's face about the chest cavity"), null, "only a person step asks who the person is");

  // Sound steps of the same plans: people of the world, and heroes named
  // only as whose something is, or after the step has said who it is about.
  for (const [kind, words] of [
    ["npc", "Ferryman Corl, the old ferryman who rows out at dawn"],
    ["npc", "Alderman Besskara, the town's greedy elder who demands results"],
    ["npc", "Ferryman Corl confirms the entrance matches his drowned-street maps"],
    ["npc", "A shivering fisherman who witnessed the last bell ring"],
    ["npc", "Marin, shaken but alive in the half-dream"],
    ["npc", "Vesh, Maerin's apprentice, rescued from the sealed chamber"],
    ["npc", "Alderman Besskara, who knows Orsk is among the missing"],
    ["npc", "Hire Ferryman Corl to row the party back over the chapel"],
    ["npc", "Vesh presents her case for speaking the final line as liberation"],
    ["npc", "Vesh, who can tell Ilvane what Maerin wanted"],
    ["npc", "Grusha's brother Orsk, if anything of him is left"],
    ["npc", "The smuggler who kept Pip's pay"],
    ["narrative", "The party decides how to respond to Vesh"],
    ["narrative", "Vesh reveals she has been mapping the chapel's passages and preparing a ritual"],
    ["narrative", "The bell's source confirmed beneath the lake floor, not the bell itself"],
    ["objective", "Gather testimony from the families of the vanished"],
    ["place", "Open lake directly above the old quarter's sunken footprint"],
    ["place", "Pipers' Row, behind the market"],
    ["fight", "The Tide-Spawn (three animated drowned corpses)"],
    ["item", "Maerin's journal recovered from the scriptorium's remains"],
  ]) {
    assert.equal(fault(kind, words), null, words);
  }
  ok("a step that scripts a hero, or names one as the person to meet, is told from the sound steps of the same plans");
}

// ---- the dead, and what the party already carries ---------------------------------------
{
  const gone = ["The thrall in Orsk's face", "The Wardenless", "Drowned Sailor 1", "Drowned Sailor 2", "Ilvane's mentor Maerin (deceased)"];
  const held = ["Maerin's final letter", "tide-relic", "Rope, Hempen (50 feet)", "Torch", "Spellbook"];
  const fault = (kind, words) => stepFault(step(kind, words), facts({ gone, held, heroes: [] }));
  assert.equal(fault("npc", "Talk to the thrall wearing Orsk's face about the chest cavity"), "gone", "the run's step: the thrall was dead when it was written");
  assert.equal(fault("fight", "The Wardenless Reawakened"), "gone", "nobody dead comes back as a later act's boss");
  assert.equal(fault("fight", "The Wardenless, a skeletal automaton guarding the scriptorium"), "gone");
  assert.equal(fault("fight", "Drowned sailors rising from the bay"), null, "one of a numbered group fell: more of the kind may come");
  assert.equal(fault("fight", "The Tidefather"), null);
  assert.equal(fault("npc", "Ferryman Corl"), null);
  assert.equal(fault("place", "The gallery where the Wardenless fell"), null, "a place may be named for the dead");
  assert.equal(fault("item", "Maerin's final letter confirming she tried to free the Tidefather, not bind it"), "held", "the run's step: the letter was in her pack");
  assert.equal(fault("item", "A rope long enough to reach the bell"), null, "a thing of one plain word in a pack does not answer for every thing of its kind");
  assert.equal(fault("item", "The torch of Saint Osseth"), null);
  assert.equal(fault("item", "Maerin's journal recovered from the scriptorium's remains"), null);
  ok("a step that needs the dead, or asks for what is already in a pack, is found; a new foe of an old kind and a plain rope are not");
}

// ---- an act as its planner wrote it: what it is told -------------------------------------
{
  // Act 2 of the run (cap 0391), cut to its steps.
  const act2 = [
    { text: "Corl rows the party to the centre of the lake where the bell rings, and they reach the drowned quarter's outer gates on foot.", waypoints: [step("objective", "Corl rows the party to the point above the chapel"), step("place", "The drowned quarter's stone gate arch rises through the water surface")] },
    { text: "In the half-flooded streets the party finds a dry side-chamber and Vesh, a young scholar who knows the chapel layout.", waypoints: [step("place", "A dry side-chamber off the flooded street junction"), step("npc", "Vesh, Maerin's apprentice, rescued from the sealed chamber")] },
    { text: "The party searches the flooded scriptorium for Maerin's journal, navigating past the Wardenless that patrols the hall.", waypoints: [step("place", "The flooded scriptorium beneath the old quarter"), step("item", "Maerin's journal recovered from the scriptorium's remains"), step("narrative", "Ilvane finds Maerin's last letter hidden inside her own spellbook"), step("fight", "The Wardenless, a skeletal automaton guarding the scriptorium")] },
    { text: "Tobin reads the chapel inscriptions with Vesh's guidance, learning the binding rite and the ward's true purpose.", waypoints: [step("place", "The antechamber to the chapel proper"), step("npc", "Tobin reads chapel inscriptions aloud with Vesh confirming translations")] },
  ];
  const problems = actPlanProblems(act2, facts(), { minBeats: 3 });
  assert.equal(problems.length, 3, problems.join(" | "));
  assert.match(problems[0], /^Beat 3's step "Ilvane finds Maerin's last letter hidden inside her own spellbook" scripts what a player's hero does\./);
  assert.match(problems[1], /^Beat 4 \("Tobin reads the chapel inscriptions with Vesh's guidance.*"\) is written as what one hero does\./);
  assert.match(problems[2], /^Beat 4's step "Tobin reads chapel inscriptions aloud with Vesh confirming translations" scripts what a player's hero does\./);
  assert.deepEqual(actPlanProblems(act3.beats, facts(), { minBeats: 3, finalBoss: "The Tidefather" }), [], "an act with nothing wrong is asked for once");

  // The last act of the saga has to reach its villain.
  const noEnding = [act3.beats[0], act3.beats[1], { text: "The dead sigil shows the ward has a gap", waypoints: [step("place", "The throat-stair")] }];
  assert.deepEqual(actPlanProblems(noEnding, facts(), { finalBoss: "The Tidefather" }), ["This is the saga's last act and none of its beats faces The Tidefather. Its last beat is the confrontation with The Tidefather, with a fight step naming The Tidefather."]);
  assert.deepEqual(actPlanProblems(noEnding, facts(), {}), [], "an act that is not the last owes nobody a villain");
  assert.deepEqual(actPlanProblems([...noEnding.slice(0, 2), { text: "The Tidefather rises through the gap", waypoints: [step("narrative", "The rite is spoken")] }], facts(), { finalBoss: "The Tidefather" }), [], "a beat that names the villain faces it, fight or no fight");

  assert.deepEqual(actPlanProblems([{ text: "The road north" }, { text: "The ford", waypoints: [] }], facts(), { minBeats: 3 }), ["The act has 2 beats. Write 3 to 5.", "Beat 1 has no waypoints.", "Beat 2 has no waypoints."]);

  // Steps written onto standing beats (cap 1225, the lead's reworded beats).
  const fills = [{ beat: 10, waypoints: [step("npc", "Talk to Pip and the thrall wearing Orsk's face about the chest cavity"), step("item", "Retrieve the tide-relic anchor from the thrall's chest cavity"), step("objective", "Pip destroys the tide-relic anchor and the thrall collapses"), step("narrative", "The bell stutters: the thrall's signal is broken")] }];
  assert.equal(stepProblems(fills, facts()).length, 2);
  assert.deepEqual(soundSteps(fills[0].waypoints, facts()).map((waypoint) => waypoint.text), ["Retrieve the tide-relic anchor from the thrall's chest cavity", "The bell stutters: the thrall's signal is broken"]);
  ok("an act's problems are named to its planner beat by beat, and the saga's last act is asked for its villain");
}

// ---- what the server puts right itself --------------------------------------------------
{
  const arc = sagaWithOpeningAct(parseSagaPlanJson(text(plan), lengthProfile("short")), parseOpeningActJson(text({
    ...opening,
    beats: [
      { text: "The party arrives on the evening ferry", waypoints: [step("place", "Harrowmere ferry house"), step("npc", "Ferryman Corl")] },
      { text: "Ilvane identifies binding-sigil residue on the lake", waypoints: [step("place", "Open lake above the old quarter"), step("npc", "Ilvane examines the residue with her sage knowledge"), step("narrative", "Ilvane identifies the binding-sigil pattern and names it a ward")] },
      { text: "Three drowned corpses drag swimmers under", waypoints: [step("narrative", "Grusha hears the tide that took her clan"), step("fight", "The Tide-Spawn")] },
    ],
  })), lengthProfile("short"));
  const read = repairPlannedBeats(arc, facts());
  assert.deepEqual(read.beats.map((beat) => (beat.waypoints ?? []).map((waypoint) => waypoint.text)), [["Harrowmere ferry house", "Ferryman Corl"], ["Open lake above the old quarter"], ["The Tide-Spawn"]]);
  assert.equal(repairPlannedBeats(read, facts()), read, "nothing to put right: the plan as it was");
  // A beat played, and a step ticked, are a record.
  const played = { ...arc, beats: arc.beats.map((beat, index) => (index === 1 ? { ...beat, status: "done" } : index === 2 ? { ...beat, waypoints: beat.waypoints.map((waypoint) => ({ ...waypoint, done: true })) } : beat)) };
  assert.equal(repairPlannedBeats(played, facts()), played);
  // Only the act just written is read when one is named.
  assert.equal(repairPlannedBeats(arc, facts(), 2), arc);
  ok("a step nothing can tick is dropped from the beats a planner just wrote, and from nothing else");
}

// ---- the boss fight stays with the beat that confronts it (cap 0007) ---------------------
{
  const undertide = { name: "The Undertide", detail: "A mass of animate black water" };
  const sagaOf = (beats, bossOfAct1 = undertide) =>
    parseSagaJson(text({ title: "The Drowned Bell", premise: "p", actPlan: [{ milestone: "m1", boss: bossOfAct1 }, { milestone: "m2", boss: null }], act1Beats: beats }), lengthProfile("short"));
  // Act 1 of the first campaign: the third beat confronts the boss, the
  // fourth is what comes of it. The fight used to be moved onto the fourth.
  const saga = sagaOf([
    { text: "The party arrives in Harrowmere on the evening ferry", waypoints: [step("place", "Harrowmere ferry dock")] },
    { text: "Relics with council smuggling marks wash ashore", waypoints: [step("place", "Harrowmere lakeshore shallows")] },
    { text: "Following the tide's pull, the party confronts the Undertide, a mass of animate black water", waypoints: [step("place", "The lake's deep shallows"), step("fight", "The Undertide"), step("objective", "Rescue Marin from the water's grip")] },
    { text: "Saving Marin reveals the council knew the bell had rung", waypoints: [step("npc", "Marin, shaken but alive"), step("objective", "Decide whether to return with proof")] },
  ]);
  assert.deepEqual(saga.beats[2].waypoints.map((waypoint) => waypoint.kind), ["place", "objective", "fight"], "the fight is on the beat that confronts the boss");
  assert.deepEqual(saga.beats[3].waypoints.map((waypoint) => waypoint.kind), ["npc", "objective"], "and the aftermath has none");
  // A fight written on the aftermath comes back to the confrontation.
  const late = sagaOf([
    { text: "The party arrives", waypoints: [step("place", "The dock")] },
    { text: "The party confronts the Undertide in the shallows", waypoints: [step("place", "The deep shallows")] },
    { text: "Saving Marin reveals what the council knew", waypoints: [step("npc", "Marin"), step("fight", "The Undertide")] },
  ]);
  assert.deepEqual(late.beats.map((beat) => (beat.waypoints ?? []).filter((waypoint) => waypoint.kind === "fight").length), [0, 1, 0]);
  // Still never the act's opening beat, even when that beat names the boss.
  const early = sagaOf([
    { text: "The Undertide takes a swimmer as the ferry lands", waypoints: [step("fight", "The Undertide"), step("place", "The dock")] },
    { text: "The shallows are searched", waypoints: [step("place", "The shallows")] },
    { text: "The pull is followed to its source", waypoints: [step("place", "The deep shallows")] },
  ]);
  assert.deepEqual(early.beats.map((beat) => (beat.waypoints ?? []).filter((waypoint) => waypoint.kind === "fight").length), [0, 0, 1]);
  // A beat with four steps gives up its last for the fight, never grows a fifth.
  const full = sagaOf([
    { text: "The party arrives", waypoints: [step("fight", "The Undertide")] },
    { text: "The party confronts the Undertide", waypoints: [step("place", "a"), step("npc", "b"), step("item", "c"), step("objective", "d")] },
  ]);
  assert.deepEqual(full.beats[1].waypoints.map((waypoint) => waypoint.text), ["a", "b", "c", "The Undertide"]);
  ok("the boss is fought on the beat that confronts it: not on the act's opening, and not on its aftermath");
}

// ---- the last act and the final boss are one ----------------------------------------------
{
  // The first campaign's plan (cap 0006): the villain as final boss, the last act with none.
  const vaelthorn = { name: "Vaelthorn of the Drowned Choir", detail: "An ancient being of deep water" };
  const nobody = parseSagaPlanJson(text({ ...plan, actPlan: actPlan.map((act, index) => (index === 2 ? { ...act, boss: null } : act)), finaleBoss: vaelthorn }), lengthProfile("short"));
  assert.deepEqual(nobody.sketches[2].boss, vaelthorn, "the last act faces the final boss the plan named");
  const unnamed = parseSagaPlanJson(text({ ...plan, finaleBoss: null }), lengthProfile("short"));
  assert.deepEqual(unnamed.finaleBoss, { name: "The Tidefather", detail: "x", kind: "undead" }, "and a last act's boss is the final boss when none was repeated");
  const neither = parseSagaPlanJson(text({ ...plan, actPlan: actPlan.map((act, index) => (index === 2 ? { ...act, boss: null } : act)), finaleBoss: null }), lengthProfile("short"));
  assert.equal(neither.finaleBoss, null, "a saga that ends on no fight is left to");
  assert.equal(neither.sketches[2].boss, null);
  const stored = sagaWithOpeningAct(nobody, parseOpeningActJson(text(opening)), lengthProfile("short"));
  assert.equal(stored.saga.sketches[2].boss.name, "Vaelthorn of the Drowned Choir", "and the arc assembled from it agrees");

  // Act 3 written around a thrall, with no beat at the villain (the run's
  // act, had its JSON been whole): the last beat is given the fight.
  const before = (() => {
    let arc = sagaWithOpeningAct(parseSagaPlanJson(text(plan), lengthProfile("short")), parseOpeningActJson(text(opening)), lengthProfile("short"));
    for (const act of [2, 3]) {
      while (arc.beats.some((beat) => beat.status === "active")) arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
      if (act === 2) arc = applyActDetail(arc, parseActDetailJson(text({ ...act3, bossEvent: null, beats: act3.beats.map((entry) => ({ text: `${entry.text} again`, waypoints: [step("place", "Somewhere")] })) })));
    }
    return arc;
  })();
  const thrallAct = {
    ...act3,
    beats: [act3.beats[0], act3.beats[1], { text: "The dead sigil shows the ward has a gap", waypoints: [step("place", "The throat-stair"), step("narrative", "The ward has a gap")] }],
    bossEvent: { kind: "setpiece", name: "The Thrall of Orsk", detail: "It walks the shore", trigger: "at dusk", actHint: 3 },
  };
  const after = applyActDetail(before, parseActDetailJson(text(thrallAct)));
  const last = after.beats.at(-1);
  assert.deepEqual(last.waypoints.map((waypoint) => `${waypoint.kind}:${waypoint.text}`), ["place:The throat-stair", "narrative:The ward has a gap", "fight:The Tidefather"]);
  assert.equal(after.saga.sketches[2].boss.name, "The Tidefather", "a set piece on the way does not take the final boss's place in the plan");
  assert.ok(after.events.some((event) => event.name === "The Thrall of Orsk"), "the set piece is still a planned moment");
  // An act that is not the saga's last is given nothing it did not write.
  const middle = applyActDetail(playedThroughPure(1), parseActDetailJson(text({ ...thrallAct, bossEvent: null })));
  assert.equal(middle.beats.at(-1).waypoints.some((waypoint) => waypoint.kind === "fight"), false);
  ok("the saga's last act is given its final boss when its planner wrote none, and the plan keeps one name for both");
}

// ---- what the plan keeps is marked as not yet known (the run's two leaks) -----------------
{
  // "The kind the temple's sealed page describes the thrall using as an
  // anchor" came from a quest's hook, and "she is the one whose own purpose
  // sits on the other side of that door" from a cast member's aim: both
  // stood in the GM's prompt in the voice of what the table knows.
  const withSecrets = parseSagaPlanJson(text({
    ...plan,
    cast: [{ name: "Vesh", role: "Maerin's surviving apprentice", agenda: "Finish Maerin's ritual work and free the Tidefather" }],
    subArcs: [{ name: "The Smuggler's Debt", goal: "Recover Pip's stolen pay", hook: "The vanished crew were taken by the Tidefather's thrall", beats: ["Follow the trail of the smuggler boat"] }],
  }), lengthProfile("short"));
  const arc = sagaWithOpeningAct(withSecrets, parseOpeningActJson(text(opening)), lengthProfile("short"));
  const { text: stable, turning } = renderArcPrompt(arc, undefined, { turningApart: true });
  assert.match(stable, /A line marked SECRET is something the party does not know yet: no narration states it or takes it as known, until play reveals it \(a check won, a clue found, someone telling\)\./);
  assert.match(stable, /^- Vesh, Maerin's surviving apprentice \| SECRET aim: Finish Maerin's ritual work and free the Tidefather$/m);
  assert.match(stable, /^- \[sa1\] The Smuggler's Debt \| goal: Recover Pip's stolen pay \| SECRET: The vanished crew were taken by the Tidefather's thrall \| expected: /m, "the goal the party reads stays plain, the tie it must find out is marked");
  assert.doesNotMatch(stable, /\| wants: |\| hook: /);
  assert.doesNotMatch(turning, /SECRET/, "the part read afresh every turn is as it was: marking secrets costs no turn its prompt");
  assert.equal(renderArcForPrompt(arc).includes("SECRET aim: Finish Maerin's ritual work"), true, "a planner reads the same marks");
  ok("a cast member's aim and a quest's hook are marked secret where they stand, and the GM is told what that means for the narration");
}

// ---- the reply schemas ------------------------------------------------------------------
// The subset of JSON Schema the planners' shapes use, checked the way a
// backend's structured outputs would.
function fits(schema, value, where = "reply") {
  if (schema.anyOf) {
    const tries = schema.anyOf.map((option) => fits(option, value, where));
    return tries.some((problem) => !problem) ? "" : tries[0];
  }
  if (schema.type === "null") return value === null ? "" : `${where}: not null`;
  if (schema.type === "string") {
    if (typeof value !== "string") return `${where}: not a string`;
    return schema.enum && !schema.enum.includes(value) ? `${where}: "${value}" is not one of ${schema.enum.join(", ")}` : "";
  }
  if (schema.type === "integer") return Number.isInteger(value) ? "" : `${where}: not a whole number`;
  if (schema.type === "array") {
    if (!Array.isArray(value)) return `${where}: not a list`;
    return value.map((entry, index) => fits(schema.items, entry, `${where}[${index}]`)).find(Boolean) ?? "";
  }
  if (schema.type === "boolean") return typeof value === "boolean" ? "" : `${where}: not a yes or no`;
  if (schema.type === "object") {
    if (typeof value !== "object" || value === null || Array.isArray(value)) return `${where}: not an object`;
    const missing = schema.required.find((key) => !(key in value));
    if (missing) return `${where}: no ${missing}`;
    const extra = Object.keys(value).find((key) => !(key in schema.properties));
    if (extra) return `${where}: ${extra} is not a field`;
    return Object.entries(schema.properties).map(([key, inner]) => fits(inner, value[key], `${where}.${key}`)).find(Boolean) ?? "";
  }
  return `${where}: a schema this check does not read`;
}
function strict(schema, where) {
  if (schema.anyOf) return schema.anyOf.forEach((option) => strict(option, where));
  if (schema.type === "array") return strict(schema.items, `${where}[]`);
  if (schema.type !== "object") return undefined;
  assert.equal(schema.additionalProperties, false, `${where}: allows no other fields`);
  assert.deepEqual(schema.required, Object.keys(schema.properties), `${where}: every field is required, which strict structured outputs ask`);
  for (const [key, inner] of Object.entries(schema.properties)) strict(inner, `${where}.${key}`);
  return undefined;
}

{
  for (const [key, { name, schema }] of Object.entries(PLAN_SCHEMAS)) {
    assert.match(name, /^[a-z_]+$/, `${key}: a name every backend takes`);
    strict(schema, key);
  }
  // A plan writes its villain out; the bare line is the older shape, still read.
  const { antagonist, ...unnamed } = plan;
  const villain = { name: "The Tidefather", kind: "person", face: "", goal: "To rise", reason: "It was bound for a crime it did not do", steps: ["The bell rings", "The ward cracks"], successor: "The Wardenless" };
  assert.equal(fits(PLAN_SCHEMAS.saga.schema, { ...unnamed, villain }), "");
  assert.equal(fits(PLAN_SCHEMAS.saga.schema, { ...unnamed, villain: null }), "", "a premise that rules a villain out goes without");
  assert.match(fits(PLAN_SCHEMAS.saga.schema, plan), /no villain/);
  assert.equal(fits(PLAN_SCHEMAS.sequel.schema, { previousResolution: "The ward held.", ...unnamed, villain }), "");
  assert.equal(fits(PLAN_SCHEMAS.part.schema, { previousResolution: "", ...unnamed, antagonist }), "", "one part of a main quest names its own enemy in a line");
  const parts = [1, 2].map((part) => ({ title: `Part ${part}`, place: "x", goal: "y", boss: boss("The Wardenless") }));
  assert.equal(fits(PLAN_SCHEMAS.quest.schema, { title: "t", premise: "p", stakes: "s", villain, parts, finale: "f", finaleBoss: boss("The Tidefather") }), "");
  assert.equal(fits(PLAN_SCHEMAS.questRevision.schema, { villain, stakes: "s", parts, finale: "f", finaleBoss: null }), "");
  assert.equal(fits(PLAN_SCHEMAS.openingAct.schema, opening), "");
  const written3 = { ...act3, sideQuest: null };
  assert.equal(fits(PLAN_SCHEMAS.actDetail.schema, written3), "");
  assert.equal(fits(PLAN_SCHEMAS.actDetail.schema, { ...written3, bossEvent: null, sideQuest: { name: "n", goal: "g", hook: "h", beats: ["b"] } }), "");
  assert.equal(fits(PLAN_SCHEMAS.extension.schema, { beats: act3.beats, finale: "f", antagonist: "a", newEvents: [] }), "");
  assert.equal(fits(PLAN_SCHEMAS.replot.schema, { stakes: "s", antagonist: "a", actPlan, finale: "f", finaleBoss: null, keepEvents: ["ev1"], newCast: [] }), "");
  assert.equal(fits(PLAN_SCHEMAS.upgrade.schema, { title: "t", plannedActs: 3, sketches: actPlan, finaleBoss: boss("The Tidefather") }), "");
  assert.equal(fits(PLAN_SCHEMAS.waypointFill.schema, { beats: [{ beat: 10, waypoints: act3.beats[0].waypoints }] }), "");
  // The two reads of a chapter's close. A strict reply writes every field,
  // so "as planned" is something it can write: the boss and the allies of an
  // act whose milestone alone changed are left alone.
  const delta = {
    beatsDone: [1], beatsSkipped: [], beatAnnotations: [{ beat: 2, detail: "they paid Corl in silver for the crossing" }], beatRewrites: [], activeBeat: null,
    subArcUpdates: [{ id: "sa1", status: "resolved", resolution: "The contract was paid." }], newSubArcs: [],
    eventsFired: ["ev1"], eventsDropped: [], newEvents: [],
    castUpdates: [{ id: "np1", notes: "Corl rowed them out and waits at the wharf.", status: "unchanged" }], newCast: [],
    sketchUpdates: [{ act: 3, milestone: "The party binds what rang the bell.", boss: "unchanged", allies: null }],
    company: [{ name: "Ferryman Corl", with: true, where: "" }],
    worldArcUpdates: [{ id: "wa1", stance: "opposing", consequence: "" }],
  };
  assert.equal(fits(PLAN_SCHEMAS.refresh.schema, delta), "");
  const read = parseArcDeltaJson(text(delta));
  assert.deepEqual(read.sketchUpdates, [{ act: 3, milestone: "The party binds what rang the bell." }], "the boss and the allies are left as planned");
  assert.deepEqual(read.castUpdates, [{ id: "np1", notes: "Corl rowed them out and waits at the wharf." }], "and so is where the person stands");
  assert.deepEqual(read.eventsFired, ["ev1"]);
  assert.deepEqual(parseArcDeltaJson(text({ ...delta, sketchUpdates: [{ act: 3, milestone: "", boss: null, allies: [] }] })).sketchUpdates, [{ act: 3, boss: null, allies: [] }], "null still says the planned boss is gone");
  assert.match(fits(PLAN_SCHEMAS.refresh.schema, { ...delta, sketchUpdates: [{ act: 3, milestone: "m" }] }), /sketchUpdates\[0\]: no boss/);
  assert.match(fits(PLAN_SCHEMAS.refresh.schema, { ...delta, castUpdates: [{ id: "np1", notes: "", status: "dead" }] }), /"dead" is not one of active, gone, unchanged/);
  assert.equal(fits(PLAN_SCHEMAS.courseCheck.schema, { antagonist: "at large", antagonistQuote: "", stakes: "open", stakesQuote: "", acts: [{ act: 3, state: "ahead", quote: "" }], note: "" }), "");
  assert.match(fits(PLAN_SCHEMAS.courseCheck.schema, { antagonist: "weakened", antagonistQuote: "", stakes: "open", stakesQuote: "", acts: [], note: "" }), /"weakened" is not one of at large, defeated/);
  // The run's reply, as a backend holding the schema would have refused to write it.
  const loose = { ...written3, beats: [act3.beats[0], step("npc", "Ferryman Corl, who rows the party back")] };
  assert.match(fits(PLAN_SCHEMAS.actDetail.schema, loose), /beats\[1\]: no waypoints/);
  assert.match(fits(PLAN_SCHEMAS.actDetail.schema, { ...written3, beats: [{ ...act3.beats[0], waypoints: [step("scene", "x")] }] }), /"scene" is not one of place, npc, item, objective, fight, narrative/);
  ok("every planner's reply has a schema a strict backend takes, which the good replies fit and the run's broken one does not");
}

// ---- a backend's refusal of the schema names the field to drop ---------------------------
{
  assert.equal(unsupportedParamFromError('{"error":{"message":"Invalid schema for response_format \'act_detail\'","param":"response_format"}}'), "response_format");
  assert.equal(unsupportedParamFromError('{"error":{"message":"bad","param":"response_format.json_schema.schema"}}'), "response_format", "a place inside the schema gives up the whole field, not a leaf that is no field");
  assert.equal(unsupportedParamFromError('{"error":{"message":"bad","param":"text.format.schema"}}'), "text");
  assert.equal(unsupportedParamFromError("Unrecognized request argument supplied: response_format"), "response_format");
  ok("a refused schema is read as a field the next call goes without");
}

// ---- with a database and a scripted model -------------------------------------------------
const requests = [];
const script = { details: [], fills: [], plans: [], refreshes: [], refuseSchema: false, silentWithSchema: false, down: false };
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
      ["adding waypoints to the beats", "fill"],
      ["has finished the current act", "detail"],
      ["closing an act", "recap"],
      ["You plot the secret story saga", "plan"],
      ["writing the opening act", "opening"],
      ["You maintain the AI GM's secret story arc", "refresh"],
      ["checking the secret story plan", "course"],
    ];
    const kind = kinds.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, system, user, format: body.response_format ?? null });
    if (script.down) {
      res.writeHead(503, { "Content-Type": "application/json" }).end(text({ error: { message: "The model is loading." } }));
      return;
    }
    if (script.refuseSchema && body.response_format) {
      res.writeHead(400, { "Content-Type": "application/json" }).end(text({ error: { message: "This server was built without grammar support: json_schema is not available." } }));
      return;
    }
    if (script.silentWithSchema && body.response_format) {
      res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content: "" }, finish_reason: "stop" }] }));
      return;
    }
    const replies = {
      detail: () => script.details.shift() ?? act3,
      fill: () => script.fills.shift() ?? { beats: [] },
      recap: () => ({ title: "The Flooded Quarter", recap: "You learned the rite." }),
      plan: () => script.plans.shift() ?? plan,
      opening: () => opening,
      refresh: () => script.refreshes.shift() ?? "{}",
      course: () => "{}",
      other: () => "{}",
    };
    const content = replies[kind]();
    res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content: typeof content === "string" ? content : text(content) }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { generateStoryArc, planExhaustedArc } = await import("../src/lib/dm/arc.ts");

const { createEncounter, endEncounter, insertEnemy, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { arcUpkeepSteps } = await import("../src/lib/dm/arc.ts");
// A chapter's close keeps the arc in steps behind play (chapter-upkeep.ts);
// run here one after the other, as the queue runs them.
async function refreshStoryArc(campaignId, closed) {
  for (const step of arcUpkeepSteps(campaignId, closed)) {
    await step();
  }
}
const { planningFailure } = await import("../src/lib/dm/arc-planning.ts");
const { planningFailureNotice } = await import("../src/lib/dm/arc-planning-logic.ts");
const { listNotifications } = await import("../src/lib/db/notifications.ts");

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
// The rest of the run's party, each with a player of their own.
function seatParty(campaignId) {
  for (const [name, klass] of [["Tobin Brackenhelm", "cleric"], ["Ilvane Merrow", "wizard"], ["Pip Tansy", "rogue"]]) {
    const player = createUser(`p${randomBytes(4).toString("hex")}`, "x");
    createSheet(campaignId, player.id, 1, createSheetSchema.parse({
      name, race: "human", class: klass, abilities: { str: 10, dex: 12, con: 12, int: 12, wis: 12, cha: 10 }, maxHp: 8, ac: 12,
      hitDice: { die: "d8", total: 1, spent: 0 },
      proficiencies: { saves: ["wis", "cha"], skills: ["insight"], languages: ["common"], tools: [], armor: [], weapons: [] },
      equipment: name === "Ilvane Merrow" ? [{ name: "Maerin's final letter", quantity: 1 }] : [],
    }));
  }
}
// Each table has a storyteller of its own (a model name of its own), so a
// schema one of them refused is still sent to the next.
let tables = 0;
function table(title, arc) {
  tables += 1;
  const campaign = createCampaign(lead.id, { title, description: "A test of the plan.", theme: "a drowned town", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false, campaignLength: "short" } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${server.address().port}/v1`, customModel: `fake-${tables}`, imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  createSheet(campaign.id, lead.id, 1, createSheetSchema.parse({
    name: "Grusha Ashtusk", race: "half_orc", class: "barbarian", abilities: { str: 16, dex: 12, con: 14, int: 10, wis: 10, cha: 10 }, maxHp: 14, ac: 14,
    hitDice: { die: "d12", total: 1, spent: 0 },
    proficiencies: { saves: ["str", "con"], skills: ["athletics"], languages: ["common"], tools: [], armor: [], weapons: [] },
  }));
  if (arc) {
    setStoryArc(campaign.id, arc);
  }
  ensureOpenChapter(campaign.id);
  return { id: campaign.id, arc: () => getCampaignById(campaign.id).storyArc };
}
const sent = (kind) => requests.filter((request) => request.kind === kind);
const playedThrough = playedThroughPure;

try {
  // ---- the run's act 3: asked for again, and the act that comes back has its ending ----
  {
    const game = table("Broken act three", playedThrough(2));
    requests.length = 0;
    script.details = [BROKEN_ACT_3, act3];
    assert.equal(await planExhaustedArc(game.id), true);
    assert.equal(sent("detail").length, 2, "the broken reply cost one more call");
    assert.doesNotMatch(sent("detail")[0].user, /could not be read/);
    assert.match(sent("detail")[1].user, /Your last reply could not be read: it was not one well-formed JSON object of the shape asked for\. Write it again, whole\./);
    const beats = game.arc().beats.filter((beat) => beat.act === 3);
    assert.deepEqual(beats.map((beat) => beat.text), act3.beats.map((beat) => beat.text), "the act kept is the one written whole");
    assert.ok(beats.at(-1).waypoints.some((waypoint) => waypoint.kind === "fight" && /Tidefather/.test(waypoint.text)), "and its last beat faces the villain");
    assert.equal(game.arc().finale, act3.finale, "with the finale the broken reply's tail had lost");
    ok("act 3 of the run: the damaged plan is asked for again and the act has its ending");
  }

  // ---- twice unreadable: nothing is patched together, and the next close asks again ------
  {
    const before = playedThrough(2);
    const game = table("Broken twice", before);
    requests.length = 0;
    script.details = [BROKEN_ACT_3, BROKEN_ACT_3];
    assert.equal(await planExhaustedArc(game.id), false);
    assert.equal(sent("detail").length, 2, "one retry, never a loop");
    assert.equal(game.arc().acts, 2, "no act was made of the damage");
    assert.deepEqual(game.arc().beats.map((beat) => beat.text), before.beats.map((beat) => beat.text));
    ok("a plan damaged twice leaves the arc as it was, for the next ask");
  }

  // ---- the schema goes with every planner call ---------------------------------------------
  {
    const game = table("Schema sent", playedThrough(2));
    requests.length = 0;
    script.details = [];
    await planExhaustedArc(game.id);
    const format = sent("detail")[0].format;
    assert.equal(format.type, "json_schema");
    assert.equal(format.json_schema.name, "act_detail");
    assert.equal(format.json_schema.strict, true);
    assert.deepEqual(format.json_schema.schema, PLAN_SCHEMAS.actDetail.schema);

    const fresh = table("Schema on a fresh saga", null);
    requests.length = 0;
    await generateStoryArc(fresh.id);
    assert.equal(sent("plan")[0].format.json_schema.name, "saga_plan");
    assert.equal(sent("opening")[0].format.json_schema.name, "opening_act");
    assert.equal(fresh.arc().beats.length, 3);
    ok("each planner call carries the schema of its own reply");
  }

  // ---- a chapter's close: its two reads carry their schemas too, and an event play --------
  // ---- delivered is credited whenever it was delivered ------------------------------------
  {
    const openingArc = sagaWithOpeningAct(parseSagaPlanJson(text(plan), lengthProfile("short")), parseOpeningActJson(text(opening)), lengthProfile("short"));
    const game = table("Close reads", openingArc);
    const corl = game.arc().events.find((event) => event.name === "Ferryman Corl");
    assert.equal(corl.status, "pending", "the ferryman's crossing is still planned");
    requests.length = 0;
    script.refreshes = [{ eventsFired: [corl.id] }];
    await refreshStoryArc(game.id, { index: 2, title: "The Old Quarter", summary: "The party searched the drowned quarter from Corl's boat.", highlights: [] });
    const refresh = sent("refresh")[0];
    assert.equal(refresh.format.json_schema.name, "arc_refresh");
    assert.equal(refresh.format.json_schema.strict, true);
    assert.deepEqual(refresh.format.json_schema.schema, PLAN_SCHEMAS.refresh.schema);
    // The run's "Corl rows the party out" was delivered a chapter before the
    // close that could have fired it, and stayed planned (cap 0391).
    assert.match(refresh.system, /eventsFired: ids of planned events the chapter, or an earlier chapter of this act, actually delivered: an event that has happened is fired whenever it happened/);
    assert.match(refresh.system, /"boss": \{[^}]*\}\|null\|"unchanged", "allies": string\[\]\|null/, "the shape the prompt asks for is the shape the schema takes");
    assert.equal(game.arc().events.find((event) => event.id === corl.id).status, "fired");
    assert.equal(sent("course")[0].format.json_schema.name, "arc_course_check");
    assert.deepEqual(sent("course")[0].format.json_schema.schema, PLAN_SCHEMAS.courseCheck.schema);
    ok("the chapter refresh and the course check carry their schemas, and the refresh may fire an event delivered in an earlier chapter");
  }

  // ---- a backend that will not take a schema is asked without one, from then on ----------
  {
    const game = table("Schema refused", playedThrough(1));
    requests.length = 0;
    script.details = [act2];
    script.refuseSchema = true;
    assert.equal(await planExhaustedArc(game.id), true, "the act is planned all the same");
    assert.deepEqual(sent("detail").map((request) => Boolean(request.format)), [true, false], "refused once, then asked without");
    assert.equal(game.arc().acts, 2);
    // The next act, same storyteller: the refusal is remembered.
    let arc = game.arc();
    while (arc.beats.some((beat) => beat.status === "active")) {
      arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
    }
    setStoryArc(game.id, arc);
    requests.length = 0;
    assert.equal(await planExhaustedArc(game.id), true);
    assert.deepEqual(sent("detail").map((request) => Boolean(request.format)), [false], "and never sent it again");
    script.refuseSchema = false;

    // One whose grammar leaves the model nothing to write answers 200 with
    // no text: no refusal to read, so the planner's own call asks again.
    const silent = table("Schema leaves it silent", playedThrough(1));
    requests.length = 0;
    script.details = [act2];
    script.silentWithSchema = true;
    assert.equal(await planExhaustedArc(silent.id), true);
    assert.deepEqual(sent("detail").map((request) => Boolean(request.format)), [true, false]);
    assert.doesNotMatch(sent("detail")[1].user, /could not be read/, "the model wrote nothing wrong: it is asked as it was, without the schema");
    script.silentWithSchema = false;
    ok("a storyteller without structured outputs still plans, and pays for the refusal once");
  }

  // ---- act 2 of the run: its planner is told what is wrong, and the rest is put right ----
  {
    // The reply of cap 0391, cut to its steps: a step and a beat that script
    // a hero, and a person step whose person is one.
    const scripted = {
      ...act3,
      title: "The Flooded Quarter",
      bossEvent: null,
      beats: [
        { text: "The drowned quarter's outer gates are reached on foot", waypoints: [step("place", "The drowned quarter's stone gate arch")] },
        { text: "The party searches the flooded scriptorium for Maerin's journal", waypoints: [step("place", "The flooded scriptorium"), step("narrative", "Ilvane finds Maerin's last letter hidden inside her own spellbook"), step("item", "Maerin's final letter")] },
        { text: "Tobin reads the chapel inscriptions with Vesh's guidance", waypoints: [step("place", "The antechamber to the chapel proper"), step("npc", "Tobin reads chapel inscriptions aloud with Vesh confirming translations")] },
      ],
    };
    const game = table("Scripted act two", playedThrough(1));
    seatParty(game.id);
    requests.length = 0;
    // A model that cannot do better: the same act twice.
    script.details = [scripted, scripted];
    assert.equal(await planExhaustedArc(game.id), true);
    assert.equal(sent("detail").length, 2, "asked once more, and no more than once");
    const told = sent("detail")[1].user;
    assert.match(told, /Your last act had these problems\. Write it again, whole, without them:/);
    assert.match(told, /- Beat 2's step "Ilvane finds Maerin's last letter hidden inside her own spellbook" scripts what a player's hero does\./);
    assert.match(told, /- Beat 2's step "Maerin's final letter" asks for a thing the party already carries\./, "the letter is in her pack");
    assert.match(told, /- Beat 3 \("Tobin reads the chapel inscriptions with Vesh's guidance"\) is written as what one hero does\./);
    assert.match(told, /- Beat 3's step "Tobin reads chapel inscriptions aloud with Vesh confirming translations" scripts what a player's hero does\./);
    assert.match(told, /- The act has no fight step\. Give one of its beats a danger that can come to a fight/);
    const beats = game.arc().beats.filter((beat) => beat.act === 2);
    assert.deepEqual(beats.map((beat) => (beat.waypoints ?? []).map((waypoint) => waypoint.text)), [["The drowned quarter's stone gate arch"], ["The flooded scriptorium"], ["The antechamber to the chapel proper", "The Wardenless"]], "what the second ask did not put right, the server did: every step left can be ticked, and the act has its sketch's own fight");

    // A model that can: the better act is the one kept, as written.
    const better = table("Rewritten act two", playedThrough(1));
    seatParty(better.id);
    requests.length = 0;
    script.details = [scripted, { ...act3, title: "The Flooded Quarter", bossEvent: null }];
    await planExhaustedArc(better.id);
    assert.equal(sent("detail").length, 2);
    assert.deepEqual(better.arc().beats.filter((beat) => beat.act === 2).map((beat) => beat.text), act3.beats.map((beat) => beat.text));
    ok("act 2 of the run: steps that script a hero are named to the planner, and dropped when it writes them again");
  }

  // ---- steps written for a beat the lead reworded (cap 1225) -------------------------------
  {
    let arc = playedThrough(2);
    arc = applyActDetail(arc, parseActDetailJson(text(act3)));
    // The lead reworded the act's beats: they stand without steps.
    arc = { ...arc, beats: arc.beats.map((beat) => (beat.act === 3 ? { text: beat.text, status: beat.status, act: 3 } : beat)) };
    const game = table("Reworded beats", arc);
    seatParty(game.id);
    const fight = createEncounter(game.id, "The thrall on the shore", "fight");
    const stats = { ac: 13, maxHp: 27, dexMod: 2, speed: "30 ft.", attacks: [{ name: "Dagger", toHit: 4, damage: "1d4+2", type: "piercing" }], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 2, xp: 450 };
    const thrall = insertEnemy({ encounterId: fight.id, campaignId: game.id, slug: "custom", displayName: "The thrall in Orsk's face", initiative: 12, stats });
    patchEnemyHp(thrall.id, 0, "dead");
    endEncounter(fight.id, "victory");
    const first = game.arc().beats.findIndex((beat) => beat.act === 3) + 1;
    const reply = {
      beats: [
        { beat: first, waypoints: [step("npc", "Talk to Pip and the thrall wearing Orsk's face about the chest cavity"), step("item", "Retrieve the tide-relic anchor from the thrall's chest cavity"), step("objective", "Pip destroys the tide-relic anchor and the thrall collapses"), step("narrative", "The bell stutters: the thrall's signal is broken")] },
        { beat: first + 1, waypoints: [step("npc", "Hire Ferryman Corl to row the party back over the chapel"), step("place", "Descend to the shattered chapel beneath the lake floor")] },
        { beat: first + 2, waypoints: [step("npc", "The thrall wearing Orsk's face, one last time")] },
      ],
    };
    requests.length = 0;
    script.fills = [reply, reply];
    await refreshStoryArc(game.id, { index: 1, title: "The Leash and the Anchor", summary: "The thrall fell on the shore.", highlights: [] });
    assert.equal(sent("fill").length, 2, "the steps were asked for once more");
    assert.match(sent("fill")[1].user, /- Beat \d+'s step "Talk to Pip and the thrall wearing Orsk's face about the chest cavity" names a player's hero as the person to speak with\./);
    assert.match(sent("fill")[1].user, /- Beat \d+'s step "The thrall wearing Orsk's face, one last time" needs someone who is dead or gone\./);
    const written = game.arc().beats.filter((beat) => beat.act === 3).map((beat) => (beat.waypoints ?? []).map((waypoint) => waypoint.text));
    assert.deepEqual(written, [
      ["Retrieve the tide-relic anchor from the thrall's chest cavity", "The bell stutters: the thrall's signal is broken"],
      ["Hire Ferryman Corl to row the party back over the chapel", "Descend to the shattered chapel beneath the lake floor"],
      [],
    ], "a talk with a hero, a hero's own act and a talk with the dead are no steps; a beat left with none is asked about at the next close");
    ok("steps written for a reworded beat are held to the same checks as an act's");
  }

  // ---- F1: a plan that could not be written is told to the lead, not only to the log -----
  {
    const told = () => listNotifications(lead.id).filter((entry) => entry.kind === "story_plan_failed");
    const before = told().length;
    // The first campaign of the run: the plan's reply unreadable twice.
    const game = table("No plan at all", null);
    script.plans = ["I would open with a storm.", "Still no plan."];
    await generateStoryArc(game.id);
    assert.equal(game.arc(), null);
    const failure = planningFailure(game.id);
    assert.deepEqual([failure.what, failure.reason], ["saga", "unreadable"], "the server remembers what failed and why");
    assert.equal(told().length, before + 1, "and whoever steers the story is told");
    const notice = told()[0];
    assert.equal(notice.campaignId, game.id);
    assert.equal(notice.href, `/campaigns/${game.id}`);
    assert.equal(notice.body, "No plan at all: the story's plan could not be written, because the storyteller's answer was not a plan that could be read, twice over. Play goes on without one. Open Chapters, then the GM story arc, to plot it again.");
    assert.equal(notice.body, planningFailureNotice("No plan at all", failure));
    // Asked again and failing again is the trouble they already know of.
    script.plans = ["no", "no"];
    await generateStoryArc(game.id, { force: true });
    assert.equal(told().length, before + 1, "the same failure is not told twice");
    assert.ok(planningFailure(game.id));
    // A plan written: the trouble is over.
    script.plans = [];
    await generateStoryArc(game.id, { force: true });
    assert.equal(game.arc().beats.length, 3);
    assert.equal(planningFailure(game.id), null);

    // The storyteller not answering at all is said as that.
    const silent = table("Storyteller down", null);
    script.down = true;
    await generateStoryArc(silent.id);
    script.down = false;
    assert.deepEqual([planningFailure(silent.id).what, planningFailure(silent.id).reason], ["saga", "unreachable"]);
    assert.match(told()[0].body, /^Storyteller down: the story's plan could not be written, because the storyteller could not be reached\./);

    // An act that could not be planned: the arc stands, the lead is told,
    // and the next plan that lands clears it.
    const act = table("No next act", playedThrough(1));
    script.details = [BROKEN_ACT_3, BROKEN_ACT_3];
    assert.equal(await planExhaustedArc(act.id), false);
    assert.deepEqual([planningFailure(act.id).what, planningFailure(act.id).reason], ["act", "unreadable"]);
    assert.match(told()[0].body, /^No next act: the story's next act could not be planned, because .* Play goes on, and it is tried again when the chapter closes\. Open Chapters, then the GM story arc, to ask now\.$/);
    const known = told().length;
    script.details = [BROKEN_ACT_3, BROKEN_ACT_3];
    await planExhaustedArc(act.id);
    assert.equal(told().length, known, "the retry at the next chapter does not tell them again");
    script.details = [];
    assert.equal(await planExhaustedArc(act.id), true);
    assert.equal(planningFailure(act.id), null);
    ok("a plan that cannot be written is remembered and told to the lead once, and forgotten when one is");
  }

  console.log(`test-arc-plan-shape: ${passed} checks passed`);
} finally {
  server.close();
  removeTempDir(dir);
}
