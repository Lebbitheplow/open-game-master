// Sixteen spells went by the name of the wizard who wrote them ("Melf's Acid
// Arrow") in the checklist a server with no content pack plays from, and the
// subclass tables granted eight of them, and Arcane Hand, that way. They now
// go by the SRD's names, as Arcane Hand and Horrid Wilting already did, and
// the old names stay aliases. Every check here runs over the one table of old
// and new names (FORMER_SPELL_NAMES), so a seventeenth is one row, and each
// fails with the old names back in place:
//   - the plain name is what the checklist, a class's list and a search show;
//   - asked for by either name, the spell is the same spell: facts, level,
//     mechanics row, glyph;
//   - the subclass tables grant the plain name;
//   - a sheet stored under the old name reads under the new one, and holds a
//     granted spell once, not once more against the allowance;
//   - what else on a sheet names a spell follows it: a feat's free cast, a
//     Signature Spell, a Spell Mastery, their counters, the Hand's order;
//   - the Hand deals the card under the plain name with its glyph.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { suite } from "./lib/enforce-harness.mjs";
import { openCreation } from "./lib/enforce-creation.mjs";
import { openBuilder } from "./lib/enforce-builder.mjs";

const ROOT = path.join(import.meta.dirname, "..");
const readJson = (...parts) => JSON.parse(readFileSync(path.join(ROOT, ...parts), "utf8"));

const { test, finish } = suite("test-spell-srd-names");
const { campaignId, player, throughLibrary, sheets } = await openCreation({ campaign: { startingLevel: 9 } });
const builder = await openBuilder();
const { getDatabase } = await import("../src/lib/db/core.ts");
const { checklistClassSpell, checklistSpellsMatching, spellLevelOf, spellsAgainstLimit } = await import("../src/lib/srd/spell-lists.ts");
const { FORMER_SPELL_NAMES: FORMER_BY_NAME, holdsFormerSpellName, withCurrentSpellNames } = await import("../src/lib/characters/former-spell-names.ts");
const { featSpellAbility, freeCastFeatureName, freeCastResourceId } = await import("../src/lib/srd/feat-spells.ts");
const { freeCastCounter, signatureCounter } = await import("../src/lib/dm/slotless-casts-logic.ts");
const { masteredSpell } = await import("../src/lib/dm/cast-slot-choice.ts");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { landCharacterFile } = await import("../src/lib/db/character-file.ts");
const { createCharacter, getCharacterForUser } = await import("../src/lib/db/characters.ts");
const { bundledSpellFacts, engineSpellNamed, spellNamesOf } = await import("../src/lib/srd/spell-facts.ts");
const { spellMechFor } = await import("../src/lib/srd/spell-mechanics.ts");
const { bakedSpellMech } = await import("../src/lib/content/baked-spells.ts");
const { subclassSpellsFor } = await import("../src/lib/srd/features.ts");
const { casterViewsOf, grantedSpellsOf } = await import("../src/lib/srd/spell-prep.ts");
const { deriveHand, FRESH_TURN } = await import("../src/lib/battlemap/hand.ts");
const { namedSpellGlyph } = await import("../src/lib/battlemap/hand-spells.ts");
const { cardIcon, spellGlyphSrc } = await import("../src/lib/battlemap/spell-glyph-logic.ts");
const { listedSpellGlyph } = await import("../src/lib/battlemap/spell-glyph-table.ts");
const { iconCandidates } = await import("../src/lib/icons.ts");

const FORMER_SPELL_NAMES = Object.entries(FORMER_BY_NAME);
const MANIFEST = readJson("src", "lib", "srd", "manifest", "spells.json").spells;
const SUBCLASSES = readJson("src", "lib", "srd", "subclasses.json").classes;
// The wizards whose names the SRD left out of its spells' names.
const WIZARD = /\b(Bigby|Drawmij|Evard|Leomund|Melf|Mordenkainen|Nystul|Otiluke|Otto|Rary|Tasha|Tenser)'s\b/i;
const key = (name) => name.trim().toLowerCase();
const each = (check) => {
  for (const [former, current] of FORMER_SPELL_NAMES) check(former, current);
};

