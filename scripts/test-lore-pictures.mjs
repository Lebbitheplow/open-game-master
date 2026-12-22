// "Paint from this entry" (the notes wave, P1): a lore entry painted from
// its own words through WorldForge's Paint jobs, offline, with the scripted
// fake agent (HARNESS_FAKE) as the server's picture backend, on a real
// database and through the real routes.
//
//   - A :::secret passage never reaches the picture's prompt, closed or left
//     open: the picture may be shown to the party, the secret may not.
//   - The prompt is the entry's open words in the table's scene look
//     (art-direction.ts), framed for its kind of entry, with no lettering.
//   - Every painted entry is told to leave out the creatures the project may
//     not draw (docs/art/creature-art-guidance.md), however its words put it.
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
  lorePictureKind,
  lorePictureNegative,
  lorePicturePrompt,
  lorePictureText,
  codexPictureText,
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
  assert.equal(lorePictureKind("magic", "t_artifact"), "object", "the type's id, not the words of its name");
  assert.equal(lorePictureKind("magic", "t_magic"), "scene");
  assert.equal(lorePictureKind("geography", "t_geography"), "landscape");
  assert.equal(lorePictureKind("factions", "t_lore_factions"), "sigil");
  assert.equal(lorePictureKind("history", "t_history"), "scene");
});

await test("Every painted entry leaves out lettering, the table's boundary terms and the creatures the project may not draw", () => {
  const negative = lorePictureNegative("gore, blood");
  assert.equal(negative, `letters, words, captions, watermark, gore, blood, ${ABERRATION_GUARD}`);
  assert.match(ABERRATION_GUARD, /beholder/);
  assert.match(ABERRATION_GUARD, /mind flayer/);
});

await test("A Codex entry is painted from the lore about them and the facts the party knows, never a secret passage", () => {
  const text = codexPictureText({
    facts: ["Marla wears a green coat."],
    lore: [
      { body: "A tall woman with silver hair.\n:::secret\nShe is the cult's ear.\n:::", main: true },
      { body: "The harbour, where Marla sometimes trades.", main: false },
    ],
  });
  assert.equal(text, "A tall woman with silver hair. Marla wears a green coat.");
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

// ---- Paint from this entry, on the Codex ----

const { upsertNpc, getNpcById } = await import("../src/lib/db/npcs.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { insertFact } = await import("../src/lib/db/facts.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { readCodexEntry } = await import("../src/lib/codex/codex.ts");

const marla = upsertNpc({ campaignId: id, name: "Marla Venn", trait: "secretly poisons the well", role: "assassin" });
getDatabase().prepare(`UPDATE npcs SET heard_at = ? WHERE id = ?`).run(new Date().toISOString(), marla.id);
insertFact({ campaignId: id, category: "npc", subject: "Marla Venn", fact: "Marla Venn wears a green velvet coat.", source: "manual" });
insertFact({ campaignId: id, category: "npc", subject: "Marla Venn", fact: "Marla Venn carries a vial of nightshade.", knownBy: "dm", source: "manual" });
insertLoreEntry({ campaignId: id, category: "other", title: "Marla Venn", body: "A tall woman with silver hair.\n:::secret\nShe answers to the drowned cult.\n:::", tags: [] });
const dock = upsertCurrentLocation({ campaignId: id, name: "Saltmarch Docks" });
insertFact({ campaignId: id, category: "location", subject: "Saltmarch Docks", fact: "Saltmarch Docks smell of tar and fish.", source: "manual" });

async function paintFromCodex(target) {
  world.signIn({ id: owner.id });
  const asked = await aiRoute.POST(
    new Request("http://local/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ tool: "paint", ref: target, from: "codex" }) }),
    { params: Promise.resolve({ campaignId: id }) },
  );
  return { status: asked.status, body: await asked.json() };
}

async function keep(target, job) {
  world.signIn({ id: owner.id });
  const kept = await paintRoute.POST(
    new Request("http://local/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "accept", job }) }),
    { params: Promise.resolve({ campaignId: id, ref: encodeURIComponent(target) }) },
  );
  return { status: kept.status, body: await kept.json() };
}

await test("Paint on a Codex person sends only what the party knows of them, never the GM's notes, their trade or a secret", async () => {
  const before = prompts().length;
  const asked = await paintFromCodex(`npc:${marla.id}`);
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  await queueDrained();
  const sent = prompts().slice(before).join("\n");
  assert.match(sent, /green velvet coat/);
  assert.match(sent, /silver hair/);
  for (const secret of ["poisons", "nightshade", "drowned cult", "assassin"]) {
    assert.ok(!sent.toLowerCase().includes(secret), `"${secret}" reached the painter: ${sent}`);
  }
  assert.match(sent, /portrait/i, "a person is painted as a portrait");
  const kept = await keep(`npc:${marla.id}`, asked.body.job.id);
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.match(getNpcById(marla.id).portraitUrl, /^\/uploads\//, "kept, it is their portrait");
  const gm = { userId: owner.id, steersStory: true, storyteller: true };
  const entry = readCodexEntry(getCampaignById(id), gm, "person", marla.id);
  assert.equal(entry.picture, getNpcById(marla.id).portraitUrl);
  assert.equal(entry.gm.ownPicture, entry.picture, "the Paint button is not offered again");
});

await test("Paint on a Codex place paints a landscape from what the party knows, kept as its picture, and every seat's Codex hears", async () => {
  const before = prompts().length;
  const asked = await paintFromCodex(`location:${dock.id}`);
  assert.equal(asked.status, 200, JSON.stringify(asked.body));
  await queueDrained();
  const sent = prompts().slice(before).join("\n");
  assert.match(sent, /tar and fish/);
  assert.match(sent, /landscape/i);
  const heard = [];
  const stop = subscribe(id, (chunk) => heard.push(String(chunk)));
  try {
    const kept = await keep(`location:${dock.id}`, asked.body.job.id);
    assert.equal(kept.status, 200, JSON.stringify(kept.body));
    assert.ok(heard.some((chunk) => chunk.includes("codex_updated")), `codex_updated was not sent: ${heard.join(" | ")}`);
  } finally {
    stop?.();
  }
  const player = { userId: "", steersStory: false, storyteller: false };
  const entry = readCodexEntry(getCampaignById(id), player, "place", dock.id);
  assert.match(entry.picture, /^\/uploads\//, "the party's Codex shows the kept picture");
});

await test("Paint from the Codex refuses anything but a person or a place", async () => {
  const asked = await paintFromCodex(ref);
  assert.equal(asked.status, 400);
});

await queueDrained();
finish();
