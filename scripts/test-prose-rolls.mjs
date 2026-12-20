// Prose roll asks: a narration that asks for dice in words ("Avery, make an
// Investigation check, DC 15"), in any language, is read by the claims
// reader (src/lib/dm/claims.ts) into roll_ask claims, which become synthetic
// request_roll calls with the asking sentence stripped from the narration.
// Each case gives the claims a reader returns for its text.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { rollAsksFromClaims } = await import("../src/lib/dm/rolls.ts");
const { checkClaims } = await import("../src/lib/dm/claims-logic.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const avery = { id: "c-avery", name: "Avery" };
const brom = { id: "c-brom", name: "Brom" };

function args(result, index = 0) {
  return JSON.parse(result.calls[index].rawArguments);
}

const ask = (fields) => ({ kind: "roll_ask", ...fields });

test("the exact live failure: bold skill check with DC", () => {
  const text =
    "Avery approaches, wiping dust off the casing. It's going to take some work.\n\n**Avery, make an Intelligence (Investigation) check, DC 15.**";
  const result = rollAsksFromClaims(
    text,
    [ask({ character: "c-avery", check: "skill", skill: "investigation", dc: 15, quote: "Avery, make an Intelligence (Investigation) check, DC 15." })],
    [avery, brom],
  );
  assert.equal(result.calls.length, 1);
  assert.deepEqual(args(result), { kind: "skill_check", characterId: "c-avery", skill: "investigation", dc: 15 });
  assert.ok(!result.text.includes("check"), result.text);
  assert.ok(!result.text.includes("**"), result.text);
  assert.ok(result.text.includes("wiping dust"), result.text);
});

test("the same ask written in Italian becomes the same call", () => {
  const text = "Avery si avvicina al meccanismo. **Avery, fai una prova di Intelligenza (Indagare), CD 15.**";
  const result = rollAsksFromClaims(
    text,
    [ask({ character: "c-avery", check: "skill", skill: "investigation", dc: 15, quote: "fai una prova di Intelligenza (Indagare), CD 15" })],
    [avery, brom],
  );
  assert.deepEqual(args(result), { kind: "skill_check", characterId: "c-avery", skill: "investigation", dc: 15 });
  assert.equal(result.text, "Avery si avvicina al meccanismo.");
});

test("a saving throw and a bare ability check carry their ability", () => {
  const save = rollAsksFromClaims(
    "The gas floods the corridor. Brom, make a DC 12 Constitution saving throw!",
    [ask({ character: "c-brom", check: "save", ability: "con", dc: 12, quote: "make a DC 12 Constitution saving throw" })],
    [avery, brom],
  );
  assert.deepEqual(args(save), { kind: "saving_throw", characterId: "c-brom", ability: "con", dc: 12 });
  assert.ok(save.text.includes("gas floods"));
  const bare = rollAsksFromClaims(
    "Avery, make a Strength check, DC 10.",
    [ask({ character: "c-avery", check: "ability", ability: "str", dc: 10, quote: "Avery, make a Strength check, DC 10." })],
    [avery, brom],
  );
  assert.deepEqual(args(bare), { kind: "ability_check", characterId: "c-avery", ability: "str", dc: 10 });
});

test("initiative takes no DC, and a missing DC is left out", () => {
  const initiative = rollAsksFromClaims(
    "Weapons out! Roll initiative, Avery!",
    [ask({ character: "c-avery", check: "initiative", dc: 12, quote: "Roll initiative, Avery!" })],
    [avery, brom],
  );
  assert.deepEqual(args(initiative), { kind: "initiative", characterId: "c-avery" });
  const noDc = rollAsksFromClaims(
    "Avery, give me a Sleight of Hand check.",
    [ask({ character: "c-avery", check: "skill", skill: "sleight_of_hand", quote: "give me a Sleight of Hand check" })],
    [avery, brom],
  );
  assert.deepEqual(args(noDc), { kind: "skill_check", characterId: "c-avery", skill: "sleight_of_hand" });
});

test("a DC the reader wrote as null is left out of the call", () => {
  const text = "Avery, give me a Sleight of Hand check.";
  const [claim] = checkClaims(
    [ask({ character: "c-avery", check: "skill", skill: "sleight_of_hand", ability: null, dc: null, quote: "give me a Sleight of Hand check" })],
    { kinds: ["roll_ask"], text, party: new Map([["c-avery", "Avery"]]), skills: new Set(["sleight_of_hand"]) },
  );
  assert.deepEqual(args(rollAsksFromClaims(text, [claim], [avery, brom])), { kind: "skill_check", characterId: "c-avery", skill: "sleight_of_hand" });
});

test("two asks in one reply both become calls, and both sentences go", () => {
  const result = rollAsksFromClaims(
    "Avery, make a Dexterity saving throw, DC 14. Brom, make an Athletics check, DC 10.",
    [
      ask({ character: "c-avery", check: "save", ability: "dex", dc: 14, quote: "Avery, make a Dexterity saving throw, DC 14." }),
      ask({ character: "c-brom", check: "skill", skill: "athletics", dc: 10, quote: "Brom, make an Athletics check, DC 10." }),
    ],
    [avery, brom],
  );
  assert.equal(result.calls.length, 2);
  assert.equal(args(result, 0).characterId, "c-avery");
  assert.equal(args(result, 1).characterId, "c-brom");
  assert.equal(result.text, "");
});

test("an ask of everyone rolls for the whole party", () => {
  const result = rollAsksFromClaims(
    "Everyone make a Perception check, DC 13.",
    [ask({ character: "all", check: "skill", skill: "perception", dc: 13, quote: "Everyone make a Perception check, DC 13." })],
    [avery, brom],
  );
  assert.deepEqual(result.calls.map((call) => JSON.parse(call.rawArguments).characterId).sort(), ["c-avery", "c-brom"]);
});

// Play-test 2026-12-19 (round 1, turn 10): the GM refused Detect Magic and
// closed with "Was möchte Sera tun?". The reader took that question for a
// Perception check, the engine rolled it, and the refusal was told as a WIS
// check of 13. At a table whose check words the engine knows, words that
// name no check, no ability and no dice ask for no roll.
test("a closing question that names no roll asks for none", () => {
  const text = "Detect Magic steht nicht in Seras Liste. Was möchte Sera tun?";
  const claims = [ask({ character: "c-avery", check: "skill", skill: "perception", quote: "Was möchte Sera tun?" })];
  assert.deepEqual(rollAsksFromClaims(text, claims, [avery], [], [], "german"), { text, calls: [] });
  const english = "Detect Magic is not on her list. What does Avery do?";
  assert.equal(rollAsksFromClaims(english, [ask({ character: "c-avery", check: "skill", skill: "perception", quote: "What does Avery do?" })], [avery], [], [], "english").calls.length, 0);
  // Words that do name it still roll, in each of those languages.
  for (const [language, quote, fields] of [
    ["german", "Sera, würfle auf Wahrnehmung.", { check: "skill", skill: "perception" }],
    ["german", "Mach einen Wahrnehmungswurf, SG 13.", { check: "skill", skill: "perception", dc: 13 }],
    ["german", "Würfelt Initiative!", { check: "initiative" }],
    ["german", "Leg einen Rettungswurf auf Konstitution ab.", { check: "save", ability: "con" }],
    ["english", "Avery, make a Perception check.", { check: "skill", skill: "perception" }],
    ["english", "Roll initiative!", { check: "initiative" }],
    ["french", "Fais un jet de Sagesse.", { check: "ability", ability: "wis" }],
    ["spanish", "Haz una tirada de Percepción.", { check: "skill", skill: "perception" }],
  ]) {
    assert.equal(rollAsksFromClaims(quote, [ask({ character: "c-avery", quote, ...fields })], [avery], [], [], language).calls.length, 1, `${language}: ${quote}`);
  }
  // At a table in another language the reader's reading stands.
  assert.equal(rollAsksFromClaims("Che cosa fa Avery?", [ask({ character: "c-avery", check: "skill", skill: "perception", quote: "Che cosa fa Avery?" })], [avery], [], [], "italian").calls.length, 1);
});

// A GM asks for dice in fewer words than a rulebook does: "Make a check, DC
// 12.", "Wirf einen W20.", "Fais un test.", "Tira un d20.". Each names the
// roll by the dice, the difficulty or the bare word for a check, with no
// skill and no ability in it, and each was dropped as naming no roll: the
// sentence stayed in the story and the player waited on a card that never
// came. Dropping is only for words with nothing of a roll in them.
test("an ask in the table's plain roll words still rolls", () => {
  const skill = { check: "skill", skill: "perception" };
  const save = { check: "save", ability: "dex" };
  for (const [language, quote, fields] of [
    ["english", "Make a check, DC 12.", { ...skill, dc: 12 }],
    ["english", "Avery, make a DC 15 save!", { ...save, dc: 15 }],
    ["english", "Go ahead and roll.", skill],
    ["english", "Roll!", skill],
    ["english", "Give me a d20, Avery.", skill],
    ["english", "Roll WIS.", { check: "ability", ability: "wis" }],
    ["german", "Wirf einen W20.", skill],
    ["german", "Probe, SG 15!", { ...skill, dc: 15 }],
    ["german", "Mach eine WEI-Probe.", { check: "ability", ability: "wis" }],
    ["german", "Leg bitte eine Prüfung ab.", skill],
    ["german", "Mach einen Check.", skill],
    ["french", "Lance un d20.", skill],
    ["french", "Fais un test.", skill],
    ["french", "Lancez les dés, DD 12.", { ...skill, dc: 12 }],
    ["spanish", "Tira un d20.", skill],
    ["spanish", "Haz una prueba.", skill],
    ["spanish", "Haz una salvación, CD 13.", { ...save, dc: 13 }],
    ["spanish", "Tira, Avery.", skill],
    // A difficulty the words state is a roll's, however they name it.
    ["german", "Der Schwierigkeitsgrad liegt bei 15, Sera.", { ...skill, dc: 15 }],
  ]) {
    assert.equal(rollAsksFromClaims(quote, [ask({ character: "c-avery", quote, ...fields })], [avery], [], [], language).calls.length, 1, `${language}: ${quote}`);
  }
  // Closing questions with no word of a roll still ask for none.
  for (const [language, quote] of [
    ["english", "What do you do?"],
    ["english", "Where does Avery go from here?"],
    ["german", "Was tut ihr?"],
    ["german", "Wie geht Sera vor?"],
    ["french", "Que fait Avery ?"],
    ["spanish", "¿Qué hace Avery ahora?"],
  ]) {
    assert.equal(rollAsksFromClaims(quote, [ask({ character: "c-avery", quote, ...skill })], [avery], [], [], language).calls.length, 0, `${language}: ${quote}`);
  }
});

test("claims of other kinds, or none, leave the narration as it is", () => {
  const text = "The guard checks his list and waves you through. He makes a note of your name.";
  assert.deepEqual(rollAsksFromClaims(text, [], [avery]), { text, calls: [] });
  assert.deepEqual(rollAsksFromClaims(text, [{ kind: "fight_start", quote: "waves you through" }], [avery]), { text, calls: [] });
  assert.deepEqual(rollAsksFromClaims("", [], [avery]), { text: "", calls: [] });
});

console.log(`test-prose-rolls: ${passed} passed`);
