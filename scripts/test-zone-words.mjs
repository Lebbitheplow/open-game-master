// Issue 1499: the board's spell areas and what a walk, a pit or something
// unseen does to a creature showed the engine's English at a table in another
// language ("Goblin 1 fails its DEX save against Web (DC 15)."). The engine
// keeps its English, which the model reads; the board and the feed read it in
// the reader's language as they show it (src/lib/battlemap/zone-words.ts,
// zone-note-words.ts). Every expected line comes from the catalog, never from
// here, and each sample is checked against the source that writes it.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
// The name tables come with each language's catalog.
for (const code of LOCALES) await import(`../src/lib/i18n/${code}-catalog.ts`);
// And so do the readers of the engine's notes (line-readers.ts).
await import("../src/lib/i18n/line-readers-install.ts");

const { zoneName, zoneLabel, stageRowLabel, stageRowNote, SILENCE_NOTE } = await import("../src/lib/battlemap/zone-words.ts");
const { translateZoneNote } = await import("../src/lib/battlemap/zone-note-words.ts");
const { translateMoveLine } = await import("../src/lib/battlemap/move-note-words.ts");
const { conditionWord } = await import("../src/lib/battlemap/hand-display.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { damageWords } = await import("../src/lib/dm/damage-logic.ts");
const { inMetres, readsMetres } = await import("../src/lib/i18n/distance.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { translateSystemNote } = await import("../src/app/campaigns/[campaignId]/MessageParts.tsx");

const source = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const catalogs = {};
for (const code of LOCALES) {
  const catalog = JSON.parse(source(`src/lib/i18n/${code}.json`));
  catalogs[code] = catalog.messages;
  installCatalog(code, catalog);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });
const enT = tFor("en");

function expected(locale, key, vars = {}) {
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

// ---- the areas ----

const TABLES = {};
for (const file of ["features", "gear", "genre-b", "genre-cc-a", "genre-gh", "mt-fb", "spells"]) {
  const table = await import(`../src/lib/battlemap/zones-${file}.ts`);
  for (const [name, rows] of Object.entries(table)) if (/ZONE_ROWS$/.test(name)) Object.assign(TABLES, rows);
}

test("what every area does is a line of every catalog", () => {
  const rows = Object.entries(TABLES);
  assert.ok(rows.length > 60, `only ${rows.length} areas read`);
  for (const [name, row] of rows) {
    const zone = { spell: "Moonbeam", label: `Moonbeam: ${row.summary}`, summary: row.summary };
    assert.equal(zoneLabel(zone, enT), zone.label, `English: ${name}`);
    for (const locale of LOCALES) {
      assert.equal(zoneLabel(zone, tFor(locale)), expected(locale, "{name}: {what}", { name: contentName("spells", "Moonbeam", locale), what: expected(locale, row.summary) }), `${locale}: ${name}`);
    }
  }
});

test("the board is sent the summary its label ends with", () => {
  const view = source("src/lib/dm/zone-view.ts");
  assert.ok(view.includes("label: `${zone.spell}: ${row.summary}`"));
  assert.ok(view.includes("summary: row.summary"));
});

test("an area from a server older than the summary keeps its label", () => {
  assert.equal(zoneLabel({ spell: "Web", label: "Web: difficult terrain" }, tFor("fr")), "Web: difficult terrain");
});

test("an area no rules table names still reads in every language", () => {
  // Rows laid under another name than their own: what an upgrade changes, and
  // a set trap, which carries its trap's name (set-traps.ts).
  const otherName = new Set(["disciplined smoke", "the last dawn", "rat tide grown", "threshold sigil", "set trap"]);
  for (const name of Object.keys(TABLES)) {
    if (otherName.has(name)) continue;
    const shown = name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
    assert.equal(zoneName(shown, enT), shown);
    for (const locale of LOCALES) {
      const known = contentName("spells", shown, locale) !== shown;
      const read = zoneName(shown, tFor(locale));
      if (known) assert.equal(read, contentName("spells", shown, locale), `${locale}: ${shown}`);
      // French names every one; elsewhere a spell may have no table yet.
      if (locale === "fr" && name !== "silence") assert.notEqual(read, shown, `fr: ${shown}`);
    }
  }
});

test("an area a table named itself keeps its name", () => {
  for (const locale of LOCALES) assert.equal(zoneName("Mira's Humming Hedge", tFor(locale)), "Mira's Humming Hedge");
});

test("a figure's own condition, and the Silence it stands in, read in the language", () => {
  assert.equal(stageRowLabel("Deafened (Silence)", enT), "Deafened (Silence)");
  assert.equal(stageRowNote(SILENCE_NOTE, enT), SILENCE_NOTE);
  assert.ok(source("src/lib/battlemap/view-moves.ts").includes("label: `Deafened (${inside.spell})`, note: SILENCE_NOTE"));
  for (const locale of LOCALES) {
    const t = tFor(locale);
    assert.equal(stageRowLabel("Deafened (Silence)", t), expected(locale, "Deafened ({spell})", { spell: contentName("spells", "Silence", locale) }));
    assert.equal(stageRowNote(SILENCE_NOTE, t), expected(locale, SILENCE_NOTE));
    assert.equal(stageRowLabel("prone", t), conditionWord("prone", t, locale));
    // Rows the server already worded in the table's language.
    assert.equal(stageRowLabel("Concentration : Toile", t), "Concentration : Toile");
    assert.equal(stageRowNote("a note of the table's own", t), "a note of the table's own");
  }
});

// ---- the notes ----

const ZT = "src/lib/dm/zone-triggers.ts";
const PZ = "src/lib/dm/pet-zones.ts";
const SA = "src/lib/dm/spell-aura.ts";
const DR = "src/lib/dm/drops.ts";
const PT = "src/lib/dm/pet-tools.ts";
const G = "Goblin 1";
const at = { x: 3, y: 4 };
const FAILS = "{name} fails its {ability} save against {spell} (DC {dc}).";
const MAKES = "{name} makes its {ability} save against {spell} (DC {dc}).";
const pit = "{name} falls {feet} feet into the pit at ({x},{y})";
const chasm = "{name} falls {feet} feet into the chasm at ({x},{y})";

// The engine's sentence, the keys it shows as, its names, and a piece of the
// source that writes it.
const LINES = [
  ["Goblin 1 fails its DEX save against Web (DC 15).", FAILS, { name: G, ability: "DEX", spell: "Web", dc: 15 }, ZT, '"fails" : "makes"} its ${trigger.save.toUpperCase()} save against ${zone.spell} (DC ${dc}).'],
  ["Wolf makes its CON save against Moonbeam (DC 14).", MAKES, { name: "Wolf", ability: "CON", spell: "Moonbeam", dc: 14 }, PZ, '"fails" : "makes"} its ${trigger.save.toUpperCase()} save against ${zone.spell} (DC ${dc}).'],
  ["Mira fails the WIS save against Spirit Guardians (DC 13).", FAILS, { name: "Mira", ability: "WIS", spell: "Spirit Guardians", dc: 13 }, ZT, '"fails" : "makes"} the ${trigger.save.toUpperCase()} save against ${zone.spell} (DC ${dc}).'],
  ["Mira makes the STR save against Gust of Wind (DC 13).", MAKES, { name: "Mira", ability: "STR", spell: "Gust of Wind", dc: 13 }, ZT, "} the ${trigger.save.toUpperCase()} save"],
  ["Goblin 1 makes its INT save against Warding Sigil (DC 13).", MAKES, { name: G, ability: "INT", spell: "Warding Sigil", dc: 13 }, ZT, "} its ${trigger.save.toUpperCase()} save"],
  ["Goblin 1 loses its concentration on Bless.", "{name} loses its concentration on {spell}.", { name: G, spell: "Bless" }, ZT, "loses its concentration on ${spell}."],
  ["Mira loses their concentration on Bless.", "{name} loses its concentration on {spell}.", { name: "Mira", spell: "Bless" }, ZT, "loses their concentration on ${spell}."],
  ["Mira's beaked mask keeps out Cloudkill.", "{name}'s beaked mask keeps out {spell}.", { name: "Mira", spell: "Cloudkill" }, ZT, "'s beaked mask keeps out ${zone.spell}."],
  ["Evasion: Mira takes no damage.", "Evasion: {name} takes no damage.", { name: "Mira" }, "src/lib/srd/trait-rules.ts", '"no damage" : "half damage"'],
  ["Evasion: Mira takes half damage.", "Evasion: {name} takes half damage.", { name: "Mira" }, ZT, "Evasion: ${sheet.name} takes ${taken.evasion}."],
  ...[
    ["entering Web", "entering {spell}", "Web", "entering ${zone.spell}"],
    ["moving through Spike Growth", "moving through {spell}", "Spike Growth", "moving through ${zone.spell}"],
    ["Moonbeam", "{spell}", "Moonbeam", ": `${zone.spell}`"],
  ].flatMap(([said, why, spell, wrote]) => [
    [`Mira takes 7 piercing damage from ${said}.`, `{name} takes {amount} {type} damage from ${why}.`, { name: "Mira", amount: 7, type: "piercing", spell }, ZT, wrote],
    [`Mira takes 7 damage from ${said}.`, `{name} takes {amount} damage from ${why}.`, { name: "Mira", amount: 7, spell }, ZT, "damage from ${why}."],
    [`Goblin 1 takes no damage from ${said}.`, `{name} takes no damage from ${why}.`, { name: G, spell }, SA, "takes no damage from ${why}."],
    [`Goblin 1 absorbs the fire from ${said} and regains 12 hit points.`, `{name} absorbs the {type} from ${why} and regains {amount} hit points.`, { name: G, type: "fire", amount: 12, spell }, SA, "absorbs the ${type} from ${why} and regains ${absorbed} hit points."],
    [`Goblin 1 takes 7 fire damage from ${said} and falls.`, [`{name} takes {amount} {type} damage from ${why}.`, "{name} falls."], { name: G, amount: 7, type: "fire", spell }, SA, " and falls."],
    [`Goblin 1 takes 7 damage from ${said} and falls.`, [`{name} takes {amount} damage from ${why}.`, "{name} falls."], { name: G, amount: 7, spell }, SA, " and falls."],
    [
      `Troll takes 7 cold damage from ${said} and falls at 0 hit points, not dead: it regenerates at the start of its turn unless what stops it has landed.`,
      [`{name} takes {amount} {type} damage from ${why}.`, "{name} falls at 0 hit points, not dead: it regenerates at the start of its turn unless what stops it has landed."],
      { name: "Troll", amount: 7, type: "cold", spell },
      SA,
      " and falls at 0 hit points, not dead: it regenerates at the start of its turn unless what stops it has landed.",
    ],
  ]),
  ["Goblin 1 is seen as it enters Sanctified Ground.", "{name} is seen as it enters {spell}.", { name: G, spell: "Sanctified Ground" }, ZT, "is seen as it enters ${zone.spell}."],
  ["Goblin 1 is prone by Grease.", "{name} is prone by {spell}.", { name: G, spell: "Grease" }, ZT, "is ${trigger.condition} by ${zone.spell}."],
  ["Goblin 1 is restrained by Web.", "{name} is restrained by {spell}.", { name: G, spell: "Web" }, PZ, "is ${trigger.condition} by ${zone.spell}."],
  ["Mira is caltrops wound by Caltrops.", "{name} is caltrops wound by {spell}.", { name: "Mira", spell: "Caltrops" }, "src/lib/battlemap/zones-gear.ts", 'CALTROPS_WOUND = "caltrops wound"'],
  ["Mira is distracted by rats by Rat Tide.", "{name} is distracted by rats by {spell}.", { name: "Mira", spell: "Rat Tide" }, ZT, "is ${trigger.condition} by ${zone.spell}."],
  ["Goblin 1 spends its action this turn retching.", "{name} spends its action this turn retching.", { name: G }, ZT, "spends its action this turn retching."],
  ["Mira spends their action this turn retching.", "{name} spends its action this turn retching.", { name: "Mira" }, ZT, "spends their action this turn retching."],
  ["Goblin 1 is pushed to (3,4).", "{name} is pushed to ({x},{y}).", { name: G, ...at }, ZT, "is pushed to (${at.x},${at.y})."],
  ["Mira is pushed out of the saddle to (3,4).", "{name} is pushed out of the saddle to ({x},{y}).", { name: "Mira", ...at }, ZT, "is pushed out of the saddle to (${at.x},${at.y})."],
  ["Mira moves carefully through Caltrops at half speed and needs no save.", "{name} moves carefully through {spell} at half speed and needs no save.", { name: "Mira", spell: "Caltrops" }, ZT, "moves carefully through ${zone.spell} at half speed and needs no save."],
  ["The creature moves carefully through Caltrops at half speed and needs no save.", "The creature moves carefully through {spell} at half speed and needs no save.", { spell: "Caltrops" }, ZT, '?? "The creature"'],
  ["It is held fast at (3,4).", "It is held fast at ({x},{y}).", at, ZT, "It is held fast at (${stopAt.x},${stopAt.y})."],
  ["Wolf is held fast at (3,4).", "{name} is held fast at ({x},{y}).", { name: "Wolf", ...at }, ZT, "${petName} is held fast at (${stopAt.x},${stopAt.y})."],
  ["Cloudkill drifts 10 feet away from Mira to (3,4).", "{spell} drifts 10 feet away from {name} to ({x},{y}).", { spell: "Cloudkill", name: "Mira", ...at }, ZT, "drifts 10 feet away from ${zone.casterName} to (${origin.x},${origin.y})."],
  ["The ground heaves under Earthquake.", "The ground heaves under {spell}.", { spell: "Earthquake" }, ZT, "The ground heaves under ${zone.spell}."],
  ["Goblin 1 falls into the pit at (3,4).", "{name} falls into the pit at ({x},{y}).", { name: G, ...at }, DR, "falls into the ${into} at ${where}."],
  ["Goblin 1 falls into the chasm at (3,4).", "{name} falls into the chasm at ({x},{y}).", { name: G, ...at }, DR, "falls into the ${into} at ${where}."],
  ["Goblin 1 falls 5 feet into the pit at (3,4).", `${pit}.`, { name: G, feet: 5, ...at }, DR, "feet into the pit at ${where}${hurt}"],
  ["Goblin 1 falls 5 feet into the pit at (3,4) and has to climb out.", `${pit} and has to climb out.`, { name: G, feet: 5, ...at }, DR, '" and has to climb out"'],
  ["Goblin 1 falls 20 feet into the pit at (3,4) (20 ft: 2d6 = 7 bludgeoning).", `${pit}: {dice} = {amount} bludgeoning.`, { name: G, feet: 20, dice: "2d6", amount: 7, ...at }, "src/lib/dm/enemy-fall.ts", "${feet} ft: ${dice} = ${outcome.total} bludgeoning"],
  ["Goblin 1 falls 20 feet into the pit at (3,4) (20 ft: 2d6 = 7 bludgeoning) and has to climb out.", `${pit}: {dice} = {amount} bludgeoning, and has to climb out.`, { name: G, feet: 20, dice: "2d6", amount: 7, ...at }, DR, '" and has to climb out"'],
  ["Goblin 1 falls 60 feet into the chasm at (3,4) and is out of the fight.", `${chasm} and is out of the fight.`, { name: G, feet: 60, ...at }, DR, "feet into the chasm at ${where}${hurt} and is out of the fight."],
  ["Goblin 1 falls 60 feet into the chasm at (3,4) (60 ft: 6d6 = 21 bludgeoning) and is out of the fight.", `${chasm}: {dice} = {amount} bludgeoning, and is out of the fight.`, { name: G, feet: 60, dice: "6d6", amount: 21, ...at }, DR, "${hurt} and is out of the fight."],
  ["Wolf falls 20 feet into the pit at (3,4): 7 bludgeoning, prone at the bottom.", `${pit}: {amount} bludgeoning, prone at the bottom.`, { name: "Wolf", feet: 20, amount: 7, ...at }, DR, '", prone at the bottom."'],
  ["Wolf falls 60 feet into the chasm at (3,4): 21 bludgeoning, and makes its way back up to Mira.", `${chasm}: {amount} bludgeoning, and makes its way back up to {owner}.`, { name: "Wolf", owner: "Mira", feet: 60, amount: 21, ...at }, DR, ", and makes its way back up to ${own.owner.name}."],
  [
    "Spirit falls 20 feet into the pit at (3,4): 7 bludgeoning. Spirit drops to 0 hit points and is gone. Mira can summon it again (summon_pet).",
    [`${pit}: {amount} bludgeoning.`, "{name} drops to 0 hit points and is gone.", ["{name} can summon it again (summon_pet).", { name: "Mira" }]],
    { name: "Spirit", feet: 20, amount: 7, ...at },
    PT,
    "drops to 0 hit points and is gone. ${sheet.name} can summon it again (summon_pet).",
  ],
  [
    "Owl falls 60 feet into the chasm at (3,4): 21 bludgeoning. Owl drops and dissolves into shimmering mist. Mira can resummon it by casting Find Familiar again (10 gp of incense, one hour).",
    [`${chasm}: {amount} bludgeoning.`, "{name} drops and dissolves into shimmering mist.", ["{name} can resummon it by casting Find Familiar again (10 gp of incense, one hour).", { name: "Mira" }]],
    { name: "Owl", feet: 60, amount: 21, ...at },
    PT,
    "drops and dissolves into shimmering mist. ${sheet.name} can resummon it by casting Find Familiar again (10 gp of incense, one hour).",
  ],
  ["Mira falls 20 feet into the pit at (3,4): 7 bludgeoning, prone at the bottom, and has to climb out.", `${pit}: {amount} bludgeoning, prone at the bottom, and has to climb out.`, { name: "Mira", feet: 20, amount: 7, ...at }, DR, "bludgeoning, prone at the bottom, and has to climb out."],
  ["Mira falls 60 feet into the chasm at (3,4): 21 bludgeoning, prone at the bottom, off the board until the GM places them back.", `${chasm}: {amount} bludgeoning, prone at the bottom, off the board until the GM places them back.`, { name: "Mira", feet: 60, amount: 21, ...at }, DR, "bludgeoning, prone at the bottom, off the board until the GM places them back."],
  ["Mira drops into the pit at (3,4), unhurt.", "{name} drops into the pit at ({x},{y}), unhurt.", { name: "Mira", ...at }, DR, "drops into the ${into} at ${where}, unhurt"],
  ["Mira drops into the chasm at (3,4), unhurt, and is off the board until the GM places them back.", "{name} drops into the chasm at ({x},{y}), unhurt, and is off the board until the GM places them back.", { name: "Mira", ...at }, DR, '", and is off the board until the GM places them back"'],
  ["Mira walks into something unseen at (3,4) and cannot go that way.", "{name} walks into something unseen at ({x},{y}) and cannot go that way.", { name: "Mira", ...at }, "src/app/api/campaigns/[campaignId]/battle-map/move/route.ts", "walks into something unseen at (${truth.bumped.x},${truth.bumped.y}) and cannot go that way."],
  ["Mira walks into something unseen at (3,4) and stops.", "{name} walks into something unseen at ({x},{y}) and stops.", { name: "Mira", ...at }, "src/app/api/campaigns/[campaignId]/battle-map/move/route.ts", "walks into something unseen at (${truth.bumped.x},${truth.bumped.y}) and stops."],
  ["Mira leaps into something unseen at (3,4) and comes down at (2,4).", "{name} leaps into something unseen at ({x},{y}) and comes down at ({x2},{y2}).", { name: "Mira", ...at, x2: 2, y2: 4 }, "src/lib/dm/jump-move.ts", "${bumpNote} and comes down at (${landing.x},${landing.y})."],
  ["Mira notices the Hunting Trap in passing (passive Perception 14 against DC 12) and stops short of it.", "{name} notices the {spell} in passing (passive Perception {amount} against DC {dc}) and stops short of it.", { name: "Mira", spell: "Hunting Trap", amount: 14, dc: 12 }, "src/lib/dm/set-traps.ts", "in passing (passive Perception ${passive} against DC ${spot.dc}) and stops short of it."],
  ["Goblin 1 steps on the Hunting Trap at (3,4) and springs it.", "{name} steps on the {spell} at ({x},{y}) and springs it.", { name: G, spell: "Hunting Trap", ...at }, "src/lib/dm/set-traps.ts", "at (${zone.origin.x},${zone.origin.y}) and springs it."],
];

// The names a sentence carries, as the reader's language has them.
function wordsOf(locale, vars) {
  const t = tFor(locale);
  return {
    ...vars,
    ...(vars.spell ? { spell: zoneName(vars.spell, t) } : {}),
    ...(vars.ability ? { ability: expected(locale, vars.ability) } : {}),
    ...(vars.type ? { type: damageWords(vars.type, locale) } : {}),
  };
}

// One sentence, or several joined; one with names of its own is a pair.
function reads(locale, keys, vars) {
  return (Array.isArray(keys) ? keys : [keys])
    .map((entry) => (Array.isArray(entry) ? entry : [entry, vars]))
    .map(([key, own]) => expected(locale, key, wordsOf(locale, own)))
    .join(" ");
}

test("the engine still writes each sentence this suite reads", () => {
  for (const [raw, , , file, wrote] of LINES) assert.ok(source(file).includes(wrote), `${file} no longer writes "${wrote}" (${raw})`);
});

test("each note reads as the catalog's sentence in every language, and in English as written", () => {
  for (const [raw, keys, vars] of LINES) {
    assert.equal(translateZoneNote(enT, raw), raw);
    for (const locale of LOCALES) assert.equal(translateMoveLine(tFor(locale), raw), reads(locale, keys, vars), `${locale}: ${raw}`);
  }
});

test("every condition an area lays has its sentence", () => {
  const laid = new Set(Object.values(TABLES).flatMap((row) => [row.trigger].flat().map((trigger) => trigger?.condition)).filter(Boolean));
  assert.ok(laid.has("restrained"), "the areas' conditions are read");
  for (const condition of laid) assert.ok(catalogs.fr[`{name} is ${condition} by {spell}.`], `no sentence for "${condition}"`);
});

test("a note of several sentences reads each in its place, and one nobody knows as written", () => {
  const note = "Mira fails the DEX save against Web (DC 15). Something hums in the dark. Mira is restrained by Web. It is held fast at (3,4).";
  for (const locale of LOCALES) {
    assert.equal(
      translateMoveLine(tFor(locale), note),
      [
        reads(locale, FAILS, { name: "Mira", ability: "DEX", spell: "Web", dc: 15 }),
        "Something hums in the dark.",
        reads(locale, "{name} is restrained by {spell}.", { name: "Mira", spell: "Web" }),
        reads(locale, "It is held fast at ({x},{y}).", at),
      ].join(" "),
      locale,
    );
  }
  assert.equal(translateMoveLine(enT, note), note);
});

test("what an area does after an opportunity attack reads too, and the feed shows the same words", () => {
  const raw = "Wolf 1 takes an opportunity attack as Mira pulls away: hit for 5 damage. Mira is prone by Grease.";
  const key = "{attacker} takes an opportunity attack as {walker} pulls away: hit for {damage} damage.";
  for (const locale of LOCALES) {
    const shown = `${expected(locale, key, { attacker: "Wolf 1", walker: "Mira", damage: 5 })} ${reads(locale, "{name} is prone by {spell}.", { name: "Mira", spell: "Grease" })}`;
    assert.equal(translateMoveLine(tFor(locale), raw), shown, locale);
    assert.equal(translateSystemNote(tFor(locale), raw), shown, locale);
  }
});

test("a name with a full stop, and one the engine made up, stay whole", () => {
  assert.equal(translateMoveLine(tFor("fr"), "St. Orla is pushed to (3,4)."), reads("fr", "{name} is pushed to ({x},{y}).", { name: "St. Orla", ...at }));
  assert.equal(
    translateMoveLine(tFor("fr"), "Mira is prone by Mira's Humming Hedge."),
    reads("fr", "{name} is prone by {spell}.", { name: "Mira", spell: "Mira's Humming Hedge" }),
  );
});

test("words close to the engine's, a person's own among them, stay as written", () => {
  for (const raw of [
    "the character is prone.",
    "Mira is loved by everyone.",
    "Mira takes seven damage from pride.",
    "I say \"the goblin falls into the pit\" and laugh.",
    "Mira is pushed to the edge.",
    "Mira is prone\nby Grease.",
  ]) {
    for (const locale of LOCALES) assert.equal(translateMoveLine(tFor(locale), raw), raw, `${locale}: ${raw}`);
  }
});

console.log(`zone-words: ${passed} passed`);
