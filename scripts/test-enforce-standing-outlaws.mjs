// Allies, enemies and outlaws (the factions design, step 3; issue 1776),
// through the engine the way a table reaches it: the mark "outlawed here"
// on a group's line of the factions block, which tie outlaws and which does
// not, the nearest answer of a place winning, what a player is and is not
// sent, a companion whose own group is outlawed, a war at the table ending
// an alliance in that campaign only, the fall of a group with written and
// secret ties, and what Ask and search_lore answer. The pure halves are in
// test-standing.mjs.
import assert from "node:assert/strict";
import "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-enforce-standing-outlaws");
const npcs = await import("../src/lib/db/npcs.ts");
const factions = await import("../src/lib/db/factions.ts");
const locations = await import("../src/lib/db/locations.ts");
const overworld = await import("../src/lib/db/overworld.ts");
const { getParty } = await import("../src/lib/db/party.ts");
const { listActiveFacts } = await import("../src/lib/db/facts.ts");
const { getWorldDoc, saveWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
const { lawBook } = await import("../src/lib/world/law.ts");
const { changePlace } = await import("../src/lib/world/place-changes.ts");
const { factionsBlockFor } = await import("../src/lib/dm/faction-attention.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { askPassages } = await import("../src/lib/worldforge/ask.ts");
const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
const { isPast } = await import("../src/lib/worldforge/formerly.ts");

const refOf = (shelf, id) => `${shelf}:${id}`;
const group = (faction) => refOf("faction", faction.id);
const land = (place) => refOf("location", place.id);
// A link in the campaign's World document. `more`: veracity, oneway,
// partyKnows.
function tie(campaignId, from, label, to, more = {}) {
  const doc = getWorldDoc(campaignId);
  doc.links.push({ id: `l_${doc.links.length + 1}`, from, to, label, veracity: "known", oneway: false, rank: "", ...more });
  saveWorldDoc(campaignId, doc);
}
const ruledBy = (campaignId, place, faction, more) => tie(campaignId, land(place), "ruled by", group(faction), more);
const lineOf = (block, faction) => block.split("\n").find((line) => line.startsWith(`- ${faction.name} `)) ?? "";

// The party stands in Marrowgate, a town of Vessen, with a companion who
// reports to the law at her breaking point, and four groups the party has
// heard of.
async function table() {
  const world = await openWorld({ gameSettings: { companions: "full" } });
  const pc = world.addHero({ name: "Kael", gender: "Male" });
  const added = await world.invoke("add_companion", {
    name: "Seren",
    class: "paladin",
    gender: "Female",
    alignment: "LG",
    personality: "Stern and devout.",
    kind: "party",
    values: [{ value: "respects_law", strength: "red_line" }, { value: "protects_innocent", strength: "red_line" }],
  });
  assert.equal(added.ok, true, added.error);
  const { campaignId } = world;
  const row = () => npcs.listNpcs(campaignId).find((npc) => npc.name === "Seren");
  npcs.patchNpcAgency(row().id, { personality: { drive: 0, diligence: 3, boldness: 0, warmth: 0, empathy: 0, composure: 0 } });
  const vessen = locations.insertKnownLocation({ campaignId, name: "Vessen" });
  const marrowgate = locations.upsertCurrentLocation({ campaignId, name: "Marrowgate" });
  const filed = locations.setLocationParent(campaignId, marrowgate.id, "Vessen");
  assert.ok(!("error" in filed), filed.error);
  const crown = factions.insertFaction(campaignId, { name: "the Crown of Vessen", power: 3 });
  const guild = factions.insertFaction(campaignId, { name: "the Salt Guild", power: 2 });
  const court = factions.insertFaction(campaignId, { name: "the Reed Court", power: 2 });
  const lamp = factions.insertFaction(campaignId, { name: "the Order of the Lamp", power: 1 });
  const atrocity = () => world.invoke("relationship_beat", { characterId: pc.id, subject: "Seren", beat: "murder_helpless", severity: "atrocity", note: "Kael cut the bound prisoner's throat." });
  const standing = (faction) => getParty(campaignId).reputation[faction.id] ?? 0;
  const block = (options) => factionsBlockFor(campaignId, options);
  const mark = (faction, options) => lawBook(campaignId).outlawry(faction.id, marrowgate.id, options);
  return { world, campaignId, pc, row, vessen, marrowgate, crown, guild, court, lamp, atrocity, standing, block, mark };
}

// ---- the mark -----------------------------------------------------------------

await test("a group the ruler here openly counts an enemy reads \"outlawed here\" on its line, short or whole, and nothing else of the game changes", async () => {
  const t = await table();
  ruledBy(t.campaignId, t.vessen, t.crown);
  const before = t.block();
  assert.doesNotMatch(before, /outlawed|welcome|enemy of|allied with/, "a world with no tie reads as it did");
  tie(t.campaignId, group(t.crown), "enemy of", group(t.guild));
  const block = t.block();
  // The Guild is off the scene: a short line, and the mark is on it.
  assert.match(lineOf(block, t.guild), /\| outlawed here$/);
  assert.doesNotMatch(lineOf(block, t.guild), /GOAL|enemy of/, "a short line says no tie");
  assert.doesNotMatch(lineOf(block, t.crown), /outlawed|enemy of/, "the ruler's line names no enemy who is not in the scene");
  assert.doesNotMatch(lineOf(block, t.court), /outlawed/);
  // Every other line of the block is as it was.
  const others = (text) => text.split("\n").filter((line) => !line.startsWith(`- ${t.guild.name} `)).join("\n");
  assert.equal(others(block), others(before));
  // In the scene (it lays siege to the town): a whole line, the mark, and
  // the tie both ways, since both groups matter now.
  assert.ok(!("error" in changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: "besieged", faction: t.guild.id, by: "gm" })));
  const whole = t.block();
  assert.match(lineOf(whole, t.guild), /\| outlawed here \| enemy of the Crown of Vessen$/);
  assert.match(lineOf(whole, t.crown), /\| enemy of the Salt Guild$/);
  // It takes the town: the town is theirs now, and nobody there outlaws
  // them. The land around it still does.
  assert.ok(!("error" in changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: "held", faction: t.guild.id, by: "gm" })));
  assert.match(lineOf(t.block(), t.guild), /\| enemy of the Crown of Vessen$/);
  assert.doesNotMatch(lineOf(t.block(), t.guild), /outlawed/);
  assert.equal(lawBook(t.campaignId).outlawry(t.guild.id, t.vessen.id)?.status, "outlawed");
});

