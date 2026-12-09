// A player's dice look: what a stored record parses to, what the profile
// route accepts, and the tray config a look becomes. The parse is lenient
// (each bad field falls back alone) while the write check is strict, and
// two different looks must never map to the same library theme name.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { register } from "node:module";
import path from "node:path";
import { diceTextureFiles, pickableTextureIds } from "./lib/dice-textures.mjs";

const root = path.resolve(import.meta.dirname, "..");

register("./lib/register-alias.mjs", import.meta.url);

const {
  DEFAULT_DICE_LOOK,
  DICE_LOOK_PRESETS,
  DICE_MATERIALS,
  DICE_TEXTURES,
  contrastRatio,
  DICE_TRAY_LIGHT,
  diceLookKey,
  diceLookTheme,
  isValidDiceLook,
  numberOutline,
  numberOutlineWidth,
  READABLE_NUMBER_CONTRAST,
  parseDiceLook,
  sameDiceLook,
} = await import("../src/lib/dice/dice-look.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

test("nothing stored parses to the default look", () => {
  assert.deepEqual(parseDiceLook(undefined), DEFAULT_DICE_LOOK);
  assert.deepEqual(parseDiceLook(null), DEFAULT_DICE_LOOK);
  assert.deepEqual(parseDiceLook("junk"), DEFAULT_DICE_LOOK);
});

test("each bad field falls back on its own", () => {
  const look = parseDiceLook({
    face: "#123456",
    numbers: "red",
    outline: "#abcdef",
    texture: "velvet",
    material: "glass",
  });
  assert.equal(look.face, "#123456");
  assert.equal(look.numbers, DEFAULT_DICE_LOOK.numbers);
  assert.equal(look.outline, "#ABCDEF", "hex is normalised to upper case");
  assert.equal(look.texture, DEFAULT_DICE_LOOK.texture);
  assert.equal(look.material, "glass");
});

test("an empty outline means no outline and survives the parse", () => {
  assert.equal(parseDiceLook({ outline: "" }).outline, "");
  assert.equal(parseDiceLook({ outline: "none" }).outline, DEFAULT_DICE_LOOK.outline);
});

test("the strict check accepts every preset and refuses partial records", () => {
  for (const preset of DICE_LOOK_PRESETS) {
    assert.ok(isValidDiceLook(preset.look), `${preset.id} should be valid`);
  }
  assert.ok(isValidDiceLook(DEFAULT_DICE_LOOK));
  assert.equal(isValidDiceLook({ ...DEFAULT_DICE_LOOK, face: undefined }), false);
  assert.equal(isValidDiceLook({ ...DEFAULT_DICE_LOOK, texture: "velvet" }), false);
  assert.equal(isValidDiceLook({ ...DEFAULT_DICE_LOOK, outline: "black" }), false);
  assert.equal(isValidDiceLook({ ...DEFAULT_DICE_LOOK, face: "#fff" }), false);
  assert.equal(isValidDiceLook(null), false);
});

test("presets only use textures and materials the tray ships", () => {
  const textures = new Set(DICE_TEXTURES.map((entry) => entry.id));
  const materials = new Set(DICE_MATERIALS.map((entry) => entry.id));
  const ids = new Set();
  for (const preset of DICE_LOOK_PRESETS) {
    assert.ok(textures.has(preset.look.texture), `${preset.id}: texture ${preset.look.texture}`);
    assert.ok(materials.has(preset.look.material), `${preset.id}: material ${preset.look.material}`);
    assert.ok(!ids.has(preset.id), `duplicate preset id ${preset.id}`);
    ids.add(preset.id);
  }
});

test("the first preset is the tray's original look", () => {
  assert.ok(sameDiceLook(DICE_LOOK_PRESETS[0].look, DEFAULT_DICE_LOOK));
});

test("the theme names the look uniquely and maps colours to the library's words", () => {
  const theme = diceLookTheme(DEFAULT_DICE_LOOK);
  assert.equal(theme.theme_customColorset.background, DEFAULT_DICE_LOOK.face);
  assert.equal(theme.theme_customColorset.foreground, DEFAULT_DICE_LOOK.numbers);
  assert.equal(theme.theme_customColorset.outline, "#000000", "the default's gold numbers get a black outline");
  const bare = diceLookTheme({ ...DEFAULT_DICE_LOOK, numbers: "#000000" });
  assert.equal(bare.theme_customColorset.outline, "none", "numbers that stand out keep the library's 'none'");
  assert.equal(theme.theme_customColorset.texture, "paper");
  assert.equal(theme.theme_customColorset.material, "plastic");
  assert.equal(theme.theme_material, "plastic");
  assert.equal(theme.theme_customColorset.name, diceLookKey(DEFAULT_DICE_LOOK));

  const other = { ...DEFAULT_DICE_LOOK, outline: "#000000" };
  assert.notEqual(diceLookKey(other), diceLookKey(DEFAULT_DICE_LOOK));
  assert.equal(diceLookTheme(other).theme_customColorset.outline, "#000000");
  assert.equal(diceLookKey({ ...DEFAULT_DICE_LOOK }), diceLookKey(DEFAULT_DICE_LOOK), "same look, same name");
});

test("contrast follows WCAG: black on white is 21, a colour on itself is 1", () => {
  assert.equal(Math.round(contrastRatio("#000000", "#FFFFFF")), 21);
  assert.equal(contrastRatio("#FFFFFF", "#000000"), contrastRatio("#000000", "#FFFFFF"));
  assert.equal(contrastRatio("#F9B333", "#F9B333"), 1);
  assert.ok(contrastRatio("#F9B333", "#FFFFFF") < 2, "the default gold on white is the case that could not be read");
});

// With no outline chosen the tray outlines numbers too close to their
// face; a chosen outline is kept unless it would swallow the numbers.
test("numbers too close to their face get the black or white outline that stands out from them", () => {
  assert.equal(numberOutline(DEFAULT_DICE_LOOK), "#000000", "gold numbers: black");
  assert.equal(numberOutline({ ...DEFAULT_DICE_LOOK, face: "#000000", numbers: "#333333" }), "#FFFFFF", "dark grey numbers: white");
  assert.equal(numberOutline({ ...DEFAULT_DICE_LOOK, numbers: "#000000" }), "", "black on white needs none");
  assert.equal(numberOutline({ ...DEFAULT_DICE_LOOK, outline: "#123456" }), "#123456", "a chosen outline is kept");
});

test("a chosen outline too close to the number colour is set aside", () => {
  // Starry night as accounts saved it before the preset dropped its outline.
  const savedStarry = { face: "#091636", numbers: "#8597AD", outline: "#FFFFFF", texture: "speckles", material: "plastic" };
  assert.equal(numberOutline(savedStarry), "", "pale numbers on navy need no outline at all");
  assert.equal(
    numberOutline({ ...DEFAULT_DICE_LOOK, outline: "#FFE0A0" }),
    "#000000",
    "a pale outline round gold on white gives way to the black one",
  );
});

// Every preset reads: its numbers stand out from the face by themselves
// or carry an outline that stands out from the numbers.
test("every preset's numbers can be read", () => {
  for (const preset of DICE_LOOK_PRESETS) {
    const { look } = preset;
    const outline = numberOutline(look);
    const bare = contrastRatio(look.numbers, look.face);
    assert.ok(
      bare >= READABLE_NUMBER_CONTRAST || (outline && contrastRatio(outline, look.numbers) >= READABLE_NUMBER_CONTRAST),
      `${preset.id}: numbers ${look.numbers} on ${look.face} (${bare.toFixed(2)}:1), outline ${outline || "none"}`,
    );
    if (look.outline) {
      assert.ok(
        contrastRatio(look.outline, look.numbers) >= READABLE_NUMBER_CONTRAST,
        `${preset.id}: a chosen outline ${look.outline} must stand out from numbers ${look.numbers}`,
      );
    }
  }
});

test("the outline stroke grows with the number's type and leaves odd fonts alone", () => {
  // 85.33pt is what the library sets for a d20's number on a 256px face.
  assert.ok(Math.abs(numberOutlineWidth("85.33333333333333pt Arial") - 18.2) < 0.1);
  assert.ok(numberOutlineWidth("48pt Arial") < numberOutlineWidth("85pt Arial"));
  assert.equal(numberOutlineWidth("bold Arial"), 0);
  assert.equal(numberOutlineWidth(""), 0);
});

// Both trays share one light, bright enough that white reads as white;
// the library's own 0.7 and the old 0.8 and 0.9 rendered it grey.
test("both trays light their dice with the shared brightness and thicken the outlines", () => {
  assert.ok(DICE_TRAY_LIGHT > 1);
  for (const file of ["src/components/DiceLookEditor.tsx", "src/app/campaigns/[campaignId]/DiceOverlay.tsx"]) {
    const source = readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
    assert.match(source, /light_intensity: DICE_TRAY_LIGHT,/, `${file} uses the shared light`);
    assert.match(source, /\}\) as unknown as \w+;\n\s*thickenNumberOutlines\(box\);/, `${file} thickens outlines before the first throw`);
  }
});

