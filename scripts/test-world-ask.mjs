// WorldForge's Ask (audit finding WF-15, M5 item 2 of the WorldForge plan):
// Ask reads passages, found the way search_lore finds them in play, and the
// answer's sources are the passages it cites. The world here is the
// Saltmarch with a long Gullhaven article whose last paragraph holds the
// fact about the harbour bell, a lore entry about lamp oil that no question
// names, and enough other writing about the sea wall that not every match
// fits. A stand-in model answers the way a model told to cite would: it
// reads the numbered passages it was given and cites the one that says what
// it states, plus a number nobody was given.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-ask");
const { askPassages, askMessages, citedPassages, passageLabel, ASK_PASSAGES, ASK_CARD_TIES, ASK_ROSTER_NAMES } = await import("../src/lib/worldforge/ask.ts");
const { askReach, REACH_HOPS } = await import("../src/lib/worldforge/ask-reach.ts");
const { askTheWorld } = await import("../src/lib/dm/world-ai.ts");
const { importWorldForge } = await import("../src/lib/db/world-forge-io.ts");
const { worldView, createWorldEntity, updateWorldEntity } = await import("../src/lib/db/world-forge.ts");
const { mentionSegments } = await import("../src/lib/worldforge/text.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getCampaignById, updateStorySettings } = await import("../src/lib/db/campaigns.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");

const BELL = "The harbour bell of Gullhaven was cast from the melted anchors of the first Saltcoat fleet, and it rings only for drowned wardens.";
const OIL = "Every lamp along the wall burns oil the Kelpwrights of Low Stair render from bladder kelp each autumn, and no other oil will hold its flame in the salt wind.";

// The stand-in: finds the numbered passage that holds what it will state.
const requests = [];
const passageWith = (content, words) => {
  for (const block of content.split("\n\n")) {
    const number = /(?:^|\n)\[(\d+)\] /.exec(block);
    if (number && block.includes(words)) return number[1];
  }
  return "";
};
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    // The backend's /props is probed before the first call (model.ts); only
    // a chat POST carries a body to read.
    if (req.method !== "POST") {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push(body);
    const sent = String(body.messages?.at(-1)?.content ?? "");
    const bell = passageWith(sent, "melted anchors");
    const oil = passageWith(sent, "bladder kelp");
    const members = passageWith(sent, "member of The Saltcoats");
    const roster = passageWith(sent, "of this type: The Saltcoats");
    const content = sent.includes("# The question\nWhat was the harbour bell")
      ? bell
        ? `It was cast from the melted anchors of the first Saltcoat fleet [${bell}], and rings only for drowned wardens [${bell}][99].`
        : "The world does not say."
      : sent.includes("# The question\nWhere does the oil")
        ? oil
          ? `The Kelpwrights of Low Stair render it from bladder kelp each autumn [${oil}].`
          : "The world does not say."
        : sent.includes("# The question\nWho belongs to the Saltcoats")
          ? members
            ? `Ivo Brannock is a member [${members}].`
            : "The world does not say who belongs to the Saltcoats."
          : sent.includes("# The question\nHow many factions")
            ? roster
              ? `One: The Saltcoats [${roster}].`
              : "The world does not say how many factions there are."
            : "The world does not say what the moon is made of.";
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }] }));
  });
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const baseUrl = `http://127.0.0.1:${server.address().port}/v1`;

await openWorld();
const db = getDatabase();
const admin = createUser(`asker${Date.now().toString(36)}`, "x", { isAdmin: true });
const workshop = createWorkshop(admin.id, { title: "The Saltmarch" });
importWorldForge(workshop.id, { id: admin.id, isAdmin: true }, JSON.parse(fs.readFileSync(new URL("./fixtures/worldforge-saltmarch.json", import.meta.url), "utf8")));
updateStorySettings(workshop.id, { textProvider: "custom", customBaseUrl: baseUrl, customModel: "fake", utilityModel: "" });
const campaign = () => getCampaignById(workshop.id);
const entity = (name) => worldView(workshop.id).entities.find((entry) => entry.name === name);
const loreType = worldView(workshop.id).doc.types.find((type) => type.shelf === "lore");