await test("the ruler's own open view outlaws: a one-way tie from the ruler does, one from the group does not, a hidden one does not, a false belief does not, a grudge does not, a war does", async () => {
  const fromRuler = await table();
  ruledBy(fromRuler.campaignId, fromRuler.vessen, fromRuler.crown);
  tie(fromRuler.campaignId, group(fromRuler.crown), "enemy of", group(fromRuler.guild), { oneway: true });
  assert.equal(fromRuler.mark(fromRuler.guild)?.status, "outlawed");
  assert.equal(lawBook(fromRuler.campaignId).standing(fromRuler.guild.id, fromRuler.crown.id).acts, null, "the Guild returns nothing");

  const fromGroup = await table();
  ruledBy(fromGroup.campaignId, fromGroup.vessen, fromGroup.crown);
  tie(fromGroup.campaignId, group(fromGroup.guild), "enemy of", group(fromGroup.crown), { oneway: true });
  assert.equal(fromGroup.mark(fromGroup.guild), null, "hating the ruler is no crime by itself");
  assert.equal(lawBook(fromGroup.campaignId).standing(fromGroup.guild.id, fromGroup.crown.id).acts, "enemy");

  const hidden = await table();
  ruledBy(hidden.campaignId, hidden.vessen, hidden.crown);
  tie(hidden.campaignId, group(hidden.crown), "enemy of", group(hidden.guild), { veracity: "hidden" });
  assert.equal(hidden.mark(hidden.guild), null, "a secret enmity outlaws nobody");
  const view = lawBook(hidden.campaignId).standing(hidden.crown.id, hidden.guild.id);
  assert.deepEqual([view.acts, view.open, view.secret], ["enemy", null, true], "and the game still goes by it");
  assert.doesNotMatch(hidden.block(), /outlawed/);

  const believed = await table();
  ruledBy(believed.campaignId, believed.vessen, believed.crown);
  tie(believed.campaignId, group(believed.crown), "enemy of", group(believed.guild), { veracity: "believed" });
  assert.equal(believed.mark(believed.guild), null);
  assert.equal(lawBook(believed.campaignId).standing(believed.crown.id, believed.guild.id).acts, null, "a false belief is no tie");

  // A grudge between their people: enemies for the game, as on main, and
  // no outlaw.
  const grudge = await table();
  ruledBy(grudge.campaignId, grudge.vessen, grudge.crown);
  const vos = npcs.upsertNpc({ campaignId: grudge.campaignId, name: "Vos" });
  const bera = npcs.upsertNpc({ campaignId: grudge.campaignId, name: "Bera" });
  npcs.setNpcPlace(vos.id, { factionId: grudge.crown.id });
  npcs.setNpcPlace(bera.id, { factionId: grudge.guild.id });
  npcs.patchNpcAgency(vos.id, { relations: [{ npcName: "Bera", score: -3 }] });
  const felt = lawBook(grudge.campaignId).standing(grudge.crown.id, grudge.guild.id);
  assert.deepEqual([felt.acts, felt.open], ["enemy", null]);
  assert.equal(grudge.mark(grudge.guild), null);

  // A war: the Guild besieged a town the Crown rules and never held.
  const war = await table();
  ruledBy(war.campaignId, war.vessen, war.crown);
  assert.ok(!("error" in changePlace(war.campaignId, { locationId: war.marrowgate.id, kind: "besieged", faction: war.guild.id, by: "gm" })));
  const fought = lawBook(war.campaignId).standing(war.crown.id, war.guild.id);
  assert.deepEqual([fought.acts, fought.open], ["enemy", "enemy"], "a place belongs to its open ruler where nobody holds it");
  assert.equal(war.mark(war.guild)?.status, "outlawed");
});

