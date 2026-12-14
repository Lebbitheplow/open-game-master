// Which files write a roll's sentence by hand: none (issue #1064, steps 2
// and 3).
//
// A roll's `detail` was a sentence each site wrote, in English, and a table
// in another language read it half translated. A family of sites that has
// moved writes none: it hands the door fields (src/lib/roll-parts.ts), and
// src/lib/roll-words.ts makes the words from them. The families move one at
// a time, so this suite keeps a ledger (scripts/roll-parts-sites.json):
//
//   moved   the files of each family that has moved. None of them hands a
//           door a sentence or calls a sentence builder: a site there that
//           goes back to writing its own fails here. These files are held
//           more strictly than the rest (below);
//   sites   every other file that hands words to a roll's door, with how
//           many times. A count that rises is a new sentence by hand, and
//           fails; one that falls is a site moved, and the ledger is
//           lowered with it. `total` is their sum, so it only goes down.
//
// "Hands words to a door" is read from the syntax tree, and is one of:
//
//   - a `detail` in what is handed to recordRoll, createPendingRoll,
//     rollCharacterD20, rollCharacterDice or parkHeldCall, written there or
//     in a literal spread into it (a door that takes parts or a sentence);
//     and one in what is handed to characterSave (the clock's and an
//     affliction's save, src/lib/dm/between-io.ts) or hourlyConSaves (the
//     weather's and the road's, hour by hour, src/lib/dm/endurance.ts),
//     which take a save's fields alone since their callers moved, so the
//     type checker refuses a sentence there too;
//   - a `record: { detail }` option, in any call (a creature's forced save);
//   - the words handed by position to rollCard, dmRoll or castersDamage
//     (a storyteller's secret roll,
//     secretRoll, takes parts alone since the pacts' checks moved, and the
//     type checker refuses it a sentence);
//   - what is handed to rollCharacterSave in the place of its sentence,
//     unless it is a call to saveSaid, which says the save in fields; and
//     the same for a check's doors (rollCharacterCheck, and a creature's
//     rollEnemyContest and rollEnemyAbilityCheck), unless it is a call to
//     checkSaid or namedCheck; and the same for the helpers a potion's save
//     and the check an item's spell waits on go through (rollSave in
//     src/lib/dm/consumables.ts, rollCastCheck in src/lib/dm/item-use.ts);
//     and the same for a die the world rolls that is neither, unless it is
//     a call to dieParts or dieSaid, which say the die in fields (publicDie
//     in src/lib/dm/between-io.ts, publishRoll in src/lib/dm/item-use.ts);
//     and the same for the damage of a roll nobody at the table made, unless
//     it is a call to thrownSaid, which says what was thrown in fields
//     (sourceDamage and sourceDamageThrown in src/lib/dm/roll-card.ts);
//   - a call to a sentence builder of src/lib/roll-labels.ts: rollAgainst
//     or rollOn, and the two that worded a source's roll before it moved
//     (thrownOn, attackOn), which are gone and may not come back under
//     those names.
//
// The doors themselves take fields alone since their last callers moved: a
// character's check, save and own dice, a creature's forced save, and the
// door a character's d20 is thrown through (rollCharacterCheck,
// rollCharacterSave, rollOwnDice, rollOwnDiceStored, the `record` of
// rollEnemySave, rollCharacterD20, rollCharacterDice). The type checker
// refuses a sentence there, as it does at secretRoll and characterSave. The
// three that took nothing but a sentence are gone (rollCard, dmRoll,
// castersDamage) and may not come back under those names. What is read here
// of the others stays beside the type, which refuses an object written at a
// door and a builder's fields spread into a new one (WordedParts carries a
// mark the builders put on; MARKED below says what it does not stop). One
// of them handing on what it was
// handed itself (rollOwnDice to rollOwnDiceStored, rollHealing to
// rollOwnDice) is no sentence held in a variable, and is not counted in the
// file that does it (BY_SAID `passedOn`).
//
// The ledger is at zero since step 3 of issue #1064: no file hands a roll's
// door a sentence written by hand. What is left that looks like one is
// classed, not counted, each by a list of its own below: the cards that ask
// a question and are never a roll (QUESTION_CARDS), the reader of rows
// stored before rolls had fields (OLD_ROW_READERS), and a waiting card's
// kept sentence going back to a door (SAID_OF_CARD). A file that starts to
// write a sentence is "not on the ledger" and fails; to list it there is to
// say in a diff that a roll went back to English words.
//
// A sentence a roll already has goes back to a door through one helper
// (src/lib/roll-words.ts saidOfCard): a waiting card as it is parked, and
// the roll a landed card becomes, which hand the door the fields the card
// kept, or its sentence where it kept none that make words (a card dealt by
// a release older than fields; a card that asks a question). The helper is
// spread into what the door is handed, so nothing here reads a `detail`
// there. Who may call it is listed (SAID_OF_CARD), and it is handed a name
// and nothing written in place: a new caller would be a new way round this
// guard. What that cannot see: the helper reached through an object
// (`words["saidOfCard"]`), and what the name it is handed holds.
//
// In a moved file the scan is wider, since nothing there has a sentence to
// write: any `detail` written into any object (so one spread into a door's
// argument, held in a variable first, or handed to a door by another name
// is seen), any use at all of a sentence builder's name, and any `reason`
// written into any object: the line a waiting card says under its title is
// a sentence too, and a moved family says it in fields (`line`,
// src/lib/roll-words.ts cardLine). One `reason` is not a card's: the one
// written straight into what a call that takes a reason of its own is
// handed (OWN_REASON: why a blow's damage lands, why advantage was
// claimed).
//
// A file is listed under `moved` only when every roll in it has moved. A
// family's file that still holds another family's roll (the save a
// creature's hit forces, beside the hit's damage) stays under `sites`, with
// the count it has left. One whose only roll left goes through a helper
// that takes its words is on neither list: the helper is counted where it
// hands the words on, and the
// file is held like any other that writes no sentence to a door. So is a
// moved family's file the wider scan cannot
// hold, because it writes a `reason` of another kind (why a save's
// advantage was claimed): a sentence it hands a door again makes it a file
// that is not on the ledger, and fails.
//
// And everywhere: what a person named in their own words (`namedUsed(...)`),
// a trap by its name (`trapUsed(...)`), a poison or a zone of gear by its
// row's (`gearUsed(...)`), a disease or a carried item by its own
// (`diseaseUsed({ name })`, `itemUsed({ name })`), with words in the code, a
// literal or a choice between literals, which is a phrase of a sentence put
// where a name goes (one file names an item's own row in the code,
// ITEM_NAMED_IN_CODE); a check said as nothing but a
// GM's own words (`checkSaid("named", ...)`, or a check's words built by
// hand with `say: "named"`) anywhere but the one site whose words are a
// GM's (NAMED_CHECKS), since any sentence written by hand would fit there
// and read as typed in every language; and a note written as typed (`notes: [{ typed: ... }]`) with
// words in the code. A typed note is what a person or the model typed, so it holds a
// value handed in; words the engine writes are one of its own notes, by
// their id (src/lib/roll-words.ts ROLL_NOTES).
//
// What this cannot see, in a file that has not moved: a sentence spread into
// a door's argument or held in a variable first, a door called by another
// name, and the callers of a helper that takes words from them: such a
// helper is counted once, where it hands the words on. In any
// file: a door or a builder (`checkSaid`, `saveSaid`) held under another
// name. A roll asked for by name is seen where its door is
// handed the resolver's sentence again as a `detail` written into the call
// (src/lib/dm/invoke-roll.ts spreads what the resolver says,
// `...resolved.said`, and writes no `detail` to a door, so one written there
// is a file that is not on the ledger); it is not seen where what the roll
// says is held in a variable first, as the rolls route holds it between its
// two kinds of roll, since a sentence put into that variable is the blind
// spot above. What a moved call stores is held at run time by its family's
// engine suite (the checks': scripts/test-enforce-check-roll-words.mjs and
// scripts/test-enforce-asked-roll-words.mjs, the second with a case for
// the route), which drives the real call and reads its row. A
// family that moves lists its files under `moved`, where the wider scan
// holds them, and its helpers join the doors above when they take fields.
// What a moved family's rolls store is held at run time, whatever road they
// took, by the dice-site sweep (scripts/test-enforce-sweep-dice-sites.mjs,
// `words`), and the door refuses a roll handed no words at all. The sweep
// drives no feature: a feature's saves and checks are held at run time by
// their own suite alone (scripts/test-enforce-feature-roll-words.mjs). The
// saves and checks the world asks for (an item's, a shop's, a disease's, a
// poison's, the weather's and the road's) are held by the sweep where it
// drives them (an affliction laid, the weather, a forced march, a haggle)
// and, all of them, by their own suite
// (scripts/test-enforce-world-roll-words.mjs). The dice the world rolls
// that are neither (a poison's, a disease's and a madness's, an item's
// charges and hours, a hoard's gold) are held by a suite of their own
// (scripts/test-enforce-world-dice-words.mjs), but for the few its header
// names, which only scripts/test-roll-words.mjs holds, by their words.
// And what a die says is held here to the builders: what it names
// (`from`) is a call to one of them (gearUsed, itemUsed, diseaseUsed,
// effectUsed), never an object or a name written by hand, and its dice and
// its kind of harm are values handed in, never words written in the code.
// One sentence of a die's is what it names and nothing else (DIE_WORDS
// `plain`), so any sentence at all would fit in a name written there.
// A feature's damage is said as an attack's is, by what builds one
// (featureParts, featureOnParts: the feature and whom it strikes), or as a
// die where its sentence is more than that (dieSaid, with the feature as
// what it names). Its files are held as every moved family's are, and a
// file that still holds another roll's sentence stays counted. What its
// rolls store is held at run time by a suite of its own
// (scripts/test-enforce-feature-damage-words.mjs). What this cannot see
// there: a sentence written where a name goes, as words or as a template
// (`featureParts("the wrath of the gods")`, a feature's or an action's name
// in a die's `from`, the name namedAfter adds, a note typed after a
// feature), since a feature is named in the code as often as by a row, a
// name is put together from two there ("Ember's Infused Strikes"), and all
// of these read alike; and parts written out by hand where a door takes
// them. The engine suite holds what such a site would store.
// An attack a feature turns onto another creature is said as the creature's
// own attack is, with the feature after it (actionParts, namedAfter); one a
// feature has rolled again, and a creature's attack at an echo or a body,
// are a die's sentences (rolledAgainParts, dieSaid), with the attack as what
// they name. A suite of their own holds what they store
// (scripts/test-enforce-turned-attack-words.mjs).
// The dice of a character's own that heal or give temporary hit points
// (rollOwnDice, rollOwnDiceStored in src/lib/dm/character-roll.ts, and
// rollHealing in src/lib/dm/resource-tools.ts) are held as a check's doors
// are: what they are handed in the place of their words is a call to one of
// the builders of a die's parts (healingParts, tempHpParts, dicedParts,
// dieParts), and anything else there is counted as a sentence. A suite of
// their own holds what they store
// (scripts/test-enforce-healing-dice-words.mjs).
// A feature's own die (a die taken off a blow, a table's die, a distance, a
// number to reach, a pool of hit points) is a die's sentence too, said by
// dieSaid or by ownDieParts where it is the feature's name and nothing
// else, and ownDieParts is one more builder the own-dice doors take. Where
// its sentence names a second thing (a surge's entry, a score drained, the
// spell Slow holds back) that is the roll's `used`, set by besideParts,
// which this does not read. Eleven of its files hold a `reason` or a
// `detail` of another kind and stay under the counted reading. A suite of
// their own holds what they store
// (scripts/test-enforce-own-die-words.mjs).
// The GM's own dice (a table of the GM's own, a level's hit die, the hit
// dice of a short rest, a stabilized creature's hours, whether someone of
// the story agrees, a stranger's reaction, healing the GM's dice roll) are a
// die's sentence too, or what a feature's damage is where the GM named the
// healing in words. What a short rest's dice say after themselves (a die's
// `plus`) is a list of the engine's own ids, which this does not read. Four
// of its files hold a `reason` of another kind (a tool's argument, why a
// sheet changed) and stay under the counted reading. A suite of their own
// holds what they store (scripts/test-enforce-gm-dice-words.mjs).
// The rolls nobody made (a trap's, a fall's, a draught's, the GM's own dice
// for harm) are held at run time by a suite of their own
// (scripts/test-enforce-sourced-roll-words.mjs) and by the sweep's hazard
// rows, and here to their builders, since one of their sentences is the dice
// and the kind of harm and nothing else (THROWN_WORDS `plain`): what a
// source threw is a call to thrownSaid with its sentence's id written there,
// dice written in the code are written as dice are ("3d6"), a kind of harm
// written there is one of the thirteen, what it names (`from`) is what
// trapUsed or spellUsed builds from a value handed in, and nothing is spread
// into it; whom it lands on is built from rows (sheetTarget, foeTarget,
// objectTarget), with no words written in the code but the kind a builder
// takes; and its parts are made by the door alone (thrownParts and
// sourceAttackParts are called in src/lib/dm/roll-card.ts, and a `thrown`
// written into an object anywhere else fails). Words written in the code are
// found at any depth of what is handed over: joined with +, cast, asserted,
// or passed through a call. A spell with no caster at the table is held the
// same way where it is handed to castDamage, castersDamage and
// castersWordedDamage: one of these sentences is the spell and what was
// thrown, so a sentence written as the spell's name would fit there.
// What this still cannot see, in these sites as in every other: words held
// in a variable and handed over by its name (`const whom = "the victim"`), a
// door or a builder called under another name (`const said = thrownSaid`),
// and a key written as a computed one (`{ ["thrown"]: ... }`). The engine
// suite and the sweep hold what such a site would store.
//
// `node scripts/test-roll-sentence-sites.mjs --counts` prints what the
// source holds now.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = path.join(import.meta.dirname, "..", "src");
const ledger = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "roll-parts-sites.json"), "utf8"));

