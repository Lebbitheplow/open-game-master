// An alliance a war in play ended (issue 1776; src/lib/world/war-ends.ts),
// where the war itself is undone, unheard of, or outlived by a change of
// ruler. The World document is no part of what a turn taken back or a chapter
// rewound puts back (src/lib/db/turn-journal.ts), so the siege was gone and
// the alliance stayed "formerly allied with"; a war no word of which had
// reached the party gave itself away on the party's own web; and a conqueror
// named the new ruler had never been at war.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-war-undo");
const factions = await import("../src/lib/db/factions.ts");
const locations = await import("../src/lib/db/locations.ts");
const { latestSeq } = await import("../src/lib/db/campaigns.ts");
const { ensureOpenChapter } = await import("../src/lib/db/chapters.ts");
const { captureBoundarySnapshot } = await import("../src/lib/db/snapshots.ts");
const { createDmTurn } = await import("../src/lib/db/dm-turns.ts");
const { getPlaceRecord } = await import("../src/lib/db/place-states.ts");
const { getWorldDoc, saveWorldDoc } = await import("../src/lib/db/world-forge.ts");
const { partyWebFor } = await import("../src/lib/db/player-world.ts");
const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
const { invokeEngine } = await import("../src/lib/dm/invoke.ts");
const { runInTurnScope } = await import("../src/lib/dm/job-control.ts");
const { performRollback } = await import("../src/lib/dm/rollback.ts");
const { lawBook } = await import("../src/lib/world/law.ts");
const { changePlace, hearPlaces } = await import("../src/lib/world/place-changes.ts");

// The Crown rules Vessen and is openly the Guild's ally, which the party
// knows. The party stands in a far place, so what happens in Vessen is the
// storyteller's until word comes.
async function table() {
  const world = await openWorld();
  const { campaignId } = world;
  world.addHero({ name: "Kael" });
  const vessen = locations.insertKnownLocation({ campaignId, name: "Vessen" });
  locations.upsertCurrentLocation({ campaignId, name: "Farrow" });
  const crown = factions.insertFaction(campaignId, { name: "the Crown", power: 3 });
  const guild = factions.insertFaction(campaignId, { name: "the Guild", power: 2 });
  const link = (id, from, label, to, more = {}) => ({ id, from, to, label, veracity: "known", oneway: false, rank: "", ...more });
  saveWorldDoc(campaignId, {
    ...getWorldDoc(campaignId),
    links: [
      link("l_rule", `location:${vessen.id}`, "ruled by", `faction:${crown.id}`),
      link("l_ally", `faction:${crown.id}`, "allied with", `faction:${guild.id}`, { partyKnows: true }),
    ],
  });
  const ally = () => getWorldDoc(campaignId).links.find((entry) => entry.id === "l_ally");
  const stance = () => lawBook(campaignId).standing(crown.id, guild.id).acts;
  const siege = (kind = "besieged") => {
    const done = changePlace(campaignId, { locationId: vessen.id, kind, faction: guild.id, by: "gm" });
    assert.ok(!("error" in done), done.error);
    return done;
  };
  return { world, campaignId, vessen, crown, guild, ally, stance, siege, link };
}

await test("a turn taken back takes back the war it told of, and the alliance the war ended stands again, with no trace of it", async () => {
  const t = await table();
  const turn = createDmTurn(t.campaignId, [], "ai");
  const called = await runInTurnScope(turn.id, () =>
    invokeEngine(t.world.campaign(), { kind: "ai", turnId: turn.id }, { name: "faction_note", args: { faction: "the Guild", note: "The Guild's ships close the harbour.", place: "Vessen", state: "besieged" } }),
  );
  assert.ok(JSON.stringify(called).includes("the alliance between them is over"), JSON.stringify(called));
  assert.equal(t.ally().label, "formerly allied with");
  assert.equal(t.stance(), "enemy");
  const route = await t.world.route("campaigns/[campaignId]/audit/revert-turn");
  t.world.signIn(t.world.owner);
  const response = await route.POST(new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ turnId: turn.id, confirm: true }) }), { params: Promise.resolve({ campaignId: t.campaignId }) });
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  assert.equal(getPlaceRecord(t.campaignId, t.vessen.id).state, null, "the siege is taken back");
  assert.equal(t.ally().label, "allied with");
  assert.equal(t.ally().past, undefined);
  assert.equal(t.stance(), "ally");
});