await test("the nearest answer wins: a place's own link, then its own ruler, then the bigger place, then the kingdom; a free city keeps its own law; a fallen ruler outlaws nobody", async () => {
  // The kingdom painted under the town, its ruler the Crown.
  const mapped = await table();
  overworld.setOverworldAnchor(mapped.campaignId, mapped.vessen.id, { x: 6, y: 6 });
  const named = overworld.setOverworldKingdom(mapped.campaignId, { name: "Vell" });
  const id = named.kingdoms.list.find((kingdom) => kingdom.name === "Vell").id;
  overworld.paintOverworldKingdoms(mapped.campaignId, { strokes: [{ x: 6, y: 6, kingdom: id, radius: 3 }], sea: true });
  assert.ok(!("error" in overworld.setOverworldKingdomRuler(mapped.campaignId, { id, ruler: mapped.crown.id })));
  tie(mapped.campaignId, group(mapped.crown), "enemy of", group(mapped.guild));
  const byKingdom = mapped.mark(mapped.guild, { marker: true });
  assert.deepEqual([byKingdom?.status, byKingdom?.by, byKingdom?.rulerId], ["outlawed", "ruler", mapped.crown.id]);

  // A free city inside Vessen: Marrowgate names its own ruler, who has no
  // quarrel with the Guild. Vessen's enemy and Vessen's warrant stop at
  // its gate.
  const free = await table();
  ruledBy(free.campaignId, free.vessen, free.crown);
  tie(free.campaignId, group(free.crown), "enemy of", group(free.guild));
  tie(free.campaignId, group(free.lamp), "outlawed in", land(free.vessen));
  assert.equal(free.mark(free.guild)?.status, "outlawed");
  assert.deepEqual([free.mark(free.lamp)?.status, free.mark(free.lamp)?.by, free.mark(free.lamp)?.placeId], ["outlawed", "link", free.vessen.id], "a link on the bigger place reaches the town");
  ruledBy(free.campaignId, free.marrowgate, free.court);
  assert.equal(free.mark(free.guild), null);
  assert.equal(free.mark(free.lamp), null);
  assert.equal(lawBook(free.campaignId).outlawry(free.guild.id, free.vessen.id)?.status, "outlawed", "and Vessen's law is still Vessen's");
  // The town's own warrant is nearer than its ruler's good will.
  tie(free.campaignId, group(free.guild), "outlawed in", land(free.marrowgate));
  assert.deepEqual([free.mark(free.guild)?.status, free.mark(free.guild)?.by], ["outlawed", "link"]);
  assert.match(lineOf(free.block(), free.guild), /\| outlawed here/);

  // "Welcome in" says something only where it overrides.
  const welcome = await table();
  ruledBy(welcome.campaignId, welcome.vessen, welcome.crown);
  tie(welcome.campaignId, group(welcome.court), "welcome in", land(welcome.marrowgate));
  assert.equal(welcome.mark(welcome.court), null, "nothing to override, nothing said");
  tie(welcome.campaignId, group(welcome.crown), "enemy of", group(welcome.guild));
  tie(welcome.campaignId, group(welcome.guild), "welcome in", land(welcome.marrowgate));
  assert.equal(welcome.mark(welcome.guild)?.status, "welcome");
  assert.match(lineOf(welcome.block(), welcome.guild), /\| welcome here$/);
  assert.equal(lawBook(welcome.campaignId).outlawry(welcome.guild.id, welcome.vessen.id)?.status, "outlawed", "outside the town it is outlawed still");

  // A fallen ruler outlaws nobody; a warrant written on the place stands.
  const fallen = await table();
  ruledBy(fallen.campaignId, fallen.marrowgate, fallen.crown);
  tie(fallen.campaignId, group(fallen.crown), "enemy of", group(fallen.guild));
  tie(fallen.campaignId, group(fallen.lamp), "outlawed in", land(fallen.marrowgate));
  factions.updateFaction(fallen.crown.id, { power: 0 });
  assert.equal(fallen.mark(fallen.guild), null);
  assert.equal(fallen.mark(fallen.lamp)?.status, "outlawed");

  // A god can be outlawed in a land, and rules nothing, so outlaws nobody.
  const godly = await table();
  const god = factions.insertFaction(godly.campaignId, { name: "Ilmara", kind: "deity", power: 5 });
  ruledBy(godly.campaignId, godly.vessen, godly.crown);
  tie(godly.campaignId, group(god), "outlawed in", land(godly.vessen));
  tie(godly.campaignId, group(god), "enemy of", group(godly.guild));
  ruledBy(godly.campaignId, godly.marrowgate, god);
  assert.equal(godly.mark(god)?.status, "outlawed", "a banned faith");
  assert.equal(godly.mark(godly.guild), null);
});

