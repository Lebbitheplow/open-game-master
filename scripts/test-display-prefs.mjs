// Text size, Motion and Reading font (src/components/DisplayOptions.tsx):
// the build step that lets Text size reach pixel font sizes, Still opening
// the sheets' reduced-motion blocks, the stored choices and what they come
// to, and every script that asks whether to move asking the one helper that
// knows about Still.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";
import postcss from "postcss";
register("./lib/register-alias.mjs", import.meta.url);

const { readableRem, sheetFontsToRem } = await import("./lib/font-rem.mjs");
const { default: fontRem } = await import("./postcss-font-rem.mjs");
const { stillMediaText } = await import("../src/lib/motion-still.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed++;
  console.log(`ok: ${name}`);
}

await test("a pixel font size or line height is the same rem at the default root", () => {
  assert.equal(readableRem("font-size", "13px"), "0.8125rem");
  assert.equal(readableRem("font-size", "16px"), "1rem");
  assert.equal(readableRem("font-size", "12.5px"), "0.7813rem");
  assert.equal(readableRem("line-height", " 20px !important"), "1.25rem !important");
  for (const kept of ["1.2", "1.5em", "calc(11px + 1vw)", "clamp(12px, 2vw, 16px)", "inherit", "120%", "var(--text-mark)", "0.9rem"]) {
    assert.equal(readableRem("font-size", kept), kept, `${kept} already says what it means`);
  }
});

await test("no text is set under 12px, whichever unit says it", () => {
  for (const small of ["11px", "9px", "7.5px", "0.6875rem", ".57rem"]) {
    assert.equal(readableRem("font-size", small), "0.75rem", small);
  }
  assert.equal(readableRem("font-size", "8px !important"), "0.75rem !important");
  assert.equal(readableRem("line-height", "11px"), "0.875rem", "a line has room for the letters it now holds");
  assert.equal(readableRem("font-size", "0"), "0");
  assert.equal(readableRem("font-size", "0px"), "0rem", "text hidden by its size stays hidden");
});

await test("a whole sheet: only font-size and line-height, never a variable or another property", () => {
  const sheet = ".a{font-size:13px;padding:11px}.b{line-height:20px}.c{--gap:11px;font-size:var(--gap)}.d{border-width:2px;font-size:9px!important}";
  assert.equal(
    sheetFontsToRem(sheet),
    ".a{font-size:0.8125rem;padding:11px}.b{line-height:1.25rem}.c{--gap:11px;font-size:var(--gap)}.d{border-width:2px;font-size:0.75rem !important}",
  );
  assert.equal(sheetFontsToRem("@media (max-width: 640px) { .e { font-size: 13px } }"), "@media (max-width: 640px) { .e { font-size: 0.8125rem } }");
});

await test("the PostCSS plugin turns what Tailwind writes for text-[13px] and leaves the rest", async () => {
  const input = ".text-\\[13px\\]{font-size:13px}.leading-\\[14px\\]{line-height:14px}.x{font-size:12px !important;width:12px}.y{font-size:1rem}";
  const { css } = await postcss([fontRem()]).process(input, { from: undefined });
  assert.equal(css, ".text-\\[13px\\]{font-size:0.8125rem}.leading-\\[14px\\]{line-height:0.875rem}.x{font-size:0.75rem !important;width:12px}.y{font-size:1rem}");
});

await test("the PostCSS plugin is the one postcss.config.mjs runs, after Tailwind", async () => {
  const { default: config } = await import("../postcss.config.mjs");
  const names = Object.keys(config.plugins);
  assert.equal(names[0], "@tailwindcss/postcss");
  assert.ok(names[1].endsWith(path.join("scripts", "postcss-font-rem.mjs")), names[1]);
  assert.ok(path.isAbsolute(names[1]), "Turbopack's PostCSS worker cannot find the plugin by a relative name");
});

await test("Still opens every reduced-motion block and shuts every no-preference one", () => {
  assert.equal(stillMediaText("(prefers-reduced-motion: reduce)"), "(min-width: 0px)");
  assert.equal(stillMediaText("(prefers-reduced-motion:reduce)"), "(min-width: 0px)");
  assert.equal(stillMediaText("(prefers-reduced-motion)"), "(min-width: 0px)");
  assert.equal(stillMediaText("screen and (prefers-reduced-motion: reduce)"), "screen and (min-width: 0px)");
  assert.equal(stillMediaText("(prefers-reduced-motion: reduce) and (max-width: 640px)"), "(min-width: 0px) and (max-width: 640px)");
  assert.equal(stillMediaText("(prefers-reduced-motion: no-preference)"), "(max-width: 0px) and (min-width: 1px)");
  assert.equal(stillMediaText("(max-width: 640px)"), null, "a block that does not ask about motion is left alone");
});