// Gullhaven's article: sixty paragraphs about the harbour, then the bell.
const HARBOUR = ["nets", "tar", "gulls", "kelp sheds", "fish market", "ropewalk", "tide stairs", "breakwater", "customs house", "net menders"];
const paragraphs = Array.from({ length: 60 }, (_, at) => `In the ${at + 1}${at ? "th" : "st"} street of the harbour at Gullhaven the ${HARBOUR[at % HARBOUR.length]} crowd the quay, and the townsfolk trade gossip about the weather, the catch, the toll and the price of salt while the boats come in on the evening tide past the old stones of the sea wall.`);
const article = [...paragraphs, BELL].join("\n\n");
updateWorldEntity(workshop.id, entity("Gullhaven").ref, { article });
// The lamp-oil entry no question names, and twenty more entries about the
// sea wall and its lamps that do not say where the oil comes from.
createWorldEntity(workshop.id, { typeId: loreType.id, name: "The Kelpwright Compact", text: `An old bargain between the town and the kelp gatherers.\n\n${OIL}` });
for (let at = 1; at <= 20; at += 1) {
  createWorldEntity(workshop.id, {
    typeId: loreType.id,
    name: `Wall Lore ${at}`,
    text: `The sea wall's ${at}th tower keeps its lamps trimmed at dusk by the wardens.\n\nStorms come over the sea wall in the ${at}th month, and the lamps on the wall are lit early.`,
  });
}
// What lives beside the World and is not the World: a private note a
// player wrote and a tracked fact. Ask is the World's, so neither is read.
db.prepare(
  `INSERT INTO campaign_notes (id, campaign_id, character_id, author_user_id, author_kind, visibility, status, pinned, title, body, seq, created_at, updated_at)
   VALUES ('note-ask', ?, NULL, ?, 'user', 'private', 'active', 0, 'Lamp oil', 'PRIVATE-NOTE the oil for the lamps on the sea wall comes from my uncle', 0, '2026-10-19', '2026-10-19')`,
).run(workshop.id, admin.id);
db.prepare(
  `INSERT INTO world_facts (id, campaign_id, category, subject, fact, known_by, witnessed_by, pinned, status, source, source_seq, created_at, updated_at)
   VALUES ('fact-ask', ?, 'lore', 'lamp oil', 'TRACKED-FACT the oil for the lamps on the sea wall is whale oil', '"all"', '[]', 0, 'active', 'manual', NULL, '2026-10-19', '2026-10-19')`,
).run(workshop.id);

const view = () => worldView(workshop.id);
const named = () => view().entities.map((entry) => ({ ref: entry.ref, name: entry.name, aliases: entry.aliases }));

await test("A fact at the end of a long article is found: the last of its passages is read, cited and shown.", async () => {
  assert.ok(article.indexOf(BELL) > 15_000, "the fact is not near the end of a long article");
  const question = "What was the harbour bell cast from?";
  const result = await askTheWorld(campaign(), question);
  assert.ok(result.answer, result.error);
  const sent = requests.at(-1).messages.at(-1).content;
  assert.ok(sent.includes("melted anchors"), "the passage with the fact was not read");
  assert.equal(result.sources.length, 1, "a source the answer did not cite, or the made-up [99], was shown");
  const [source] = result.sources;
  assert.equal(source.ref, entity("Gullhaven").ref);
  assert.equal(source.part, "article");
  assert.equal(source.at, source.of, "the cited passage is not the article's last");
  assert.ok(source.of > 30, "the long article was not cut into passages");
  assert.ok(source.text.includes("melted anchors of the first Saltcoat fleet"), "the shown passage does not support the answer");
  assert.equal(source.canon, "canon");
  assert.ok(result.refs.includes(entity("Gullhaven").ref));
  // Read but not cited: shown as read, never as a source.
  assert.ok(result.read.length > result.sources.length);
  assert.ok(result.read.every((passage) => passage.text.length <= 400));
});

