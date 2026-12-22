// What a seat is sent, across everything a release adds at once. Each
// feature's own suite checks its own projection; this one seeds a table a
// person runs with a marked secret on every surface (a place hidden until
// reached, a place changed out of the party's sight, untold news, a GM-only
// and a storyteller-only fact, an unmet person, a secret passage of lore, a
// clue, a clock and what it fills, the GM's part of a recap, another
// player's part, a roll behind the screen) and then reads every member route
// and the stream as a player, as a stranger and signed out. A marked secret
// in any answer fails. The marks all start with ZQ, so one scan covers
// routes written by different hands.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-seat-visibility");

const campaigns = await import("../src/lib/db/campaigns.ts");
const locations = await import("../src/lib/db/locations.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const facts = await import("../src/lib/db/facts.ts");
const lore = await import("../src/lib/db/lore.ts");
const recaps = await import("../src/lib/db/session-recaps.ts");
const transcript = await import("../src/lib/db/voice-transcript.ts");
const rolls = await import("../src/lib/db/rolls.ts");
const { insertFaction } = await import("../src/lib/db/factions.ts");
const { insertStoryClue } = await import("../src/lib/db/story-clues.ts");
const { publishPersisted, forEachEventSince } = await import("../src/lib/events.ts");
const { worldEntryChanged } = await import("../src/lib/workshop/record-events.ts");
const { refOf } = await import("../src/lib/worldforge/model.ts");

const world = await openWorld({ gameSettings: { ttsEnabled: false } });
const id = world.campaignId;
const lead = world.owner;
const alice = world.addUser("alice");
const bram = world.addUser("bram");
const stranger = world.addUser("stranger");
const leadHero = world.addHero({ name: "Lead" });
const mira = world.addHero({ user: alice, name: "Mira" });
const brann = world.addHero({ user: bram, name: "Brann" });

const gm = world.addUser("gm");
campaigns.setCampaignStatus(id, "lobby");
assert.ok(campaigns.joinByInviteCode(gm.id, world.campaign().inviteCode).campaign, "the GM joins");
campaigns.setCampaignStatus(id, "active");
assert.equal(campaigns.setDmMode(id, "human", gm.id)?.dmUserId, gm.id, "the GM takes the seat");

async function call(user, method, name, { body, query = "", params = {} } = {}) {
  if (user) world.signIn(user);
  else globalThis.__odmTestToken = undefined;
  const mod = await world.route(name);
  const response = await mod[method](
    new Request(`http://test/x${query}`, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { params: Promise.resolve({ campaignId: id, ...params }) },
  );
  const text = await response.text();
  return { status: response.status, text };
}

const marks = (text) => [...new Set(text.match(/ZQ[a-z]+/g) ?? [])].sort();

// ---- the table's secrets ----

const town = locations.upsertCurrentLocation({ campaignId: id, name: "Saltmere", layoutDescription: "A grey harbour town." });
const watch = locations.insertKnownLocation({ campaignId: id, name: "Greywatch", layoutDescription: "A keep on the cliff." });
const lair = locations.insertKnownLocation({ campaignId: id, name: "ZQlair Hollow", layoutDescription: "ZQlairdesc under the hill." });
const cellar = locations.insertKnownLocation({ campaignId: id, name: "ZQcellar", layoutDescription: "The lair's lower room." });

const asGm = (method, name, options) => call(gm, method, name, options);
assert.equal((await asGm("PATCH", "campaigns/[campaignId]/overworld", { body: { parent: { locationId: cellar.id, parentName: lair.name } } })).status, 200, "the cellar is filed under the lair");
assert.equal((await asGm("PATCH", "campaigns/[campaignId]/overworld", { body: { placeHidden: { locationId: lair.id, hidden: true } } })).status, 200, "the lair is hidden");
// Out of the party's sight: Greywatch is razed, and so is the hidden lair.
for (const [place, why] of [[watch, "ZQwhywatch"], [lair, "ZQwhylair"]]) {
  const changed = await asGm("PUT", "campaigns/[campaignId]/places/[locationId]", { body: { kind: "razed", why }, params: { locationId: place.id } });
  assert.equal(changed.status, 200, changed.text);
}

facts.insertFact({ campaignId: id, category: "world", subject: "The bell", fact: "It tolls at midnight.", source: "manual" });
facts.insertFact({ campaignId: id, category: "world", subject: "The harbourmaster", fact: "ZQdmfact rings the bell for smugglers.", knownBy: "dm", source: "manual" });
facts.insertFact({ campaignId: id, category: "npc", subject: "Old Tamsin", fact: "ZQstfact only pretends to care for Mira.", knownBy: "storyteller", source: "manual" });
facts.insertFact({ campaignId: id, category: "party", subject: "Mira", fact: "ZQmirafact saw a shadow on the stair.", knownBy: [mira.id], source: "manual" });
facts.insertFact({ campaignId: id, category: "world", subject: "The coast road", fact: "ZQnews the coast road is cut.", knownBy: "dm", source: "simulation", news: true });

const tamsin = npcs.upsertNpc({ campaignId: id, name: "Old Tamsin", role: "bell-keeper" });
npcs.markNpcMet(tamsin.id);
const quell = npcs.upsertNpc({ campaignId: id, name: "ZQnpc Quell", role: "smuggler", trait: "ZQtrait counts boats by lamplight" });

lore.insertLoreEntry({ campaignId: id, category: "history", title: "The Saltmere Bell", body: `Cast a century ago.\n:::secret\nZQloresecret it was cast from a drowned crown.\n:::\nIt hangs in the sea tower.`, tags: [] });
lore.insertLoreEntry({ campaignId: id, category: "history", title: "ZQloredm The Smugglers' Code", body: "Three tolls mean the coast is clear.", tags: [], visibility: "dm" });
const aliased = await asGm("POST", "campaigns/[campaignId]/lore", { body: { category: "history", title: "The Sea Tower", body: "It leans.", tags: [], aliases: ["ZQalias"] } });
assert.equal(aliased.status, 200, aliased.text);

const court = insertFaction(id, {
  name: "The Reed Court",
  goal: "ZQgoal drown the harbour",
  ranks: [{ id: "r1", at: 3, name: "Sworn", title: "", priceShift: 0, stock: [], gift: null, hook: "ZQhook ask them to burn the ledgers" }],
});
// A member the party has never met or heard named, and one it has: the
// Factions panel names only the second (src/lib/dm/faction-view.ts).
npcs.setNpcPlace(quell.id, { factionId: court.id });
npcs.setNpcPlace(tamsin.id, { factionId: court.id });

// An item whose nature the party does not know yet, granted under the name
// its workshop entry goes by: the sheet carries the row and none of what the
// entry holds, its growth least of all (src/lib/db/homebrew.ts).
const homebrewRoute = await world.route("homebrew");
world.signIn(gm);
const brewed = await homebrewRoute.POST(new Request("http://test/x", {
  method: "POST",
  body: JSON.stringify({
    kind: "item",
    name: "The Drowned Blade",
    data: {
      desc: "ZQitemdesc it remembers the crown it was cast from.",
      itemKind: "magic_item",
      rarity: "rare",
      requiresAttunement: false,
      weapon: { category: "martial", kind: "melee", damage: "1d8 slashing", base: "Longsword" },
      effects: [],
      growth: { counter: "tides", feeds: [{ on: "slay", amount: 1 }], stages: [{ at: 2, name: "ZQstage the Crownbreaker", desc: "ZQstagedesc it sings." }] },
    },
  }),
}));
assert.equal(brewed.status, 201, await brewed.clone().text());
world.patch(brann.id, { equipment: [...world.sheet(brann.id).equipment, { name: "The Drowned Blade", qty: 1, identified: false }] });

// A creature with phases ahead of it, in a fight under way: the tracker, the
// board and the TV read the block as it stands, never what it will become
// (src/lib/bestiary/phase-logic.ts).
// The table's lead writes it and opens the fight, as the storyteller's own
// tool does; the GM takes the seat back with the fight under way.
const bestiaryRoute = await world.route("campaigns/[campaignId]/dm/bestiary");
campaigns.setDmMode(id, "ai", gm.id);
campaigns.setDmMode(id, "human", lead.id);
world.signIn(lead);
const boss = await bestiaryRoute.POST(
  new Request("http://test/x", {
    method: "POST",
    body: JSON.stringify({
      from: "draft",
      desc: "",
      draft: {
        name: "Tide Wyrm", ac: 15, maxHp: 100, dexMod: 0, saveMods: {}, speed: "40", cr: 1, size: "Large", type: "dragon",
        attacks: [{ name: "Claw", toHit: 5, damage: "1d6+3", type: "slashing" }], attacksPerTurn: 1, traits: [],
        resist: "", immune: "", vulnerable: "", conditionImmune: "",
        phases: [
          { name: "ZQphase Drowned Fury", at: 50, ac: 19, line: "ZQphaseline the tide turns black.", resist: "ZQphaseresist cold", attacks: [{ name: "ZQphaseattack Brine Spit", toHit: 6, damage: "2d8", type: "cold" }], traits: ["ZQphasetrait Undertow. It drags."] },
          { name: "ZQphaserise Last Tide", at: 0, freshHp: 77 },
        ],
      },
    }),
  }),
  { params: Promise.resolve({ campaignId: id }) },
);
assert.equal(boss.status, 201, await boss.clone().text());
const bossId = (await boss.json()).monster.id;
campaigns.setDmMode(id, "ai", lead.id);
await world.beginFight([{ monster: `homebrew:${bossId}`, count: 1 }]);
assert.equal(campaigns.setDmMode(id, "human", gm.id)?.dmUserId, gm.id, "the GM takes the seat back");
assert.deepEqual(world.enemies()[0]?.stats.phases?.map((phase) => phase.at), [50, 0], "the creature in the fight has both phases ahead of it");

insertStoryClue(id, { revelationId: "", text: "ZQclue a torn page in the ledger", target: null });
const clock = JSON.parse((await asGm("POST", "campaigns/[campaignId]/dm/clocks", { body: { name: "ZQclock the tide rises", segments: 4, attachKind: "threat", fills: "ZQfills the harbour drowns", pace: "manual" } })).text).clock;
assert.ok(clock?.id, "the GM makes a clock");
assert.equal((await asGm("POST", "campaigns/[campaignId]/dm/clocks/[clockId]", { body: { by: 4, reason: "ZQreason the moon" }, params: { clockId: clock.id } })).status, 200, "the clock fills");

world.say("dm", "The bell of Saltmere tolls at midnight.");
world.say("player", "I climb the tower.", mira);
transcript.insertTranscriptLines(id, alice.id, [{ speaker: "Mira", text: "Who rings a bell at midnight?", startedAt: "2026-12-01T20:00:00.000Z", clockLabel: "" }]);
publishPersisted(id, "session_ended", { at: Date.now(), userId: gm.id, name: "gm", number: 1 });
await new Promise((resolve) => setTimeout(resolve, 15));
publishPersisted(id, "session_started", { at: Date.now(), userId: gm.id, name: "gm", number: 2 });
world.say("dm", "In the tower you find a rope cut clean.");

recaps.upsertRecapJob({ campaignId: id, number: 1, fromSeq: 0, toSeq: 3, startedAt: "2026-12-01T19:00:00.000Z", endedAt: "2026-12-01T22:00:00.000Z", boot: "test" });
recaps.saveRecapText(id, 1, {
  party: { leftOff: "At the foot of the tower.", inShort: ["The bell tolled."], story: ["The party came to Saltmere."] },
  gm: { secrets: ["ZQgmrecap the harbourmaster is the ringer."], arcs: ["ZQgmarc the tide clock stands at 4."], quests: [] },
  source: "record",
  attendees: [
    { userId: alice.id, name: "alice", characterId: mira.id, characterName: "Mira" },
    { userId: bram.id, name: "bram", characterId: brann.id, characterName: "Brann" },
  ],
});
recaps.saveSeat({ campaignId: id, number: 1, userId: alice.id, characterId: mira.id, characterName: "Mira", seat: { did: ["ZQmirarecap climbed the tower alone."], rest: [] }, read: false });
recaps.saveSeat({ campaignId: id, number: 1, userId: bram.id, characterId: brann.id, characterName: "Brann", seat: { did: ["Kept watch below."], rest: [] }, read: false });

rolls.insertRoll({
  campaignId: id,
  characterId: brann.id,
  requestedBy: "dm",
  kind: "check",
  detail: "ZQroll Brann is watched from the reeds",
  result: { expression: "1d20", total: 20, rolls: [{ sides: 20, value: 20, kept: true }], modifier: 0 },
  visibility: "dm",
});

// A World tab save of the hidden place, and of its part: what the stream
// carries of them (src/lib/workshop/record-events.ts).
worldEntryChanged(id, refOf("location", lair.id));
worldEntryChanged(id, refOf("location", cellar.id));
// And the map painted for it (src/lib/dm/maps.ts).
publishPersisted(id, "location_map_ready", { locationId: lair.id, image: { url: "/media/ZQmap.png" } });

// ---- what a player is sent ----

const MEMBER_READS = [
  ["campaigns/[campaignId]", ""],
  ["campaigns/[campaignId]/codex", ""],
  ["campaigns/[campaignId]/news", ""],
  ["campaigns/[campaignId]/places", ""],
  ["campaigns/[campaignId]/factions", ""],
  ["campaigns/[campaignId]/lore", ""],
  ["campaigns/[campaignId]/lore", "?as=player"],
  ["campaigns/[campaignId]/tallies", ""],
  ["campaigns/[campaignId]/transcript", ""],
  ["campaigns/[campaignId]/transcript", "?q=bell"],
  ["campaigns/[campaignId]/session-recaps", ""],
  ["campaigns/[campaignId]/overworld", ""],
  ["campaigns/[campaignId]/overworld", "?as=player"],
  ["campaigns/[campaignId]/shops", ""],
  ["campaigns/[campaignId]/discord", ""],
  ["campaigns/[campaignId]/voice-print", ""],
  ["campaigns/[campaignId]/export/sections", ""],
  ["campaigns/[campaignId]/export/sections", "?copy=gm"],
  ["campaigns/[campaignId]/export", "?format=md"],
  ["campaigns/[campaignId]/export", "?format=html"],
  ["campaigns/[campaignId]/export", "?format=md&copy=gm"],
  ["campaigns/[campaignId]/export", "?format=md&session=1"],
  ["campaigns/[campaignId]/sheet/item-magic", `?characterId=${brann.id}`],
  ["campaigns/[campaignId]/sheet", ""],
  ["campaigns/[campaignId]/encounter", ""],
  ["campaigns/[campaignId]/battle-map", ""],
];

// The marks a seat may read: its own.
const OWN = { [alice.id]: ["ZQmirafact", "ZQmirarecap"], [bram.id]: [] };

for (const [user, label] of [[bram, "a player"], [alice, "another player"]]) {
  await test(`${label} is sent no marked secret by any member route`, async () => {
    const leaks = [];
    for (const [name, query] of MEMBER_READS) {
      const answer = await call(user, "GET", name, { query });
      assert.ok(answer.status < 500, `${name}${query} answered ${answer.status}: ${answer.text.slice(0, 200)}`);
      const found = marks(answer.text).filter((mark) => !OWN[user.id].includes(mark));
      if (found.length) leaks.push(`${name}${query}: ${found.join(", ")}`);
    }
    for (const [name, params] of [
      ["campaigns/[campaignId]/session-recaps/[number]", { number: "1" }],
      ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "person", entryId: quell.id }],
      ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "person", entryId: tamsin.id }],
      ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "place", entryId: lair.id }],
      ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "place", entryId: cellar.id }],
      ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "place", entryId: watch.id }],
      ["campaigns/[campaignId]/codex/[kind]/[entryId]", { kind: "place", entryId: town.id }],
    ]) {
      const answer = await call(user, "GET", name, { params });
      const found = marks(answer.text).filter((mark) => !OWN[user.id].includes(mark));
      if (found.length) leaks.push(`${name} ${JSON.stringify(params)}: ${found.join(", ")}`);
    }
    assert.deepEqual(leaks, []);
  });

  await test(`${label}'s stream replays no marked secret`, () => {
    const leaks = [];
    forEachEventSince(id, 0, (event) => {
      const found = marks(JSON.stringify(event.payload)).filter((mark) => !OWN[user.id].includes(mark));
      if (found.length) leaks.push(`${event.type}: ${found.join(", ")}`);
    }, 500, user.id);
    assert.deepEqual(leaks, []);
  });
}

