// What a page costs while nobody touches it. Safari's engine repaints on its
// main thread whatever a stylesheet animates that is not a transform or an
// opacity, and composites a filtered or blended layer again on every frame
// it moves, so a decoration that loops forever is paid for on every frame of
// a four hour session. This suite holds the lines that were crossed once:
//
// - the ambient dust carries no filter and no blend mode (its tile ships
//   already crushed to its bright cores, scripts/lib/dust-crush.mjs);
// - an animation that never ends moves by transform or opacity alone, with
//   a ledger of the ones that still do not, which may only shrink;
// - the drifting backdrop is paced by a timer, not by asking for every
//   display frame only to find it is not yet time.
//
// The same in a real page, with the table covering the backdrop and a
// phone's height-only resizes: scripts/browser/scenarios/171-idle-cost.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import sharp from "sharp";
import { crushDust, crushPixel } from "./lib/dust-crush.mjs";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (file) => fs.readFileSync(path.join(ROOT, file), "utf8");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok: ${name}`);
}

// Every stylesheet the app ships: globals.css and the sheets it imports.
function sheets() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".css")) out.push(full);
    }
  };
  walk(path.join(ROOT, "src", "app"));
  return out.sort();
}

await test("the dust layer wears no filter and no blend mode, on the layer or on what it paints", () => {
  // Every sheet, the appearance themes' too: Noir once turned the dust grey
  // with a filter of its own, and now lays a grey tile.
  let rules = 0;
  for (const file of sheets()) {
    postcss.parse(fs.readFileSync(file, "utf8"), { from: file }).walkRules((rule) => {
      if (!rule.selector.includes(".ambient-dust")) return;
      rules += 1;
      rule.walkDecls((decl) => {
        assert.ok(
          !["filter", "backdrop-filter", "mix-blend-mode", "background-blend-mode", "mask", "mask-image", "-webkit-mask-image"].includes(decl.prop),
          `${path.relative(ROOT, file)}: ${rule.selector} sets ${decl.prop}: the layer is larger than the window and moves on every frame, so the browser works that out sixty times a second on every page`,
        );
      });
    });
  }
  assert.ok(rules >= 4, "the dust layer's rules were found (furniture.css and the Noir theme)");
  assert.ok(/html\[data-appearance="noir"\] \.ambient-dust::before \{ background-image: url\("\/assets\/ui\/dust-motes-grey\.webp"\); \}/.test(read("src/app/styles/themes/noir.css")), "Noir's grey dust is a tile, not a filter");
});

await test("the dust tiles ship crushed: colour over transparency, a few lit pixels, a fraction of the painted tile's weight", async () => {
  for (const id of ["dust-motes", "dust-motes-grey"]) {
    const file = path.join(ROOT, "public", "assets", "ui", `${id}.webp`);
    const { data, info } = await sharp(fs.readFileSync(file)).raw().toBuffer({ resolveWithObject: true });
    assert.equal(info.channels, 4, `${id} has an alpha channel`);
    let lit = 0;
    let clear = 0;
    let grey = true;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > 0) {
        lit += 1;
        if (data[i] !== data[i + 1] || data[i + 1] !== data[i + 2]) grey = false;
      } else clear += 1;
    }
    const share = lit / (lit + clear);
    assert.ok(share > 0.005 && share < 0.1, `between a half and ten per cent of ${id} is lit (${(share * 100).toFixed(2)}%): motes, not a haze`);
    assert.equal(grey, id === "dust-motes-grey", `${id} is ${id === "dust-motes-grey" ? "grey" : "gold"}`);
    assert.ok(fs.statSync(file).size < 40_000, `${id} is a few kilobytes, not the hundred the painted tile weighed`);
    const entry = JSON.parse(read("public/assets/ui/manifest.json")).parts.find((part) => part.id === id);
    assert.equal(entry.bytes, fs.statSync(file).size, `the manifest records the shipped ${id}`);
  }
});

await test("the crush is the old filter chain: black stays clear, a bright core comes out gold at the old strength", () => {
  assert.deepEqual(crushPixel(0, 0, 0), [0, 0, 0]);
  // Below the contrast filter's cut (0.5 - 0.5/9) nothing is left.
  assert.deepEqual(crushPixel(0.44, 0.4, 0.3), [0, 0, 0]);
  const [r, g, b] = crushPixel(1, 1, 1);
  // contrast(9) brightness(.42) grayscale(1) sepia(1) saturate(2.2) of white.
  assert.ok(Math.abs(r - 0.635) < 0.01 && Math.abs(g - 0.499) < 0.01 && Math.abs(b - 0.256) < 0.01, `white comes out gold (${r.toFixed(3)}, ${g.toFixed(3)}, ${b.toFixed(3)})`);
  // Noir's chain stopped at the grey: contrast(9) brightness(.42) grayscale(1).
  assert.deepEqual(crushPixel(1, 1, 1, "grey").map((v) => Math.round(v * 1000)), [420, 420, 420]);
  const out = crushDust(Buffer.from([0, 0, 0, 255, 255, 255]), 3);
  assert.deepEqual([...out.subarray(0, 4)], [0, 0, 0, 0], "a dark pixel is fully clear");
  assert.equal(out[4], 255, "the brightest channel is carried by the alpha");
  assert.equal(out[7], Math.round(r * 255), "and the alpha is what the screen blend laid on the page");
});

// ---- animations that never end ----

// Properties a browser's compositor moves without painting again.
const CHEAP = new Set(["transform", "opacity", "translate", "rotate", "scale"]);

// The endless animations that still repaint, each with where it runs. The
// list may only shrink: a new one fails here, and so does an entry that has
// been put right and not taken out. Before adding to it, try what the Hand's
// foil and the turn plate do (hand.css, board.css): paint once, then move the
// painted thing by transform or fade it by opacity.
const STILL_REPAINTS = {
  "fx-dash": "the turn ring's marching dashes, a ring one tile wide, for a fight",
  "aura-breathe": "a token's aura, while it has one",
  "zone-dark": "a spell zone's fill, while the spell stands",
  "zone-glow": "a spell zone's fill, while the spell stands",
  "zone-flicker": "a spell zone's fill, while the spell stands",
  "zone-edge-flow": "a spell zone's edge, while the spell stands",
  "sound-breathe": "a playing layer in the Sound panel, 3rem wide, while the panel is open",
  "foil": "the lobby's Begin button, until the table begins",
  "begin-glow": "the lobby's Begin button, until the table begins",
  "death-beat": "a dying character's plate, until they are stable",
  "candle-flicker": "the online candle, 8px",
  "holo": "an epic loot moment, for its few seconds",
  "announce-brightness": "a scene title, for its few seconds",
  "cine-card-aura": "the one Hand card that is picked, until it is played",
  "gm-timer-done": "the GM's table timer when it runs out",
  "gm-plate-breathe": "the TV view's current-turn plate",
  "gm-sand-fall": "the TV view's hourglass",
  "pool-socket-breathe": "an open socket in the character creator",
  "skeleton-sweep": "a loading placeholder, until its content lands",
  "map-marching": "the map editor's selection",
  "area-aim-breathe": "a spell area while it is being aimed",
  "area-aim-flow": "a spell area while it is being aimed",
  "board-arrow-flow": "the arrow to a target while aiming",
  "board-reticle-turn": "the reticle on a target while aiming",
  "wf-flow": "a link in the workshop's world web",
};

await test("an animation that never ends moves by transform or opacity alone", () => {
  const props = new Map();
  const endless = new Set();
  const names = new Set();
  const roots = sheets().map((file) => postcss.parse(fs.readFileSync(file, "utf8"), { from: file }));
  for (const root of roots) {
    root.walkAtRules("keyframes", (rule) => {
      names.add(rule.params.trim());
      const seen = props.get(rule.params.trim()) ?? new Set();
      rule.walkDecls((decl) => {
        if (!decl.prop.startsWith("--") && decl.prop !== "animation-timing-function") seen.add(decl.prop);
      });
      props.set(rule.params.trim(), seen);
    });
  }
  for (const root of roots) {
    root.walkDecls((decl) => {
      // One animation of a list at a time: "drift 48s infinite, fade-in 1s"
      // loops only the first.
      for (const one of decl.value.split(/,(?![^(]*\))/)) {
        if (!/\binfinite\b/.test(one)) continue;
        for (const word of one.trim().split(/\s+/)) {
          if (names.has(word)) endless.add(word);
        }
      }
    });
  }
  assert.ok(endless.has("dust-drift") && endless.has("hand-edge-shimmer") && endless.has("board-plate-breathe"), "the scan finds the loops it is about");
  const repaints = [...endless].filter((name) => [...props.get(name)].some((prop) => !CHEAP.has(prop))).sort();
  const unlisted = repaints.filter((name) => !(name in STILL_REPAINTS));
  assert.deepEqual(
    unlisted.map((name) => `${name} animates ${[...props.get(name)].filter((prop) => !CHEAP.has(prop)).join(", ")}`),
    [],
    "an endless animation of anything but transform and opacity is painted again on every frame for as long as it shows",
  );
  const mended = Object.keys(STILL_REPAINTS).filter((name) => !repaints.includes(name));
  assert.deepEqual(mended, [], "these no longer repaint (or no longer loop): take them out of STILL_REPAINTS");
});

await test("the drifting contours are paced by a timer and stand still under Lighter motion", () => {
  const source = read("src/app/TopoBackground.tsx");
  const frame = Number(/const FRAME_MS = (\d+);/.exec(source)?.[1]);
  assert.ok(frame >= 100, `the contours are redrawn at most ten times a second (every ${frame} ms)`);
  assert.ok(/setTimeout\(\(\) => \{\s*timer = undefined;\s*raf = window\.requestAnimationFrame\(frame\);/.test(source), "one frame is asked for when the next drawing is due");
  assert.ok(!/requestAnimationFrame\(tick\)/.test(source), "no loop asks for every display frame");
  assert.ok(/useLowEffects\(\)/.test(source) && /still \|\| low/.test(source), "Lighter motion draws the contours once");
  assert.ok(!/segments\.push|const top = \{/.test(source), "no point objects or segment lists are built per cell");
});

await test("a covered backdrop is said on <html>, where the stylesheet rests the dust", () => {
  assert.ok(/document\.documentElement\.dataset\.backdrop = "covered"/.test(read("src/lib/backdrop-cover.ts")));
  assert.ok(/html\[data-backdrop="covered"\] \.ambient-dust \{ display: none; \}/.test(read("src/app/styles/furniture.css")));
});

console.log(`\n${passed} passed`);
