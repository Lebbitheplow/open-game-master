// Issue 1499: why a sheet changed ("dropped to 0 HP", "Bless cast by Kara")
// read in English under its row in the campaign's log at every table. The
// engine keeps its English, the model reads the same trail; the log reads it
// back in the reader's language (src/lib/i18n/audit-lines.ts). Every expected
// line is read from the catalogs, never written here, and a sentence the
// engine rewords fails here instead of going back to English unseen. A reason
// the GM or the model typed stays as typed.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const { auditLine, AUDIT_EXACT, AUDIT_OPEN, AUDIT_SENTENCES, AUDIT_WIDE, AUDIT_FEATURES } = await import("../src/lib/i18n/audit-lines.ts");
await import("../src/lib/i18n/line-readers-install.ts");
const { inMetres, readsMetres } = await import("../src/lib/i18n/distance.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { pluralOf } = await import("../src/lib/messages-logic.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { damageTypeWord } = await import("../src/lib/dm/damage-logic.ts");
const { fieldWords, undoConflictLine } = await import("../src/lib/sheet-audit-logic.ts");
const { fullPatchSheetSchema } = await import("../src/lib/schemas/sheet.ts");
const { matchResource } = await import("../src/lib/srd/class-resources.ts");
const { resourceDisplayName } = await import("../src/lib/srd/class-resources-fr.ts");
const { describeAuditEntry } = await import("../src/app/campaigns/[campaignId]/event-log-logic.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const readCatalog = (code) => JSON.parse(fs.readFileSync(new URL(`../src/lib/i18n/${code}.json`, import.meta.url), "utf8"));
const catalogs = Object.fromEntries(LOCALES.map((code) => [code, readCatalog(code)]));
// The names of spells, conditions and items come with each language.
for (const code of LOCALES) await import(`../src/lib/i18n/${code}-catalog.ts`);
// The browser installs the reader's catalog; here every one is installed.
for (const code of LOCALES) installCatalog(code, catalogs[code]);
const tFor = (locale) => Object.assign((key, vars, options) => translate(locale, key, { ...vars, ...options }), { locale });
const enT = tFor("en");

// The catalog's own line for a key, its placeholders filled in, a distance
// in metres where the reader's rulebook counts them (issue 1493).
function expected(locale, key, vars = {}) {
  const line = catalogs[locale].messages[key];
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

const says = (line) => (typeof line === "string" ? line : line.says);
const shows = (line) => (typeof line === "string" ? line : line.shows);
const slotsOf = (line) => [...says(line).matchAll(/\{(\w+)\}/g)].map((found) => found[1]);

test("every sentence with no name in it reads as the catalog's in every language", () => {
  for (const line of AUDIT_EXACT) {
    for (const locale of LOCALES) assert.equal(auditLine(tFor(locale), says(line)), expected(locale, shows(line)), `${locale}: ${says(line)}`);
  }
});

// Values that read the same in every language: numbers, and names no table
// knows. A sentence whose slot is always translated is checked further down.
const SAMPLE = {
  count: 3, damage: 8, dc: 13, feet: 30, hp: 7, level: 5, now: 16, was: 14, n: 4, dice: "3d8",
  name: "Sera", other: "Bram", who: "Goblin 1", mount: "Dapple", place: "Ashford",
  spell: "Ashfall Hymn", feature: "Ashen Oath", item: "Ashen Loop", items: "Ashen Loop", weapon: "Ashen Claw", infusion: "Ashen Mark",
  condition: "Ashmarked", conditions: "Ashmarked", spells: "Ashfall Hymn",
  text: "the tide turned", subject: "Ashen Song", roll: "Ashen Song", cause: "Ashen tides",
};
const fill = (line, vars) => says(line).replace(/\{(\w+)\}/g, (_, slot) => String(vars[slot]));
const SURE = [...AUDIT_OPEN, ...AUDIT_SENTENCES];

test("every sentence of the table reads as the catalog's in every language", () => {
  let read = 0;
  for (const line of SURE) {
    if (!slotsOf(line).every((slot) => slot in SAMPLE)) continue;
    read += 1;
    const raw = fill(line, SAMPLE);
    for (const locale of LOCALES) assert.equal(auditLine(tFor(locale), raw), expected(locale, shows(line), SAMPLE), `${locale}: ${raw}`);
  }
  assert.ok(read > 140, `only ${read} sentences were read`);
});

test("the values the engine writes in English read in the language too", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const reads = (raw, key, vars) => assert.equal(auditLine(t, raw), expected(locale, key, vars), `${locale}: ${raw}`);
    const item = (name) => contentName("items", name, locale);
    const spell = (name) => contentName("spells", name, locale);
    const word = (name) => expected(locale, name);
    reads("Goblin 1's Shortbow (DEX save failed)", "{cause} ({ability} save failed)", { cause: expected(locale, "{who}'s {weapon}", { who: "Goblin 1", weapon: item("Shortbow") }), ability: word("DEX") });
    reads("Ogre's Greatclub (bludgeoning)", "{who}'s {weapon} ({type})", { who: "Ogre", weapon: item("Greatclub"), type: damageTypeWord("bludgeoning", locale) });
    reads("Ogre's Greatclub (rider)", "{who}'s {weapon}", { who: "Ogre", weapon: item("Greatclub") });
    reads("Prismatic Spray's violet ray", "Prismatic Spray's {color} ray", { color: translate(locale, "violet", { context: "roll.note" }) });
    reads("Form of the Beast: the claws grown for this rage", "Form of the Beast: the {weapon} grown for this rage", { weapon: word("claws") });
    reads("no longer poisoned as the turn ends", "no longer {conditions} as the turn ends", { conditions: conditionWord("poisoned", t, locale) });
    // Nothing but a condition stands in this one: it takes a table that has it.
    if (conditionWord("blinded", t, locale) !== "blinded") reads("no longer blinded or frightened", "no longer {conditions}", { conditions: `${conditionWord("blinded", t, locale)}${translate(locale, " or ")}${conditionWord("frightened", t, locale)}` });
    reads("Wand of Magic Missiles: 3 charges", "{item}: {charges}", { item: item("Wand of Magic Missiles"), charges: pluralOf(t)("{count} charge", "{count} charges", { count: 3 }) });
    reads("casting Bless", "casting {spell}", { spell: spell("Bless") });
    reads("Bram drops Shield and Longsword as they fall unconscious", "{name} drops {items} as they fall unconscious", { name: "Bram", items: `${item("Shield")}${translate(locale, " and ")}${item("Longsword")}` });
    reads("Manacles put on by the captors", "Manacles put on by {name}", { name: word("the captors") });
    reads("Undid death_state (damage while dying)", "Undid a change: {cause}", { cause: word("damage while dying") });
    reads("Undid condition_clock", "Undid a change", {});
  }
  const paid = auditLine(tFor("fr"), "12 gp 5 sp for 3 days of a modest lifestyle");
  assert.equal(paid, expected("fr", "{price} for {count} days of a {lifestyle} lifestyle", { price: "12 po 5 pa", count: 3, lifestyle: expected("fr", "modest") }));
});

test("a sentence that is little more than a name is read when a table knows the name", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const bless = contentName("spells", "Bless", locale);
    // Spanish has no table of names yet: such a sentence stays the engine's.
    const named = bless !== "Bless";
    assert.equal(auditLine(t, "Bless on Bram"), named ? expected(locale, "{feature} on {name}", { feature: bless, name: "Bram" }) : "Bless on Bram");
    assert.equal(auditLine(t, "Bless missed"), named ? expected(locale, "{spell} missed", { spell: bless }) : "Bless missed");
    assert.equal(auditLine(t, "Take the Blow for Bram"), expected(locale, "{feature}, for {name}", { feature: expected(locale, "Take the Blow"), name: "Bram" }));
    assert.equal(auditLine(t, "Riposte ends"), expected(locale, "{feature} ends", { feature: expected(locale, "Riposte") }));
    assert.equal(auditLine(t, "Bless"), bless);
    for (const name of AUDIT_FEATURES) assert.equal(auditLine(t, name), expected(locale, name), `${locale}: ${name}`);
  }
  const fr = tFor("fr");
  for (const feature of ["Second Wind", "Lay on Hands", "Stroke of Luck", "Bardic Inspiration", "Channel Divinity: Preserve Life", "Channel Divinity: Destructive Wrath"]) {
    assert.notEqual(auditLine(fr, feature), feature, feature);
    assert.equal(auditLine(fr, `${feature} ends`), expected("fr", "{feature} ends", { feature: auditLine(fr, feature) }));
  }
});