await test("the GM is sent the hidden place and the filled clock on the stream", () => {
  const seen = new Set();
  forEachEventSince(id, 0, (event) => marks(JSON.stringify(event.payload)).forEach((mark) => seen.add(`${event.type}:${mark}`)), 500, gm.id);
  assert.ok(seen.has("location_updated:ZQlair"), "the GM's own map hears of the hidden place");
  assert.ok(seen.has("location_map_ready:ZQmap"), "and of its map");
  assert.ok(seen.has("story_clock_filled:ZQfills"), "the GM hears the clock fill");
});

// The seeds are live: whoever runs the story reads each of them somewhere,
// so a clean answer to a player is the filter's doing and not an empty table.
await test("the GM reads every marked secret through the same routes and the story's own", async () => {
  const seen = new Set();
  const read = async (name, options) => marks((await call(gm, "GET", name, options)).text).forEach((mark) => seen.add(mark));
  for (const [name, query] of MEMBER_READS) await read(name, { query: query.replace("as=player", "as=gm").replace("format=md", "format=md&copy=gm") });
  for (const name of ["campaigns/[campaignId]/dm/clues", "campaigns/[campaignId]/dm/clocks", "campaigns/[campaignId]/dm/next-session", "campaigns/[campaignId]/facts", "homebrew"]) await read(name, {});
  await read("campaigns/[campaignId]/session-recaps/[number]", { params: { number: "1" } });
  await read("campaigns/[campaignId]/codex/[kind]/[entryId]", { params: { kind: "person", entryId: quell.id } });
  await read("campaigns/[campaignId]/codex/[kind]/[entryId]", { params: { kind: "place", entryId: lair.id } });
  const planted = ["ZQlair", "ZQlairdesc", "ZQcellar", "ZQwhywatch", "ZQwhylair", "ZQdmfact", "ZQstfact", "ZQnews", "ZQnpc", "ZQtrait", "ZQloresecret", "ZQloredm", "ZQalias", "ZQgoal", "ZQhook", "ZQclue", "ZQclock", "ZQfills", "ZQgmrecap", "ZQgmarc", "ZQitemdesc", "ZQstage", "ZQstagedesc"];
  assert.deepEqual(planted.filter((mark) => !seen.has(mark)), []);
});

