// What the party is told of the world's news, and in which language (table run
// 2026-12-30): a town's news read three factions' GM-only goals out in full, in
// English at a German table.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { read, routes } from "./lib/table-reader.mjs";

const { test, finish } = suite("test-news-told");
const { insertFact, getFactById, listNewsFacts, markNewsHeard, recordExtractedFacts, updateFactText } = await import("../src/lib/db/facts.ts");
const { insertCampaignMessage, listRecentMessages } = await import("../src/lib/db/messages.ts");
const { allocateSeq } = await import("../src/lib/db/campaigns.ts");
const { insertFaction } = await import("../src/lib/db/factions.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { upsertNpc, markNpcMet } = await import("../src/lib/db/npcs.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { shiftFactionPower } = await import("../src/lib/dm/faction-tools.ts");
const { advanceFactionGoals } = await import("../src/lib/dm/faction-logic.ts");
const { sideChangeFact } = await import("../src/lib/dm/npc-allegiance-logic.ts");
const { rumourFor } = await import("../src/lib/dm/departure-logic.ts");
const { placeNewsText } = await import("../src/lib/world/place-state-logic.ts");
const { hearNewsOnArrival } = await import("../src/lib/world/news.ts");
const { toldNews, toldNewsLine } = await import("../src/lib/world/news-told-logic.ts");
const { newsLineWords, newsWords } = await import("../src/lib/world/news-words.ts");
const { handleSearchLore } = await import("../src/lib/dm/lore-search.ts");
const { previewRename, applyRename } = await import("../src/lib/codex/rename.ts");
const { translate } = await import("../src/lib/i18n/translate.ts");
for (const locale of ["de", "fr", "es", "zh", "tr", "ru"]) await import(`../src/lib/i18n/${locale}-catalog.ts`);

const tFor = (locale) => Object.assign((english, vars) => translate(locale, english, vars), { locale });
const de = tFor("de");
const GOAL = "Zorq the ferry. May pay the heroes if they drown Zorqana. | Zorq order";
const LEAK = /zorq/i;

test("a faction's goal, an NPC's, an arc's name and a rivalry's stake are never told", () => {
  const faction = { name: "Reed Court", goal: GOAL, power: 2 };
  const [up] = advanceFactionGoals([faction], () => 0.1);
  const [down] = advanceFactionGoals([faction], () => 0.95);
  const told = (fact) => toldNews(fact).text;
  assert.equal(told(up.fact), "Reed Court is said to have gained influence.");
  assert.equal(told(down.fact), "Reed Court is said to have lost influence.");
  assert.equal(told('Reed Court grew stronger as "The Zorq Pact" advanced.'), "Reed Court is said to have gained influence.");
  assert.equal(told(`Off-screen, Mara Venn achieved what they were working toward: ${GOAL}`), "Mara Venn is said to have got what they were after.");
  assert.equal(told('Off-screen, Mara outmaneuvered Corl in their rivalry over "zorq"; Corl lost ground and resents it.'), "Mara is said to have got the better of Corl.");
  assert.deepEqual(toldNews('Off-screen, "The Zorq Pact" advanced: three boats fail to return'), { text: "Three boats fail to return.", namesArc: true });
  for (const change of [
    { reason: "fallen", npcName: "Mara", fromName: "Zorq", toName: "Zorq Two" },
    { reason: "fallen", npcName: "Mara", fromName: "Zorq", toName: "" },
    { reason: "grudge", npcName: "Mara", fromName: "Zorq", toName: "Zorq Two", against: "Zorqo" },
    { reason: "grudge", npcName: "Mara", fromName: "Zorq", toName: "" },
    { reason: "fit", npcName: "Mara", fromName: "Zorq", toName: "Zorq Two" },
    { reason: "fit", npcName: "Mara", fromName: "", toName: "Zorq Two" },
  ]) {
    assert.equal(told(sideChangeFact(change)), "Mara is said to have changed sides.", sideChangeFact(change));
  }
  const plain = "Millbrook is now held by Iron Hand: the garrison opened the gates.";
  assert.equal(told(plain), plain);
});

const OLD =
  "Word reaches you in Mill Lane, 3 pieces of news: Grey Watch gained ground toward: Zorq cadre. May offer Zorq. Zorq order that may… Lords' Pact gained ground toward: Zorq cities. Zorq spies. |… Green Ring suffered a setback in: Zorq rats. | Zorq the…";

test("a line already in the chronicle loses its notes and keeps who it was about", () => {
  assert.equal(
    toldNewsLine(OLD),
    "Word reaches you in Mill Lane: Grey Watch is said to have gained influence. Lords' Pact is said to have gained influence. Green Ring is said to have lost influence.",
  );
  assert.equal(
    toldNewsLine('Word reaches you in Mill Lane, 3 pieces of news: Dried Cove is now abandoned. Mara achieved what they were working toward: Zorq it. "The Zorq Pact" advanced: Three boats are lost. The quay is shut.'),
    "Word reaches you in Mill Lane: Dried Cove is now abandoned. Mara is said to have got what they were after. Three boats are lost. The quay is shut.",
  );
  assert.doesNotMatch(toldNewsLine("Word reaches you in Mill Lane: Mara gained ground toward: Zorq\nZorq."), LEAK);
  assert.equal(toldNewsLine(toldNewsLine(OLD)), toldNewsLine(OLD));
  for (const line of ["Word reaches you in Mill Lane, 2 pieces of news: A is now abandoned. B is now abandoned.", "The fight is over."]) assert.equal(toldNewsLine(line), line);
});

test("the line and every piece of news read in the reader's language", () => {
  assert.equal(newsLineWords(de, OLD), "Neuigkeiten in Mill Lane: Grey Watch soll an Einfluss gewonnen haben. Lords' Pact soll an Einfluss gewonnen haben. Green Ring soll an Einfluss verloren haben.");
  assert.equal(newsLineWords(de, "The fight is over."), null);
  assert.equal(newsLineWords(tFor("en"), OLD), toldNewsLine(OLD));
  const held = placeNewsText("Mühlbach", { kind: "held", factionName: "Iron Hand", why: "das Tor stand offen" }, null);
  assert.equal(newsWords(de, held), "Mühlbach: Gehalten von Iron Hand. Das Tor stand offen.");
  assert.equal(newsWords(de, placeNewsText("Mühlbach", { kind: null, factionName: "", why: "" }, { kind: "besieged", factionName: "Iron Hand" })), "Mühlbach: Wieder in Frieden.");
  assert.equal(newsWords(de, "Kara is no longer angry."), "Kara is no longer angry.");
  const pieces = [
    ...["gained influence", "lost influence", "got what they were after", "got the better of Corl", "changed sides"].map((what) => `Mara is said to have ${what}.`),
    ...["held", "besieged", "razed", "ruined", "plagued", "abandoned"].map((kind) => placeNewsText("Cove", { kind, factionName: "", why: "" }, null)),
    ...[[0, 4, false], [1, 4, false], [3, 4, false], [4, 4, true]].map((round) => rumourFor("Mara", ...round)),
    "Cove is spoken of for the first time.",
    "Iron Hand is broken, brought down by the party.",
  ];
  for (const locale of ["de", "fr", "es", "zh", "tr", "ru"]) {
    for (const piece of pieces) assert.notEqual(newsWords(tFor(locale), piece), piece, `${locale}: ${piece}`);
  }
});

await test("a table that hears it: nothing a player is sent holds the note, and the row keeps it", async () => {
  const world = await openWorld({});
  world.addHero({ name: "Lead" });
  const bo = world.addHero({ name: "Bo", user: world.addUser("Bo") });
  const court = insertFaction(world.campaignId, { name: "Reed Court", goal: GOAL });
  shiftFactionPower(world.campaignId, court.id, 3, advanceFactionGoals([court], () => 0.1)[0].fact);
  // Heard before this was mended.
  const old = insertFact({ campaignId: world.campaignId, category: "world", subject: "The Zorq Pact", fact: 'Off-screen, "The Zorq Pact" advanced: Boats are lost.', knownBy: "dm", source: "simulation", news: true });
  markNewsHeard(world.campaignId, [old.id]);
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "system", content: OLD });
  const here = upsertCurrentLocation({ campaignId: world.campaignId, name: "Mill Lane" });
  const heard = hearNewsOnArrival(world.campaign(), here, null);
  assert.deepEqual(heard.news, ["Reed Court is said to have gained influence."]);
  assert.equal(listRecentMessages(world.campaignId, 5).at(-1).content, "Word reaches you in Mill Lane: Reed Court is said to have gained influence.");
  for (const route of routes) {
    for (const query of ["", "?format=md"]) {
      const { text } = await read(world, bo.userId, route, query);
      const at = text.search(LEAK);
      assert.equal(at < 0 ? null : text.slice(Math.max(0, at - 100), at + 60), null, `${route}${query}`);
    }
  }
  const stored = getDatabase().prepare("SELECT group_concat(fact) AS facts FROM world_facts WHERE campaign_id = ?").get(world.campaignId);
  assert.match(stored.facts, LEAK, "the GM's note is kept");
  // The same rung reached again is known already, though it reads otherwise now.
  const again = { category: "world", subject: "The Zorq Pact", fact: 'Off-screen, "The Zorq Pact" advanced: Boats are lost.' };
  assert.deepEqual(recordExtractedFacts(world.campaignId, [again], "simulation", { knownBy: "dm", news: true }), []);
  const next = recordExtractedFacts(world.campaignId, [{ ...again, fact: 'Off-screen, "The Zorq Pact" advanced: Smoke stands over the harbour and nobody may leave by the north gate.' }], "simulation", { knownBy: "dm", news: true });
  assert.match(getFactById(next[0].id).fact, LEAK, "untold news stays whole for the GM");
  world.close();
});

