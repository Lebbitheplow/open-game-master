// The Atlas's "Across" and "Down" fields (src/lib/worldforge/point-draft-logic.ts):
// they follow the point when it moves elsewhere, but for the number being
// typed. A pin moved with the arrow keys is saved as it moves, and its save
// coming back while the next number was half typed put both fields back to
// the point, so Enter saved nothing (the Atlas journey in the browser suite
// failed on it on slow runners).
import assert from "node:assert/strict";
import { test } from "vitest";

const { followPoint, pointDraft, pointPercent } = await import("../src/lib/worldforge/point-draft-logic.ts");

test("the fields show a point in percent, to one decimal", () => {
  assert.equal(pointPercent(0.6000000000000001), 60);
  assert.equal(pointPercent(0.3333), 33.3);
  assert.deepEqual(pointDraft({ x: 0.5, y: 0.25 }), { x: "50", y: "25" });
});

test("with nothing being typed, both fields follow the point", () => {
  assert.deepEqual(followPoint({ x: "50", y: "50" }, { x: 0.6, y: 0.5 }, null), { x: "60", y: "50" });
});

test("a number being typed is kept when the point's save comes back", () => {
  // The pin was at 55 across when "3" of "30" was typed into Down; the save
  // of the arrow key's move lands and the point reads 60 across.
  assert.deepEqual(followPoint({ x: "55", y: "3" }, { x: 0.6, y: 0.5 }, "y"), { x: "60", y: "3" });
  assert.deepEqual(followPoint({ x: "7", y: "50" }, { x: 0.6, y: 0.4 }, "x"), { x: "7", y: "40" });
});
