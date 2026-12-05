// A campaign's look for generated maps and scene pictures (issue 377): the
// setting's style by default, a preset or the table's own words when picked,
// and no painted lettering on maps. The pure half is checked directly; the
// prompts the table really sends are read off the scripted fake agent
// (HARNESS_FAKE) standing in as the picture backend.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-art-direction-"));
const scriptFile = path.join(dir, "fake-script.json");
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.HARNESS_FAKE = "1";
process.env.HARNESS_FAKE_SCRIPT = scriptFile;
const home = process.cwd();
process.chdir(dir);
register("./lib/register-alias.mjs", new URL(`file://${path.join(home, "scripts", "x.mjs")}`));

const {
  ART_STYLE_LABEL_KEYS,
  ART_STYLE_NOTE_KEYS,
  ART_STYLE_PRESETS,
  MAP_NEGATIVE,
  MAP_VIEW,
  artDirection,
  locationMapPrompt,
  portraitDirection,
  scenePrompt,
  typedStyle,
} = await import("../src/lib/art-direction.ts");
const { characterPortraitPrompt, npcPortraitPrompt } = await import("../src/lib/portrait-prompt.ts");
const { queueLibraryPortrait, queueNpcPortrait } = await import("../src/lib/portrait.ts");
const { buildCoverPrompt } = await import("../src/lib/campaign-cover.ts");
const { ART_STYLES, ART_STYLE_TEXT_MAX } = await import("../src/lib/types.ts");
const { GENRE_PRESETS } = await import("../src/lib/genres.ts");
const { normalizeSettings } = await import("../src/lib/db/settings.ts");
const { generateImageTool } = await import("../src/lib/image-tool.ts");
const { TEST_MAP_PROMPT } = await import("../src/lib/harness/picture-test.ts");
const { worldPackSchema } = await import("../src/lib/worlds/types.ts");
const { saveGlobalConfig } = await import("../src/lib/db/app-settings.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { allocateSeq, createCampaign, getCampaignById, updateStorySettings } = await import(
  "../src/lib/db/campaigns.ts"
);
const { insertCampaignMessage } = await import("../src/lib/db/messages.ts");
const { upsertCurrentLocation } = await import("../src/lib/db/locations.ts");
const { fulfillMessageImage } = await import("../src/lib/dm/images.ts");
const { enqueueLocationMap } = await import("../src/lib/dm/maps.ts");
const { imageVariantsSettled } = await import("../src/lib/image-variants.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
}

const SETTING = { mapStyle: "setting map words", sceneStyle: "setting scene words" };
const art = (artStyle, artStyleMap = "", artStyleScene = "") => ({ artStyle, artStyleMap, artStyleScene });

