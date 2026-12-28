// A WorldForge secret told to some of the party's characters and not the
// rest (src/lib/worldforge/secret-reach.ts). It follows the character, not
// the player: whoever plays a character who was told reads the lore entry it
// was told in, a character that changes hands takes it along, and the other
// characters do not know. The storyteller is told who knows and keeps it out
// of what the whole table reads. Telling the rest opens that same entry to
// the table and makes the secret the party's; nothing is written twice.
import assert from "node:assert/strict";
import { call, seats } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-world-secret-told");

const world = await openWorld({ gameSettings: { dmMode: "human" } });
const seat = await seats(world);
const { getDatabase } = await import("../src/lib/db/core.ts");
const { getWorldDoc, worldView } = await import("../src/lib/db/world-forge.ts");
const { getLoreEntry, listLoreEntries } = await import("../src/lib/db/lore.ts");
const { setSheetBorrower } = await import("../src/lib/db/sheets.ts");
const { worldForPrompt } = await import("../src/lib/dm/world-prompt.ts");
const { renderLoreBlock } = await import("../src/lib/dm/world-lore-logic.ts");
const { emptyDoc, readDoc, remapDoc } = await import("../src/lib/worldforge/model.ts");
const { keepToldFields, secretKnownTo, secretReach, secretToldTo, toldReaders } = await import("../src/lib/worldforge/secret-reach.ts");
const { secretStanding } = await import("../src/lib/worldforge/canon.ts");
const { playerWorld } = await import("../src/lib/worldforge/player-view-logic.ts");
const { worldHealth } = await import("../src/lib/worldforge/health.ts");
const { askPassages } = await import("../src/lib/worldforge/ask.ts");
const { writeWorldForge } = await import("../src/lib/worldforge/format.ts");

const worldRoute = await world.route("campaigns/[campaignId]/world");
const loreRoute = await world.route("campaigns/[campaignId]/lore");
const revealRoute = await world.route("campaigns/[campaignId]/world/secrets/[secretId]/reveal");
const campaignId = world.campaignId;

const NOTES = "The warden sold the harbour codes. The DM's own reminder.";
world.signIn(seat.dm);
const seeded = await call(
  worldRoute,
  "PATCH",
  {
    secrets: [
      { id: "sec_codes", title: "The warden sold the codes", subject: "", notes: NOTES, knownBy: [], partyKnows: false },
      { id: "sec_bell", title: "The bell rings for the drowned", subject: "", notes: "", knownBy: [], partyKnows: false },
      { id: "sec_ferry", title: "The ferryman is a ghost", subject: "", notes: "", knownBy: [], partyKnows: false },
    ],
  },
  { campaignId },
);
assert.equal(seeded.status, 200, JSON.stringify(seeded.json));

const secretOf = (id) => getWorldDoc(campaignId).secrets.find((secret) => secret.id === id);
const reveal = (user, secretId, body) => {
  world.signIn(user);
  return call(revealRoute, "POST", body, { campaignId, secretId });
};
const reads = async (user, entryId) => {
  world.signIn(user);
  const lore = await call(loreRoute, "GET", undefined, { campaignId });
  assert.equal(lore.status, 200);
  return lore.json.entries.some((row) => row.id === entryId);
};
const told = { title: "The warden's ledger", body: "A ledger in the tower shows the warden sold the harbour codes to smugglers." };
const promptBlock = () => worldForPrompt(campaignId, { text: "" }).block;

await test("only a character of this party can be told", async () => {
  const stranger = await reveal(seat.dm, "sec_codes", { ...told, characters: ["no-such-sheet"] });
  assert.equal(stranger.status, 400, JSON.stringify(stranger.json));
  const ally = world.addHero({ name: "Hired Sword", user: seat.dm });
  getDatabase().prepare(`UPDATE character_sheets SET is_companion = 1, companion_kind = 'party' WHERE id = ?`).run(ally.id);
  const companion = await reveal(seat.dm, "sec_codes", { ...told, characters: [ally.id] });
  assert.equal(companion.status, 400, "an ally the GM plays reads nothing");
  assert.equal("revealedAs" in secretOf("sec_codes"), false, "a refused telling changed nothing");
  assert.equal(listLoreEntries(campaignId).some((entry) => entry.title === told.title), false);
  const player = await reveal(seat.player, "sec_codes", { ...told, characters: [seat.sheet.id] });
  assert.equal(player.status, 403, "and only the story authority tells anybody");
});

