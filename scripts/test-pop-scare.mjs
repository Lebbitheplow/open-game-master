// The pop scare: a picture the Game Master asks to land on every screen at
// once (src/lib/dm/scare-logic.ts). Here, offline, with the scripted fake
// agent (HARNESS_FAKE) as the picture backend:
//
// - a table that never switched scares on is never shown the tool's scare
//   fields, and a scare asked for anyway is painted as an ordinary picture;
// - a family table plays none, whatever its switch says;
// - a scare's request shows no placeholder under its passage, lands as one
//   `scare` event that is never replayed, after the picture is stored, and
//   carries its sound only at a table that plays sounds;
// - a second scare inside the spacing is an ordinary picture;
// - a scare that reaches a screen late is history, not a moment;
// - where a picture can be changed (the OpenAI backend, here a stand-in
//   server), a scare given a calm view hangs that first as an ordinary
//   picture and then lands the edit of it, naming the picture it turns
//   from; an endpoint with no edit door gets the one still instead.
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

const { scaresOn, scareReady, scareFresh, swapPrompt, defaultScareSting, SCARE_COOLDOWN_MS, SCARE_FRESH_MS } = await import("../src/lib/dm/scare-logic.ts");
const { generateImageTool, scareImageTool, swapImageTool, imageToolArgsSchema, parseGenerateImageToolCall } = await import("../src/lib/image-tool.ts");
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

  // The close scream where this install has its file; the far scream it was
  // cut from where it does not (an app's sound pack from before it).
  assert.equal(defaultScareSting(() => true), "scream_close");
  assert.equal(defaultScareSting((cueId) => cueId === "scream"), "scream");
}

// ---- the tool: the scare fields are only on the scare table's copy ----
{
  const plain = generateImageTool.function.parameters.properties;
  assert.ok(!("scare" in plain) && !("sting" in plain), "a table without scares pays for none of their words");
  const scare = scareImageTool.function.parameters.properties;
  assert.equal(scare.scare.type, "boolean");
  assert.ok(scare.sting.enum.includes("scream"));
  assert.equal(scare.prompt, plain.prompt, "the same picture tool otherwise");
  assert.equal(scareImageTool.function.name, "generate_image");
  // The calm view is on the copy for a table whose backend changes pictures.
  assert.ok(!("calm" in scare) && !("calm" in plain));
  const swap = swapImageTool.function.parameters.properties;
  assert.equal(swap.calm.type, "string");
  assert.equal(swap.scare, scare.scare);
  assert.match(swapPrompt("a face in the water"), /^Keep this exact picture.*a face in the water$/);

  assert.equal(imageToolArgsSchema.parse({ prompt: "x" }).scare, undefined, "not a scare unless asked");
  const parsed = parseGenerateImageToolCall([
    { function: { name: "generate_image", arguments: JSON.stringify({ prompt: "a face at the glass", scare: true, sting: "scream" }) } },
  ]);
  assert.deepEqual(parsed, { prompt: "a face at the glass", scare: true, sting: "scream" });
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
  assert.equal(fields.calm.variant, "popScares");
  assert.equal(fields.calm.host?.feature, "popScares");
  assert.deepEqual(fields.calm.onlyWhen, { field: "scare", equals: ["true"] }, "the calm view only with a scare ticked");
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
  // One that changes hangs a calm picture first, and that one says it is coming.
  assert.ok(scenePictureSlot({ ...waiting, imageRequest: { ...waiting.imageRequest, scare: { calm: "the still water" } } }, undefined));
  const failed = { createdAt: at, imageRequest: { needed: false, prompt: "x", scare: {}, failed: "The backend is away." } };
  assert.equal(scenePictureSlot(failed, undefined)?.status?.state, "failed", "a scare that could not be painted still says so");
}

