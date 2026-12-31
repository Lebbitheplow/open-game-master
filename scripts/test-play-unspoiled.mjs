// "Play unspoiled" (issue 1688): the lead of a table the AI runs keeps
// steering it and is sent what any other player is sent.
//
// The rule is one line (src/lib/dm/viewer.ts capsForRole: secretStory goes,
// steersStory stays) and this suite holds what hangs from it, at the routes
// and the stream rather than at the screens: a secret hidden by a screen is
// still in the browser. It seeds an AI-run table with a marked secret on
// every surface the lead read before (untold news, a GM-only fact, a person
// not met, a hidden place, a secret passage of lore, a faction's goal, a
// clue, a clock, a roll behind the screen), reads them all as the lead with
// the switch off, so the seeds are known to be live, then turns it on and
// reads again. The marks all start with ZQ, as in test-seat-visibility.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-play-unspoiled");

const campaigns = await import("../src/lib/db/campaigns.ts");
const locations = await import("../src/lib/db/locations.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const facts = await import("../src/lib/db/facts.ts");
const lore = await import("../src/lib/db/lore.ts");
const rolls = await import("../src/lib/db/rolls.ts");
const quests = await import("../src/lib/db/quests.ts");
const { insertFaction } = await import("../src/lib/db/factions.ts");
const { insertCalendarEvent } = await import("../src/lib/db/calendar-events.ts");
const { insertEncounterTemplate } = await import("../src/lib/db/encounter-templates.ts");
const { insertShop } = await import("../src/lib/db/shops.ts");
const { offeredParts } = await import("../src/lib/report-bundle.ts");
const { tableReportViewer } = await import("../src/lib/report-bundle-server.ts");
const { refOf } = await import("../src/lib/worldforge/model.ts");
const { normalizeStoryArc } = await import("../src/lib/dm/arc-logic.ts");
const { insertStoryClue } = await import("../src/lib/db/story-clues.ts");
const { publishPersisted, forEachEventSince } = await import("../src/lib/events.ts");
const { capsForRole, rollAccessFor, viewerCaps } = await import("../src/lib/dm/viewer.ts");
const { EVENT_AUDIENCE } = await import("../src/lib/event-audience.ts");
const { gameSettingsSchema, unspoiledAtCreation } = await import("../src/lib/schemas/game-settings.ts");
const { secretAudience } = await import("../src/lib/dice/secret-audience.ts");

// ---- the rule itself ----

await test("a lead who plays unspoiled steers the table and does not read the GM's side", () => {
  const open = capsForRole("lead", "ai");
  const unspoiled = capsForRole("lead", "ai", true);
  assert.deepEqual([open.steersStory, open.secretStory], [true, true], "as it always was");
  assert.deepEqual([unspoiled.steersStory, unspoiled.secretStory], [true, false]);
  // Everything else is a player's, as it already was for a lead.
  assert.deepEqual({ ...unspoiled, steersStory: false, role: "player" }, capsForRole("player", "ai"));
});

await test("the switch means nothing to a seat a person holds, or once a person runs or steers the table", () => {
  for (const mode of ["steered", "human", "assisted"]) {
    assert.deepEqual(capsForRole("dm", mode, true), capsForRole("dm", mode), `the GM of a ${mode} table reads everything`);
    assert.deepEqual(capsForRole("lead", mode, true), capsForRole("lead", mode), `the lead of a ${mode} table was a player already`);
  }
  assert.deepEqual(capsForRole("ai", "ai", true), capsForRole("ai", "ai"), "the storyteller's own prompt is whole");
  assert.deepEqual(capsForRole("player", "ai", true), capsForRole("player", "ai"));
});

await test("the seats carry the switch to the caps", () => {
  const seats = { ownerUserId: "lead", leadUserId: "lead", humanDmUserId: null, assistantDmUserId: null, dmMode: "ai" };
  assert.equal(viewerCaps(seats, "lead").secretStory, true);
  assert.equal(viewerCaps({ ...seats, unspoiled: true }, "lead").secretStory, false);
  assert.equal(viewerCaps({ ...seats, unspoiled: true }, "lead").steersStory, true);
});

await test("a roll made for the GM reaches an unspoiled lead as it reaches a player", () => {
  const lead = capsForRole("lead", "ai", true);
  const player = capsForRole("player", "ai");
  for (const [visibility, owned] of [["public", []], ["dm", []], ["blind", []], ["self", []], ["self", ["c1"]], ["secret", []], ["secret", ["c1"]]]) {
    const roll = { visibility, characterId: "c1" };
    assert.equal(rollAccessFor(roll, lead, owned), rollAccessFor(roll, player, owned), `${visibility}, owning ${owned.length}`);
  }
  assert.equal(rollAccessFor({ visibility: "dm", characterId: null }, lead), "hidden", "an enemy's initiative, stealth, recharge or save");
  assert.equal(rollAccessFor({ visibility: "blind", characterId: null }, lead), "redacted", "a blind roll still shows that it happened");
  assert.equal(rollAccessFor({ visibility: "dm", characterId: null }, capsForRole("lead", "ai")), "full", "with the switch off the lead reads it");
});

await test("a new table the AI runs starts unspoiled; one from before the switch, and one a person runs, do not", () => {
  assert.equal(gameSettingsSchema.parse({}).playUnspoiled, false, "a stored campaign with no value keeps the view it had");
  assert.equal(unspoiledAtCreation({}, "ai"), true);
  assert.equal(unspoiledAtCreation(undefined, "ai"), true);
  assert.equal(unspoiledAtCreation({ playUnspoiled: false }, "ai"), false, "a creator who says no is kept to it");
  for (const mode of ["steered", "human", "assisted"]) assert.equal(unspoiledAtCreation({}, mode), false, mode);
});

await test("what a lead must hear to keep the table running still reaches one who plays unspoiled; the GM's pings do not", () => {
  const lead = capsForRole("lead", "ai", true);
  for (const type of ["story_ending", "story_languages", "session_recap_discord"]) {
    assert.equal(lead[EVENT_AUDIENCE[type].right], true, type);
  }
  for (const type of ["world_updated", "story_clues_updated", "story_clocks_updated", "story_clock_filled", "world_proposals_ready", "records_changed"]) {
    assert.equal(lead[EVENT_AUDIENCE[type].right], false, type);
    assert.equal(capsForRole("lead", "ai")[EVENT_AUDIENCE[type].right], true, `${type}, with the switch off`);
  }
});

await test("a player's secret roll is not said to reach a lead it does not reach", () => {
  const seat = { dmSeat: false, steersStory: false, aiTable: true };
  // The words as they are written, with no language chosen.
  const plain = (text) => text;
  assert.match(secretAudience(seat, plain), /party lead/);
  assert.doesNotMatch(secretAudience({ ...seat, leadReads: false }, plain), /party lead/);
});

// ---- a table the AI runs ----

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const id = world.campaignId;
const lead = world.owner;
const alice = world.addUser("alice");
const leadHero = world.addHero({ name: "Kara" });
const mira = world.addHero({ user: alice, name: "Mira" });
assert.equal(world.campaign().gameSettings.dmMode, "ai");

async function call(user, method, name, { body, query = "", params = {} } = {}) {
  world.signIn(user);
  const mod = await world.route(name);
  const response = await mod[method](
    new Request(`http://test/x${query}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { params: Promise.resolve({ campaignId: id, ...params }) },
  );
  return { status: response.status, text: await response.text() };
}
const marks = (text) => [...new Set(text.match(/ZQ[a-z]+/g) ?? [])].sort();
const setSwitch = async (on) => {
  const answer = await call(lead, "PATCH", "campaigns/[campaignId]/settings", { body: { playUnspoiled: on } });
  assert.equal(answer.status, 200, answer.text);
  assert.equal(world.campaign().gameSettings.playUnspoiled, on);
};

locations.upsertCurrentLocation({ campaignId: id, name: "Saltmere", layoutDescription: "A grey harbour town." });
const lair = locations.insertKnownLocation({ campaignId: id, name: "ZQlair Hollow", layoutDescription: "ZQlairdesc under the hill." });
assert.equal((await call(lead, "PATCH", "campaigns/[campaignId]/overworld", { body: { placeHidden: { locationId: lair.id, hidden: true } } })).status, 200, "the lead hides the lair");

const bellFact = facts.insertFact({ campaignId: id, category: "world", subject: "The bell", fact: "It tolls at midnight.", source: "manual" });
const secretFact = facts.insertFact({ campaignId: id, category: "world", subject: "The harbourmaster", fact: "ZQdmfact rings the bell for smugglers.", knownBy: "dm", source: "manual" });
facts.insertFact({ campaignId: id, category: "world", subject: "The coast road", fact: "ZQnews the coast road is cut.", knownBy: "dm", source: "simulation", news: true });
const tamsin = npcs.upsertNpc({ campaignId: id, name: "Old Tamsin", role: "bell-keeper" });
npcs.markNpcMet(tamsin.id);
const quell = npcs.upsertNpc({ campaignId: id, name: "ZQnpc Quell", role: "smuggler", trait: "ZQtrait counts boats by lamplight" });
lore.insertLoreEntry({ campaignId: id, category: "history", title: "The Saltmere Bell", body: `Cast a century ago.\n:::secret\nZQloresecret it was cast from a drowned crown.\n:::\nIt hangs in the sea tower.`, tags: [] });
const secretLore = lore.insertLoreEntry({ campaignId: id, category: "history", title: "ZQloredm The Smugglers' Code", body: "Three tolls mean the coast is clear.", tags: [], visibility: "dm" });
const court = insertFaction(id, { name: "The Reed Court", goal: "ZQgoal drown the harbour", ranks: [] });
const cabal = insertFaction(id, { name: "ZQcabal of the Tide", goal: "ZQcabalgoal", ranks: [], hidden: true });
const errand = quests.insertQuest({ campaignId: id, title: "Mend the bell", status: "active" });
const plot = quests.insertQuest({ campaignId: id, title: "ZQquest Unmask the ringer", status: "active", visibility: "dm" });
campaigns.setStoryArc(id, normalizeStoryArc({ premise: "ZQpremise the harbourmaster is the ringer.", beats: [{ text: "ZQbeat the crown is raised.", status: "active", act: 1 }, { text: "The tide turns.", status: "pending", act: 2 }, { text: "The bell is drowned.", status: "pending", act: 3 }] }));
campaigns.setDmOutline(id, "ZQoutline the sea takes the town.");
insertCalendarEvent({ campaignId: id, atInstant: 100000, title: "ZQevent the drowning tide", visibility: "dm" });
const ambush = insertEncounterTemplate({ campaignId: id, name: "ZQfight at the weir", enemies: [], battlefield: "", map: { terrain: "", features: "" }, notes: "", createdByUserId: lead.id });
insertShop(id, { name: "ZQshop The Fence", locationId: lair.id, locationName: "ZQlair Hollow" });
insertStoryClue(id, { revelationId: "", text: "ZQclue a torn page in the ledger", target: null });
const clock = JSON.parse((await call(lead, "POST", "campaigns/[campaignId]/dm/clocks", { body: { name: "ZQclock the tide rises", segments: 4, attachKind: "threat", fills: "ZQfills the harbour drowns", pace: "manual" } })).text).clock;
assert.ok(clock?.id, "the lead makes a clock while they read the GM's side");
world.say("dm", "The bell of Saltmere tolls at midnight.");
const hidden = rolls.insertRoll({
  campaignId: id,
  requestedBy: "dm",
  kind: "check",
  detail: "ZQroll a bandit creeps through the reeds",
  result: { expression: "1d20", total: 1, rolls: [{ sides: 20, value: 1, kept: true }], modifier: 0 },
  visibility: "dm",
});
publishPersisted(id, "roll_result", { roll: hidden, source: "digital" });

// Every route that serves any member, and answered the lead with more.
const MEMBER_READS = [
  ["campaigns", ""],
  ["campaigns/[campaignId]", ""],
  ["campaigns/[campaignId]/rolls", ""],
  ["campaigns/[campaignId]/messages", ""],
  ["campaigns/[campaignId]/codex", ""],
  ["campaigns/[campaignId]/news", ""],
  ["campaigns/[campaignId]/places", ""],
  ["campaigns/[campaignId]/facts", ""],
  ["campaigns/[campaignId]/facts", "?secrets=1"],
  ["campaigns/[campaignId]/factions", ""],
  ["campaigns/[campaignId]/lore", ""],
  ["campaigns/[campaignId]/quests", ""],
  ["campaigns/[campaignId]/timeline", ""],
  ["campaigns/[campaignId]/calendar/events", ""],
  ["campaigns/[campaignId]/realms", ""],
  ["campaigns/[campaignId]/relationships", ""],
  ["campaigns/[campaignId]/languages", ""],
  ["campaigns/[campaignId]/notes", ""],
  ["campaigns/[campaignId]/overworld", ""],
  ["campaigns/[campaignId]/shops", ""],
  ["campaigns/[campaignId]/session-recaps", ""],
  ["campaigns/[campaignId]/world/atlas/party", ""],
  ["campaigns/[campaignId]/import", "?kept=1"],
  ["campaigns/[campaignId]/export/sections", "?copy=gm"],
  ["campaigns/[campaignId]/export", "?format=md&copy=gm"],
  ["campaigns/[campaignId]/encounter", ""],
  ["campaigns/[campaignId]/battle-map", ""],
];
const ENTRIES = [
  ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "person", entryId: quell.id }],
  ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "place", entryId: lair.id }],
];
// The GM's side, whole: these answer nobody but a seat that reads it.
const GM_SIDE = [
  ["GET", "campaigns/[campaignId]/arc", {}],
  ["PATCH", "campaigns/[campaignId]/arc", { body: { op: "skip", beat: 1 } }],
  ["GET", "campaigns/[campaignId]/context-trace", {}],
  ["GET", "campaigns/[campaignId]/world", {}],
  ["GET", "campaigns/[campaignId]/world/region", {}],
  ["GET", "campaigns/[campaignId]/world/export", {}],
  ["GET", "campaigns/[campaignId]/world/player-view", {}],
  ["GET", "campaigns/[campaignId]/world/proposals", {}],
  ["GET", "campaigns/[campaignId]/npcs/review", {}],
  ["GET", "campaigns/[campaignId]/dm/clues", {}],
  ["GET", "campaigns/[campaignId]/dm/clocks", {}],
  ["POST", "campaigns/[campaignId]/dm/clocks/[clockId]", { params: { clockId: clock.id }, body: { by: 1 } }],
  ["GET", "campaigns/[campaignId]/dm/next-session", {}],
  ["GET", "campaigns/[campaignId]/dm/encounter-templates", {}],
  ["GET", "campaigns/[campaignId]/dm/maps", {}],
  ["GET", "campaigns/[campaignId]/dm/npcs", {}],
  ["GET", "campaigns/[campaignId]/versions", { query: "?kind=clock&id=x" }],
  ["GET", "campaigns/[campaignId]/lore/preview", {}],
  ["POST", "campaigns/[campaignId]/lore", { body: { category: "history", title: "A note", body: "x", tags: [] } }],
  ["POST", "campaigns/[campaignId]/news/[factId]", { params: { factId: "x" } }],
  ["PATCH", "campaigns/[campaignId]/overworld", { body: { placeHidden: { locationId: lair.id, hidden: false } } }],
  ["GET", "campaigns/[campaignId]/dm/encounter-templates/company", {}],
  ["POST", "campaigns/[campaignId]/dm/encounter-templates/company", { body: { ref: refOf("faction", cabal.id) } }],
  ["GET", "campaigns/[campaignId]/world/clock-years", {}],
  ["PUT", "campaigns/[campaignId]/world/clock-years", { body: { calendarId: "x", clockYear: 1, worldYear: 1 } }],
  ["DELETE", "campaigns/[campaignId]/world/clock-years", {}],
  ["PATCH", "campaigns/[campaignId]/factions/[factionId]", { params: { factionId: court.id }, body: {} }],
  ["DELETE", "campaigns/[campaignId]/factions/[factionId]", { params: { factionId: cabal.id } }],
  ["PUT", "campaigns/[campaignId]/places/[locationId]", { params: { locationId: lair.id }, body: { kind: "destroyed" } }],
  ["POST", "campaigns/[campaignId]/codex/rename", { body: { kind: "person", id: quell.id, to: "Corin" } }],
  ["DELETE", "campaigns/[campaignId]/codex/rename/[renameId]", { params: { renameId: "x" } }],
  ["PATCH", "campaigns/[campaignId]/codex/[kind]/[entryId]", { params: { kind: "person", entryId: quell.id }, body: { shown: true } }],
];

const readAll = async (user) => {
  const seen = new Set();
  const failed = [];
  for (const [name, query] of MEMBER_READS) {
    const answer = await call(user, "GET", name, { query });
    if (answer.status >= 500) failed.push(`${name}${query} answered ${answer.status}: ${answer.text.slice(0, 160)}`);
    marks(answer.text).forEach((mark) => seen.add(mark));
  }
  for (const [name, params] of ENTRIES) marks((await call(user, "GET", name, { params })).text).forEach((mark) => seen.add(mark));
  assert.deepEqual(failed, []);
  return seen;
};
const streamed = (user) => {
  const seen = new Set();
  forEachEventSince(id, 0, (event) => marks(JSON.stringify(event.payload)).forEach((mark) => seen.add(mark)), 500, user.id);
  return seen;
};
const PLANTED = ["ZQlair", "ZQlairdesc", "ZQdmfact", "ZQnews", "ZQnpc", "ZQtrait", "ZQloresecret", "ZQloredm", "ZQgoal", "ZQroll"];

await test("with the switch off the lead reads every planted secret, through the member routes and the GM's own", async () => {
  await setSwitch(false);
  const seen = await readAll(lead);
  assert.deepEqual(PLANTED.filter((mark) => !seen.has(mark)), [], "each seed is live in a route every member is served by");
  for (const [method, name, options] of GM_SIDE.filter(([method]) => method === "GET")) {
    const answer = await call(lead, method, name, options);
    assert.notEqual(answer.status, 403, `${name} answered 403 to a lead who reads the GM's side: ${answer.text.slice(0, 160)}`);
    marks(answer.text).forEach((mark) => seen.add(mark));
  }
  assert.deepEqual(["ZQclue", "ZQclock", "ZQfills"].filter((mark) => !seen.has(mark)), []);
  assert.ok(streamed(lead).has("ZQroll"), "and the roll behind the screen is on the lead's stream");
});

await test("with it on, no member route answers the lead with a planted secret: the data is absent, not undrawn", async () => {
  await setSwitch(true);
  assert.deepEqual([...(await readAll(lead))].sort(), []);
  // The snapshot is where the table's cast, places and rolls ride.
  const snapshot = JSON.parse((await call(lead, "GET", "campaigns/[campaignId]")).text);
  assert.equal(snapshot.caps.secretStory, false);
  assert.equal(snapshot.caps.steersStory, true);
  assert.equal(snapshot.rolls.some((roll) => roll.id === hidden.id), false, "the bandit's roll is not sent at all");
  assert.equal(snapshot.cast.some((member) => member.id === quell.id), false, "nor the person not met");
  assert.equal(snapshot.cast.some((member) => member.id === tamsin.id), true, "the person met still is");
  const news = JSON.parse((await call(lead, "GET", "campaigns/[campaignId]/news")).text);
  assert.equal(news.canShare, false, "nobody shares news they are not shown");
});

// Every GET of the campaign, found on disk, so a route written tomorrow is
// read here too, with the id of something the party does not know wherever
// its path takes one.
const API = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/app/api/campaigns/[campaignId]");
const ROUTES = fs.readdirSync(API, { recursive: true })
  .map((file) => String(file).split(path.sep).join("/"))
  .filter((file) => file.endsWith("route.ts"))
  .map((file) => ({ name: `campaigns/[campaignId]/${file}`.replace(/\/route\.ts$/, ""), source: fs.readFileSync(path.join(API, file), "utf8") }))
  .sort((a, b) => (a.name < b.name ? -1 : 1));
const HIDDEN_IDS = {
  kind: ["person", "place"],
  entryId: [quell.id, lair.id, secretLore.id],
  ref: [refOf("npc", quell.id), refOf("faction", cabal.id), refOf("lore", secretLore.id)],
  characterId: [leadHero.id],
  sheetId: [mira.id],
  number: ["1"],
  templateId: [ambush.id],
};
const paramSets = (name) =>
  [...name.matchAll(/\[(\w+)\]/g)].map((match) => match[1]).filter((key) => key !== "campaignId")
    .reduce((sets, key) => sets.flatMap((set) => (HIDDEN_IDS[key] ?? ["x"]).map((value) => ({ ...set, [key]: value }))), [{}]);

const sweep = async () => {
  const found = new Map();
  let answered = 0;
  for (const { name, source } of ROUTES) {
    // The stream never ends; its replay is read below.
    if (!/export async function GET\b/.test(source) || name.endsWith("/events")) continue;
    for (const params of paramSets(name)) {
      const answer = await call(lead, "GET", name, { params }).catch((error) => ({ status: 599, text: String(error) }));
      if (answer.status < 400) answered += 1;
      if (marks(answer.text).length) found.set(`${name} ${JSON.stringify(params)}`, marks(answer.text));
    }
  }
  return { found, answered };
};
const SWEPT = ["ZQcabal", "ZQcabalgoal", "ZQquest", "ZQpremise", "ZQbeat", "ZQevent", "ZQfight", "ZQshop"];

// A route that asks only whether the seat steers the story lets an unspoiled
// lead through, so each one is listed here with why its answers hold none of
// the GM's side. A new one fails until its author has asked: does it answer
// with something the party does not know? Then it is requireGmSide,
// requirePrepSight, seesGmSide or seesPrep (src/lib/campaign-api.ts).
const STEERS_ONLY = {
  "runs the table: turns, floors, dice, breaks and seats, all of them in view": [
    "dm-turn/retry", "dm-turn/stop", "floor", "safety/resume", "coordination", "disputes", "disputes/[disputeId]", "session", "table-break", "invite",
    "schedule", "schedule/[sessionId]", "encounter", "encounter/take-out", "party/gather", "party/place", "party/formation", "battle-map/ping", "voice/channels", "ambience",
    "pending-rolls/[pendingRollId]", "pending-rolls/[pendingRollId]/after-roll", "pending-rolls/[pendingRollId]/opportunity", "pending-rolls/[pendingRollId]/watch",
  ],
  "the table's settings and looks": ["settings", "story-settings", "theme", "cover", "discord", "rules"],
  "the party's own sheets, companions, offers and trades": [
    "sheet", "sheet/item-magic", "sheet/pet", "sheet/usage", "sheets/[sheetId]", "sheets/[sheetId]/unknown-gear", "audit/[entryId]/undo", "factions/patron", "party/backstory",
    "companions/adopt", "companions/create", "companions/request", "companions/[characterId]", "companions/[characterId]/keep", "companions/[characterId]/portrait",
    "item-proposals/[proposalId]", "shops/[shopId]/trade",
  ],
  "the transcript the table has read, and what is taken back of it": [
    "messages/[messageId]/edit", "messages/[messageId]/renarrate", "messages/[messageId]/continue", "messages/[messageId]/take-back", "dm/messages/[messageId]/image",
    "audit/revert-turn", "chapters", "chapters/[chapterId]", "chapters/rollback", "lore-check", "pins", "transcript", "transcript/[lineId]", "transcript/speakers", "voice/transcript",
    "session-uploads", "session-uploads/[uploadId]", "session-uploads/[uploadId]/lines", "session-uploads/[uploadId]/pieces", "session-uploads/[uploadId]/voices/[voice]", "voice-print",
    "session-recaps", "session-recaps/[number]", "session-recaps/[number]/discord",
  ],
  "the lead's own words to the storyteller": ["director", "lead-note", "notes", "notes/[noteId]"],
  "writes what was sent and answers with that alone": ["factions", "quests", "locations/[locationId]/map"],
  "reads through seesGmSide or finds nothing for a seat without it": ["facts", "quests/[questId]", "voices", "arc", "arc/ending", "export/sections"],
  "a copy the lead makes out of the campaign on purpose, as turning the switch off is": ["import"],
  "a test fight's table, which has no switch": ["dice-script"],
  "the plain part of the snapshot, the seat's own caps beside it": [""],
};

await test("a route that lets the lead in for steering the story says here why an unspoiled one may read its answer", () => {
  const steering = /\b(requireStoryAuthority|requirePrepAuthority|hasPrepAuthority|steersStory|requireLead|isLead)\(|\.steersStory\b/;
  const found = ROUTES.filter(({ source }) => steering.test(source)).map(({ name }) => name.replace(/^campaigns\/\[campaignId\]\/?/, ""));
  const listed = Object.values(STEERS_ONLY).flat();
  assert.equal(new Set(listed).size, listed.length, "a route is listed twice");
  assert.deepEqual(found.filter((name) => !listed.includes(name)), [], "routes with story authority alone and no reason given");
  assert.deepEqual(listed.filter((name) => !found.includes(name)), [], "listed routes that no longer ask it");
});

await test("with it on, no GET under the campaign answers the lead with a planted secret, whoever wrote the route", async () => {
  await setSwitch(false);
  const open = await sweep();
  const read = new Set([...open.found.values()].flat());
  assert.deepEqual([...PLANTED, ...SWEPT].filter((mark) => !read.has(mark)), [], "the sweep reads every seed while the switch is off");
  await setSwitch(true);
  const { found, answered } = await sweep();
  assert.deepEqual([...found].map(([route, seen]) => `${route}: ${seen.join(", ")}`), []);
  assert.ok(answered > 40, `only ${answered} routes answered: the sweep reads nothing`);
});

await test("with it on, the lead's stream replays no planted secret", () => {
  assert.deepEqual([...streamed(lead)].sort(), []);
});

await test("with it on, the lead is sent exactly what another player is", async () => {
  for (const [name, query] of [["campaigns/[campaignId]/news", ""], ["campaigns/[campaignId]/places", ""], ["campaigns/[campaignId]/rolls", ""], ["campaigns/[campaignId]/codex", ""], ["campaigns/[campaignId]/lore", ""], ["campaigns/[campaignId]/factions", ""]]) {
    const asLead = JSON.parse((await call(lead, "GET", name, { query })).text);
    const asPlayer = JSON.parse((await call(alice, "GET", name, { query })).text);
    // A route may say who may edit; what it shows of the world is the same.
    const shown = (answer) => JSON.stringify(answer.items ?? answer.places ?? answer.rolls ?? answer.entries ?? answer.people ?? answer.factions ?? answer);
    assert.equal(marks(shown(asLead)).join(), marks(shown(asPlayer)).join(), name);
  }
});

await test("with it on, every door to the GM's side refuses the lead, says why, and names no secret", async () => {
  const open = [];
  for (const [method, name, options] of GM_SIDE) {
    const answer = await call(lead, method, name, options);
    if (answer.status !== 403) {
      open.push(`${method} ${name} answered ${answer.status}: ${answer.text.slice(0, 160)}`);
      continue;
    }
    assert.deepEqual(marks(answer.text), []);
    const refusal = JSON.parse(answer.text);
    assert.equal(refusal.unspoiled, true, `${method} ${name}`);
    assert.match(refusal.error, /playing unspoiled/);
  }
  assert.deepEqual(open, []);
  // A player is refused as they always were, and not told of a switch that is not theirs.
  const player = JSON.parse((await call(alice, "GET", "campaigns/[campaignId]/world")).text);
  assert.equal(player.unspoiled, undefined);
});

await test("with it on, a fact or a quest the party does not know is not found by its id, and one it knows is still the lead's to change", async () => {
  for (const [method, name, options] of [
    ["PATCH", "campaigns/[campaignId]/facts", { body: { factId: secretFact.id, pinned: true } }],
    ["PATCH", "campaigns/[campaignId]/facts", { body: { factId: secretFact.id, status: "retired" } }],
    ["PATCH", "campaigns/[campaignId]/quests/[questId]", { params: { questId: plot.id }, body: {} }],
    ["PATCH", "campaigns/[campaignId]/quests/[questId]", { params: { questId: plot.id }, body: { visibility: "party" } }],
    ["DELETE", "campaigns/[campaignId]/quests/[questId]", { params: { questId: plot.id } }],
  ]) {
    const answer = await call(lead, method, name, options);
    assert.equal(answer.status, 404, `${method} ${name} answered ${answer.status}: ${answer.text.slice(0, 160)}`);
    assert.deepEqual(marks(answer.text), []);
  }
  assert.equal(quests.getQuest(plot.id)?.visibility, "dm", "the hidden quest is as it was");
  assert.equal((await call(lead, "PATCH", "campaigns/[campaignId]/facts", { body: { factId: bellFact.id, pinned: true } })).status, 200);
  assert.equal((await call(lead, "PATCH", "campaigns/[campaignId]/quests/[questId]", { params: { questId: errand.id }, body: { status: "active" } })).status, 200);
});

await test("with it on, the lead gives a voice to the people the party knows and is told of no one else", async () => {
  const VOICES = "campaigns/[campaignId]/voices";
  const keys = (answer) => JSON.parse(answer.text).roster.map((entry) => entry.key);
  assert.ok(keys(await call(lead, "GET", VOICES)).includes(`npc:${tamsin.id}`), "the person met is there to be voiced");
  const voice = { voiceId: "nova", speed: 1 };
  assert.equal((await call(lead, "PUT", VOICES, { body: { key: `npc:${tamsin.id}`, voice } })).status, 200);
  const unmet = await call(lead, "PUT", VOICES, { body: { key: `npc:${quell.id}`, voice } });
  assert.equal(unmet.status, 404, "one not met is answered as no one");
  assert.deepEqual(marks(unmet.text), []);
});

await test("with it on, a problem report made by the lead does not offer what the narrator did", async () => {
  const offered = () => offeredParts(tableReportViewer({ campaign: world.campaign(), user: { ...lead, isAdmin: true } })).map((part) => part.id);
  assert.ok(!offered().includes("turnRecords"), "the tool calls and the prompt's trace show the secret story's shape");
  assert.ok(offered().includes("turnTimings"), "the timings hold no secret and still go in");
  await setSwitch(false);
  assert.ok(offered().includes("turnRecords"), "with it off the lead may include them");
  await setSwitch(true);
});

await test("with it on, the lead still runs the table", async () => {
  const fact = await call(lead, "POST", "campaigns/[campaignId]/facts", { body: { category: "world", subject: "The tower", fact: "Its stair is broken." } });
  assert.ok(fact.status < 300, `writing a fact the party knows: ${fact.status} ${fact.text.slice(0, 160)}`);
  for (const [method, name, options] of [
    ["POST", "campaigns/[campaignId]/dm-turn/stop", {}],
    ["POST", "campaigns/[campaignId]/safety/resume", {}],
    ["GET", "campaigns/[campaignId]/director", {}],
    ["GET", "campaigns/[campaignId]/story-settings", {}],
    ["PATCH", "campaigns/[campaignId]/settings", { body: { midGameJoinOpen: true } }],
  ]) {
    const answer = await call(lead, method, name, options);
    assert.notEqual(answer.status, 403, `${method} ${name} refused the lead: ${answer.text.slice(0, 160)}`);
    assert.ok(answer.status < 500, `${method} ${name} answered ${answer.status}`);
  }
  // The player beside them gained nothing.
  assert.equal((await call(alice, "PATCH", "campaigns/[campaignId]/settings", { body: { playUnspoiled: false } })).status, 403);
  assert.equal(world.campaign().gameSettings.playUnspoiled, true);
});

await test("turning it off is the peek: the GM's side is the lead's again", async () => {
  await setSwitch(false);
  const seen = await readAll(lead);
  assert.deepEqual(PLANTED.filter((mark) => !seen.has(mark)), []);
  assert.equal((await call(lead, "GET", "campaigns/[campaignId]/dm/clues")).status, 200);
});

await test("a person who takes the GM seat reads everything, whatever the switch says", async () => {
  await setSwitch(true);
  const gm = world.addUser("gm");
  campaigns.setCampaignStatus(id, "lobby");
  assert.ok(campaigns.joinByInviteCode(gm.id, world.campaign().inviteCode).campaign, "the GM joins");
  campaigns.setCampaignStatus(id, "active");
  assert.equal(campaigns.setDmMode(id, "steered", gm.id)?.dmUserId, gm.id);
  assert.equal(world.campaign().gameSettings.playUnspoiled, true, "the value sleeps");
  const seen = await readAll(gm);
  assert.deepEqual(PLANTED.filter((mark) => !seen.has(mark)), []);
  assert.equal((await call(gm, "GET", "campaigns/[campaignId]/dm/clues")).status, 200);
  // The lead is a player there, refused as a player is.
  const refused = JSON.parse((await call(lead, "GET", "campaigns/[campaignId]/dm/clues")).text);
  assert.equal(refused.unspoiled, undefined);
});

await test("a workshop's owner reads all of it, even one that carries the setting in", () => {
  const seats = campaigns.campaignSeats({ ...world.campaign(), kind: "workshop", gameSettings: { ...world.campaign().gameSettings, dmMode: "ai", playUnspoiled: true } });
  assert.equal(viewerCaps(seats, lead.id).secretStory, true);
});

void leadHero;
void mira;
world.close();
finish();