let entry;
await test("told to one character: the secret records them and the party still does not know", async () => {
  const answer = await reveal(seat.dm, "sec_codes", { ...told, characters: [seat.sheet.id] });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  entry = answer.json.entry;
  const secret = secretOf("sec_codes");
  assert.equal(secret.partyKnows, false);
  assert.deepEqual(secret.toldTo, [seat.sheet.id]);
  assert.equal(secret.revealedAs, `lore:${entry.id}`);
  assert.equal(secretReach(secret), "some");
  assert.equal(entry.visibility, "party");
  assert.deepEqual(entry.toldTo, [seat.sheet.id]);
  assert.deepEqual(entry.audience, [seat.player.id], "its readers are whoever plays the character");
  assert.equal(secret.notes, NOTES, "the notes stay on the secret");
  const view = answer.json.doc.secrets.find((row) => row.id === "sec_codes");
  assert.deepEqual(view.toldTo, [seat.sheet.id], "the editor's view carries who was told");
});

await test("the player of that character reads the entry; the rest of the table does not", async () => {
  assert.equal(await reads(seat.player, entry.id), true);
  assert.equal(await reads(seat.other, entry.id), false);
  assert.equal(await reads(seat.lead, entry.id), false);
  assert.equal(await reads(seat.bare, entry.id), false);
  assert.equal(await reads(seat.dm, entry.id), true, "the GM reads everything");
});

await test("it follows the character: lent, it is read by whoever plays it; another character of the same player knows nothing", async () => {
  setSheetBorrower(seat.sheet.id, seat.other.id);
  assert.equal(await reads(seat.other, entry.id), true, "the stand-in reads what the character knows");
  assert.equal(await reads(seat.player, entry.id), true, "and it stays its own player's");
  setSheetBorrower(seat.sheet.id, null);
  assert.equal(await reads(seat.other, entry.id), false, "given back, the stand-in reads it no more");
  // The character handed to another player for good.
  getDatabase().prepare(`UPDATE character_sheets SET user_id = ? WHERE id = ?`).run(seat.bare.id, seat.sheet.id);
  assert.equal(await reads(seat.bare, entry.id), true, "the new player reads it");
  assert.equal(await reads(seat.player, entry.id), false, "the old one no longer does");
  getDatabase().prepare(`UPDATE character_sheets SET user_id = ? WHERE id = ?`).run(seat.player.id, seat.sheet.id);
  // What a player's other character knows is asked of the character.
  const secret = secretOf("sec_codes");
  assert.equal(secretKnownTo(secret, [seat.sheet.id]), true);
  assert.equal(secretKnownTo(secret, [seat.otherSheet.id, "a-second-character-of-the-same-player"]), false);
  assert.deepEqual(toldReaders(["gone"], [{ id: "here", userId: "u1", isCompanion: false }]), [], "a character who left has no reader");
});

