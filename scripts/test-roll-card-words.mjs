// Issue 1499: the names on a roll card ("DEX save against Caltrops"), the
// note a person's rolls leave ("Mira rolls initiative.") and a companion's
// set speech read in English at every table. The engine keeps its English,
// which the model reads and the rolls are stored in; the chat reads it back
// as it shows it (src/lib/i18n/roll-note-lines.ts). Every expected line is
// read from the catalogs, never written here, and each closed list is held
// to the engine's own.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

await import("../src/lib/i18n/line-readers-install.ts");
const { rollNameLine, rollNoteLine, companionSpeechLine, COMPANION_SPEECHES, ROLL_AREAS, ROLL_POISONS, ROLL_TRAPS } = await import("../src/lib/i18n/roll-note-lines.ts");
const { companionSpeechWords } = await import("../src/lib/i18n/line-readers.ts");
const { personsNoteWords, rollCardLabel, rollKindsWords } = await import("../src/lib/roll-labels.ts");
const { rollSentence, rollWords } = await import("../src/lib/roll-words.ts");
const parts = await import("../src/lib/roll-parts.ts");
const { chronicleSystemLine } = await import("../src/lib/chronicle-logic.ts");
const { personsRecord } = await import("../src/lib/dm/persons-record-logic.ts");
const { fallbackLine } = await import("../src/lib/dm/conscience-voice-logic.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { zoneName } = await import("../src/lib/battlemap/zone-words.ts");
const { POISONS } = await import("../src/lib/srd/afflictions.ts");
const { SAMPLE_TRAPS } = await import("../src/lib/srd/trap-specs.ts");
const { zoneRowFor } = await import("../src/lib/battlemap/zones-spells.ts");
const { trapSource } = await import("../src/lib/roll-sources.ts");
const { translateSystemNote } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const readCatalog = (code) => JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"));
const catalogs = Object.fromEntries(LOCALES.map((code) => [code, readCatalog(code)]));
// The names of spells, features and items come with each language.
for (const code of LOCALES) await import(`../src/lib/i18n/${code}-catalog.ts`);
for (const code of LOCALES) installCatalog(code, catalogs[code]);
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const en = tFor("en");
const fr = tFor("fr");

// The catalog's own line for a key, its placeholders filled in.
function expected(locale, key, vars = {}) {
  const line = catalogs[locale].messages[key];
  assert.ok(line, `${locale} carries "${key}"`);
  return line.replace(/\{(\w+)\}/g, (_, name) => String(vars[name]));
}

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

const GOBLIN = { kind: "enemy", id: "g", name: "Goblin" };
const save = (from, say = "against") => parts.forcedSaveParts(parts.saveParts("dex"), parts.saveSaid(say, from), GOBLIN);
const saveIn = (locale, source, sentence = "{ability} save against {source}") =>
  expected(locale, "{who}: {words}", { who: "Goblin", words: expected(locale, sentence, { ability: expected(locale, "DEX"), source }) });

test("the closed lists are the engine's own names", () => {
  for (const name of ROLL_AREAS) {
    assert.ok(zoneRowFor(name), `${name} is an area`);
    assert.equal(contentName("spells", name, "fr"), name, `${name} is no spell`);
  }
  assert.deepEqual([...ROLL_POISONS].filter((name) => name !== "Basic poison").sort(), POISONS.map((poison) => poison.name).sort());
  assert.match(fs.readFileSync(new URL("../src/lib/dm/attack-onhit.ts", import.meta.url), "utf8"), /name: "basic poison"/);
  assert.deepEqual([...ROLL_TRAPS].sort(), SAMPLE_TRAPS.map((trap) => trap.name).sort());
});

test("an area, a poison and a trap read in every language, and the stored sentence stays English", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    for (const name of ROLL_AREAS) assert.equal(rollWords(t, save(parts.gearUsed(name))), saveIn(locale, zoneName(name, t)), `${locale} ${name}`);
    for (const name of ROLL_POISONS) assert.equal(rollWords(t, save(parts.gearUsed(name))), saveIn(locale, expected(locale, name)), `${locale} ${name}`);
    for (const name of ROLL_TRAPS) assert.equal(rollWords(t, save(parts.trapUsed(name))), saveIn(locale, expected(locale, name)), `${locale} ${name}`);
  }
  assert.notEqual(zoneName("Caltrops", fr), "Caltrops");
  // Its damage card, and an area laid as a spell under a name no spell has.
  assert.ok(rollWords(fr, parts.castParts(parts.gearUsed("Caltrops"), GOBLIN)).startsWith(zoneName("Caltrops", fr)));
  assert.equal(rollWords(fr, save(parts.spellUsed("Burning Web"))), saveIn("fr", zoneName("Burning Web", fr)));
  for (const from of [parts.gearUsed("Caltrops"), parts.trapUsed("Spiked Pit"), parts.featureUsed("Draconic Presence")]) {
    assert.equal(rollSentence({ parts: save(from) }), `Goblin: DEX save against ${from.name}`);
    assert.equal(rollWords(en, save(from)), `Goblin: DEX save against ${from.name}`);
  }
});

