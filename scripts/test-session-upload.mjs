// Bringing in a session played elsewhere (src/lib/session-upload), through
// the real routes, the background job, a stand-in Whisper service and a
// scripted model: the words the progress line says, track names read as
// speakers and remembered, pasted transcripts and notes, a recording made
// in the page and a zip of one track per person, each ending as a session
// started and ended through the session hold with its beats in the story
// and its lines in the transcript; a job picked up after a restart without
// writing a line twice; a cancel that keeps nothing; and who may do it.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { register } from "node:module";
import JSZip from "jszip";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { fakeModel, reply } from "./lib/enforce-narrator.mjs";

register("./lib/register-alias.mjs", import.meta.url);

// A Whisper service that hears "line N" in every stretch, and counts them.
const heard = [];
const whisper = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    heard.push(Buffer.concat(chunks).length);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ text: `Line ${heard.length} of the recording, said aloud at the table.` }));
  });
});
await new Promise((resolve) => whisper.listen(0, "127.0.0.1", resolve));
process.env.STT_URL = `http://127.0.0.1:${whisper.address().port}`;
process.env.STT_MODEL = "stand-in-whisper";
process.env.SESSION_AUDIO_DECODERS = new URL("../node_modules/", import.meta.url).pathname;

const { test, finish } = suite("test-session-upload");

const logic = await import("../src/lib/session-upload/upload-logic.ts");
const { findDirectory, readDirectory, audioEntries } = await import("../src/lib/session-upload/zip-logic.ts");
const { looksLikeAudioName } = await import("../src/lib/session-upload/audio-format-logic.ts");
const uploads = await import("../src/lib/db/session-uploads.ts");
const transcript = await import("../src/lib/db/voice-transcript.ts");
const { listEventsSince } = await import("../src/lib/events.ts").catch(() => ({}));
const { getDatabase } = await import("../src/lib/db/core.ts");
const { listNotifications } = await import("../src/lib/db/notifications.ts");
const { kickUploadJobs } = await import("../src/lib/session-upload/job.ts");
const { sessionHoldOn, endSession } = await import("../src/lib/dm/session-hold.ts");
const { encodeWav } = await import("../src/lib/speech-wav.ts");
const { bodyLimitFor } = await import("../src/lib/body-limits.ts");
const campaigns = await import("../src/lib/db/campaigns.ts");
void listEventsSince;

// ---------------------------------------------------------------- pure

await test("the progress line says what is happening, how far, and about how long is left", () => {
  const base = { status: "working", stage: "transcribing", doneSeconds: 0, totalSeconds: 13_200, stageStartedAt: null, error: "", sessionNumber: null };
  assert.equal(logic.progressWords({ ...base, status: "receiving" }, 0), "Waiting for the recording to finish uploading.");
  assert.match(logic.progressWords({ ...base, status: "queued", ahead: 2 }, 0), /2 are ahead of it/);
  assert.equal(logic.progressWords({ ...base, doneSeconds: 4320 }, 0), "Transcribing: 1 h 12 min of 3 h 40 min.");
  // Twenty minutes in, an hour and twelve done: the rest at that pace.
  const now = Date.parse("2026-12-21T12:00:00Z");
  const started = new Date(now - 20 * 60_000).toISOString();
  const words = logic.progressWords({ ...base, doneSeconds: 4320, stageStartedAt: started }, now);
  assert.equal(words, "Transcribing: 1 h 12 min of 3 h 40 min, about 41 min left.");
  assert.equal(logic.progressWords({ ...base, stage: "writing", part: 3, parts: 12 }, now), "Writing the story: part 3 of 12.");
  assert.equal(logic.progressWords({ ...base, status: "done", sessionNumber: 5 }, now), "Session 5 is in the story.");
  assert.equal(logic.progressWords({ ...base, status: "failed", error: "No speech engine." }, now), "No speech engine.");
  assert.ok(logic.progressFraction({ ...base, doneSeconds: 6600 }) > 0.4 && logic.progressFraction({ ...base, doneSeconds: 6600 }) < 0.5);
  assert.equal(logic.durationWords(30), "under a minute");
  assert.equal(logic.durationWords(7200), "2 h");
});