await test("A topic question that names no entry finds the passage about its topic, and only that passage is the source.", async () => {
  const question = "Where does the oil for the lamps on the sea wall come from?";
  assert.equal(mentionSegments(question, named()).filter((segment) => segment.ref).length, 0, "the question names an entry");
  const result = await askTheWorld(campaign(), question);
  assert.ok(result.answer, result.error);
  assert.match(result.answer, /bladder kelp each autumn \[\d+\]/);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].ref, entity("The Kelpwright Compact").ref);
  assert.equal(result.sources[0].name, "The Kelpwright Compact");
  assert.ok(result.sources[0].text.includes("render from bladder kelp"), "the shown passage does not support the answer");
  // The best match is the first passage the search ranked, ahead of twenty
  // entries about the wall's lamps.
  const ranked = askPassages(view().doc, view().entities, question, "english");
  assert.ok(ranked.passages.find((passage) => passage.text.includes("bladder kelp")).matched);
});

await test("Matches that do not fit are counted and named, and the model is told so.", async () => {
  const question = "Where does the oil for the lamps on the sea wall come from?";
  const result = await askTheWorld(campaign(), question);
  assert.ok(result.read.length <= ASK_PASSAGES);
  assert.ok(result.omitted.count > 0, "everything fitted: the check proves nothing");
  assert.ok(result.omitted.names.length > 0 && result.omitted.names.length <= 6);
  assert.ok(result.omitted.names.every((name) => view().entities.some((entry) => entry.name === name)));
  const sent = requests.at(-1).messages.at(-1).content;
  assert.match(sent, /\(\d+ more matching passages were left out for space, from [^)]+\.\)/);
  // A tighter budget leaves more out, and still reads the best match.
  const tight = askPassages(view().doc, view().entities, question, "english", 1_500, 30);
  assert.ok(tight.omitted.count > result.omitted.count);
  assert.ok(tight.passages.some((passage) => passage.text.includes("bladder kelp")), "the best match was left out first");
});

await test("Ask reads only the World: a player's private note and a tracked fact on the same topic are not sent.", async () => {
  await askTheWorld(campaign(), "Where does the oil for the lamps on the sea wall come from?");
  const sent = JSON.stringify(requests.at(-1).messages);
  assert.ok(!sent.includes("PRIVATE-NOTE"), "a player's private note was sent to the model");
  assert.ok(!sent.includes("TRACKED-FACT"), "a tracked fact was sent with the World");
});