// ---- secrets ------------------------------------------------------------------

await test("a secret is the storyteller's: a hidden warrant reads \"(secretly)\" to the GM and not at all to a player, on the shelf route and in the block read to the table", async () => {
  const t = await table();
  const player = t.world.addUser("player");
  t.world.addHero({ user: player, name: "Mira" });
  ruledBy(t.campaignId, t.vessen, t.crown);
  // A known enmity the party has not learned, a secret warrant, a secret
  // alliance beside a public enmity, and a group the party has not heard of.
  tie(t.campaignId, group(t.crown), "enemy of", group(t.guild));
  tie(t.campaignId, group(t.lamp), "outlawed in", land(t.marrowgate), { veracity: "hidden" });
  tie(t.campaignId, group(t.court), "enemy of", group(t.lamp), { partyKnows: true });
  tie(t.campaignId, group(t.court), "allied with", group(t.lamp), { veracity: "hidden" });
  const shadow = factions.insertFaction(t.campaignId, { name: "the Quiet Hand", power: 2, hidden: true });
  tie(t.campaignId, group(t.crown), "enemy of", group(shadow), { partyKnows: true });

  const route = await t.world.route("campaigns/[campaignId]/factions");
  const shelf = async () => {
    const response = await route.GET(new Request(`http://local/api/campaigns/${t.campaignId}/factions`), { params: Promise.resolve({ campaignId: t.campaignId }) });
    assert.equal(response.status, 200);
    const body = await response.json();
    return { body, by: Object.fromEntries(body.factions.map((faction) => [faction.name, faction])) };
  };

  t.world.signIn(t.world.owner);
  const gm = await shelf();
  assert.deepEqual(gm.by["the Salt Guild"].law, { status: "outlawed", ruler: "the Crown of Vessen" });
  assert.deepEqual(gm.by["the Order of the Lamp"].law, { status: "outlawed", place: "Marrowgate", secret: true });
  assert.deepEqual(gm.by["the Quiet Hand"].law, { status: "outlawed", ruler: "the Crown of Vessen" });
  const courtToLamp = gm.by["the Reed Court"].stands.filter((stand) => stand.name === "the Order of the Lamp");
  assert.deepEqual(courtToLamp.map((stand) => [stand.stance, stand.secret === true]), [["enemy", false], ["ally", true]], "the public tie, and the secret one the game goes by");
  const gmBlock = t.block();
  assert.match(lineOf(gmBlock, t.lamp), /\| outlawed here \(secretly\)/);
  assert.match(lineOf(gmBlock, t.guild), /\| outlawed here$/);

  t.world.signIn(player);
  const seat = await shelf();
  assert.equal("law" in (seat.by["the Salt Guild"] ?? {}), false, "a tie the party has not learned marks nothing for it");
  assert.equal("law" in seat.by["the Order of the Lamp"], false);
  assert.equal("the Quiet Hand" in seat.by, false);
  assert.deepEqual(seat.by["the Reed Court"].stands, [{ id: t.lamp.id, name: "the Order of the Lamp", stance: "enemy" }], "the public tie alone, with no word that there is more");
  const sent = JSON.stringify(seat.body);
  assert.doesNotMatch(sent, /Quiet Hand|secret|"ally"|outlawed/);
  const tableBlock = t.block({ forTable: true });
  assert.doesNotMatch(tableBlock, /outlawed|secretly|Quiet Hand|allied with/);

  // Learned: the party is told the Crown's enmity, and the mark is theirs.
  const doc = getWorldDoc(t.campaignId);
  saveWorldDoc(t.campaignId, { ...doc, links: doc.links.map((link) => (link.label === "enemy of" && link.to === group(t.guild) ? { ...link, partyKnows: true } : link)) });
  const learned = await shelf();
  assert.deepEqual(learned.by["the Salt Guild"].law, { status: "outlawed", ruler: "the Crown of Vessen" });
  assert.match(lineOf(t.block({ forTable: true }), t.guild), /\| outlawed here$/);
  assert.doesNotMatch(JSON.stringify(learned.body), /Quiet Hand|secret|"ally"/);

  // A ruler nobody knows of outlaws nobody, for anyone.
  const veiled = await table();
  ruledBy(veiled.campaignId, veiled.vessen, veiled.crown, { veracity: "hidden" });
  tie(veiled.campaignId, group(veiled.crown), "enemy of", group(veiled.guild));
  assert.equal(veiled.mark(veiled.guild), null);
});