test("an attack is read last, and only with a weapon a table knows", () => {
  const fr = tFor("fr");
  for (const locale of LOCALES) {
    for (const who of ["Goblin 1", "goblin 1", "Kara"]) {
      for (const weapon of ["Longsword", "Trident"]) {
        assert.equal(auditLine(tFor(locale), `${who}'s ${weapon}`), expected(locale, "{who}'s {weapon}", { who, weapon: contentName("items", weapon, locale) }));
      }
    }
  }
  // A creature may be called by its article; "The mayor" below is a description.
  assert.equal(auditLine(fr, "The Grey Agent's Longsword"), expected("fr", "{who}'s {weapon}", { who: "The Grey Agent", weapon: contentName("items", "Longsword", "fr") }));
  assert.equal(auditLine(fr, "The mayor's Longsword"), "The mayor's Longsword");
  assert.equal(auditLine(fr, "Goblin 1's Bite"), expected("fr", "{who}'s {weapon}", { who: "Goblin 1", weapon: contentName("actions", "Bite", "fr") }));
  assert.equal(auditLine(fr, "a healer's kit"), expected("fr", "a healer's kit"));
  assert.equal(auditLine(fr, "the spell's duration ran out"), expected("fr", "the spell's duration ran out"));
});

test("what a person or the model typed stays as typed", () => {
  for (const raw of [
    "She earned it.",
    "the hag's curse",
    "The mayor's reward",
    "Kara's father's sword",
    "Goblin 1's Ashen Claw",
    "the baron's Longsword",
    "Dinner for Bram",
    "The night ends",
    "Vengeance for Bram",
    "The tavern (Bram)",
    "A toast: to absent friends",
    "swallowed by the dark",
    "Used the lever",
    "Sold at the market",
    "5 gp for a room",
    "no longer welcome",
    "Undid everything",
    "Prayer cast by old habit",
    "Bram fell. Goblin 1's Longsword",
  ]) {
    for (const locale of LOCALES) assert.equal(auditLine(tFor(locale), raw), raw, `${locale}: ${raw}`);
  }
});