await test("the larger session model alone is enough to hear a session, ahead of a paid key but not a named Whisper service", () => {
  assert.equal(logic.sessionBackend("none", true), "builtin", "Admin > Speech installs it without the dictation model");
  assert.equal(logic.sessionBackend("openai", true), "builtin");
  assert.equal(logic.sessionBackend("whisper", true), "whisper");
  assert.equal(logic.sessionBackend("none", false), "none");
  assert.equal(logic.sessionBackend("builtin", false), "builtin");
});

await test("a Discord bot's track names read as the people on them", () => {
  assert.equal(logic.speakerFromTrackName("1-alice.flac"), "alice");
  assert.equal(logic.speakerFromTrackName("2-Bob_1234.ogg"), "Bob");
  assert.equal(logic.speakerFromTrackName("craig-3-Carol#0042.aac"), "Carol");
  assert.equal(logic.speakerFromTrackName("session/4-The_Dungeon_Master.flac"), "The Dungeon Master");
  assert.equal(logic.speakerFromTrackName("dana.m4a"), "dana");
});

await test("a track is who the table said it was, else the one member of that name, else nobody yet", () => {
  const candidates = [
    { userId: "u1", names: ["alice", "Mara"], label: "Mara" },
    { userId: "u2", names: ["bob", "Tobin"], label: "Tobin" },
    { userId: "u3", names: ["Sam", "Mara"], label: "Sam" },
  ];
  assert.deepEqual(logic.guessSpeaker("Alice", {}, candidates), { kind: "member", userId: "u1", label: "Mara" });
  assert.deepEqual(logic.guessSpeaker("tobin", {}, candidates), { kind: "member", userId: "u2", label: "Tobin" });
  // Two people answer to Mara: the GM is asked rather than guessing.
  assert.equal(logic.guessSpeaker("Mara", {}, candidates), null);
  assert.equal(logic.guessSpeaker("stranger", {}, candidates), null);
  const remembered = { stranger: { kind: "guest", label: "Uncle Ned" } };
  assert.deepEqual(logic.guessSpeaker("Stranger", remembered, candidates), { kind: "guest", label: "Uncle Ned" });
});

await test("pasted text is a transcript when its lines carry names and times, and notes otherwise", () => {
  const pasted = logic.parsePastedText("[00:00:05] GM: You reach the mill.\n00:01:10 Mara: I check the door.\nIt is locked.\n[1:02:03] Tobin: I knock.");
  assert.equal(pasted.kind, "transcript");
  assert.deepEqual(pasted.lines.map((line) => [line.speaker, line.offsetSeconds]), [["GM", 5], ["Mara", 70], ["Tobin", 3723]]);
  assert.equal(pasted.lines[1].text, "I check the door. It is locked.");
  const notes = logic.parsePastedText("Session 4\n\nThe party reached the mill at dusk.\nNote: Tobin owes Mara a favour.\n\nThey found the miller's ledger.");
  assert.equal(notes.kind, "notes");
  assert.equal(notes.lines.length, 3);
  assert.equal(notes.lines[1].text, "The party reached the mill at dusk. Note: Tobin owes Mara a favour.");
});

await test("a session is written up in 15-minute stretches, and a quiet one joins the next", () => {
  const lines = [];
  const say = (atSeconds, words = 30) => lines.push({ speaker: "GM", text: "word ".repeat(words).trim(), atSeconds });
  for (let minute = 0; minute < 14; minute += 1) say(minute * 60);
  say(16 * 60, 5); // a near-silent second stretch
  for (let minute = 31; minute < 44; minute += 1) say(minute * 60);
  const chunks = logic.chunkByTime(lines);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].fromSeconds, 0);
  assert.equal(chunks[1].fromSeconds, 15 * 60);
  assert.ok(chunks[1].lines.length === 14);
  assert.match(logic.plainBeat(chunks[0]), /^\(0:00 to 0:15\) GM: "word/);
  assert.ok(logic.nothingHappened("NOTHING."));
  assert.ok(!logic.nothingHappened("Nothing stirred in the mill until Mara knocked."));
  assert.ok(logic.isLikelyHallucination("Thank you for watching!", 2));
  assert.ok(!logic.isLikelyHallucination("Thank you, Tobin, that was brave.", 2));
});