await test("a chapter rewound past the war puts the alliance back; one a tie was written over since is left as it is", async () => {
  const t = await table();
  ensureOpenChapter(t.campaignId);
  captureBoundarySnapshot(t.campaignId, 1, latestSeq(t.campaignId));
  t.siege();
  assert.equal(t.stance(), "enemy");
  const rewound = await performRollback(t.campaignId, 1);
  assert.equal(rewound.ok, true, rewound.error);
  assert.equal(t.ally().label, "allied with");
  assert.equal(t.stance(), "ally");

  t.siege();
  const doc = getWorldDoc(t.campaignId);
  saveWorldDoc(t.campaignId, { ...doc, links: [...doc.links, t.link("l_foe", `faction:${t.guild.id}`, "enemy of", `faction:${t.crown.id}`)] });
  assert.equal((await performRollback(t.campaignId, 1)).ok, true);
  assert.equal(t.ally().label, "formerly allied with", "the author's later word stands alone");
  assert.equal(t.stance(), "enemy");
});

await test("a war the party has not heard of changes nothing they are shown: their web and their shelf still say \"allied with\" until word reaches them", async () => {
  const t = await table();
  const player = t.world.addUser("player");
  t.world.addHero({ user: player, name: "Mira" });
  const route = await t.world.route("campaigns/[campaignId]/factions");
  const shelf = async () => {
    t.world.signIn(player);
    const body = await (await route.GET(new Request("http://test/"), { params: Promise.resolve({ campaignId: t.campaignId }) })).json();
    return body.factions.find((faction) => faction.id === t.crown.id).stands;
  };
  const web = () => partyWebFor(t.campaignId).links.find((entry) => entry.id === "l_ally")?.label;
  const before = { web: web(), shelf: await shelf(), block: factionsBlockFor(t.campaignId, { forTable: true }) };
  assert.equal(before.web, "allied with");
  assert.equal(before.shelf[0].stance, "ally");
  t.siege();
  assert.equal(t.stance(), "enemy", "the game goes by the war at once");
  assert.deepEqual({ web: web(), shelf: await shelf(), block: factionsBlockFor(t.campaignId, { forTable: true }) }, before);
  assert.equal(hearPlaces(t.campaignId, ["Vessen"]), true);
  assert.equal(web(), "formerly allied with");
  assert.deepEqual((await shelf()).map((stand) => stand.stance), ["enemy"]);
  // The places a player is sent name neither whom it was done to nor a link.
  const places = await t.world.route("campaigns/[campaignId]/places");
  t.world.signIn(player);
  const sent = await (await places.GET(new Request("http://test/"), { params: Promise.resolve({ campaignId: t.campaignId }) })).text();
  assert.match(sent, /besieged/);
  assert.doesNotMatch(sent, /l_ally|"against"/);
});

await test("a war stays between the two who fought it when the place changes its ruler", async () => {
  const t = await table();
  t.siege("held");
  const other = factions.insertFaction(t.campaignId, { name: "the Reeds", power: 2 });
  const crownTo = (ruler) => {
    const doc = getWorldDoc(t.campaignId);
    saveWorldDoc(t.campaignId, { ...doc, links: doc.links.map((entry) => (entry.id === "l_rule" ? { ...entry, to: `faction:${ruler.id}` } : entry)) });
  };
  crownTo(t.guild);
  assert.equal(t.stance(), "enemy", "the conqueror named the new ruler is still the Crown's enemy");
  crownTo(other);
  assert.equal(lawBook(t.campaignId).standing(other.id, t.guild.id).acts, null, "and the ruler after that inherits no war");
  assert.equal(t.stance(), "enemy");
});

await finish();
