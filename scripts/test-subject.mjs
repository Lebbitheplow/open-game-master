// Whose subject a Cast member is (the factions design, step 5; src/lib/
// world/subject-logic.ts): worked out from the ruler of their homeland, or
// with none named of the place they live in. Pure: no database.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { HOMELAND_IS, homelandOf, isHomelandTie, subjectFacts, subjectPlace, subjectSentence } = await import("../src/lib/world/subject-logic.ts");
const { LINK_LABELS } = await import("../src/lib/worldforge/model.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const PLACES = { vessen: "Vessen", orrin: "Orrin", ford: "The Ford" };
const nameOf = (id) => PLACES[id] ?? "";
const link = (to, extra = {}) => ({ from: "npc:mira", to: `location:${to}`, label: HOMELAND_IS, veracity: "known", ...extra });

test("the homeland is a link so worded from a Cast member to a place", () => {
  assert.ok(LINK_LABELS.includes(HOMELAND_IS), "the link editor offers the word");
  assert.equal(isHomelandTie("homeland is", "npc", "location"), true);
  assert.equal(isHomelandTie("Homeland Is", "npc", "location"), true);
  assert.equal(isHomelandTie("homeland is", "faction", "location"), false, "a group has no homeland");
  assert.equal(isHomelandTie("homeland is", "npc", "faction"), false);
  assert.equal(isHomelandTie("lives in", "npc", "location"), false);
  assert.equal(isHomelandTie("formerly homeland is", "npc", "location"), false);
});

test("a true link names it; a false belief, another's link and a place this table does not have name none", () => {
  assert.deepEqual(homelandOf([link("orrin")], "npc:mira", nameOf), { placeId: "orrin", open: true });
  assert.deepEqual(homelandOf([link("orrin", { veracity: "hidden" })], "npc:mira", nameOf), { placeId: "orrin", open: false });
  assert.equal(homelandOf([link("orrin", { veracity: "believed" })], "npc:mira", nameOf), null);
  assert.equal(homelandOf([link("orrin", { from: "npc:tam" })], "npc:mira", nameOf), null);
  assert.equal(homelandOf([link("gone")], "npc:mira", nameOf), null);
  assert.equal(homelandOf([{ ...link("orrin"), to: "faction:orrin" }], "npc:mira", nameOf), null);
  assert.equal(homelandOf([link("orrin", { label: "lives in" })], "npc:mira", nameOf), null);
  assert.equal(homelandOf([], "npc:mira", nameOf), null);
});

test("of two, the one the world knows of, then the first by name, whatever the order of rows", () => {
  const two = [link("vessen", { veracity: "hidden" }), link("orrin")];
  assert.equal(homelandOf(two, "npc:mira", nameOf).placeId, "orrin");
  assert.equal(homelandOf([...two].reverse(), "npc:mira", nameOf).placeId, "orrin");
  const known = [link("vessen"), link("orrin"), link("ford")];
  assert.equal(homelandOf(known, "npc:mira", nameOf).placeId, "orrin");
  assert.equal(homelandOf([...known].reverse(), "npc:mira", nameOf).placeId, "orrin");
});

test("the homeland's ruler is asked when one is set, else the ruler of where they live", () => {
  assert.deepEqual(subjectPlace({ placeId: "orrin", open: true }, "ford"), { placeId: "orrin", through: "homeland" });
  assert.deepEqual(subjectPlace(null, "ford"), { placeId: "ford", through: "home" });
  assert.equal(subjectPlace(null, null), null);
});

test("what the entry shows: the homeland, whose subject, through which place, and whether the world knows", () => {
  const crown = { name: "the Crown of Vessen", open: true };
  assert.deepEqual(subjectFacts({ homeland: null, ruler: crown, through: "home", place: "The Ford" }), { subjectOf: "the Crown of Vessen", subjectByHome: "The Ford" });
  assert.deepEqual(subjectFacts({ homeland: { name: "Orrin", open: true }, ruler: crown, through: "homeland", place: "Orrin" }), { homeland: "Orrin", subjectOf: "the Crown of Vessen", subjectByHomeland: "Orrin" });
  assert.deepEqual(subjectFacts({ homeland: { name: "Orrin", open: true }, ruler: null, through: "homeland", place: "Orrin" }), { homeland: "Orrin" }, "a homeland nobody rules: a subject of nobody, not of where they live");
  assert.deepEqual(subjectFacts({ homeland: null, ruler: null, through: "home", place: "The Ford" }), {});
  assert.deepEqual(subjectFacts({ homeland: null, ruler: null, through: null, place: "" }), {});
  assert.deepEqual(subjectFacts({ homeland: null, ruler: { ...crown, open: false }, through: "home", place: "The Ford" }), { subjectOf: "the Crown of Vessen", subjectByHome: "The Ford", subjectSecret: true });
  assert.deepEqual(
    subjectFacts({ homeland: { name: "Orrin", open: false }, ruler: crown, through: "homeland", place: "Orrin" }),
    { homeland: "Orrin", homelandSecret: true, subjectOf: "the Crown of Vessen", subjectByHomeland: "Orrin", subjectSecret: true },
    "a secret homeland makes whose subject they are a secret too",
  );
});

test("in a sentence, for Ask and the storyteller's search", () => {
  assert.equal(subjectSentence({ subjectOf: "the Crown of Vessen", subjectByHome: "The Ford" }), "A subject of the Crown of Vessen, who rules The Ford, where they live.");
  assert.equal(subjectSentence({ homeland: "Orrin", subjectOf: "the Regency", subjectByHomeland: "Orrin" }), "A subject of the Regency, who rules their homeland, Orrin.");
  assert.equal(subjectSentence({ homeland: "Orrin" }), "");
  assert.equal(subjectSentence({}), "");
  assert.equal(subjectSentence(undefined), "");
});

console.log(`${passed} tests passed`);
