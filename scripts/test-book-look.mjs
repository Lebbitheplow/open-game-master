// What a PDF book wears: every visual theme, and one a player made, as inks
// that read on paper and artwork that is really served; the frame laid round
// a box; and a short chapter's columns levelled. Pure and offline.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { APPEARANCE_THEMES } = await import("../src/lib/appearance-themes.ts");
const { contrastOnPaper, firstLook, frameBand, frameCuts, lookInks, lookSources, PLAIN_LOOK } = await import("../src/lib/book/book-look-logic.ts");
const { customThemeLook } = await import("../src/lib/custom-themes/look.ts");
const { buildAdventureBookPdf, drawable } = await import("../src/lib/book/book-pdf.ts");
const { coverShade, placeBlock } = await import("../src/lib/book/book-sections.ts");
const { Flow, geometryFor } = await import("../src/lib/book/book-flow.ts");
const { collectionOf } = await import("../src/lib/book/book-entry-logic.ts");
const { readPdfInNode } = await import("./lib/pdf-read-node.mjs");

const served = (path) => existsSync(new URL(`../public${path}`, import.meta.url));

// ---- every theme prints ----
const seen = new Set();
for (const { id } of APPEARANCE_THEMES) {
  const inks = lookInks(id);
  assert.ok(contrastOnPaper(inks.title) >= 7, `${id}: titles read on paper`);
  assert.ok(contrastOnPaper(inks.label) >= 4.5, `${id}: small capitals read on paper`);
  assert.ok(contrastOnPaper(inks.rule) >= 2.2, `${id}: a rule shows on paper`);
  seen.add(JSON.stringify(inks));
  const from = lookSources(id);
  for (const slot of ["texture", "panel", "band", "frame"]) assert.ok(served(from[slot]), `${id}: its ${slot} is served (${from[slot]})`);
  for (const slot of ["corner", "cornerLower", "coverCorner", "coverCornerLower"]) assert.ok(!from[slot] || served(from[slot]), `${id}: its ${slot} is served (${from[slot]})`);
  assert.ok(from.slice > 0.03 && from.slice < 0.4, `${id}: its frame can be cut`);
}
assert.equal(seen.size, APPEARANCE_THEMES.length, "no two themes print in the same inks");

// ---- a theme a player made ----
const made = (definition) => customThemeLook({ id: "t1", name: "Mine", updatedAt: "1", definition: { colors: null, art: {}, artDay: {}, ...definition } });
{
  const look = made({ base: "gothic", colors: { surface: "#f4f0d0", accent: "#ffee00" }, art: { backdrop: "/uploads/mine.webp", corner: "/uploads/corner.webp", frame: "none" } });
  const inks = lookInks(look.base, look);
  assert.notDeepEqual(inks, lookInks("gothic"), "its own colours, not the original's");
  assert.ok(contrastOnPaper(inks.title) >= 7 && contrastOnPaper(inks.label) >= 4.5, "bright yellow is darkened until it reads");
  const from = lookSources(look.base, look);
  assert.equal(from.panel, "/uploads/mine.webp");
  assert.equal(from.band, "/uploads/mine.webp", "by day too, where the original had its own day picture");
  assert.equal(from.corner, "/uploads/corner.webp");
  assert.equal(from.frame, "", "a frame taken away stays away");
  assert.equal(from.texture, lookSources("gothic").texture, "what was not changed is the original's");
}
{
  const look = made({ base: "tide" });
  assert.deepEqual(lookInks(look.base, look), lookInks("tide"), "a copy with its colours left alone prints as the original");
  assert.deepEqual(lookSources(look.base, look), lookSources("tide"));
}

// ---- the look a workshop's book opens on ----
const mine = [{ choice: "custom:a", workshopId: "other" }, { choice: "custom:b", workshopId: "here" }];
assert.equal(firstLook(mine, { workshopId: "here", theme: "gothic" }), "custom:b", "the theme made in this workshop");
assert.equal(firstLook(mine, { workshopId: "here", theme: "custom:a" }), "custom:a", "the one it is set to comes first");
assert.equal(firstLook(mine, { workshopId: "bare", theme: "gothic" }), "gothic");

// ---- the frame ----
{
  const box = { x: 10, y: 20, w: 300, h: 500 };
  const cuts = frameCuts(box, 25, 0.125);
  const area = cuts.reduce((sum, cut) => sum + cut.w * cut.h, 0);
  assert.ok(Math.abs(area - (300 * 500 - 250 * 450)) < 0.01, "the rails and corners cover the band once");
  for (const cut of cuts) {
    assert.ok(cut.x >= 9.99 && cut.y >= 19.99 && cut.x + cut.w <= 310.01 && cut.y + cut.h <= 520.01, "inside the box");
    assert.ok(cut.from.x + cut.from.w <= 1.001 && cut.from.y + cut.from.h <= 1.001, "inside the picture");
  }
  const side = cuts.filter((cut) => cut.x === 10 && cut.from.h > 0.2);
  assert.equal(side.length, 3, "a long rail repeats");
  const squash = side[0].h / side[0].from.h / (25 / 0.125);
  assert.ok(squash > 0.7 && squash < 1.4, "and is not pulled out of shape");
  assert.ok(frameBand(25, 0.21) > frameBand(25, 0.05), "corners that reach further in are laid wider");
}

