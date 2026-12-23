// Whether a phone's soft keyboard has taken room from the page: at rest the
// window as it is now is the page, and while something is being written only
// a fall below the page's height counts. Pure: no window, no database, no
// server.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { KEYBOARD_ROOM, pageAtRest, keyboardTookRoom } = await import(
  "../src/app/campaigns/[campaignId]/soft-keyboard-logic.ts"
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const size = (width, height) => ({ width, height });

test("writing keeps the taller height at this width", () => {
  const full = size(390, 844);
  const rest = pageAtRest(full, size(390, 844), true);
  const typing = pageAtRest(rest, size(390, 544), true);
  assert.deepEqual(typing, full);
  assert.equal(keyboardTookRoom(typing, 544), true);
  assert.deepEqual(pageAtRest(typing, size(390, 900), true), size(390, 900), "a window that grew is the page");
});

test("at rest a shorter window is the new page", () => {
  const full = size(390, 740);
  const half = size(390, 370);
  const split = pageAtRest(full, half, false);
  assert.deepEqual(split, half, "a split screen loses height with no keyboard");
  assert.equal(keyboardTookRoom(split, 370), false, "740 to 370 is no keyboard");
  assert.equal(keyboardTookRoom(split, 120), true, "a keyboard over that half still is one");
});

test("a turned phone starts over even while writing", () => {
  const portrait = size(390, 844);
  const landscape = pageAtRest(portrait, size(844, 390), true);
  assert.deepEqual(landscape, size(844, 390));
  assert.deepEqual(pageAtRest(landscape, size(844, 140), true), size(844, 390), "the old width's height is not kept");
});

test("an address bar coming back (56 px) is not a keyboard", () => {
  const rest = size(390, 844);
  assert.equal(KEYBOARD_ROOM, 150);
  assert.equal(keyboardTookRoom(rest, 844 - 56), false);
});

test("a keyboard's 250 and 330 px are room taken", () => {
  const rest = size(390, 844);
  assert.equal(keyboardTookRoom(rest, 844 - 250), true);
  assert.equal(keyboardTookRoom(rest, 844 - 330), true);
});

test("the window growing back ends it", () => {
  const rest = size(390, 844);
  assert.equal(keyboardTookRoom(rest, 844 - 330), true);
  assert.equal(keyboardTookRoom(rest, 844), false);
  const grew = pageAtRest(rest, size(390, 900), true);
  assert.equal(keyboardTookRoom(grew, 900), false);
});

console.log(`${passed} soft keyboard tests passed`);
