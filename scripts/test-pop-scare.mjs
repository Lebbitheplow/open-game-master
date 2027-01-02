// The pop scare: a picture that lands on every screen at once
// (src/lib/dm/scare-logic.ts). Here, offline, with the scripted fake agent
// (HARNESS_FAKE) as the picture backend:
//
// - the picture tool a Game Master model is shown has no scare words at
//   any table: the server makes the scare from a picture and a startling
//   sting in the same turn (issue 1343);
// - a family table plays none, whatever its switch says;
// - a scare's request shows no placeholder under its passage, lands as one
//   `scare` event that is never replayed, after the picture is stored, and
//   carries its sound only at a table that plays sounds;
// - a second scare inside the spacing is an ordinary picture, and the sting
//   that would have made it one plays as a sting;
// - a scare that reaches a screen late is history, not a moment;
// - where a picture can be changed (the OpenAI backend, here a stand-in
//   server), a scare turns the scene's last picture of the same place into
//   the frightening one, naming the picture it turns from; an endpoint with
//   no edit door, or no earlier picture there, gets the one still instead;
// - on ComfyUI (a stand-in here) any model turns it, repainting one region
//   of the picture the table saw from the scare picture's own description.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import zlib from "node:zlib";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-pop-scare-"));
const scriptFile = path.join(dir, "fake-script.json");
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.HARNESS_FAKE = "1";
process.env.HARNESS_FAKE_SCRIPT = scriptFile;
fs.writeFileSync(scriptFile, JSON.stringify([[{ paint: [48, 32] }, { text: "done" }]]));
// Pictures land in <cwd>/public/generated.
const home = process.cwd();
process.chdir(dir);
register("./lib/register-alias.mjs", new URL(`file://${path.join(home, "scripts", "x.mjs")}`));

const { scaresOn, scareReady, scareFresh, swapPrompt, repaintPrompt, calmPicture, CALM_LOOKBACK, SCARE_COOLDOWN_MS, SCARE_FRESH_MS } = await import("../src/lib/dm/scare-logic.ts");
const { generateImageTool, imageToolArgsSchema } = await import("../src/lib/image-tool.ts");
const { cueById } = await import("../src/lib/ambience/catalog.ts");
const { isStartleSting } = await import("../src/lib/dm/scare.ts");
const { scenePictureSlot } = await import("../src/app/campaigns/[campaignId]/mediaSlot.ts");
const { DEFAULT_STORY_SETTINGS } = await import("../src/lib/defaults.ts");

// ---- the gates, pure ----
{
  assert.equal(DEFAULT_STORY_SETTINGS.popScares, false, "a new campaign plays no scares until it asks");
  const on = { imageGenerationEnabled: true, popScares: true };
  assert.equal(scaresOn(on, "standard"), true);
  assert.equal(scaresOn(on, "mature"), true);
  assert.equal(scaresOn(on, undefined), true);
  assert.equal(scaresOn(on, "family"), false, "a family table plays none");
  assert.equal(scaresOn({ ...on, popScares: false }, "standard"), false);
  assert.equal(scaresOn({ ...on, imageGenerationEnabled: false }, "standard"), false, "no pictures, no scares");

  assert.equal(scareReady(undefined, 1_000), true);
  assert.equal(scareReady(1_000, 1_000 + SCARE_COOLDOWN_MS - 1), false);
  assert.equal(scareReady(1_000, 1_000 + SCARE_COOLDOWN_MS), true);

  assert.equal(scareFresh(5_000, 5_000 + SCARE_FRESH_MS), true);
  assert.equal(scareFresh(5_000, 5_001 + SCARE_FRESH_MS), false, "late is history");
  // A screen whose clock runs a little behind the server's still plays it.
  assert.equal(scareFresh(5_000, 4_000), true);
  assert.equal(scareFresh(5_000 + SCARE_FRESH_MS + 1, 0), false);

  // The sounds of something suddenly there, every one a sting the catalog
  // has; weather and doors are not.
  for (const cueId of ["scream", "scream_close", "roar"]) {
    assert.equal(cueById(cueId)?.startle, true, cueId);
    assert.equal(isStartleSting(cueId), true);
  }
  assert.equal(isStartleSting("no_such_cue"), false);
  for (const cueId of ["thunder", "door_slam", "bell", "heal"]) {
    assert.equal(isStartleSting(cueId), false, cueId);
  }

  // The picture a changing scare turns from: the newest earlier picture,
  // only since the party came to where it is, only recent.
  const said = (createdAt, url) => ({ createdAt, generatedImage: url ? { url } : undefined });
  const lines = [said("2026-12-11T10:05:00Z"), said("2026-12-11T10:04:00Z", "/generated/a.png"), said("2026-12-11T10:03:00Z", "/generated/b.png")];
  assert.equal(calmPicture(lines, "2026-12-11T10:00:00Z")?.url, "/generated/a.png");
  assert.equal(calmPicture(lines, null)?.url, "/generated/a.png", "a table with no place has one scene");
  assert.equal(calmPicture(lines, "2026-12-11T10:04:30Z"), null, "the last picture is of where they were before");
  const long = [...Array(CALM_LOOKBACK).fill(said("2026-12-11T10:05:00Z")), said("2026-12-11T10:04:00Z", "/generated/old.png")];
  assert.equal(calmPicture(long, null), null, "too long ago to remember");
}

