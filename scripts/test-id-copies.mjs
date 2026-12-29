// A record's id as a small model copies it back (src/lib/dm/id-copy-logic.ts):
// one or two characters off, or with a block left out, it is still that id
// and no other; an id two could be meant by is nobody's.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { idMeant, mendIds } = await import("../src/lib/dm/id-copy-logic.ts");

const SARN = "fecedf24-12bd-446c-a20d-1728a0f2f2cd";
const ODE = "6a68d9c2-8b34-45ee-adf3-77d72fe4d9d6";
const ISK = "74028838-6496-4951-9be0-6ff3dc857ad4";
const FOE = "44a61716-8c95-4410-8f13-cb61a5b07d7d";
const ids = [SARN, ODE, ISK, FOE];

// Every form the run's model sent for the one hero.
for (const block of ["fedcdf24", "fededf24", "fececdf24", "fecef24", "fedcef24"]) {
  assert.equal(idMeant(SARN.replace("fecedf24", block), ids), SARN, block);
}
assert.equal(idMeant(SARN, ids), SARN);
assert.equal(idMeant(SARN.toUpperCase(), ids), SARN);
assert.equal(idMeant("44a61716-8c95-4410-cb61a5b07d7d", ids), FOE, "a block left out");
// Not close enough, or not an id at all.
assert.equal(idMeant("44a61716-8c95-4410-cb61a5b07d7e", ids), null, "a block left out and a letter changed");
assert.equal(idMeant("00000000-12bd-446c-a20d-1728a0f2f2cd", ids), null);
assert.equal(idMeant("Sarnivax", ids), null);
assert.equal(idMeant("", ids), null);
// Two it could be: neither.
const twins = ["aaaaaaaa-0000-4000-8000-000000000001", "aaaaaaaa-0000-4000-8000-000000000002"];
assert.equal(idMeant("aaaaaaaa-0000-4000-8000-000000000003", twins), null);
assert.equal(idMeant(twins[0], twins), twins[0], "each is still itself");

// In a call's arguments, wherever it stands, and nothing else is touched.
const wrong = SARN.replace("fecedf24", "fedcdf24");
const sent = JSON.stringify({ characterId: wrong, characterIds: [ODE, wrong], attacks: [{ targetEnemyId: FOE.replace("44a", "4a") }], reason: "a well-worn-out-and-weather-beaten-old-door-frame gives" });
assert.deepEqual(JSON.parse(mendIds(sent, ids)), { characterId: SARN, characterIds: [ODE, SARN], attacks: [{ targetEnemyId: FOE }], reason: "a well-worn-out-and-weather-beaten-old-door-frame gives" });
assert.equal(mendIds("{}", ids), "{}");
assert.equal(mendIds(sent, []), sent, "no id known, nothing changed");

console.log("test-id-copies: ok");
