// "Paint from this entry" (the notes wave, P1): a lore entry painted from
// its own words through WorldForge's Paint jobs, offline, with the scripted
// fake agent (HARNESS_FAKE) as the server's picture backend, on a real
// database and through the real routes.
//
//   - A :::secret passage never reaches the picture's prompt, closed or left
//     open: the picture may be shown to the party, the secret may not.
//   - The prompt is the entry's open words in the table's scene look
//     (art-direction.ts), framed for its kind of entry, with no lettering.
//   - A generic aberration is told to leave out the creatures the project
//     may not draw (docs/art/creature-art-guidance.md); a named subject is
//     painted as written.
//   - The picture is kept onto the lore entry only when the GM accepts it,
//     and every seat's Lore panel hears of it (lore_updated).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const scriptDir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-lore-pictures-"));
const scriptFile = path.join(scriptDir, "fake-script.json");
process.env.HARNESS_FAKE = "1";
process.env.HARNESS_FAKE_SCRIPT = scriptFile;
process.on("exit", () => fs.rmSync(scriptDir, { recursive: true, force: true }));
fs.writeFileSync(scriptFile, JSON.stringify([[{ paint: [48, 48] }, { text: "done" }]]));

const { openWorld } = await import("./lib/enforce-world.mjs");
const { suite } = await import("./lib/enforce-harness.mjs");
const { test, finish } = suite("test-lore-pictures");

const {
  ABERRATION_GUARD,
  creatureGuard,
  lorePictureKind,
  lorePictureNegative,
  lorePicturePrompt,
  lorePictureText,
} = await import("../src/lib/lore-picture-logic.ts");

const SECRET = "The innkeeper is the cult's ear";
const BODY = [
  "# The Drowned Bell",
  "",
  "A bronze bell hangs under the [[Saltmarch Harbour|harbour]] chain, green with age. Fishers say it rings before a storm.",
  "",
  ":::secret",
  `${SECRET}, and he rings it to call the deep ones.`,
  ":::",
  "",
  "- Cast in the old foundry",
  "- Never moved since",
].join("\n");

