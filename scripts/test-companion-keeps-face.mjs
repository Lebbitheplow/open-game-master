// Someone who joins the party keeps the face the table met them with. A sheet
// was made with no portrait whoever it was for, so a man the party had known
// for weeks was painted a second, different face the moment he joined, and
// read aloud in another voice.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-companion-keeps-face");
const { upsertNpc, getNpcByName, rememberNpcAlias, setNpcPortrait, setNpcVoice } = await import("../src/lib/db/npcs.ts");
const { companionRepainted, portraitOnFile } = await import("../src/lib/db/companion-npcs.ts");
const { listSheets, getSheetById, patchSheet } = await import("../src/lib/db/sheets.ts");
const { portraitStatus } = await import("../src/lib/portrait.ts");
const { finalizeNewCompanion } = await import("../src/lib/dm/companion-tools.ts");
const { createSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { voiceRoster } = await import("../src/lib/tts-roster.ts");
const { setCampaignVoice } = await import("../src/lib/db/voices.ts");
const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { enqueueMediaJob } = await import("../src/lib/media-queue.ts");

const NAME = "Corwin Hale";
const FACE = "/uploads/corwin-as-met.png";

// A host that can paint, so a second face would be queued if one were wanted.
// Nothing listens on the port: no picture is ever drawn here.
const canPaint = () => saveGlobalConfig({ images: { defaultBackend: "comfyui", comfyUrl: "http://127.0.0.1:9", comfyCheckpoint: "x.safetensors" } });

async function table({ face = FACE } = {}) {
  const world = await openWorld({ gameSettings: { companions: "full", ttsEnabled: false } });
  canPaint();
  world.addHero({ name: "Tamsin", level: 3 });
  upsertNpc({ campaignId: world.campaignId, name: NAME, attitude: "friendly" });
  const npc = getNpcByName(world.campaignId, NAME);
  if (face) setNpcPortrait(npc.id, face);
  const recruit = async (name = NAME, kind = "party") => {
    const added = await world.invoke("add_companion", { name, class: "fighter", gender: "Male", personality: "Earnest watchman.", kind });
    assert.ok(added.ok, added.error ?? added.result?.error);
    return listSheets(world.campaignId).find((sheet) => sheet.name === name);
  };
  return { world, npc, recruit };
}

await test("a companion and a guest both join with the face they were met with", async () => {
  for (const kind of ["party", "guest"]) {
    const { recruit } = await table();
    const sheet = await recruit(NAME, kind);
    assert.equal(sheet.portrait?.url, FACE, kind);
    assert.equal(sheet.portrait.type, "image/png");
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(portraitStatus(sheet.id), null, "and no other is painted");
  }
});

await test("so does one who joins under another name they are known by", async () => {
  const { npc, recruit } = await table();
  rememberNpcAlias(npc.id, "Hale of the Watch");
  assert.equal((await recruit("Hale of the Watch")).portrait?.url, FACE);
});

await test("a stranger, and one nobody has painted, bring no face from the Cast", async () => {
  const { world, recruit } = await table({ face: "" });
  assert.equal((await recruit("Dace")).portrait, null);
  assert.equal(portraitOnFile(world.campaignId, NAME), null);
});

await test("a sheet built with a portrait of its own keeps that one", async () => {
  const { world } = await table();
  const own = { url: "/uploads/own.webp" };
  const input = createSheetSchema.parse({ ...world.sheet(listSheets(world.campaignId)[0].id), name: NAME, portrait: own });
  assert.equal(finalizeNewCompanion(world.campaign(), 3, input, "party", "wry").sheet.portrait.url, own.url);
});

await test("one who joins while their portrait is still being painted wears it when it lands", async () => {
  const { npc, recruit } = await table({ face: "" });
  // The painter is busy with him as he joins, so his sheet waits its turn.
  let land;
  const painting = enqueueMediaJob(`npc portrait ${npc.id}`, () => new Promise((resolve) => (land = resolve)));
  const sheet = await recruit();
  assert.equal(sheet.portrait, null);
  for (let turn = 0; turn < 100 && !portraitStatus(sheet.id); turn += 1) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(portraitStatus(sheet.id), "queued");
  setNpcPortrait(npc.id, FACE);
  land();
  await painting;
  await enqueueMediaJob("after", async () => {});
  assert.equal(getSheetById(sheet.id).portrait?.url, FACE);
});

await test("the voice they were heard in comes along, for a companion and a guest, and nobody else gets it", async () => {
  for (const kind of ["party", "guest"]) {
    const { world, npc, recruit } = await table();
    const voice = { voiceId: "am_onyx", speed: 0.9 };
    setNpcVoice(world.campaignId, npc.id, voice);
    const sheet = await recruit(NAME, kind);
    const stranger = await recruit("Dace", kind);
    const heard = (id) => voiceRoster(world.campaignId).find((entry) => entry.key === `pc:${id}`).voice;
    assert.deepEqual(heard(sheet.id), voice, kind);
    assert.equal(heard(stranger.id), null, "a stranger is cast when they first speak");
  }
});

await test("one who left and comes back wears the face the table saw while they were away", async () => {
  const { world, npc, recruit } = await table();
  const other = "/uploads/painted-on-joining.png";
  const first = await recruit();
  patchSheet(first.id, { portrait: { url: other } });
  assert.ok((await world.invoke("dismiss_companion", { characterId: first.id })).ok);
  assert.equal(getNpcByName(world.campaignId, NAME).portraitUrl, FACE, "away, he looks as he did before he joined");
  assert.equal(npc.id, getNpcByName(world.campaignId, NAME).id);
  assert.equal((await recruit()).portrait.url, FACE);
});

await test("a companion painted again in the party, or heard in another voice, leaves and comes back with those", async () => {
  const { world, npc, recruit } = await table();
  setNpcVoice(world.campaignId, npc.id, { voiceId: "am_onyx", speed: 1 });
  const first = await recruit();
  const fresh = "/uploads/corwin-painted-again.png";
  companionRepainted(patchSheet(first.id, { portrait: { url: fresh } }));
  const voice = { voiceId: "bm_george", speed: 1.1 };
  setCampaignVoice(world.campaignId, `pc:${first.id}`, NAME, voice);
  assert.ok((await world.invoke("dismiss_companion", { characterId: first.id })).ok);
  const away = getNpcByName(world.campaignId, NAME);
  assert.equal(away.portraitUrl, fresh);
  assert.deepEqual(away.voice, voice);
  const back = await recruit();
  assert.equal(back.portrait.url, fresh);
  assert.deepEqual(voiceRoster(world.campaignId).find((entry) => entry.key === `pc:${back.id}`).voice, voice);
});

finish();