await test("the table is the sixteen spells the checklist led with a wizard's name, and Arcane Hand, which only the subclass table still called Bigby's", () => {
  assert.equal(FORMER_SPELL_NAMES.length, 17);
  each((former, current) => {
    assert.match(former, WIZARD, former);
    assert.doesNotMatch(current, WIZARD, current);
    const listed = MANIFEST.filter((spell) => [spell.n, ...(spell.a ?? [])].some((name) => key(name) === key(former)));
    assert.equal(listed.length, 1, former);
    assert.equal(listed[0].n, current, `${former}: the checklist leads with the plain name`);
    assert.deepEqual(listed[0].a, [former], `${current}: the old name is its alias`);
  });
  // No spell of the player's handbook is left leading with a wizard's name.
  assert.deepEqual(MANIFEST.filter((spell) => WIZARD.test(spell.n)).map((spell) => spell.n), []);
});

await test("a server with no content pack shows the plain name: the spell's facts, a class's list and a search", () => {
  each((former, current) => {
    const listed = MANIFEST.find((spell) => spell.n === current);
    assert.equal(bundledSpellFacts(former)?.name, current, former);
    assert.equal(engineSpellNamed(former), current, former);
    assert.equal(spellNamesOf(former)[1], current, former);
    const classId = listed.c.split(",")[0];
    assert.equal(checklistClassSpell(former, classId, 9), current, `${former} on the ${classId}'s list`);
    const found = checklistSpellsMatching(current, 60).map((spell) => spell.name);
    assert.ok(found.includes(current), `${current}: a search finds it`);
    assert.ok(!found.includes(former), `${current}: a search does not print the old name`);
  });
});

await test("asked for by either name, it is the same spell: facts, level, mechanics row and glyph", () => {
  each((former, current) => {
    assert.ok(bundledSpellFacts(current), current);
    assert.deepEqual(bundledSpellFacts(former), bundledSpellFacts(current), former);
    assert.equal(typeof spellLevelOf(current), "number", current);
    assert.equal(spellLevelOf(former), spellLevelOf(current), former);
    assert.deepEqual(spellMechFor([former]), spellMechFor([current]), former);
    assert.deepEqual(bakedSpellMech(former), bakedSpellMech(current), former);
    const glyph = namedSpellGlyph(current);
    assert.notEqual(glyph, "unknown", `${current} wears a glyph`);
    assert.equal(namedSpellGlyph(former), glyph, `${former}: the card's glyph`);
    assert.equal(listedSpellGlyph(current), glyph, `${current}: the spellbook's glyph`);
    assert.equal(listedSpellGlyph(former), glyph, `${former}: the spellbook's glyph`);
    assert.ok(existsSync(path.join(ROOT, "public", spellGlyphSrc(glyph))), spellGlyphSrc(glyph));
  });
});

await test("the subclass tables grant the plain names, and no subclass line a player reads names a wizard", () => {
  const former = new Map(FORMER_SPELL_NAMES.map(([was, now]) => [key(was), now]));
  const listed = new Set();
  for (const [classId, entries] of Object.entries(SUBCLASSES)) {
    for (const entry of entries) {
      for (const name of subclassSpellsFor(classId, entry.name, 20)) {
        assert.ok(!former.has(key(name)), `${entry.name} grants ${name}`);
      }
      // Every list in the entry (a patron's expanded list is not a grant), and
      // every feature's line.
      const walk = (value) => {
        if (typeof value === "string") {
          assert.ok(!former.has(key(value)), `${entry.name} lists ${value}`);
          assert.doesNotMatch(value, WIZARD, `${entry.name}: ${value}`);
          listed.add(value);
        } else if (value && typeof value === "object") {
          Object.values(value).forEach(walk);
        }
      };
      walk(entry);
    }
  }
  for (const name of ["Arcane Hand", "Black Tentacles", "Secret Chest", "Tiny Hut", "Arcanist's Magic Aura", "Resilient Sphere", "Telepathic Bond"]) {
    assert.ok(listed.has(name), `a subclass lists ${name}`);
  }
  assert.ok(subclassSpellsFor("cleric", "Peace Domain", 9).includes("Telepathic Bond"));
  assert.ok(!subclassSpellsFor("cleric", "Peace Domain", 8).includes("Telepathic Bond"));
});

