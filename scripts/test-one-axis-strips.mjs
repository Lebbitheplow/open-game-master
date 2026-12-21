// A strip or a rail scrolls one way. A scroller that hides its scrollbar is
// one of them (the table's tab rail, the phone's tab bar, the Hand's row,
// the board's tools), and each must name the other axis hidden: left unsaid,
// CSS computes it to auto as well, and a single pixel sticking out on that
// axis lets a tablet or a phone drag and bounce the strip both ways at once.
// The table's tab rail did, on an iPad, for the one-pixel mark beside its
// chosen tab.
//
// Held in every stylesheet and every className. The same in a real page:
// scripts/browser/scenarios/172-one-axis-strips.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";

const ROOT = path.resolve(import.meta.dirname, "..");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`ok: ${name}`);
}

function files(dir, ext, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files(full, ext, out);
    else if (entry.name.endsWith(ext)) out.push(full);
  }
  return out.sort();
}

const SCROLLS = /^(auto|scroll)$/;

test("a stylesheet rule that hides its scrollbar and scrolls one axis hides the other", () => {
  const loose = [];
  let strips = 0;
  for (const file of files(path.join(ROOT, "src", "app"), ".css")) {
    postcss.parse(fs.readFileSync(file, "utf8"), { from: file }).walkRules((rule) => {
      const own = new Map();
      rule.each((node) => {
        if (node.type === "decl") own.set(node.prop, node.value.replace(/\s*!important/, "").trim());
      });
      if (own.get("scrollbar-width") !== "none") return;
      const x = own.get("overflow-x");
      const y = own.get("overflow-y");
      const scrollsX = x !== undefined && SCROLLS.test(x);
      const scrollsY = y !== undefined && SCROLLS.test(y);
      if (!scrollsX && !scrollsY) return;
      strips += 1;
      if (scrollsX && scrollsY) return; // a pane that says it scrolls both ways means it
      if (scrollsX && y !== "hidden" && y !== "clip") loose.push(`${path.relative(ROOT, file)}: ${rule.selector} scrolls sideways and leaves overflow-y unsaid`);
      if (scrollsY && x !== "hidden" && x !== "clip") loose.push(`${path.relative(ROOT, file)}: ${rule.selector} scrolls up and down and leaves overflow-x unsaid`);
    });
  }
  assert.ok(strips >= 6, `the scan finds the sheets' strips (${strips})`);
  assert.deepEqual(loose, [], "name the other axis hidden beside the one that scrolls");
});

test("a className that hides its scrollbar and scrolls one axis hides the other", () => {
  const loose = [];
  let strips = 0;
  for (const file of files(path.join(ROOT, "src"), ".tsx")) {
    fs.readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        if (!/no-scrollbar|\[scrollbar-width:none\]/.test(line)) return;
        const x = /(^|[\s"'`])overflow-x-(auto|scroll)\b/.test(line);
        const y = /(^|[\s"'`])overflow-y-(auto|scroll)\b/.test(line);
        if (!x && !y) return;
        strips += 1;
        if (x && y) return;
        const at = `${path.relative(ROOT, file)}:${index + 1}`;
        if (x && !/overflow-y-(hidden|clip)\b/.test(line)) loose.push(`${at} scrolls sideways and leaves overflow-y unsaid`);
        if (y && !/overflow-x-(hidden|clip)\b/.test(line)) loose.push(`${at} scrolls up and down and leaves overflow-x unsaid`);
      });
  }
  assert.ok(strips >= 10, `the scan finds the components' strips (${strips})`);
  assert.deepEqual(loose, [], "name the other axis hidden beside the one that scrolls (overflow-y-hidden with overflow-x-auto, and the reverse)");
});

console.log(`\n${passed} passed`);