await test("a zip's table of contents finds the tracks and leaves the rest", async () => {
  const zip = new JSZip();
  zip.file("1-alice.flac", new Uint8Array(100));
  zip.file("2-bob.ogg", new Uint8Array(50), { compression: "DEFLATE" });
  zip.file("info.txt", "Recorded by a bot");
  zip.file("__MACOSX/._1-alice.flac", new Uint8Array(4));
  const bytes = await zip.generateAsync({ type: "uint8array" });
  const tail = bytes.subarray(Math.max(0, bytes.length - 70_000));
  const directory = findDirectory(tail, bytes.length - tail.length);
  const entries = audioEntries(readDirectory(bytes.subarray(directory.offset, directory.offset + directory.bytes)), looksLikeAudioName);
  assert.deepEqual(entries.map((entry) => entry.name), ["1-alice.flac", "2-bob.ogg"]);
});

await test("a piece of a recording may be as big as a piece, and no bigger", () => {
  assert.equal(bodyLimitFor("/api/campaigns/abc/session-uploads/def/pieces"), 9 * 1024 * 1024);
  assert.ok(logic.UPLOAD_PIECE_BYTES < 9 * 1024 * 1024);
});

// ---------------------------------------------------------------- the job, end to end

function syllables(seconds, rate = 16_000, frequency = 220) {
  const out = new Float32Array(Math.round(seconds * rate));
  for (let index = 0; index < out.length; index += 1) {
    out[index] = 0.3 * Math.sin((2 * Math.PI * frequency * index) / rate) * (0.55 + 0.45 * Math.sin((2 * Math.PI * 4 * index) / rate));
  }
  return out;
}

function speechAt(totalSeconds, at, rate = 16_000) {
  const out = new Float32Array(totalSeconds * rate);
  for (const [from, seconds] of at) out.set(syllables(seconds, rate), from * rate);
  return out;
}

async function table({ human = false } = {}) {
  const world = await openWorld({ gameSettings: { ttsEnabled: false, ...(human ? { dmMode: "human" } : {}) } });
  const player = world.addUser("player");
  world.addHero({ user: world.owner, name: "Mara" });
  world.addHero({ user: player, name: "Tobin" });
  const model = await fakeModel();
  model.pointAt(world);
  const send = async (user, method, name, { body, raw, query = "", params = {} } = {}) => {
    world.signIn(user);
    const mod = await world.route(name);
    const init = { method, headers: {} };
    if (raw) {
      init.body = raw;
      init.headers["content-type"] = "application/octet-stream";
    } else if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers["content-type"] = "application/json";
    }
    const response = await mod[method](new Request(`http://test/${query}`, init), { params: Promise.resolve({ campaignId: world.campaignId, ...params }) });
    return { status: response.status, json: await response.json().catch(() => ({})) };
  };
  return { world, player, model, send };
}