test("how a fight ended is told in words, never by the engine's id", () => {
  for (const outcome of ["enemies_fled", "truce", "party_fled"]) {
    for (const locale of LOCALES) assert.ok(!auditLine(tFor(locale), `encounter ended: ${outcome}`).includes(outcome), `${locale}: ${outcome}`);
  }
});

test("the English screen keeps the engine's own words", () => {
  for (const line of [...AUDIT_EXACT, ...SURE, ...AUDIT_WIDE]) {
    const raw = says(line);
    assert.equal(auditLine(enT, raw), raw);
    assert.equal(auditLine((key) => key, raw), raw, "a t with no locale is the English screen");
  }
});

test("the undo's warning reads whole, with the later change's reason and its fields", () => {
  const raw = undoConflictLine("Bram", "Goblin 1's Longsword", ["currentHp", "conditionMeta", "equipment"]);
  const bare = undoConflictLine("this character", "", ["tempHp"]);
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const key = "A later change to {name} ({cause}) also changed their {fields}.";
    assert.equal(
      auditLine(t, raw),
      expected(locale, key, {
        name: "Bram",
        cause: expected(locale, "{who}'s {weapon}", { who: "Goblin 1", weapon: contentName("items", "Longsword", locale) }),
        fields: ["currentHp", "conditionMeta", "equipment"].map((field) => expected(locale, fieldWords(field))).join(", "),
      }),
    );
    assert.equal(auditLine(t, bare), expected(locale, key, { name: expected(locale, "this character"), cause: expected(locale, "no reason given"), fields: expected(locale, "temporary hit points") }));
  }
});