test("a feature reads by its official print, and one named like a spell or a word stays as written", () => {
  for (const name of ["Channel Divinity", "Draconic Presence", "Bardic Inspiration", "Relentless Rage", "Quivering Palm", "Breath Weapon", "Turn Undead"]) {
    const shown = rollNameLine(fr, "feature", name);
    assert.notEqual(shown, name, name);
    assert.equal(rollWords(fr, save(parts.featureUsed(name))), saveIn("fr", shown));
  }
  for (const locale of LOCALES) {
    for (const name of ["Log", "Turn", "Close", "Hide", "Light", "Bite", "Fireball", "Longbow", "Grandmother's Curse"]) {
      assert.equal(rollNameLine(tFor(locale), "feature", name), name, `${locale} ${name}`);
    }
  }
});

test("an effect a save ends reads by its spell; words of the GM's elsewhere do not", () => {
  const bless = contentName("spells", "Bless", "fr");
  assert.notEqual(bless, "Bless");
  assert.equal(rollWords(fr, save(parts.namedUsed("Bless"), "end")), saveIn("fr", bless, "{ability} save to end {source}"));
  assert.equal(rollWords(fr, save(parts.namedUsed("Curse of Weakness"), "end")), saveIn("fr", "Curse of Weakness", "{ability} save to end {source}"));
  assert.equal(rollWords(fr, save(parts.namedUsed("Bless"))), saveIn("fr", "Bless"));
});

test("an item of the table's own, and a trap or a poison somebody named, stay as written", () => {
  const brewed = parts.itemUsed({ name: "Potion of Poison", slug: "homebrew:abc" });
  assert.equal(brewed.key, undefined);
  for (const from of [brewed, parts.gearUsed("Longsword"), parts.gearUsed("Bandit's Venom"), parts.trapUsed("Hunter's snare"), parts.trapUsed("Fireball"), parts.spellUsed("Longsword")]) {
    assert.equal(rollWords(fr, save(from)), saveIn("fr", from.name));
  }
});

test("a trap in front of its roll reads by the same name", () => {
  const roll = (name) => ({ kind: "damage", detail: "x", attacker: trapSource(name), parts: null });
  assert.ok(rollCardLabel(fr, roll("Spiked Pit"), undefined).startsWith(`${expected("fr", "Spiked Pit")} · `));
  assert.ok(rollCardLabel(fr, roll("Hunter's snare"), undefined).startsWith("Hunter's snare · "));
  assert.ok(rollCardLabel(en, roll("Spiked Pit"), undefined).startsWith("Spiked Pit · "));
});

// ---- the note of a person's rolls ----