await test("a sheet's lists written under the old names read under the new, each spell once", () => {
  const olds = FORMER_SPELL_NAMES.map(([former]) => former);
  const news = FORMER_SPELL_NAMES.map(([, current]) => current);
  const read = (spellcasting) => withCurrentSpellNames({ spellcasting }).spellcasting;
  const healed = read({
    known: [...olds, "Bless"],
    // Held under both names, as a sheet that met the grant twice would.
    prepared: ["Bless", ...olds, ...news],
    pending: olds.slice(0, 3),
    spellbook: olds.map((name) => name.toLowerCase()),
    casters: [{ classId: "wizard", known: [], prepared: [olds[5], news[5]], spellbook: olds }],
  });
  assert.deepEqual(healed.known, [...news, "Bless"]);
  assert.deepEqual(healed.prepared, ["Bless", ...news]);
  assert.deepEqual(healed.pending, news.slice(0, 3));
  assert.deepEqual(healed.spellbook, news);
  assert.deepEqual(healed.casters[0].prepared, [news[5]]);
  assert.deepEqual(healed.casters[0].spellbook, news);
  // A granted spell is free under its name: the old one beside it counted.
  assert.equal(spellsAgainstLimit(healed.prepared, news), 1);
  assert.deepEqual(read(healed), healed, "healing twice changes nothing");
  // A sheet with none of them reads as it was.
  const plain = { known: ["Bless"], prepared: ["Shield"], cantrips: [] };
  assert.deepEqual(read(plain), plain);
  assert.equal(holdsFormerSpellName(JSON.stringify(plain), null, undefined), false);
});

await test("what names a spell beside the lists reads under the new name with them: a feat's free cast and its ability, a Signature Spell, a Spell Mastery, the counters and the Hand's arrangement", () => {
  each((former, current) => {
    const facts = bundledSpellFacts(current);
    const free = freeCastResourceId(former);
    const old = {
      feats: ["Fey Touched"],
      asiChoices: [{ mode: "feat", feat: "Fey Touched", ability: "cha" }],
      featChoices: { "fey touched": { spells: [former] } },
      features: [
        { name: freeCastFeatureName(former, "Fey Touched"), source: "feat" },
        { name: `Signature Spells: Fireball, ${former}`, source: "class" },
        { name: `Spell Mastery: ${former}`, source: "class" },
        { name: `Spell swap: ${former} > Bless`, source: "story" },
      ],
      resources: { [free]: { max: 1, used: 0 }, signature_spell_2: { max: 1, used: 0 } },
      handLayout: { fan: [`spell:${textKey(former)}`, "attack:dagger"], known: [`spell:${textKey(former)}`] },
      concentratingOn: former,
    };
    assert.ok(holdsFormerSpellName(JSON.stringify(old.features)), former);
    assert.ok(holdsFormerSpellName(JSON.stringify(old.handLayout)), former);
    const sheet = withCurrentSpellNames(old);
    assert.equal(freeCastCounter(sheet, current, facts, undefined), freeCastResourceId(current), `${current}: the free cast`);
    assert.equal(featSpellAbility(sheet, current), "cha", `${current}: the feat's ability`);
    assert.equal(signatureCounter(sheet, { ...facts, level: 3 }, undefined), "signature_spell_2", `${current}: a Signature Spell`);
    assert.ok(masteredSpell(sheet, new Set([textKey(current)])), `${current}: a Spell Mastery`);
    assert.equal(sheet.features[3].name, `Spell swap: ${current} > Bless`);
    assert.deepEqual(sheet.handLayout, { fan: [`spell:${textKey(current)}`, "attack:dagger"], known: [`spell:${textKey(current)}`] });
    // What it laid on the board is stored under the name it was cast by.
    assert.equal(sheet.concentratingOn, former);
    // A free cast already spent stays spent.
    const spent = withCurrentSpellNames({ ...old, resources: { [free]: { max: 1, used: 1 } } });
    assert.deepEqual(spent.resources, { [freeCastResourceId(current)]: { max: 1, used: 1 } });
    assert.equal(freeCastCounter(spent, current, facts, undefined), null, `${current}: spent`);
  });
});