test("the rows the log words itself read in the language, and in English as before", () => {
  const rows = [
    ["set_effect", { maxHp: 30, currentHp: 24 }, "{name}'s hit point maximum is now {max} ({hp} HP)", { max: 30, hp: 24 }, "Bram's hit point maximum is now 30 (24 HP)"],
    ["set_effect", { maxHp: 30 }, "{name}'s hit point maximum is now {max}", { max: 30 }, "Bram's hit point maximum is now 30"],
    ["set_effect", {}, "{name}'s hit point maximum changes", {}, "Bram's hit point maximum changes"],
    ["pact_weapon", { created: "Ashen Claw" }, "{name} creates a pact weapon: {weapon}", { weapon: "Ashen Claw" }, "Bram creates a pact weapon: Ashen Claw"],
    ["pact_weapon", { bonded: "Ashen Claw" }, "{name} bonds with {weapon} as a pact weapon", { weapon: "Ashen Claw" }, "Bram bonds with Ashen Claw as a pact weapon"],
    ["pact_weapon", { unbonded: "Ashen Claw" }, "{name} breaks the pact bond with {weapon}", { weapon: "Ashen Claw" }, "Bram breaks the pact bond with Ashen Claw"],
    ["pact_weapon", { dismissed: "Ashen Claw" }, "{name} dismisses {weapon}", { weapon: "Ashen Claw" }, "Bram dismisses Ashen Claw"],
    ["pact_weapon", {}, "{name} dismisses the pact weapon", {}, "Bram dismisses the pact weapon"],
    ["book_of_shadows", { replaced: true }, "{name} makes a new Book of Shadows, and the old one is gone", {}, "Bram makes a new Book of Shadows, and the old one is gone"],
    ["book_of_shadows", {}, "{name} makes a Book of Shadows", {}, "Bram makes a Book of Shadows"],
    ["spirit_projection", {}, "{name} draws on Form of Dread for this turn", {}, "Bram draws on Form of Dread for this turn"],
    ["reaction", {}, "{name} takes a reaction", {}, "Bram takes a reaction"],
  ];
  for (const [kind, delta, key, vars, english] of rows) {
    assert.equal(describeAuditEntry({ kind, delta }, "Bram"), english);
    for (const locale of LOCALES) assert.equal(describeAuditEntry(tFor(locale), { kind, delta }, "Bram"), expected(locale, key, { name: "Bram", ...vars }), `${locale}: ${english}`);
  }
  const answered = { kind: "reaction", delta: { reaction: "bastion of law: concentration kept" } };
  assert.equal(describeAuditEntry(answered, "Bram"), "Bram: bastion of law: concentration kept");
  assert.equal(
    describeAuditEntry(tFor("fr"), answered, "Bram"),
    expected("fr", "{name}: {what}", { name: "Bram", what: expected("fr", "{feature}: concentration kept", { feature: expected("fr", "Bastion of Law") }) }),
  );
  const ended = { kind: "condition_clock", delta: { ended: ["blinded", "frightened"] } };
  assert.equal(describeAuditEntry(ended, "Bram"), "Bram is no longer blinded or frightened");
  assert.ok(describeAuditEntry(tFor("fr"), ended, "Bram").includes(translate("fr", " or ")));
});

test("a condition inside a row's sentence takes the bare word, not the rulebook's capital", () => {
  for (const locale of LOCALES) {
    const t = tFor(locale);
    const [prone, restrained] = ["prone", "restrained"].map((word) => expected(locale, word));
    assert.equal(describeAuditEntry(t, { kind: "set_condition", delta: { condition: "restrained" } }, "Bram"), expected(locale, "{name} is {condition}", { name: "Bram", condition: restrained }));
    const freed = expected(locale, "{name} is no longer {ended}", { name: "Bram", ended: `${prone}, ${restrained}` });
    assert.equal(describeAuditEntry(t, { kind: "clear_condition", delta: { condition: "prone, restrained" } }, "Bram"), freed);
    const either = expected(locale, "{name} is no longer {ended}", { name: "Bram", ended: `${prone}${translate(locale, " or ")}${restrained}` });
    assert.equal(describeAuditEntry(t, { kind: "condition_clock", delta: { ended: ["prone", "restrained"] } }, "Bram"), either);
    // A condition of the table's own keeps its name.
    assert.equal(describeAuditEntry(t, { kind: "set_condition", delta: { condition: "Ashmarked" } }, "Bram"), expected(locale, "{name} is {condition}", { name: "Bram", condition: "Ashmarked" }));
  }
});