// ---- the companion ------------------------------------------------------------

await test("a companion whose own group is outlawed where she stands does not report to that ruler; \"welcome in\" gives her the law back", async () => {
  const outlawed = await table();
  npcs.setNpcPlace(outlawed.row().id, { factionId: outlawed.lamp.id });
  ruledBy(outlawed.campaignId, outlawed.vessen, outlawed.crown);
  tie(outlawed.campaignId, group(outlawed.lamp), "outlawed in", land(outlawed.vessen));
  const walked = await outlawed.atrocity();
  assert.equal(walked.result.departed, "Walked out on the party");
  assert.equal(outlawed.standing(outlawed.crown), 0);

  const welcome = await table();
  npcs.setNpcPlace(welcome.row().id, { factionId: welcome.lamp.id });
  ruledBy(welcome.campaignId, welcome.vessen, welcome.crown);
  tie(welcome.campaignId, group(welcome.lamp), "outlawed in", land(welcome.vessen));
  tie(welcome.campaignId, group(welcome.lamp), "welcome in", land(welcome.marrowgate));
  const told = await welcome.atrocity();
  assert.equal(told.result.departed, "Left to report the party to the Crown of Vessen");
  assert.equal(welcome.standing(welcome.crown), -2);

  // The ruler's enmity toward her group, one way: outlawed, so no report.
  const hunted = await table();
  npcs.setNpcPlace(hunted.row().id, { factionId: hunted.lamp.id });
  ruledBy(hunted.campaignId, hunted.marrowgate, hunted.crown);
  tie(hunted.campaignId, group(hunted.crown), "enemy of", group(hunted.lamp), { oneway: true });
  assert.equal((await hunted.atrocity()).result.departed, "Walked out on the party");

  // An authored alliance beats the deed that would have made them enemies.
  const allied = await table();
  npcs.setNpcPlace(allied.row().id, { factionId: allied.lamp.id });
  ruledBy(allied.campaignId, allied.marrowgate, allied.crown);
  const { savePlaceRecord } = await import("../src/lib/db/place-states.ts");
  const at = "2026-12-29T00:00:00.000Z";
  const entry = (faction) => ({ kind: "held", factionId: faction.id, factionName: faction.name, why: "", by: "gm", when: "", at, heard: true });
  savePlaceRecord(allied.campaignId, allied.vessen.id, entry(allied.crown), [entry(allied.lamp)]);
  assert.equal(lawBook(allied.campaignId).standing(allied.lamp.id, allied.crown.id).acts, "enemy", "by deed, as before");
  tie(allied.campaignId, group(allied.lamp), "allied with", group(allied.crown));
  assert.equal(lawBook(allied.campaignId).standing(allied.lamp.id, allied.crown.id).acts, "ally", "what the author wrote wins");
  assert.equal((await allied.atrocity()).result.departed, "Left to report the party to the Crown of Vessen");
});

// ---- a garrison ----------------------------------------------------------------