const CLERIC = {
  race: "human",
  class: "cleric",
  background: "acolyte",
  name: "Mirelle",
  level: 9,
  subclass: "Peace Domain",
  scores: { wis: 15, con: 14, dex: 13, str: 12, cha: 10, int: 8 },
  asiChoices: [{ mode: "plus2", ability: "wis" }, { mode: "plus2", ability: "con" }],
  chosenSkills: ["history", "medicine"],
  featChoices: { "implement of peace": { skills: ["persuasion"] } },
  bonusLanguages: ["Elvish", "Dwarvish", "Draconic"],
  cantrips: ["Guidance", "Light", "Sacred Flame", "Thaumaturgy"],
  spells: ["Bless", "Command", "Cure Wounds", "Guiding Bolt", "Healing Word", "Shield of Faith", "Spiritual Weapon", "Lesser Restoration", "Prayer of Healing", "Revivify", "Spirit Guardians", "Death Ward", "Guardian of Faith"],
  portrait: { url: "/uploads/mirelle.png" },
};

await test("a Peace Domain cleric saved under the old names reads as holding her two grants once each, and the Hand deals all seventeen plainly", async () => {
  const built = builder.build(CLERIC);
  assert.equal(built.blocker, null, `the builder refused: ${built.blocker?.message}`);
  const seated = await throughLibrary(built.sheet, built.level);
  assert.ok(seated.status < 300, seated.error ?? "");
  const held = (sheet) => [...sheet.spellcasting.known, ...sheet.spellcasting.prepared];
  const grants = ["Resilient Sphere", "Telepathic Bond"];
  for (const name of grants) assert.ok(held(seated.sheet).includes(name), `built holding ${name}`);
  assert.ok(!held(seated.sheet).some((name) => WIZARD.test(name)), held(seated.sheet).join(", "));
  const allowance = spellsAgainstLimit(seated.sheet.spellcasting.prepared, grants);

  // The row as an older release wrote it, with every one of the seventeen
  // prepared under its old name.
  const stored = JSON.parse(JSON.stringify(seated.sheet.spellcasting));
  const toFormer = new Map(FORMER_SPELL_NAMES.map(([former, current]) => [current, former]));
  stored.prepared = [...new Set([...stored.prepared.map((name) => toFormer.get(name) ?? name), ...FORMER_SPELL_NAMES.map(([former]) => former)])];
  const laughter = "Tasha's Hideous Laughter";
  const features = [...seated.sheet.features, { name: freeCastFeatureName(laughter, "Fey Touched"), source: "feat" }];
  const resources = { ...seated.sheet.resources, [freeCastResourceId(laughter)]: { max: 1, used: 0 } };
  getDatabase()
    .prepare("UPDATE character_sheets SET spellcasting_json = ?, features_json = ?, resources_json = ? WHERE id = ?")
    .run(JSON.stringify(stored), JSON.stringify(features), JSON.stringify(resources), seated.sheet.id);

  const read = sheets.getSheetForUser(campaignId, player.id);
  assert.doesNotMatch(JSON.stringify(read.spellcasting), WIZARD);
  each((former, current) => assert.equal(held(read).filter((name) => name === current).length, 1, current));
  const granted = grantedSpellsOf(casterViewsOf(read)[0]);
  for (const name of grants) assert.ok(granted.includes(name), `${name} is still the domain's grant`);
  // The grants stay free; the fifteen others written in are what was added.
  assert.equal(spellsAgainstLimit(read.spellcasting.prepared, grants), allowance + FORMER_SPELL_NAMES.length - grants.length);

  const hand = deriveHand(read, FRESH_TURN);
  const freeCard = hand.find((card) => card.name === "Hideous Laughter");
  assert.match(JSON.stringify(freeCard), /Free 1\/1/, "the feat's free cast is still on its card");
  each((former, current) => {
    const cards = hand.filter((card) => card.intent?.spell === current || card.name === current);
    // A spell cast over minutes is no card in a fight; every other is dealt.
    const slow = typeof MANIFEST.find((spell) => spell.n === current).t === "number";
    assert.equal(cards.length, slow ? 0 : 1, `${current}: ${slow ? "cast over minutes, no card" : "the Hand deals it"}`);
    for (const card of cards) {
      assert.equal(card.name, current);
      assert.doesNotMatch(`${card.disabled ?? ""} ${card.rules ?? ""}`, WIZARD, current);
      assert.equal(card.glyph, namedSpellGlyph(current), current);
      const [art] = iconCandidates(cardIcon(card));
      assert.equal(art, spellGlyphSrc(card.glyph), current);
    }
  });
  assert.deepEqual(hand.filter((card) => WIZARD.test(card.name)).map((card) => card.name), []);
});

