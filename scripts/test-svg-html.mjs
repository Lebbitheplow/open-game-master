// Issue 1599: Safari (every browser on an iPad and an iPhone) paints HTML in an
// SVG's foreignObject over everything the SVG draws after it, at its own
// scale, as soon as that HTML has a layer of its own: a canvas, a fade, a
// transform. The battle map's painted ground sat in one and hid every figure.
// HTML goes beside the SVG as a layer of the page (BattleMapGrid.tsx).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src", import.meta.url));
const holders = readdirSync(src, { recursive: true })
  .map(String)
  .filter((file) => /\.(tsx|jsx|ts|js|css)$/.test(file))
  .filter((file) => /<foreignObject\b|createElement(?:NS)?\([^)]*["']foreignObject["']/.test(readFileSync(join(src, file), "utf8")));
assert.deepEqual(holders, [], "no page puts HTML inside an SVG");
console.log("ok: no foreignObject in src");