try {
  // ---- the pure half ----

  await test("every style has a label and a note, and every preset a map and a scene", () => {
    for (const style of ART_STYLES) {
      assert.ok(ART_STYLE_LABEL_KEYS[style], style);
      assert.ok(ART_STYLE_NOTE_KEYS[style], style);
    }
    for (const style of ART_STYLES.filter((style) => style !== "setting" && style !== "custom")) {
      assert.ok(ART_STYLE_PRESETS[style].map && ART_STYLE_PRESETS[style].scene, style);
    }
  });

  await test("a campaign that never chose follows its setting, as before", () => {
    const settings = normalizeSettings({});
    assert.equal(settings.artStyle, "setting");
    assert.deepEqual(artDirection(settings, SETTING), { map: SETTING.mapStyle, scene: SETTING.sceneStyle });
  });

  await test("a preset replaces both looks with its matched pair", () => {
    assert.deepEqual(artDirection(art("realistic"), SETTING), ART_STYLE_PRESETS.realistic);
  });

  await test("custom words win, and a blank one keeps the setting's look for that kind", () => {
    assert.deepEqual(artDirection(art("custom", "  survey map  ", "oil painting"), SETTING), {
      map: "survey map",
      scene: "oil painting",
    });
    assert.deepEqual(artDirection(art("custom", "", "oil painting"), SETTING), {
      map: SETTING.mapStyle,
      scene: "oil painting",
    });
  });

  await test("only typed words are sent for an English rewrite", () => {
    assert.equal(typedStyle(art("custom", "survey map", ""), "map"), "survey map");
    assert.equal(typedStyle(art("custom", "survey map", ""), "scene"), "");
    assert.equal(typedStyle(art("painted", "survey map", "x"), "map"), "", "a preset is English already");
  });

  await test("stored styles are bounded and a bad choice falls back", () => {
    const settings = normalizeSettings({ artStyle: "vaporwave", artStyleMap: `  ${"m".repeat(500)}  `, artStyleScene: 7 });
    assert.equal(settings.artStyle, "setting");
    assert.equal(settings.artStyleMap.length, ART_STYLE_TEXT_MAX);
    assert.equal(settings.artStyleScene, "");
  });

  await test("a map asks for no lettering and never for labels", () => {
    const prompt = locationMapPrompt("ink map", { name: "The Drowned Ford", layout: "a river crossing" });
    assert.equal(prompt, `${MAP_VIEW}, ink map, clear pathways, no text or lettering, The Drowned Ford, a river crossing`);
    assert.doesNotMatch(prompt, /label/i);
    assert.equal(locationMapPrompt("", { name: "Ford", layout: "" }), `${MAP_VIEW}, clear pathways, no text or lettering, Ford`);
    assert.match(MAP_NEGATIVE, /letters/);
    assert.doesNotMatch(TEST_MAP_PROMPT, /label/i, "the admin's test map is the tables' map");
  });

  await test("a map is a plan seen from straight above, never a slanted view (issue 1219)", () => {
    // A layout that tells of height ("a stair drops", "a lantern hangs
    // above") came back as a three-quarter or front view. The camera leads
    // the prompt in plain words; the views to leave out are negatives only,
    // since a negated noun in the positive prompt is one SDXL paints.
    const prompt = locationMapPrompt("ink map", { name: "Sluice Vault", layout: "a narrow iron stair drops to a channel; a lantern hangs above three sluice gates" });
    assert.ok(prompt.startsWith(MAP_VIEW), prompt);
    assert.match(MAP_VIEW, /directly above/);
    assert.match(MAP_VIEW, /floor plan/);
    assert.doesNotMatch(MAP_VIEW, /\bno\b|\bnot\b|isometric|perspective/i, "the camera is asked for, not negated");
    for (const view of ["isometric", "perspective", "three-quarter", "side view", "horizon"]) {
      assert.match(MAP_NEGATIVE, new RegExp(view), view);
    }
    assert.ok(TEST_MAP_PROMPT.startsWith(MAP_VIEW), "the admin's test map is the tables' map");
  });

  await test("no setting asks its maps for labels, and every named setting has a scene look", () => {
    for (const preset of GENRE_PRESETS) {
      assert.doesNotMatch(preset.mapStyle, /label/i, preset.id);
      if (preset.id !== "custom") {
        assert.ok(preset.sceneStyle.trim(), `${preset.id} has no sceneStyle`);
      }
    }
  });

  await test("the scene's look leads the DM's subject", () => {
    assert.equal(scenePrompt("ink wash", " A ford at dusk "), "ink wash. A ford at dusk");
    assert.equal(scenePrompt("", "A ford at dusk"), "A ford at dusk");
  });

  await test("the DM is told the campaign sets the look", () => {
    const description = generateImageTool.function.parameters.properties.prompt.description;
    assert.match(description, /Omit the art style/);
    assert.doesNotMatch(description, /camera style/);
  });

  await test("a world pack may carry a scene look, and one without it still loads", () => {
    assert.equal(worldPackSchema.shape.sceneStyle.parse(undefined), "");
  });

  // ---- faces (issue 1237) ----

  const FACE = { portraitStyle: "setting face words" };
  const LOOK = { gender: "Male", race: "human", className: "sorcerer", background: "hermit", appearance: "a shaved head", backstory: "" };

  await test("a face follows the setting until the table picks a look, then the look leads and the world follows", () => {
    assert.deepEqual(portraitDirection(art("setting"), FACE), { style: FACE.portraitStyle, picked: false, typed: false });
    assert.deepEqual(portraitDirection(art("ink"), FACE), { style: `${ART_STYLE_PRESETS.ink.scene}, ${FACE.portraitStyle}`, picked: true, typed: false });
    assert.deepEqual(portraitDirection(art("custom", "", "  grimdark gothic sci-fi  "), FACE), {
      style: `grimdark gothic sci-fi, ${FACE.portraitStyle}`,
      picked: true,
      typed: true,
    });
    assert.deepEqual(portraitDirection(art("custom", "survey map", ""), FACE), { style: FACE.portraitStyle, picked: false, typed: false }, "a blank scene style keeps the setting's face");
  });

  await test("a Custom setting has no face words, so the table's style and its theme say what world the face is from", () => {
    const custom = GENRE_PRESETS.find((preset) => preset.id === "custom");
    assert.equal(custom.portraitStyle, "", "the issue's premise");
    assert.deepEqual(portraitDirection(art("custom", "", "grimdark gothic sci-fi"), custom, "The far future of a dying empire"), {
      style: "grimdark gothic sci-fi, The far future of a dying empire",
      picked: true,
      typed: true,
    });
    // The theme is the table's own words, so it goes to the English rewrite.
    assert.deepEqual(portraitDirection(art("setting"), custom, " The far future "), { style: "The far future", picked: false, typed: true });
    assert.deepEqual(portraitDirection(art("painted"), custom, "La fin des temps"), { style: `${ART_STYLE_PRESETS.painted.scene}, La fin des temps`, picked: true, typed: true });
    assert.deepEqual(portraitDirection(art("setting"), custom), { style: "", picked: false, typed: false });
    assert.equal(portraitDirection(art("setting"), FACE, "ignored").style, FACE.portraitStyle, "a setting with face words keeps them");
  });

  await test("the face's style leads its prompt, the frame names no tabletop game, and a picked look drops the painted finish", () => {
    const plain = characterPortraitPrompt(LOOK);
    assert.match(plain, /^Character portrait, head and shoulders/);
    assert.doesNotMatch(plain, /Tabletop RPG/);
    assert.match(plain, /Detailed digital painting/);
    const styled = characterPortraitPrompt(LOOK, "grimdark gothic sci-fi", { picked: true });
    assert.match(styled, /^grimdark gothic sci-fi\. Character portrait/);
    assert.match(styled, /\. Male human sorcerer\. hermit background\. a shaved head\. Plain dark background$/);
    assert.doesNotMatch(styled, /digital painting/);
    assert.match(characterPortraitPrompt(LOOK, "high fantasy"), /^high fantasy\. Character portrait.*Detailed digital painting/);
    const npc = npcPortraitPrompt({ gender: "Female", role: "Guard", trait: "a broken nose", personality: "gruff" }, "ink wash", { picked: true });
    assert.match(npc, /^ink wash\. Character portrait, head and shoulders, centered, looking at viewer\. Female Guard\. a broken nose\. gruff\. Plain dark background$/);
  });

  await test("a cover takes the table's look for faces, and the setting's words when it has none", () => {
    const input = { title: "", description: "", theme: "", genre: "horror" };
    const horrorFaces = GENRE_PRESETS.find((preset) => preset.id === "horror").portraitStyle;
    assert.ok(buildCoverPrompt(input).includes(horrorFaces));
    const picked = buildCoverPrompt({ ...input, look: { style: "comic panel", picked: true } });
    assert.ok(picked.includes(". comic panel."), picked);
    assert.ok(!picked.includes(horrorFaces));
    assert.doesNotMatch(picked, /digital painting/);
    assert.match(picked, /No text, no letters/);
  });

  // ---- what the table sends ----

  saveGlobalConfig({
    harness: { id: "codex", images: "native", imagesVerifiedAt: new Date().toISOString() },
    text: { provider: "harness" },
    images: { defaultBackend: "harness" },
  });
  const lead = createUser("rowan", "x");
  const created = createCampaign(lead.id, {
    title: "The Drowned Ford",
    description: "",
    theme: "",
    maxPlayers: 4,
    startingLevel: 3,
    difficulty: "normal",
    gameSettings: { genre: "horror", tableLanguage: "english" },
  });
  const horror = GENRE_PRESETS.find((preset) => preset.id === "horror");
  fs.writeFileSync(scriptFile, JSON.stringify(Array.from({ length: 12 }, () => [{ paint: [48, 32] }, { text: "done" }])));

  // The prompt the picture backend was handed for the last picture.
  async function sentFor(fn) {
    globalThis.__odmFakeHarnessLog = [];
    await fn();
    const prompts = globalThis.__odmFakeHarnessLog.filter((entry) => entry.kind === "prompt");
    assert.ok(prompts.length, "no picture was asked for");
    return String(prompts.at(-1).detail);
  }
  const scene = (text) => {
    const campaign = getCampaignById(created.id);
    const request = { needed: true, prompt: text, mode: "fast", aspect: "landscape" };
    const message = insertCampaignMessage({
      campaignId: campaign.id,
      seq: allocateSeq(campaign.id),
      authorType: "dm",
      content: "The ford is swollen with rain.",
      speech: [],
      imageRequest: request,
    });
    return sentFor(() => fulfillMessageImage(campaign.id, message.id, request, campaign.settings));
  };
  const location = upsertCurrentLocation({ campaignId: created.id, name: "The Drowned Ford", layoutDescription: "a river crossing" });
  const map = () => sentFor(() => enqueueLocationMap(getCampaignById(created.id), location.id));

  await test("by default a scene leads with the setting's look", async () => {
    const prompt = await scene("A lantern on the far bank");
    assert.ok(prompt.includes(`${horror.sceneStyle}. A lantern on the far bank`), prompt);
  });

  await test("by default a map uses the setting's map look and asks for no lettering", async () => {
    const prompt = await map();
    assert.ok(prompt.includes(`${MAP_VIEW}, ${horror.mapStyle}, clear pathways, no text or lettering`), prompt);
    assert.doesNotMatch(prompt, /labeled areas/);
    assert.ok(prompt.includes(`Leave out: ${MAP_NEGATIVE}.`), "the agent is told the views to leave out");
  });

  await test("a preset changes the next scene and the next map", async () => {
    updateStorySettings(created.id, { artStyle: "comic" });
    assert.ok((await scene("A lantern")).includes(`${ART_STYLE_PRESETS.comic.scene}. A lantern`));
    assert.ok((await map()).includes(ART_STYLE_PRESETS.comic.map));
  });

  await test("custom scene words leave the map on the setting's look", async () => {
    updateStorySettings(created.id, { artStyle: "custom", artStyleScene: "grainy film photograph", artStyleMap: "" });
    const scenePromptSent = await scene("A lantern");
    assert.ok(scenePromptSent.includes("grainy film photograph. A lantern"), scenePromptSent);
    assert.ok(!scenePromptSent.includes(horror.sceneStyle), "the setting's scene look gave way");
    assert.ok((await map()).includes(horror.mapStyle), "changing one look does not change the other");
  });

  // A portrait is queued fire-and-forget; its prompt reaches the backend
  // once the job runs.
  async function paintedFor(fn) {
    globalThis.__odmFakeHarnessLog = [];
    fn();
    for (let waited = 0; waited < 10_000; waited += 25) {
      const prompts = globalThis.__odmFakeHarnessLog.filter((entry) => entry.kind === "prompt");
      if (prompts.length) return String(prompts.at(-1).detail);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error("no portrait was asked for");
  }

  await test("the table's typed scene style paints its NPCs' faces too, ahead of the setting's (issue 1237)", async () => {
    const npc = { id: "npc-1237", gender: "Female", race: "", role: "guard", trait: "a broken nose", personality: "gruff" };
    const prompt = await paintedFor(() => queueNpcPortrait(getCampaignById(created.id), npc));
    assert.ok(prompt.includes(`Draw: grainy film photograph, ${horror.portraitStyle}. Character portrait`), prompt);
    assert.doesNotMatch(prompt, /digital painting|Tabletop RPG/);
  });

  await test("a hero seated at the table is painted in its look; one made in the library alone keeps the plain prompt", async () => {
    const hero = {
      id: "lib-1237",
      userId: lead.id,
      name: "Ash",
      sheet: { race: "human", class: "sorcerer", background: "hermit", gender: "Male", appearance: "a shaved head", backstory: "" },
    };
    const seated = await paintedFor(() => queueLibraryPortrait(hero, getCampaignById(created.id)));
    assert.ok(seated.includes(`Draw: grainy film photograph, ${horror.portraitStyle}. Character portrait`), seated);
    assert.match(seated, /Male human sorcerer\. hermit background\. a shaved head/);
    const alone = await paintedFor(() => queueLibraryPortrait({ ...hero, id: "lib-1237b" }));
    assert.ok(alone.includes("Draw: Character portrait, head and shoulders"), alone);
  });

  console.log(`test-art-direction: ${passed} passed`);
} finally {
  await imageVariantsSettled();
  process.chdir(home);
  removeTempDir(dir);
}