// ---- the shade behind a painted cover's words ----
{
  const bands = coverShade({ width: 612, height: 792 }, 300, 150);
  const at = (y) => 1 - bands.filter((op) => y > op.y && y < op.y + op.h).reduce((left, op) => left * (1 - op.opacity), 1);
  assert.ok(at(780) > 0.7 && at(500) > 0.7, "as deep behind the last line as the first");
  assert.ok(at(100) > 0.7, "and at the foot");
  assert.ok(at(320) < 0.02, "the middle of the picture is left alone");
  for (let y = 324; y < 780; y += 2) assert.ok(at(y + 2) >= at(y) - 1e-9 && at(y + 2) - at(y) < 0.05, "with no step to see");
}

// ---- a short page's columns are levelled ----
{
  const face = { widthOf: (text, size) => text.length * size * 0.5, covers: () => true };
  const faces = { serif: face, bold: face, italic: face, display: face, displayBold: face };
  const flow = new Flow(geometryFor("letter"), faces, () => null);
  flow.newPage();
  const lay = (target) => {
    for (let block = 0; block < 6; block += 1) {
      target.stop();
      target.advance(60);
    }
    return { page: target.pageIndex, col: target.col, y: target.y };
  };
  const end = lay(flow);
  assert.equal(flow.balance(end), 3, "half of six blocks");
  const again = new Flow(geometryFor("letter"), faces, () => null);
  again.newPage();
  again.breaks = new Set([3]);
  const level = lay(again);
  assert.deepEqual([again.pages.length, level.col], [1, 1]);
  assert.ok(Math.abs(again.bandTop - level.y - 180) < 0.01);
  assert.equal(again.balance(level), null, "a page with both columns in use is left alone");
}

// ---- a place's name stays with its map ----
{
  const face = { widthOf: (text, size) => text.length * size * 0.5, covers: () => true };
  const flow = new Flow(geometryFor("letter"), { serif: face, bold: face, italic: face, display: face, displayBold: face }, () => ({ width: 300, height: 200 }));
  flow.newPage();
  flow.advance(flow.bandTop - geometryFor("letter").bottom - 120);
  placeBlock({ flow, t: (key) => key, refs: new Map(), contents: [], locale: "en", look: PLAIN_LOOK }, { name: "The Salt Gate", partOf: "", picture: "", map: "gate", description: "", truth: "", connections: [] });
  assert.equal(flow.col, 1, "too little room for the map moves its name along");
  assert.ok(flow.pages[0].ops.filter((op) => op.k === "text").every((op) => op.x > 300), "with nothing left behind");
}

// ---- a dressed book, and one whose art did not load ----
const font = (name) => new Uint8Array(readFileSync(new URL(`../public/assets/fonts/book/${name}.ttf`, import.meta.url)));
const fonts = { serif: font("book-serif"), bold: font("book-serif-bold"), italic: font("book-serif-italic"), display: font("book-display"), displayBold: font("book-display-bold") };
const icon = { bytes: new Uint8Array(readFileSync(new URL("../public/icon-192.png", import.meta.url))), format: "png" };
const names = ["paper", "texture", "panel", "band", "frame", "corner", "medallion", "compass", "mark"];
const look = {
  ...lookInks("arcane"),
  art: { paper: "look:paper", texture: "look:texture", panel: "look:panel", bands: ["look:band", "look:gone"], frame: { src: "look:frame", slice: 0.2 }, corner: "look:corner", coverCorner: "look:corner", medallion: "look:medallion", compass: "look:compass", mark: "look:mark", cornerLower: undefined },
};
const lots = Array.from({ length: 8 }, (_, index) => ({ kind: "item", name: `Lamp ${index}`, data: { desc: "It burns all night and asks for nothing in return.", rarity: "common" } }));
const collection = collectionOf(lots, [], { title: "Lamps", author: "A. Writer" });
const t = (key, vars) => key.replace(/\{(\w+)\}/g, (_, name) => String(vars?.[name] ?? ""));
const build = (extra) => buildAdventureBookPdf(collection, { fonts, images: new Map(), t, locale: "en", pageSize: "letter", ...extra });
const plain = await build({});
const dressed = await build({ look, images: new Map(names.map((name) => [`look:${name}`, icon])) });
const bare = await build({ look });
const words = async (bytes) => {
  const pages = (await readPdfInNode(bytes)).pages;
  return JSON.stringify(pages).match(/Lamp \d/g)?.length ?? 0;
};
for (const [name, bytes] of Object.entries({ plain, dressed, bare })) assert.ok((await words(bytes)) >= 8, `${name}: every entry is printed as words`);
assert.deepEqual(drawable(look, new Map([["look:band", 1]])).art, { bands: ["look:band"] }, "art that did not load is not asked for");
assert.deepEqual(drawable(PLAIN_LOOK, new Map()), PLAIN_LOOK);

console.log("book look: themes, a player's own theme, frames, level columns and missing art verified");
