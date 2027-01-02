// Issue 1499 (case 9): a walk's notes on the board (BoardMoveNotes) and the
// same opportunity attack posted to the table's feed showed the engine's
// English at a French table ("Goblin 1 takes an opportunity attack as the
// character pulls away: hit for 8 damage."). The engine keeps its English,
// the model reads those lines; the board and the feed translate them as they
// show them (src/lib/battlemap/move-note-words.ts). Every expected line is
// read from the catalog, never written here, and the English screen keeps
// the engine's own words.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { translateMoveLine, jumpNoteLine } = await import("../src/lib/battlemap/move-note-words.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
// Installs the readers a language's catalog brings.
await import("../src/lib/i18n/line-readers-install.ts");
const { moveNotesFrom } = await import("../src/lib/battlemap/board-move.ts");
const { inMetres, readsMetres } = await import("../src/lib/i18n/distance.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { translateSystemNote } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const catalogs = Object.fromEntries(
  LOCALES.map((code) => [code, JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8")).messages]),
);
// The browser installs the reader's catalog; here every one is installed.
for (const code of LOCALES) {
  installCatalog(code, JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8")));
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const enT = tFor("en");

// The catalog's own line for a key, its placeholders filled in, a distance
// in metres where the reader's rulebook counts them (issue 1493).
function expected(locale, key, vars) {
  const line = catalogs[locale][key];
  assert.ok(line, `${locale} carries "${key}"`);
  const shown = readsMetres(locale) ? inMetres(locale, key, vars) : vars;
  return line.replace(/\{(\w+)\}/g, (_, name) => String(shown[name]));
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

const A = "{attacker} takes an opportunity attack as {walker} pulls away";
// The engine's lines (opportunity.ts, opportunity-pets.ts), and the key each
// one reads as.
const lines = [
  ["Goblin 1 takes an opportunity attack as the character pulls away: hit for 8 damage.", `${A}: hit for {damage} damage.`, { attacker: "Goblin 1", walker: "the character", damage: 8 }],
  ["Goblin 1 takes an opportunity attack as the character pulls away: a critical hit for 15 damage.", `${A}: a critical hit for {damage} damage.`, { attacker: "Goblin 1", walker: "the character", damage: 15 }],
  ["Goblin 1 takes an opportunity attack as the character pulls away: hit for 4 damage (resisted).", `${A}: hit for {damage} damage ({detail}).`, { attacker: "Goblin 1", walker: "the character", damage: 4, detail: "resisted" }],
  ["Goblin 1 takes an opportunity attack as the character pulls away and misses (8 vs AC 19).", `${A} and misses ({roll} vs AC {ac}).`, { attacker: "Goblin 1", walker: "the character", roll: 8, ac: 19 }],
  ["Wolf 2 takes an opportunity attack as the hound pulls away with the character and misses (9 vs AC 13).", `${A} with {owner} and misses ({roll} vs AC {ac}).`, { attacker: "Wolf 2", walker: "the hound", owner: "the character", roll: 9, ac: 13 }],
  ["Wolf 2 takes an opportunity attack as the hound pulls away with the character: hit for 6 damage.", `${A} with {owner}: hit for {damage} damage.`, { attacker: "Wolf 2", walker: "the hound", owner: "the character", damage: 6 }],
];

test("each opportunity attack line reads as the catalog's sentence in every language", () => {
  for (const locale of LOCALES) {
    for (const [raw, key, vars] of lines) {
      assert.equal(translateMoveLine(tFor(locale), raw), expected(locale, key, vars), `${locale}: ${raw}`);
    }
  }
});

test("the damage in brackets names its type and what a resistance did in the reader's language", () => {
  const say = (detail) => `Goblin 1 takes an opportunity attack as the character pulls away: hit for 7 damage (${detail}).`;
  for (const locale of LOCALES) {
    const word = (type) => damageTypeWord(type, locale);
    for (const [detail, shown] of [
      ["7 slashing", `7 ${word("slashing")}`],
      ["4 piercing, 3 fire (resistant to fire damage: halved)", `4 ${word("piercing")}, 3 ${word("fire")} (${expected(locale, "resistant to {type} damage: halved", { type: word("fire") })})`],
      ["the character is resistant to slashing damage: halved", expected(locale, "{name} is resistant to {type} damage: halved", { name: "the character", type: word("slashing") })],
      // What no sentence is known for stays as written.
      ["3 fire (resistant to all damage: halved)", `3 ${word("fire")} (resistant to all damage: halved)`],
      ["the character is immune to fire damage: no damage", "the character is immune to fire damage: no damage"],
    ]) {
      assert.equal(translateMoveLine(tFor(locale), say(detail)), expected(locale, `${A}: hit for {damage} damage ({detail}).`, { attacker: "Goblin 1", walker: "the character", damage: 7, detail: shown }), `${locale}: ${detail}`);
      assert.equal(translateMoveLine(enT, say(detail)), say(detail));
    }
  }
  assert.notEqual(damageTypeWord("slashing", "fr"), "slashing");
});

test("the English screen keeps the engine's own words", () => {
  for (const [raw] of lines) assert.equal(translateMoveLine(enT, raw), raw);
});

test("the engine's further sentences after the attack stay as written", () => {
  const raw = "Wolf 1 takes an opportunity attack as the character pulls away: hit for 5 damage. the character is prone.";
  const lead = expected("fr", `${A}: hit for {damage} damage.`, { attacker: "Wolf 1", walker: "the character", damage: 5 });
  assert.equal(translateMoveLine(tFor("fr"), raw), `${lead} the character is prone.`);
});

test("a line whose wording is not known keeps the engine's English", () => {
  const raw = "the character stumbles over something at (3,4) and swears.";
  assert.equal(translateMoveLine(tFor("fr"), raw), raw);
});

test("the table's feed reads the same opportunity line in the reader's language", () => {
  const [raw, key, vars] = lines[0];
  assert.equal(translateSystemNote(tFor("fr"), raw), expected("fr", key, vars));
  assert.equal(translateSystemNote(enT, raw), raw);
});

test("a jump's note reads in the reader's language, and in English as the board wrote it", () => {
  const cases = [
    [{ jump: { feet: 15, landed: "on their feet" } }, "Jumped {feet} feet and landed on their feet.", { feet: 15 }, ""],
    [{ jump: { feet: 10, landed: "on their feet (Acrobatics 14 against DC 10)" } }, "Jumped {feet} feet and landed on their feet (Acrobatics {roll} against DC 10).", { feet: 10, roll: 14 }, ""],
    [{ jump: { feet: 10, landed: "prone (Acrobatics 6 against DC 10 in difficult terrain)" } }, "Jumped {feet} feet and landed prone (Acrobatics {roll} against DC 10 in difficult terrain).", { feet: 10, roll: 6 }, ""],
  ];
  for (const [body, key, vars] of cases) {
    const [note] = moveNotesFrom(body);
    assert.equal(note.tone, "move");
    assert.equal(note.text, key.replace(/\{(\w+)\}/g, (_, name) => String(vars[name])), "the English note is unchanged");
    for (const locale of LOCALES) assert.equal(jumpNoteLine(tFor(locale), note.jump), expected(locale, key, vars), `${locale}: ${key}`);
  }
  const [high] = moveNotesFrom({ jump: { feet: 15, landed: "on their feet", highJumpFeet: 6, highJumpDie: 8 } });
  assert.equal(high.text, "Jumped 15 feet and landed on their feet. A high jump reaches 6 feet, plus 1d8 for a high jump of its own.");
  assert.equal(
    jumpNoteLine(tFor("fr"), high.jump),
    `${expected("fr", "Jumped {feet} feet and landed on their feet.", { feet: 15 })} ${expected("fr", "A high jump reaches {feet} feet, plus 1d{die} for a high jump of its own.", { feet: 6, die: 8 })}`,
  );
  const [plain] = moveNotesFrom({ jump: { feet: 15, landed: "on their feet", highJumpFeet: 3 } });
  assert.equal(plain.text, "Jumped 15 feet and landed on their feet. A high jump reaches 3 feet.");
  // 15 feet are 4.5 m, and the die that adds feet to a high jump is worth
  // 0.3 m a pip: a reader in metres never adds feet to metres.
  for (const locale of ["fr", "es", "de"]) {
    assert.match(jumpNoteLine(tFor(locale), plain.jump), /4,5 m\b/, locale);
    assert.ok(jumpNoteLine(tFor(locale), high.jump).includes("1d8 × 0,3 m"), locale);
  }
  // Mirthful Leaps' own note on the landing is not one of these: the whole
  // sentence keeps the engine's English rather than half of it translated.
  const [leap] = moveNotesFrom({ jump: { feet: 18, landed: "on their feet (Mirthful Leaps: +3 feet)", highJumpFeet: 6 } });
  assert.equal(jumpNoteLine(tFor("fr"), leap.jump), "Jumped 18 feet and landed on their feet (Mirthful Leaps: +3 feet). A high jump reaches 6 feet.");
});

console.log(`move-note-words: ${passed} passed`);
