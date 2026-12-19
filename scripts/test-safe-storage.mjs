// Audit F12: a browser that refuses storage (Safari with every cookie
// blocked, a page inside another site's frame, some in-app webviews) throws
// on the read itself, and preferences read while a page first draws threw
// from render: the locale read alone left every page blank. Those reads and
// writes go through src/lib/safe-storage.ts, and every other use of storage
// in src/ sits in a try of its own, which the last check here keeps true.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

// A browser that refuses storage: naming it throws.
const refusing = {
  get localStorage() {
    throw new DOMException("The operation is insecure.", "SecurityError");
  },
  get sessionStorage() {
    throw new DOMException("The operation is insecure.", "SecurityError");
  },
  addEventListener() {},
  removeEventListener() {},
  dispatchEvent() {
    return true;
  },
};
function working() {
  const rows = new Map();
  return {
    rows,
    localStorage: {
      getItem: (key) => (rows.has(key) ? rows.get(key) : null),
      setItem: (key, value) => void rows.set(key, String(value)),
      removeItem: (key) => void rows.delete(key),
    },
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return true;
    },
  };
}

const { readStored, writeStored } = await import("../src/lib/safe-storage.ts");

await test("with no window (the server's render) nothing is stored and nothing throws", () => {
  assert.equal(readStored("odm.any"), null);
  writeStored("odm.any", "x");
  assert.equal(readStored("odm.any"), null);
});

await test("storage that works is read and written as it is", () => {
  const browser = working();
  globalThis.window = browser;
  assert.equal(readStored("odm.locale"), null);
  writeStored("odm.locale", "fr");
  assert.equal(browser.rows.get("odm.locale"), "fr");
  assert.equal(readStored("odm.locale"), "fr");
  writeStored("odm.locale", null);
  assert.equal(browser.rows.has("odm.locale"), false);
  assert.equal(readStored("odm.locale"), null);
});

await test("storage that refuses reads as nothing stored, and a choice still holds for the visit", () => {
  globalThis.window = refusing;
  assert.equal(readStored("odm.some-choice"), null);
  assert.doesNotThrow(() => writeStored("odm.some-choice", "de"));
  assert.equal(readStored("odm.some-choice"), "de", "a switch pressed in a browser without storage still switches");
  writeStored("odm.some-choice", null);
  assert.equal(readStored("odm.some-choice"), null);
  // Storage that works again is the one read: the kept copy is not a second truth.
  writeStored("odm.some-choice", "es");
  const browser = working();
  globalThis.window = browser;
  assert.equal(readStored("odm.some-choice"), null);
});

await test("the preferences a page reads as it draws do not throw where storage is refused", async () => {
  globalThis.window = refusing;
  const { readLocaleChoice } = await import("../src/lib/locale.tsx");
  assert.equal(readLocaleChoice(), "auto", "every page reads the reader's language as it draws");
  const { readMotionChoice, readTurnChime, writeTurnChime } = await import("../src/lib/effects-mode.ts");
  assert.equal(readMotionChoice(), "auto");
  assert.equal(readTurnChime(), true);
  assert.doesNotThrow(() => writeTurnChime(false));
  assert.equal(readTurnChime(), false);
  const { paintedMapsOn, writePaintedMaps } = await import("../src/lib/painted-maps.ts");
  assert.equal(paintedMapsOn(), true);
  assert.doesNotThrow(() => writePaintedMaps(false));
  assert.equal(paintedMapsOn(), false);
  const { readVolume } = await import("../src/app/campaigns/[campaignId]/useNarrationAudio.ts");
  assert.equal(readVolume(), 0.8);
});

// Whether a use of storage sits inside a try block: walk back through the
// braces to the blocks that enclose it.
function insideTry(lines, index) {
  let depth = 0;
  for (let at = index; at >= 0; at -= 1) {
    const text = at === index ? lines[at].slice(0, lines[at].search(/(?:local|session)Storage/)) : lines[at];
    for (let column = text.length - 1; column >= 0; column -= 1) {
      if (text[column] === "}") {
        depth += 1;
      } else if (text[column] === "{") {
        if (depth > 0) {
          depth -= 1;
        } else if (/\btry\s*$/.test(text.slice(0, column))) {
          return true;
        }
      }
    }
  }
  return false;
}

await test("no file in src/ reads or writes storage outside a try, except through the guarded helper", () => {
  const src = fileURLToPath(new URL("../src/", import.meta.url));
  const bare = [];
  let uses = 0;
  for (const entry of fs.readdirSync(src, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !/\.tsx?$/.test(entry.name)) continue;
    const file = path.join(entry.parentPath, entry.name);
    const relative = path.relative(src, file).split(path.sep).join("/");
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, index) => {
      // A comment may name storage; code may not, outside a try.
      if (/^\s*(?:\/\/|\*|\/\*|\{\/\*)/.test(line) || !/\b(?:local|session)Storage\b/.test(line)) return;
      uses += 1;
      if (!insideTry(lines, index)) bare.push(`src/${relative}:${index + 1}`);
    });
  }
  assert.ok(uses > 20, "the scan found the files that use storage");
  // The helper's own two uses are in its try blocks, so it needs no exception.
  assert.deepEqual(bare, [], "these lines touch localStorage or sessionStorage where a refusal would throw: use readStored / writeStored from @/lib/safe-storage, or put the use in a try");
});

console.log(`test-safe-storage: ${passed} passed`);