await test("Each passage keeps its canon state: tagged in the prompt, a retired match read after the rest, DM-only lines marked.", () => {
  const { doc, entities } = view();
  const lantern = entities.find((entry) => entry.name === "The Grey Lantern");
  updateWorldEntity(workshop.id, entity("Wall Lore 3").ref, { canon: "retired" });
  updateWorldEntity(workshop.id, entity("Wall Lore 4").ref, { canon: "draft" });
  const after = view();
  const retrieval = askPassages(after.doc, after.entities, "Which lamps on the sea wall are lit early, and is there a lantern?", "english", 100_000, 500);
  const of = (name) => retrieval.passages.filter((passage) => passage.name === name);
  assert.ok(of("Wall Lore 3").length, "Ask stopped reading a retired entry");
  assert.ok(of("Wall Lore 3").every((passage) => passage.canon === "retired"));
  assert.ok(of("Wall Lore 4").every((passage) => passage.canon === "draft" && passageLabel(passage).includes("[draft]")));
  assert.equal(lantern.entry.canon, "alternate");
  assert.ok(of("The Grey Lantern").every((passage) => passage.canon === "alternate"));
  // A retired match is read after every other match: with room for all it
  // is read, with room for some it is the one left out.
  const roomy = askPassages(after.doc, after.entities, "lamps sea wall", "english", 100_000, 500);
  assert.ok(roomy.passages.some((passage) => passage.canon === "retired" && passage.matched));
  const tight = askPassages(after.doc, after.entities, "lamps sea wall", "english", 2_000, 500);
  assert.ok(tight.omitted.count > 0);
  assert.ok(tight.passages.every((passage) => passage.canon !== "retired"), "a retired match took room before a settled one");
  assert.ok(tight.omitted.names.includes("Wall Lore 3") || tight.omitted.others > 0);
  const messages = askMessages(retrieval, "q", "The Saltmarch");
  assert.match(messages[1].content, /^WorldForge marks what is not canon: \[draft\][^\n]*\[alternate\][^\n]*\[retired\] no longer true in this world\./);
  assert.match(messages[0].content, /tagged \[draft\], \[alternate\] or \[retired\] is not this world's canon/);
  assert.match(messages[0].content, /cite the passages it rests on by their numbers/);
  // The DM's own lines are marked as theirs.
  const leak = askPassages(doc, entities, "Who sold the sluice codes?", "english");
  const hidden = leak.passages.find((passage) => passage.part === "hidden" && passage.name === "Ivo Brannock");
  assert.ok(hidden && hidden.dmOnly && passageLabel(hidden).endsWith("hidden truth, GM only"));
  const secret = leak.passages.find((passage) => passage.part === "secret");
  assert.ok(secret && secret.dmOnly && secret.ref === entity("Ivo Brannock").ref);
  updateWorldEntity(workshop.id, entity("Wall Lore 3").ref, { canon: "canon" });
  updateWorldEntity(workshop.id, entity("Wall Lore 4").ref, { canon: "canon" });
});

await test("A question nothing matches still reads the world's cards, none counted as a match; citations are read strictly.", async () => {
  const { doc, entities } = view();
  const none = askPassages(doc, entities, "What is the moon made of?", "english");
  assert.ok(none.passages.length > 0);
  assert.ok(none.passages.every((passage) => !passage.matched && passage.part === "facts"));
  assert.equal(none.omitted.count, 0);
  const result = await askTheWorld(campaign(), "What is the moon made of?");
  assert.deepEqual(result.sources, []);
  const passages = none.passages;
  assert.deepEqual(citedPassages("See [2, 1] and [1][2] and [0] and [x].", passages).map((passage) => passage.n), [2, 1]);
});

// An entry's card lists its links as its page does (web.ts entryLinks):
// "member of", "lives in" and "mentor of" start from the person, so the
// faction, the town and the apprentice used to have a card that named nobody.
await test("A faction's card names its members, a town's who lives there: links added from the other end are on the card.", async () => {
  const { doc, entities } = view();
  const card = (retrieval, name) => retrieval.passages.find((passage) => passage.part === "facts" && passage.name === name);
  const all = askPassages(doc, entities, "Who belongs to the Saltcoats, and who lives in Gullhaven?", "english", 100_000, 500);
  const saltcoats = card(all, "The Saltcoats");
  assert.ok(doc.links.every((link) => link.from !== entity("The Saltcoats").ref), "the faction has a link of its own: the check proves nothing");
  assert.match(saltcoats.text, /From other entries: Ivo Brannock member of The Saltcoats\./, saltcoats.text);
  assert.match(card(all, "Gullhaven").text, /From other entries: Ivo Brannock lives in Gullhaven\./);
  // The entry's own links read as before, and one whose words have a
  // mirror is turned round and listed with them: Mira is "rival of" Ivo.
  const ivo = card(all, "Ivo Brannock").text;
  assert.match(ivo, /Ties: [^.]*lives in Gullhaven; mentor of Mira Fenn; member of The Saltcoats; fears Mira Fenn \(hidden\)[^.]*rival of Mira Fenn\./, ivo);
  const mira = card(all, "Mira Fenn").text;
  assert.match(mira, /Ties: rival of Ivo Brannock\./, mira);
  assert.match(mira, /From other entries: Ivo Brannock mentor of Mira Fenn\./, mira);
  // A one-way link is how its own end sees it, and stays off the other's card.
  assert.ok(!mira.includes("fears"), "a one-way link reached the card of the entry it points at");
  // The whole way: the model reads the card, and the card is the source.
  const result = await askTheWorld(campaign(), "Who belongs to the Saltcoats?");
  assert.ok(result.answer, result.error);
  assert.match(result.answer, /Ivo Brannock is a member \[\d+\]/, result.answer);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].ref, entity("The Saltcoats").ref);
  assert.equal(result.sources[0].part, "facts");
});

