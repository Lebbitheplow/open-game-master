// The planner knows the story so far (the full campaign run of 2026-12-26).
//
// Every pass after the first plan saw the arc as the GM's prompt renders it
// and one sentence a chapter. Act 2 opened on a boat trip already made, Pip
// became "her", a regenerated plan renamed the ferryman the table had met,
// and the sequel made its villain of the friend the party had just won over
// and let loose what the finale had bound.
//
// 1. pure: the block a planner is given, and what code checks of a plan
//    against it (strangers in roles already taken, a sequel that undoes its
//    saga's ending);
// 2. with a database and a scripted model: a sequel, an act and a regenerated
//    plan are written from the story, and asked for again when they ignore it.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ogm-arc-story-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.OPENAI_COMPAT_CONTEXT = "32768";
register("./lib/register-alias.mjs", import.meta.url);

const { applyActDetail, completeBeat, lengthProfile, parseActDetailJson, parseOpeningActJson, parseSagaPlanJson, sagaWithOpeningAct } = await import("../src/lib/dm/arc-logic.ts");
const { heroLine, pronounsOf, renderStorySoFar, sequelProblems, strangersProblems, STORY_SO_FAR_RULE } = await import("../src/lib/dm/arc-story-logic.ts");

let passed = 0;
function ok(name) {
  passed += 1;
  console.log(`ok: ${name}`);
}
const text = (value) => JSON.stringify(value);
const step = (kind, words) => ({ kind, text: words });
const boss = (name) => ({ name, detail: "x" });
const short = lengthProfile("short");

// ---- the run's saga, as it stood when it ended -----------------------------------------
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
  cast: [{ name: "Vesh", role: "Maerin's surviving apprentice", agenda: "Finish Maerin's ritual work and free the Tidefather" }],
  subArcs: [{ name: "The Ferry Job", goal: "Find out what is pulling people into the water", hook: "The bell is a signal", beats: ["Talk to the families"] }],
};
// The same plan as its planner writes it, with the villain set out.
const written = {
  ...plan,
  villain: { name: "The Tidefather", kind: "person", face: "", goal: "to walk on land again", reason: "the town drowned him for a crime he did not do", steps: ["The bell rings at Harrowmere", "His thralls dig out the drowned old quarter", "He walks into the chapel above the prison"], successor: "The Wardenless" },
};
const opening = {
  beats: [
    { text: "The party arrives on the evening ferry", waypoints: [step("place", "Harrowmere ferry house")] },
    { text: "The residue on the lake points above the old chapel", waypoints: [step("place", "Open lake above the old quarter")] },
    { text: "Three drowned corpses drag swimmers under", waypoints: [step("fight", "The Tide-Spawn")] },
  ],
  events: [],
};
const act = (title, words) => ({
  beats: words.map((line) => ({ text: line, waypoints: [step("place", "Somewhere of its own")] })),
  title,
  milestone: "m",
  finale: "The party decides the Tidefather's fate.",
  bossEvent: null,
  newEvents: [],
  newCast: [],
});
function played(acts) {
  let arc = sagaWithOpeningAct(parseSagaPlanJson(text(plan), short), parseOpeningActJson(text(opening)), short);
  const finish = () => {
    while (arc.beats.some((beat) => beat.status === "active")) {
      arc = completeBeat(arc, arc.beats.findIndex((beat) => beat.status === "active") + 1).arc;
    }
  };
  finish();
  if (acts >= 2) {
    arc = applyActDetail(arc, parseActDetailJson(text(act("The Flooded Quarter", ["The drowned quarter's gates are reached", "Vesh is found in a dry side-chamber", "The Wardenless falls in the flooded gallery"]))));
    finish();
  }
  if (acts >= 3) {
    arc = applyActDetail(arc, parseActDetailJson(text(act("The Tide Rises", ["A thrall wearing a lost face walks the shore", "Corl rows the party back over the chapel", "The Tidefather rises through the gap in the ward"]))));
    arc = { ...arc, beats: arc.beats.map((beat, index) => (index === arc.beats.length - 1 ? { ...beat, detail: "The party bound the Tidefather again: the relic sank into the altar mark and the rite held." } : beat)) };
    finish();
  }
  return arc;
}