// Doors handed an object that may say `detail`.
const BY_FIELD = new Set(["recordRoll", "createPendingRoll", "rollCharacterD20", "rollCharacterDice", "parkHeldCall", "characterSave", "hourlyConSaves"]);
// Doors handed the words by position.
const BY_PLACE = { rollCard: 4, dmRoll: 3, castersDamage: 3 };
// A door handed, at one place, a sentence or what its site says of the roll
// in fields: a call to the builder of those fields is fields, and anything
// else there is counted as a sentence (one held in a variable too).
// A check's doors take what checkSaid builds, or the same with its roller
// named (namedCheck), which a creature's door hands on to a character's.
const CHECK_FIELDS = ["checkSaid", "namedCheck"];
// The dice of a character's own that heal or shield take what one of these
// builds (src/lib/roll-parts.ts).
const OWN_DICE_FIELDS = ["healingParts", "tempHpParts", "dicedParts", "dieParts", "ownDieParts"];
// `passedOn`: the file where the door's own helper hands on what it was
// handed itself (rollOwnDice to rollOwnDiceStored, rollHealing to
// rollOwnDice). Only a parameter of the function the call stands in is let
// through there: the type checker holds a parameter to fields, since these
// doors take no sentence, and whoever calls the helper is read at its own
// call. A name the function made itself is counted, there as anywhere.
const BY_SAID = {
  // A character's save takes what saveSaid builds, or the same with its
  // roller named (namedSave), which a creature's door hands on to it.
  rollCharacterSave: { at: 5, fields: ["saveSaid", "namedSave"] },
  // A save a feature has its own character roll (src/lib/dm/contest-roll.ts).
  rollFeatureSave: { at: 4, fields: ["saveSaid"] },
  // A potion's save, and the check an item's spell waits on
  // (src/lib/dm/consumables.ts, src/lib/dm/item-use.ts).
  rollSave: { at: 3, fields: ["saveSaid"] },
  rollCastCheck: { at: 3, fields: CHECK_FIELDS },
  // A die the table sees that is no save and no check: a duration, what a
  // poison deals as time passes (src/lib/dm/between-io.ts), and an item's
  // own dice (src/lib/dm/item-use.ts).
  publicDie: { at: 3, fields: ["dieParts"] },
  // A character's own dice for healing or temporary hit points
  // (src/lib/dm/character-roll.ts), and the helper a pool's and a potion's go
  // through (src/lib/dm/resource-tools.ts).
  rollOwnDice: { at: 2, fields: OWN_DICE_FIELDS, passedOn: "lib/dm/resource-tools.ts" },
  rollOwnDiceStored: { at: 2, fields: OWN_DICE_FIELDS, passedOn: "lib/dm/character-roll.ts" },
  rollHealing: { at: 2, fields: OWN_DICE_FIELDS },
  publishRoll: { at: 2, fields: ["dieSaid"] },
  // The damage of a roll nobody at the table made: a trap's, a fall's, a
  // draught's, the GM's own dice for harm (src/lib/dm/roll-card.ts).
  sourceDamage: { at: 4, fields: ["thrownSaid"] },
  sourceDamageThrown: { at: 4, fields: ["thrownSaid"] },
  rollCharacterCheck: { at: 3, fields: CHECK_FIELDS },
  rollEnemyContest: { at: 4, fields: CHECK_FIELDS },
  rollEnemyAbilityCheck: { at: 5, fields: CHECK_FIELDS },
};
// The builders of a sentence, and the module they live in.
const BUILDERS = new Set(["rollAgainst", "rollOn", "thrownOn", "attackOn"]);
const BUILDERS_HOME = "lib/roll-labels.ts";
// The one use of a builder that writes no roll: the reader of a row stored
// before rolls had fields finds an attack's weapon by the sentence that
// release wrote ("Longsword vs ", src/lib/roll-parts.ts rollWeaponRow).
// Stored rows are never rewritten, so it stays; a second use there, or one
// anywhere else, is counted.
const OLD_ROW_READERS = { "lib/roll-parts.ts": 1 };
// The cards that ask a question and are never a roll, by what they are
// parked for: a watch stop ("Goblin is about to attack Aria.",
// src/lib/dm/foresight.ts) and the question before an opportunity attack
// (src/lib/dm/opportunity-ask.ts). They go through a roll card's door
// because a card is what a seat is shown, and the line they carry is the
// card's title, not a roll's sentence: the roll route refuses a watch stop,
// no roll is stored from an answered ask (src/lib/dm/held-call.ts), and
// each has a test that no roll on record says its line
// (scripts/test-enforce-portent.mjs, scripts/test-enforce-opportunity-ask.mjs).
// Listed by file, so a new card of either kind, or a roll parked under one
// of these names to slip a sentence past this guard, fails here.
const QUESTION_CARDS = { "lib/dm/foresight.ts": { watch: 1 }, "lib/dm/opportunity-ask.ts": { opportunity: 1 } };
const questionCards = {};
const oldRowReaders = {};
// What an object written at a door's call says it is parked for, where that
// is written there as words.
function parkedFor(call) {
  for (const argument of call.arguments) {
    const said = ts.isObjectLiteralExpression(argument) ? argument.properties.find((property) => ts.isPropertyAssignment(property) && named(property) === "parkedFor") : null;
    if (said && ts.isStringLiteral(said.initializer)) {
      return said.initializer.text;
    }
  }
  return null;
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const named = (property) => (property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : null);
const says = (literal, name) => literal.properties.some((property) => named(property) === name);
// The same, and in a literal spread into it, whichever arm of a choice it is
// in: `...(parts ? { parts } : { detail })`, as a door that takes either
// writes it.
function saysWithin(literal, name) {
  const arms = (node) => (ts.isParenthesizedExpression(node) ? arms(node.expression) : ts.isConditionalExpression(node) ? [...arms(node.whenTrue), ...arms(node.whenFalse)] : [node]);
  return says(literal, name) || literal.properties.some((property) => ts.isSpreadAssignment(property) && arms(property.expression).some((arm) => ts.isObjectLiteralExpression(arm) && says(arm, name)));
}

const MOVED = new Set(Object.values(ledger.moved).flat());
const typedByHand = [];
const namedByHand = [];
// The builders of a name a person gave, which take no words of the code's.
// So does a poison or a zone of gear by its row's name (gearUsed), which
// is a value handed in.
const NAMED_BY_A_PERSON = new Set(["namedUsed", "trapUsed", "gearUsed"]);
// The builders handed a line or a row, whose name is the row's: a disease's
// (diseaseUsed) and a carried item's (itemUsed). One file names an item in
// the code, where no line is in hand: the Sword of Wounding a creature
// bleeds from (src/lib/dm/sword-wounding.ts), which is an item's own row.
const NAMED_BY_A_ROW = new Set(["diseaseUsed", "itemUsed"]);
const ITEM_NAMED_IN_CODE = new Set(["lib/dm/sword-wounding.ts"]);
// The files whose check is said in a GM's own words: a scene's, under its
// title and the approach taken (src/lib/dm/scene-tools.ts).
const NAMED_CHECKS = new Set(["lib/dm/scene-tools.ts"]);
const namedChecks = [];
// What a die may name (`dieSaid(id, { from })`): what one of these builds.
// A feature's damage names the feature, or the creature's own action a hit
// made into a critical rolls again (featureUsed, actionUsed).
// An attack a feature has rolled again names the attack its hit's record
// kept (recordedUsed). A spell's healing or its temporary hit points name
// the spell (spellUsed).
const DIE_NAMES = new Set(["gearUsed", "itemUsed", "diseaseUsed", "effectUsed", "featureUsed", "actionUsed", "recordedUsed", "spellUsed"]);
const diceByHand = [];
// What a source's roll may name (`thrownSaid(id, dice, { from })`): what one
// of these builds, from a value handed in.
const THROWN_NAMES = new Set(["trapUsed", "spellUsed"]);
// The doors of a source's roll, and where whom it lands on is handed.
const SOURCE_DOORS = { sourceDamage: 3, sourceDamageThrown: 3, sourceAttack: 3 };
// The builders of a target that take its kind as their first word.
const KIND_FIRST = new Set(["keptTarget", "nameTarget"]);
// The builders of a source's parts, and the two modules that call them: the
// one they live in and the door.
const THROWN_PARTS = new Set(["thrownParts", "sourceAttackParts"]);
const THROWN_HOMES = new Set(["lib/roll-parts.ts", "lib/dm/roll-card.ts"]);
// The thirteen kinds of harm (src/lib/dm/damage-logic.ts DAMAGE_TYPES, which
// scripts/test-roll-words.mjs holds the words' own list to).
const HARM = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);
const DICE_SHAPE = /^[0-9d+\-\s]*$/;
const thrownByHand = [];
// The words written in the code anywhere inside an expression, each piece
// of them: a literal, a template's own text, and the same joined with +,
// chosen between, cast, asserted, or handed to a call ("searing " + type,
// ["the wrath", "of the gods"].join(" "), `${feet} ft` as string).
function writtenPieces(node) {
  const pieces = [];
  const look = (at) => {
    if (ts.isStringLiteral(at) || ts.isNoSubstitutionTemplateLiteral(at)) {
      pieces.push(at.text);
    } else if (ts.isTemplateHead(at) || ts.isTemplateMiddle(at) || ts.isTemplateTail(at)) {
      pieces.push(at.text);
    }
    ts.forEachChild(at, look);
  };
  look(node);
  return pieces;
}
// Whether any of them is words: a template with nothing written around its
// values has none.
const wordsWritten = (node) => writtenPieces(node).some((piece) => piece.trim() !== "");
// The doors that take a spell's name and the dice of its damage where its
// caster is no creature and no character at the table: where each is handed.
// One of a source's sentences is the spell and what was thrown ("{source},
// {thrown}"), so a sentence written as the spell's name would fit there.
const CAST_DOORS = { castDamage: { spell: 3, dice: 5 }, castersDamage: { spell: 4, dice: 6 }, castersWordedDamage: { spell: 4, dice: 5 } };
// Words written anywhere inside a node, but for the kind a target's builder
// takes first.
function wordsWithin(node) {
  let found = false;
  const look = (at) => {
    if (ts.isStringLiteral(at) || ts.isNoSubstitutionTemplateLiteral(at) || ts.isTemplateExpression(at)) {
      const call = at.parent;
      const kindOfTarget = ts.isCallExpression(call) && ts.isIdentifier(call.expression) && KIND_FIRST.has(call.expression.text) && call.arguments[0] === at && ts.isStringLiteral(at);
      found ||= !kindOfTarget;
      return;
    }
    ts.forEachChild(at, look);
  };
  look(node);
  return found;
}
// Whether a property sits in a roll's `notes`: `notes: [{ typed }]`, or a
// list built up to it.
function inNotes(node) {
  for (let at = node.parent, up = 0; at && up < 5; at = at.parent, up += 1) {
    if (ts.isPropertyAssignment(at) && named(at) === "notes") {
      return true;
    }
  }
  return false;
}
// A zod schema's field: `z.string().optional()`.
function schemaField(node) {
  let at = node;
  while (ts.isCallExpression(at) || ts.isPropertyAccessExpression(at)) {
    at = at.expression;
  }
  return ts.isIdentifier(at) && at.text === "z";
}
// The calls that take a `reason` of their own, which is no card's line: why
// a blow's damage lands on a character or a steed, and why an attack's
// advantage was claimed. A `reason` written straight into what one of them
// is handed is that call's. Any other, in a moved file, is counted: one
// handed to a door or to a wrapper of one, held in an object first, or
// spread.
const OWN_REASON = new Set(["applyPcDamage", "hurtSteed", "claimedAdvantage"]);
function handedElsewhere(node) {
  const literal = node.parent;
  const call = literal && ts.isObjectLiteralExpression(literal) ? literal.parent : null;
  return Boolean(call && ts.isCallExpression(call) && call.arguments.includes(literal) && ts.isIdentifier(call.expression) && OWN_REASON.has(call.expression.text));
}
// Whether a call hands such a door a sentence where it could hand fields.
// A choice between two ways of saying it in fields is fields: each arm is
// held to the builder.
function handsSentence(node, key) {
  const door = ts.isIdentifier(node.expression) && Object.hasOwn(BY_SAID, node.expression.text) ? BY_SAID[node.expression.text] : null;
  const said = door ? node.arguments[door.at] : null;
  if (said && door.passedOn === key && handedIn(said)) {
    return false;
  }
  const arms = (at) => (ts.isParenthesizedExpression(at) ? arms(at.expression) : ts.isConditionalExpression(at) ? [...arms(at.whenTrue), ...arms(at.whenFalse)] : [at]);
  return Boolean(said) && !arms(said).every((arm) => ts.isCallExpression(arm) && ts.isIdentifier(arm.expression) && door.fields.includes(arm.expression.text) && builtInFields(arm, key));
}
// Whether a name is a parameter of a function the node stands in: what the
// function was handed, which its own callers are read for, and nothing it
// wrote itself.
function handedIn(node) {
  if (!ts.isIdentifier(node)) {
    return false;
  }
  for (let at = node.parent; at; at = at.parent) {
    if (ts.isFunctionLike(at) && at.parameters.some((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === node.text)) {
      return true;
    }
  }
  return false;
}
// Where a creature's forced save hands a character's door the save its own
// caller said (`record.save`, a field its options type holds to saveSaid's
// fields): the one file where the builder that names a save's roller may be
// handed a field of what the function was handed.
const RECORD_SAVE = "lib/dm/forced-save.ts";
// The builder that names a check's roller (namedCheck) is handed what
// another builder made: that builder's call, or a parameter of the function
// it stands in, which the function's own callers are read for. An object
// written by hand there, or a name the function made itself, could say
// anything.
// The one that names a save's roller (namedSave) is held the same way, in
// either arm of a choice, and in a creature's forced save alone it may take
// `record.save` (RECORD_SAVE).
function builtInFields(call, key) {
  const builder = { namedCheck: "checkSaid", namedSave: "saveSaid" }[call.expression.text];
  if (!builder) {
    return true;
  }
  const arms = (at) => (ts.isParenthesizedExpression(at) ? arms(at.expression) : ts.isConditionalExpression(at) ? [...arms(at.whenTrue), ...arms(at.whenFalse)] : [at]);
  const inner = call.arguments[0];
  const recordSave = (arm) => builder === "saveSaid" && key === RECORD_SAVE && ts.isPropertyAccessExpression(arm) && arm.name.text === "save" && ts.isIdentifier(arm.expression) && arm.expression.text === "record";
  return Boolean(inner) && arms(inner).every((arm) => handedIn(arm) || recordSave(arm) || (ts.isCallExpression(arm) && ts.isIdentifier(arm.expression) && arm.expression.text === builder));
}
// Words written in the code: a literal, a template, or a choice between
// such (`cold ? "the cold" : "the heat"`), in brackets or not.
const literalWords = (node) =>
  ts.isParenthesizedExpression(node)
    ? literalWords(node.expression)
    : ts.isConditionalExpression(node)
      ? literalWords(node.whenTrue) || literalWords(node.whenFalse)
      : ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateExpression(node);
// The `name` an object written at a call hands a builder: `{ name: "..." }`.
const nameHanded = (node) => (ts.isObjectLiteralExpression(node) ? node.properties.find((property) => ts.isPropertyAssignment(property) && named(property) === "name")?.initializer : undefined);
// A sentence's id chosen in the code among ones written there, none of them
// the GM's-own-words one: a choice between two literals, or a template whose
// first words that id does not begin with ("against_grapple").
function isUnion(node) {
  if (ts.isParenthesizedExpression(node)) {
    return isUnion(node.expression);
  }
  if (ts.isConditionalExpression(node)) {
    return [node.whenTrue, node.whenFalse].every((arm) => (ts.isStringLiteral(arm) && arm.text !== "named") || isUnion(arm));
  }
  return ts.isTemplateExpression(node) && node.head.text.length > 0 && !"named".startsWith(node.head.text);
}

function sentencesIn(file, text, key) {
  const kind = file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  let count = 0;
  const strict = MOVED.has(key);
  const visit = (node) => {
    // What a person named in their own words (roll-parts.ts namedUsed), with
    // words written in the code: a sentence's phrase put where a name goes.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && NAMED_BY_A_PERSON.has(node.expression.text) && node.arguments[0] && literalWords(node.arguments[0])) {
      namedByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // The same for a builder handed a line or a row: a name written in the
    // code where the row's goes.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && NAMED_BY_A_ROW.has(node.expression.text) && node.arguments[0] && (literalWords(node.arguments[0]) || (nameHanded(node.arguments[0]) && literalWords(nameHanded(node.arguments[0])))) && !(node.expression.text === "itemUsed" && ITEM_NAMED_IN_CODE.has(key))) {
      namedByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // A check said as a GM's own words, outside the site whose words are.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "checkSaid" && node.arguments[0] && !(ts.isStringLiteral(node.arguments[0]) && node.arguments[0].text !== "named") && !NAMED_CHECKS.has(key) && !isUnion(node.arguments[0])) {
      namedChecks.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // A die said by hand: what it names built by no builder, its dice or its
    // kind of harm written in the code, or its parts made of an object
    // written there in place of what dieSaid builds.
    // The builders themselves (lib/roll-parts.ts healingParts, tempHpParts,
    // dicedParts) are not read here: they hand dieSaid what their own callers
    // gave them, which is held where each is called.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "dieSaid" && node.arguments[1] && ts.isObjectLiteralExpression(node.arguments[1]) && key !== "lib/roll-parts.ts") {
      for (const property of node.arguments[1].properties) {
        const value = ts.isPropertyAssignment(property) ? property.initializer : null;
        const field = named(property);
        // recordedUsed shows a character's or a trap's attack as written, so
        // what it is handed is a value read from a record, never words
        // written in the code.
        const built = value && ts.isCallExpression(value) && ts.isIdentifier(value.expression) && DIE_NAMES.has(value.expression.text) && !(value.expression.text === "recordedUsed" && value.arguments.some(literalWords));
        if ((field === "from" && !built) || ((field === "dice" || field === "type") && value && literalWords(value))) {
          diceByHand.push(`${key}:${source.getLineAndCharacterOfPosition(property.getStart()).line + 1}`);
        }
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "dieParts" && node.arguments[0] && ts.isObjectLiteralExpression(node.arguments[0]) && key !== "lib/roll-parts.ts") {
      diceByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // What a source threw, said by hand: its sentence's id not written at
    // the call, dice or a kind of harm written in the code that are no dice
    // and none of the thirteen, what it names built by no builder or from
    // words written there, or anything spread into it.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "thrownSaid") {
      const where = `${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      const [say, dice, more] = node.arguments;
      if (!say || !(ts.isStringLiteral(say) || isUnion(say))) {
        thrownByHand.push(where);
      }
      if (!dice || !writtenPieces(dice).every((piece) => DICE_SHAPE.test(piece))) {
        thrownByHand.push(where);
      }
      if (more && !ts.isObjectLiteralExpression(more)) {
        thrownByHand.push(where);
      }
      for (const property of more && ts.isObjectLiteralExpression(more) ? more.properties : []) {
        const value = ts.isPropertyAssignment(property) ? property.initializer : null;
        const field = named(property);
        const built = value && ts.isCallExpression(value) && ts.isIdentifier(value.expression) && THROWN_NAMES.has(value.expression.text) && value.arguments[0] && !wordsWritten(value.arguments[0]);
        if (!field || (field === "from" && !built) || (field === "type" && value && !writtenPieces(value).every((piece) => HARM.has(piece)) ) || (field === "type" && value && ts.isTemplateExpression(value)) || (field === "at" && value && wordsWritten(value))) {
          thrownByHand.push(where);
        }
      }
    }
    // A spell with no caster at the table, named in the code, or its dice
    // or its kind of harm written there as words.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && Object.hasOwn(CAST_DOORS, node.expression.text) && key !== "lib/dm/roll-card.ts") {
      const where = `${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
      const at = CAST_DOORS[node.expression.text];
      const spell = node.arguments[at.spell];
      const thrown = node.arguments[at.dice];
      // A caster's own later damage names the feature or the spell it is in
      // the code, which is its family's to move: only the door of a cast with
      // no caster at all is held to a name handed in.
      if (node.expression.text === "castDamage" && spell && wordsWritten(spell)) {
        thrownByHand.push(where);
      }
      for (const property of thrown && ts.isObjectLiteralExpression(thrown) ? thrown.properties : []) {
        const value = ts.isPropertyAssignment(property) ? property.initializer : null;
        const field = named(property);
        if (!field || (field === "dice" && value && !writtenPieces(value).every((piece) => DICE_SHAPE.test(piece))) || (field === "type" && value && (!writtenPieces(value).every((piece) => HARM.has(piece)) || ts.isTemplateExpression(value)))) {
          thrownByHand.push(where);
        }
      }
    }
    // What was thrown put into a roll's parts after they were made.
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && ts.isPropertyAccessExpression(node.left) && node.left.name.text === "thrown" && ts.isObjectLiteralExpression(node.right) && says(node.right, "say") && key !== "lib/roll-parts.ts") {
      thrownByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // Whom a source's roll lands on, with words written in the code.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && Object.hasOwn(SOURCE_DOORS, node.expression.text) && node.arguments[SOURCE_DOORS[node.expression.text]] && wordsWithin(node.arguments[SOURCE_DOORS[node.expression.text]])) {
      thrownByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // An object as a target under a name written in the code.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "objectTarget" && node.arguments[0] && wordsWritten(node.arguments[0])) {
      thrownByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // A source's parts made anywhere but at its door, or written by hand.
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && THROWN_PARTS.has(node.expression.text) && !THROWN_HOMES.has(key)) {
      thrownByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // `thrown` is a field of other things too (a weapon thrown): here it is
    // one of a roll's parts, beside the mark that parts make the words, or
    // holding a sentence's id.
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && named(node) === "thrown" && key !== "lib/roll-parts.ts" && (says(node.parent, "worded") || (ts.isPropertyAssignment(node) && ts.isObjectLiteralExpression(node.initializer) && says(node.initializer, "say")))) {
      thrownByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // The same check's words built by hand, with no builder to read.
    if (ts.isPropertyAssignment(node) && named(node) === "say" && ts.isStringLiteralLike(node.initializer) && node.initializer.text === "named" && !NAMED_CHECKS.has(key)) {
      namedChecks.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    // A typed note with the engine's words in it, in any file.
    if (ts.isPropertyAssignment(node) && named(node) === "typed" && literalWords(node.initializer) && inNotes(node)) {
      typedByHand.push(`${key}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
    if (strict) {
      // Any sentence written into any object, and any use of a builder.
      if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && named(node) === "detail") {
        count += 1;
      }
      if (ts.isIdentifier(node) && BUILDERS.has(node.text)) {
        count += 1;
      }
      // A waiting card's own line, written by hand: a `reason` in any object,
      // but for a tool's argument of that name in its schema (`z....`) and
      // one that is another call's own (`handedElsewhere`).
      if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && named(node) === "reason" && !(ts.isPropertyAssignment(node) && schemaField(node.initializer)) && !handedElsewhere(node)) {
        count += 1;
      }
      // Words handed by position, as in any file.
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text in BY_PLACE && node.arguments.length > BY_PLACE[node.expression.text]) {
        count += 1;
      }
      if (ts.isCallExpression(node) && handsSentence(node, key)) {
        count += 1;
      }
      ts.forEachChild(node, visit);
      return;
    }
    if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression) ? node.expression.text : null;
      if (callee && BY_FIELD.has(callee) && node.arguments.some((argument) => ts.isObjectLiteralExpression(argument) && saysWithin(argument, "detail"))) {
        const question = parkedFor(node);
        if (question === "watch" || question === "opportunity") {
          questionCards[key] = { ...questionCards[key], [question]: (questionCards[key]?.[question] ?? 0) + 1 };
        } else {
          count += 1;
        }
      }
      if (callee && callee in BY_PLACE && node.arguments.length > BY_PLACE[callee]) {
        count += 1;
      }
      if (handsSentence(node, key)) {
        count += 1;
      }
      if (callee && BUILDERS.has(callee) && key !== BUILDERS_HOME) {
        if (Object.hasOwn(OLD_ROW_READERS, key)) {
          oldRowReaders[key] = (oldRowReaders[key] ?? 0) + 1;
        } else {
          count += 1;
        }
      }
    }
    // A forced save's own record, whoever takes it.
    if (ts.isPropertyAssignment(node) && named(node) === "record" && ts.isObjectLiteralExpression(node.initializer) && says(node.initializer, "detail")) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

// The calls of saidOfCard, by file: a card parked and a card landed inside a
// held call, and a card landed outside one.
const SAID_OF_CARD = { "lib/dm/held-call.ts": 2, "lib/dm/pending-roll-land.ts": 1 };
function saidOfCardIn(file, text) {
  if (!text.includes("saidOfCard")) {
    return 0;
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  let count = 0;
  const visit = (node) => {
    // Any use but its declaration and its import: a call, or the name
    // handed on under another. An import under another name is a use, and
    // so is a call handed anything but a name (an object written in place
    // could say anything), which counts twice and so matches no listing.
    const use = ts.isIdentifier(node) && node.text === "saidOfCard" && !ts.isFunctionDeclaration(node.parent);
    if (use && (ts.isImportSpecifier(node.parent) ? node.parent.propertyName === node : true)) {
      count += 1;
    }
    if (use && ts.isCallExpression(node.parent) && node.parent.expression === node && !(node.parent.arguments.length === 1 && ts.isIdentifier(node.parent.arguments[0]))) {
      count += 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return count;
}

// Fields that make a roll's words carry a mark only the builders put on
// (WordedParts, src/lib/roll-parts.ts `built`), so the type checker refuses
// an object written where a door takes them, and a builder's fields spread
// into a new object with others over them. Two things give the mark besides
// a builder, and each is listed by file:
//   told  a use of makesWords, which tells fields read back from a stored
//         row or a waiting card by their version. It is for a reader; a site
//         that ran its own object through it would hand a door anything.
//   cast  a type assertion that names WordedParts. The one is `built`.
// What neither the mark nor this list stops, and the reading of the sites
// above is there for: a field set on a builder's return afterwards (or
// through Object.assign), a sentence handed a builder where a name or a
// base goes, an assertion through `any` or `unknown` that does not name
// the type, makesWords reached by a string key, and `built` exported, which
// a diff of roll-parts.ts shows.
const MARKED = {
  // Reads parts received on a parked roll; never constructs a new engine roll.
  "app/campaigns/[campaignId]/PendingRollCard.tsx": { told: 1 },
  "lib/db/dm-turns.ts": { told: 1 },
  "lib/dm/roll-record.ts": { told: 1 },
  "lib/roll-labels.ts": { told: 3 },
  "lib/roll-parts.ts": { cast: 1 },
  "lib/roll-words.ts": { told: 5 },
};
function markedIn(file, text) {
  if (!text.includes("makesWords") && !text.includes("WordedParts")) {
    return null;
  }
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const counts = {};
  const visit = (node) => {
    // Any use of makesWords but its declaration and its import under its own
    // name: a call, the name handed on, an import under another name.
    if (ts.isIdentifier(node) && node.text === "makesWords" && !ts.isFunctionDeclaration(node.parent) && (ts.isImportSpecifier(node.parent) ? node.parent.propertyName === node : true)) {
      counts.told = (counts.told ?? 0) + 1;
    }
    if ((ts.isAsExpression(node) || ts.isTypeAssertionExpression(node)) && /\bWordedParts\b/.test(node.type.getText(source))) {
      counts.cast = (counts.cast ?? 0) + 1;
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return Object.keys(counts).length ? counts : null;
}
// The mark itself, asked of the type checker: a door takes what a builder
// returns, and refuses the same fields without the mark and a builder's
// return spread into a new object. Fails if the mark is taken off the type,
// or is made a property a spread carries along.
function markHolds() {
  const file = path.join(root, "lib", "roll-mark-proof.ts").split(path.sep).join("/");
  const lines = [
    `import { featureParts, type RollParts, type WordedParts } from "./roll-parts";`,
    `declare function door(parts: WordedParts): void;`,
    `declare const byHand: RollParts & Pick<WordedParts, "worded">;`,
    `door(featureParts("Rage"));`,
    `door(byHand);`,
    `door({ ...featureParts("Rage") });`,
  ];
  const config = ts.parseJsonConfigFileContent(ts.readConfigFile(path.join(root, "..", "tsconfig.json"), ts.sys.readFile).config, ts.sys, path.join(root, ".."));
  const options = { ...config.options, noEmit: true, incremental: false };
  const host = ts.createCompilerHost(options);
  const fallback = host.getSourceFile;
  host.getSourceFile = (name, version) => (name === file ? ts.createSourceFile(name, lines.join("\n"), version, true) : fallback.call(host, name, version));
  const exists = host.fileExists;
  host.fileExists = (name) => name === file || exists.call(host, name);
  const program = ts.createProgram([file], options, host);
  const source = program.getSourceFile(file);
  return program.getSemanticDiagnostics(source).map((found) => `line ${source.getLineAndCharacterOfPosition(found.start ?? 0).line + 1}: TS${found.code}`);
}

const sorted = (counts) => Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1)));
const found = {};
const again = {};
const marked = {};
for (const file of walk(root)) {
  const key = path.relative(root, file).split(path.sep).join("/");
  const text = fs.readFileSync(file, "utf8");
  const count = sentencesIn(file, text, key);
  if (count) {
    found[key] = count;
  }
  const uses = saidOfCardIn(file, text);
  if (uses) {
    again[key] = uses;
  }
  const marks = markedIn(file, text);
  if (marks) {
    marked[key] = marks;
  }
}

if (process.argv.includes("--counts")) {
  console.log(JSON.stringify(Object.fromEntries(Object.entries(found).sort(([a], [b]) => (a < b ? -1 : 1))), null, 2));
  process.exit(0);
}

const problems = [];
if (JSON.stringify(sorted(questionCards)) !== JSON.stringify(sorted(QUESTION_CARDS))) {
  problems.push(`the cards that ask a question and are never a roll: the source holds ${JSON.stringify(sorted(questionCards))}, the guard lists ${JSON.stringify(sorted(QUESTION_CARDS))}. A card parked for "watch" or "opportunity" carries a title, not a roll's sentence; a roll says what it is in fields (src/lib/roll-parts.ts), and a new card that asks a question is listed here with a test that no roll comes of it.`);
}
if (JSON.stringify(sorted(oldRowReaders)) !== JSON.stringify(sorted(OLD_ROW_READERS))) {
  problems.push(`the reader of rows stored before rolls had fields: the source calls a sentence builder ${JSON.stringify(sorted(oldRowReaders))} time(s) there, the guard lists ${JSON.stringify(sorted(OLD_ROW_READERS))}. A builder writes no new roll's sentence: a new roll says what it is in fields (src/lib/roll-parts.ts).`);
}
for (const file of new Set([...Object.keys(marked), ...Object.keys(MARKED)])) {
  if (JSON.stringify(sorted(marked[file] ?? {})) !== JSON.stringify(sorted(MARKED[file] ?? {}))) {
    problems.push(`${file}: gives fields the builders' mark ${JSON.stringify(marked[file] ?? {})}, the guard lists ${JSON.stringify(MARKED[file] ?? {})}. A door takes what a builder returns (src/lib/roll-parts.ts); makesWords (told) is for fields read back from a stored row or a waiting card, and nothing but \`built\` is asserted to be WordedParts (cast). If this is a reader, list it in MARKED and say why in the diff.`);
  }
}
const proof = markHolds();
if (JSON.stringify(proof) !== JSON.stringify(["line 5: TS2345", "line 6: TS2345"])) {
  problems.push(`the builders' mark: the type checker should take a builder's fields at a door and refuse the same fields written by hand and a builder's fields spread into a new object (lines 5 and 6: TS2345), and it says ${JSON.stringify(proof)}. WordedParts (src/lib/roll-parts.ts) has lost its mark, or the proof no longer fits its builders.`);
}
for (const file of new Set([...Object.keys(again), ...Object.keys(SAID_OF_CARD)])) {
  if ((again[file] ?? 0) !== (SAID_OF_CARD[file] ?? 0)) {
    problems.push(`${file}: uses saidOfCard ${again[file] ?? 0} time(s), the guard lists ${SAID_OF_CARD[file] ?? 0}. It hands a door the sentence a waiting card kept, and is for a card as it is parked and as it lands; a new roll says what it is in fields (src/lib/roll-parts.ts).`);
  }
}
const moved = Object.entries(ledger.moved).flatMap(([family, files]) => files.map((file) => [file, family]));
for (const [file, family] of moved) {
  if (!fs.existsSync(path.join(root, file))) {
    problems.push(`${file}: listed as moved with "${family}" and is not a file any more; strike it.`);
  }
  if (found[file]) {
    problems.push(`${file}: writes a roll's sentence by hand ${found[file]} time(s), and its family ("${family}") has moved. Hand the door the roll's parts (src/lib/roll-parts.ts): src/lib/roll-words.ts makes the words from them, in the reader's language.`);
  }
  if (ledger.sites[file] !== undefined) {
    problems.push(`${file}: listed as moved and among the files that still write a sentence; it is one or the other.`);
  }
}
const movedFiles = new Set(moved.map(([file]) => file));
for (const [file, count] of Object.entries(found)) {
  if (movedFiles.has(file)) {
    continue;
  }
  const listed = ledger.sites[file];
  if (listed === undefined) {
    problems.push(`${file}: hands a roll's door a sentence written by hand (${count}), and is not on the ledger. A new roll says what it is in fields (src/lib/roll-parts.ts): every family has moved, and the ledger stays at zero.`);
  } else if (count > listed) {
    problems.push(`${file}: writes a roll's sentence by hand ${count} time(s), the ledger says ${listed}. The new one hands the door parts, or the diff raises the ledger and says why.`);
  } else if (count < listed) {
    problems.push(`${file}: writes a roll's sentence by hand ${count} time(s), the ledger says ${listed}. Lower it, and the total.`);
  }
}
for (const file of Object.keys(ledger.sites)) {
  if (!found[file]) {
    problems.push(`${file}: on the ledger and writes no sentence by hand any more; strike it, and list it with its family under "moved" if its family moved.`);
  }
}
const total = Object.entries(found).reduce((sum, [file, count]) => sum + (movedFiles.has(file) ? 0 : count), 0);
if (ledger.total !== total) {
  problems.push(`total: the source holds ${total}, the ledger says ${ledger.total}.`);
}
for (const where of typedByHand) {
  problems.push(`${where}: a typed note with words written in the code. A typed note holds what a person or the model typed; the engine's own words are a note of its own, by its id (src/lib/roll-words.ts ROLL_NOTES), so the dictionaries can find them.`);
}
for (const where of namedByHand) {
  problems.push(`${where}: namedUsed, trapUsed, gearUsed, diseaseUsed or itemUsed with words written in the code. It holds what a GM or the model named in words of their own, or the name a row gives; the engine's own name for something is one of its own by its id (src/lib/roll-words.ts ROLL_EFFECTS), and a phrase of a save's sentence is the sentence's (SAVE_WORDS), so the dictionaries can find them.`);
}
for (const where of diceByHand) {
  problems.push(`${where}: a die said by hand. What it names (\`from\`) is what gearUsed, itemUsed, diseaseUsed, effectUsed, featureUsed, actionUsed, recordedUsed or spellUsed builds from a row, a name or one of the engine's ids, its dice and its kind of harm are values handed in, and its parts are what dieSaid builds (src/lib/roll-parts.ts): a sentence of the engine's own is one of DIE_WORDS by its id (src/lib/roll-words.ts), so the dictionaries can find it.`);
}
for (const where of new Set(thrownByHand)) {
  problems.push(`${where}: a roll nobody made said by hand. What a source threw is what thrownSaid builds (src/lib/roll-parts.ts): its sentence one of THROWN_WORDS by its id written at the call (src/lib/roll-words.ts), so the dictionaries can find it; dice written in the code written as dice are, and a kind of harm written there one of the thirteen, joined to nothing; what it names (\`from\`) what trapUsed or spellUsed builds from a value handed in; nothing spread into it. A spell with no caster at the table (castDamage, castersDamage, castersWordedDamage) is named by a value handed in, with its dice and its kind of harm held the same way. Whom it lands on is built from rows (sheetTarget, foeTarget, objectTarget), with no words written in the code, and its parts are made by its door alone (src/lib/dm/roll-card.ts).`);
}
for (const where of namedChecks) {
  problems.push(`${where}: a check said as a GM's own words (checkSaid("named", ...)), or by an id this guard cannot read, in a file whose words are the engine's. A check's sentence is one of the engine's own by its id (src/lib/roll-words.ts CHECK_WORDS), so the dictionaries can find it; only a site whose words a GM typed is listed in NAMED_CHECKS.`);
}
assert.deepEqual(problems, [], problems.join("\n"));
console.log(`test-roll-sentence-sites: ${movedFiles.size} files in ${Object.keys(ledger.moved).length} moved families, none writes a sentence; ${Object.keys(ledger.sites).length} files still do, ${total} times`);