await test("A card says a link's rank and whether it is true, turns a mirrored link round once, and counts the links it has no room for.", () => {
  const { doc, entities } = view();
  const ref = (name) => entities.find((entry) => entry.name === name).ref;
  const link = (id, from, to, label, more = {}) => ({ id, from: ref(from), to: ref(to), label, veracity: "known", oneway: false, rank: "", ...more });
  const card = (links, name) =>
    askPassages({ ...doc, links }, entities, "q", "english", 100_000, 500).passages.find((passage) => passage.part === "facts" && passage.name === name).text;
  const ranked = [
    ...doc.links,
    link("t1", "Mira Fenn", "The Saltcoats", "member of", { rank: "Warden-Captain", veracity: "hidden" }),
    link("t2", "The Grey Lantern", "The Saltcoats", "member of", { veracity: "believed" }),
    link("t3", "Mira Fenn", "Gullhaven", "parent of"),
    // Written from both ends: once, as the entry's own.
    link("t4", "Gullhaven", "Mira Fenn", "child of"),
  ];
  const saltcoats = card(ranked, "The Saltcoats");
  assert.match(saltcoats, /From other entries: Ivo Brannock, Mira Fenn \(Warden-Captain\) \(hidden\), The Grey Lantern \[alternate\] \(believed, untrue\) member of The Saltcoats\./, saltcoats);
  assert.match(card(ranked, "Mira Fenn"), /member of The Saltcoats \(Warden-Captain\) \(hidden\)/);
  const gullhaven = card(ranked, "Gullhaven");
  assert.equal(gullhaven.split("child of Mira Fenn").length, 2, gullhaven);
  assert.ok(!gullhaven.includes("parent of Gullhaven"), "a link written from both ends was listed twice");
  // More links than a card names: the entry's own first, the rest counted.
  const crowd = entities.filter((entry) => entry.name.startsWith("Wall Lore"));
  assert.ok(crowd.length + 1 > ASK_CARD_TIES, "too few entries to pass the cap");
  const many = [...doc.links, ...crowd.map((entry, at) => ({ ...link(`m${at}`, "Mira Fenn", "The Saltcoats", "member of"), from: entry.ref }))];
  const full = card(many, "The Saltcoats");
  assert.equal(full.split(", ").length, ASK_CARD_TIES, full);
  assert.match(full, new RegExp(`\\(${crowd.length + 1 - ASK_CARD_TIES} more links? (is|are) not listed\\.\\)`), full);
});

// A question about many entries (src/lib/worldforge/ask-reach.ts). A search
// by words reads the thirty passages that score best, so "every faction" in
// a world of forty read thirty of them, and the entry that stands between
// two named ones was read only by luck.
const guilds = (count, more = () => ({})) => {
  const { entities } = view();
  const saltcoats = entities.find((entry) => entry.name === "The Saltcoats");
  return Array.from({ length: count }, (_, at) => ({
    ...saltcoats,
    ref: `faction:guild-${at + 1}`,
    name: `Guild ${at + 1}`,
    aliases: [],
    tagline: `The ${at + 1}th guild of the harbour keeps its own ledger.`,
    text: "",
    entry: { ...saltcoats.entry, aliases: [], article: "", hiddenTruth: "", ...more(at) },
  }));
};