async function settled(uploadId, ms = 60_000) {
  const until = Date.now() + ms;
  for (;;) {
    const upload = uploads.getUpload(uploadId);
    if (!upload || ["done", "failed", "cancelled"].includes(upload.status)) return upload;
    if (Date.now() > until) throw new Error(`upload still ${upload.status}/${upload.stage}`);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const sessionEvents = (campaignId) =>
  getDatabase()
    .prepare(`SELECT type, payload_json AS payload FROM campaign_events WHERE campaign_id = ? AND type IN ('session_started', 'session_ended') ORDER BY seq`)
    .all(campaignId)
    .map((row) => ({ type: row.type, ...JSON.parse(row.payload) }));

const storyLines = (campaignId) =>
  getDatabase().prepare(`SELECT author_type AS author, content FROM campaign_messages WHERE campaign_id = ? ORDER BY seq`).all(campaignId);

await test("a pasted transcript becomes a session: started and ended through the hold, its beats in the story, its lines in the transcript, and a bell", async () => {
  const t = await table({ human: true });
  t.model.script([reply({ text: "Mara and Tobin reached the old mill at dusk and found its door locked." })]);
  const playedAt = "2026-12-14T19:00:00.000Z";
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", {
    body: { kind: "paste", text: "[00:00:05] GM: You reach the mill.\n[00:01:00] Mara: I check the door.\n[00:02:00] Tobin: Locked. I knock.", playedAt },
  });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const done = await settled(created.json.upload.id);
  assert.equal(done.status, "done", done.error);
  assert.equal(done.sessionNumber, 1);
  const events = sessionEvents(t.world.campaignId);
  assert.deepEqual(events.map((event) => [event.type, event.number ?? null, event.source ?? null]), [["session_ended", 1, "upload"]]);
  assert.equal(events[0].at > Date.parse(playedAt), true, "it ends at the time it was played, not now");
  assert.ok(events[0].at < Date.parse(playedAt) + 10 * 60_000);
  const lines = storyLines(t.world.campaignId);
  assert.ok(lines.some((line) => line.author === "dm" && /old mill at dusk/.test(line.content)), JSON.stringify(lines));
  assert.ok(lines.some((line) => line.author === "system" && /Session 1 ends/.test(line.content)));
  const said = transcript.listSessionLines(t.world.campaignId, 1);
  assert.deepEqual(said.map((line) => line.speaker), ["GM", "Mara", "Tobin"]);
  // The live readers leave an uploaded session's lines out: its story is in.
  assert.equal(transcript.listTranscriptSince(t.world.campaignId, "2000-01-01T00:00:00Z").length, 0);
  assert.ok(sessionHoldOn(t.world.campaignId), "the table is between sessions after it, as after End session");
  assert.ok(listNotifications(t.world.owner.id).some((note) => note.kind === "session_upload_done" && /session 1/.test(note.body)));
});

await test("a GM's notes go in as written, with no model call", async () => {
  const t = await table({ human: true });
  t.model.script([]);
  const before = t.model.requests.length;
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", {
    body: { kind: "paste", text: "The party reached the mill at dusk.\n\nTobin bargained the miller down to ten silver." },
  });
  const done = await settled(created.json.upload.id);
  assert.equal(done.status, "done", done.error);
  const beats = storyLines(t.world.campaignId).filter((line) => line.author === "dm");
  assert.equal(beats.length, 1);
  assert.equal(beats[0].content, "The party reached the mill at dusk.\n\nTobin bargained the miller down to ten silver.");
  assert.equal(t.model.requests.length, before, "notes are the GM's own words");
});

await test("with no model to write it, the stretch's own lines stand in the story", async () => {
  const t = await table({ human: true });
  // Point the campaign at nothing that answers.
  campaigns.updateStorySettings(t.world.campaignId, { textProvider: "custom", customBaseUrl: "http://127.0.0.1:9/v1", customModel: "gone" });
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", {
    body: { kind: "paste", text: "GM: The bridge creaks.\nMara: I go first.\nTobin: I hold the rope." },
  });
  const done = await settled(created.json.upload.id, 120_000);
  assert.equal(done.status, "done", done.error);
  const beats = storyLines(t.world.campaignId).filter((line) => line.author === "dm");
  assert.equal(beats.length, 1);
  assert.match(beats[0].content, /Mara: "I go first\."/);
});

await test("a session open and played at the table ends first, as its own, and the upload follows it", async () => {
  const t = await table({ human: true });
  t.world.say("dm", "The rain keeps falling on the road to the mill.");
  const info = await t.send(t.world.owner, "GET", "campaigns/[campaignId]/session-uploads");
  assert.equal(info.json.nextSession, 2);
  assert.equal(info.json.endsOpenSession, 1);
  t.model.script([reply({ text: "The party crossed the river." })]);
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "paste", text: "GM: You cross the river.\nMara: Cold!\nTobin: Keep going." } });
  const done = await settled(created.json.upload.id);
  assert.equal(done.sessionNumber, 2);
  assert.deepEqual(sessionEvents(t.world.campaignId).map((event) => [event.type, event.number]), [["session_ended", 1], ["session_started", 2], ["session_ended", 2]]);
  // No "Previously, on..." for a session nobody sat through here.
  assert.ok(!storyLines(t.world.campaignId).some((line) => /Previously/.test(line.content)));
});

