import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
const { rulebookArrival } = await import("../src/lib/rulebook/arrival-logic.ts");
const spell = new URLSearchParams("page=fireball");
const wizard = new URLSearchParams("page=wizard&at=arcane-recovery");
for (const native of [false, true]) {
  const first = rulebookArrival(null, spell, native);
  assert.deepEqual(first, { page: "fireball", at: "" });
  assert.strictEqual(rulebookArrival(first, spell, native), first, "stable external-store snapshot");
  const next = rulebookArrival(first, wizard, native);
  if (native) {
    assert.deepEqual(next, { page: "wizard", at: "arcane-recovery" });
    assert.notStrictEqual(next, first, "another native arrival opens the requested page");
    assert.strictEqual(rulebookArrival(next, wizard, native), next);
    assert.deepEqual(rulebookArrival(next, new URLSearchParams("page=wizard&at=spellcasting"), native), { page: "wizard", at: "spellcasting" });
    assert.strictEqual(rulebookArrival(next, new URLSearchParams("page=wizard&at=arcane-recovery&unused=1"), native), next);
  } else {
    assert.strictEqual(next, first, "the web reader's own address changes never restart it");
  }
  assert.deepEqual(first, { page: "fireball", at: "" }, "original arrival is immutable");
}
assert.deepEqual(rulebookArrival(null, new URLSearchParams(), true), { page: "", at: "" });
console.log("Rulebook arrivals: native page/anchor changes, stable snapshots, immutable arrivals and web turn preservation passed.");