// ---- the tool: one picture tool, no scare words, at every table ----
{
  const plain = generateImageTool.function.parameters.properties;
  assert.deepEqual(Object.keys(plain).sort(), ["characterIds", "prompt", "reason"], "a scare costs a model's window nothing");
  assert.doesNotMatch(JSON.stringify(generateImageTool), /scare/i);
  assert.match(swapPrompt("a face in the water"), /^Keep this exact picture.*a face in the water$/);
  // A ComfyUI repaint is told the whole scene, the picture's own words first,
  // so a hero standing where the scare goes is painted again, not over.
  assert.equal(repaintPrompt("Kell leans on the ferry rail, lantern light.", "a face bursts up out of the water"), "Kell leans on the ferry rail, lantern light. a face bursts up out of the water");
  assert.equal(repaintPrompt("", " a face "), "a face", "a picture hung by hand may have no words of its own");
  // The console's form still sends them.
  assert.equal(imageToolArgsSchema.parse({ prompt: "x" }).scare, undefined, "not a scare unless asked");
  assert.deepEqual(imageToolArgsSchema.parse({ prompt: "x", scare: true, sting: "scream" }), { prompt: "x", scare: true, sting: "scream" });
}

// ---- the read of a model's turn for a scare (scare-judge.ts) ----
{
  const { parseScareReading, fightBegan, scareReadMessages, SCARE_PROMPT_START } = await import("../src/lib/dm/scare-judge.ts");
  const sounds = ["scream", "scream_close", "roar"];
  assert.deepEqual(parseScareReading('<think>hm</think>{"scare":true,"sound":"roar","picture":"A hag rises."}', sounds), { scare: true, sound: "roar", picture: "A hag rises." });
  assert.equal(parseScareReading('{"scare":true,"sound":"kazoo","picture":"x"}', sounds).sound, "scream", "a sound the catalog lacks is the first startling one");
  assert.equal(parseScareReading('{"sound":"roar"}', sounds), null, "no verdict, no reading");
  assert.equal(parseScareReading("no", sounds), null);
  // A fight the turn began is told to the reader; one the server refused,
  // or another call, is not.
  const began = fightBegan([
    { name: "start_encounter", args: { enemies: [{ monster: "sea-hag" }, { monster: "ghoul", name: "The Drowned Man" }], ambush: "enemies", summary: "It rises from the river." }, result: { ok: true } },
    { name: "start_encounter", args: { enemies: [{ monster: "dragon" }] }, result: { error: "Too strong for this party." } },
    { name: "add_enemies", args: { enemies: [{ monster: "skeleton" }] }, result: { ok: true } },
    { name: "move_party", args: { to: "the dock" }, result: { ok: true } },
  ]);
  assert.equal(began, "A fight began in this turn against sea-hag, The Drowned Man (they jumped the characters): It rises from the river.\nMore joined the fight in this turn against skeleton");
  assert.equal(fightBegan([{ name: "attack", args: {}, result: { ok: true } }]), "");
  const [system, user] = scareReadMessages("[roll:abc]\n\nThe water heaves.", "a hag at the rail", sounds, began);
  assert.ok(system.content.startsWith(SCARE_PROMPT_START));
  assert.doesNotMatch(user.content, /\[roll:/, "the transcript's markup is not the story");
  assert.match(user.content, /The water heaves\.[^]*a hag at the rail[^]*A fight began in this turn against sea-hag/);
}

// ---- the console's Illustrate form: the scare fields only where they matter ----
{
  const { STORY_ADJUDICATIONS } = await import("../src/lib/dm/catalog-world.ts");
  const fields = Object.fromEntries(STORY_ADJUDICATIONS.find((entry) => entry.name === "generate_image").fields.map((field) => [field.name, field]));
  for (const name of ["scare", "sting"]) {
    assert.equal(fields[name].variant, "popScares", `${name}: only at a table that plays scares`);
    assert.equal(fields[name].host?.feature, "popScares", `${name}: only on a host that reads it`);
  }
  assert.deepEqual(fields.sting.onlyWhen, { field: "scare", equals: ["true"] }, "the sound only with a scare ticked");
  assert.equal(fields.calm, undefined, "the calm view is the scene's own last picture");
}

// ---- the placeholder: a scare on its way shows nothing ----
{
  const at = new Date().toISOString();
  const waiting = { createdAt: at, imageRequest: { needed: true, prompt: "x" } };
  assert.ok(scenePictureSlot(waiting, undefined), "an ordinary picture says it is coming");
  assert.equal(scenePictureSlot({ ...waiting, imageRequest: { ...waiting.imageRequest, scare: {} } }, undefined), null);
  assert.equal(
    scenePictureSlot({ ...waiting, imageRequest: { ...waiting.imageRequest, scare: {} } }, { kind: "image", state: "generating", startedAt: at }),
    null,
    "nor while it paints",
  );
  const failed = { createdAt: at, imageRequest: { needed: false, prompt: "x", scare: {}, failed: "The backend is away." } };
  assert.equal(scenePictureSlot(failed, undefined)?.status?.state, "failed", "a scare that could not be painted still says so");
}

// ---- a table ----
const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, allocateSeq, updateStorySettings, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage, getCampaignMessage, setMessageGeneratedImage } = await import("../src/lib/db/messages.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { handleGenerateImage } = await import("../src/lib/dm/images.ts");
const { handlePlaySting } = await import("../src/lib/dm/ambience-tools.ts");
const { scareForRequest, publishScare, takeStartleSting } = await import("../src/lib/dm/scare.ts");
const { subscribe, listEventsSince } = await import("../src/lib/events.ts");
const { enqueueMediaJob } = await import("../src/lib/media-queue.ts");
const { imageVariantsSettled } = await import("../src/lib/image-variants.ts");

// Everything already on the picture queue has run.
const queueDrained = () => enqueueMediaJob(`drain ${Math.random()}`, async () => {});

try {
  saveGlobalConfig({
    harness: { id: "codex", images: "native", imagesVerifiedAt: new Date().toISOString() },
    text: { provider: "harness" },
    images: { defaultBackend: "harness" },
  });
  const lead = createUser("rowan", "x");
  const made = createCampaign(lead.id, {
    title: "The House on Vane Street",
    description: "",
    theme: "horror",
    maxPlayers: 4,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { tableLanguage: "english" },
  });
  const set = (story, game = {}) => {
    updateStorySettings(made.id, story);
    updateGameSettings(made.id, game);
    return getCampaignById(made.id);
  };
  const narrate = () =>
    insertCampaignMessage({ campaignId: made.id, seq: allocateSeq(made.id), authorType: "dm", content: "The corridor is empty.", speech: [] });
  const seen = [];
  const stop = subscribe(made.id, (chunk) => {
    const type = /event: (\S+)/.exec(chunk)?.[1];
    if (type) seen.push({ type, data: JSON.parse(/data: (.*)/.exec(chunk)?.[1] ?? "{}") });
  });
  const scares = () => seen.filter((event) => event.type === "scare");

  // Off, which is how every table starts: refused at the console, and an
  // AI's request is an ordinary picture.
  let campaign = set({});
  assert.equal(campaign.settings.imageBackend, "harness");
  assert.equal(campaign.settings.popScares, false);
  narrate();
  const refused = handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the glass", scare: true }));
  assert.match(refused.error, /Pop scares are off/);
  assert.equal(scareForRequest(campaign, { scare: true }), undefined);

  // A family table, switch or no switch.
  campaign = set({ popScares: true }, { safety: { ...campaign.gameSettings.safety, boundaries: "family" } });
  assert.equal(campaign.settings.popScares, true, "the switch is kept");
  assert.match(handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the glass", scare: true })).error, /family table/);
  assert.equal(scareForRequest(campaign, { scare: true }), undefined);

  // ---- a Game Master model's scare: a picture and a startling sting ----
  campaign = set({}, { ambienceEnabled: true, safety: { ...campaign.gameSettings.safety, boundaries: "standard" } });
  const aiTurn = (id, imageArgs) => ({ id, actor: "ai", createdAt: new Date().toISOString(), imageArgs });
  const stings = () => seen.filter((event) => event.type === "ambience_sting");
  {
    // The picture held on the turn, the scream sent with it: the scream is
    // the scare's, and plays when the picture lands, not now.
    seen.length = 0;
    const turn = aiTurn("t-model", { prompt: "a face at the glass" });
    const played = handlePlaySting(campaign, JSON.stringify({ cue: "scream" }), turn, (cueId) => takeStartleSting(campaign, turn, cueId));
    assert.deepEqual(played, { ok: true, played: "Scream" }, "the model hears it played, as any sting");
    assert.equal(stings().length, 0, "not now: with the picture");
    assert.deepEqual(turn.imageArgs, { prompt: "a face at the glass", scare: true, sting: "scream" });
    // A second startling sting in that turn is only a sting.
    assert.equal(takeStartleSting(campaign, turn, "roar"), false);
    // Not every sting startles, a person's turn is theirs to run, and a turn
    // with no picture has nothing to land.
    assert.equal(takeStartleSting(campaign, aiTurn("t2", { prompt: "the stair" }), "thunder"), false);
    assert.equal(takeStartleSting(campaign, { id: "t3", actor: "human_dm", imageArgs: { prompt: "x" } }, "scream"), false);
    assert.equal(takeStartleSting(campaign, aiTurn("t4", null), "scream"), false);
    // Sounds off: there was no sting to take.
    campaign = set({}, { ambienceEnabled: false });
    assert.equal(takeStartleSting(campaign, aiTurn("t5", { prompt: "x" }), "scream"), false);
    campaign = set({}, { ambienceEnabled: true });
  }
  {
    // A connected agent program asks for the picture first and screams
    // after, in two calls: the picture waiting on the queue becomes the
    // scare, with that sound.
    const passage = narrate();
    seen.length = 0;
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a hand on the window" }), "t-agent").ok, true);
    assert.equal(takeStartleSting(campaign, aiTurn("t-other", null), "roar"), false, "another turn's sting is not this picture's");
    assert.equal(takeStartleSting(campaign, aiTurn("t-agent", null), "roar"), true);
    assert.deepEqual(getCampaignMessage(passage.id).imageRequest.scare, { sting: "roar" });
    await queueDrained();
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.sting, "roar");
    assert.equal(scares()[0].data.url, getCampaignMessage(passage.id).generatedImage.url);
    // Inside the spacing now: the next picture and scream are a picture and
    // a scream.
    const turn = aiTurn("t-soon", { prompt: "the hand again" });
    assert.equal(takeStartleSting(campaign, turn, "scream"), false);
    assert.equal(turn.imageArgs.scare, undefined);
  }

  // ---- the console: a person ticks the scare ----
  // On, at a table that plays sounds: the scare lands once, with its sound,
  // after the picture is stored. Spaced by nothing but the person.
  const passage = narrate();
  seen.length = 0;
  const asked = handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the glass", scare: true, sting: "scream" }));
  assert.equal(asked.ok, true, JSON.stringify(asked));
  assert.deepEqual(getCampaignMessage(passage.id).imageRequest.scare, { sting: "scream" });
  await queueDrained();
  const stored = getCampaignMessage(passage.id).generatedImage;
  assert.ok(stored?.url, "the picture is under its passage like any other");
  assert.equal(scares().length, 1);
  assert.equal(scares()[0].data.url, stored.url);
  assert.equal(scares()[0].data.sting, "scream");
  assert.equal(scares()[0].data.messageId, passage.id);
  const order = seen.map((event) => event.type);
  assert.ok(order.indexOf("image_ready") >= 0 && order.indexOf("image_ready") < order.indexOf("scare"), "the picture is in the transcript before it jumps");
  // Never replayed: a seat that reconnects finds the picture, not the jump.
  const kept = listEventsSince(made.id, 0).map((event) => event.type);
  assert.ok(kept.includes("image_ready") && !kept.includes("scare"), "a scare is not kept for later");

  // An AI's second scare inside the spacing is an ordinary picture; a sound
  // the catalog does not have, or a table with sounds off, costs nothing.
  assert.equal(scareForRequest(campaign, { scare: true, sting: "scream" }), undefined, "one just landed");
  assert.deepEqual(scareForRequest(campaign, { scare: true, sting: "kazoo" }, { spaced: false }), {});
  // A person's at the console stays as silent as they left it.
  assert.deepEqual(scareForRequest(campaign, { scare: true }, { spaced: false }), {});
  campaign = set({}, { ambienceEnabled: false });
  assert.deepEqual(scareForRequest(campaign, { scare: true, sting: "scream" }, { spaced: false }), {});
  assert.equal(scareForRequest(campaign, { scare: false }, { spaced: false }), undefined, "not asked, not a scare");

  // An ordinary picture at the same table is no scare.
  const quiet = narrate();
  seen.length = 0;
  assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "the empty corridor" })).ok, true);
  await queueDrained();
  assert.ok(getCampaignMessage(quiet.id).generatedImage?.url);
  assert.equal(scares().length, 0);

  // A table that switches scares off while one paints gets its picture
  // quietly: it said it wants none.
  const switched = narrate();
  seen.length = 0;
  assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the glass", scare: true })).ok, true);
  set({ popScares: false });
  await queueDrained();
  assert.ok(getCampaignMessage(switched.id).generatedImage?.url, "the picture is still painted");
  assert.equal(scares().length, 0, "switched off while it painted, so nothing jumps");
  // One a person hung on the passage meanwhile landed as the scare (the
  // message image route does that), so the queue's picture does not jump a
  // second time.
  campaign = set({ popScares: true });
  const hungOver = narrate();
  seen.length = 0;
  assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the glass", scare: true })).ok, true);
  const own = { ...getCampaignMessage(switched.id).generatedImage, id: "hung-by-hand" };
  setMessageGeneratedImage(hungOver.id, own);
  publishScare(campaign.id, hungOver.id, own, {});
  await queueDrained();
  assert.equal(scares().length, 1, "one scare, the person's");

  // ---- a scare that changes, on a stand-in for the OpenAI images API ----
  const png = (shade) => {
    const chunk = (type, data) => {
      const body = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(body.length + 8);
      out.writeUInt32BE(data.length, 0);
      body.copy(out, 4);
      out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(8, 0);
    head.writeUInt32BE(8, 4);
    head.set([8, 0, 0, 0, 0], 8);
    const rows = Buffer.concat(Array.from({ length: 8 }, () => Buffer.from([0, ...Array(8).fill(shade)])));
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
  };
  const calls = [];
  let editDoor = true;
  const api = http.createServer((request, response) => {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => {
      const body = Buffer.concat(parts);
      calls.push({ path: request.url, type: request.headers["content-type"] ?? "", body });
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/v1/images/edits" && !editDoor) {
        response.statusCode = 404;
        response.end(JSON.stringify({ error: { message: "Not found" } }));
        return;
      }
      response.end(JSON.stringify({ data: [{ b64_json: png(request.url === "/v1/images/edits" ? 200 : 40).toString("base64") }] }));
    });
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  try {
    saveGlobalConfig({
      images: { defaultBackend: "openai", openaiBaseUrl: `http://127.0.0.1:${api.address().port}/v1`, openaiApiKey: "sk-not-real", openaiModel: "painter" },
    });
    campaign = set({ imageBackend: "openai" });
    const { imageEditsReady } = await import("../src/lib/image-generate.ts");
    assert.equal(imageEditsReady(campaign.settings), true);
    upsertCurrentLocation({ campaignId: made.id, name: "The Ferry", followers: false });
    await new Promise((resolve) => setTimeout(resolve, 5));
    // The scene's picture, painted and looked at like any other.
    const before = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "still black water beside the ferry" })).ok, true);
    await queueDrained();
    const calmShown = getCampaignMessage(before.id).generatedImage;
    assert.ok(calmShown?.url);
    calls.length = 0;
    seen.length = 0;
    const turning = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a pale face surging up out of the water", scare: true })).ok, true);
    await queueDrained();
    assert.deepEqual(calls.map((call) => call.path), ["/v1/images/edits"], "the scene's picture is changed, not a new one painted");
    assert.match(calls[0].type, /^multipart\/form-data/);
    const sent = calls[0].body.toString("latin1");
    assert.match(sent, /name="image\[\]"/, "the scene's picture goes with the request");
    assert.match(sent, /Keep this exact picture[^]*a pale face surging/);
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.from, calmShown.url, "the scare names the picture it turns from");
    const after = getCampaignMessage(turning.id).generatedImage;
    assert.equal(scares()[0].data.url, after.url, "and the passage keeps the one it turned into");
    assert.notEqual(after.url, calmShown.url);
    assert.equal(getCampaignMessage(before.id).generatedImage.url, calmShown.url, "the earlier passage keeps its own picture");
    // The passage's own picture comes a moment after the scare, not before.
    assert.equal(seen.filter((event) => event.type === "image_ready").length, 0);
    await new Promise((resolve) => setTimeout(resolve, 1_700));
    assert.equal(seen.filter((event) => event.type === "image_ready").at(-1).data.image.url, after.url);

    // Somewhere else: nothing to turn, one still painted from words.
    await new Promise((resolve) => setTimeout(resolve, 5));
    upsertCurrentLocation({ campaignId: made.id, name: "The Road", followers: false });
    calls.length = 0;
    seen.length = 0;
    narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a figure on the road", scare: true })).ok, true);
    await queueDrained();
    assert.deepEqual(calls.map((call) => call.path), ["/v1/images/generations"]);
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.from, undefined, "one still, no turn");

    // Scares switched off while it changes: the picture under the passage
    // still turns, and nothing jumps.
    seen.length = 0;
    const quietTurn = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the rail", scare: true })).ok, true);
    set({ popScares: false });
    await queueDrained();
    assert.equal(scares().length, 0, "switched off meanwhile, so nothing jumps");
    const turnedQuietly = getCampaignMessage(quietTurn.id).generatedImage;
    assert.equal(seen.filter((event) => event.type === "image_ready").at(-1).data.image.url, turnedQuietly.url, "the passage shows the picture it turned into");
    campaign = set({ popScares: true });

    // An endpoint with no edit door: the one still, painted from the words.
    editDoor = false;
    calls.length = 0;
    seen.length = 0;
    const single = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a hand on the rail", scare: true })).ok, true);
    await queueDrained();
    assert.deepEqual(calls.map((call) => call.path), ["/v1/images/edits", "/v1/images/generations"]);
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.from, undefined, "one still, no turn");
    assert.equal(scares()[0].data.url, getCampaignMessage(single.id).generatedImage.url);
    assert.equal(imageEditsReady(campaign.settings), false, "and the edit door is not asked of this server again");
  } finally {
    await new Promise((resolve) => api.close(resolve));
  }

  // ---- a scare that changes, on a stand-in ComfyUI (issue 1343) ----
  // Any model turns a picture: the scene's picture goes up with the region's
  // mask, and the graph repaints that region from the scare picture's own
  // description, not an instruction.
  const comfyCalls = [];
  const comfy = http.createServer((request, response) => {
    const parts = [];
    request.on("data", (part) => parts.push(part));
    request.on("end", () => {
      const body = Buffer.concat(parts);
      const route = new URL(request.url, "http://comfy").pathname;
      comfyCalls.push({ route, body });
      const reply = (value) => {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(value));
      };
      if (route === "/system_stats") return reply({ system: {} });
      if (route === "/object_info/CheckpointLoaderSimple") return reply({ CheckpointLoaderSimple: { input: { required: { ckpt_name: [["model.safetensors"]] } } } });
      if (route.startsWith("/object_info/")) return reply({});
      if (route === "/upload/image") return reply({ name: /filename="([^"]+)"/.exec(body.toString("latin1"))[1], subfolder: "", type: "input" });
      if (route === "/prompt") return reply({ prompt_id: `job-${comfyCalls.length}` });
      if (route.startsWith("/history/")) {
        const job = route.slice("/history/".length);
        return reply({ [job]: { status: { completed: true }, outputs: { 9: { images: [{ filename: "out.png", subfolder: "", type: "output" }] } } } });
      }
      if (route === "/view") {
        response.setHeader("Content-Type", "image/png");
        return response.end(png(Math.min(250, comfyCalls.filter((call) => call.route === "/prompt").length * 50)));
      }
      response.statusCode = 404;
      response.end();
    });
  });
  await new Promise((resolve) => comfy.listen(0, "127.0.0.1", resolve));
  try {
    // ComfyUI's address is the server's alone (db/settings.ts serverBackend).
    saveGlobalConfig({ images: { defaultBackend: "comfyui", comfyWorkflowPreset: "checkpoint", comfyUrl: `http://127.0.0.1:${comfy.address().port}` } });
    campaign = set({ imageBackend: "comfyui", comfyCheckpoint: "model.safetensors" });
    assert.equal(campaign.settings.comfyUrl, `http://127.0.0.1:${comfy.address().port}`, "the stand-in, not a real ComfyUI");
    const { imageEditsReady } = await import("../src/lib/image-generate.ts");
    assert.equal(imageEditsReady(campaign.settings), true, "any model can turn a picture");
    upsertCurrentLocation({ campaignId: made.id, name: "The Crypt", followers: false });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const before = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "an empty crypt corridor" })).ok, true);
    await queueDrained();
    const calmShown = getCampaignMessage(before.id).generatedImage;
    assert.ok(calmShown?.url);
    comfyCalls.length = 0;
    seen.length = 0;
    const turning = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a corpse lunging down the corridor", scare: true })).ok, true);
    await queueDrained();
    const uploaded = comfyCalls.filter((call) => call.route === "/upload/image");
    assert.equal(uploaded.length, 2, "the scene's picture and the region's mask");
    const shown = fs.readFileSync(path.join(dir, "public", calmShown.url));
    assert.ok(uploaded[0].body.includes(shown), "the picture sent is the one the table saw");
    const graph = JSON.parse(comfyCalls.find((call) => call.route === "/prompt").body).prompt;
    const nodes = Object.values(graph);
    assert.ok(nodes.some((node) => node.class_type === "SetLatentNoiseMask"), "only the region is repainted");
    const text = JSON.stringify(graph);
    assert.match(text, /an empty crypt corridor[^"]*\. a corpse lunging down the corridor/, "the scene's own words, then the scare's");
    assert.doesNotMatch(text, /Keep this exact picture/, "a repaint is given the picture's description, not an instruction");
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.from, calmShown.url, "the scare turns the picture the table saw");
    assert.equal(scares()[0].data.url, getCampaignMessage(turning.id).generatedImage.url);
    assert.notEqual(scares()[0].data.url, calmShown.url);
  } finally {
    await new Promise((resolve) => comfy.close(resolve));
  }
  stop();
  console.log("pop scare: ok");
} finally {
  await imageVariantsSettled();
  process.chdir(home);
  removeTempDir(dir);
}