await test("the workshop's own entries made from the old list name the spells as the sheets do: a subclass's grants stay free, its wider list and a class's own list still hold them", async () => {
  const { createHomebrew, getHomebrew } = await import("../src/lib/db/homebrew.ts");
  const { subclassExtrasFor } = await import("../src/lib/db/subclass-extras.ts");
  const { spellOnCasterList } = await import("../src/lib/srd/spell-prep.ts");
  const { spellFactsFor } = await import("../src/lib/characters/catalog.ts");
  const olds = FORMER_SPELL_NAMES.map(([former]) => former);
  const news = FORMER_SPELL_NAMES.map(([, current]) => current);
  const made = (kind, name, data) => getHomebrew(player.id, createHomebrew(player.id, { kind, name, data }).id);
  made("archetype", "Lanternfall Domain", { classSlug: "cleric", levels: { 1: [{ n: "Lit Path", d: "You carry a light." }] }, spells: { 1: olds.slice(0, 8) }, expanded: { 1: olds.slice(8) } });
  const extras = subclassExtrasFor([player.id]);
  const view = casterViewsOf({ class: "cleric", subclass: "Lanternfall Domain", level: 9, abilities: {}, classes: [], spellcasting: { ability: "wis", known: [], prepared: news.slice(0, 8), cantrips: [] } }, extras)[0];
  assert.deepEqual(grantedSpellsOf(view), news.slice(0, 8), "granted under the names the sheet reads");
  assert.equal(spellsAgainstLimit(view.prepared, grantedSpellsOf(view)), 0, "and free of the count");
  for (const name of news.slice(8)) {
    assert.ok(spellOnCasterList(view, { ...spellFactsFor(name, player.id), name, classes: [] }), `${name} is on the wider list`);
  }
  const { syncWorkshopClasses } = await import("../src/lib/db/homebrew.ts");
  const { workshopClassId } = await import("../src/lib/homebrew/class-data.ts");
  const { customSpellsOf } = await import("../src/lib/classes/class-spell-list.ts");
  const lampwright = made("class", "Lampwright", {
    desc: "A caster of the table's own.", hitDie: 6, saves: ["int", "wis"], skillChoices: { count: 2, from: ["investigation", "insight", "religion"] },
    armor: [], weapons: ["daggers"], tools: [], spellAbility: "int", casterType: "full", spellListFrom: "custom", spellStyle: "prepared", spellList: olds,
  });
  assert.deepEqual(lampwright.data.spellList, news);
  syncWorkshopClasses();
  assert.deepEqual(customSpellsOf(workshopClassId(lampwright.id)), news, "the class the engines hold");
  assert.deepEqual(made("item", "Lamp of Ends", { spells: olds.map((spell) => ({ spell, charges: 1 })) }).data.spells.map((row) => row.spell), news);
  assert.deepEqual(made("race", "Wickfolk", { spells: { spells: olds.map((spell) => ({ spell, level: 1 })) } }).data.spells.spells.map((row) => row.spell), news);
});

await test("a library character and a character file from an older release read under the new names", () => {
  const { sheet } = builder.build(CLERIC);
  const toFormer = new Map(FORMER_SPELL_NAMES.map(([former, current]) => [current, former]));
  const old = JSON.parse(JSON.stringify(sheet), (_, value) => (typeof value === "string" ? toFormer.get(value) ?? value : value));
  assert.match(JSON.stringify(old.spellcasting), WIZARD);
  assert.doesNotMatch(JSON.stringify(landCharacterFile(player.id, { name: "Mirelle", sheet: old }).sheet), WIZARD);
  const saved = createCharacter(player.id, 9, old);
  assert.doesNotMatch(JSON.stringify(getCharacterForUser(player.id, saved.id).sheet), WIZARD);
});

finish();
