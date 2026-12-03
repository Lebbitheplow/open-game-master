// A background written in the workshop, or copied there from a published
// one, is that background at character creation: the builder offers its
// skills, tools, languages, kit and coin, and the server holds a character
// to them (SRD 5.1, Backgrounds). Before, a workshop background kept only
// prose, and a copy of the Criminal read "Deception, Stealth" as one skill
// and its 15 gp as a kit line, so the character it made was refused or
// short.
import assert from "node:assert/strict";
import "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";
import { openCreation } from "./lib/enforce-creation.mjs";
import { openBuilder } from "./lib/enforce-builder.mjs";

const { test, finish } = suite("test-enforce-workshop-backgrounds");
const { world, atTable } = await openCreation();
const builder = await openBuilder();
const { bundledBackgroundRows } = await import("../src/lib/workshop/catalog-mechanics.ts");
const { draftFromCatalog } = await import("../src/app/workshop/homebrew/draft.ts");
const { mergedBackgroundOptions } = await import("../src/lib/characters/options.ts");
const { backgroundGrantsFor } = await import("../src/lib/characters/catalog.ts");
const homebrew = await world.route("homebrew");

// "Start from" the builder's Criminal, renamed and saved by the table's DM.
async function brewCopy(id, name) {
  const [row] = bundledBackgroundRows(id, []).filter((entry) => entry.slug === id);
  assert.ok(row, `the bundled ${id} is not offered to start from`);
  const { data } = draftFromCatalog("background", row);
  world.signIn(world.owner);
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "background", name, data }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  const slug = `homebrew:${body.entry.id}`;
  const [option] = mergedBackgroundOptions([{ slug, name, source: "homebrew", documentSlug: "homebrew", data: body.entry.data }]).filter((entry) => entry.id === slug);
  return option;
}

const fence = await brewCopy("criminal", "Fence");

function buildFence(fields = {}) {
  return builder.build({
    race: "dragonborn",
    class: "wizard",
    background: fence,
    scores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 },
    chosenSkills: ["arcana", "history"],
    cantrips: ["Light", "Mage Hand", "Fire Bolt"],
    spells: ["Sleep", "Shield", "Identify", "Detect Magic", "Feather Fall", "Charm Person"],
    bookPrepared: ["Sleep", "Shield", "Identify"],
    racialAncestry: "red",
    ...fields,
  });
}

await test("A workshop copy of the Criminal grants the Criminal's skills, tools and coin, and the server reads it the same.", async () => {
  assert.deepEqual(fence.skills, ["deception", "stealth"]);
  assert.equal(fence.purse, 15);
  const served = backgroundGrantsFor(fence.id, world.owner.id);
  assert.deepEqual(served?.skills, ["deception", "stealth"], "the server reads the copy differently");
  const built = buildFence();
  assert.equal(built.blocker, null, built.blocker?.message);
  const { status, sheet, error } = await atTable(built.sheet);
  assert.equal(status, 201, error);
  for (const skill of ["deception", "stealth"]) {
    assert.ok(sheet.proficiencies.skills.includes(skill), `the character lacks ${skill}: ${sheet.proficiencies.skills}`);
  }
  assert.ok(sheet.proficiencies.tools.some((tool) => /thieves/i.test(tool)), `tools: ${sheet.proficiencies.tools}`);
  assert.ok(sheet.features.some((feature) => feature.name.startsWith("Criminal Contact")), "the copy's feature was not granted");
});

await test("The server writes the workshop background's skills itself, and refuses a skill it does not grant.", async () => {
  const built = buildFence();
  const without = built.sheet.proficiencies.skills.filter((skill) => skill !== "stealth");
  const short = await atTable({ ...built.sheet, proficiencies: { ...built.sheet.proficiencies, skills: without } });
  assert.equal(short.status, 201, short.error);
  assert.ok(short.sheet.proficiencies.skills.includes("stealth"), "the background's Stealth was not written");
  const forged = await atTable({ ...built.sheet, proficiencies: { ...built.sheet.proficiencies, skills: [...without, "persuasion"] } });
  assert.equal(forged.status, 400, "a skill neither the class nor the background grants was accepted");
  assert.match(forged.error ?? "", /persuasion/i);
});

await test("A workshop background is its author's: another DM's table does not offer it.", async () => {
  const stranger = world.addUser("another-dm");
  assert.equal(backgroundGrantsFor(fence.id, stranger.id), null);
});

// The old picks were read back off the installed catalogs, which an English
// browser never loads: the server read a French GM's gaming set, the
// browser showed the character none. The server's catalogs are set aside
// for the test, as an English browser holds none.
await test("A pick stored in French or Spanish reads back as the English pick with no catalog installed.", async () => {
  const { catalogInstalled } = await import("../src/lib/i18n/translate.ts");
  const { englishToolEntry } = await import("../src/lib/srd/tool-choices.ts");
  const { backgroundMechanics } = await import("../src/lib/content/mechanics.ts");
  const held = globalThis.__odmI18nCatalogs;
  globalThis.__odmI18nCatalogs = {};
  try {
    assert.equal(catalogInstalled("fr") || catalogInstalled("es"), false);
    const stored = ["Un ensemble de jeux, au choix", "Des outils d’artisan, au choix", "Un tipo de instrumento musical", "Un tipo de juego"];
    const english = ["One type of gaming set", "One type of artisan's tools", "One type of musical instrument", "One type of gaming set"];
    assert.deepEqual(stored.map(englishToolEntry), english);
    assert.deepEqual(backgroundMechanics({ grants: { skills: ["insight", "persuasion"], tools: stored, languages: 0, knownLanguages: [], equipment: [], purse: 10 } }).tools, english);
    assert.equal(englishToolEntry("Dice set"), "Dice set");
  } finally {
    globalThis.__odmI18nCatalogs = held;
  }
});

// The background editor stored its open tool picks in the GM's interface
// language ("Un ensemble de jeux, au choix"), and every reader of a
// background's tools knows English only, so a French GM's background offered
// its character no gaming set. The picks are stored in English now; one
// stored the old way is read back as the English pick.
await test("A workshop background's open tool pick grants its pick whatever language the GM's editor spoke.", async () => {
  await import("../src/lib/i18n/fr-catalog.ts");
  await import("../src/lib/i18n/es-catalog.ts");
  const { translate } = await import("../src/lib/i18n/translate.ts");
  const { toolChoiceOf } = await import("../src/lib/srd/tool-choices.ts");
  const { backgroundMechanics } = await import("../src/lib/content/mechanics.ts");
  const french = translate("fr", "One type of gaming set");
  const spanish = translate("es", "One type of musical instrument");
  assert.notEqual(french, "One type of gaming set", "the French catalog is not installed");
  world.signIn(world.owner);
  const grants = { skills: ["insight", "persuasion"], tools: [french, spanish], languages: 0, knownLanguages: [], equipment: [], purse: 10 };
  const response = await homebrew.POST(new Request("http://test/", { method: "POST", body: JSON.stringify({ kind: "background", name: "Card Sharp", data: { desc: "", grants } }) }));
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  assert.deepEqual(body.entry.data.grants.tools, ["One type of gaming set", "One type of musical instrument"]);
  // One saved before the fix, read as it is stored.
  const stored = backgroundMechanics({ grants }).tools;
  assert.deepEqual(stored, ["One type of gaming set", "One type of musical instrument"]);
  assert.equal(toolChoiceOf(stored[0])?.label, "gaming set");
});

finish();
