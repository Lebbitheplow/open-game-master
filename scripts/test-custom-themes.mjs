// Themes players make in a workshop (docs/custom-themes.md), against a real
// encrypted SQLite file:
//
// - two colours always give a palette whose text can be read, by night and day;
// - a copy keeps what its author did not change, part by part;
// - an uploaded picture is cut out, trimmed and refused for the right reasons;
// - a campaign wears its own copy, which an edit, a delete or a clone in the
//   workshop cannot take away, and never another campaign's;
// - a theme travels in an import and in a bundle with its pictures;
// - nothing but two colours and this server's own uploads is ever accepted.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "odm-themes-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
register("./lib/register-alias.mjs", import.meta.url);

const { APPEARANCE_THEME_IDS, appearanceDefinition } = await import("../src/lib/appearance-themes.ts");
const { contrastOf, themePalette, accentClash, READABLE } = await import("../src/lib/custom-themes/palette.ts");
const { customThemeDefinitionSchema } = await import("../src/lib/custom-themes/definition.ts");
const { customThemeArt, customThemeLook, customThemeStyle } = await import("../src/lib/custom-themes/look.ts");
const { customThemeChoice, hasThemeOrnaments, isCustomThemeChoice, parseStoredLook } = await import("../src/lib/custom-themes/client.ts");
const { backgroundOf, colorsFrom, cutOut, prepareCorner, prepareFrame } = await import("../src/lib/custom-themes/picture.ts");
const { gameSettingsSchema } = await import("../src/lib/schemas/game-settings.ts");
const { mayReadMedia } = await import("../src/lib/media-access.ts");
const { withPicture } = await import("../src/lib/custom-themes/edit.ts");
const { THEME_PROMPTS } = await import("../src/app/workshop/themes/prompts.ts");