test("the spells and counters a row names read in the language, and in English as before", () => {
  const rows = [
    ["concentration", { concentratingOn: "Bless" }, "{name} concentrates on {spell}", "spell", "Bram concentrates on Bless"],
    ["concentration_clock", { spell: "Bless" }, "Time runs on {name}'s {spell}", "spell", "Time runs on Bram's Bless"],
    ["learn_spell", { spell: "Bless" }, "{name} learns the spell {spell}", "spell", "Bram learns the spell Bless"],
    ["learn_spell", { action: "remove", spell: "Bless" }, "{name} loses the spell {spell}", "spell", "Bram loses the spell Bless"],
    ["use_resource", { resource: "Bless" }, "{name} spends {resource}", "resource", "Bram spends Bless"],
  ];
  for (const [kind, delta, key, slot, english] of rows) {
    assert.equal(describeAuditEntry({ kind, delta }, "Bram"), english);
    for (const locale of LOCALES) {
      assert.equal(describeAuditEntry(tFor(locale), { kind, delta }, "Bram"), expected(locale, key, { name: "Bram", [slot]: contentName("spells", "Bless", locale) }));
    }
  }
  const die = matchResource("Bardic Inspiration").id;
  const spends = (t, resource) => describeAuditEntry(t, { kind: "use_resource", delta: { resource } }, "Bram");
  const fr = tFor("fr");
  const spent = (resource) => expected("fr", "{name} spends {resource}", { name: "Bram", resource });
  for (const locale of LOCALES) {
    const print = resourceDisplayName(die, locale) ?? auditLine(tFor(locale), "Bardic Inspiration");
    // The counter as the model calls it, by its id or by its name.
    for (const called of [die, "Bardic Inspiration"]) {
      assert.equal(spends(tFor(locale), called), expected(locale, "{name} spends {resource}", { name: "Bram", resource: print }), `${locale}: ${called}`);
    }
    assert.equal(spends(tFor(locale), "Ashen Oath"), expected(locale, "{name} spends {resource}", { name: "Bram", resource: "Ashen Oath" }));
  }
  assert.ok(resourceDisplayName(die, "fr"));
  const bless = contentName("spells", "Bless", "fr");
  assert.equal(spends(fr, "Channel Divinity: Destructive Wrath"), spent(auditLine(fr, "Channel Divinity: Destructive Wrath")));
  assert.equal(spends(fr, "Bless (free cast)"), spent(expected("fr", "{spell} (free cast)", { spell: bless })));
  assert.equal(spends(fr, "Bless and a luck point"), spent(`${bless}${translate("fr", " and ")}${expected("fr", "a luck point")}`));
  for (const resource of [die, "Bless (free cast)", "Bless and a luck point"]) assert.equal(spends(enT, resource), `Bram spends ${resource}`);
});

test("the fields a row changed read as words, and as the keys it stores in English", () => {
  const delta = { currentHp: 4, conditions: [], conditionMeta: {}, tempHp: 0 };
  for (const [kind, key, english] of [
    ["update_sheet", "The GM rewrites {name}'s sheet{fields}", "The GM rewrites Bram's sheet (currentHp, conditions, conditionMeta, tempHp)"],
    ["player_adjust", "{name}'s player adjusted their counters{fields}", "Bram's player adjusted their counters (currentHp, conditions, conditionMeta, tempHp)"],
  ]) {
    assert.equal(describeAuditEntry({ kind, delta }, "Bram"), english);
    assert.equal(describeAuditEntry(enT, { kind, delta }, "Bram"), english);
    for (const locale of LOCALES) {
      const fields = ["hit points", "conditions", "temporary hit points"].map((word) => expected(locale, word)).join(", ");
      assert.equal(describeAuditEntry(tFor(locale), { kind, delta }, "Bram"), expected(locale, key, { name: "Bram", fields: expected(locale, " ({fields})", { fields }) }));
    }
  }
  // Every field a sheet can be written by, and what the player's own rows hold.
  for (const field of [...Object.keys(fullPatchSheetSchema.shape), "petName", "spells", "inspiration"]) {
    for (const locale of LOCALES) expected(locale, fieldWords(field));
  }
});

