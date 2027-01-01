// What the plan keeps for later, and what it knows of what has been played
// (full campaign of 2026-12-28): the antagonist of act III walked in during
// act II, the act after a monk had been spoken with for eight turns was
// planned without knowing it, an act was renamed as it ended, and one was
// planned with no danger in it.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-arc-secrets-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
register("./lib/register-alias.mjs", import.meta.url);

const { applyArcDelta, completeBeat, normalizeStoryArc, recordActRecap, renderArcPrompt, restSaga, actTitle } = await import("../src/lib/dm/arc-logic.ts");
const { keptForAct, keptForNote, openingName } = await import("../src/lib/dm/arc-secrets-logic.ts");
const { actPlanProblems, repairPlannedBeats, stepFault, withActDanger } = await import("../src/lib/dm/arc-plan-check.ts");
const { namedInPlay } = await import("../src/lib/dm/arc-story-logic.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { allocateSeq, createCampaign, getCampaignById, setStoryArc } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { upsertNpc, getNpcByName } = await import("../src/lib/db/npcs.ts");
const { storySoFar, storySoFarBlock } = await import("../src/lib/dm/arc-story.ts");
const { handleSetNpc, npcRosterForPrompt } = await import("../src/lib/dm/social-tools.ts");

const ok = (name) => console.log(`ok: ${name}`);
const step = (kind, text, done = false) => ({ kind, text, done });

// The run's saga, cut to what these tests read.
const beat = (act, status, text, waypoints = []) => ({ act, status, text, waypoints });
const glassWaste = (more = {}) =>
  normalizeStoryArc({
    premise: "Seven lamp towers keep the road across the Glass Waste open, and three have gone dark.",
    stakes: "Where a lamp goes dark, the road beneath it is gone by morning.",
    antagonist: "Captain Ibbeth of the Third Lamp is a former garrison captain who has turned against the Meridian Compact.",
    beats: [
      beat(1, "done", "The party takes the escort contract from Lamp-Warden Aldric Voss and departs Veydra."),
      beat(1, "done", "At the Tower of the Second Lamp the party finds its keeper fused into glass."),
      beat(2, "active", "At the Halfway Cistern the party finds Hessa Thorn among her maps.", [step("place", "The Halfway Cistern"), step("npc", "Hessa Thorn")]),
      beat(2, "pending", "The Cartographer's Sentinel wakes in the ruins.", [step("fight", "The Cartographer's Sentinel")]),
    ],
    finale: "At the Convergence the party's combined choices determine the Waste's fate.",
    saga: {
      title: "The Glass Waste",
      plannedActs: 5,
      sagaIndex: 1,
      finaleBoss: { name: "The Curator Ascendant", detail: "The Curator with the Cartographer's power" },
      sketches: [
        { act: 1, title: "The Dark Road", milestone: "The road is known to be dying", status: "done", boss: null, allies: [], hooks: [] },
        { act: 2, title: "The Halfway Cistern", milestone: "The lamps are a binding", status: "detailed", boss: { name: "The Cartographer's Sentinel", detail: "" }, allies: ["Hessa Thorn, a surveyor"], hooks: [] },
        { act: 3, title: "The Third Lamp", milestone: "The party confronts Captain Ibbeth, who is dismantling the Third Lamp from inside", place: "The Tower of the Third Lamp", status: "sketch", boss: { name: "Captain Ibbeth and the Glass-Speakers", detail: "" }, allies: [], hooks: [] },
        { act: 4, title: "The Third Path", milestone: "The Curator reveals herself and offers a third path", place: "The Tower of the Fourth Lamp", status: "sketch", boss: { name: "The Curator's Warden", detail: "" }, allies: [], hooks: [] },
        { act: 5, title: "The Convergence", milestone: "All threads meet where seven lamp-lines converge", place: "The Convergence", status: "sketch", boss: { name: "The Curator Ascendant", detail: "" }, allies: [], hooks: [] },
      ],
    },
    cast: [
      { id: "np1", name: "Captain Ibbeth of the Third Lamp", role: "Former garrison commander", agenda: "Dismantle every lamp tower", status: "active" },
      { id: "np2", name: "Hessa Thorn of the Cartography Guild", role: "Surveyor", agenda: "Record the truth", status: "active" },
      { id: "np3", name: "The Curator", role: "Agent of the Ashen Meridian", agenda: "Capture the Cartographer's power", status: "active" },
      { id: "np4", name: "Mother Quill of the Nine Steps", role: "Monastery teacher", agenda: "Bring the binding-songs home", status: "active" },
    ],
    events: [],
    subArcs: [],
    ...more,
  });

// ---- #66: someone the plan keeps for a later act -------------------------------------------
{
  assert.equal(openingName("Captain Ibbeth of the Third Lamp is a former"), "Captain Ibbeth");
  assert.equal(openingName("The Curator"), "The Curator");
  assert.equal(openingName("der Kurator"), "Kurator");
  assert.equal(openingName("灯の番人"), "", "a script with no capitals marks nobody");

  const arc = glassWaste();
  assert.equal(keptForAct(arc, "Captain Ibbeth"), 3);
  assert.equal(keptForAct(arc, "Ibbeth"), 3, "however the GM shortens her name");
  assert.equal(keptForAct(arc, "The Curator"), 4);
  assert.equal(keptForAct(arc, "Hessa Thorn"), null, "she is in the act in play");
  assert.equal(keptForAct(arc, "Mother Quill of the Nine Steps"), null, "the plan never says when: nobody is held back on a guess");
  assert.equal(keptForAct(arc, "Bram the ferryman"), null, "nobody of the plan");
  assert.equal(keptForAct(arc, "Captain Ibbeth", ["Captain Ibbeth"]), null, "the table has met her: that stands");
  const known = { ...arc, cast: arc.cast.map((npc) => (npc.id === "np1" ? { ...npc, notes: "Freed from the jars in act II" } : npc)) };
  assert.equal(keptForAct(known, "Captain Ibbeth"), null);
  ok("someone the plan first uses in a later act is kept for it, and nobody else is");

  const turn = renderArcPrompt(arc, undefined, { play: { met: [] } }).text;
  assert.match(turn, /^Antagonist \(KEEP FOR ACT 3: until then heard of, never met\): Captain Ibbeth/m);
  assert.match(turn, /^- Captain Ibbeth of the Third Lamp \(KEEP FOR ACT 3\), Former garrison commander/m);
  assert.match(turn, /^- Hessa Thorn of the Cartography Guild, Surveyor/m);
  assert.match(turn, /^Act 3 \(ahead, sketch only\): The party confronts Captain Ibbeth/m, "the next act is there to be led up to");
  assert.doesNotMatch(turn, /^Act 4|^Act 5|^Finale|Convergence|Curator Ascendant/m, "what waits behind it, and the finale, a GM has not read and cannot let slip");
  assert.match(turn, /and 2 more sketched acts before the finale/);
  const planner = renderArcPrompt(arc).text;
  assert.match(planner, /^Act 5 \(ahead/m, "a planner reads the whole plan");
  assert.match(planner, /^Finale: At the Convergence/m);
  assert.doesNotMatch(planner, /KEEP FOR/);
  assert.ok(turn.length < planner.length, "and the turn's prompt is the shorter for it");

  // The last act: nothing waits behind it, so the finale is the GM's to run.
  const last = { ...arc, saga: { ...arc.saga, sketches: arc.saga.sketches.map((sketch) => ({ ...sketch, status: "detailed" })) } };
  assert.match(renderArcPrompt(last, undefined, { play: { met: [] } }).text, /^Finale: At the Convergence/m);
  ok("a turn is told of the next act, whom to keep back, and of the finale only once no act waits before it");
}

// ---- #37: an act keeps its name and ends as done -------------------------------------------
{
  let arc = glassWaste();
  for (const number of [3, 4]) {
    arc = completeBeat(arc, number).arc;
  }
  const ended = recordActRecap(arc, { act: 2, sagaIndex: 1, title: "The Halfway Cistern", recap: "You read the lamps' true purpose." });
  assert.equal(ended.saga.sketches[1].status, "done", "the act that was told as over is over");
  assert.equal(ended.saga.sketches[1].title, "The Halfway Cistern");
  assert.equal(actTitle(ended, 2), "The Halfway Cistern");
  assert.equal(ended.saga.sketches[2].status, "sketch");
  // A sequel's act 2 is another act.
  assert.equal(recordActRecap(arc, { act: 2, sagaIndex: 2, title: "Other", recap: "r" }).saga.sketches[1].status, "detailed");

  // An older campaign: its last act was recapped and stayed "detailed".
  const old = normalizeStoryArc({ ...ended, saga: { ...ended.saga, sketches: ended.saga.sketches.map((sketch) => (sketch.act === 2 ? { ...sketch, status: "detailed" } : sketch)) } });
  assert.equal(old.saga.sketches[1].status, "done");

  const over = { ...ended, saga: { ...ended.saga, plannedActs: 2, sketches: ended.saga.sketches.slice(0, 2).map((sketch) => ({ ...sketch, status: "detailed" })) } };
  assert.deepEqual(restSaga(over, 10).saga.sketches.map((sketch) => sketch.status), ["done", "done"]);
  ok("an act that ended is done, the last one too, under the name it opened with");
}

// ---- #40: every act holds a danger ---------------------------------------------------------
{
  const facts = (more = {}) => ({ heroes: ["Sarnivax", "Ode"], gone: [], held: [], company: [], fights: true, language: "english", ...more });
  const talk = [
    { text: "The third bell is found in the drowned cloister", waypoints: [step("place", "The drowned cloister")] },
    { text: "Mother Quill tells what the song is for", waypoints: [step("npc", "Mother Quill")] },
    { text: "The song is carried to the tower", waypoints: [step("place", "The Tower of the Fourth Lamp")] },
  ];
  const problems = actPlanProblems(talk, facts(), { minBeats: 3 });
  assert.equal(problems.length, 1, problems.join(" | "));
  assert.match(problems[0], /^The act has no fight step\..*talk down or slip past/);
  assert.deepEqual(actPlanProblems(talk, facts({ fights: false }), { minBeats: 3 }), [], "a table that asked for few fights is let be");
  assert.deepEqual(actPlanProblems([...talk.slice(0, 2), { ...talk[2], waypoints: [step("fight", "The Curator's outriders")] }], facts(), { minBeats: 3 }), []);

  // What the planner will not write the server does, from the act's own sketch.
  const peaceful = glassWaste({ beats: [beat(1, "done", "The road"), beat(2, "active", "Hessa Thorn is found", [step("npc", "Hessa Thorn")]), beat(2, "pending", "The carvings are read", [step("narrative", "The binding is understood")])] });
  const seated = withActDanger(peaceful, facts(), 2);
  assert.deepEqual(seated.beats[2].waypoints.map((entry) => entry.text), ["The binding is understood", "The Cartographer's Sentinel"]);
  assert.equal(peaceful.beats[2].waypoints.length, 1, "the arc it was given is left as it was");
  assert.equal(withActDanger(peaceful, facts({ fights: false }), 2), peaceful);
  assert.equal(withActDanger(peaceful, facts({ gone: ["The Cartographer's Sentinel"] }), 2), peaceful, "never a foe who already fell");
  assert.equal(withActDanger(glassWaste(), facts(), 2).beats[2].waypoints.length, 2, "an act with a fight stays as written");
  const bossless = { ...peaceful, saga: { ...peaceful.saga, sketches: peaceful.saga.sketches.map((sketch) => ({ ...sketch, boss: null })) } };
  assert.equal(withActDanger(bossless, facts(), 2), bossless, "and nobody is invented");
  ok("an act planned with no danger is asked for again, and gets its own boss when none is written");

  // #67: someone at the party's side is not met again; the step can still be ticked, so it is never dropped.
  assert.equal(stepFault(step("npc", "Captain Ibbeth, freed from the jars"), facts({ company: ["Captain Ibbeth"] })), "company");
  assert.equal(stepFault(step("npc", "Mother Quill"), facts({ company: ["Captain Ibbeth"] })), null);
  assert.equal(stepFault(step("narrative", "Captain Ibbeth tells who gave the order"), facts({ company: ["Captain Ibbeth"] })), null);
  const withHer = glassWaste({ beats: [beat(1, "active", "The road", [step("npc", "Captain Ibbeth")]), beat(1, "pending", "The tower", [step("place", "The tower")])] });
  assert.equal(repairPlannedBeats(withHer, facts({ company: ["Captain Ibbeth"] })), withHer);
  ok("a step to meet someone who travels with the party is named to the planner");
}

// ---- a full thread list never drops an open quest ------------------------------------------
{
  const thread = (index, status) => ({ id: `sa${index}`, name: `Thread ${index}`, goal: "g", hook: "", beats: [], status });
  const full = glassWaste({ subArcs: Array.from({ length: 16 }, (_, index) => thread(index + 1, "active")) });
  const delta = { beatsDone: [], beatsSkipped: [], beatAnnotations: [], activeBeat: null, subArcUpdates: [], newSubArcs: [{ name: "New", goal: "g", hook: "", beats: [] }], eventsFired: [], eventsDropped: [], newEvents: [], castUpdates: [], newCast: [], beatRewrites: [], sketchUpdates: [], worldArcUpdates: [] };
  assert.deepEqual(applyArcDelta(full, delta).subArcs.map((entry) => entry.id), full.subArcs.map((entry) => entry.id), "sixteen open threads: the new one waits");
  const one = { ...full, subArcs: full.subArcs.map((entry) => (entry.id === "sa7" ? { ...entry, status: "resolved" } : entry)) };
  assert.deepEqual(applyArcDelta(one, delta).subArcs.map((entry) => entry.id), full.subArcs.map((entry) => entry.id), "nor while the party has four or more open");
  // Three open and a long past: the oldest settled one makes room.
  const settledLog = { ...full, subArcs: full.subArcs.map((entry, index) => (index > 0 && index < 14 ? { ...entry, status: "resolved" } : entry)) };
  const after = applyArcDelta(settledLog, delta).subArcs;
  assert.equal(after.length, 16);
  assert.ok(!after.some((entry) => entry.id === "sa2") && after.some((entry) => entry.id === "sa1") && after.at(-1).name === "New");
  ok("a full list makes room from what is settled, never from an open quest");
}

// ---- #67: whom the story has named, and #66 at the tool ------------------------------------
{
  const told = [
    "A woman in an undyed robe sits by the cistern and hums. \"Quill,\" she says. \"Mother Quill, when I taught.\"",
    "The road bends east.\n\nQuill folds her hands. \"I will walk with you as far as the fourth tower,\" she says.",
  ];
  assert.deepEqual(namedInPlay(glassWaste(), told, []), [{ name: "Mother Quill", passage: "Quill folds her hands. \"I will walk with you as far as the fourth tower,\" she says." }]);
  assert.deepEqual(namedInPlay(glassWaste(), told, ["Quill"]), [], "someone registered is told by their record");
  assert.deepEqual(namedInPlay(glassWaste(), ["The lamp is a third gone."], []), [], "a common word of a name is nobody");
  assert.deepEqual(namedInPlay(null, told, []), []);

  const lead = createUser("lead", "x");
  const campaign = createCampaign(lead.id, { title: "The Glass Waste", description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" });
  setStoryArc(campaign.id, glassWaste());
  for (const content of told) {
    insertCampaignMessage({ campaignId: campaign.id, seq: allocateSeq(campaign.id), authorType: "dm", content });
  }
  assert.deepEqual(storySoFar(campaign.id).named.map((entry) => entry.name), ["Mother Quill"]);
  assert.match(storySoFarBlock(campaign.id), /People of the plan the story has named, [^\n]*\n- Mother Quill: "Quill folds her hands\. "I will walk with you/);
  const now = () => getCampaignById(campaign.id);

  const ibbeth = handleSetNpc(now(), JSON.stringify({ name: "Captain Ibbeth", attitude: "hostile", gender: "Female", trait: "A former garrison captain" }));
  assert.equal(ibbeth.ok, true, "never refused: a GM may note a villain the party only heard of");
  assert.match(ibbeth.note, /The plan keeps them for act 3: until then the party hears of them, or sees them from afar, and no more\./);
  assert.doesNotMatch(handleSetNpc(now(), JSON.stringify({ name: "Captain Ibbeth", trait: "A former captain" })).note, /The plan keeps them/, "said once");
  assert.doesNotMatch(handleSetNpc(now(), JSON.stringify({ name: "Hessa Thorn", gender: "Female" })).note, /The plan keeps them/);
  assert.equal(npcRosterForPrompt(campaign.id).find((npc) => npc.name === "Captain Ibbeth").met, false);
  upsertNpc({ campaignId: campaign.id, name: "Captain Ibbeth", attitude: "hostile" });
  assert.ok(getNpcByName(campaign.id, "Captain Ibbeth"));
  assert.equal(keptForNote(null, "Captain Ibbeth"), "");
  ok("a planner hears of someone the story named and nobody registered, and the GM hears whom to keep back as they register them");
}

removeTempDir(dir);
