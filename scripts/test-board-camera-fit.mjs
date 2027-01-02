// The board's resting view (src/lib/battlemap/camera-fit.ts, issue 87): a
// board in a frame as tall as itself rests as it always did, and a board in
// a fixed window is shrunk until all of it shows.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { clearOfControls, fitCamera, minZoomFor, maxZoomFor, clampZoomTo, nearestTile, MIN_ZOOM, MAX_ZOOM } = await import("../src/lib/battlemap/camera-fit.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

test("a frame sized by its own board rests on the plain view", () => {
  // 20 by 15 tiles in a 400 px panel: the frame is 300 px tall.
  assert.deepEqual(fitCamera({ width: 400, height: 300 }, { width: 20, height: 15 }), { zoom: 1, x: 0, y: 0 });
  // Rounding either way is still the plain view.
  assert.deepEqual(fitCamera({ width: 401, height: 300 }, { width: 20, height: 15 }), { zoom: 1, x: 0, y: 0 });
});

test("a frame taller than its board rests on the plain view, the board in the middle of it", () => {
  // The enlarged tabletop: 400 px wide, 900 tall, a 300 px board centred.
  assert.deepEqual(fitCamera({ width: 400, height: 900 }, { width: 20, height: 15 }), { zoom: 1, x: 0, y: 300 });
  // A pixel of rounding slack is still the plain view, not half a pixel down.
  assert.deepEqual(fitCamera({ width: 400, height: 301 }, { width: 20, height: 15 }), { zoom: 1, x: 0, y: 0.5 });
});


test("a short window shrinks the board to show all of it, centred", () => {
  // The fight stage on a 1080p screen: 1188 by 562 for a 4:3 board.
  const fit = fitCamera({ width: 1188, height: 562 }, { width: 20, height: 15 });
  assert.ok(Math.abs(fit.zoom - 562 / 891) < 1e-9);
  assert.equal(fit.y, 0);
  // The board's width at that zoom, centred in the frame.
  assert.ok(Math.abs(fit.x - (1188 - 1188 * fit.zoom) / 2) < 1e-9);
  // And it does fill the height exactly.
  assert.ok(Math.abs(891 * fit.zoom - 562) < 1e-9);
});

test("a frame with no size yet is the plain view, not a division by zero", () => {
  assert.deepEqual(fitCamera({ width: 0, height: 0 }, { width: 20, height: 15 }), { zoom: 1, x: 0, y: 0 });
  assert.deepEqual(fitCamera({ width: 400, height: 300 }, { width: 0, height: 0 }), { zoom: 1, x: 0, y: 0 });
});

test("the view may zoom out as far as the fit, and no further than before otherwise", () => {
  assert.equal(minZoomFor({ zoom: 1, x: 0, y: 0 }), MIN_ZOOM);
  assert.equal(minZoomFor({ zoom: 0.3, x: 10, y: 0 }), 0.3);
  assert.equal(clampZoomTo(0.1, 0.3), 0.3);
  assert.equal(clampZoomTo(0.1, MIN_ZOOM), MIN_ZOOM);
  assert.equal(clampZoomTo(9, MIN_ZOOM), MAX_ZOOM);
  assert.equal(clampZoomTo(1.5, MIN_ZOOM), 1.5);
});

test("a square of a wide board can be brought up to the size one has on the widest ordinary board", () => {
  const largest = (width) => (390 / width) * clampZoomTo(99, MIN_ZOOM, maxZoomFor(width));
  assert.equal(maxZoomFor(12), MAX_ZOOM);
  assert.equal(maxZoomFor(24), MAX_ZOOM);
  for (const width of [30, 33, 49, 64]) {
    assert.ok(Math.abs(largest(width) - largest(24)) < 1e-9, `${width} across: ${largest(width)}px`);
  }
});

// The docked initiative strip stands in the frame's top left corner (PR 770
// moved it off the board below the docked layout only). A board that fills
// the frame put its first tiles under it.
const covers = (fit, frameWidth, board, clear) => {
  const tile = (frameWidth * fit.zoom) / board.width;
  // Tile 0,0's box in frame pixels against the corner.
  return fit.x < clear.width && fit.y < clear.height && fit.x + tile > 0 && fit.y + tile > 0;
};

test("a board that fills its frame rests clear of the corner's strip", () => {
  const strip = { width: 148, height: 90 };
  // A square board in a square frame: the plain fit starts at 0,0.
  const plain = fitCamera({ width: 400, height: 400 }, { width: 20, height: 20 });
  assert.ok(covers(plain, 400, { width: 20 }, strip), "the plain fit has tile 0,0 under the strip");
  const fit = fitCamera({ width: 400, height: 400 }, { width: 20, height: 20 }, strip);
  assert.ok(!covers(fit, 400, { width: 20 }, strip), `tile 0,0 is clear of the strip (${JSON.stringify(fit)})`);
  // Whole inside the frame.
  assert.ok(fit.x >= 0 && fit.y >= 0 && fit.x + 400 * fit.zoom <= 400 + 1e-9 && fit.y + 400 * fit.zoom <= 400 + 1e-9);
  // Below it, the larger of the two: 310 of 400 px tall against 252 wide.
  assert.ok(Math.abs(fit.zoom - 310 / 400) < 1e-9 && fit.y === 90);
});