const HEROES = [
  { name: "Grusha Ashtusk", gender: "Female", build: "level 3 half orc barbarian", backstory: "Grusha walked out of the high fens after a drowned tide took her clan's winter camp.", companion: false },
  { name: "Ilvane Merrow", gender: "Female", build: "level 3 high elf wizard", backstory: "Ilvane left a lakeside academy after a colleague drowned in a dry room. His last letter is still in her book.", companion: false },
  { name: "Pip Tansy", gender: "Male", build: "level 3 lightfoot halfling rogue", backstory: "Pip ran errands for lake smugglers until a whole boat of them vanished in calm water.", companion: false },
];
const person = (name, more = {}) => ({ name, aliases: [], gender: "", note: "", attitude: "indifferent", location: "", dead: false, withParty: false, captive: false, ...more });
const VESH = person("Vesh", { gender: "Female", note: "A young scholar trapped in a dry side-chamber of the drowned quarter for months", withParty: true, location: "Harrowmere waterfront" });
const CORL = person("Ferryman Corl", { gender: "Male", note: "A weathered old ferryman who has rowed this lake for forty years", location: "The Drowned Chapel" });
const BESSKARA = person("Alderman Besskara", { gender: "Female", note: "A greedy elder; her family built the ferry house", attitude: "hostile" });
const story = {
  heroes: HEROES,
  people: [VESH, CORL, BESSKARA],
  fallen: ["Drowned Sailor 1", "Drowned Sailor 2", "The Wardenless", "The thrall in Orsk's face"],
  chapters: [
    { index: 10, title: "The Tidefather Rises", summary: "The party entered the dry chapel nave, where the ward's gap proved to be cut from the inside.", highlight: "The ward was cut from inside the chapel." },
    { index: 11, title: "The Mark Drinks the Tag", summary: "Ilvane spoke the binding rite at the altar with Vesh's help, the relic sank into Osseth's mark, and the Tidefather folded back through the ward-line. Vesh chose to stay with the party.", highlight: "The rite held." },
  ],
  openScene: "Corl holds the big boat alongside the chapel doors while the lake lies flat and quiet.",
};

