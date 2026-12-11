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
// - a scare that reaches a screen late is history, not a moment.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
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

const { scaresOn, scareReady, scareFresh, SCARE_COOLDOWN_MS, SCARE_FRESH_MS } = await import("../src/lib/dm/scare-logic.ts");
const { generateImageTool, scareImageTool, imageToolArgsSchema, parseGenerateImageToolCall } = await import("../src/lib/image-tool.ts");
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

  assert.equal(imageToolArgsSchema.parse({ prompt: "x" }).scare, undefined, "not a scare unless asked");
  const parsed = parseGenerateImageToolCall([
    { function: { name: "generate_image", arguments: JSON.stringify({ prompt: "a face at the glass", scare: true, sting: "scream" }) } },
  ]);
  assert.deepEqual(parsed, { prompt: "a face at the glass", scare: true, sting: "scream" });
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
const { insertCampaignMessage, getCampaignMessage } = await import("../src/lib/db/messages.ts");
const { handleGenerateImage } = await import("../src/lib/dm/images.ts");
const { scareForRequest } = await import("../src/lib/dm/scare.ts");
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

  // An ordinary picture at the same table is no scare.
  const quiet = narrate();
  seen.length = 0;
  assert.equal(handleGenerateImage(campaign, JSON.stringify({ prompt: "the empty corridor" })).ok, true);
  await queueDrained();
  assert.ok(getCampaignMessage(quiet.id).generatedImage?.url);
  assert.equal(scares().length, 0);
  stop();
  console.log("pop scare: ok");
} finally {
  await imageVariantsSettled();
  process.chdir(home);
  removeTempDir(dir);
}
