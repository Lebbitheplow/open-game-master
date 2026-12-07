// A whisper to a hero somebody stands in for (audit of 2026-12-06, finding
// F10; the ruling of 2026-12-07).
//
// A player who cannot come lends their hero to another player for a while
// (src/lib/lent-character-logic.ts). The GM's whisper to that hero went to the
// absent owner alone, so the one playing them never read what the hero alone
// noticed, and they could not whisper to the GM as the hero at all. At a
// table the note goes to the hand holding the sheet:
//   - the stand-in reads it, and so does the hero's own player when they are
//     back (it is their character's knowledge);
//   - the GM's record of what it whispered names the hero once;
//   - the stand-in whispers to the GM as the hero; someone who plays neither
//     is still refused.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-lent-hero-whispers");
const { setSheetBorrower } = await import("../src/lib/db/sheets.ts");
const { listWhispersForUser, listRecentWhispersForPrompt, listPendingPlayerWhispers } = await import("../src/lib/db/dm-whispers.ts");
const { whisperReaders } = await import("../src/lib/dm/whispers.ts");

const NOTE = "Only you catch the steward palming the key.";

async function table() {
  const world = await openWorld({ gameSettings: { ttsEnabled: false } });
  world.addHero({ name: "Arden" });
  const brin = world.addHero({ user: world.addUser("bee"), name: "Brin" });
  const cole = world.addHero({ user: world.addUser("cee"), name: "Cole" });
  const dana = world.addHero({ user: world.addUser("dee"), name: "Dana" });
  const read = (userId) => listWhispersForUser(world.campaignId, userId).filter((whisper) => whisper.direction === "to_player").map((whisper) => whisper.content);
  const whisperAs = async (userId, characterId) => {
    const route = await world.route("campaigns/[campaignId]/whispers");
    world.signIn({ id: userId });
    const response = await route.POST(
      new Request("http://test/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ characterId, message: "Can Cole pocket the key unseen?" }) }),
      { params: Promise.resolve({ campaignId: world.campaignId }) },
    );
    return response.status;
  };
  return { world, brin, cole, dana, read, whisperAs };
}

await test("Who reads a hero's whisper: whoever plays them now, and their own player.", () => {
  assert.deepEqual(whisperReaders({ userId: "cee", playedBy: null, isCompanion: false }), ["cee"]);
  assert.deepEqual(whisperReaders({ userId: "cee", playedBy: "cee", isCompanion: false }), ["cee"]);
  assert.deepEqual(whisperReaders({ userId: "cee", playedBy: "bee", isCompanion: false }), ["bee", "cee"]);
});

await test("A whisper to a hero nobody stands in for reaches their own player alone, as before.", async () => {
  const { world, brin, cole, read } = await table();
  const sent = await world.invoke("send_whisper", { characterIds: [cole.id], message: NOTE });
  assert.ok(sent.ok, sent.error);
  assert.deepEqual(read(cole.userId), [NOTE]);
  assert.deepEqual(read(brin.userId), []);
  world.close();
});

await test("A whisper to a lent hero reaches the one playing them and waits for their own player; the GM's record names the hero once.", async () => {
  const { world, brin, cole, dana, read } = await table();
  assert.equal(setSheetBorrower(cole.id, brin.userId)?.playedBy, brin.userId);
  const sent = await world.invoke("send_whisper", { characterIds: [cole.id], message: NOTE });
  assert.ok(sent.ok, sent.error);
  assert.deepEqual(sent.result.whisperedTo, ["Cole"]);
  assert.deepEqual(sent.result.whisperedCharacterIds, [cole.id]);
  assert.deepEqual(read(brin.userId), [NOTE], "the player holding Cole's sheet never read it");
  assert.deepEqual(read(cole.userId), [NOTE], "Cole's own player has nothing to come back to");
  assert.deepEqual(read(dana.userId), [], "a player of neither read it");
  assert.deepEqual(listRecentWhispersForPrompt(world.campaignId).map((whisper) => whisper.to), ["Cole"]);
  world.close();
});

await test("The stand-in whispers to the GM as the hero; a player of neither is refused.", async () => {
  const { world, brin, cole, dana, whisperAs } = await table();
  setSheetBorrower(cole.id, brin.userId);
  assert.equal(await whisperAs(dana.userId, cole.id), 404, "a stranger whispered as Cole");
  assert.equal(await whisperAs(brin.userId, cole.id), 202, "the player holding Cole's sheet could not whisper as him");
  const pending = listPendingPlayerWhispers(world.campaignId);
  assert.deepEqual(pending.map((whisper) => [whisper.userId, whisper.characterId]), [[brin.userId, cole.id]]);
  world.close();
});

await finish();