// ---- pure: the block ----------------------------------------------------------------------
{
  assert.deepEqual(["Female", "Male", "Nonbinary", "", "free text"].map(pronounsOf), ["she/her", "he/him", "they/them", "", ""]);
  assert.equal(heroLine({ name: "Pip Tansy", gender: "Male" }), "Pip Tansy (he/him)");
  assert.equal(heroLine({ name: "Bram", gender: "" }), "Bram", "nothing is guessed for a sheet that says nothing");

  const block = renderStorySoFar(story, played(3));
  assert.match(block, /^THE STORY SO FAR, as the table played it\. This is what is true now, and it outranks the plan/);
  assert.match(block, /^- Pip Tansy \(he\/him\): level 3 lightfoot halfling rogue\. Backstory, known and theirs from the start: Pip ran errands/m, "the pronouns the run's plans got wrong");
  assert.match(block, /^- Ilvane Merrow \(she\/her\): .*His last letter is still in her book\./m, "the letter a plan sent her to find was hers from the start");
  assert.match(block, /^- Vesh \(she\/her\), travels with the party as their friend: A young scholar trapped .* \| last at Harrowmere waterfront$/m);
  assert.match(block, /^- Alderman Besskara \(she\/her\), hostile: /m);
  assert.match(block, /^Killed in a fight: Drowned Sailor 1; Drowned Sailor 2; The Wardenless; The thrall in Orsk's face\.$/m);
  assert.match(block, /^Beats already played:\nAct 1, "Water Walkers":\n- \[done\] The party arrives on the evening ferry$/m, "finished acts beat by beat, not as the plan's one line");
  assert.match(block, /^- \[done\] The Tidefather rises through the gap in the ward \| what the table did: The party bound the Tidefather again/m, "and what the table made of the finale");
  assert.match(block, /^11\. "The Mark Drinks the Tag": Ilvane spoke the binding rite .* Vesh chose to stay with the party\.$/m, "a chapter is told by its summary, not one sentence of it");
  assert.match(block, /^Where the story stands now, its last lines:\nCorl holds the big boat/m);
  assert.match(STORY_SO_FAR_RULE, /keeps their name, their kin and their pronouns exactly as listed/);

  // Nothing played: nothing said, so the first plan is asked as it always was.
  assert.equal(renderStorySoFar({ heroes: HEROES, people: [], fallen: [], chapters: [], openScene: "" }, null), "");
  // After one scene and no chapter, the scene is the story.
  assert.match(renderStorySoFar({ heroes: [], people: [], fallen: [], chapters: [], openScene: "Hobb Sedge ships his oars." }, null), /its last lines:\nHobb Sedge ships his oars\./);

  // A long campaign: the newest chapters whole, the oldest by a line, inside a budget.
  const long = Array.from({ length: 30 }, (_, index) => ({ index: index + 1, title: `Chapter ${index + 1}`, summary: `Summary ${index + 1}. ${"The party went on. ".repeat(60)}`, highlight: `Highlight ${index + 1}.` }));
  const longBlock = renderStorySoFar({ ...story, chapters: long }, null);
  assert.match(longBlock, /^30\. "Chapter 30": Summary 30\./m);
  assert.match(longBlock, /^1\. "Chapter 1": Highlight 1\.$/m);
  assert.ok(longBlock.length < 14_000, `the block stays a few thousand tokens (${longBlock.length} characters)`);
  // A person is dead once.
  assert.match(renderStorySoFar({ ...story, people: [person("Maerin", { dead: true, attitude: "friendly", location: "The academy" })] }, null), /^- Maerin, DEAD$/m);
  ok("a planner is given who the heroes and the people are, with their pronouns and standing, who fell, what each beat came to and what happened");
}

// ---- pure: a plan that knows nobody the table has met (F5) ---------------------------------
{
  const hobb = person("Hobb Sedge", { gender: "Male", note: "A weathered ferryman who rows the evening crossing" });
  const mira = person("Mira", { note: "Hobb's niece, lost to the lake" });
  // The regenerated plan of the run: new names in the same roles.
  const strangers = text({ cast: [{ name: "Ferryman Aldous", role: "Ferryman and reluctant guide", agenda: "Protect his daughter Marin" }], subArcs: [{ name: "The Fisherman's Daughter", goal: "Find young Marin" }] });
  const problems = strangersProblems(strangers, [hobb, mira]);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^The table has already met Hobb Sedge, Mira, and the plan names none of them\./);
  assert.deepEqual(strangersProblems(text({ cast: [{ name: "Hobb Sedge", role: "ferryman" }] }), [hobb, mira]), []);
  assert.deepEqual(strangersProblems(text({ subArcs: [{ name: "The Ferryman's Niece", goal: "Find Mira before the bell rings" }] }), [hobb, mira]), [], "one of them named is a plan that read the story");
  assert.deepEqual(strangersProblems(strangers, []), [], "nobody met yet: nothing to keep");
  // A title is not a name: "Ferryman Aldous" does not name Ferryman Corl.
  assert.equal(strangersProblems(strangers, [CORL]).length, 1);
  assert.deepEqual(strangersProblems(text({ cast: [{ name: "Corl" }] }), [CORL]), []);
  // The dead are not owed a part.
  assert.deepEqual(strangersProblems(strangers, [person("Maerin", { dead: true })]), []);
  ok("a plan written after play began that names nobody the table has met is found, and one that names any of them is not");
}