await test("A question that names a type reads every entry of the type: all are named in one passage, and their cards are read beside what the search found.", async () => {
  const { doc, entities } = view();
  const world = [...entities, ...guilds(40)];
  const question = "List every faction and what it keeps.";
  const retrieval = askPassages(doc, world, question, "english");
  const roster = retrieval.passages.find((passage) => passage.part === "roster");
  assert.ok(roster, "no passage names every faction");
  assert.equal(roster.n, 1, "the roster does not stand first");
  assert.equal(roster.name, "Faction");
  assert.equal(roster.ref, "");
  assert.match(roster.text, /^41 entries of this type: /);
  for (const entity of world.filter((entry) => entry.shelf === "faction")) assert.ok(roster.text.includes(entity.name), `${entity.name} is not in the roster`);
  assert.equal(passageLabel(roster), "Faction, every entry of this type");
  // More cards than one search reads, in the span's own room.
  const cards = retrieval.passages.filter((passage) => passage.part === "facts" && passage.typeName === "Faction");
  assert.ok(cards.length > ASK_PASSAGES, `only ${cards.length} faction cards were read`);
  assert.ok(retrieval.passages.length <= ASK_PASSAGES * 2);
  // The model is told what such a passage is.
  assert.match(askMessages(retrieval, question, "The Saltmarch")[0].content, /A passage that lists every entry of a type names them all/);
  // The word in an entry's own name asks for no roster, and neither does a
  // question that names no type.
  const named = [...world, { ...guilds(1)[0], ref: "faction:ash", name: "The Faction of Ash" }];
  assert.deepEqual(askReach(doc, named, "Who leads The Faction of Ash?", "english").kinds, []);
  assert.deepEqual(askReach(doc, named, "Who leads The Faction of Ash, and which other factions fear it?", "english").kinds.map((kind) => kind.type.name), ["Faction"]);
  const plain = askPassages(doc, world, "Where does the oil for the lamps on the sea wall come from?", "english");
  assert.ok(plain.passages.every((passage) => passage.part !== "roster"));
  assert.ok(plain.passages.length <= ASK_PASSAGES, "a question that spans nothing read more than the search's own room");
  // The whole way: the roster is a source like any other passage.
  const result = await askTheWorld(campaign(), "How many factions are there?");
  assert.ok(result.answer, result.error);
  assert.equal(result.sources.length, 1);
  assert.equal(result.sources[0].part, "roster");
  assert.equal(result.sources[0].text, "1 entry of this type: The Saltcoats.");
});

await test("The span has room of its own: a type's cards take none from the search, the roster counts past its cap, and a retired entry is named but not read for where it stands.", () => {
  const { doc, entities } = view();
  // The search still reads its best match with forty factions beside it.
  const crowd = [...entities, ...guilds(40)];
  const both = askPassages(doc, crowd, "Which factions burn the oil for the lamps on the sea wall, and where does the oil come from?", "english");
  assert.ok(both.passages.some((passage) => passage.text.includes("bladder kelp")), "the type's cards pushed out the search's best match");
  const articles = (retrieval) => retrieval.passages.filter((passage) => passage.part === "article").length;
  const alone = askPassages(doc, entities, "Which burn the oil for the lamps on the sea wall, and where does the oil come from?", "english");
  assert.ok(articles(both) >= articles(alone) - 1, `the search read ${articles(both)} article passages beside a type, ${articles(alone)} without`);
  // Past the cap the roster counts what it does not name.
  const many = [...entities, ...guilds(ASK_ROSTER_NAMES + 9)];
  const roster = askPassages(doc, many, "How many factions are there?", "english").passages.find((passage) => passage.part === "roster");
  assert.match(roster.text, new RegExp(`^${ASK_ROSTER_NAMES + 10} entries of this type: `));
  assert.match(roster.text, /, and 10 more not named here\.$/);
  // Cards that did not fit are counted as left out, never dropped unsaid.
  const tight = askPassages(doc, crowd, "List every faction.", "english", 1_500, 30);
  assert.ok(tight.omitted.count > 0);
  assert.ok(tight.passages.some((passage) => passage.part === "roster"), "the roster is not read first in a tight budget");
  // Retired: named, tagged, settled ones first, and its card left to the search.
  const mixed = [...entities, ...guilds(3, (at) => (at === 0 ? { canon: "retired" } : {}))];
  const reach = askReach(doc, mixed, "List the factions.", "english");
  assert.equal(reach.kinds[0].refs.at(-1), "faction:guild-1", "a retired entry is not last in its type");
  const read = askPassages(doc, mixed, "Zzz factions?", "english", 100_000, 2);
  assert.match(read.passages.find((passage) => passage.part === "roster").text, /Guild 1 \[retired\]\.$/);
});

