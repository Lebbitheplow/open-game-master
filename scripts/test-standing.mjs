// Allies, enemies and outlaws (the factions design, step 3; issue 1776;
// src/lib/world/standing-logic.ts, outlaw-logic.ts): the tie between two
// groups is what an author wrote, else what the table works out; a link is
// both groups' stance unless it is one way; a secret tie stands beside the
// public one; a group is outlawed where the ruler publicly counts it an
// enemy, unless a link says otherwise for that land; and the nearest answer
// wins. Pure: no database, no table.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const standing = await import("../src/lib/world/standing-logic.ts");
const outlaw = await import("../src/lib/world/outlaw-logic.ts");
const credit = await import("../src/lib/world/place-credit-logic.ts");
const { rulerTies, lawRefusal } = await import("../src/lib/world/ruler-logic.ts");
const { isPast } = await import("../src/lib/worldforge/formerly.ts");
const { readLink } = await import("../src/lib/worldforge/model.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const group = (id) => `faction:${id}`;
const place = (id) => `location:${id}`;
let made = 0;
const link = (from, label, to, extra = {}) => ({ id: `l${(made += 1)}`, from, to, label, veracity: "known", oneway: false, ...extra });
const tie = (from, label, to, extra) => link(group(from), label, group(to), extra);
const between = (links, from, to, worked) => standing.standingOf(standing.authoredTie(standing.standingTies(links), from, to), worked);
const NONE = { acts: null, open: null, secret: false, partyKnows: false };

// ---- the tie between two groups ---------------------------------------------

test("\"Allied with\" and \"enemy of\" between two groups are the ties; every other word and every other pair of shelves is a plain fact.", () => {
  assert.equal(standing.isStandingTie("allied with", "faction", "faction"), true);
  assert.equal(standing.isStandingTie("Enemy Of", "faction", "faction"), true, "a word typed with capitals is the same word");
  assert.equal(standing.isStandingTie("friend of", "faction", "faction"), false);
  assert.equal(standing.isStandingTie("rival of", "faction", "faction"), false);
  assert.equal(standing.isStandingTie("enemy of", "npc", "faction"), false);
  assert.equal(standing.isStandingTie("enemy of", "faction", "location"), false);
  assert.deepEqual(between([tie("crown", "friend of", "guild"), tie("crown", "rival of", "guild"), link("npc:a", "enemy of", group("guild"))], "crown", "guild"), NONE);
});

test("A link is both groups' stance; ticked \"one way\", it is only its own group's.", () => {
  const mutual = [tie("crown", "enemy of", "guild")];
  assert.equal(between(mutual, "crown", "guild").acts, "enemy");
  assert.equal(between(mutual, "guild", "crown").acts, "enemy");
  const oneway = [tie("crown", "enemy of", "guild", { oneway: true })];
  assert.deepEqual(between(oneway, "crown", "guild"), { acts: "enemy", open: "enemy", secret: false, partyKnows: false });
  assert.deepEqual(between(oneway, "guild", "crown"), NONE);
});

test("Only a true tie counts: a false belief and a tie that has ended say nothing.", () => {
  assert.deepEqual(between([tie("crown", "enemy of", "guild", { veracity: "believed" })], "crown", "guild"), NONE);
  assert.deepEqual(between([tie("crown", "formerly allied with", "guild")], "crown", "guild"), NONE);
  assert.equal(standing.stanceOfWords("formerly enemy of"), null);
});

test("A secret tie stands beside the public one: the game goes by the secret, the world knows the public.", () => {
  const links = [tie("crown", "allied with", "guild", { partyKnows: true }), tie("crown", "enemy of", "guild", { veracity: "hidden" })];
  assert.deepEqual(between(links, "crown", "guild"), { acts: "enemy", open: "ally", secret: true, partyKnows: true });
  // A secret tie that says what the world already knows is no secret.
  assert.equal(between([tie("crown", "enemy of", "guild"), tie("crown", "enemy of", "guild", { veracity: "hidden" })], "crown", "guild").secret, false);
  // Alone, it leaves the world knowing nothing.
  assert.deepEqual(between([tie("crown", "enemy of", "guild", { veracity: "hidden" })], "crown", "guild"), { acts: "enemy", open: null, secret: true, partyKnows: false });
});

test("The authored tie wins over what the table works out, and nothing set means what the table works out.", () => {
  const war = { war: true, warHeard: true, people: null };
  const grudge = { war: false, warHeard: false, people: "enemy" };
  const warm = { war: false, warHeard: false, people: "ally" };
  // An author who wrote "allied with" is not overruled by a burned village.
  assert.deepEqual(between([tie("crown", "allied with", "guild")], "crown", "guild", war), { acts: "ally", open: "ally", secret: false, partyKnows: false });
  assert.deepEqual(between([tie("crown", "enemy of", "guild")], "crown", "guild", warm), { acts: "enemy", open: "enemy", secret: false, partyKnows: false });
  // Nothing written: a war is known to the world, a grudge is not.
  assert.deepEqual(between([], "crown", "guild", war), { acts: "enemy", open: "enemy", secret: false, partyKnows: true });
  assert.deepEqual(between([], "crown", "guild", { ...war, warHeard: false }).partyKnows, false);
  assert.deepEqual(between([], "crown", "guild", grudge), { acts: "enemy", open: null, secret: false, partyKnows: false });
  assert.deepEqual(between([], "crown", "guild", warm), { acts: "ally", open: null, secret: false, partyKnows: false });
  // An enmity the party was never told of, and a war it has heard of: it
  // knows they are enemies. An alliance is not learned from a war.
  assert.equal(between([tie("crown", "enemy of", "guild")], "crown", "guild", war).partyKnows, true);
  assert.equal(between([tie("crown", "enemy of", "guild")], "crown", "guild", { ...war, warHeard: false }).partyKnows, false);
  // One way from the other side leaves this side to the table.
  assert.equal(between([tie("guild", "allied with", "crown", { oneway: true })], "crown", "guild", grudge).acts, "enemy");
});

test("Where a file carries two ties for one side, the group's own is read before the other side's, and an enemy before an ally.", () => {
  assert.equal(between([tie("guild", "allied with", "crown"), tie("crown", "enemy of", "guild", { oneway: true })], "crown", "guild").acts, "enemy");
  assert.equal(between([tie("guild", "enemy of", "crown"), tie("crown", "allied with", "guild", { oneway: true })], "crown", "guild").acts, "ally", "its own word before the other side's");
  assert.equal(between([tie("guild", "enemy of", "crown"), tie("crown", "allied with", "guild", { oneway: true })], "guild", "crown").acts, "enemy");
  assert.equal(between([tie("crown", "allied with", "guild"), tie("crown", "enemy of", "guild")], "crown", "guild").acts, "enemy");
});

// ---- one tie per side ---------------------------------------------------------

test("A new public tie ends the older one for the sides it speaks for, and keeps it as history.", () => {
  const old = tie("crown", "allied with", "guild");
  const fresh = tie("guild", "enemy of", "crown");
  const saved = standing.standingSaved([old, fresh], fresh);
  assert.equal(saved.find((entry) => entry.id === old.id).label, "formerly allied with");
  assert.equal(saved.find((entry) => entry.id === fresh.id).label, "enemy of");
  assert.equal(between(saved, "crown", "guild").acts, "enemy");
  // Saving the same link again changes nothing.
  assert.deepEqual(standing.standingSaved(saved, fresh), saved);
});

test("A one-way tie from each side stands together; a secret tie stands beside the public one; other pairs and other words are left alone.", () => {
  const trust = tie("crown", "allied with", "guild", { oneway: true });
  const hate = tie("guild", "enemy of", "crown", { oneway: true });
  assert.deepEqual(standing.standingSaved([trust, hate], hate), [trust, hate]);
  const open = tie("crown", "allied with", "guild");
  const secret = tie("crown", "enemy of", "guild", { veracity: "hidden" });
  assert.deepEqual(standing.standingSaved([open, secret], secret), [open, secret]);
  const older = tie("crown", "allied with", "guild", { veracity: "hidden" });
  assert.equal(standing.standingSaved([open, older, secret], secret).find((entry) => entry.id === older.id).label, "formerly allied with", "one secret tie per side too");
  const elsewhere = [tie("crown", "allied with", "reeds"), tie("crown", "serves", "guild"), tie("crown", "friend of", "guild")];
  const fresh = tie("crown", "enemy of", "guild");
  assert.deepEqual(standing.standingSaved([...elsewhere, fresh], fresh), [...elsewhere, fresh]);
  // A link that is no tie ends nothing: a false belief, a plain fact.
  const belief = tie("crown", "enemy of", "guild", { veracity: "believed" });
  assert.deepEqual(standing.standingSaved([open, belief], belief), [open, belief]);
  // A mutual tie ends a one-way from either side that says otherwise; a
  // one-way ends the mutual one. One that says the same has not ended.
  const mutual = tie("crown", "enemy of", "guild");
  assert.deepEqual(standing.standingSaved([trust, hate, mutual], mutual).map((entry) => isPast(entry.label)), [true, false, false]);
  const twice = tie("guild", "enemy of", "crown");
  assert.deepEqual(standing.standingSaved([mutual, twice], twice), [mutual, twice], "two enemies are never \"formerly enemies\" because each side's page says so");
  assert.deepEqual(standing.standingSaved([mutual, trust], trust).map((entry) => isPast(entry.label)), [true, false]);
});

// ---- a war at the table -------------------------------------------------------

test("A war ends every true alliance between the two, whichever way it points, and keeps it as \"formerly allied with\" with the day and the deed.", () => {
  const links = [
    tie("crown", "allied with", "guild"),
    tie("guild", "allied with", "crown", { veracity: "hidden", oneway: true }),
    tie("crown", "allied with", "guild", { veracity: "believed" }),
    tie("crown", "allied with", "reeds"),
    tie("crown", "enemy of", "guild", { veracity: "hidden" }),
    tie("crown", "serves", "guild"),
  ];
  const after = standing.linksAfterWar(links, "guild", "crown", "Bloom 12, year 1", "Ended when the Guild besieged Marrowgate.");
  assert.equal(after.ended, 2);
  assert.deepEqual(after.links.map((entry) => entry.label), ["formerly allied with", "formerly allied with", "allied with", "allied with", "enemy of", "serves"]);
  assert.deepEqual(after.links[0].past, { until: "Bloom 12, year 1", note: "Ended when the Guild besieged Marrowgate." });
  // The floor every link is read through keeps the words and the mark.
  assert.deepEqual(readLink(after.links[0]).past, after.links[0].past);
  assert.deepEqual(between(after.links.slice(0, 4), "crown", "guild"), NONE, "the ended tie is a tie to nobody");
  // Nothing to end leaves the list as it came, and a date nobody keeps leaves no year.
  assert.deepEqual(standing.linksAfterWar(links, "reeds", "guild", "", ""), { links, ended: 0, endedIds: [] });
  assert.equal(standing.linksAfterWar([tie("crown", "allied with", "guild")], "crown", "guild", "", "").links[0].past, undefined);
});

// ---- whose a place is, and what the table works out -----------------------------

const entry = (kind, factionId = "", more = {}) => ({ kind, factionId, factionName: factionId, why: "", by: "gm", when: "", at: "2026-01-01T00:00:00Z", heard: true, ...more });

test("A place belongs to whoever holds it, else to whoever rules it.", () => {
  const crown = { id: "crown", name: "Crown" };
  assert.deepEqual(credit.placeOwner(null, [], crown), crown);
  assert.deepEqual(credit.placeOwner(entry("held", "hand"), [], crown), { id: "hand", name: "hand" });
  assert.deepEqual(credit.placeOwner(entry("besieged", "hand"), [], crown), crown, "a siege holds nothing");
  assert.equal(credit.placeOwner(null, [], null), null);
  // Peace since the hold: nobody holds it, so it is the ruler's again.
  assert.deepEqual(credit.placeOwner(null, [entry("held", "hand"), entry(null)], crown), crown);
});

test("Besieging a town its ruler never held makes the two enemies; a ruler's own siege of its own town makes none.", () => {
  const ruled = { state: entry("besieged", "hand", { heard: false }), history: [], ruler: { id: "crown", name: "Crown" } };
  assert.deepEqual(credit.factionTies("crown", [ruled], []), { enemies: ["hand"], allies: [] });
  assert.deepEqual(credit.factionTies("hand", [ruled], []), { enemies: ["crown"], allies: [] });
  assert.deepEqual(credit.workedTie(credit.tableTies([ruled], []), "hand", "crown"), { war: true, warHeard: false, people: null });
  // With nobody ruling it and nobody holding it, as before: no enemy.
  assert.deepEqual(credit.factionTies("hand", [{ ...ruled, ruler: null }], []), { enemies: [], allies: [] });
  assert.deepEqual(credit.factionTies("crown", [{ state: entry("besieged", "crown"), history: [], ruler: { id: "crown", name: "Crown" } }], []), { enemies: [], allies: [] });
  // The holder comes before the ruler: the war is with whoever has the place.
  const taken = { state: entry("razed", "reeds"), history: [entry("held", "hand")], ruler: { id: "crown", name: "Crown" } };
  assert.deepEqual(credit.factionTies("reeds", [taken], []), { enemies: ["hand"], allies: [] });
  assert.deepEqual(credit.factionTies("crown", [taken], []).enemies, ["hand"], "and the ruler's with whoever took it");
});

test("How their people feel is the pair's: a grudge makes enemies, warmth makes allies, and a war is never also a friendship.", () => {
  const npcs = [
    { name: "Ada", factionId: "crown", relations: [{ npcName: "Bo", score: 3 }] },
    { name: "Bo", factionId: "guild", relations: [] },
    { name: "Cy", factionId: "reeds", relations: [{ npcName: "Ada", score: -2 }] },
  ];
  const ties = credit.tableTies([], npcs);
  assert.deepEqual(credit.workedTie(ties, "crown", "guild"), { war: false, warHeard: false, people: "ally" });
  assert.deepEqual(credit.workedTie(ties, "guild", "crown"), { war: false, warHeard: false, people: "ally" });
  assert.deepEqual(credit.workedTie(ties, "reeds", "crown").people, "enemy");
  const war = credit.tableTies([{ state: entry("held", "guild"), history: [entry("held", "crown")] }], npcs);
  assert.deepEqual(credit.workedTie(war, "crown", "guild"), { war: true, warHeard: true, people: null });
});

test("The party's standing moves with the ruler of a town nobody held, and with nobody for a town nobody rules.", () => {
  const deltas = (stakes) => Object.fromEntries(stakes.map((stake) => [stake.factionId, stake.delta]));
  const crown = { id: "crown", name: "Crown" };
  assert.deepEqual(deltas(credit.placeStakes("Marrowgate", null, [], { kind: "besieged", factionId: "hand", factionName: "Hand" }, crown)), { hand: 1, crown: -1 });
  assert.deepEqual(deltas(credit.placeStakes("Marrowgate", null, [], { kind: "held", factionId: "hand", factionName: "Hand" }, crown)), { hand: 2, crown: -2 });
  assert.deepEqual(deltas(credit.placeStakes("Marrowgate", null, [], { kind: "besieged", factionId: "hand", factionName: "Hand" })), { hand: 1 });
});

test("A town freed from whoever held it is its ruler's again, and the ruler is glad of it.", () => {
  const deltas = (stakes) => Object.fromEntries(stakes.map((stake) => [stake.factionId, stake.delta]));
  const crown = { id: "crown", name: "Crown" };
  assert.deepEqual(deltas(credit.placeStakes("Marrowgate", entry("held", "hand"), [], { kind: null }, crown)), { hand: -2, crown: 2 });
  assert.deepEqual(deltas(credit.placeStakes("Marrowgate", entry("held", "hand"), [], { kind: null })), { hand: -2 });
  assert.deepEqual(deltas(credit.placeStakes("Marrowgate", entry("held", "crown"), [], { kind: null }, crown)), { crown: -2 }, "freed from the ruler itself");
});

test("What befalls a garrison befalls the ruler it keeps the town for; a ruler who takes the town back itself loses nothing.", () => {
  const crown = { id: "crown", name: "Crown" };
  const stakes = (before, change, ruler = null, history = []) => credit.placeStakes("Marrowgate", before, history, change, ruler, crown);
  const deltas = (list) => Object.fromEntries(list.map((stake) => [stake.factionId, stake.delta]));
  const out = stakes(entry("held", "vane"), { kind: null });
  assert.deepEqual(deltas(out), { vane: -2, crown: -2 });
  assert.equal(out.find((stake) => stake.factionId === "crown").why, "drove their garrison out of Marrowgate");
  assert.deepEqual(deltas(stakes(entry("held", "vane"), { kind: "held", factionId: "hand", factionName: "Hand" }, crown)), { hand: 2, vane: -2, crown: -2 });
  assert.deepEqual(deltas(stakes(entry("held", "vane"), { kind: "besieged", factionId: "hand", factionName: "Hand" }, crown)), { hand: 1, vane: -1, crown: -1 });
  assert.deepEqual(deltas(stakes(entry("besieged", "hand"), { kind: null }, crown, [entry("held", "vane")])), { hand: -1, vane: 2, crown: 2 }, "a siege lifted off it");
  assert.deepEqual(deltas(stakes(entry("held", "vane"), { kind: "held", factionId: "crown", factionName: "Crown" })), { crown: 2, vane: -2 });
});

test("A group that holds a town for the one it serves is its garrison, not its enemy; a siege or a razing is war whoever serves whom.", () => {
  const ruler = { id: "crown", name: "Crown" };
  const sameSide = (a, b) => [a, b].sort().join() === "crown,vane";
  const held = { state: entry("held", "vane"), history: [], ruler };
  assert.equal(credit.workedTie(credit.tableTies([held], [], sameSide), "vane", "crown").war, false);
  assert.equal(credit.workedTie(credit.tableTies([held], []), "vane", "crown").war, true);
  assert.equal(credit.workedTie(credit.tableTies([{ ...held, state: entry("besieged", "vane") }], [], sameSide), "vane", "crown").war, true);
});

test("When a faction falls, whoever counts it an enemy is glad and whoever counts it an ally is not; one who does so in secret is marked.", () => {
  const stakes = credit.fallStakes({ id: "hand", name: "Iron Hand" }, [
    { id: "court", stance: "enemy", secret: false },
    { id: "salt", stance: "ally", secret: false },
    { id: "veil", stance: "enemy", secret: true },
  ]);
  assert.deepEqual(stakes.map((stake) => [stake.factionId, stake.delta, stake.secret === true]), [["hand", -2, false], ["court", 1, false], ["salt", -1, false], ["veil", 1, true]]);
});

// ---- outlawed -------------------------------------------------------------------

// Marrowgate is part of Vessen; the Docks are part of Marrowgate.
const PARENTS = { docks: "marrowgate", marrowgate: "vessen" };
function outlawed(factionId, placeId, links, more = {}) {
  const ties = standing.standingTies(links);
  return outlaw.outlawryOf({
    factionId,
    placeId,
    parentOf: (id) => PARENTS[id],
    laws: outlaw.landLaws(links),
    ties: rulerTies(links),
    canRule: () => true,
    kingdomRuler: "",
    fallen: () => false,
    enemyOf: (rulerId) => {
      const view = standing.standingOf(standing.authoredTie(ties, rulerId, factionId), more.worked);
      return { enemy: view.open === "enemy", partyKnows: view.partyKnows };
    },
    secrets: true,
    ...more.input,
  });
}
const ruledBy = (placeId, factionId, extra) => link(place(placeId), "ruled by", group(factionId), extra);
const byRuler = (placeId, rulerId = "crown", partyKnows = false) => ({ status: "outlawed", by: "ruler", placeId, rulerId, secret: false, partyKnows });

test("\"Outlawed in\" and \"welcome in\" from a group to a place are the links; any other shelves make a plain fact.", () => {
  assert.equal(outlaw.isLawTie("outlawed in", "faction", "location"), true);
  assert.equal(outlaw.isLawTie("Welcome In", "faction", "location"), true);
  assert.equal(outlaw.isLawTie("outlawed in", "npc", "location"), false);
  assert.equal(outlaw.isLawTie("outlawed in", "faction", "faction"), false);
  assert.equal(outlaw.isLawTie("located in", "faction", "location"), false);
});

test("A group is outlawed where the ruler publicly counts it an enemy: it is the ruler's view that counts.", () => {
  const vessen = ruledBy("vessen", "crown");
  assert.equal(outlawed("guild", "docks", [vessen]), null, "nothing set outlaws nobody");
  assert.deepEqual(outlawed("guild", "docks", [vessen, tie("crown", "enemy of", "guild")]), byRuler("vessen"));
  assert.deepEqual(outlawed("guild", "docks", [vessen, tie("guild", "enemy of", "crown")]), byRuler("vessen"), "a link that is not one way is the ruler's stance too");
  assert.deepEqual(outlawed("guild", "docks", [vessen, tie("crown", "enemy of", "guild", { oneway: true, partyKnows: true })]), byRuler("vessen", "crown", true));
  assert.equal(outlawed("guild", "docks", [vessen, tie("guild", "enemy of", "crown", { oneway: true })]), null, "one way from the group outlaws nobody");
  assert.equal(outlawed("guild", "docks", [vessen, tie("crown", "allied with", "guild")]), null);
  assert.equal(outlawed("crown", "docks", [vessen, tie("crown", "enemy of", "crown")]), null, "a ruler is not outlawed in its own land");
});

test("It takes a public enemy: a war between the two will do, a grudge between their people will not.", () => {
  const vessen = ruledBy("vessen", "crown");
  assert.deepEqual(outlawed("guild", "docks", [vessen], { worked: { war: true, warHeard: true, people: null } }), byRuler("vessen", "crown", true));
  assert.equal(outlawed("guild", "docks", [vessen], { worked: { war: false, warHeard: false, people: "enemy" } }), null);
});

test("A hidden enemy tie outlaws nobody, and neither does a hidden ruler or a fallen one.", () => {
  assert.equal(outlawed("guild", "docks", [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild", { veracity: "hidden" })]), null);
  assert.equal(outlawed("guild", "docks", [ruledBy("vessen", "crown", { veracity: "hidden" }), tie("crown", "enemy of", "guild")]), null);
  assert.equal(outlawed("guild", "docks", [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild")], { input: { fallen: () => true } }), null);
  // A false belief names no ruler and no enemy.
  assert.equal(outlawed("guild", "docks", [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild", { veracity: "believed" })]), null);
});

test("The nearest answer wins: the place's own link, then its own ruler, then the bigger place.", () => {
  const land = [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild")];
  // A free city inside Vessen has its own law.
  assert.equal(outlawed("guild", "docks", [...land, ruledBy("marrowgate", "council")]), null);
  assert.deepEqual(outlawed("guild", "vessen", [...land, ruledBy("marrowgate", "council")]), byRuler("vessen"));
  // And the land's "outlawed in" does not reach into it.
  const banned = link(group("guild"), "outlawed in", place("vessen"));
  assert.equal(outlawed("guild", "docks", [ruledBy("marrowgate", "council"), banned]), null);
  // With no ruler between, a link on the bigger place reaches the town.
  assert.deepEqual(outlawed("guild", "docks", [banned]), { status: "outlawed", by: "link", placeId: "vessen", rulerId: "", secret: false, partyKnows: false });
  // The place's own link comes before its own ruler.
  assert.equal(outlawed("guild", "docks", [...land, link(group("guild"), "welcome in", place("docks"))]).status, "welcome");
  assert.deepEqual(outlawed("guild", "docks", [ruledBy("docks", "council"), link(group("guild"), "outlawed in", place("docks"), { partyKnows: true })]), { status: "outlawed", by: "link", placeId: "docks", rulerId: "", secret: false, partyKnows: true });
  // A fallen ruler outlaws nobody, but a link still does.
  assert.deepEqual(outlawed("guild", "docks", [...land, banned], { input: { fallen: () => true } })?.by, "link");
  // The kingdom painted under the place answers last.
  assert.deepEqual(outlawed("guild", "docks", [tie("crown", "enemy of", "guild")], { input: { kingdomRuler: "crown" } }), byRuler("", "crown"));
  assert.equal(outlawed("guild", "docks", [tie("crown", "enemy of", "guild"), ruledBy("marrowgate", "council")], { input: { kingdomRuler: "crown" } }), null);
});

test("A town that names the land's own ruler is no free city: the land's links reach it. One with another ruler is.", () => {
  const towns = [ruledBy("vessen", "crown"), ruledBy("marrowgate", "crown")];
  const banned = link(group("guild"), "outlawed in", place("vessen"));
  assert.equal(outlawed("guild", "docks", [...towns, banned])?.by, "link");
  assert.equal(outlawed("guild", "docks", [...towns, tie("crown", "enemy of", "guild"), link(group("guild"), "welcome in", place("vessen"))])?.status, "welcome");
  assert.deepEqual(outlawed("guild", "docks", [...towns, tie("crown", "enemy of", "guild")]), byRuler("vessen"));
  assert.equal(outlawed("guild", "docks", [ruledBy("vessen", "crown"), ruledBy("marrowgate", "council"), banned]), null);
  // The same over a painted kingdom with that ruler.
  assert.deepEqual(outlawed("guild", "docks", [ruledBy("marrowgate", "crown"), tie("crown", "enemy of", "guild")], { input: { kingdomRuler: "crown" } }), byRuler("", "crown"));
});

test("A ruler the world does not know of changes no town's law: the open ruler above still answers.", () => {
  const veiled = [ruledBy("vessen", "crown"), ruledBy("marrowgate", "cult", { veracity: "hidden" }), tie("crown", "enemy of", "guild"), tie("cult", "enemy of", "reeds")];
  assert.deepEqual(outlawed("guild", "docks", veiled), byRuler("vessen"));
  assert.equal(outlawed("reeds", "docks", veiled), null, "and the hidden one outlaws nobody");
});

test("Nobody is outlawed in a place it holds.", () => {
  const land = [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild")];
  const input = { holder: (id) => (id === "marrowgate" ? "guild" : "") };
  assert.equal(outlawed("guild", "docks", land, { input }), null, "nor in a part of it");
  assert.deepEqual(outlawed("guild", "vessen", land, { input }), byRuler("vessen"), "the land around it is the ruler's still");
});

test("An occupier's word is the law in the town until it is driven out; its ruler's warrants wait outside, and a garrison changes nothing.", () => {
  const land = [ruledBy("vessen", "crown"), tie("crown", "enemy of", "reeds"), tie("hand", "enemy of", "salt"), link(group("veil"), "outlawed in", place("vessen"))];
  const input = { holder: (id) => (id === "marrowgate" ? "hand" : "") };
  const at = (factionId, placeId, more = {}) => outlawed(factionId, placeId, land, { input: { ...input, ...more } });
  assert.equal(at("reeds", "docks"), null, "the Crown's enemy walks free where the Crown has no guards");
  assert.equal(at("veil", "docks"), null, "nor does the land's own warrant reach in");
  assert.deepEqual(at("salt", "docks"), byRuler("marrowgate", "hand"), "the occupier's enemy does not");
  assert.deepEqual(at("reeds", "vessen"), byRuler("vessen"), "the land around it is as it was");
  const warrant = [...land, link(group("reeds"), "outlawed in", place("marrowgate"))];
  assert.equal(outlawed("reeds", "docks", warrant, { input }).by, "link", "a warrant written on the town itself stands");
  // A garrison, a holder the game has no group for, and one that cannot rule.
  const garrison = (a, b) => [a, b].sort().join() === "crown,hand";
  assert.deepEqual(at("reeds", "docks", { garrison }), byRuler("vessen"));
  assert.deepEqual(at("reeds", "docks", { canRule: (id) => id !== "hand" }), byRuler("vessen"));
  // A town naming the land's own ruler is no free city when the land is taken.
  const taken = { holder: (id) => (id === "vessen" ? "hand" : "") };
  assert.equal(outlawed("reeds", "docks", [...land, ruledBy("marrowgate", "crown")], { input: taken }), null);
});

test("Whose law it is: the occupier's, else the nearest open ruler's, never a secret one's, and nobody's where no one has said.", () => {
  const keeper = (placeId, links, more = {}) => outlaw.lawKeeperOf({ placeId, parentOf: (id) => PARENTS[id], ties: rulerTies(links), canRule: () => true, kingdomRuler: "", ...more });
  const land = [ruledBy("vessen", "crown"), ruledBy("marrowgate", "cult", { veracity: "hidden" })];
  assert.equal(keeper("docks", land), "crown");
  assert.equal(keeper("docks", [ruledBy("marrowgate", "cult", { veracity: "hidden" })]), "");
  assert.equal(keeper("docks", [], { kingdomRuler: "crown" }), "crown");
  assert.equal(keeper("docks", [...land, ruledBy("marrowgate", "council")]), "council", "a free city's own");
  assert.equal(keeper("docks", land, { holder: (id) => (id === "marrowgate" ? "hand" : "") }), "hand");
  assert.equal(keeper("docks", [], { holder: (id) => (id === "marrowgate" ? "hand" : "") }), "hand");
});

test("\"Welcome in\" says \"welcome here\" only where it overrides an answer that would have outlawed the group.", () => {
  const welcome = link(group("guild"), "welcome in", place("marrowgate"));
  assert.equal(outlawed("guild", "docks", [welcome]), null, "a welcome with nothing to override says nothing");
  assert.equal(outlawed("guild", "docks", [welcome, ruledBy("vessen", "crown")]), null);
  const land = [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild")];
  assert.deepEqual(outlawed("guild", "docks", [...land, welcome]), { status: "welcome", by: "link", placeId: "marrowgate", rulerId: "", secret: false, partyKnows: false, overRuler: "crown" });
  // The party knows a welcome only when it knows what it stands against:
  // "where they would otherwise be outlawed" names the enmity.
  const told = link(group("guild"), "welcome in", place("marrowgate"), { partyKnows: true });
  assert.equal(outlawed("guild", "docks", [...land, told]).partyKnows, false);
  assert.equal(outlawed("guild", "docks", [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild", { partyKnows: true }), told]).partyKnows, true);
  assert.deepEqual(outlawed("guild", "vessen", [...land, welcome]), byRuler("vessen"), "for one land: the bigger place keeps its law");
  // It overrides an "outlawed in" further up as well, and the town's own ruler.
  assert.equal(outlawed("guild", "docks", [welcome, link(group("guild"), "outlawed in", place("vessen"))]).status, "welcome");
  assert.equal(outlawed("guild", "docks", [welcome, ruledBy("marrowgate", "crown"), tie("crown", "enemy of", "guild")]).status, "welcome");
  // Both on one place: the warrant is read first.
  assert.equal(outlawed("guild", "marrowgate", [welcome, link(group("guild"), "outlawed in", place("marrowgate"))]).status, "outlawed");
});

test("A hidden \"outlawed in\" is a secret warrant: real to whoever steers the story, and not seen at all in the world's view.", () => {
  const secret = link(group("guild"), "outlawed in", place("vessen"), { veracity: "hidden" });
  assert.deepEqual(outlawed("guild", "docks", [secret]), { status: "outlawed", by: "link", placeId: "vessen", rulerId: "", secret: true, partyKnows: false });
  assert.equal(outlawed("guild", "docks", [secret], { input: { secrets: false } }), null);
  assert.equal(outlaw.outlawSaid(outlawed("guild", "docks", [secret])), "outlawed here (secretly)");
  // A secret welcome over an open enemy ruler: the world still sees an outlaw.
  const land = [ruledBy("vessen", "crown"), tie("crown", "enemy of", "guild")];
  const quiet = link(group("guild"), "welcome in", place("marrowgate"), { veracity: "hidden" });
  assert.equal(outlaw.outlawSaid(outlawed("guild", "docks", [...land, quiet])), "outlawed here, secretly welcome");
  // A secret welcome against a secret warrant: all of it is secret.
  assert.equal(outlaw.outlawSaid(outlawed("guild", "docks", [secret, quiet])), "welcome here (secretly)");
  // A secret warrant where everybody knows they are outlawed is no secret.
  assert.deepEqual(outlawed("guild", "docks", [...land, secret]), byRuler("vessen"));
  assert.deepEqual(outlawed("guild", "docks", [...land, quiet], { input: { secrets: false } }), byRuler("vessen"));
  // A false belief is no warrant.
  assert.equal(outlawed("guild", "docks", [link(group("guild"), "outlawed in", place("vessen"), { veracity: "believed" })]), null);
  assert.equal(outlaw.outlawSaid(null), "");
  assert.equal(outlaw.outlawSaid(byRuler("vessen")), "outlawed here");
});

test("A companion will not go to a ruler in whose land its own group is outlawed.", () => {
  const crown = { id: "crown", power: 3, honours: [] };
  const lawful = [{ value: "respects_law", strength: "red_line" }];
  assert.equal(lawRefusal(crown, { values: lawful, enemies: [], outlawed: true }), "outlawed");
  assert.equal(lawRefusal(crown, { values: lawful, enemies: [], outlawed: false }), null);
  assert.equal(lawRefusal(crown, { values: lawful, enemies: ["crown"], outlawed: true }), "enemy");
  assert.equal(lawRefusal({ ...crown, power: 0 }, { values: lawful, enemies: [], outlawed: true }), "fallen");
});

// ---- what is told ---------------------------------------------------------------

test("The storyteller is told the stance the game goes by, a secret one as a secret; the table only what the party knows of what the world knows.", () => {
  const row = (view) => ({ id: "guild", name: "the Guild", standing: { acts: null, open: null, secret: false, partyKnows: false, ...view } });
  assert.equal(standing.standingSaid(row({})), "");
  assert.equal(standing.standingSaid(row({ acts: "enemy", open: "enemy" })), "enemy of the Guild");
  assert.equal(standing.standingSaid(row({ acts: "ally" })), "allied with the Guild");
  assert.equal(standing.standingSaid(row({ acts: "enemy", open: "ally", secret: true })), "openly allied with the Guild, secretly its enemy");
  assert.equal(standing.standingSaid(row({ acts: "enemy", secret: true })), "secretly enemy of the Guild");
  assert.equal(standing.standingSaid(row({ acts: "enemy", open: "ally", secret: true, partyKnows: true }), true), "allied with the Guild");
  assert.equal(standing.standingSaid(row({ acts: "enemy", open: "enemy" }), true), "", "a tie the party has not learned");
  assert.equal(standing.standingSaid(row({ acts: "enemy", open: null, secret: true }), true), "");
});

test("A group's card says its allies and enemies, the secret ones apart, and where it is outlawed or welcome.", () => {
  const view = (name, more) => ({ id: name, name, standing: { acts: null, open: null, secret: false, partyKnows: false, ...more } });
  const facts = standing.standingFacts({
    rows: [view("the Reeds", { acts: "ally", open: "ally" }), view("the Hand", { acts: "enemy" }), view("the Veil", { acts: "enemy", open: "ally", secret: true }), view("the Salt", {})],
    outlawedIn: ["Vessen"],
    welcomeIn: ["Marrowgate"],
    secretlyOutlawedIn: ["Orrin"],
    secretlyWelcomeIn: [],
    outlawedUnder: ["the Crown"],
  });
  assert.deepEqual(facts, { allies: "the Reeds, the Veil", enemies: "the Hand", secretEnemies: "the Veil", outlawedIn: "Vessen", outlawedUnder: "the Crown", welcomeIn: "Marrowgate", secretlyOutlawedIn: "Orrin" });
  assert.deepEqual(standing.standingSentences(facts), {
    open: "Allied with the Reeds, the Veil. Enemy of the Hand. Outlawed in Vessen. Outlawed wherever these rule: the Crown. Welcome in Marrowgate.",
    secret: "Enemy of the Veil. Outlawed in Orrin.",
  });
  assert.deepEqual(standing.standingFacts({ rows: [], outlawedIn: [], welcomeIn: [], secretlyOutlawedIn: [], secretlyWelcomeIn: [], outlawedUnder: [] }), {});
  assert.deepEqual(standing.standingSentences({}), { open: "", secret: "" });
  assert.deepEqual(standing.standingSentences(undefined), { open: "", secret: "" });
});

console.log(`test-standing: ${passed} passed`);
