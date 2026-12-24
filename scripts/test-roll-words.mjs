// A roll's words, made from its parts (src/lib/roll-words.ts, issue #1064).
//
// A roll's `detail` was a sentence its site wrote by hand, in English. The
// sites of a family that has moved write none: they say what the roll is in
// fields, and one module makes the words, in the reader's language. The
// first family is a character's own attacks and their damage. This holds:
//
//   - the English is the sentence each site wrote before, word for word.
//     Each case writes the old sentence out as the site built it, beside
//     the parts the site hands the door now;
//   - a French table reads the card in French: the weapon or spell by its
//     row's name, the engine's note and the joining words by the
//     dictionaries. A name nobody has translated reads in English;
//   - nothing a person or the model typed is ever put into another
//     language: a name with no key is shown as written, whatever the
//     dictionaries hold for that word. A name the engine itself wrote is a
//     row the engine names (an unarmed strike, a weapon swung as an
//     improvised one, the spell an attack is), and reads in French as it
//     did under the reader this replaces;
//   - a creature the table has not seen is "someone unseen" in the words,
//     as it always was, and neither its name nor its id is sent;
//   - a roll whose parts make its words is shown by its fields alone,
//     whatever its stored sentence says, and one whose site still writes
//     its sentence, or stored before its parts, is shown by that sentence;
//   - a waiting card of a family that has not moved shows its sentence
//     exactly as written;
//   - a roll handed neither a sentence nor parts that make its words is
//     refused.
//
// The second family is a creature's own attacks and their damage (issue
// #1121). This holds as well:
//
//   - a creature's action is stored by the name its stat block gives it,
//     and a French table reads it through the creature attack names, then
//     the weapons and the spells, never through the interface's dictionary:
//     a bundled creature's, a homebrew one's and a beast form's alike;
//   - every attack of the bundled bestiary reads as it did under the reader
//     this replaces, or better.
//
// The sites themselves are held, on their own paths and both doors, by
// scripts/test-enforce-roll-words.mjs and the dice-site sweep.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { translate } = await import("../src/lib/i18n/translate.ts");
// The catalog and the name tables as a server process installs them.
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");
await import("../src/lib/i18n/de-catalog.ts");
const { DAMAGE_TYPE_IDS, hideNames, namesToHide } = await import("../src/lib/hidden-names-logic.ts");
const { pendingReason, pendingWords, rollAgainst, rollCardLabel, rollChronicleLead, rollToastLead } = await import("../src/lib/roll-labels.ts");
const { abilityUsed, actionParts, actionUsed, areaParts, askedParts, attackParts, castParts, checkParts, checkSaid, conditionUsed, damageNote, deathSaveParts, dieParts, dieSaid, diseaseUsed, effectUsed, featureUsed, foeCheckParts, foeTarget, forcedSaveParts, gearUsed, itemUsed, nameTarget, initiativeParts, keptTarget, namedCheck, namedUsed, noted, npcTarget, riderNote, rollAbility, rollDecidesSurprise, rollKeepsConcentration, rollResists, rollSkill, saidCheckParts, saveParts, saveSaid, sheetTarget, skillUsed, objectTarget, sourceAttackParts, spellUsed, strikeParts, swingParts, swingUsed, thrownParts, thrownSaid, trapUsed, unnamedTarget, unseenTarget, zoneUsed } = await import("../src/lib/roll-parts.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { ACTION_NAMES_FR, WEAPON_NAMES_FR } = await import("../src/lib/content/names-fr.ts");
const { DAMAGE_TYPES } = await import("../src/lib/dm/damage-logic.ts");
const { CONDITIONS } = await import("../src/lib/bestiary/kit.ts");
const CREATURES = JSON.parse(readFileSync(new URL("../src/lib/srd/srd-creatures.json", import.meta.url), "utf8"));
const { SRD_WEAPONS } = await import("../src/lib/srd/weapons.ts");
const { DISEASES, POISONS } = await import("../src/lib/srd/afflictions.ts");
const { SAVE_AGAINST } = await import("../src/lib/dm/roll-about.ts");
const { textKey } = await import("../src/lib/language/text-logic.ts");
const { ACTION_WORDS_VERSION, ASKED_WORDS_VERSION, CAST_WORDS_VERSION, CHECK_WORDS, CHECK_WORDS_VERSION, cardLine, cardReason, DICE_WORDS_VERSION, DIE_WORDS, FEATURE_DICE_VERSION, FEATURE_WORDS_VERSION, GM_DICE_VERSION, HEALING_DICE_VERSION, OWN_DICE_VERSION, isFeatureDie, isGmDie, isHealingDie, isOwnDie, isTurnedDie, TURNED_DICE_VERSION, isAskedSave, isFeatureCheck, isFeatureSave, isLaterCheck, isLaterSave, isWorldCheck, isWorldSave, makesWords, PHYSICAL, ROLL_CONDITIONS, ROLL_EFFECTS, ROLL_NOTES, rollSentence, rollWords, SAVE_WORDS, SAVE_WORDS_VERSION, saysWorldWords, seatSentences, THROWN_WORDS, THROWN_WORDS_VERSION, wordParts, WORDS_VERSION, WORLD_WORDS_VERSION } = await import("../src/lib/roll-words.ts");

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const translator = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const en = translator("en");
const fr = translator("fr");
const es = translator("es");

const GOBLIN = { id: "a-goblin", displayName: "Goblin" };
const ARIA = { kind: "sheet", id: "aria", name: "Aria" };
const longsword = { name: "Longsword", base: "Longsword" };
const spellRow = (name) => ({ kind: "spell", name });
const weaponRow = (name) => ({ kind: "weapon", name });
const fireBolt = { name: "Fire Bolt", spell: true, row: spellRow("Fire Bolt") };
const acidArrow = { name: "Acid Arrow", spell: true, row: spellRow("Acid Arrow") };
// The engine's own name for a strike with no weapon (attack-logic.ts).
const unarmed = { name: "Unarmed strike", row: weaponRow("Unarmed strike") };
const atDoor = (parts, physical = false) => (physical ? { ...parts, physical: true } : parts);

// ---- the English is the sentence each site wrote ----

// Each row: the site, the sentence it built by hand before, and the parts
// it hands the door now.
const SITES = [
  ["pc_attack, a weapon's attack roll and its damage (pc-attack-resolve.ts strikeToHit)", rollAgainst("Longsword", "Goblin"), attackParts(longsword, foeTarget(GOBLIN))],
  ["pc_attack, a weapon carried under another name than its row's", rollAgainst("Longsword +1", "Goblin"), attackParts({ name: "Longsword +1", base: "Longsword" }, foeTarget(GOBLIN))],
  ["pc_attack, a spell attack", rollAgainst("Fire Bolt", "Goblin"), attackParts(fireBolt, foeTarget(GOBLIN))],
  ["pc_attack, a spell only the model named", rollAgainst("Ember Lash", "Goblin"), attackParts({ name: "Ember Lash", spell: true }, foeTarget(GOBLIN))],
  ["pc_attack, an unarmed strike", rollAgainst("Unarmed strike", "Goblin"), attackParts(unarmed, foeTarget(GOBLIN))],
  ["pc_attack, a carried weapon swung as an improvised one", rollAgainst("Longbow", "Goblin"), attackParts({ name: "Longbow", row: weaponRow("Longbow") }, foeTarget(GOBLIN))],
  ["pc_attack, an object picked up by a name of the model's", rollAgainst("Log", "Goblin"), attackParts({ name: "Log" }, foeTarget(GOBLIN))],
  ["pc_attack, the half a spell deals on a miss (pc-attack-resolve.ts, pc-attack-parked.ts)", rollAgainst(`${"Acid Arrow"} (half on a miss)`, "Goblin"), noted(attackParts(acidArrow, foeTarget(GOBLIN)), "half_on_miss")],
  ["an opportunity attack and its damage (opportunity-strike.ts)", rollAgainst(`${"Longsword"} (opportunity attack)`, "Goblin"), attackParts(longsword, foeTarget(GOBLIN), "opportunity")],
  ["a weapon swung at a named object (object-damage.ts)", rollAgainst("Longsword", "a door"), attackParts(longsword, { kind: "object", name: "a door" })],
  ["a weapon swung at an object nobody named", rollAgainst("Longsword", undefined ?? "an object"), attackParts(longsword, { kind: "object" })],
];

test("each site of the first family stores the sentence it wrote by hand before, word for word", () => {
  for (const [site, before, parts] of SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    // Dice rolled at the table: the door wrote its mark after the words.
    assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    // And the three surfaces read the same English as they did.
    const roll = { kind: "attack", detail: rollSentence({ parts }), attacker: ARIA, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · Attack roll (${before})`, site);
    assert.equal(rollToastLead(en, roll, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, "Aria"), `Aria · ${before}`, site);
  }
});

test("a character fighting the party is struck as a character, a creature as a creature", () => {
  assert.deepEqual(foeTarget({ id: "e1", displayName: "Goblin 2", slug: "goblin" }), { kind: "enemy", id: "e1", name: "Goblin 2" });
  assert.deepEqual(foeTarget({ id: "s1", displayName: "Borin", slug: "sheet" }), { kind: "sheet", id: "s1", name: "Borin" });
});

// ---- a French table reads the card in French ----

const card = (parts, kind = "attack", t = fr) => rollCardLabel(t, { kind, detail: rollSentence({ parts }), attacker: ARIA, parts }, "Aria");

test("a French table's card says the weapon, the note and the joining words in French", () => {
  assert.equal(card(attackParts(longsword, foeTarget(GOBLIN))), "Aria · Jet d’attaque (Épée longue c/ Goblin)");
  assert.equal(card(attackParts(longsword, foeTarget(GOBLIN)), "damage"), `Aria · ${translate("fr", "Damage")} (Épée longue c/ Goblin)`);
  assert.equal(card(attackParts(fireBolt, foeTarget(GOBLIN))), "Aria · Jet d’attaque (Trait de feu c/ Goblin)");
  // The note is the engine's own, so the dictionary finds it. Read as a
  // sentence, "Longsword (opportunity attack)" was no weapon the reader
  // knew, and the whole card stayed English.
  assert.equal(card(attackParts(longsword, foeTarget(GOBLIN), "opportunity")), "Aria · Jet d’attaque (Épée longue (attaque d’opportunité) c/ Goblin)");
  // A missed attack is "un raté" in the dictionary, as elsewhere in the app.
  assert.equal(card(noted(attackParts(acidArrow, foeTarget(GOBLIN)), "half_on_miss")), "Aria · Jet d’attaque (Flèche acide (moitié sur un raté) c/ Goblin)");
  assert.equal(card(attackParts(longsword, { kind: "object" })), "Aria · Jet d’attaque (Épée longue c/ un objet)");
  assert.equal(card(atDoor(attackParts(longsword, foeTarget(GOBLIN)), true)), "Aria · Jet d’attaque (Épée longue c/ Goblin (dés physiques))");
  // The toast and the chronicle's line, from the same parts.
  const roll = { kind: "attack", detail: "", requestedBy: "dm", attacker: ARIA, parts: attackParts(longsword, foeTarget(GOBLIN), "opportunity") };
  assert.equal(rollToastLead(fr, roll, "Aria"), "Aria · Épée longue (attaque d’opportunité) c/ Goblin");
  assert.equal(rollChronicleLead(fr, roll, "Aria"), "Aria · Épée longue (attaque d’opportunité) c/ Goblin");
});

test("what was used is put into French by its key alone, where it is carried under its row's own name", () => {
  const words = (attack) => rollWords(fr, attackParts(attack, foeTarget(GOBLIN)));
  // The crossbows' rows are keyed the other way round (content/names.ts).
  assert.equal(words({ name: "Light Crossbow", base: "Light Crossbow" }), "Arbalète légère c/ Goblin");
  // A name typed in another case is still its row's name.
  assert.equal(words({ name: "fire bolt", spell: true, row: spellRow("Fire Bolt") }), "Trait de feu c/ Goblin");
  // An attack a spell grants strikes under the spell's own name, and is its row.
  assert.equal(words({ name: "Spiritual Weapon", row: spellRow("Spiritual Weapon") }), "Arme spirituelle c/ Goblin");
  assert.equal(attackParts({ name: "Spiritual Weapon", row: spellRow("Spiritual Weapon") }, foeTarget(GOBLIN)).used.kind, "spell");
  // Carried under another name than its row's: the name it is carried
  // under, as written. A Flame Tongue is not shown as a longsword.
  assert.equal(words({ name: "Flame Tongue", base: "Longsword" }), "Flame Tongue c/ Goblin");
  assert.equal(words({ name: "Longsword +1", base: "Longsword" }), "Longsword +1 c/ Goblin");
  assert.equal(words({ name: "Grandfather's Blade", base: "Longsword" }), "Grandfather's Blade c/ Goblin");
  // A pack's weapon: a key, and no French name. English, as everywhere.
  assert.equal(words({ name: "Plasma Cutter", base: "Plasma Cutter" }), "Plasma Cutter c/ Goblin");
});

test("a name a person or the model typed is never put into another language, whatever the dictionaries hold for the word", () => {
  const weapon = (name) => rollWords(fr, attackParts({ name }, foeTarget(GOBLIN)));
  const spell = (name) => rollWords(fr, attackParts({ name, spell: true }, foeTarget(GOBLIN)));
  // Each of these is a line of the app's dictionary, or a row of a names
  // table under another kind: an improvised "Log" is no "Journal".
  for (const name of ["Log", "Turn", "Close", "Back", "Save", "Custom", "Hide", "Light", "Bite", "Longbow"]) {
    assert.equal(weapon(name), `${name} c/ Goblin`, `an improvised weapon called ${name}`);
    assert.equal(spell(name), `${name} c/ Goblin`, `a spell only the model named, called ${name}`);
  }
  // The dictionary does hold some of them: the rule, not luck, keeps them.
  assert.equal(translate("fr", "Log"), "Journal");
  assert.equal(translate("fr", "Bite"), "Morsure");
  // A target is named as it was when the roll was made.
  assert.equal(rollWords(fr, attackParts(longsword, { kind: "object", name: "Log" })), "Épée longue c/ Log");
  assert.equal(rollWords(fr, attackParts(longsword, { kind: "enemy", name: "Light" })), "Épée longue c/ Light");
});

test("a name the engine itself wrote is a row it names, and reads in French as it did under the reader this replaces", () => {
  // The reader of sentences, which a roll with no parts still goes through:
  // what a French table read for these words before the sites moved.
  const before = (words) => rollCardLabel(fr, { kind: "attack", detail: words, attacker: ARIA, parts: null }, "Aria");
  const now = (attack, target = foeTarget(GOBLIN), note) => card(attackParts(attack, target, note));
  // The engine's own name for a strike with no weapon.
  assert.equal(now(unarmed), "Aria · Jet d’attaque (Attaque à mains nues c/ Goblin)");
  assert.equal(now(unarmed), before("Unarmed strike vs Goblin"));
  assert.deepEqual(attackParts(unarmed, foeTarget(GOBLIN)).used, { kind: "weapon", key: "unarmed strike", name: "Unarmed strike" });
  // A carried weapon swung as an improvised one keeps no profile of its
  // own, and is still the weapon its name says.
  assert.equal(now({ name: "Longbow", row: weaponRow("Longbow") }), "Aria · Jet d’attaque (Arc long c/ Goblin)");
  assert.equal(now({ name: "Longbow", row: weaponRow("Longbow") }), before("Longbow vs Goblin"));
  // Every SRD weapon swung as itself.
  for (const weapon of SRD_WEAPONS) {
    assert.equal(now({ name: weapon.name, base: weapon.name }), before(`${weapon.name} vs Goblin`), weapon.name);
  }
  // An attack a spell grants, wherever it is made: at a creature, at an
  // object, as an opportunity attack. Every site reads the profile through
  // swingParts, so none drops the row the profile names.
  const granted = { weapon: "Spiritual Weapon", toHit: 5, named: spellRow("Spiritual Weapon") };
  assert.equal(card(swingParts(granted, foeTarget(GOBLIN))), "Aria · Jet d’attaque (Arme spirituelle c/ Goblin)");
  assert.equal(card(swingParts(granted, { kind: "object", name: "a door" })), "Aria · Jet d’attaque (Arme spirituelle c/ a door)");
  assert.equal(card(swingParts(granted, { kind: "object", name: "a door" })), before("Spiritual Weapon vs a door"));
  assert.equal(card(swingParts(granted, foeTarget(GOBLIN), { note: "opportunity" })), "Aria · Jet d’attaque (Arme spirituelle (attaque d’opportunité) c/ Goblin)");
  // What a profile or a record says is all read: the weapon it swings as,
  // the row its name is, and whether it is a spell attack with no row.
  assert.deepEqual(swingParts({ weapon: "Longsword +1", base: "Longsword" }, foeTarget(GOBLIN)).used, { kind: "weapon", key: "longsword", name: "Longsword +1" });
  assert.deepEqual(swingParts({ weapon: "Ember Lash" }, foeTarget(GOBLIN), { spell: true }).used, { kind: "spell", name: "Ember Lash" });
  assert.deepEqual(swingParts({ weapon: "Fire Bolt", named: spellRow("Fire Bolt") }, foeTarget(GOBLIN), { spell: true }).used, { kind: "spell", key: "fire bolt", name: "Fire Bolt" });
});

// ---- a creature the table has not seen ----

test("a hidden creature is \"someone unseen\" in the words, lower case as before, and a seat is sent neither its name nor its id", () => {
  const parts = attackParts(longsword, foeTarget({ id: "enemy-7", displayName: "Lurker" }), "opportunity");
  const roll = { id: "r1", kind: "attack", detail: rollSentence({ parts }), attacker: ARIA, parts };
  // As the table is sent it (src/lib/table-delivery.ts tablePayloadFor).
  const hidden = new Set(["enemy-7"]);
  const sent = hideNames({ roll }, ["Lurker"], { ids: hidden }).roll;
  assert.deepEqual(sent.parts.targets, [{ kind: "unseen" }]);
  assert.equal(JSON.stringify(sent).includes("enemy-7"), false, "the hidden creature's id rode the roll");
  assert.equal(JSON.stringify(sent).includes("Lurker"), false, "the hidden creature's name rode the roll");
  assert.equal(sent.detail, "Longsword (opportunity attack) vs someone unseen");
  // The card reads as it did when it was shown by its sentence.
  assert.equal(rollCardLabel(en, sent, "Aria"), "Aria · Attack roll (Longsword (opportunity attack) vs someone unseen)");
  assert.equal(rollCardLabel(fr, sent, "Aria"), "Aria · Jet d’attaque (Épée longue (attaque d’opportunité) c/ quelqu’un hors de vue)");
  // The seats owed the creature are sent the roll as it was stored.
  assert.equal(hideNames({ roll }, []).roll, roll);
  // An object's name is a person's words: a hidden name in it is replaced
  // where it stands, and the object stays an object.
  const door = attackParts(longsword, { kind: "object", name: "the Lurker's door" });
  assert.deepEqual(hideNames({ roll: { parts: door } }, ["Lurker"], { ids: hidden }).roll.parts.targets, [{ kind: "object", name: "the someone unseen's door" }]);
  // A creature the table sees, beside one it does not.
  const both = { ...parts, targets: [{ kind: "enemy", id: "e1", name: "Goblin" }, { kind: "enemy", id: "enemy-7", name: "Lurker" }] };
  assert.deepEqual(hideNames({ roll: { parts: both } }, ["Lurker"], { ids: hidden }).roll.parts.targets, [{ kind: "enemy", id: "e1", name: "Goblin" }, { kind: "unseen" }]);
});

test("a hidden creature is matched by what it is: a seen creature whose name holds a hidden one's is still itself", () => {
  // "Bandit" is hidden, the "Bandit Captain" stands in plain sight.
  const hidden = new Set(["bandit-1"]);
  const captain = { kind: "enemy", id: "captain-1", name: "Bandit Captain" };
  const atCaptain = attackParts(longsword, captain);
  const sent = hideNames({ roll: { kind: "attack", detail: rollSentence({ parts: atCaptain }), attacker: ARIA, parts: atCaptain } }, ["Bandit"], { ids: hidden }).roll;
  assert.deepEqual(sent.parts.targets, [captain], "the Captain the table sees was sent as unseen");
  assert.equal(rollCardLabel(en, sent, "Aria"), "Aria · Attack roll (Longsword vs Bandit Captain)");
  // The hidden one, by its id.
  const atBandit = attackParts(longsword, { kind: "enemy", id: "bandit-1", name: "Bandit" });
  assert.deepEqual(hideNames({ roll: { parts: atBandit } }, ["Bandit"], { ids: hidden }).roll.parts.targets, [{ kind: "unseen" }]);
  // Hidden under a name a seen creature also answers to: no text is its
  // alone (namesToHide keeps the name), and it is still matched by its id.
  const twin = attackParts(longsword, { kind: "enemy", id: "bandit-1", name: "Goblin" });
  assert.deepEqual(hideNames({ roll: { parts: twin } }, [], { ids: hidden }).roll.parts.targets, [{ kind: "unseen" }]);
  assert.deepEqual(hideNames({ roll: { parts: attackParts(longsword, { kind: "enemy", id: "goblin-2", name: "Goblin" }) } }, [], { ids: hidden }).roll.parts.targets, [{ kind: "enemy", id: "goblin-2", name: "Goblin" }]);
  // A waiting card is sent its targets by name alone: the whole name, never
  // a part of it.
  assert.deepEqual(hideNames({ pendingRoll: { parts: wordParts(atCaptain) } }, ["Bandit"], { ids: hidden }).pendingRoll.parts.targets, [{ kind: "enemy", name: "Bandit Captain" }]);
  assert.deepEqual(hideNames({ pendingRoll: { parts: wordParts(atBandit) } }, ["Bandit"], { ids: hidden }).pendingRoll.parts.targets, [{ kind: "unseen" }]);
});

// ---- which rolls are shown by their fields ----

test("a roll whose parts make its words is shown by its fields alone, whatever its stored sentence says", () => {
  const parts = attackParts(longsword, foeTarget(GOBLIN));
  const roll = { kind: "attack", detail: "Mace vs Ogre", attacker: ARIA, parts };
  assert.equal(rollCardLabel(en, roll, "Aria"), "Aria · Attack roll (Longsword vs Goblin)");
  assert.equal(rollCardLabel(fr, roll, "Aria"), "Aria · Jet d’attaque (Épée longue c/ Goblin)");
  assert.equal(rollSentence(roll), "Longsword vs Goblin", "the sentence stored for such a roll is built from its parts");
});

test("a roll whose site still writes its sentence, one stored before its parts, and one worded by a later version are shown by that sentence", () => {
  // Parts that say only what a rule reads back (step 1) make no words.
  const check = { kind: "skill_check", detail: "perception", attacker: null, parts: checkParts({ skill: "perception" }) };
  assert.equal(rollCardLabel(en, check, "Aria"), "Aria · Skill check (perception)");
  assert.equal(rollSentence(check), "perception");
  const bare = { kind: "saving_throw", detail: "CON save to keep concentration (Bless)", attacker: null, parts: {} };
  assert.equal(rollCardLabel(en, bare, "Aria"), "Aria · Saving throw (CON save to keep concentration (Bless))");
  // Stored before the column: the reader puts what it can into French, as before.
  const old = { kind: "attack", detail: "Longsword vs Goblin", attacker: ARIA, parts: null };
  assert.equal(rollCardLabel(en, old, "Aria"), "Aria · Attack roll (Longsword vs Goblin)");
  assert.equal(rollCardLabel(fr, old, "Aria"), "Aria · Jet d’attaque (Épée longue c/ Goblin)");
  assert.equal(rollSentence({ detail: "Longsword vs Goblin", parts: null }), "Longsword vs Goblin");
  // A newer server's row, whose fields may mean something this build does
  // not know: its English sentence is always stored, and is what is shown.
  assert.equal(WORDS_VERSION, 1);
  const later = { kind: "attack", detail: "Longsword vs Goblin, from above", attacker: ARIA, parts: { ...attackParts(longsword, foeTarget(GOBLIN)), worded: GM_DICE_VERSION + 1 } };
  assert.equal(makesWords(later.parts), false);
  assert.equal(rollCardLabel(en, later, "Aria"), "Aria · Attack roll (Longsword vs Goblin, from above)");
  // The mark of step 2's first build, before it was a number, is no version.
  assert.equal(makesWords({ ...attackParts(longsword, foeTarget(GOBLIN)), worded: true }), false);
});

test("a roll handed neither a sentence nor parts that make its words is refused, so none is stored with no words", () => {
  assert.throws(() => rollSentence({}), /neither/);
  assert.throws(() => rollSentence({ parts: checkParts({ skill: "perception" }) }), /neither/);
  assert.throws(() => rollSentence({ parts: null }), /neither/);
  // A sentence that is empty is still a sentence its site chose.
  assert.equal(rollSentence({ detail: "" }), "");
});

// ---- a roll card waiting on its player's dice ----

test("a waiting card of this family is worded as its roll will be, and is sent the fields that make its words and no more", () => {
  const parts = attackParts(longsword, foeTarget(GOBLIN), "opportunity");
  const waiting = (reason) => ({ detail: rollSentence({ parts }), reason, parts });
  assert.equal(pendingWords(fr, waiting("")), "Épée longue (attaque d’opportunité) c/ Goblin");
  assert.equal(pendingWords(en, waiting("")), "Longsword (opportunity attack) vs Goblin");
  // What the card is sent of its parts: the fields that make its words,
  // nothing a rule reads back from the roll once it lands, and no id.
  const sent = wordParts({ ...parts, purpose: "concentration", resists: "poison" });
  assert.deepEqual(sent, { ...parts, targets: [{ kind: "enemy", name: "Goblin" }] });
  assert.equal(wordParts(checkParts({ skill: "perception" })), undefined);
  assert.equal(wordParts(null), undefined);
  // The card and the landed roll are worded from the same fields: every
  // site's parts read the same once cut down to what a card is sent.
  for (const [site, , made] of SITES) {
    for (const t of [en, fr]) {
      assert.equal(rollWords(t, wordParts(atDoor(made, true))), rollWords(t, atDoor(made, true)), site);
    }
  }
});

test("a waiting card that was given no reason of its own does not say its words twice, nor once in English under a French title", () => {
  const parts = attackParts(longsword, foeTarget(GOBLIN), "opportunity");
  const words = rollSentence({ parts });
  // The card carries its words again as its reason (character-roll.ts).
  const copied = { detail: words, reason: words, parts };
  // Under a title that says the words: nothing.
  assert.equal(pendingReason(en, copied, true), "");
  assert.equal(pendingReason(fr, copied, true), "");
  // On a card with no such title (the after-the-roll card): the words, once,
  // in the reader's language; in English the same line as before.
  assert.equal(pendingReason(en, copied, false), words);
  assert.equal(pendingReason(fr, copied, false), "Épée longue (attaque d’opportunité) c/ Goblin");
  // A reason of the site's own is shown as it was written.
  const own = { detail: words, reason: "Before you enter your dice: reroll any die of 2 or less once (Great Weapon Fighting).", parts };
  assert.equal(pendingReason(fr, own, true), own.reason);
  assert.equal(pendingReason(fr, own, false), own.reason);
});

// The line a waiting card of this family says under its title, as each site
// wrote it by hand before (pc-attack-parked.ts, opportunity-strike.ts), and
// the steps as attack-damage-dice.ts wrote them.
const STEPS = [{ step: "reroll_low", below: 2 }, { step: "brutal" }, { step: "savage" }, { step: "piercer" }, { step: "empower", dice: 3 }];
const STEPS_BEFORE = [
  "reroll any die of 2 or less once (Great Weapon Fighting)",
  "roll the damage a second time and keep the better total (Brutal Attack)",
  "roll the weapon's dice a second time and keep the better total (Savage Attacker)",
  "reroll the lowest damage die once and keep the new roll (Piercer)",
  "reroll up to 3 of the damage dice and keep the new rolls (Empowered Spell)",
];
const stepsBefore = (steps) => `Before you enter your dice: ${steps.join(", then ")}.`;

test("a waiting card's own line is made from its fields: in English the line its site wrote by hand before, word for word, and in French the same line", () => {
  const goblin = foeTarget(GOBLIN);
  const weapon = "Longsword";
  const acid = rollWords(fr, { used: attackParts(acidArrow, goblin).used, worded: WORDS_VERSION });
  assert.notEqual(acid, "Acid Arrow", "the dictionary has no French name for the spell this case reads");
  const LINES = [
    ["attack", attackParts(longsword, goblin), [], `${weapon} attack against ${GOBLIN.displayName}`, "Épée longue : attaque contre Goblin"],
    ["damage", attackParts(longsword, goblin), [], `${weapon} damage against ${GOBLIN.displayName}`, "Épée longue : dégâts contre Goblin"],
    ["damage", attackParts(acidArrow, goblin, "half_on_miss"), [], `Acid Arrow half damage against ${GOBLIN.displayName}`, `${acid} : demi-dégâts contre Goblin`],
    [
      "damage",
      attackParts(longsword, goblin),
      STEPS.slice(2, 4),
      `${weapon} damage against ${GOBLIN.displayName}. ${stepsBefore(STEPS_BEFORE.slice(2, 4))}`,
      "Épée longue : dégâts contre Goblin. Avant de saisir tes dés : lance les dés de l’arme une seconde fois et garde le meilleur total (Savage Attacker), puis relance une fois le dé de dégâts le plus bas et garde le nouveau résultat (Piercer).",
    ],
    [
      "damage",
      attackParts(longsword, goblin, "opportunity"),
      STEPS.slice(0, 1),
      `${weapon} damage against ${GOBLIN.displayName} (opportunity attack). ${stepsBefore(STEPS_BEFORE.slice(0, 1))}`,
      "Épée longue : dégâts contre Goblin (attaque d’opportunité). Avant de saisir tes dés : relance une fois tout dé de 2 ou moins (Great Weapon Fighting).",
    ],
  ];
  for (const [kind, parts, steps, before, french] of LINES) {
    assert.equal(cardLine(en, kind, parts, { steps }), before);
    // The reason kept with the card, which GAME STATE, a connected agent and
    // a client not yet updated read: the same English.
    assert.equal(cardReason({ kind, parts, line: { steps } }), before);
    assert.equal(cardLine(fr, kind, parts, { steps }), french);
    // The card, as a seat is sent it: its reason in English, its line in
    // fields, and the reader's language under either title.
    const sent = { kind, detail: rollSentence({ parts }), reason: before, parts: wordParts(parts), carry: { line: { steps } } };
    for (const titled of [true, false]) {
      assert.equal(pendingReason(en, sent, titled), before);
      assert.equal(pendingReason(fr, sent, titled), french);
    }
  }
  // Every step, in the order they are said.
  assert.equal(cardLine(en, "damage", attackParts(longsword, goblin), { steps: STEPS }), `${weapon} damage against ${GOBLIN.displayName}. ${stepsBefore(STEPS_BEFORE)}`);
  for (const step of STEPS) {
    assert.notEqual(cardLine(fr, "damage", attackParts(longsword, goblin), { steps: [step] }), cardLine(en, "damage", attackParts(longsword, goblin), { steps: [step] }), `the step "${step.step}" has no French line`);
  }
  // A typed name in the line is shown as written, and a step this build
  // does not know reads as its id.
  assert.equal(cardLine(fr, "damage", attackParts({ name: "Log" }, { kind: "object", name: "the gate" }), { steps: [] }), "Log : dégâts contre the gate");
  assert.equal(cardLine(en, "damage", attackParts(longsword, goblin), { steps: [{ step: "later" }] }), `${weapon} damage against Goblin. Before you enter your dice: later.`);
});

test("a card with no line of its own keeps the reason its site wrote, or its words again; a line beside parts that make no words is not one", () => {
  const parts = attackParts(longsword, foeTarget(GOBLIN));
  assert.equal(cardReason({ kind: "attack", parts }), "Longsword vs Goblin");
  assert.equal(cardReason({ kind: "attack", parts, reason: "Why it is rolled" }), "Why it is rolled");
  assert.equal(cardReason({ kind: "skill_check", detail: "Perception", reason: "To spot the tripwire" }), "To spot the tripwire");
  assert.equal(cardReason({ kind: "skill_check", detail: "Perception" }), "Perception");
  assert.equal(cardReason({ kind: "skill_check", detail: "Perception", parts: checkParts({ skill: "perception" }), line: { steps: [] } }), "Perception");
  assert.throws(() => cardReason({ kind: "custom" }), /neither/);
  // A kind with no sentence of its own says the roll's words.
  assert.equal(cardLine(en, "saving_throw", parts, { steps: [] }), "Longsword vs Goblin");
});

test("a roll whose parts make its words takes its sentences from them as a seat is sent it: a seen creature whose name holds a hidden one's keeps its name in the sentence too", () => {
  const bandit = { id: "bandit", displayName: "Bandit" };
  const captain = { id: "captain", displayName: "Bandit Captain" };
  const names = ["Bandit"];
  const ids = new Set(["bandit"]);
  const landed = (foe, physical = false) => {
    const parts = atDoor(attackParts(longsword, foeTarget(foe)), physical);
    return { kind: "attack", detail: rollSentence({ parts }), parts };
  };
  // The text replacement alone, as before: it cannot tell the two apart.
  assert.equal(hideNames(landed(captain), names, { ids }).detail, "Longsword vs someone unseen Captain");
  assert.equal(hideNames(landed(captain), names, { ids, reword: seatSentences }).detail, "Longsword vs Bandit Captain");
  assert.equal(hideNames(landed(bandit), names, { ids, reword: seatSentences }).detail, "Longsword vs someone unseen");
  assert.equal(hideNames(landed(bandit, true), names, { ids, reword: seatSentences }).detail, `Longsword vs someone unseen ${PHYSICAL}`);
  // A creature hidden under a name a seen one answers to: by its id alone.
  assert.equal(hideNames(landed(bandit), [], { ids, reword: seatSentences }).detail, "Longsword vs someone unseen");
  // A waiting card, sent by name: its sentence and its own line.
  const card = (foe, line) => {
    const parts = attackParts(longsword, foeTarget(foe));
    return { kind: "attack", detail: rollSentence({ parts }), reason: cardReason({ kind: "attack", parts, ...(line ? { line } : {}) }), parts: wordParts(parts), ...(line ? { carry: { line } } : {}) };
  };
  const line = { steps: [] };
  assert.deepEqual(
    (({ detail, reason }) => ({ detail, reason }))(hideNames(card(bandit, line), names, { ids, reword: seatSentences })),
    { detail: "Longsword vs someone unseen", reason: "Longsword attack against someone unseen" },
  );
  assert.deepEqual(
    (({ detail, reason }) => ({ detail, reason }))(hideNames(card(captain, line), names, { ids, reword: seatSentences })),
    { detail: "Longsword vs Bandit Captain", reason: "Longsword attack against Bandit Captain" },
  );
  // A card with no line of its own still carries its words as its reason,
  // so the card does not say them twice.
  const copied = hideNames(card(bandit), names, { ids, reword: seatSentences });
  assert.equal(copied.reason, copied.detail);
  assert.equal(pendingReason(fr, copied, true), "");
  // Nothing hidden: the same object, as before.
  const seen = landed(captain);
  assert.equal(hideNames(seen, ["Wolf"], { ids: new Set(["wolf"]), reword: seatSentences }), seen);
  // A roll whose site still writes its sentence keeps the text replacement.
  const written = { kind: "saving_throw", detail: "DEX save vs Bandit", parts: {} };
  assert.equal(hideNames(written, names, { ids, reword: seatSentences }).detail, "DEX save vs someone unseen");
});

test("a waiting card of a family that has not moved shows its sentence and its reason exactly as written, in any language", () => {
  // The reader of stored rolls would turn each of these: "c/ Fireball",
  // "sur the guard", "Lumière", "Savoir si sur peut passer".
  for (const detail of ["DEX save vs Fireball", "persuasion on the guard", "Light", "Savoir si on peut passer", "sleight_of_hand"]) {
    for (const parts of [undefined, null, {}, checkParts({ skill: "perception" })]) {
      assert.equal(pendingWords(fr, { detail, reason: detail, parts }), detail);
      assert.equal(pendingWords(en, { detail, reason: detail, parts }), detail);
      // Its reason repeats its words, and is shown, as before.
      assert.equal(pendingReason(fr, { detail, reason: detail, parts }, true), detail);
      assert.equal(pendingReason(fr, { detail, reason: detail, parts }, false), detail);
    }
  }
});

// ---- the second family: a creature's own attacks and their damage ----

// A creature's own action is stored by the name its stat block gives it,
// with no key, and its words look that name up in the creature attack names,
// then the weapons and the spells (issue #1121). Each row below: the site,
// the sentence it built by hand before, and the parts it hands the door now.
const ARIA_STRUCK = sheetTarget({ id: "aria", name: "Aria" });
const REX = keptTarget("pet", { name: "Rex" });
const THUNDER = keptTarget("mount", { name: "Thunder" });
const GOBLIN_ROLLS = { kind: "enemy", id: "a-goblin", name: "Goblin" };
const bite = { name: "Bite" };
const beastBite = { weapon: "Wolf Bite", named: { kind: "action", name: "Bite" } };
const riderOf = (damageType) => `${damageType ?? "rider"}`;
const CREATURE_SITES = [
  ["enemy_attack, a creature's attack roll and its damage (enemy-attack.ts)", rollAgainst(bite.name, "Aria"), actionParts(bite, ARIA_STRUCK)],
  ["a creature's attack at another creature (enemy-strike.ts), and one a Cloud Rune turns (cloud-rune.ts)", rollAgainst(bite.name, "Goblin"), actionParts(bite, foeTarget(GOBLIN))],
  ["what a creature's hit goes on to deal, by its damage type (enemy-hit.ts, enemy-hit-rows.ts)", rollAgainst(`${bite.name} (${riderOf("poison")})`, "Aria"), actionParts(bite, ARIA_STRUCK, riderNote("poison"))],
  ["the same, where its stat block names no type", rollAgainst(`${bite.name} (${riderOf(undefined)})`, "Aria"), actionParts(bite, ARIA_STRUCK, riderNote(undefined))],
  ["the same, by a word of the stat block's own", rollAgainst(`${bite.name} (${riderOf("Rot")})`, "Aria"), actionParts(bite, ARIA_STRUCK, riderNote("Rot"))],
  ["a creature's opportunity attack and its damage (opportunity.ts)", rollAgainst(`${bite.name} (opportunity attack)`, "Aria"), actionParts(bite, ARIA_STRUCK, "opportunity")],
  ["the same at a creature that walks off (opportunity-sides.ts)", rollAgainst(`${bite.name} (opportunity attack)`, "Goblin"), actionParts(bite, foeTarget(GOBLIN), "opportunity")],
  ["the same at a pet that pulls away (opportunity-pets.ts)", rollAgainst(`${bite.name} (opportunity attack)`, "Rex"), actionParts(bite, REX, "opportunity")],
  ["a creature's attack at a pet, and a hit's damage that is no critical (pet-strike.ts)", rollAgainst(bite.name, "Rex"), actionParts(bite, REX, false)],
  ["what such a hit goes on to deal (pet-strike.ts)", rollAgainst(`${bite.name} (rider)`, "Rex"), actionParts(bite, REX, "rider")],
  ["a creature's attack at a mount and its damage (mount-combat.ts)", rollAgainst(bite.name, "Thunder"), actionParts(bite, THUNDER)],
  ["what such a hit goes on to deal (mount-blow.ts)", rollAgainst(`${bite.name} (rider)`, "Thunder"), actionParts(bite, THUNDER, "rider")],
  ["a pet's attack and its damage (pet-tools.ts)", rollAgainst(bite.name, "Goblin"), actionParts(bite, foeTarget(GOBLIN))],
  ["a pet's damage on a critical hit (pet-tools.ts)", rollAgainst(`${bite.name}${" (CRIT)"}`, "Goblin"), actionParts(bite, foeTarget(GOBLIN), "crit")],
  ["what a pet's hit goes on to deal (natural-onhit.ts)", rollAgainst(`${"Rex's Bite"} (${riderOf("poison")})`, "Goblin"), strikeParts(actionUsed(bite, "Rex's Bite"), foeTarget(GOBLIN), [riderNote("poison")])],
  ["a beast form's natural attack and its damage (natural-attack.ts, through pc_attack)", rollAgainst("Wolf Bite", "Goblin"), swingParts(beastBite, foeTarget(GOBLIN))],
  ["a beast form's opportunity attack (opportunity-strike.ts)", rollAgainst(`${"Wolf Bite"} (opportunity attack)`, "Goblin"), swingParts(beastBite, foeTarget(GOBLIN), { note: "opportunity" })],
  ["what a beast form's hit goes on to deal (natural-onhit.ts)", rollAgainst(`${"Wolf Bite"} (${riderOf("poison")})`, "Goblin"), strikeParts(swingUsed(beastBite), foeTarget(GOBLIN), [riderNote("poison")])],
];

test("each site of the second family stores the sentence it wrote by hand before, word for word, with the creature in front of its card", () => {
  for (const [site, before, parts] of CREATURE_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    assert.equal(parts.used.kind, "action", site);
    const roll = { kind: "attack", detail: rollSentence({ parts }), attacker: GOBLIN_ROLLS, parts };
    assert.equal(rollCardLabel(en, roll, undefined), `Goblin · Attack roll (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, undefined), `Goblin · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), `Goblin · ${before}`, site);
  }
});

test("one sentence of the second family changed: a critical hit's damage on a pet says its note before the pet, where every other note sits", () => {
  // pet-strike.ts wrote the note after the whole sentence; pet-tools.ts,
  // for the same critical the other way round, wrote it after the attack.
  const before = `${rollAgainst(bite.name, "Rex")}${" (CRIT)"}`;
  assert.equal(before, "Bite vs Rex (CRIT)");
  assert.equal(rollSentence({ parts: actionParts(bite, REX, "crit") }), "Bite (CRIT) vs Rex");
});

test("a creature's action is stored by its stat block's name with no key, and a note that does not hold is left out", () => {
  assert.deepEqual(actionParts(bite, ARIA_STRUCK), { used: { kind: "action", name: "Bite" }, targets: [{ kind: "sheet", id: "aria", name: "Aria" }], aim: "vs", worded: ACTION_WORDS_VERSION });
  assert.deepEqual(actionParts(bite, REX, false, null, undefined).notes, undefined);
  assert.deepEqual(actionParts(bite, REX, false && "crit", "rider").notes, [{ engine: "rider" }]);
  // A pet and a mount are kept on a character's sheet: a name, and no id.
  assert.deepEqual(REX, { kind: "pet", name: "Rex" });
  assert.deepEqual(THUNDER, { kind: "mount", name: "Thunder" });
  // A waiting card would be sent them by name, as it is any target.
  assert.deepEqual(wordParts(actionParts(bite, THUNDER)).targets, [{ kind: "mount", name: "Thunder" }]);
  // Carried under more than its own name, the key says which attack it is.
  assert.deepEqual(actionUsed(bite), { kind: "action", name: "Bite" });
  assert.deepEqual(actionUsed(bite, "Rex's Bite"), { kind: "action", key: "bite", name: "Rex's Bite" });
  assert.deepEqual(swingParts(beastBite, foeTarget(GOBLIN)).used, { kind: "action", key: "bite", name: "Wolf Bite" });
  assert.deepEqual(swingUsed(beastBite), { kind: "action", key: "bite", name: "Wolf Bite" });
  // A spell attack is a spell whatever its profile was built from, and an
  // action's name is no spell's key.
  assert.deepEqual(swingParts(beastBite, foeTarget(GOBLIN), { spell: true }).used, { kind: "spell", name: "Wolf Bite" });
});

test("a creature's action under its stat block's name makes a version of the words of its own, so an app built before it shows the roll by its sentence, and every other roll stays in the first", () => {
  // A reader takes a roll's words from its parts only in a version it
  // knows (makesWords). One built before this family knows the first alone:
  // handed a creature's roll it falls back to the stored sentence, where it
  // already read a goblin's "Scimitar" as "Cimeterre". Marked with the first
  // version, the same roll would have read "Scimitar" there, and a critical
  // hit's note as its id.
  assert.equal(ACTION_WORDS_VERSION, 2);
  for (const [site, , parts] of CREATURE_SITES) {
    // An action carried under more than its own name has a key (a beast
    // form's, a pet's rider): that reader shows it as written, with its
    // note in French, as it did. In the second version it would lose the
    // note's French and a waiting card's whole line.
    assert.equal(parts.worded, parts.used.key ? WORDS_VERSION : ACTION_WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
  }
  for (const [site, , parts] of SITES) {
    assert.equal(parts.worded, WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
  }
  assert.equal(actionParts(bite, ARIA_STRUCK, "crit").worded, ACTION_WORDS_VERSION);
  assert.equal(swingParts(beastBite, foeTarget(GOBLIN), { note: "opportunity" }).worded, WORDS_VERSION);
  assert.equal(strikeParts(actionUsed(bite, "Rex's Bite"), foeTarget(GOBLIN), [riderNote("poison")]).worded, WORDS_VERSION);
  // No roll in the first version carries a note that version did not have.
  for (const [site, , parts] of [...SITES, ...CREATURE_SITES]) {
    if (parts.worded === WORDS_VERSION) {
      assert.equal((parts.notes ?? []).some((note) => note.engine === "crit"), false, site);
    }
  }
});

test("a note's id this build does not know reads as its id and is never looked up, whatever the dictionary or an object holds under it", () => {
  const withNote = (engine) => ({ ...actionParts(bite, ARIA_STRUCK), notes: [{ engine }] });
  assert.equal(translate("fr", "Close"), "Fermer");
  assert.equal(rollWords(fr, withNote("Close")), "Morsure (Close) c/ Aria");
  assert.equal(rollWords(fr, withNote("toString")), "Morsure (toString) c/ Aria");
  assert.equal(rollWords(en, withNote("constructor")), "Bite (constructor) vs Aria");
});

const creatureCard = (parts, kind = "attack", t = fr) => rollCardLabel(t, { kind, detail: rollSentence({ parts }), attacker: GOBLIN_ROLLS, parts }, undefined);

test("a French table reads a creature's attack in French: the attack by the creature attack names, its note by the dictionaries", () => {
  assert.equal(creatureCard(actionParts(bite, ARIA_STRUCK)), "Goblin · Jet d’attaque (Morsure c/ Aria)");
  assert.equal(creatureCard(actionParts(bite, ARIA_STRUCK), "damage"), `Goblin · ${translate("fr", "Damage")} (Morsure c/ Aria)`);
  // Read as a sentence, "Bite (opportunity attack)" was nothing the reader
  // knew, and neither was "Bite".
  assert.equal(creatureCard(actionParts(bite, ARIA_STRUCK, "opportunity")), "Goblin · Jet d’attaque (Morsure (attaque d’opportunité) c/ Aria)");
  assert.equal(creatureCard(actionParts(bite, ARIA_STRUCK, riderNote("poison")), "damage"), `Goblin · ${translate("fr", "Damage")} (Morsure (poison) c/ Aria)`);
  assert.equal(rollWords(fr, actionParts({ name: "Claw" }, ARIA_STRUCK, riderNote("fire"))), "Griffe (feu) c/ Aria");
  assert.equal(rollWords(fr, actionParts(bite, REX, "rider")), "Morsure (effet additionnel) c/ Rex");
  assert.equal(rollWords(fr, actionParts(bite, REX, "crit")), "Morsure (CRITIQUE) c/ Rex");
  // A word of the stat block's own is shown as written.
  assert.equal(rollWords(fr, actionParts(bite, ARIA_STRUCK, riderNote("Rot"))), "Morsure (Rot) c/ Aria");
  // A beast form's and a pet's: the attack's name where it stands, and the
  // creature's as written.
  assert.equal(rollWords(fr, swingParts(beastBite, foeTarget(GOBLIN))), "Wolf Morsure c/ Goblin");
  assert.equal(rollWords(fr, strikeParts(actionUsed(bite, "Rex's Bite"), foeTarget(GOBLIN), [riderNote("poison")])), "Rex's Morsure (poison) c/ Goblin");
  assert.equal(rollWords(fr, strikeParts(actionUsed({ name: "Tail Spike" }, "Giant Manticore Tail Spike"), foeTarget(GOBLIN))), "Giant Manticore Piquant caudal c/ Goblin");
  // A key the name does not end with says nothing: the name as written.
  assert.equal(rollWords(fr, strikeParts({ kind: "action", key: "claw", name: "Wolf Bite" }, foeTarget(GOBLIN))), "Wolf Bite c/ Goblin");
  // "rider" is a mount's rider elsewhere in the app: the note has a line of
  // its own, and the plain word none.
  assert.equal(translate("fr", "rider"), "rider");
  // The toast and the chronicle's line, from the same parts.
  const roll = { kind: "attack", detail: "", requestedBy: "dm", attacker: GOBLIN_ROLLS, parts: actionParts(bite, ARIA_STRUCK, "opportunity") };
  assert.equal(rollToastLead(fr, roll, undefined), "Goblin · Morsure (attaque d’opportunité) c/ Aria");
  assert.equal(rollChronicleLead(fr, roll, undefined), "Goblin · Morsure (attaque d’opportunité) c/ Aria");
});

test("a Spanish table reads a creature's attack by its English name, as Spanish has no creature attack names, and its notes and joining words in Spanish", () => {
  const card = (parts, kind = "attack") => creatureCard(parts, kind, es);
  assert.equal(card(actionParts(bite, ARIA_STRUCK)), `Goblin · ${translate("es", "Attack roll")} (Bite ${translate("es", "vs", { context: "roll.aim" })} Aria)`);
  assert.equal(rollWords(es, actionParts({ name: "Scimitar" }, ARIA_STRUCK)), "Scimitar contra Aria");
  assert.equal(rollWords(es, actionParts(bite, ARIA_STRUCK, "opportunity")), "Bite (ataque de oportunidad) contra Aria");
  assert.equal(rollWords(es, actionParts(bite, ARIA_STRUCK, riderNote("poison"))), "Bite (veneno) contra Aria");
  // The note "rider" has its Spanish under the note's own context, as in French.
  assert.equal(rollWords(es, actionParts(bite, REX, "rider")), "Bite (efecto adicional) contra Rex");
  assert.equal(rollWords(es, actionParts(bite, REX, "crit")), "Bite (CRÍTICO) contra Rex");
  // A beast form's and a pet's attack, carried under more than its own name.
  assert.equal(rollWords(es, swingParts(beastBite, foeTarget(GOBLIN))), "Wolf Bite contra Goblin");
  assert.equal(rollWords(es, strikeParts(actionUsed(bite, "Rex's Bite"), foeTarget(GOBLIN), [riderNote(null)])), "Rex's Bite (efecto adicional) contra Goblin");
});

test("a creature's action is looked up by its name in the creature attack names, the weapons and the spells, and never as a word of the interface", () => {
  const words = (name) => rollWords(fr, actionParts({ name }, ARIA_STRUCK));
  // A stat block's attack named like a weapon reads by the weapons table,
  // as it did when it was read as a sentence.
  assert.equal(words("Scimitar"), "Cimeterre c/ Aria");
  assert.equal(words("Light Crossbow"), "Arbalète légère c/ Aria");
  // One named for a spell reads by the spells table, as it did.
  assert.equal(words("Fire Bolt"), "Trait de feu c/ Aria");
  // A name typed in another case is still that attack.
  assert.equal(words("bite"), "Morsure c/ Aria");
  // The dictionary holds "Horn" as an instrument and "Touch" as a spell's
  // range; the attack names say what a unicorn and a fire elemental do.
  assert.equal(translate("fr", "Touch"), "Contact");
  assert.equal(words("Horn"), "Corne c/ Aria");
  assert.equal(words("Touch"), "Contact c/ Aria");
  // A homebrew creature's attack is looked up the same way, by its name.
  // One named like a word of the interface stays as its author wrote it: no
  // names table holds it.
  for (const name of ["Log", "Turn", "Close", "Back", "Save", "Custom", "Hide", "Shadow Lash"]) {
    assert.equal(words(name), `${name} c/ Aria`, `a homebrew attack called ${name}`);
  }
  assert.equal(translate("fr", "Turn"), "Trahison");
  assert.equal(translate("fr", "Log"), "Journal");
  // In English nothing is looked up.
  assert.equal(rollWords(en, actionParts(bite, ARIA_STRUCK)), "Bite vs Aria");
  // The same name under another kind is not an action's: a weapon nobody
  // keyed is still shown as written (the first family's rule).
  assert.equal(rollWords(fr, attackParts({ name: "Bite" }, foeTarget(GOBLIN))), "Bite c/ Goblin");
});

test("every attack of the bundled bestiary reads as it did under the reader this replaces, or better, and the common ones read in French", () => {
  const before = (words) => rollCardLabel(fr, { kind: "attack", detail: words, attacker: GOBLIN_ROLLS, parts: null }, undefined);
  const names = new Map();
  for (const creature of Object.values(CREATURES.creatures)) {
    for (const attack of creature.attacks ?? []) {
      names.set(attack.name, (names.get(attack.name) ?? 0) + 1);
    }
  }
  assert.ok(names.size >= 90, `the bestiary's attacks were not read: ${names.size} names`);
  let french = 0;
  let total = 0;
  for (const [name, count] of names) {
    const english = `Goblin · Jet d’attaque (${name} c/ Aria)`;
    const old = before(rollAgainst(name, "Aria"));
    const now = creatureCard(actionParts({ name }, ARIA_STRUCK));
    // What the reader of sentences put into French (a weapon's name), the
    // parts put into the same French.
    if (old !== english) {
      assert.equal(now, old, name);
    }
    total += count;
    french += now === english ? 0 : count;
  }
  for (const name of ["Bite", "Claw", "Claws", "Tail", "Slam", "Hooves", "Beak", "Talons", "Gore", "Sting", "Ram", "Rock", "Tentacle", "Constrict", "Fist"]) {
    assert.notEqual(creatureCard(actionParts({ name }, ARIA_STRUCK)), `Goblin · Jet d’attaque (${name} c/ Aria)`, `${name} has no French name`);
  }
  // Nine attacks in ten: a name with no line reads in English, and fails
  // nothing.
  assert.ok(french / total > 0.9, `${french} of ${total} attacks of the bestiary read in French`);
});

test("the creature attack names are keyed as a name is looked up, and none repeats a weapon's line", () => {
  for (const [key, name] of Object.entries(ACTION_NAMES_FR)) {
    assert.match(key, /^[a-z0-9]+(-[a-z0-9]+)*$/, key);
    assert.ok(name.trim(), key);
    // An attack named like a weapon reads through the weapons table: a
    // second line for it here could only disagree with the first.
    // Asked as the weapons table is: the crossbows' lines are keyed the
    // other way round.
    const spoken = key.replaceAll("-", " ");
    assert.equal(contentName("weapons", spoken, "fr"), spoken, `${key} is a weapon's line too`);
    assert.equal(key in WEAPON_NAMES_FR, false, `${key} is a weapon's line too`);
  }
  assert.equal(ACTION_NAMES_FR.bite, "Morsure");
});

test("what a creature's hit goes on to deal is said by its damage type where it is one of the engine's thirteen", () => {
  for (const type of DAMAGE_TYPES) {
    assert.deepEqual(riderNote(type), { engine: type }, type);
    assert.equal(ROLL_NOTES[type], type);
    assert.notEqual(rollWords(fr, actionParts(bite, ARIA_STRUCK, riderNote(type))), "", type);
  }
  assert.deepEqual(riderNote(undefined), { engine: "rider" });
  assert.deepEqual(riderNote(null), { engine: "rider" });
  assert.deepEqual(riderNote("  "), { engine: "rider" });
  // Written as the stat block has it: another case is another word, shown
  // as written, so the English sentence is the one the site wrote.
  assert.deepEqual(riderNote("Poison"), { typed: "Poison" });
  assert.deepEqual(riderNote("shadow"), { typed: "shadow" });
  // A word every object has is no damage type.
  assert.deepEqual(riderNote("constructor"), { typed: "constructor" });
});

test("a hidden creature a creature attacks is \"someone unseen\" to a seat not owed it, and a seen one named like it keeps its name", () => {
  const hidden = new Set(["bandit-1"]);
  const at = (foe) => {
    const parts = actionParts(bite, foeTarget(foe), "opportunity");
    return { id: "r", kind: "attack", detail: rollSentence({ parts }), attacker: { kind: "enemy", id: "wolf-1", name: "Wolf" }, parts };
  };
  const reword = seatSentences;
  const unseen = hideNames({ roll: at({ id: "bandit-1", displayName: "Bandit" }) }, ["Bandit"], { ids: hidden, reword }).roll;
  assert.deepEqual(unseen.parts.targets, [{ kind: "unseen" }]);
  assert.equal(unseen.detail, "Bite (opportunity attack) vs someone unseen");
  assert.equal(JSON.stringify(unseen).includes("bandit-1"), false, "the hidden creature's id rode the roll");
  assert.equal(rollCardLabel(fr, unseen, undefined), "Wolf · Jet d’attaque (Morsure (attaque d’opportunité) c/ quelqu’un hors de vue)");
  const seen = hideNames({ roll: at({ id: "captain-1", displayName: "Bandit Captain" }) }, ["Bandit"], { ids: hidden, reword }).roll;
  assert.deepEqual(seen.parts.targets, [{ kind: "enemy", id: "captain-1", name: "Bandit Captain" }]);
  assert.equal(seen.detail, "Bite (opportunity attack) vs Bandit Captain");
  assert.equal(rollCardLabel(fr, seen, undefined), "Wolf · Jet d’attaque (Morsure (attaque d’opportunité) c/ Bandit Captain)");
});

// ---- the notes ----

test("an engine's note is one of the engine's own, by its id; a typed note is shown as written; a roll says more than one in order", () => {
  // The first family's two, the second's two, the thirteen damage types, and
  // the third family's: a second burn, a save made again when hurt, and the
  // seven rays of a Prismatic Spray; and what failing a feature's save does.
  assert.deepEqual(Object.keys(ROLL_NOTES).sort(), ["crit", "half_on_miss", "opportunity", "rider", ...DAMAGE_TYPES, "second_burn", "hurt", "red", "orange", "yellow", "green", "blue", "indigo", "violet", "banished"].sort());
  const base = attackParts(longsword, foeTarget(GOBLIN));
  assert.equal(rollWords(en, { ...base, notes: [{ typed: "from the rafters" }] }), "Longsword (from the rafters) vs Goblin");
  // A person's words are theirs: the dictionary is not asked, even for a
  // line it holds ("Bite" is "Morsure" when the engine says it).
  assert.equal(rollWords(fr, { ...base, notes: [{ typed: "Bite" }] }), "Épée longue (Bite) c/ Goblin");
  // A typed note that reads like an engine's is still typed.
  assert.equal(rollWords(fr, { ...base, notes: [{ typed: "opportunity attack" }] }), "Épée longue (opportunity attack) c/ Goblin");
  // A note a newer server stored reads as its id, here and in French.
  assert.equal(rollWords(fr, { ...base, notes: [{ engine: "a_later_note" }] }), "Épée longue (a_later_note) c/ Goblin");
  // Two notes, each said, in the order they were given.
  const both = noted(attackParts(acidArrow, foeTarget(GOBLIN), "opportunity"), "half_on_miss");
  assert.deepEqual(both.notes, [{ engine: "opportunity" }, { engine: "half_on_miss" }]);
  assert.equal(rollWords(en, both), "Acid Arrow (opportunity attack) (half on a miss) vs Goblin");
  assert.equal(rollWords(fr, both), "Flèche acide (attaque d’opportunité) (moitié sur un raté) c/ Goblin");
});

test("an area's roll joins its creatures with the other aim, and a roll that names nobody says only what was used", () => {
  const fireball = { used: { kind: "spell", key: "fireball", name: "Fireball" }, targets: [{ kind: "enemy", name: "Goblin 1" }, { kind: "enemy", name: "Goblin 2" }], aim: "on", worded: WORDS_VERSION };
  assert.equal(rollWords(en, fireball), "Fireball on Goblin 1, Goblin 2");
  assert.equal(rollWords(fr, fireball), "Boule de feu sur Goblin 1, Goblin 2");
  assert.equal(rollWords(en, { used: { kind: "spell", name: "Fireball" }, aim: "on", worded: WORDS_VERSION }), "Fireball");
  assert.equal(rollWords(en, {}), "");
});

// ---- the third family: the damage of a cast and of an area ----

const rollOn = (what, targets) => (targets.length ? `${what} on ${targets.join(", ")}` : what);
const RAY_COLORS = ["red", "orange", "yellow", "green", "blue", "indigo", "violet"];
// Each row: the site, the sentence it built by hand before, the parts it
// hands the door now, and the version of the words they make.
const CAST_SITES = [
  ["cast_at_enemy, a spell's damage on the creature it is cast at (cast-at-enemy-damage.ts)", rollAgainst("Sacred Flame", "Goblin"), castParts("Sacred Flame", foeTarget(GOBLIN)), WORDS_VERSION],
  ["the same, for a spell only its caster's table knows", rollAgainst("Ember Lash", "Goblin"), castParts("Ember Lash", foeTarget(GOBLIN)), WORDS_VERSION],
  ["a creature's cast at a character (roll-card.ts castDamage)", rollAgainst("Sacred Flame" || "Effect", "Aria"), castParts("Sacred Flame", ARIA_STRUCK), WORDS_VERSION],
  ["the same, where the cast names no spell", rollAgainst(null || "Effect", "Aria"), castParts(effectUsed("effect"), ARIA_STRUCK), WORDS_VERSION],
  ["a creature's cast at a pet (pet-save.ts, through castDamage)", rollAgainst("Sacred Flame", "Rex"), castParts("Sacred Flame", REX), WORDS_VERSION],
  ["an aura's damage on a creature that starts its turn in it (spell-aura.ts)", rollAgainst("Spirit Guardians", "Goblin"), castParts("Spirit Guardians", foeTarget(GOBLIN)), WORDS_VERSION],
  ["the same on a character, and a hold's damage (spell-aura.ts)", rollAgainst("Spirit Guardians", "Aria"), castParts("Spirit Guardians", ARIA_STRUCK), WORDS_VERSION],
  ["a standing zone's damage on a creature and on a character (zone-triggers.ts)", rollAgainst("Spike Growth", "Goblin"), castParts(zoneUsed({ spell: "Spike Growth" }, {}), foeTarget(GOBLIN)), WORDS_VERSION],
  ["the same on a pet (pet-zones.ts)", rollAgainst("Spike Growth", "Rex"), castParts(zoneUsed({ spell: "Spike Growth" }, {}), REX), WORDS_VERSION],
  ["a zone that gear laid, which is no spell (zone-triggers.ts)", rollAgainst("Caltrops", "Goblin"), castParts(zoneUsed({ spell: "Caltrops" }, { mundane: true }), foeTarget(GOBLIN)), WORDS_VERSION],
  ["Fire Shield burning who struck its bearer (spell-retort.ts)", rollAgainst("Fire Shield", "Goblin"), castParts("Fire Shield", foeTarget(GOBLIN)), WORDS_VERSION],
  ["Bestow Curse's extra damage (spell-retort.ts, through castersWordedDamage)", rollAgainst("Bestow Curse", "Goblin"), castParts("Bestow Curse", foeTarget(GOBLIN)), WORDS_VERSION],
  ["Acid Arrow's second burn (spell-turn-end.ts)", rollAgainst("Acid Arrow (second burn)", "Goblin"), castParts("Acid Arrow", foeTarget(GOBLIN), "second_burn"), CAST_WORDS_VERSION],
  ["what a spell deals at the end of its target's turn (spell-turn-end.ts)", rollAgainst("Phantasmal Killer", "Goblin"), castParts("Phantasmal Killer", foeTarget(GOBLIN)), WORDS_VERSION],
  ...RAY_COLORS.map((color) => [`a Prismatic Spray's ${color} ray (prismatic.ts)`, rollAgainst(`Prismatic Spray (${color})`, "Aria"), castParts("Prismatic Spray", ARIA_STRUCK, color), CAST_WORDS_VERSION]),
  ["what a casting costs its own caster, which names nobody (spell-self.ts)", "Contact Other Plane", castParts("Contact Other Plane", null), WORDS_VERSION],
  ["aoe_damage, a spell's area (aoe-damage.ts)", rollOn("Fireball", ["Goblin", "Aria"]), areaParts("Fireball", [foeTarget(GOBLIN), ARIA_STRUCK], false && damageNote("fire")), WORDS_VERSION],
  ["the same, one roll of a spell of two damage types", rollOn(`Meteor Swarm (${"fire"})`, ["Goblin", "Aria"]), areaParts("Meteor Swarm", [foeTarget(GOBLIN), ARIA_STRUCK], true && damageNote("fire")), WORDS_VERSION],
  ["an area nobody named, with its damage type", rollOn(`${null ?? "area effect"} (${"fire"})`, ["Aria"]), areaParts(effectUsed("area"), [ARIA_STRUCK], damageNote("fire")), WORDS_VERSION],
  ["the same, with a type that is none of the engine's", rollOn(`${null ?? "area effect"} (${"shadow"})`, ["Aria"]), areaParts(effectUsed("area"), [ARIA_STRUCK], damageNote("shadow")), WORDS_VERSION],
  ["the same, with no type", rollOn(`${null ?? "area effect"}`, ["Aria"]), areaParts(effectUsed("area"), [ARIA_STRUCK], damageNote(undefined)), WORDS_VERSION],
  ["an area that caught nobody the table can see", rollOn("Fireball", []), areaParts("Fireball", []), WORDS_VERSION],
  ["a creature's own action that makes an area", rollOn("Fire Breath", ["Aria"]), areaParts(actionUsed({ name: "Fire Breath" }), [ARIA_STRUCK]), ACTION_WORDS_VERSION],
];

test("each site of the third family's damage stores the sentence it wrote by hand before, word for word", () => {
  for (const [site, before, parts] of CAST_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    const roll = { kind: "damage", detail: rollSentence({ parts }), attacker: ARIA, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · Damage (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, "Aria"), `Aria · ${before}`, site);
  }
});

test("a cast is stored as the spell it was cast as, its key made from that name; what nobody named by the engine's own name for it; gear and a creature's action as what they are", () => {
  assert.deepEqual(spellUsed("Sacred Flame"), { kind: "spell", key: "sacred flame", name: "Sacred Flame" });
  assert.deepEqual(castParts("Sacred Flame", foeTarget(GOBLIN)), { used: { kind: "spell", key: "sacred flame", name: "Sacred Flame" }, targets: [{ kind: "enemy", id: "a-goblin", name: "Goblin" }], aim: "vs", worded: WORDS_VERSION });
  assert.deepEqual(areaParts("Fireball", [ARIA_STRUCK], damageNote("fire")), { used: { kind: "spell", key: "fireball", name: "Fireball" }, targets: [ARIA_STRUCK], aim: "on", notes: [{ engine: "fire" }], worded: WORDS_VERSION });
  assert.deepEqual(effectUsed("area"), { kind: "effect", key: "area", name: "area effect" });
  assert.deepEqual(effectUsed("effect"), { kind: "effect", key: "effect", name: "Effect" });
  assert.deepEqual(zoneUsed({ spell: "Caltrops" }, { mundane: true }), { kind: "item", name: "Caltrops" });
  assert.deepEqual(zoneUsed({ spell: "Spike Growth" }, {}), spellUsed("Spike Growth"));
  // A type as a note: the engine's own by its id, another as written, none for none.
  assert.deepEqual(damageNote("fire"), { engine: "fire" });
  assert.deepEqual(damageNote(" fire "), { engine: "fire" });
  assert.deepEqual(damageNote("shadow"), { typed: "shadow" });
  assert.deepEqual(damageNote("toString"), { typed: "toString" });
  assert.equal(damageNote(""), null);
  assert.equal(damageNote(null), null);
  // A note that does not hold is left out, and a cast with no target names none.
  assert.deepEqual(areaParts("Fireball", [ARIA_STRUCK], false, null, undefined).notes, undefined);
  assert.deepEqual(castParts("Contact Other Plane", null).targets, []);
});

const castCard = (parts, t = fr) => rollCardLabel(t, { kind: "damage", detail: rollSentence({ parts }), attacker: ARIA, parts }, "Aria");

test("a French table reads a cast's and an area's damage in French: the spell by the spells' names, the engine's own words by the dictionary", () => {
  const damage = translate("fr", "Damage");
  assert.equal(contentName("spells", "Fireball", "fr"), "Boule de feu");
  assert.equal(castCard(areaParts("Fireball", [foeTarget(GOBLIN), ARIA_STRUCK])), `Aria · ${damage} (Boule de feu sur Goblin, Aria)`);
  assert.equal(rollWords(fr, areaParts("Fireball", [ARIA_STRUCK], damageNote("fire"))), "Boule de feu (feu) sur Aria");
  assert.equal(rollWords(fr, areaParts(effectUsed("area"), [ARIA_STRUCK], damageNote("fire"))), "effet de zone (feu) sur Aria");
  assert.equal(rollWords(fr, areaParts(effectUsed("area"), [ARIA_STRUCK], damageNote("shadow"))), "effet de zone (shadow) sur Aria");
  assert.equal(rollWords(fr, castParts(effectUsed("effect"), ARIA_STRUCK)), "Effet c/ Aria");
  assert.equal(rollWords(fr, castParts("Acid Arrow", foeTarget(GOBLIN), "second_burn")), "Flèche acide (seconde brûlure) c/ Goblin");
  const spray = contentName("spells", "Prismatic Spray", "fr");
  assert.notEqual(spray, "Prismatic Spray");
  const french = { red: "rouge", orange: "orange", yellow: "jaune", green: "vert", blue: "bleu", indigo: "indigo", violet: "violet" };
  for (const color of RAY_COLORS) {
    assert.equal(rollWords(fr, castParts("Prismatic Spray", ARIA_STRUCK, color)), `${spray} (${french[color]}) c/ Aria`, color);
  }
  // A spell the spells' names do not have, and a zone gear laid, read as written.
  assert.equal(rollWords(fr, castParts("Ember Lash", foeTarget(GOBLIN))), "Ember Lash c/ Goblin");
  assert.equal(rollWords(fr, castParts(zoneUsed({ spell: "Caltrops" }, { mundane: true }), foeTarget(GOBLIN))), "Caltrops c/ Goblin");
  // Gear is no spell: a zone of gear named like one is not read as the spell.
  assert.equal(rollWords(fr, castParts(zoneUsed({ spell: "Fireball" }, { mundane: true }), foeTarget(GOBLIN))), "Fireball c/ Goblin");
  // What nobody named is the engine's word by its id, never its stored name looked up.
  assert.equal(rollWords(fr, { used: { kind: "effect", key: "a_later_effect", name: "Close" }, worded: WORDS_VERSION }), "Close");
  assert.equal(rollWords(fr, { used: { kind: "effect", key: "toString", name: "area effect" }, worded: WORDS_VERSION }), "area effect");
  assert.equal(rollWords(fr, { used: { kind: "effect", name: "Effect" }, worded: WORDS_VERSION }), "Effect");
});

test("a Spanish table reads a cast's spell by its English name, as Spanish has no spells' names, and the engine's own words in Spanish", () => {
  assert.equal(rollWords(es, areaParts("Fireball", [foeTarget(GOBLIN), ARIA_STRUCK], damageNote("fire"))), "Fireball (fuego) sobre Goblin, Aria");
  assert.equal(rollWords(es, areaParts(effectUsed("area"), [ARIA_STRUCK])), "efecto de área sobre Aria");
  assert.equal(rollWords(es, castParts(effectUsed("effect"), ARIA_STRUCK)), "Efecto contra Aria");
  assert.equal(rollWords(es, castParts("Acid Arrow", foeTarget(GOBLIN), "second_burn")), "Acid Arrow (segunda quemadura) contra Goblin");
  assert.equal(rollWords(es, castParts("Prismatic Spray", ARIA_STRUCK, "red")), "Prismatic Spray (rojo) contra Aria");
});

test("a cast's roll that says nothing new stays in the first version of the words, and reads there as the reader of sentences read it; one with a note added since makes the third", () => {
  assert.equal(CAST_WORDS_VERSION, 3);
  for (const [site, before, parts, version] of CAST_SITES) {
    assert.equal(parts.worded, version, site);
    assert.equal(makesWords(parts), true, site);
    // A build that knows a version takes the words from the parts; one that
    // does not shows the sentence. Either way a French table reads no less
    // than the reader of sentences gave it: the spell in front of the joining
    // word, by the spells' names.
    const sentence = rollCardLabel(fr, { kind: "damage", detail: before, attacker: ARIA, parts: null }, "Aria");
    const fields = castCard(parts);
    if (version === WORDS_VERSION && !parts.notes && parts.used.kind === "spell") {
      assert.equal(fields, sentence, site);
    }
    // Where the reader of sentences put what was used into French, the
    // fields say that name too.
    const what = (label) => label.slice(label.indexOf("(") + 1).replace(/\)$/, "").split(/ (?:c\/|sur|vs|on) /)[0];
    const was = what(sentence);
    if (was !== what(rollCardLabel(en, { kind: "damage", detail: before, attacker: ARIA, parts: null }, "Aria"))) {
      assert.ok(fields.includes(was), `${site}: read "${sentence}", reads "${fields}"`);
    }
  }
  // The third version is for a note the second did not have, and nothing else.
  for (const [site, , parts, version] of CAST_SITES) {
    const later = (parts.notes ?? []).some((note) => ["second_burn", "hurt", ...RAY_COLORS].includes(note.engine));
    assert.equal(version === CAST_WORDS_VERSION, later, site);
  }
  // The earlier families' rolls are made as they were.
  for (const [site, , parts] of [...SITES, ...CREATURE_SITES]) {
    assert.notEqual(parts.worded, CAST_WORDS_VERSION, site);
  }
});

test("a creature an area caught that is kept from the table is \"someone unseen\" to a seat not owed it, and the others keep their names", () => {
  const parts = areaParts("Fireball", [foeTarget({ id: "bandit-1", displayName: "Bandit" }), foeTarget({ id: "captain-1", displayName: "Bandit Captain" }), ARIA_STRUCK], damageNote("fire"));
  const roll = { id: "r", kind: "damage", detail: rollSentence({ parts }), attacker: ARIA, parts };
  assert.equal(roll.detail, "Fireball (fire) on Bandit, Bandit Captain, Aria");
  const sent = hideNames({ roll }, ["Bandit"], { ids: new Set(["bandit-1"]), reword: seatSentences }).roll;
  assert.deepEqual(sent.parts.targets, [{ kind: "unseen" }, { kind: "enemy", id: "captain-1", name: "Bandit Captain" }, ARIA_STRUCK]);
  assert.equal(sent.detail, "Fireball (fire) on someone unseen, Bandit Captain, Aria");
  assert.equal(JSON.stringify(sent).includes("bandit-1"), false, "the hidden creature's id rode the roll");
  assert.equal(rollCardLabel(fr, sent, "Aria"), `Aria · ${translate("fr", "Damage")} (Boule de feu (feu) sur quelqu’un hors de vue, Bandit Captain, Aria)`);
});

// ---- the third family: the saves a cast or an area forces ----

const GOBLIN_SAVES = foeTarget(GOBLIN);
// A creature's save, as its door makes it: the creature is named in front.
const creatureSave = (ability, said, purpose) => forcedSaveParts(saveParts(ability, purpose), said, GOBLIN_SAVES);
// A character's, which names them only where its site did.
const characterSave = (ability, said, purpose) => forcedSaveParts(saveParts(ability, purpose), said, said.named ? ARIA_STRUCK : null);
// Each row: the site, the sentence it built by hand before, and the parts
// its door makes now.
const SAVE_SITES = [
  ["cast_at_enemy, aoe_damage, an aura, a hold, a spell at a turn's end: a creature's save against a spell", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"Fireball"}`, creatureSave("dex", saveSaid("against", "Fireball"))],
  ["a save a spell lets a creature make again when it is hurt (spell-effects.ts)", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Hideous Laughter"} (hurt)`, creatureSave("wis", saveSaid("against", "Hideous Laughter", { notes: ["hurt"] }))],
  ["a creature's save to keep its own spell up in a storm (spell-riders.ts)", `${"Goblin"}: ${"con".toUpperCase()} save to keep concentrating`, creatureSave("con", saveSaid("keep"), "concentration")],
  ["the same in a zone that shakes (zone-quake.ts, zone-triggers.ts)", `${"Goblin"}: CON save to keep concentration in ${"Earthquake"}`, creatureSave("con", saveSaid("keep_in", "Earthquake"), "concentration")],
  ["a creature's save against a fissure (zone-quake.ts)", `${"Goblin"}: DEX save against a fissure of ${"Earthquake"}`, creatureSave("dex", saveSaid("fissure", "Earthquake"))],
  ["a creature's save against a Prismatic Spray's violet ray (prismatic-violet.ts)", `${"Goblin"}: WIS save against Prismatic Spray's violet ray`, creatureSave("wis", saveSaid("violet_ray", "Prismatic Spray"))],
  ["a creature's save to attack a character Sanctuary wards (spell-defenses.ts)", `${"Goblin"}: WIS save against ${"Aria"}'s Sanctuary`, creatureSave("wis", saveSaid("against", "Sanctuary", { of: ARIA_STRUCK }))],
  ["a creature's save against a zone gear laid (zone-triggers.ts)", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"Caltrops"}`, creatureSave("dex", saveSaid("against", zoneUsed({ spell: "Caltrops" }, { mundane: true })))],
  ["a character's save against an aura, a hold, a zone, a ray, what a casting costs (spell-aura.ts and its kin)", `${"dex".toUpperCase()} save against ${"Fireball"}`, characterSave("dex", saveSaid("against", "Fireball"))],
  ["a character's save against a spell cast on the unwilling (hostile-buffs.ts)", `${"Aria"}: ${"wis".toUpperCase()} save against ${"Hold Person"}`, characterSave("wis", saveSaid("against", "Hold Person", { named: true }))],
  ["a character's save to keep their spell up in a storm (spell-riders.ts)", `${"Aria"}: ${"con".toUpperCase()} save to keep concentrating`, characterSave("con", saveSaid("keep", null, { named: true }), "concentration")],
  ["the same in a zone that shakes", `CON save to keep concentration in ${"Earthquake"}`, characterSave("con", saveSaid("keep_in", "Earthquake"), "concentration")],
  ["a character's save against a fissure", `DEX save against a fissure of ${"Earthquake"}`, characterSave("dex", saveSaid("fissure", "Earthquake"))],
  ["a character's save against the violet ray", "WIS save against Prismatic Spray's violet ray", characterSave("wis", saveSaid("violet_ray", "Prismatic Spray"))],
  ["aoe_damage, a character an area caught (aoe-characters.ts)", `${"dex".toUpperCase()} save vs area effect`, characterSave("dex", saveSaid("vs", effectUsed("area")))],
  ["cast_at_player, a source the GM named in words of their own (cast-at-player.ts)", `${"Aria"}: ${"dex".toUpperCase()} save vs ${"a gout of flame"}`, characterSave("dex", saveSaid("vs", namedUsed("a gout of flame"), { named: true }))],
  ["cast_at_player, a creature's own use", `${"Aria"}: ${"dex".toUpperCase()} save vs ${`${"Goblin"}'s ${"Web"}`}`, characterSave("dex", saveSaid("vs", actionUsed({ name: "Web" }), { of: GOBLIN_SAVES, named: true }))],
  ["cast_at_player, a source nobody named", `${"Aria"}: ${"dex".toUpperCase()} save vs ${"the effect"}`, characterSave("dex", saveSaid("vs", effectUsed("the_effect"), { named: true }))],
  ...["str", "dex", "con", "int", "wis", "cha"].map((ability) => [`a ${ability} save says its ability by its three letters`, `${ability.toUpperCase()} save against ${"Fireball"}`, characterSave(ability, saveSaid("against", "Fireball"))]),
];

test("each save a cast or an area forces stores the sentence its site wrote by hand before, word for word", () => {
  for (const [site, before, parts] of SAVE_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    // A character's save has the character in front of its card, as before; a
    // creature's is on no sheet and names the creature in its words alone.
    const roll = { kind: "saving_throw", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · Saving throw (${before})`, site);
    assert.equal(rollCardLabel(en, roll, undefined), `Saving throw (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
});

test("a save said in fields keeps what a rule reads back of it: its ability, and the save that keeps concentration", () => {
  for (const [site, before, parts] of SAVE_SITES) {
    const stored = { detail: before, parts };
    assert.equal(parts.used.kind, "ability", site);
    assert.equal(rollAbility(stored), parts.used.key, site);
    assert.equal(rollKeepsConcentration(stored), before.includes("to keep concentrat"), site);
  }
  // The same save read by its sentence alone, as a row stored before these
  // fields is: the two readings agree on the ability.
  for (const [site, before, parts] of SAVE_SITES) {
    assert.equal(rollAbility({ detail: before, parts: null }), parts.used.key, site);
  }
});

test("a site says a save by how it is said, what forces it and whose that is; its door adds who rolls it", () => {
  assert.deepEqual(saveSaid("against", "Fireball"), { say: "against", from: { kind: "spell", key: "fireball", name: "Fireball" } });
  assert.deepEqual(saveSaid("keep"), { say: "keep" });
  assert.deepEqual(saveSaid("keep", null, { named: true }), { say: "keep", named: true });
  assert.deepEqual(saveSaid("against", "Sanctuary", { of: ARIA_STRUCK }), { say: "against", from: spellUsed("Sanctuary"), of: ARIA_STRUCK });
  assert.deepEqual(saveSaid("against", "Hideous Laughter", { notes: ["hurt", false, null] }), { say: "against", from: spellUsed("Hideous Laughter"), notes: [{ engine: "hurt" }] });
  assert.deepEqual(namedUsed("a gout of flame"), { kind: "effect", name: "a gout of flame" });
  assert.deepEqual(creatureSave("dex", saveSaid("against", "Fireball")), {
    used: { kind: "ability", key: "dex", name: "Dexterity" },
    save: { say: "against", from: { kind: "spell", key: "fireball", name: "Fireball" }, who: { kind: "enemy", id: "a-goblin", name: "Goblin" } },
    worded: CAST_WORDS_VERSION,
  });
  // What a rule reads back rides along untouched: the purpose, what it resists.
  const kept = forcedSaveParts({ ...saveParts("con", "concentration"), resists: "poison" }, saveSaid("keep_in", "Earthquake"), null);
  assert.equal(kept.purpose, "concentration");
  assert.equal(kept.resists, "poison");
  assert.equal(kept.save.who, undefined);
});

test("every save's words are the third version: an app built before it shows the save by its stored sentence", () => {
  for (const [site, , parts] of SAVE_SITES) {
    assert.equal(parts.worded, CAST_WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
  }
  // Read as the first version would read it, a save is its ability's name
  // and nothing else: the reason it is not made in that version.
  const [, before, parts] = SAVE_SITES[0];
  const unworded = { ...parts };
  delete unworded.save;
  assert.equal(rollWords(en, unworded), "Dexterity");
  assert.notEqual(rollWords(en, unworded), before);
});

const saveCard = (parts, t = fr, sheetName = undefined) => rollCardLabel(t, { kind: "saving_throw", detail: rollSentence({ parts }), attacker: null, parts }, sheetName);

test("a French table reads a save in French: the sentence, the ability's letters, the spell and the note", () => {
  const throwWord = translate("fr", "Saving throw");
  assert.equal(saveCard(creatureSave("dex", saveSaid("against", "Fireball"))), `${throwWord} (Goblin : jet de sauvegarde de DEX contre Boule de feu)`);
  assert.equal(saveCard(characterSave("dex", saveSaid("against", "Fireball")), fr, "Aria"), `Aria · ${throwWord} (jet de sauvegarde de DEX contre Boule de feu)`);
  // The ability by the dictionaries' letters.
  assert.equal(rollWords(fr, characterSave("str", saveSaid("against", "Fireball"))), "jet de sauvegarde de FOR contre Boule de feu");
  assert.equal(rollWords(fr, characterSave("wis", saveSaid("against", "Fireball"))), "jet de sauvegarde de SAG contre Boule de feu");
  const laughter = contentName("spells", "Hideous Laughter", "fr");
  assert.equal(rollWords(fr, creatureSave("wis", saveSaid("against", "Hideous Laughter", { notes: ["hurt"] }))), `Goblin : jet de sauvegarde de SAG contre ${laughter} (blessé)`);
  assert.equal(rollWords(fr, creatureSave("con", saveSaid("keep"), "concentration")), "Goblin : jet de sauvegarde de CON pour maintenir la concentration");
  const quake = contentName("spells", "Earthquake", "fr");
  assert.notEqual(quake, "Earthquake");
  assert.equal(rollWords(fr, characterSave("con", saveSaid("keep_in", "Earthquake"), "concentration")), `jet de sauvegarde de CON pour maintenir la concentration dans ${quake}`);
  assert.equal(rollWords(fr, characterSave("dex", saveSaid("fissure", "Earthquake"))), `jet de sauvegarde de DEX contre une fissure de ${quake}`);
  assert.equal(rollWords(fr, characterSave("wis", saveSaid("violet_ray", "Prismatic Spray"))), `jet de sauvegarde de SAG contre le rayon violet de ${contentName("spells", "Prismatic Spray", "fr")}`);
  // Whose it is: the owner's name as written, the thing in French.
  assert.equal(rollWords(fr, creatureSave("wis", saveSaid("against", "Sanctuary", { of: ARIA_STRUCK }))), `Goblin : jet de sauvegarde de SAG contre ${contentName("spells", "Sanctuary", "fr")} de Aria`);
  assert.equal(rollWords(fr, characterSave("dex", saveSaid("vs", actionUsed({ name: "Web" }), { of: GOBLIN_SAVES, named: true }))), `Aria : jet de sauvegarde de DEX contre ${contentName("spells", "Web", "fr")} de Goblin`);
  // The engine's own names by their ids; a GM's words and gear as written.
  assert.equal(rollWords(fr, characterSave("dex", saveSaid("vs", effectUsed("area")))), "jet de sauvegarde de DEX contre effet de zone");
  assert.equal(rollWords(fr, characterSave("dex", saveSaid("vs", effectUsed("the_effect"), { named: true }))), "Aria : jet de sauvegarde de DEX contre l’effet");
  assert.equal(rollWords(fr, characterSave("dex", saveSaid("vs", namedUsed("a gout of flame"), { named: true }))), "Aria : jet de sauvegarde de DEX contre a gout of flame");
  assert.equal(rollWords(fr, characterSave("dex", saveSaid("vs", namedUsed("Close"), { named: true }))), "Aria : jet de sauvegarde de DEX contre Close");
  assert.equal(rollWords(fr, creatureSave("dex", saveSaid("against", zoneUsed({ spell: "Caltrops" }, { mundane: true })))), "Goblin : jet de sauvegarde de DEX contre Caltrops");
  // Dice rolled at the table.
  assert.equal(rollWords(fr, atDoor(characterSave("dex", saveSaid("against", "Fireball")), true)), `jet de sauvegarde de DEX contre Boule de feu (${translate("fr", "physical", { context: "roll.dice" })})`);
});

test("a Spanish table reads a save in Spanish, with the spell by its English name", () => {
  assert.equal(rollWords(es, creatureSave("dex", saveSaid("against", "Fireball"))), "Goblin: salvación de DES contra Fireball");
  assert.equal(rollWords(es, characterSave("wis", saveSaid("against", "Hideous Laughter", { notes: ["hurt"] }))), "salvación de SAB contra Hideous Laughter (herido)");
  assert.equal(rollWords(es, characterSave("con", saveSaid("keep", null, { named: true }), "concentration")), "Aria: salvación de CON para mantener la concentración");
  assert.equal(rollWords(es, characterSave("dex", saveSaid("vs", effectUsed("the_effect"), { named: true }))), "Aria: salvación de DES contra el efecto");
  assert.equal(rollWords(es, characterSave("dex", saveSaid("vs", actionUsed({ name: "Web" }), { of: GOBLIN_SAVES, named: true }))), "Aria: salvación de DES contra Web de Goblin");
});

test("a save's every sentence is one of the engine's own by its id, and one this build does not know is said as the plainest", () => {
  assert.deepEqual(Object.keys(SAVE_WORDS).sort(), ["after_rest", "against", "asked", "at_hour", "at_midnight", "at_minute", "at_round", "at_turn", "aura", "being", "concentration", "concentration_slain", "daily", "daily_disease", "death", "end", "end_hurt", "fissure", "flash", "fortitude", "half_water", "keep", "keep_in", "keep_on", "morale", "plain", "rally", "recuperating", "rerolled", "saddle", "shot", "stay_on", "swallowed", "used_again", "violet_ray", "vs", "vs_dc", "whole", "with"]);
  // Every one has its French, its Spanish and its German, so none reads half
  // translated.
  // A save asked for by name is its ability's id alone: one slot, with no
  // word of its own to put into a language.
  for (const [id, sentence] of Object.entries(SAVE_WORDS).filter(([id]) => id !== "asked")) {
    assert.notEqual(translate("fr", sentence), sentence, `${id}, in French`);
    assert.notEqual(translate("es", sentence), sentence, `${id}, in Spanish`);
    assert.notEqual(translate("de", sentence), sentence, `${id}, in German`);
  }
  const later = { ...characterSave("dex", saveSaid("against", "Fireball")), save: { say: "a_later_way", from: spellUsed("Fireball") } };
  assert.equal(rollWords(en, later), "DEX save against Fireball");
  assert.equal(rollWords(en, { ...later, save: { say: "toString", from: spellUsed("Fireball") } }), "DEX save against Fireball");
});

test("a creature kept from the table that rolls a save, or whose effect a save is against, is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const rolled = (foe) => {
    const parts = forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), foeTarget(foe));
    return { id: "r", kind: "saving_throw", detail: rollSentence({ parts }), attacker: null, parts };
  };
  const unseen = hideNames({ roll: rolled(bandit) }, ["Bandit"], { ids: hidden, reword: seatSentences }).roll;
  assert.deepEqual(unseen.parts.save.who, { kind: "unseen" });
  // The words open with it, so it takes a capital, as its name replaced in the sentence did.
  assert.equal(unseen.detail, "Someone unseen: DEX save against Fireball");
  assert.equal(JSON.stringify(unseen).includes("bandit-1"), false, "the hidden creature's id rode the roll");
  assert.equal(JSON.stringify(unseen).includes("Bandit"), false, "the hidden creature's name rode the roll");
  assert.equal(rollCardLabel(fr, unseen, undefined), `${translate("fr", "Saving throw")} (Quelqu’un hors de vue : jet de sauvegarde de DEX contre Boule de feu)`);
  // A seen creature whose name holds the hidden one's keeps its name.
  const seen = hideNames({ roll: rolled(captain) }, ["Bandit"], { ids: hidden, reword: seatSentences }).roll;
  assert.deepEqual(seen.parts.save.who, { kind: "enemy", id: "captain-1", name: "Bandit Captain" });
  assert.equal(seen.detail, "Bandit Captain: DEX save against Fireball");
  // Whose effect it is.
  const owned = forcedSaveParts(saveParts("dex"), saveSaid("vs", actionUsed({ name: "Web" }), { of: foeTarget(bandit), named: true }), ARIA_STRUCK);
  const sent = hideNames({ roll: { id: "r", kind: "saving_throw", detail: rollSentence({ parts: owned }), attacker: null, parts: owned } }, ["Bandit"], { ids: hidden, reword: seatSentences }).roll;
  assert.deepEqual(sent.parts.save.of, { kind: "unseen" });
  assert.deepEqual(sent.parts.save.who, ARIA_STRUCK);
  assert.equal(sent.detail, "Aria: DEX save vs someone unseen's Web");
  assert.equal(JSON.stringify(sent).includes("bandit-1"), false);
  // With no name to hide (the hidden creature shares a seen one's name), its id still is.
  const byId = hideNames({ roll: rolled(bandit) }, [], { ids: hidden, reword: seatSentences }).roll;
  assert.deepEqual(byId.parts.save.who, { kind: "unseen" });
  assert.equal(byId.detail, "Someone unseen: DEX save against Fireball");
  // A payload's other `save` fields are not a roll's: a number, a word, a list stay as they are.
  const other = { save: 14, row: { save: "dex" }, more: { save: ["dex"] }, thing: { save: { ability: "dex", who: { id: "bandit-1", name: "Bandit" } } } };
  assert.deepEqual(hideNames(other, [], { ids: hidden }), other);
});

test("a save's waiting card is sent the fields that make its words, with the creatures it names by name only", () => {
  const parts = forcedSaveParts({ ...saveParts("dex"), resists: "poison" }, saveSaid("vs", actionUsed({ name: "Web" }), { of: GOBLIN_SAVES, named: true }), ARIA_STRUCK);
  const sent = wordParts(parts);
  assert.deepEqual(sent.save, { say: "vs", from: { kind: "action", name: "Web" }, of: { kind: "enemy", name: "Goblin" }, who: { kind: "sheet", name: "Aria" } });
  assert.equal(sent.resists, undefined, "what a rule reads back stays on the server");
  assert.equal(JSON.stringify(sent).includes("a-goblin"), false);
  const pending = { kind: "saving_throw", detail: rollSentence({ parts }), reason: rollSentence({ parts }), parts: sent };
  assert.equal(pendingWords(en, pending), "Aria: DEX save vs Goblin's Web");
  assert.equal(pendingWords(fr, pending), `Aria : jet de sauvegarde de DEX contre ${contentName("spells", "Web", "fr")} de Goblin`);
  // Its reason is its words again, not shown under a title that says them.
  assert.equal(pendingReason(fr, pending, true), "");
  assert.equal(cardReason({ kind: "saving_throw", parts }), "Aria: DEX save vs Goblin's Web");
});

test("what forces a save is read for a hidden creature's name as any text is, and never opens the sentence; how the save is said is an id and stays whatever a creature is called", () => {
  const hidden = new Set(["bandit-1"]);
  const sentAs = (parts, names) => hideNames({ roll: { id: "r", kind: "saving_throw", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids: hidden, reword: seatSentences }).roll;
  // A source the GM named in words that name the creature.
  const dart = characterSave("con", saveSaid("vs", namedUsed("Bandit's poisoned dart"), { named: true }));
  assert.equal(rollSentence({ parts: dart }), "Aria: CON save vs Bandit's poisoned dart");
  const sent = sentAs(dart, ["Bandit"]);
  // Lower case, as its name replaced in the old sentence read: it is in the
  // middle of the words.
  assert.equal(sent.detail, "Aria: CON save vs someone unseen's poisoned dart");
  assert.equal(sent.parts.save.from.name, "someone unseen's poisoned dart");
  assert.equal(JSON.stringify(sent).includes("Bandit"), false);
  // A source that only holds the name further in keeps its own opening.
  const trap = sentAs(characterSave("dex", saveSaid("vs", namedUsed("The Bandit's snare"), { named: true })), ["Bandit"]);
  assert.equal(trap.detail, "Aria: DEX save vs The someone unseen's snare");
  // A hidden creature called by a word the engine uses as an id: how a save
  // is said, a note's id, an ability's letters, an aim. The ids stay, and the
  // words read as they would for any other name.
  const keep = sentAs(creatureSave("con", saveSaid("keep"), "concentration"), ["Keep"]);
  assert.equal(keep.parts.save.say, "keep");
  assert.equal(keep.detail, "Goblin: CON save to keep concentrating");
  const hurt = sentAs(creatureSave("dex", saveSaid("against", "Fireball", { notes: ["hurt"] })), ["Hurt", "Dex", "Against"]);
  assert.deepEqual(hurt.parts.notes, [{ engine: "hurt" }]);
  assert.equal(hurt.parts.used.key, "dex");
  assert.equal(hurt.detail, "Goblin: DEX save against Fireball (hurt)");
  assert.equal(rollCardLabel(fr, hurt, undefined), `${translate("fr", "Saving throw")} (Goblin : jet de sauvegarde de DEX contre Boule de feu (blessé))`);
  const ray = hideNames({ roll: { id: "r", kind: "damage", detail: "Prismatic Spray (red) vs Aria", attacker: ARIA, parts: castParts("Prismatic Spray", ARIA_STRUCK, "red") } }, ["Red", "Vs"], { ids: hidden, reword: seatSentences }).roll;
  assert.deepEqual(ray.parts.notes, [{ engine: "red" }]);
  assert.equal(ray.parts.aim, "vs");
  assert.equal(ray.detail, "Prismatic Spray (red) vs Aria");
  const area = hideNames({ roll: { id: "r", kind: "saving_throw", detail: "DEX save vs area effect", attacker: null, parts: characterSave("dex", saveSaid("vs", effectUsed("area"))) } }, ["Area"], { ids: hidden, reword: seatSentences }).roll;
  assert.equal(area.parts.save.from.key, "area");
  assert.equal(rollWords(fr, area.parts), "jet de sauvegarde de DEX contre effet de zone");
  // A key made from a name is read as the name is: a spell of the table's
  // own named for a hidden creature gives it away in neither.
  const curse = sentAs(creatureSave("wis", saveSaid("against", "Bandit's Curse")), ["Bandit"]);
  assert.equal(JSON.stringify(curse).toLowerCase().includes("bandit"), false);
  // A typed note is a person's words, and is read for the name.
  const typed = hideNames({ roll: { id: "r", kind: "damage", detail: "area effect (Bandit fire) on Aria", attacker: ARIA, parts: areaParts(effectUsed("area"), [ARIA_STRUCK], damageNote("Bandit fire")) } }, ["Bandit"], { ids: hidden, reword: seatSentences }).roll;
  assert.equal(JSON.stringify(typed).includes("Bandit"), false);
  // A source whose own words open with the engine's keeps its capital.
  const own = sentAs(characterSave("con", saveSaid("vs", namedUsed("Someone unseen's snare, set by Bandit"), { named: true })), ["Bandit"]);
  assert.equal(own.detail, "Aria: CON save vs Someone unseen's snare, set by someone unseen");
  // A waiting card names creatures by name only: one that is, whole, a hidden
  // creature's name is hidden as the owner of what the save is against too.
  const card = wordParts(characterSave("dex", saveSaid("vs", actionUsed({ name: "Web" }), { of: foeTarget({ id: "bandit-1", displayName: "Bandit" }), named: true })));
  const dealt = hideNames({ pending: { kind: "saving_throw", detail: "Aria: DEX save vs Bandit's Web", reason: "Aria: DEX save vs Bandit's Web", parts: card } }, ["Bandit"], { ids: hidden, reword: seatSentences }).pending;
  assert.deepEqual(dealt.parts.save.of, { kind: "unseen" });
  assert.equal(dealt.detail, "Aria: DEX save vs someone unseen's Web");
  assert.equal(dealt.reason, "Aria: DEX save vs someone unseen's Web");
});

test("a creature's use is its own action wherever a roll says it, so its damage and the save it forces read through the same names; a character's spell reads through the spells' names alone", () => {
  // A use named for an attack of the creature attack names, and one named
  // like a weapon, which the reader of sentences looked up among the weapons.
  for (const [use, french] of [["Bite", "Morsure"], ["Net", contentName("weapons", "Net", "fr")], ["Sacred Flame", contentName("spells", "Sacred Flame", "fr")]]) {
    assert.notEqual(french, use, use);
    const damage = castParts(actionUsed({ name: use }), ARIA_STRUCK);
    const save = characterSave("dex", saveSaid("vs", actionUsed({ name: use }), { of: GOBLIN_SAVES, named: true }));
    assert.equal(rollWords(fr, damage), `${french} c/ Aria`, use);
    assert.equal(rollWords(fr, save), `Aria : jet de sauvegarde de DEX contre ${french} de Goblin`, use);
    // Where the reader of sentences put the damage's use into French (a
    // weapon's name, a spell's), the fields read the same.
    const bySentence = rollCardLabel(fr, { kind: "damage", detail: rollSentence({ parts: damage }), attacker: GOBLIN_ROLLS, parts: null }, undefined);
    if (bySentence.includes(french)) {
      assert.equal(rollCardLabel(fr, { kind: "damage", detail: rollSentence({ parts: damage }), attacker: GOBLIN_ROLLS, parts: damage }, undefined), bySentence, use);
    } else {
      assert.equal(use, "Bite");
    }
  }
  // A character's cast is a spell, read by the spells' names and no other: one
  // named like a weapon is shown as written.
  assert.equal(rollWords(fr, castParts("Net", ARIA_STRUCK)), "Net c/ Aria");
});

test("two of the family's sentences differ from the old ones, where the old ones were malformed: a cast with an empty name, and a damage type with a space in front; and a sentence made from parts is whole, where the old doors cut theirs to a length", () => {
  // The old template wrote the space in front of "vs" whatever came before it.
  assert.equal(rollAgainst("", "Goblin"), " vs Goblin");
  assert.equal(rollSentence({ parts: castParts("", foeTarget(GOBLIN)) }), "vs Goblin");
  // And a type as it was typed, between its brackets.
  assert.equal(rollOn(`Fireball (${" fire"})`, ["Aria"]), "Fireball ( fire) on Aria");
  assert.equal(rollSentence({ parts: areaParts("Fireball", [ARIA_STRUCK], damageNote(" fire")) }), "Fireball (fire) on Aria");
  // Neither door cuts a worded roll's sentence to a length: it is the one its
  // parts make, whole, where the old doors kept 120 and 200 characters.
  const long = "A".repeat(150);
  assert.equal(rollSentence({ parts: castParts(long, foeTarget(GOBLIN)) }), `${long} vs Goblin`);
});

// ---- the fourth family, its saves: the saves no cast forces ----

const WOLF = { id: "a-wolf", displayName: "Wolf" };
const WOLF_OWNS = foeTarget(WOLF);
const wolfBite = { name: "Bite" };
const STEED = keptTarget("mount", { name: "Shadowfax" });
// A pet's and a mount's save, as their doors make them: the creature is
// named in front, as a creature of the fight is.
const petSave = (ability, said) => forcedSaveParts(saveParts(ability), said, REX);
const mountSave = (ability, said) => forcedSaveParts(saveParts(ability), said, STEED);

// Each site with the sentence it wrote by hand before, built here as the
// site built it, the parts it hands its door now, and the version of the
// words they make: the third where the save is said as a cast's is, the
// fourth where it is said in a way that version did not have.
const LATER_SAVE_SITES = [
  ["enemy-hit.ts, a creature's hit on a character", `${"Aria"}: ${"con".toUpperCase()} save vs ${"Wolf"}'s ${"Bite"}`, characterSave("con", saveSaid("vs", actionUsed(wolfBite), { of: WOLF_OWNS, named: true })), CAST_WORDS_VERSION],
  ["enemy-hit-rows.ts, a creature's hit on a creature", `${"Goblin"}: ${"con".toUpperCase()} save vs ${"Wolf"}'s ${"Bite"}`, creatureSave("con", saveSaid("vs", actionUsed(wolfBite), { of: WOLF_OWNS })), CAST_WORDS_VERSION],
  ["pet-strike.ts, a creature's hit on a pet", `${"Rex"}: ${"con".toUpperCase()} save vs ${`${"Wolf"}'s ${"Bite"}`}`, petSave("con", saveSaid("vs", actionUsed(wolfBite), { of: WOLF_OWNS })), CAST_WORDS_VERSION],
  ["mount-blow.ts, a creature's hit on a mount", `${"Shadowfax"}: ${"str".toUpperCase()} save against ${"Wolf"}'s ${"Bite"}`, mountSave("str", saveSaid("against", actionUsed(wolfBite), { of: WOLF_OWNS })), CAST_WORDS_VERSION],
  ["natural-onhit.ts, a beast form's hit", `${"Goblin"}: ${"con".toUpperCase()} save vs ${"Wolf Bite"}`, creatureSave("con", saveSaid("vs", actionUsed(wolfBite, "Wolf Bite"))), CAST_WORDS_VERSION],
  ["natural-onhit.ts, a pet's hit", `${"Goblin"}: ${"con".toUpperCase()} save vs ${"Rex's Bite"}`, creatureSave("con", saveSaid("vs", actionUsed(wolfBite, "Rex's Bite"))), CAST_WORDS_VERSION],
  ["natural-onhit.ts, a weapon's rider", `${"Goblin"}: ${"con".toUpperCase()} save vs ${"Longsword"}`, creatureSave("con", saveSaid("vs", swingUsed({ weapon: "Longsword", base: "Longsword" }))), CAST_WORDS_VERSION],
  ["condition-tick.ts, a creature's save to end a condition", `${"Goblin"}: ${"wis".toUpperCase()} save to end ${"frightened"}`, creatureSave("wis", saveSaid("end", conditionUsed("frightened"))), SAVE_WORDS_VERSION],
  ["condition-tick.ts, a character's", `${"wis".toUpperCase()} save to end ${"frightened"}`, characterSave("wis", saveSaid("end", conditionUsed("frightened"))), SAVE_WORDS_VERSION],
  ["condition-tick.ts, a spell's own hold", `${"wis".toUpperCase()} save to end ${"Hideous Laughter"}`, characterSave("wis", saveSaid("end", conditionUsed("Hideous Laughter"))), SAVE_WORDS_VERSION],
  ["pet-conditions.ts, a pet's", `${"Rex"}: ${"wis".toUpperCase()} save to end ${"frightened"}`, petSave("wis", saveSaid("end", conditionUsed("frightened"))), SAVE_WORDS_VERSION],
  ["pet-tools.ts, a pet hurt under a hold", `${"Rex"}: ${"wis".toUpperCase()} save to end ${"Hideous Laughter"}, hurt`, petSave("wis", saveSaid("end_hurt", conditionUsed("Hideous Laughter"))), SAVE_WORDS_VERSION],
  ["effect-saves.ts, a creature's save to end an effect", `${"Goblin"}: ${"con".toUpperCase()} save to end ${"Curse of Weakness"}`, creatureSave("con", saveSaid("end", namedUsed("Curse of Weakness"))), SAVE_WORDS_VERSION],
  ["effect-saves.ts, a character's", `${"con".toUpperCase()} save to end ${"Curse of Weakness"}`, characterSave("con", saveSaid(true ? "end" : "plain", true ? namedUsed("Curse of Weakness") : null)), SAVE_WORDS_VERSION],
  ["effect-saves.ts, an effect nobody has noticed", `${"con".toUpperCase()} save`, characterSave("con", saveSaid(false ? "end" : "plain", false ? namedUsed("Curse of Weakness") : null)), SAVE_WORDS_VERSION],
  ["forced-save.ts, a character fighting the party whose site said no words", `${"Aria"}: ${"dex".toUpperCase()} save`, characterSave("dex", saveSaid("plain", null, { named: true })), SAVE_WORDS_VERSION],
  ["concentration.ts, a character hurt while concentrating", `CON save to keep concentration (${"Bless"})`, characterSave("con", saveSaid("keep_on", "Bless"), "concentration"), SAVE_WORDS_VERSION],
  ["enemy-damage.ts, a creature hurt while concentrating", `${"Goblin"}: concentration on ${"Bless"} (CON save${false ? ", Mage Slayer: disadvantage" : ""})`, creatureSave("con", saveSaid(false ? "concentration_slain" : "concentration", "Bless"), "concentration"), SAVE_WORDS_VERSION],
  ["enemy-damage.ts, by a Mage Slayer", `${"Goblin"}: concentration on ${"Bless"} (CON save${true ? ", Mage Slayer: disadvantage" : ""})`, creatureSave("con", saveSaid(true ? "concentration_slain" : "concentration", "Bless"), "concentration"), SAVE_WORDS_VERSION],
  ["enemy-damage.ts, Undead Fortitude", `${"Goblin"}: Undead Fortitude (CON save)`, creatureSave("con", saveSaid("fortitude")), SAVE_WORDS_VERSION],
  ["swallow.ts, a swallower hurt from inside", `${"Goblin"}: holding down what it swallowed (CON save)`, creatureSave("con", saveSaid("swallowed")), SAVE_WORDS_VERSION],
  ["ai-gate.ts, the save an AI GM's binding condition asks of a character", `${"wis".toUpperCase()} save against being ${"paralyzed"}`, characterSave("wis", saveSaid("being", conditionUsed("paralyzed"))), SAVE_WORDS_VERSION],
  ["encounter-tools-extra.ts, the same asked of a creature", `${"Goblin"}: ${"wis".toUpperCase()} save against being ${"paralyzed"}`, creatureSave("wis", saveSaid("being", conditionUsed("paralyzed"))), SAVE_WORDS_VERSION],
  ["enemy-trap.ts, a trap sprung on a creature", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"Poison Needle"}`, creatureSave("dex", saveSaid("against", trapUsed("Poison Needle"))), CAST_WORDS_VERSION],
  ["mount-thrown.ts, a rider's save to stay mounted", `${"Aria"}: DEX save to stay in the saddle`, characterSave("dex", saveSaid("saddle", null, { named: true })), SAVE_WORDS_VERSION],
  ["enemy-rider-falls.ts, a creature's", `${"Goblin"}: DEX save to stay on ${"Wolf"}`, creatureSave("dex", saveSaid("stay_on", null, { of: WOLF_OWNS })), SAVE_WORDS_VERSION],
  ["pet-zones.ts, a pet in a standing zone", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"Web"}`, petSave("dex", saveSaid("vs", zoneUsed({ spell: "Web" }, {}))), CAST_WORDS_VERSION],
  ["pet-zones.ts, a zone gear laid", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"Caltrops"}`, petSave("dex", saveSaid("vs", zoneUsed({ spell: "Caltrops" }, { mundane: true }))), CAST_WORDS_VERSION],
  ["zone-quake.ts, a pet on shaking ground", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"Earthquake"}`, petSave("dex", saveSaid("vs", "Earthquake")), CAST_WORDS_VERSION],
  ["aoe-characters.ts, a pet in an area the GM named", `${"Rex"}: ${"dex".toUpperCase()} save vs ${("a burst pipe" ?? "Fireball" ?? "Fire Breath" ?? "the area").slice(0, 120)}`, petSave("dex", saveSaid("vs", namedUsed("a burst pipe".slice(0, 120)))), CAST_WORDS_VERSION],
  ["aoe-characters.ts, in a spell's area", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"Fireball"}`, petSave("dex", saveSaid("vs", "Fireball")), CAST_WORDS_VERSION],
  ["aoe-characters.ts, in a creature's", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"Fire Breath"}`, petSave("dex", saveSaid("vs", actionUsed({ name: "Fire Breath" }))), CAST_WORDS_VERSION],
  ["aoe-characters.ts, in an area nothing names", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"the area"}`, petSave("dex", saveSaid("vs", effectUsed("the_area"))), CAST_WORDS_VERSION],
  ["pet-save.ts, a creature's use aimed at a pet", `${"Rex"}: ${"dex".toUpperCase()} save vs ${`${"Goblin"}'s ${"Web"}`}`, petSave("dex", saveSaid("vs", actionUsed({ name: "Web" }), { of: GOBLIN_SAVES })), CAST_WORDS_VERSION],
  ["pet-save.ts, a source the GM named", `${"Rex"}: ${"dex".toUpperCase()} save vs ${" a dart ".trim()}`, petSave("dex", saveSaid("vs", namedUsed("a dart"), { of: null })), CAST_WORDS_VERSION],
  ["pet-save.ts, a source nobody named", `${"Rex"}: ${"dex".toUpperCase()} save vs ${"the effect"}`, petSave("dex", saveSaid("vs", effectUsed("the_effect"), { of: null })), CAST_WORDS_VERSION],
  ["mount-area.ts, a mount in an area the GM named", `${"Shadowfax"}: DEX save vs ${"a burst pipe"}`, mountSave("dex", saveSaid("vs", namedUsed("a burst pipe"))), CAST_WORDS_VERSION],
  ["mount-area.ts, in an area nobody named", `${"Shadowfax"}: DEX save vs ${"area effect"}`, mountSave("dex", saveSaid("vs", effectUsed("area"))), CAST_WORDS_VERSION],
];

test("each save no cast forces stores the sentence its site wrote by hand before, word for word", () => {
  for (const [site, before, parts] of LATER_SAVE_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    const roll = { kind: "saving_throw", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · Saving throw (${before})`, site);
    assert.equal(rollCardLabel(en, roll, undefined), `Saving throw (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // A stat block's attack with no name still says whose it is, as its
  // sentence did: only a creature named with nothing beside it stands alone.
  assert.equal(rollSentence({ parts: characterSave("con", saveSaid("vs", actionUsed({ name: "" }), { of: WOLF_OWNS, named: true })) }), `${"Aria"}: ${"con".toUpperCase()} save vs ${"Wolf"}'s ${""}`);
  // A worded save is stored whole: the old doors kept 200 characters of a
  // pet's and a mount's, which a GM's long words for an area could pass.
  const long = "a burst pipe ".repeat(20).trim();
  assert.equal(rollSentence({ parts: mountSave("dex", saveSaid("vs", namedUsed(long))) }), `${"Shadowfax"}: DEX save vs ${long}`);
  // A character hurt under a spell's hold says the save as a creature does
  // (afflictions.ts, through the clock's door): a sentence the casts have.
  const hurt = characterSave("wis", saveSaid("against", "Hideous Laughter", { named: true, notes: ["hurt"] }));
  assert.equal(rollSentence({ parts: hurt }), `${"Aria"}: ${"wis".toUpperCase()} save against ${"Hideous Laughter"} (hurt)`);
  assert.equal(hurt.worded, CAST_WORDS_VERSION);
  // A death save names no ability; what rode it is said after it, as its
  // site joined it.
  const rode = ["Bless: +1d4", "Beacon of Hope: advantage"];
  assert.equal(rollSentence({ parts: deathSaveParts([]) }), "death save");
  assert.equal(rollSentence({ parts: deathSaveParts(rode) }), `death save${rode.length ? ` (${rode.join("; ")})` : ""}`);
  assert.equal(rollCardLabel(en, { kind: "saving_throw", detail: "death save", attacker: null, parts: deathSaveParts([]) }, "Aria"), "Aria · Saving throw (death save)");
});

test("a save no cast forces keeps what a rule reads back of it, read by its fields or by its old sentence", () => {
  for (const [site, before, parts] of LATER_SAVE_SITES) {
    const stored = { detail: before, parts };
    assert.equal(parts.used.kind, "ability", site);
    assert.equal(rollAbility(stored), parts.used.key, site);
    assert.equal(rollAbility({ detail: before, parts: null }), parts.used.key, `${site}, read as a row from before its fields`);
    assert.equal(rollKeepsConcentration(stored), /concentration/.test(before), site);
  }
  // A death save has no ability to read, by its fields as by its sentence.
  const death = deathSaveParts(["Bless: +1d4"]);
  assert.equal(death.used, undefined);
  assert.equal(rollAbility({ detail: rollSentence({ parts: death }), parts: death }), null);
  assert.equal(rollKeepsConcentration({ detail: rollSentence({ parts: death }), parts: death }), false);
  assert.deepEqual(death, { save: { say: "death" }, notes: [{ typed: "Bless: +1d4" }], worded: SAVE_WORDS_VERSION });
  assert.deepEqual(deathSaveParts([]), { save: { say: "death" }, worded: SAVE_WORDS_VERSION });
});

test("a save is the fourth version of the words only where it is said in a way the third did not have", () => {
  assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION], [1, 2, 3, 4]);
  const third = new Set(["against", "fissure", "keep", "keep_in", "violet_ray", "vs"]);
  for (const [site, , parts, version] of LATER_SAVE_SITES) {
    assert.equal(parts.worded, version, site);
    assert.equal(makesWords(parts), true, site);
    // The third version's reader says a sentence it does not know as the
    // plainest of them, and a creature named with nothing of its own as
    // "'s": such a save is made in the fourth, so that reader shows its
    // stored sentence.
    const knows = third.has(parts.save.say) && !(parts.save.of && !parts.save.from);
    assert.equal(version === CAST_WORDS_VERSION, knows, site);
    assert.equal(isLaterSave(parts.save), !knows, site);
  }
  assert.equal(isLaterSave({ say: "toString", from: spellUsed("Fireball") }), false, "an id that is no sentence of the engine's is none of the later ones");
  // A build that does not know a version shows the stored sentence.
  const end = characterSave("wis", saveSaid("end", conditionUsed("frightened")));
  assert.equal(rollCardLabel(fr, { kind: "saving_throw", detail: "WIS save to end frightened", attacker: null, parts: { ...end, worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", "Saving throw")} (WIS save to end frightened)`);
});

test("a condition a save ends or keeps off is one of the engine's own by its id, and any other name is shown as written", () => {
  assert.deepEqual([...ROLL_CONDITIONS], [...CONDITIONS], "src/lib/bestiary/kit.ts CONDITIONS");
  const catalogs = { fr: JSON.parse(readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")).messages, es: JSON.parse(readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8")).messages, de: JSON.parse(readFileSync(new URL("../src/lib/i18n/de.json", import.meta.url), "utf8")).messages };
  for (const id of ROLL_CONDITIONS) {
    assert.deepEqual(conditionUsed(id), { kind: "condition", key: id, name: id });
    assert.equal(typeof catalogs.fr[id], "string", `${id}, in French`);
    assert.equal(typeof catalogs.es[id], "string", `${id}, in Spanish`);
    assert.equal(typeof catalogs.de[id], "string", `${id}, in German`);
  }
  // Held under another case, it is still the engine's; with more than the
  // word, or under a name of the table's own, it is as it was written.
  assert.deepEqual(conditionUsed("Frightened"), { kind: "condition", key: "frightened", name: "Frightened" });
  assert.deepEqual(conditionUsed("poisoned (1 hour)"), { kind: "condition", name: "poisoned (1 hour)" });
  assert.deepEqual(conditionUsed("Hideous Laughter"), { kind: "condition", name: "Hideous Laughter" });
  const ends = (name, t) => rollWords(t, characterSave("con", saveSaid("end", conditionUsed(name))));
  assert.equal(ends("poisoned", fr), `jet de sauvegarde de CON pour mettre fin à ${translate("fr", "poisoned")}`);
  assert.equal(ends("poisoned", fr), "jet de sauvegarde de CON pour mettre fin à empoisonné");
  assert.equal(ends("Frightened", fr), "jet de sauvegarde de CON pour mettre fin à effrayé");
  assert.equal(ends("poisoned (1 hour)", fr), "jet de sauvegarde de CON pour mettre fin à poisoned (1 hour)");
  assert.equal(ends("Hideous Laughter", fr), "jet de sauvegarde de CON pour mettre fin à Hideous Laughter");
  // A key this build does not know (a newer server's row) reads as stored.
  assert.equal(rollWords(fr, characterSave("con", saveSaid("end", { kind: "condition", key: "dazed", name: "dazed" }))), "jet de sauvegarde de CON pour mettre fin à dazed");
  assert.deepEqual(trapUsed("Poison Needle"), { kind: "trap", name: "Poison Needle" });
});

test("a French table reads the saves no cast forces in French", () => {
  const [con, dex, wis] = ["CON", "DEX", "WIS"].map((code) => translate("fr", code));
  const bless = contentName("spells", "Bless", "fr");
  const morsure = contentName("actions", "Bite", "fr");
  assert.notEqual(bless, "Bless");
  assert.notEqual(morsure, "Bite");
  const read = (site) => rollWords(fr, LATER_SAVE_SITES.find(([name]) => name === site)[2]);
  assert.equal(read("enemy-hit.ts, a creature's hit on a character"), `Aria : jet de sauvegarde de ${con} contre ${morsure} de Wolf`);
  assert.equal(read("pet-strike.ts, a creature's hit on a pet"), `Rex : jet de sauvegarde de ${con} contre ${morsure} de Wolf`);
  assert.equal(read("mount-blow.ts, a creature's hit on a mount"), `Shadowfax : jet de sauvegarde de ${translate("fr", "STR")} contre ${morsure} de Wolf`);
  assert.equal(read("natural-onhit.ts, a beast form's hit"), `Goblin : jet de sauvegarde de ${con} contre Wolf ${morsure}`);
  assert.equal(read("condition-tick.ts, a creature's save to end a condition"), `Goblin : jet de sauvegarde de ${wis} pour mettre fin à effrayé`);
  assert.equal(read("condition-tick.ts, a character's"), `jet de sauvegarde de ${wis} pour mettre fin à effrayé`);
  assert.equal(read("pet-tools.ts, a pet hurt under a hold"), `Rex : jet de sauvegarde de ${wis} pour mettre fin à Hideous Laughter, blessé`);
  assert.equal(read("effect-saves.ts, an effect nobody has noticed"), `jet de sauvegarde de ${con}`);
  assert.equal(read("forced-save.ts, a character fighting the party whose site said no words"), `Aria : jet de sauvegarde de ${dex}`);
  assert.equal(read("concentration.ts, a character hurt while concentrating"), `jet de sauvegarde de ${con} pour maintenir la concentration (${bless})`);
  assert.equal(read("enemy-damage.ts, a creature hurt while concentrating"), `Goblin : concentration sur ${bless} (jet de sauvegarde de ${con})`);
  assert.equal(read("enemy-damage.ts, by a Mage Slayer"), `Goblin : concentration sur ${bless} (jet de sauvegarde de ${con}, Mage Slayer : désavantage)`);
  assert.equal(read("enemy-damage.ts, Undead Fortitude"), `Goblin : Robustesse de la non-vie (jet de sauvegarde de ${con})`);
  assert.equal(read("swallow.ts, a swallower hurt from inside"), `Goblin : garde ce qu’il a avalé (jet de sauvegarde de ${con})`);
  assert.equal(read("ai-gate.ts, the save an AI GM's binding condition asks of a character"), `jet de sauvegarde de ${wis} pour ne pas être paralysé`);
  assert.equal(read("enemy-trap.ts, a trap sprung on a creature"), `Goblin : jet de sauvegarde de ${dex} contre Poison Needle`);
  assert.equal(read("mount-thrown.ts, a rider's save to stay mounted"), `Aria : jet de sauvegarde de ${dex} pour rester en selle`);
  assert.equal(read("enemy-rider-falls.ts, a creature's"), `Goblin : jet de sauvegarde de ${dex} pour rester sur Wolf`);
  assert.equal(read("aoe-characters.ts, in an area nothing names"), `Rex : jet de sauvegarde de ${dex} contre la zone`);
  assert.equal(read("mount-area.ts, in an area nobody named"), `Shadowfax : jet de sauvegarde de ${dex} contre effet de zone`);
  assert.equal(rollWords(fr, deathSaveParts([])), "jet de sauvegarde contre la mort");
  // What rode a death save is the engine's English until the features say
  // theirs in fields: shown as written.
  assert.equal(rollWords(fr, deathSaveParts(["Bless: +1d4"])), "jet de sauvegarde contre la mort (Bless: +1d4)");
  assert.equal(saveCard(deathSaveParts([]), fr, "Aria"), `Aria · ${translate("fr", "Saving throw")} (jet de sauvegarde contre la mort)`);
});

test("a Spanish table reads the saves no cast forces in Spanish, with a spell and a creature's attack by their English names", () => {
  const [con, dex, wis] = ["CON", "DEX", "WIS"].map((code) => translate("es", code));
  const read = (site) => rollWords(es, LATER_SAVE_SITES.find(([name]) => name === site)[2]);
  assert.equal(read("enemy-hit.ts, a creature's hit on a character"), `Aria: salvación de ${con} contra Bite de Wolf`);
  assert.equal(read("condition-tick.ts, a character's"), `salvación de ${wis} para terminar asustado`);
  assert.equal(read("pet-tools.ts, a pet hurt under a hold"), `Rex: salvación de ${wis} para terminar Hideous Laughter, herido`);
  assert.equal(read("concentration.ts, a character hurt while concentrating"), `salvación de ${con} para mantener la concentración (Bless)`);
  assert.equal(read("enemy-damage.ts, by a Mage Slayer"), `Goblin: concentración en Bless (salvación de ${con}, Mage Slayer: desventaja)`);
  assert.equal(read("enemy-damage.ts, Undead Fortitude"), `Goblin: Fortaleza de muerto viviente (salvación de ${con})`);
  assert.equal(read("swallow.ts, a swallower hurt from inside"), `Goblin: retiene lo que tragó (salvación de ${con})`);
  assert.equal(read("ai-gate.ts, the save an AI GM's binding condition asks of a character"), `salvación de ${wis} para no quedar paralizado`);
  assert.equal(read("mount-thrown.ts, a rider's save to stay mounted"), `Aria: salvación de ${dex} para mantenerse en la silla`);
  assert.equal(read("enemy-rider-falls.ts, a creature's"), `Goblin: salvación de ${dex} para mantenerse sobre Wolf`);
  assert.equal(read("aoe-characters.ts, in an area nothing names"), `Rex: salvación de ${dex} contra el área`);
  assert.equal(rollWords(es, deathSaveParts([])), "tirada de salvación contra muerte");
});

test("a creature kept from the table that a save no cast forces names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const sent = (parts) => hideNames({ roll: { id: "r", kind: "saving_throw", detail: rollSentence({ parts }), attacker: null, parts } }, ["Bandit"], { ids: hidden, reword: seatSentences }).roll;
  // Whose hit it is: the hidden creature's, and a seen one whose name holds its name.
  const bitten = (by) => sent(forcedSaveParts(saveParts("con"), saveSaid("vs", actionUsed(wolfBite), { of: foeTarget(by), named: true }), ARIA_STRUCK));
  assert.deepEqual(bitten(bandit).parts.save.of, { kind: "unseen" });
  assert.equal(bitten(bandit).detail, "Aria: CON save vs someone unseen's Bite");
  assert.equal(JSON.stringify(bitten(bandit)).includes("bandit-1"), false, "the hidden creature's id rode the roll");
  assert.equal(JSON.stringify(bitten(bandit)).includes("Bandit"), false, "the hidden creature's name rode the roll");
  assert.equal(bitten(captain).detail, "Aria: CON save vs Bandit Captain's Bite");
  assert.equal(rollCardLabel(fr, bitten(bandit), "Aria"), `Aria · ${translate("fr", "Saving throw")} (Aria : jet de sauvegarde de CON contre ${contentName("actions", "Bite", "fr")} de quelqu’un hors de vue)`);
  // A pet's and a mount's save against it.
  assert.equal(sent(petSave("con", saveSaid("vs", actionUsed(wolfBite), { of: foeTarget(bandit) }))).detail, "Rex: CON save vs someone unseen's Bite");
  assert.equal(sent(mountSave("str", saveSaid("against", actionUsed(wolfBite), { of: foeTarget(bandit) }))).detail, "Shadowfax: STR save against someone unseen's Bite");
  // The mount a rider saves to stay on, named with nothing of its own; and the rider.
  const rides = (rider, mount) => sent(forcedSaveParts(saveParts("dex"), saveSaid("stay_on", null, { of: foeTarget(mount) }), foeTarget(rider)));
  assert.deepEqual(rides(captain, bandit).parts.save.of, { kind: "unseen" });
  assert.equal(rides(captain, bandit).detail, "Bandit Captain: DEX save to stay on someone unseen");
  assert.equal(rides(bandit, captain).detail, "Someone unseen: DEX save to stay on Bandit Captain");
  assert.equal(rollCardLabel(fr, rides(captain, bandit), undefined), `${translate("fr", "Saving throw")} (Bandit Captain : jet de sauvegarde de DEX pour rester sur quelqu’un hors de vue)`);
  // A hidden creature that rolls one of the later sentences.
  const fortitude = sent(forcedSaveParts(saveParts("con"), saveSaid("fortitude"), foeTarget(bandit)));
  assert.equal(fortitude.detail, "Someone unseen: Undead Fortitude (CON save)");
  // A trap or a hazard a GM named after it is read as any text is, and never
  // opens the sentence.
  const snare = sent(creatureSave("dex", saveSaid("against", trapUsed("Bandit's snare"))));
  assert.equal(snare.detail, "Goblin: DEX save against someone unseen's snare");
  assert.equal(snare.parts.save.from.name, "someone unseen's snare");
  // A condition's id stays whatever a creature is called: with a creature
  // named "Prone" kept from the table, the save still ends "prone".
  const ends = characterSave("dex", saveSaid("end", conditionUsed("prone")));
  const prone = hideNames({ roll: { id: "r", kind: "saving_throw", detail: rollSentence({ parts: ends }), attacker: null, parts: ends } }, ["Prone"], { ids: new Set(["prone-1"]), reword: seatSentences }).roll;
  assert.deepEqual(prone.parts.save, { say: "end", from: { kind: "condition", key: "prone", name: "prone" } });
  assert.equal(prone.detail, "DEX save to end prone");
  assert.equal(rollWords(fr, prone.parts), `jet de sauvegarde de DEX pour mettre fin à ${translate("fr", "prone")}`);
  // One held under a name of the table's own is text, read as any is.
  const held = characterSave("wis", saveSaid("end", conditionUsed("Bandit's grip")));
  assert.equal(sent(held).detail, "WIS save to end someone unseen's grip");
  // What rode a death save is text, read as any is.
  assert.equal(sent(deathSaveParts(["Bandit's curse: disadvantage"])).detail, "death save (someone unseen's curse: disadvantage)");
});

test("the waiting card of a save no cast forces is sent the fields that make its words", () => {
  const kept = forcedSaveParts({ ...saveParts("con", "concentration"), resists: "poison" }, saveSaid("keep_on", "Bless"), null);
  const sent = wordParts(kept);
  assert.deepEqual(sent, { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "keep_on", from: { kind: "spell", key: "bless", name: "Bless" } }, worded: SAVE_WORDS_VERSION });
  const pending = { kind: "saving_throw", detail: rollSentence({ parts: kept }), reason: rollSentence({ parts: kept }), parts: sent };
  assert.equal(pendingWords(en, pending), "CON save to keep concentration (Bless)");
  assert.equal(pendingWords(fr, pending), `jet de sauvegarde de CON pour maintenir la concentration (${contentName("spells", "Bless", "fr")})`);
  assert.equal(pendingReason(fr, pending, true), "");
  const death = deathSaveParts([]);
  const dying = { kind: "saving_throw", detail: "death save", reason: "death save", parts: wordParts(death) };
  assert.deepEqual(dying.parts, { save: { say: "death" }, worded: SAVE_WORDS_VERSION });
  assert.equal(pendingWords(fr, dying), "jet de sauvegarde contre la mort");
  // A rider's save names the mount by name only.
  const rides = forcedSaveParts(saveParts("dex"), saveSaid("stay_on", null, { of: WOLF_OWNS }), GOBLIN_SAVES);
  assert.deepEqual(wordParts(rides).save, { say: "stay_on", of: { kind: "enemy", name: "Wolf" }, who: { kind: "enemy", name: "Goblin" } });
});

// ---- the fourth family, its checks: the checks a tool rolls inside itself ----

const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const BORIN = sheetTarget({ id: "borin", name: "Borin" });
// A character's check goes through one helper (contest-roll.ts
// rollCharacterCheck), which wrote the resolver's id after the site's words
// and kept 120 characters of the whole.
const viaHelper = (words, id) => `${words}: ${id}`.slice(0, 120);
const characterCheck = (check, said) => saidCheckParts(checkParts(check), said, said.named ? ARIA_STRUCK : null, true);
// A creature's is recorded by its site, with the creature named in front.
const creatureCheck = (check, said) => foeCheckParts(GOBLIN, check, said);
const checkKind = (parts) => (parts.used?.kind === "ability" ? "ability_check" : "skill_check");
const improvised = (check) => ("skill" in check ? "Athletics" : ABILITY_NAMES[check.ability]);

// Each site with the sentence it wrote by hand before, built here as the
// site built it, and the parts it hands its door now.
const CHECK_SITES = [
  ["combat-actions.ts, hiding", viaHelper(`${"Aria"}: Stealth to hide`, "stealth"), characterCheck({ skill: "stealth" }, checkSaid("hide", { named: true }))],
  ["combat-actions.ts, a grapple", viaHelper(`${"Aria"}: Athletics to ${"grapple"} ${"Goblin"}`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("grapple", { of: GOBLIN_SAVES, named: true }))],
  ["combat-actions.ts, a shove", viaHelper(`${"Aria"}: Athletics to ${"shove"} ${"Goblin"}`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("shove", { of: GOBLIN_SAVES, named: true }))],
  ["combat-actions.ts, a shove rolled again", viaHelper(`${"Aria"}: Athletics to ${"shove"} ${"Goblin"}, rolled again`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("shove", { of: GOBLIN_SAVES, named: true, again: true }))],
  ["combat-actions.ts, a grapple rolled again", viaHelper(`${"Aria"}: Athletics to ${"grapple"} ${"Goblin"}, rolled again`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("grapple", { of: GOBLIN_SAVES, named: true, again: true }))],
  ["combat-actions.ts, the creature's side of a grapple", `${"Goblin"}: contest against the ${"grapple"}`, creatureCheck({}, checkSaid("against_grapple"))],
  ["combat-actions.ts, the creature's side of a shove", `${"Goblin"}: contest against the ${"shove"}`, creatureCheck({}, checkSaid("against_shove"))],
  ["combat-actions.ts, the creature's side rolled again", `${"Goblin"}: contest against the ${"shove"}, rolled again`, creatureCheck({}, checkSaid("against_shove", { again: true }))],
  ["action-common.ts, a character fighting the party on that side", viaHelper(`${"Aria"}: contest against the ${"shove"}`, "acrobatics"), characterCheck({ skill: "acrobatics" }, namedCheck(checkSaid("against_shove")))],
  ["grapple.ts, an escape against a creature's printed number", viaHelper(`${"Aria"}: ${"acrobatics"} to escape ${"Goblin"}'s grapple (DC ${13})`, "acrobatics"), characterCheck({ skill: "acrobatics" }, checkSaid("escape_from", { of: GOBLIN_SAVES, dc: 13, named: true }))],
  ["grapple.ts, an escape in a contest", viaHelper(`${"Aria"}: ${"athletics"} to escape the grapple`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("escape", { named: true }))],
  ["grapple.ts, an escape rolled again", viaHelper(`${"Aria"}: ${"athletics"} to escape the grapple, rolled again`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("escape", { named: true, again: true }))],
  ["grapple.ts, a character holding on", viaHelper(`${"Aria"}: Athletics to hold the grapple`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("hold", { named: true }))],
  ["grapple.ts, a creature holding on", `${"Goblin"}: Athletics to hold the grapple`, creatureCheck({ skill: "athletics" }, checkSaid("hold"))],
  ["grapple.ts, a creature holding on, rolled again", `${"Goblin"}: Athletics to hold the grapple, rolled again`, creatureCheck({ skill: "athletics" }, checkSaid("hold", { again: true }))],
  ["grapple.ts, a creature's own escape", `${"Goblin"}: escape the grapple`, creatureCheck({}, checkSaid("escape_grapple"))],
  ["grappler-pin.ts, a pin", viaHelper(`${"Aria"}: Athletics to pin ${"Goblin"}`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("pin", { of: GOBLIN_SAVES, named: true }))],
  ["grappler-pin.ts, a pin rolled again", viaHelper(`${"Aria"}: Athletics to pin ${"Goblin"}, rolled again`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("pin", { of: GOBLIN_SAVES, named: true, again: true }))],
  ["grappler-pin.ts, the creature's side", `${"Goblin"}: contest against the pin`, creatureCheck({}, checkSaid("against_pin"))],
  ["grappler-pin.ts, the creature's side rolled again", `${"Goblin"}: contest against the pin, rolled again`, creatureCheck({}, checkSaid("against_pin", { again: true }))],
  ["improvise.ts, by a skill", viaHelper(`${"Aria"}: ${improvised({ skill: "athletics" })} to improvise`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("improvise", { named: true }))],
  ["improvise.ts, by a bare ability", viaHelper(`${"Aria"}: ${improvised({ ability: "str" })} to improvise`, "str"), characterCheck({ ability: "str" }, checkSaid("improvise", { named: true }))],
  ["improvise.ts, against a creature", viaHelper(`${"Aria"}: ${improvised({ skill: "athletics" })} to improvise against ${"Goblin"}`, "athletics"), characterCheck({ skill: "athletics" }, checkSaid("improvise_against", { of: GOBLIN_SAVES, named: true }))],
  ["jump-move.ts, landing a jump", viaHelper(`${"Aria"}: Acrobatics to land the jump (DC 10)`, "acrobatics"), characterCheck({ skill: "acrobatics" }, checkSaid("land_jump", { dc: 10, named: true }))],
  ["manacles.ts, picking the lock on another character", viaHelper(`${"Aria"}: DEX check with thieves' tools to pick the manacles on ${"Borin"}`, "dex"), characterCheck({ ability: "dex" }, checkSaid("pick_manacles", { of: BORIN, named: true }))],
  ["manacles.ts, picking the lock on a creature", viaHelper(`${"Aria"}: DEX check with thieves' tools to pick the manacles on ${"Goblin"}`, "dex"), characterCheck({ ability: "dex" }, checkSaid("pick_manacles", { of: GOBLIN_SAVES, named: true }))],
  ["manacles.ts, slipping out", viaHelper(`${"Aria"}: ${"dex".toUpperCase()} check to ${"slip"} the manacles`, "dex"), characterCheck({ ability: "dex" }, checkSaid("slip_manacles", { named: true }))],
  ["manacles.ts, breaking them", viaHelper(`${"Aria"}: ${"str".toUpperCase()} check to ${"break"} the manacles`, "str"), characterCheck({ ability: "str" }, checkSaid("break_manacles", { named: true }))],
  ["manacles.ts, a creature breaking them", `${"Goblin"}: ${"str".toUpperCase()} check to ${"break"} the manacles`, creatureCheck({ ability: "str" }, checkSaid("break_manacles"))],
  ["manacles.ts, a creature slipping out", `${"Goblin"}: ${"dex".toUpperCase()} check to ${"slip"} the manacles`, creatureCheck({ ability: "dex" }, checkSaid("slip_manacles"))],
  ["net-hold.ts, a character in a net", viaHelper(`${"Aria"}: STR check to break free of the net`, "str"), characterCheck({ ability: "str" }, checkSaid("net", { named: true }))],
  ["net-hold.ts, a creature in a net", `${"Goblin"}: STR check to break free of the net`, creatureCheck({ ability: "str" }, checkSaid("net"))],
  ["trap-escape.ts, a character a trap holds", viaHelper(`${"Aria"}: ${"str".toUpperCase()} check to break free of the ${"Bear Trap"}`, "str"), characterCheck({ ability: "str" }, checkSaid("break_free_the", { from: trapUsed("Bear Trap"), named: true }))],
  ["enemy-trap.ts, a creature a trap holds", `${"Goblin"}: ${"str".toUpperCase()} check to break free of the ${"Bear Trap"}`, creatureCheck({ ability: "str" }, checkSaid("break_free_the", { from: trapUsed("Bear Trap") }))],
  ["enemy-trap.ts, a character fighting the party a trap holds", viaHelper(`${"Aria"}: ${"dex".toUpperCase()} check to break free of the ${"Bear Trap"}`, "dex"), characterCheck({ ability: "dex" }, namedCheck(checkSaid("break_free_the", { from: trapUsed("Bear Trap") })))],
  ["creature-hold.ts, a character a creature's hold restrains", viaHelper(`${"Aria"}: ${"str".toUpperCase()} check to break free of the ${"webbing"}`, "str"), characterCheck({ ability: "str" }, checkSaid("break_free_the", { from: namedUsed("webbing"), named: true }))],
  ["creature-hold.ts, a creature it restrains", `${"Goblin"}: ${"str".toUpperCase()} check to break free of the ${"webbing"}`, creatureCheck({ ability: "str" }, checkSaid("break_free_the", { from: namedUsed("webbing") }))],
  ["spell-escape.ts, a character a spell holds", viaHelper(`${"Aria"}: ${"str".toUpperCase()} check to break free of ${"Web"}`, "str"), characterCheck({ ability: "str" }, checkSaid("break_free", { from: "Web", named: true }))],
  ["spell-escape.ts, a creature a spell holds", `${"Goblin"}: breaking free of ${"Web"}`, creatureCheck({}, checkSaid("breaking_free", { from: "Web" }))],
  ["gear-weapon-hit.ts, a character putting out the flames", viaHelper(`${"Aria"}: DEX check to put out the alchemist's fire (DC ${10})`, "dex"), characterCheck({ ability: "dex" }, checkSaid("put_out", { dc: 10, named: true }))],
  ["gear-weapon-hit.ts, a creature putting them out", `${"Goblin"}: DEX check to put out the alchemist's fire (DC ${10})`, creatureCheck({ ability: "dex" }, checkSaid("put_out", { dc: 10 }))],
  ["object-actions.ts, a search by Perception", viaHelper(`${"Aria"}: Search (${true ? "Perception" : "Investigation"})`, "perception"), characterCheck({ skill: "perception" }, checkSaid("search", { named: true }))],
  ["object-actions.ts, a search by Investigation", viaHelper(`${"Aria"}: Search (${false ? "Perception" : "Investigation"})`, "investigation"), characterCheck({ skill: "investigation" }, checkSaid("search", { named: true }))],
  ["sword-wounding.ts, closing a creature's wounds", viaHelper(`${"Aria"}: Medicine to close ${"Goblin"}'s wounds`, "medicine"), characterCheck({ skill: "medicine" }, checkSaid("close_wounds", { of: GOBLIN_SAVES, named: true }))],
  ["reaction-spells.ts, a character's Counterspell", viaHelper(`${"Aria"}: Counterspell against ${"Fireball"}`, "int"), characterCheck({ ability: "int" }, checkSaid("counterspell", { from: "Fireball", named: true }))],
  ["enemy-reactions.ts, a creature's Counterspell", `${"Goblin"}: Counterspell against ${"Fireball"} (${"int".toUpperCase()} check, DC ${13})`, creatureCheck({ ability: "int" }, checkSaid("counterspell_dc", { from: "Fireball", dc: 13 }))],
  ["dispel.ts, the check to dispel a spell", viaHelper(`Check to dispel ${"Bless"}`, "wis"), characterCheck({ ability: "wis" }, checkSaid("dispel", { from: "Bless" }))],
  ["roll-gates.ts, a character's side of a contest, by a skill", viaHelper(`${"Aria"}: ${"Insight"} (contest)`, "insight"), characterCheck({ skill: "insight" }, checkSaid(true ? "contest" : "contest_ability", { named: true }))],
  ["roll-gates.ts, the same by a bare ability", viaHelper(`${"Aria"}: ${"str".toUpperCase()} (contest)`, "str"), characterCheck({ ability: "str" }, checkSaid(false ? "contest" : "contest_ability", { named: true }))],
  ["roll-gates.ts, a creature's side, by a skill", `${"Goblin"}: ${"Sleight of Hand"} (contest)`.slice(0, 200), saidCheckParts(checkParts({ skill: "sleight_of_hand" }), checkSaid("contest"), { kind: "enemy", id: GOBLIN.id, name: GOBLIN.displayName })],
  ["roll-gates.ts, a creature's side, by a bare ability", `${"Goblin"}: ${"str".toUpperCase()} (contest)`.slice(0, 200), saidCheckParts(checkParts({ ability: "str" }), checkSaid("contest_ability"), { kind: "enemy", id: GOBLIN.id, name: GOBLIN.displayName })],
  ["roll-gates.ts, a monster named out of a fight", `${"Owlbear"}: ${"Perception"} (contest)`.slice(0, 200), saidCheckParts(checkParts({ skill: "perception" }), checkSaid("contest"), { kind: "enemy", name: "Owlbear" })],
  ["scene-tools.ts, a scene's check by a bare ability, with no approach", viaHelper(`${"Storm the gate"}${""}`.slice(0, 80), "wis"), characterCheck({ ability: "wis" }, checkSaid("named", { from: namedUsed(`${"Storm the gate"}${""}`.slice(0, 80)) }))],
  ["scene-tools.ts, a scene's check under the GM's own title", viaHelper(`${"Storm the gate"}${" (through the sewers)"}`.slice(0, 80), "sleight_of_hand"), characterCheck({ skill: "sleight_of_hand" }, checkSaid("named", { from: namedUsed(`${"Storm the gate"}${" (through the sewers)"}`.slice(0, 80)) }))],
];

test("each check a tool rolls stores the sentence its site wrote by hand before, word for word", () => {
  assert.equal(CHECK_SITES.length, 54);
  for (const [site, before, parts] of CHECK_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    const kind = checkKind(parts);
    const label = kind === "ability_check" ? "Ability check" : "Skill check";
    const roll = { kind, detail: rollSentence({ parts }), attacker: null, parts };
    // A card shows a skill's id with its underscores as spaces, as it did.
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · ${label} (${before.replaceAll("_", " ")})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // Every sentence of the fifth version is held by a site above; the ones
  // added since are held by the sites of the rolls asked for by name, of a
  // feature's checks and of the checks the world asks for, below.
  const said = new Set(CHECK_SITES.map(([, , parts]) => parts.check.say));
  assert.deepEqual(Object.keys(CHECK_WORDS).filter((id) => !isLaterCheck({ say: id }) && !isFeatureCheck({ say: id }) && !isWorldCheck({ say: id }) && !said.has(id)), []);
  // A skill the list does not have (the helper's fallback for an unknown
  // skill) is said as it was handed, and its id is what was handed too.
  assert.equal(rollSentence({ parts: characterCheck({ skill: "lockpicking" }, checkSaid("improvise", { named: true })) }), viaHelper(`${"Aria"}: ${"lockpicking"} to improvise`, "lockpicking"));
  // A worded check is stored whole: the helper kept 120 characters.
  const long = "A long title for a scene ".repeat(6).trim();
  assert.equal(rollSentence({ parts: characterCheck({ skill: "stealth" }, checkSaid("named", { from: namedUsed(long) })) }), `${long}: stealth`);
  // And a creature's: the GM's dice and a contest's other side kept 200.
  const hold = "webbing ".repeat(30).trim();
  assert.equal(rollSentence({ parts: creatureCheck({ ability: "str" }, checkSaid("break_free_the", { from: namedUsed(hold) })) }), `${"Goblin"}: STR check to break free of the ${hold}`);
  assert.ok(`${"Goblin"}: STR check to break free of the ${hold}`.length > 200);
});

test("a check a tool rolls keeps what a rule reads back of it, read by its fields or by its old sentence", () => {
  for (const [site, before, parts] of CHECK_SITES) {
    const stored = { detail: before, parts };
    const used = parts.used;
    assert.equal(rollSkill(stored), used?.kind === "skill" ? used.key : null, site);
    assert.equal(rollAbility(stored), used?.kind === "ability" ? used.key : null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(parts.purpose, undefined, site);
  }
  // What the resolver says of a character's check is kept whole beside the
  // check's words: its skill, as the door stored it before.
  assert.deepEqual(characterCheck({ skill: "stealth" }, checkSaid("hide", { named: true })), { used: { kind: "skill", key: "stealth", name: "Stealth" }, check: { say: "hide", who: ARIA_STRUCK, tail: true }, worded: CHECK_WORDS_VERSION });
  // A creature's side that takes the better of two skills names neither.
  assert.deepEqual(creatureCheck({}, checkSaid("against_shove")), { check: { say: "against_shove", who: GOBLIN_SAVES }, worded: CHECK_WORDS_VERSION });
  assert.deepEqual(creatureCheck({ ability: "str" }, checkSaid("net")), { used: { kind: "ability", key: "str", name: "Strength" }, check: { say: "net", who: GOBLIN_SAVES }, worded: CHECK_WORDS_VERSION });
});

test("every check a tool rolls is the fifth version of the words, which no earlier reader has", () => {
  assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION], [1, 2, 3, 4, 5]);
  for (const [site, , parts] of CHECK_SITES) {
    assert.equal(parts.worded, CHECK_WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
  }
  // A build that does not know a version shows the stored sentence.
  const hide = characterCheck({ skill: "stealth" }, checkSaid("hide", { named: true }));
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: "Aria: Stealth to hide: stealth", attacker: null, parts: { ...hide, worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria: Stealth to hide: stealth)`);
  // A sentence this build does not know (a newer server's row) is said as
  // the check's name, with what the fields say around it.
  assert.equal(rollWords(en, { ...hide, check: { ...hide.check, say: "vault" } }), "Aria: Stealth: stealth");
});

test("a French table reads the checks a tool rolls in French, a skill by the name a French sheet shows", () => {
  const SKILLS = JSON.parse(readFileSync(new URL("../src/lib/srd/skills.json", import.meta.url), "utf8")).skills;
  const skill = (id) => SKILLS.find((entry) => entry.id === id).fr;
  for (const entry of SKILLS) {
    assert.equal(typeof entry.fr, "string", `${entry.id} has a French name`);
  }
  const [str, dex, int, wis] = ["STR", "DEX", "INT", "WIS"].map((code) => translate("fr", code));
  const web = contentName("spells", "Web", "fr");
  const fireball = contentName("spells", "Fireball", "fr");
  assert.notEqual(web, "Web");
  const read = (site) => rollWords(fr, CHECK_SITES.find(([name]) => name === site)[2]);
  assert.equal(read("combat-actions.ts, hiding"), `Aria : ${skill("stealth")} pour se cacher : ${skill("stealth")}`);
  assert.equal(read("combat-actions.ts, a shove"), `Aria : ${skill("athletics")} pour bousculer Goblin : ${skill("athletics")}`);
  assert.equal(read("combat-actions.ts, a shove rolled again"), `Aria : ${skill("athletics")} pour bousculer Goblin, relancé : ${skill("athletics")}`);
  assert.equal(read("combat-actions.ts, the creature's side of a grapple"), "Goblin : test opposé à l’empoignade");
  assert.equal(read("grapple.ts, an escape against a creature's printed number"), `Aria : ${skill("acrobatics")} pour se libérer de l’empoignade de Goblin (DD 13) : ${skill("acrobatics")}`);
  assert.equal(read("grapple.ts, a creature holding on, rolled again"), `Goblin : ${skill("athletics")} pour maintenir l’empoignade, relancé`);
  assert.equal(read("grapple.ts, a creature's own escape"), "Goblin : se libérer de l’empoignade");
  assert.equal(read("grappler-pin.ts, a pin"), `Aria : ${skill("athletics")} pour immobiliser Goblin : ${skill("athletics")}`);
  assert.equal(read("improvise.ts, by a bare ability"), `Aria : ${translate("fr", "Strength")} pour improviser : ${str}`);
  assert.equal(read("jump-move.ts, landing a jump"), `Aria : ${skill("acrobatics")} pour réussir la réception du saut (DD 10) : ${skill("acrobatics")}`);
  assert.equal(read("manacles.ts, picking the lock on another character"), `Aria : test de ${dex} avec des outils de voleur pour crocheter les menottes de Borin : ${dex}`);
  assert.equal(read("manacles.ts, a creature breaking them"), `Goblin : test de ${str} pour briser les menottes`);
  assert.equal(read("net-hold.ts, a creature in a net"), `Goblin : test de ${str} pour se libérer du filet`);
  assert.equal(read("enemy-trap.ts, a creature a trap holds"), `Goblin : test de ${str} pour se libérer de Bear Trap`);
  assert.equal(read("spell-escape.ts, a character a spell holds"), `Aria : test de ${str} pour se libérer de ${web} : ${str}`);
  assert.equal(read("spell-escape.ts, a creature a spell holds"), `Goblin : se libérer de ${web}`);
  assert.equal(read("gear-weapon-hit.ts, a creature putting them out"), `Goblin : test de ${dex} pour éteindre le feu grégeois (DD 10)`);
  assert.equal(read("object-actions.ts, a search by Investigation"), `Aria : Chercher (${skill("investigation")}) : ${skill("investigation")}`);
  assert.equal(read("sword-wounding.ts, closing a creature's wounds"), `Aria : ${skill("medicine")} pour refermer les plaies de Goblin : ${skill("medicine")}`);
  assert.equal(read("reaction-spells.ts, a character's Counterspell"), `Aria : Contresort contre ${fireball} : ${int}`);
  assert.equal(read("enemy-reactions.ts, a creature's Counterspell"), `Goblin : Contresort contre ${fireball} (test de ${int}, DD 13)`);
  assert.equal(read("dispel.ts, the check to dispel a spell"), `Test pour dissiper ${contentName("spells", "Bless", "fr")} : ${wis}`);
  assert.equal(read("roll-gates.ts, a creature's side, by a skill"), `Goblin : ${skill("sleight_of_hand")} (test opposé)`);
  assert.equal(read("roll-gates.ts, a creature's side, by a bare ability"), `Goblin : ${str} (test opposé)`);
  // A GM's own words are shown as written; only the skill after them is not.
  assert.equal(read("scene-tools.ts, a scene's check under the GM's own title"), `Storm the gate (through the sewers) : ${skill("sleight_of_hand")}`);
  // The card: French has no underscores to turn into spaces, and none is lost.
  const hide = CHECK_SITES[0][2];
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: rollSentence({ parts: hide }), attacker: null, parts: hide }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria : ${skill("stealth")} pour se cacher : ${skill("stealth")})`);
  // Dice rolled at the table.
  assert.equal(rollWords(fr, atDoor(hide, true)), `Aria : ${skill("stealth")} pour se cacher : ${skill("stealth")} (${translate("fr", "physical", { context: "roll.dice" })})`);
});

test("a Spanish table reads the checks a tool rolls in Spanish, with a skill and a spell by their English names", () => {
  const [str, dex, int] = ["STR", "DEX", "INT"].map((code) => translate("es", code));
  const read = (site) => rollWords(es, CHECK_SITES.find(([name]) => name === site)[2]);
  assert.equal(read("combat-actions.ts, hiding"), "Aria: Stealth para esconderse: Stealth");
  assert.equal(read("combat-actions.ts, a shove rolled again"), "Aria: Athletics para empujar a Goblin, repetida: Athletics");
  assert.equal(read("combat-actions.ts, the creature's side of a shove"), "Goblin: prueba enfrentada contra el empujón");
  assert.equal(read("grapple.ts, an escape against a creature's printed number"), "Aria: Acrobatics para zafarse del agarre de Goblin (CD 13): Acrobatics");
  assert.equal(read("improvise.ts, by a bare ability"), `Aria: ${translate("es", "Strength")} para improvisar: ${str}`);
  assert.equal(read("manacles.ts, picking the lock on another character"), `Aria: prueba de ${dex} con herramientas de ladrón para abrir los grilletes de Borin: ${dex}`);
  assert.equal(read("net-hold.ts, a creature in a net"), `Goblin: prueba de ${str} para liberarse de la red`);
  assert.equal(read("spell-escape.ts, a creature a spell holds"), "Goblin: liberarse de Web");
  assert.equal(read("enemy-reactions.ts, a creature's Counterspell"), `Goblin: Contrahechizo contra Fireball (prueba de ${int}, CD 13)`);
  assert.equal(read("roll-gates.ts, a creature's side, by a skill"), "Goblin: Sleight of Hand (prueba enfrentada)");
});

test("every sentence a check says has its line in French and in Spanish", () => {
  const catalogs = { fr: JSON.parse(readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")).messages, es: JSON.parse(readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8")).messages };
  // A GM's own words are no sentence of the engine's, and have no line; nor
  // has a sentence that is one slot alone (a roll asked for by name, said by
  // its id; a check a feature rolls under its own name), which has no word of
  // its own to put into a language.
  const slotAlone = (sentence) => /^\{[a-z]+\}$/.test(sentence);
  const sentences = [...Object.values(CHECK_WORDS).filter((sentence) => !slotAlone(sentence)), "{words}, rolled again", "{words}: {id}"];
  assert.deepEqual(Object.entries(CHECK_WORDS).filter(([, sentence]) => slotAlone(sentence)).map(([id]) => id), ["named", "asked", "feature"]);
  assert.equal(CHECK_WORDS.named, "{source}");
  assert.equal(CHECK_WORDS.asked, "{id}");
  assert.equal(CHECK_WORDS.feature, "{source}");
  for (const sentence of sentences) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[sentence];
      assert.equal(typeof line, "string", `${sentence}, in ${locale}`);
      // Each slot the English has is in the line, and no other.
      const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
      assert.deepEqual(slots(line), slots(sentence), `${sentence}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a check names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: checkKind(parts), detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  // Whom a shove is against: the hidden creature, and a seen one whose name
  // holds its name.
  const shoves = (foe) => sent(characterCheck({ skill: "athletics" }, checkSaid("shove", { of: foeTarget(foe), named: true })));
  assert.deepEqual(shoves(bandit).parts.check.of, { kind: "unseen" });
  assert.equal(shoves(bandit).detail, "Aria: Athletics to shove someone unseen: athletics");
  assert.equal(JSON.stringify(shoves(bandit)).includes("bandit-1"), false, "the hidden creature's id rode the roll");
  assert.equal(JSON.stringify(shoves(bandit)).includes("Bandit"), false, "the hidden creature's name rode the roll");
  assert.equal(shoves(captain).detail, "Aria: Athletics to shove Bandit Captain: athletics");
  assert.deepEqual(shoves(captain).parts.check.of, foeTarget(captain));
  assert.equal(rollCardLabel(fr, shoves(bandit), "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria : Athlétisme pour bousculer quelqu’un hors de vue : Athlétisme)`);
  // Whose grapple a character escapes.
  const escapes = (foe) => sent(characterCheck({ skill: "athletics" }, checkSaid("escape_from", { of: foeTarget(foe), dc: 13, named: true })));
  assert.equal(escapes(bandit).detail, "Aria: athletics to escape someone unseen's grapple (DC 13): athletics");
  assert.equal(escapes(captain).detail, "Aria: athletics to escape Bandit Captain's grapple (DC 13): athletics");
  // A hidden creature that rolls: it opens the sentence.
  const strains = (foe) => sent(foeCheckParts(foe, { ability: "str" }, checkSaid("net")));
  assert.deepEqual(strains(bandit).parts.check.who, { kind: "unseen" });
  assert.equal(strains(bandit).detail, "Someone unseen: STR check to break free of the net");
  assert.equal(JSON.stringify(strains(bandit)).includes("bandit-1"), false);
  assert.equal(strains(captain).detail, "Bandit Captain: STR check to break free of the net");
  assert.equal(rollCardLabel(fr, strains(bandit), undefined), `${translate("fr", "Ability check")} (Quelqu’un hors de vue : test de FOR pour se libérer du filet)`);
  // A trap or a hold a GM named after it is read as any text is, and never
  // opens the sentence.
  const snared = sent(characterCheck({ ability: "str" }, checkSaid("break_free_the", { from: trapUsed("Bandit's snare"), named: true })));
  assert.equal(snared.detail, "Aria: STR check to break free of the someone unseen's snare: str");
  assert.equal(snared.parts.check.from.name, "someone unseen's snare");
  // A scene a GM named after it: its title opens the words, and keeps the
  // capital the sentence gave it when it was read as text.
  const scene = sent(characterCheck({ skill: "stealth" }, checkSaid("named", { from: namedUsed("Bandit camp (quietly)") })));
  assert.equal(scene.detail, "Someone unseen camp (quietly): stealth");
  // That is a check's sentence alone: what a save is against never opens it.
  const snare = sent(forcedSaveParts(saveParts("dex"), saveSaid("against", trapUsed("Bandit's snare")), null));
  assert.equal(snare.detail, "DEX save against someone unseen's snare");
  // The check's own id stays whatever a creature is called: with a creature
  // named "Stealth" or "Str" kept from the table, the check is still said.
  const stealth = sent(characterCheck({ skill: "stealth" }, checkSaid("hide", { named: true })), ["Stealth"], new Set(["s-1"]));
  assert.equal(stealth.detail, "Aria: Stealth to hide: stealth");
  assert.equal(stealth.parts.used.key, "stealth");
  const strength = sent(foeCheckParts(captain, { ability: "str" }, checkSaid("net")), ["Str"], new Set(["s-1"]));
  assert.equal(strength.detail, "Bandit Captain: STR check to break free of the net");
  // A monster named out of a fight has no id: it is hidden when its name is,
  // whole, a hidden creature's, and never for a name inside its own.
  const contests = (name) => sent(saidCheckParts(checkParts({ skill: "perception" }), checkSaid("contest"), { kind: "enemy", name }));
  assert.equal(contests("Bandit").detail, "Someone unseen: Perception (contest)");
  assert.equal(contests("Bandit Captain").detail, "Bandit Captain: Perception (contest)");
});

test("the waiting card of a check a tool rolls is sent the fields that make its words", () => {
  const kept = characterCheck({ skill: "athletics" }, checkSaid("escape_from", { of: GOBLIN_SAVES, dc: 13, named: true }));
  const sent = wordParts(kept);
  assert.deepEqual(sent, { used: { kind: "skill", key: "athletics", name: "Athletics" }, check: { say: "escape_from", of: { kind: "enemy", name: "Goblin" }, who: { kind: "sheet", name: "Aria" }, dc: 13, tail: true }, worded: CHECK_WORDS_VERSION });
  const pending = { kind: "skill_check", detail: rollSentence({ parts: kept }), reason: rollSentence({ parts: kept }), parts: sent };
  assert.equal(pendingWords(en, pending), "Aria: athletics to escape Goblin's grapple (DC 13): athletics");
  assert.equal(pendingWords(fr, pending), "Aria : Athlétisme pour se libérer de l’empoignade de Goblin (DD 13) : Athlétisme");
  assert.equal(pendingReason(fr, pending, true), "");
});

// ---- the fourth family, its checks: the checks a GM or a tool asks for by name ----

const MIRA = sheetTarget({ id: "mira", name: "Mira" });
const NPC_MIRA = npcTarget({ name: "Mira" });
// What the resolver says a roll asked for by name is (src/lib/dm/rolls.ts):
// its skill or its ability as a rule reads it back, and a save's with what
// it resists.
const resolverCheck = (check) => checkParts(check);
// A check a tool rolls from the resolver's fields, with a sentence beside.
const toolCheck = (check, said, who = ARIA_STRUCK) => saidCheckParts(resolverCheck(check), said, who);
// The ability and the skill a creature's own line names, as its site wrote
// them: the ability's name, and the skill with a capital on each word.
const lineCheck = (ability, skill) => `${ABILITY_NAMES[ability]}${skill ? ` (${skill.replace(/\b\w/g, (letter) => letter.toUpperCase())})` : ""}`;
// The skills' names as the secret action's site wrote them.
const SECRET_SKILL_WORD = { stealth: "Stealth", sleight_of_hand: "Sleight of Hand", deception: "Deception" };

// Each site with the sentence it wrote by hand before, built here as the
// site built it, the parts it hands its door now, and the kind of its roll.
const ASKED_SITES = [
  ["rolls.ts, a skill check asked for by name", "athletics", askedParts("skill_check", resolverCheck({ skill: "athletics" })), "skill_check"],
  ["rolls.ts, a skill whose id is two words", "sleight_of_hand", askedParts("skill_check", resolverCheck({ skill: "sleight_of_hand" })), "skill_check"],
  ["rolls.ts, an ability check asked for by name", "dex", askedParts("ability_check", resolverCheck({ ability: "dex" })), "ability_check"],
  ["rolls.ts, a save asked for by name", "dex", askedParts("saving_throw", saveParts("dex")), "saving_throw"],
  ["rolls.ts, a save asked against something the traits read", "wis", askedParts("saving_throw", { ...saveParts("wis"), resists: "frightened" }), "saving_throw"],
  ["rolls.ts, initiative asked for by name", "initiative", initiativeParts(), "initiative"],
  ["encounter-tools.ts, initiative the fight rolls for those left out", "initiative", initiativeParts(), "initiative"],
  ["companion-tools.ts, a companion who joins a fight under way", "initiative", initiativeParts(), "initiative"],
  ["combat-sides.ts, a character who changes side in a fight", `${"Aria"}: initiative`, initiativeParts(ARIA_STRUCK), "initiative"],
  ["initiative.ts, a creature rolling again", `${"Goblin"}: initiative`, initiativeParts(GOBLIN_SAVES), "initiative"],
  ["encounter-spawn.ts, a creature alone", `${"Goblin 1"}: initiative`, initiativeParts(nameTarget("enemy", "Goblin 1")), "initiative"],
  ["encounter-spawn.ts, a group that rolls as one", `${"Goblin"} (${3}): initiative`, initiativeParts(nameTarget("enemy", "Goblin"), 3), "initiative"],
  ["summon-store.ts, a summoned creature alone", `${"Polar Bear"}: initiative`, initiativeParts(sheetTarget({ id: "bear", name: "Polar Bear" })), "initiative"],
  ["summon-store.ts, summoned creatures that roll as one", `${"Wolf"} (${8}): initiative`, initiativeParts(nameTarget("sheet", "Wolf"), 8), "initiative"],
  ["check-tools.ts, a group check by a skill", `${"Aria"}: group ${"stealth" ?? undefined} check`, toolCheck({ skill: "stealth" }, checkSaid("group")), "skill_check"],
  ["check-tools.ts, a group check by a bare ability", `${"Aria"}: group ${undefined ?? "str"} check`, toolCheck({ ability: "str" }, checkSaid("group")), "ability_check"],
  ["social-tools.ts, swaying someone of the story", `${"Aria"}: ${"persuasion"} on ${"Mira"}`, toolCheck({ skill: "persuasion" }, checkSaid("sway", { of: NPC_MIRA })), "skill_check"],
  ["relationship-tools.ts, a beat between two people", `${"Aria"}: ${"persuasion"} toward ${"Mira"}`, toolCheck({ skill: "persuasion" }, checkSaid("toward", { of: NPC_MIRA })), "skill_check"],
  ["stabilize.ts, stabilizing the dying", `medicine, to stabilize ${"Borin"}`, toolCheck({ skill: "medicine" }, checkSaid("stabilize", { of: BORIN }), null), "skill_check"],
  ["encounter-open.ts, the party lying in wait", "stealth, lying in wait", { ...toolCheck({ skill: "stealth" }, checkSaid("lie_in_wait"), null), purpose: "surprise" }, "skill_check"],
  ["encounter-open.ts, a creature lying in wait", `${"Goblin"}: stealth, lying in wait`, foeCheckParts(GOBLIN, { skill: "stealth" }, checkSaid("lie_in_wait")), "skill_check"],
  ["legendary-steps.ts, a creature's check by a skill", `${"Goblin"}: ${lineCheck("wis", "perception")} check`, foeCheckParts(GOBLIN, { skill: "perception" }, checkSaid("skill_with", { from: abilityUsed("wis") })), "skill_check"],
  ["legendary-steps.ts, a creature's check by a bare ability", `${"Goblin"}: ${lineCheck("str", null)} check`, foeCheckParts(GOBLIN, { ability: "str" }, checkSaid("ability_check")), "ability_check"],
  ["pacts.ts, a recruiter's Persuasion", `${"Mira"}: ${true ? "Persuasion" : "Deception"} to turn ${"Borin"} (DC ${15})`, toolCheck({ skill: "persuasion" }, checkSaid("turn", { of: BORIN, dc: 15 }), MIRA), "skill_check"],
  ["pacts.ts, a recruiter's Deception", `${"Mira"}: ${false ? "Persuasion" : "Deception"} to turn ${"Borin"} (DC ${12})`, toolCheck({ skill: "deception" }, checkSaid("turn", { of: BORIN, dc: 12 }), MIRA), "skill_check"],
  ["pacts.ts, a member keeping the pact hidden", `${"Mira"}: Deception, keeping the pact hidden`, toolCheck({ skill: "deception" }, checkSaid("keep_pact"), MIRA), "skill_check"],
  ["pacts.ts, a player playing along", `${"Aria"}: Deception, playing along with the pact`, toolCheck({ skill: "deception" }, checkSaid("play_along")), "skill_check"],
  ["pact-players.ts, a secret action by Stealth", `${SECRET_SKILL_WORD.stealth}, in secret`, toolCheck({ skill: "stealth" }, checkSaid("in_secret"), null), "skill_check"],
  ["pact-players.ts, a secret action by Sleight of Hand", `${SECRET_SKILL_WORD.sleight_of_hand}, in secret`, toolCheck({ skill: "sleight_of_hand" }, checkSaid("in_secret"), null), "skill_check"],
  ["pact-players.ts, a secret action by Deception", `${SECRET_SKILL_WORD.deception}, in secret`, toolCheck({ skill: "deception" }, checkSaid("in_secret"), null), "skill_check"],
  ["pact-fire.ts, a theft at the night watch", `${"Mira"}: Sleight of Hand, in the night`, toolCheck({ skill: "sleight_of_hand" }, checkSaid("in_the_night"), MIRA), "skill_check"],
  ["pact-fire.ts, a false trail", `${"Mira"}: Survival, a false trail`, toolCheck({ skill: "survival" }, checkSaid("false_trail"), MIRA), "skill_check"],
  ["pact-fire.ts, the party keeping to the road", `${"Aria"}: Survival, keeping to the road`, toolCheck({ skill: "survival" }, checkSaid("keep_to_road")), "skill_check"],
  ["conscience-voice.ts, a companion hiding their unease", `${"Mira"}: Deception, hiding their unease`, toolCheck({ skill: "deception" }, checkSaid("hide_unease"), MIRA), "skill_check"],
];

const KIND_LABELS = { skill_check: "Skill check", ability_check: "Ability check", saving_throw: "Saving throw", initiative: "Initiative" };

test("each roll asked for by name stores the sentence its site wrote by hand before, word for word", () => {
  assert.equal(ASKED_SITES.length, 34);
  for (const [site, before, parts, kind] of ASKED_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    const roll = { kind, detail: rollSentence({ parts }), attacker: null, parts };
    // A card shows a skill's id with its underscores as spaces, as it did:
    // "Aria · Skill check (sleight of hand)".
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · ${KIND_LABELS[kind]} (${before.replaceAll("_", " ")})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // Every sentence added with these rolls is held by a site above, and the
  // one a save says.
  const said = new Set(ASKED_SITES.map(([, , parts]) => parts.check?.say).filter(Boolean));
  assert.deepEqual(Object.keys(CHECK_WORDS).filter((id) => isLaterCheck({ say: id }) && !said.has(id)), []);
  assert.deepEqual(ASKED_SITES.filter(([, , parts]) => parts.save).map(([, , parts]) => parts.save.say), ["asked", "asked"]);
  assert.equal(SAVE_WORDS.asked, "{id}");
  // A creature's own check by a skill of several words says the skill as
  // the skills' list names it, where the line written by hand gave every
  // word a capital ("Sleight Of Hand"): the one sentence here that is not
  // the old one, for a line no bundled creature has. A skill the list lacks
  // is said as the line wrote it, and is no skill a rule reads back.
  const palms = foeCheckParts(GOBLIN, { skill: "sleight_of_hand" }, checkSaid("skill_with", { from: abilityUsed("dex") }));
  assert.equal(rollSentence({ parts: palms }), "Goblin: Dexterity (Sleight of Hand) check");
  assert.notEqual(rollSentence({ parts: palms }), `${"Goblin"}: ${lineCheck("dex", "sleight of hand")} check`);
  const lore = saidCheckParts({ used: { kind: "skill", name: "History Of Magic" } }, checkSaid("skill_with", { from: abilityUsed("int") }), GOBLIN_SAVES);
  assert.equal(rollSentence({ parts: lore }), `${"Goblin"}: ${lineCheck("int", "history of magic")} check`);
  assert.equal(rollSkill({ detail: "", parts: lore }), null);
  assert.equal(rollWords(fr, lore), `Goblin : test de ${translate("fr", "Intelligence")} (History Of Magic)`);
  // A worded roll is stored whole: the GM's own dice kept 200 characters of
  // a creature's name and its words, a roll card 120.
  const long = "Goblin of the long name ".repeat(10).trim();
  assert.equal(rollSentence({ parts: initiativeParts(nameTarget("enemy", long)) }), `${long}: initiative`);
  assert.ok(`${long}: initiative`.length > 200);
});

test("a roll asked for by name keeps what a rule reads back of it, and the resolver's own fields make no words", () => {
  for (const [site, before, parts, kind] of ASKED_SITES) {
    const stored = { detail: before, parts };
    const used = parts.used;
    assert.equal(rollSkill(stored), used?.kind === "skill" ? used.key : null, site);
    assert.equal(rollAbility(stored), used?.kind === "ability" ? used.key : null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    // Only the party's own Stealth at a fight's opening decides surprise.
    assert.equal(rollDecidesSurprise(stored), site === "encounter-open.ts, the party lying in wait", site);
    // Initiative names no ability: no rule reads one back of it.
    if (kind === "initiative") {
      assert.equal(used, undefined, site);
    }
  }
  // What the resolver hands a caller that writes a sentence of its own is
  // unchanged, and makes no words: that caller's roll is shown by its
  // sentence, as before.
  const read = resolverCheck({ skill: "athletics" });
  assert.deepEqual(read, { used: { kind: "skill", key: "athletics", name: "Athletics" } });
  assert.equal(makesWords(read), false);
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: "Aria: Athletics, a feature's own words", attacker: null, parts: read }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria: Athletics, a feature's own words)`);
  // What it says of a roll asked for by name is the same fields with how the
  // roll is said beside them.
  assert.deepEqual(askedParts("skill_check", read), { ...read, check: { say: "asked" }, worded: ASKED_WORDS_VERSION });
  assert.deepEqual(askedParts("ability_check", resolverCheck({ ability: "dex" })), { used: { kind: "ability", key: "dex", name: "Dexterity" }, check: { say: "asked" }, worded: ASKED_WORDS_VERSION });
  assert.deepEqual(askedParts("saving_throw", { ...saveParts("wis"), resists: "frightened" }), { used: { kind: "ability", key: "wis", name: "Wisdom" }, resists: "frightened", save: { say: "asked" }, worded: ASKED_WORDS_VERSION });
  assert.deepEqual(initiativeParts(), { check: { say: "initiative" }, worded: ASKED_WORDS_VERSION });
  assert.deepEqual(initiativeParts(nameTarget("enemy", "Goblin"), 3), { check: { say: "initiative", who: { kind: "enemy", name: "Goblin" }, count: 3 }, worded: ASKED_WORDS_VERSION });
  // A count with nobody named would say nothing, and is not kept.
  assert.deepEqual(initiativeParts(null, 3), { check: { say: "initiative" }, worded: ASKED_WORDS_VERSION });
});

test("a roll asked for by name is the sixth version of the words, and a check that says nothing new is still the fifth", () => {
  assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION, ASKED_WORDS_VERSION, FEATURE_WORDS_VERSION], [1, 2, 3, 4, 5, 6, 7]);
  for (const [site, , parts] of ASKED_SITES) {
    assert.equal(parts.worded, ASKED_WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
  }
  // The fifth version's sentences are made in the fifth still, and a save
  // the earlier versions had in its own.
  for (const [site, , parts] of CHECK_SITES) {
    assert.equal(isLaterCheck(parts.check), false, site);
  }
  assert.equal(isLaterCheck({ say: "toString" }), false, "an id that is no sentence of the engine's is none of the later ones");
  assert.equal(isAskedSave({ say: "toString" }), false);
  assert.equal(forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), null).worded, CAST_WORDS_VERSION);
  assert.equal(forcedSaveParts(saveParts("wis"), saveSaid("end", conditionUsed("frightened")), null).worded, SAVE_WORDS_VERSION);
  // A save asked for by name is the sixth through either builder.
  assert.equal(forcedSaveParts(saveParts("dex"), saveSaid("asked"), null).worded, ASKED_WORDS_VERSION);
  // A group that rolls as one is the sixth whatever its sentence: the fifth
  // version's reader would leave the count out.
  assert.equal(saidCheckParts({}, checkSaid("escape_grapple", { count: 2 }), GOBLIN_SAVES).worded, ASKED_WORDS_VERSION);
  assert.equal(saidCheckParts({}, checkSaid("escape_grapple"), GOBLIN_SAVES).worded, CHECK_WORDS_VERSION);
  // A build that does not know the sixth version shows the stored sentence.
  const group = ASKED_SITES.find(([site]) => site === "check-tools.ts, a group check by a skill")[2];
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: "Aria: group stealth check", attacker: null, parts: { ...group, worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria: group stealth check)`);
});

test("a French table reads the rolls asked for by name in French: a skill by the name a French sheet shows, an ability by its letters", () => {
  const SKILLS = JSON.parse(readFileSync(new URL("../src/lib/srd/skills.json", import.meta.url), "utf8")).skills;
  const skill = (id) => SKILLS.find((entry) => entry.id === id).fr;
  const [str, dex, wis] = ["STR", "DEX", "WIS"].map((code) => translate("fr", code));
  const read = (site) => rollWords(fr, ASKED_SITES.find(([name]) => name === site)[2]);
  const card = (site, sheetName = "Aria") => {
    const [, , parts, kind] = ASKED_SITES.find(([name]) => name === site);
    return rollCardLabel(fr, { kind, detail: rollSentence({ parts }), attacker: null, parts }, sheetName);
  };
  // The cards a table sees most: "Aria · Skill check (athletics)".
  assert.equal(card("rolls.ts, a skill check asked for by name"), `Aria · ${translate("fr", "Skill check")} (${skill("athletics")})`);
  assert.equal(card("rolls.ts, a skill whose id is two words"), `Aria · ${translate("fr", "Skill check")} (${skill("sleight_of_hand")})`);
  assert.equal(card("rolls.ts, an ability check asked for by name"), `Aria · ${translate("fr", "Ability check")} (${dex})`);
  assert.equal(card("rolls.ts, a save asked for by name"), `Aria · ${translate("fr", "Saving throw")} (${dex})`);
  assert.equal(read("rolls.ts, a save asked against something the traits read"), wis);
  assert.equal(card("rolls.ts, initiative asked for by name"), `Aria · ${translate("fr", "Initiative")} (${translate("fr", "initiative")})`);
  assert.equal(read("combat-sides.ts, a character who changes side in a fight"), "Aria : initiative");
  assert.equal(read("initiative.ts, a creature rolling again"), "Goblin : initiative");
  assert.equal(read("encounter-spawn.ts, a group that rolls as one"), "Goblin (3) : initiative");
  assert.equal(read("check-tools.ts, a group check by a skill"), `Aria : test de groupe de ${skill("stealth")}`);
  assert.equal(read("check-tools.ts, a group check by a bare ability"), `Aria : test de groupe de ${str}`);
  assert.equal(read("social-tools.ts, swaying someone of the story"), `Aria : ${skill("persuasion")} sur Mira`);
  assert.equal(read("relationship-tools.ts, a beat between two people"), `Aria : ${skill("persuasion")} envers Mira`);
  assert.equal(read("stabilize.ts, stabilizing the dying"), `${skill("medicine")}, pour stabiliser Borin`);
  assert.equal(read("encounter-open.ts, the party lying in wait"), `${skill("stealth")}, en embuscade`);
  assert.equal(read("encounter-open.ts, a creature lying in wait"), `Goblin : ${skill("stealth")}, en embuscade`);
  assert.equal(read("legendary-steps.ts, a creature's check by a skill"), `Goblin : test de ${translate("fr", "Wisdom")} (${skill("perception")})`);
  assert.equal(read("legendary-steps.ts, a creature's check by a bare ability"), `Goblin : test de ${translate("fr", "Strength")}`);
  assert.equal(read("pacts.ts, a recruiter's Persuasion"), `Mira : ${skill("persuasion")} pour rallier Borin (DD 15)`);
  assert.equal(read("pacts.ts, a member keeping the pact hidden"), `Mira : ${skill("deception")}, pour garder le pacte caché`);
  assert.equal(read("pacts.ts, a player playing along"), `Aria : ${skill("deception")}, en jouant le jeu du pacte`);
  assert.equal(read("pact-players.ts, a secret action by Sleight of Hand"), `${skill("sleight_of_hand")}, en secret`);
  assert.equal(read("pact-fire.ts, a theft at the night watch"), `Mira : ${skill("sleight_of_hand")}, dans la nuit`);
  assert.equal(read("pact-fire.ts, a false trail"), `Mira : ${skill("survival")}, une fausse piste`);
  assert.equal(read("pact-fire.ts, the party keeping to the road"), `Aria : ${skill("survival")}, pour rester sur la route`);
  assert.equal(read("conscience-voice.ts, a companion hiding their unease"), `Mira : ${skill("deception")}, pour cacher son malaise`);
  // Dice rolled at the table.
  const asked = ASKED_SITES[0][2];
  assert.equal(rollWords(fr, atDoor(asked, true)), `${skill("athletics")} (${translate("fr", "physical", { context: "roll.dice" })})`);
});

test("a Spanish table reads the rolls asked for by name in Spanish, with a skill by its English name", () => {
  const [str, dex] = ["STR", "DEX"].map((code) => translate("es", code));
  const read = (site) => rollWords(es, ASKED_SITES.find(([name]) => name === site)[2]);
  assert.equal(read("rolls.ts, a skill check asked for by name"), "Athletics");
  assert.equal(read("rolls.ts, a skill whose id is two words"), "Sleight of Hand");
  assert.equal(read("rolls.ts, an ability check asked for by name"), dex);
  assert.equal(read("rolls.ts, a save asked for by name"), dex);
  assert.equal(read("rolls.ts, initiative asked for by name"), "iniciativa");
  assert.equal(read("encounter-spawn.ts, a group that rolls as one"), "Goblin (3): iniciativa");
  assert.equal(read("check-tools.ts, a group check by a bare ability"), `Aria: prueba de grupo de ${str}`);
  assert.equal(read("social-tools.ts, swaying someone of the story"), "Aria: Persuasion sobre Mira");
  assert.equal(read("stabilize.ts, stabilizing the dying"), "Medicine, para estabilizar a Borin");
  assert.equal(read("encounter-open.ts, a creature lying in wait"), "Goblin: Stealth, al acecho");
  assert.equal(read("legendary-steps.ts, a creature's check by a skill"), `Goblin: prueba de ${translate("es", "Wisdom")} (Perception)`);
  assert.equal(read("pacts.ts, a recruiter's Deception"), "Mira: Deception para convencer a Borin (CD 12)");
  assert.equal(read("conscience-voice.ts, a companion hiding their unease"), "Mira: Deception, ocultando su inquietud");
});

test("a creature kept from the table that a roll asked for by name names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const sent = (parts, kind = "skill_check", names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind, detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit(?! Captain)/.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // A hidden creature's initiative, and a seen one's whose name holds its name.
  const rolls = (foe) => sent(initiativeParts(foeTarget(foe)), "initiative");
  assert.deepEqual(clean(rolls(bandit)).parts.check.who, { kind: "unseen" });
  assert.equal(rolls(bandit).detail, "Someone unseen: initiative");
  assert.equal(rolls(captain).detail, "Bandit Captain: initiative");
  assert.deepEqual(rolls(captain).parts.check.who, foeTarget(captain));
  assert.equal(rollCardLabel(fr, rolls(bandit), undefined), `${translate("fr", "Initiative")} (Quelqu’un hors de vue : initiative)`);
  // Creatures that have no id yet: hidden when the name they roll under is,
  // whole, a hidden creature's, and never for a name inside their own.
  const spawns = (name, count) => sent(initiativeParts(nameTarget("enemy", name), count), "initiative");
  assert.equal(clean(spawns("Bandit")).detail, "Someone unseen: initiative");
  assert.equal(clean(spawns("Bandit", 3)).detail, "Someone unseen (3): initiative");
  assert.equal(spawns("Bandit Captain").detail, "Bandit Captain: initiative");
  assert.equal(spawns("Bandit Captain", 2).detail, "Bandit Captain (2): initiative");
  // A hidden creature lying in wait.
  const waits = (foe) => sent(foeCheckParts(foe, { skill: "stealth" }, checkSaid("lie_in_wait")));
  assert.equal(clean(waits(bandit)).detail, "Someone unseen: stealth, lying in wait");
  assert.equal(waits(captain).detail, "Bandit Captain: stealth, lying in wait");
  // Its own check, by a skill and the ability beside it.
  const checks = (foe) => sent(foeCheckParts(foe, { skill: "perception" }, checkSaid("skill_with", { from: abilityUsed("wis") })));
  assert.equal(clean(checks(bandit)).detail, "Someone unseen: Wisdom (Perception) check");
  assert.equal(checks(captain).detail, "Bandit Captain: Wisdom (Perception) check");
  // Someone of the story is named with no id, from a roster the table's seen
  // creatures are not on: "someone unseen" where the name is, whole, a
  // hidden creature's, and that creature's name inside theirs is replaced as
  // it is in any text, in lower case since it never opens the words: what
  // the sentence read while its site wrote it by hand.
  const sways = (name) => sent(toolCheck({ skill: "persuasion" }, checkSaid("sway", { of: npcTarget({ name }) })));
  assert.equal(clean(sways("Bandit")).detail, "Aria: persuasion on someone unseen");
  assert.deepEqual(sways("Bandit").parts.check.of, { kind: "unseen" });
  assert.equal(clean(sways("Bandit Captain")).detail, "Aria: persuasion on someone unseen Captain");
  assert.equal(clean(sways("Old Bandit Tom")).detail, "Aria: persuasion on Old someone unseen Tom");
  assert.deepEqual(sways("Bandit's Wife").parts.check.of, { kind: "npc", name: "someone unseen's Wife" });
  assert.equal(clean(sways("Bandit's Wife")).detail, "Aria: persuasion on someone unseen's Wife");
  // A name that holds no hidden creature's is left as it is.
  assert.equal(sways("Mira").detail, "Aria: persuasion on Mira");
  assert.deepEqual(sways("Mira").parts.check.of, npcTarget({ name: "Mira" }));
  assert.equal(sways("Banditti").detail, "Aria: persuasion on Banditti");
  assert.equal(rollCardLabel(fr, sways("Bandit"), "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria : Persuasion sur quelqu’un hors de vue)`);
  const beats = (name) => sent(toolCheck({ skill: "persuasion" }, checkSaid("toward", { of: npcTarget({ name }) })));
  assert.equal(clean(beats("Bandit")).detail, "Aria: persuasion toward someone unseen");
  assert.equal(clean(beats("Bandit Captain")).detail, "Aria: persuasion toward someone unseen Captain");
  // With the hidden creature known by its id alone (its name is a seen
  // creature's too), no text is its own, and a name is left as it is.
  assert.equal(sent(toolCheck({ skill: "persuasion" }, checkSaid("sway", { of: npcTarget({ name: "Bandit" }) })), "skill_check", []).detail, "Aria: persuasion on Bandit");
  // A character fighting the party, kept from the table, whom another turns
  // or stabilizes: by its id.
  const turned = sent(toolCheck({ skill: "persuasion" }, checkSaid("turn", { of: sheetTarget({ id: "bandit-1", name: "Bandit" }), dc: 15 }), MIRA));
  assert.equal(clean(turned).detail, "Mira: Persuasion to turn someone unseen (DC 15)");
  const tended = sent(toolCheck({ skill: "medicine" }, checkSaid("stabilize", { of: sheetTarget({ id: "bandit-1", name: "Bandit" }) }), null));
  assert.equal(clean(tended).detail, "medicine, to stabilize someone unseen");
  // The engine's own ids stay whatever a creature is called: with a creature
  // named "Athletics", "Dex", "Wisdom" or "Initiative" kept from the table,
  // the roll is still said.
  const other = new Set(["s-1"]);
  const asked = sent(askedParts("skill_check", resolverCheck({ skill: "athletics" })), "skill_check", ["Athletics"], other);
  assert.equal(asked.detail, "athletics");
  assert.equal(asked.parts.used.key, "athletics");
  const save = sent(askedParts("saving_throw", saveParts("dex")), "saving_throw", ["Dex"], other);
  assert.equal(save.detail, "dex");
  assert.equal(rollWords(fr, save.parts), translate("fr", "DEX"));
  const line = sent(foeCheckParts(captain, { skill: "perception" }, checkSaid("skill_with", { from: abilityUsed("wis") })), "skill_check", ["Wisdom"], other);
  assert.equal(line.detail, "Bandit Captain: Wisdom (Perception) check");
  const first = sent(initiativeParts(foeTarget(captain)), "initiative", ["Initiative"], other);
  assert.equal(first.detail, "Bandit Captain: initiative");
  assert.equal(first.parts.check.say, "initiative");
});

test("the waiting card of a roll asked for by name is sent the fields that make its words", () => {
  // A check a player's own dice answer: "Skill check" over "athletics".
  const kept = askedParts("skill_check", resolverCheck({ skill: "sleight_of_hand" }));
  const sent = wordParts(kept);
  assert.deepEqual(sent, { used: { kind: "skill", key: "sleight_of_hand", name: "Sleight of Hand" }, check: { say: "asked" }, worded: ASKED_WORDS_VERSION });
  // The card keeps the reason the GM typed, which is shown as written.
  const pending = { kind: "skill_check", detail: rollSentence({ parts: kept }), reason: "Palm the key before the guard looks", parts: sent };
  assert.equal(pending.detail, "sleight_of_hand");
  assert.equal(pendingWords(en, pending), "sleight_of_hand");
  const french = JSON.parse(readFileSync(new URL("../src/lib/srd/skills.json", import.meta.url), "utf8")).skills.find((entry) => entry.id === "sleight_of_hand").fr;
  assert.notEqual(french, "Sleight of Hand");
  assert.equal(pendingWords(fr, pending), french);
  assert.equal(pendingReason(fr, pending, true), "Palm the key before the guard looks");
  // A save's card: what it resists stays on the server until the roll lands.
  const save = wordParts(askedParts("saving_throw", { ...saveParts("wis"), resists: "frightened" }));
  assert.deepEqual(save, { used: { kind: "ability", key: "wis", name: "Wisdom" }, save: { say: "asked" }, worded: ASKED_WORDS_VERSION });
  assert.equal(pendingWords(fr, { kind: "saving_throw", detail: "wis", reason: "", parts: save }), translate("fr", "WIS"));
  // Initiative's, and a check that names someone of the story by name only.
  assert.deepEqual(wordParts(initiativeParts()), { check: { say: "initiative" }, worded: ASKED_WORDS_VERSION });
  const sway = wordParts(toolCheck({ skill: "persuasion" }, checkSaid("sway", { of: NPC_MIRA })));
  assert.deepEqual(sway.check, { say: "sway", of: { kind: "npc", name: "Mira" }, who: { kind: "sheet", name: "Aria" } });
  // The ambush's Stealth: its purpose is a rule's, and stays on the server.
  const ambush = ASKED_SITES.find(([site]) => site === "encounter-open.ts, the party lying in wait")[2];
  assert.equal(ambush.purpose, "surprise");
  assert.equal("purpose" in wordParts(ambush), false);
});

// ---- the fifth family, its first part: a feature's saves and checks ----

// Most of the family is a creature's save against a feature, through the
// creature's door (src/lib/dm/forced-save.ts rollEnemySave), which names the
// creature in front: it is said as a cast's save is, with the feature by its
// name where the spell was.
const against = (feature, more) => saveSaid("against", featureUsed(feature), more);
// A save a feature has its own character roll goes through one helper
// (contest-roll.ts rollFeatureSave), which wrote the character and the
// ability in front of its site's words and kept 120 characters of the whole.
const viaFeatureSave = (ability, words) => `${"Aria"}: ${ability.toUpperCase()} save, ${words}`.slice(0, 120);
// It names the character still, whatever its site says, and what the
// resolver says the save resists rides beside its words.
const featureSave = (ability, said, resists) => forcedSaveParts({ ...saveParts(ability), ...(resists ? { resists } : {}) }, said, ARIA_STRUCK);
// The contest's site named each skill by its id with a capital, and its
// creature's side went through the plain card (roll-card.ts rollCard, since removed), which
// kept 120 characters.
const skillLabel = (skill) => `${skill[0].toUpperCase()}${skill.slice(1)}`;
const viaCard = (words) => words.slice(0, 120);

// Each site with the sentence it wrote by hand before, built here as the
// site built it, the parts it hands its door now, and the kind of its roll.
const FEATURE_SITES = [
  // A creature's save against a feature, by the feature's name.
  ["ar-wbf-feat-doors.ts, Telekinetic's shove", `${"Goblin"}: STR save against Telekinetic`, creatureSave("str", against("Telekinetic")), "saving_throw"],
  ["ar-wbf-warlock-ward.ts, an attacker against a warlock's ward", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Among the Dead"}`, creatureSave("wis", against("Among the Dead")), "saving_throw"],
  ["ar-ws-alter-memories.ts, Alter Memories", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Alter Memories"}`, creatureSave("wis", against("Alter Memories")), "saving_throw"],
  ["ar-ws-wild-surge.ts, a creature a surge's burst caught", `${"Goblin"}: ${"con".toUpperCase()} save against ${"Wild Magic Surge"}`, creatureSave("con", against("Wild Magic Surge")), "saving_throw"],
  ["authored-reactions.ts, a reaction that sends a blow back", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"Vigilant Rebuke"}`, creatureSave("dex", against("Vigilant Rebuke")), "saving_throw"],
  ["authored-reactions.ts, a reaction that strikes back", `${"Goblin"}: ${"con".toUpperCase()} save against ${"Flashfire Litany"}`, creatureSave("con", against("Flashfire Litany")), "saving_throw"],
  ["authored-reactions.ts, a reaction that lays a condition", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Beguiling Defenses"}`, creatureSave("wis", against("Beguiling Defenses")), "saving_throw"],
  ["authored-reactions.ts, a reaction that turns an attack on another", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Instinctive Charm"}`, creatureSave("wis", against("Instinctive Charm")), "saving_throw"],
  ["authored-spend-divine-clr.ts, Read Thoughts", `${"Goblin"}: WIS save against ${"Read Thoughts"}`, creatureSave("wis", against("Read Thoughts")), "saving_throw"],
  ["authored-spend-effects.ts, a spend's own save", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"The Burned Bridge"}`, creatureSave("dex", against("The Burned Bridge")), "saving_throw"],
  ["authored-spend-effects.ts, the burst of a spend's buff", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Fury of the Small"}`, creatureSave("wis", against("Fury of the Small")), "saving_throw"],
  ["authored-spend-effects.ts, a spend's area", `${"Goblin"}: ${"con".toUpperCase()} save against ${"Thunderous Roar"}`, creatureSave("con", against("Thunderous Roar")), "saving_throw"],
  ["authored-spend-more.ts, a swarm's push", `${"Goblin"}: STR save against ${"Gathered Swarm"}`, creatureSave("str", against("Gathered Swarm")), "saving_throw"],
  ["channel-fear.ts, a Channel Divinity that frightens", `${"Goblin"}: WIS save against ${"Abjure Enemy"}`, creatureSave("wis", against("Abjure Enemy")), "saving_throw"],
  ["command-undead.ts, Control Undead", `${"Goblin"}: WIS save against Control Undead`, creatureSave("wis", against("Control Undead")), "saving_throw"],
  ["counter-saves.ts, a counter's save", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"Breath Weapon"}`, creatureSave("dex", against("Breath Weapon")), "saving_throw"],
  ["death-strike.ts, Death Strike", `${"Goblin"}: CON save against Death Strike`, creatureSave("con", against("Death Strike")), "saving_throw"],
  ["draconic-spends.ts, Draconic Presence", `${"Goblin"}: WIS save against Draconic Presence`, creatureSave("wis", against("Draconic Presence")), "saving_throw"],
  ["feature-spends.ts, a turning beyond Turn Undead", `${"Goblin"}: WIS save against ${"Turn the Faithless"}`, creatureSave("wis", against("Turn the Faithless")), "saving_throw"],
  ["genre-a-dark-fantasy-spends.ts, a brand on every foe", `${"Goblin"}: WIS save against ${"The Flame That Judges"}`, creatureSave("wis", against("The Flame That Judges")), "saving_throw"],
  ["genre-b-kills.ts, a kill that frightens", `${"Goblin"}: WIS save against ${"Message Sent"}`, creatureSave("wis", against("Message Sent")), "saving_throw"],
  ["genre-b-mystery-spends.ts, a medium's spend", `${"Goblin"}: ${"cha".toUpperCase()} save against ${"The Quiet Court"}`, creatureSave("cha", against("The Quiet Court")), "saving_throw"],
  ["genre-b-post-apocalyptic-pack.ts, Coordinated Takedown", `${"Goblin"}: STR save against Coordinated Takedown`, creatureSave("str", against("Coordinated Takedown")), "saving_throw"],
  ["genre-b-post-apocalyptic-pack.ts, Legend of the Pack", `${"Goblin"}: WIS save against Legend of the Pack`, creatureSave("wis", against("Legend of the Pack")), "saving_throw"],
  ["mt-mr-dragon.ts, Explosive Fury", `${"Goblin"}: DEX save against Explosive Fury`, creatureSave("dex", against("Explosive Fury")), "saving_throw"],
  ["mt-mr-dragon.ts, Aspect of the Wyrm", `${"Goblin"}: WIS save against Aspect of the Wyrm`, creatureSave("wis", against("Aspect of the Wyrm")), "saving_throw"],
  ["mt-mr-spends.ts, a mind rent", `${"Goblin"}: WIS save against ${"Rend Mind"}`, creatureSave("wis", against("Rend Mind")), "saving_throw"],
  ["mt-species-spends.ts, Necrotic Shroud", `${"Goblin"}: CHA save against Necrotic Shroud`, creatureSave("cha", against("Necrotic Shroud")), "saving_throw"],
  ["srd-feature-spends.ts, Quivering Palm", `${"Goblin"}: CON save against Quivering Palm`, creatureSave("con", against("Quivering Palm")), "saving_throw"],
  // A creature's save said another way, or against more than a name.
  ["attack-blow.ts, a maneuver's rider, recorded by its site", `${"Goblin"}: ${"str".toUpperCase()} save vs ${"Trip Attack"}`, forcedSaveParts(saveParts("str"), saveSaid("vs", featureUsed("Trip Attack")), foeTarget(GOBLIN)), "saving_throw"],
  ["aura-menace.ts, the aura a creature begins its turn in", `${"Goblin"}: ${"wis".toUpperCase()} save against ${"Aura of Menace"}'s aura`, creatureSave("wis", saveSaid("aura", featureUsed("Aura of Menace"))), "saving_throw"],
  ["authored-mote.ts, a mote's burst", `${"Goblin"}: CON save against the mote's burst`, creatureSave("con", saveSaid("against", effectUsed("motes_burst"))), "saving_throw"],
  ["mortal-bulwark.ts, Mortal Bulwark", `${"Goblin"}: CHA save against ${"Aria"}'s Mortal Bulwark (banished on a failure)`, creatureSave("cha", against("Mortal Bulwark", { of: ARIA_STRUCK, notes: ["banished"] })), "saving_throw"],
  ["mt-fb-arcane-shot.ts, an arcane shot", `${"Goblin"}: save against the ${"Grasping Arrow"}`, creatureSave("dex", saveSaid("shot", featureUsed("Grasping Arrow"))), "saving_throw"],
  ["mt-fb-wild-surge.ts, shadowy tendrils", `${"Goblin"}: ${"con".toUpperCase()} save against ${"the tendrils"}`, creatureSave("con", saveSaid("against", effectUsed("tendrils"))), "saving_throw"],
  ["mt-fb-wild-surge.ts, a spirit's burst", `${"Goblin"}: ${"dex".toUpperCase()} save against ${"the spirit's burst"}`, creatureSave("dex", saveSaid("against", effectUsed("spirits_burst"))), "saving_throw"],
  ["mt-fb-wild-surge.ts, a bolt of light", `${"Goblin"}: ${"con".toUpperCase()} save against ${"the bolt of light"}`, creatureSave("con", saveSaid("against", effectUsed("bolt_of_light"))), "saving_throw"],
  ["magic-users-nemesis.ts, Magic-User's Nemesis", `${"Goblin"}: WIS save against ${"Aria"}'s ${"Magic-User's Nemesis"}`, creatureSave("wis", against("Magic-User's Nemesis", { of: ARIA_STRUCK })), "saving_throw"],
  ["srd-defenses.ts, Nature's Sanctuary", `${"Goblin"}: WIS save against ${"Aria"}'s Nature's Sanctuary`, creatureSave("wis", against("Nature's Sanctuary", { of: ARIA_STRUCK })), "saving_throw"],
  ["spell-thief.ts, Spell Thief", `${"Goblin"}: ${ABILITY_NAMES.wis} save against ${"Aria"}'s Spell Thief`, creatureSave("wis", saveSaid("whole", featureUsed("Spell Thief"), { of: ARIA_STRUCK })), "saving_throw"],
  // A character's saves.
  ["ar-ws-wild-surge.ts, a friend a surge's burst caught", `${"Aria"}: ${"con".toUpperCase()} save against ${"Wild Magic Surge"}`, characterSave("con", against("Wild Magic Surge", { named: true })), "saving_throw"],
  ["pc-damage.ts, Relentless Rage", viaFeatureSave("con", "Relentless Rage"), featureSave("con", saveSaid("with", featureUsed("Relentless Rage"))), "saving_throw"],
  ["pc-damage.ts, Strength of the Grave", viaFeatureSave("cha", "Strength of the Grave"), featureSave("cha", saveSaid("with", featureUsed("Strength of the Grave"))), "saving_throw"],
  ["feature-spends.ts, Indomitable", viaFeatureSave("wis", "Indomitable reroll"), featureSave("wis", saveSaid("rerolled", featureUsed("Indomitable")), "frightened"), "saving_throw"],
  ["feature-spends.ts, Bulwark", viaFeatureSave("wis", "Bulwark reroll"), featureSave("wis", saveSaid("rerolled", featureUsed("Bulwark")), "frightened"), "saving_throw"],
  ["authored-spend-more.ts, a spend that rolls the last failed save again", viaFeatureSave("dex", `${"Fanatical Focus"} reroll`), featureSave("dex", saveSaid("rerolled", featureUsed("Fanatical Focus"))), "saving_throw"],
  ["genre-gh-horror-plays.ts, a play that rolls a failed save again", viaFeatureSave("wis", `${"Peer Review"} reroll`), featureSave("wis", saveSaid("rerolled", featureUsed("Peer Review")), "frightened"), "saving_throw"],
  // The checks.
  ["authored-spend-effects.ts, the character's side of a feature's contest", viaHelper(`${"Aria"}: ${skillLabel("insight")} against ${"Goblin"}'s ${skillLabel("deception")}`, "insight"), characterCheck({ skill: "insight" }, checkSaid("against_skill", { from: skillUsed("deception"), of: foeTarget(GOBLIN), named: true })), "skill_check"],
  ["authored-spend-effects.ts, the creature's side of it", viaCard(`${"Goblin"}: ${skillLabel("deception")} against ${"Aria"}'s ${skillLabel("insight")}`), foeCheckParts(GOBLIN, { skill: "deception" }, checkSaid("against_skill", { from: skillUsed("insight"), of: ARIA_STRUCK })), "skill_check"],
  ["genre-a-cyberpunk-spends.ts, a failed check rolled again by its skill", viaHelper(`${"Grease the Wheels"} reroll`, "persuasion"), characterCheck({ skill: "persuasion" }, checkSaid("rerolled", { from: featureUsed("Grease the Wheels") })), "skill_check"],
  ["genre-a-cyberpunk-spends.ts, the same by bare Charisma", viaHelper(`${"Grease the Wheels"} reroll`, "cha"), characterCheck({ ability: "cha" }, checkSaid("rerolled", { from: featureUsed("Grease the Wheels") })), "ability_check"],
  ["genre-cc-a-checks.ts, a failed check of a feature's skills rolled again", viaHelper(`${"Silver Tongue"} reroll`, "deception"), characterCheck({ skill: "deception" }, checkSaid("rerolled", { from: featureUsed("Silver Tongue") })), "skill_check"],
  ["genre-gb-aeronaut.ts, Grapnel Ace", viaHelper("Grapnel Ace", "athletics"), characterCheck({ skill: "athletics" }, checkSaid("feature", { from: featureUsed("Grapnel Ace") })), "skill_check"],
  ["genre-gh-horror-plays.ts, Rite of Severance", viaHelper("Rite of Severance: Wisdom, with advantage", "wis"), characterCheck({ ability: "wis" }, checkSaid("feature_advantage", { from: featureUsed("Rite of Severance") })), "ability_check"],
];
const featureSite = (site) => FEATURE_SITES.find(([name]) => name === site);
// The engine's own names added with the family for what a feature's save is
// against.
const FEATURE_EFFECT_IDS = ["motes_burst", "tendrils", "spirits_burst", "bolt_of_light"];

test("each save and check of a feature stores the sentence its site wrote by hand before, word for word", () => {
  // A row for each call that moved: the barbarian's surge by the three that
  // go through its one helper, and the fixer's reroll by each arm of its
  // line, a skill's and bare Charisma's.
  assert.equal(FEATURE_SITES.length, 54);
  assert.equal(new Set(FEATURE_SITES.map(([site]) => site)).size, 54);
  for (const [site, before, parts, kind] of FEATURE_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    // A character's own roll may be on the player's own dice.
    if ((parts.save ?? parts.check).who?.kind !== "enemy") {
      assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    }
    const roll = { kind, detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · ${KIND_LABELS[kind]} (${before})`, site);
    assert.equal(rollCardLabel(en, roll, undefined), `${KIND_LABELS[kind]} (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // A character fighting the party saves through the character's door, which
  // the creature's hands the same words with the character named in front
  // (forced-save.ts rollEnemySave): the sentence a creature's save says.
  assert.equal(rollSentence({ parts: characterSave("wis", { ...against("Turn the Faithless"), named: true }) }), `${"Aria"}: WIS save against ${"Turn the Faithless"}`);
  // The Swashbuckler's contest is the same two lines by other skills.
  assert.equal(rollSentence({ parts: characterCheck({ skill: "persuasion" }, checkSaid("against_skill", { from: skillUsed("insight"), of: foeTarget(GOBLIN), named: true })) }), viaHelper(`${"Aria"}: ${skillLabel("persuasion")} against ${"Goblin"}'s ${skillLabel("insight")}`, "persuasion"));
  assert.equal(rollSentence({ parts: foeCheckParts(GOBLIN, { skill: "insight" }, checkSaid("against_skill", { from: skillUsed("persuasion"), of: ARIA_STRUCK })) }), viaCard(`${"Goblin"}: ${skillLabel("insight")} against ${"Aria"}'s ${skillLabel("persuasion")}`));
});

test("every sentence, the note and the engine's names added with a feature's saves and checks are held by a site", () => {
  const saves = FEATURE_SITES.filter(([, , parts]) => parts.save).map(([, , parts]) => parts);
  const checks = FEATURE_SITES.filter(([, , parts]) => parts.check).map(([, , parts]) => parts);
  assert.equal(saves.length, 47);
  assert.equal(checks.length, 7);
  assert.deepEqual(Object.keys(SAVE_WORDS).filter((id) => isFeatureSave({ say: id })), ["aura", "shot", "whole", "with", "rerolled"]);
  assert.deepEqual(Object.keys(CHECK_WORDS).filter((id) => isFeatureCheck({ say: id })), ["against_skill", "rerolled", "feature", "feature_advantage"]);
  const savesSaid = new Set(saves.map((parts) => parts.save.say));
  const checksSaid = new Set(checks.map((parts) => parts.check.say));
  assert.deepEqual(Object.keys(SAVE_WORDS).filter((id) => isFeatureSave({ say: id }) && !savesSaid.has(id)), []);
  assert.deepEqual(Object.keys(CHECK_WORDS).filter((id) => isFeatureCheck({ say: id }) && !checksSaid.has(id)), []);
  // The family's other saves say the two sentences a cast's save has.
  assert.deepEqual([...savesSaid].filter((id) => !isFeatureSave({ say: id })).sort(), ["against", "vs"]);
  // The one note, and the four names.
  assert.deepEqual([...new Set(saves.flatMap((parts) => (parts.notes ?? []).map((note) => note.engine)))], ["banished"]);
  assert.equal(ROLL_NOTES.banished, "banished on a failure");
  const names = saves.map((parts) => parts.save.from).filter((from) => from.kind === "effect");
  assert.deepEqual(names.map((from) => from.key), FEATURE_EFFECT_IDS);
  assert.deepEqual(names.map((from) => from.name), ["the mote's burst", "the tendrils", "the spirit's burst", "the bolt of light"]);
  for (const id of FEATURE_EFFECT_IDS) {
    assert.deepEqual(effectUsed(id), { kind: "effect", key: id, name: ROLL_EFFECTS[id] });
  }
  // Every other save of the family is against a feature by its name.
  assert.equal(saves.filter((parts) => parts.save.from.kind === "feature").length, 43);
});

test("a feature is named as it was written, with no key, and is never put into another language; the other side's skill of a contest is named by its id", () => {
  assert.deepEqual(featureUsed("Turn Undead"), { kind: "feature", name: "Turn Undead" });
  assert.deepEqual(against("Turn Undead"), { say: "against", from: { kind: "feature", name: "Turn Undead" } });
  // The features' names have no table a bare name is looked up in: one named
  // like a word of the interface, a spell or a weapon is shown as written.
  for (const name of ["Log", "Turn", "Close", "Hide", "Light", "Bite", "Fireball", "Longbow"]) {
    assert.equal(rollWords(fr, creatureSave("wis", against(name))), `Goblin : jet de sauvegarde de SAG contre ${name}`, `a feature called ${name}`);
    assert.equal(rollWords(es, creatureSave("wis", against(name))), `Goblin: salvación de SAB contra ${name}`, `a feature called ${name}`);
  }
  assert.equal(translate("fr", "Log"), "Journal");
  assert.notEqual(contentName("spells", "Fireball", "fr"), "Fireball");
  assert.deepEqual(skillUsed("deception"), { kind: "skill", key: "deception", name: "Deception" });
  assert.deepEqual(skillUsed("sleight_of_hand"), { kind: "skill", key: "sleight_of_hand", name: "Sleight of Hand" });
  // A skill the list lacks is said as it was handed.
  assert.deepEqual(skillUsed("lockpicking"), { kind: "skill", key: "lockpicking", name: "lockpicking" });
  assert.equal(rollWords(fr, characterCheck({ skill: "insight" }, checkSaid("against_skill", { from: skillUsed("lockpicking"), of: foeTarget(GOBLIN), named: true }))), "Aria : Perspicacité contre lockpicking de Goblin : Perspicacité");
});

test("a feature's save or check keeps what a rule reads back of it: its ability, its skill, and what a save rolled again resists", () => {
  for (const [site, before, parts, kind] of FEATURE_SITES) {
    const stored = { detail: before, parts };
    const used = parts.used;
    assert.equal(kind, parts.save ? "saving_throw" : used.kind === "skill" ? "skill_check" : "ability_check", site);
    assert.equal(rollSkill(stored), used.kind === "skill" ? used.key : null, site);
    assert.equal(rollAbility(stored), used.kind === "ability" ? used.key : null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
    assert.equal(parts.purpose, undefined, site);
  }
  // The same rows read by their old sentences alone, as one stored before
  // these fields is: the two readings agree, but for two rows where the
  // fields say what the sentence did not. An arcane shot's sentence names no
  // ability; and the contest's names two skills, of which its reader took
  // the other side's.
  const shot = "mt-fb-arcane-shot.ts, an arcane shot";
  const contest = "authored-spend-effects.ts, the character's side of a feature's contest";
  for (const [site, before, parts] of FEATURE_SITES.filter(([name]) => name !== shot && name !== contest)) {
    const old = { detail: before, parts: null };
    assert.equal(parts.used.kind === "skill" ? rollSkill(old) : rollAbility(old), parts.used.key, `${site}, read as a row from before its fields`);
  }
  assert.equal(rollAbility({ detail: featureSite(shot)[1], parts: null }), null);
  assert.equal(rollAbility({ detail: featureSite(shot)[1], parts: featureSite(shot)[2] }), "dex");
  assert.equal(rollSkill({ detail: featureSite(contest)[1], parts: null }), "deception");
  assert.equal(rollSkill({ detail: featureSite(contest)[1], parts: featureSite(contest)[2] }), "insight");
  // A creature's save, as its door makes it.
  assert.deepEqual(featureSite("death-strike.ts, Death Strike")[2], { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "against", from: { kind: "feature", name: "Death Strike" }, who: GOBLIN_SAVES }, worded: CAST_WORDS_VERSION });
  assert.deepEqual(featureSite("mortal-bulwark.ts, Mortal Bulwark")[2], { used: { kind: "ability", key: "cha", name: "Charisma" }, save: { say: "against", from: { kind: "feature", name: "Mortal Bulwark" }, of: ARIA_STRUCK, who: GOBLIN_SAVES }, notes: [{ engine: "banished" }], worded: FEATURE_WORDS_VERSION });
  // A save a feature rolls again: what the first one resisted, where the
  // resolver was told it, is on the new row too, for a feature that rolls
  // that one again (Indomitable, then Bulwark) and the traits keyed to it.
  const again = featureSite("feature-spends.ts, Indomitable")[2];
  assert.deepEqual(again, { used: { kind: "ability", key: "wis", name: "Wisdom" }, resists: "frightened", save: { say: "rerolled", from: { kind: "feature", name: "Indomitable" }, who: ARIA_STRUCK }, worded: FEATURE_WORDS_VERSION });
  assert.equal(rollResists({ detail: "", parts: again }), "frightened");
  assert.equal(rollResists({ detail: "", parts: featureSite("authored-spend-more.ts, a spend that rolls the last failed save again")[2] }), undefined);
  assert.equal(rollResists({ detail: "", parts: featureSite("pc-damage.ts, Relentless Rage")[2] }), undefined);
  // The contest: each side's own skill is the roll's, the other's is what
  // the sentence names beside it.
  assert.deepEqual(featureSite(contest)[2], { used: { kind: "skill", key: "insight", name: "Insight" }, check: { say: "against_skill", from: { kind: "skill", key: "deception", name: "Deception" }, of: GOBLIN_SAVES, who: ARIA_STRUCK, tail: true }, worded: FEATURE_WORDS_VERSION });
  assert.deepEqual(featureSite("authored-spend-effects.ts, the creature's side of it")[2], { used: { kind: "skill", key: "deception", name: "Deception" }, check: { say: "against_skill", from: { kind: "skill", key: "insight", name: "Insight" }, of: ARIA_STRUCK, who: GOBLIN_SAVES }, worded: FEATURE_WORDS_VERSION });
  assert.equal(rollSkill({ detail: "", parts: featureSite("authored-spend-effects.ts, the creature's side of it")[2] }), "deception");
  // A check a feature rolls again or under its own name names nobody in
  // front, as its sentence did not.
  assert.deepEqual(featureSite("genre-gb-aeronaut.ts, Grapnel Ace")[2], { used: { kind: "skill", key: "athletics", name: "Athletics" }, check: { say: "feature", from: { kind: "feature", name: "Grapnel Ace" }, tail: true }, worded: FEATURE_WORDS_VERSION });
});

test("a feature's save that says nothing new is still the third version of the words, and one said in a way added with them, and each of their checks, is the seventh", () => {
  assert.equal(FEATURE_WORDS_VERSION, 7);
  for (const [site, , parts] of FEATURE_SITES) {
    assert.equal(makesWords(parts), true, site);
    // The third version's reader has the two sentences a cast's save says,
    // shows a feature's name as written, and says whose it is. It would say
    // a sentence it does not know as the plainest of them, a note it does
    // not know by its id, and one of the four names in English whatever the
    // language: such a save is made in the seventh, so that reader shows its
    // stored sentence. No earlier reader has any of these checks.
    const save = parts.save;
    const knows = Boolean(save) && ["against", "vs"].includes(save.say) && !(save.from.kind === "effect" && FEATURE_EFFECT_IDS.includes(save.from.key)) && !(parts.notes ?? []).some((note) => note.engine === "banished");
    assert.equal(parts.worded, knows ? CAST_WORDS_VERSION : FEATURE_WORDS_VERSION, site);
    assert.equal(save ? isFeatureSave(save, parts.notes ?? []) : isFeatureCheck(parts.check), !knows, site);
  }
  const third = FEATURE_SITES.filter(([, , parts]) => parts.worded === CAST_WORDS_VERSION);
  const seventh = FEATURE_SITES.filter(([, , parts]) => parts.worded === FEATURE_WORDS_VERSION);
  assert.equal(third.length, 33);
  assert.equal(seventh.length, 21);
  // The third's: every creature's save against a feature by its name alone,
  // and these four.
  assert.deepEqual(third.filter(([, , parts]) => parts.save.say !== "against" || parts.save.of || parts.save.who.kind !== "enemy").map(([site]) => site), [
    "attack-blow.ts, a maneuver's rider, recorded by its site",
    "magic-users-nemesis.ts, Magic-User's Nemesis",
    "srd-defenses.ts, Nature's Sanctuary",
    "ar-ws-wild-surge.ts, a friend a surge's burst caught",
  ]);
  // The seventh's: fourteen saves and the seven checks.
  assert.deepEqual(seventh.filter(([, , parts]) => parts.save).map(([site]) => site), [
    "aura-menace.ts, the aura a creature begins its turn in",
    "authored-mote.ts, a mote's burst",
    "mortal-bulwark.ts, Mortal Bulwark",
    "mt-fb-arcane-shot.ts, an arcane shot",
    "mt-fb-wild-surge.ts, shadowy tendrils",
    "mt-fb-wild-surge.ts, a spirit's burst",
    "mt-fb-wild-surge.ts, a bolt of light",
    "spell-thief.ts, Spell Thief",
    "pc-damage.ts, Relentless Rage",
    "pc-damage.ts, Strength of the Grave",
    "feature-spends.ts, Indomitable",
    "feature-spends.ts, Bulwark",
    "authored-spend-more.ts, a spend that rolls the last failed save again",
    "genre-gh-horror-plays.ts, a play that rolls a failed save again",
  ]);
  assert.equal(seventh.filter(([, , parts]) => parts.check).length, 7);
  // The note alone makes a save the seventh, and so does one of the names.
  assert.equal(creatureSave("cha", against("Mortal Bulwark", { of: ARIA_STRUCK })).worded, CAST_WORDS_VERSION);
  assert.equal(creatureSave("cha", against("Mortal Bulwark", { of: ARIA_STRUCK, notes: ["hurt"] })).worded, CAST_WORDS_VERSION);
  assert.equal(creatureSave("cha", against("Mortal Bulwark", { of: ARIA_STRUCK, notes: ["banished"] })).worded, FEATURE_WORDS_VERSION);
  assert.equal(characterSave("dex", saveSaid("vs", effectUsed("tendrils"))).worded, FEATURE_WORDS_VERSION);
  // The engine's earlier names, and the earlier sentences, stay where they were.
  assert.equal(characterSave("dex", saveSaid("vs", effectUsed("area"))).worded, CAST_WORDS_VERSION);
  assert.equal(characterSave("wis", saveSaid("end", conditionUsed("frightened"))).worded, SAVE_WORDS_VERSION);
  assert.equal(forcedSaveParts(saveParts("dex"), saveSaid("asked"), null).worded, ASKED_WORDS_VERSION);
  for (const [site, , parts] of [...CHECK_SITES, ...ASKED_SITES.filter(([, , made]) => made.check)]) {
    assert.equal(isFeatureCheck(parts.check), false, site);
  }
  for (const [site, , parts] of [...SAVE_SITES, ...LATER_SAVE_SITES]) {
    assert.equal(isFeatureSave(parts.save, parts.notes ?? []), false, site);
  }
  assert.equal(isFeatureSave({ say: "toString" }), false, "an id that is no sentence of the engine's is none of the feature's");
  assert.equal(isFeatureSave({ say: "against", from: { kind: "effect", key: "toString", name: "toString" } }), false);
  assert.equal(isFeatureSave({ say: "against" }, [{ engine: "toString" }, { typed: "banished" }]), false);
  assert.equal(isFeatureCheck({ say: "toString" }), false);
  // A build that does not know the seventh version shows the stored sentence.
  const tendrils = featureSite("mt-fb-wild-surge.ts, shadowy tendrils")[2];
  assert.equal(makesWords({ ...tendrils, worded: GM_DICE_VERSION + 1 }), false);
  assert.equal(rollCardLabel(fr, { kind: "saving_throw", detail: "Goblin: CON save against the tendrils", attacker: null, parts: { ...tendrils, worded: GM_DICE_VERSION + 1 } }, undefined), `${translate("fr", "Saving throw")} (Goblin: CON save against the tendrils)`);
  const grapnel = featureSite("genre-gb-aeronaut.ts, Grapnel Ace")[2];
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: "Grapnel Ace: athletics", attacker: null, parts: { ...grapnel, worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Grapnel Ace: athletics)`);
});

test("a French table reads a feature's saves and checks in French, with the feature's name as it was written", () => {
  const [str, dex, con, wis, cha] = ["STR", "DEX", "CON", "WIS", "CHA"].map((code) => translate("fr", code));
  assert.deepEqual([str, wis], ["FOR", "SAG"]);
  const read = (site) => rollWords(fr, featureSite(site)[2]);
  // Against a feature, as a cast's save is said.
  assert.equal(read("feature-spends.ts, a turning beyond Turn Undead"), "Goblin : jet de sauvegarde de SAG contre Turn the Faithless");
  assert.equal(read("death-strike.ts, Death Strike"), `Goblin : jet de sauvegarde de ${con} contre Death Strike`);
  assert.equal(read("ar-ws-wild-surge.ts, a friend a surge's burst caught"), `Aria : jet de sauvegarde de ${con} contre Wild Magic Surge`);
  assert.equal(read("attack-blow.ts, a maneuver's rider, recorded by its site"), "Goblin : jet de sauvegarde de FOR contre Trip Attack");
  // Whose it is: the owner's name as written, after the thing.
  assert.equal(read("magic-users-nemesis.ts, Magic-User's Nemesis"), "Goblin : jet de sauvegarde de SAG contre Magic-User's Nemesis de Aria");
  assert.equal(read("srd-defenses.ts, Nature's Sanctuary"), "Goblin : jet de sauvegarde de SAG contre Nature's Sanctuary de Aria");
  // The note.
  assert.equal(read("mortal-bulwark.ts, Mortal Bulwark"), `Goblin : jet de sauvegarde de ${cha} contre Mortal Bulwark de Aria (banni en cas d’échec)`);
  // The sentences added with the family.
  assert.equal(read("aura-menace.ts, the aura a creature begins its turn in"), "Goblin : jet de sauvegarde de SAG contre l’aura de Aura of Menace");
  assert.equal(read("mt-fb-arcane-shot.ts, an arcane shot"), "Goblin : jet de sauvegarde contre Grasping Arrow");
  // The ability by its whole name, as the sentence says it.
  assert.equal(read("spell-thief.ts, Spell Thief"), "Goblin : jet de sauvegarde de Sagesse contre Spell Thief de Aria");
  assert.equal(rollWords(fr, creatureSave("cha", saveSaid("whole", featureUsed("Spell Thief"), { of: ARIA_STRUCK }))), `Goblin : jet de sauvegarde de ${translate("fr", "Charisma")} contre Spell Thief de Aria`);
  assert.equal(read("pc-damage.ts, Relentless Rage"), `Aria : jet de sauvegarde de ${con}, Relentless Rage`);
  assert.equal(read("pc-damage.ts, Strength of the Grave"), `Aria : jet de sauvegarde de ${cha}, Strength of the Grave`);
  assert.equal(read("feature-spends.ts, Indomitable"), "Aria : jet de sauvegarde de SAG, relance de Indomitable");
  assert.equal(read("authored-spend-more.ts, a spend that rolls the last failed save again"), `Aria : jet de sauvegarde de ${dex}, relance de Fanatical Focus`);
  // The engine's own names for a part of a feature, each by its id.
  assert.equal(read("authored-mote.ts, a mote's burst"), `Goblin : jet de sauvegarde de ${con} contre l’explosion de la particule`);
  assert.equal(read("mt-fb-wild-surge.ts, shadowy tendrils"), `Goblin : jet de sauvegarde de ${con} contre les vrilles`);
  assert.equal(read("mt-fb-wild-surge.ts, a spirit's burst"), `Goblin : jet de sauvegarde de ${dex} contre l’explosion de l’esprit`);
  assert.equal(read("mt-fb-wild-surge.ts, a bolt of light"), `Goblin : jet de sauvegarde de ${con} contre le trait de lumière`);
  // The contest: both skills by the names a French sheet shows.
  assert.equal(read("authored-spend-effects.ts, the character's side of a feature's contest"), "Aria : Perspicacité contre Tromperie de Goblin : Perspicacité");
  assert.equal(read("authored-spend-effects.ts, the creature's side of it"), "Goblin : Tromperie contre Perspicacité de Aria");
  // A check rolled again, and one under its feature's name.
  assert.equal(read("genre-cc-a-checks.ts, a failed check of a feature's skills rolled again"), "relance de Silver Tongue : Tromperie");
  assert.equal(read("genre-a-cyberpunk-spends.ts, the same by bare Charisma"), `relance de Grease the Wheels : ${cha}`);
  assert.equal(read("genre-gb-aeronaut.ts, Grapnel Ace"), "Grapnel Ace : Athlétisme");
  assert.equal(read("genre-gh-horror-plays.ts, Rite of Severance"), "Rite of Severance : Sagesse, avec avantage : SAG");
  // The cards, and dice rolled at the table.
  const rage = featureSite("pc-damage.ts, Relentless Rage")[2];
  assert.equal(saveCard(rage, fr, "Aria"), `Aria · ${translate("fr", "Saving throw")} (Aria : jet de sauvegarde de ${con}, Relentless Rage)`);
  assert.equal(saveCard(featureSite("mt-fb-wild-surge.ts, shadowy tendrils")[2]), `${translate("fr", "Saving throw")} (Goblin : jet de sauvegarde de ${con} contre les vrilles)`);
  assert.equal(rollWords(fr, atDoor(rage, true)), `Aria : jet de sauvegarde de ${con}, Relentless Rage (${translate("fr", "physical", { context: "roll.dice" })})`);
  const grapnel = featureSite("genre-gb-aeronaut.ts, Grapnel Ace")[2];
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: rollSentence({ parts: grapnel }), attacker: null, parts: grapnel }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Grapnel Ace : Athlétisme)`);
});

test("a Spanish table reads a feature's saves and checks in Spanish, with a skill by its English name", () => {
  const [str, dex, con, wis, cha] = ["STR", "DEX", "CON", "WIS", "CHA"].map((code) => translate("es", code));
  assert.deepEqual([str, dex, wis, cha], ["FUE", "DES", "SAB", "CAR"]);
  const read = (site) => rollWords(es, featureSite(site)[2]);
  assert.equal(read("feature-spends.ts, a turning beyond Turn Undead"), "Goblin: salvación de SAB contra Turn the Faithless");
  assert.equal(read("attack-blow.ts, a maneuver's rider, recorded by its site"), "Goblin: salvación de FUE contra Trip Attack");
  assert.equal(read("magic-users-nemesis.ts, Magic-User's Nemesis"), "Goblin: salvación de SAB contra Magic-User's Nemesis de Aria");
  assert.equal(read("mortal-bulwark.ts, Mortal Bulwark"), "Goblin: salvación de CAR contra Mortal Bulwark de Aria (desterrado si falla)");
  assert.equal(read("aura-menace.ts, the aura a creature begins its turn in"), "Goblin: salvación de SAB contra el aura de Aura of Menace");
  assert.equal(read("mt-fb-arcane-shot.ts, an arcane shot"), "Goblin: salvación contra Grasping Arrow");
  assert.equal(read("spell-thief.ts, Spell Thief"), "Goblin: salvación de Sabiduría contra Spell Thief de Aria");
  assert.equal(read("pc-damage.ts, Relentless Rage"), `Aria: salvación de ${con}, Relentless Rage`);
  assert.equal(read("feature-spends.ts, Indomitable"), "Aria: salvación de SAB, nueva tirada de Indomitable");
  assert.equal(read("authored-mote.ts, a mote's burst"), `Goblin: salvación de ${con} contra el estallido de la mota`);
  assert.equal(read("mt-fb-wild-surge.ts, shadowy tendrils"), `Goblin: salvación de ${con} contra los zarcillos`);
  assert.equal(read("mt-fb-wild-surge.ts, a spirit's burst"), "Goblin: salvación de DES contra el estallido del espíritu");
  assert.equal(read("mt-fb-wild-surge.ts, a bolt of light"), `Goblin: salvación de ${con} contra el rayo de luz`);
  assert.equal(read("authored-spend-effects.ts, the character's side of a feature's contest"), "Aria: Insight contra Deception de Goblin: Insight");
  assert.equal(read("authored-spend-effects.ts, the creature's side of it"), "Goblin: Deception contra Insight de Aria");
  assert.equal(read("genre-a-cyberpunk-spends.ts, a failed check rolled again by its skill"), "nueva tirada de Grease the Wheels: Persuasion");
  assert.equal(read("genre-gb-aeronaut.ts, Grapnel Ace"), "Grapnel Ace: Athletics");
  assert.equal(read("genre-gh-horror-plays.ts, Rite of Severance"), "Rite of Severance: Sabiduría, con ventaja: SAB");
});

test("every sentence, the note and the engine's names added with a feature's saves and checks have their line in French and in Spanish", () => {
  const catalogs = { fr: JSON.parse(readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")).messages, es: JSON.parse(readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8")).messages };
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  // A check a feature rolls under its own name is one slot alone, with no
  // word of its own to put into a language.
  const sentences = [
    ...Object.entries(SAVE_WORDS).filter(([id]) => isFeatureSave({ say: id })),
    ...Object.entries(CHECK_WORDS).filter(([id]) => isFeatureCheck({ say: id }) && id !== "feature"),
  ].map(([, sentence]) => sentence);
  assert.equal(sentences.length, 8);
  const words = [...sentences, ROLL_NOTES.banished, ...FEATURE_EFFECT_IDS.map((id) => ROLL_EFFECTS[id])];
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.notEqual(line, english, `${english}, in ${locale}`);
      // Each slot the English has is in the line, and no other.
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a feature's save or check names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const sent = (parts, kind = "saving_throw", names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind, detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit(?! Captain)/.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // A hidden creature that rolls a feature's save, and a seen one whose name
  // holds its name.
  const turned = (foe) => sent(forcedSaveParts(saveParts("wis"), against("Turn the Faithless"), foeTarget(foe)));
  assert.deepEqual(clean(turned(bandit)).parts.save.who, { kind: "unseen" });
  assert.equal(turned(bandit).detail, "Someone unseen: WIS save against Turn the Faithless");
  assert.equal(turned(captain).detail, "Bandit Captain: WIS save against Turn the Faithless");
  assert.deepEqual(turned(captain).parts.save.who, foeTarget(captain));
  assert.equal(rollCardLabel(fr, turned(bandit), undefined), `${translate("fr", "Saving throw")} (Quelqu’un hors de vue : jet de sauvegarde de SAG contre Turn the Faithless)`);
  // One of the sentences added with the family, and the engine's own name.
  const shot = (foe) => sent(forcedSaveParts(saveParts("dex"), saveSaid("shot", featureUsed("Grasping Arrow")), foeTarget(foe)));
  assert.equal(clean(shot(bandit)).detail, "Someone unseen: save against the Grasping Arrow");
  assert.equal(shot(captain).detail, "Bandit Captain: save against the Grasping Arrow");
  const caught = (foe) => sent(forcedSaveParts(saveParts("con"), saveSaid("against", effectUsed("tendrils")), foeTarget(foe)));
  assert.equal(clean(caught(bandit)).detail, "Someone unseen: CON save against the tendrils");
  assert.equal(rollWords(fr, caught(bandit).parts), "Quelqu’un hors de vue : jet de sauvegarde de CON contre les vrilles");
  // With no name to hide (the hidden creature shares a seen one's name), its id still is.
  assert.equal(sent(forcedSaveParts(saveParts("wis"), against("Turn the Faithless"), foeTarget(bandit)), "saving_throw", []).detail, "Someone unseen: WIS save against Turn the Faithless");
  // A character fighting the party, kept from the table, whose feature a
  // creature saves against.
  const warded = sent(creatureSave("cha", against("Mortal Bulwark", { of: sheetTarget({ id: "bandit-1", name: "Bandit" }), notes: ["banished"] })));
  assert.deepEqual(clean(warded).parts.save.of, { kind: "unseen" });
  assert.equal(warded.detail, "Goblin: CHA save against someone unseen's Mortal Bulwark (banished on a failure)");
  assert.deepEqual(warded.parts.notes, [{ engine: "banished" }]);
  // The contest: the hidden creature whose skill a character's is against,
  // and a seen one whose name holds its name.
  const reads = (foe) => sent(characterCheck({ skill: "insight" }, checkSaid("against_skill", { from: skillUsed("deception"), of: foeTarget(foe), named: true })), "skill_check");
  assert.deepEqual(clean(reads(bandit)).parts.check.of, { kind: "unseen" });
  assert.equal(reads(bandit).detail, "Aria: Insight against someone unseen's Deception: insight");
  assert.equal(reads(captain).detail, "Aria: Insight against Bandit Captain's Deception: insight");
  assert.deepEqual(reads(captain).parts.check.of, foeTarget(captain));
  assert.equal(rollCardLabel(fr, reads(bandit), "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria : Perspicacité contre Tromperie de quelqu’un hors de vue : Perspicacité)`);
  // Its own side of it: it opens the sentence.
  const lies = (foe) => sent(foeCheckParts(foe, { skill: "deception" }, checkSaid("against_skill", { from: skillUsed("insight"), of: ARIA_STRUCK })), "skill_check");
  assert.deepEqual(clean(lies(bandit)).parts.check.who, { kind: "unseen" });
  assert.equal(lies(bandit).detail, "Someone unseen: Deception against Aria's Insight");
  assert.equal(lies(captain).detail, "Bandit Captain: Deception against Aria's Insight");
  // A feature's name is text, read as any is, and never opens a save's sentence.
  const bane = sent(creatureSave("wis", against("Bandit's Bane")));
  assert.equal(clean(bane).detail, "Goblin: WIS save against someone unseen's Bane");
  assert.equal(bane.parts.save.from.name, "someone unseen's Bane");
  // The engine's own ids stay whatever a creature is called: with a creature
  // named "Aura", "Tendrils", "Banished" or "Insight" kept from the table,
  // the roll is still said.
  const other = new Set(["s-1"]);
  const aura = sent(creatureSave("wis", saveSaid("aura", featureUsed("Aura of Menace"))), "saving_throw", ["Aura"], other);
  assert.equal(aura.parts.save.say, "aura");
  const tendrils = sent(creatureSave("con", saveSaid("against", effectUsed("tendrils"))), "saving_throw", ["Tendrils"], other);
  assert.equal(tendrils.parts.save.from.key, "tendrils");
  assert.equal(rollWords(fr, tendrils.parts), "Goblin : jet de sauvegarde de CON contre les vrilles");
  const banished = sent(creatureSave("cha", against("Mortal Bulwark", { of: ARIA_STRUCK, notes: ["banished"] })), "saving_throw", ["Banished"], other);
  assert.deepEqual(banished.parts.notes, [{ engine: "banished" }]);
  assert.equal(banished.detail, "Goblin: CHA save against Aria's Mortal Bulwark (banished on a failure)");
  const insight = sent(characterCheck({ skill: "insight" }, checkSaid("against_skill", { from: skillUsed("deception"), of: foeTarget(GOBLIN), named: true })), "skill_check", ["Insight"], other);
  assert.equal(insight.parts.used.key, "insight");
  assert.equal(insight.parts.check.from.key, "deception");
  assert.equal(insight.detail, "Aria: Insight against Goblin's Deception: insight");
  // In English too: the engine's own name and a skill are said by their id,
  // and what the name field holds once a hidden creature's name is replaced
  // in it is never read.
  assert.equal(tendrils.detail, "Goblin: CON save against the tendrils");
  assert.equal(rollWords(en, tendrils.parts), "Goblin: CON save against the tendrils");
  const burst = sent(creatureSave("dex", saveSaid("against", effectUsed("spirits_burst"))), "saving_throw", ["Spirit"], other);
  assert.equal(burst.detail, "Goblin: DEX save against the spirit's burst");
  const theirs = sent(characterCheck({ skill: "insight" }, checkSaid("against_skill", { from: skillUsed("deception"), of: foeTarget(GOBLIN), named: true })), "skill_check", ["Deception"], other);
  assert.equal(theirs.detail, "Aria: Insight against Goblin's Deception: insight");
  // What a person named in words of their own is still read as text.
  const typed = sent(creatureSave("dex", saveSaid("against", namedUsed("the Spirit's burst"))), "saving_throw", ["Spirit"], other);
  assert.equal(typed.detail, "Goblin: DEX save against the someone unseen's burst");
  // A roll of another kind that names one of the family's engine names, or
  // carries its note, is the seventh version through every builder.
  assert.equal(castParts(effectUsed("spirits_burst"), foeTarget(GOBLIN)).worded, FEATURE_WORDS_VERSION);
  assert.equal(castParts(effectUsed("the_effect"), foeTarget(GOBLIN)).worded, WORDS_VERSION);
  assert.equal(noted(castParts("Fireball", foeTarget(GOBLIN)), "banished").worded, FEATURE_WORDS_VERSION);
  assert.equal(noted(castParts("Fireball", foeTarget(GOBLIN)), "half_on_miss").worded, WORDS_VERSION);
  assert.equal(saidCheckParts(checkParts({ ability: "str" }), checkSaid("break_free_the", { from: effectUsed("tendrils") }), GOBLIN_SAVES).worded, FEATURE_WORDS_VERSION);
  assert.equal(saidCheckParts(checkParts({ ability: "str" }), checkSaid("break_free_the", { from: effectUsed("the_effect") }), GOBLIN_SAVES).worded, CHECK_WORDS_VERSION);
  // A feature's check that opens with the feature's name: one named after
  // the hidden creature keeps the capital its sentence opened with, as the
  // sentence read whole did, and takes none where a roller is named in front.
  const luck = sent(characterCheck({ skill: "persuasion" }, checkSaid("rerolled", { from: featureUsed("Bandit's Luck") })), "skill_check");
  assert.equal(luck.detail, "Someone unseen's Luck reroll: persuasion");
  clean(luck);
  const ace = sent(characterCheck({ skill: "athletics" }, checkSaid("feature", { from: featureUsed("Bandit Ace") })), "skill_check");
  assert.equal(ace.detail, "Someone unseen Ace: athletics");
  const rite = sent(characterCheck({ ability: "wis" }, checkSaid("feature_advantage", { from: featureUsed("Bandit Rite") })), "ability_check");
  assert.equal(rite.detail, "Someone unseen Rite: Wisdom, with advantage: wis");
  const named = sent(characterCheck({ skill: "persuasion" }, checkSaid("rerolled", { from: featureUsed("Bandit's Luck"), named: true })), "skill_check");
  assert.equal(named.detail, "Aria: someone unseen's Luck reroll: persuasion");
});

test("the waiting card of a feature's save and of a feature's check is sent the fields that make its words", () => {
  // A save a feature rolls again: what it resists stays on the server until
  // the roll lands.
  const kept = featureSite("feature-spends.ts, Indomitable")[2];
  assert.equal(kept.resists, "frightened");
  const sent = wordParts(kept);
  assert.deepEqual(sent, { used: { kind: "ability", key: "wis", name: "Wisdom" }, save: { say: "rerolled", from: { kind: "feature", name: "Indomitable" }, who: { kind: "sheet", name: "Aria" } }, worded: FEATURE_WORDS_VERSION });
  const pending = { kind: "saving_throw", detail: rollSentence({ parts: kept }), reason: rollSentence({ parts: kept }), parts: sent };
  assert.equal(pendingWords(en, pending), "Aria: WIS save, Indomitable reroll");
  assert.equal(pendingWords(fr, pending), "Aria : jet de sauvegarde de SAG, relance de Indomitable");
  // Its reason is its words again, not shown under a title that says them.
  assert.equal(pendingReason(fr, pending, true), "");
  assert.equal(cardReason({ kind: "saving_throw", parts: kept }), "Aria: WIS save, Indomitable reroll");
  // The contest's: the creature whose skill it is against, by name only.
  const contest = featureSite("authored-spend-effects.ts, the character's side of a feature's contest")[2];
  const dealt = wordParts(contest);
  assert.deepEqual(dealt, { used: { kind: "skill", key: "insight", name: "Insight" }, check: { say: "against_skill", from: { kind: "skill", key: "deception", name: "Deception" }, of: { kind: "enemy", name: "Goblin" }, who: { kind: "sheet", name: "Aria" }, tail: true }, worded: FEATURE_WORDS_VERSION });
  assert.equal(JSON.stringify(dealt).includes("a-goblin"), false);
  const waiting = { kind: "skill_check", detail: rollSentence({ parts: contest }), reason: rollSentence({ parts: contest }), parts: dealt };
  assert.equal(pendingWords(en, waiting), "Aria: Insight against Goblin's Deception: insight");
  assert.equal(pendingWords(fr, waiting), "Aria : Perspicacité contre Tromperie de Goblin : Perspicacité");
  assert.equal(pendingReason(fr, waiting, true), "");
  // A check under its feature's name.
  const rite = featureSite("genre-gh-horror-plays.ts, Rite of Severance")[2];
  assert.deepEqual(wordParts(rite), { used: { kind: "ability", key: "wis", name: "Wisdom" }, check: { say: "feature_advantage", from: { kind: "feature", name: "Rite of Severance" }, tail: true }, worded: FEATURE_WORDS_VERSION });
  assert.equal(pendingWords(fr, { kind: "ability_check", detail: rollSentence({ parts: rite }), reason: "", parts: wordParts(rite) }), "Rite of Severance : Sagesse, avec avantage : SAG");
  // The card and the landed roll are worded from the same fields.
  for (const [site, , made] of FEATURE_SITES) {
    for (const t of [en, fr, es]) {
      assert.equal(rollWords(t, wordParts(atDoor(made, true))), rollWords(t, atDoor(made, true)), site);
    }
  }
});

test("the family's sentences differ from the old ones in two ways: a contest says a skill of several words as the skills' list names it, and a sentence made from parts is whole, where the old helpers cut theirs to a length", () => {
  // The contest's site gave a skill's id a capital and kept its underscore.
  // Both features that roll it name skills of one word, so no sentence a
  // table has seen changes.
  const tames = characterCheck({ skill: "animal_handling" }, checkSaid("against_skill", { from: skillUsed("sleight_of_hand"), of: foeTarget(GOBLIN), named: true }));
  assert.equal(viaHelper(`${"Aria"}: ${skillLabel("animal_handling")} against ${"Goblin"}'s ${skillLabel("sleight_of_hand")}`, "animal_handling"), "Aria: Animal_handling against Goblin's Sleight_of_hand: animal_handling");
  assert.equal(rollSentence({ parts: tames }), "Aria: Animal Handling against Goblin's Sleight of Hand: animal_handling");
  const palms = foeCheckParts(GOBLIN, { skill: "sleight_of_hand" }, checkSaid("against_skill", { from: skillUsed("animal_handling"), of: ARIA_STRUCK }));
  assert.equal(viaCard(`${"Goblin"}: ${skillLabel("sleight_of_hand")} against ${"Aria"}'s ${skillLabel("animal_handling")}`), "Goblin: Sleight_of_hand against Aria's Animal_handling");
  assert.equal(rollSentence({ parts: palms }), "Goblin: Sleight of Hand against Aria's Animal Handling");
  // The feature's own helper kept 120 characters of a save's sentence
  // (contest-roll.ts rollFeatureSave), the check's helper 120 of a check's
  // (rollCharacterCheck), and the plain card 120 of the creature's side of
  // the contest: a worded roll's sentence is the one its parts make, whole.
  const long = "A feature of a table's own with a long name ".repeat(4).trim();
  assert.ok(long.length > 120);
  const save = featureSave("con", saveSaid("rerolled", featureUsed(long)));
  assert.equal(rollSentence({ parts: save }), `${"Aria"}: CON save, ${long} reroll`);
  assert.equal(viaFeatureSave("con", `${long} reroll`), `${"Aria"}: CON save, ${long} reroll`.slice(0, 120));
  assert.notEqual(rollSentence({ parts: save }), viaFeatureSave("con", `${long} reroll`));
  const check = characterCheck({ skill: "persuasion" }, checkSaid("rerolled", { from: featureUsed(long) }));
  assert.equal(rollSentence({ parts: check }), `${long} reroll: persuasion`);
  assert.notEqual(rollSentence({ parts: check }), viaHelper(`${long} reroll`, "persuasion"));
  const named = { id: "a-goblin", displayName: long };
  const side = foeCheckParts(named, { skill: "deception" }, checkSaid("against_skill", { from: skillUsed("insight"), of: ARIA_STRUCK }));
  assert.equal(rollSentence({ parts: side }), `${long}: Deception against Aria's Insight`);
  assert.notEqual(rollSentence({ parts: side }), viaCard(`${long}: ${skillLabel("deception")} against ${"Aria"}'s ${skillLabel("insight")}`));
  // And a creature's save against a feature, of which its door kept 200.
  const wide = creatureSave("wis", against(`${long} ${long}`));
  assert.equal(rollSentence({ parts: wide }), `${"Goblin"}: WIS save against ${long} ${long}`);
  assert.ok(rollSentence({ parts: wide }).length > 200);
});

// ---- the fifth family, its second part: the saves and checks the world asks for ----

// A save the world asks a character for goes through the door of the clock's
// and an affliction's saves (src/lib/dm/between-io.ts characterSave), the
// hourly saves' (endurance.ts hourlyConSaves) or a potion's (consumables.ts
// rollSave). Each hands on what the resolver says of the save (rolls.ts: its
// ability and, where its site told it, what the save resists) with the
// site's words beside, and names the character where the site says so, as
// every site of the family does.
const worldSave = (ability, said, resists) => forcedSaveParts({ ...saveParts(ability), ...(resists ? { resists } : {}) }, said, said.named ? ARIA_STRUCK : null);
// The first of those doors kept 200 characters of the sentence it stored,
// and so did the creature's door (forced-save.ts rollEnemySave).
const kept200 = (words) => words.slice(0, 200);
// A check of the family is recorded by its own site, which writes no id
// after its sentence and names the character where its sentence did.
const worldCheck = (check, said, who = said.named ? ARIA_STRUCK : null) => saidCheckParts(checkParts(check), said, who);
// The words two sites had of their own: an ability's three letters
// (hit-disease.ts) and the skills a price is haggled with (shop-tools.ts).
const HIT_DISEASE_WORD = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };
const HAGGLE_LABEL = { persuasion: "Persuasion", intimidation: "Intimidation", deception: "Deception" };
// The number a creature bleeding from a Sword of Wounding saves against
// (sword-wounding.ts).
const WOUND_DC = 15;
// The poisons are the list's own rows, by their ids, and the things carried
// are lines of a pack: each under its content row's own name.
const poisonNamed = (id) => POISONS.find((row) => row.id === id).name;
const RING = { name: "Ring of X-ray Vision" };
const AMULET = { name: "Amulet of the Planes" };
const POTION = { name: "Potion of Poison" };
const INFUSED = { name: "Longsword" };
const WOUNDING = { name: "Sword of Wounding" };
const SHOP = "The Gilded Anvil";

// Each site with the sentence it wrote by hand before, built here as the
// site built it, the parts it hands its door now, and the kind of its roll.
const WORLD_SITES = [
  // A disease's saves and a madness's, through the clock's door.
  ["afflictions.ts, a disease of the table's own caught", kept200(`${"Aria"}: ${"con".toUpperCase()} save vs ${"Marsh Ague"}`), worldSave("con", saveSaid("vs", diseaseUsed({ name: "Marsh Ague" }), { named: true }), "disease"), "saving_throw"],
  ["afflictions.ts, a disease of the table's own after a long rest", kept200(`${"Aria"}: ${"wis".toUpperCase()} save vs ${"Marsh Ague"} after a long rest`), worldSave("wis", saveSaid("after_rest", diseaseUsed({ name: "Marsh Ague" }), { named: true }), "disease"), "saving_throw"],
  // One of the SRD's three, by the row its site is handed.
  ...Object.values(DISEASES).map((disease) => [`afflictions.ts, ${disease.name} caught`, kept200(`${"Aria"}: CON save vs ${disease.name}`), worldSave("con", saveSaid("vs", diseaseUsed(disease), { named: true }), "disease"), "saving_throw"]),
  ["afflictions.ts, a madness resisted", kept200(`${"Aria"}: ${"wis".toUpperCase()} save against madness`), worldSave("wis", saveSaid("against", effectUsed("madness"), { named: true })), "saving_throw"],
  ["afflictions.ts, cackle fever after a long rest", kept200(`${"Aria"}: CON save vs cackle fever after a long rest`), worldSave("con", saveSaid("after_rest", effectUsed("cackle_fever"), { named: true }), "disease"), "saving_throw"],
  ["afflictions.ts, sewer plague after a long rest", kept200(`${"Aria"}: CON save vs sewer plague after a long rest`), worldSave("con", saveSaid("after_rest", effectUsed("sewer_plague"), { named: true }), "disease"), "saving_throw"],
  ["afflictions.ts, cackle fever's laughter", kept200(`${"Aria"}: CON save vs cackle fever's laughter`), worldSave("con", saveSaid("vs", effectUsed("cackle_laughter"), { named: true }), "disease"), "saving_throw"],
  ["afflictions.ts, a madness's confusion on a hit", kept200(`${"Aria"}: WIS save against madness's confusion`), worldSave("wis", saveSaid("against", effectUsed("madness_confusion"), { named: true })), "saving_throw"],
  // A poison's: no content row is a poison, so it has no key.
  ["affliction-poisons.ts, a poison's first save", kept200(`${"Aria"}: CON save vs ${poisonNamed("serpent_venom")}`), worldSave("con", saveSaid("vs", gearUsed(poisonNamed("serpent_venom")), { named: true }), "poison"), "saving_throw"],
  ["affliction-poisons.ts, a poison's save turn by turn", kept200(`${"Aria"}: CON save vs ${poisonNamed("burnt_othur_fumes")}, round ${1 + 1}`), worldSave("con", saveSaid("at_round", gearUsed(poisonNamed("burnt_othur_fumes")), { named: true, at: 1 + 1 }), "poison"), "saving_throw"],
  ["affliction-poisons.ts, a poison that waits for midnight", kept200(`${"Aria"}: CON save vs ${poisonNamed("midnight_tears")} at midnight`), worldSave("con", saveSaid("at_midnight", gearUsed(poisonNamed("midnight_tears")), { named: true }), "poison"), "saving_throw"],
  ["affliction-poisons.ts, a poison's save day by day", kept200(`${"Aria"}: daily CON save vs ${poisonNamed("pale_tincture")}`), worldSave("con", saveSaid("daily", gearUsed(poisonNamed("pale_tincture")), { named: true }), "poison"), "saving_throw"],
  ["hit-disease.ts, the disease a creature's hit left, day by day", kept200(`${"Aria"}: daily ${HIT_DISEASE_WORD.con} save against the disease`), worldSave("con", saveSaid("daily_disease", null, { named: true }), "disease"), "saving_throw"],
  ["lifestyle.ts, recuperating", kept200(`${"Aria"}: CON save after recuperating`), worldSave("con", saveSaid("recuperating", null, { named: true })), "saving_throw"],
  ["supplies.ts, a day on half water", kept200(`${"Aria"}: CON save on half water`), worldSave("con", saveSaid("half_water", null, { named: true }), "exhaustion"), "saving_throw"],
  ["item-use.ts, an item used past its count", kept200(`${"Aria"}: ${RING.name} used again before a long rest, ${ABILITY_NAMES.con} save`), worldSave("con", saveSaid("used_again", itemUsed(RING), { named: true })), "saving_throw"],
  // The weather's and the road's, hour by hour: their door cut nothing.
  ...[true, false].map((cold) => [`hazard-tools.ts, ${cold ? "the cold" : "the heat"}, hour by hour`, `${"Aria"}: CON save vs ${cold ? "the cold" : "the heat"}, hour ${3}`, worldSave("con", saveSaid("at_hour", effectUsed(cold ? "the_cold" : "the_heat"), { named: true, at: 3 })), "saving_throw"]),
  ["hazard-tools.ts, frigid water, minute by minute", `${"Aria"}: CON save vs the frigid water, minute ${2}`, worldSave("con", saveSaid("at_minute", effectUsed("frigid_water"), { named: true, at: 2 })), "saving_throw"],
  ["world-tools.ts, a forced march", `${"Aria"}: CON save vs forced march, hour ${8 + 1}`, worldSave("con", saveSaid("at_hour", effectUsed("forced_march"), { named: true, at: 8 + 1 })), "saving_throw"],
  // A potion's, by the line it was drunk from.
  ["consumables.ts, a potion of poison drunk", `${"Aria"}: CON save vs ${POTION.name}`, worldSave("con", saveSaid("vs", itemUsed(POTION), { named: true })), "saving_throw"],
  ["consumables.ts, the same potion turn by turn", `${"Aria"}: CON save vs ${POTION.name}, turn ${2}`, worldSave("con", saveSaid("at_turn", itemUsed(POTION), { named: true, at: 2 })), "saving_throw"],
  // A creature's, through the creature's door, which names it in front.
  ["infusion-reactions.ts, the flash of an infused weapon", kept200(`${"Goblin"}: Constitution save against ${INFUSED.name}'s flash`), creatureSave("con", saveSaid("flash", itemUsed(INFUSED))), "saving_throw"],
  ["sword-wounding.ts, a creature bleeding from a Sword of Wounding", kept200(`${"Goblin"}: CON save vs Sword of Wounding (DC ${WOUND_DC})`), creatureSave("con", saveSaid("vs_dc", itemUsed(WOUNDING), { dc: WOUND_DC })), "saving_throw"],
  // The checks.
  ["consumables.ts, a scroll read", `${"Aria"}: reading a scroll of ${"Fireball"}`, worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: "Fireball" }), ARIA_STRUCK), "ability_check"],
  ["scroll-copy.ts, a scroll copied into the spellbook", `arcana, to copy ${"Fireball"} from a scroll into the spellbook`, worldCheck({ skill: "arcana" }, checkSaid("copy_scroll", { from: "Fireball" }), null), "skill_check"],
  ["item-use.ts, the check an item's spell waits on", `${"Aria"}: ${AMULET.name}, ${ABILITY_NAMES.int} check`, worldCheck({ ability: "int" }, checkSaid("item_check", { from: itemUsed(AMULET), named: true })), "ability_check"],
  ...["persuasion", "intimidation", "deception"].map((skill) => [`shop-tools.ts, a haggle by ${skill}`, `${"Aria"}: haggling at ${SHOP} (${HAGGLE_LABEL[skill]})`, worldCheck({ skill }, checkSaid("haggle", { from: namedUsed(SHOP) }), ARIA_STRUCK), "skill_check"]),
];
const worldSite = (site) => WORLD_SITES.find(([name]) => name === site);
// The engine's own names added with the family for what a save is against.
const WORLD_EFFECT_NAMES = {
  disease_cackle_fever: "Cackle Fever",
  disease_sewer_plague: "Sewer Plague",
  disease_sight_rot: "Sight Rot",
  cackle_fever: "cackle fever",
  cackle_laughter: "cackle fever's laughter",
  sewer_plague: "sewer plague",
  madness: "madness",
  madness_confusion: "madness's confusion",
  the_cold: "the cold",
  the_heat: "the heat",
  frigid_water: "the frigid water",
  forced_march: "forced march",
};
// The rows of the family a reader of the third version says whole: each
// says "vs" and names what the save is against with no key.
const THIRD_VERSION_SITES = ["afflictions.ts, a disease of the table's own caught", "affliction-poisons.ts, a poison's first save"];

test("each save and check the world asks for stores the sentence its site wrote by hand before, word for word", () => {
  // A row for each call that moved, and one more for each arm of a line: a
  // disease of the SRD's by each of the three, the weather by the cold and
  // the heat, and a haggle by each of its three skills.
  assert.equal(WORLD_SITES.length, 32);
  assert.equal(new Set(WORLD_SITES.map(([site]) => site)).size, 32);
  for (const [site, before, parts, kind] of WORLD_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    // A character's own roll may be on the player's own dice.
    if ((parts.save ?? parts.check).who?.kind !== "enemy") {
      assert.equal(rollSentence({ parts: atDoor(parts, true) }), `${before} ${PHYSICAL}`, `${site}, on the player's own dice`);
    }
    const roll = { kind, detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · ${KIND_LABELS[kind]} (${before})`, site);
    assert.equal(rollCardLabel(en, roll, undefined), `${KIND_LABELS[kind]} (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, "Aria"), `Aria · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // A character fighting the party saves through the character's door, which
  // the creature's hands the same words with the character named in front
  // (forced-save.ts rollEnemySave): the sentence a creature's save says.
  assert.equal(rollSentence({ parts: characterSave("con", { ...saveSaid("vs_dc", itemUsed(WOUNDING), { dc: WOUND_DC }), named: true }) }), `${"Aria"}: CON save vs Sword of Wounding (DC ${WOUND_DC})`);
  assert.equal(rollSentence({ parts: characterSave("con", { ...saveSaid("flash", itemUsed(INFUSED)), named: true }) }), `${"Aria"}: Constitution save against ${INFUSED.name}'s flash`);
  // Every poison of the list, by its row's own name, and every number a
  // sentence counts.
  for (const poison of POISONS) {
    assert.equal(rollSentence({ parts: worldSave("con", saveSaid("vs", gearUsed(poison.name), { named: true }), "poison") }), `${"Aria"}: CON save vs ${poison.name}`, poison.name);
  }
  for (const hour of [1, 2, 10, 24]) {
    assert.equal(rollSentence({ parts: worldSave("con", saveSaid("at_hour", effectUsed("forced_march"), { named: true, at: 8 + hour })) }), `${"Aria"}: CON save vs forced march, hour ${8 + hour}`);
    assert.equal(rollSentence({ parts: worldSave("con", saveSaid("at_minute", effectUsed("frigid_water"), { named: true, at: hour })) }), `${"Aria"}: CON save vs the frigid water, minute ${hour}`);
  }
  // A madness is resisted with the ability its GM names, and a disease of
  // the table's own with its row's.
  assert.equal(rollSentence({ parts: worldSave("cha", saveSaid("against", effectUsed("madness"), { named: true })) }), `${"Aria"}: ${"cha".toUpperCase()} save against madness`);
  assert.equal(rollSentence({ parts: worldSave("str", saveSaid("daily_disease", null, { named: true }), "disease") }), `${"Aria"}: daily ${HIT_DISEASE_WORD.str} save against the disease`);
  assert.equal(rollSentence({ parts: worldSave("wis", saveSaid("used_again", itemUsed(RING), { named: true })) }), `${"Aria"}: ${RING.name} used again before a long rest, ${ABILITY_NAMES.wis} save`);
  assert.equal(rollSentence({ parts: worldCheck({ ability: "cha" }, checkSaid("item_check", { from: itemUsed(AMULET), named: true })) }), `${"Aria"}: ${AMULET.name}, ${ABILITY_NAMES.cha} check`);
});

test("every sentence and every one of the engine's names added with the saves and checks the world asks for is held by a site", () => {
  const saves = WORLD_SITES.filter(([, , parts]) => parts.save).map(([, , parts]) => parts);
  const checks = WORLD_SITES.filter(([, , parts]) => parts.check).map(([, , parts]) => parts);
  assert.equal(saves.length, 26);
  assert.equal(checks.length, 6);
  assert.deepEqual(Object.keys(SAVE_WORDS).filter((id) => isWorldSave({ say: id })), ["at_round", "at_turn", "at_hour", "at_minute", "at_midnight", "daily", "daily_disease", "after_rest", "recuperating", "half_water", "used_again", "flash", "vs_dc"]);
  assert.deepEqual(Object.keys(CHECK_WORDS).filter((id) => isWorldCheck({ say: id })), ["read_scroll", "copy_scroll", "item_check", "haggle"]);
  const savesSaid = new Set(saves.map((parts) => parts.save.say));
  const checksSaid = new Set(checks.map((parts) => parts.check.say));
  // No sentence is left that no site says.
  assert.deepEqual(Object.keys(SAVE_WORDS).filter((id) => isWorldSave({ say: id }) && !savesSaid.has(id)), []);
  assert.deepEqual(Object.keys(CHECK_WORDS).filter((id) => isWorldCheck({ say: id }) && !checksSaid.has(id)), []);
  // The family's other saves say the two sentences a cast's save has, and
  // each of its checks one of its own.
  assert.deepEqual([...savesSaid].filter((id) => !isWorldSave({ say: id })).sort(), ["against", "vs"]);
  assert.deepEqual([...checksSaid].filter((id) => !isWorldCheck({ say: id })), []);
  // The twelve names, each by its id: no name is left that no site says. The
  // three diseases' names as their rows have them reach their site only
  // through the disease it is handed, so each disease has its row.
  assert.deepEqual(Object.keys(ROLL_EFFECTS).filter((id) => saysWorldWords({ kind: "effect", key: id })), Object.keys(WORLD_EFFECT_NAMES));
  const named = saves.map((parts) => parts.save.from).filter((from) => from?.kind === "effect" && from.key);
  assert.deepEqual(Object.keys(WORLD_EFFECT_NAMES).filter((id) => !named.some((from) => from.key === id)), []);
  assert.deepEqual(named.filter((from) => !Object.hasOwn(WORLD_EFFECT_NAMES, from.key)), []);
  for (const [id, name] of Object.entries(WORLD_EFFECT_NAMES)) {
    assert.deepEqual(effectUsed(id), { kind: "effect", key: id, name });
    assert.equal(ROLL_EFFECTS[id], name);
  }
  // A disease of the SRD's is named as its row names it.
  assert.deepEqual(Object.values(DISEASES).map((disease) => disease.name), ["Cackle Fever", "Sewer Plague", "Sight Rot"]);
  // What the others are against: a disease of the table's own in its row's
  // words, a poison with no key, an item by its line, or nothing at all.
  assert.equal(saves.filter((parts) => parts.save.from?.kind === "effect" && !parts.save.from.key).length, 2);
  assert.equal(saves.filter((parts) => parts.save.from?.kind === "item" && !parts.save.from.key).length, 4);
  assert.equal(saves.filter((parts) => parts.save.from?.kind === "item" && parts.save.from.key).length, 5);
  assert.equal(saves.filter((parts) => !parts.save.from).length, 3);
  assert.equal(named.length, 12);
  // And the checks: a scroll's spell, an item by its line, a shop in the
  // words its table gave it.
  assert.deepEqual(checks.map((parts) => parts.check.from.kind), ["spell", "spell", "item", "effect", "effect", "effect"]);
});

test("a save or a check the world asks for keeps what a rule reads back of it: its ability, its skill and what a save resists", () => {
  for (const [site, before, parts, kind] of WORLD_SITES) {
    const stored = { detail: before, parts };
    const used = parts.used;
    assert.equal(kind, parts.save ? "saving_throw" : used.kind === "skill" ? "skill_check" : "ability_check", site);
    assert.equal(rollSkill(stored), used.kind === "skill" ? used.key : null, site);
    assert.equal(rollAbility(stored), used.kind === "ability" ? used.key : null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
    assert.equal(parts.purpose, undefined, site);
  }
  // The same rows read by their old sentences alone, as one stored before
  // these fields is: the two readings agree, but for the scroll read, whose
  // sentence named no ability.
  const read = "consumables.ts, a scroll read";
  for (const [site, before, parts] of WORLD_SITES.filter(([name]) => name !== read)) {
    const old = { detail: before, parts: null };
    assert.equal(parts.used.kind === "skill" ? rollSkill(old) : rollAbility(old), parts.used.key, `${site}, read as a row from before its fields`);
  }
  assert.equal(rollAbility({ detail: worldSite(read)[1], parts: null }), null);
  assert.equal(rollAbility({ detail: worldSite(read)[1], parts: worldSite(read)[2] }), "int");
  // What a save resists, as its site told the resolver, rides beside its
  // words as it rode the sentence: a poison's, a disease's, and the
  // exhaustion a day on half water brings. Every other row was told none.
  const resisted = WORLD_SITES.filter(([, , parts]) => parts.resists).map(([site, , parts]) => [site, parts.resists]);
  assert.deepEqual(resisted, [
    ["afflictions.ts, a disease of the table's own caught", "disease"],
    ["afflictions.ts, a disease of the table's own after a long rest", "disease"],
    ["afflictions.ts, Cackle Fever caught", "disease"],
    ["afflictions.ts, Sewer Plague caught", "disease"],
    ["afflictions.ts, Sight Rot caught", "disease"],
    ["afflictions.ts, cackle fever after a long rest", "disease"],
    ["afflictions.ts, sewer plague after a long rest", "disease"],
    ["afflictions.ts, cackle fever's laughter", "disease"],
    ["affliction-poisons.ts, a poison's first save", "poison"],
    ["affliction-poisons.ts, a poison's save turn by turn", "poison"],
    ["affliction-poisons.ts, a poison that waits for midnight", "poison"],
    ["affliction-poisons.ts, a poison's save day by day", "poison"],
    ["hit-disease.ts, the disease a creature's hit left, day by day", "disease"],
    ["supplies.ts, a day on half water", "exhaustion"],
  ]);
  for (const [site, before, parts] of WORLD_SITES) {
    assert.equal(rollResists({ detail: before, parts }), parts.resists, site);
    // One of the values the resolver keeps (roll-about.ts), so the door
    // stored it.
    assert.ok(parts.resists === undefined || SAVE_AGAINST.includes(parts.resists), site);
  }
  // The sentence alone never said it: read with no fields, it gives the
  // poison's name.
  assert.equal(rollResists({ detail: worldSite("affliction-poisons.ts, a poison's first save")[1], parts: null }), poisonNamed("serpent_venom"));
  // A site says the number its sentence counts and the one to reach beside
  // the words, and its door keeps each in the save.
  assert.deepEqual(saveSaid("at_hour", effectUsed("the_cold"), { named: true, at: 3 }), { say: "at_hour", from: { kind: "effect", key: "the_cold", name: "the cold" }, named: true, at: 3 });
  assert.deepEqual(saveSaid("vs_dc", itemUsed(WOUNDING), { dc: WOUND_DC }), { say: "vs_dc", from: { kind: "item", key: "sword of wounding", name: "Sword of Wounding" }, dc: 15 });
  assert.deepEqual(saveSaid("recuperating", null, { named: true }), { say: "recuperating", named: true });
  assert.deepEqual(worldSite("hazard-tools.ts, the cold, hour by hour")[2], { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "at_hour", from: { kind: "effect", key: "the_cold", name: "the cold" }, who: ARIA_STRUCK, at: 3 }, worded: WORLD_WORDS_VERSION });
  assert.deepEqual(worldSite("affliction-poisons.ts, a poison's save turn by turn")[2], { used: { kind: "ability", key: "con", name: "Constitution" }, resists: "poison", save: { say: "at_round", from: { kind: "item", name: "Burnt Othur Fumes" }, who: ARIA_STRUCK, at: 2 }, worded: WORLD_WORDS_VERSION });
  assert.deepEqual(worldSite("sword-wounding.ts, a creature bleeding from a Sword of Wounding")[2], { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "vs_dc", from: { kind: "item", key: "sword of wounding", name: "Sword of Wounding" }, who: GOBLIN_SAVES, dc: 15 }, worded: WORLD_WORDS_VERSION });
  assert.deepEqual(worldSite("supplies.ts, a day on half water")[2], { used: { kind: "ability", key: "con", name: "Constitution" }, resists: "exhaustion", save: { say: "half_water", who: ARIA_STRUCK }, worded: WORLD_WORDS_VERSION });
  // A check: its skill or its ability is the roll's, and no id is written
  // after its sentence.
  assert.deepEqual(worldSite("shop-tools.ts, a haggle by intimidation")[2], { used: { kind: "skill", key: "intimidation", name: "Intimidation" }, check: { say: "haggle", from: { kind: "effect", name: "The Gilded Anvil" }, who: ARIA_STRUCK }, worded: WORLD_WORDS_VERSION });
  assert.deepEqual(worldSite("scroll-copy.ts, a scroll copied into the spellbook")[2], { used: { kind: "skill", key: "arcana", name: "Arcana" }, check: { say: "copy_scroll", from: { kind: "spell", key: "fireball", name: "Fireball" } }, worded: WORLD_WORDS_VERSION });
  assert.deepEqual(worldSite("item-use.ts, the check an item's spell waits on")[2], { used: { kind: "ability", key: "int", name: "Intelligence" }, check: { say: "item_check", from: { kind: "item", key: "amulet of the planes", name: "Amulet of the Planes" }, who: ARIA_STRUCK }, worded: WORLD_WORDS_VERSION });
});

test("a save the world asks for that says nothing new is still the third version of the words, and one said in a way added with them, or against one of their names or an item by its key, and each of their checks, is the eighth", () => {
  assert.equal(WORLD_WORDS_VERSION, 8);
  assert.deepEqual([FEATURE_WORDS_VERSION, WORLD_WORDS_VERSION], [7, 8]);
  for (const [site, , parts] of WORLD_SITES) {
    assert.equal(makesWords(parts), true, site);
    // The third version's reader has the plain sentence a cast's save says
    // with "vs", and shows a disease of the table's own and a poison by the
    // name each was written under, as this one does. It would say a sentence
    // it does not know as the plainest of them and drop the hour it counts,
    // one of the twelve names in English whatever the language, and an item
    // as written where this reader looks its key up, since it has no table
    // for one: such a save is made in the eighth, so that reader shows its
    // stored sentence. No earlier reader has any of these checks.
    const third = THIRD_VERSION_SITES.includes(site);
    assert.equal(parts.worded, third ? CAST_WORDS_VERSION : WORLD_WORDS_VERSION, site);
    assert.equal(parts.save ? isWorldSave(parts.save) : isWorldCheck(parts.check), !third, site);
    // None is a feature's.
    assert.equal(parts.save ? isFeatureSave(parts.save, parts.notes ?? []) : isFeatureCheck(parts.check), false, site);
  }
  assert.deepEqual(WORLD_SITES.filter(([, , parts]) => parts.worded === CAST_WORDS_VERSION).map(([site]) => site), THIRD_VERSION_SITES);
  assert.equal(WORLD_SITES.filter(([, , parts]) => parts.worded === WORLD_WORDS_VERSION).length, 30);
  // The third's two say "vs" and name what the save is against in words no
  // id and no key stands for.
  for (const site of THIRD_VERSION_SITES) {
    const { save } = worldSite(site)[2];
    assert.equal(save.say, "vs", site);
    assert.equal(save.from.key, undefined, site);
    assert.equal(saysWorldWords(save.from), false, site);
  }
  // The same poison is the eighth once its sentence counts a turn, and a
  // disease once it is one the engine names.
  assert.equal(worldSave("con", saveSaid("vs", gearUsed("Serpent Venom"), { named: true }), "poison").worded, CAST_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("at_round", gearUsed("Serpent Venom"), { named: true, at: 2 }), "poison").worded, WORLD_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("vs", diseaseUsed({ name: "Sight Rot" }), { named: true }), "disease").worded, CAST_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("vs", diseaseUsed(DISEASES.sight_rot), { named: true }), "disease").worded, WORLD_WORDS_VERSION);
  // An item named by its key is the eighth under the plainest sentence: a
  // build that knows only the first seven has no table for an item, and
  // would show "Potion of Poison" where this one reads "Potion toxique".
  // With no key (a poison, a zone of gear, a workshop entry's line) every
  // version shows it as written, and "vs" keeps it the third.
  const brewed = itemUsed({ name: "Potion of Poison", slug: "homebrew:abc" });
  assert.equal(worldSite("consumables.ts, a potion of poison drunk")[2].worded, WORLD_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("vs", itemUsed(POTION), { named: true })).worded, WORLD_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("at_turn", itemUsed(POTION), { named: true, at: 1 })).worded, WORLD_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("vs", itemUsed({ name: "Sunblade", srdName: "Longsword" }), { named: true })).worded, WORLD_WORDS_VERSION);
  assert.equal(creatureSave("con", saveSaid("against", itemUsed(POTION))).worded, WORLD_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("vs", brewed, { named: true })).worded, CAST_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("vs", gearUsed("Potion of Poison"), { named: true })).worded, CAST_WORDS_VERSION);
  assert.equal(creatureSave("dex", saveSaid("against", zoneUsed({ spell: "Caltrops" }, { mundane: true }))).worded, CAST_WORDS_VERSION);
  // So it is through every builder: a cast's damage and an area's with a
  // keyed item are the eighth, and with an item that has no key stay the
  // first.
  assert.equal(castParts(itemUsed(POTION), ARIA_STRUCK).worded, WORLD_WORDS_VERSION);
  assert.equal(areaParts(itemUsed(POTION), [ARIA_STRUCK]).worded, WORLD_WORDS_VERSION);
  assert.equal(castParts(gearUsed("Caltrops"), ARIA_STRUCK).worded, WORDS_VERSION);
  assert.equal(areaParts(gearUsed("Caltrops"), [ARIA_STRUCK]).worded, WORDS_VERSION);
  assert.equal(castParts(brewed, ARIA_STRUCK).worded, WORDS_VERSION);
  assert.equal(areaParts(zoneUsed({ spell: "Caltrops" }, { mundane: true }), [ARIA_STRUCK]).worded, WORDS_VERSION);
  assert.equal(saidCheckParts(checkParts({ ability: "str" }), checkSaid("break_free_the", { from: itemUsed(POTION) }), GOBLIN_SAVES).worded, WORLD_WORDS_VERSION);
  assert.equal(saidCheckParts(checkParts({ ability: "str" }), checkSaid("break_free_the", { from: gearUsed("Caltrops") }), GOBLIN_SAVES).worded, CHECK_WORDS_VERSION);
  // One of the names makes any roll the eighth, through every builder: an
  // earlier sentence against it, a check, a cast's damage and an area's.
  assert.equal(creatureSave("wis", saveSaid("against", effectUsed("madness"))).worded, WORLD_WORDS_VERSION);
  assert.equal(characterSave("con", saveSaid("end", effectUsed("the_cold"))).worded, WORLD_WORDS_VERSION);
  assert.equal(saidCheckParts(checkParts({ ability: "str" }), checkSaid("break_free_the", { from: effectUsed("frigid_water") }), GOBLIN_SAVES).worded, WORLD_WORDS_VERSION);
  assert.equal(castParts(effectUsed("the_cold"), ARIA_STRUCK).worded, WORLD_WORDS_VERSION);
  assert.equal(areaParts(effectUsed("the_heat"), [ARIA_STRUCK]).worded, WORLD_WORDS_VERSION);
  // And a sentence of the family the eighth whatever it is against.
  assert.equal(worldSave("con", saveSaid("at_hour", effectUsed("tendrils"), { named: true, at: 1 })).worded, WORLD_WORDS_VERSION);
  assert.equal(worldSave("con", saveSaid("after_rest", "Contagion", { named: true })).worded, WORLD_WORDS_VERSION);
  assert.equal(worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: effectUsed("tendrils") }), ARIA_STRUCK).worded, WORLD_WORDS_VERSION);
  // The engine's earlier names, and the earlier sentences, stay where they were.
  assert.equal(characterSave("dex", saveSaid("vs", effectUsed("area"))).worded, CAST_WORDS_VERSION);
  assert.equal(characterSave("dex", saveSaid("vs", effectUsed("the_effect"), { named: true })).worded, CAST_WORDS_VERSION);
  assert.equal(characterSave("dex", saveSaid("vs", effectUsed("tendrils"))).worded, FEATURE_WORDS_VERSION);
  assert.equal(characterSave("wis", saveSaid("end", conditionUsed("frightened"))).worded, SAVE_WORDS_VERSION);
  assert.equal(forcedSaveParts(saveParts("dex"), saveSaid("asked"), null).worded, ASKED_WORDS_VERSION);
  assert.equal(creatureSave("cha", against("Mortal Bulwark", { of: ARIA_STRUCK, notes: ["banished"] })).worded, FEATURE_WORDS_VERSION);
  assert.equal(castParts(effectUsed("the_effect"), foeTarget(GOBLIN)).worded, WORDS_VERSION);
  assert.equal(castParts(effectUsed("spirits_burst"), foeTarget(GOBLIN)).worded, FEATURE_WORDS_VERSION);
  assert.equal(saidCheckParts(checkParts({ ability: "str" }), checkSaid("break_free_the", { from: effectUsed("the_effect") }), GOBLIN_SAVES).worded, CHECK_WORDS_VERSION);
  for (const [site, , parts] of [...SAVE_SITES, ...LATER_SAVE_SITES, ...CHECK_SITES, ...ASKED_SITES, ...FEATURE_SITES]) {
    if (parts.save) {
      assert.equal(isWorldSave(parts.save), false, site);
    }
    if (parts.check) {
      assert.equal(isWorldCheck(parts.check), false, site);
    }
    assert.ok(parts.worded < WORLD_WORDS_VERSION, site);
  }
  // An id that is no sentence and no name of the engine's is none of the
  // family's.
  assert.equal(isWorldSave({ say: "toString" }), false, "an id that is no sentence of the engine's is none of the world's");
  assert.equal(isWorldSave({ say: "vs", from: { kind: "effect", key: "toString", name: "toString" } }), false);
  assert.equal(isWorldCheck({ say: "toString" }), false);
  assert.equal(isWorldCheck({ say: "named", from: { kind: "effect", key: "toString", name: "toString" } }), false);
  assert.equal(saysWorldWords({ kind: "effect", key: "toString", name: "toString" }), false);
  assert.equal(saysWorldWords({ kind: "effect", name: "madness" }), false, "a name a person gave, with no key");
  assert.equal(saysWorldWords({ kind: "spell", key: "madness", name: "madness" }), false, "a key of another kind of thing");
  assert.equal(saysWorldWords({ kind: "weapon", key: "longsword", name: "Longsword" }), false, "a weapon's key, which the first version has a table for");
  assert.equal(saysWorldWords(null), false);
  assert.equal(saysWorldWords(undefined), false);
  assert.equal(saysWorldWords({ kind: "effect", key: "madness", name: "madness" }), true);
  // An item by its key, whatever the key, and none without one.
  assert.equal(saysWorldWords({ kind: "item", key: "potion of poison", name: "Potion of Poison" }), true);
  assert.equal(saysWorldWords({ kind: "item", key: "toString", name: "toString" }), true);
  assert.equal(saysWorldWords({ kind: "item", name: "Potion of Poison" }), false);
  assert.equal(saysWorldWords({ kind: "item", key: 7, name: "Potion of Poison" }), false);
  // Read as the seventh version's reader would read it, a save that counts
  // its hour is the plainest sentence with the hour dropped: the reason it
  // is not made in that version.
  const cold = worldSite("hazard-tools.ts, the cold, hour by hour")[2];
  assert.equal(rollWords(en, { ...cold, save: { ...cold.save, say: "a_later_way" } }), "Aria: CON save against the cold");
  assert.notEqual(rollWords(en, { ...cold, save: { ...cold.save, say: "a_later_way" } }), worldSite("hazard-tools.ts, the cold, hour by hour")[1]);
  // A build that does not know a version shows the stored sentence.
  assert.equal(makesWords({ ...cold, worded: GM_DICE_VERSION + 1 }), false);
  const rested = worldSite("lifestyle.ts, recuperating")[2];
  assert.equal(rollCardLabel(fr, { kind: "saving_throw", detail: "Aria: CON save after recuperating", attacker: null, parts: { ...rested, worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", "Saving throw")} (Aria: CON save after recuperating)`);
  const haggle = worldSite("shop-tools.ts, a haggle by persuasion")[2];
  assert.equal(makesWords({ ...haggle, worded: GM_DICE_VERSION + 1 }), false);
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: "Aria: haggling at The Gilded Anvil (Persuasion)", attacker: null, parts: { ...haggle, worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Aria: haggling at The Gilded Anvil (Persuasion))`);
});

test("an item is keyed by the content row its carried line is, and put into French by that row where it is carried under the row's own name", () => {
  // What a save is against, said as each row above says it.
  const versus = (used, t) => rollWords(t, worldSave("con", saveSaid("vs", used, { named: true })));
  // Carried under its row's own name: the key is that name's, and a French
  // table reads the items' French name. Spanish has no item names yet.
  assert.deepEqual(itemUsed(POTION), { kind: "item", key: "potion of poison", name: "Potion of Poison" });
  assert.equal(versus(itemUsed(POTION), en), "Aria: CON save vs Potion of Poison");
  assert.equal(versus(itemUsed(POTION), fr), "Aria : jet de sauvegarde de CON contre Potion toxique");
  assert.equal(versus(itemUsed(POTION), es), "Aria: salvación de CON contra Potion of Poison");
  assert.equal(versus(itemUsed({ name: "Longsword" }), fr), "Aria : jet de sauvegarde de CON contre Épée longue");
  assert.equal(versus(itemUsed(RING), fr), "Aria : jet de sauvegarde de CON contre Anneau de rayons X");
  // An item the code names with no line in hand is handed as a line of that
  // name, and is its row.
  assert.deepEqual(itemUsed(WOUNDING), { kind: "item", key: "sword of wounding", name: "Sword of Wounding" });
  assert.equal(versus(itemUsed(WOUNDING), fr), "Aria : jet de sauvegarde de CON contre Épée mordante");
  // Carried under another name than its row's: the key still says which row
  // it is, and the name is shown as written in every language. A Sunblade
  // is not shown as a longsword.
  const sunblade = itemUsed({ name: "Sunblade", srdName: "Longsword" });
  assert.deepEqual(sunblade, { kind: "item", key: "longsword", name: "Sunblade" });
  for (const [t, words] of [[en, "Aria: CON save vs Sunblade"], [fr, "Aria : jet de sauvegarde de CON contre Sunblade"], [es, "Aria: salvación de CON contra Sunblade"]]) {
    assert.equal(versus(sunblade, t), words);
  }
  assert.deepEqual(itemUsed({ name: "Longsword +1" }), { kind: "item", key: "longsword", name: "Longsword +1" });
  assert.equal(versus(itemUsed({ name: "Longsword +1" }), fr), "Aria : jet de sauvegarde de CON contre Longsword +1");
  assert.equal(versus(itemUsed({ name: "Longsword +1" }), es), "Aria: salvación de CON contra Longsword +1");
  // A line named in French is its row, and stays as it was named.
  assert.deepEqual(itemUsed({ name: "Épée longue" }), { kind: "item", key: "longsword", name: "Épée longue" });
  assert.equal(versus(itemUsed({ name: "Épée longue" }), en), "Aria: CON save vs Épée longue");
  // An item of the table's own is its own row, which the items' names do
  // not have: as written.
  assert.equal(itemUsed({ name: "Grandfather's Lantern" }).name, "Grandfather's Lantern");
  assert.equal(versus(itemUsed({ name: "Grandfather's Lantern" }), fr), "Aria : jet de sauvegarde de CON contre Grandfather's Lantern");
  // A workshop entry's line is never the published row it shares a name
  // with (src/lib/srd/item-row.ts isWorkshopRow): it has no key, and is
  // shown as written where the published item reads in French.
  const brewed = itemUsed({ name: "Potion of Poison", slug: "homebrew:abc" });
  assert.deepEqual(brewed, { kind: "item", name: "Potion of Poison" });
  assert.equal(versus(brewed, en), "Aria: CON save vs Potion of Poison");
  assert.equal(versus(brewed, fr), "Aria : jet de sauvegarde de CON contre Potion of Poison");
  assert.equal(versus(brewed, es), "Aria: salvación de CON contra Potion of Poison");
  // A workshop line the GM named by a published row is no more that row.
  assert.deepEqual(itemUsed({ name: "Sunblade", srdName: "Longsword", slug: "homebrew:abc" }), { kind: "item", name: "Sunblade" });
  // A pack's line keeps its row: its slug names no workshop entry.
  assert.deepEqual(itemUsed({ name: "Potion of Poison", slug: "potion-of-poison" }), { kind: "item", key: "potion of poison", name: "Potion of Poison" });
  assert.deepEqual(itemUsed({ name: "Potion of Poison", slug: null }), { kind: "item", key: "potion of poison", name: "Potion of Poison" });
  // With no key its save says nothing new: the third version of the words,
  // where the published item's is the eighth.
  assert.equal(worldSave("con", saveSaid("vs", brewed, { named: true })).worded, CAST_WORDS_VERSION);
  // An item named like a word of the interface is looked up among the
  // items' names and nowhere else: a "Log" is no "Journal".
  for (const name of ["Log", "Turn", "Close", "Back", "Save", "Custom"]) {
    assert.equal(versus(itemUsed({ name }), fr), `Aria : jet de sauvegarde de CON contre ${name}`, `an item called ${name}`);
    assert.equal(versus(itemUsed({ name }), es), `Aria: salvación de CON contra ${name}`, `an item called ${name}`);
    assert.notEqual(translate("fr", name), name, `the dictionary has a line for ${name}: the rule, not luck, keeps it`);
  }
  assert.equal(translate("fr", "Log"), "Journal");
  // A poison is no item row: it has no key, and is shown as written in every
  // language, each of the list's.
  assert.deepEqual(gearUsed("Serpent Venom"), { kind: "item", name: "Serpent Venom" });
  for (const poison of POISONS) {
    assert.equal(versus(gearUsed(poison.name), fr), `Aria : jet de sauvegarde de CON contre ${poison.name}`, poison.name);
    assert.equal(versus(gearUsed(poison.name), es), `Aria: salvación de CON contra ${poison.name}`, poison.name);
  }
  // With no key nothing is looked up, whatever the items' names hold for
  // the name: the key, never the name, says the engine knows the row.
  assert.deepEqual(gearUsed("Potion of Poison"), { kind: "item", name: "Potion of Poison" });
  assert.equal(versus(gearUsed("Potion of Poison"), fr), "Aria : jet de sauvegarde de CON contre Potion of Poison");
  assert.equal(versus(gearUsed("Caltrops"), fr), "Aria : jet de sauvegarde de CON contre Caltrops");
  assert.equal(rollWords(fr, creatureSave("dex", saveSaid("against", zoneUsed({ spell: "Caltrops" }, { mundane: true })))), "Goblin : jet de sauvegarde de DEX contre Caltrops");
  // The item a check is made with is said the same way.
  assert.equal(rollWords(fr, worldCheck({ ability: "int" }, checkSaid("item_check", { from: sunblade, named: true }))), "Aria : Sunblade, test de Intelligence");
  assert.equal(rollWords(fr, worldSave("con", saveSaid("used_again", sunblade, { named: true }))), "Aria : Sunblade, nouvel usage avant un repos long, jet de sauvegarde de Constitution");
});

test("a disease of the SRD's is the engine's own name by its id, and one of a table's own is said as its row named it", () => {
  const versus = (used, t) => rollWords(t, worldSave("con", saveSaid("vs", used, { named: true }), "disease"));
  // The three, each handed as its row.
  assert.deepEqual(diseaseUsed(DISEASES.cackle_fever), { kind: "effect", key: "disease_cackle_fever", name: "Cackle Fever" });
  assert.deepEqual(diseaseUsed(DISEASES.sewer_plague), { kind: "effect", key: "disease_sewer_plague", name: "Sewer Plague" });
  assert.deepEqual(diseaseUsed({ id: "sight_rot", name: "Sight Rot" }), { kind: "effect", key: "disease_sight_rot", name: "Sight Rot" });
  const READ = [
    ["cackle_fever", "Aria: CON save vs Cackle Fever", "Aria : jet de sauvegarde de CON contre Fièvre gloussante", "Aria: salvación de CON contra Fiebre de la risa"],
    ["sewer_plague", "Aria: CON save vs Sewer Plague", "Aria : jet de sauvegarde de CON contre Peste des égouts", "Aria: salvación de CON contra Peste de las cloacas"],
    ["sight_rot", "Aria: CON save vs Sight Rot", "Aria : jet de sauvegarde de CON contre Pourriture oculaire", "Aria: salvación de CON contra Podredumbre ocular"],
  ];
  assert.deepEqual(READ.map(([id]) => id), Object.keys(DISEASES));
  for (const [id, english, french, spanish] of READ) {
    assert.equal(versus(diseaseUsed(DISEASES[id]), en), english);
    assert.equal(versus(diseaseUsed(DISEASES[id]), fr), french);
    assert.equal(versus(diseaseUsed(DISEASES[id]), es), spanish);
  }
  // A disease of the table's own has no id among the three: no key, and its
  // name as written in every language. One named like a word the engine
  // says elsewhere, or like one of the three, is still the table's own.
  assert.deepEqual(diseaseUsed({ name: "Marsh Ague" }), { kind: "effect", name: "Marsh Ague" });
  for (const name of ["Marsh Ague", "Madness", "The Cold", "madness", "the cold", "Cackle Fever", "Sight Rot"]) {
    assert.deepEqual(diseaseUsed({ name }), { kind: "effect", name }, name);
    assert.equal(versus(diseaseUsed({ name }), en), `Aria: CON save vs ${name}`, name);
    assert.equal(versus(diseaseUsed({ name }), fr), `Aria : jet de sauvegarde de CON contre ${name}`, name);
    assert.equal(versus(diseaseUsed({ name }), es), `Aria: salvación de CON contra ${name}`, name);
  }
  // The dictionaries do hold some of those words: the key, not luck, keeps them.
  assert.equal(translate("fr", "madness"), "la folie");
  assert.equal(translate("fr", "Cackle Fever"), "Fièvre gloussante");
  // An id that is none of the three's is no key.
  assert.deepEqual(diseaseUsed({ id: "homebrew:marsh-ague", name: "Marsh Ague" }), { kind: "effect", name: "Marsh Ague" });
  assert.deepEqual(diseaseUsed({ id: "toString", name: "Marsh Ague" }), { kind: "effect", name: "Marsh Ague" });
  assert.deepEqual(diseaseUsed({ id: "", name: "Marsh Ague" }), { kind: "effect", name: "Marsh Ague" });
});

test("a French table reads the saves and checks the world asks for in French, each row of them", () => {
  const FRENCH = {
    "afflictions.ts, a disease of the table's own caught": "Aria : jet de sauvegarde de CON contre Marsh Ague",
    "afflictions.ts, a disease of the table's own after a long rest": "Aria : jet de sauvegarde de SAG contre Marsh Ague après un repos long",
    // A disease of the SRD's, by its name where it is named alone and in
    // passing where a sentence goes on.
    "afflictions.ts, Cackle Fever caught": "Aria : jet de sauvegarde de CON contre Fièvre gloussante",
    "afflictions.ts, Sewer Plague caught": "Aria : jet de sauvegarde de CON contre Peste des égouts",
    "afflictions.ts, Sight Rot caught": "Aria : jet de sauvegarde de CON contre Pourriture oculaire",
    "afflictions.ts, a madness resisted": "Aria : jet de sauvegarde de SAG contre la folie",
    "afflictions.ts, cackle fever after a long rest": "Aria : jet de sauvegarde de CON contre la fièvre gloussante après un repos long",
    "afflictions.ts, sewer plague after a long rest": "Aria : jet de sauvegarde de CON contre la peste des égouts après un repos long",
    "afflictions.ts, cackle fever's laughter": "Aria : jet de sauvegarde de CON contre le rire de la fièvre gloussante",
    "afflictions.ts, a madness's confusion on a hit": "Aria : jet de sauvegarde de SAG contre la confusion de la folie",
    // A poison by the name it was written under.
    "affliction-poisons.ts, a poison's first save": "Aria : jet de sauvegarde de CON contre Serpent Venom",
    "affliction-poisons.ts, a poison's save turn by turn": "Aria : jet de sauvegarde de CON contre Burnt Othur Fumes, round 2",
    "affliction-poisons.ts, a poison that waits for midnight": "Aria : jet de sauvegarde de CON contre Midnight Tears à minuit",
    "affliction-poisons.ts, a poison's save day by day": "Aria : jet de sauvegarde quotidien de CON contre Pale Tincture",
    "hit-disease.ts, the disease a creature's hit left, day by day": "Aria : jet de sauvegarde quotidien de CON contre la maladie",
    "lifestyle.ts, recuperating": "Aria : jet de sauvegarde de CON après la récupération",
    "supplies.ts, a day on half water": "Aria : jet de sauvegarde de CON avec une demi-ration d’eau",
    // An item by its row's French name, and the ability by its whole name.
    "item-use.ts, an item used past its count": "Aria : Anneau de rayons X, nouvel usage avant un repos long, jet de sauvegarde de Constitution",
    "hazard-tools.ts, the cold, hour by hour": "Aria : jet de sauvegarde de CON contre le froid, heure 3",
    "hazard-tools.ts, the heat, hour by hour": "Aria : jet de sauvegarde de CON contre la chaleur, heure 3",
    "hazard-tools.ts, frigid water, minute by minute": "Aria : jet de sauvegarde de CON contre l’eau glaciale, minute 2",
    "world-tools.ts, a forced march": "Aria : jet de sauvegarde de CON contre la marche forcée, heure 9",
    "consumables.ts, a potion of poison drunk": "Aria : jet de sauvegarde de CON contre Potion toxique",
    "consumables.ts, the same potion turn by turn": "Aria : jet de sauvegarde de CON contre Potion toxique, tour 2",
    "infusion-reactions.ts, the flash of an infused weapon": "Goblin : jet de sauvegarde de Constitution contre l’éclat de Épée longue",
    "sword-wounding.ts, a creature bleeding from a Sword of Wounding": "Goblin : jet de sauvegarde de CON contre Épée mordante (DD 15)",
    // A scroll's spell as a cast is said, and a skill by the name a French
    // sheet shows; the shop as its table named it.
    "consumables.ts, a scroll read": "Aria : lecture d’un parchemin de Boule de feu",
    "scroll-copy.ts, a scroll copied into the spellbook": "Arcanes, pour copier Boule de feu d’un parchemin dans le grimoire",
    "item-use.ts, the check an item's spell waits on": "Aria : Amulette des plans, test de Intelligence",
    "shop-tools.ts, a haggle by persuasion": "Aria : marchandage à The Gilded Anvil (Persuasion)",
    "shop-tools.ts, a haggle by intimidation": "Aria : marchandage à The Gilded Anvil (Intimidation)",
    "shop-tools.ts, a haggle by deception": "Aria : marchandage à The Gilded Anvil (Tromperie)",
  };
  assert.deepEqual(Object.keys(FRENCH), WORLD_SITES.map(([site]) => site));
  for (const [site, before, parts] of WORLD_SITES) {
    assert.equal(rollWords(fr, parts), FRENCH[site], site);
    // No row is left in English.
    assert.notEqual(rollWords(fr, parts), before, site);
  }
  // The other abilities, and the numbers.
  assert.equal(rollWords(fr, worldSave("str", saveSaid("daily_disease", null, { named: true }), "disease")), "Aria : jet de sauvegarde quotidien de FOR contre la maladie");
  assert.equal(rollWords(fr, worldSave("wis", saveSaid("used_again", itemUsed(RING), { named: true }))), "Aria : Anneau de rayons X, nouvel usage avant un repos long, jet de sauvegarde de Sagesse");
  assert.equal(rollWords(fr, worldCheck({ ability: "cha" }, checkSaid("item_check", { from: itemUsed(AMULET), named: true }))), "Aria : Amulette des plans, test de Charisme");
  assert.equal(rollWords(fr, worldSave("con", saveSaid("at_hour", effectUsed("forced_march"), { named: true, at: 12 }))), "Aria : jet de sauvegarde de CON contre la marche forcée, heure 12");
  assert.equal(rollWords(fr, creatureSave("con", saveSaid("vs_dc", itemUsed(WOUNDING), { dc: 17 }))), "Goblin : jet de sauvegarde de CON contre Épée mordante (DD 17)");
  // The cards, and dice rolled at the table.
  const cold = worldSite("hazard-tools.ts, the cold, hour by hour")[2];
  assert.equal(saveCard(cold, fr, "Aria"), `Aria · ${translate("fr", "Saving throw")} (Aria : jet de sauvegarde de CON contre le froid, heure 3)`);
  assert.equal(saveCard(worldSite("sword-wounding.ts, a creature bleeding from a Sword of Wounding")[2]), `${translate("fr", "Saving throw")} (Goblin : jet de sauvegarde de CON contre Épée mordante (DD 15))`);
  assert.equal(rollWords(fr, atDoor(cold, true)), "Aria : jet de sauvegarde de CON contre le froid, heure 3 (dés physiques)");
  const copy = worldSite("scroll-copy.ts, a scroll copied into the spellbook")[2];
  assert.equal(rollCardLabel(fr, { kind: "skill_check", detail: rollSentence({ parts: copy }), attacker: null, parts: copy }, "Aria"), `Aria · ${translate("fr", "Skill check")} (Arcanes, pour copier Boule de feu d’un parchemin dans le grimoire)`);
  const haggle = worldSite("shop-tools.ts, a haggle by deception")[2];
  assert.equal(rollWords(fr, atDoor(haggle, true)), "Aria : marchandage à The Gilded Anvil (Tromperie) (dés physiques)");
  // A spell the spells' names lack, and a shop named like a word of the
  // interface, are shown as written.
  assert.equal(rollWords(fr, worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: "Ember Lash" }), ARIA_STRUCK)), "Aria : lecture d’un parchemin de Ember Lash");
  assert.equal(rollWords(fr, worldCheck({ skill: "persuasion" }, checkSaid("haggle", { from: namedUsed("Close") }), ARIA_STRUCK)), "Aria : marchandage à Close (Persuasion)");
});

test("a Spanish table reads the saves and checks the world asks for in Spanish, each row of them, with an item, a spell and a skill by its English name", () => {
  const SPANISH = {
    "afflictions.ts, a disease of the table's own caught": "Aria: salvación de CON contra Marsh Ague",
    "afflictions.ts, a disease of the table's own after a long rest": "Aria: salvación de SAB contra Marsh Ague tras un descanso largo",
    "afflictions.ts, Cackle Fever caught": "Aria: salvación de CON contra Fiebre de la risa",
    "afflictions.ts, Sewer Plague caught": "Aria: salvación de CON contra Peste de las cloacas",
    "afflictions.ts, Sight Rot caught": "Aria: salvación de CON contra Podredumbre ocular",
    "afflictions.ts, a madness resisted": "Aria: salvación de SAB contra la locura",
    "afflictions.ts, cackle fever after a long rest": "Aria: salvación de CON contra la fiebre de la risa tras un descanso largo",
    "afflictions.ts, sewer plague after a long rest": "Aria: salvación de CON contra la peste de las cloacas tras un descanso largo",
    "afflictions.ts, cackle fever's laughter": "Aria: salvación de CON contra el ataque de risa de la fiebre de la risa",
    "afflictions.ts, a madness's confusion on a hit": "Aria: salvación de SAB contra la confusión de la locura",
    "affliction-poisons.ts, a poison's first save": "Aria: salvación de CON contra Serpent Venom",
    "affliction-poisons.ts, a poison's save turn by turn": "Aria: salvación de CON contra Burnt Othur Fumes, asalto 2",
    "affliction-poisons.ts, a poison that waits for midnight": "Aria: salvación de CON contra Midnight Tears a medianoche",
    "affliction-poisons.ts, a poison's save day by day": "Aria: salvación diaria de CON contra Pale Tincture",
    "hit-disease.ts, the disease a creature's hit left, day by day": "Aria: salvación diaria de CON contra la enfermedad",
    "lifestyle.ts, recuperating": "Aria: salvación de CON tras recuperarse",
    "supplies.ts, a day on half water": "Aria: salvación de CON con media ración de agua",
    "item-use.ts, an item used past its count": "Aria: Ring of X-ray Vision, nuevo uso antes de un descanso largo, salvación de Constitución",
    "hazard-tools.ts, the cold, hour by hour": "Aria: salvación de CON contra el frío, hora 3",
    "hazard-tools.ts, the heat, hour by hour": "Aria: salvación de CON contra el calor, hora 3",
    "hazard-tools.ts, frigid water, minute by minute": "Aria: salvación de CON contra el agua gélida, minuto 2",
    "world-tools.ts, a forced march": "Aria: salvación de CON contra la marcha forzada, hora 9",
    "consumables.ts, a potion of poison drunk": "Aria: salvación de CON contra Potion of Poison",
    "consumables.ts, the same potion turn by turn": "Aria: salvación de CON contra Potion of Poison, turno 2",
    "infusion-reactions.ts, the flash of an infused weapon": "Goblin: salvación de Constitución contra el destello de Longsword",
    "sword-wounding.ts, a creature bleeding from a Sword of Wounding": "Goblin: salvación de CON contra Sword of Wounding (CD 15)",
    "consumables.ts, a scroll read": "Aria: lectura de un pergamino de Fireball",
    "scroll-copy.ts, a scroll copied into the spellbook": "Arcana, para copiar Fireball de un pergamino al libro de conjuros",
    "item-use.ts, the check an item's spell waits on": "Aria: Amulet of the Planes, prueba de Inteligencia",
    "shop-tools.ts, a haggle by persuasion": "Aria: regateo en The Gilded Anvil (Persuasion)",
    "shop-tools.ts, a haggle by intimidation": "Aria: regateo en The Gilded Anvil (Intimidation)",
    "shop-tools.ts, a haggle by deception": "Aria: regateo en The Gilded Anvil (Deception)",
  };
  assert.deepEqual(Object.keys(SPANISH), WORLD_SITES.map(([site]) => site));
  for (const [site, before, parts] of WORLD_SITES) {
    assert.equal(rollWords(es, parts), SPANISH[site], site);
    assert.notEqual(rollWords(es, parts), before, site);
  }
  assert.equal(rollWords(es, atDoor(worldSite("hazard-tools.ts, the cold, hour by hour")[2], true)), `Aria: salvación de CON contra el frío, hora 3 (${translate("es", "physical", { context: "roll.dice" })})`);
});

test("every sentence and every one of the engine's names added with the saves and checks the world asks for has its line in French and in Spanish", () => {
  const catalogs = { fr: JSON.parse(readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")).messages, es: JSON.parse(readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8")).messages };
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  const sentences = [
    ...Object.entries(SAVE_WORDS).filter(([id]) => isWorldSave({ say: id })),
    ...Object.entries(CHECK_WORDS).filter(([id]) => isWorldCheck({ say: id })),
  ].map(([, sentence]) => sentence);
  assert.equal(sentences.length, 17);
  const words = [...sentences, ...Object.keys(WORLD_EFFECT_NAMES).map((id) => ROLL_EFFECTS[id])];
  assert.equal(new Set(words).size, 29);
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.notEqual(line, english, `${english}, in ${locale}`);
      // Each slot the English has is in the line, and no other.
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
  // The number a sentence counts and the one to reach are slots of their
  // own, which both languages keep.
  assert.equal(sentences.filter((sentence) => slots(sentence).includes("at")).length, 4);
  assert.equal(sentences.filter((sentence) => slots(sentence).includes("dc")).length, 1);
});

test("a creature kept from the table that a save or a check the world asks for names is \"someone unseen\" to a seat not owed it, and the engine's own names stay whatever a creature is called", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const sent = (parts, kind = "saving_throw", names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind, detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit(?! Captain)/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // A hidden creature that rolls an item's save, and a seen one whose name
  // holds its name. The number to reach stays in the words.
  const bled = (foe) => sent(forcedSaveParts(saveParts("con"), saveSaid("vs_dc", itemUsed(WOUNDING), { dc: WOUND_DC }), foeTarget(foe)));
  assert.deepEqual(clean(bled(bandit)).parts.save.who, { kind: "unseen" });
  assert.equal(bled(bandit).parts.save.dc, WOUND_DC);
  assert.equal(bled(bandit).detail, "Someone unseen: CON save vs Sword of Wounding (DC 15)");
  assert.equal(bled(captain).detail, "Bandit Captain: CON save vs Sword of Wounding (DC 15)");
  assert.deepEqual(bled(captain).parts.save.who, foeTarget(captain));
  assert.equal(rollCardLabel(fr, bled(bandit), undefined), `${translate("fr", "Saving throw")} (Quelqu’un hors de vue : jet de sauvegarde de CON contre Épée mordante (DD 15))`);
  const dazzled = (foe) => sent(forcedSaveParts(saveParts("con"), saveSaid("flash", itemUsed(INFUSED)), foeTarget(foe)));
  assert.equal(clean(dazzled(bandit)).detail, "Someone unseen: Constitution save against Longsword's flash");
  assert.equal(dazzled(captain).detail, "Bandit Captain: Constitution save against Longsword's flash");
  assert.equal(rollWords(fr, dazzled(bandit).parts), "Quelqu’un hors de vue : jet de sauvegarde de Constitution contre l’éclat de Épée longue");
  // With no name to hide (the hidden creature shares a seen one's name), its id still is.
  assert.equal(sent(forcedSaveParts(saveParts("con"), saveSaid("vs_dc", itemUsed(WOUNDING), { dc: WOUND_DC }), foeTarget(bandit)), "saving_throw", []).detail, "Someone unseen: CON save vs Sword of Wounding (DC 15)");
  // A character kept from the table, whose own save or check the world asks
  // for: the hour it counts stays in the words.
  const lost = sheetTarget({ id: "bandit-1", name: "Bandit" });
  const frozen = sent(forcedSaveParts(saveParts("con"), saveSaid("at_hour", effectUsed("the_cold"), { named: true, at: 3 }), lost));
  assert.deepEqual(clean(frozen).parts.save, { say: "at_hour", from: { kind: "effect", key: "the_cold", name: "the cold" }, who: { kind: "unseen" }, at: 3 });
  assert.equal(frozen.detail, "Someone unseen: CON save vs the cold, hour 3");
  assert.equal(rollWords(fr, frozen.parts), "Quelqu’un hors de vue : jet de sauvegarde de CON contre le froid, heure 3");
  const bargains = sent(saidCheckParts(checkParts({ skill: "persuasion" }), checkSaid("haggle", { from: namedUsed(SHOP) }), lost), "skill_check");
  assert.deepEqual(clean(bargains).parts.check.who, { kind: "unseen" });
  assert.equal(bargains.detail, "Someone unseen: haggling at The Gilded Anvil (Persuasion)");
  assert.equal(rollWords(fr, bargains.parts), "Quelqu’un hors de vue : marchandage à The Gilded Anvil (Persuasion)");
  // The engine's own names stay whatever a creature is called: with a
  // creature named "Madness", "The Cold", "Cold", "Cackle Fever", "Fever" or
  // "Forced March" kept from the table, the save is still said, in English
  // and in French, by the id of what it is against.
  const other = new Set(["s-1"]);
  const row = (site, names) => sent(worldSite(site)[2], worldSite(site)[3], names, other);
  const madness = row("afflictions.ts, a madness resisted", ["Madness"]);
  assert.equal(madness.parts.save.from.key, "madness");
  assert.equal(madness.detail, "Aria: WIS save against madness");
  assert.equal(rollWords(fr, madness.parts), "Aria : jet de sauvegarde de SAG contre la folie");
  const confusion = row("afflictions.ts, a madness's confusion on a hit", ["Madness"]);
  assert.equal(confusion.detail, "Aria: WIS save against madness's confusion");
  assert.equal(rollWords(es, confusion.parts), "Aria: salvación de SAB contra la confusión de la locura");
  for (const names of [["The Cold"], ["Cold"]]) {
    const cold = row("hazard-tools.ts, the cold, hour by hour", names);
    assert.equal(cold.parts.save.from.key, "the_cold", names[0]);
    assert.equal(cold.detail, "Aria: CON save vs the cold, hour 3", names[0]);
    assert.equal(rollWords(fr, cold.parts), "Aria : jet de sauvegarde de CON contre le froid, heure 3", names[0]);
  }
  const fever = row("afflictions.ts, Cackle Fever caught", ["Cackle Fever"]);
  assert.equal(fever.parts.save.from.key, "disease_cackle_fever");
  assert.equal(fever.detail, "Aria: CON save vs Cackle Fever");
  assert.equal(rollWords(fr, fever.parts), "Aria : jet de sauvegarde de CON contre Fièvre gloussante");
  const passing = row("afflictions.ts, cackle fever after a long rest", ["Fever"]);
  assert.equal(passing.detail, "Aria: CON save vs cackle fever after a long rest");
  assert.equal(rollWords(fr, passing.parts), "Aria : jet de sauvegarde de CON contre la fièvre gloussante après un repos long");
  const march = row("world-tools.ts, a forced march", ["Forced March", "March"]);
  assert.equal(march.detail, "Aria: CON save vs forced march, hour 9");
  // So does how each is said, and the skill or the ability a check is: a
  // creature named "Daily", "Flash", "Haggle", "Arcana", "Persuasion" or
  // "Intelligence" leaves the words as they were.
  assert.equal(row("affliction-poisons.ts, a poison's save day by day", ["Daily", "Con"]).detail, "Aria: daily CON save vs Pale Tincture");
  assert.equal(row("infusion-reactions.ts, the flash of an infused weapon", ["Flash"]).detail, "Goblin: Constitution save against Longsword's flash");
  assert.equal(row("shop-tools.ts, a haggle by persuasion", ["Haggle", "Persuasion"]).detail, "Aria: haggling at The Gilded Anvil (Persuasion)");
  assert.equal(row("scroll-copy.ts, a scroll copied into the spellbook", ["Arcana"]).detail, "arcana, to copy Fireball from a scroll into the spellbook");
  assert.equal(row("item-use.ts, the check an item's spell waits on", ["Intelligence", "Int"]).detail, "Aria: Amulet of the Planes, Intelligence check");
  // A disease of the table's own, a poison, an item, a scroll's spell and a
  // shop are named in a person's words or a row's, and are read as any text
  // is: a creature kept from the table that one is named for is "someone
  // unseen" where its name stood, and a key made from that name is left out
  // of what is sent (the cases below), so neither gives it away. In the
  // middle of the words it takes no capital.
  const ague = sent(worldSave("con", saveSaid("vs", diseaseUsed({ name: "Bandit's Ague" }), { named: true }), "disease"));
  assert.equal(clean(ague).detail, "Aria: CON save vs someone unseen's Ague");
  const own = sent(worldSave("con", saveSaid("vs", diseaseUsed({ name: "Madness" }), { named: true }), "disease"), "saving_throw", ["Madness"], other);
  assert.equal(own.detail, "Aria: CON save vs someone unseen");
  const venom = sent(worldSave("con", saveSaid("at_round", gearUsed("Bandit's Venom"), { named: true, at: 2 }), "poison"));
  assert.equal(clean(venom).detail, "Aria: CON save vs someone unseen's Venom, round 2");
  assert.equal(venom.parts.save.at, 2);
  const drunk = sent(worldSave("con", saveSaid("vs", itemUsed({ name: "Bandit's Draught" }), { named: true })));
  assert.equal(clean(drunk).detail, "Aria: CON save vs someone unseen's Draught");
  assert.deepEqual(drunk.parts.save.from, { kind: "item", name: "someone unseen's Draught" });
  const whole = sent(worldSave("con", saveSaid("vs", itemUsed(POTION), { named: true })), "saving_throw", ["Potion of Poison"], other);
  assert.equal(whole.detail, "Aria: CON save vs someone unseen");
  assert.equal(JSON.stringify(whole).toLowerCase().includes("potion"), false);
  const part = sent(worldSave("con", saveSaid("at_turn", itemUsed(POTION), { named: true, at: 2 })), "saving_throw", ["Poison"], other);
  assert.equal(part.detail, "Aria: CON save vs Potion of someone unseen, turn 2");
  assert.equal(JSON.stringify(part).toLowerCase().includes("poison"), false);
  const blade = sent(creatureSave("con", saveSaid("flash", itemUsed({ name: "Bandit's Blade" }))));
  assert.equal(clean(blade).detail, "Goblin: Constitution save against someone unseen's Blade's flash");
  const wares = sent(worldCheck({ skill: "persuasion" }, checkSaid("haggle", { from: namedUsed("Bandit's Wares") }), ARIA_STRUCK), "skill_check");
  assert.equal(clean(wares).detail, "Aria: haggling at someone unseen's Wares (Persuasion)");
  const curse = sent(worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: "Bandit's Curse" }), ARIA_STRUCK), "ability_check");
  assert.equal(clean(curse).detail, "Aria: reading a scroll of someone unseen's Curse");
  const copied = sent(worldCheck({ skill: "arcana" }, checkSaid("copy_scroll", { from: "Bandit's Curse" }), null), "skill_check");
  assert.equal(clean(copied).detail, "arcana, to copy someone unseen's Curse from a scroll into the spellbook");
  // Two of the family's sentences name an item first: an item used past its
  // count, and the check an item's spell waits on. Each site says its
  // character in front, so the item stands right after the roller's colon,
  // and one named for the hidden creature keeps its capital there: that is
  // what the replacement of the name in the old stored sentence gave.
  const ring = { name: "Bandit's Ring" };
  const amulet = { name: "Bandit's Amulet" };
  const named = sent(worldSave("con", saveSaid("used_again", itemUsed(ring), { named: true })));
  assert.equal(clean(named).detail, "Aria: Someone unseen's Ring used again before a long rest, Constitution save");
  assert.equal(named.detail, hideNames({ detail: `${"Aria"}: ${ring.name} used again before a long rest, ${ABILITY_NAMES.con} save` }, ["Bandit"]).detail);
  assert.equal(named.parts.save.from.name, "Someone unseen's Ring");
  assert.deepEqual(named.parts.save.who, ARIA_STRUCK);
  const asked = sent(worldCheck({ ability: "int" }, checkSaid("item_check", { from: itemUsed(amulet), named: true })), "ability_check");
  assert.equal(clean(asked).detail, "Aria: Someone unseen's Amulet, Intelligence check");
  assert.equal(asked.detail, hideNames({ detail: `${"Aria"}: ${amulet.name}, ${ABILITY_NAMES.int} check` }, ["Bandit"]).detail);
  assert.equal(asked.parts.check.from.name, "Someone unseen's Amulet");
  // An item that is, whole, the hidden creature's name reads the same way.
  const worn = sent(worldSave("con", saveSaid("used_again", itemUsed(RING), { named: true })), "saving_throw", [RING.name], other);
  assert.equal(worn.detail, "Aria: Someone unseen used again before a long rest, Constitution save");
  assert.equal(worn.detail, hideNames({ detail: `${"Aria"}: ${RING.name} used again before a long rest, ${ABILITY_NAMES.con} save` }, [RING.name]).detail);
  // Its key, which the replacement could not read for the hyphen in the
  // name, is left out.
  assert.deepEqual(worn.parts.save.from, { kind: "item", name: "Someone unseen" });
  // With nobody named in front the item opens the sentence, and keeps its
  // capital there too.
  const strained = sent(forcedSaveParts(saveParts("con"), saveSaid("used_again", itemUsed(ring)), null));
  assert.equal(clean(strained).detail, "Someone unseen's Ring used again before a long rest, Constitution save");
  assert.equal(strained.parts.save.from.name, "Someone unseen's Ring");
  const waited = sent(worldCheck({ ability: "int" }, checkSaid("item_check", { from: itemUsed(amulet) })), "ability_check");
  assert.equal(clean(waited).detail, "Someone unseen's Amulet, Intelligence check");
  assert.equal(waited.parts.check.from.name, "Someone unseen's Amulet");
  // A name further in the item's keeps the item's own opening.
  const further = sent(worldSave("con", saveSaid("used_again", itemUsed({ name: "Ring of the Bandit" }), { named: true })));
  assert.equal(clean(further).detail, "Aria: Ring of the someone unseen used again before a long rest, Constitution save");
  // No other sentence of the family names first what it is against, and a
  // check a feature rolls again takes no capital behind its roller, as
  // before: a poison's daily save names the poison last.
  const daily = sent(forcedSaveParts(saveParts("con"), saveSaid("daily", gearUsed("Bandit's Venom")), null));
  assert.equal(clean(daily).detail, "daily CON save vs someone unseen's Venom");
  const again = sent(characterCheck({ skill: "persuasion" }, checkSaid("rerolled", { from: featureUsed("Bandit's Luck"), named: true })), "skill_check");
  assert.equal(again.detail, "Aria: someone unseen's Luck reroll: persuasion");
  // A waiting card names creatures by name only: one that is, whole, a
  // hidden creature's name is hidden as who rolls.
  const card = wordParts(forcedSaveParts(saveParts("con"), saveSaid("at_hour", effectUsed("the_cold"), { named: true, at: 3 }), lost));
  const dealt = hideNames({ pending: { kind: "saving_throw", detail: "Bandit: CON save vs the cold, hour 3", reason: "Bandit: CON save vs the cold, hour 3", parts: card } }, ["Bandit"], { ids: hidden, reword: seatSentences }).pending;
  assert.deepEqual(dealt.parts.save.who, { kind: "unseen" });
  assert.equal(dealt.detail, "Someone unseen: CON save vs the cold, hour 3");
  assert.equal(dealt.reason, "Someone unseen: CON save vs the cold, hour 3");
});

// What a roll was made with or is against: a save's and a check's `from`,
// an attack's and a cast's `used`.
const namedBy = (parts) => parts.save?.from ?? parts.check?.from ?? parts.used;
// A roll as a seat is sent it with these names kept from the table, and its
// waiting card. No creature of these cases is hidden by its id.
const NO_ONE = new Set(["s-1"]);
const sentTo = (kind, parts, names) => {
  const detail = rollSentence({ parts });
  return [
    hideNames({ roll: { id: "r", kind, detail, attacker: null, parts } }, names, { ids: NO_ONE, reword: seatSentences }).roll,
    hideNames({ pending: { kind, detail, reason: detail, parts: wordParts(parts) } }, names, { ids: NO_ONE, reword: seatSentences }).pending,
  ];
};

test("a key made from a name never gives away a creature kept from the table: it is left out wherever that creature's name stood, and the engine's own ids stay", () => {
  const other = NO_ONE;
  const named = namedBy;
  // Rolls that name something called for a creature, each with the sentence
  // a seat not owed the creature reads: an item used past its count, a
  // potion's save, a scroll read and one copied, a cast's damage and a
  // weapon's attack of the earlier families, and a line carried under
  // another name than the row it is keyed by.
  const made = (name) => [
    ["an item used past its count", "saving_throw", worldSave("con", saveSaid("used_again", itemUsed({ name: `${name}'s Ring` }), { named: true })), "Aria: Someone unseen's Ring used again before a long rest, Constitution save"],
    ["a potion's save", "saving_throw", worldSave("con", saveSaid("vs", itemUsed({ name: `${name}'s Draught` }), { named: true })), "Aria: CON save vs someone unseen's Draught"],
    ["a scroll read", "ability_check", worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: `${name}'s Curse` }), ARIA_STRUCK), "Aria: reading a scroll of someone unseen's Curse"],
    ["a scroll copied", "skill_check", worldCheck({ skill: "arcana" }, checkSaid("copy_scroll", { from: `${name}'s Curse` }), null), "arcana, to copy someone unseen's Curse from a scroll into the spellbook"],
    ["a cast's damage", "damage", castParts(`${name}'s Curse`, foeTarget(GOBLIN)), "Someone unseen's Curse vs Goblin"],
    ["a weapon's attack", "attack", attackParts({ name: `${name}'s Fang`, base: `${name}'s Fang` }, foeTarget(GOBLIN)), "Someone unseen's Fang vs Goblin"],
    ["a line keyed by its row", "saving_throw", worldSave("con", saveSaid("used_again", itemUsed({ name: "Old Ring", srdName: `Ring of the ${name}` }), { named: true })), "Aria: Old Ring used again before a long rest, Constitution save"],
  ];
  // A key is its name through textKey, with no capitals and no punctuation.
  // The replacement of a name does not find one with punctuation in it
  // there: sent on, "half ogre s ring" would say whose ring it is beside
  // words that no longer do. It does find a name with none ("Bandit"), and
  // rewrote the key, which then matched no row. Either way the key is left
  // out, and the name beside it is all that is sent.
  for (const name of ["Half-Ogre", "Will-o'-Wisp", "O'Malley", "Mr. Fang", "Bandit"]) {
    for (const [what, kind, parts, seen] of made(name)) {
      const stored = rollSentence({ parts });
      assert.ok(named(parts).key.includes(textKey(name)), `${what} named for ${name}: the key stored names the creature`);
      for (const sent of sentTo(kind, parts, [name])) {
        assert.equal("key" in named(sent.parts), false, `${what} named for ${name}: the key rode on`);
        assert.equal(named(sent.parts).kind, named(parts).kind, `${what} named for ${name}`);
        const json = JSON.stringify(sent).toLowerCase();
        assert.equal(json.includes(name.toLowerCase()), false, `${what} named for ${name}: the name rode on`);
        assert.equal(json.includes(textKey(name)), false, `${what} named for ${name}: the name rode on in a key`);
        // The sentence reads as the replacement of the name in the stored
        // one gave it.
        assert.equal(sent.detail, seen, `${what} named for ${name}`);
        assert.equal(sent.detail, hideNames({ detail: stored }, [name]).detail, `${what} named for ${name}`);
        if (typeof sent.reason === "string") {
          assert.equal(sent.reason, seen, `${what} named for ${name}`);
        }
        // The ability or the skill the roll is keeps its own key.
        if (parts.save || parts.check) {
          assert.deepEqual(sent.parts.used, parts.used, `${what} named for ${name}`);
        }
      }
    }
  }
  // A line carried under another name than its row's keeps that name, which
  // names nobody, and loses the key that did.
  assert.deepEqual(named(sentTo("saving_throw", made("Bandit")[6][2], ["Bandit"])[0].parts), { kind: "item", name: "Old Ring" });
  // With its key left out an item reads as its name does once replaced, in
  // every language, as one whose name no longer matches its key does.
  const [ring] = sentTo("saving_throw", made("Half-Ogre")[0][2], ["Half-Ogre"]);
  assert.deepEqual(ring.parts.save, { say: "used_again", from: { kind: "item", name: "Someone unseen's Ring" }, who: ARIA_STRUCK });
  // A key that names no hidden creature stays, and a roll that names none is
  // sent as it was stored.
  const potion = worldSite("consumables.ts, a potion of poison drunk")[2];
  const kept = { roll: { id: "r", kind: "saving_throw", detail: rollSentence({ parts: potion }), attacker: null, parts: potion } };
  assert.equal(hideNames(kept, ["Half-Ogre"], { ids: other, reword: seatSentences }), kept);
  const [beside] = sentTo("saving_throw", worldSave("con", saveSaid("vs", itemUsed(POTION), { named: true, notes: [{ typed: "Half-Ogre's doing" }] })), ["Half-Ogre"]);
  assert.deepEqual(beside.parts.save.from, { kind: "item", key: "potion of poison", name: "Potion of Poison" });
  assert.equal(rollWords(fr, beside.parts), "Aria : jet de sauvegarde de CON contre Potion toxique (someone unseen's doing)");
  // The engine's own ids are no name, and stay whatever a creature is
  // called: what a save is against where the engine names it, an ability, a
  // skill and a condition.
  const [cold] = sentTo("saving_throw", worldSite("hazard-tools.ts, the cold, hour by hour")[2], ["The Cold", "Con"]);
  assert.equal(cold.parts.save.from.key, "the_cold");
  assert.equal(cold.parts.used.key, "con");
  assert.equal(cold.detail, "Aria: CON save vs the cold, hour 3");
  const [madness] = sentTo("saving_throw", worldSite("afflictions.ts, a madness resisted")[2], ["Madness", "Wis"]);
  assert.equal(madness.parts.save.from.key, "madness");
  assert.equal(madness.parts.used.key, "wis");
  assert.equal(madness.detail, "Aria: WIS save against madness");
  const [copy] = sentTo("skill_check", worldSite("scroll-copy.ts, a scroll copied into the spellbook")[2], ["Arcana"]);
  assert.equal(copy.parts.used.key, "arcana");
  assert.equal(copy.parts.check.from.key, "fireball");
  assert.equal(copy.detail, "arcana, to copy Fireball from a scroll into the spellbook");
  const [haggle] = sentTo("skill_check", worldSite("shop-tools.ts, a haggle by persuasion")[2], ["Persuasion"]);
  assert.equal(haggle.parts.used.key, "persuasion");
  const [feared] = sentTo("saving_throw", characterSave("wis", saveSaid("end", conditionUsed("frightened"))), ["Frightened", "Wis"]);
  assert.deepEqual(feared.parts.save.from, { kind: "condition", key: "frightened", name: "frightened" });
  assert.equal(feared.parts.used.key, "wis");
});

test("with more than one creature kept from the table no key carries the name the other left in it, and a key is left out of what a roll was made with or is against and nowhere else", () => {
  // Each: the creatures hidden, a thing named for them, and its name as a
  // seat reads it where it opens the words. With two hidden, the replacement
  // rewrote one name in the key and left the other: "Goblin Half-Ogre Totem"
  // went out as "Someone unseen half ogre totem", and "Ogre-Mage's Staff"
  // with an Ogre hidden too as "Someone unseen mage s staff". The last is
  // one name with a bonus in it, which an item's row key leaves out.
  const HIDDEN = [
    [["Goblin", "Half-Ogre"], "Goblin Half-Ogre Totem", "Someone unseen someone unseen Totem"],
    [["Bandit", "Will-o'-Wisp"], "Bandit's Will-o'-Wisp Lantern", "Someone unseen's someone unseen Lantern"],
    [["Ogre", "Ogre-Mage"], "Ogre-Mage's Staff", "Someone unseen's Staff"],
    [["Fang", "Mr. Fang"], "Mr. Fang's Tooth", "Someone unseen's Tooth"],
    [["Imp +1"], "Imp +1's Ring", "Someone unseen's Ring"],
  ];
  // No word of a hidden name is left in what is sent, in a key or anywhere.
  const WORDS = /(?<![a-z0-9])(?:goblin|half ogre|ogre|mage|bandit|wisp|fang|imp)(?![a-z0-9])/;
  const orc = foeTarget({ id: "orc-1", displayName: "Orc" });
  for (const [hidden, thing, opening] of HIDDEN) {
    // The names as a seat's delivery orders them: the longest first.
    const names = namesToHide(hidden, ["Aria", "Orc"]);
    assert.deepEqual([...names].sort(), [...hidden].sort(), thing);
    assert.ok(names.every((name, at) => at === 0 || names[at - 1].length >= name.length), thing);
    const within = `${opening.charAt(0).toLowerCase()}${opening.slice(1)}`;
    const rolls = [
      // Each with the name as it is sent, and the sentence a seat reads.
      ["an item used past its count", "saving_throw", worldSave("con", saveSaid("used_again", itemUsed({ name: thing }), { named: true })), opening, `Aria: ${opening} used again before a long rest, Constitution save`],
      ["a potion's save", "saving_throw", worldSave("con", saveSaid("vs", itemUsed({ name: thing }), { named: true })), within, `Aria: CON save vs ${within}`],
      ["a scroll's spell", "ability_check", worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: thing }), ARIA_STRUCK), within, `Aria: reading a scroll of ${within}`],
      ["a cast's spell", "damage", castParts(thing, orc), opening, `${opening} vs Orc`],
    ];
    for (const [what, kind, parts, name, seen] of rolls) {
      assert.equal(typeof namedBy(parts).key, "string", `${what}, ${thing}`);
      for (const sent of sentTo(kind, parts, names)) {
        assert.deepEqual(namedBy(sent.parts), { kind: namedBy(parts).kind, name }, `${what}, ${thing}`);
        const json = JSON.stringify(sent).toLowerCase();
        for (const creature of hidden) {
          assert.equal(json.includes(creature.toLowerCase()), false, `${what}, ${thing}: ${creature} rode on`);
          assert.equal(json.includes(textKey(creature)), false, `${what}, ${thing}: ${creature} rode on in a key`);
        }
        assert.equal(WORDS.test(json), false, `${what}, ${thing}: a word of a hidden name rode on`);
        assert.equal(sent.detail, seen, `${what}, ${thing}`);
        assert.equal(sent.detail, hideNames({ detail: rollSentence({ parts }) }, names).detail, `${what}, ${thing}`);
        // The creature the table sees, whom the cast is against, is still named.
        assert.equal(sent.parts.targets?.[0].name, kind === "damage" ? "Orc" : undefined, `${what}, ${thing}`);
      }
    }
  }
  // The bonus is no part of an item's row, so the stored key does not hold
  // the whole name; the name beside it does, and the key goes with it.
  assert.equal(itemUsed({ name: "Imp +1's Ring" }).key, "imp s ring");
  assert.equal(textKey("Imp +1"), "imp +1");
  // A line carried under another name than a row named for a creature with
  // a bonus: the key alone names it, sign and all, and is left out. A key
  // that only looks like it, with no sign, names nobody and stays.
  const signed = sentTo("saving_throw", worldSave("con", saveSaid("vs", itemUsed({ name: "Old Lantern", srdName: "Will-o'-Wisp +1 Lantern" }), { named: true })), ["Will-o'-Wisp +1"]);
  for (const sent of signed) {
    assert.deepEqual(sent.parts.save.from, { kind: "item", name: "Old Lantern" });
    assert.equal(sent.detail, "Aria: CON save vs Old Lantern");
  }
  const unsigned = worldSave("con", saveSaid("vs", itemUsed({ name: "Old Lantern", srdName: "Will o Wisp 1 Lantern" }), { named: true }));
  for (const sent of sentTo("saving_throw", unsigned, ["Will-o'-Wisp +1"])) {
    assert.equal(sent.parts.save.from.key, "will o wisp 1 lantern");
  }
  // A roll and its card as one payload, sent with these names hidden.
  const payload = (parts) => {
    const detail = rollSentence({ parts });
    return { roll: { id: "r", kind: "saving_throw", detail, attacker: null, parts }, pending: { kind: "saving_throw", detail, reason: detail, parts: wordParts(parts) } };
  };
  const through = (parts, names) => {
    const kept = payload(parts);
    return [kept, hideNames(kept, names, { ids: NO_ONE, reword: seatSentences })];
  };
  const versus = (item) => worldSave("con", saveSaid("vs", itemUsed(item), { named: true }));
  // Whole words only, in a key as in a name: with a "Rat" hidden a "Pirate's
  // Hat" keeps its key, and the payload comes back as the same object.
  const [hat, hatSent] = through(versus({ name: "Pirate's Hat" }), ["Rat"]);
  assert.equal(hatSent, hat);
  assert.equal(hat.roll.parts.save.from.key, "pirate s hat");
  // A hidden name with a sign in it is read as it is written, never as a
  // pattern: it does not throw, an "AAB Ring" is not an "A+B" one and comes
  // back as the same object, and the thing that is named for it is hidden.
  const signs = namesToHide(["A+B"], ["Aria"]);
  assert.deepEqual(signs, ["A+B"]);
  const [aab, aabSent] = through(versus({ name: "AAB Ring" }), signs);
  assert.equal(aabSent, aab);
  assert.equal(aab.roll.parts.save.from.key, "aab ring");
  const [, own] = through(versus({ name: "A+B Ring" }), signs);
  assert.deepEqual(own.roll.parts.save.from, { kind: "item", name: "someone unseen Ring" });
  assert.equal(own.roll.detail, "Aria: CON save vs someone unseen Ring");
  // A hidden name with no letters has no key of its own to look for: every
  // key stays as it is.
  const marks = namesToHide(["???"], ["Aria"]);
  assert.deepEqual(marks, ["???"]);
  assert.equal(textKey("???"), "");
  for (const parts of [versus(POTION), worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: "Fireball" }), ARIA_STRUCK), versus({ name: "Old Ring", srdName: "Ring of X-ray Vision" })]) {
    const [kept, sent] = through(parts, marks);
    assert.equal(sent, kept);
    assert.equal(typeof namedBy(kept.roll.parts).key, "string");
  }
  // Only what a roll was made with or is against loses a key: an object that
  // says its kind, under `used` or under the `from` of a save or a check
  // that says how it is said. Any other object keeps the fields it has, each
  // read as text: a picture's, a `from` that is no roll's, a `save` and a
  // `check` with no sentence, a target, a note, and something under `used`
  // that says no kind.
  const ring = { kind: "item", key: "half ogre s ring", name: "Half-Ogre's Ring" };
  const seenRing = { kind: "item", key: "half ogre s ring", name: "Someone unseen's Ring" };
  const elsewhere = {
    icon: ring,
    from: ring,
    save: { from: ring },
    check: { from: ring },
    used: { key: "half ogre s ring", name: "Half-Ogre's Ring" },
    targets: [{ kind: "enemy", id: "orc-1", name: "Orc", key: "half ogre" }, { kind: "object", name: "Half-Ogre's door", key: "half ogre s door" }],
    notes: [{ typed: "Half-Ogre's soot", key: "half ogre s soot" }, { engine: "hurt", key: "half ogre" }],
    said: { save: { say: "vs", from: ring }, check: { say: "named", from: ring }, used: ring },
  };
  assert.deepEqual(hideNames(elsewhere, ["Half-Ogre"], { ids: NO_ONE, reword: seatSentences }), {
    icon: seenRing,
    from: seenRing,
    save: { from: seenRing },
    check: { from: seenRing },
    used: { key: "half ogre s ring", name: "Someone unseen's Ring" },
    targets: [{ kind: "enemy", id: "orc-1", name: "Orc", key: "half ogre" }, { kind: "object", name: "someone unseen's door", key: "half ogre s door" }],
    notes: [{ typed: "someone unseen's soot", key: "half ogre s soot" }, { engine: "hurt", key: "half ogre" }],
    // Beside them, the three places a key is left out of.
    said: { save: { say: "vs", from: { kind: "item", name: "someone unseen's Ring" } }, check: { say: "named", from: { kind: "item", name: "Someone unseen's Ring" } }, used: { kind: "item", name: "Someone unseen's Ring" } },
  });
  // The engine's own ids keep their keys with several names hidden, one of
  // them an id's own word, and a roll that names none of them comes back as
  // the same object.
  const several = namesToHide(["Goblin", "Half-Ogre", "The Cold", "Con", "Arcana"], ["Aria"]);
  const [cold] = sentTo("saving_throw", worldSite("hazard-tools.ts, the cold, hour by hour")[2], several);
  assert.equal(cold.parts.save.from.key, "the_cold");
  assert.equal(cold.parts.used.key, "con");
  assert.equal(cold.detail, "Aria: CON save vs the cold, hour 3");
  const [copy] = sentTo("skill_check", worldSite("scroll-copy.ts, a scroll copied into the spellbook")[2], several);
  assert.equal(copy.parts.used.key, "arcana");
  assert.equal(copy.parts.check.from.key, "fireball");
  const [potion, potionSent] = through(worldSite("consumables.ts, a potion of poison drunk")[2], namesToHide(["Goblin", "Half-Ogre"], ["Aria"]));
  assert.equal(potionSent, potion);
  assert.deepEqual(potion.roll.parts.save.from, { kind: "item", key: "potion of poison", name: "Potion of Poison" });
});

test("a carried action's key stays though its carrier's name was replaced, so a beast form's and a pet's attack still read by the attack's own name; every other key goes with a name that was replaced, whatever language it names the creature in", () => {
  // A natural attack is carried under its creature's name too ("Wolf Bite",
  // "Rex's Bite"), and keyed by the attack alone ("bite"). With the wolf or
  // the pet kept from the table, the carrier's name is replaced and the key
  // says nothing of it: left in, a French seat still reads the attack in
  // French. Each roll with what a seat is sent of it, its sentence, and its
  // French words with nobody hidden and with the carrier hidden.
  assert.equal(contentName("actions", "Bite", "fr"), "Morsure");
  const CARRIED = [
    ["a beast form's attack", "attack", swingParts(beastBite, foeTarget(GOBLIN)), ["Wolf"], "Someone unseen Bite", "Someone unseen Bite vs Goblin", "Wolf Morsure c/ Goblin", "Someone unseen Morsure c/ Goblin"],
    ["the same as its site's own parts", "attack", strikeParts(actionUsed(bite, "Wolf Bite"), foeTarget(GOBLIN)), ["Wolf"], "Someone unseen Bite", "Someone unseen Bite vs Goblin", "Wolf Morsure c/ Goblin", "Someone unseen Morsure c/ Goblin"],
    ["what a beast form's hit goes on to deal", "damage", strikeParts(swingUsed(beastBite), foeTarget(GOBLIN), [riderNote("poison")]), ["Wolf"], "Someone unseen Bite", "Someone unseen Bite (poison) vs Goblin", "Wolf Morsure (poison) c/ Goblin", "Someone unseen Morsure (poison) c/ Goblin"],
    ["what a pet's hit goes on to deal", "damage", strikeParts(actionUsed(bite, "Rex's Bite"), foeTarget(GOBLIN), [riderNote("poison")]), ["Rex"], "Someone unseen's Bite", "Someone unseen's Bite (poison) vs Goblin", "Rex's Morsure (poison) c/ Goblin", "Someone unseen's Morsure (poison) c/ Goblin"],
    // The save such a hit forces (natural-onhit.ts), as its rows above say
    // it: the name stands in the middle of the words there.
    ["the save a beast form's hit forces", "saving_throw", creatureSave("con", saveSaid("vs", actionUsed(wolfBite, "Wolf Bite"))), ["Wolf"], "someone unseen Bite", "Goblin: CON save vs someone unseen Bite", "Goblin : jet de sauvegarde de CON contre Wolf Morsure", "Goblin : jet de sauvegarde de CON contre someone unseen Morsure"],
    ["the save a pet's hit forces", "saving_throw", creatureSave("con", saveSaid("vs", actionUsed(wolfBite, "Rex's Bite"))), ["Rex"], "someone unseen's Bite", "Goblin: CON save vs someone unseen's Bite", "Goblin : jet de sauvegarde de CON contre Rex's Morsure", "Goblin : jet de sauvegarde de CON contre someone unseen's Morsure"],
  ];
  for (const [what, kind, parts, names, name, seen, french, frenchSeen] of CARRIED) {
    assert.deepEqual({ kind: namedBy(parts).kind, key: namedBy(parts).key }, { kind: "action", key: "bite" }, what);
    assert.equal(rollWords(fr, parts), french, what);
    const [roll, card] = sentTo(kind, parts, names);
    for (const sent of [roll, card]) {
      // Sent with its key, under the name as it reads replaced.
      assert.deepEqual(namedBy(sent.parts), { kind: "action", key: "bite", name }, what);
      assert.equal(sent.detail, seen, what);
      assert.equal(sent.detail, hideNames({ detail: rollSentence({ parts }) }, names).detail, what);
      assert.equal(rollWords(fr, sent.parts), frenchSeen, what);
      assert.equal(JSON.stringify(sent).toLowerCase().includes(names[0].toLowerCase()), false, what);
    }
    // Beside what the roll says with nobody hidden, the carrier's name is
    // all that changed: in the name, and nowhere else in its parts.
    const renamed = (made) => JSON.parse(JSON.stringify(made).replace(JSON.stringify(namedBy(parts).name), JSON.stringify(name)));
    assert.deepEqual(roll.parts, renamed(parts), what);
    assert.deepEqual(card.parts, renamed(wordParts(parts)), what);
    // And the French words differ by the carrier alone: the attack's name
    // is the same French one.
    const carrier = name.replace(/('s)? Bite$/, "");
    assert.equal(frenchSeen, french.replace(/Wolf|Rex/, carrier), what);
    assert.ok(frenchSeen.includes("Morsure"), what);
  }
  // A line carried under a hidden creature's name loses its key with the
  // name, though the key is a published row's and says nothing of the
  // creature: only a carried action's key outlives its name. It is shown as
  // written either way, since the name it is carried under is not its row's.
  const borrowed = worldSave("con", saveSaid("used_again", itemUsed({ name: "Bandit's Ring", srdName: "Ring of X-ray Vision" }), { named: true }));
  assert.deepEqual(namedBy(borrowed), { kind: "item", key: "ring of x ray vision", name: "Bandit's Ring" });
  assert.equal(rollWords(fr, borrowed), "Aria : Bandit's Ring, nouvel usage avant un repos long, jet de sauvegarde de Constitution");
  for (const sent of sentTo("saving_throw", borrowed, ["Bandit"])) {
    assert.deepEqual(namedBy(sent.parts), { kind: "item", name: "Someone unseen's Ring" });
    assert.equal(sent.detail, "Aria: Someone unseen's Ring used again before a long rest, Constitution save");
    assert.equal(rollWords(fr, sent.parts), "Aria : Someone unseen's Ring, nouvel usage avant un repos long, jet de sauvegarde de Constitution");
    assert.equal(JSON.stringify(sent).toLowerCase().includes("bandit"), false);
  }
  // A line's key is the row it is, which may name the creature in another
  // language than the name carried: an item under its official French name
  // is keyed by its English row (src/lib/srd/item-row.ts rowName), and so is
  // one with a row named beside it. With the creature hidden under its
  // French or Italian name, the name is replaced and the English key, which
  // no word test could match, goes with it.
  for (const [line, hidden, key] of [
    [{ name: "Cape de la chauve-souris" }, "Chauve-souris", "cloak of the bat"],
    [{ name: "Mantello del pipistrello", srdName: "Cloak of the Bat" }, "Pipistrello", "cloak of the bat"],
  ]) {
    const translated = worldSave("con", saveSaid("vs", itemUsed(line), { named: true }));
    assert.equal(namedBy(translated).key, key, line.name);
    for (const sent of sentTo("saving_throw", translated, [hidden])) {
      assert.equal("key" in namedBy(sent.parts), false, line.name);
      assert.equal(JSON.stringify(sent).toLowerCase().includes("bat"), false, line.name);
      assert.equal(JSON.stringify(sent).toLowerCase().includes(hidden.toLowerCase()), false, line.name);
    }
  }
  // So does a key without the bonus its name has: the ring of an "Imp +1",
  // keyed "imp s ring". And a carried action's key goes where it holds a
  // word of the hidden name: the Bite of a pet called "Bite Fiend", whose
  // key is a word of its name, and an attack of several words of which one
  // is the creature's ("Half-Ogre Slam", keyed "ogre slam").
  for (const sent of sentTo("saving_throw", worldSave("con", saveSaid("vs", itemUsed({ name: "Imp +1's Ring" }), { named: true })), ["Imp +1"])) {
    assert.deepEqual(namedBy(sent.parts), { kind: "item", name: "someone unseen's Ring" });
    assert.equal(sent.detail, "Aria: CON save vs someone unseen's Ring");
    assert.equal(/(?<![a-z0-9])imp(?![a-z0-9])/.test(JSON.stringify(sent).toLowerCase()), false);
  }
  const fiend = strikeParts(actionUsed(bite, "Bite Fiend's Bite"), foeTarget(GOBLIN), [riderNote("poison")]);
  assert.deepEqual(namedBy(fiend), { kind: "action", key: "bite", name: "Bite Fiend's Bite" });
  assert.equal(rollWords(fr, fiend), "Bite Fiend's Morsure (poison) c/ Goblin");
  for (const sent of sentTo("damage", fiend, ["Bite Fiend"])) {
    assert.deepEqual(namedBy(sent.parts), { kind: "action", name: "Someone unseen's Bite" });
    assert.equal(sent.detail, "Someone unseen's Bite (poison) vs Goblin");
    // With no key the attack is shown as written.
    assert.equal(rollWords(fr, sent.parts), "Someone unseen's Bite (poison) c/ Goblin");
  }
  for (const sent of sentTo("saving_throw", creatureSave("con", saveSaid("vs", actionUsed(wolfBite, "Bite Fiend's Bite"))), ["Bite Fiend"])) {
    assert.deepEqual(namedBy(sent.parts), { kind: "action", name: "someone unseen's Bite" });
    assert.equal(sent.detail, "Goblin: CON save vs someone unseen's Bite");
  }
  const slam = strikeParts(actionUsed({ name: "Ogre Slam" }, "Half-Ogre Slam"), foeTarget(GOBLIN));
  assert.deepEqual(namedBy(slam), { kind: "action", key: "ogre slam", name: "Half-Ogre Slam" });
  for (const sent of sentTo("damage", slam, ["Half-Ogre"])) {
    assert.deepEqual(namedBy(sent.parts), { kind: "action", name: "Someone unseen Slam" });
    assert.equal(sent.detail, "Someone unseen Slam vs Goblin");
    assert.equal(/(?<![a-z0-9])ogre(?![a-z0-9])/.test(JSON.stringify(sent).toLowerCase()), false);
  }
  // A hidden name with no letters has an empty key, which is no name to
  // look for: a key with a sign in it, and an empty one, would each hold
  // "nothing" between two of their characters. A spell "Fire Bolt +1" and
  // an item with no name keep their keys, and come back as the same object.
  const marks = namesToHide(["???"], ["Aria"]);
  assert.deepEqual(marks.map(textKey), [""]);
  const nameless = itemUsed({ name: "" });
  assert.deepEqual(nameless, { kind: "item", key: "", name: "" });
  assert.deepEqual(spellUsed("Fire Bolt +1"), { kind: "spell", key: "fire bolt +1", name: "Fire Bolt +1" });
  const UNMARKED = [
    ["damage", castParts("Fire Bolt +1", foeTarget(GOBLIN))],
    ["ability_check", worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: "Fire Bolt +1" }), ARIA_STRUCK)],
    ["saving_throw", creatureSave("dex", saveSaid("against", "Fire Bolt +1"))],
    ["saving_throw", worldSave("con", saveSaid("vs", nameless, { named: true }))],
    ["damage", castParts(nameless, foeTarget(GOBLIN))],
  ];
  for (const [kind, parts] of UNMARKED) {
    const detail = rollSentence({ parts });
    const kept = { roll: { id: "r", kind, detail, attacker: null, parts }, pending: { kind, detail, reason: detail, parts: wordParts(parts) } };
    assert.equal(hideNames(kept, marks, { ids: NO_ONE, reword: seatSentences }), kept, detail);
    assert.equal(typeof namedBy(kept.roll.parts).key, "string", detail);
  }
  // Beside another creature the same holds: only the key that names it goes.
  const [bolt] = sentTo("damage", castParts("Fire Bolt +1", foeTarget(GOBLIN)), namesToHide(["???", "Bandit"], ["Aria"]));
  assert.deepEqual(bolt.parts.used, { kind: "spell", key: "fire bolt +1", name: "Fire Bolt +1" });
});

test("the waiting card of a save and of a check the world asks for is sent the fields that make its words, the number its sentence counts and the one to reach among them", () => {
  // A poison's save turn by turn: what it resists stays on the server until
  // the roll lands, and the turn it counts is sent.
  const round = worldSite("affliction-poisons.ts, a poison's save turn by turn")[2];
  assert.equal(round.resists, "poison");
  const sent = wordParts(round);
  assert.deepEqual(sent, { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "at_round", from: { kind: "item", name: "Burnt Othur Fumes" }, who: { kind: "sheet", name: "Aria" }, at: 2 }, worded: WORLD_WORDS_VERSION });
  const pending = { kind: "saving_throw", detail: rollSentence({ parts: round }), reason: rollSentence({ parts: round }), parts: sent };
  assert.equal(pendingWords(en, pending), "Aria: CON save vs Burnt Othur Fumes, round 2");
  assert.equal(pendingWords(fr, pending), "Aria : jet de sauvegarde de CON contre Burnt Othur Fumes, round 2");
  assert.equal(pendingWords(es, pending), "Aria: salvación de CON contra Burnt Othur Fumes, asalto 2");
  // Its reason is its words again, not shown under a title that says them.
  assert.equal(pendingReason(fr, pending, true), "");
  assert.equal(cardReason({ kind: "saving_throw", parts: round }), "Aria: CON save vs Burnt Othur Fumes, round 2");
  // The hour of the weather's, with the engine's name by its id.
  const cold = worldSite("hazard-tools.ts, the cold, hour by hour")[2];
  assert.deepEqual(wordParts(cold), { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "at_hour", from: { kind: "effect", key: "the_cold", name: "the cold" }, who: { kind: "sheet", name: "Aria" }, at: 3 }, worded: WORLD_WORDS_VERSION });
  assert.equal(pendingWords(fr, { kind: "saving_throw", detail: rollSentence({ parts: cold }), reason: "", parts: wordParts(cold) }), "Aria : jet de sauvegarde de CON contre le froid, heure 3");
  // The number to reach, and the creature that rolls by name only.
  const wound = worldSite("sword-wounding.ts, a creature bleeding from a Sword of Wounding")[2];
  assert.deepEqual(wordParts(wound), { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "vs_dc", from: { kind: "item", key: "sword of wounding", name: "Sword of Wounding" }, who: { kind: "enemy", name: "Goblin" }, dc: 15 }, worded: WORLD_WORDS_VERSION });
  assert.equal(JSON.stringify(wordParts(wound)).includes("a-goblin"), false);
  assert.equal(rollWords(fr, wordParts(wound)), "Goblin : jet de sauvegarde de CON contre Épée mordante (DD 15)");
  // A check's: the item by its key, so the card reads its French name.
  const amulet = worldSite("item-use.ts, the check an item's spell waits on")[2];
  const dealt = wordParts(amulet);
  assert.deepEqual(dealt, { used: { kind: "ability", key: "int", name: "Intelligence" }, check: { say: "item_check", from: { kind: "item", key: "amulet of the planes", name: "Amulet of the Planes" }, who: { kind: "sheet", name: "Aria" } }, worded: WORLD_WORDS_VERSION });
  const waiting = { kind: "ability_check", detail: rollSentence({ parts: amulet }), reason: rollSentence({ parts: amulet }), parts: dealt };
  assert.equal(pendingWords(en, waiting), "Aria: Amulet of the Planes, Intelligence check");
  assert.equal(pendingWords(fr, waiting), "Aria : Amulette des plans, test de Intelligence");
  assert.equal(pendingReason(fr, waiting, true), "");
  assert.equal(cardReason({ kind: "ability_check", parts: amulet }), "Aria: Amulet of the Planes, Intelligence check");
  // A haggle's, and a copy's, which names nobody.
  const haggle = worldSite("shop-tools.ts, a haggle by deception")[2];
  assert.deepEqual(wordParts(haggle), { used: { kind: "skill", key: "deception", name: "Deception" }, check: { say: "haggle", from: { kind: "effect", name: "The Gilded Anvil" }, who: { kind: "sheet", name: "Aria" } }, worded: WORLD_WORDS_VERSION });
  const copy = worldSite("scroll-copy.ts, a scroll copied into the spellbook")[2];
  assert.deepEqual(wordParts(copy), copy);
  assert.equal(pendingWords(fr, { kind: "skill_check", detail: rollSentence({ parts: copy }), reason: "", parts: wordParts(copy) }), "Arcanes, pour copier Boule de feu d’un parchemin dans le grimoire");
  // A save of the third version is sent the same way, and a potion's, by
  // its key.
  const venom = worldSite("affliction-poisons.ts, a poison's first save")[2];
  assert.deepEqual(wordParts(venom), { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "vs", from: { kind: "item", name: "Serpent Venom" }, who: { kind: "sheet", name: "Aria" } }, worded: CAST_WORDS_VERSION });
  const potion = worldSite("consumables.ts, a potion of poison drunk")[2];
  assert.deepEqual(wordParts(potion), { used: { kind: "ability", key: "con", name: "Constitution" }, save: { say: "vs", from: { kind: "item", key: "potion of poison", name: "Potion of Poison" }, who: { kind: "sheet", name: "Aria" } }, worded: WORLD_WORDS_VERSION });
  // The card and the landed roll are worded from the same fields.
  for (const [site, , made] of WORLD_SITES) {
    for (const t of [en, fr, es]) {
      assert.equal(rollWords(t, wordParts(atDoor(made, true))), rollWords(t, atDoor(made, true)), site);
    }
  }
});

test("the family's sentences differ from the old ones in one way: a sentence made from parts is whole, where the door of the clock's saves and the creature's kept 200 characters of the old one", () => {
  const long = "A fever of a table's own with a long name ".repeat(5).trim();
  assert.ok(long.length > 200);
  // The clock's and an affliction's door (between-io.ts characterSave).
  const caught = worldSave("con", saveSaid("vs", diseaseUsed({ name: long }), { named: true }), "disease");
  const before = `${"Aria"}: CON save vs ${long}`;
  assert.equal(rollSentence({ parts: caught }), before);
  assert.equal(kept200(before).length, 200);
  assert.notEqual(rollSentence({ parts: caught }), kept200(before));
  assert.ok(rollSentence({ parts: caught }).startsWith(kept200(before)));
  const strained = worldSave("con", saveSaid("used_again", itemUsed({ name: long }), { named: true }));
  assert.equal(rollSentence({ parts: strained }), `${"Aria"}: ${long} used again before a long rest, ${ABILITY_NAMES.con} save`);
  assert.notEqual(rollSentence({ parts: strained }), kept200(`${"Aria"}: ${long} used again before a long rest, ${ABILITY_NAMES.con} save`));
  // The creature's door (forced-save.ts rollEnemySave).
  const flash = creatureSave("con", saveSaid("flash", itemUsed({ name: long })));
  assert.equal(rollSentence({ parts: flash }), `${"Goblin"}: Constitution save against ${long}'s flash`);
  assert.notEqual(rollSentence({ parts: flash }), kept200(`${"Goblin"}: Constitution save against ${long}'s flash`));
  // The family's other doors cut nothing, so there the whole sentence is the
  // old one too: a potion's save, an item's check, a scroll's and a haggle.
  assert.equal(rollSentence({ parts: worldSave("con", saveSaid("at_turn", itemUsed({ name: long }), { named: true, at: 2 })) }), `${"Aria"}: CON save vs ${long}, turn ${2}`);
  assert.equal(rollSentence({ parts: worldCheck({ ability: "int" }, checkSaid("item_check", { from: itemUsed({ name: long }), named: true })) }), `${"Aria"}: ${long}, ${ABILITY_NAMES.int} check`);
  assert.equal(rollSentence({ parts: worldCheck({ ability: "int" }, checkSaid("read_scroll", { from: long }), ARIA_STRUCK) }), `${"Aria"}: reading a scroll of ${long}`);
  assert.equal(rollSentence({ parts: worldCheck({ skill: "persuasion" }, checkSaid("haggle", { from: namedUsed(long) }), ARIA_STRUCK) }), `${"Aria"}: haggling at ${long} (${HAGGLE_LABEL.persuasion})`);
  // No row above is that long, so each reads as its table read it.
  for (const [site, was, parts] of WORLD_SITES) {
    assert.ok(rollSentence({ parts }).length <= 200, site);
    assert.equal(kept200(was), was, site);
  }
});

// ---- the fifth family, third part: the dice the world rolls ----
//
// A die that is no save and no check: what a poison, a burning flask or a
// wounding blade deals as time passes, the hours a poison or a potion lasts,
// the days before a disease shows, a madness and its length, an item's
// charges, the hours a creature knocked out stays down, a hoard's gold. Each
// says its words in fields (`die`, roll-words.ts DIE_WORDS), and this holds
// what the parts above hold of a save: the English word for word, a French
// and a Spanish table's reading, the version, and a hidden creature.

const { treasureGoldRoll } = await import("../src/lib/srd/treasure.ts");
// A disease and a poison of a table's own, and the things carried: each a
// line of a pack under its content row's own name.
const AGUE = { name: "Marsh Ague" };
const GROWTH = { name: "Potion of Growth" };
const WAND = { name: "Wand of Magic Missiles" };
const REGENERATION = "Ring of Regeneration";
// What a swallowed creature takes, as the swallower's stat block types it.
const ACID = "acid";
// The door of a public die kept 200 characters of its sentence
// (between-io.ts publicDie), and so did the GM's own (roll-card.ts dmRoll);
// a card's kept 120 (roll-card.ts rollCard). Both doors are since removed.
const kept120 = (words) => words.slice(0, 120);
// The SRD's diseases whose onset is rolled: one that shows in a day rolls none.
const ONSET_ROLLED = Object.values(DISEASES).filter((disease) => disease.onset.dice !== "1");
const TREASURES = [1, 2, 3, 4].flatMap((tier) => [false, true].map((individual) => treasureGoldRoll(tier, individual)));

// Each site with the sentence it wrote by hand before, built here as the
// site built it, the parts it hands its door now, and the sheet its roll is
// filed under where it is a character's.
const DICE_SITES = [
  ["affliction-poisons.ts, what a poison deals", kept200(`${"Aria"}: ${poisonNamed("serpent_venom")}`), dieParts(dieSaid("plain", { from: gearUsed(poisonNamed("serpent_venom")) }), ARIA_STRUCK), "Aria"],
  ["affliction-poisons.ts, the hours a poison lasts", kept200(`${"Aria"}: hours of ${poisonNamed("torpor")}`), dieParts(dieSaid("hours_of", { from: gearUsed(poisonNamed("torpor")) }), ARIA_STRUCK), "Aria"],
  ...["hours", "days"].map((unit) => [`afflictions.ts, a disease of the table's own, ${unit} until it shows`, kept200(`${AGUE.name}: ${unit} until symptoms`), dieParts(dieSaid(unit === "days" ? "symptoms_days" : "symptoms_hours", { from: diseaseUsed({ name: AGUE.name }) })), "Aria"]),
  ...ONSET_ROLLED.map((disease) => [`afflictions.ts, ${disease.name}, ${disease.onset.unit} until it shows`, kept200(`${disease.name}: ${disease.onset.unit} until symptoms`), dieParts(dieSaid(disease.onset.unit === "days" ? "symptoms_days" : "symptoms_hours", { from: diseaseUsed(disease) })), "Aria"]),
  ...["short", "long", "indefinite"].map((kind) => [`afflictions.ts, a ${kind} madness`, kept200(`${"Aria"}: ${kind}-term madness`), dieParts(dieSaid(kind === "short" ? "madness_short" : kind === "long" ? "madness_long" : "madness_indefinite"), ARIA_STRUCK), "Aria"]),
  ["afflictions.ts, a long madness that blinds or deafens", kept200(`${"Aria"}: blinded on a 1, deafened otherwise`), dieParts(dieSaid("blinded_or_deafened"), ARIA_STRUCK), "Aria"],
  ["afflictions.ts, the minutes of a short madness", kept200(`${"Aria"}: minutes of short-term madness`), dieParts(dieSaid("madness_minutes"), ARIA_STRUCK), "Aria"],
  ["afflictions.ts, the hours of a long madness", kept200(`${"Aria"}: tens of hours of long-term madness`), dieParts(dieSaid("madness_hours"), ARIA_STRUCK), "Aria"],
  ["afflictions.ts, cackle fever's number falling", kept200(`${"Aria"}: cackle fever's DC drops`), dieParts(dieSaid("cackle_dc"), ARIA_STRUCK), "Aria"],
  ["afflictions.ts, cackle fever's mad laughter", kept200(`${"Aria"}: cackle fever's mad laughter`), dieParts(dieSaid("cackle_mad_laughter"), ARIA_STRUCK), "Aria"],
  ["hit-disease.ts, the disease a creature's hit left eating the maximum", kept200(`${"Aria"}: the disease eats the hit point maximum`), dieParts(dieSaid("eats_maximum"), ARIA_STRUCK), "Aria"],
  ["gear-weapon-hit.ts, a creature burning with alchemist's fire", kept200(`${"Goblin"}: alchemist's fire`), dieParts(dieSaid("plain", { from: effectUsed("alchemists_fire") }), GOBLIN_SAVES), undefined],
  ["gear-weapon-hit.ts, a character burning with it", kept200(`${"Aria"}: alchemist's fire`), dieParts(dieSaid("plain", { from: effectUsed("alchemists_fire") }), ARIA_STRUCK), "Aria"],
  ["swallow.ts, a character inside a creature", kept200(`${"Aria"}: ${ACID} inside ${"Goblin"}`), dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type: ACID }), ARIA_STRUCK), "Aria"],
  ["swallow.ts, a creature inside one", kept200(`${"Wolf"}: ${ACID} inside ${"Goblin"}`), dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type: ACID }), WOLF_OWNS), undefined],
  ["sword-wounding.ts, a creature bleeding from a Sword of Wounding", kept200(`${"Goblin"}: Sword of Wounding`), dieParts(dieSaid("plain", { from: itemUsed({ name: "Sword of Wounding" }) }), GOBLIN_SAVES), undefined],
  ["consumables.ts, the hours a potion lasts", kept120(`${GROWTH.name}: hours it lasts`), dieParts(dieSaid("hours_lasts", { from: itemUsed(GROWTH) })), "Aria"],
  ...[false, true].map((regainAtDusk) => [`item-charges.ts, charges back at ${regainAtDusk ? "dusk" : "dawn"}`, `${WAND.name} regains charges at ${regainAtDusk ? "dusk" : "dawn"}`, dieParts(dieSaid(regainAtDusk ? "regains_dusk" : "regains_dawn", { from: itemUsed(WAND) })), "Aria"]),
  ["item-use.ts, the charges an item is found to hold", `${WAND.name}: charges it holds`, dieParts(dieSaid("charges_held", { from: itemUsed(WAND) })), "Aria"],
  ["item-use.ts, the last charge", `${WAND.name}: the last charge`, dieParts(dieSaid("last_charge", { from: itemUsed(WAND) })), "Aria"],
  ["item-use.ts, charges back on a 20", `${WAND.name}: charges regained on a 20`, dieParts(dieSaid("regained_on_20", { from: itemUsed(WAND) })), "Aria"],
  ["item-use.ts, an item used again before dawn", `${WAND.name}: used again before dawn`, dieParts(dieSaid("used_before_dawn", { from: itemUsed(WAND) })), "Aria"],
  ["regeneration-ring.ts, the ring's minutes", `${REGENERATION}: ${3 * 10} minutes`, dieParts(dieSaid("for_minutes", { from: itemUsed({ name: REGENERATION }), at: 3 * 10 })), "Aria"],
  ["enemy-damage.ts, the hours a creature knocked out stays down", kept200(`${"Goblin"}: hours until they come to`), dieParts(dieSaid("come_to"), GOBLIN_SAVES), undefined],
  ...TREASURES.map(({ dice, mult, label }) => [`world-tools.ts, a hoard's gold, ${dice} by ${mult}`, kept120(label), dieParts(dieSaid(mult === 1 ? "treasure" : "treasure_times", { dice, ...(mult === 1 ? {} : { at: mult }) })), undefined]),
];
const diceSite = (site) => DICE_SITES.find(([name]) => name === site);
// The sentences of the world's dice: a feature's damage added its own after
// them, held with its rows further down.
const WORLD_DIE_IDS = Object.keys(DIE_WORDS).filter((id) => !isFeatureDie({ say: id }) && !isTurnedDie({ say: id }) && !isHealingDie({ say: id }) && !isOwnDie({ say: id }) && !isGmDie({ say: id }));
const CUSTOM = "Roll";

test("each die the world rolls stores the sentence its site wrote by hand before, word for word", () => {
  // A row for each call that moved, and one more for each arm of a line: a
  // disease's onset by its two units and by each of the SRD's that rolls one,
  // a madness by its three lengths, dawn and dusk, and a hoard by each tier,
  // whole and a single foe's.
  assert.equal(ONSET_ROLLED.length, 2);
  assert.equal(TREASURES.length, 8);
  assert.equal(DICE_SITES.length, 37);
  assert.equal(new Set(DICE_SITES.map(([site]) => site)).size, 37);
  for (const [site, before, parts, sheet] of DICE_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    const roll = { kind: "custom", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(en, roll, sheet), `${sheet ? `${sheet} · ` : ""}${CUSTOM} (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, sheet), `${sheet ? `${sheet} · ` : "The GM · "}${before}`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // Every poison of the list, by its row's own name, and every number the
  // ring's sentence counts.
  for (const poison of POISONS) {
    assert.equal(rollSentence({ parts: dieParts(dieSaid("plain", { from: gearUsed(poison.name) }), ARIA_STRUCK) }), `${"Aria"}: ${poison.name}`, poison.name);
    assert.equal(rollSentence({ parts: dieParts(dieSaid("hours_of", { from: gearUsed(poison.name) }), ARIA_STRUCK) }), `${"Aria"}: hours of ${poison.name}`, poison.name);
  }
  for (const dice of [1, 2, 6, 144]) {
    assert.equal(rollSentence({ parts: dieParts(dieSaid("for_minutes", { from: itemUsed({ name: REGENERATION }), at: dice * 10 })) }), `${REGENERATION}: ${dice * 10} minutes`);
  }
  // A hoard whose dice are multiplied by one says no multiplier, as its
  // label did: a single foe's pocket of the first tier.
  assert.deepEqual(TREASURES.filter(({ mult }) => mult === 1).map(({ label }) => label), ["Treasure: gold (4d6)"]);
});

test("every sentence of a die and the one name of the engine's added with them is held by a site", () => {
  assert.deepEqual(WORLD_DIE_IDS, ["plain", "hours_of", "symptoms_hours", "symptoms_days", "madness_short", "madness_long", "madness_indefinite", "blinded_or_deafened", "madness_minutes", "madness_hours", "cackle_dc", "cackle_mad_laughter", "eats_maximum", "inside", "hours_lasts", "regains_dawn", "regains_dusk", "charges_held", "last_charge", "regained_on_20", "used_before_dawn", "for_minutes", "come_to", "treasure", "treasure_times"]);
  const said = new Set(DICE_SITES.map(([, , parts]) => parts.die.say));
  // No sentence is left that no site says.
  assert.deepEqual(WORLD_DIE_IDS.filter((id) => !said.has(id)), []);
  // Each row says a die and nothing else: no rule reads anything back of it.
  for (const [site, , parts] of DICE_SITES) {
    assert.deepEqual(Object.keys(parts).sort(), ["die", "worded"], site);
  }
  // What a die names: a poison with no key, a disease by its row or by the
  // engine's id for it, an item by its line, the engine's own name for a
  // burning flask, or nothing.
  const named = DICE_SITES.map(([, , parts]) => parts.die.from).filter(Boolean);
  assert.equal(named.filter((from) => from.kind === "item" && !from.key).length, 2);
  assert.equal(named.filter((from) => from.kind === "item" && from.key).length, 9);
  assert.equal(named.filter((from) => from.kind === "effect" && !from.key).length, 2);
  assert.deepEqual(named.filter((from) => from.kind === "effect" && from.key).map((from) => from.key), ["disease_cackle_fever", "disease_sewer_plague", "alchemists_fire", "alchemists_fire"]);
  assert.deepEqual(effectUsed("alchemists_fire"), { kind: "effect", key: "alchemists_fire", name: "alchemist's fire" });
  assert.equal(ROLL_EFFECTS.alchemists_fire, "alchemist's fire");
  // It is no name of the saves' and checks' the world asks for: a roll that
  // names it there would still be the version it was.
  assert.equal(saysWorldWords(effectUsed("alchemists_fire")), false);
  // A site says a die by how it is said and what it names; its door adds who
  // rolls it, where the sentence names them in front.
  assert.deepEqual(dieSaid("hours_of", { from: gearUsed("Torpor") }), { say: "hours_of", from: { kind: "item", name: "Torpor" } });
  assert.deepEqual(dieSaid("inside", { of: GOBLIN_SAVES, type: " acid " }), { say: "inside", of: GOBLIN_SAVES, type: "acid" });
  assert.deepEqual(dieSaid("inside", { of: GOBLIN_SAVES, type: "" }), { say: "inside", of: GOBLIN_SAVES });
  assert.deepEqual(dieSaid("madness_short", { from: null, of: null, type: null }), { say: "madness_short" });
  assert.deepEqual(dieParts(dieSaid("come_to"), GOBLIN_SAVES), { die: { say: "come_to", who: GOBLIN_SAVES }, worded: DICE_WORDS_VERSION });
  assert.deepEqual(dieParts(dieSaid("treasure_times", { dice: "3d6", at: 100 })), { die: { say: "treasure_times", at: 100, dice: "3d6" }, worded: DICE_WORDS_VERSION });
});

test("a die the world rolls is the ninth version of the words, which no earlier reader has, and no rule reads anything back of it", () => {
  assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION, ASKED_WORDS_VERSION, FEATURE_WORDS_VERSION, WORLD_WORDS_VERSION, DICE_WORDS_VERSION], [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [site, before, parts] of DICE_SITES) {
    assert.equal(parts.worded, DICE_WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollAbility(stored), null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
  }
  // A build that does not know the version shows the roll by its stored
  // sentence, in English, as it showed it before the dice moved.
  const hours = diceSite("affliction-poisons.ts, the hours a poison lasts");
  assert.equal(makesWords({ ...hours[2], worded: GM_DICE_VERSION + 1 }), false);
  assert.equal(rollCardLabel(fr, { kind: "custom", detail: hours[1], attacker: null, parts: { ...hours[2], worded: GM_DICE_VERSION + 1 } }, "Aria"), `Aria · ${translate("fr", CUSTOM)} (${hours[1]})`);
  // A sentence's id this build does not know (a row a newer server stored)
  // is said as what it names alone, and a die that names nothing as nothing.
  assert.equal(rollWords(en, { die: { say: "a_later_one", from: gearUsed("Torpor"), who: ARIA_STRUCK }, worded: DICE_WORDS_VERSION }), "Aria: Torpor");
  assert.equal(rollWords(fr, { die: { say: "toString", from: gearUsed("Torpor") }, worded: DICE_WORDS_VERSION }), "Torpor");
  // A save's and a check's words are still the versions they were.
  assert.equal(worldSave("con", saveSaid("at_hour", effectUsed("the_cold"), { named: true, at: 3 })).worded, WORLD_WORDS_VERSION);
  assert.equal(worldCheck({ skill: "persuasion" }, checkSaid("haggle", { from: namedUsed(SHOP) }), ARIA_STRUCK).worded, WORLD_WORDS_VERSION);
});

// What a French and a Spanish table read of each row.
const DICE_READ = {
  "affliction-poisons.ts, what a poison deals": ["Aria : Serpent Venom", "Aria: Serpent Venom"],
  "affliction-poisons.ts, the hours a poison lasts": ["Aria : heures de Torpor", "Aria: horas de Torpor"],
  "afflictions.ts, a disease of the table's own, hours until it shows": ["Marsh Ague : heures avant les symptômes", "Marsh Ague: horas hasta los síntomas"],
  "afflictions.ts, a disease of the table's own, days until it shows": ["Marsh Ague : jours avant les symptômes", "Marsh Ague: días hasta los síntomas"],
  "afflictions.ts, Cackle Fever, hours until it shows": ["Fièvre gloussante : heures avant les symptômes", "Fiebre de la risa: horas hasta los síntomas"],
  "afflictions.ts, Sewer Plague, days until it shows": ["Peste des égouts : jours avant les symptômes", "Peste de las cloacas: días hasta los síntomas"],
  "afflictions.ts, a short madness": ["Aria : folie passagère", "Aria: locura a corto plazo"],
  "afflictions.ts, a long madness": ["Aria : folie persistante", "Aria: locura a largo plazo"],
  "afflictions.ts, a indefinite madness": ["Aria : folie permanente", "Aria: locura indefinida"],
  "afflictions.ts, a long madness that blinds or deafens": ["Aria : aveuglé sur un 1, assourdi sinon", "Aria: cegado con un 1, ensordecido en otro caso"],
  "afflictions.ts, the minutes of a short madness": ["Aria : minutes de folie passagère", "Aria: minutos de locura a corto plazo"],
  "afflictions.ts, the hours of a long madness": ["Aria : dizaines d’heures de folie persistante", "Aria: decenas de horas de locura a largo plazo"],
  "afflictions.ts, cackle fever's number falling": ["Aria : baisse du DD de la fièvre gloussante", "Aria: baja la CD de la fiebre de la risa"],
  "afflictions.ts, cackle fever's mad laughter": ["Aria : le fou rire de la fièvre gloussante", "Aria: la risa enloquecida de la fiebre de la risa"],
  "hit-disease.ts, the disease a creature's hit left eating the maximum": ["Aria : la maladie ronge le maximum de points de vie", "Aria: la enfermedad consume el máximo de puntos de golpe"],
  "gear-weapon-hit.ts, a creature burning with alchemist's fire": ["Goblin : le feu grégeois", "Goblin: el fuego de alquimista"],
  "gear-weapon-hit.ts, a character burning with it": ["Aria : le feu grégeois", "Aria: el fuego de alquimista"],
  "swallow.ts, a character inside a creature": ["Aria : acide à l’intérieur de Goblin", "Aria: ácido dentro de Goblin"],
  "swallow.ts, a creature inside one": ["Wolf : acide à l’intérieur de Goblin", "Wolf: ácido dentro de Goblin"],
  "sword-wounding.ts, a creature bleeding from a Sword of Wounding": ["Goblin : Épée mordante", "Goblin: Sword of Wounding"],
  "consumables.ts, the hours a potion lasts": ["Potion d’agrandissement : heures d’effet", "Potion of Growth: horas que dura"],
  "item-charges.ts, charges back at dawn": ["Baguette de projectiles magiques récupère des charges à l’aube", "Wand of Magic Missiles recupera cargas al amanecer"],
  "item-charges.ts, charges back at dusk": ["Baguette de projectiles magiques récupère des charges au crépuscule", "Wand of Magic Missiles recupera cargas al anochecer"],
  "item-use.ts, the charges an item is found to hold": ["Baguette de projectiles magiques : charges contenues", "Wand of Magic Missiles: cargas que contiene"],
  "item-use.ts, the last charge": ["Baguette de projectiles magiques : la dernière charge", "Wand of Magic Missiles: la última carga"],
  "item-use.ts, charges back on a 20": ["Baguette de projectiles magiques : charges récupérées sur un 20", "Wand of Magic Missiles: cargas recuperadas con un 20"],
  "item-use.ts, an item used again before dawn": ["Baguette de projectiles magiques : nouvel usage avant l’aube", "Wand of Magic Missiles: nuevo uso antes del amanecer"],
  "regeneration-ring.ts, the ring's minutes": ["Anneau de régénération : 30 minutes", "Ring of Regeneration: 30 minutos"],
  "enemy-damage.ts, the hours a creature knocked out stays down": ["Goblin : heures avant le réveil", "Goblin: horas hasta que vuelva en sí"],
  ...Object.fromEntries(TREASURES.map(({ dice, mult }) => [`world-tools.ts, a hoard's gold, ${dice} by ${mult}`, mult === 1 ? [`Trésor : or (${dice})`, `Tesoro: oro (${dice})`] : [`Trésor : or (${dice} × ${mult})`, `Tesoro: oro (${dice} × ${mult})`]])),
};

test("a French and a Spanish table read the dice the world rolls in their language, each row of them, with a poison as its row named it and an item by its row's name where French has one", () => {
  assert.deepEqual(Object.keys(DICE_READ).sort(), DICE_SITES.map(([site]) => site).sort());
  for (const [site, , parts, sheet] of DICE_SITES) {
    const [french, spanish] = DICE_READ[site];
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    const roll = { kind: "custom", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(fr, roll, sheet), `${sheet ? `${sheet} · ` : ""}${translate("fr", CUSTOM)} (${french})`, site);
    assert.equal(rollCardLabel(es, roll, sheet), `${sheet ? `${sheet} · ` : ""}${translate("es", CUSTOM)} (${spanish})`, site);
  }
  // A kind of harm that is none of the engine's thirteen is shown as the
  // stat block wrote it, in every language, and each of the thirteen is said
  // in the reader's.
  const juices = dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type: "digestive juices" }), ARIA_STRUCK);
  assert.equal(rollSentence({ parts: juices }), "Aria: digestive juices inside Goblin");
  assert.equal(rollWords(fr, juices), "Aria : digestive juices à l’intérieur de Goblin");
  for (const type of DAMAGE_TYPES) {
    const inside = dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type }), ARIA_STRUCK);
    assert.equal(rollSentence({ parts: inside }), `Aria: ${type} inside Goblin`, type);
    assert.equal(rollWords(fr, inside), `Aria : ${translate("fr", type, { context: "roll.note" })} à l’intérieur de Goblin`, type);
  }
  // An item carried under another name than its row's, and one of a table's
  // own, are shown as written; so is a poison, which has no key.
  const renamed = dieParts(dieSaid("charges_held", { from: itemUsed({ name: "Old Faithful", srdName: "Wand of Magic Missiles" }) }));
  assert.equal(renamed.die.from.key, "wand of magic missiles");
  assert.equal(rollWords(fr, renamed), "Old Faithful : charges contenues");
  const own = dieParts(dieSaid("charges_held", { from: itemUsed({ name: "Wand of Magic Missiles", slug: "homebrew:wand" }) }));
  assert.equal(own.die.from.key, undefined);
  assert.equal(rollWords(fr, own), "Wand of Magic Missiles : charges contenues");
});

test("every sentence of a die and the name added with them has its line in French and in Spanish", () => {
  const catalogs = { fr: JSON.parse(readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")).messages, es: JSON.parse(readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8")).messages };
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  // One sentence is what it names and nothing else, and needs no line.
  assert.equal(DIE_WORDS.plain, "{source}");
  const words = [...WORLD_DIE_IDS.filter((id) => id !== "plain").map((id) => DIE_WORDS[id]), ROLL_EFFECTS.alchemists_fire];
  assert.equal(new Set(words).size, 25);
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.notEqual(line, english, `${english}, in ${locale}`);
      // Each slot the English has is in the line, and no other.
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a die names is \"someone unseen\" to a seat not owed it, and the engine's own words stay whatever a creature is called", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: "custom", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit(?! Captain)/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // A hidden creature that burns, and a seen one whose name holds its name.
  const burns = (foe) => sent(dieParts(dieSaid("plain", { from: effectUsed("alchemists_fire") }), foeTarget(foe)));
  assert.deepEqual(clean(burns(bandit)).parts.die, { say: "plain", from: { kind: "effect", key: "alchemists_fire", name: "alchemist's fire" }, who: { kind: "unseen" } });
  assert.equal(burns(bandit).detail, "Someone unseen: alchemist's fire");
  assert.equal(burns(captain).detail, "Bandit Captain: alchemist's fire");
  assert.deepEqual(burns(captain).parts.die.who, foeTarget(captain));
  assert.equal(rollCardLabel(fr, burns(bandit), undefined), `${translate("fr", CUSTOM)} (Quelqu’un hors de vue : le feu grégeois)`);
  // With no name to hide (it shares a seen creature's), its id still is.
  assert.equal(sent(dieParts(dieSaid("plain", { from: itemUsed({ name: "Sword of Wounding" }) }), foeTarget(bandit)), []).detail, "Someone unseen: Sword of Wounding");
  // A hidden creature with a character inside it: named after other words,
  // in lower case, with the kind of harm and the character as they were.
  const inside = sent(dieParts(dieSaid("inside", { of: foeTarget(bandit), type: ACID }), ARIA_STRUCK));
  assert.deepEqual(clean(inside).parts.die, { say: "inside", of: { kind: "unseen" }, type: "acid", who: ARIA_STRUCK });
  assert.equal(inside.detail, "Aria: acid inside someone unseen");
  assert.equal(rollWords(fr, inside.parts), "Aria : acide à l’intérieur de quelqu’un hors de vue");
  // And a hidden creature inside a seen one.
  const eaten = sent(dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type: ACID }), foeTarget(bandit)));
  assert.equal(clean(eaten).detail, "Someone unseen: acid inside Goblin");
  // What a die names is read for a hidden creature's name as any text is. It
  // opens the die's words, or follows the roller's colon, and keeps its
  // capital there; after other words it is in lower case.
  const other = new Set(["s-1"]);
  const venom = sent(dieParts(dieSaid("plain", { from: gearUsed("Bandit Venom") }), ARIA_STRUCK), ["Bandit"], other);
  assert.equal(clean(venom).detail, "Aria: Someone unseen Venom");
  const hours = sent(dieParts(dieSaid("hours_of", { from: gearUsed("Bandit Venom") }), ARIA_STRUCK), ["Bandit"], other);
  assert.equal(clean(hours).detail, "Aria: hours of someone unseen Venom");
  // Inside a name it is the English words in every language, as it is in a
  // spell's or an item's name of the earlier families.
  assert.equal(rollWords(fr, hours.parts), "Aria : heures de someone unseen Venom");
  // An item named for a hidden creature loses the key made from its name,
  // which would hand a seat the name its words no longer say.
  const draught = sent(dieParts(dieSaid("hours_lasts", { from: itemUsed({ name: "Bandit's Draught" }) })), ["Bandit"], other);
  assert.deepEqual(clean(draught).parts.die.from, { kind: "item", name: "Someone unseen's Draught" });
  assert.equal(draught.detail, "Someone unseen's Draught: hours it lasts");
  const wand = sent(dieParts(dieSaid("regains_dawn", { from: itemUsed({ name: "Bandit's Wand" }) })), ["Bandit"], other);
  assert.equal(clean(wand).detail, "Someone unseen's Wand regains charges at dawn");
  assert.equal(wand.parts.die.from.key, undefined);
  // The engine's own words stay whatever a creature is called: how the die
  // is said, the id of the engine's name, one of the thirteen kinds of harm,
  // and its dice.
  const acid = sent(dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type: ACID }), ARIA_STRUCK), ["Acid", "Inside"], other);
  assert.equal(acid.detail, "Aria: acid inside Goblin");
  assert.equal(acid.parts.die.type, "acid");
  const fire = sent(dieParts(dieSaid("plain", { from: effectUsed("alchemists_fire") }), ARIA_STRUCK), ["Alchemist's Fire", "Fire", "Plain"], other);
  assert.equal(fire.detail, "Aria: alchemist's fire");
  assert.equal(fire.parts.die.from.key, "alchemists_fire");
  assert.equal(fire.parts.die.say, "plain");
  assert.equal(rollWords(fr, fire.parts), "Aria : le feu grégeois");
  const hoard = sent(dieParts(dieSaid("treasure_times", { dice: "4d6", at: 10 })), ["4d6", "Treasure", "Gold"], other);
  assert.equal(hoard.parts.die.dice, "4d6");
  assert.equal(hoard.detail, "Treasure: gold (4d6 × 10)");
  const madness = sent(dieParts(dieSaid("madness_short"), ARIA_STRUCK), ["Madness", "Short-Term Madness"], other);
  assert.equal(madness.detail, "Aria: short-term madness");
  // The list of them is the engine's thirteen, each left as it is.
  assert.deepEqual([...DAMAGE_TYPE_IDS].sort(), [...DAMAGE_TYPES].sort());
  for (const type of DAMAGE_TYPES) {
    assert.equal(sent(dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type }), ARIA_STRUCK), [type], other).parts.die.type, type, type);
  }
  // Dice written as dice stay; anything else in that field is text, and is
  // read. No site writes any, and a row from elsewhere gives nothing away.
  for (const dice of ["4d6", "2d10+3", "3d6 - 1"]) {
    assert.equal(sent(dieParts(dieSaid("treasure", { dice })), ["4d6", "2d10", "3d6"], other).parts.die.dice, dice, dice);
  }
  const forged = sent(dieParts(dieSaid("treasure", { dice: "Bandit's 4d6" })), ["Bandit"], other);
  assert.equal(clean(forged).detail, "Treasure: gold (Someone unseen's 4d6)");
  // A die that names whose a thing is says the thing after the owner, in
  // lower case where a name was replaced at its start.
  const owned = sent(dieParts(dieSaid("hours_lasts", { from: gearUsed("Bandit Brew"), of: GOBLIN_SAVES })), ["Bandit"], other);
  assert.equal(clean(owned).detail, "Goblin's someone unseen Brew: hours it lasts");
  // A kind of harm a stat block wrote in other words is text, and is read:
  // it stands right after the roller's colon, where the replacement of a
  // name in the stored sentence gave it a capital.
  const bile = sent(dieParts(dieSaid("inside", { of: GOBLIN_SAVES, type: "Bandit bile" }), ARIA_STRUCK), ["Bandit"], other);
  assert.equal(clean(bile).detail, "Aria: Someone unseen bile inside Goblin");
});

test("a die's waiting card would be sent the fields that make its words, with the creatures it names by name only", () => {
  const inside = diceSite("swallow.ts, a character inside a creature")[2];
  assert.deepEqual(wordParts(inside), { die: { say: "inside", of: { kind: "enemy", name: "Goblin" }, type: "acid", who: { kind: "sheet", name: "Aria" } }, worded: DICE_WORDS_VERSION });
  const ring = diceSite("regeneration-ring.ts, the ring's minutes")[2];
  assert.deepEqual(wordParts(ring), { die: { say: "for_minutes", from: { kind: "item", key: "ring of regeneration", name: "Ring of Regeneration" }, at: 30 }, worded: DICE_WORDS_VERSION });
  const pending = { kind: "custom", detail: rollSentence({ parts: inside }), reason: rollSentence({ parts: inside }), parts: wordParts(inside) };
  assert.equal(pendingWords(fr, pending), "Aria : acide à l’intérieur de Goblin");
  assert.equal(pendingReason(fr, pending, true), "");
  assert.equal(cardReason({ kind: "custom", parts: inside }), "Aria: acid inside Goblin");
});

test("the dice's sentences differ from the old ones in one way: a sentence made from parts is whole, where a door kept 200 or 120 characters of the old one", () => {
  const long = `${"A Potion of ".repeat(11)}Growth`;
  assert.ok(`${long}: hours it lasts`.length > 120);
  assert.equal(rollSentence({ parts: dieParts(dieSaid("hours_lasts", { from: itemUsed({ name: long }) })) }), `${long}: hours it lasts`);
  const poison = "Venom ".repeat(40).trim();
  assert.ok(`Aria: hours of ${poison}`.length > 200);
  assert.equal(rollSentence({ parts: dieParts(dieSaid("hours_of", { from: gearUsed(poison) }), ARIA_STRUCK) }), `Aria: hours of ${poison}`);
  // No row above is that long, so each reads as its table read it.
  for (const [site, , parts] of DICE_SITES) {
    assert.ok(rollSentence({ parts }).length <= 120, site);
  }
});

// ---- the fifth family, fourth part: the rolls nobody made ----
//
// A roll no creature and no character made: a trap's attack and its damage,
// a fall's, a poisoned draught's turn by turn, the damage of a spell with no
// caster at the table, the GM's own dice for harm. Its source is its roller
// and goes in front of the card (src/lib/roll-sources.ts), so its words are
// what it threw and on whom. Each says them in fields (`thrown`,
// roll-words.ts THROWN_WORDS, with the roll's targets), and this holds what
// the parts above hold of a die: the English word for word, a French and a
// Spanish table's reading, the version, and a hidden creature.

const { castSource, effectSource, fallSource, harmSource, itemSource, namedSource, trapSource, UNNAMED_HARM } = await import("../src/lib/roll-sources.ts");
const { SAMPLE_TRAPS } = await import("../src/lib/srd/trap-specs.ts");
const { fallingDamageDice } = await import("../src/lib/srd/hazards.ts");

// The two builders these rolls' words came from before they moved, as
// src/lib/roll-labels.ts had them (thrownOn, attackOn, over rollOn), copied
// here whole: each row below builds its old sentence through them, as its
// site did.
const NOTE_KEPT = 60;
const rollOnBefore = (what, targets) => (targets.length ? `${what} on ${targets.join(", ")}` : what);
function thrownOnBefore(thrown, targets) {
  const dice = [thrown.dice, thrown.type].filter(Boolean).join(" ");
  return rollOnBefore([thrown.note?.slice(0, NOTE_KEPT), dice].filter(Boolean).join(", ") || "damage", targets);
}
const attackOnBefore = (target, ac) => `${rollAgainst("Attack", target)}, AC ${ac}`;

// A trap of the bundled list whose victim falls, a bundled trap that
// attacks, a trap of a table's own whose jaws bite for dice (the bundled
// Hunting Trap's bite is a number, and stores no roll), and a hazard in a
// GM's own words.
const PIT = SAMPLE_TRAPS.find((trap) => trap.fallFeet && trap.hit);
const DARTS = "Poison Darts";
const SNARE = "Bear Jaws";
const GLYPH = "a glyph on the door";
const DRAUGHT = "Potion of Poison";
const GOBLIN_NAMED = nameTarget("enemy", "Goblin");

// Each call line that moved, and each arm of one, with the sentence it
// stored before, built here as the site built it, the parts its door makes
// now, its source, the kind of roll, and the sheet it is filed under where
// it lands on a character. A card's door kept 120 characters of the old
// sentence (roll-card.ts rollCard, since removed); a site that threw its own dice stored it
// whole (sourceDamageThrown).
const SOURCED_SITES = [
  ["ai-gate.ts, the GM's dice for harm on a character", kept120(thrownOnBefore({ dice: "2d6+3", type: "fire" || undefined }, ["Aria"])), thrownParts(thrownSaid("plain", "2d6+3", { type: "fire" }), [ARIA_STRUCK]), harmSource("", "a gout of flame", UNNAMED_HARM), "damage", "Aria"],
  ["ai-gate.ts, with no kind of harm, on a character's pet", kept120(thrownOnBefore({ dice: "2d6", type: "" || undefined }, ["Rex"])), thrownParts(thrownSaid("plain", "2d6", { type: "" }), [REX]), harmSource("", "", UNNAMED_HARM), "damage", "Aria"],
  ["ai-gate.ts, on a creature, as the spell it is", kept120(thrownOnBefore({ dice: "8d6", type: "fire" || undefined }, ["Goblin"])), thrownParts(thrownSaid("plain", "8d6", { type: "fire" }), [GOBLIN_SAVES]), harmSource("Fireball", "", UNNAMED_HARM), "damage", undefined],
  ["ai-gate.ts, on nobody its call names", kept120(thrownOnBefore({ dice: "1d6", type: "cold" || undefined }, ["the target"])), thrownParts(thrownSaid("plain", "1d6", { type: "cold" }), [unnamedTarget()]), harmSource("", "", UNNAMED_HARM), "damage", undefined],
  ["ai-gate.ts, a kind of harm in the model's own words", kept120(thrownOnBefore({ dice: "3d8", type: "eldritch" || undefined }, ["Aria"])), thrownParts(thrownSaid("plain", "3d8", { type: "eldritch" }), [ARIA_STRUCK]), harmSource("", "the rift", UNNAMED_HARM), "damage", "Aria"],
  ["aoe-damage.ts, an area no creature made", thrownOnBefore({ dice: "8d6", type: "fire" }, ["Goblin", "Aria"]), thrownParts(thrownSaid("plain", "8d6", { type: "fire" }), [GOBLIN_SAVES, ARIA_STRUCK]), harmSource("Fireball", undefined), "damage", undefined],
  ["aoe-damage.ts, an area that caught nobody the table sees", thrownOnBefore({ dice: "8d6", type: "fire" }, []), thrownParts(thrownSaid("plain", "8d6", { type: "fire" }), []), harmSource(undefined, "a collapsing roof"), "damage", undefined],
  ["consumables.ts, a Potion of Poison's first damage", kept120(thrownOnBefore({ dice: "3d6", type: "poison" }, ["Aria"])), thrownParts(thrownSaid("plain", "3d6", { type: "poison" }), [ARIA_STRUCK]), itemSource(DRAUGHT), "damage", "Aria"],
  ...[[1, 3], [2, 3], [3, 2], [4, 1]].map(([turn, dice]) => [`consumables.ts, the poison on turn ${turn}`, kept120(thrownOnBefore({ note: `turn ${turn}`, dice: `${dice}d6`, type: "poison" }, ["Aria"])), thrownParts(thrownSaid("at_turn", `${dice}d6`, { type: "poison", at: turn }), [ARIA_STRUCK]), itemSource(DRAUGHT), "damage", "Aria"]),
  ["enemy-fall.ts, a creature's fall", thrownOnBefore({ note: `${30} ft`, dice: fallingDamageDice(30), type: "bludgeoning" }, ["Goblin"]), thrownParts(thrownSaid("fall", fallingDamageDice(30), { type: "bludgeoning", at: 30 }), [GOBLIN_SAVES]), fallSource(), "damage", undefined],
  ["enemy-trap.ts, a trap's attack on a creature", kept120(attackOnBefore("Goblin", 12)), sourceAttackParts(GOBLIN_SAVES, 12), trapSource(DARTS), "attack", undefined],
  ["enemy-trap.ts, what its hit deals a creature", kept120(thrownOnBefore({ dice: "1d10", type: "piercing" }, ["Goblin"])), thrownParts(thrownSaid("plain", "1d10", { type: "piercing" }), [GOBLIN_SAVES]), trapSource(DARTS), "damage", undefined],
  ["enemy-trap.ts, what a failed save deals a creature", kept120(thrownOnBefore({ dice: "4d10", type: "fire" }, ["Goblin"])), thrownParts(thrownSaid("plain", "4d10", { type: "fire" }), [GOBLIN_SAVES]), trapSource("Fire-Breathing Statue"), "damage", undefined],
  ["enemy-trap.ts, the jaws that bite a creature held", kept120(thrownOnBefore({ dice: "1d4", type: "piercing" }, ["Goblin"])), thrownParts(thrownSaid("plain", "1d4", { type: "piercing" }), [GOBLIN_SAVES]), trapSource(SNARE), "damage", undefined],
  ["hazard-tools.ts, a character's fall", kept120(thrownOnBefore({ note: `${20} ft`, dice: fallingDamageDice(20), type: "bludgeoning" }, ["Aria"])), thrownParts(thrownSaid("fall", fallingDamageDice(20), { type: "bludgeoning", at: 20 }), [ARIA_STRUCK]), fallSource(), "damage", "Aria"],
  ["object-damage.ts, the GM's dice on a named object", thrownOnBefore({ dice: "3d6", type: "bludgeoning" || undefined }, ["the gate" ?? "an object"]), thrownParts(thrownSaid("plain", "3d6", { type: "bludgeoning" }), [objectTarget("the gate")]), harmSource(null, "a falling block"), "damage", undefined],
  ["object-damage.ts, on an object nobody named, with no kind of harm", thrownOnBefore({ dice: "2d6", type: "" || undefined }, [undefined ?? "an object"]), thrownParts(thrownSaid("plain", "2d6", { type: "" }), [objectTarget(undefined)]), harmSource(null, undefined), "damage", undefined],
  ["trap-escape.ts, the jaws that bite a character held", kept120(thrownOnBefore({ dice: "1d4", type: "piercing" }, ["Aria"])), thrownParts(thrownSaid("plain", "1d4", { type: "piercing" }), [ARIA_STRUCK]), trapSource(SNARE), "damage", "Aria"],
  ["trap-run.ts, a trap's attack on a character", kept120(attackOnBefore("Aria", 16)), sourceAttackParts(ARIA_STRUCK, 16), trapSource(DARTS), "attack", "Aria"],
  ["trap-run.ts, a fall into a pit trap", kept120(thrownOnBefore({ note: `${PIT.fallFeet} ft into ${PIT.name}`, dice: fallingDamageDice(PIT.fallFeet), type: "bludgeoning" }, ["Aria"])), thrownParts(thrownSaid("fall_into", fallingDamageDice(PIT.fallFeet), { type: "bludgeoning", at: PIT.fallFeet, from: trapUsed(PIT.name) }), [ARIA_STRUCK]), fallSource(), "damage", "Aria"],
  ["trap-run.ts, what its hit deals a character", kept120(thrownOnBefore({ dice: PIT.hit[0].dice, type: PIT.hit[0].type }, ["Aria"])), thrownParts(thrownSaid("plain", PIT.hit[0].dice, { type: PIT.hit[0].type }), [ARIA_STRUCK]), trapSource(PIT.name), "damage", "Aria"],
  ["zone-quake.ts, a creature falling into a fissure", kept120(thrownOnBefore({ note: `${50} ft into a fissure`, dice: "5d6", type: "bludgeoning" }, ["Goblin"])), thrownParts(thrownSaid("fall_fissure", "5d6", { type: "bludgeoning", at: 50 }), [GOBLIN_SAVES]), fallSource(), "damage", undefined],
  ["zone-quake.ts, a character falling into one", kept120(thrownOnBefore({ note: `${50} ft into a fissure`, dice: "5d6", type: "bludgeoning" }, ["Aria"])), thrownParts(thrownSaid("fall_fissure", "5d6", { type: "bludgeoning", at: 50 }), [ARIA_STRUCK]), fallSource(), "damage", "Aria"],
  ["roll-card.ts castDamage, a spell a trap throws at a character", kept120(thrownOnBefore({ dice: "3d6", type: "fire", note: "Burning Hands" }, ["Aria"])), thrownParts(thrownSaid("cast", "3d6", { type: "fire", from: spellUsed("Burning Hands") }), [ARIA_STRUCK]), castSource(GLYPH, "Burning Hands", true), "damage", "Aria"],
  ["roll-card.ts castDamage, a spell that is the source itself", kept120(thrownOnBefore({ dice: "3d6", type: "fire", note: undefined }, ["Aria"])), thrownParts(thrownSaid("plain", "3d6", { type: "fire" }), [ARIA_STRUCK]), effectSource("Burning Hands"), "damage", "Aria"],
  ["roll-card.ts castDamage, a hazard that names no spell, at a pet", kept120(thrownOnBefore({ dice: "2d6", type: undefined, note: undefined }, ["Rex"])), thrownParts(thrownSaid("plain", "2d6", { type: undefined }), [REX]), namedSource("a gout of flame"), "damage", undefined],
  ["roll-card.ts castersWordedDamage, a feature's damage once its caster has left", kept120(thrownOnBefore({ dice: "10d10", type: "psychic" }, ["Goblin"])), thrownParts(thrownSaid("plain", "10d10", { type: "psychic" }), [GOBLIN_NAMED]), effectSource("Hurl Through Hell"), "damage", undefined],
  ["roll-card.ts castersWordedDamage, a spell's later damage with no caster", kept120(thrownOnBefore({ dice: "1d8", type: "necrotic" }, ["Goblin"])), thrownParts(thrownSaid("plain", "1d8", { type: "necrotic" }), [GOBLIN_SAVES]), effectSource("Bestow Curse"), "damage", undefined],
  ["roll-card.ts castersWordedDamage, Acid Arrow's second burn with no caster", kept120(thrownOnBefore({ note: "second burn", dice: "2d4", type: "acid" }, ["Goblin"])), thrownParts(thrownSaid("second_burn", "2d4", { type: "acid" }), [GOBLIN_SAVES]), effectSource("Acid Arrow"), "damage", undefined],
];
const sourcedSite = (site) => SOURCED_SITES.find(([name]) => name === site);
// A roll's kind as a card says it, and its source as it stands in front: the
// two the server names itself are the dictionaries' words.
const KIND_SAID = { attack: "Attack roll", damage: "Damage" };
const inFront = (locale, by) => (by.hazard === "fall" ? translate(locale, "The fall") : by.hazard === "gm" ? translate(locale, "The GM") : by.name);
const sourcedRoll = ([, , parts, by, kind]) => ({ kind, detail: rollSentence({ parts }), attacker: by, parts });

test("each roll nobody made stores the sentence its site wrote by hand before, word for word", () => {
  // A row for each call line that moved, and one more for each arm of one:
  // the GM's dice by whom they land on and with or without a kind of harm,
  // an area that caught somebody or nobody, the poison turn by turn as its
  // dice fall, a cast by what its source is, and the spell with no caster by
  // what its site says of it.
  assert.equal(SOURCED_SITES.length, 32);
  assert.equal(new Set(SOURCED_SITES.map(([site]) => site)).size, 32);
  assert.ok(PIT.fallFeet > 0 && PIT.hit.length > 0, "the bundled list has a pit that also hits");
  for (const row of SOURCED_SITES) {
    const [site, before, parts, by, kind, sheet] = row;
    assert.equal(rollSentence({ parts }), before, site);
    const roll = sourcedRoll(row);
    // The source goes in front of the card, as before, and is not said again.
    assert.equal(rollCardLabel(en, roll, sheet), `${inFront("en", by)} · ${KIND_SAID[kind]} (${before})`, site);
    assert.equal(rollToastLead(en, { ...roll, requestedBy: "dm" }, sheet), `${inFront("en", by)} · ${before}`, site);
    assert.equal(rollChronicleLead(en, roll, sheet), `${inFront("en", by)} · ${before}`, site);
  }
  // Every kind of harm, with and without one, on one target, several and
  // none, over dice of every shape a site writes.
  const DICE = ["1d4", "3d6", "2d10+3", "4d6-1", "12d6", "1d8+1d6", "20d6"];
  const LANDS = [[], ["Aria"], ["Goblin", "Aria"], ["Goblin 1", "Goblin 2", "Aria"]];
  const asTargets = (names) => names.map((name) => nameTarget("enemy", name));
  for (const dice of DICE) {
    for (const type of [undefined, "", ...DAMAGE_TYPES, "eldritch", "digestive juices"]) {
      for (const names of LANDS) {
        assert.equal(rollSentence({ parts: thrownParts(thrownSaid("plain", dice, { type }), asTargets(names)) }), thrownOnBefore({ dice, type: type || undefined }, names), `${dice} ${type}`);
        assert.equal(rollSentence({ parts: thrownParts(thrownSaid("cast", dice, { type, from: spellUsed("Burning Hands") }), asTargets(names)) }), thrownOnBefore({ dice, type: type || undefined, note: "Burning Hands" }, names), `${dice} ${type}`);
        assert.equal(rollSentence({ parts: thrownParts(thrownSaid("second_burn", dice, { type }), asTargets(names)) }), thrownOnBefore({ dice, type: type || undefined, note: "second burn" }, names), `${dice} ${type}`);
      }
    }
  }
  // Every height a fall is rolled for, on a character and into a fissure,
  // and into every bundled trap whose victim falls.
  for (let feet = 10; feet <= 300; feet += 5) {
    const dice = fallingDamageDice(feet);
    assert.equal(rollSentence({ parts: thrownParts(thrownSaid("fall", dice, { type: "bludgeoning", at: feet }), [ARIA_STRUCK]) }), thrownOnBefore({ note: `${feet} ft`, dice, type: "bludgeoning" }, ["Aria"]), `${feet} ft`);
    assert.equal(rollSentence({ parts: thrownParts(thrownSaid("fall_fissure", dice, { type: "bludgeoning", at: feet }), [GOBLIN_SAVES]) }), thrownOnBefore({ note: `${feet} ft into a fissure`, dice, type: "bludgeoning" }, ["Goblin"]), `${feet} ft`);
  }
  const pits = SAMPLE_TRAPS.filter((trap) => trap.fallFeet);
  assert.ok(pits.length >= 3);
  for (const trap of pits) {
    const dice = fallingDamageDice(trap.fallFeet);
    assert.equal(rollSentence({ parts: thrownParts(thrownSaid("fall_into", dice, { type: "bludgeoning", at: trap.fallFeet, from: trapUsed(trap.name) }), [ARIA_STRUCK]) }), thrownOnBefore({ note: `${trap.fallFeet} ft into ${trap.name}`, dice, type: "bludgeoning" }, ["Aria"]), trap.name);
  }
  // Every turn the poison can run to, at each number of dice it falls to.
  for (let turn = 1; turn <= 30; turn += 1) {
    for (const dice of [3, 2, 1]) {
      assert.equal(rollSentence({ parts: thrownParts(thrownSaid("at_turn", `${dice}d6`, { type: "poison", at: turn }), [ARIA_STRUCK]) }), thrownOnBefore({ note: `turn ${turn}`, dice: `${dice}d6`, type: "poison" }, ["Aria"]), `turn ${turn}`);
    }
  }
  // Every Armor Class an attack can be against.
  for (let ac = 0; ac <= 40; ac += 1) {
    assert.equal(rollSentence({ parts: sourceAttackParts(GOBLIN_SAVES, ac) }), attackOnBefore("Goblin", ac), `AC ${ac}`);
  }
});

test("every sentence of a roll nobody made is held by a site, and a site says one by what its source threw and on whom", () => {
  assert.deepEqual(Object.keys(THROWN_WORDS), ["plain", "fall", "fall_into", "fall_fissure", "at_turn", "cast", "second_burn", "attack"]);
  const said = new Set(SOURCED_SITES.map(([, , parts]) => parts.thrown.say));
  // No sentence is left that no site says.
  assert.deepEqual(Object.keys(THROWN_WORDS).filter((id) => !said.has(id)), []);
  // Each row says what was thrown, whom it lands on and how the two are
  // joined, and nothing else: no rule reads anything back of it.
  for (const [site, , parts, , kind] of SOURCED_SITES) {
    assert.deepEqual(Object.keys(parts).sort(), ["aim", "targets", "thrown", "worded"], site);
    assert.equal(parts.aim, kind === "attack" ? "vs" : "on", site);
    assert.equal(parts.thrown.say === "attack", kind === "attack", site);
  }
  // What a sentence names: the trap a fall ends in, with no key, and the
  // spell a source throws, by the name it was cast under.
  const named = SOURCED_SITES.map(([, , parts]) => parts.thrown.from).filter(Boolean);
  assert.deepEqual(named, [{ kind: "trap", name: PIT.name }, { kind: "spell", key: "burning hands", name: "Burning Hands" }]);
  // A site says what was thrown by its sentence's id and its dice; a kind of
  // harm is trimmed, and none is left out.
  assert.deepEqual(thrownSaid("plain", "3d6"), { say: "plain", dice: "3d6" });
  assert.deepEqual(thrownSaid("plain", "3d6", { type: " fire " }), { say: "plain", dice: "3d6", type: "fire" });
  assert.deepEqual(thrownSaid("plain", "3d6", { type: "", from: null }), { say: "plain", dice: "3d6" });
  assert.deepEqual(thrownSaid("plain", "3d6", { type: null }), { say: "plain", dice: "3d6" });
  assert.deepEqual(thrownSaid("fall_into", "1d6", { type: "bludgeoning", at: 10, from: trapUsed("Pit") }), { say: "fall_into", from: { kind: "trap", name: "Pit" }, at: 10, dice: "1d6", type: "bludgeoning" });
  // The door adds whom it lands on, each a target as an area's are.
  assert.deepEqual(thrownParts(thrownSaid("plain", "3d6", { type: "fire" }), [ARIA_STRUCK, GOBLIN_SAVES]), { thrown: { say: "plain", dice: "3d6", type: "fire" }, targets: [ARIA_STRUCK, GOBLIN_SAVES], aim: "on", worded: THROWN_WORDS_VERSION });
  assert.deepEqual(sourceAttackParts(ARIA_STRUCK, 16), { thrown: { say: "attack", at: 16 }, targets: [ARIA_STRUCK], aim: "vs", worded: THROWN_WORDS_VERSION });
  // The engine's own words for a target: an object nobody named, whoever a
  // call names nobody for, and a creature the GM keeps off the board.
  assert.deepEqual(objectTarget("the gate"), { kind: "object", name: "the gate" });
  assert.deepEqual([objectTarget(), objectTarget(null), objectTarget("")], [{ kind: "object" }, { kind: "object" }, { kind: "object" }]);
  assert.deepEqual(unnamedTarget(), { kind: "unnamed" });
  assert.deepEqual(unseenTarget(), { kind: "unseen" });
});

test("a roll nobody made is the tenth version of the words, which no earlier reader has, and no rule reads anything back of it", () => {
  assert.deepEqual([WORDS_VERSION, ACTION_WORDS_VERSION, CAST_WORDS_VERSION, SAVE_WORDS_VERSION, CHECK_WORDS_VERSION, ASKED_WORDS_VERSION, FEATURE_WORDS_VERSION, WORLD_WORDS_VERSION, DICE_WORDS_VERSION, THROWN_WORDS_VERSION], [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  for (const [site, before, parts] of SOURCED_SITES) {
    assert.equal(parts.worded, THROWN_WORDS_VERSION, site);
    assert.equal(makesWords(parts), true, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollAbility(stored), null, site);
    assert.equal(rollResists(stored), undefined, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
  }
  // A build that does not know the version shows the roll by its stored
  // sentence, as a French table read it before these moved: in English, but
  // for the one word the stored sentences' reader puts into the reader's language
  // (roll-labels.ts localizeDetail), with its source in front in the
  // reader's language.
  const fall = sourcedSite("hazard-tools.ts, a character's fall");
  assert.equal(makesWords({ ...fall[2], worded: GM_DICE_VERSION + 1 }), false);
  assert.equal(fall[1], "20 ft, 2d6 bludgeoning on Aria");
  assert.equal(rollCardLabel(fr, { kind: "damage", detail: fall[1], attacker: fall[3], parts: { ...fall[2], worded: GM_DICE_VERSION + 1 } }, "Aria"), `${translate("fr", "The fall")} · ${translate("fr", "Damage")} (20 ft, 2d6 bludgeoning sur Aria)`);
  assert.equal(rollCardLabel(es, { kind: "damage", detail: fall[1], attacker: fall[3], parts: { ...fall[2], worded: GM_DICE_VERSION + 1 } }, "Aria"), `${translate("es", "The fall")} · ${translate("es", "Damage")} (20 ft, 2d6 bludgeoning sobre Aria)`);
  // A sentence's id this build does not know (a row a newer server stored)
  // is said as what was thrown and on whom.
  assert.equal(rollWords(en, { thrown: { say: "a_later_one", dice: "3d6", type: "fire", at: 4 }, targets: [ARIA_STRUCK], aim: "on", worded: THROWN_WORDS_VERSION }), "3d6 fire on Aria");
  assert.equal(rollWords(fr, { thrown: { say: "toString", dice: "3d6" }, targets: [], aim: "on", worded: THROWN_WORDS_VERSION }), "3d6");
  // The rolls of the families before are still the versions they were: a
  // cast's damage with its caster at the table, an area a creature made, a
  // die the world rolls.
  assert.equal(castParts("Bestow Curse", GOBLIN_SAVES).worded, WORDS_VERSION);
  assert.equal(castParts("Acid Arrow", GOBLIN_SAVES, "second_burn").worded, CAST_WORDS_VERSION);
  assert.equal(areaParts("Fireball", [GOBLIN_SAVES, ARIA_STRUCK]).worded, WORDS_VERSION);
  assert.equal(dieParts(dieSaid("come_to"), GOBLIN_SAVES).worded, DICE_WORDS_VERSION);
});

// What a French and a Spanish table read of each row.
const SOURCED_READ = {
  "ai-gate.ts, the GM's dice for harm on a character": ["2d6+3 feu sur Aria", "2d6+3 fuego sobre Aria"],
  "ai-gate.ts, with no kind of harm, on a character's pet": ["2d6 sur Rex", "2d6 sobre Rex"],
  "ai-gate.ts, on a creature, as the spell it is": ["8d6 feu sur Goblin", "8d6 fuego sobre Goblin"],
  "ai-gate.ts, on nobody its call names": ["1d6 froid sur la cible", "1d6 frío sobre el objetivo"],
  "ai-gate.ts, a kind of harm in the model's own words": ["3d8 eldritch sur Aria", "3d8 eldritch sobre Aria"],
  "aoe-damage.ts, an area no creature made": ["8d6 feu sur Goblin, Aria", "8d6 fuego sobre Goblin, Aria"],
  "aoe-damage.ts, an area that caught nobody the table sees": ["8d6 feu", "8d6 fuego"],
  "consumables.ts, a Potion of Poison's first damage": ["3d6 poison sur Aria", "3d6 veneno sobre Aria"],
  "consumables.ts, the poison on turn 1": ["tour 1, 3d6 poison sur Aria", "turno 1, 3d6 veneno sobre Aria"],
  "consumables.ts, the poison on turn 2": ["tour 2, 3d6 poison sur Aria", "turno 2, 3d6 veneno sobre Aria"],
  "consumables.ts, the poison on turn 3": ["tour 3, 2d6 poison sur Aria", "turno 3, 2d6 veneno sobre Aria"],
  "consumables.ts, the poison on turn 4": ["tour 4, 1d6 poison sur Aria", "turno 4, 1d6 veneno sobre Aria"],
  "enemy-fall.ts, a creature's fall": ["9 m, 3d6 contondant sur Goblin", "9 m, 3d6 contundente sobre Goblin"],
  "enemy-trap.ts, a trap's attack on a creature": ["Attaque c/ Goblin, CA 12", "Ataque contra Goblin, CA 12"],
  "enemy-trap.ts, what its hit deals a creature": ["1d10 perforant sur Goblin", "1d10 perforante sobre Goblin"],
  "enemy-trap.ts, what a failed save deals a creature": ["4d10 feu sur Goblin", "4d10 fuego sobre Goblin"],
  "enemy-trap.ts, the jaws that bite a creature held": ["1d4 perforant sur Goblin", "1d4 perforante sobre Goblin"],
  "hazard-tools.ts, a character's fall": ["6 m, 2d6 contondant sur Aria", "6 m, 2d6 contundente sobre Aria"],
  "object-damage.ts, the GM's dice on a named object": ["3d6 contondant sur the gate", "3d6 contundente sobre the gate"],
  "object-damage.ts, on an object nobody named, with no kind of harm": ["2d6 sur un objet", "2d6 sobre un objeto"],
  "trap-escape.ts, the jaws that bite a character held": ["1d4 perforant sur Aria", "1d4 perforante sobre Aria"],
  "trap-run.ts, a trap's attack on a character": ["Attaque c/ Aria, CA 16", "Ataque contra Aria, CA 16"],
  "trap-run.ts, a fall into a pit trap": ["3 m dans Spiked Pit, 1d6 contondant sur Aria", "3 m en Spiked Pit, 1d6 contundente sobre Aria"],
  "trap-run.ts, what its hit deals a character": ["2d10 perforant sur Aria", "2d10 perforante sobre Aria"],
  "zone-quake.ts, a creature falling into a fissure": ["15 m dans une fissure, 5d6 contondant sur Goblin", "15 m en una fisura, 5d6 contundente sobre Goblin"],
  "zone-quake.ts, a character falling into one": ["15 m dans une fissure, 5d6 contondant sur Aria", "15 m en una fisura, 5d6 contundente sobre Aria"],
  "roll-card.ts castDamage, a spell a trap throws at a character": ["Mains brûlantes, 3d6 feu sur Aria", "Burning Hands, 3d6 fuego sobre Aria"],
  "roll-card.ts castDamage, a spell that is the source itself": ["3d6 feu sur Aria", "3d6 fuego sobre Aria"],
  "roll-card.ts castDamage, a hazard that names no spell, at a pet": ["2d6 sur Rex", "2d6 sobre Rex"],
  "roll-card.ts castersWordedDamage, a feature's damage once its caster has left": ["10d10 psychique sur Goblin", "10d10 psíquico sobre Goblin"],
  "roll-card.ts castersWordedDamage, a spell's later damage with no caster": ["1d8 nécrotique sur Goblin", "1d8 necrótico sobre Goblin"],
  "roll-card.ts castersWordedDamage, Acid Arrow's second burn with no caster": ["seconde brûlure, 2d4 acide sur Goblin", "segunda quemadura, 2d4 ácido sobre Goblin"],
};

test("a French and a Spanish table read the rolls nobody made in their language, each row of them, with the source in front as it was named and a kind of harm of the engine's by its word", () => {
  assert.deepEqual(Object.keys(SOURCED_READ).sort(), SOURCED_SITES.map(([site]) => site).sort());
  for (const row of SOURCED_SITES) {
    const [site, , parts, by, kind, sheet] = row;
    const [french, spanish] = SOURCED_READ[site];
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    const roll = sourcedRoll(row);
    assert.equal(rollCardLabel(fr, roll, sheet), `${inFront("fr", by)} · ${translate("fr", KIND_SAID[kind])} (${french})`, site);
    assert.equal(rollCardLabel(es, roll, sheet), `${inFront("es", by)} · ${translate("es", KIND_SAID[kind])} (${spanish})`, site);
  }
  // The two sources the server names itself read in the reader's language.
  assert.equal(inFront("fr", fallSource()), "La chute");
  assert.equal(inFront("es", fallSource()), "La caída");
  assert.equal(inFront("fr", harmSource("", "", UNNAMED_HARM)), "Le MJ");
  // Each of the thirteen kinds of harm is said in the reader's language, and
  // any other word as a stat block, a GM or the model wrote it.
  const HARM_READ = {
    acid: ["acide", "ácido"],
    bludgeoning: ["contondant", "contundente"],
    cold: ["froid", "frío"],
    fire: ["feu", "fuego"],
    force: ["force", "fuerza"],
    lightning: ["foudre", "relámpago"],
    necrotic: ["nécrotique", "necrótico"],
    piercing: ["perforant", "perforante"],
    poison: ["poison", "veneno"],
    psychic: ["psychique", "psíquico"],
    radiant: ["radiant", "radiante"],
    slashing: ["tranchant", "cortante"],
    thunder: ["tonnerre", "trueno"],
  };
  assert.deepEqual(Object.keys(HARM_READ).sort(), [...DAMAGE_TYPES].sort());
  for (const type of DAMAGE_TYPES) {
    const thrown = thrownParts(thrownSaid("plain", "3d6", { type }), [ARIA_STRUCK]);
    assert.equal(rollWords(fr, thrown), `3d6 ${HARM_READ[type][0]} sur Aria`, type);
    assert.equal(rollWords(es, thrown), `3d6 ${HARM_READ[type][1]} sobre Aria`, type);
  }
  const juices = thrownParts(thrownSaid("plain", "2d6", { type: "digestive juices" }), [ARIA_STRUCK]);
  assert.equal(rollWords(fr, juices), "2d6 digestive juices sur Aria");
  // A kind of harm written with a capital is no id of the engine's, and is
  // shown as written.
  assert.equal(rollWords(fr, thrownParts(thrownSaid("plain", "2d6", { type: "Fire" }), [ARIA_STRUCK])), "2d6 Fire sur Aria");
  // The spell a source throws reads by its row's name where the spells'
  // names have it, and as written where they do not; a trap is shown as it
  // was named, in every language.
  const cast = (spell) => thrownParts(thrownSaid("cast", "3d6", { type: "fire", from: spellUsed(spell) }), [ARIA_STRUCK]);
  assert.equal(rollWords(fr, cast("Burning Hands")), `${contentName("spells", "Burning Hands", "fr")}, 3d6 feu sur Aria`);
  assert.notEqual(contentName("spells", "Burning Hands", "fr"), "Burning Hands");
  assert.equal(rollWords(fr, cast("Ember Lash")), "Ember Lash, 3d6 feu sur Aria");
  assert.equal(rollWords(es, cast("Burning Hands")), "Burning Hands, 3d6 fuego sobre Aria");
  // Whom it lands on where the engine has its own words for them.
  const on = (target) => thrownParts(thrownSaid("plain", "2d6"), [target]);
  assert.deepEqual([rollWords(en, on(objectTarget())), rollWords(fr, on(objectTarget())), rollWords(es, on(objectTarget()))], ["2d6 on an object", "2d6 sur un objet", "2d6 sobre un objeto"]);
  assert.deepEqual([rollWords(en, on(unnamedTarget())), rollWords(fr, on(unnamedTarget())), rollWords(es, on(unnamedTarget()))], ["2d6 on the target", "2d6 sur la cible", "2d6 sobre el objetivo"]);
  assert.deepEqual([rollWords(en, on(unseenTarget())), rollWords(fr, on(unseenTarget())), rollWords(es, on(unseenTarget()))], ["2d6 on someone unseen", "2d6 sur quelqu’un hors de vue", "2d6 sobre alguien fuera de la vista"]);
  // An object a GM named is shown as written.
  assert.equal(rollWords(fr, on(objectTarget("the gate"))), "2d6 sur the gate");
});

test("every sentence of a roll nobody made, and the engine's word for whoever a call names nobody for, has its line in French and in Spanish", () => {
  const catalogs = { fr: JSON.parse(readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8")).messages, es: JSON.parse(readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8")).messages };
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  // Two sentences are their fields in the order every language says them,
  // and need no line: what was thrown alone, and the spell in front of it.
  assert.equal(THROWN_WORDS.plain, "{thrown}");
  assert.equal(THROWN_WORDS.cast, "{source}, {thrown}");
  const words = [...Object.entries(THROWN_WORDS).filter(([id]) => id !== "plain" && id !== "cast").map(([, sentence]) => sentence), "the target"];
  assert.equal(new Set(words).size, 7);
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.notEqual(line, english, `${english}, in ${locale}`);
      // Each slot the English has is in the line, and no other.
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
  // The words that join these sentences to whom they land on, and the kinds
  // of harm, were the dictionaries' already.
  assert.equal(translate("fr", "on", { context: "roll.aim" }), "sur");
  assert.equal(translate("es", "on", { context: "roll.aim" }), "sobre");
});

test("a creature kept from the table that a roll nobody made lands on, or that its source or its words name, is \"someone unseen\" to a seat not owed it, and the engine's own words stay whatever a creature is called", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const captain = { id: "captain-1", displayName: "Bandit Captain" };
  const other = new Set(["s-1"]);
  const sent = (parts, by = fallSource(), names = ["Bandit"], ids = hidden, kind = "damage") => hideNames({ roll: { id: "r", kind, detail: rollSentence({ parts }), attacker: by, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit(?! Captain)/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // A hidden creature that falls, and a seen one whose name holds its name.
  const falls = (foe) => sent(thrownParts(thrownSaid("fall", "3d6", { type: "bludgeoning", at: 30 }), [foeTarget(foe)]));
  assert.deepEqual(clean(falls(bandit)).parts, { thrown: { say: "fall", at: 30, dice: "3d6", type: "bludgeoning" }, targets: [{ kind: "unseen" }], aim: "on", worded: THROWN_WORDS_VERSION });
  assert.equal(falls(bandit).detail, "30 ft, 3d6 bludgeoning on someone unseen");
  assert.equal(falls(captain).detail, "30 ft, 3d6 bludgeoning on Bandit Captain");
  assert.deepEqual(falls(captain).parts.targets, [foeTarget(captain)]);
  assert.equal(rollCardLabel(fr, falls(bandit), undefined), "La chute · Dégâts (9 m, 3d6 contondant sur quelqu’un hors de vue)");
  assert.equal(rollCardLabel(es, falls(bandit), undefined), "La caída · Daño (9 m, 3d6 contundente sobre alguien fuera de la vista)");
  // An area that caught it among others, and a trap's attack on it.
  const area = sent(thrownParts(thrownSaid("plain", "8d6", { type: "fire" }), [foeTarget(bandit), foeTarget(captain), ARIA_STRUCK]), effectSource("Fireball"));
  assert.equal(clean(area).detail, "8d6 fire on someone unseen, Bandit Captain, Aria");
  const dart = sent(sourceAttackParts(foeTarget(bandit), 12), trapSource(DARTS), ["Bandit"], hidden, "attack");
  assert.equal(clean(dart).detail, "Attack vs someone unseen, AC 12");
  assert.deepEqual(dart.parts, { thrown: { say: "attack", at: 12 }, targets: [{ kind: "unseen" }], aim: "vs", worded: THROWN_WORDS_VERSION });
  assert.equal(rollCardLabel(fr, dart, undefined), `${DARTS} · Jet d’attaque (Attaque c/ quelqu’un hors de vue, CA 12)`);
  // With no name to hide (it shares a seen creature's), its id still is.
  assert.equal(sent(thrownParts(thrownSaid("plain", "1d4", { type: "piercing" }), [foeTarget(bandit)]), trapSource(SNARE), []).detail, "1d4 piercing on someone unseen");
  // A creature named with no id (a feature's damage once its caster has
  // left, a character's pet) is hidden when its name is, whole, a hidden
  // creature's, and never for a word of it.
  const byName = (name) => sent(thrownParts(thrownSaid("plain", "10d10", { type: "psychic" }), [nameTarget("enemy", name)]), effectSource("Hurl Through Hell"), ["Bandit"], other);
  assert.equal(clean(byName("Bandit")).detail, "10d10 psychic on someone unseen");
  assert.equal(byName("Bandit Captain").detail, "10d10 psychic on Bandit Captain");
  assert.equal(clean(sent(thrownParts(thrownSaid("plain", "2d6"), [keptTarget("pet", { name: "Bandit" })]), namedSource("a gout of flame"), ["Bandit"], other)).detail, "2d6 on someone unseen");
  // That is the rule of every family's targets, and a difference from the
  // sentence these rolls stored before, which was read as text: a pet or a
  // creature the table sees, named in words that hold the hidden one's name,
  // keeps the name the table already reads on its sheet or its token, where
  // the sentence read "someone unseen's wolf" and "someone unseen Captain".
  assert.equal(sent(thrownParts(thrownSaid("plain", "2d6"), [keptTarget("pet", { name: "Bandit's wolf" })]), namedSource("a gout of flame"), ["Bandit"], other).detail, "2d6 on Bandit's wolf");
  assert.equal(hideNames({ detail: "2d6 on Bandit's wolf" }, ["Bandit"], { ids: other }).detail, "2d6 on someone unseen's wolf");
  assert.equal(hideNames({ detail: "30 ft, 3d6 bludgeoning on Bandit Captain" }, ["Bandit"], { ids: other }).detail, "30 ft, 3d6 bludgeoning on someone unseen Captain");
  // A creature the roll's own row calls "someone unseen" stays so.
  assert.deepEqual(sent(thrownParts(thrownSaid("plain", "2d6", { type: "fire" }), [unseenTarget()]), harmSource("", "", UNNAMED_HARM)).parts.targets, [{ kind: "unseen" }]);
  // The source, where a GM named it for a creature: its name in front of the
  // card is read as any text is, and what kind of source it is stays.
  const named = sent(thrownParts(thrownSaid("plain", "1d4", { type: "piercing" }), [ARIA_STRUCK]), namedSource("Bandit's poisoned dart"), ["Bandit"], other);
  assert.deepEqual(clean(named).attacker, { kind: "hazard", id: null, name: "Someone unseen's poisoned dart", hazard: "named" });
  assert.equal(rollCardLabel(en, named, "Aria"), "Someone unseen's poisoned dart · Damage (1d4 piercing on Aria)");
  const snare = sent(thrownParts(thrownSaid("plain", "1d4", { type: "piercing" }), [ARIA_STRUCK]), trapSource("the Bandit snare"), ["Bandit"], other);
  assert.deepEqual(clean(snare).attacker, { kind: "hazard", id: null, name: "the someone unseen snare", hazard: "trap" });
  // What a sentence names is read for a hidden creature's name as any text
  // is. The trap a fall ends in stands after other words, in lower case; the
  // spell a source throws opens the words, and keeps its capital. A spell
  // named for a hidden creature loses the key made from its name.
  const pit = sent(thrownParts(thrownSaid("fall_into", "1d6", { type: "bludgeoning", at: 10, from: trapUsed("Bandit's Pit") }), [ARIA_STRUCK]), fallSource(), ["Bandit"], other);
  assert.equal(clean(pit).detail, "10 ft into someone unseen's Pit, 1d6 bludgeoning on Aria");
  assert.deepEqual(pit.parts.thrown.from, { kind: "trap", name: "someone unseen's Pit" });
  assert.equal(rollWords(fr, pit.parts), "3 m dans someone unseen's Pit, 1d6 contondant sur Aria");
  const curse = sent(thrownParts(thrownSaid("cast", "3d6", { type: "fire", from: spellUsed("Bandit's Curse") }), [ARIA_STRUCK]), castSource(GLYPH, "Bandit's Curse", true), ["Bandit"], other);
  assert.equal(clean(curse).detail, "Someone unseen's Curse, 3d6 fire on Aria");
  assert.deepEqual(curse.parts.thrown.from, { kind: "spell", name: "Someone unseen's Curse" });
  // A kind of harm in other words is text, and is read: it stands after the
  // dice, in lower case, as the stored sentence read with the name replaced.
  const bile = sent(thrownParts(thrownSaid("plain", "2d6", { type: "Bandit bile" }), [ARIA_STRUCK]), namedSource("a maw"), ["Bandit"], other);
  assert.equal(clean(bile).detail, "2d6 someone unseen bile on Aria");
  assert.equal(bile.parts.thrown.type, "someone unseen bile");
  // An object a GM named for a hidden creature is read as text too.
  const door = sent(thrownParts(thrownSaid("plain", "3d6"), [objectTarget("the Bandit's door")]), harmSource(null, "a falling block"), ["Bandit"], other);
  assert.equal(clean(door).detail, "3d6 on the someone unseen's door");
  // It never opens the words, so a name replaced at its start is in lower
  // case, as the stored sentence read with the name replaced.
  const chest = sent(thrownParts(thrownSaid("plain", "3d6", { type: "fire" }), [objectTarget("Bandit's chest")]), harmSource(null, ""), ["Bandit"], other);
  assert.equal(clean(chest).detail, "3d6 fire on someone unseen's chest");
  assert.deepEqual(chest.parts.targets, [{ kind: "object", name: "someone unseen's chest" }]);
  assert.equal(rollCardLabel(fr, chest, undefined), "Le MJ · Dégâts (3d6 feu sur someone unseen's chest)");
  assert.equal(clean(sent(thrownParts(thrownSaid("plain", "3d6"), [objectTarget("Bandit")]), harmSource(null, ""), ["Bandit"], other)).detail, "3d6 on someone unseen");
  // The same holds of an object a character strikes, of the families before.
  const struck = hideNames({ roll: { id: "r", kind: "attack", detail: "Longsword vs Bandit's chest", attacker: ARIA, parts: attackParts(longsword, { kind: "object", name: "Bandit's chest" }) } }, ["Bandit"], { ids: other, reword: seatSentences }).roll;
  assert.equal(struck.detail, "Longsword vs someone unseen's chest");
  // A source a GM named in words that hold an engine's word reads as any
  // text does: the name is replaced, and what kind of source it is stays.
  const statue = sent(thrownParts(thrownSaid("plain", "4d10", { type: "fire" }), [ARIA_STRUCK]), trapSource("Fire-Breathing Statue"), ["Fire"], other);
  assert.deepEqual(statue.attacker, { kind: "hazard", id: null, name: "Someone unseen-Breathing Statue", hazard: "trap" });
  assert.equal(statue.parts.thrown.type, "fire");
  assert.equal(statue.detail, "4d10 fire on Aria");
  // The engine's own words stay whatever a creature is called: how the roll
  // is said, its dice, one of the thirteen kinds of harm, what kind of thing
  // it names and lands on, what kind of roll it is and what its source is.
  const ENGINE_WORDS = ["Fall", "Trap", "Damage", "Attack", "Plain", "On", "Object", "Unnamed", "Unseen", "Hazard", "Spell", "Sheet", "Enemy", "Cast", "Fire", "Bludgeoning", "3d6", "Fissure", "Turn", "Named", "Item", "Effect", "GM"];
  const fallen = sent(thrownParts(thrownSaid("fall_into", "3d6", { type: "bludgeoning", at: 30, from: trapUsed(PIT.name) }), [ARIA_STRUCK, objectTarget(), unnamedTarget(), unseenTarget()]), fallSource(), ENGINE_WORDS, other);
  assert.equal(fallen.kind, "damage");
  assert.equal(fallen.attacker.kind, "hazard");
  assert.equal(fallen.attacker.hazard, "fall");
  assert.deepEqual(fallen.parts, { thrown: { say: "fall_into", from: { kind: "trap", name: PIT.name }, at: 30, dice: "3d6", type: "bludgeoning" }, targets: [ARIA_STRUCK, { kind: "object" }, { kind: "unnamed" }, { kind: "unseen" }], aim: "on", worded: THROWN_WORDS_VERSION });
  assert.equal(fallen.detail, `30 ft into ${PIT.name}, 3d6 bludgeoning on Aria, an object, the target, someone unseen`);
  assert.equal(rollCardLabel(fr, fallen, "Aria"), `La chute · Dégâts (9 m dans ${PIT.name}, 3d6 contondant sur Aria, un objet, la cible, quelqu’un hors de vue)`);
  for (const [site, before, parts, by, kind] of SOURCED_SITES) {
    const roll = sent(parts, by, ENGINE_WORDS, other, kind);
    assert.equal(roll.detail, before, site);
    assert.deepEqual(roll.parts.thrown, parts.thrown, site);
    assert.equal(roll.kind, kind, site);
    assert.equal(roll.attacker.hazard, by.hazard, site);
  }
  for (const type of DAMAGE_TYPES) {
    assert.equal(sent(thrownParts(thrownSaid("plain", "3d6", { type }), [ARIA_STRUCK]), fallSource(), [type], other).parts.thrown.type, type, type);
  }
  // Dice written as dice stay; anything else in that field is text, and is
  // read. No site writes any, and a row from elsewhere gives nothing away.
  for (const dice of ["4d6", "2d10+3", "3d6 - 1"]) {
    assert.equal(sent(thrownParts(thrownSaid("plain", dice), [ARIA_STRUCK]), fallSource(), ["4d6", "2d10", "3d6"], other).parts.thrown.dice, dice, dice);
  }
  const forged = sent(thrownParts(thrownSaid("plain", "Bandit's 4d6"), [ARIA_STRUCK]), fallSource(), ["Bandit"], other);
  assert.equal(clean(forged).detail, "Someone unseen's 4d6 on Aria");
  // What is under `kind` or `hazard` and is no id of the engine's is text,
  // whatever its shape: the ids are a closed list, and a hidden creature
  // called "bandit" or "bandit_king" is no id for being written as one is.
  const odd = hideNames({ roll: { id: "r", kind: "Bandit", attacker: { kind: "hazard", hazard: "Bandit trap", name: "x" } } }, ["Bandit"], { ids: other }).roll;
  assert.equal(/Bandit/.test(JSON.stringify(odd)), false);
  for (const shaped of ["bandit", "bandit_king"]) {
    const record = hideNames({ pet: { kind: shaped }, source: { hazard: shaped } }, ["Bandit", "Bandit_King"], { ids: other });
    assert.equal(/bandit/i.test(JSON.stringify(record)), false, shaped);
  }
  // The same holds for the rolls of the families before: with a creature
  // called "Weapon" or "Damage" kept from the table, an attack is still a
  // weapon's and its damage still damage.
  const swing = hideNames({ roll: { id: "r", kind: "damage", detail: "Longsword vs an object", attacker: ARIA, parts: attackParts(longsword, { kind: "object" }) } }, ["Weapon", "Damage", "Object", "Sheet"], { ids: other, reword: seatSentences }).roll;
  assert.deepEqual([swing.kind, swing.attacker.kind, swing.parts.used.kind, swing.parts.targets[0].kind, swing.detail], ["damage", "sheet", "weapon", "object", "Longsword vs an object"]);
});

test("a roll nobody made would send its waiting card the fields that make its words, with whom it lands on by name only", () => {
  // The server throws every one of these, so none waits on a card; the
  // fields a card is sent are still the ones its words are made from.
  const pit = sourcedSite("trap-run.ts, a fall into a pit trap")[2];
  assert.deepEqual(wordParts(pit), { thrown: { say: "fall_into", from: { kind: "trap", name: PIT.name }, at: PIT.fallFeet, dice: fallingDamageDice(PIT.fallFeet), type: "bludgeoning" }, targets: [{ kind: "sheet", name: "Aria" }], aim: "on", worded: THROWN_WORDS_VERSION });
  const dart = sourcedSite("enemy-trap.ts, a trap's attack on a creature")[2];
  assert.deepEqual(wordParts(dart), { thrown: { say: "attack", at: 12 }, targets: [{ kind: "enemy", name: "Goblin" }], aim: "vs", worded: THROWN_WORDS_VERSION });
  // The engine's own words for a target are sent as they are.
  assert.deepEqual(wordParts(thrownParts(thrownSaid("plain", "2d6"), [objectTarget(), unnamedTarget(), unseenTarget()])).targets, [{ kind: "object" }, { kind: "unnamed" }, { kind: "unseen" }]);
  const pending = { kind: "damage", detail: rollSentence({ parts: pit }), reason: rollSentence({ parts: pit }), parts: wordParts(pit) };
  assert.equal(pendingWords(fr, pending), `${Math.round(PIT.fallFeet * 3) / 10} m dans ${PIT.name}, ${fallingDamageDice(PIT.fallFeet)} contondant sur Aria`);
  assert.equal(pendingReason(fr, pending, true), "");
});

test("these sentences differ from the old ones in four ways: a sentence made from parts is whole, where the old builder kept 60 characters of what stood in front and a card's door 120 of the sentence; a kind of harm loses the spaces around it; a creature the GM keeps off the board has no capital in the middle of the GM's own dice; and a target with no name is not said as nothing", () => {
  // A trap's name a GM wrote long: the old words kept 60 characters of "N ft
  // into <trap>", and the card 120 of the whole.
  const long = `the ${"very ".repeat(14)}deep pit`;
  assert.ok(`10 ft into ${long}`.length > NOTE_KEPT);
  const pit = thrownParts(thrownSaid("fall_into", "1d6", { type: "bludgeoning", at: 10, from: trapUsed(long) }), [ARIA_STRUCK]);
  assert.equal(thrownOnBefore({ note: `10 ft into ${long}`, dice: "1d6", type: "bludgeoning" }, ["Aria"]), `${`10 ft into ${long}`.slice(0, NOTE_KEPT)}, 1d6 bludgeoning on Aria`);
  assert.equal(rollSentence({ parts: pit }), `10 ft into ${long}, 1d6 bludgeoning on Aria`);
  // A spell's name longer than that, in front of a source's dice.
  const spell = "Burning Hands ".repeat(6).trim();
  assert.ok(spell.length > NOTE_KEPT);
  assert.equal(rollSentence({ parts: thrownParts(thrownSaid("cast", "3d6", { type: "fire", from: spellUsed(spell) }), [ARIA_STRUCK]) }), `${spell}, 3d6 fire on Aria`);
  // An area that caught many: a site that threw its own dice stored it whole
  // before too, and a card's door cut it.
  const many = Array.from({ length: 30 }, (_unused, index) => nameTarget("enemy", `Goblin ${index + 1}`));
  const crowd = rollSentence({ parts: thrownParts(thrownSaid("plain", "8d6", { type: "fire" }), many) });
  assert.ok(crowd.length > 120);
  assert.equal(crowd, thrownOnBefore({ dice: "8d6", type: "fire" }, many.map((target) => target.name)));
  // A kind of harm with spaces around it: only a trap of a table's own could
  // hold one, and it is trimmed.
  assert.equal(thrownOnBefore({ dice: "3d6", type: " fire " }, ["Aria"]), "3d6  fire  on Aria");
  assert.equal(rollSentence({ parts: thrownParts(thrownSaid("plain", "3d6", { type: " fire " }), [ARIA_STRUCK]) }), "3d6 fire on Aria");
  // The GM's own dice on a creature kept off the board: the old words took
  // the name a line opens with ("Someone unseen"), in the middle of theirs.
  assert.equal(thrownOnBefore({ dice: "2d6", type: "fire" }, ["Someone unseen"]), "2d6 fire on Someone unseen");
  assert.equal(rollSentence({ parts: thrownParts(thrownSaid("plain", "2d6", { type: "fire" }), [unseenTarget()]) }), "2d6 fire on someone unseen");
  // A target with no name, which no real row has: the old words ended on
  // " on " with nothing after it, and an object nobody named is "an object".
  assert.equal(thrownOnBefore({ dice: "3d6" }, [""]), "3d6 on ");
  assert.equal(rollSentence({ parts: thrownParts(thrownSaid("plain", "3d6"), [objectTarget("")]) }), "3d6 on an object");
  // No row above is that long, so each reads as its table read it.
  for (const [site, , parts] of SOURCED_SITES) {
    assert.ok(rollSentence({ parts }).length <= 120, site);
  }
});

// A feature's damage (issue #1064, step 2, the fifth family's fifth part).
//
// What a feature deals when its own dice are thrown: Quivering Palm, an
// Overchannel's price, a rider on a spell's hit, the dice a hit made into a
// critical rolls again. Most were "the feature vs whom it struck", "the
// feature on whom" or the feature alone, and are stored as an attack's
// damage is, by the first version of the words, which every app that reads
// parts already has. Eight said more than that, and are a die's sentences
// (roll-words.ts DIE_WORDS), the eleventh version. This holds the English
// word for word, what a French, a Spanish and a German table read, the
// version of each, and a hidden creature.

const de = translator("de");
const { featureOnParts, featureParts, hitterTarget, namedAfter, tokenTarget } = await import("../src/lib/roll-parts.ts");
const VIOLENT = "Violent Attraction";
const DRAKE = "Ember";
const SCYTHE = "Scything Blade";
const WHIRL = "Whirlwind Protocol";
const BRAZIER = "kick the brazier over";

// Each site with the sentence it wrote by hand before, built here as the
// site built it, and the parts it hands its door now.
const FEATURE_DAMAGE_SITES = [
  ["srd-feature-spends.ts, Quivering Palm", rollAgainst("Quivering Palm", "Goblin"), featureParts("Quivering Palm", GOBLIN_SAVES)],
  ["authored-hooks.ts, Flames of Phlegethos", rollAgainst("Flames of Phlegethos", "Goblin"), featureParts("Flames of Phlegethos", GOBLIN_SAVES)],
  ["authored-hooks.ts, Order's Wrath", rollAgainst("Order's Wrath", "Goblin"), featureParts("Order's Wrath", GOBLIN_SAVES)],
  ["authored-mote.ts, Mote of Potential", rollAgainst("Mote of Potential", "Goblin"), featureParts("Mote of Potential", GOBLIN_SAVES)],
  ["attack-onhit.ts, Hurl Through Hell", rollAgainst("Hurl Through Hell", "Goblin"), featureParts("Hurl Through Hell", GOBLIN_SAVES)],
  ["attack-onhit.ts, a blade's poison coat", rollAgainst(poisonNamed("serpent_venom"), "Goblin"), featureParts(gearUsed(poisonNamed("serpent_venom")), GOBLIN_SAVES)],
  ["reaction-tools.ts, a caught missile thrown back", rollAgainst("Caught missile", "Goblin"), featureParts("Caught missile", GOBLIN_SAVES)],
  ["summon-reactions.ts, Deflect Attack", rollAgainst("Deflect Attack (Improved Defender)", "Goblin"), featureParts("Deflect Attack (Improved Defender)", GOBLIN_SAVES)],
  ["summon-reactions.ts, a drake's Infused Strikes", rollAgainst(`${DRAKE}'s Infused Strikes`, "Goblin"), featureParts(`${DRAKE}'s Infused Strikes`, GOBLIN_SAVES)],
  ["caster-features.ts, Overchannel's price", "Overchannel", featureParts("Overchannel")],
  ["mt-mr-dragon.ts, Explosive Fury", "Explosive Fury", featureParts("Explosive Fury")],
  ["searing-vengeance.ts, Searing Vengeance", "Searing Vengeance", featureParts("Searing Vengeance")],
  ["ar-ws-wild-surge.ts, a surge's burst", `${"Wild Surge"}: ${"Flames"}`, featureParts(`${"Wild Surge"}: ${"Flames"}`)],
  ["improvise.ts, what a character improvised", BRAZIER.slice(0, 120), featureParts(namedUsed(BRAZIER))],
  ["genre-a-cyberpunk-spell-hits.ts, a rider on a spell's hit", `${"Neural Spike"} on ${"Goblin"}`, featureOnParts("Neural Spike", GOBLIN_SAVES)],
  ["genre-a-cyberpunk-spends.ts, a whirl with the weapon in hand", `${WHIRL} (${"Longsword"})`, namedAfter(featureParts(WHIRL), "Longsword")],
  ["arcane-triggered.ts, a character's hit made harder", `${VIOLENT}: ${"Aria"}'s hit on ${"Goblin"}`, dieParts(dieSaid("hit_harder_on", { from: featureUsed(VIOLENT), of: ARIA_STRUCK }), null, [GOBLIN_SAVES])],
  ["arcane-triggered.ts, a creature's hit made harder", `${VIOLENT}: ${"Goblin"}'s hit`, dieParts(dieSaid("hit_harder", { from: featureUsed(VIOLENT), of: hitterTarget({ kind: "enemy", id: GOBLIN.id, name: "Goblin" }) }))],
  ["arcane-triggered.ts, a trap's hit made harder", `${VIOLENT}: ${SCYTHE}'s hit`, dieParts(dieSaid("hit_harder", { from: featureUsed(VIOLENT), of: hitterTarget({ kind: "hazard", name: SCYTHE }) }))],
  ["critical-raise.ts, the dice a critical rolls again", `${"Bite"}: the critical's dice (${"Brutal Critical"})`, namedAfter(dieParts(dieSaid("critical_dice", { from: actionUsed({ name: "Bite" }) })), "Brutal Critical")],
  ["genre-a-cyberpunk-defenses.ts, Counter-Intrusion", `${"Counter-Intrusion"}: ${"Goblin"}`, dieParts(dieSaid("onto", { from: featureUsed("Counter-Intrusion") }), null, [GOBLIN_SAVES])],
  ["genre-cc-a-turns.ts, The Crown Descends", `The Crown Descends: ${"Goblin"}`, dieParts(dieSaid("onto", { from: featureUsed("The Crown Descends") }), null, [GOBLIN_SAVES])],
  ["genre-b-spell-hits.ts, Overcharge's backlash", "Overcharge backlash", dieParts(dieSaid("backlash", { from: featureUsed("Overcharge") }))],
  ["genre-b-steampunk-ends.ts, Full Throttle ending", "Full Throttle ends", dieParts(dieSaid("ends", { from: featureUsed("Full Throttle") }))],
  ["spirit-projection.ts, a turn ended inside a creature", `the turn ends inside ${"Goblin"}`, dieParts(dieSaid("ends_inside", { of: tokenTarget({ kind: "enemy", refId: GOBLIN.id, name: "Goblin" }) }))],
  ["mt-fb-arrow-riders.ts, the Grasping Arrow's brambles", `${"Goblin"}: the Grasping Arrow's brambles as it moves`, dieParts(dieSaid("brambles_moving"), GOBLIN_SAVES)],
  ["reaction-counters.ts, Necrotic Husk", `${"Aria"}: Necrotic Husk`, dieParts(dieSaid("plain", { from: featureUsed("Necrotic Husk") }), ARIA_STRUCK)],
];
const damageSite = (site) => FEATURE_DAMAGE_SITES.find(([name]) => name === site);
const DAMAGE = "Damage";

test("a feature's damage stores the sentence its site wrote by hand before, word for word", () => {
  assert.equal(new Set(FEATURE_DAMAGE_SITES.map(([site]) => site)).size, FEATURE_DAMAGE_SITES.length);
  for (const [site, before, parts] of FEATURE_DAMAGE_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    const roll = { kind: "damage", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(en, roll, "Aria"), `Aria · ${DAMAGE} (${before})`, site);
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // A caught missile's attack is said as its damage is.
  const thrown = damageSite("reaction-tools.ts, a caught missile thrown back");
  assert.equal(rollCardLabel(en, { kind: "attack", detail: thrown[1], attacker: null, parts: thrown[2] }, "Aria"), `Aria · Attack roll (${thrown[1]})`);
});

test("a feature's damage said as an attack's is the first version of the words, and one that says more is the eleventh", () => {
  assert.deepEqual([DICE_WORDS_VERSION, THROWN_WORDS_VERSION, FEATURE_DICE_VERSION], [9, 10, 11]);
  const added = ["onto", "hit_harder", "hit_harder_on", "critical_dice", "backlash", "ends", "ends_inside", "brambles_moving"];
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isFeatureDie({ say: id })), added);
  // Every one of them is held by a site above, and each row is one of three shapes.
  const said = new Set(FEATURE_DAMAGE_SITES.map(([, , parts]) => parts.die?.say).filter(Boolean));
  assert.deepEqual(added.filter((id) => !said.has(id)), []);
  for (const [site, before, parts] of FEATURE_DAMAGE_SITES) {
    assert.equal(makesWords(parts), true, site);
    assert.equal(parts.worded, !parts.die ? WORDS_VERSION : parts.die.say === "plain" ? DICE_WORDS_VERSION : FEATURE_DICE_VERSION, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollAbility(stored), null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
  }
  // What a row said as an attack's holds: what was used, whom, and how they
  // are joined; a name typed after it is a note.
  assert.deepEqual(featureParts("Quivering Palm", GOBLIN_SAVES), { used: { kind: "feature", name: "Quivering Palm" }, targets: [GOBLIN_SAVES], aim: "vs", worded: WORDS_VERSION });
  assert.deepEqual(featureParts("Overchannel"), { used: { kind: "feature", name: "Overchannel" }, targets: [], aim: "vs", worded: WORDS_VERSION });
  assert.deepEqual(featureOnParts("Neural Spike", GOBLIN_SAVES), { used: { kind: "feature", name: "Neural Spike" }, targets: [GOBLIN_SAVES], aim: "on", worded: WORDS_VERSION });
  assert.deepEqual(namedAfter(featureParts(WHIRL), "Longsword").notes, [{ typed: "Longsword" }]);
  // Whoever made a hit: a creature and a character by their id, a trap by
  // its name alone.
  assert.deepEqual(hitterTarget({ kind: "enemy", id: "a-goblin", name: "Goblin" }), { kind: "enemy", id: "a-goblin", name: "Goblin" });
  assert.deepEqual(hitterTarget({ kind: "sheet", id: "aria", name: "Aria" }), { kind: "sheet", id: "aria", name: "Aria" });
  assert.deepEqual(hitterTarget({ kind: "hazard", id: null, name: SCYTHE }), { kind: "sheet", name: SCYTHE });
  // A build that does not know the eleventh version shows such a roll by its
  // stored sentence, in English, as it showed it before the dice moved.
  const backlash = damageSite("genre-b-spell-hits.ts, Overcharge's backlash");
  const later = { ...backlash[2], worded: GM_DICE_VERSION + 1 };
  assert.equal(makesWords(later), false);
  assert.equal(rollCardLabel(fr, { kind: "damage", detail: backlash[1], attacker: null, parts: later }, "Aria"), `Aria · ${translate("fr", DAMAGE)} (${backlash[1]})`);
  // A die of the ninth version said with one of these ids (no site writes
  // one) is still made into words: the id decides the sentence.
  assert.equal(rollWords(en, { ...backlash[2], worded: DICE_WORDS_VERSION }), "Overcharge backlash");
  // The words a seat is sent keep each creature by its name and no id.
  const harder = damageSite("arcane-triggered.ts, a character's hit made harder")[2];
  assert.deepEqual(wordParts(harder), { targets: [{ kind: "enemy", name: "Goblin" }], die: { say: "hit_harder_on", from: { kind: "feature", name: VIOLENT }, of: { kind: "sheet", name: "Aria" } }, worded: FEATURE_DICE_VERSION });
});

// What a French, a Spanish and a German table read of each row that says
// more than a name and whom.
const FEATURE_DAMAGE_READ = {
  "srd-feature-spends.ts, Quivering Palm": ["Quivering Palm c/ Goblin", "Quivering Palm contra Goblin", "Quivering Palm gegen Goblin"],
  "genre-a-cyberpunk-spell-hits.ts, a rider on a spell's hit": ["Neural Spike sur Goblin", "Neural Spike sobre Goblin", "Neural Spike auf Goblin"],
  "arcane-triggered.ts, a character's hit made harder": ["Violent Attraction : le coup de Aria sur Goblin", "Violent Attraction: el golpe de Aria sobre Goblin", "Violent Attraction: Treffer von Aria auf Goblin"],
  "arcane-triggered.ts, a creature's hit made harder": ["Violent Attraction : le coup de Goblin", "Violent Attraction: el golpe de Goblin", "Violent Attraction: Treffer von Goblin"],
  "arcane-triggered.ts, a trap's hit made harder": ["Violent Attraction : le coup de Scything Blade", "Violent Attraction: el golpe de Scything Blade", "Violent Attraction: Treffer von Scything Blade"],
  "critical-raise.ts, the dice a critical rolls again": ["Morsure : les dés du coup critique (Brutal Critical)", "Bite: los dados del crítico (Brutal Critical)", "Bite: die Würfel des kritischen Treffers (Brutal Critical)"],
  "genre-a-cyberpunk-defenses.ts, Counter-Intrusion": ["Counter-Intrusion : Goblin", "Counter-Intrusion: Goblin", "Counter-Intrusion: Goblin"],
  "genre-cc-a-turns.ts, The Crown Descends": ["The Crown Descends : Goblin", "The Crown Descends: Goblin", "The Crown Descends: Goblin"],
  "genre-b-spell-hits.ts, Overcharge's backlash": ["contrecoup de Overcharge", "contragolpe de Overcharge", "Rückschlag von Overcharge"],
  "genre-b-steampunk-ends.ts, Full Throttle ending": ["fin de Full Throttle", "fin de Full Throttle", "Full Throttle endet"],
  "spirit-projection.ts, a turn ended inside a creature": ["le tour s’achève à l’intérieur de Goblin", "el turno termina dentro de Goblin", "der Zug endet in Goblin"],
  "mt-fb-arrow-riders.ts, the Grasping Arrow's brambles": ["Goblin : les ronces de Grasping Arrow pendant son déplacement", "Goblin: las zarzas de Grasping Arrow mientras se mueve", "Goblin: die Ranken von Grasping Arrow, während es sich bewegt"],
  "reaction-counters.ts, Necrotic Husk": ["Aria : Necrotic Husk", "Aria: Necrotic Husk", "Aria: Necrotic Husk"],
};

test("a French, a Spanish and a German table read a feature's damage in their language, and a feature's name as it was written", () => {
  // Every row that is a die's sentence is read here, and two of the rest.
  assert.deepEqual(FEATURE_DAMAGE_SITES.filter(([site, , parts]) => parts.die && !FEATURE_DAMAGE_READ[site]), []);
  for (const [site, [french, spanish, german]] of Object.entries(FEATURE_DAMAGE_READ)) {
    const [, , parts] = damageSite(site);
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    assert.equal(rollWords(de, parts), german, site);
    const roll = { kind: "damage", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollCardLabel(fr, roll, "Aria"), `Aria · ${translate("fr", DAMAGE)} (${french})`, site);
  }
  // A row that is a feature's name and nothing else reads the same in every
  // language: nobody has translated a feature's name, and what a player
  // typed is never put into another.
  for (const site of ["caster-features.ts, Overchannel's price", "ar-ws-wild-surge.ts, a surge's burst", "improvise.ts, what a character improvised", "genre-a-cyberpunk-spends.ts, a whirl with the weapon in hand"]) {
    const [, before, parts] = damageSite(site);
    for (const reader of [fr, es, de]) {
      assert.equal(rollWords(reader, parts), before, site);
    }
  }
});

test("every sentence added with a feature's damage has its line in French, in Spanish and in German", () => {
  const catalogs = Object.fromEntries(["fr", "es", "de"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8")).messages]));
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  const words = Object.entries(DIE_WORDS).filter(([id]) => isFeatureDie({ say: id })).map(([, sentence]) => sentence);
  assert.equal(new Set(words).size, 8);
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      // A sentence that is two names and a colon reads alike in Spanish and
      // in German; every other line differs from the English.
      if (english !== DIE_WORDS.onto) {
        assert.notEqual(line, english, `${english}, in ${locale}`);
      }
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a feature's damage names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: "damage", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // Whom a feature strikes, said as an attack's damage is.
  assert.equal(clean(sent(featureParts("Quivering Palm", foeTarget(bandit)))).detail, "Quivering Palm vs someone unseen");
  assert.equal(clean(sent(featureOnParts("Neural Spike", foeTarget(bandit)))).detail, "Neural Spike on someone unseen");
  // Whom a die's sentence ends on, and whose hit it was.
  const struck = clean(sent(dieParts(dieSaid("hit_harder_on", { from: featureUsed(VIOLENT), of: ARIA_STRUCK }), null, [foeTarget(bandit)])));
  assert.equal(struck.detail, "Violent Attraction: Aria's hit on someone unseen");
  assert.deepEqual(struck.parts.targets, [{ kind: "unseen" }]);
  assert.equal(rollWords(fr, struck.parts), "Violent Attraction : le coup de Aria sur quelqu’un hors de vue");
  const hitter = clean(sent(dieParts(dieSaid("hit_harder", { from: featureUsed(VIOLENT), of: hitterTarget({ kind: "enemy", id: bandit.id, name: bandit.displayName }) }))));
  assert.equal(hitter.detail, "Violent Attraction: someone unseen's hit");
  assert.deepEqual(hitter.parts.die.of, { kind: "unseen" });
  assert.equal(clean(sent(dieParts(dieSaid("onto", { from: featureUsed("Counter-Intrusion") }), null, [foeTarget(bandit)]))).detail, "Counter-Intrusion: someone unseen");
  // Whatever stands on the square a spirit's turn ends on: a creature and a
  // character by their id, and the GM's own furniture by the name it was
  // given, read as any text is.
  assert.deepEqual(tokenTarget({ kind: "pc", refId: "aria", name: "Aria" }), ARIA_STRUCK);
  assert.deepEqual(tokenTarget({ kind: "enemy", refId: "bandit-1", name: "Bandit" }), { kind: "enemy", id: "bandit-1", name: "Bandit" });
  assert.deepEqual(tokenTarget({ kind: "npc", refId: "", name: "Old Tom" }), { kind: "npc", name: "Old Tom" });
  assert.deepEqual(tokenTarget({ kind: "prop", refId: "", name: "a barrel" }), { kind: "npc", name: "a barrel" });
  const within = (token, names = ["Bandit"], ids = hidden) => clean(sent(dieParts(dieSaid("ends_inside", { of: tokenTarget(token) })), names, ids)).detail;
  assert.equal(within({ kind: "enemy", refId: "bandit-1", name: "Bandit" }), "the turn ends inside someone unseen");
  assert.equal(within({ kind: "enemy", refId: "bandit-1", name: "Bandit" }, []), "the turn ends inside someone unseen");
  for (const kind of ["prop", "npc"]) {
    assert.equal(within({ kind, refId: "", name: "Bandit's tent" }), "the turn ends inside someone unseen's tent", kind);
    assert.equal(within({ kind, refId: "", name: "the Bandit camp fire" }), "the turn ends inside the someone unseen camp fire", kind);
    assert.equal(within({ kind, refId: "", name: "Bandit" }), "the turn ends inside someone unseen", kind);
  }
  // A feature named for a hidden creature opens its sentence, with whose hit
  // it was after it.
  assert.equal(clean(sent(dieParts(dieSaid("hit_harder", { from: featureUsed("Bandit Attraction"), of: ARIA_STRUCK })))).detail, "Someone unseen Attraction: Aria's hit");
  // The creature a die is thrown at opens its sentence.
  const brambles = clean(sent(dieParts(dieSaid("brambles_moving"), foeTarget(bandit))));
  assert.equal(brambles.detail, "Someone unseen: the Grasping Arrow's brambles as it moves");
  assert.equal(rollWords(fr, brambles.parts), "Quelqu’un hors de vue : les ronces de Grasping Arrow pendant son déplacement");
  // A name a feature, an action or a note holds is read as any text is: a
  // drake named for a hidden creature, an attack, the feature typed after.
  assert.equal(clean(sent(featureParts("Bandit's Infused Strikes", GOBLIN_SAVES))).detail, "Someone unseen's Infused Strikes vs Goblin");
  assert.equal(clean(sent(namedAfter(dieParts(dieSaid("critical_dice", { from: actionUsed({ name: "Bandit Slash" }) })), "Bandit's Fury"))).detail, "Someone unseen Slash: the critical's dice (someone unseen's Fury)");
  assert.equal(clean(sent(dieParts(dieSaid("backlash", { from: featureUsed("Bandit Surge") })))).detail, "Someone unseen Surge backlash");
  // The engine's own words stay whatever a creature is called.
  const other = new Set(["s-1"]);
  const named = sent(dieParts(dieSaid("brambles_moving"), GOBLIN_SAVES), ["Grasping Arrow", "Brambles", "Arrow"], other);
  assert.equal(named.detail, "Goblin: the Grasping Arrow's brambles as it moves");
  assert.equal(sent(dieParts(dieSaid("ends", { from: featureUsed("Full Throttle") })), ["Ends"], other).detail, "Full Throttle ends");
});

// The attacks a feature turns or rolls again (issue #1064, step 2, the fifth
// family's sixth part).
//
// A creature's missed attack turned onto another creature deals its damage
// there: the creature's own attack, with the feature after it. An attack's
// d20 a feature has rolled again, and a creature's attack at something that
// is no creature (a knight's echo, the body a projected spirit left), are a
// die's sentences (roll-words.ts DIE_WORDS), the twelfth version. This holds
// the English word for word, what a French, a Spanish and a German table
// read, the version of each, and a hidden creature.

const { recordedNote, recordedUsed, rolledAgainParts } = await import("../src/lib/roll-parts.ts");
// A hit's record as its writer keeps it: who made it and the attack's name,
// and beside them what the attack was made with and the engine's note it was
// rolled under, where the writer keeps those.
const hitBy = (kind, attack, more = {}) => ({ attacker: { kind }, attack, ...more });
const LONGSWORD_HIT = hitBy("sheet", "Longsword", { used: swingUsed({ weapon: "Longsword", base: "Longsword" }) });
const BITE = { name: "Bite" };
const TIDE = "Stand Against the Tide";
const ECHO = tokenTarget({ kind: "prop", refId: "echo:aria", name: "Aria's echo" });
const BODY = tokenTarget({ kind: "prop", refId: "body:aria", name: "Aria's body" });

// Each site with the sentence it wrote by hand before, built here as the
// site built it, and the parts it hands its door now.
const TURNED_SITES = [
  ["srd-reactions.ts, a missed attack turned, its d20", rollAgainst(`${BITE.name} again (${TIDE})`, "Wolf"), rolledAgainParts(dieSaid("again", { from: actionUsed(BITE) }), TIDE, WOLF_OWNS)],
  ["srd-reactions.ts, a missed attack turned, its damage", rollAgainst(`${BITE.name} (${TIDE})`, "Wolf"), namedAfter(actionParts(BITE, WOLF_OWNS), TIDE)],
  ["authored-reactions-more.ts, a miss turned onto another creature", rollAgainst(`${BITE.name} (${"Misdirection"})`, "Wolf"), namedAfter(actionParts(BITE, WOLF_OWNS), "Misdirection")],
  ["ar-ws-charm-miss.ts, a miss turned onto a creature", rollAgainst(`${BITE.name} (${"Beguiling Defenses"})`, "Wolf"), namedAfter(actionParts(BITE, hitterTarget({ kind: "enemy", id: WOLF.id, name: "Wolf" })), "Beguiling Defenses")],
  ["ar-ws-charm-miss.ts, a miss turned onto a character", rollAgainst(`${BITE.name} (${"Beguiling Defenses"})`, "Aria"), namedAfter(actionParts(BITE, hitterTarget({ kind: "sheet", id: "aria", name: "Aria" })), "Beguiling Defenses")],
  ["reaction-tools.ts, Protection has a creature's attack rolled again", rollAgainst(`${"Bite"} again, at disadvantage (Protection)`, "Aria"), rolledAgainParts(dieSaid("again_disadvantage", { from: recordedUsed(hitBy("enemy", "Bite")) }), "Protection", ARIA_STRUCK)],
  ["authored-reactions.ts, a feature has a hit rolled again at disadvantage", rollAgainst(`${"Bite"} again, at disadvantage (${"Shadowy Dodge"})`, "Aria"), rolledAgainParts(dieSaid("again_disadvantage", { from: recordedUsed(hitBy("enemy", "Bite")) }), "Shadowy Dodge", ARIA_STRUCK)],
  ["authored-reactions.ts, a reaction has a hit rolled again", rollAgainst(`${"Bite"} again (${"Restore Balance"})`, "Aria"), rolledAgainParts(dieSaid("again", { from: recordedUsed(hitBy("enemy", "Bite")) }), "Restore Balance", ARIA_STRUCK)],
  ["authored-reactions.ts, a character's hit rolled again", rollAgainst(`${"Longsword"} again (${"Restore Balance"})`, "Aria"), rolledAgainParts(dieSaid("again", { from: recordedUsed(LONGSWORD_HIT) }), "Restore Balance", ARIA_STRUCK)],
  ["reaction-tools.ts, a trap's hit rolled again", rollAgainst(`${SCYTHE} again, at disadvantage (Protection)`, "Aria"), rolledAgainParts(dieSaid("again_disadvantage", { from: recordedUsed(hitBy("hazard", SCYTHE)) }), "Protection", ARIA_STRUCK)],
  ["mt-fb-echo.ts, a creature's attack at an echo", `${"Goblin"}: ${BITE.name} at ${"Aria's echo"} (AC ${16})`, dieParts(dieSaid("at_ac", { from: actionUsed(BITE), at: 16 }), GOBLIN_SAVES, [ECHO])],
  ["spirit-projection.ts, a creature's attack at a spirit's body", `${"Goblin"}: ${BITE.name} at ${"Aria's body"} (AC ${14}, unconscious: advantage)`, dieParts(dieSaid("at_ac_unconscious", { from: actionUsed(BITE), at: 14 }), GOBLIN_SAVES, [BODY])],
  ["spirit-projection.ts, what its hit deals", `${"Goblin"}: ${BITE.name} at ${"Aria's body"}`, dieParts(dieSaid("at", { from: actionUsed(BITE) }), GOBLIN_SAVES, [BODY])],
  ["spirit-projection.ts, what its critical hit deals", `${"Goblin"}: ${BITE.name} at ${"Aria's body"} (critical)`, dieParts(dieSaid("at_critical", { from: actionUsed(BITE) }), GOBLIN_SAVES, [BODY])],
];
const turnedSite = (site) => TURNED_SITES.find(([name]) => name === site);

test("an attack a feature turns or rolls again stores the sentence its site wrote by hand before, word for word", () => {
  assert.equal(new Set(TURNED_SITES.map(([site]) => site)).size, TURNED_SITES.length);
  for (const [site, before, parts] of TURNED_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    const kind = /damage|deals/.test(site) || site.includes("turned onto") ? "damage" : "attack";
    const roll = { kind, detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
});

test("a turned attack's damage is the second version of the words, and an attack rolled again or made at no creature the twelfth", () => {
  assert.deepEqual([FEATURE_DICE_VERSION, TURNED_DICE_VERSION], [11, 12]);
  const added = ["again", "again_disadvantage", "at_ac", "at_ac_unconscious", "at", "at_critical"];
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isTurnedDie({ say: id })), added);
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isTurnedDie({ say: id }) && isFeatureDie({ say: id })), []);
  const said = new Set(TURNED_SITES.map(([, , parts]) => parts.die?.say).filter(Boolean));
  assert.deepEqual(added.filter((id) => !said.has(id)), []);
  for (const [site, before, parts] of TURNED_SITES) {
    assert.equal(makesWords(parts), true, site);
    assert.equal(parts.worded, parts.die ? TURNED_DICE_VERSION : ACTION_WORDS_VERSION, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollAbility(stored), null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
  }
  // A turned attack's damage is the creature's own attack, with the feature
  // typed after it.
  assert.deepEqual(namedAfter(actionParts(BITE, WOLF_OWNS), TIDE), { used: { kind: "action", name: "Bite" }, targets: [WOLF_OWNS], aim: "vs", notes: [{ typed: TIDE }], worded: ACTION_WORDS_VERSION });
  // An attack rolled again: the attack, the feature, and whom it is against,
  // joined as an attack's target is.
  assert.deepEqual(rolledAgainParts(dieSaid("again", { from: actionUsed(BITE) }), TIDE, WOLF_OWNS), { die: { say: "again", from: { kind: "action", name: "Bite" } }, targets: [WOLF_OWNS], notes: [{ typed: TIDE }], aim: "vs", worded: TURNED_DICE_VERSION });
  // The attack a hit's record kept by its name alone: a creature's is its
  // action, read through the creature attack names; a character's or a
  // trap's is shown as written, as a record written before it kept what was
  // used reads.
  assert.deepEqual(recordedUsed(hitBy("enemy", "Bite")), { kind: "action", name: "Bite" });
  assert.deepEqual(recordedUsed(hitBy("sheet", "Longsword")), { kind: "effect", name: "Longsword" });
  assert.deepEqual(recordedUsed(hitBy("hazard", SCYTHE)), { kind: "effect", name: SCYTHE });
  // A record read back with an attacker of no kind known here.
  assert.deepEqual(recordedUsed(hitBy("toString", "Bite")), { kind: "effect", name: "Bite" });
  // A record that kept what was used says it: a character's weapon by its
  // row, so a French table reads its name there, and one carried under
  // another name than its row's as written.
  assert.deepEqual(recordedUsed(LONGSWORD_HIT), { kind: "weapon", key: "longsword", name: "Longsword" });
  const againWith = (record, swing) => rolledAgainParts(dieSaid("again", { from: recordedUsed(record, swing) }), "Runic Shield", ARIA_STRUCK, recordedNote(record, swing));
  assert.equal(rollSentence({ parts: againWith(LONGSWORD_HIT) }), "Longsword again (Runic Shield) vs Aria");
  assert.equal(rollWords(fr, againWith(LONGSWORD_HIT)), "Épée longue à nouveau (Runic Shield) c/ Aria");
  assert.equal(rollWords(fr, againWith(hitBy("sheet", "Longsword"))), "Longsword à nouveau (Runic Shield) c/ Aria");
  const renamed = hitBy("sheet", "Longsword +1", { used: swingUsed({ weapon: "Longsword +1", base: "Longsword" }) });
  assert.equal(rollWords(fr, againWith(renamed)), "Longsword +1 à nouveau (Runic Shield) c/ Aria");
  const dubbed = hitBy("sheet", "Oathkeeper", { used: swingUsed({ weapon: "Oathkeeper" }) });
  assert.deepEqual(recordedUsed(dubbed), { kind: "weapon", name: "Oathkeeper" });
  assert.equal(rollWords(fr, againWith(dubbed)), "Oathkeeper à nouveau (Runic Shield) c/ Aria");
  // What the record kept is its own attack's: a swing of a routine that was
  // another attack is read by that attack's name, and a swing that names the
  // record's own attack by the record.
  const routine = hitBy("enemy", "Scimitar", { used: actionUsed({ name: "Scimitar" }), note: "opportunity" });
  assert.deepEqual(recordedUsed(routine, { attack: "Bite" }), { kind: "action", name: "Bite" });
  assert.equal(recordedNote(routine, { attack: "Bite" }), null);
  assert.deepEqual(recordedUsed(routine, { attack: "Scimitar" }), { kind: "action", name: "Scimitar" });
  assert.equal(recordedNote(routine, {}), "opportunity");
  // An opportunity attack's record keeps the engine's note beside what was
  // used, and its name says both as it did: the d20 rolled again says the
  // note before the feature, in the twelfth version of the words, and a
  // record that kept the name alone reads it as written.
  const strike = hitBy("sheet", "Longsword (opportunity attack)", { used: LONGSWORD_HIT.used, note: "opportunity" });
  assert.deepEqual(againWith(strike), { die: { say: "again", from: { kind: "weapon", key: "longsword", name: "Longsword" } }, targets: [ARIA_STRUCK], notes: [{ engine: "opportunity" }, { typed: "Runic Shield" }], aim: "vs", worded: TURNED_DICE_VERSION });
  assert.equal(rollSentence({ parts: againWith(strike) }), "Longsword again (opportunity attack) (Runic Shield) vs Aria");
  assert.equal(rollWords(fr, againWith(strike)), "Épée longue à nouveau (attaque d’opportunité) (Runic Shield) c/ Aria");
  assert.equal(recordedNote(hitBy("sheet", "Longsword (opportunity attack)")), null);
  assert.equal(rollSentence({ parts: againWith(hitBy("sheet", "Longsword (opportunity attack)")) }), "Longsword (opportunity attack) again (Runic Shield) vs Aria");
  const bitten = hitBy("enemy", "Bite (opportunity attack)", { used: actionUsed(BITE), note: "opportunity" });
  assert.equal(rollWords(fr, againWith(bitten)), "Morsure à nouveau (attaque d’opportunité) (Runic Shield) c/ Aria");
  assert.equal(rollWords(fr, againWith(hitBy("enemy", "Bite (opportunity attack)"))), "Bite (opportunity attack) à nouveau (Runic Shield) c/ Aria");
  // A die with targets and no `aim` (a feature's damage that lands on a
  // creature its sentence names) says them once, in its sentence.
  assert.equal(rollSentence({ parts: dieParts(dieSaid("onto", { from: featureUsed("Counter-Intrusion") }), null, [GOBLIN_SAVES]) }), "Counter-Intrusion: Goblin");
  assert.equal(rollSentence({ parts: dieParts(dieSaid("brambles_moving"), GOBLIN_SAVES, [GOBLIN_SAVES]) }), "Goblin: the Grasping Arrow's brambles as it moves");
  // A build that does not know the twelfth version shows such a roll by its
  // stored sentence, as it did before these moved: in English, with the
  // joining word the reader of sentences has always put into French.
  const again = turnedSite("reaction-tools.ts, Protection has a creature's attack rolled again");
  const later = { ...again[2], worded: GM_DICE_VERSION + 1 };
  assert.equal(makesWords(later), false);
  assert.equal(rollChronicleLead(fr, { kind: "attack", detail: again[1], attacker: null, parts: later }, undefined), "Bite again, at disadvantage (Protection) c/ Aria");
  assert.equal(rollChronicleLead(fr, { kind: "attack", detail: again[1], attacker: null }, undefined), "Bite again, at disadvantage (Protection) c/ Aria");
  // The words a seat is sent keep each creature by its name and no id.
  assert.deepEqual(wordParts(again[2]), { targets: [{ kind: "sheet", name: "Aria" }], aim: "vs", notes: [{ typed: "Protection" }], die: { say: "again_disadvantage", from: { kind: "action", name: "Bite" } }, worded: TURNED_DICE_VERSION });
});

// What a French, a Spanish and a German table read of each row.
const TURNED_READ = {
  "srd-reactions.ts, a missed attack turned, its d20": ["Morsure à nouveau (Stand Against the Tide) c/ Wolf", "Bite otra vez (Stand Against the Tide) contra Wolf", "Bite erneut (Stand Against the Tide) gegen Wolf"],
  "srd-reactions.ts, a missed attack turned, its damage": ["Morsure (Stand Against the Tide) c/ Wolf", "Bite (Stand Against the Tide) contra Wolf", "Bite (Stand Against the Tide) gegen Wolf"],
  "authored-reactions-more.ts, a miss turned onto another creature": ["Morsure (Misdirection) c/ Wolf", "Bite (Misdirection) contra Wolf", "Bite (Misdirection) gegen Wolf"],
  "ar-ws-charm-miss.ts, a miss turned onto a creature": ["Morsure (Beguiling Defenses) c/ Wolf", "Bite (Beguiling Defenses) contra Wolf", "Bite (Beguiling Defenses) gegen Wolf"],
  "ar-ws-charm-miss.ts, a miss turned onto a character": ["Morsure (Beguiling Defenses) c/ Aria", "Bite (Beguiling Defenses) contra Aria", "Bite (Beguiling Defenses) gegen Aria"],
  "reaction-tools.ts, Protection has a creature's attack rolled again": ["Morsure à nouveau, avec désavantage (Protection) c/ Aria", "Bite otra vez, con desventaja (Protection) contra Aria", "Bite erneut, mit Nachteil (Protection) gegen Aria"],
  "authored-reactions.ts, a feature has a hit rolled again at disadvantage": ["Morsure à nouveau, avec désavantage (Shadowy Dodge) c/ Aria", "Bite otra vez, con desventaja (Shadowy Dodge) contra Aria", "Bite erneut, mit Nachteil (Shadowy Dodge) gegen Aria"],
  "authored-reactions.ts, a reaction has a hit rolled again": ["Morsure à nouveau (Restore Balance) c/ Aria", "Bite otra vez (Restore Balance) contra Aria", "Bite erneut (Restore Balance) gegen Aria"],
  "authored-reactions.ts, a character's hit rolled again": ["Épée longue à nouveau (Restore Balance) c/ Aria", "Longsword otra vez (Restore Balance) contra Aria", "Langschwert erneut (Restore Balance) gegen Aria"],
  "reaction-tools.ts, a trap's hit rolled again": ["Scything Blade à nouveau, avec désavantage (Protection) c/ Aria", "Scything Blade otra vez, con desventaja (Protection) contra Aria", "Scything Blade erneut, mit Nachteil (Protection) gegen Aria"],
  "mt-fb-echo.ts, a creature's attack at an echo": ["Goblin : Morsure sur Aria's echo (CA 16)", "Goblin: Bite contra Aria's echo (CA 16)", "Goblin: Bite auf Aria's echo (RK 16)"],
  "spirit-projection.ts, a creature's attack at a spirit's body": ["Goblin : Morsure sur Aria's body (CA 14, inconscient : avantage)", "Goblin: Bite contra Aria's body (CA 14, inconsciente: ventaja)", "Goblin: Bite auf Aria's body (RK 14, bewusstlos: Vorteil)"],
  "spirit-projection.ts, what its hit deals": ["Goblin : Morsure sur Aria's body", "Goblin: Bite contra Aria's body", "Goblin: Bite auf Aria's body"],
  "spirit-projection.ts, what its critical hit deals": ["Goblin : Morsure sur Aria's body (critique)", "Goblin: Bite contra Aria's body (crítico)", "Goblin: Bite auf Aria's body (kritisch)"],
};

test("a French, a Spanish and a German table read a turned or rolled-again attack in their language, each row of them", () => {
  assert.deepEqual(Object.keys(TURNED_READ).sort(), TURNED_SITES.map(([site]) => site).sort());
  for (const [site, , parts] of TURNED_SITES) {
    const [french, spanish, german] = TURNED_READ[site];
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    assert.equal(rollWords(de, parts), german, site);
  }
});

test("every sentence added with the attacks a feature turns has its line in French, in Spanish and in German", () => {
  const catalogs = Object.fromEntries(["fr", "es", "de"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8")).messages]));
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  const words = Object.entries(DIE_WORDS).filter(([id]) => isTurnedDie({ say: id })).map(([, sentence]) => sentence);
  assert.equal(new Set(words).size, 6);
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.notEqual(line, english, `${english}, in ${locale}`);
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a turned or rolled-again attack names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", displayName: "Bandit" };
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: "attack", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // Whom a turned attack lands on, and whom an attack rolled again is against.
  assert.equal(clean(sent(namedAfter(actionParts(BITE, foeTarget(bandit)), TIDE))).detail, "Bite (Stand Against the Tide) vs someone unseen");
  const again = clean(sent(rolledAgainParts(dieSaid("again", { from: actionUsed(BITE) }), TIDE, foeTarget(bandit))));
  assert.equal(again.detail, "Bite again (Stand Against the Tide) vs someone unseen");
  assert.deepEqual(again.parts.targets, [{ kind: "unseen" }]);
  assert.equal(rollWords(fr, again.parts), "Morsure à nouveau (Stand Against the Tide) c/ quelqu’un hors de vue");
  // The creature whose attack it is, in front of its sentence.
  const echo = clean(sent(dieParts(dieSaid("at_ac", { from: actionUsed(BITE), at: 16 }), foeTarget(bandit), [ECHO])));
  assert.equal(echo.detail, "Someone unseen: Bite at Aria's echo (AC 16)");
  assert.equal(rollWords(fr, echo.parts), "Quelqu’un hors de vue : Morsure sur Aria's echo (CA 16)");
  // An echo or a body named for a hidden creature is read as any text is, and
  // so are an attack's and a feature's names.
  assert.equal(clean(sent(dieParts(dieSaid("at", { from: actionUsed(BITE) }), GOBLIN_SAVES, [tokenTarget({ kind: "prop", refId: "body:x", name: "Bandit's body" })]))).detail, "Goblin: Bite at someone unseen's body");
  assert.equal(clean(sent(rolledAgainParts(dieSaid("again", { from: actionUsed({ name: "Bandit Slash" }) }), "Bandit's Bane", ARIA_STRUCK))).detail, "Someone unseen Slash again (someone unseen's Bane) vs Aria");
  // The engine's own words stay whatever a creature is called.
  const other = new Set(["s-1"]);
  assert.equal(sent(rolledAgainParts(dieSaid("again_disadvantage", { from: actionUsed(BITE) }), "Protection", ARIA_STRUCK), ["Again", "Disadvantage"], other).detail, "Bite again, at disadvantage (Protection) vs Aria");
  assert.equal(sent(dieParts(dieSaid("at_ac_unconscious", { from: actionUsed(BITE), at: 14 }), GOBLIN_SAVES, [BODY]), ["Unconscious", "Advantage", "AC"], other).detail, "Goblin: Bite at Aria's body (AC 14, unconscious: advantage)");
});

// ---- A feature's healing and temporary hit points (issue #1064, step 2) ----
//
// The dice of a character's own that heal or shield somebody, by a feature,
// a spell, an item or a kit, are a die's sentences (roll-words.ts DIE_WORDS),
// the thirteenth version. This holds the English word for word, what a
// French, a Spanish and a German table read, the version of each, and a
// hidden creature.

const { dicedParts, healedTarget, healingParts, tempHpParts } = await import("../src/lib/roll-parts.ts");
const ARIA_ROLLS = { id: "aria", name: "Aria" };
const BORIN_HEALED = { id: "borin", name: "Borin" };
const SPARKY = { id: "sparky", name: "Sparky" };
const HEALING_POTION = { name: "Potion of Healing" };
const LIGHT = "Healing Light";
const CURE = "Cure Wounds";
const EMPOWERED = "Empowered Healing";

// Each site with the sentence it wrote by hand before, built here as the
// site built it (diceFor: the target is named where it is not the roller),
// and the parts it hands its door now.
const diceForBefore = (what, roller, target) => (target.id === roller.id ? what : `${what} on ${target.name}`);
const HEALING_SITES = [
  ["authored-spend-effects.ts, a feature's healing on its holder", diceForBefore(`${LIGHT}: healing`, ARIA_ROLLS, ARIA_ROLLS), healingParts(LIGHT, healedTarget(ARIA_ROLLS, ARIA_ROLLS))],
  ["authored-spend-effects.ts, a feature's healing on an ally", diceForBefore(`${LIGHT}: healing`, ARIA_ROLLS, BORIN_HEALED), healingParts(LIGHT, healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["authored-heal-area.ts, one roll shared out", `${"Preserve Life"}: healing`, healingParts("Preserve Life", null)],
  ["authored-heal-area.ts, a roll for each creature", diceForBefore(`${"Preserve Life"}: healing`, ARIA_ROLLS, BORIN_HEALED), healingParts("Preserve Life", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["ar-ws-lunar-phenomenon.ts, a phenomenon's healing", diceForBefore(`${"Lunar Phenomenon"}: healing`, ARIA_ROLLS, BORIN_HEALED), healingParts("Lunar Phenomenon", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["mt-mr-spends.ts, a monk's healing hand", diceForBefore(`${"Hand of Healing"}: healing`, ARIA_ROLLS, BORIN_HEALED), healingParts("Hand of Healing", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["heal-after-dra.ts, the Chalice's second healing", diceForBefore("Starry Form (Chalice): healing", ARIA_ROLLS, BORIN_HEALED), healingParts("Starry Form (Chalice)", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["genre-b-cure.ts, a cure's healing", `${"Field Cure"}: healing`, healingParts("Field Cure")],
  ["authored-spend-effects.ts, a feature's temporary hit points", `${"Dark One's Blessing"}: temporary hit points`, tempHpParts("Dark One's Blessing")],
  ["authored-spend-effects.ts, a condition's temporary hit points on an ally", diceForBefore(`${"Inspiring Word"}: temporary hit points`, ARIA_ROLLS, BORIN_HEALED), tempHpParts("Inspiring Word", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["authored-spend-divine.ts, a paladin's temporary hit points", `${"Rebuke the Violent"}: temporary hit points`, tempHpParts("Rebuke the Violent")],
  ["authored-spend-divine-dra.ts, a drinker's temporary hit points", diceForBefore(`${"Restorative Reagents"}: temporary hit points`, ARIA_ROLLS, BORIN_HEALED), tempHpParts("Restorative Reagents", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["authored-turns.ts, temporary hit points as a turn starts", `${"Twilight Sanctuary"}: temporary hit points`, tempHpParts("Twilight Sanctuary")],
  ["genre-a-heals.ts, Extraction", "Extraction: temporary hit points", tempHpParts("Extraction")],
  ["genre-b-post-apocalyptic-spends.ts, a preacher's temporary hit points", `${"Sermon of Ash"}: temporary hit points`, tempHpParts("Sermon of Ash")],
  ["cast-buff.ts, a spell's temporary hit points", diceForBefore(`${"False Life"}: temporary hit points`, ARIA_ROLLS, ARIA_ROLLS), tempHpParts(spellUsed("False Life"), healedTarget(ARIA_ROLLS, ARIA_ROLLS))],
  ["cast-buff.ts, a spell's temporary hit points on another", diceForBefore(`${"False Life"}: temporary hit points`, ARIA_ROLLS, BORIN_HEALED), tempHpParts(spellUsed("False Life"), healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["cast-buff.ts, a variant's temporary hit points", diceForBefore(`${"Bear's Endurance"}: temporary hit points`, ARIA_ROLLS, BORIN_HEALED), tempHpParts("Bear's Endurance", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["cast-buff.ts, a feast's hit point maximum", `${"Heroes' Feast"}: ${"Borin"}'s hit point maximum`, dieParts(dieSaid("hp_maximum", { from: spellUsed("Heroes' Feast"), of: sheetTarget(BORIN_HEALED) }))],
  ["mt-species-spends.ts, Shifting", `${"Aria"}: Shifting (${"beasthide"}) temporary hit points`, dieParts(dieSaid("temporary_hp_of", { from: featureUsed(`Shifting (${"beasthide"})`) }), sheetTarget(ARIA_ROLLS))],
  ["authored-turns.ts, hit points regained as a turn starts", `${"Survivor"}: hit points regained`, dieParts(dieSaid("regained", { from: featureUsed("Survivor") }))],
  ["heal-spell.ts, a healing spell's dice", `${CURE} on ${"Borin"} (${"1d8+3"})`, dicedParts(spellUsed(CURE), "1d8+3", sheetTarget(BORIN_HEALED))],
  ["heal-spell.ts, a healing spell on its caster", `${CURE} on ${"Aria"} (${"1d8-1"})`, dicedParts(spellUsed(CURE), "1d8-1", sheetTarget(ARIA_ROLLS))],
  ["ar-ws-empowered-healing.ts, a record that kept no spell", `${EMPOWERED}: ${"healing"} on ${"Borin"} (${"2d8"})`, dieParts(dieSaid("healing_dice_on", { from: featureUsed(EMPOWERED), dice: "2d8" }), null, [sheetTarget(BORIN_HEALED)])],
  ["resource-tools.ts, a potion drunk", `${diceForBefore(HEALING_POTION.name, ARIA_ROLLS, ARIA_ROLLS)} (${"2d4+2"})`, dicedParts(itemUsed(HEALING_POTION), "2d4+2", healedTarget(ARIA_ROLLS, ARIA_ROLLS))],
  ["resource-tools.ts, a potion poured for another", `${diceForBefore(HEALING_POTION.name, ARIA_ROLLS, BORIN_HEALED)} (${"2d4+2"})`, dicedParts(itemUsed(HEALING_POTION), "2d4+2", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["resource-tools.ts, a pool that heals its holder", `${"Second Wind"} (${"1d10+4"})`, dicedParts(featureUsed("Second Wind"), "1d10+4")],
  ["resource-tools.ts, a pool that heals another", `${diceForBefore("Healing Hands", ARIA_ROLLS, BORIN_HEALED)} (${"2d4"})`, dicedParts(featureUsed("Healing Hands"), "2d4", healedTarget(ARIA_ROLLS, BORIN_HEALED))],
  ["resource-tools.ts, a pool's temporary hit points", `${diceForBefore(`${"Fighting Spirit"} (temporary HP)`, ARIA_ROLLS, ARIA_ROLLS)} (${"5"})`, dicedParts(featureUsed("Fighting Spirit"), "5", healedTarget(ARIA_ROLLS, ARIA_ROLLS), { temporary: true })],
  ["resource-tools.ts, a pool's temporary hit points on another", `${diceForBefore(`${"Chef"} (temporary HP)`, ARIA_ROLLS, BORIN_HEALED)} (${"1d8"})`, dicedParts(featureUsed("Chef"), "1d8", healedTarget(ARIA_ROLLS, BORIN_HEALED), { temporary: true })],
  ["resource-tools.ts, the long rests a use stays gone", `${`${"Divine Intervention"}: long rests until it returns`} (${"2d4"})`, dieParts(dieSaid("rests_until_returns", { from: featureUsed("Divine Intervention"), dice: "2d4" }))],
  ["mutations.ts, Combat Wild Shape", `${"Combat Wild Shape"} (${`${2}d8`})`, dicedParts(featureUsed("Combat Wild Shape"), `${2}d8`)],
  ["stabilize.ts, the Healer feat's kit", `Healer: a healer's kit use on ${"Borin"} (1d6 + 4 + ${5} Hit Dice)`, dieParts(dieSaid("healers_kit", { at: 5 }), null, [sheetTarget(BORIN_HEALED)])],
  ["ultimate-mercy.ts, a hand on another", diceForBefore(`${"Aria"}: Hand of Ultimate Mercy`, ARIA_ROLLS, BORIN_HEALED), dieParts(dieSaid("on_target", { from: featureUsed("Hand of Ultimate Mercy") }), sheetTarget(ARIA_ROLLS), [healedTarget(ARIA_ROLLS, BORIN_HEALED)])],
  ["ultimate-mercy.ts, a hand on the monk", diceForBefore(`${"Aria"}: Hand of Ultimate Mercy`, ARIA_ROLLS, ARIA_ROLLS), dieParts(dieSaid("plain", { from: featureUsed("Hand of Ultimate Mercy") }), sheetTarget(ARIA_ROLLS))],
  ["maneuver-uses.ts, Rally", `${"Aria"}: Rally`, dieParts(dieSaid("plain", { from: featureUsed("Rally") }), sheetTarget(ARIA_ROLLS))],
  ["genre-a-cyberpunk-drones.ts, a drone mends itself", `Self-Repair Protocol: ${"Sparky"} regains`, dieParts(dieSaid("owner_regains", { from: featureUsed("Self-Repair Protocol"), of: sheetTarget(SPARKY) }))],
  ["genre-a-dark-fantasy-vitals.ts, Triage", `Triage: hit points ${"Borin"} wakes with (1d4)`, dieParts(dieSaid("wakes_with", { from: featureUsed("Triage"), of: sheetTarget(BORIN_HEALED), dice: "1d4" }))],
  ["genre-b-mystery-rest.ts, Talking Cure", `${"Borin"}: Talking Cure (a hit die)`, dieParts(dieSaid("a_hit_die", { from: featureUsed("Talking Cure") }), sheetTarget(BORIN_HEALED))],
  ["genre-cc-a-turns.ts, Garden of Grief", `Garden of Grief: ${"Borin"}'s hit points regained`, dieParts(dieSaid("owner_regained", { from: featureUsed("Garden of Grief"), of: sheetTarget(BORIN_HEALED) }))],
];
const healingSite = (site) => HEALING_SITES.find(([name]) => name === site);

// One site's English is not what it wrote before: Empowered Healing named
// itself in front of the spell whose dice it rolls again, and names itself
// after the roll now, as a feature that has an attack rolled again does.
const EMPOWERED_BEFORE = `${EMPOWERED}: ${CURE} on ${"Borin"} (${"2d8"})`;
const EMPOWERED_NOW = dicedParts(spellUsed(CURE), "2d8", sheetTarget(BORIN_HEALED), { by: EMPOWERED });

test("a feature's healing and temporary hit points store the sentence their site wrote by hand before, word for word", () => {
  assert.equal(new Set(HEALING_SITES.map(([site]) => site)).size, HEALING_SITES.length);
  for (const [site, before, parts] of HEALING_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    const roll = { kind: "custom", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // The one difference: the feature after the roll, where it stood in front.
  assert.equal(EMPOWERED_BEFORE, "Empowered Healing: Cure Wounds on Borin (2d8)");
  assert.equal(rollSentence({ parts: EMPOWERED_NOW }), "Cure Wounds on Borin (2d8) (Empowered Healing)");
  // Dice the player rolled at the table are marked after the words, as they
  // were after the sentence.
  assert.equal(rollSentence({ parts: { ...healingSite("heal-spell.ts, a healing spell's dice")[2], physical: true } }), `${CURE} on Borin (1d8+3) ${PHYSICAL}`);
  assert.equal(rollSentence({ parts: { ...healingSite("authored-spend-effects.ts, a feature's healing on an ally")[2], physical: true } }), `${LIGHT}: healing on Borin ${PHYSICAL}`);
});

test("a healing die is the thirteenth version of the words, and one that says nothing new the ninth", () => {
  assert.deepEqual([TURNED_DICE_VERSION, HEALING_DICE_VERSION], [12, 13]);
  const added = ["healing", "healing_on", "healing_dice_on", "temporary_hp", "temporary_hp_on", "temporary_hp_of", "regained", "on_target", "dice_after", "dice_after_on", "temporary_dice", "temporary_dice_on", "rests_until_returns", "hp_maximum", "owner_regains", "owner_regained", "wakes_with", "a_hit_die", "healers_kit"];
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isHealingDie({ say: id })), added);
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isHealingDie({ say: id }) && (isFeatureDie({ say: id }) || isTurnedDie({ say: id }))), []);
  const said = new Set([...HEALING_SITES.map(([, , parts]) => parts.die.say), EMPOWERED_NOW.die.say]);
  assert.deepEqual(added.filter((id) => !said.has(id)), []);
  for (const [site, before, parts] of [...HEALING_SITES, ["Empowered Healing", EMPOWERED_BEFORE, EMPOWERED_NOW]]) {
    assert.equal(makesWords(parts), true, site);
    assert.equal(parts.worded, parts.die.say === "plain" ? DICE_WORDS_VERSION : HEALING_DICE_VERSION, site);
    assert.equal(parts.aim, undefined, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollAbility(stored), null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
  }
  // Whom the dice are for is named where it is not their roller.
  assert.equal(healedTarget(ARIA_ROLLS, ARIA_ROLLS), null);
  assert.deepEqual(healedTarget(ARIA_ROLLS, BORIN_HEALED), { kind: "sheet", id: "borin", name: "Borin" });
  assert.deepEqual(healingParts(LIGHT, healedTarget(ARIA_ROLLS, BORIN_HEALED)), { die: { say: "healing_on", from: { kind: "feature", name: LIGHT } }, targets: [{ kind: "sheet", id: "borin", name: "Borin" }], worded: HEALING_DICE_VERSION });
  assert.deepEqual(tempHpParts(spellUsed("False Life")), { die: { say: "temporary_hp", from: { kind: "spell", key: "false life", name: "False Life" } }, worded: HEALING_DICE_VERSION });
  assert.deepEqual(EMPOWERED_NOW, { die: { say: "dice_after_on", from: { kind: "spell", key: "cure wounds", name: CURE }, dice: "2d8" }, targets: [{ kind: "sheet", id: "borin", name: "Borin" }], notes: [{ typed: EMPOWERED }], worded: HEALING_DICE_VERSION });
  // A build that does not know the thirteenth version shows such a roll by
  // its stored sentence, as it did before these moved.
  const cure = healingSite("heal-spell.ts, a healing spell's dice");
  const later = { ...cure[2], worded: GM_DICE_VERSION + 1 };
  assert.equal(makesWords(later), false);
  assert.equal(rollChronicleLead(fr, { kind: "custom", detail: cure[1], attacker: null, parts: later }, undefined), rollChronicleLead(fr, { kind: "custom", detail: cure[1], attacker: null }, undefined));
  const light = healingSite("authored-spend-effects.ts, a feature's healing on an ally");
  assert.equal(rollChronicleLead(fr, { kind: "custom", detail: light[1], attacker: null, parts: { ...light[2], worded: GM_DICE_VERSION + 1 } }, undefined), rollChronicleLead(fr, { kind: "custom", detail: light[1], attacker: null }, undefined));
  // The words a seat is sent keep each creature by its name and no id.
  assert.deepEqual(wordParts(cure[2]), { targets: [{ kind: "sheet", name: "Borin" }], die: { say: "dice_after_on", from: { kind: "spell", key: "cure wounds", name: CURE }, dice: "1d8+3" }, worded: HEALING_DICE_VERSION });
});

// What a French, a Spanish and a German table read of each row.
const HEALING_READ = {
  "authored-spend-effects.ts, a feature's healing on its holder": ["Healing Light : soins","Healing Light: curación","Healing Light: Heilung"],
  "authored-spend-effects.ts, a feature's healing on an ally": ["Healing Light : soins sur Borin","Healing Light: curación sobre Borin","Healing Light: Heilung auf Borin"],
  "authored-heal-area.ts, one roll shared out": ["Preserve Life : soins","Preserve Life: curación","Preserve Life: Heilung"],
  "authored-heal-area.ts, a roll for each creature": ["Preserve Life : soins sur Borin","Preserve Life: curación sobre Borin","Preserve Life: Heilung auf Borin"],
  "ar-ws-lunar-phenomenon.ts, a phenomenon's healing": ["Lunar Phenomenon : soins sur Borin","Lunar Phenomenon: curación sobre Borin","Lunar Phenomenon: Heilung auf Borin"],
  "mt-mr-spends.ts, a monk's healing hand": ["Hand of Healing : soins sur Borin","Hand of Healing: curación sobre Borin","Hand of Healing: Heilung auf Borin"],
  "heal-after-dra.ts, the Chalice's second healing": ["Starry Form (Chalice) : soins sur Borin","Starry Form (Chalice): curación sobre Borin","Starry Form (Chalice): Heilung auf Borin"],
  "genre-b-cure.ts, a cure's healing": ["Field Cure : soins","Field Cure: curación","Field Cure: Heilung"],
  "authored-spend-effects.ts, a feature's temporary hit points": ["Dark One's Blessing : points de vie temporaires","Dark One's Blessing: puntos de golpe temporales","Dark One's Blessing: temporäre Trefferpunkte"],
  "authored-spend-effects.ts, a condition's temporary hit points on an ally": ["Inspiring Word : points de vie temporaires sur Borin","Inspiring Word: puntos de golpe temporales sobre Borin","Inspiring Word: temporäre Trefferpunkte auf Borin"],
  "authored-spend-divine.ts, a paladin's temporary hit points": ["Rebuke the Violent : points de vie temporaires","Rebuke the Violent: puntos de golpe temporales","Rebuke the Violent: temporäre Trefferpunkte"],
  "authored-spend-divine-dra.ts, a drinker's temporary hit points": ["Restorative Reagents : points de vie temporaires sur Borin","Restorative Reagents: puntos de golpe temporales sobre Borin","Restorative Reagents: temporäre Trefferpunkte auf Borin"],
  "authored-turns.ts, temporary hit points as a turn starts": ["Twilight Sanctuary : points de vie temporaires","Twilight Sanctuary: puntos de golpe temporales","Twilight Sanctuary: temporäre Trefferpunkte"],
  "genre-a-heals.ts, Extraction": ["Extraction : points de vie temporaires","Extraction: puntos de golpe temporales","Extraction: temporäre Trefferpunkte"],
  "genre-b-post-apocalyptic-spends.ts, a preacher's temporary hit points": ["Sermon of Ash : points de vie temporaires","Sermon of Ash: puntos de golpe temporales","Sermon of Ash: temporäre Trefferpunkte"],
  "cast-buff.ts, a spell's temporary hit points": ["Simulacre de vie : points de vie temporaires","False Life: puntos de golpe temporales","False Life: temporäre Trefferpunkte"],
  "cast-buff.ts, a spell's temporary hit points on another": ["Simulacre de vie : points de vie temporaires sur Borin","False Life: puntos de golpe temporales sobre Borin","False Life: temporäre Trefferpunkte auf Borin"],
  "cast-buff.ts, a variant's temporary hit points": ["Bear's Endurance : points de vie temporaires sur Borin","Bear's Endurance: puntos de golpe temporales sobre Borin","Bear's Endurance: temporäre Trefferpunkte auf Borin"],
  "cast-buff.ts, a feast's hit point maximum": ["Festin des héros : maximum de points de vie de Borin","Heroes' Feast: máximo de puntos de golpe de Borin","Heroes' Feast: Trefferpunktemaximum von Borin"],
  "mt-species-spends.ts, Shifting": ["Aria : Shifting (beasthide), points de vie temporaires","Aria: Shifting (beasthide), puntos de golpe temporales","Aria: Shifting (beasthide), temporäre Trefferpunkte"],
  "authored-turns.ts, hit points regained as a turn starts": ["Survivor : points de vie récupérés","Survivor: puntos de golpe recuperados","Survivor: zurückgewonnene Trefferpunkte"],
  "heal-spell.ts, a healing spell's dice": ["Soins sur Borin (1d8+3)","Cure Wounds sobre Borin (1d8+3)","Cure Wounds auf Borin (1d8+3)"],
  "heal-spell.ts, a healing spell on its caster": ["Soins sur Aria (1d8-1)","Cure Wounds sobre Aria (1d8-1)","Cure Wounds auf Aria (1d8-1)"],
  "ar-ws-empowered-healing.ts, a record that kept no spell": ["Empowered Healing : soins sur Borin (2d8)","Empowered Healing: curación sobre Borin (2d8)","Empowered Healing: Heilung auf Borin (2d8)"],
  "resource-tools.ts, a potion drunk": ["Potion de guérison (2d4+2)","Potion of Healing (2d4+2)","Heiltrank (2d4+2)"],
  "resource-tools.ts, a potion poured for another": ["Potion de guérison sur Borin (2d4+2)","Potion of Healing sobre Borin (2d4+2)","Heiltrank auf Borin (2d4+2)"],
  "resource-tools.ts, a pool that heals its holder": ["Second Wind (1d10+4)","Second Wind (1d10+4)","Second Wind (1d10+4)"],
  "resource-tools.ts, a pool that heals another": ["Healing Hands sur Borin (2d4)","Healing Hands sobre Borin (2d4)","Healing Hands auf Borin (2d4)"],
  "resource-tools.ts, a pool's temporary hit points": ["Fighting Spirit (PV temporaires) (5)","Fighting Spirit (PG temporales) (5)","Fighting Spirit (temporäre TP) (5)"],
  "resource-tools.ts, a pool's temporary hit points on another": ["Chef (PV temporaires) sur Borin (1d8)","Chef (PG temporales) sobre Borin (1d8)","Chef (temporäre TP) auf Borin (1d8)"],
  "resource-tools.ts, the long rests a use stays gone": ["Divine Intervention : repos longs avant son retour (2d4)","Divine Intervention: descansos largos hasta que vuelva (2d4)","Divine Intervention: lange Rasten bis zur Rückkehr (2d4)"],
  "mutations.ts, Combat Wild Shape": ["Combat Wild Shape (2d8)","Combat Wild Shape (2d8)","Combat Wild Shape (2d8)"],
  "stabilize.ts, the Healer feat's kit": ["Soigneur : une utilisation de trousse de soins sur Borin (1d6 + 4 + 5 dés de vie)","Sanador: un uso de kit de sanador sobre Borin (1d6 + 4 + 5 Dados de Golpe)","Heiler: eine Anwendung eines Heilersets auf Borin (1d6 + 4 + 5 Trefferwürfel)"],
  "ultimate-mercy.ts, a hand on another": ["Aria : Hand of Ultimate Mercy sur Borin","Aria: Hand of Ultimate Mercy sobre Borin","Aria: Hand of Ultimate Mercy auf Borin"],
  "ultimate-mercy.ts, a hand on the monk": ["Aria : Hand of Ultimate Mercy","Aria: Hand of Ultimate Mercy","Aria: Hand of Ultimate Mercy"],
  "maneuver-uses.ts, Rally": ["Aria : Rally","Aria: Rally","Aria: Rally"],
  "genre-a-cyberpunk-drones.ts, a drone mends itself": ["Self-Repair Protocol : Sparky récupère","Self-Repair Protocol: Sparky recupera","Self-Repair Protocol: Sparky gewinnt zurück"],
  "genre-a-dark-fantasy-vitals.ts, Triage": ["Triage : points de vie de Borin au réveil (1d4)","Triage: puntos de golpe con los que despierta Borin (1d4)","Triage: Trefferpunkte, mit denen Borin erwacht (1d4)"],
  "genre-b-mystery-rest.ts, Talking Cure": ["Borin : Talking Cure (un dé de vie)","Borin: Talking Cure (un Dado de Golpe)","Borin: Talking Cure (ein Trefferwürfel)"],
  "genre-cc-a-turns.ts, Garden of Grief": ["Garden of Grief : points de vie récupérés par Borin","Garden of Grief: puntos de golpe recuperados por Borin","Garden of Grief: von Borin zurückgewonnene Trefferpunkte"],
};

test("a French, a Spanish and a German table read a healing die in their language, each row of them", () => {
  assert.deepEqual(Object.keys(HEALING_READ).sort(), HEALING_SITES.map(([site]) => site).sort());
  for (const [site, , parts] of HEALING_SITES) {
    const [french, spanish, german] = HEALING_READ[site];
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    assert.equal(rollWords(de, parts), german, site);
  }
  assert.equal(rollWords(fr, EMPOWERED_NOW), "Soins sur Borin (2d8) (Empowered Healing)");
});

test("every sentence added with a feature's healing has its line in French, in Spanish and in German", () => {
  const catalogs = Object.fromEntries(["fr", "es", "de"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8")).messages]));
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  const words = Object.entries(DIE_WORDS).filter(([id]) => isHealingDie({ say: id })).map(([, sentence]) => sentence);
  assert.equal(new Set(words).size, 19);
  // One sentence is its two values and their brackets, the same in every
  // language.
  const WORDLESS = "{source} ({dice})";
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.equal(line === english, english === WORDLESS, `${english}, in ${locale}`);
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a healing die names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", name: "Bandit" };
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: "custom", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // Whom the dice are for, inside the sentence.
  const healed = clean(sent(healingParts(LIGHT, sheetTarget(bandit))));
  assert.equal(healed.detail, "Healing Light: healing on someone unseen");
  assert.deepEqual(healed.parts.targets, [{ kind: "unseen" }]);
  assert.equal(rollWords(fr, healed.parts), "Healing Light : soins sur quelqu’un hors de vue");
  assert.equal(clean(sent(dicedParts(spellUsed(CURE), "1d8+3", sheetTarget(bandit)))).detail, "Cure Wounds on someone unseen (1d8+3)");
  // A creature a sentence names after what heals.
  assert.equal(clean(sent(dieParts(dieSaid("hp_maximum", { from: spellUsed("Heroes' Feast"), of: sheetTarget(bandit) })))).detail, "Heroes' Feast: someone unseen's hit point maximum");
  assert.equal(clean(sent(dieParts(dieSaid("wakes_with", { from: featureUsed("Triage"), of: sheetTarget(bandit), dice: "1d4" })))).detail, "Triage: hit points someone unseen wakes with (1d4)");
  // Its roller, in front.
  assert.equal(clean(sent(dieParts(dieSaid("a_hit_die", { from: featureUsed("Talking Cure") }), sheetTarget(bandit)))).detail, "Someone unseen: Talking Cure (a hit die)");
  // A feature named for a hidden creature is read as any text is, and keeps
  // its capital where it opens the words.
  assert.equal(clean(sent(tempHpParts("Bandit's Blessing"))).detail, "Someone unseen's Blessing: temporary hit points");
  assert.equal(clean(sent(dieParts(dieSaid("owner_regained", { from: featureUsed("Bandit Garden"), of: sheetTarget(BORIN_HEALED) })))).detail, "Someone unseen Garden: Borin's hit points regained");
  assert.equal(clean(sent(dicedParts(spellUsed(CURE), "2d8", sheetTarget(BORIN_HEALED), { by: "Bandit's Gift" }))).detail, "Cure Wounds on Borin (2d8) (someone unseen's Gift)");
  // The engine's own words and the dice stay whatever a creature is called.
  const other = new Set(["s-1"]);
  assert.equal(sent(healingParts(LIGHT, sheetTarget(BORIN_HEALED)), ["Healing", "On"], other).detail, "someone unseen Light: healing on Borin".replace("someone unseen", "Someone unseen"));
  assert.equal(sent(dieParts(dieSaid("healers_kit", { at: 5 }), null, [sheetTarget(BORIN_HEALED)]), ["Healer", "Kit", "Hit Dice", "Dice"], other).detail, "Healer: a healer's kit use on Borin (1d6 + 4 + 5 Hit Dice)");
  assert.equal(sent(dicedParts(featureUsed("Second Wind"), "1d10+4"), ["d10", "1d10"], other).detail, "Second Wind (1d10+4)");
});

// ---- A feature's own die (issue #1064, step 2, family five) ----
//
// The dice a class's, a creature's or a spell's feature rolls that are
// neither its damage nor its healing: what a reaction takes off a blow, the
// d20 that decides a wild surge, the die that picks a ray. The ones said by
// the feature alone are the ninth version's "plain"; the rest are a die's
// sentences of their own (roll-words.ts OWN_DICE), the fourteenth version,
// some of which name a second thing beside what they name (the roll's
// `used`). This holds the English word for word, what a French, a Spanish
// and a German table read, the version of each, and a hidden creature.

const { besideParts, echoSaveParts, ownDieParts } = await import("../src/lib/roll-parts.ts");
const SURGE = "Wild Magic Surge";
const RAGE_SURGE = "Wild Surge";
const KRAKEN = { id: "a-kraken", displayName: "Kraken" };
const WIGHT = { id: "a-wight", displayName: "Wight" };

// Each site with the sentence it wrote by hand before, built here as the
// site built it, and the parts it hands its door now.
const OWN_SITES = [
  ["ar-ws-bastion.ts, the ward's dice off a blow", `${"Aria"}: ${"Bastion of Law"} (${3}${"d8"})`, dieParts(dieSaid("dice_after", { from: featureUsed("Bastion of Law"), dice: `${3}${"d8"}` }), sheetTarget(ARIA_ROLLS))],
  ["ar-ws-bombardment.ts, a die that explodes", `${"Spell Bombardment"} (${"Fire Bolt"})`, besideParts(dieParts(dieSaid("beside", { from: featureUsed("Spell Bombardment") })), spellUsed("Fire Bolt"))],
  ["ar-ws-wild-surge.ts, the d20 that decides a surge", `${"Aria"}: ${SURGE} (on a 1 the magic surges)`, dieParts(dieSaid("surges_on_1", { from: featureUsed(SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["ar-ws-wild-surge.ts, the table's die", `${"Aria"}: ${SURGE}, ${"the wild magic table"}`, dieParts(dieSaid("wild_table", { from: featureUsed(SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["ar-ws-wild-surge.ts, an entry's dice", `${"Aria"}: ${SURGE}, ${"Life Force"}`, besideParts(dieParts(dieSaid("part", { from: featureUsed(SURGE) }), sheetTarget(ARIA_ROLLS)), featureUsed("Life Force"))],
  ["ar-ws-word.ts, the rests a book's spells stay gone", `${"Aria"}: One with the Word, long rests the spells stay gone`, dieParts(dieSaid("spells_stay_gone", { from: featureUsed("One with the Word") }), sheetTarget(ARIA_ROLLS))],
  ["authored-mote.ts, a mote's die rolled afresh", "Mote of Potential", ownDieParts("Mote of Potential")],
  ["authored-reactions.ts, what a reaction takes off a blow", `${"Aria"}: ${"Song of Defense"}`, ownDieParts("Song of Defense", sheetTarget(ARIA_ROLLS))],
  ["authored-spend-counters.ts, the level of the slot given back", `${"Font of Inspiration"}: the slot's level`, dieParts(dieSaid("slots_level", { from: featureUsed("Font of Inspiration") }))],
  ["authored-spend-divine-dra.ts, the die that picks an option", `${"Experimental Elixir"}: its effect`, dieParts(dieSaid("its_effect", { from: featureUsed("Experimental Elixir") }))],
  ["combat-actions.ts, a superiority die on a shove", `${"Aria"}: ${"Pushing Attack"}`, ownDieParts("Pushing Attack", sheetTarget(ARIA_ROLLS))],
  ["combat-features.ts, Divine Intervention's d100", `${"Aria"}: Divine Intervention (at or under ${12})`, dieParts(dieSaid("at_or_under", { from: featureUsed("Divine Intervention"), at: 12 }), sheetTarget(ARIA_ROLLS))],
  ["genre-b-post-apocalyptic-beast.ts, how many beasts answer", `${"Call the Wild"}: how many beasts answer (${"2d4"})`, dieParts(dieSaid("beasts_answer", { from: featureUsed("Call the Wild"), dice: "2d4" }))],
  ["jump-move.ts, a leap's die", `${"Aria"}: Mirthful Leaps`, ownDieParts("Mirthful Leaps", sheetTarget(ARIA_ROLLS))],
  ["maneuver-reactions.ts, Parry", `${"Aria"}: Parry`, ownDieParts("Parry", sheetTarget(ARIA_ROLLS))],
  ["mt-fb-arcane-shot.ts, the arrow's own damage", `${"Aria"}: ${`${"Piercing Arrow"}, the arrow`}`, dieParts(dieSaid("the_arrow", { from: featureUsed("Piercing Arrow") }), sheetTarget(ARIA_ROLLS))],
  ["mt-fb-arcane-shot.ts, what the shot adds", `${"Aria"}: ${"Piercing Arrow"}`, dieParts(dieSaid("plain", { from: featureUsed("Piercing Arrow") }), sheetTarget(ARIA_ROLLS))],
  ["mt-fb-echo.ts, an area's save for an echo", `${"Aria"}'s echo: ${"dex".toUpperCase()} save against ${"Fireball"}`, echoSaveParts(sheetTarget(ARIA_ROLLS), "dex", spellUsed("Fireball"))],
  ["mt-fb-echo.ts, the same against a creature's breath", `${"Aria"}'s echo: ${"con".toUpperCase()} save against ${"Poison Breath"}`, echoSaveParts(sheetTarget(ARIA_ROLLS), "con", actionUsed({ name: "Poison Breath" }))],
  ["mt-fb-echo.ts, the same against what nobody named", `${"Aria"}'s echo: ${"dex".toUpperCase()} save against ${"the area"}`, echoSaveParts(sheetTarget(ARIA_ROLLS), "dex", effectUsed("the_area"))],
  ["mt-fb-wild-surge.ts, the table's die", `${"Aria"}: ${"Wild Surge"}`, dieParts(dieSaid("plain", { from: featureUsed(RAGE_SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["mt-fb-wild-surge.ts, the die rolled a second time", `${"Aria"}: ${"Wild Surge (Controlled Surge)"}`, namedAfter(dieParts(dieSaid("plain", { from: featureUsed(RAGE_SURGE) }), sheetTarget(ARIA_ROLLS)), "Controlled Surge")],
  ["mt-fb-wild-surge.ts, shadowy tendrils", `${"Aria"}: ${"Wild Surge, shadowy tendrils"}`, dieParts(dieSaid("shadowy_tendrils", { from: featureUsed(RAGE_SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["mt-fb-wild-surge.ts, the tendrils' temporary hit points", `${"Aria"}: ${"Wild Surge, temporary hit points"}`, dieParts(dieSaid("surge_temporary_hp", { from: featureUsed(RAGE_SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["mt-fb-wild-surge.ts, the spirit's burst", `${"Aria"}: ${"Wild Surge, the spirit's burst"}`, dieParts(dieSaid("spirits_burst", { from: featureUsed(RAGE_SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["mt-fb-wild-surge.ts, a bolt of light", `${"Aria"}: ${"Wild Surge, bolt of light"}`, dieParts(dieSaid("bolt_of_light", { from: featureUsed(RAGE_SURGE) }), sheetTarget(ARIA_ROLLS))],
  ["mt-mr-spends.ts, a blade thrown to teleport", `${"Psychic Teleportation"}: distance`, dieParts(dieSaid("distance", { from: featureUsed("Psychic Teleportation") }))],
  ["orcish-fury.ts, one more weapon die", `${"Aria"}: Orcish Fury, one more weapon die`, dieParts(dieSaid("weapon_die", { from: featureUsed("Orcish Fury") }), sheetTarget(ARIA_ROLLS))],
  ["reaction-counters.ts, Stone's Endurance", `${"Aria"}: Stone's Endurance`, ownDieParts("Stone's Endurance", sheetTarget(ARIA_ROLLS))],
  ["reaction-counters.ts, the levels a book loses", `${"Aria"}: One with the Word`, ownDieParts("One with the Word", sheetTarget(ARIA_ROLLS))],
  ["reaction-counters.ts, Warding Maneuver", `${"Aria"}: Warding Maneuver`, ownDieParts("Warding Maneuver", sheetTarget(ARIA_ROLLS))],
  ["reaction-counters.ts, the rests a husk stays spent", `${"Aria"}: Necrotic Husk recharge (long rests)`, dieParts(dieSaid("recharge_rests", { from: featureUsed("Necrotic Husk") }), sheetTarget(ARIA_ROLLS))],
  ["reaction-tools.ts, Deflect Missiles", `${"Aria"}: Deflect Missiles`, ownDieParts("Deflect Missiles", sheetTarget(ARIA_ROLLS))],
  ["reaction-tools.ts, Cutting Words", `${"Aria"}: Cutting Words`, ownDieParts("Cutting Words", sheetTarget(ARIA_ROLLS))],
  ["spirit-tales.ts, the die rolled on the tales", `${"Aria"}: Tales from Beyond`, ownDieParts("Tales from Beyond", sheetTarget(ARIA_ROLLS))],
  ["confusion.ts, the die that picks whom a confused creature strikes", `${"Goblin"}: Confusion picks who it attacks`, dieParts(dieSaid("picks_target", { from: spellUsed("Confusion") }), hitterTarget({ kind: "enemy", id: GOBLIN.id, name: GOBLIN.displayName }))],
  ["creature-drain.ts, a score a creature drains from a creature", `${"Wight"}'s ${"Life Drain"}: ${"str".toUpperCase()} drained from ${"Goblin"}`, besideParts(dieParts(dieSaid("drained_from", { from: actionUsed({ name: "Life Drain" }), of: foeTarget(WIGHT) }), null, [foeTarget(GOBLIN)]), abilityUsed("str"))],
  ["enemy-hit.ts, a score a creature drains from a character", `${"Wight"}'s ${"Life Drain"}: ${"str".toUpperCase()} drained from ${"Aria"}`, besideParts(dieParts(dieSaid("drained_from", { from: actionUsed({ name: "Life Drain" }), of: foeTarget(WIGHT) }), null, [sheetTarget(ARIA_ROLLS)]), abilityUsed("str"))],
  ["enemy-spell-pool.ts, the pool a creature's spell rolls", `${"Sleep"}: hit points it can affect`, dieParts(dieSaid("can_affect", { from: actionUsed({ name: "Sleep" }) }))],
  ["spell-pool.ts, the pool a character's spell rolls", `${"Sleep"}: hit points it can affect`, dieParts(dieSaid("can_affect", { from: spellUsed("Sleep") }))],
  ["legendary-play.ts, the way a kraken flings", `${"Kraken"}: Fling's direction`, dieParts(dieSaid("direction", { from: actionUsed({ name: "Fling" }) }), foeTarget(KRAKEN))],
  ["legendary-play.ts, a creature thrown into a wall", `${"Aria"}: thrown into ${"a solid surface"}`, dieParts(dieSaid("thrown_into_surface"), sheetTarget(ARIA_ROLLS))],
  ["legendary-play.ts, a creature thrown into another", `${"Goblin"}: thrown into ${"a creature"}`, dieParts(dieSaid("thrown_into_creature"), foeTarget(GOBLIN))],
  ["legendary-play.ts, what a legendary action drains", `${"Kraken"}: ${"Psychic Drain"}`, ownDieParts(actionUsed({ name: "Psychic Drain" }), foeTarget(KRAKEN))],
  ["legendary-steps.ts, what a legendary action heals", `${"Kraken"}: ${"Bite"}`, ownDieParts(actionUsed({ name: "Bite" }), foeTarget(KRAKEN))],
  ["legendary-tools.ts, the d6 that gives an action back", `${"Kraken"}: recharge`, dieParts(dieSaid("recharge"), foeTarget(KRAKEN))],
  ["prismatic.ts, the ray that strikes a creature", `Prismatic Spray: the ray that strikes ${"Goblin"}`, dieParts(dieSaid("ray_strikes", { from: spellUsed("Prismatic Spray") }), null, [foeTarget(GOBLIN)])],
  ["slow-cast.ts, Slow's d20 for a cast", `Slow: ${"Aria"} casts ${"Fireball"} (11 or higher and it waits for their next turn)`, besideParts(dieParts(dieSaid("slow_cast", { from: spellUsed("Slow"), of: sheetTarget(ARIA_ROLLS) })), spellUsed("Fireball"))],
  ["spell-aura.ts, a confused creature's d10", `${"Goblin"}: Confusion`, ownDieParts(spellUsed("Confusion"), hitterTarget({ kind: "enemy", id: GOBLIN.id, name: GOBLIN.displayName }))],
  ["spell-aura.ts, a confused character's d10", `${"Aria"}: Confusion`, ownDieParts(spellUsed("Confusion"), hitterTarget({ kind: "sheet", id: "aria", name: "Aria" }))],
  ["spell-defenses.ts, Mirror Image's d20", `Mirror Image (${8} or higher turns the attack)`, dieParts(dieSaid("turns_attack", { from: spellUsed("Mirror Image"), at: 8 }))],
  ["spell-planes.ts, Blink's d20", "Blink (11 or higher: to the Ethereal Plane)", dieParts(dieSaid("to_ethereal", { from: spellUsed("Blink") }))],
];
const ownSite = (site) => OWN_SITES.find(([name]) => name === site);

// One site's English is not what it wrote before: the reroll of a check named
// the earlier check's whole sentence after itself, and says the check by its
// id now, as every other feature that rolls a check again does.
const FINAL_CHAPTER_BEFORE = `${"The Final Chapter"} reroll: ${"Aria: Athletics to shove Goblin: athletics"}`;
const FINAL_CHAPTER_NOW = characterCheck({ skill: "athletics" }, checkSaid("rerolled", { from: featureUsed("The Final Chapter") }));

test("a feature's own die stores the sentence its site wrote by hand before, word for word", () => {
  assert.equal(new Set(OWN_SITES.map(([site]) => site)).size, OWN_SITES.length);
  for (const [site, before, parts] of OWN_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    const roll = { kind: "custom", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // The one difference: the check by its id, where the earlier sentence stood.
  assert.equal(FINAL_CHAPTER_BEFORE, "The Final Chapter reroll: Aria: Athletics to shove Goblin: athletics");
  assert.equal(rollSentence({ parts: FINAL_CHAPTER_NOW }), "The Final Chapter reroll: athletics");
  // Dice the player rolled at the table are marked after the words.
  assert.equal(rollSentence({ parts: { ...ownSite("jump-move.ts, a leap's die")[2], physical: true } }), `Aria: Mirthful Leaps ${PHYSICAL}`);
  assert.equal(rollSentence({ parts: { ...ownSite("orcish-fury.ts, one more weapon die")[2], physical: true } }), `Aria: Orcish Fury, one more weapon die ${PHYSICAL}`);
});

const OWN_IDS = ["beside", "surges_on_1", "wild_table", "part", "shadowy_tendrils", "surge_temporary_hp", "spirits_burst", "bolt_of_light", "spells_stay_gone", "recharge_rests", "slots_level", "its_effect", "distance", "at_or_under", "beasts_answer", "the_arrow", "weapon_die", "echo_save", "drained_from", "direction", "thrown_into_surface", "thrown_into_creature", "recharge", "picks_target", "can_affect", "ray_strikes", "slow_cast", "turns_attack", "to_ethereal"];

test("a feature's own die is the fourteenth version of the words, and one that says nothing new the version that has its words", () => {
  assert.deepEqual([HEALING_DICE_VERSION, OWN_DICE_VERSION], [13, 14]);
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isOwnDie({ say: id })), OWN_IDS);
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isOwnDie({ say: id }) && (isFeatureDie({ say: id }) || isTurnedDie({ say: id }) || isHealingDie({ say: id }))), []);
  const said = new Set(OWN_SITES.map(([, , parts]) => parts.die.say));
  assert.deepEqual(OWN_IDS.filter((id) => !said.has(id)), []);
  const EARLIER = { plain: DICE_WORDS_VERSION, dice_after: HEALING_DICE_VERSION };
  for (const [site, before, parts] of OWN_SITES) {
    assert.equal(makesWords(parts), true, site);
    assert.equal(parts.worded, EARLIER[parts.die.say] ?? OWN_DICE_VERSION, site);
    assert.equal(parts.aim, undefined, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
    // A second thing beside the die is stored as what the roll was made
    // with, and is never one of the earlier versions' sentences.
    assert.equal(Boolean(parts.used), ["beside", "part", "echo_save", "drained_from", "slow_cast"].includes(parts.die.say), site);
  }
  // The builders: a feature by its name, a spell or a creature's action as
  // its site says it, and the roller in front where one is handed.
  assert.deepEqual(ownDieParts("Parry", sheetTarget(ARIA_ROLLS)), { die: { say: "plain", from: { kind: "feature", name: "Parry" }, who: { kind: "sheet", id: "aria", name: "Aria" } }, worded: DICE_WORDS_VERSION });
  assert.deepEqual(ownDieParts(spellUsed("Confusion")), { die: { say: "plain", from: { kind: "spell", key: "confusion", name: "Confusion" } }, worded: DICE_WORDS_VERSION });
  assert.deepEqual(besideParts(dieParts(dieSaid("beside", { from: featureUsed("Spell Bombardment") })), spellUsed("Fire Bolt")), { die: { say: "beside", from: { kind: "feature", name: "Spell Bombardment" } }, used: { kind: "spell", key: "fire bolt", name: "Fire Bolt" }, worded: OWN_DICE_VERSION });
  assert.deepEqual(echoSaveParts(sheetTarget(ARIA_ROLLS), "dex", spellUsed("Fireball")), { die: { say: "echo_save", from: { kind: "spell", key: "fireball", name: "Fireball" }, of: { kind: "sheet", id: "aria", name: "Aria" } }, used: { kind: "ability", key: "dex", name: "Dexterity" }, worded: OWN_DICE_VERSION });
  // The ability a die names beside it is nothing a rule reads back, which a
  // test of its own holds below.
  assert.equal(rollAbility({ detail: "", parts: ownSite("mt-fb-echo.ts, an area's save for an echo")[2] }), null);
  // A build that does not know the fourteenth version shows such a roll by
  // its stored sentence, as it did before these moved.
  for (const site of ["ar-ws-wild-surge.ts, the d20 that decides a surge", "slow-cast.ts, Slow's d20 for a cast", "enemy-hit.ts, a score a creature drains from a character"]) {
    const [, before, parts] = ownSite(site);
    const later = { ...parts, worded: GM_DICE_VERSION + 1 };
    assert.equal(makesWords(later), false, site);
    assert.equal(rollChronicleLead(fr, { kind: "custom", detail: before, attacker: null, parts: later }, undefined), rollChronicleLead(fr, { kind: "custom", detail: before, attacker: null }, undefined), site);
  }
  // The words a seat is sent keep each creature by its name and no id, and
  // what the die names beside it.
  assert.deepEqual(wordParts(ownSite("enemy-hit.ts, a score a creature drains from a character")[2]), {
    used: { kind: "ability", key: "str", name: "Strength" },
    targets: [{ kind: "sheet", name: "Aria" }],
    die: { say: "drained_from", from: { kind: "action", name: "Life Drain" }, of: { kind: "enemy", name: "Wight" } },
    worded: OWN_DICE_VERSION,
  });
});

// What a French, a Spanish and a German table read of each row.
const OWN_READ = {
  "ar-ws-bastion.ts, the ward's dice off a blow": ["Aria : Bastion of Law (3d8)","Aria: Bastion of Law (3d8)","Aria: Bastion of Law (3d8)"],
  "ar-ws-bombardment.ts, a die that explodes": ["Spell Bombardment (Trait de feu)","Spell Bombardment (Fire Bolt)","Spell Bombardment (Fire Bolt)"],
  "ar-ws-wild-surge.ts, the d20 that decides a surge": ["Aria : Wild Magic Surge (sur un 1, la magie déferle)","Aria: Wild Magic Surge (con un 1, la magia se desata)","Aria: Wild Magic Surge (bei einer 1 bricht die Magie aus)"],
  "ar-ws-wild-surge.ts, the table's die": ["Aria : Wild Magic Surge, la table de magie sauvage","Aria: Wild Magic Surge, la tabla de magia salvaje","Aria: Wild Magic Surge, die Tabelle der wilden Magie"],
  "ar-ws-wild-surge.ts, an entry's dice": ["Aria : Wild Magic Surge, Life Force","Aria: Wild Magic Surge, Life Force","Aria: Wild Magic Surge, Life Force"],
  "ar-ws-word.ts, the rests a book's spells stay gone": ["Aria : One with the Word, repos longs sans les sorts","Aria: One with the Word, descansos largos sin los conjuros","Aria: One with the Word, lange Rasten ohne die Zauber"],
  "authored-mote.ts, a mote's die rolled afresh": ["Mote of Potential","Mote of Potential","Mote of Potential"],
  "authored-reactions.ts, what a reaction takes off a blow": ["Aria : Song of Defense","Aria: Song of Defense","Aria: Song of Defense"],
  "authored-spend-counters.ts, the level of the slot given back": ["Font of Inspiration : niveau de l’emplacement","Font of Inspiration: nivel del espacio","Font of Inspiration: Grad des Zauberplatzes"],
  "authored-spend-divine-dra.ts, the die that picks an option": ["Experimental Elixir : son effet","Experimental Elixir: su efecto","Experimental Elixir: Wirkung"],
  "combat-actions.ts, a superiority die on a shove": ["Aria : Pushing Attack","Aria: Pushing Attack","Aria: Pushing Attack"],
  "combat-features.ts, Divine Intervention's d100": ["Aria : Divine Intervention (12 ou moins)","Aria: Divine Intervention (12 o menos)","Aria: Divine Intervention (12 oder weniger)"],
  "genre-b-post-apocalyptic-beast.ts, how many beasts answer": ["Call the Wild : nombre de bêtes qui répondent (2d4)","Call the Wild: bestias que responden (2d4)","Call the Wild: Anzahl der Tiere, die kommen (2d4)"],
  "jump-move.ts, a leap's die": ["Aria : Mirthful Leaps","Aria: Mirthful Leaps","Aria: Mirthful Leaps"],
  "maneuver-reactions.ts, Parry": ["Aria : Parry","Aria: Parry","Aria: Parry"],
  "mt-fb-arcane-shot.ts, the arrow's own damage": ["Aria : Piercing Arrow, la flèche","Aria: Piercing Arrow, la flecha","Aria: Piercing Arrow, der Pfeil"],
  "mt-fb-arcane-shot.ts, what the shot adds": ["Aria : Piercing Arrow","Aria: Piercing Arrow","Aria: Piercing Arrow"],
  "mt-fb-echo.ts, an area's save for an echo": ["Écho de Aria : sauvegarde de DEX contre Boule de feu","Eco de Aria: salvación de DES contra Fireball","Echo von Aria: GE-Rettungswurf (Fireball)"],
  "mt-fb-echo.ts, the same against a creature's breath": ["Écho de Aria : sauvegarde de CON contre Poison Breath","Eco de Aria: salvación de CON contra Poison Breath","Echo von Aria: KO-Rettungswurf (Poison Breath)"],
  "mt-fb-echo.ts, the same against what nobody named": ["Écho de Aria : sauvegarde de DEX contre la zone","Eco de Aria: salvación de DES contra el área","Echo von Aria: GE-Rettungswurf (der Bereich)"],
  "mt-fb-wild-surge.ts, the table's die": ["Aria : Wild Surge","Aria: Wild Surge","Aria: Wild Surge"],
  "mt-fb-wild-surge.ts, the die rolled a second time": ["Aria : Wild Surge (Controlled Surge)","Aria: Wild Surge (Controlled Surge)","Aria: Wild Surge (Controlled Surge)"],
  "mt-fb-wild-surge.ts, shadowy tendrils": ["Aria : Wild Surge, vrilles d’ombre","Aria: Wild Surge, zarcillos de sombra","Aria: Wild Surge, Schattenranken"],
  "mt-fb-wild-surge.ts, the tendrils' temporary hit points": ["Aria : Wild Surge, points de vie temporaires","Aria: Wild Surge, puntos de golpe temporales","Aria: Wild Surge, temporäre Trefferpunkte"],
  "mt-fb-wild-surge.ts, the spirit's burst": ["Aria : Wild Surge, l’explosion de l’esprit","Aria: Wild Surge, el estallido del espíritu","Aria: Wild Surge, die Explosion des Geistes"],
  "mt-fb-wild-surge.ts, a bolt of light": ["Aria : Wild Surge, trait de lumière","Aria: Wild Surge, rayo de luz","Aria: Wild Surge, Lichtstrahl"],
  "mt-mr-spends.ts, a blade thrown to teleport": ["Psychic Teleportation : distance","Psychic Teleportation: distancia","Psychic Teleportation: Entfernung"],
  "orcish-fury.ts, one more weapon die": ["Aria : Orcish Fury, un dé d’arme de plus","Aria: Orcish Fury, un dado de arma más","Aria: Orcish Fury, ein weiterer Waffenwürfel"],
  "reaction-counters.ts, Stone's Endurance": ["Aria : Stone's Endurance","Aria: Stone's Endurance","Aria: Stone's Endurance"],
  "reaction-counters.ts, the levels a book loses": ["Aria : One with the Word","Aria: One with the Word","Aria: One with the Word"],
  "reaction-counters.ts, Warding Maneuver": ["Aria : Warding Maneuver","Aria: Warding Maneuver","Aria: Warding Maneuver"],
  "reaction-counters.ts, the rests a husk stays spent": ["Aria : Necrotic Husk, recharge (repos longs)","Aria: Necrotic Husk, recarga (descansos largos)","Aria: Necrotic Husk, Aufladung (lange Rasten)"],
  "reaction-tools.ts, Deflect Missiles": ["Aria : Deflect Missiles","Aria: Deflect Missiles","Aria: Deflect Missiles"],
  "reaction-tools.ts, Cutting Words": ["Aria : Cutting Words","Aria: Cutting Words","Aria: Cutting Words"],
  "spirit-tales.ts, the die rolled on the tales": ["Aria : Tales from Beyond","Aria: Tales from Beyond","Aria: Tales from Beyond"],
  "confusion.ts, the die that picks whom a confused creature strikes": ["Goblin : Confusion choisit sa cible","Goblin: Confusion elige a su objetivo","Goblin: Confusion wählt das Ziel"],
  "creature-drain.ts, a score a creature drains from a creature": ["Absorption de vie de Wight : FOR drainée à Goblin","Life Drain de Wight: FUE drenada a Goblin","Life Drain von Wight: ST von Goblin entzogen"],
  "enemy-hit.ts, a score a creature drains from a character": ["Absorption de vie de Wight : FOR drainée à Aria","Life Drain de Wight: FUE drenada a Aria","Life Drain von Wight: ST von Aria entzogen"],
  "enemy-spell-pool.ts, the pool a creature's spell rolls": ["Sommeil : points de vie affectés","Sleep: puntos de golpe afectados","Schlaf: betroffene Trefferpunkte"],
  "spell-pool.ts, the pool a character's spell rolls": ["Sommeil : points de vie affectés","Sleep: puntos de golpe afectados","Schlaf: betroffene Trefferpunkte"],
  "legendary-play.ts, the way a kraken flings": ["Kraken : direction de Fling","Kraken: dirección de Fling","Kraken: Richtung von Fling"],
  "legendary-play.ts, a creature thrown into a wall": ["Aria : projeté contre une surface solide","Aria: lanzado contra una superficie sólida","Aria: gegen eine feste Fläche geschleudert"],
  "legendary-play.ts, a creature thrown into another": ["Goblin : projeté contre une créature","Goblin: lanzado contra una criatura","Goblin: gegen eine Kreatur geschleudert"],
  "legendary-play.ts, what a legendary action drains": ["Kraken : Psychic Drain","Kraken: Psychic Drain","Kraken: Psychic Drain"],
  "legendary-steps.ts, what a legendary action heals": ["Kraken : Morsure","Kraken: Bite","Kraken: Bite"],
  "legendary-tools.ts, the d6 that gives an action back": ["Kraken : recharge","Kraken: recarga","Kraken: Aufladung"],
  "prismatic.ts, the ray that strikes a creature": ["Embruns prismatiques : rayon qui frappe Goblin","Prismatic Spray: rayo que alcanza a Goblin","Prismatic Spray: Strahl, der Goblin trifft"],
  "slow-cast.ts, Slow's d20 for a cast": ["Lenteur : Aria lance Boule de feu (11 ou plus : le sort attend son prochain tour)","Slow: Aria lanza Fireball (11 o más: el conjuro espera a su próximo turno)","Slow: Aria wirkt Fireball (11 oder mehr: der Zauber wartet bis zum nächsten Zug)"],
  "spell-aura.ts, a confused creature's d10": ["Goblin : Confusion","Goblin: Confusion","Goblin: Confusion"],
  "spell-aura.ts, a confused character's d10": ["Aria : Confusion","Aria: Confusion","Aria: Confusion"],
  "spell-defenses.ts, Mirror Image's d20": ["Image miroir (8 ou plus détourne l’attaque)","Mirror Image (8 o más desvía el ataque)","Mirror Image (8 oder mehr lenkt den Angriff ab)"],
  "spell-planes.ts, Blink's d20": ["Clignotement (11 ou plus : vers le plan éthéré)","Blink (11 o más: al Plano Etéreo)","Blink (11 oder mehr: auf die Ätherebene)"],
};

test("a French, a Spanish and a German table read a feature's own die in their language, each row of them", () => {
  assert.deepEqual(Object.keys(OWN_READ).sort(), OWN_SITES.map(([site]) => site).sort());
  for (const [site, , parts] of OWN_SITES) {
    const [french, spanish, german] = OWN_READ[site];
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    assert.equal(rollWords(de, parts), german, site);
  }
});

test("every sentence added with a feature's own die has its line in French, in Spanish and in German", () => {
  const catalogs = Object.fromEntries(["fr", "es", "de"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8")).messages]));
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  const words = Object.entries(DIE_WORDS).filter(([id]) => isOwnDie({ say: id })).map(([, sentence]) => sentence);
  assert.equal(new Set(words).size, 29);
  // Two sentences are their two values and what joins them, the same in
  // every language, and one word is the same in French.
  const SAME = { "{source} ({used})": ["fr", "es", "de"], "{source}, {used}": ["fr", "es", "de"], recharge: ["fr"] };
  for (const english of words) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.equal(line === english, (SAME[english] ?? []).includes(locale), `${english}, in ${locale}`);
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
});

test("a creature kept from the table that a feature's own die names is \"someone unseen\" to a seat not owed it", () => {
  const hidden = new Set(["bandit-1"]);
  const bandit = { id: "bandit-1", name: "Bandit" };
  const foe = { id: "bandit-1", displayName: "Bandit" };
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: "custom", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // Its roller, in front.
  assert.equal(clean(sent(ownDieParts("Parry", sheetTarget(bandit)))).detail, "Someone unseen: Parry");
  assert.equal(clean(sent(dieParts(dieSaid("recharge"), foeTarget(foe)))).detail, "Someone unseen: recharge");
  // Whom it lands on, inside the sentence.
  const ray = clean(sent(dieParts(dieSaid("ray_strikes", { from: spellUsed("Prismatic Spray") }), null, [foeTarget(foe)])));
  assert.equal(ray.detail, "Prismatic Spray: the ray that strikes someone unseen");
  assert.deepEqual(ray.parts.targets, [{ kind: "unseen" }]);
  assert.equal(rollWords(fr, ray.parts), "Embruns prismatiques : rayon qui frappe quelqu’un hors de vue");
  // Whose a thing is, where that opens the words: with a capital, as the
  // name replaced in the stored sentence had.
  const drained = clean(sent(besideParts(dieParts(dieSaid("drained_from", { from: actionUsed({ name: "Life Drain" }), of: foeTarget(foe) }), null, [sheetTarget(ARIA_ROLLS)]), abilityUsed("str"))));
  assert.equal(drained.detail, "Someone unseen's Life Drain: STR drained from Aria");
  assert.equal(clean(sent(echoSaveParts(sheetTarget(bandit), "dex", spellUsed("Fireball")))).detail, "Someone unseen's echo: DEX save against Fireball");
  // And after other words, in lower case.
  assert.equal(clean(sent(besideParts(dieParts(dieSaid("slow_cast", { from: spellUsed("Slow"), of: sheetTarget(bandit) })), spellUsed("Fireball")))).detail, "Slow: someone unseen casts Fireball (11 or higher and it waits for their next turn)");
  // A second thing named for a hidden creature is read as any text is. It
  // never opens the words, so the replacement is in lower case, and a key
  // made from the name is left out.
  const entry = clean(sent(besideParts(dieParts(dieSaid("part", { from: featureUsed(SURGE) }), sheetTarget(ARIA_ROLLS)), featureUsed("Bandit's Luck"))));
  assert.equal(entry.detail, "Aria: Wild Magic Surge, someone unseen's Luck");
  const rode = clean(sent(besideParts(dieParts(dieSaid("beside", { from: featureUsed("Spell Bombardment") })), spellUsed("Bandit Bolt"))));
  assert.equal(rode.detail, "Spell Bombardment (someone unseen Bolt)");
  assert.equal(rode.parts.used.key, undefined);
  // A feature named for one keeps its capital where it opens the words.
  assert.equal(clean(sent(dieParts(dieSaid("its_effect", { from: featureUsed("Bandit's Elixir") })))).detail, "Someone unseen's Elixir: its effect");
  // The engine's own words, an ability's id and a number stay whatever a
  // creature is called.
  const other = new Set(["s-1"]);
  assert.equal(sent(echoSaveParts(sheetTarget(ARIA_ROLLS), "dex", spellUsed("Fireball")), ["Dex", "Echo", "Save"], other).detail, "Aria's echo: DEX save against Fireball");
  assert.equal(sent(dieParts(dieSaid("turns_attack", { from: spellUsed("Mirror Image"), at: 8 })), ["Higher", "Attack", "8"], other).detail, "Mirror Image (8 or higher turns the attack)");
  assert.equal(sent(dieParts(dieSaid("thrown_into_creature"), sheetTarget(ARIA_ROLLS)), ["Creature", "Thrown"], other).detail, "Aria: thrown into a creature");
});

test("what a die's sentence names beside it is nothing a rule reads back: an ability or a skill there is no ability or skill the roll was made with", () => {
  const stored = (parts, kind = "custom") => ({ kind, detail: rollSentence({ parts }), parts });
  const drained = besideParts(dieParts(dieSaid("drained_from", { from: actionUsed({ name: "Strength Drain" }), of: foeTarget({ id: "e-1", displayName: "Shadow" }) }), null, [sheetTarget(ARIA_ROLLS)]), abilityUsed("str"));
  const echo = echoSaveParts(sheetTarget(ARIA_ROLLS), "dex", spellUsed("Fireball"));
  for (const parts of [drained, echo]) {
    assert.equal(parts.used.kind, "ability");
    // Whatever kind the row was stored as.
    for (const kind of ["custom", "saving_throw", "ability_check"]) {
      assert.equal(rollAbility(stored(parts, kind)), null, `${rollSentence({ parts })} as ${kind}`);
      assert.equal(rollSkill(stored(parts, kind)), null);
    }
  }
  const skilled = besideParts(dieParts(dieSaid("part", { from: featureUsed(SURGE) }), sheetTarget(ARIA_ROLLS)), skillUsed("athletics"));
  assert.equal(skilled.used.kind, "skill");
  assert.equal(rollSkill(stored(skilled, "skill_check")), null);
  // A save, which is made with the ability it names, reads as before.
  assert.equal(rollAbility({ kind: "saving_throw", detail: "DEX save", parts: { used: abilityUsed("dex") } }), "dex");
});

test("a creature kept from the table that owns what a die names takes a capital only where it opens the words: in English, and in no language whose line puts the owner after the thing", () => {
  const hidden = besideParts(dieParts(dieSaid("drained_from", { from: actionUsed({ name: "Life Drain" }), of: unseenTarget() }), null, [sheetTarget(ARIA_ROLLS)]), abilityUsed("str"));
  assert.equal(rollSentence({ parts: hidden }), "Someone unseen's Life Drain: STR drained from Aria");
  for (const reader of [fr, es, de]) {
    const words = rollWords(reader, hidden);
    const unseen = rollWords(reader, { targets: [unseenTarget()], used: actionUsed({ name: "X" }), aim: "vs", worded: 2 }).split(" ").slice(2).join(" ");
    assert.ok(unseen && words.includes(unseen), `${reader.locale}: "${words}" does not say "${unseen}" in lower case`);
    assert.notEqual(words.charAt(0), words.charAt(0).toLocaleLowerCase(), `${reader.locale}: "${words}" opens in lower case`);
  }
  const echo = { ...echoSaveParts(sheetTarget(ARIA_ROLLS), "dex", spellUsed("Fireball")) };
  echo.die = { ...echo.die, of: unseenTarget() };
  assert.equal(rollSentence({ parts: echo }), "Someone unseen's echo: DEX save against Fireball");
});

// ---- The GM's own dice (issue #1064, step 2, family five) ----
//
// The dice the table's own rules roll with no feature behind them: a table
// of the GM's own, the hit die of a level gained, the hit dice of a short
// rest, the hours a stabilized creature waits, whether someone of the story
// agrees, a stranger's reaction, and healing the GM's dice roll. A table by
// its name is the ninth version's "plain", healing the GM named is the first
// version's "X vs Y", and the rest are a die's sentences of their own
// (roll-words.ts GM_DICE), the fifteenth version: one of them says more dice
// after itself (a die's `plus`), and healing nobody named is the engine's
// own "Healing". This holds the English word for word, what a French, a
// Spanish and a German table read, the version of each, and a hidden
// creature.

// What a short rest's dice say after themselves, as hit-dice.ts hands them.
const restPlus = (song, chef, vessel) => [song ? { say: "song_of_rest", dice: song } : null, chef ? { say: "chef", dice: chef } : null, vessel ? { say: "sanctuary_vessel", at: vessel } : null];
const shortRest = (count, song = null, chef = null, vessel = null) => dieParts(dieSaid(count === 1 ? "short_rest_die" : "short_rest_dice", { at: count, plus: restPlus(song, chef, vessel) }));
// The sentence hit-dice.ts wrote by hand before, built as it built it.
const shortRestBefore = (count, song = null, chef = null, vessel = null) => `short rest: ${count} hit ${count === 1 ? "die" : "dice"}${song ? ` + Song of Rest ${song}` : ""}${chef ? ` + Chef ${chef}` : ""}${vessel ? ` + Sanctuary Vessel ${vessel} a die` : ""}`;
// The gate's healing, as ai-gate.ts says it: the model's words for it, cut
// at sixty characters, or the engine's own name where it gave none. It
// lands "on" whom it heals. The site's hand-written sentence said "vs",
// which reads as an attack, and is the one sentence here that was changed
// on purpose (upstream issue #1275).
const { healingOnParts } = await import("../src/lib/roll-parts.ts");
const gateHealing = (reason, onto) => healingOnParts(reason ? namedUsed(reason.slice(0, 60)) : effectUsed("healing"), onto);
const gateHealingBefore = (reason, whom) => `${reason.slice(0, 60) || "Healing"} vs ${whom}`;
const gateHealingSays = (reason, whom) => `${reason.slice(0, 60) || "Healing"} on ${whom}`;

// Each site with the sentence it wrote by hand before, built here as the
// site built it, and the parts it hands its door now.
const GM_SITES = [
  ["roll-tables route, a table of the GM's own", "Wandering Monsters", ownDieParts(namedUsed("Wandering Monsters"))],
  ["sheet route, the hit die of a level gained", `level ${3}: hit die d${10}`, dieParts(dieSaid("level_hit_die", { at: 3, dice: `d${10}` }))],
  ["ai-gate.ts, healing the GM named", gateHealingSays("a healing draught", "Aria"), gateHealing("a healing draught", sheetTarget(ARIA_ROLLS))],
  ["ai-gate.ts, healing nobody named", gateHealingSays("", "Aria"), gateHealing("", sheetTarget(ARIA_ROLLS))],
  ["ai-gate.ts, healing on a pet", gateHealingSays("", "Rex"), gateHealing("", keptTarget("pet", { name: "Rex" }))],
  ["ai-gate.ts, healing on nobody the call names", gateHealingSays("", "the target"), gateHealing("", unnamedTarget())],
  ["death.ts, the hours a stabilized creature waits", `hours until ${"Aria"} regains 1 hit point (1d4)`, dieParts(dieSaid("regains_hp", { of: sheetTarget(ARIA_ROLLS) }))],
  ["hit-dice.ts, one hit die", shortRestBefore(1), shortRest(1)],
  ["hit-dice.ts, several hit dice", shortRestBefore(3), shortRest(3)],
  ["hit-dice.ts, with a bard's song", shortRestBefore(2, "d6"), shortRest(2, "d6")],
  ["hit-dice.ts, with a chef's meal", shortRestBefore(1, null, "d8"), shortRest(1, null, "d8")],
  ["hit-dice.ts, inside a genie's vessel", shortRestBefore(2, null, null, 3), shortRest(2, null, null, 3)],
  ["hit-dice.ts, with all three", shortRestBefore(4, "d8", "d8", 4), shortRest(4, "d8", "d8", 4)],
  ["relationship-tools.ts, whether someone of the story agrees", `${"Mira"}: whether they agree`, dieParts(dieSaid("whether_agree"), npcTarget(MIRA))],
  ["social-tools.ts, a stranger's reaction", `Reaction roll for ${"Mira"}`, dieParts(dieSaid("reaction_roll", { of: npcTarget(MIRA) }))],
];
const gmSite = (site) => GM_SITES.find(([name]) => name === site);

test("the GM's own dice store the sentence their site wrote by hand before, word for word, but for healing, which lands \"on\" whom it heals where the hand-written sentence said \"vs\"", () => {
  assert.equal(new Set(GM_SITES.map(([site]) => site)).size, GM_SITES.length);
  for (const [site, before, parts] of GM_SITES) {
    assert.equal(rollSentence({ parts }), before, site);
    const roll = { kind: "custom", detail: rollSentence({ parts }), attacker: null, parts };
    assert.equal(rollChronicleLead(en, roll, undefined), before, site);
  }
  // Healing's two differences. Its site wrote "vs", as an attack's sentence
  // does; it says "on" now, as a feature's healing always has ("Lay on
  // Hands: healing on Aria").
  assert.equal(gateHealingBefore("", "Aria"), "Healing vs Aria");
  assert.equal(gateHealingBefore("a healing draught", "Aria"), "a healing draught vs Aria");
  assert.equal(rollSentence({ parts: gateHealing("a healing draught", sheetTarget(ARIA_ROLLS)) }), "a healing draught on Aria");
  // A row stored while the sentence said "vs" keeps its own word: a roll is
  // read by the aim it was stored with, and no stored row is rewritten.
  assert.equal(rollSentence({ parts: { ...gateHealing("", sheetTarget(ARIA_ROLLS)), aim: "vs" } }), "Healing vs Aria");
  assert.equal(rollWords(fr, { ...gateHealing("", sheetTarget(ARIA_ROLLS)), aim: "vs" }), "Soin c/ Aria");
  // And healing on a creature the GM keeps off the board. Its site wrote
  // the name the table may read, which opens with a capital ("Someone
  // unseen"), after other words; the target is the engine's own now, in
  // lower case there, as a damage roll's has always been.
  assert.equal(gateHealingBefore("", "Someone unseen"), "Healing vs Someone unseen");
  assert.equal(rollSentence({ parts: gateHealing("", unseenTarget()) }), "Healing on someone unseen");
  assert.equal(rollWords(fr, gateHealing("", unseenTarget())), "Soin sur quelqu’un hors de vue");
  assert.equal(rollWords(es, gateHealing("", unseenTarget())), "Curación sobre alguien fuera de la vista");
  assert.equal(rollWords(de, gateHealing("", unseenTarget())), "Heilung auf jemand Ungesehenes");
  // The sentences, written out once: a card that fell back on a builder's
  // own mistake would agree with itself above.
  assert.equal(rollSentence({ parts: gmSite("hit-dice.ts, with all three")[2] }), "short rest: 4 hit dice + Song of Rest d8 + Chef d8 + Sanctuary Vessel 4 a die");
  assert.equal(rollSentence({ parts: gmSite("ai-gate.ts, healing nobody named")[2] }), "Healing on Aria");
  // The model's words for healing are cut at sixty characters, as before.
  const long = "a".repeat(70);
  assert.equal(rollSentence({ parts: gateHealing(long, sheetTarget(ARIA_ROLLS)) }), `${"a".repeat(60)} on Aria`);
  // Dice the player rolled at the table are marked after the words.
  assert.equal(rollSentence({ parts: { ...gmSite("hit-dice.ts, with a bard's song")[2], physical: true } }), `short rest: 2 hit dice + Song of Rest d6 ${PHYSICAL}`);
});

const GM_IDS = ["level_hit_die", "short_rest_die", "short_rest_dice", "regains_hp", "whether_agree", "reaction_roll"];

test("the GM's own dice are the fifteenth version of the words, and one that says nothing new the version that has its words", () => {
  assert.deepEqual([OWN_DICE_VERSION, GM_DICE_VERSION], [14, 15]);
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isGmDie({ say: id })), GM_IDS);
  assert.deepEqual(Object.keys(DIE_WORDS).filter((id) => isGmDie({ say: id }) && (isFeatureDie({ say: id }) || isTurnedDie({ say: id }) || isHealingDie({ say: id }) || isOwnDie({ say: id }))), []);
  const said = new Set(GM_SITES.flatMap(([, , parts]) => (parts.die ? [parts.die.say] : [])));
  assert.deepEqual(GM_IDS.filter((id) => !said.has(id)), []);
  // A table by its name is a die said plain, which the ninth version has;
  // healing the GM named is a thing and whom it is for, which the first has.
  const EARLIER = { "roll-tables route, a table of the GM's own": DICE_WORDS_VERSION, "ai-gate.ts, healing the GM named": WORDS_VERSION };
  for (const [site, before, parts] of GM_SITES) {
    assert.equal(makesWords(parts), true, site);
    assert.equal(parts.worded, EARLIER[site] ?? GM_DICE_VERSION, site);
    const stored = { detail: before, parts };
    assert.equal(rollSkill(stored), null, site);
    assert.equal(rollAbility(stored), null, site);
    assert.equal(rollKeepsConcentration(stored), false, site);
    assert.equal(rollDecidesSurprise(stored), false, site);
  }
  // The builders' own output, whole.
  assert.deepEqual(shortRest(1), { die: { say: "short_rest_die", at: 1 }, worded: GM_DICE_VERSION });
  assert.deepEqual(shortRest(4, "d8", null, 4), { die: { say: "short_rest_dice", at: 4, plus: [{ say: "song_of_rest", dice: "d8" }, { say: "sanctuary_vessel", at: 4 }] }, worded: GM_DICE_VERSION });
  assert.deepEqual(gateHealing("", sheetTarget(ARIA_ROLLS)), { used: { kind: "effect", key: "healing", name: "Healing" }, targets: [{ kind: "sheet", id: "aria", name: "Aria" }], aim: "on", worded: GM_DICE_VERSION });
  assert.deepEqual(gateHealing("a healing draught", sheetTarget(ARIA_ROLLS)), { used: { kind: "effect", name: "a healing draught" }, targets: [{ kind: "sheet", id: "aria", name: "Aria" }], aim: "on", worded: WORDS_VERSION });
  assert.deepEqual(gmSite("death.ts, the hours a stabilized creature waits")[2], { die: { say: "regains_hp", of: { kind: "sheet", id: "aria", name: "Aria" } }, worded: GM_DICE_VERSION });
  assert.deepEqual(gmSite("relationship-tools.ts, whether someone of the story agrees")[2], { die: { say: "whether_agree", who: { kind: "npc", name: "Mira" } }, worded: GM_DICE_VERSION });
  // More dice after any die's sentence make the fifteenth version too: a
  // build that knows only the first fourteen would drop them.
  assert.equal(dieParts(dieSaid("plain", { from: featureUsed("Parry"), plus: [{ say: "chef", dice: "d8" }] })).worded, GM_DICE_VERSION);
  assert.equal(dieParts(dieSaid("plain", { from: featureUsed("Parry"), plus: [null, false, undefined] })).worded, DICE_WORDS_VERSION);
  assert.equal(rollSentence({ parts: dieParts(dieSaid("plain", { from: featureUsed("Parry"), plus: [{ say: "chef", dice: "d8" }] })) }), "Parry + Chef d8");
  // One whose id this build does not know (a row a newer server stored)
  // says nothing, and what stands before it is said.
  assert.equal(rollWords(en, { die: { say: "short_rest_dice", at: 2, plus: [{ say: "a_feast", dice: "d4" }, { say: "chef", dice: "d8" }] }, worded: GM_DICE_VERSION }), "short rest: 2 hit dice + Chef d8");
  // More dice that are no list, or hold what is no die (a row stored by
  // other code), say nothing and break nothing.
  for (const plus of ["x", {}, [null], ["x"], null]) {
    assert.equal(rollWords(en, { die: { say: "short_rest_dice", at: 2, plus }, worded: GM_DICE_VERSION }), "short rest: 2 hit dice", JSON.stringify(plus));
  }
  // A build that does not know the fifteenth version shows such a roll by
  // its stored sentence, as it did before these moved.
  for (const site of ["hit-dice.ts, with all three", "sheet route, the hit die of a level gained", "ai-gate.ts, healing nobody named", "social-tools.ts, a stranger's reaction"]) {
    const [, before, parts] = gmSite(site);
    const later = { ...parts, worded: GM_DICE_VERSION + 1 };
    assert.equal(makesWords(later), false, site);
    assert.equal(rollChronicleLead(fr, { kind: "custom", detail: before, attacker: null, parts: later }, undefined), rollChronicleLead(fr, { kind: "custom", detail: before, attacker: null }, undefined), site);
  }
  // The words a seat is sent keep each creature by its name and no id, and
  // what the die says after itself.
  assert.deepEqual(wordParts(gmSite("death.ts, the hours a stabilized creature waits")[2]), { die: { say: "regains_hp", of: { kind: "sheet", name: "Aria" } }, worded: GM_DICE_VERSION });
  assert.deepEqual(wordParts(gmSite("hit-dice.ts, with a bard's song")[2]), { die: { say: "short_rest_dice", at: 2, plus: [{ say: "song_of_rest", dice: "d6" }] }, worded: GM_DICE_VERSION });
});

// What a French, a Spanish and a German table read of each row.
const GM_READ = {
  "roll-tables route, a table of the GM's own": ["Wandering Monsters", "Wandering Monsters", "Wandering Monsters"],
  "sheet route, the hit die of a level gained": ["niveau 3 : dé de vie d10", "nivel 3: dado de golpe d10", "Stufe 3: Trefferwürfel d10"],
  "ai-gate.ts, healing the GM named": ["a healing draught sur Aria", "a healing draught sobre Aria", "a healing draught auf Aria"],
  "ai-gate.ts, healing nobody named": ["Soin sur Aria", "Curación sobre Aria", "Heilung auf Aria"],
  "ai-gate.ts, healing on a pet": ["Soin sur Rex", "Curación sobre Rex", "Heilung auf Rex"],
  "ai-gate.ts, healing on nobody the call names": ["Soin sur la cible", "Curación sobre el objetivo", "Heilung auf das Ziel"],
  "death.ts, the hours a stabilized creature waits": ["heures avant que Aria récupère 1 point de vie (1d4)", "horas hasta que Aria recupere 1 punto de golpe (1d4)", "Stunden, bis Aria 1 Trefferpunkt zurückerhält (1d4)"],
  "hit-dice.ts, one hit die": ["repos court : 1 dé de vie", "descanso corto: 1 dado de golpe", "kurze Rast: 1 Trefferwürfel"],
  "hit-dice.ts, several hit dice": ["repos court : 3 dés de vie", "descanso corto: 3 dados de golpe", "kurze Rast: 3 Trefferwürfel"],
  "hit-dice.ts, with a bard's song": ["repos court : 2 dés de vie + Song of Rest d6", "descanso corto: 2 dados de golpe + Song of Rest d6", "kurze Rast: 2 Trefferwürfel + Song of Rest d6"],
  "hit-dice.ts, with a chef's meal": ["repos court : 1 dé de vie + Chef d8", "descanso corto: 1 dado de golpe + Chef d8", "kurze Rast: 1 Trefferwürfel + Chef d8"],
  "hit-dice.ts, inside a genie's vessel": ["repos court : 2 dés de vie + Sanctuary Vessel 3 par dé", "descanso corto: 2 dados de golpe + Sanctuary Vessel 3 por dado", "kurze Rast: 2 Trefferwürfel + Sanctuary Vessel 3 pro Würfel"],
  "hit-dice.ts, with all three": ["repos court : 4 dés de vie + Song of Rest d8 + Chef d8 + Sanctuary Vessel 4 par dé", "descanso corto: 4 dados de golpe + Song of Rest d8 + Chef d8 + Sanctuary Vessel 4 por dado", "kurze Rast: 4 Trefferwürfel + Song of Rest d8 + Chef d8 + Sanctuary Vessel 4 pro Würfel"],
  "relationship-tools.ts, whether someone of the story agrees": ["Mira : accepte ou non", "Mira: si acepta", "Mira: Zustimmung"],
  "social-tools.ts, a stranger's reaction": ["Jet de réaction pour Mira", "Tirada de reacción para Mira", "Reaktionswurf für Mira"],
};

test("a French, a Spanish and a German table read the GM's own dice in their language, each row of them", () => {
  assert.deepEqual(Object.keys(GM_READ).sort(), GM_SITES.map(([site]) => site).sort());
  for (const [site, , parts] of GM_SITES) {
    const [french, spanish, german] = GM_READ[site];
    assert.equal(rollWords(fr, parts), french, site);
    assert.equal(rollWords(es, parts), spanish, site);
    assert.equal(rollWords(de, parts), german, site);
  }
});

test("every sentence added with the GM's own dice has its line in French, in Spanish and in German", () => {
  const catalogs = Object.fromEntries(["fr", "es", "de"].map((locale) => [locale, JSON.parse(readFileSync(new URL(`../src/lib/i18n/${locale}.json`, import.meta.url), "utf8")).messages]));
  const slots = (words) => [...words.matchAll(/\{([a-z]+)\}/g)].map(([, name]) => name).sort();
  const words = Object.entries(DIE_WORDS).filter(([id]) => isGmDie({ say: id })).map(([, sentence]) => sentence);
  assert.equal(new Set(words).size, 6);
  // What a short rest's dice say after themselves, and what joins them,
  // written out as the dictionaries key them.
  const more = ["Song of Rest {dice}", "Chef {dice}", "Sanctuary Vessel {at} a die", "{words} + {more}"];
  // A feature's name is shown as written, so a line that is a name and its
  // die is the same in every language, and so is the sign that joins them.
  const SAME = { "Song of Rest {dice}": ["fr", "es", "de"], "Chef {dice}": ["fr", "es", "de"], "{words} + {more}": ["fr", "es", "de"] };
  for (const english of [...words, ...more]) {
    for (const [locale, messages] of Object.entries(catalogs)) {
      const line = messages[english];
      assert.equal(typeof line, "string", `${english}, in ${locale}`);
      assert.equal(line === english, (SAME[english] ?? []).includes(locale), `${english}, in ${locale}`);
      assert.deepEqual(slots(line), slots(english), `${english}, in ${locale}`);
    }
  }
  // Healing nobody named is the engine's own word, which each has.
  for (const [locale, messages] of Object.entries(catalogs)) {
    assert.notEqual(messages[ROLL_EFFECTS.healing], ROLL_EFFECTS.healing, locale);
  }
});

test("a creature kept from the table that the GM's own dice name is \"someone unseen\" to a seat not owed it, and the engine's own ids stay whatever a creature is called", () => {
  const hidden = new Set(["bandit-1"]);
  const sent = (parts, names = ["Bandit"], ids = hidden) => hideNames({ roll: { id: "r", kind: "custom", detail: rollSentence({ parts }), attacker: null, parts } }, names, { ids, reword: seatSentences }).roll;
  const clean = (roll) => {
    assert.equal(JSON.stringify(roll).includes("bandit-1"), false, "the hidden creature's id rode the roll");
    assert.equal(/Bandit/i.test(JSON.stringify(roll)), false, "the hidden creature's name rode the roll");
    return roll;
  };
  // Whom healing lands on, by its id.
  const healed = clean(sent(gateHealing("", foeTarget({ id: "bandit-1", displayName: "Bandit" }))));
  assert.equal(healed.detail, "Healing on someone unseen");
  assert.deepEqual(healed.parts.targets, [{ kind: "unseen" }]);
  // Someone of the story has no id: where their name is, whole, a hidden
  // creature's, they are "someone unseen", with a capital where they open
  // the words and none after other words.
  assert.equal(clean(sent(dieParts(dieSaid("whether_agree"), npcTarget({ name: "Bandit" })))).detail, "Someone unseen: whether they agree");
  assert.equal(clean(sent(dieParts(dieSaid("reaction_roll", { of: npcTarget({ name: "Bandit" }) })))).detail, "Reaction roll for someone unseen");
  // And where a hidden creature's name is only a part of theirs, the same:
  // a capital in front, as the name replaced in the stored sentence had.
  assert.equal(clean(sent(dieParts(dieSaid("whether_agree"), npcTarget({ name: "Bandit Chief" })))).detail, "Someone unseen Chief: whether they agree");
  assert.equal(clean(sent(dieParts(dieSaid("reaction_roll", { of: npcTarget({ name: "Bandit Chief" }) })))).detail, "Reaction roll for someone unseen Chief");
  // A table the GM named for one is read as any text is, and keeps its
  // capital where it opens the words.
  assert.equal(clean(sent(ownDieParts(namedUsed("Bandit's Loot")))).detail, "Someone unseen's Loot");
  // The model's words for healing, the same.
  assert.equal(clean(sent(gateHealing("Bandit's salve", sheetTarget(ARIA_ROLLS)))).detail, "Someone unseen's salve on Aria");
  // The ids of what a short rest's dice say after themselves, their dice
  // and their numbers stay whatever a creature is called.
  const other = new Set(["s-1"]);
  const rest = sent(shortRest(4, "d8", "d8", 4), ["Song", "Chef", "Rest", "Vessel", "d8", "4", "song_of_rest", "sanctuary_vessel"], other);
  assert.equal(rest.detail, "short rest: 4 hit dice + Song of Rest d8 + Chef d8 + Sanctuary Vessel 4 a die");
  assert.deepEqual(rest.parts, shortRest(4, "d8", "d8", 4));
  assert.equal(sent(gateHealing("", sheetTarget(ARIA_ROLLS)), ["Healing"], other).detail, "Healing on Aria");
  assert.equal(sent(dieParts(dieSaid("level_hit_die", { at: 3, dice: "d10" })), ["Level", "Hit", "d10"], other).detail, "level 3: hit die d10");
});

// ---- step 3: a card names who rolls once ----

test("a card that shows who rolls in front of the words leaves that name out of them, told by kind and id and never by a name; the stored sentence keeps it (issue #1064, step 3)", () => {
  const aria = { kind: "sheet", id: "aria" };
  const goblin = { kind: "enemy", id: "a-goblin" };
  const save = forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), ARIA_STRUCK);
  const check = initiativeParts(ARIA_STRUCK);
  const sway = toolCheck({ skill: "persuasion" }, checkSaid("sway", { of: NPC_MIRA }));
  const die = ownDieParts("Wild Surge", sheetTarget(ARIA_ROLLS));
  // Nobody in front: the words name who rolls, as they always have.
  assert.equal(rollWords(en, save), "Aria: DEX save against Fireball");
  assert.equal(rollWords(en, check), "Aria: initiative");
  assert.equal(rollWords(en, die), "Aria: Wild Surge");
  // The character in front: the name is said once, by the card.
  assert.equal(rollWords(en, save, aria), "DEX save against Fireball");
  assert.equal(rollWords(en, check, aria), "initiative");
  assert.equal(rollWords(en, die, aria), "Wild Surge");
  assert.equal(rollWords(fr, save, aria), `jet de sauvegarde de DEX contre ${contentName("spells", "Fireball", "fr")}`);
  for (const t of [en, fr, es, de]) {
    for (const parts of [save, check, sway, die]) {
      const whole = rollWords(t, parts);
      const opens = t("{who}: {words}", { who: "Aria", words: "" });
      assert.ok(whole.startsWith(opens), `${whole}: names Aria in front`);
      assert.equal(rollWords(t, parts, aria), whole.slice(opens.length), `${whole}: behind Aria`);
    }
  }
  // What follows the sentence still does.
  assert.equal(rollWords(en, { ...save, physical: true }, aria), `DEX save against Fireball ${PHYSICAL}`);
  // The sentence a roll is stored with, which GAME STATE, Ask and an app not
  // yet updated read with nothing in front, is as it was.
  assert.equal(rollSentence({ parts: save }), "Aria: DEX save against Fireball");
  // Anyone else in front, and the name stays: another creature, one with
  // the same id and another kind, one with the same name and another id.
  for (const other of [goblin, { kind: "enemy", id: "aria" }, { kind: "pet", id: "aria" }, { kind: "sheet", id: "aria-2" }, null, undefined]) {
    assert.equal(rollWords(en, save, other), "Aria: DEX save against Fireball", JSON.stringify(other));
    assert.equal(rollWords(en, die, other), "Aria: Wild Surge", JSON.stringify(other));
  }
  // A creature in front of its own roll is said once too.
  const creature = forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), GOBLIN_SAVES);
  assert.equal(rollWords(en, creature, goblin), "DEX save against Fireball");
  assert.equal(rollWords(en, creature, aria), "Goblin: DEX save against Fireball");
  // Several that roll as one keep their name with their number.
  assert.equal(rollWords(en, initiativeParts(GOBLIN_SAVES, 3), goblin), "Goblin (3): initiative");
  // One the fields name with no id is nobody the card can tell: a pet by
  // the name its owner keeps it under, a creature by its kind's name.
  assert.equal(rollWords(en, initiativeParts(nameTarget("enemy", "Goblin")), goblin), "Goblin: initiative");
  assert.equal(rollWords(en, initiativeParts(keptTarget("pet", { name: "Wolf" })), { kind: "pet", id: "aria" }), "Wolf: initiative");
  // A creature kept from the table has no id in what a seat is sent, and
  // stays "someone unseen" in the words whoever the card has in front.
  const seen = hideNames({ parts: creature }, ["Goblin"], { ids: new Set(["a-goblin"]) }).parts;
  assert.deepEqual(seen.save.who, { kind: "unseen" });
  assert.equal(rollWords(en, seen, goblin), "Someone unseen: DEX save against Fireball");
  // Where that creature made the roll, the card has "Someone unseen" in
  // front already and the words say it once: the seat is sent no id to tell
  // it by, and a word on the roller that it is the one in front.
  const own = hideNames({ attacker: { kind: "enemy", id: "a-goblin", name: "Goblin" }, parts: creature }, ["Goblin"], { ids: new Set(["a-goblin"]) });
  assert.deepEqual(own.attacker, { kind: "enemy", name: "Someone unseen" });
  assert.deepEqual(own.parts.save.who, { kind: "unseen", front: true });
  assert.equal(rollWords(en, own.parts, { kind: own.attacker.kind, id: own.attacker.id }), "DEX save against Fireball");
  // And so each surface reads, by the roller the seat's copy still has.
  const sent = { kind: "saving_throw", detail: "Goblin: DEX save against Fireball", characterId: null, ...own };
  assert.equal(rollCardLabel(en, sent, undefined), "Someone unseen · Saving throw (DEX save against Fireball)");
  assert.equal(rollToastLead(en, sent, undefined), "Someone unseen · DEX save against Fireball");
  assert.equal(rollChronicleLead(en, sent, undefined), "Someone unseen · DEX save against Fireball");
  // Read with nothing in front (GAME STATE, a chronicle line), it is named.
  assert.equal(rollWords(en, own.parts), "Someone unseen: DEX save against Fireball");
  // What stood after the name opens the words now: the engine's own words
  // for a creature kept from the table take their capital there.
  const lucky = hideNames({ parts: forcedSaveParts(saveParts("dex"), saveSaid("against", "Web", { of: GOBLIN_SAVES }), ARIA_STRUCK) }, ["Goblin"], { ids: new Set(["a-goblin"]) }).parts;
  assert.equal(rollWords(en, lucky), "Aria: DEX save against someone unseen's Web");
  assert.equal(rollWords(en, lucky, aria), "DEX save against someone unseen's Web");
  const opens = hideNames({ parts: ownDieParts(namedUsed("Goblin's Loot"), sheetTarget(ARIA_ROLLS)) }, ["Goblin"]).parts;
  assert.equal(rollWords(en, opens), "Aria: Someone unseen's Loot");
  assert.equal(rollWords(en, opens, aria), "Someone unseen's Loot");
  const luck = hideNames({ parts: saidCheckParts(checkParts({ skill: "persuasion" }), checkSaid("feature", { from: featureUsed("Goblin's Luck") }), ARIA_STRUCK) }, ["Goblin"]).parts;
  assert.equal(rollWords(en, luck), "Aria: someone unseen's Luck");
  assert.equal(rollWords(en, luck, aria), "Someone unseen's Luck");
  // A roll with no roller in its words reads the same with anyone in front.
  const plain = forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), null);
  assert.equal(rollWords(en, plain, aria), rollWords(en, plain));
  const swing = attackParts({ name: "Longsword" }, GOBLIN_SAVES);
  assert.equal(rollWords(en, swing, aria), rollWords(en, swing));
});

test("each surface says who is in front: the chronicle card and the toast by the roll's attacker, else the sheet it concerns; the cinematic line by an attacker alone; a waiting card by the character its title opens with", () => {
  const save = forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), ARIA_STRUCK);
  const die = ownDieParts("Wild Surge", sheetTarget(ARIA_ROLLS));
  const stored = (parts, more) => ({ kind: parts.save ? "saving_throw" : "custom", detail: rollSentence({ parts }), parts, attacker: null, characterId: "aria", requestedBy: "dm", ...more });
  // The sheet a roll concerns, where the surface has its name.
  assert.equal(rollCardLabel(en, stored(save), "Aria"), "Aria · Saving throw (DEX save against Fireball)");
  assert.equal(rollCardLabel(fr, stored(save), "Aria"), `Aria · Jet de sauvegarde (jet de sauvegarde de DEX contre ${contentName("spells", "Fireball", "fr")})`);
  assert.equal(rollToastLead(en, stored(save), "Aria"), "Aria · DEX save against Fireball");
  // Without the name nothing is in front, and the words keep it.
  assert.equal(rollCardLabel(en, stored(save), undefined), "Saving throw (Aria: DEX save against Fireball)");
  assert.equal(rollToastLead(en, stored(save), undefined), "The GM · Aria: DEX save against Fireball");
  // A sheet another character's: the name in front is not who rolls.
  assert.equal(rollCardLabel(en, stored(save, { characterId: "bren" }), "Bren"), "Bren · Saving throw (Aria: DEX save against Fireball)");
  // The cinematic line of a roll with no attacker is its words alone.
  assert.equal(rollChronicleLead(en, stored(save), "Aria"), "Aria: DEX save against Fireball");
  // The attacker in front, on all three.
  const mine = stored(die, { attacker: { kind: "sheet", id: "aria", name: "Aria" } });
  assert.equal(rollCardLabel(en, mine, "Aria"), "Aria · Roll (Wild Surge)");
  assert.equal(rollToastLead(en, mine, "Aria"), "Aria · Wild Surge");
  assert.equal(rollChronicleLead(en, mine, "Aria"), "Aria · Wild Surge");
  // An attacker who is someone else goes in front, and the words name who rolls.
  const theirs = stored(die, { attacker: { kind: "enemy", id: "a-goblin", name: "Goblin" } });
  assert.equal(rollCardLabel(en, theirs, "Aria"), "Goblin · Roll (Aria: Wild Surge)");
  // A source in front is nobody a roll's words name.
  const trap = stored(die, { attacker: { kind: "hazard", id: null, name: "Aria", hazard: "trap" } });
  assert.equal(rollCardLabel(en, trap, "Aria"), "Aria · Roll (Aria: Wild Surge)");
  // Never by a name, on a surface that has one: a creature the fields name
  // with no id is not known to be the one in front, though both are a
  // "Goblin" of the same kind, and a pet is not its owner.
  const named = { kind: "initiative", detail: "Goblin: initiative", parts: initiativeParts(nameTarget("enemy", "Goblin")), attacker: { kind: "enemy", id: "a-goblin", name: "Goblin" }, characterId: null, requestedBy: "dm" };
  assert.equal(rollCardLabel(en, named, undefined), "Goblin · Initiative (Goblin: initiative)");
  assert.equal(rollToastLead(en, named, undefined), "Goblin · Goblin: initiative");
  assert.equal(rollChronicleLead(en, named, undefined), "Goblin · Goblin: initiative");
  const twin = stored(forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), nameTarget("sheet", "Aria")));
  assert.equal(rollCardLabel(en, twin, "Aria"), "Aria · Saving throw (Aria: DEX save against Fireball)");
  const pet = stored(save, { attacker: { kind: "pet", id: "aria", name: "Aria" } });
  assert.equal(rollCardLabel(en, pet, "Aria"), "Aria · Saving throw (Aria: DEX save against Fireball)");
  // A row stored before its parts reads by its sentence, whole.
  assert.equal(rollCardLabel(en, { ...stored(save), parts: null }, "Aria"), "Aria · Saving throw (Aria: DEX save against Fireball)");

  // A waiting card is sent names and no ids, but for the character it is
  // dealt to where they are who rolls: the card says whose it is already.
  assert.deepEqual(wordParts(save).save.who, { kind: "sheet", name: "Aria" });
  assert.deepEqual(wordParts(save, "bren").save.who, { kind: "sheet", name: "Aria" });
  assert.deepEqual(wordParts(save, "aria").save.who, { kind: "sheet", id: "aria", name: "Aria" });
  assert.deepEqual(wordParts(die, "aria").die.who, { kind: "sheet", id: "aria", name: "Aria" });
  assert.deepEqual(wordParts(initiativeParts(ARIA_STRUCK), "aria").check.who, { kind: "sheet", id: "aria", name: "Aria" });
  // Only a character's: a creature whose id is the card's keeps none.
  const sameId = forcedSaveParts(saveParts("dex"), saveSaid("against", "Fireball"), GOBLIN_SAVES);
  assert.deepEqual(wordParts(sameId, "a-goblin").save.who, { kind: "enemy", name: "Goblin" });
  // By name alone the card cannot tell who is in front, and keeps the name.
  const byName = { kind: "saving_throw", detail: "", reason: "", parts: wordParts(save) };
  assert.equal(pendingWords(en, byName, { kind: "sheet", id: "aria" }), "Aria: DEX save against Fireball");
  // Whose effect a save is against stays a name, the card's own character's too.
  const own = forcedSaveParts(saveParts("wis"), saveSaid("against", "Sanctuary", { of: ARIA_STRUCK }), GOBLIN_SAVES);
  assert.deepEqual(wordParts(own, "aria").save, { say: "against", from: own.save.from, of: { kind: "sheet", name: "Aria" }, who: { kind: "enemy", name: "Goblin" } });
  assert.equal(JSON.stringify(wordParts(own, "aria")).includes("a-goblin"), false);
  const card = (whose) => ({ kind: "saving_throw", detail: rollSentence({ parts: save }), reason: rollSentence({ parts: save }), parts: wordParts(save, whose) });
  const front = { kind: "sheet", id: "aria" };
  assert.equal(pendingWords(en, card("aria"), front), "DEX save against Fireball");
  assert.equal(pendingWords(fr, card("aria"), front), `jet de sauvegarde de DEX contre ${contentName("spells", "Fireball", "fr")}`);
  // A card from a server not yet updated carries no id, and reads as it did.
  assert.equal(pendingWords(en, card(undefined), front), "Aria: DEX save against Fireball");
  // A face with no name in front of the words keeps the name in them.
  assert.equal(pendingWords(en, card("aria")), "Aria: DEX save against Fireball");
  assert.equal(pendingReason(en, card("aria"), false), "Aria: DEX save against Fireball");
});

console.log(`\n${passed} roll words tests passed`);
