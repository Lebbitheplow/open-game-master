// The campaign stream reducer (src/app/campaigns/[campaignId]/
// useCampaignStream.ts): the fixes from the pre-1.0 plan, section B and E1.
// A narration flush must not produce a new state, an unknown ephemeral
// event must not either, and hidden-roll refetches must land.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { campaignReducer, INITIAL_CAMPAIGN_STATE, refreshesBattleMap, reloadsSnapshot, STREAMED_EVENTS } = await import(
  "../src/app/campaigns/[campaignId]/useCampaignStream.ts"
);
const { EVENT_AUDIENCE } = await import("../src/lib/event-audience.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const event = (eventType, payload = {}, seq = null) => ({ type: "event", eventType, seq, payload });
const loaded = campaignReducer(INITIAL_CAMPAIGN_STATE, {
  type: "snapshot",
  payload: { lastSeq: 10, dmStatus: "idle" },
});

// The blow that ends a fight takes its board with it in the same moment, so
// the fallen enemy's effect had no board left to play on.
test("a fight's board stays until its last effect has played, then gives way", () => {
  const fight = { mapId: "m1", board: "fight", tokens: [], turn: { tokenId: "pc", round: 3 }, reachable: [4, 5], reachableCost: [1, 2], budgetLeft: 6 };
  const show = (state, view) => campaignReducer(state, { type: "battleMap", view });
  const fighting = show(loaded, fight);
  const struck = campaignReducer(fighting, event("fx", { id: "death-1", kind: "death", numbers: "all" }));
  const ended = show(struck, null);
  assert.equal(ended.battleMap?.mapId, "m1", "the board is still there for the death");
  assert.equal(ended.battleMap.turn, null, "nobody's turn on a fight that is over");
  assert.deepEqual(ended.battleMap.reachable, []);
  assert.deepEqual(ended.heldBoard, { next: null });
  const scene = { ...fight, mapId: "m2", board: "scene" };
  const waiting = show(campaignReducer(ended, { type: "fxPlayed", ids: ["death-1"] }), scene);
  assert.equal(waiting.battleMap.mapId, "m1", "what comes next waits its turn too");
  const released = campaignReducer(waiting, { type: "boardReleased" });
  assert.equal(released.battleMap, scene);
  assert.equal(released.heldBoard, null);
  assert.equal(campaignReducer(released, { type: "boardReleased" }), released);
  assert.equal(show(fighting, null).battleMap, null, "with nothing left to play the board goes at once");
  const next = { ...fight, mapId: "m3" };
  assert.equal(show(ended, next).battleMap, next, "a new fight never waits");
  assert.equal(show(ended, next).heldBoard, null);
});

test("stream interruption warns the table without clearing or duplicating pending rolls", () => {
  const pendingRolls = [{ id: "held-roll" }];
  const before = campaignReducer(loaded, { type: "snapshot", payload: { lastSeq: 10, pendingRolls } });
  assert.equal(before.streamInterrupted, false);
  const interrupted = campaignReducer(before, { type: "streamInterrupted", interrupted: true });
  assert.equal(interrupted.streamInterrupted, true);
  assert.equal(interrupted.pendingRolls, pendingRolls);
  assert.equal(interrupted.lastSeq, 10);
  assert.equal(campaignReducer(interrupted, { type: "streamInterrupted", interrupted: true }), interrupted);
  const probe = campaignReducer(interrupted, { type: "snapshot", payload: { lastSeq: 11, pendingRolls } });
  assert.equal(probe.streamInterrupted, true, "a snapshot probe is not a reopened live stream");
  const restored = campaignReducer(probe, { type: "streamInterrupted", interrupted: false });
  assert.equal(restored.streamInterrupted, false);
  assert.equal(restored.pendingRolls, pendingRolls);
  assert.equal(restored.lastSeq, 11);
});

test("E1: a rolls refetch replaces the visible list", () => {
  const rolls = [{ id: "r1" }, { id: "r2" }];
  const next = campaignReducer(loaded, { type: "rolls", rolls });
  assert.equal(next.rolls, rolls);
  assert.equal(next.lastSeq, 10);
});

test("an unknown seq-less event returns the same state object", () => {
  assert.equal(campaignReducer(loaded, event("battle_map_updated")), loaded);
  assert.equal(campaignReducer(loaded, event("no_such_event", { userId: "u1" })), loaded);
  assert.equal(campaignReducer(loaded, event("side_activity")), loaded);
});

test("an unknown persisted event still records its seq", () => {
  const next = campaignReducer(loaded, event("note_suggested", {}, 11));
  assert.notEqual(next, loaded);
  assert.equal(next.lastSeq, 11);
  assert.equal(campaignReducer(next, event("note_suggested", {}, 11)), next, "a duplicate seq is dropped");
});

test("dm_delta marks the turn narrating once, then leaves the state alone", () => {
  const narrating = campaignReducer(loaded, event("dm_delta", { text: "The " }));
  assert.equal(narrating.dmStatus, "narrating");
  assert.equal(narrating.lastSeq, 10);
  assert.equal("dmDraft" in narrating, false, "the draft text lives in the live store");
  const again = campaignReducer(narrating, event("dm_delta", { text: "door" }));
  assert.equal(again, narrating, "no new state per flush");
});

test("the DM's passage ends the turn; a player's does not", () => {
  const narrating = campaignReducer(loaded, event("dm_delta", { text: "x" }));
  const dm = { id: "m1", seq: 11, authorType: "dm", content: "x" };
  const afterDm = campaignReducer(narrating, event("message_added", { message: dm }, 11));
  assert.equal(afterDm.dmStatus, "idle");
  assert.deepEqual(afterDm.messages.map((m) => m.id), ["m1"]);

  const player = { id: "m2", seq: 12, authorType: "player", content: "y" };
  const afterPlayer = campaignReducer(narrating, event("message_added", { message: player }, 12));
  assert.equal(afterPlayer.dmStatus, "narrating");

  const halted = { id: "m3", seq: 13, authorType: "system", dmTurnId: "t1", content: "The GM ran into a problem: timeout." };
  assert.equal(campaignReducer(narrating, event("message_added", { message: halted }, 13)).dmStatus, "idle");

  // A lair action the turn's own tool posts carries the turn's link too; the
  // turn runs on past it, still narrating, with the party's actions queued.
  const lair = { id: "m4", seq: 14, authorType: "system", dmTurnId: "t1", content: "Lair action (initiative 20, round 2): The ceiling sheds stones." };
  assert.equal(campaignReducer(narrating, event("message_added", { message: lair }, 14)).dmStatus, "narrating");
});

test("issue 68: a narration a player answered mid-stream lands before the answer", () => {
  const narrating = campaignReducer(loaded, event("dm_delta", { text: "Brom sheathes his axe." }));
  // The reply arrives first, at seq 12; the narration claimed seq 11 for
  // itself when the reply came in, and is written (event seq 13) after it.
  const reply = { id: "p1", seq: 12, authorType: "player", content: "Nice swing, Brom." };
  const afterReply = campaignReducer(narrating, event("message_added", { message: reply }, 12));
  const narration = { id: "d1", seq: 11, authorType: "dm", content: "Brom sheathes his axe." };
  const after = campaignReducer(afterReply, event("message_added", { message: narration }, 13));
  assert.deepEqual(after.messages.map((m) => m.id), ["d1", "p1"]);
  assert.equal(after.dmStatus, "idle");
  assert.equal(after.lastSeq, 13);
});

test("messages already in seq order keep their array", () => {
  const one = campaignReducer(loaded, event("message_added", { message: { id: "a", seq: 11, authorType: "player", content: "a" } }, 11));
  const two = campaignReducer(one, event("message_added", { message: { id: "b", seq: 12, authorType: "player", content: "b" } }, 12));
  assert.deepEqual(two.messages.map((m) => m.id), ["a", "b"]);
});

test("E2: the snapshot carries the scene, the active sheet, the handout, the pause and the card", () => {
  const handout = { id: "h1", title: "A letter", style: "parchment", audience: null, at: 1 };
  const next = campaignReducer(INITIAL_CAMPAIGN_STATE, {
    type: "snapshot",
    payload: {
      lastSeq: 3,
      scene: { hour: 9 },
      activeSheetId: "s1",
      handout,
      safetyPause: { at: 2, reason: "x_card" },
      titleCard: { id: "t1", title: "Chapter 1", tone: "gold", at: 3 },
    },
  });
  assert.equal(next.loading, false);
  assert.deepEqual(next.scene, { hour: 9 });
  assert.equal(next.activeSheetId, "s1");
  assert.equal(next.handout, handout);
  assert.deepEqual(next.safetyPause, { at: 2, reason: "x_card" });
  assert.equal(next.titleCard.id, "t1");
});

// Issue 88: narration status has its own slot. It used to share mediaStatus
// with the picture for the same message, so a voice that failed turned a
// picture still being painted into "Illustration failed".
{
  const media = (payload) => event("media_status", { startedAt: "2026-10-05T00:00:00.000Z", ...payload });
  let state = campaignReducer(loaded, media({ kind: "image", targetId: "m1", state: "generating" }));
  state = campaignReducer(state, media({ kind: "tts", targetId: "m1", state: "failed", reason: "The speech server could not be reached at 127.0.0.1:8880." }));
  assert.equal(state.mediaStatus.m1.kind, "image");
  assert.equal(state.mediaStatus.m1.state, "generating");
  assert.deepEqual(state.narrationStatus.m1, {
    state: "failed",
    reason: "The speech server could not be reached at 127.0.0.1:8880.",
  });
  // The voice arriving clears its own failure and leaves the picture alone.
  state = campaignReducer(state, event("tts_ready", { messageId: "m1", url: "/generated-audio/c/m1.mp3" }, 11));
  assert.equal(state.narrationStatus.m1, undefined);
  assert.equal(state.mediaStatus.m1.state, "generating");
  passed += 1;
  console.log("ok: a narration failure is kept apart from the picture's status");
}

// Issue 193: a table that allows several characters each has one player
// owning two sheets. An update to one used to drop the other from the list
// until the next snapshot, because the reducer pruned every other sheet of
// the same owner. A sheet leaves only on sheet_deleted.
{
  const a = { id: "sheet-a", userId: "u1", name: "Aria", level: 3, currentHp: 20 };
  const b = { id: "sheet-b", userId: "u1", name: "Brom", level: 3, currentHp: 18 };
  const c = { id: "sheet-c", userId: "u2", name: "Cass", level: 3, currentHp: 25 };
  const seated = campaignReducer(loaded, { type: "snapshot", payload: { lastSeq: 10, sheets: [a, b, c] } });
  const hit = campaignReducer(seated, event("sheet_updated", { sheet: { ...a, currentHp: 9 } }, 11));
  assert.deepEqual(hit.sheets.map((sheet) => sheet.id), ["sheet-a", "sheet-b", "sheet-c"]);
  assert.equal(hit.sheets[0].currentHp, 9);
  assert.equal(hit.sheets[1], b, "the sibling sheet is untouched");
  // Another player's update leaves both alone.
  const other = campaignReducer(hit, event("sheet_updated", { sheet: { ...c, currentHp: 1 } }, 12));
  assert.deepEqual(other.sheets.map((sheet) => sheet.id), ["sheet-a", "sheet-b", "sheet-c"]);
  // An explicit deletion still removes exactly its id.
  const gone = campaignReducer(other, event("sheet_deleted", { sheetId: "sheet-b", userId: "u1" }, 13));
  assert.deepEqual(gone.sheets.map((sheet) => sheet.id), ["sheet-a", "sheet-c"]);
  // A lobby replacement publishes sheet_deleted, then sheet_updated under a
  // new id: the new sheet stands where the old one did and nothing else moves.
  const dropped = campaignReducer(gone, event("sheet_deleted", { sheetId: "sheet-a", userId: "u1" }, 14));
  const replaced = campaignReducer(dropped, event("sheet_updated", { sheet: { ...a, id: "sheet-a2" } }, 15));
  assert.deepEqual(replaced.sheets.map((sheet) => sheet.id), ["sheet-c", "sheet-a2"]);
  // A sheet changing hands (companions/adopt, issue 192) is still one sheet.
  const adopted = campaignReducer(replaced, event("sheet_updated", { sheet: { ...c, userId: "comp_x", isCompanion: true } }, 16));
  assert.deepEqual(adopted.sheets.map((sheet) => [sheet.id, sheet.userId]), [["sheet-c", "comp_x"], ["sheet-a2", "u1"]]);
  // A reconnect's snapshot is the server's whole list again.
  const again = campaignReducer(adopted, { type: "snapshot", payload: { lastSeq: 16, sheets: [a, b, c] } });
  assert.deepEqual(again.sheets.map((sheet) => sheet.id), ["sheet-a", "sheet-b", "sheet-c"]);
  passed += 1;
  console.log("ok: issue 193: a sheet update replaces that sheet only; a player's other characters stay");
}

test("updating one character preserves the same player's other sheets", () => {
  const first = { id: "first", userId: "player", level: 8, currentHp: 59 };
  const second = { id: "second", userId: "player", level: 8, currentHp: 67 };
  const other = { id: "other", userId: "other", level: 8 };
  const state = { ...loaded, sheets: [first, second, other], activeSheetId: "second" };
  const updated = { ...first, currentHp: 58 };
  const next = campaignReducer(state, event("sheet_updated", { sheet: updated }, 11));
  assert.deepEqual(next.sheets, [updated, second, other]);
  assert.equal(next.activeSheetId, "second");
  const deleted = campaignReducer(next, event("sheet_deleted", { sheetId: "first" }, 12));
  assert.deepEqual(deleted.sheets, [second, other]);
  const replacement = { ...first, id: "replacement" };
  const replaced = campaignReducer(deleted, event("sheet_updated", { sheet: replacement }, 13));
  assert.deepEqual(replaced.sheets.map((sheet) => sheet.id), ["second", "other", "replacement"]);
});

test("selection events update the named member without changing another player's selection", () => {
  const state = { ...loaded, me: { id: "player-a" }, activeSheetId: "a1", members: [
    { userId: "player-a", activeCharacterId: "a1" }, { userId: "player-b", activeCharacterId: "b1" },
  ] };
  const other = campaignReducer(state, event("roster_updated", { userId: "player-b", activeSheetId: "b2" }));
  assert.equal(other.activeSheetId, "a1");
  assert.equal(other.members[1].activeCharacterId, "b2");
  const own = campaignReducer(other, event("roster_updated", { userId: "player-a", activeSheetId: "a2" }));
  assert.equal(own.activeSheetId, "a2");
  assert.equal(own.members[0].activeCharacterId, "a2");
  const reconnect = campaignReducer(own, { type: "snapshot", payload: { members: own.members, sheets: own.sheets, activeSheetId: own.activeSheetId, lastSeq: own.lastSeq } });
  assert.equal(reconnect.activeSheetId, "a2");
});
test("issue 214: a sheet change redraws a board that is up, and only then", () => {
  // Dropping a pack, a condition or exhaustion changes the speed the board's
  // reach is drawn from; the board kept the old reach until a reload.
  assert.equal(refreshesBattleMap("sheet_updated", true), true);
  assert.equal(refreshesBattleMap("sheet_updated", false), false);
  for (const eventType of ["battle_map_updated", "encounter_updated", "floor_changed", "roster_updated"]) {
    assert.equal(refreshesBattleMap(eventType, false), true, eventType);
    assert.equal(refreshesBattleMap(eventType, true), true, eventType);
  }
  assert.equal(refreshesBattleMap("narration", true), false);
  // The reducer still takes the sheet in, so the tile and the board agree.
  const sheet = { id: "s1", name: "Hero", level: 1, equipment: [] };
  const next = campaignReducer(loaded, event("sheet_updated", { sheet }));
  assert.equal(next.sheets.find((entry) => entry.id === "s1"), sheet);
});

test("a change to the world reads the World tab again (WF-10)", () => {
  // Both are sent only to the seats holding the story's secrets, the same
  // seats that have the World tab (src/lib/event-audience.ts).
  const streamed = new Set(STREAMED_EVENTS);
  let state = loaded;
  for (const type of ["world_updated", "records_changed"]) {
    assert.ok(streamed.has(type), `the stream listens for ${type}`);
    assert.deepEqual(EVENT_AUDIENCE[type], { kind: "dm", right: "secretStory" }, `${type} stays with story authority`);
    const next = campaignReducer(state, event(type, { at: 1 }));
    assert.equal(next.worldVersion, state.worldVersion + 1, type);
    state = next;
  }
});

test("a secret revealed to the party reads every seat's lore again (WF-10)", () => {
  // The ping carries nothing and goes to the whole table: each seat's lore
  // list asks GET /lore, which answers for that seat.
  assert.ok(new Set(STREAMED_EVENTS).has("lore_updated"), "the stream listens for lore_updated");
  assert.deepEqual(EVENT_AUDIENCE.lore_updated, { kind: "table" });
  const next = campaignReducer(loaded, event("lore_updated", { at: 1 }));
  assert.equal(next.loreVersion, loaded.loreVersion + 1);
});

test("a realm's map changed reaches the seats viewing that realm, and a realm list change reaches every seat (issue 1352)", () => {
  for (const type of ["region_updated", "realms_updated"]) {
    assert.ok(STREAMED_EVENTS.includes(type), `${type} is not streamed`);
    assert.deepEqual(EVENT_AUDIENCE[type], { kind: "table" }, `${type} reaches every seat`);
  }
  const painted = campaignReducer(loaded, event("region_updated", { realmId: "r_east" }));
  assert.deepEqual(painted.regionVersions, { r_east: 1 });
  const again = campaignReducer(painted, event("region_updated", { realmId: "r_east" }));
  const home = campaignReducer(again, event("region_updated", { realmId: "" }));
  assert.deepEqual(home.regionVersions, { r_east: 2, "": 1 }, "each realm counts its own changes; the home realm is the empty id");
  const listed = campaignReducer(home, event("realms_updated", { at: 1 }));
  assert.equal(listed.realmsVersion, home.realmsVersion + 1);
});

test("a seat keeps the translations into its own language, and only while the words are the same", () => {
  const line = { id: "m1", seq: 1, authorType: "dm", content: "The gate opens." };
  const snapshot = {
    lastSeq: 10,
    dmStatus: "idle",
    messages: [line],
    campaign: { id: "c1", gameSettings: { tableLanguage: "english" } },
    storyLanguage: { reader: { locale: "zh", chosen: true, browser: ["zh"] }, cost: "free", languages: [] },
  };
  const seat = campaignReducer(loaded, { type: "snapshot", payload: snapshot });
  const working = campaignReducer(seat, event("message_translating", { messageId: "m1", locale: "zh", state: "working" }));
  assert.deepEqual(working.translating, { m1: "working" });
  assert.deepEqual(campaignReducer(seat, event("message_translating", { messageId: "m1", locale: "ru", state: "working" })).translating, {});
  const translation = { locale: "zh", content: "门开了。" };
  const told = campaignReducer(working, event("message_translated", { messageId: "m1", ...translation }, 11));
  assert.deepEqual([told.messages[0].translation, told.messages[0].content, told.translating], [translation, "The gate opens.", {}]);
  const other = campaignReducer(told, event("message_translated", { messageId: "m1", locale: "ru", content: "Ворота открываются." }, 12));
  assert.deepEqual([other.messages[0].translation, other.lastSeq], [translation, 12], "another seat's language is let pass");
  const pictured = campaignReducer(told, event("message_updated", { message: { ...line, imageUrl: "/x.webp" } }, 12));
  assert.deepEqual(pictured.messages[0].translation, translation, "a picture landing keeps it");
  const edited = campaignReducer(told, event("message_updated", { message: { ...line, content: "The gate stays shut." } }, 12));
  assert.equal(edited.messages[0].translation, undefined, "new words wait for their own");
  const english = campaignReducer(loaded, { type: "snapshot", payload: { ...snapshot, storyLanguage: { ...snapshot.storyLanguage, reader: { locale: "en", chosen: true, browser: ["en"] } } } });
  assert.equal(campaignReducer(english, event("message_translated", { messageId: "m1", ...translation }, 11)).messages[0].translation, undefined);
  assert.deepEqual(campaignReducer(seat, event("story_languages", { languages: ["ru", "zh"] })).storyLanguage.languages, ["ru", "zh"]);
});

test("every table event the reducer handles is one the stream listens for", () => {
  // A case for a type the EventSource never subscribes to is dead: the
  // travel formation (issue 230) saved but showed nothing until a reload.
  const source = readFileSync(new URL("../src/app/campaigns/[campaignId]/useCampaignStream.ts", import.meta.url), "utf8");
  const cases = new Set([...source.matchAll(/case "([a-z_]+)"/g)].map((match) => match[1]));
  const streamed = new Set(STREAMED_EVENTS);
  const unheard = Object.keys(EVENT_AUDIENCE).filter((type) => cases.has(type) && !streamed.has(type));
  assert.deepEqual(unheard, []);
  for (const type of ["party_updated", "npc_updated", "director_armed", "beat_recorded"]) {
    assert.ok(streamed.has(type), type);
  }
  const party = { marchingOrder: ["a", "b"], formationChange: null };
  const withCampaign = { ...loaded, campaign: { id: "c1", party: { marchingOrder: [] } } };
  assert.deepEqual(campaignReducer(withCampaign, event("party_updated", { party }, 11)).campaign.party, party);
});

test("a change of who holds authority reads the snapshot again (audit WA-11)", () => {
  // The seat that gains the DM's tools and the seat that loses them both
  // hear it; before, only the mover reloaded, so the new DM had no console
  // until they left and came back.
  assert.ok(new Set(STREAMED_EVENTS).has("dm_seat_changed"), "the stream listens for dm_seat_changed");
  assert.deepEqual(EVENT_AUDIENCE.dm_seat_changed, { kind: "table" });
  assert.equal(reloadsSnapshot("dm_seat_changed", { seat: "dm", userId: "u2" }), true, "a seat filled");
  assert.equal(reloadsSnapshot("dm_seat_changed", { seat: "dm", userId: null }), true, "handed to the AI: the old DM loses the tools");
  assert.equal(reloadsSnapshot("dm_seat_changed", { seat: "assistant", userId: null }), true, "a co-DM removed");
  assert.equal(reloadsSnapshot("campaign_updated", { leadUserId: "u3" }), true, "the lead handed on");
  // The lead's "play unspoiled" switch moved (issue 1688): their caps, cast,
  // places and rolls are another answer now, and nobody else's are.
  const openLead = { role: "lead", steersStory: true, secretStory: true };
  const unspoiledLead = { role: "lead", steersStory: true, secretStory: false };
  const player = { role: "player", steersStory: false, secretStory: false };
  assert.equal(reloadsSnapshot("campaign_updated", { gameSettings: { playUnspoiled: true } }, openLead), true, "turned on: the lead reads again");
  assert.equal(reloadsSnapshot("campaign_updated", { gameSettings: { playUnspoiled: false } }, unspoiledLead), true, "turned off: the lead reads again");
  assert.equal(reloadsSnapshot("campaign_updated", { gameSettings: { playUnspoiled: true } }, unspoiledLead), false, "another setting saved while it is on");
  assert.equal(reloadsSnapshot("campaign_updated", { gameSettings: { playUnspoiled: false } }, openLead), false, "another setting saved while it is off");
  assert.equal(reloadsSnapshot("campaign_updated", { gameSettings: { playUnspoiled: true } }, player), false, "a player's view does not move");
  assert.equal(reloadsSnapshot("campaign_updated", { gameSettings: { playUnspoiled: true } }), false, "a caller with no seat");
  assert.equal(reloadsSnapshot("campaign_updated", { cover: null }), false);
  assert.equal(reloadsSnapshot("campaign_rewound", {}), true);
  assert.equal(reloadsSnapshot("prep_imported", {}), true);
  assert.equal(reloadsSnapshot("narration", {}), false);
  const next = campaignReducer(loaded, event("dm_seat_changed", { seat: "dm", userId: "u2" }, loaded.lastSeq + 1));
  assert.equal(next.lastSeq, loaded.lastSeq + 1, "persisted: its seq is recorded");
});

test("another seat's pin reaches this one, and a place removed in the World tab leaves the map (found auditing issue 581)", () => {
  for (const type of ["pins_updated", "location_removed"]) {
    assert.ok(STREAMED_EVENTS.includes(type), `${type} is not streamed`);
    assert.deepEqual(EVENT_AUDIENCE[type], { kind: "table" }, `${type} reaches every seat`);
  }
  const pinned = campaignReducer(loaded, event("pins_updated", { pinId: "p1" }, 11));
  assert.equal(pinned.pinsVersion, loaded.pinsVersion + 1);
  const mapped = { ...loaded, locations: [{ id: "a", name: "Thornhollow" }, { id: "b", name: "The Mill" }] };
  const removed = campaignReducer(mapped, event("location_removed", { locationId: "a" }, 12));
  assert.deepEqual(removed.locations.map((location) => location.id), ["b"]);
});

// The 0.31.1 playtest: "After the fight: Party Defeated" stayed over the
// whole of the next encounter, because only the next fight's own card
// replaced it.
test("the last fight's card comes down when another fight is on the board", () => {
  const defeated = { outcome: "party_defeated", rounds: 5, seconds: 1140, kills: 1, fled: 0, fighters: [], totals: { dealt: 26, taken: 57, healed: 7, nat20s: 0, nat1s: 0 } };
  let seq = loaded.lastSeq;
  const ended = campaignReducer(loaded, event("encounter_summary", { encounterId: "fight-1", summary: defeated }, ++seq));
  assert.equal(ended.fightSummary, defeated);
  const sameFight = campaignReducer(ended, event("encounter_updated", { encounter: { id: "fight-1", status: "ended" } }, ++seq));
  assert.equal(sameFight.fightSummary, defeated, "the fight it sums up keeps it");
  const cleared = campaignReducer(sameFight, event("encounter_updated", { encounter: null }, ++seq));
  assert.equal(cleared.fightSummary, defeated, "an empty board keeps it");
  const next = campaignReducer(cleared, event("encounter_updated", { encounter: { id: "fight-2", status: "active" } }, ++seq));
  assert.equal(next.fightSummary, null, "the next fight takes it down");
  const fetched = campaignReducer(ended, { type: "encounter", encounter: { id: "fight-2", status: "active" } });
  assert.equal(fetched.fightSummary, null, "so does a GM's own read of the next fight");
  const second = campaignReducer(next, event("encounter_summary", { encounterId: "fight-2", summary: { ...defeated, outcome: "victory" } }, ++seq));
  assert.equal(second.fightSummary.outcome, "victory", "and its own card shows when it ends");
});

test("a card dismissed at this seat does not hide the next fight's card", () => {
  const source = readFileSync(new URL("../src/app/campaigns/[campaignId]/SessionChatColumn.tsx", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(source, /state\.fightSummary !== dismissedSummary/, "dismissal names the card, not every card after it");
});

// Issue #622: a fight's rounds write a time-only tick for each character
// every round. The log's window keeps its eighty real changes; the ticks
// among them do not take a change's place.
test("the event log's window keeps eighty real changes, however many rounds tick by after them", () => {
  let state = loaded;
  const audit = (id, kind, delta) => campaignReducer(state, event("sheet_audit", { entry: { id, kind, delta, seq: 0 }, characterName: "Kara" }));
  for (let n = 1; n <= 90; n += 1) state = audit(`c${n}`, "apply_damage", { amount: 1 });
  for (let n = 1; n <= 300; n += 1) state = audit(`t${n}`, "condition_clock", { ended: [], added: [] });
  const changes = state.auditLog.filter((entry) => entry.kind !== "condition_clock");
  assert.equal(changes.length, 80, `the window holds ${changes.length} changes`);
  assert.equal(changes[0].id, "c11");
  assert.equal(state.auditLog.length, 380, "a tick after the changes was dropped");
  // The same row again replaces itself rather than taking a second place.
  state = audit("c90", "apply_damage", { amount: 2 });
  assert.equal(state.auditLog.filter((entry) => entry.id === "c90").length, 1);
});

// Issue 843: the dice stage hears every roll of a burst, and a revealed roll
// is thrown again only where it is news.
const rolled = (id, extra = {}) => ({ id, kind: "attack", visibility: "public", total: 12, breakdown: { terms: [] }, ...extra });

test("a burst of nine rolls reaches the dice stage whole, in order", () => {
  let next = loaded;
  for (let index = 0; index < 9; index += 1) {
    next = campaignReducer(next, event("roll_result", { roll: rolled(`b${index}`), source: "digital" }, 11 + index));
  }
  assert.deepEqual(next.recentRolls.map((entry) => entry.roll.id), Array.from({ length: 9 }, (_, index) => `b${index}`));
  assert.equal("latestRoll" in next, false, "the toast reads the stage, not the newest roll");
});

test("a revealed roll is staged for a seat that never held it, not for its roller", () => {
  const secret = rolled("s1", { visibility: "secret" });
  const roller = campaignReducer(loaded, event("roll_result", { roll: secret, source: "digital" }, 11));
  const revealed = campaignReducer(roller, event("roll_result", { roll: { ...secret, visibility: "public" }, source: "digital", revealed: true }, 12));
  assert.equal(revealed.recentRolls.length, 1, "the roller saw it land the first time");
  assert.equal(revealed.rolls.find((entry) => entry.id === "s1").visibility, "public", "the chip still turns public");
  const hidden = { ...secret, total: null, breakdown: null, hidden: true };
  const other = campaignReducer(loaded, event("roll_result", { roll: hidden, source: "digital" }, 11));
  const shown = campaignReducer(other, event("roll_result", { roll: { ...secret, visibility: "public" }, source: "digital", revealed: true }, 12));
  assert.deepEqual(shown.recentRolls.map((entry) => entry.seq), [11, 12], "news to a seat that held it hidden");
});

test("older lines brought in for a jump stay in seq order and survive the next line", () => {
  const line = (seq) => ({ id: `m${seq}`, seq, authorType: "dm", content: `line ${seq}`, createdAt: "" });
  const recent = Array.from({ length: 200 }, (_, index) => line(300 + index));
  const held = campaignReducer(loaded, { type: "snapshot", payload: { lastSeq: 499, messages: recent } });
  const older = [line(120), line(121), line(299)];
  const joined = campaignReducer(held, { type: "olderMessages", messages: [...older, line(300)] });
  assert.equal(joined.messages.length, 203, "one copy of a line already held");
  assert.deepEqual(joined.messages.slice(0, 3).map((message) => message.seq), [120, 121, 299]);
  assert.equal(campaignReducer(held, { type: "olderMessages", messages: [] }), held);
  // A new line no longer cuts back to two hundred under the reader.
  const next = campaignReducer(joined, event("message_added", { message: line(500) }, 500));
  assert.equal(next.messages.length, 203);
  assert.equal(next.messages[0].seq, 121, "the oldest makes room, the rest stay");
  assert.equal(next.messages.at(-1).seq, 500);
});

test("a moved clock moves the campaign's own, which the header reads (issue 1607)", () => {
  const calendar = { id: "generic", name: "Generic", months: [{ name: "Bloom", days: 30 }], weekdays: [] };
  const held = campaignReducer(loaded, { type: "snapshot", payload: { lastSeq: 10, campaign: { id: "c1", title: "Kept", clock: { calendar, instant: 60 } } } });
  const moved = campaignReducer(held, event("clock_changed", { clock: { calendar, instant: 540 }, move: { turnId: "t1" } }, 11));
  assert.equal(moved.campaign.clock.instant, 540);
  assert.equal(moved.campaign.title, "Kept");
  assert.equal(moved.clockTurns.length, 1, "the event log still has the turn to revert");
  // A revert puts the time back.
  const back = campaignReducer(moved, event("clock_changed", { clock: { calendar, instant: 60 }, reverted: "t1" }, 12));
  assert.equal(back.campaign.clock.instant, 60);
  assert.equal(back.clockTurns.length, 0);
  assert.equal(campaignReducer(held, event("clock_changed", {}, 11)).campaign.clock.instant, 60, "an event without a clock leaves it");
});

console.log(`\n${passed} campaign reducer tests passed.`);