await test("a recording made in the page arrives in pieces, is transcribed, and its audio is gone afterwards", async () => {
  const t = await table({ human: true });
  t.model.script([reply({ text: "The party talked their way past the gate guard." })]);
  heard.length = 0;
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "record" } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const id = created.json.upload.id;
  const samples = speechAt(40, [[1, 4], [10, 3], [20, 6], [32, 5]]);
  const pcm = new Int16Array(samples.map((value) => Math.round(value * 0x7fff)));
  const bytes = new Uint8Array(pcm.buffer);
  const piece = 16_000 * 2 * 5;
  for (let offset = 0; offset < bytes.length; offset += piece) {
    const sent = await t.send(t.world.owner, "PUT", "campaigns/[campaignId]/session-uploads/[uploadId]/pieces", {
      raw: bytes.slice(offset, offset + piece),
      query: `?offset=${offset}`,
      params: { uploadId: id },
    });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
  }
  // A piece sent again after a dropped answer writes the same bytes once.
  const again = await t.send(t.world.owner, "PUT", "campaigns/[campaignId]/session-uploads/[uploadId]/pieces", { raw: bytes.slice(0, piece), query: "?offset=0", params: { uploadId: id } });
  assert.equal(again.json.received, bytes.length);
  // One that skips ahead is told where to carry on.
  const skipped = await t.send(t.world.owner, "PUT", "campaigns/[campaignId]/session-uploads/[uploadId]/pieces", { raw: bytes.slice(0, 10), query: `?offset=${bytes.length + 100}`, params: { uploadId: id } });
  assert.equal(skipped.status, 409);
  const finished = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads/[uploadId]", { body: { action: "finish" }, params: { uploadId: id } });
  assert.equal(finished.status, 200, JSON.stringify(finished.json));
  const done = await settled(id);
  assert.equal(done.status, "done", done.error);
  assert.equal(heard.length, 4, "each stretch of speech went to the speech service once; the silence did not");
  const lines = transcript.listSessionLines(t.world.campaignId, done.sessionNumber);
  assert.equal(lines.length, 4);
  assert.ok(lines.every((line) => line.speaker === "Speaker"), "one microphone: nobody is named until the GM says");
  const offsets = lines.map((line) => Math.round((Date.parse(line.startedAt) - Date.parse(done.playedAt)) / 1000));
  assert.deepEqual(offsets, [1, 10, 20, 32]);
  const { existsSync } = await import("node:fs");
  const { uploadFolder } = await import("../src/lib/session-upload/storage.ts");
  assert.ok(!existsSync(uploadFolder(id)), "the audio is deleted once transcribed");
  // The GM names a line by hand.
  const named = await t.send(t.world.owner, "PATCH", "campaigns/[campaignId]/session-uploads/[uploadId]/lines", { body: { ids: [lines[0].id], speaker: { label: "Tobin", userId: t.player.id } }, params: { uploadId: id } });
  assert.equal(named.json.changed, 1);
  assert.equal(transcript.listSessionLines(t.world.campaignId, done.sessionNumber)[0].speaker, "Tobin");
});