// ---- pure: a sequel that undoes the ending (F201) ------------------------------------------
{
  const concluded = played(3);
  // The sequel of the run (cap 1525), cut to its villains.
  const undone = {
    antagonist: "Vesh, Maerin's surviving apprentice, who believes the Tidefather is a god in chains",
    finaleBoss: boss("Vesh and the Unbound Tidefather"),
    sketches: [
      { act: 1, boss: null },
      { act: 2, boss: boss("The Wardenless Reawakened") },
      { act: 3, boss: boss("Vesh and the Unbound Tidefather") },
    ],
  };
  const problems = sequelProblems(undone, concluded, story);
  assert.equal(problems.length, 3, problems.join(" | "));
  assert.match(problems[0], /^The sequel's antagonist \(Vesh\) is Vesh, who ended the last saga at the party's side\. A sequel does not make a villain of someone the table just won over/);
  assert.match(problems[1], /^The sequel's final boss \(Vesh and the Unbound Tidefather\) is the villain of the saga the party just ended\. What became of them stands/);
  assert.match(problems[2], /^The sequel's act 2's boss \(The Wardenless Reawakened\) is The Wardenless, who is dead\. Nobody dead comes back as a boss\.$/);

  const fresh = {
    antagonist: "Guildmaster Pell, who buys what the lake gives up",
    finaleBoss: boss("Guildmaster Pell"),
    sketches: [{ act: 1, boss: boss("The Tally-Man") }, { act: 2, boss: boss("A drowned sailor risen in the nets") }, { act: 3, boss: boss("Guildmaster Pell") }],
  };
  assert.deepEqual(sequelProblems(fresh, concluded, story), [], "a new danger, and a new foe of an old kind, are a sequel");
  // Someone hostile, or met and gone their own way, may well be next.
  assert.deepEqual(sequelProblems({ antagonist: "Alderman Besskara, who wants the lake kept quiet", finaleBoss: boss("Alderman Besskara"), sketches: [] }, concluded, story), []);
  // A prisoner is no friend, and the open quests are the party's leads.
  const held = renderStorySoFar({ ...story, people: [person("Mattis Rennick", { withParty: true, captive: true, heldBy: "Hedda" })], quests: [{ name: "The Tide-Bells", goal: "Find out where the tide-bells were shipped" }] }, null);
  assert.match(held, /^- Mattis Rennick, goes with the party, held prisoner by Hedda$/m);
  assert.match(held, /^Quests the party has open:\n- The Tide-Bells: Find out where the tide-bells were shipped$/m);
  ok("a sequel whose villain is the old villain, a friend just won or someone dead is found; a new danger is not");
}

// ---- with a database and a scripted model ---------------------------------------------------
const requests = [];
const script = { sequels: [], plans: [] };
const freshSequel = {
  previousResolution: "The party bound the Tidefather again at the altar.",
  title: "The Quiet Ledger",
  premise: "With the lake quiet, the men who sold its relics come to collect.",
  stakes: "Harrowmere is bought house by house.",
  antagonist: "Guildmaster Pell, who buys what the lake gives up.",
  actPlan: [
    { title: "The Tally", place: "Harrowmere market row", milestone: "The buyers are found", boss: boss("The Tally-Man"), allies: [], hooks: [] },
    { title: "The Cove", place: "Dried Cove", milestone: "The cargo is stopped", boss: boss("Captain Wren"), allies: [], hooks: [] },
    { title: "The Guildhall", place: "The guildhall", milestone: "The ledger is opened", boss: boss("Guildmaster Pell"), allies: [], hooks: [] },
  ],
  finale: "The ledger is read aloud in the market.",
  finaleBoss: boss("Guildmaster Pell"),
  cast: [{ name: "Vesh", role: "the party's friend", agenda: "learn what Maerin never taught her" }],
  subArcs: [],
};
const undoneSequel = {
  ...freshSequel,
  title: "The Unspoken Line",
  antagonist: "Vesh, Maerin's surviving apprentice, who believes the Tidefather is a god in chains",
  actPlan: freshSequel.actPlan.map((sketch, index) => (index === 2 ? { ...sketch, boss: boss("Vesh and the Unbound Tidefather") } : sketch)),
  finaleBoss: boss("Vesh and the Unbound Tidefather"),
};
const sequelOpening = {
  beats: [
    { text: "The market is quiet and the prices are wrong", waypoints: [step("place", "Harrowmere market row")] },
    { text: "A buyer's mark is found on the ferry house door", waypoints: [step("place", "Harrowmere ferry house")] },
    { text: "The tally-man comes to collect", waypoints: [step("fight", "The Tally-Man")] },
  ],
  events: [],
};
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
      ["Plot the SEQUEL saga", "sequel"],
      ["writing the opening act", "opening"],
      ["You plot the secret story saga", "plan"],
      ["has finished the current act", "detail"],
      ["You design the seed", "setup"],
    ];
    const kind = kinds.find(([words]) => system.includes(words))?.[1] ?? "other";
    requests.push({ kind, system, user });
    const replies = {
      sequel: () => script.sequels.shift() ?? freshSequel,
      opening: () => (user.includes("This is a sequel saga") ? sequelOpening : opening),
      plan: () => script.plans.shift() ?? written,
      detail: () => act("The Flooded Quarter", ["The drowned quarter's gates are reached", "A dry side-chamber is found", "The flooded gallery is crossed"]),
      setup: () => ({ premise: "A bell rings under the lake.", openingScene: "The evening ferry.", secretOutline: "1. The bell." }),
      other: () => "{}",
    };
    const content = replies[kind]();
    res.writeHead(200, { "Content-Type": "application/json" }).end(text({ choices: [{ message: { content: typeof content === "string" ? content : text(content) }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));

const { createUser } = await import("../src/lib/db/users.ts");
const { allocateSeq, createCampaign, getCampaignById, setCampaignStatus, setStoryArc, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { createSheet } = await import("../src/lib/db/sheets.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { closeChapterRow, ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { listNpcs, setNpcState, upsertNpc } = await import("../src/lib/db/npcs.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { storySoFar } = await import("../src/lib/dm/arc-story.ts");
const { createEncounter, endEncounter, insertEnemy, patchEnemyHp } = await import("../src/lib/db/encounters.ts");
const { continueStory, generateStoryArc, planExhaustedArc } = await import("../src/lib/dm/arc.ts");
const { restSaga } = await import("../src/lib/dm/arc-logic.ts");
const { runStorySetup } = await import("../src/lib/dm/setup.ts");

const lead = createUser(`lead${randomBytes(3).toString("hex")}`, "x", { isAdmin: true });
function table(title, arc, settings = {}) {
  const campaign = createCampaign(lead.id, { title, description: "Harrowmere is a fishing town on a cold black lake.", theme: "an eerie lakeside mystery", maxPlayers: 4, startingLevel: 1, difficulty: "normal", gameSettings: { ttsEnabled: false, campaignLength: "short", ...settings } });
  updateStorySettings(campaign.id, { textProvider: "custom", customBaseUrl: `http://127.0.0.1:${server.address().port}/v1`, customModel: "fake", imageGenerationEnabled: false, autoImages: false });
  setCampaignStatus(campaign.id, "active");
  const seat = (name, gender, backstory, owner) =>
    createSheet(campaign.id, owner, 1, createSheetSchema.parse({
      name, gender, backstory, race: "human", class: "rogue", abilities: { str: 10, dex: 14, con: 12, int: 12, wis: 10, cha: 10 }, maxHp: 9, ac: 13,
      hitDice: { die: "d8", total: 1, spent: 0 },
      proficiencies: { saves: ["dex", "int"], skills: ["stealth"], languages: ["common"], tools: [], armor: [], weapons: [] },
    }));
  seat("Pip Tansy", "Male", "Pip ran errands for lake smugglers until a whole boat of them vanished in calm water.", lead.id);
  seat("Ilvane Merrow", "Female", "Ilvane left a lakeside academy after a colleague drowned in a dry room. His last letter is still in her book.", createUser(`p${randomBytes(4).toString("hex")}`, "x").id);
  if (arc) {
    setStoryArc(campaign.id, arc);
  }
  ensureOpenChapter(campaign.id);
  return { id: campaign.id, arc: () => getCampaignById(campaign.id).storyArc };
}
function tell(campaignId, lines) {
  for (const content of lines) {
    insertCampaignMessage({ campaignId, seq: allocateSeq(campaignId), authorType: "dm", userId: null, characterId: null, content });
  }
}
function closeChapter(campaignId, title, summary) {
  const open = ensureOpenChapter(campaignId);
  closeChapterRow(open.id, { title, summary, highlights: [summary.split(". ")[0]], seqEnd: allocateSeq(campaignId) });
}
const sent = (kind) => requests.filter((request) => request.kind === kind);

try {
  // ---- the run's ending: the sequel is written from it, and asked again when it undoes it ----
  {
    const game = table("The ending stands", played(3));
    const vesh = upsertNpc({ campaignId: game.id, name: "Vesh", gender: "Female", trait: "A young scholar trapped in a dry side-chamber for months", location: "Harrowmere waterfront" });
    setNpcState(vesh.id, { ...vesh.state, withParty: true });
    upsertNpc({ campaignId: game.id, name: "Alderman Besskara", gender: "Female", attitude: "hostile", trait: "A greedy elder" });
    const fight = createEncounter(game.id, "The flooded gallery", "fight");
    const stats = { ac: 13, maxHp: 58, dexMod: 1, speed: "30 ft.", attacks: [{ name: "Slam", toHit: 4, damage: "2d6+3", type: "bludgeoning" }], traits: [], resist: "", immune: "", vulnerable: "", conditionImmune: "", cr: 3, xp: 700 };
    patchEnemyHp(insertEnemy({ encounterId: fight.id, campaignId: game.id, slug: "custom", displayName: "The Wardenless", initiative: 10, stats }).id, 0, "dead");
    endEncounter(fight.id, "victory");
    closeChapter(game.id, "The Mark Drinks the Tag", "Ilvane spoke the binding rite at the altar with Vesh's help and the Tidefather folded back through the ward-line. Vesh chose to stay with the party.");
    tell(game.id, ["Corl holds the big boat alongside the chapel doors while the lake lies flat and quiet."]);

    requests.length = 0;
    script.sequels = [undoneSequel, freshSequel];
    // A saga played out rests, and its sequel is plotted when the lead says
    // the story goes on (src/lib/dm/story-ending.ts), never by itself.
    assert.equal(await planExhaustedArc(game.id), false, "nothing is plotted while the story rests");
    assert.equal(sent("sequel").length, 0);
    setStoryArc(game.id, restSaga(game.arc(), 0));
    assert.equal(await continueStory(game.id), true);
    const asked = sent("sequel")[0].user;
    assert.match(asked, /THE STORY SO FAR, as the table played it/);
    assert.match(asked, /^- Vesh \(she\/her\), travels with the party as their friend: /m, "the sequel is told how Vesh stands now, which the arc's cast line (\"wants: free the Tidefather\") does not say");
    assert.match(asked, /^Killed in a fight: The Wardenless\.$/m);
    assert.match(asked, /^1\. "The Mark Drinks the Tag": Ilvane spoke the binding rite .* Vesh chose to stay with the party\.$/m);
    assert.match(asked, /\| what the table did: The party bound the Tidefather again/);
    assert.match(asked, /Everyone in it keeps their name, their kin and their pronouns exactly as listed/);
    assert.match(asked, /^- Pip Tansy \(he\/him\): level 1 /m);
    assert.equal(sent("sequel").length, 2, "the sequel that undid the ending was plotted once more");
    const again = sent("sequel")[1].user;
    assert.match(again, /Your last plan had these problems\. Write it again, whole, without them:/);
    assert.match(again, /- The sequel's antagonist \(Vesh\) is Vesh, who ended the last saga at the party's side\./);
    assert.match(again, /- The sequel's final boss \(Vesh and the Unbound Tidefather\) is the villain of the saga the party just ended\./);
    const after = game.arc();
    assert.equal(after.saga.sagaIndex, 2);
    assert.equal(after.saga.title, "The Quiet Ledger", "and the sequel kept is the one that leaves the ending alone");
    assert.match(after.antagonist, /Guildmaster Pell/);
    assert.match(sent("sequel")[0].system, /An antagonist the party killed, bound, drove off or won over stays so and is never the villain again, and nobody who ended the saga at the party's side turns on it\./);
    ok("the run's ending: the sequel is written from the story as played, and one that undoes it is plotted again");
  }

  // ---- the next act is written from what was told, not from the plan's own line ------------
  {
    const game = table("Act two", played(1));
    upsertNpc({ campaignId: game.id, name: "Corl", gender: "Male", trait: "A weathered old ferryman who has rowed this lake for forty years" });
    closeChapter(game.id, "The Tallyman's Ledger", "Corl rowed the party out over the old chapel and back, and said he would not row them out again.");
    // A table that held him twice before the server learned that a name with
    // a title beside it is the same person: the rows stay two (nothing merges
    // unasked), and the planner is still told of one ferryman.
    const twin = upsertNpc({ campaignId: game.id, name: "Old Hobbard", gender: "Male", trait: "Rows the evening crossing" });
    getDatabase().prepare("UPDATE npcs SET name = 'Ferryman Corl' WHERE id = ?").run(twin.id);
    assert.equal(listNpcs(game.id).filter((npc) => /Corl/.test(npc.name)).length, 2, "two rows on record");
    const ferrymen = storySoFar(game.id).people.filter((person) => /Corl/.test(person.name));
    assert.deepEqual(ferrymen.map((person) => [person.name, person.aliases]), [["Corl", ["Ferryman Corl"]]], "one person, under the name the table met first, also called by the other");
    requests.length = 0;
    assert.equal(await planExhaustedArc(game.id), true);
    const asked = sent("detail")[0].user;
    assert.equal(asked.split("\n").filter((line) => /^- (?:Ferryman )?Corl \(/.test(line)).length, 1, "and listed once");
    assert.match(asked, /^1\. "The Tallyman's Ledger": Corl rowed the party out over the old chapel and back, and said he would not row them out again\.$/m, "act 2 of the run opened on that boat trip again: the planner had one sentence of the chapter, and not this one");
    assert.match(asked, /^- Corl \(he\/him\), indifferent: A weathered old ferryman/m);
    assert.match(asked, /^- Ilvane Merrow \(she\/her\): .*His last letter is still in her book\./m);
    assert.match(asked, /What a hero's backstory or pack already holds is theirs: no beat or step sends the party to find it\./);
    assert.match(asked, /^- Pip Tansy \(he\/him\): level 1 Thief rogue|^- Pip Tansy \(he\/him\): level 1 rogue/m, "and the roster of who is at the table says who he is");
    ok("an act is written from the chapters as they were told, with everyone's pronouns and what is already theirs");
  }

  // ---- a plan asked for after play began (F5) ------------------------------------------------
  {
    const game = table("Regenerated", null);
    upsertNpc({ campaignId: game.id, name: "Hobb Sedge", gender: "Male", trait: "A weathered ferryman who rows the evening crossing", location: "The stone pier at Harrowmere" });
    tell(game.id, ["The evening ferry groans against the stone pier. Hobb Sedge ships his oars and asks the strangers to find his niece Mira before the bell rings again."]);
    const strangers = { ...written, cast: [{ name: "Ferryman Aldous", role: "Ferryman and reluctant guide", agenda: "Protect his daughter Marin" }] };
    const kept = { ...written, cast: [{ name: "Hobb Sedge", role: "ferryman", agenda: "Find his niece Mira" }] };
    requests.length = 0;
    script.plans = [strangers, kept];
    await generateStoryArc(game.id, { force: true });
    const asked = sent("plan")[0].user;
    assert.match(asked, /^- Hobb Sedge \(he\/him\), indifferent: A weathered ferryman who rows the evening crossing \| last at The stone pier at Harrowmere$/m);
    assert.match(asked, /its last lines:\nThe evening ferry groans against the stone pier\. Hobb Sedge ships his oars and asks the strangers to find his niece Mira/);
    assert.match(asked, /The adventure is already under way: act 1 goes on from where the story stands now, with the people already met\./);
    assert.doesNotMatch(asked, /The adventure has not begun yet/);
    assert.equal(sent("plan").length, 2, "a plan of strangers is plotted once more");
    assert.match(sent("plan")[1].user, /- The table has already met Hobb Sedge, and the plan names none of them\./);
    assert.deepEqual(game.arc().cast.map((npc) => npc.name), ["Hobb Sedge"], "and the plan kept knows the ferryman the table met");
    assert.match(sent("opening")[0].user, /^- Hobb Sedge \(he\/him\)/m, "act 1 is written from the same story");

    // Before the first scene nothing has been told, and nothing is said of a story.
    const unplayed = table("Not yet begun", null);
    requests.length = 0;
    script.plans = [];
    await generateStoryArc(unplayed.id);
    assert.doesNotMatch(sent("plan")[0].user, /THE STORY SO FAR/);
    assert.match(sent("plan")[0].user, /^- Pip Tansy \(he\/him\): level 1 /m, "the first plan still reads each hero's pronouns");
    assert.equal(sent("plan").length, 1);
    assert.equal(sent("opening").length, 2, "an act that shows nobody behind it is written once more");
    assert.match(sent("opening")[1].user, /Nothing in the act points at The Tidefather, who is behind the story\./);
    ok("a plan asked for once play has begun is written from what was told, and asked again when it renames the people in it");
  }

  // ---- the seed of the story reads the sheets (F2) --------------------------------------------
  {
    const game = table("Seeded", null, { aiStorySetup: true });
    requests.length = 0;
    await runStorySetup(game.id);
    const asked = sent("setup")[0].user;
    assert.match(asked, /^- Ilvane Merrow \(she\/her\): .*; backstory, to be kept as written: Ilvane left a lakeside academy after a colleague drowned in a dry room\. His last letter is still in her book\./m, "the colleague the seed of the run made a woman is \"he\" in the backstory it was never shown");
    assert.match(asked, /^- Pip Tansy \(he\/him\): /m);
    ok("the story's seed is written with each hero's pronouns and backstory in front of it");
  }

  console.log(`test-arc-story: ${passed} checks passed`);
} finally {
  server.close();
  removeTempDir(dir);
}
