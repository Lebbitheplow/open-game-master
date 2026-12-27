// The living world's pure half: place states and their history
// (src/lib/world/place-state-logic.ts), a world arc rung's place effects
// (src/lib/dm/world-arc-logic.ts), word around town (src/lib/world/news-logic.ts)
// and NPCs who change sides (src/lib/dm/npc-allegiance-logic.ts). The rim
// (the tables, the tick, arrival, the routes) is scripts/test-living-world-engine.mjs.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const places = await import("../src/lib/world/place-state-logic.ts");
const arcs = await import("../src/lib/dm/world-arc-logic.ts");
const news = await import("../src/lib/world/news-logic.ts");
const allegiance = await import("../src/lib/dm/npc-allegiance-logic.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

const AT = "2026-12-21T10:00:00.000Z";
const change = (overrides = {}) => ({ kind: "held", factionId: "f1", factionName: "the Iron Hand", why: "the garrison opened the gates", by: "gm", when: "Bloom 4, year 1", at: AT, heard: false, ...overrides });

// ---- place states ----

test("a held place needs its faction", () => {
  assert.ok("error" in places.checkPlaceChange(change({ factionId: "", factionName: "" })));
  assert.ok("change" in places.checkPlaceChange(change()));
  assert.ok("change" in places.checkPlaceChange(change({ kind: "razed", factionId: "", factionName: "" })));
});

test("a state word is read into one of the six", () => {
  assert.equal(places.readPlaceStateKind("Occupied"), "held");
  assert.equal(places.readPlaceStateKind("under siege"), "besieged");
  assert.equal(places.readPlaceStateKind("burned"), "razed");
  assert.equal(places.readPlaceStateKind("flooded"), null);
});

test("a change keeps the state it replaced in the history", () => {
  const held = places.applyPlaceChange(null, [], change());
  assert.equal(held.state.kind, "held");
  assert.deepEqual(held.history, []);
  const razed = places.applyPlaceChange(held.state, held.history, change({ kind: "razed", why: "fire", at: "2026-12-22T00:00:00.000Z" }));
  assert.equal(razed.state.kind, "razed");
  assert.equal(razed.history.length, 1);
  assert.equal(razed.history[0].kind, "held");
});

test("peace is history only when something was wrong", () => {
  assert.deepEqual(places.applyPlaceChange(null, [], change({ kind: null })), { state: null, history: [] });
  const held = places.applyPlaceChange(null, [], change());
  const freed = places.applyPlaceChange(held.state, held.history, change({ kind: null, why: "the siege lifted" }));
  assert.equal(freed.state, null);
  assert.deepEqual(freed.history.map((entry) => entry.kind), ["held", null]);
});

test("the history is capped", () => {
  let state = null;
  let history = [];
  for (let index = 0; index < 20; index += 1) {
    ({ state, history } = places.applyPlaceChange(state, history, change({ kind: index % 2 ? "razed" : "plagued", at: `2026-12-${String(index + 1).padStart(2, "0")}T00:00:00.000Z` })));
  }
  assert.equal(history.length, places.PLACE_HISTORY_MAX);
});

test("the same state twice is no change", () => {
  const held = places.applyPlaceChange(null, [], change()).state;
  assert.ok(places.sameState(held, { kind: "held", factionId: "f1" }));
  assert.ok(!places.sameState(held, { kind: "held", factionId: "f2" }));
  assert.ok(!places.sameState(held, { kind: "besieged", factionId: "f1" }));
  assert.ok(places.sameState(null, { kind: null }));
});

test("a player sees only what the party heard", () => {
  const first = places.applyPlaceChange(null, [], change({ heard: true }));
  const secret = places.applyPlaceChange(first.state, first.history, change({ kind: "razed", heard: false }));
  // The GM sees the razing; a player still sees the town held.
  assert.equal(places.placeStateForSeat(secret.state, secret.history, true).state.kind, "razed");
  const seen = places.placeStateForSeat(secret.state, secret.history, false);
  assert.equal(seen.state.kind, "held");
  assert.deepEqual(seen.history, []);
  // Nothing heard at all: nothing shown.
  const unheard = places.applyPlaceChange(null, [], change());
  assert.equal(places.placeStateForSeat(unheard.state, unheard.history, false).state, null);
  // Hearing it shows it all.
  const heard = places.hearPlaceState(secret.state, secret.history);
  assert.ok(heard.changed);
  assert.equal(places.placeStateForSeat(heard.state, heard.history, false).state.kind, "razed");
  assert.equal(places.placeStateForSeat(heard.state, heard.history, false).history.length, 1);
});

test("news and GAME STATE read in plain words", () => {
  assert.equal(places.placeNewsText("Millbrook", change(), null), "Millbrook is now held by the Iron Hand: the garrison opened the gates.");
  const held = places.applyPlaceChange(null, [], change()).state;
  assert.equal(places.placeNewsText("Millbrook", { kind: null, why: "" }, held), "Millbrook is no longer held by the Iron Hand.");
  assert.equal(places.placeStateLine("Millbrook", held), "Millbrook: held by the Iron Hand since Bloom 4, year 1 (the garrison opened the gates) [the party has not heard]");
});

test("GAME STATE names only the place here and the places its routes lead to", () => {
  const stated = [{ name: "Millbrook" }, { name: "Fairhaven" }, { name: "Far Away" }];
  assert.deepEqual(places.placesThatMatter({ name: "Millbrook", parentName: null, connections: ["fairhaven", "Nowhere"] }, stated), ["Millbrook", "Fairhaven"]);
  assert.deepEqual(places.placesThatMatter({ name: "Inn", parentName: "Fairhaven", connections: [] }, stated), ["Fairhaven"]);
  assert.deepEqual(places.placesThatMatter(null, stated), []);
});

test("a faction keeps one hue everywhere", () => {
  assert.equal(places.factionHue("f1"), places.factionHue("f1"));
  assert.ok(places.factionHue("f1") >= 0 && places.factionHue("f1") < 360);
});

// ---- world arc rungs ----

const RUNGS = ["whisper", "omen", "march", "siege", "fall"];

test("a rung's place effect is kept from the generation JSON", () => {
  const [arc] = arcs.parseWorldArcsJson(
    JSON.stringify([
      {
        name: "The Warlord's March",
        driver: "the Iron Hand",
        rungs: RUNGS,
        places: [
          { rung: 3, place: "Millbrook", state: "under siege", faction: "the Iron Hand" },
          { rung: 4, place: "Millbrook", state: "held", faction: "the Iron Hand" },
          { rung: 2, place: "The Black Camp", state: null, reveal: true },
          { rung: 9, place: "Nowhere", state: "razed" },
          { rung: 1, place: "", state: "razed" },
          { rung: 1, place: "Fairhaven", state: "flooded" },
        ],
      },
    ]),
  );
  assert.deepEqual(arc.places, [
    { rung: 3, place: "Millbrook", state: "besieged", faction: "the Iron Hand", reveal: false },
    { rung: 4, place: "Millbrook", state: "held", faction: "the Iron Hand", reveal: false },
    { rung: 2, place: "The Black Camp", state: null, faction: "", reveal: true },
  ]);
});

// The run of 2026-12-26: "Pip hears rumours of a boat crew that vanished on a
// calm night with his pay" and "Tobin's old temple bells crack" as rungs of
// what the WORLD does.
test("a rung that names a player's hero is dropped, and place effects move with their rungs", () => {
  const [arc] = arcs.normalizeWorldArcs([
    {
      name: "The Smuggler's Wake",
      rungs: [
        "Pip hears rumours of a boat crew that vanished on a calm night with his pay.",
        "The cove is nearly dry; a smuggling vessel rests above the waterline.",
        "Town folk avoid the cove route.",
        "The cove dries completely.",
      ],
      places: [{ rung: 0, place: "Dried Cove", state: null, reveal: true }, { rung: 3, place: "Dried Cove", state: "abandoned" }],
    },
  ]);
  const [kept] = arcs.withoutHeroRungs([arc], ["Pip Tansy", "Tobin Brackenhelm"]);
  assert.equal(kept.rungs.length, 3);
  assert.ok(kept.rungs.every((rung) => !/Pip/.test(rung)));
  assert.deepEqual(kept.places.map((effect) => [effect.rung, effect.state]), [[2, "abandoned"]]);
  // Nobody named: the arc as it was.
  assert.deepEqual(arcs.withoutHeroRungs([arc], ["Grusha Ashtusk"]), [arc]);
  // A name is a name as written: a hero called Rose does not take "the lake rose".
  const [lake] = arcs.normalizeWorldArcs([{ name: "The Thinning Ward", rungs: ["The lake rose three inches overnight.", "Fish prices double.", "Three households leave."] }]);
  assert.deepEqual(arcs.withoutHeroRungs([lake], ["Rose Thorn"]), [lake]);
  // Too few rungs left to climb: no arc.
  const [short] = arcs.normalizeWorldArcs([{ name: "The Cracked Bells", rungs: ["Tobin's old temple bells crack.", "The order sends a lay-priest.", "The shore is sealed."] }]);
  assert.deepEqual(arcs.withoutHeroRungs([short], ["Tobin Brackenhelm"]), []);
});

test("an arc with no places still parses, with none", () => {
  const [arc] = arcs.normalizeWorldArcs([{ name: "Quiet", rungs: RUNGS }]);
  assert.deepEqual(arc.places, []);
});

test("the effects of the rung just reached", () => {
  const [arc] = arcs.normalizeWorldArcs([{ name: "March", rungs: RUNGS, places: [{ rung: 1, place: "A", state: "razed" }, { rung: 2, place: "B", state: "ruined" }] }]);
  assert.deepEqual(arcs.rungPlaceEffects({ ...arc, rung: 1 }).map((effect) => effect.place), ["A"]);
  assert.deepEqual(arcs.rungPlaceEffects({ ...arc, rung: 0 }), []);
  const advanced = arcs.advanceWorldArc({ ...arc, rung: 1 });
  assert.deepEqual(arcs.rungPlaceEffects(advanced.arc).map((effect) => effect.place), ["B"]);
  // A hand-built arc without places reads as none.
  assert.deepEqual(arcs.rungPlaceEffects({ rung: 0 }), []);
});

// ---- word around town ----

const fact = (id, overrides = {}) => ({
  id,
  category: "world",
  subject: "",
  fact: `Fact ${id}`,
  knownBy: "dm",
  news: true,
  heardAt: "",
  createdAt: `2026-12-${String(10 + Number(id.replace(/\D/g, "") || 0)).padStart(2, "0")}T00:00:00.000Z`,
  status: "active",
  ...overrides,
});

test("arriving hears every word about the place and the latest from elsewhere", () => {
  const facts = [
    fact("n1", { subject: "Millbrook", category: "location" }),
    fact("n2", { subject: "Old Mill", category: "location" }),
    fact("n3"),
    fact("n4"),
    fact("n5"),
    fact("n6"),
    fact("n7", { knownBy: "storyteller" }),
    fact("n8", { knownBy: "party" }),
    fact("n9", { news: false }),
    fact("n10", { knownBy: ["c1"] }),
  ];
  const ids = news.newsHeardOnArrival(facts, { name: "Millbrook", parentName: null, partNames: ["Old Mill"] });
  assert.deepEqual(ids, ["n2", "n1", "n6", "n5", "n4"]);
  assert.deepEqual(news.newsHeardOnArrival(facts, { name: "Elsewhere", parentName: null, partNames: [] }, 0), []);
});

// The places of the run of 2026-12-26, where nine of eleven "Word reaches
// you" lines landed under a lake.
const HARROWMERE = ["harbour", "town", "dungeon", "town", "market", "market", null];
const DROWNED_QUARTER = [null, "dungeon", null, "ruins", "dungeon", "dungeon", "temple", "dungeon", "cave"];

test("word reaches a street, a market, a harbour and a tavern, and a building only inside a settlement", () => {
  const at = (kind, treeKinds, more = {}) => news.wordReaches({ kind, isPart: true, treeKinds, treeHasShop: false, ...more });
  assert.equal(at("market", HARROWMERE), true, "Harrowmere market row");
  assert.equal(at("harbour", HARROWMERE), true, "Harrowmere waterfront");
  assert.equal(at("temple", HARROWMERE), true, "a temple in the town");
  assert.equal(at(null, HARROWMERE), true, "a house in the town nobody gave a kind");
  // Under the ferry house: part of the town, and a dungeon.
  assert.equal(at("dungeon", HARROWMERE), false, "The Cut Passage");
  // The drowned quarter has no street and no shop.
  assert.equal(at("dungeon", DROWNED_QUARTER), false, "The Side Passage");
  assert.equal(at("cave", DROWNED_QUARTER), false, "The Cistern Stair");
  assert.equal(at(null, DROWNED_QUARTER), false, "Scriptorium Stairs");
  assert.equal(at("temple", DROWNED_QUARTER), false, "Chapel Antechamber");
  assert.equal(at("temple", [null, "ruins", "temple"]), false, "The Dry Nave");
  assert.equal(at("ruins", [null, "ruins"]), false, "The Drowned Chapel");
  // A shop makes a settlement of a place whose kinds say nothing.
  assert.equal(at("keep", ["keep", null], { treeHasShop: true }), true);
  // A place of its own: a tavern on the road has travellers, a lone temple
  // has none on record, and one nobody gave a kind may be a town, as before.
  const own = (kind, treeKinds = [kind]) => news.wordReaches({ kind, isPart: false, treeKinds, treeHasShop: false });
  assert.equal(own("tavern"), true);
  assert.equal(own("temple"), false);
  assert.equal(own(null), true);
  assert.equal(own(null, [null, "ruins"]), false, "The lake, whose only part is a ruin");
  assert.equal(own("forest"), false);
});

test("an arrival, a climb out of the cellars, and a walk across town hear different things", () => {
  assert.deepEqual(news.newsArrival({ sameSettlement: false, reachesHere: true, reachedBefore: false }), { local: true, elsewhere: "latest" });
  // The wild shows what happened there and tells nothing else.
  assert.deepEqual(news.newsArrival({ sameSettlement: false, reachesHere: false, reachedBefore: true }), { local: true, elsewhere: "none" });
  // Down into the cellars of the town the party is in: nothing.
  assert.deepEqual(news.newsArrival({ sameSettlement: true, reachesHere: false, reachedBefore: true }), { local: false, elsewhere: "none" });
  // Back up among people.
  assert.deepEqual(news.newsArrival({ sameSettlement: true, reachesHere: true, reachedBefore: false }), { local: false, elsewhere: "latest" });
  // From the inn to the market.
  assert.deepEqual(news.newsArrival({ sameSettlement: true, reachesHere: true, reachedBefore: true }), { local: false, elsewhere: "fresh" });
});

test("a walk across town hears only what is newer than the party's last news", () => {
  const facts = [fact("n1"), fact("n2", { knownBy: "party", heardAt: "2026-12-13T00:00:00.000Z" }), fact("n4"), fact("n9", { news: false })];
  assert.deepEqual(news.freshNews(facts).map((entry) => entry.id), ["n4"]);
  // A party that has heard nothing yet hears what there is.
  assert.deepEqual(news.freshNews([fact("n1"), fact("n4")]).map((entry) => entry.id), ["n1", "n4"]);
});

test("the table's line tells the news it counts", () => {
  const one = news.newsLineText('Off-screen, "The Pulling Tide" advanced: Three fishing boats fail to return');
  assert.equal(one, '"The Pulling Tide" advanced: Three fishing boats fail to return.');
  assert.equal(news.arrivalNewsLine("Harrowmere", [one]), `Word reaches you in Harrowmere: ${one}`);
  assert.equal(news.arrivalNewsLine("Harrowmere", [one, "Dried Cove is now abandoned."]), `Word reaches you in Harrowmere, 2 pieces of news: ${one} Dried Cove is now abandoned.`);
  assert.ok(news.newsLineText(`Off-screen, ${"word ".repeat(80)}`).length <= 241);
});

test("a player's feed holds only what the party heard, the GM's all of it", () => {
  const facts = [fact("n1", { knownBy: "party", heardAt: "2026-12-30T00:00:00.000Z" }), fact("n2"), fact("n3", { news: false, knownBy: "party" }), fact("n4", { knownBy: "storyteller" })];
  assert.deepEqual(news.newsFeed(facts, { secrets: false }).map((item) => item.id), ["n1"]);
  const gm = news.newsFeed(facts, { secrets: true });
  assert.deepEqual(gm.map((item) => [item.id, item.heard]), [["n1", true], ["n2", false]]);
});

test("the feed sorts by when the party heard it and says who it is about", () => {
  const facts = [
    fact("n1", { knownBy: "party", heardAt: "2026-12-30T00:00:00.000Z", subject: "Iron Hand" }),
    fact("n2", { knownBy: "party", heardAt: "2026-12-31T00:00:00.000Z", category: "npc", subject: "Marla" }),
    fact("n3", { knownBy: "party", category: "location", subject: "Millbrook" }),
  ];
  const feed = news.newsFeed(facts, { secrets: false, factionNames: ["iron hand"] });
  assert.deepEqual(feed.map((item) => [item.id, item.kind]), [["n2", "people"], ["n1", "faction"], ["n3", "place"]]);
});

test("the party reads what happened, not 'Off-screen'", () => {
  assert.equal(news.newsText('Off-screen, "The March" advanced: troops gather.'), '"The March" advanced: troops gather.');
  assert.equal(news.newsText("Off-screen, marla achieved it."), "Marla achieved it.");
});

test("an NPC's Lately is the latest news about them by any of their names", () => {
  const feed = news.newsFeed(
    [fact("n1", { knownBy: "party", category: "npc", subject: "Marla Venn" }), fact("n2", { knownBy: "party", category: "npc", subject: "Captain Marla" }), fact("n3", { knownBy: "party", category: "npc", subject: "Bo" })],
    { secrets: false },
  );
  assert.deepEqual(news.lately(feed, ["Marla Venn", "Captain Marla"]).map((item) => item.id).sort(), ["n1", "n2"]);
  assert.equal(news.lately(feed, ["Marla Venn", "Captain Marla"], 1).length, 1);
});

// ---- NPCs who change sides ----

const FACTIONS = [
  { id: "f1", name: "the Iron Hand", goal: "conquer the river valley", blurb: "a warlord's army", tags: ["soldiers"], power: 3 },
  { id: "f2", name: "the Lantern Guild", goal: "smuggle relics past the customs houses", blurb: "traders and fences", tags: ["smugglers"], power: 2 },
  { id: "f3", name: "the Old Crown", goal: "restore the exiled heir", blurb: "loyalists", tags: [], power: 0 },
];
const npc = (overrides = {}) => ({ id: "n1", name: "Marla", factionId: "f1", goals: [], relations: [], boldness: 0, drive: 0, ...overrides });
const dice = (...rolls) => () => rolls.shift() ?? 1;

test("a member of a fallen faction looks for a new home", () => {
  const changes = allegiance.sideChanges([npc({ factionId: "f3", goals: ["smuggle relics north"] })], FACTIONS, "english", dice(15));
  assert.equal(changes.length, 1);
  assert.equal(changes[0].reason, "fallen");
  assert.equal(changes[0].toId, "f2");
  assert.equal(allegiance.sideChangeFact(changes[0]), "With the Old Crown broken, Marla went over to the Lantern Guild.");
  // A low roll stays.
  assert.deepEqual(allegiance.sideChanges([npc({ factionId: "f3" })], FACTIONS, "english", dice(2)), []);
  // No faction fits: they walk away.
  const alone = allegiance.sideChanges([npc({ factionId: "f3", goals: ["sing"] })], FACTIONS, "english", dice(20));
  assert.equal(alone[0].toId, "");
});

test("a grudge against a comrade breaks a bold NPC away", () => {
  const cast = [npc({ relations: [{ npcName: "Bo", score: -2 }], boldness: 3 }), npc({ id: "n2", name: "Bo" })];
  const changes = allegiance.sideChanges(cast, FACTIONS, "english", dice(13));
  assert.equal(changes[0].reason, "grudge");
  assert.equal(changes[0].against, "Bo");
  assert.match(allegiance.sideChangeFact(changes[0]), /broke with the Iron Hand over a quarrel with Bo/);
  // A grudge against an outsider is no reason to leave.
  assert.deepEqual(allegiance.sideChanges([npc({ relations: [{ npcName: "Stranger", score: -3 }] })], FACTIONS, "english", dice(20)), []);
});

test("goals that fit another faction draw a driven NPC over", () => {
  const driven = npc({ goals: ["smuggle the relics past the customs"], drive: 3 });
  assert.equal(allegiance.sideChanges([driven], FACTIONS, "english", dice(14))[0].toId, "f2");
  assert.deepEqual(allegiance.sideChanges([driven], FACTIONS, "english", dice(13)), []);
  // Goals that fit their own faction too: they stay.
  assert.deepEqual(allegiance.sideChanges([npc({ goals: ["smuggle relics to conquer the valley"], drive: 5 })], FACTIONS, "english", dice(20)), []);
});

test("one side change a pass", () => {
  const cast = [npc({ factionId: "f3" }), npc({ id: "n2", name: "Bo", factionId: "f3" })];
  assert.equal(allegiance.sideChanges(cast, FACTIONS, "english", dice(20, 20)).length, allegiance.MAX_SIDE_CHANGES);
});

console.log(`living world logic: ${passed} passed`);