// ---- the story's routes refuse a player, a stranger and a signed-out visitor ----

const GM_ONLY = [
  ["GET", "campaigns/[campaignId]/dm/clues", {}],
  ["GET", "campaigns/[campaignId]/dm/clocks", {}],
  ["GET", "campaigns/[campaignId]/dm/next-session", {}],
  ["GET", "campaigns/[campaignId]/versions", { query: "?kind=clock&id=x" }],
  ["GET", "campaigns/[campaignId]/lore/preview", {}],
  ["POST", "campaigns/[campaignId]/lore/preview", { body: { line: "the bell" } }],
  ["GET", "campaigns/[campaignId]/world/player-view", {}],
  ["GET", "campaigns/[campaignId]/world/proposals", {}],
  ["GET", "campaigns/[campaignId]/session-uploads", {}],
  ["POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "paste", text: "GM: hello" } }],
  ["GET", "campaigns/[campaignId]/session-recaps/[number]/discord", { params: { number: "1" } }],
  ["POST", "campaigns/[campaignId]/session-recaps/[number]/discord", { params: { number: "1" }, body: { action: "post" } }],
  ["POST", "campaigns/[campaignId]/news/[factId]", { params: { factId: "x" } }],
  ["PUT", "campaigns/[campaignId]/places/[locationId]", { params: { locationId: watch.id }, body: { kind: null } }],
  ["POST", "campaigns/[campaignId]/codex/rename", { body: { kind: "place", id: watch.id, to: "Blackwatch" } }],
  ["PATCH", "campaigns/[campaignId]/codex/[kind]/[entryId]", { params: { kind: "place", entryId: lair.id }, body: { shown: true } }],
  ["POST", "campaigns/[campaignId]/dm/clocks/[clockId]", { params: { clockId: clock.id }, body: { by: -1 } }],
  ["POST", "campaigns/[campaignId]/dm/clues/learned", { body: { revelationId: "x", learned: true } }],
  ["POST", "campaigns/[campaignId]/lore/[entryId]/roll", { params: { entryId: "x" }, body: { index: 0 } }],
  ["POST", "campaigns/[campaignId]/sheet/item-magic", { body: { action: "award", characterId: brann.id, itemIndex: 0, amount: 1 } }],
  ["POST", "campaigns/[campaignId]/transcript/speakers", { body: { session: 1, from: "Mira", to: "Brann" } }],
  ["POST", "campaigns/[campaignId]/session-recaps", { body: { action: "backfill" } }],
  ["DELETE", "campaigns/[campaignId]/session-recaps/[number]", { params: { number: "1" } }],
  ["PATCH", "campaigns/[campaignId]/session-recaps/[number]", { params: { number: "1" }, body: { party: { leftOff: "x", inShort: ["x"], story: ["x"] } } }],
];

await test("every route of the story's own refuses a player and the lead at a table a person runs", async () => {
  for (const user of [bram, lead]) {
    for (const [method, name, options] of GM_ONLY) {
      const answer = await call(user, method, name, options);
      assert.equal(answer.status, 403, `${method} ${name} answered ${answer.status} to ${user.username}: ${answer.text.slice(0, 160)}`);
      assert.deepEqual(marks(answer.text), [], `${method} ${name} named a secret in its refusal`);
    }
  }
});

await test("a stranger is told there is no such table, and a signed-out visitor to sign in", async () => {
  for (const [method, name, options] of [...GM_ONLY, ...MEMBER_READS.map(([name, query]) => ["GET", name, { query }])]) {
    const outside = await call(stranger, method, name, options);
    assert.equal(outside.status, 404, `${method} ${name} answered ${outside.status} to a stranger`);
    assert.deepEqual(marks(outside.text), []);
    const nobody = await call(null, method, name, options);
    assert.equal(nobody.status, 401, `${method} ${name} answered ${nobody.status} signed out`);
    assert.deepEqual(marks(nobody.text), []);
  }
});

await test("a player cannot ask for the GM's copy of an export, by link or by job", async () => {
  const job = await call(bram, "POST", "campaigns/[campaignId]/export/jobs", { body: { format: "md", copy: "gm" } });
  assert.equal(job.status, 403);
  const sections = JSON.parse((await call(bram, "GET", "campaigns/[campaignId]/export/sections", { query: "?copy=gm" })).text);
  assert.equal(sections.canGmCopy, false);
});

await test("a player's recap holds their own part and nobody else's; the GM's part is the GM's", async () => {
  const mine = (await call(alice, "GET", "campaigns/[campaignId]/session-recaps/[number]", { params: { number: "1" } })).text;
  assert.ok(mine.includes("ZQmirarecap"));
  const theirs = (await call(bram, "GET", "campaigns/[campaignId]/session-recaps/[number]", { params: { number: "1" } })).text;
  assert.deepEqual(marks(theirs), []);
  const whole = (await call(gm, "GET", "campaigns/[campaignId]/session-recaps/[number]", { params: { number: "1" } })).text;
  assert.ok(whole.includes("ZQgmrecap"));
});

await test("a player forgets their own voice print and is refused another's", async () => {
  assert.equal((await call(bram, "DELETE", "campaigns/[campaignId]/voice-print", { body: { userId: alice.id } })).status, 403);
  assert.equal((await call(bram, "DELETE", "campaigns/[campaignId]/voice-print", { body: {} })).status, 200);
});

await test("a hidden place the party reaches is the players' from then on, old events included", () => {
  locations.upsertCurrentLocation({ campaignId: id, name: lair.name });
  const seen = new Set();
  forEachEventSince(id, 0, (event) => marks(JSON.stringify(event.payload)).forEach((mark) => seen.add(`${event.type}:${mark}`)), 500, bram.id);
  assert.ok(seen.has("location_updated:ZQlair"));
  assert.ok(seen.has("location_map_ready:ZQmap"));
});

// ---- a table the AI runs: the lead steers the story and still plays ----

const ai = await openWorld({ gameSettings: { ttsEnabled: false } });
const aiHero = ai.addHero({ name: "Kara" });
facts.insertFact({ campaignId: ai.campaignId, category: "world", subject: "The harbourmaster", fact: "ZQdmfact rings the bell for smugglers.", knownBy: "dm", source: "manual" });
facts.insertFact({ campaignId: ai.campaignId, category: "npc", subject: "Old Tamsin", fact: "ZQstfact only pretends to care for Kara.", knownBy: "storyteller", source: "manual" });
facts.insertFact({ campaignId: ai.campaignId, category: "npc", subject: "Old Tamsin", fact: "ZQstnews Tamsin has sold the party out.", knownBy: "storyteller", source: "simulation", news: true });
const aiTamsin = npcs.upsertNpc({ campaignId: ai.campaignId, name: "Old Tamsin", role: "bell-keeper" });
npcs.markNpcMet(aiTamsin.id);
ai.say("dm", "The bell tolls.");

await test("the lead who steers an AI table reads the story's secrets and none of the storyteller's own", async () => {
  const seen = new Set();
  const read = async (name, options = {}) => {
    world.signIn(ai.owner);
    const mod = await ai.route(name);
    const response = await mod.GET(new Request(`http://test/x${options.query ?? ""}`), { params: Promise.resolve({ campaignId: ai.campaignId, ...options.params }) });
    marks(await response.text()).forEach((mark) => seen.add(`${name}:${mark}`));
  };
  await read("campaigns/[campaignId]");
  await read("campaigns/[campaignId]/codex");
  await read("campaigns/[campaignId]/codex/[kind]/[entryId]", { params: { kind: "person", entryId: aiTamsin.id } });
  await read("campaigns/[campaignId]/news");
  await read("campaigns/[campaignId]/places");
  await read("campaigns/[campaignId]/facts");
  await read("campaigns/[campaignId]/dm/next-session");
  await read("campaigns/[campaignId]/export", { query: "?format=md&copy=gm" });
  await read("campaigns/[campaignId]/export", { query: "?format=html&copy=gm" });
  const told = [...seen].filter((entry) => /ZQst/.test(entry));
  assert.deepEqual(told, []);
  assert.ok([...seen].some((entry) => entry.endsWith("ZQdmfact")), "the lead does read the story's own secrets");
});

void leadHero;
void aiHero;
ai.close();
world.close();
finish();