await test("a zip of one track per person is labelled from its names, the GM's answer is remembered, and the lines interleave by time", async () => {
  const t = await table({ human: true });
  t.model.script([reply({ text: "Mara questioned the miller while Tobin searched the loft." })]);
  // The owner is the GM seat at this table; the player is "Tobin".
  const playerName = t.player.username;
  const zip = new JSZip();
  zip.file(`1-${playerName}.wav`, encodeWav(speechAt(30, [[2, 3], [18, 3]]), 16_000));
  zip.file("2-uncle_ned.wav", encodeWav(speechAt(30, [[9, 3]]), 16_000), { compression: "DEFLATE" });
  const bytes = await zip.generateAsync({ type: "uint8array" });
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "upload", fileName: "session.zip", bytes: bytes.length } });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const id = created.json.upload.id;
  await t.send(t.world.owner, "PUT", "campaigns/[campaignId]/session-uploads/[uploadId]/pieces", { raw: bytes, query: "?offset=0", params: { uploadId: id } });
  await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads/[uploadId]", { body: { action: "finish" }, params: { uploadId: id } });
  const done = await settled(id);
  assert.equal(done.status, "done", done.error);
  const lines = transcript.listSessionLines(t.world.campaignId, done.sessionNumber);
  assert.deepEqual(lines.map((line) => line.speaker), ["Tobin", "uncle ned", "Tobin"]);
  assert.equal(lines[0].userId, t.player.id);
  // The GM says who Uncle Ned is: his lines change, and the next upload knows.
  const named = await t.send(t.world.owner, "PATCH", "campaigns/[campaignId]/session-uploads/[uploadId]", { body: { tracks: { "uncle ned": { kind: "guest", label: "Ned" } } }, params: { uploadId: id } });
  assert.equal(named.status, 200, JSON.stringify(named.json));
  assert.equal(transcript.listSessionLines(t.world.campaignId, done.sessionNumber)[1].speaker, "Ned");
  assert.deepEqual(uploads.rememberedSpeakers(t.world.campaignId)["uncle ned"], { kind: "guest", label: "Ned" });
});

await test("a job cut short by a restart carries on from its last stored stretch without writing a line twice", async () => {
  const t = await table({ human: true });
  t.model.script([reply({ text: "A short session." })]);
  heard.length = 0;
  const upload = uploads.createUpload({ campaignId: t.world.campaignId, createdBy: t.world.owner.id, kind: "record", status: "receiving", playedAt: new Date().toISOString(), attendees: [], files: [{ name: "Recording", stored: "recording.pcm", bytes: 0, track: "", seconds: null }] });
  const { writePiece } = await import("../src/lib/session-upload/storage.ts");
  const samples = speechAt(30, [[1, 3], [12, 3], [22, 3]]);
  const pcm = new Int16Array(samples.map((value) => Math.round(value * 0x7fff)));
  await writePiece(upload.id, "recording.pcm", 0, new Uint8Array(pcm.buffer));
  // The last process stored the first stretch's line and got 8 s in.
  transcript.insertUploadLines(t.world.campaignId, upload.id, [{ userId: "", speaker: "Speaker", track: "", text: "Before the restart.", startedAt: new Date(Date.parse(upload.playedAt) + 1000).toISOString(), endedAt: null }]);
  uploads.updateUpload(upload.id, { status: "working", stage: "transcribing", progress: { tracks: { "recording.pcm": 8 } } });
  kickUploadJobs();
  const done = await settled(upload.id);
  assert.equal(done.status, "done", done.error);
  assert.equal(heard.length, 2, "only the stretches after the stored one were sent");
  assert.equal(transcript.listSessionLines(t.world.campaignId, done.sessionNumber).length, 3);
});

await test("a session cut off while it was being written into the story carries on without a second start or a beat twice", async () => {
  const { addPlayedSession } = await import("../src/lib/session-upload/commit.ts");
  const t = await table({ human: true });
  const by = { id: t.world.owner.id, username: "gm" };
  const session = { playedAt: Date.now() - 3_600_000, endedAt: Date.now() - 600_000, beats: ["The party crossed the ford.", "They camped by the standing stones."], uploadId: "upload-x", attendees: [] };
  let kept = { started: false, written: 0 };
  // The server stops right after the first beat lands.
  await assert.rejects(
    addPlayedSession(t.world.campaignId, by, session, kept, (progress) => {
      kept = progress;
      if (progress.written === 1) throw new Error("the server stopped");
    }),
  );
  assert.deepEqual(kept, { started: true, written: 1 });
  const number = await addPlayedSession(t.world.campaignId, by, session, kept, (progress) => (kept = progress));
  assert.equal(number, 1);
  const beats = storyLines(t.world.campaignId).filter((line) => line.author === "dm").map((line) => line.content);
  assert.deepEqual(beats, session.beats);
  assert.deepEqual(sessionEvents(t.world.campaignId).map((event) => event.type), ["session_ended"]);
});