await test("Two named entries bring the entries that join them, and a named entry brings the ones linked to it, read as its page reads its links.", () => {
  const { doc, entities } = view();
  const ref = (name) => entities.find((entry) => entry.name === name).ref;
  const link = (id, from, to, label, more = {}) => ({ id, from: ref(from), to: ref(to), label, veracity: "known", oneway: false, rank: "", ...more });
  // Mira - Wall Lore 7 - Wall Lore 12 - The Brine Horn, and a longer way round.
  const chain = [
    link("c1", "Mira Fenn", "Wall Lore 7", "friend of"),
    link("c2", "Wall Lore 12", "Wall Lore 7", "allied with"),
    link("c3", "Wall Lore 12", "The Brine Horn", "owns"),
    link("c4", "Mira Fenn", "Wall Lore 1", "friend of"),
    link("c5", "Wall Lore 1", "Wall Lore 2", "friend of"),
    link("c6", "Wall Lore 2", "Wall Lore 3", "friend of"),
    link("c7", "Wall Lore 3", "The Brine Horn", "owns"),
  ];
  const world = { ...doc, links: chain };
  const question = "How is Mira Fenn tied to The Brine Horn?";
  const reach = askReach(world, entities, question, "english");
  assert.deepEqual(reach.named, [ref("Mira Fenn"), ref("The Brine Horn")]);
  assert.deepEqual(reach.between, [ref("Wall Lore 7"), ref("Wall Lore 12")], "not the shortest chain, or not in the order it runs");
  // The same world and question, the same answer.
  assert.deepEqual(askReach(world, entities, question, "english"), reach);
  // The cards between are read even where the search has no room for them.
  const narrow = askPassages(world, entities, question, "english", 100_000, 3);
  const cards = narrow.passages.filter((passage) => passage.part === "facts").map((passage) => passage.name);
  for (const name of ["Mira Fenn", "The Brine Horn", "Wall Lore 7", "Wall Lore 12"]) assert.ok(cards.includes(name), `${name}'s card was not read`);
  // A chain longer than the reach is not followed, and a retired entry joins nothing.
  const far = Array.from({ length: REACH_HOPS + 1 }, (_, at) => link(`f${at}`, at === 0 ? "Mira Fenn" : `Wall Lore ${at}`, at === REACH_HOPS ? "The Brine Horn" : `Wall Lore ${at + 1}`, "friend of"));
  assert.deepEqual(askReach({ ...doc, links: far }, entities, question, "english").between, []);
  assert.equal(askReach({ ...doc, links: far.slice(1) }, entities, "How is Wall Lore 1 tied to The Brine Horn?", "english").between.length, REACH_HOPS - 1);
  const retired = entities.map((entry) => (entry.name === "Wall Lore 7" ? { ...entry, entry: { ...entry.entry, canon: "retired" } } : entry));
  assert.deepEqual(askReach(world, retired, question, "english").between, [ref("Wall Lore 1"), ref("Wall Lore 2"), ref("Wall Lore 3")]);
  // Neighbours: the entry's own links, the ones written from the other end,
  // and not a one-way link that points at it.
  const around = [
    link("n1", "Ivo Brannock", "Gullhaven", "lives in"),
    link("n2", "Gullhaven", "The Drowned Fen", "allied with"),
    link("n3", "Mira Fenn", "Gullhaven", "fears", { oneway: true }),
  ];
  const near = askReach({ ...doc, links: around }, entities, "What is going on around Gullhaven?", "english");
  assert.deepEqual(near.near, [ref("The Drowned Fen"), ref("Ivo Brannock")]);
  assert.deepEqual(near.between, []);
  const read = askPassages({ ...doc, links: around }, entities, "What is going on around Gullhaven?", "english", 100_000, 2);
  const names = read.passages.filter((passage) => passage.part === "facts").map((passage) => passage.name);
  assert.ok(names.includes("The Drowned Fen") && names.includes("Ivo Brannock"), `the neighbours' cards were not read: ${names.join(", ")}`);
});

server.close();
finish();
