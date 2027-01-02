// Issue 1499: the milestones of a character's chronicle ("Bram left the
// party.", "Bought Torch x2 for 2 cp.") read in English in the Log and on the
// character's page. The engine keeps its English, the model reads the same
// rows; the two screens translate them as they show them
// (src/lib/i18n/chronicle-lines.ts). Every expected line is read from the
// catalogs, never written here, and a sentence the engine rewords fails here
// instead of going back to English unseen.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-jsx.mjs", import.meta.url);

await import("../src/lib/i18n/line-readers-install.ts");
const { chronicleWords } = await import("../src/lib/i18n/line-readers.ts");
const { CHRONICLE_SENTENCES } = await import("../src/lib/i18n/chronicle-lines.ts");
const { translate, installCatalog } = await import("../src/lib/i18n/translate.ts");
const { contentName } = await import("../src/lib/content/names.ts");
const { formatPrice } = await import("../src/lib/srd/currency.ts");
const { departureHow } = await import("../src/lib/dm/departure-logic.ts");
const { stashNote } = await import("../src/lib/dm/party-stash-logic.ts");
const { tradeSummary } = await import("../src/lib/dm/trade-logic.ts");

const LOCALES = ["fr", "es", "de", "zh", "tr", "ru"];
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const catalogs = {};
for (const code of LOCALES) {
  catalogs[code] = JSON.parse(read(`src/lib/i18n/${code}.json`));
  // The names of spells and items come with each language.
  await import(`../src/lib/i18n/${code}-catalog.ts`);
  installCatalog(code, catalogs[code]);
}
const tFor = (locale) => Object.assign((key, vars) => translate(locale, key, vars), { locale });

const fill = (line, vars) => line.replace(/\{(\w+)\}/g, (_, slot) => {
  assert.ok(vars[slot] !== undefined, `a sample for {${slot}} in "${line}"`);
  return String(vars[slot]);
});
function expected(locale, key, vars = {}) {
  const line = catalogs[locale].messages[key];
  assert.ok(line, `${locale} carries "${key}"`);
  return fill(line, vars);
}
// `vars` is asked of the reader's language where it is a function.
function shows(raw, key, vars = {}) {
  for (const locale of LOCALES) assert.equal(chronicleWords(tFor(locale), raw), expected(locale, key, typeof vars === "function" ? vars(locale) : vars), `${locale}: ${raw}`);
  assert.equal(chronicleWords(tFor("en"), raw), raw, "the English screen keeps the engine's words");
}
function stays(raw) {
  for (const locale of LOCALES) assert.equal(chronicleWords(tFor(locale), raw), raw, `${locale}: ${raw}`);
}

let passed = 0;
function test(name, run) {
  try {
    run();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    throw error;
  }
}

const says = (line) => (typeof line === "string" ? line : line.says);
const shown = (line) => (typeof line === "string" ? line : line.shows);
// Names no table knows, so that they read the same in every language.
const SAMPLE = { name: "Mira", other: "Bram", partner: "Bram", faction: "The Lantern Watch", level: 5, item: "Moonwake Lantern", spell: "Ashfall Hymn", shop: "the Rusty Nail", reason: "she goes home. For good", cause: "Ashfall", note: "Under the old oak", give: "Moonwake Lantern x2", want: "Saltglass", put: "Moonwake Lantern x2", took: "Saltglass", things: "Saltglass" };
const PRICE = "3 gp 5 sp";

test("every sentence of the table reads as the catalog's in every language", () => {
  for (const line of CHRONICLE_SENTENCES) {
    const raw = fill(says(line), { ...SAMPLE, price: PRICE });
    const tail = says(line).endsWith(": {note}") ? ` ${SAMPLE.note}` : "";
    for (const locale of LOCALES) {
      assert.equal(chronicleWords(tFor(locale), raw), expected(locale, shown(line), { ...SAMPLE, price: formatPrice(350, " ", locale) }) + tail, `${locale}: ${raw}`);
    }
    assert.equal(chronicleWords(tFor("en"), raw), raw);
  }
});

// The producers' files, and the words the source assembles from pieces.
const ENGINE = [
  "src/app/api/campaigns/[campaignId]/companions/adopt/route.ts", "src/app/api/campaigns/[campaignId]/companions/[characterId]/route.ts",
  ...["companion-level", "companion-tools", "death", "departure", "departure-logic", "enemy-damage", "exhaustion-death", "leave-table", "level-up-tracks", "mt-fb-rage-death", "mutations", "party-stash-logic", "purchase-math", "relationship-subject", "relationship-tools", "scheme-tools", "sheet-foe-damage", "shop-tools", "trade-logic", "turncoat"].map((file) => `src/lib/dm/${file}.ts`),
].map(read).join("\n");
const PIECES = {
  " joined the party as an AI companion (party).": [" joined the party as an AI companion (${kind})."],
  " joined the party as an AI companion (guest).": [" joined the party as an AI companion (${kind})."],
  " left the party.": [' left the party${reason ? `: ${reason}` : "."}'],
  " left the party: ": [' left the party${reason ? `: ${reason}` : "."}'],
  " left the party: the party lead sent them on their way": ['"the party lead sent them on their way"'],
  " left the party: the fight ended": ['dismissGuestCompanions(campaign, "the fight ended")'],
  " offers nothing to ": ['"nothing"', " offers ${"],
};
test("the engine still writes the words of every sentence", () => {
  const lost = [];
  for (const line of CHRONICLE_SENTENCES) {
    for (const words of says(line).split(/\{\w+\}/)) {
      if (words.replace(/[^A-Za-z]/g, "").length < 5) continue;
      const cause = /^Died: (.+)\.$/.exec(words);
      const how = /^ left the party: ([A-Z].+)$/.exec(words);
      const pieces = PIECES[words] ?? [cause ? `"${cause[1]}"` : how ? how[1] : words.replace(/: $/, "")];
      for (const piece of pieces) if (!ENGINE.includes(piece)) lost.push(`${says(line)}: ${JSON.stringify(piece)}`);
    }
  }
  assert.deepEqual(lost, [], lost.join("\n"));
});