const ROLL_KINDS = { attack: "to hit", damage: "damage", skill_check: "a check", saving_throw: "a saving throw", initiative: "initiative", custom: "dice" };
const rolled = (locale, who, kinds, detail = "") => expected(locale, "{who} rolls {kinds}{detail}.", { who, kinds: rollKindsWords(tFor(locale), kinds), detail });
const shownNote = (locale, raw) => translateSystemNote(tFor(locale), raw);

test("a note is read from its own words, for every kind, where the rolls are not at hand", () => {
  for (const [kind, words] of Object.entries(ROLL_KINDS)) {
    const { content } = personsRecord([{ id: "a", kind, detail: "", who: "Mira" }], [], []);
    assert.equal(content, `Mira rolls ${words}.`);
    for (const locale of LOCALES) assert.equal(shownNote(locale, content), rolled(locale, "Mira", [words]), `${locale} ${kind}`);
    assert.equal(shownNote("en", content), content);
    assert.notEqual(rollKindsWords(fr, [words]), words, `French has a word for ${words}`);
  }
  assert.equal(shownNote("fr", "The GM rolls dice."), rolled("fr", expected("fr", "The GM"), ["dice"]));
});

const HERO = { name: "Rowan", damage: 0, healed: 0, hp: 7, down: null };
const CHANGES = [
  [[{ ...HERO, damage: 3, healed: 4 }], [], "{name} takes {damage} damage and regains {healed} hit points ({hp} HP)."],
  [[{ ...HERO, healed: 4 }], [], "{name} regains {healed} hit points ({hp} HP)."],
  [[{ ...HERO, damage: 3, down: "dying" }], [], "{name} takes {damage} damage and drops to 0 hit points, dying."],
  [[{ ...HERO, damage: 3, down: "stable" }], [], "{name} takes {damage} damage and is knocked out, stable at 0 hit points."],
  [[{ ...HERO, damage: 3 }], [], "{name} takes {damage} damage ({hp} HP)."],
  [[], [{ name: "Grukk", status: "fled" }], "{names} flees."],
  [[], [{ name: "Grukk", status: "dead" }, { name: "Snik", status: "dead" }], "{names} fall."],
  [[], [{ name: "Grukk", status: "fled" }, { name: "Snik", status: "fled" }], "{names} flee."],
];

test("a note of changes, alone or after rolls, is read to its last word", () => {
  const roll = { id: "a", kind: "damage", detail: "", who: "Mira" };
  for (const locale of LOCALES) {
    for (const [heroes, foes, key] of CHANGES) {
      const line = expected(locale, key, { name: "Rowan", damage: 3, healed: 4, hp: 7, names: foes.map((foe) => foe.name).join(expected(locale, " and ")) });
      assert.equal(rollNoteLine(tFor(locale), personsRecord([], heroes, foes).content), line, `${locale} ${key}`);
      assert.equal(shownNote(locale, personsRecord([roll], heroes, foes).content), `${rolled(locale, "Mira", ["damage"])} ${line}`, `${locale} ${key}`);
    }
  }
  // A lone fall is also a sentence of the fights' table; either reads it.
  assert.equal(rollNoteLine(fr, "Grukk falls."), expected("fr", "{names} falls.", { names: "Grukk" }));
});

test("a detail is read as an old card's is, and stays as written where it cannot be", () => {
  const sword = contentName("weapons", "Longsword", "fr");
  const against = expected("fr", "{what} vs {target}", { what: sword, target: "Goblin 1" });
  assert.equal(shownNote("fr", "Mira rolls to hit and damage (Longsword vs Goblin 1). Goblin 1 rolls initiative."), `${rolled("fr", "Mira", ["to hit", "damage"], ` (${against})`)} ${rolled("fr", "Goblin 1", ["initiative"])}`);
  assert.equal(shownNote("fr", "Mira rolls dice (Cure Wounds on Aria (1d8+3))."), rolled("fr", "Mira", ["dice"], " (Cure Wounds on Aria (1d8+3))"));
});

