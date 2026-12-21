// contentName finds a two-word name in either word order, in every language
// with a names table: the tables key a subrace base-first ("dwarf-mountain",
// French and Russian), in the displayed order ("mountain-dwarf", Turkish), or
// both (German, Chinese), while a sheet stores the id in one order and the
// label in the other. Every expected name is read from the locale's own
// table, never written here.
import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);

const { contentName, partyIdentityName, speciesTraitName } = await import("../src/lib/content/names.ts");
const { speciesNameFor } = await import("../src/lib/characters/class-words.ts");
const { frTables, nameTables } = await import("../src/lib/i18n/fr-tables.ts");

// Before a language's catalog arrives, its names read in English: the order
// fallback does not invent a table.
assert.equal(contentName("species", "Mountain Dwarf", "tr"), "Mountain Dwarf");

for (const catalog of ["fr", "de", "ru", "tr", "zh"]) {
  await import(`../src/lib/i18n/${catalog}-catalog.ts`);
}

// A locale's table as contentName reads it: French the official names over
// its own translations, any other language its one table.
function table(locale, name) {
  if (locale === "fr") {
    return { ...(frTables().translated[name] ?? {}), ...(frTables().names[name] ?? {}) };
  }
  return nameTables(locale)?.[name] ?? {};
}

const asName = (slug) => slug.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
const reversed = (slug) => slug.split("-").reverse().join("-");

// Two-word keys a table carries in one order only, the case the fallback is
// for. Keys with a source prefix ("name:") or digits are left out: they are
// not a displayed name.
function oneOrderKeys(entries) {
  return Object.keys(entries).filter((key) => /^[a-z]+-[a-z]+$/.test(key) && !(reversed(key) in entries) && !(`name:${reversed(key)}` in entries));
}

const checked = {};
for (const locale of ["fr", "de", "ru", "tr", "zh"]) {
  for (const name of ["species", "monsters", "spells"]) {
    const entries = table(locale, name);
    for (const key of oneOrderKeys(entries)) {
      const other = asName(reversed(key));
      assert.equal(contentName(name, other, locale), entries[key], `${locale} ${name}: "${other}" should read the "${key}" name`);
      // A row's slug in the other order meets the key as well.
      assert.equal(contentName(name, { slug: reversed(key), name: other }, locale), entries[key], `${locale} ${name}: slug ${reversed(key)}`);
      checked[locale] = (checked[locale] ?? 0) + 1;
    }
  }
}
// The tables give the fallback something to find in each language that keys
// a name one way only: French, Russian and Turkish species at least.
for (const locale of ["fr", "ru", "tr"]) {
  assert(checked[locale] > 0, `${locale}: no one-order key was checked`);
}

// The case of #1499: a French sheet's "Mountain Dwarf" label and a Turkish
// sheet's "dwarf-mountain" id.
assert.equal(contentName("species", "Mountain Dwarf", "fr"), table("fr", "species")["dwarf-mountain"]);
assert.equal(contentName("species", "Stout Halfling", "fr"), table("fr", "species")["halfling-stout"]);
assert.equal(speciesNameFor({ race: "dwarf-mountain", raceLabel: "Mountain Dwarf" }, "fr"), table("fr", "species")["dwarf-mountain"]);
assert.equal(speciesNameFor({ race: "dwarf-mountain" }, "tr"), table("tr", "species")["mountain-dwarf"]);
assert.equal(speciesNameFor({ race: "halfling-stout", raceLabel: "Stout Halfling" }, "ru"), table("ru", "species")["halfling-stout"]);

// A name the table carries in its own order reads that entry, even where the
// other order carries a different spelling (Russian "Giant Ape" and "Ape,
// Giant"): the fallback only runs after a miss.
const ruMonsters = table("ru", "monsters");
assert.notEqual(ruMonsters["giant-ape"], ruMonsters["ape-giant"]);
assert.equal(contentName("monsters", "Giant Ape", "ru"), ruMonsters["giant-ape"]);
assert.equal(contentName("monsters", "Ape Giant", "ru"), ruMonsters["ape-giant"]);

// A species trait is keyed by its species in the displayed order
// ("mountain-dwarf:…" in French and Russian): a sheet storing the id
// "dwarf-mountain" reads the same trait name.
for (const locale of ["fr", "ru"]) {
  const traits = table(locale, "speciesTraits");
  const keys = Object.keys(traits).filter((key) => /^(mountain-dwarf|stout-halfling):[a-z-]+$/.test(key));
  assert(keys.length > 0, `${locale}: no subrace trait to check`);
  for (const key of keys) {
    const [species, trait] = key.split(":");
    const line = asName(trait);
    // Skip a line another entry translates first (a catalog line by context).
    const direct = speciesTraitName(species, line, locale);
    if (direct !== traits[key]) continue;
    assert.equal(speciesTraitName(reversed(species), line, locale), traits[key], `${locale} trait ${key} by ${reversed(species)}`);
  }
}

// An old party note's "<species> <class>" finds its species in either order.
{
  const species = table("tr", "species");
  const classes = table("tr", "classes");
  assert.equal(partyIdentityName("Dwarf Mountain Fighter", "tr"), `${species["mountain-dwarf"]}, ${classes.fighter}`);
  assert.equal(partyIdentityName("Mountain Dwarf Fighter", "tr"), `${species["mountain-dwarf"]}, ${classes.fighter}`);
}

// What no table carries in either order still reads in English, and so does
// a homebrew row, a one-word miss, and English itself.
assert.equal(contentName("species", "Moon Dwarf", "fr"), "Moon Dwarf");
assert.equal(contentName("species", { name: "Mountain Dwarf", source: "homebrew" }, "tr"), "Mountain Dwarf");
assert.equal(contentName("species", "Kenku", "fr"), "Kenku");
assert.equal(contentName("species", "Mountain Dwarf", "en"), "Mountain Dwarf");
// Gear keys a gearKey, not a slug: its lookup is unchanged.
assert.equal(contentName("items", "Rope Hempen", "fr"), contentName("gear", "Rope Hempen", "fr"));

console.log(`contentName word order: ${Object.entries(checked).map(([locale, count]) => `${locale} ${count}`).join(", ")} one-order names found the other way, direct keys first`);