await test("a group that openly serves the ruler and holds its town for it is no enemy and no outlaw, and their alliance stands; its siege is a war", async () => {
  const t = await table();
  ruledBy(t.campaignId, t.vessen, t.crown);
  tie(t.campaignId, group(t.guild), "serves", group(t.crown));
  tie(t.campaignId, group(t.guild), "allied with", group(t.crown));
  const held = changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: "held", faction: t.guild.id, by: "gm", cause: { kind: "party" } });
  assert.ok(!("error" in held), held.error);
  assert.equal(held.standing.some((line) => /alliance/.test(line)), false, JSON.stringify(held.standing));
  assert.equal(t.standing(t.crown), 0, "the party handed the Crown's town to the Crown's own");
  assert.equal(lawBook(t.campaignId).standing(t.crown.id, t.guild.id).acts, "ally");
  assert.ok(!("error" in changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: null, by: "gm" })));
  const siege = changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: "besieged", faction: t.guild.id, by: "gm" });
  assert.ok(siege.standing.some((line) => /alliance between them is over/.test(line)));
  assert.equal(lawBook(t.campaignId).standing(t.crown.id, t.guild.id).open, "enemy");

  // Served in secret: to the world it is a town taken.
  const secret = await table();
  ruledBy(secret.campaignId, secret.vessen, secret.crown);
  tie(secret.campaignId, group(secret.guild), "serves", group(secret.crown), { veracity: "hidden" });
  assert.ok(!("error" in changePlace(secret.campaignId, { locationId: secret.marrowgate.id, kind: "held", faction: secret.guild.id, by: "gm" })));
  assert.equal(lawBook(secret.campaignId).standing(secret.crown.id, secret.guild.id).open, "enemy");
});

await test("the party drives out the garrison a group keeps for the ruler: both think less of the party", async () => {
  const t = await table();
  ruledBy(t.campaignId, t.vessen, t.crown);
  tie(t.campaignId, group(t.guild), "serves", group(t.crown));
  assert.ok(!("error" in changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: "held", faction: t.guild.id, by: "gm" })));
  const freed = changePlace(t.campaignId, { locationId: t.marrowgate.id, kind: null, by: "gm", cause: { kind: "party" } });
  assert.ok(!("error" in freed), freed.error);
  assert.deepEqual([t.standing(t.guild), t.standing(t.crown)], [-2, -2], JSON.stringify(freed.standing));
  assert.ok(freed.standing.some((line) => /the Crown of Vessen moves to -2 .*drove their garrison out of Marrowgate/.test(line)));
  // Handed to another: the ruler lost its town. Handed to the ruler's own: nothing.
  const taken = await table();
  ruledBy(taken.campaignId, taken.vessen, taken.crown);
  tie(taken.campaignId, group(taken.guild), "serves", group(taken.crown));
  assert.ok(!("error" in changePlace(taken.campaignId, { locationId: taken.marrowgate.id, kind: "held", faction: taken.guild.id, by: "gm" })));
  assert.ok(!("error" in changePlace(taken.campaignId, { locationId: taken.marrowgate.id, kind: "held", faction: taken.court.id, by: "gm", cause: { kind: "party" } })));
  assert.deepEqual([taken.standing(taken.court), taken.standing(taken.guild), taken.standing(taken.crown)], [2, -2, -2]);
});

// ---- whose law it is ----------------------------------------------------------

await test("a companion reports to whose law it is: the occupier of a taken town, and the open ruler above a secret one", async () => {
  const taken = await table();
  ruledBy(taken.campaignId, taken.vessen, taken.crown);
  tie(taken.campaignId, group(taken.crown), "enemy of", group(taken.court));
  assert.equal(taken.mark(taken.court)?.status, "outlawed");
  assert.ok(!("error" in changePlace(taken.campaignId, { locationId: taken.marrowgate.id, kind: "held", faction: taken.guild.id, by: "gm" })));
  assert.equal(taken.mark(taken.court), null, "the Crown's warrant means nothing to the Guild");
  assert.equal(taken.mark(taken.crown)?.status, "outlawed", "and the Crown's own are hunted there");
  assert.equal((await taken.atrocity()).result.departed, "Left to report the party to the Salt Guild");
  assert.deepEqual([taken.standing(taken.guild), taken.standing(taken.crown)], [-2, 0]);

  const veiled = await table();
  ruledBy(veiled.campaignId, veiled.vessen, veiled.crown);
  ruledBy(veiled.campaignId, veiled.marrowgate, veiled.court, { veracity: "hidden" });
  assert.equal((await veiled.atrocity()).result.departed, "Left to report the party to the Crown of Vessen");
  assert.deepEqual([veiled.standing(veiled.crown), veiled.standing(veiled.court)], [-2, 0], "nobody there knows to go to the Court");
});

// ---- a war at the table -------------------------------------------------------

