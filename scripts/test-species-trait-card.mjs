// Issue 1540: a workshop species' trait sat on the character sheet as a bare
// name with no ⓘ, while every class feature and feat beside it opened a card.
// The sheet asked only the bundled tables for a feature's words, and the
// paragraph a species' author wrote lives on the species' own row. The chip
// now opens that row at the trait (the way a pack background's feature opens
// its background), and the card reads that trait's words alone; the pick of
// the species' own choice reads the words its author gave the option.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { call } from "./lib/enforce-campaign.mjs";
import { openWorld } from "./lib/enforce-world.mjs";

const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
const help = await import("../src/lib/help/index.ts");
const { contentReadingData } = await import("../src/lib/content/published-reading-logic.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const world = await openWorld();
const detail = await world.route("content/[kind]/[slug]");

const species = createHomebrew(world.owner.id, {
  kind: "race",
  name: "Emberkin",
  data: {
    desc: "Folk of the cooling lava fields.",
    size: "Medium",
    speed: { walk: 30 },
    languages: ["Common"],
    traits: [
      "**_Ember Blood._** Your blood runs hot. You are at ease in the cold of a mountain night,",
      "and snow melts where you sleep.",
      "",
      "**Cinder Sight.** You see through smoke as if it were clear air.",
      "",
      "**_Quiet._**",
    ].join("\n"),
    variants: {
      label: "Heritage",
      options: [{ name: "Storm", description: "Born under a thunderhead, you never flinch at lightning." }, { name: "Ash" }],
    },
  },
});
const raceId = `homebrew:${species.id}`;

// The card as the sheet's chip opens it (src/components/ui/InfoDialog.tsx
// ContentBody): the row by the chip's reference, read at the chip's name.
async function card(reference) {
  world.signIn(world.owner);
  const answer = await call(detail, "GET", undefined, { kind: reference.kind, slug: reference.slug }, `http://test/api/content/${reference.kind}/${encodeURIComponent(reference.slug)}`);
  assert.equal(answer.status, 200, `the species row answers (${answer.status})`);
  return help.describeContentEntry(contentReadingData(answer.json.entry), reference.name);
}

await test("a workshop species' trait opens a card, and the card reads that trait's own words", async () => {
  const chip = { name: "Ember Blood", source: "race" };
  const reference = help.speciesTraitReference(chip, raceId, "fighter", "");
  assert.deepEqual(reference, { kind: "races", slug: raceId, name: "Ember Blood" });
  assert.equal(await card(reference), "Your blood runs hot. You are at ease in the cold of a mountain night, and snow melts where you sleep.");
  // A trait typed with plain bold reads the same way, by whatever case the sheet holds.
  assert.equal(await card(help.speciesTraitReference({ name: "cinder sight", source: "race" }, raceId)), "You see through smoke as if it were clear air.");
});

await test("the pick of the species' own choice reads the words its author gave that option", async () => {
  assert.equal(await card(help.speciesTraitReference({ name: "Heritage (Storm)", source: "race" }, raceId)), "Born under a thunderhead, you never flinch at lightning.");
});

await test("a trait or option with no words of its own opens the species, never an empty card", async () => {
  for (const name of ["Quiet", "Heritage (Ash)", "Fire Resistance"]) {
    assert.equal(await card(help.speciesTraitReference({ name, source: "race" }, raceId)), "Folk of the cooling lava fields.", name);
  }
});

await test("a bundled lineage's lines, a class feature and a story feature keep the cards they had", () => {
  assert.equal(help.speciesTraitReference({ name: "Darkvision 60 ft", source: "race" }, "hill_dwarf"), null, "a bundled lineage describes itself");
  assert.equal(help.speciesTraitReference({ name: "Darkvision 60 ft", source: "race" }, "odm-hill-dwarf"), null, "and so does the pack's copy of one");
  assert.equal(help.speciesTraitReference({ name: "Ember Blood", source: "class" }, raceId), null);
  assert.equal(help.speciesTraitReference({ name: "Ember Blood", source: "story" }, raceId), null);
  assert.equal(help.speciesTraitReference({ name: "Ember Blood", source: "race" }, ""), null, "no species, nothing to open");
  // A trait the bundled text already explains keeps that text.
  assert.ok(help.describeFeature("fighter", "", "Second Wind"));
  assert.equal(help.speciesTraitReference({ name: "Second Wind", source: "race" }, raceId, "fighter"), null);
});

await test("a species asked for whole still reads whole, and a background's feature still opens at the feature", () => {
  const data = { desc: "Folk of the cooling lava fields.", traits: "**_Ember Blood._** Your blood runs hot." };
  assert.equal(help.describeContentEntry(data), "Folk of the cooling lava fields.");
  assert.equal(help.describeContentEntry(data, "Emberkin"), "Folk of the cooling lava fields.", "a name that is no trait's");
  const background = { desc: "A servant at court.", feature: "Servant's Invisibility", feature_desc: "Nobody notices you at work." };
  assert.match(help.describeContentEntry(background, "Servant's Invisibility") ?? "", /^\*\*Feature: Servant's Invisibility\.\*\* Nobody notices you at work\.$/);
});

console.log(`\ntest-species-trait-card: ${passed} passed`);