// A browser's storage and its reduced-motion answer, for effects-mode.ts.
const store = new Map();
let deviceReduces = false;
// The device's reduced-motion setting, changed as a browser changes it: the
// query's change event, which effects-mode.ts keeps its answer by.
const deviceListeners = new Set();
const setDevice = (reduces) => {
  deviceReduces = reduces;
  for (const listener of deviceListeners) listener({ matches: reduces });
};
let deviceMemory = 8;
globalThis.window = {
  localStorage: {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  },
  matchMedia: (query) => ({
    get matches() { return query.includes("prefers-reduced-motion") && deviceReduces; },
    addEventListener(type, listener) { if (query.includes("prefers-reduced-motion")) deviceListeners.add(listener); },
    removeEventListener(type, listener) { deviceListeners.delete(listener); },
  }),
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {},
};
globalThis.Event = class { constructor(type) { this.type = type; } };
Object.defineProperty(globalThis, "navigator", { value: { get deviceMemory() { return deviceMemory; } }, configurable: true });
const motion = await import("../src/lib/effects-mode.ts");

await test("Motion: what each choice comes to, and the device's own setting always winning", () => {
  const read = () => ({ choice: motion.readMotionChoice(), effects: motion.readEffectsMode(), still: motion.prefersReducedMotion() });
  assert.deepEqual(read(), { choice: "auto", effects: "full", still: false }, "Match device on a capable device: everything moves");
  motion.writeMotionChoice("low");
  assert.deepEqual(read(), { choice: "low", effects: "low", still: false }, "Lighter: the board's extras off, the page still moves");
  motion.writeMotionChoice("still");
  assert.deepEqual(read(), { choice: "still", effects: "low", still: true }, "Still: nothing moves, the board's extras with it");
  assert.equal(store.get("odm:effects"), "still");
  motion.writeMotionChoice("auto");
  assert.equal(store.has("odm:effects"), false, "Match device stores nothing");
  deviceMemory = 2;
  motion.writeMotionChoice("auto");
  assert.deepEqual(read(), { choice: "auto", effects: "low", still: false }, "Match device on a 2 GB phone: Lighter");
  assert.equal(motion.autoMotion(), "low");
  motion.writeMotionChoice("full");
  assert.equal(motion.readEffectsMode(), "full", "Full overrides the device's memory");
  deviceMemory = 8;
  setDevice(true);
  motion.writeMotionChoice("full");
  assert.equal(motion.prefersReducedMotion(), true, "the device asking for less motion wins over Full: the sheets read it directly");
  assert.equal(motion.readEffectsMode(), "low");
  motion.writeMotionChoice("auto");
  assert.equal(motion.autoMotion(), "still");
  setDevice(false);
  motion.writeMotionChoice("auto");
});

await test("an effects choice stored before Motion existed still reads", () => {
  store.set("odm:effects", "low");
  motion.writeMotionChoice(motion.readMotionChoice());
  assert.equal(motion.readEffectsMode(), "low");
  assert.equal(motion.readMotionChoice(), "low");
  store.set("odm:effects", "nonsense");
  assert.equal(motion.readMotionChoice(), "auto");
  store.delete("odm:effects");
});

const theme = await import("../src/lib/theme-mode.ts");
await test("Text size runs from 90% to 150% and Reading font from Book to Plain", () => {
  assert.equal(theme.UI_SCALE_MIN, 0.9);
  assert.equal(theme.UI_SCALE_MAX, 1.5);
  assert.equal(theme.clampScale(2), 1.5);
  assert.equal(theme.clampScale(0.5), 0.9);
  assert.equal(theme.clampScale(Number.NaN), 1);
  assert.equal(theme.readLettering(), "book");
});

// Every script that asks whether to move asks prefersReducedMotion() (or a
// hook over it), so Still reaches it. One that asked the browser directly
// would go on moving for a reader who picked Still.
await test("nothing outside effects-mode.ts asks the browser about reduced motion directly", () => {
  const offenders = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) {
        const source = fs.readFileSync(full, "utf8");
        if (/matchMedia\??\.?\(\s*["'`]\(prefers-reduced-motion/.test(source)) offenders.push(path.relative(process.cwd(), full));
      }
    }
  };
  walk(path.resolve(import.meta.dirname, "../src"));
  const allowed = new Set([path.join("src", "lib", "effects-mode.ts"), path.join("src", "lib", "theme-mode.ts")]);
  assert.deepEqual(offenders.filter((file) => !allowed.has(file)), []);
});

// data-motion marks an element the press answers (src/lib/motion/answer.ts):
// on <html> it made a tap during a theme's arrival bounce the whole page and
// cut the arrival off. Motion's own mark on <html> is data-reduced-motion.
await test("Motion never marks <html> with the press's data-motion", () => {
  const source = fs.readFileSync(path.resolve(import.meta.dirname, "../src/lib/effects-mode.ts"), "utf8");
  assert.doesNotMatch(source, /dataset\.motion\b/);
  assert.match(source, /dataset\.reducedMotion/);
});

console.log(`${passed} display preference checks passed`);