// src/lib/dice/dice-number-outline.ts widens the outline by wrapping the
// library's face drawer; an update that renames it, or stops outlining
// with strokeText, would quietly bring back the hairline.
test("the dice library still draws its numbers where the outline wrap reaches them", () => {
  const dist = readFileSync(path.join(root, "node_modules", "@3d-dice", "dice-box-threejs", "dist", "dice-box-threejs.es.js"), "utf8");
  assert.match(dist, /\n\s*createTextMaterial\(/, "the face drawer is a createTextMaterial method");
  assert.match(dist, /this\.DiceFactory = new /, "the box keeps its factory as DiceFactory");
  assert.match(dist, /\.strokeText\(/, "outlines are stroked with strokeText");
});

// public/dice-box ships in every app, so it holds what a tray can load and
// nothing else: the image and bump map of each texture a look can pick, and
// no sounds while both trays keep them off.
test("the dice folder carries every texture a look can pick and nothing a tray never loads", () => {
  const keep = diceTextureFiles(root);
  assert.ok(keep, "the dice library's texture table is readable");
  assert.deepEqual(pickableTextureIds(root), DICE_TEXTURES.map((texture) => texture.id));
  const shipped = readdirSync(path.join(root, "public", "dice-box", "textures")).sort();
  assert.deepEqual(shipped, [...keep].sort());
  for (const file of ["src/components/DiceLookEditor.tsx", "src/app/campaigns/[campaignId]/DiceOverlay.tsx"]) {
    assert.match(readFileSync(path.join(root, file), "utf8"), /new DiceBox\([^)]*\{[^}]*sounds: false/s, `${file} runs its tray with sounds off`);
  }
  assert.equal(existsSync(path.join(root, "public", "dice-box", "sounds")), false);
});

console.log(`test-dice-look: ${passed} checks passed`);