await test("a war in play ends an alliance in that campaign only, kept as \"formerly allied with\"; a tie written after it wins again", async () => {
  const world = await openWorld();
  const shop = createWorkshop(world.owner.id, { title: "The Salt War" }).id;
  const vessen = locations.insertKnownLocation({ campaignId: shop, name: "Vessen", realmId: "" });
  const crown = factions.insertFaction(shop, { name: "the Crown of Vessen", power: 3 });
  const guild = factions.insertFaction(shop, { name: "the Salt Guild", power: 2 });
  ruledBy(shop, vessen, crown);
  tie(shop, group(crown), "allied with", group(guild));
  tie(shop, group(guild), "allied with", group(crown), { veracity: "hidden", oneway: true });
  tie(shop, group(crown), "allied with", group(guild), { veracity: "believed" });
  const standingLinks = (campaignId) => getWorldDoc(campaignId).links.filter((link) => /allied with|enemy of/.test(link.label));

  // The author's own history in the workshop rewrites nothing.
  assert.ok(!("error" in changePlace(shop, { locationId: vessen.id, kind: "besieged", faction: guild.id, by: "gm" })));
  assert.deepEqual(standingLinks(shop).map((link) => link.label), ["allied with", "allied with", "allied with"]);
  assert.ok(!("error" in changePlace(shop, { locationId: vessen.id, kind: null, by: "gm" })));

  const tableId = createCampaign(world.owner.id, { title: "A war", description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" }).id;
  const result = runContentImport({ sourceId: shop, campaignId: tableId, selection: ["locations", "lore", "factions", "overworld", "npcs", "world"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  const here = Object.fromEntries(factions.listFactions(tableId).map((faction) => [faction.name, faction]));
  const [crownHere, guildHere] = [here["the Crown of Vessen"], here["the Salt Guild"]];
  const town = locations.listLocations(tableId).find((place) => place.name === "Vessen");
  assert.equal(lawBook(tableId).standing(crownHere.id, guildHere.id).acts, "ally");

  // A change that is no war (the Guild's own fair in the town) ends nothing.
  const fair = changePlace(tableId, { locationId: town.id, kind: "festival", faction: guildHere.id, by: "gm" });
  if (!("error" in fair)) assert.deepEqual(fair.standing, []);
  assert.equal(lawBook(tableId).standing(crownHere.id, guildHere.id).acts, "ally");

  const sieged = changePlace(tableId, { locationId: town.id, kind: "besieged", faction: guildHere.id, by: "gm" });
  assert.ok(!("error" in sieged), sieged.error);
  assert.ok(sieged.standing.some((line) => /the Salt Guild besieged Vessen, which was the Crown of Vessen's: the alliance between them is over/.test(line)), JSON.stringify(sieged.standing));
  const after = standingLinks(tableId);
  const live = after.filter((link) => !isPast(link.label));
  assert.deepEqual(live.map((link) => link.veracity), ["believed"], "what the world wrongly thinks is left alone");
  const ended = after.filter((link) => isPast(link.label));
  assert.deepEqual(ended.map((link) => [link.label, link.veracity]), [["formerly allied with", "known"], ["formerly allied with", "hidden"]], "the secret alliance ends too");
  assert.match(ended[0].past.note, /Ended when the Salt Guild besieged Vessen\./);
  for (const side of [[crownHere, guildHere], [guildHere, crownHere]]) {
    const view = lawBook(tableId).standing(side[0].id, side[1].id);
    assert.deepEqual([view.acts, view.open], ["enemy", "enemy"]);
  }
  assert.equal(lawBook(tableId).outlawry(guildHere.id, town.id)?.status, "outlawed", "and the Crown's land outlaws them now");
  // The world it was made from keeps its alliance.
  assert.deepEqual(standingLinks(shop).map((link) => link.label), ["allied with", "allied with", "allied with"]);
  assert.equal(lawBook(shop).standing(crown.id, guild.id).acts, "ally");

  // The same war again ends nothing twice.
  const again = changePlace(tableId, { locationId: town.id, kind: "razed", faction: guildHere.id, by: "gm" });
  assert.ok(!("error" in again), again.error);
  assert.equal(again.standing.some((line) => /alliance/.test(line)), false);

  // Peace: an alliance written after the war is the author's word, and wins.
  tie(tableId, group(crownHere), "allied with", group(guildHere));
  assert.equal(lawBook(tableId).standing(crownHere.id, guildHere.id).acts, "ally");
  assert.equal(lawBook(tableId).outlawry(guildHere.id, town.id), null);
});

// ---- the fall of a group ------------------------------------------------------

await test("when the party brings a group down, each other group answers by how it stood with the fallen: a written tie before a deed, a secret enemy glad in secret", async () => {
  const t = await table();
  const { getFaction } = factions;
  // The Guild: an enemy by deed, and an ally by what the author wrote.
  const { savePlaceRecord } = await import("../src/lib/db/place-states.ts");
  const at = "2026-12-29T00:00:00.000Z";
  const entry = (faction) => ({ kind: "held", factionId: faction.id, factionName: faction.name, why: "", by: "gm", when: "", at, heard: true });
  savePlaceRecord(t.campaignId, t.vessen.id, entry(t.crown), [entry(t.guild)]);
  tie(t.campaignId, group(t.guild), "allied with", group(t.crown));
  // The Court: its open enemy. The Lamp: publicly its ally, secretly its enemy.
  tie(t.campaignId, group(t.court), "enemy of", group(t.crown), { oneway: true });
  tie(t.campaignId, group(t.lamp), "allied with", group(t.crown));
  tie(t.campaignId, group(t.lamp), "enemy of", group(t.crown), { veracity: "hidden", oneway: true });
  const was = { guild: t.standing(t.guild), court: t.standing(t.court), lamp: t.standing(t.lamp) };
  const route = await t.world.route("campaigns/[campaignId]/factions/[factionId]");
  t.world.signIn(t.world.owner);
  const response = await route.PATCH(
    new Request("http://x/", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ power: 0, fellBy: { kind: "party" } }) }),
    { params: Promise.resolve({ campaignId: t.campaignId, factionId: t.crown.id }) },
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(getFaction(t.crown.id).power, 0);
  assert.equal(t.standing(t.guild), was.guild - 1, "an ally by the author's word, whatever was done before");
  assert.equal(t.standing(t.court), was.court + 1);
  assert.equal(t.standing(t.lamp), was.lamp + 1, "the secret enemy is glad");
  const told = listActiveFacts(t.campaignId).filter((fact) => fact.knownBy === "party").map((fact) => fact.fact).join("\n");
  assert.match(told, /Reed Court/);
  assert.doesNotMatch(told, /Order of the Lamp/, "and the party is not told why");
  assert.ok(body.standing.some((line) => /Order of the Lamp/.test(line) && /secret/i.test(line)), JSON.stringify(body.standing));
});

// ---- Ask and search_lore ------------------------------------------------------

await test("Ask and search_lore answer how a group stands and where it is outlawed; a secret is told to the storyteller as one", async () => {
  const t = await table();
  ruledBy(t.campaignId, t.vessen, t.crown);
  tie(t.campaignId, group(t.crown), "enemy of", group(t.guild));
  tie(t.campaignId, group(t.guild), "allied with", group(t.court));
  tie(t.campaignId, group(t.guild), "allied with", group(t.lamp), { veracity: "hidden" });
  tie(t.campaignId, group(t.guild), "outlawed in", land(t.marrowgate));
  tie(t.campaignId, group(t.guild), "welcome in", land(t.vessen), { veracity: "hidden" });
  const { doc, entities } = worldView(t.campaignId);
  const card = askPassages(doc, entities, "Who are the enemies of the Salt Guild?", "english").passages.find((passage) => passage.name === "the Salt Guild" && passage.part === "facts").text;
  assert.match(card, /Enemy of the Crown of Vessen\./);
  assert.match(card, /Allied with the Reed Court\./);
  assert.match(card, /Outlawed in Marrowgate\./);
  assert.match(card, /Outlawed wherever these rule: the Crown of Vessen\./);
  assert.match(card, /Secretly: Allied with the Order of the Lamp\. Welcome in Vessen\./);
  const found = JSON.stringify(await handleSearchLore(t.campaignId, JSON.stringify({ query: "the Salt Guild" })));
  assert.match(found, /Enemy of the Crown of Vessen\./);
  assert.match(found, /Outlawed in Marrowgate\./);
  assert.match(found, /\(secretly: [^)]*Order of the Lamp/i);
  // A group with nothing written says nothing of it.
  const quiet = askPassages(doc, entities, "Who is the Order of the Lamp?", "english").passages.find((passage) => passage.name === "the Order of the Lamp" && passage.part === "facts")?.text ?? "";
  assert.doesNotMatch(quiet, /Enemy of|Outlawed/);
});

// What a session or a forged text adds (src/lib/db/world-forge-io.ts
// applyForge) is saved outside the link editor, and the ruling is the same:
// one public tie per pair, and a new one ends the old.
await test("a tie taken from a session's proposals ends the one it replaces, as the link editor does", async () => {
  const t = await table();
  const { applyForge } = await import("../src/lib/db/world-forge-io.ts");
  tie(t.campaignId, group(t.crown), "enemy of", group(t.guild));
  tie(t.campaignId, group(t.crown), "enemy of", group(t.guild), { veracity: "hidden" });
  const row = { from: group(t.guild), to: group(t.crown), label: "allied with" };
  const applied = applyForge(t.campaignId, { entities: [], links: [row], stubs: [] });
  assert.equal(applied.links, 1, JSON.stringify(applied));
  const said = getWorldDoc(t.campaignId).links.map((link) => `${link.veracity} ${link.label}`);
  assert.deepEqual(said, ["known formerly enemy of", "hidden enemy of", "known allied with"]);
});

await finish();