await test("The words a picture is painted from leave every secret passage out", () => {
  const text = lorePictureText(BODY);
  assert.ok(!text.includes("innkeeper"), text);
  assert.ok(!text.includes("deep ones"), text);
  assert.match(text, /A bronze bell hangs under the harbour chain/, "a [[link]] reads as the name it shows");
  assert.ok(!/[#[\]*:]/.test(text), `no markdown marks: ${text}`);
  assert.match(text, /Cast in the old foundry Never moved since$/);
});

await test("A secret fence left open hides the rest of the entry from the painter, as it does from players", () => {
  const text = lorePictureText("A quiet chapel on the hill.\n:::secret\nThe priest keeps a demon in the crypt.");
  assert.equal(text, "A quiet chapel on the hill.");
});

await test("A long entry is cut where a sentence ends, before the encoder would cut it", () => {
  const long = Array.from({ length: 40 }, (_, index) => `Sentence number ${index} tells of the bell.`).join(" ");
  const text = lorePictureText(long);
  assert.ok(text.length <= 420, String(text.length));
  assert.match(text, /\.$/);
});

await test("The table's look leads the prompt, then the framing for its kind, the title, the words, and no lettering", () => {
  const prompt = lorePicturePrompt({ kind: "object", title: "The Drowned Bell", text: "A bronze bell.", style: "pen and ink illustration" });
  assert.ok(prompt.startsWith("pen and ink illustration. A single object on its own"), prompt);
  assert.match(prompt, /The Drowned Bell\. A bronze bell\. No text, no letters, no captions$/);
  assert.equal(lorePictureKind("magic", "Artifact"), "object");
  assert.equal(lorePictureKind("geography", "Geography"), "landscape");
  assert.equal(lorePictureKind("factions", "Factions"), "sigil");
  assert.equal(lorePictureKind("history", "History"), "scene");
});

await test("A generic aberration is kept from becoming a beholder or a mind flayer; a named subject is the GM's choice", () => {
  assert.equal(creatureGuard("An aberration from beyond the stars, all tentacles."), ABERRATION_GUARD);
  assert.equal(creatureGuard("A many-eyed horror floats in the vault."), ABERRATION_GUARD);
  assert.equal(creatureGuard("The beholder of the deep vault."), "", "named, painted as written");
  assert.equal(creatureGuard("A goblin war band camps by the river."), "");
  const negative = lorePictureNegative("tentacles in the dark", "gore, blood");
  assert.match(negative, /^letters, words, captions, watermark, gore, blood, beholder/);
});

// ---- through the routes ----

const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
const { insertLoreEntry, getLoreEntry } = await import("../src/lib/db/lore.ts");
const { enqueueMediaJob } = await import("../src/lib/media-queue.ts");
const { artDirection } = await import("../src/lib/art-direction.ts");
const { presetFor } = await import("../src/lib/worlds/preset.ts");
const { settingHere } = await import("../src/lib/realms/realm-here.ts");
const { subscribe } = await import("../src/lib/events.ts");

const world = await openWorld();
const { owner } = world;
saveGlobalConfig({ harness: { id: "codex", images: "native", imagesVerifiedAt: new Date().toISOString() }, images: { defaultBackend: "harness" } });
const id = createWorkshop(owner.id, { title: "Saltmarch" }).id;
const bell = insertLoreEntry({ campaignId: id, category: "history", title: "The Drowned Bell", body: BODY, tags: [] });
const ref = `lore:${bell.id}`;

const aiRoute = await world.route("campaigns/[campaignId]/world/ai");
const paintRoute = await world.route("campaigns/[campaignId]/world/entities/[ref]/paint");
async function call(route, method, body) {
  world.signIn({ id: owner.id });
  const response = await route[method](
    new Request("http://local/", { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }),
    { params: Promise.resolve({ campaignId: id, ref: encodeURIComponent(ref) }) },
  );
  return { status: response.status, body: await response.json() };
}
const queueDrained = () => enqueueMediaJob(`drain ${Math.random()}`, async () => {});
const prompts = () => (globalThis.__odmFakeHarnessLog ?? []).filter((entry) => entry.kind === "prompt").map((entry) => String(entry.detail));

let jobId = "";
await test("Paint on a lore entry sends the picture backend its open words in the table's scene look, and never its secret", async () => {
  const before = prompts().length;
  const asked = await call(aiRoute, "POST", { tool: "paint", ref });
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  jobId = asked.body.job.id;
  await queueDrained();
  const sent = prompts().slice(before).join("\n");
  assert.ok(sent, "the backend was asked for a picture");
  assert.ok(!sent.includes("innkeeper"), `the secret reached the painter: ${sent}`);
  assert.ok(!sent.includes("deep ones"), sent);
  assert.match(sent, /A bronze bell hangs under the harbour chain/);
  const campaign = getCampaignById(id);
  const scene = artDirection(campaign.settings, presetFor(settingHere(campaign))).scene;
  assert.ok(scene && sent.includes(scene), `the table's scene look leads: ${scene}`);
  const { body } = await call(paintRoute, "GET");
  assert.equal(body.jobs[0].state, "ready");
  assert.equal(getLoreEntry(bell.id).imagePath, "", "a finished picture waits for the GM");
});

await test("Keeping the picture puts it on the lore entry and tells every seat's Lore panel", async () => {
  const heard = [];
  const stop = subscribe(id, (chunk) => heard.push(String(chunk)));
  try {
    const kept = await call(paintRoute, "POST", { action: "accept", job: jobId });
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.match(getLoreEntry(bell.id).imagePath, /^\/uploads\/[\w-]+\.png$/);
    assert.ok(heard.some((chunk) => chunk.includes("lore_updated")), `lore_updated was not sent: ${heard.join(" | ")}`);
  } finally {
    stop?.();
  }
});

await queueDrained();
finish();
