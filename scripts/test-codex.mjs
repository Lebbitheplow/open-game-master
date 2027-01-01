// The Codex (notes wave C1): who and where the party has met, counted from
// the record by code, filtered by what each seat may know, and the GM's
// rename everywhere with its preview and its undo.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";

const world = await openWorld();
const logic = await import("../src/lib/codex/codex-logic.ts");
const renameLogic = await import("../src/lib/codex/rename-logic.ts");

let passed = 0;
async function check(name, fn) {
  try {
    await fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

// ---- the rename's words ----

await check("a name changes as whole words, in the case the text had it", () => {
  const { replaceName } = renameLogic;
  assert.deepEqual(replaceName("Marla waved. MARLA! marla? Marlane and Almarla stayed.", "Marla", "Mirela"), {
    text: "Mirela waved. MIRELA! mirela? Marlane and Almarla stayed.",
    count: 3,
  });
  assert.equal(replaceName("Marla's knife", "Marla", "Mirela").text, "Mirela's knife");
  // Any apostrophe finds any apostrophe.
  assert.equal(replaceName("at Thundertree’s gate", "Thundertree's", "Oakhollow").text, "at Oakhollow gate");
  // A name of two words.
  assert.equal(replaceName("the Sunken Archive", "Sunken Archive", "Drowned Library").text, "the Drowned Library");
  // Accented names are whole words too.
  assert.equal(replaceName("Émile et émile", "Émile", "Luc").text, "Luc et luc");
});

await check("where the new name already stands, it is not doubled", () => {
  const { replaceName } = renameLogic;
  assert.equal(replaceName("Marla met Marla Venn.", "Marla", "Marla Venn").text, "Marla Venn met Marla Venn.");
  assert.equal(replaceName("Venn and Marla Venn", "Venn", "Marla Venn").text, "Marla Venn and Marla Venn");
  // A change of case alone still changes.
  assert.equal(replaceName("marla smiled", "marla", "Marla").text, "Marla smiled");
});

await check("JSON keeps its keys and changes its strings", () => {
  const { replaceInJson } = renameLogic;
  const out = replaceInJson(JSON.stringify([{ text: "Find Marla", Marla: "Marla" }]), "Marla", "Mirela");
  assert.equal(out.count, 2);
  assert.deepEqual(JSON.parse(out.text), [{ text: "Find Mirela", Marla: "Mirela" }]);
  assert.deepEqual(replaceInJson("not json", "Marla", "x"), { text: "not json", count: 0 });
});

await check("the preview groups, counts, samples, and never quotes a quiet record", () => {
  const plan = renameLogic.planRename(
    [
      { group: "story", table: "campaign_messages", id: "m1", column: "content", value: "Marla nods. Marla smiles.", label: "" },
      { group: "story", table: "scene_chunks", id: "c1", column: "text", value: "Marla nods.", label: "", quiet: true },
      { group: "lore", table: "lore_entries", id: "l1", column: "body", value: "Nobody here.", label: "Inn" },
      { group: "facts", table: "world_facts", id: "f1", column: "fact", value: "Marla owes the guild.", label: "Marla" },
    ],
    "Marla",
    "Mirela",
  );
  assert.deepEqual(plan.groups.map((group) => [group.group, group.count, group.records, group.quiet]), [
    ["facts", 1, 1, 0],
    ["story", 3, 2, 1],
  ]);
  assert.equal(plan.total, 4);
  const story = plan.groups.find((group) => group.group === "story");
  assert.equal(story.samples.length, 1);
  assert.match(story.samples[0].before, /Marla nods/);
  assert.match(story.samples[0].after, /Mirela nods/);
});

await check("a record gives one sample line, from its prose rather than a pointer", () => {
  const plan = renameLogic.planRename(
    [
      { group: "facts", table: "world_facts", id: "f1", column: "subject", value: "marla", label: "marla", pointer: true },
      { group: "facts", table: "world_facts", id: "f1", column: "fact", value: "Marla owes the guild.", label: "marla" },
    ],
    "Marla",
    "Mirela",
  );
  assert.equal(plan.groups[0].count, 2);
  assert.deepEqual(plan.groups[0].samples.map((sample) => sample.after), ["Mirela owes the guild."]);
});

await check("a recap's paragraphs are quoted from inside their JSON; other JSON is counted, never quoted", () => {
  const recap = JSON.stringify({ leftOff: "The road was quiet.", inShort: ["You met Marla at the ford."], story: [] });
  const plan = renameLogic.planRename(
    [
      { group: "recaps", table: "session_recaps", id: "r1", column: "party_json", value: recap, label: "Session 1", json: true, readable: true },
      { group: "quests", table: "quests", id: "q1", column: "objectives_json", value: JSON.stringify(["Find Marla"]), label: "Find her", json: true },
    ],
    "Marla",
    "Mirela",
  );
  const recaps = plan.groups.find((group) => group.group === "recaps");
  assert.equal(recaps.count, 1);
  assert.deepEqual(recaps.samples, [{ label: "Session 1", before: "You met Marla at the ford.", after: "You met Mirela at the ford." }]);
  assert.equal(plan.groups.find((group) => group.group === "quests").samples.length, 0);
  assert.deepEqual(renameLogic.firstChangedString(recap, "Marla", "Mirela"), { before: "You met Marla at the ford.", after: "You met Mirela at the ford." });
  assert.equal(renameLogic.firstChangedString(recap, "Oswin", "Osric"), null);
});

await check("an undo writes back only what still reads as the rename left it", () => {
  const changes = [
    { group: "story", table: "t", id: "a", column: "c", before: "Marla", after: "Mirela", count: 1 },
    { group: "story", table: "t", id: "b", column: "c", before: "Marla", after: "Mirela", count: 1 },
  ];
  const { restore, kept } = renameLogic.planUndo(changes, (change) => (change.id === "a" ? "Mirela" : "Mirela, edited since"));
  assert.deepEqual(restore.map((change) => change.id), ["a"]);
  assert.equal(kept, 1);
});

await check("a new name is refused when empty, unchanged or taken", () => {
  const { renameRefusal } = renameLogic;
  assert.match(renameRefusal("Marla", "  ", []), /Write the new name/);
  assert.match(renameRefusal("Marla", "Marla", []), /already the name/);
  assert.match(renameRefusal("Marla", "Oswin", ["oswin"]), /already somebody or somewhere else/);
  assert.equal(renameRefusal("Marla", "marla", []), "");
  assert.equal(renameRefusal("Marla", "Mirela", ["Oswin"]), "");
});

// ---- counting from the record ----

await check("sessions are spans of the record, the last open", () => {
  const spans = logic.sessionSpans([
    { type: "session_ended", seq: 10 },
    { type: "session_started", seq: 12 },
    { type: "session_ended", seq: 20 },
    { type: "session_started", seq: 21 },
  ]);
  assert.deepEqual(spans, [
    { number: 1, fromSeq: 1, toSeq: 10 },
    { number: 2, fromSeq: 12, toSeq: 20 },
    { number: 3, fromSeq: 21, toSeq: null },
  ]);
  assert.equal(logic.spanAt(spans, 11), null);
  assert.equal(logic.spanAt(spans, 15).number, 2);
  assert.equal(logic.spanAt(spans, 999).number, 3);
  // A table that never ended a session counts in chapters instead.
  assert.deepEqual(logic.sessionSpans([]), []);
});

await check("only the story's words count, speakers included, and the party's place rides along", () => {
  const scan = logic.scanRecord(
    [
      { seq: 1, authorType: "dm", content: "You reach the inn.", speakers: [], locationId: "inn" },
      { seq: 2, authorType: "player", content: "I ask for Marla.", speakers: [], locationId: null },
      { seq: 3, authorType: "dm", content: "A voice answers.", speakers: ["Marla Venn"], locationId: null },
      { seq: 4, authorType: "dm", content: "Always quiet. Marla Vennish is not here.", speakers: [], locationId: null },
      { seq: 5, authorType: "system", content: "Marla Venn joins you on the road.", speakers: [], locationId: "road" },
    ],
    [{ id: "marla", keys: ["Marla Venn"] }, { id: "al", keys: ["Al"] }],
  );
  assert.deepEqual(scan.hits.get("marla"), [
    { seq: 3, placeId: "inn" },
    { seq: 5, placeId: "road" },
  ]);
  assert.equal(scan.hits.has("al"), false);
  assert.deepEqual(scan.visits, [
    { seq: 1, placeId: "inn" },
    { seq: 5, placeId: "road" },
  ]);
  assert.equal(scan.endPlace, "road");
});

await check("a place appears in every session the party spent there", () => {
  const spans = [
    { number: 1, fromSeq: 1, toSeq: 10 },
    { number: 2, fromSeq: 11, toSeq: 20 },
    { number: 3, fromSeq: 21, toSeq: null },
  ];
  const stays = logic.staysByPlace([
    { seq: 5, placeId: "inn" },
    { seq: 25, placeId: "road" },
  ]);
  const seen = logic.appearances([], spans, stays.get("inn"));
  assert.deepEqual(seen.numbers, [1, 2, 3]);
  assert.equal(seen.first.number, 1);
  assert.equal(logic.appearances([], spans, []), null);
});

await check("a place is reached through any of its parts", () => {
  const reached = logic.reachedPlaces([
    { id: "vault", name: "The Vault", visited: false, isCurrent: false, parentName: null },
    { id: "gate", name: "Vault Gate", visited: true, isCurrent: false, parentName: "The Vault" },
    { id: "far", name: "Far Isle", visited: false, isCurrent: false, parentName: null },
  ]);
  assert.deepEqual([...reached].sort(), ["gate", "vault"]);
});

await check("a player searches names only; the story's seats search aliases too", () => {
  const entries = [
    { kind: "person", name: "Marla", subtitle: "", aliases: ["the Black Spider"] },
    { kind: "place", name: "Fàbbro's Forge", subtitle: "" },
  ];
  assert.deepEqual(logic.filterEntries(entries, "all", "spider").map((entry) => entry.name), ["Marla"]);
  assert.deepEqual(logic.filterEntries(entries, "all", "fabbros").map((entry) => entry.name), ["Fàbbro's Forge"]);
  assert.deepEqual(logic.filterEntries(entries, "place", "").map((entry) => entry.name), ["Fàbbro's Forge"]);
});

await check("pinned first, then the most recently seen, hidden and unmet last", () => {
  const seen = (seq) => ({ count: 1, numbers: [1], first: { number: 1, placeId: null, seq }, last: { number: 1, placeId: null, seq } });
  const ordered = logic.orderEntries([
    { name: "Old", pinned: false, seen: seen(1) },
    { name: "Hidden", pinned: false, hidden: true, seen: seen(99) },
    { name: "New", pinned: false, seen: seen(50) },
    { name: "Pinned", pinned: true, seen: seen(2) },
    { name: "Unmet", pinned: false, unknown: true, seen: null },
  ]);
  assert.deepEqual(ordered.map((entry) => entry.name), ["Pinned", "New", "Old", "Unmet", "Hidden"]);
});

// ---- a real table ----

const { getDatabase } = await import("../src/lib/db/core.ts");
const npcs = await import("../src/lib/db/npcs.ts");
const locations = await import("../src/lib/db/locations.ts");
const facts = await import("../src/lib/db/facts.ts");
const events = await import("../src/lib/events.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");
const messages = await import("../src/lib/db/messages.ts");
const codex = await import("../src/lib/codex/codex.ts");
const rename = await import("../src/lib/codex/rename.ts");
const marks = await import("../src/lib/db/codex.ts");

const campaignId = world.campaignId;
const hero = world.addHero({ class: "fighter" });
const player = { userId: hero.userId, steersStory: false, storyteller: false };
const gm = { userId: world.owner.id, steersStory: true, storyteller: true };
const say = (authorType, content, extra = {}) =>
  messages.insertCampaignMessage({ campaignId, seq: campaigns.allocateSeq(campaignId), authorType, content, ...extra });

const inn = locations.upsertCurrentLocation({ campaignId, name: "The Gilded Goose" });
locations.insertKnownLocation({ campaignId, name: "The Sunken Archive" });
const marla = npcs.upsertNpc({ campaignId, name: "Marla Venn", trait: "a fence for the cult" });
const secret = npcs.upsertNpc({ campaignId, name: "Oswin Grey" });
getDatabase().prepare(`UPDATE npcs SET heard_at = ? WHERE id = ?`).run(new Date().toISOString(), marla.id);

say("dm", "You push into the inn.", { locationId: inn.id });
say("dm", "Marla Venn waves you over. Behind her, a stranger watches.");
say("player", "Is the Sunken Archive near?");
events.publishPersisted(campaignId, "session_ended", { at: Date.now(), userId: world.owner.id, name: "GM", number: 1 });
events.publishPersisted(campaignId, "session_started", { at: Date.now(), userId: world.owner.id, name: "GM", number: 2 });
say("dm", "Marla Venn's letter names the Sunken Archive.");
facts.insertFact({ campaignId, category: "npc", subject: "Marla Venn", fact: "Marla Venn owes the thieves' guild.", source: "manual" });
facts.insertFact({ campaignId, category: "npc", subject: "Marla Venn", fact: "Marla Venn reports to Oswin Grey.", knownBy: "dm", source: "manual" });
getDatabase()
  .prepare(`INSERT INTO lore_entries (id, campaign_id, category, title, body, tags_json, pinned, visibility, created_at, updated_at) VALUES (?, ?, 'other', ?, ?, '[]', 0, 'party', ?, ?)`)
  .run("lore-1", campaignId, "The Goose", "An inn.\n:::secret\nMarla Venn hides cult coin here.\n:::\n", new Date().toISOString(), new Date().toISOString());

await check("a player's codex holds who the table knows and where the party stood", () => {
  const list = codex.readCodex(world.campaign(), player);
  assert.equal(list.unit, "session");
  const names = list.entries.map((entry) => entry.name);
  assert.ok(names.includes("Marla Venn"));
  assert.ok(names.includes("The Gilded Goose"));
  assert.ok(!names.includes("Oswin Grey"), "someone the table never heard of stays the story's");
  assert.ok(!names.includes("The Sunken Archive"), "a place not reached stays off the list");
  const entry = list.entries.find((candidate) => candidate.name === "Marla Venn");
  assert.deepEqual(entry.seen.numbers, [1, 2]);
  assert.equal(entry.seen.last.number, 2);
  assert.equal(entry.lastPlace, "The Gilded Goose");
  assert.equal(entry.subtitle, "", "what they do is not a player's to read");
  assert.equal(entry.unknown, undefined);
  assert.equal(entry.aliases, undefined);
});

await check("the GM's codex holds everyone, each marked", () => {
  const list = codex.readCodex(world.campaign(), gm);
  const oswin = list.entries.find((entry) => entry.name === "Oswin Grey");
  const archive = list.entries.find((entry) => entry.name === "The Sunken Archive");
  assert.equal(oswin.unknown, true);
  assert.equal(archive.unknown, true);
});

await check("a hidden entry leaves the players' codex and stays marked in the GM's", () => {
  marks.setCodexMark(campaignId, "place", inn.id, { hidden: true });
  assert.ok(!codex.readCodex(world.campaign(), player).entries.some((entry) => entry.id === inn.id));
  assert.equal(codex.readCodex(world.campaign(), gm).entries.find((entry) => entry.id === inn.id).hidden, true);
  assert.equal(codex.readCodexEntry(world.campaign(), player, "place", inn.id), null);
  marks.setCodexMark(campaignId, "place", inn.id, { hidden: false, pinned: true });
  assert.equal(codex.readCodex(world.campaign(), player).entries[0].id, inn.id, "a pin leads everyone's list");
});

await check("the GM can put someone or somewhere in the players' codex before the story does", () => {
  const archive = locations.getLocationByName(campaignId, "The Sunken Archive");
  marks.setCodexMark(campaignId, "place", archive.id, { shown: true });
  assert.ok(codex.readCodex(world.campaign(), player).entries.some((entry) => entry.id === archive.id));
  assert.equal(codex.readCodex(world.campaign(), gm).entries.find((entry) => entry.id === archive.id).unknown, false);
  marks.setCodexMark(campaignId, "place", archive.id, { shown: false });
  assert.ok(!codex.readCodex(world.campaign(), player).entries.some((entry) => entry.id === archive.id));
});

await check("an entry shows what the reader may know, and a secret never ties lore to it", () => {
  const forPlayer = codex.readCodexEntry(world.campaign(), player, "person", marla.id);
  assert.deepEqual(forPlayer.facts.map((fact) => fact.text), ["Marla Venn owes the thieves' guild."]);
  assert.equal(forPlayer.lore.length, 0, "the only mention is inside a secret passage");
  assert.deepEqual(forPlayer.places.map((place) => place.name), ["The Gilded Goose"]);
  assert.equal(forPlayer.gm, undefined);
  assert.equal(codex.readCodexEntry(world.campaign(), player, "person", secret.id), null);
  const forGm = codex.readCodexEntry(world.campaign(), gm, "person", marla.id);
  assert.equal(forGm.facts.length, 2);
  assert.equal(forGm.facts.find((fact) => fact.secret).text, "Marla Venn reports to Oswin Grey.");
  assert.equal(forGm.lore[0].title, "The Goose");
  const goose = codex.readCodexEntry(world.campaign(), player, "place", inn.id);
  assert.deepEqual(goose.people.map((person) => person.name), ["Marla Venn"]);
});

// Session 1's recap (notes wave R1), already posted to Discord (R2): the
// party's, one seat's own and the GM's track all name her.
const recapsDb = await import("../src/lib/db/session-recaps.ts");
const discordDb = await import("../src/lib/db/discord.ts");
const recapPost = await import("../src/lib/discord/recap-post.ts");
const { npcPlaceholder } = await import("../src/lib/placeholders.ts");
recapsDb.upsertRecapJob({ campaignId, number: 1, fromSeq: 0, toSeq: 3, startedAt: "", endedAt: "", boot: "" });
recapsDb.saveRecapText(campaignId, 1, {
  party: { leftOff: "Marla Venn waved you over at the inn.", inShort: ["You met Marla Venn."], story: ["At the Gilded Goose, Marla Venn sold you a map."] },
  gm: { secrets: ["Marla Venn reports to the cult in secret."], arcs: [], quests: [] },
  source: "record",
  attendees: [],
});
recapsDb.saveSeat({ campaignId, number: 1, userId: hero.userId, characterId: "c1", characterName: "Brakka", seat: { did: ["You shook Marla Venn's hand."], rest: [] }, read: false });
discordDb.saveRecapPost(campaignId, 1, { state: "posted", messageId: "m1", webhookId: "w1", postedAt: new Date().toISOString(), recapAt: recapsDb.getRecapRow(campaignId, 1).updatedAt });
const faceOf = (id) => codex.readCodex(world.campaign(), gm).entries.find((entry) => entry.id === id).picture;
const marlaFace = faceOf(marla.id);

await check("the preview groups the session recaps, quotes the party's and each seat's lines, and keeps the GM's track quiet for a lead", () => {
  const preview = rename.previewRename(campaignId, "person", marla.id, "Mirela Venn", { userId: world.owner.id, storyteller: true });
  const recaps = preview.groups.find((group) => group.group === "recaps");
  assert.ok(recaps, "the recaps are a group of their own");
  assert.equal(recaps.count, 5, "three in the party's recap, one in the GM's track, one in a seat's");
  assert.equal(recaps.records, 2, "the session's recap and one seat");
  assert.deepEqual(recaps.samples.map((sample) => sample.label), ["Session 1", "Session 1, Brakka"]);
  assert.equal(recaps.samples[0].after, "Mirela Venn waved you over at the inn.");
  assert.equal(recaps.samples[1].after, "You shook Mirela Venn's hand.");
  assert.deepEqual(
    preview.groups.map((group) => group.group).filter((group) => group === "chapters" || group === "recaps" || group === "story"),
    ["recaps", "story"],
    "listed between the chapters and the story text",
  );
  const lead = rename.previewRename(campaignId, "person", marla.id, "Mirela Venn", { userId: world.owner.id, storyteller: false });
  assert.ok(!JSON.stringify(lead).includes("reports to the cult"), "the GM's track is counted, never quoted, for an AI table's lead");
  assert.equal(lead.groups.find((group) => group.group === "recaps").count, 5);
  assert.equal(recapsDb.getRecapRow(campaignId, 1).party.leftOff, "Marla Venn waved you over at the inn.", "a preview writes nothing");
});

await check("the preview counts every record that names them, and writes nothing", () => {
  const preview = rename.previewRename(campaignId, "person", marla.id, "Mirela Venn", { userId: world.owner.id, storyteller: true });
  assert.equal(preview.from, "Marla Venn");
  const by = Object.fromEntries(preview.groups.map((group) => [group.group, group.count]));
  assert.equal(by.story, 2);
  assert.equal(by.facts, 4, "two subjects and two fact texts");
  assert.equal(by.lore, 1);
  assert.ok(by.entries >= 1);
  assert.equal(npcs.getNpcById(marla.id).name, "Marla Venn");
  // An AI table's lead never reads the storyteller's own secret, even as a sample line.
  facts.insertFact({ campaignId, category: "npc", subject: "Marla Venn", fact: "Marla Venn will betray the party at the ford.", knownBy: "storyteller", source: "manual" });
  const lead = rename.previewRename(campaignId, "person", marla.id, "Mirela Venn", { userId: world.owner.id, storyteller: false });
  assert.ok(!JSON.stringify(lead).includes("betray"), "the storyteller's secret is counted, never quoted");
  assert.equal(lead.groups.find((group) => group.group === "facts").count, by.facts + 2);
  assert.match(rename.previewRename(campaignId, "person", marla.id, "Oswin Grey", { userId: world.owner.id, storyteller: true }).error, /already somebody/);
});

let renameId = "";
await check("the rename writes everywhere at once and keeps the old name as an alias", () => {
  const done = rename.applyRename({ campaignId, kind: "person", id: marla.id, to: "Mirela Venn", skip: ["lore"], userId: world.owner.id, storyteller: true });
  renameId = done.rename.id;
  const npc = npcs.getNpcById(marla.id);
  assert.equal(npc.name, "Mirela Venn");
  assert.ok(npc.aliases.includes("Marla Venn"));
  assert.equal(npcs.getNpcByName(campaignId, "Marla Venn").id, marla.id, "the old name still finds her");
  const story = messages.listAllMessages(campaignId).map((message) => message.content).join("\n");
  assert.match(story, /Mirela Venn waves you over/);
  assert.match(story, /Mirela Venn's letter/);
  assert.match(story, /I ask for|Is the Sunken Archive near\?/, "a player's own words stay theirs");
  const lore = getDatabase().prepare(`SELECT body FROM lore_entries WHERE id = 'lore-1'`).get();
  assert.match(lore.body, /Marla Venn hides/, "an unticked group is left as it was");
  assert.deepEqual([...new Set(facts.listActiveFacts(campaignId).filter((fact) => fact.category === "npc").map((fact) => fact.subject.toLowerCase()))], ["mirela venn"]);
  // The codex reads the new name at once.
  assert.ok(codex.readCodex(world.campaign(), player).entries.some((entry) => entry.name === "Mirela Venn"));
});

await check("the rename rewrites every recap in the same pass, and a posted recap offers an update without posting again", () => {
  const row = recapsDb.getRecapRow(campaignId, 1);
  assert.equal(row.party.leftOff, "Mirela Venn waved you over at the inn.");
  assert.deepEqual(row.party.inShort, ["You met Mirela Venn."]);
  assert.deepEqual(row.gm.secrets, ["Mirela Venn reports to the cult in secret."]);
  assert.deepEqual(recapsDb.getSeat(campaignId, 1, hero.userId).seat.did, ["You shook Mirela Venn's hand."]);
  const post = discordDb.getRecapPost(campaignId, 1);
  assert.equal(post.state, "posted", "nothing is queued: the channel is not posted to again");
  const view = recapPost.recapPostView(world.campaign(), 1);
  assert.equal(view.changedSincePost, true, "the GM is offered the update");
});

await check("a person with no portrait keeps the face the table knows when renamed", () => {
  assert.notEqual(npcPlaceholder(null, "Mirela Venn"), marlaFace, "the new name alone would draw another face");
  assert.equal(faceOf(marla.id), marlaFace);
  assert.equal(npcs.getNpcById(marla.id).faceSeed, "Marla Venn");
});

await check("undo puts every text back except one edited since", () => {
  const edited = messages.listAllMessages(campaignId).find((message) => message.content.includes("letter"));
  getDatabase().prepare(`UPDATE campaign_messages SET content = ? WHERE id = ?`).run("Mirela Venn's letter, reworded.", edited.id);
  const undone = rename.undoRename(campaignId, renameId);
  assert.equal(undone.kept, 1);
  assert.equal(npcs.getNpcById(marla.id).name, "Marla Venn");
  const story = messages.listAllMessages(campaignId).map((message) => message.content).join("\n");
  assert.match(story, /Marla Venn waves you over/);
  assert.match(story, /Mirela Venn's letter, reworded\./);
  assert.match(rename.undoRename(campaignId, renameId).error, /already undone/);
});

await check("undo puts the recaps back too, and the face stays", () => {
  assert.equal(recapsDb.getRecapRow(campaignId, 1).party.leftOff, "Marla Venn waved you over at the inn.");
  assert.deepEqual(recapsDb.getRecapRow(campaignId, 1).gm.secrets, ["Marla Venn reports to the cult in secret."]);
  assert.deepEqual(recapsDb.getSeat(campaignId, 1, hero.userId).seat.did, ["You shook Marla Venn's hand."]);
  assert.equal(faceOf(marla.id), marlaFace);
});

await check("a rename from the Cast or the merge review keeps the face too, once pinned", () => {
  const plain = npcs.upsertNpc({ campaignId, name: "Tobin Reed" });
  const face = (npc) => npcPlaceholder(npc.role, npc.faceSeed || npc.name, { race: npc.race, gender: npc.gender });
  const before = face(npcs.getNpcById(plain.id));
  assert.equal(npcs.getNpcById(plain.id).faceSeed, "", "an existing person draws from their name, as before");
  npcs.renameNpc(plain.id, "Tobias Reed", ["Tobin Reed"]);
  assert.equal(face(npcs.getNpcById(plain.id)), before);
  npcs.renameNpc(plain.id, "Toby Reed", ["Tobin Reed", "Tobias Reed"]);
  assert.equal(npcs.getNpcById(plain.id).faceSeed, "Tobin Reed", "the first name it was picked from stays");
  assert.equal(face(npcs.getNpcById(plain.id)), before);
});

await check("a renamed place keeps its old name, so a move there finds it", () => {
  const done = rename.applyRename({ campaignId, kind: "place", id: inn.id, to: "The Golden Goose", skip: [], userId: world.owner.id, storyteller: true });
  assert.equal(done.rename.to, "The Golden Goose");
  assert.equal(locations.getLocationByName(campaignId, "The Gilded Goose").id, inn.id);
  const moved = locations.upsertCurrentLocation({ campaignId, name: "The Gilded Goose" });
  assert.equal(moved.id, inn.id);
  assert.equal(locations.listLocations(campaignId).length, 2);
});

await check("a long record is read in one pass, and again only from where it stopped", () => {
  for (let index = 0; index < 3000; index += 1) {
    say("dm", `Turn ${index}: the road winds on past ${index % 7 === 0 ? "Marla Venn" : "nobody"}.`);
  }
  codex.forgetCodexScan(campaignId);
  const started = performance.now();
  const first = codex.readCodex(world.campaign(), gm);
  const full = performance.now() - started;
  // A passage already read is reworded behind the codex's back: a read that
  // went over the record again would see it. Timed against the first read
  // instead, this failed on a busy Windows runner.
  const read = messages.listRecentMessages(campaignId, 1)[0];
  getDatabase().prepare(`UPDATE campaign_messages SET content = ? WHERE id = ?`).run("Toby Reed waves from the road.", read.id);
  say("dm", "Marla Venn again.");
  const second = codex.readCodex(world.campaign(), gm);
  const lastSeen = (list, name) => list.entries.find((entry) => entry.name === name)?.seen?.last?.seq ?? 0;
  assert.ok(lastSeen(second, "Marla Venn") > lastSeen(first, "Marla Venn"));
  assert.ok(full < 5_000, `a full read took ${Math.round(full)} ms`);
  assert.equal(lastSeen(second, "Toby Reed"), lastSeen(first, "Toby Reed"), "the second read starts where the first stopped");
  codex.forgetCodexScan(campaignId);
  assert.equal(lastSeen(codex.readCodex(world.campaign(), gm), "Toby Reed"), read.seq, "a read from the start sees it");
});

world.close();
console.log(`codex: ${passed} checks passed`);