// Each stretch of words between two slots must still stand in the engine's
// source. Where the source assembles a sentence, its pieces are checked.
const engine = [];
for (const dir of ["../src/lib/", "../src/app/api/"]) {
  for (const file of fs.readdirSync(new URL(dir, import.meta.url), { recursive: true })) {
    const path = String(file).replaceAll("\\", "/");
    if (/\.ts$/.test(path) && !path.startsWith("i18n/")) engine.push(fs.readFileSync(new URL(`${dir}${path.split("/").map(encodeURIComponent).join("/")}`, import.meta.url), "utf8"));
  }
}
const ENGINE = engine.join("\n").replaceAll('\\"', '"');
const PIECES = {
  "Cosmic Omen (Woe)": ["(${OMEN_WORDS[omen]})`", 'woe: "Woe"'],
  "Adjusted by ": ['`${own ? "Adjusted" : "Corrected"} by ${'],
  " will not be prepared. (": [" will not be prepared.`", "`${result.note} (${"],
  " is no longer prepared. Preparing it again takes a long rest. (": [" is no longer prepared. Preparing it again takes a long rest.`", "`${result.note} (${"],
  " will be prepared after the next long rest. (": [" will be prepared after the next long rest.`", "`${result.note} (${"],
  " save succeeded)": [' save ${saved ? "succeeded" : "failed"})`'],
  " lasts until the start of their next turn": [" lasts until the ${use.until.edge} of ${", " lasts until the ${rider.until.edge} of ${"],
  " lasts until the end of their next turn": [" lasts until the ${use.until.edge} of ${", " lasts until the ${rider.until.edge} of ${"],
  "their echo is gone: it was destroyed or dismissed": ["`their echo is gone: ${why}`", '"it was destroyed or dismissed"'],
  "their echo is gone: dismissed": ['ctx.sheet.id, "dismissed")'],
  "their echo is gone: it ended ": ["`it ended ${name}'s turn more than 30 feet from them`"],
  "their spellbook mind is gone: it was more than ": ["`their spellbook mind is gone: ${why}`", '"it was more than 300 feet from them"'],
  "their spellbook mind is gone: it went more than ": ['"it went more than 300 feet from them"'],
  ": ablaze": [': ${lit ? "ablaze" : "put out"}`'],
  ": put out": [': ${lit ? "ablaze" : "put out"}`'],
  ...Object.fromEntries(["slay", "charge", "rest", "level"].map((on) => [`growth from ${on}`, ["`growth from ${happening.on}`", `on: "${on}"`]])),
  "Took off ": ['`${on ? "Put on" : "Took off"} ${row.name}`'],
  " days of a ": [' day${days === 1 ? "" : "s"} of a ${affordable} lifestyle`'],
  " for raw materials for ": ["`raw materials for ${item}`"],
  " for training in ": ["`training in ${subject}`"],
  " for research into ": ["`research into ${topic}`"],
  " for passage to ": ["`passage to ${destName}`"],
  ...Object.fromEntries(["enemies_fled", "truce", "party_fled"].map((outcome) => [`encounter ended: ${outcome}`, ["`encounter ended: ${outcome}`", `"${outcome}"`]])),
  " from inside on its own turn": [' from inside ${turn === enemyId ? "on its own turn" : "this turn"}`'],
  " from inside this turn": [' from inside ${turn === enemyId ? "on its own turn" : "this turn"}`'],
  " is taken out of the fight": ["`left behind as ${enemy.displayName} ${going}`", '"is taken out of the fight"'],
  " vanishes from this plane": ['"vanishes from this plane"'],
};
test("the engine still writes the words of every sentence", () => {
  const lost = [];
  for (const line of [...AUDIT_EXACT, ...SURE, ...AUDIT_WIDE, ...AUDIT_FEATURES]) {
    for (const words of says(line).split(/\{\w+\}/)) {
      if (words.replace(/[^A-Za-z]/g, "").length < 5) continue;
      for (const piece of PIECES[words] ?? [words]) if (!ENGINE.includes(piece)) lost.push(`${says(line)}\n    ${JSON.stringify(piece)}`);
    }
  }
  assert.deepEqual(lost, [], lost.join("\n"));
});

console.log(`test-audit-lines: ${passed} passed`);