const { getDatabase, nowIso } = await import("../src/lib/db/core.ts");
const { createCampaign, getCampaignById, updateGameSettings } = await import("../src/lib/db/campaigns.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const { cloneCampaign } = await import("../src/lib/db/campaign-clone.ts");
const { runContentImport } = await import("../src/lib/db/content-import.ts");
const { exportWorkshopBundle, importWorkshopBundle } = await import("../src/lib/db/workshop-bundle.ts");
const { campaignThemeLook, deleteCustomTheme, insertCustomTheme, listCustomThemes, takeThemeIntoCampaign, updateCustomTheme } = await import("../src/lib/db/custom-themes.ts");

let passed = 0;
function test(name, fn) {
  try {
    fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

// ---- colours ----

const HEXES = ["#000000", "#ffffff", "#ff0000", "#00ff00", "#0000ff", "#ffff00", "#7f7f7f", "#1c1a2e", "#d4ab3a", "#5b0f3c", "#c8f7ff"];

test("any two colours give text that can be read, by night and by day", () => {
  const worst = { ratio: Infinity, at: "" };
  for (const surface of HEXES) {
    for (const accent of HEXES) {
      for (const mode of ["dark", "light"]) {
        const palette = themePalette({ surface, accent }, mode);
        for (const ink of ["--color-stone-100", "--color-stone-200", "--color-stone-300"]) {
          for (const ground of ["--background", "--color-stone-900", "--color-stone-950"]) {
            const ratio = contrastOf(palette[ink], palette[ground]);
            if (ratio < worst.ratio) Object.assign(worst, { ratio, at: `${surface} + ${accent}, ${mode}: ${ink} on ${ground}` });
          }
        }
      }
    }
  }
  assert.ok(worst.ratio >= READABLE, `${worst.at} is ${worst.ratio.toFixed(2)}`);
});

test("an accent in the app's warning or success colours is named, others are not", () => {
  assert.equal(accentClash("#e0402f"), "danger");
  assert.equal(accentClash("#3fae5a"), "success");
  assert.equal(accentClash("#4a7fd4"), null);
  assert.equal(accentClash("#808080"), null);
});

// ---- a copy of a built-in theme ----

const plain = (base) => ({ base, colors: null, art: {}, artDay: {} });

test("an untouched copy of every theme shows that theme's own pictures and no colours", () => {
  for (const base of APPEARANCE_THEME_IDS) {
    const original = appearanceDefinition(base);
    const pieces = customThemeArt(plain(base));
    assert.deepEqual({ ...pieces.art }, { ...original.art }, base);
    const look = customThemeLook({ id: "x", name: "Copy", definition: plain(base), updatedAt: "1" });
    assert.equal(look.recolored, false);
    assert.equal(look.own, "");
    assert.ok(!Object.keys(look.dark).some((key) => key.startsWith("--color-")), `${base} was recoloured`);
  }
});

test("each part changes by itself, and 'none' takes a picture away", () => {
  const original = appearanceDefinition("arcane");
  const mine = customThemeArt({ ...plain("arcane"), art: { backdrop: "/uploads/mine.webp", corner: "none" } });
  assert.equal(mine.art.backdrop, "/uploads/mine.webp");
  assert.equal(mine.art.corner, undefined);
  assert.equal(mine.art.frame, original.art.frame);
  assert.equal(mine.art.texture, original.art.texture);
  const colours = customThemeStyle({ ...plain("arcane"), colors: { surface: "#203040", accent: "#c08040" } }, "dark");
  assert.match(colours["--theme-art-frame"], new RegExp(original.art.frame.split("/").pop()));
  assert.ok(colours["--color-stone-900"]);
});

test("a player's own corner takes all four places, from a theme with lower corner pieces too", () => {
  for (const base of APPEARANCE_THEME_IDS) {
    for (const set of ["art", "artDay"]) {
      const look = customThemeLook({ id: "x", name: "Copy", definition: { ...plain(base), [set]: { corner: "/uploads/mine.webp" } }, updatedAt: "1" });
      const style = look[set === "art" ? "dark" : "light"];
      assert.equal(style["--theme-corner-lower-image"], style["--theme-art-corner"], base);
      assert.equal(style["--theme-art-corner-lower-lobby"], "none", base);
    }
  }
  const css = readFileSync(new URL("../src/app/styles/custom-themes.css", import.meta.url), "utf8");
  assert.match(css, /\[data-theme-own~="corner"\][^{]*\.theme-ornaments\[data-surface\] \{\s*--theme-corner-lower-image: inherit;/);
});

test("separate bottom corners stay upright, with the right painting for each brightness", () => {
  for (const base of ["arcane", "gaslight", "meltdown"]) {
    const art = { corner: "/uploads/top.webp", cornerLower: "/uploads/base.webp" };
    const definition = { ...plain(base), art, artDay: { cornerLower: "/uploads/sun.webp" } };
    for (const mode of ["dark", "light"]) {
      const style = customThemeStyle(definition, mode);
      assert.ok(style["--theme-art-corner"].includes(art.corner));
      assert.ok(style["--theme-corner-lower-image"].includes(mode === "dark" ? art.cornerLower : definition.artDay.cornerLower));
      assert.equal(style["--theme-corner-lower-flip"], "1");
      assert.equal(style["--theme-art-corner-lower-lobby"], "none");
    }
    const mirrored = withPicture(definition, "art", "cornerLower", "none", true);
    assert.equal(customThemeStyle(mirrored.definition, "dark")["--theme-corner-lower-flip"], "-1");
  }
});

test("a bottom piece alone keeps the top, reaches a wide lobby and can be reset", () => {
  const original = plain("meltdown");
  const lower = withPicture(original, "art", "cornerLower", { url: "/uploads/base.webp" }, true);
  const style = customThemeStyle(lower.definition, "light");
  assert.equal(style["--theme-art-corner"], customThemeStyle(original, "light")["--theme-art-corner"]);
  assert.equal(style["--theme-art-corner-lower-lobby"], style["--theme-corner-lower-image"]);
  const reset = withPicture(lower.definition, "art", "cornerLower", null, true);
  assert.deepEqual(reset.definition, original);
  const bare = { ...original, art: { frame: "none", corner: "none" } };
  assert.equal(hasThemeOrnaments(customThemeStyle(bare, "dark")), false);
  assert.ok(hasThemeOrnaments(customThemeStyle({ ...bare, art: { ...bare.art, cornerLower: "/uploads/base.webp" } }, "dark")));
});

test("every variable a look writes is handed down to the apps' game root", () => {
  const css = readFileSync(new URL("../src/app/styles/custom-themes.css", import.meta.url), "utf8");
  const handed = new Set([...css.matchAll(/^ {2}(--[\w-]+): inherit;$/gm)].map((match) => match[1]));
  // A theme's stylesheet never sets the artwork variables: those inherit by themselves.
  const artOnly = new Set(Object.keys(customThemeStyle(plain("arcane"), "dark")));
  for (const mode of ["dark", "light"]) {
    const full = customThemeStyle({ ...plain("arcane"), colors: { surface: "#203040", accent: "#c08040" }, art: { frame: "/uploads/a.webp" } }, mode);
    const missing = Object.keys(full).filter((name) => !artOnly.has(name) && !handed.has(name));
    assert.deepEqual(missing, [], "not handed down in custom-themes.css");
  }
});

test("the editor's sample states the rail width of every theme that fixes its own", () => {
  const styles = new URL("../src/app/styles/", import.meta.url);
  let fixed = 0;
  for (const file of readdirSync(new URL("themes/", styles))) {
    const css = readFileSync(new URL(`themes/${file}`, styles), "utf8");
    const widths = [...css.matchAll(/^\s*\[data-appearance="([\w-]+)"\] \.theme-ornaments:is\(\[data-surface="table"\][^{]*::before \{ border-image-width: (\d+px); \}/gm)];
    if (widths.length === 0) continue;
    fixed += 1;
    const [wide, small] = widths;
    assert.ok(
      css.includes(`[data-appearance="${wide[1]}"] { --theme-fixed-rail: ${wide[2]}; --theme-fixed-rail-small: ${small[2]}; }`),
      `themes/${file} does not give the editor's sample its rail`,
    );
  }
  assert.ok(fixed >= 3, "no theme with a fixed rail was found: the pattern above has gone stale");
});

test("a picture that arrives late keeps what was changed meanwhile", () => {
  const before = plain("arcane");
  const meanwhile = { ...before, colors: { surface: "#203040", accent: "#c08040" }, art: { texture: "/uploads/t.webp" } };
  const { definition, cornersOff } = withPicture(meanwhile, "art", "frame", { url: "/uploads/f.webp", frameSlice: 12 }, true);
  assert.deepEqual(definition.colors, meanwhile.colors);
  assert.deepEqual(definition.art, { texture: "/uploads/t.webp", frame: "/uploads/f.webp", corner: "none" });
  assert.ok(cornersOff);
  assert.deepEqual(withPicture(definition, "art", "frame", null, true).definition, { ...meanwhile, frameSlice: undefined });
  const ownCorner = withPicture({ ...before, art: { corner: "/uploads/c.webp" } }, "art", "frame", { url: "/uploads/f.webp" }, true);
  assert.equal(ownCorner.definition.art.corner, "/uploads/c.webp", "the player's own corner came off");
  assert.equal(ownCorner.cornersOff, false);
});

test("the player's own picture also stands in for the original's daytime one", () => {
  const day = APPEARANCE_THEME_IDS.find((id) => appearanceDefinition(id).artDay?.texture);
  assert.ok(day, "no built-in theme has a daytime surface to check with");
  const mine = customThemeArt({ ...plain(day), art: { texture: "/uploads/mine.webp" } });
  assert.equal(mine.artDay.texture, undefined);
  const both = customThemeArt({ ...plain(day), art: { texture: "/uploads/mine.webp" }, artDay: { texture: "/uploads/day.webp" } });
  assert.equal(both.artDay.texture, "/uploads/day.webp");
});

// ---- what is accepted ----

test("only two plain colours and this server's uploads are accepted", () => {
  const accepts = (change) => customThemeDefinitionSchema.safeParse({ ...plain("arcane"), ...change }).success;
  assert.ok(accepts({ colors: { surface: "#203040", accent: "#C08040" }, art: { frame: "/uploads/a.webp", corner: "none" } }));
  for (const colour of ["red", "#fff", "#203040; background: url(x)", "var(--x)", "#2030405"]) {
    assert.ok(!accepts({ colors: { surface: colour, accent: "#c08040" } }), colour);
  }
  for (const picture of ["https://example.com/a.webp", "//example.com/a.webp", "/uploads/../key", "/assets/a.webp", 'x") ; }', "data:image/png;base64,AAAA"]) {
    assert.ok(!accepts({ art: { texture: picture } }), picture);
    assert.ok(!accepts({ artDay: { cornerLower: picture } }), picture);
  }
  assert.ok(!accepts({ base: "no-such-theme" }));
});

test("the campaign setting takes a built-in theme or a custom one, and nothing else", () => {
  const read = (appearanceTheme) => gameSettingsSchema.safeParse({ appearanceTheme });
  assert.equal(gameSettingsSchema.parse({}).appearanceTheme, "genre");
  assert.equal(read("arcane").data?.appearanceTheme, "arcane");
  assert.equal(read("custom:abc-123").data?.appearanceTheme, "custom:abc-123");
  for (const value of ["custom:", "custom:a b", "custom:<x>", "nonsense"]) assert.ok(!read(value).success, value);
  assert.ok(isCustomThemeChoice(customThemeChoice(crypto.randomUUID())));
});

test("a look read back from the browser's storage is variables and nothing else", () => {
  const look = customThemeLook({ id: "x", name: "Copy", definition: plain("arcane"), updatedAt: "1" });
  assert.deepEqual(parseStoredLook(JSON.stringify(look)), look);
  assert.equal(parseStoredLook(JSON.stringify({ ...look, dark: { background: "red" } })), null);
  assert.equal(parseStoredLook("{"), null);
  assert.equal(parseStoredLook(null), null);
});

// ---- pictures ----

function canvas(size, paint) {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) data.set(paint(x / size, y / size), (y * size + x) * 4);
  }
  return { data, width: size, height: size };
}
const GREEN = [12, 240, 18, 255];
const CLEAR = [0, 0, 0, 0];
const IRON = [90, 70, 60, 255];
const frameOf = (rail, ground, margin = 0) => (x, y) => {
  const edge = Math.min(x, y, 1 - x, 1 - y);
  return edge >= margin && edge < margin + rail ? IRON : ground;
};

test("a frame on flat green, on magenta or already clear comes out cut and measured", () => {
  for (const ground of [GREEN, [250, 10, 245, 255], CLEAR]) {
    const outcome = prepareFrame(canvas(200, frameOf(0.1, ground, 0.04)));
    assert.ok("picture" in outcome, JSON.stringify(outcome.problem));
    const { picture, frameSlice } = outcome;
    assert.ok(picture.width < 200, "the empty margin was not trimmed");
    const middle = (Math.floor(picture.height / 2) * picture.width + Math.floor(picture.width / 2)) * 4;
    assert.equal(picture.data[middle + 3], 0, "the middle is not see-through");
    assert.equal(picture.data[3], 255, "the frame's own paint was taken out");
    assert.ok(frameSlice >= 11 && frameSlice <= 16, `the cut fell at ${frameSlice}`);
  }
});

test("green paint away from the edge stays green, and the fringe beside the cut does not", () => {
  const MOSS = [60, 110, 50, 255];
  const picture = cutOut(canvas(100, (x) => (x < 0.5 ? MOSS : GREEN)), "green");
  const at = (x) => [...picture.data.slice((50 * 100 + x) * 4, (50 * 100 + x) * 4 + 4)];
  assert.deepEqual(at(10), MOSS);
  assert.ok(at(49)[1] <= 60, `the fringe kept its green: ${at(49)}`);
  assert.equal(at(80)[3], 0);
});

test("a picture that cannot be used is refused for its own reason", () => {
  const problem = (prepare, paint) => prepare(canvas(160, paint)).problem;
  assert.equal(problem(prepareFrame, (x, y) => ((Math.floor(x * 20) + Math.floor(y * 20)) % 2 ? [200, 200, 200, 255] : [255, 255, 255, 255])), "background");
  assert.equal(problem(prepareFrame, () => CLEAR), "empty");
  assert.equal(problem(prepareFrame, frameOf(0.35, GREEN)), "middle");
  assert.equal(problem(prepareFrame, (x, y) => (y > 0.4 && y < 0.9 ? frameOf(0.1, GREEN)(x, (y - 0.4) * 2) : GREEN)), "shape");
  const piece = (x, y) => (x < 0.15 || y < 0.15 ? IRON : GREEN);
  assert.equal(problem(prepareFrame, piece), "sides", "a corner piece passed for a frame");
  assert.ok("picture" in prepareCorner(canvas(160, piece)));
  assert.equal(problem(prepareCorner, (x, y) => (piece(x, y) === IRON || (x > 0.7 && y > 0.7) ? IRON : GREEN)), "corner");
  assert.equal(backgroundOf(canvas(60, () => IRON)), "painted");
});

test("a bottom fitting sits flush at the bottom left and keeps the top right clear", () => {
  const lower = canvas(160, (x, y) => (x >= 0.05 && y < 0.9 && (x < 0.18 || y > 0.76) ? IRON : GREEN));
  assert.equal(prepareCorner(lower).problem, "corner");
  const { picture } = prepareCorner(lower, true);
  assert.equal(picture.width, picture.height);
  assert.deepEqual([...picture.data.slice(-4)], IRON);
  assert.equal(picture.data[3], 0, "padding belongs above a wide piece");
  const top = canvas(160, (x, y) => (x < 0.15 || y < 0.15 ? IRON : CLEAR));
  assert.equal(prepareCorner(top, true).problem, "corner");
});

test("colours offered from a picture are its ground and its strongest hue", () => {
  const { surface, accent } = colorsFrom(canvas(100, (x) => (x < 0.85 ? [30, 34, 48, 255] : [214, 120, 30, 255])));
  const [r, , b] = [1, 3, 5].map((at) => parseInt(accent.slice(at, at + 2), 16));
  assert.ok(r > b + 60, `the accent missed the orange: ${accent}`);
  assert.ok(parseInt(surface.slice(1, 3), 16) < 90, `the surface is not the dark ground: ${surface}`);
});

// ---- campaigns, copies and bundles ----

const db = getDatabase();
const userId = crypto.randomUUID();
db.prepare(`INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, 'x', ?)`).run(userId, "themer", nowIso());
const table = (title) => createCampaign(userId, { title, description: "", theme: "", maxPlayers: 4, startingLevel: 3, difficulty: "normal" });
const workshop = createWorkshop(userId, { title: "Looks" });

// A one-pixel PNG where the server keeps its uploads, for the bundle to read.
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const uploads = path.join(process.cwd(), "public", "uploads");
mkdirSync(uploads, { recursive: true });
const upload = `/uploads/${crypto.randomUUID()}.png`;
const wrote = [path.join(process.cwd(), "public", upload)];
writeFileSync(wrote[0], PIXEL);

try {
  const colors = { surface: "#203040", accent: "#4a7fd4" };
  const made = insertCustomTheme(workshop.id, "Harbour", { base: "tide", colors, art: { backdrop: upload, corner: "none", cornerLower: upload }, artDay: { cornerLower: upload } });

  test("a table wears its own copy, which the workshop cannot take away", () => {
    const campaign = table("Saltmarch");
    const copy = takeThemeIntoCampaign(made, campaign.id);
    assert.notEqual(copy.id, made.id);
    assert.equal(copy.campaignId, campaign.id);
    updateGameSettings(campaign.id, { appearanceTheme: customThemeChoice(copy.id) });
    const look = campaignThemeLook(getCampaignById(campaign.id));
    assert.equal(look.name, "Harbour");
    assert.match(look.dark["--theme-art-backdrop"], new RegExp(upload));

    // Edited in the workshop: the table keeps what it has until asked again,
    // and then the same copy is brought up to date, not a second one made.
    const edited = updateCustomTheme(made.id, { name: "Harbour by night" });
    assert.equal(campaignThemeLook(getCampaignById(campaign.id)).name, "Harbour");
    assert.equal(takeThemeIntoCampaign(edited, campaign.id).id, copy.id);
    assert.equal(listCustomThemes(campaign.id).length, 1);
    assert.equal(campaignThemeLook(getCampaignById(campaign.id)).name, "Harbour by night");

    const passing = insertCustomTheme(workshop.id, "Passing", plain("arcane"));
    const kept = takeThemeIntoCampaign(passing, campaign.id);
    deleteCustomTheme(passing.id);
    assert.ok(listCustomThemes(campaign.id).some((theme) => theme.id === kept.id), "deleting the workshop's theme took the table's");
  });

  test("everyone at the table may open the theme's pictures, and nobody else", () => {
    const person = (name) => {
      const id = crypto.randomUUID();
      db.prepare(`INSERT INTO users (id, username, password_hash, created_at) VALUES (?, ?, 'x', ?)`).run(id, name, nowIso());
      return { id };
    };
    const [player, stranger] = [person("seated"), person("elsewhere")];
    const campaign = table("Shared look");
    db.prepare(`INSERT INTO campaign_members (campaign_id, user_id, role, joined_at) VALUES (?, ?, 'player', ?)`).run(campaign.id, player.id, nowIso());
    assert.equal(mayReadMedia(player, upload), false, "the workshop's picture was open before the table wore it");
    takeThemeIntoCampaign(made, campaign.id);
    assert.equal(mayReadMedia(player, upload), true);
    assert.equal(mayReadMedia(stranger, upload), false);
  });

  test("a campaign never wears a theme that is not its own", () => {
    const campaign = table("Elsewhere");
    updateGameSettings(campaign.id, { appearanceTheme: customThemeChoice(made.id) });
    assert.equal(campaignThemeLook(getCampaignById(campaign.id)), null);
    updateGameSettings(campaign.id, { appearanceTheme: "arcane" });
    assert.equal(campaignThemeLook(getCampaignById(campaign.id)), null);
  });

  test("a copied campaign wears its own copy of the theme", () => {
    const campaign = table("Original");
    const worn = takeThemeIntoCampaign(made, campaign.id);
    updateGameSettings(campaign.id, { appearanceTheme: customThemeChoice(worn.id) });
    const outcome = cloneCampaign(userId, campaign.id);
    assert.ok("campaign" in outcome, outcome.error);
    const copy = getCampaignById(outcome.campaign.id);
    assert.notEqual(copy.gameSettings.appearanceTheme, customThemeChoice(worn.id));
    assert.equal(campaignThemeLook(copy)?.base, "tide");
    // Picked again after an edit, the copy's own row is brought up to date.
    const held = listCustomThemes(copy.id).length;
    takeThemeIntoCampaign(updateCustomTheme(made.id, { name: "Harbour at dawn" }), copy.id);
    assert.equal(listCustomThemes(copy.id).length, held, "the copied campaign got a second copy of the theme");
    assert.equal(campaignThemeLook(getCampaignById(copy.id)).name, "Harbour at dawn");
  });

  test("a workshop's themes come along in an import", () => {
    const campaign = table("Importer");
    const outcome = runContentImport({ sourceId: workshop.id, campaignId: campaign.id, selection: ["themes"], houseRulesMode: "replace" });
    assert.ok(!("error" in outcome), outcome.error);
    const [theme] = listCustomThemes(campaign.id);
    assert.deepEqual(theme.definition.colors, colors);
    assert.equal(theme.definition.art.backdrop, upload);
    assert.equal(getCampaignById(campaign.id).gameSettings.appearanceTheme, "genre", "an import put a theme on the table by itself");
  });

  test("a theme travels in a bundle with its colours and its pictures", () => {
    const exported = exportWorkshopBundle(workshop.id, { name: "Looks", blurb: "Themes.", inspiredBy: "Nothing" });
    assert.ok("bundle" in exported, exported.error);
    const [sent] = exported.bundle.themes;
    assert.match(sent.art.backdrop, /^data:image\/png;base64,/);
    assert.equal(sent.art.corner, "none");
    assert.equal(sent.art.cornerLower, sent.art.backdrop);
    assert.equal(sent.artDay.cornerLower, sent.art.backdrop);
    const arrived = importWorkshopBundle(userId, JSON.parse(JSON.stringify(exported.bundle)));
    assert.ok(!("error" in arrived), arrived.error);
    const id = arrived.workshop?.id ?? arrived.id ?? arrived.workshopId;
    const [theme] = listCustomThemes(id);
    assert.equal(theme.definition.base, "tide");
    assert.deepEqual(theme.definition.colors, colors);
    assert.equal(theme.definition.art.corner, "none");
    assert.match(theme.definition.art.backdrop, /^\/uploads\//);
    assert.notEqual(theme.definition.art.backdrop, upload);
    for (const pathOnServer of [theme.definition.art.cornerLower, theme.definition.artDay.cornerLower]) {
      assert.match(pathOnServer, /^\/uploads\//);
      assert.notEqual(pathOnServer, upload);
      const file = path.join(process.cwd(), "public", pathOnServer);
      wrote.push(file);
      assert.deepEqual(readFileSync(file), PIXEL);
    }
    const landed = path.join(process.cwd(), "public", theme.definition.art.backdrop);
    wrote.push(landed);
    assert.deepEqual(readFileSync(landed), PIXEL);
  });
} finally {
  for (const file of wrote) rmSync(file, { force: true });
  db.close();
  removeTempDir(dir);
}

// ---- the guide ----

test("the editor links to the player guide, where the guide is", () => {
  const editor = readFileSync(new URL("../src/app/workshop/themes/ThemeEditor.tsx", import.meta.url), "utf8");
  const linked = /open-game-master\/blob\/main\/(docs\/[^"]+)"/.exec(editor)?.[1];
  assert.ok(linked, "the theme editor has no link to the guide");
  assert.match(readFileSync(new URL(`../${linked}`, import.meta.url), "utf8"), /^# Make art for your own theme/);
});

test("the player guide carries the same prompts the editor copies", () => {
  const guide = readFileSync(new URL("../docs/custom-themes.md", import.meta.url), "utf8").replaceAll("\r\n", "\n");
  for (const [slot, prompt] of Object.entries(THEME_PROMPTS)) assert.ok(guide.includes(prompt), `docs/custom-themes.md has another prompt for ${slot}`);
});

console.log(`custom themes: ${passed} passed`);