test("a board in a wide frame rests beside the strip when that keeps it larger", () => {
  const strip = { width: 148, height: 90 };
  // 20 by 15 tiles in a 1188 by 562 frame: the fit is 750 wide, centred, so
  // its margin (219 px) already clears the strip and nothing moves.
  assert.deepEqual(fitCamera({ width: 1188, height: 562 }, { width: 20, height: 15 }, strip), fitCamera({ width: 1188, height: 562 }, { width: 20, height: 15 }));
  // A board as wide as that frame's height allows, with no margin left: it
  // moves beside the strip rather than shrinking under it.
  const frame = { width: 800, height: 600 };
  const fit = fitCamera(frame, { width: 20, height: 15 }, strip);
  assert.ok(!covers(fit, 800, { width: 20 }, strip), `tile 0,0 is clear (${JSON.stringify(fit)})`);
  assert.ok(fit.x + 800 * fit.zoom <= 800 + 1e-9 && fit.y + 600 * fit.zoom <= 600 + 1e-9, "whole inside the frame");
});

test("no strip, or one the margin already clears, leaves the fit as it was", () => {
  assert.deepEqual(fitCamera({ width: 400, height: 900 }, { width: 20, height: 15 }, null), { zoom: 1, x: 0, y: 300 });
  assert.deepEqual(fitCamera({ width: 400, height: 900 }, { width: 20, height: 15 }, { width: 148, height: 90 }), { zoom: 1, x: 0, y: 300 });
  assert.deepEqual(fitCamera({ width: 400, height: 300 }, { width: 20, height: 15 }, { width: 0, height: 0 }), { zoom: 1, x: 0, y: 0 });
});

// A 200 foot shot on a phone: a board of 46 by 14 squares across a window of
// 380 by 284, a hero two squares in from its right edge.
const phone = { width: 380, height: 284 };
const long = { width: 46, height: 14 };
const inFrame = (fit, tile) => {
  const square = (phone.width / long.width) * fit.zoom;
  return { right: fit.x + (tile.x + 1) * square, bottom: fit.y + (tile.y + 1) * square };
};
const hidden = (fit, controls) =>
  Array.from({ length: long.height }, (_, y) => inFrame(fit, { x: long.width - 3, y }))
    .some((box) => box.right > controls.left && box.bottom > controls.top);

test("a long board rests clear of the camera's buttons, both its ends on screen", () => {
  const plain = fitCamera(phone, long);
  // A player's four buttons: the board moves up and keeps its size.
  const player = { left: 344, top: 152 };
  assert.ok(hidden(plain, player), "at the plain fit the right end lies behind the buttons");
  const up = clearOfControls(plain, phone, long, player);
  assert.equal(up.zoom, 1);
  assert.ok(!hidden(up, player) && up.y >= 0, JSON.stringify(up));
  // A GM's six reach higher than the board is tall: a little smaller.
  const gm = { left: 344, top: 90 };
  const aside = clearOfControls(plain, phone, long, gm);
  assert.ok(aside.zoom > 0.85 && aside.zoom < 1, JSON.stringify(aside));
  assert.ok(!hidden(aside, gm) && aside.x >= 0 && aside.y >= 0, JSON.stringify(aside));
});

test("with the Hand over a long board its right end rests beside the buttons' column", () => {
  // The column rides up and down with the cards, so no height is clear of it.
  const desk = { width: 1020, height: 560 };
  const shot = { width: 32, height: 13 };
  const fit = fitCamera(desk, shot);
  const aside = clearOfControls(fit, desk, shot, { left: 980, top: 0 });
  assert.ok(aside.zoom > 0.9 && aside.zoom < fit.zoom, JSON.stringify(aside));
  assert.ok(aside.x + desk.width * aside.zoom <= 980.01 && aside.y >= 0, JSON.stringify(aside));
});

test("an ordinary board, and one with no room worth having, keep their fit beside the buttons", () => {
  const plain = { width: 20, height: 15 };
  const fit = fitCamera(phone, plain);
  assert.deepEqual(clearOfControls(fit, phone, plain, { left: 344, top: 152 }), fit);
  const rest = fitCamera(phone, long);
  assert.deepEqual(clearOfControls(rest, phone, long, { left: 120, top: 40 }), rest, "buttons in a row across a low window");
  assert.deepEqual(clearOfControls(rest, phone, long, { left: 344, top: 260 }), rest, "buttons under the board's own foot");
  assert.deepEqual(clearOfControls(rest, phone, long, null), rest);
});

test("the figure nearest the middle is found, and nobody on an empty board", () => {
  const tiles = [{ x: 2, y: 5 }, { x: 40, y: 5 }, { x: 34, y: 5 }];
  assert.equal(nearestTile(tiles, { x: 24, y: 5 }), tiles[2]);
  assert.equal(nearestTile([], { x: 24, y: 5 }), null);
});

console.log(`\n${passed} board fit checks passed`);