await test("a speaker separator, when one is registered, names a one-microphone recording's voices before the story is written", async () => {
  // The seam workstream N2 plugs into (src/lib/session-upload/separation.ts).
  const { registerSpeakerSeparator } = await import("../src/lib/session-upload/separation.ts");
  const seen = [];
  registerSpeakerSeparator({
    ready: () => true,
    separate: async (input) => {
      const { existsSync } = await import("node:fs");
      seen.push({ audio: existsSync(input.audioPath), lines: input.lines.length });
      return new Map(input.lines.map((line, index) => [line.id, { label: `Speaker ${(index % 2) + 1}` }]));
    },
  });
  try {
    const t = await table({ human: true });
    t.model.script([reply({ text: "Two voices argued at the gate." })]);
    const upload = uploads.createUpload({ campaignId: t.world.campaignId, createdBy: t.world.owner.id, kind: "record", status: "queued", playedAt: new Date().toISOString(), attendees: [], files: [{ name: "Recording", stored: "recording.pcm", bytes: 0, track: "", seconds: null }] });
    const { writePiece } = await import("../src/lib/session-upload/storage.ts");
    const samples = speechAt(20, [[1, 3], [10, 3]]);
    const pcm = new Int16Array(samples.map((value) => Math.round(value * 0x7fff)));
    await writePiece(upload.id, "recording.pcm", 0, new Uint8Array(pcm.buffer));
    kickUploadJobs();
    const done = await settled(upload.id);
    assert.equal(done.status, "done", done.error);
    assert.deepEqual(seen, [{ audio: true, lines: 2 }], "the separator ran once, with the audio still on disk");
    assert.deepEqual(transcript.listSessionLines(t.world.campaignId, done.sessionNumber).map((line) => line.speaker), ["Speaker 1", "Speaker 2"]);
  } finally {
    registerSpeakerSeparator(undefined);
  }
});

await test("a cancelled upload leaves nothing behind: no lines, no audio, no session", async () => {
  const t = await table({ human: true });
  const created = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "record" } });
  const id = created.json.upload.id;
  const samples = speechAt(5, [[1, 2]]);
  const pcm = new Int16Array(samples.map((value) => Math.round(value * 0x7fff)));
  await t.send(t.world.owner, "PUT", "campaigns/[campaignId]/session-uploads/[uploadId]/pieces", { raw: new Uint8Array(pcm.buffer), query: "?offset=0", params: { uploadId: id } });
  const cancelled = await t.send(t.world.owner, "POST", "campaigns/[campaignId]/session-uploads/[uploadId]", { body: { action: "cancel" }, params: { uploadId: id } });
  assert.equal(cancelled.json.upload.status, "cancelled");
  assert.equal(transcript.countUploadLines(id), 0);
  assert.equal(sessionEvents(t.world.campaignId).length, 0);
  const removed = await t.send(t.world.owner, "DELETE", "campaigns/[campaignId]/session-uploads/[uploadId]", { params: { uploadId: id } });
  assert.equal(removed.status, 200);
  assert.equal(uploads.getUpload(id), null);
});

await test("only the GM (or the lead where the AI runs the story) may add a session; a player is refused", async () => {
  const human = await table({ human: true });
  const refused = await human.send(human.player, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "paste", text: "GM: Hello." } });
  assert.equal(refused.status, 403);
  const listed = await human.send(human.player, "GET", "campaigns/[campaignId]/session-uploads");
  assert.equal(listed.status, 403);
  const ai = await table();
  ai.model.script([reply({ text: "They rested." })]);
  const lead = await ai.send(ai.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "paste", text: "GM: You rest.\nMara: Finally.\nTobin: Snoring." } });
  assert.equal(lead.status, 201, JSON.stringify(lead.json));
  await settled(lead.json.upload.id);
  const bad = await ai.send(ai.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "upload", fileName: "notes.pdf", bytes: 10 } });
  assert.equal(bad.status, 400);
  const huge = await ai.send(ai.world.owner, "POST", "campaigns/[campaignId]/session-uploads", { body: { kind: "upload", fileName: "long.wav", bytes: 3 * 1024 ** 3 } });
  assert.equal(huge.status, 413);
  void endSession;
});

whisper.close();
finish();