await test("the GM's note outlives an edit, a search and a rename, and none of them tells it", async () => {
  const world = await openWorld({});
  const lead = world.addHero({ name: "Lead" });
  const ona = upsertNpc({ campaignId: world.campaignId, name: "Ona" });
  const arc = insertFact({ campaignId: world.campaignId, category: "world", subject: "The Zorq Pact", fact: 'Off-screen, "The Zorq Pact" advanced: Ona has lost three boats.', knownBy: "dm", source: "simulation", news: true });
  const goal = insertFact({ campaignId: world.campaignId, category: "npc", subject: "Ona", fact: `Off-screen, Ona achieved what they were working toward: ${GOAL}`, knownBy: "dm", source: "simulation", news: true });
  insertCampaignMessage({ campaignId: world.campaignId, seq: allocateSeq(world.campaignId), authorType: "system", content: `Word reaches you in Mill Lane: Ona gained ground toward: ${GOAL}` });
  markNewsHeard(world.campaignId, [arc.id, goal.id]);
  const row = (id) => getDatabase().prepare("SELECT subject, fact, category FROM world_facts WHERE id = ?").get(id);

  // The form sends back the words it was shown, and another field alone.
  const before = row(goal.id);
  assert.equal(updateFactText(goal.id, { fact: getFactById(goal.id).fact }).fact, "Ona is said to have got what they were after.");
  assert.deepEqual(row(goal.id), before, "saved unchanged, the note stays");
  updateFactText(arc.id, { category: "lore" });
  assert.match(row(arc.id).subject, LEAK);
  assert.match(row(arc.id).fact, LEAK);
  assert.equal(updateFactText(arc.id, { fact: "Ona's boats came home." }).fact, "Ona's boats came home.", "words of the GM's own are theirs");
  updateFactText(arc.id, { fact: 'Off-screen, "The Zorq Pact" advanced: Ona has lost three boats.' });

  const found = JSON.stringify(await handleSearchLore(world.campaignId, JSON.stringify({ query: "Ona lost three boats" })));
  assert.match(found, /lost three boats/);
  assert.doesNotMatch(found, LEAK);

  const seat = { userId: lead.userId, storyteller: false };
  const preview = previewRename(world.campaignId, "person", ona.id, "Irsa", seat);
  assert.ok(preview.groups.some((group) => group.group === "facts" && group.quiet === 2), JSON.stringify(preview.groups));
  assert.doesNotMatch(JSON.stringify(preview), LEAK);
  assert.match(JSON.stringify(previewRename(world.campaignId, "person", ona.id, "Irsa", { ...seat, storyteller: true })), LEAK, "a GM who runs the story reads it");
  applyRename({ campaignId: world.campaignId, kind: "person", id: ona.id, to: "Irsa", skip: [], ...seat });
  assert.equal(getFactById(goal.id).fact, "Irsa is said to have got what they were after.");
  assert.match(row(goal.id).fact, LEAK);
  world.close();
});

await test("news of someone the table never heard of waits until it has", async () => {
  const world = await openWorld({});
  world.addHero({ name: "Lead" });
  const npc = upsertNpc({ campaignId: world.campaignId, name: "Quiet Ona" });
  getDatabase().prepare("UPDATE npcs SET met_at = '', heard_at = '' WHERE id = ?").run(npc.id);
  insertFact({ campaignId: world.campaignId, category: "npc", subject: "Quiet Ona", fact: `Off-screen, Quiet Ona achieved what they were working toward: ${GOAL}`, knownBy: "dm", source: "simulation", news: true });
  const here = upsertCurrentLocation({ campaignId: world.campaignId, name: "Mill Lane" });
  assert.deepEqual(hearNewsOnArrival(world.campaign(), here, null).news, []);
  assert.equal(listNewsFacts(world.campaignId)[0].knownBy, "dm");
  markNpcMet(npc.id);
  getDatabase().prepare("UPDATE world_facts SET created_at = '2999-01-01' WHERE campaign_id = ?").run(world.campaignId);
  assert.deepEqual(hearNewsOnArrival(world.campaign(), here, null).news, ["Quiet Ona is said to have got what they were after."]);
  world.close();
});

finish();