// ---- a table ----
const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign, getCampaignById, allocateSeq, updateStorySettings, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { insertCampaignMessage, getCampaignMessage, setMessageGeneratedImage } = await import("../src/lib/db/messages.ts");
const { handleGenerateImage } = await import("../src/lib/dm/images.ts");
const { scareForRequest, publishScare } = await import("../src/lib/dm/scare.ts");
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

  // On, at a table that plays sounds: the scare lands once, with its sound,
  // after the picture is stored.
  campaign = set({}, { ambienceEnabled: true, safety: { ...campaign.gameSettings.safety, boundaries: "standard" } });
  // A model that set the flag and named no sound still lands one.
  // This install's library holds the close scream.
  fs.mkdirSync(path.join(dir, "public", "ambience"), { recursive: true });
  fs.copyFileSync(path.join(home, "public", "ambience", "scream_close.opus"), path.join(dir, "public", "ambience", "scream_close.opus"));
  fs.writeFileSync(
    path.join(dir, "public", "ambience", "manifest.json"),
    JSON.stringify({ tracks: { scream_close: [{ file: "scream_close.opus", title: "x", author: "x", source: "", license: "x" }] } }),
  );
  assert.deepEqual(scareForRequest(campaign, { scare: true }), { sting: "scream_close" });
  const passage = narrate();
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
  assert.equal(scareForRequest(campaign, { scare: true, sting: "scream" }), undefined, "one just landed, and a person's counts");
  assert.deepEqual(scareForRequest(campaign, { scare: true, sting: "kazoo" }, { spaced: false }), {});
  // A person's at the console stays as silent as they left it.
  assert.deepEqual(scareForRequest(campaign, { scare: true }, { spaced: false }), {});
  campaign = set({}, { ambienceEnabled: false });
  assert.deepEqual(scareForRequest(campaign, { scare: true, sting: "scream" }, { spaced: false }), {});
  assert.equal(scareForRequest(campaign, { scare: false }, { spaced: false }), undefined, "not asked, not a scare");
  // This backend cannot change a picture: a calm view is let go, one still.
  assert.deepEqual(scareForRequest(campaign, { scare: true, calm: "the still water" }, { spaced: false }), {});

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
    const turning = narrate();
    seen.length = 0;
    const swap = handleGenerateImage(
      campaign,
      JSON.stringify({ prompt: "a pale face surging up out of the water", scare: true, calm: "still black water beside the ferry" }),
    );
    assert.equal(swap.ok, true, JSON.stringify(swap));
    assert.equal(getCampaignMessage(turning.id).imageRequest.scare.calm, "still black water beside the ferry");
    await queueDrained();
    assert.deepEqual(calls.map((call) => call.path), ["/v1/images/generations", "/v1/images/edits"]);
    assert.match(JSON.parse(calls[0].body.toString()).prompt, /still black water/, "the calm view is painted from its own words");
    assert.match(calls[1].type, /^multipart\/form-data/);
    const sent = calls[1].body.toString("latin1");
    assert.match(sent, /name="image\[\]"/, "the calm picture goes with the request");
    assert.match(sent, /Keep this exact picture[^]*a pale face surging/);
    const ready = seen.filter((event) => event.type === "image_ready");
    assert.equal(ready.length, 1, "the calm picture is hung as an ordinary one, before anything else");
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.from, ready[0].data.image.url, "the scare names the picture it turns from");
    const after = getCampaignMessage(turning.id).generatedImage;
    assert.equal(scares()[0].data.url, after.url, "and the passage keeps the one it turned into");
    assert.notEqual(after.url, ready[0].data.image.url);
    assert.ok(seen.findIndex((event) => event.type === "image_ready") < seen.findIndex((event) => event.type === "scare"));
    // The passage's own picture changes a moment after the scare, not before.
    await new Promise((resolve) => setTimeout(resolve, 1_700));
    assert.equal(seen.filter((event) => event.type === "image_ready").at(-1).data.image.url, after.url);

    // Scares switched off while it changes: the picture under the passage
    // still turns, and nothing jumps.
    seen.length = 0;
    const quietTurn = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a face at the rail", scare: true, calm: "the rail at night" })).ok, true);
    set({ popScares: false });
    await queueDrained();
    assert.equal(scares().length, 0, "switched off meanwhile, so nothing jumps");
    const turnedQuietly = getCampaignMessage(quietTurn.id).generatedImage;
    assert.equal(seen.filter((event) => event.type === "image_ready").at(-1).data.image.url, turnedQuietly.url, "the passage shows the picture it turned into");
    campaign = set({ popScares: true });

    // An endpoint with no edit door: the one still, painted from the words,
    // and the calm view is not asked of this server again.
    editDoor = false;
    calls.length = 0;
    seen.length = 0;
    const single = narrate();
    assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "a hand on the rail", scare: true, calm: "the empty rail" })).ok, true);
    await queueDrained();
    assert.deepEqual(calls.map((call) => call.path), ["/v1/images/generations", "/v1/images/edits", "/v1/images/generations"]);
    assert.equal(scares().length, 1);
    assert.equal(scares()[0].data.from, undefined, "one still, no turn");
    assert.equal(scares()[0].data.url, getCampaignMessage(single.id).generatedImage.url);
    assert.equal(imageEditsReady(campaign.settings), false);
    assert.deepEqual(scareForRequest(campaign, { scare: true, calm: "the empty rail" }, { spaced: false }), {});
  } finally {
    await new Promise((resolve) => api.close(resolve));
  }
  stop();
  console.log("pop scare: ok");
} finally {
  await imageVariantsSettled();
  process.chdir(home);
  removeTempDir(dir);
}