test("a note with a word that is not the engine's is left whole", () => {
  for (const raw of ["Mira rolls her eyes.", "Mira rolls damage and laughs.", "Mira rolls initiative. The candle goes out.", "Mira rolls initiative", "The candle goes out."]) {
    assert.equal(rollNoteLine(fr, raw), null, raw);
  }
});

test("a note whose rolls are at hand still reads by their parts", () => {
  const attack = parts.attackParts({ name: "Longsword" }, GOBLIN);
  const roll = { id: "a", kind: "attack", detail: rollSentence({ parts: attack }), parts: attack, characterId: "m", attacker: null, requestedBy: "player" };
  const raw = personsRecord([{ id: "a", kind: "attack", detail: roll.detail, who: "Mira" }], [], []).content;
  const read = personsNoteWords(fr, raw, [roll], () => "Mira");
  assert.equal(read, rolled("fr", "Mira", ["to hit"], ` (${rollWords(fr, attack)})`));
  assert.equal(translateSystemNote(fr, read), read, "a line already read is not read again");
  assert.equal(personsNoteWords(en, raw, [roll], () => "Mira"), raw);
});

// ---- the scroll and the companion ----

test("the lead's line in the scroll has its heading in the reader's language and its words as written", () => {
  const raw = "[Party lead direction] Bless wears off.";
  assert.equal(chronicleSystemLine(raw), "Party lead: Bless wears off.");
  for (const locale of LOCALES) assert.equal(chronicleSystemLine(raw, tFor(locale)), expected(locale, "Party lead: {text}", { text: "Bless wears off." }));
});

const spoken = (line) => ({ text: `Ilse: "${line}"`, lines: [{ line, speaker: { kind: "pc", id: "i", name: "Ilse" } }] });

test("a companion's set speech reads in every language, and only a whole one", () => {
  const due = "by nightfall";
  const fixed = [
    fallbackLine({ rung: "displeasure" }, due),
    fallbackLine({ rung: "warning" }, due),
    fallbackLine({ rung: "breaking" }, due),
    fallbackLine({ rung: "breaking", condition: "Free the prisoners" }, due),
  ];
  assert.deepEqual([...COMPANION_SPEECHES], fixed);
  for (const line of fixed) {
    for (const locale of LOCALES) assert.deepEqual(companionSpeechWords(tFor(locale), spoken(line)), { ...spoken(expected(locale, line)), open: spoken(expected(locale, line)).text, isTable: false }, `${locale} ${line}`);
    // The message puts the quotation marks around it.
    for (const locale of LOCALES) assert.doesNotMatch(expected(locale, line), /["\u201c\u201d\u201e«»「」]/, `${locale} ${line}`);
    assert.deepEqual(companionSpeechWords(en, spoken(line)), spoken(line));
    assert.deepEqual(companionSpeechLine(fr, { ...spoken(line), text: `The door shuts. Ilse: "${line}"` }).lines, spoken(line).lines);
  }
  for (const line of ["Yes.", "Close", fallbackLine({ rung: "warning", cause: "You burned the mill" }, due), fallbackLine({ rung: "ultimatum", condition: "Free the prisoners" }, due)]) {
    assert.deepEqual(companionSpeechWords(fr, spoken(line)), spoken(line));
  }
});

test("the labels of the card and of a picture on its way are looked up", () => {
  const source = (file) => fs.readFileSync(new URL(`../src/app/campaigns/[campaignId]/${file}`, import.meta.url), "utf8");
  assert.ok(source("RollCard.tsx").includes('{t("DC {dc}", { dc: roll.dc ?? "" })} · {roll.success ? t("success") : t("failure")}'));
  assert.equal(`${en("DC {dc}", { dc: 15 })} · ${en("success")}`, "DC 15 · success");
  for (const key of ["Illustration failed; the story carries on.", "Waiting for the render queue..."]) {
    assert.ok(source("MessageContent.tsx").includes(`t("${key}")`), key);
    for (const locale of LOCALES) expected(locale, key);
  }
});

console.log(`ok: ${passed} roll card wording checks`);