await test("the storyteller is told who knows it, and to keep it from the rest", async () => {
  const block = promptBlock();
  assert.match(block, /secrets only the named characters have learned \(the rest of the party has not: keep them out of narration the whole table reads/);
  assert.match(block, /- Only Player: The warden sold the codes/);
  const learned = block.split("secrets the party has learned")[1] ?? "";
  assert.doesNotMatch(learned, /warden sold the codes/, "it is not the party's yet");
  const gmOnly = (block.split("GM-only; the party has not learned these")[1] ?? "").split("From the world's WorldForge")[0];
  assert.doesNotMatch(gmOnly, /warden sold the codes/, "and it is said once, not also as a secret nobody knows");
  assert.match(gmOnly, /bell rings for the drowned/, "a secret nobody was told stays the GM's");
  // The entry itself reaches the storyteller's lore marked as not the party's.
  const lore = renderLoreBlock({ pinned: [getLoreEntry(entry.id)], picked: [], budget: 4_000 }).text;
  assert.match(lore, /The warden's ledger \(PRIVATE: only some characters know this, not the whole party\)/);
  assert.equal(secretStanding(secretOf("sec_codes"), () => "Player"), "only Player learned this; the rest of the party has not");
});

await test("View as a player, Ask and World Health read the same state", async () => {
  const doc = worldView(campaignId).doc;
  const view = playerWorld({ lore: listLoreEntries(campaignId), places: [], factions: [], npcs: [], secrets: doc.secrets, atlas: { maps: [] }, maps: 0 });
  assert.deepEqual(view.secrets, [], "a player who was told nothing sees no secret");
  assert.equal(view.toldSecrets, 1);
  assert.equal(view.openSecrets, 2);
  assert.equal(view.lore.entries.some((row) => row.id === entry.id), false, "nor the entry it was told in");
  assert.equal(view.lore.forSome, 1);
  const { passages } = askPassages(doc, [], "Who sold the harbour codes?", "english", 100_000, 500, new Map([[seat.sheet.id, "Player"]]));
  const passage = passages.find((row) => row.name === "The warden sold the codes");
  assert.ok(passage, "Ask reads the secret");
  assert.match(passage.text, /^only Player learned this; the rest of the party has not\./);
  assert.equal(passage.dmOnly, true);
  const loose = worldHealth(doc, []).looseEnds.flatMap((group) => group.findings).filter((finding) => finding.kind === "unkept-secret").map((finding) => finding.secret.id);
  assert.equal(loose.includes("sec_codes"), false, "a secret a character was told is known to someone");
  assert.equal(loose.includes("sec_bell"), true);
});

await test("another character is told in the same entry", async () => {
  const before = listLoreEntries(campaignId).length;
  const answer = await reveal(seat.dm, "sec_codes", { tell: [seat.otherSheet.id] });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  assert.equal(answer.json.entry.id, entry.id, "the same entry");
  assert.equal(listLoreEntries(campaignId).length, before, "and no second one");
  assert.deepEqual(secretOf("sec_codes").toldTo, [seat.sheet.id, seat.otherSheet.id]);
  assert.equal(secretOf("sec_codes").partyKnows, false);
  assert.equal(await reads(seat.other, entry.id), true);
  assert.equal(await reads(seat.lead, entry.id), false);
  assert.match(promptBlock(), /- Only Player, Other: The warden sold the codes/);
});

await test("a copy into another campaign tells nobody: the secret is untold there and its entry the GM's", async () => {
  const { runContentImport } = await import("../src/lib/db/content-import.ts");
  const next = await openWorld({ gameSettings: { dmMode: "human" } });
  const result = runContentImport({ sourceId: campaignId, campaignId: next.campaignId, selection: ["world", "lore"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  const copied = getWorldDoc(next.campaignId).secrets.find((secret) => secret.title === "The warden sold the codes");
  assert.ok(copied, "the secret came across");
  assert.equal(copied.partyKnows, false);
  assert.equal("toldTo" in copied, false, "the characters stayed behind");
  assert.equal("revealedAs" in copied, false, "so nobody there was told");
  const ledger = listLoreEntries(next.campaignId).find((row) => row.title === told.title);
  assert.ok(ledger, "the entry came across");
  assert.equal(ledger.visibility, "dm", "and is not the new party's to read");
  assert.equal(getLoreEntry(entry.id).visibility, "party", "the source keeps its own");
});

await test("a Storyboard card holding a told entry's words is the GM's in a copy", async () => {
  const { runContentImport } = await import("../src/lib/db/content-import.ts");
  const { insertBeat } = await import("../src/lib/db/workshop-beats.ts");
  const card = insertBeat(campaignId, { kind: "setting", title: told.title, body: told.body, links: {}, edges: [], x: 0, y: 0 });
  assert.ok(!("error" in card), card.error);
  const next = await openWorld({ gameSettings: { dmMode: "human" } });
  const result = runContentImport({ sourceId: campaignId, campaignId: next.campaignId, selection: ["storyboard"], houseRulesMode: "replace" });
  assert.ok(!("error" in result), result.error);
  const made = listLoreEntries(next.campaignId).filter((row) => row.body.includes("sold the harbour codes"));
  assert.deepEqual(made.map((row) => row.visibility), ["dm"], "the card came across as the new GM's to read");
});

await test("a save from the editor cannot take back who was told, and the secret's own switch opens the entry", async () => {
  // A page opened before the telling saves the secret as it knew it.
  world.signIn(seat.dm);
  const stale = getWorldDoc(campaignId).secrets.map((secret) => Object.fromEntries(Object.entries(secret).filter(([key]) => key !== "toldTo")));
  const saved = await call(worldRoute, "PATCH", { secrets: stale }, { campaignId });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(secretOf("sec_codes").toldTo, [seat.sheet.id, seat.otherSheet.id]);
  assert.equal(await reads(seat.lead, entry.id), false, "the entry did not open to the table");
  // "The party knows", switched on and off again.
  world.signIn(seat.dm);
  const on = getWorldDoc(campaignId).secrets.map((secret) => (secret.id === "sec_codes" ? { ...secret, partyKnows: true } : secret));
  assert.equal((await call(worldRoute, "PATCH", { secrets: on }, { campaignId })).status, 200);
  assert.equal(await reads(seat.lead, entry.id), true, "the party knows, so the party reads it");
  world.signIn(seat.dm);
  const off = getWorldDoc(campaignId).secrets.map((secret) => (secret.id === "sec_codes" ? { ...secret, partyKnows: false } : secret));
  assert.equal((await call(worldRoute, "PATCH", { secrets: off }, { campaignId })).status, 200);
  assert.equal(await reads(seat.lead, entry.id), false, "switched off, it is the two characters' again");
  // Worked out in play (a mark a rewind takes back) reads as known too.
  getDatabase().prepare(`INSERT INTO story_learned (campaign_id, revelation_id, title, learned_how, learned_at) VALUES (?, 'sec_codes', 'T', '', ?)`).run(campaignId, new Date().toISOString());
  assert.equal(await reads(seat.lead, entry.id), true);
  getDatabase().prepare(`DELETE FROM story_learned WHERE campaign_id = ? AND revelation_id = 'sec_codes'`).run(campaignId);
  assert.equal(await reads(seat.lead, entry.id), false);
  const kept = keepToldFields({ secrets: [{ id: "s", toldTo: ["a"], revealedAs: "lore:x" }] }, { secrets: [{ id: "s", toldTo: ["a", "b"], revealedAs: "lore:x" }, { id: "new", toldTo: ["b"] }] });
  assert.deepEqual(kept.secrets, [{ id: "s", revealedAs: "lore:x", toldTo: ["a"] }, { id: "new" }], "nor can a save add to it");
});

await test("a save that never heard of the telling at all leaves the entry shut", async () => {
  // The page was opened before the reveal, so its row names no entry either.
  world.signIn(seat.dm);
  const blind = getWorldDoc(campaignId).secrets.map((secret) => Object.fromEntries(Object.entries(secret).filter(([key]) => !["toldTo", "revealedAs", "revealedAt"].includes(key))));
  assert.equal((await call(worldRoute, "PATCH", { secrets: blind }, { campaignId })).status, 200);
  assert.deepEqual(secretOf("sec_codes").toldTo, [seat.sheet.id, seat.otherSheet.id]);
  assert.equal(secretOf("sec_codes").revealedAs, `lore:${entry.id}`);
  assert.ok(secretOf("sec_codes").revealedAt);
  assert.equal(await reads(seat.lead, entry.id), false, "the entry did not open to the table");
  assert.equal(await reads(seat.player, entry.id), true);
});

await test("the GM shows the told entry: the event names no secret to the seats that were not told", async () => {
  const { handleShowHandout } = await import("../src/lib/dm/binder-tools.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const { subscribe } = await import("../src/lib/events.ts");
  const { updateLoreEntry } = await import("../src/lib/db/lore.ts");
  const sent = [];
  const stop = subscribe(campaignId, (chunk) => sent.push(String(chunk)));
  const readers = getLoreEntry(entry.id).audience;
  assert.equal(readers.length, 2);
  for (const args of [{ world: `lore:${entry.id}` }, { lore: entry.id }]) {
    sent.length = 0;
    const shown = handleShowHandout(getCampaignById(campaignId), { actor: "human_dm" }, JSON.stringify(args));
    assert.equal(shown.ok, true, JSON.stringify(shown));
    assert.equal(shown.shown, told.title, "whoever showed it is told what it was");
    const event = sent.find((chunk) => chunk.includes("handout_shown"));
    assert.ok(event, "the handout went out");
    assert.ok(event.includes(`"loreId":"${entry.id}"`), "each seat reads it from the lore, which the server filters");
    assert.ok(event.includes(`"audience":${JSON.stringify(readers)}`), event);
    assert.doesNotMatch(event, /ledger|warden|harbour/i, "its title and words are the secret");
  }
  // Not canon: no player reads it in the lore, so it is not read out instead.
  world.signIn(seat.dm);
  const { updateWorldEntity } = await import("../src/lib/db/world-forge.ts");
  updateWorldEntity(campaignId, `lore:${entry.id}`, { canon: "draft" });
  sent.length = 0;
  const draft = handleShowHandout(getCampaignById(campaignId), { actor: "human_dm" }, JSON.stringify({ world: `lore:${entry.id}` }));
  assert.match(draft.error ?? "", /kept to some players/, JSON.stringify(draft));
  assert.equal(sent.some((chunk) => chunk.includes("handout_shown")), false);
  updateWorldEntity(campaignId, `lore:${entry.id}`, { canon: "canon" });
  updateLoreEntry(entry.id, { visibility: "party" });
  stop?.();
});

await test("telling the rest opens the same entry to the table and makes the secret the party's", async () => {
  const before = listLoreEntries(campaignId).length;
  const answer = await reveal(seat.dm, "sec_codes", { tell: "party" });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  assert.equal(answer.json.entry.id, entry.id);
  assert.equal(answer.json.entry.audience ?? null, null, "the whole table reads it");
  assert.equal("toldTo" in answer.json.entry, false);
  assert.equal(listLoreEntries(campaignId).length, before, "no second entry");
  const secret = secretOf("sec_codes");
  assert.equal(secret.partyKnows, true);
  assert.equal("toldTo" in secret, false);
  assert.equal(secret.revealedAs, `lore:${entry.id}`);
  for (const user of [seat.player, seat.other, seat.lead, seat.bare]) {
    assert.equal(await reads(user, entry.id), true, user.username);
  }
  const block = promptBlock();
  assert.doesNotMatch(block, /Only Player/);
  assert.match(block.split("secrets the party has learned")[1] ?? "", /Learned: The warden sold the codes/);
  const again = await reveal(seat.dm, "sec_codes", { tell: "party" });
  assert.equal(again.status, 409, "there is nobody left to tell");
});

await test("only a secret some characters were told can be told to more", async () => {
  const never = await reveal(seat.dm, "sec_bell", { tell: "party" });
  assert.equal(never.status, 409);
  assert.equal(secretOf("sec_bell").partyKnows, false);
  const whole = await reveal(seat.dm, "sec_bell", { title: "The drowned bell", body: "It rings for the town under the harbour." });
  assert.equal(whole.status, 200, "the whole party, as before");
  assert.equal(secretOf("sec_bell").partyKnows, true);
  assert.equal("toldTo" in secretOf("sec_bell"), false);
  assert.equal(whole.json.entry.audience ?? null, null);
  // What the party knows is not then told to one of them in private.
  const late = await reveal(seat.dm, "sec_bell", { ...told, characters: [seat.sheet.id] });
  assert.equal(late.status, 409, JSON.stringify(late.json));
  assert.equal(secretOf("sec_bell").partyKnows, true, "the party still knows it");
  getDatabase().prepare(`INSERT INTO story_learned (campaign_id, revelation_id, title, learned_how, learned_at) VALUES (?, 'sec_ferry', 'T', '', ?)`).run(campaignId, new Date().toISOString());
  assert.equal((await reveal(seat.dm, "sec_ferry", { ...told, characters: [seat.sheet.id] })).status, 409, "nor what it worked out in play");
  getDatabase().prepare(`DELETE FROM story_learned WHERE campaign_id = ? AND revelation_id = 'sec_ferry'`).run(campaignId);
});

await test("an entry taken back to the GM is told again, and a told entry deleted leaves its secret editable", async () => {
  const { deleteLoreEntry, updateLoreEntry } = await import("../src/lib/db/lore.ts");
  const { docOps } = await import("../src/lib/worldforge/ops.ts");
  world.signIn(seat.dm);
  const add = { id: "sec_well", title: "The well is poisoned", subject: "", notes: "", knownBy: [], partyKnows: false };
  assert.equal((await call(worldRoute, "PATCH", { secrets: [...getWorldDoc(campaignId).secrets, add] }, { campaignId })).status, 200);
  const one = await reveal(seat.dm, "sec_well", { title: "The well", body: "Something is wrong with the water.", characters: [seat.sheet.id] });
  assert.equal(one.status, 200, JSON.stringify(one.json));
  const well = one.json.entry.id;
  updateLoreEntry(well, { visibility: "dm" });
  assert.equal((await reveal(seat.dm, "sec_well", { tell: [seat.leadSheet.id] })).status, 200);
  assert.equal(await reads(seat.lead, well), true, "the character just told reads it");
  assert.equal(await reads(seat.other, well), false, "and it opened to nobody else");
  // The entry deleted from the lore, the secret is then edited in Secrets.
  deleteLoreEntry(well);
  world.signIn(seat.dm);
  const seen = worldView(campaignId).doc;
  const edited = { ...seen, secrets: seen.secrets.map((secret) => (secret.id === "sec_well" ? { ...secret, notes: "Cured at dawn." } : secret)) };
  const saved = await call(worldRoute, "PATCH", { ops: docOps(seen, edited) }, { campaignId });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
  assert.deepEqual(saved.json.conflicts ?? [], [], "nobody else changed it");
  assert.equal(secretOf("sec_well").notes, "Cured at dawn.");
  world.signIn(seat.dm);
  await call(worldRoute, "PATCH", { secrets: getWorldDoc(campaignId).secrets.filter((secret) => secret.id !== "sec_well") }, { campaignId });
});

await test("a secret left alone in World Health is no loose end once somebody was told, and its silence goes", async () => {
  const { silenceOf } = await import("../src/lib/worldforge/silence.ts");
  world.signIn(seat.dm);
  const add = { id: "sec_kiln", title: "The kiln hides a door", subject: "", notes: "", knownBy: [], partyKnows: false };
  const silence = silenceOf("unkept-secret", [], "sec_kiln");
  const kept = await call(worldRoute, "PATCH", { secrets: [...getWorldDoc(campaignId).secrets, add], silences: [silence] }, { campaignId });
  assert.deepEqual(kept.json.doc.silences, [silence], "left alone while nobody knows it");
  const one = await reveal(seat.dm, "sec_kiln", { title: "The kiln", body: "There is a draught behind it.", characters: [seat.sheet.id] });
  assert.equal(one.status, 200, JSON.stringify(one.json));
  assert.deepEqual(one.json.doc.silences, [], "somebody knows it now");
  assert.deepEqual(getWorldDoc(campaignId).silences, []);
  assert.deepEqual(secretOf("sec_kiln").toldTo, [seat.sheet.id], "and forgetting the silence left who was told alone");
  world.signIn(seat.player);
  assert.notEqual((await call(worldRoute, "GET", undefined, { campaignId })).status, 200, "a player reads no findings");
  world.signIn(seat.dm);
  await call(worldRoute, "PATCH", { secrets: getWorldDoc(campaignId).secrets.filter((secret) => secret.id !== "sec_kiln") }, { campaignId });
});

await test("an import brought in again reports no clash over who was told", async () => {
  const { mergeSliceRows } = await import("../src/lib/worldforge/import-merge.ts");
  const row = { id: "s1", title: "T", subject: "", notes: "", knownBy: [], partyKnows: false };
  const doc = emptyDoc();
  mergeSliceRows(doc, "secrets", [{ ...row }], ["s1"], "src");
  Object.assign(doc.secrets[0], { revealedAt: "2026-12-27T10:00:00.000Z", revealedAs: "lore:abc", toldTo: ["c1"] });
  const again = mergeSliceRows(doc, "secrets", [{ ...row, notes: "New words" }], ["s1"], "src");
  assert.deepEqual(again.conflicts, []);
  assert.equal(doc.secrets[0].notes, "New words");
  assert.deepEqual(doc.secrets[0].toldTo, ["c1"]);
});

await test("a told secret deleted leaves its entry to the GM, not to the table", async () => {
  const answer = await reveal(seat.dm, "sec_ferry", { title: "The ferryman", body: "He has been dead a hundred years.", characters: [seat.leadSheet.id] });
  assert.equal(answer.status, 200, JSON.stringify(answer.json));
  assert.equal(await reads(seat.lead, answer.json.entry.id), true);
  world.signIn(seat.dm);
  const without = getWorldDoc(campaignId).secrets.filter((secret) => secret.id !== "sec_ferry");
  assert.equal((await call(worldRoute, "PATCH", { secrets: without }, { campaignId })).status, 200);
  assert.equal(getLoreEntry(answer.json.entry.id).visibility, "dm");
  assert.equal(await reads(seat.player, answer.json.entry.id), false, "the rest were never told");
});

await test("the list is read through the model's floor, follows a copy only with its characters, and no file carries it", async () => {
  const row = { id: "s1", title: "T", subject: "", notes: "", knownBy: [], partyKnows: false, revealedAt: "2026-12-27T10:00:00.000Z", revealedAs: "lore:abc" };
  const kept = readDoc({ secrets: [{ ...row, toldTo: ["c1", "c1", "c2", 7, ""] }] }).secrets[0];
  assert.deepEqual(kept.toldTo, ["c1", "c2", "7"]);
  const loose = readDoc({ secrets: [{ id: "s2", title: "T", toldTo: ["c1"] }] }).secrets[0];
  assert.equal("toldTo" in loose, false, "nobody was told a secret with no entry to read it in");
  assert.deepEqual(secretToldTo({ partyKnows: true, toldTo: ["c1"] }), [], "a secret the party knows has no rest to keep it from");
  const doc = readDoc({ secrets: [{ ...row, toldTo: ["c1", "c2"] }] });
  // The same table (an entry renamed, a record pruned): the characters stay.
  const same = remapDoc(doc, (ref) => ref, (id) => id).secrets[0];
  assert.deepEqual(same.toldTo, ["c1", "c2"]);
  assert.equal(same.revealedAs, "lore:abc");
  // Another table: its characters did not come, so nobody there was told.
  const copy = remapDoc(doc, (ref) => (ref === "lore:abc" ? "lore:xyz" : ref)).secrets[0];
  assert.deepEqual(Object.keys(copy).sort(), ["id", "knownBy", "notes", "partyKnows", "subject", "title"]);
  // The entry gone, the characters still here: there is nothing to read.
  const gone = remapDoc(doc, () => null, (id) => id).secrets[0];
  assert.equal("toldTo" in gone, false);
  assert.equal("revealedAs" in gone, false);
  // Some of the characters came along.
  assert.deepEqual(remapDoc(doc, (ref) => ref, (id) => (id === "c2" ? "c9" : null)).secrets[0].toldTo, ["c9"]);
  const file = JSON.stringify(writeWorldForge({ worldName: "W", premise: "", records: [], doc: { ...emptyDoc(), secrets: doc.secrets }, beats: [], mapImages: {}, now: new Date().toISOString() }));
  assert.doesNotMatch(file, /toldTo|"c1"|"c2"/);
});

finish();