test("a companion who leaves, in every way they do", () => {
  const seen = new Set();
  for (const response of ["walk_out", "slip_away", "report", "confront", "bide_strike"]) {
    for (const where of ["fight", "night", "split", "road", "scene"]) seen.add(departureHow(response, where));
  }
  assert.ok(seen.size >= 9, [...seen].join("; "));
  for (const how of seen) shows(`Bram left the party: ${how}`, `{name} ${how[0].toLowerCase()}${how.slice(1)}.`, { name: "Bram" });
});

test("items, spells and coins read in the language when the rules know them", () => {
  const item = (name) => (locale) => contentName("items", name, locale);
  const [rope, torch] = [item("Rope, hempen (50 feet)"), item("Torch")];
  assert.notEqual(torch("fr"), "Torch");
  shows("Acquired Torch x3.", "Acquired {item}.", (locale) => ({ item: `${torch(locale)} x3` }));
  shows(`Bought Torch x3 for ${formatPrice(3)}.`, "Bought {item} for {price}.", (locale) => ({ item: `${torch(locale)} x3`, price: formatPrice(3, " ", locale) }));
  shows(stashNote("Mira", "Rope, hempen (50 feet), Torch x2, 5 gp", "Moonwake Lantern"), "{name} puts {put} in the party stash and takes {took}.", (locale) => ({
    name: "Mira",
    put: `${rope(locale)}, ${torch(locale)} x2, ${formatPrice(500, " ", locale)}`,
    took: "Moonwake Lantern",
  }));
  shows("Learned the spell Bless.", "Learned the spell {spell}.", (locale) => ({ spell: contentName("spells", "Bless", locale) }));
  shows("Died: Power Word Kill.", "Died: {cause}.", (locale) => ({ cause: contentName("spells", "Power Word Kill", locale) }));
  // A blow that killed is read as the log reads its reason.
  shows("Died: Ogre's Longsword.", "Died: {cause}.", (locale) => ({ cause: expected(locale, "{who}'s {weapon}", { who: "Ogre", weapon: contentName("items", "Longsword", locale) }) }));
});

test("a trade says who gives what, and a gift is no trade", () => {
  const lamp = [{ name: "Moonwake Lantern", qty: 2 }];
  const offer = { toCharacterId: "b", give: lamp, giveCp: 0, want: [], wantCp: 500 };
  const price = (locale) => formatPrice(500, " ", locale);
  shows(tradeSummary(offer, "Mira", "Bram"), "{name} offers {give} to {partner} for {want}", (locale) => ({ name: "Mira", partner: "Bram", give: "Moonwake Lantern x2", want: price(locale) }));
  shows(tradeSummary({ ...offer, wantCp: 0 }, "Mira", "Bram"), "{name} gives {give} to {partner}", { name: "Mira", partner: "Bram", give: "Moonwake Lantern x2" });
  shows(tradeSummary({ ...offer, give: [] }, "Mira", "Bram"), "{partner} gives {want} to {name}", (locale) => ({ name: "Mira", partner: "Bram", want: price(locale) }));
  // An item may hold the words the sentence turns on.
  const ticket = [{ name: "Ticket to Saltmere", qty: 1 }];
  shows(tradeSummary({ ...offer, give: ticket, want: [{ name: "Tonic for coughs", qty: 1 }], wantCp: 0 }, "Mira", "Bram"), "{name} offers {give} to {partner} for {want}", { name: "Mira", partner: "Bram", give: "Ticket to Saltmere", want: "Tonic for coughs" });
});

test("an unknown thing's true name is read when the rules know the item", () => {
  const raw = "Cloudy vial turned out to be Potion of Healing.";
  assert.notEqual(contentName("items", "Potion of Healing", "fr"), "Potion of Healing");
  for (const locale of LOCALES) {
    // A language with no name for the item keeps the whole line in English.
    const item = contentName("items", "Potion of Healing", locale);
    assert.equal(chronicleWords(tFor(locale), raw), item === "Potion of Healing" ? raw : expected(locale, "{from} turned out to be {item}.", { from: "Cloudy vial", item }), locale);
  }
  stays("The stranger turned out to be Mira's brother.");
});

test("what the model or a person wrote stays as written", () => {
  for (const words of [
    "Mira stood before the queen and refused her crown.",
    "Acquired the deed to the tavern.",
    "Learned the spell of binding from the hermit.",
    "Bought a horse for 50 gp.",
    "Mira offers her sword to the queen for peace.",
    "The old duke betrayed Mira",
    "At the gate, the guard swore: Bram left the party.",
    "Bram wept. Mira left the party.",
    "",
  ]) stays(words);
});

console.log(`chronicle lines: ${passed} checks passed.`);
