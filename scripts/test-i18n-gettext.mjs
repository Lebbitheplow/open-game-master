import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { register } from "node:module";

register("./lib/register-routes.mjs", import.meta.url);

const { translate, translatePlural, catalogInstalled } = await import("../src/lib/i18n/translate.ts");

// 0. A catalog is installed, never imported by the translator: imported, its
// 1 MB rode in every page's first load (scripts/bundle-budget.json). Until it
// is in, French, Spanish, German and Chinese read English; the server's
// modules install them, a browser fetches each as its own chunk.
assert.equal(catalogInstalled("fr"), false);
assert.equal(catalogInstalled("es"), false);
assert.equal(catalogInstalled("de"), false);
assert.equal(catalogInstalled("zh"), false);
assert.equal(catalogInstalled("tr"), false);
assert.equal(catalogInstalled("ru"), false);
assert.equal(translate("ru", "Loading…"), "Loading…", "no catalog yet: the English source");
assert.equal(translate("fr", "Loading…"), "Loading…", "no catalog yet: the English source");
assert.equal(translate("es", "Loading…"), "Loading…", "no catalog yet: the English source");
assert.equal(translate("de", "Loading…"), "Loading…", "no catalog yet: the English source");
assert.equal(translate("zh", "Loading…"), "Loading…", "no catalog yet: the English source");
for (const file of ["../src/lib/i18n/translate.ts", "../src/lib/messages-logic.ts", "../src/lib/locale.tsx"]) {
  const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
  assert.doesNotMatch(source, /^import[^;]*(?:fr|es|de|zh|tr|ru)\.json/m, `${file} imports a catalog into every page`);
}
for (const locale of ["fr", "es", "de", "zh", "tr", "ru"]) {
  assert.ok(fs.readFileSync(new URL("../src/lib/i18n/catalog-loader.ts", import.meta.url), "utf8").includes(`import("./${locale}.json")`), `the browser fetches the ${locale} catalog on demand`);
  for (const file of ["../src/lib/request-locale.ts", "../src/app/layout.tsx", "../src/instrumentation.ts"]) {
    assert.ok(fs.readFileSync(new URL(file, import.meta.url), "utf8").includes(`i18n/${locale}-catalog`), `${file} installs the ${locale} catalog on the server`);
  }
}
// 0b. So are the readers of the engine's notes: 12 KiB gzip of sentence tables
// that an English screen never uses. Imported where they are shown, they put
// the table page over its budget.
{
  const LINE_READERS = ["i18n/fight-lines", "i18n/story-lines", "i18n/returned-lines", "battlemap/zone-note-words", "battlemap/cast-refusal-words", "i18n/turn-note-lines", "i18n/table-note-lines", "i18n/roll-note-lines", "i18n/audit-lines", "i18n/chronicle-lines", "i18n/world-fact-lines", "i18n/line-readers-install"];
  const MAY = ["src/lib/i18n/line-readers-install.ts", "src/lib/i18n/catalog-loader.ts", "src/lib/request-locale.ts", "src/app/layout.tsx", "src/instrumentation.ts"];
  const root = new URL("../", import.meta.url);
  const importers = fs.readdirSync(new URL("src/", root), { recursive: true })
    .map((file) => `src/${String(file).replaceAll("\\", "/")}`)
    // A route answers with them from the server, where their weight costs no page.
    .filter((file) => /\.tsx?$/.test(file) && !MAY.includes(file) && !file.startsWith("src/app/api/"))
    // One reader may ask another: they load together.
    .filter((file) => !LINE_READERS.some((module) => file === `src/lib/${module}.ts`))
    .filter((file) => {
      const text = fs.readFileSync(new URL(file.replaceAll("[", "%5B").replaceAll("]", "%5D"), root), "utf8");
      return LINE_READERS.some((module) => new RegExp(`from "(?:@/lib|\\.\\.?)/(?:[a-z0-9]+/)*${module.split("/").pop()}(?:\\.ts)?"`).test(text));
    });
  assert.deepEqual(importers, [], "only the installer imports the readers of the engine's notes");
  for (const file of MAY.slice(2)) {
    assert.ok(fs.readFileSync(new URL(file, root), "utf8").includes("i18n/line-readers-install"), `${file} installs the readers on the server`);
  }
  // A browser gets them with the first language that needs them.
  const { fightLine } = await import("../src/lib/i18n/line-readers.ts");
  const { loadCatalog } = await import("../src/lib/i18n/catalog-loader.ts");
  const note = "Bram has died of their wounds.";
  const spanish = Object.assign((key, vars) => translate("es", key, vars), { locale: "es" });
  assert.equal(fightLine(spanish, note), null, "not in yet: the engine's English");
  await loadCatalog("en");
  assert.equal(fightLine(spanish, note), null, "English never fetches them");
  await loadCatalog("es");
  assert.equal(fightLine(spanish, note), translate("es", "{name} has died of their wounds.", { name: "Bram" }));
  assert.notEqual(fightLine(spanish, note), note);
  // Out again: the checks below start with no catalog in.
  delete globalThis.__odmI18nCatalogs.es;
}
await import("../src/lib/i18n/fr-catalog.ts");
assert.equal(catalogInstalled("fr"), true);
assert.equal(catalogInstalled("es"), false, "one language's catalog is not another's");
await import("../src/lib/i18n/es-catalog.ts");
assert.equal(catalogInstalled("es"), true);
assert.equal(catalogInstalled("de"), false);
await import("../src/lib/i18n/de-catalog.ts");
assert.equal(catalogInstalled("de"), true);
assert.equal(catalogInstalled("zh"), false);
await import("../src/lib/i18n/zh-catalog.ts");
assert.equal(catalogInstalled("zh"), true);
await import("../src/lib/i18n/tr-catalog.ts");
assert.equal(catalogInstalled("tr"), true);
await import("../src/lib/i18n/ru-catalog.ts");
assert.equal(catalogInstalled("ru"), true);
// The moving parts' names and hints come out of tables, so no t("...") in the
// source shows a translator what is missing: the panel read English in every
// language until these had their lines.
{
  const { PRESET_HINTS, PRESET_LABELS } = await import("../src/lib/battlemap/moving-parts-presets.ts");
  for (const locale of ["fr", "es", "de", "zh", "tr", "ru"]) {
    for (const text of [...Object.values(PRESET_LABELS), ...Object.values(PRESET_HINTS)]) {
      assert.notEqual(translate(locale, text), text, `${locale} carries "${text}"`);
    }
  }
}
const { localeFromAcceptLanguage, localeOfServerLanguage, localeOfTableLanguage, resolveLocale, resolveRequestLocale } = await import("../src/lib/i18n/locale.ts");
const { localeTag } = await import("../src/lib/messages-logic.ts");
const { formatCount } = await import("../src/lib/text-limits.ts");
const frCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/fr.json", import.meta.url), "utf8"));
const esCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/es.json", import.meta.url), "utf8"));
const deCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/de.json", import.meta.url), "utf8"));
const zhCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/zh.json", import.meta.url), "utf8"));
const trCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/tr.json", import.meta.url), "utf8"));
const ruCatalog = JSON.parse(fs.readFileSync(new URL("../src/lib/i18n/ru.json", import.meta.url), "utf8"));

// JSON.parse keeps the last of two equal keys without a word, so a key that
// two branches each add merges cleanly and one translation silently wins.
// Walk the text itself: within each object every key is said once.
for (const file of ["fr.json", "es.json", "de.json", "zh.json", "tr.json", "ru.json"]) {
  const text = fs.readFileSync(new URL(`../src/lib/i18n/${file}`, import.meta.url), "utf8");
  const seen = [new Set()];
  const repeated = [];
  const token = /"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g;
  for (let m; (m = token.exec(text)); ) {
    if (m[0] === "{") seen.push(new Set());
    else if (m[0] === "}") seen.pop();
    else if (m[1]) {
      const key = JSON.parse(m[0].replace(/\s*:$/, ""));
      const keys = seen[seen.length - 1];
      if (keys.has(key)) repeated.push(key);
      keys.add(key);
    }
  }
  assert.deepEqual(repeated, [], `${file} says each key once within its object`);
}

// The catalogs are keyed by the English, and translate() shows a key it has
// no entry for as it is. So a dotted id handed to a translator
// ("builder.lineage.choices.language_one") is what every reader sees, in
// every language (issue 1232: the lineage choices, the spell-shortage line,
// a roll table's coverage, the region map's brushes and sizes, the home
// badge). A dotted id belongs only in a `context`. Walk the source: no
// translator is handed one, and no id is built to be handed one.
{
  const sources = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(full);
      else if (/\.tsx?$/.test(entry.name)) sources.push(full);
    }
  };
  walk(path.join(import.meta.dirname, "..", "src"));
  const handed = /\b(?:t|tr|say|translate)\(\s*["'`][a-z][a-zA-Z]*\.[a-z][a-zA-Z]*\.[a-zA-Z_.]/;
  const built = /(context:\s*)?`([a-z][a-zA-Z]*\.[a-z][a-zA-Z]*\.[a-zA-Z_.]*)\$\{/g;
  const found = [];
  for (const file of sources) {
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, index) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (handed.test(line)) found.push(`${file}:${index + 1}`);
      for (const match of line.matchAll(built)) {
        // A context is meant to be a dotted id; a storage key is no message.
        if (!match[1] && !match[2].startsWith("odm.")) found.push(`${file}:${index + 1}`);
      }
    });
  }
  assert.deepEqual(found, [], "a dotted id is handed to a translator as its key");
}

// 1. English returns the source string verbatim with interpolation
assert.equal(translate("en", "Loading…"), "Loading…");
assert.equal(translate("en", "Level {level}", { level: 5 }), "Level 5");

// 2. French resolves from fr.json catalog and falls back to English for unknown strings
assert.equal(translate("fr", "Loading…"), "Chargement…");
assert.equal(translate("fr", "Some brand new untranslated UI string"), "Some brand new untranslated UI string");
// Spanish the same way, from es.json.
assert.equal(translate("es", "Loading…"), "Cargando…");
assert.equal(translate("es", "Cancel"), "Cancelar");
assert.equal(translate("es", "Some brand new untranslated UI string"), "Some brand new untranslated UI string");
assert.equal(translate("es", "Level {level}", { level: 5 }), "Nivel 5");
// German too, from de.json.
assert.equal(translate("de", "Loading…"), "Wird geladen…");
assert.equal(translate("de", "Cancel"), "Abbrechen");
assert.equal(translate("de", "Some brand new untranslated UI string"), "Some brand new untranslated UI string");
assert.equal(translate("de", "Level {level}", { level: 5 }), "Stufe 5");
// Simplified Chinese, from zh.json.
assert.equal(translate("zh", "Loading…"), "正在加载…");
assert.equal(translate("zh", "Cancel"), "取消");
assert.equal(translate("zh", "Some brand new untranslated UI string"), "Some brand new untranslated UI string");
assert.equal(translate("zh", "Level {level}", { level: 5 }), "5 级");
assert.equal(translate("tr", "Level {level}", { level: 5 }), "5. seviye");
assert.equal(translate("tr", "Cover"), "Kapak");
assert.equal(translate("tr", "Cover", { context: "rulebook.quick" }), "Siper");
assert.equal(localeTag("tr"), "tr-TR");
assert.equal(formatCount(2345, "tr"), "2.345");
assert.equal(localeOfTableLanguage("turkish"), "tr");
assert.equal(localeOfServerLanguage("turkish"), "tr");
assert.equal(localeFromAcceptLanguage("tr-TR,tr;q=0.9,en;q=0.8"), "tr");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=tr", serverLocale: "de", acceptLanguage: "en-US" }), "tr");
assert.equal(translatePlural("tr", "{count} item", "{count} items", { count: 2 }), "2 eşya");
assert.equal(translate("ru", "Level {level}", { level: 5 }), "Уровень 5");
assert.equal(translate("ru", "Cancel"), "Отмена");
assert.equal(translate("ru", "Cover", { context: "rulebook.quick" }), "Укрытие");
assert.equal(translate("ru", "Some brand new untranslated UI string"), "Some brand new untranslated UI string", "a line the catalog lacks reads in English");
assert.equal(localeTag("ru"), "ru-RU");
assert.equal(localeOfTableLanguage("russian"), "ru");
assert.equal(localeOfServerLanguage("russian"), "ru");
assert.equal(localeFromAcceptLanguage("ru-RU,ru;q=0.9,en;q=0.8"), "ru");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=ru", serverLocale: "de", acceptLanguage: "en-US" }), "ru");
// Russian counts 1 and 21 one way, 2-4 another and 5-20 a third.
for (const [count, said] of [[1, "1 предмет"], [3, "3 предмета"], [5, "5 предметов"], [11, "11 предметов"], [21, "21 предмет"], [22, "22 предмета"]]) {
  assert.equal(translatePlural("ru", "{count} item", "{count} items", { count }), said);
}
// The class resources ride in the Russian name tables (class-resources-fr.ts):
// the stored English def stays the engine's, a language with no table reads it.
{
  const { resourceDisplayName, resourceGuidance } = await import("../src/lib/srd/class-resources-fr.ts");
  assert.equal(resourceDisplayName("rage", "ru"), "Ярость");
  assert.match(resourceGuidance("rage", "ru") ?? "", /^Бонусное действие/);
  assert.equal(resourceDisplayName("rage", "tr"), null, "no table: the caller's English def");
  assert.equal(resourceDisplayName("no_such_pool", "ru"), null);
}
// A Russian reader's creature descriptions (russian-text.ts): the pack's
// English is the key, so a changed description, another book's creature and
// homebrew all stay as they were.
{
  const { russianEntries } = await import("../src/lib/content/russian-text.ts");
  const english = "Bulky quadrupeds with vicious horns, bulls are territorial beasts known to charge creatures that they perceive as challenges.";
  // The pack's spacing may differ from the translator's source.
  const bull = { slug: "bull", name: "Bull", source: "open5e", documentSlug: "tob2", data: { desc: english.replace("horns, ", "horns,  "), armor_class: 11 } };
  const [read] = await russianEntries("monsters", [bull]);
  assert.match(read.data.desc, /^Быки/);
  assert.equal(read.data.armor_class, 11);
  assert.equal((await russianEntries("monsters", [{ ...bull, data: { desc: "A newer pack's text." } }]))[0].data.desc, "A newer pack's text.");
  assert.equal((await russianEntries("monsters", [{ ...bull, documentSlug: "tob3" }]))[0].data.desc, bull.data.desc, "another book's Bull is not this one");
  assert.equal((await russianEntries("monsters", [{ ...bull, source: "homebrew" }]))[0].data.desc, bull.data.desc, "homebrew is the author's own words");
  const spells = [{ name: "Acid Rain", data: { desc: "Acid." } }];
  assert.equal(await russianEntries("spells", spells), spells, "other kinds pass through");
}

// These builder labels preserve the original English and translate as a unit.
for (const [source, german] of [["Don't show this again", "Nicht mehr anzeigen"], ["Slots", "Zauberplätze"]]) {
  assert.equal(translate("en", source), source);
  assert.equal(translate("de", source), german);
}

// 3. Context disambiguation resolves collisions cleanly
assert.equal(translate("fr", "On"), "Activé");
assert.equal(translate("fr", "On", { context: "workshop.homebrew.spellMore.on" }), "Sur");

// 4. Pluralization follows EN (count === 1) vs FR (count <= 1)
assert.equal(translatePlural("en", "{count} round", "{count} rounds", { count: 0 }), "0 rounds");
assert.equal(translatePlural("en", "{count} round", "{count} rounds", { count: 1 }), "1 round");
assert.equal(translatePlural("fr", "{count} day", "{count} days", { count: 0 }), "0 jour");
assert.equal(translatePlural("fr", "{count} day", "{count} days", { count: 2 }), "2 jours");
// Spanish counts as English does: only 1 is one.
assert.equal(translatePlural("es", "{count} day", "{count} days", { count: 0 }), "0 días");
assert.equal(translatePlural("es", "{count} day", "{count} days", { count: 1 }), "1 día");
assert.equal(translatePlural("es", "{count} day", "{count} days", { count: 2 }), "2 días");
// German as well.
assert.equal(translatePlural("de", "{count} day", "{count} days", { count: 0 }), "0 Tage");
assert.equal(translatePlural("de", "{count} day", "{count} days", { count: 1 }), "1 Tag");
assert.equal(translatePlural("de", "{count} day", "{count} days", { count: 2 }), "2 Tage");
// Chinese has no plural: one word for every count.
assert.equal(translatePlural("zh", "{count} day", "{count} days", { count: 1 }), "1 天");
assert.equal(translatePlural("zh", "{count} day", "{count} days", { count: 2 }), "2 天");

// 5. Server-side locale resolution priority: saved > cookie > Accept-Language > en
assert.equal(resolveLocale({ savedLocale: "fr", cookieHeader: "odm_locale=en", acceptLanguage: "en-US" }), "fr");
assert.equal(resolveLocale({ cookieHeader: "foo=1; odm_locale=fr", acceptLanguage: "en-US" }), "fr");
assert.equal(resolveLocale({ acceptLanguage: "fr-CA,fr;q=0.9,en;q=0.8" }), "fr");
assert.equal(localeFromAcceptLanguage("it-IT,pt;q=0.8"), "en");
// Spanish is found the same ways: the reader's choice, the cookie, a Spanish
// server, the browser's languages (whatever the country).
assert.equal(resolveLocale({ savedLocale: "es", cookieHeader: "odm_locale=fr", acceptLanguage: "en-US" }), "es");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=es", acceptLanguage: "en-US" }), "es");
assert.equal(resolveLocale({ acceptLanguage: "es-419,es;q=0.9,en;q=0.8" }), "es");
assert.equal(localeFromAcceptLanguage("it-IT,es;q=0.8"), "es");
assert.equal(localeFromAcceptLanguage("es-AR"), "es");
assert.equal(localeOfServerLanguage("spanish"), "es");
assert.equal(resolveLocale({ serverLocale: localeOfServerLanguage("spanish"), acceptLanguage: "en-US" }), "es");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=en", serverLocale: "es", acceptLanguage: "es-ES" }), "en");
assert.equal(localeOfTableLanguage("spanish"), "es");
assert.equal(localeOfTableLanguage("french"), "fr");
assert.equal(localeOfTableLanguage("italian"), "en", "a table language the menus do not have reads English");
assert.equal(localeTag("es"), "es");
// German the same ways, whatever the country (Germany, Austria,
// Switzerland).
assert.equal(resolveLocale({ savedLocale: "de", cookieHeader: "odm_locale=fr", acceptLanguage: "en-US" }), "de");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=de", acceptLanguage: "en-US" }), "de");
assert.equal(resolveLocale({ acceptLanguage: "de-AT,de;q=0.9,en;q=0.8" }), "de");
assert.equal(localeFromAcceptLanguage("de-CH"), "de");
assert.equal(localeFromAcceptLanguage("it-IT,de;q=0.8,es;q=0.5"), "de");
assert.equal(localeOfServerLanguage("german"), "de");
assert.equal(resolveLocale({ serverLocale: localeOfServerLanguage("german"), acceptLanguage: "en-US" }), "de");
assert.equal(localeOfTableLanguage("german"), "de");
assert.equal(localeTag("de"), "de");
// Simplified Chinese from the reader's choice, the cookie or the browser's
// languages. It is no table language (the server reads a table's story with
// a Snowball stemmer, which has none for Chinese), so no server or table
// language asks for it.
assert.equal(resolveLocale({ savedLocale: "zh", cookieHeader: "odm_locale=fr", acceptLanguage: "en-US" }), "zh");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=zh", acceptLanguage: "en-US" }), "zh");
assert.equal(resolveLocale({ acceptLanguage: "zh-CN,zh;q=0.9,en;q=0.8" }), "zh");
assert.equal(localeFromAcceptLanguage("it-IT,zh-Hans;q=0.8"), "zh");
assert.equal(localeOfServerLanguage("chinese"), null);
assert.equal(localeTag("zh"), "zh-Hans");
assert.equal(localeTag("fr"), "fr-FR");
// A French server opens in French for a reader who chose nothing; their own
// choice still wins, and an English server (every server's default) leaves
// it to the browser.
assert.equal(localeOfServerLanguage("french"), "fr");
assert.equal(localeOfServerLanguage("english"), null);
assert.equal(localeOfServerLanguage("italian"), null);
assert.equal(resolveLocale({ serverLocale: "fr", acceptLanguage: "en-US" }), "fr");
assert.equal(resolveLocale({ cookieHeader: "odm_locale=en", serverLocale: "fr", acceptLanguage: "fr-FR" }), "en");
assert.equal(resolveLocale({ serverLocale: localeOfServerLanguage("english"), acceptLanguage: "fr-FR" }), "fr");
assert.equal(localeFromAcceptLanguage("en-US;q=0.5,fr;q=0.9"), "fr");
assert.equal(localeFromAcceptLanguage("fr;q=0,en;q=0.8"), "en");
assert.equal(
  resolveRequestLocale(
    new Request("http://localhost/", {
      headers: { cookie: "odm_locale=invalid", "accept-language": "fr-FR,fr;q=0.9" },
    }),
  ),
  "fr",
);
assert.equal(translate("fr", "On", { context: "unknown.context" }), "Activé");

// 6. Catalog integrity: every entry preserves the English {placeholders}
// (omitting English-only {article} where the language uses no indefinite
// article).
const varsOf = (s) =>
  [...s.matchAll(/\{([a-zA-Z0-9_]+)\}/g)]
    .map((m) => m[1])
    .filter((v) => v !== "article")
    .sort();
for (const [name, catalog] of [["fr.json", frCatalog], ["es.json", esCatalog], ["de.json", deCatalog], ["zh.json", zhCatalog], ["tr.json", trCatalog], ["ru.json", ruCatalog]]) {
  for (const [en, said] of Object.entries(catalog.messages)) {
    assert.deepEqual(varsOf(said), varsOf(en), `${name}: placeholder mismatch in messages for: ${en}`);
  }
  for (const [en, ctxMap] of Object.entries(catalog.contexts)) {
    for (const [ctx, said] of Object.entries(ctxMap)) {
      assert.deepEqual(varsOf(said), varsOf(en), `${name}: placeholder mismatch in contexts[${ctx}] for: ${en}`);
    }
  }
  for (const [key, pair] of Object.entries(catalog.plurals)) {
    const [enOne, enOther] = key.split("\0");
    // Russian names its four forms (one, few, many, other); the rest are
    // pairs. Its "one" also reads 21 and 31, so every form says the count.
    if (name === "ru.json") {
      assert.deepEqual(Object.keys(pair).sort(), ["few", "many", "one", "other"], `${name}: expected one, few, many and other for plural: ${key}`);
      for (const form of ["one", "few", "many", "other"]) {
        assert.deepEqual(varsOf(pair[form]), varsOf(enOther), `${name}: placeholder mismatch in plural.${form} for: ${key}`);
      }
      continue;
    }
    assert.ok(Array.isArray(pair) && pair.length === 2, `${name}: expected [one, other] tuple for plural: ${key}`);
    assert.deepEqual(varsOf(pair[0]), varsOf(enOne), `${name}: placeholder mismatch in plural[0] for: ${key}`);
    assert.deepEqual(varsOf(pair[1]), varsOf(enOther), `${name}: placeholder mismatch in plural[1] for: ${key}`);
  }
}

// 7. The Spanish, German and Chinese catalogs are the French one's twins: all are
// filled from the same English strings, so a string one carries and another
// does not is a screen that reads half in English. (A new English string
// lands in none until its translation is added, and reads English
// meanwhile.)
for (const [name, catalog] of [["es.json", esCatalog], ["de.json", deCatalog], ["zh.json", zhCatalog], ["ru.json", ruCatalog]]) {
  for (const part of ["messages", "plurals"]) {
    const missing = Object.keys(frCatalog[part]).filter((key) => !Object.hasOwn(catalog[part], key));
    assert.deepEqual(missing.slice(0, 5), [], `${name} lacks ${missing.length} ${part} that fr.json carries`);
  }
  for (const [en, ctxMap] of Object.entries(frCatalog.contexts)) {
    for (const ctx of Object.keys(ctxMap)) {
      assert.ok(catalog.contexts[en]?.[ctx] !== undefined, `${name} lacks the ${ctx} sense of: ${en}`);
    }
  }
}
// A word English spells one way and the game means two: the button saves,
// the rule is a saving throw.
assert.equal(translate("es", "Save"), "Guardar");
assert.equal(translate("es", "Save", { context: "workshop.bestiary.attack.save" }), "Salvación");
assert.equal(translate("es", "Cover"), "Portada", "a campaign's cover");
assert.equal(translate("es", "Cover", { context: "rulebook.quick" }), "Cobertura", "cover from an arrow");
assert.equal(translate("fr", "Cover", { context: "rulebook.quick" }), "Abri", "the French book's own heading, where a campaign's cover is Couverture");
assert.equal(translate("es", "Conditions"), "Estados", "the official word, as the Spanish book's appendix has it");
assert.equal(translate("de", "Save"), "Speichern");
assert.equal(translate("de", "Save", { context: "workshop.bestiary.attack.save" }), "Rettungswurf");
assert.equal(translate("de", "Conditions"), "Zustände", "the official word of the German print");
assert.equal(translate("zh", "Save"), "保存");
assert.equal(translate("zh", "Save", { context: "workshop.bestiary.attack.save" }), "豁免");
assert.equal(translate("zh", "Cover", { context: "rulebook.quick" }), "掩护", "cover from an arrow");
// No em dash where the English has none (the house style; scripts and copy
// alike).
for (const [name, catalog] of [["es.json", esCatalog], ["de.json", deCatalog], ["zh.json", zhCatalog]]) {
  for (const [en, said] of Object.entries(catalog.messages)) {
    assert.ok(en.includes("\u2014") || !said.includes("\u2014"), `${name} adds an em dash to: ${en}`);
  }
}

// How a faction's company fights, a companion who is here already and the
// kingdoms' refusals: shown in every language.
for (const [name, catalog] of [["fr.json", frCatalog], ["es.json", esCatalog], ["de.json", deCatalog], ["zh.json", zhCatalog], ["tr.json", trCatalog], ["ru.json", ruCatalog]]) {
  for (const line of [
    "{name} is already at this table.",
    "{name} is already in this fight. They can join the party once it is over.",
    "For whoever leads a prepared fight filled from this company. The game plays by these itself: the storyteller is not told, and neither are the players. The fight's own answers and the leader's own creature are read first.",
    "This is {name}'s fight. While it has no notes and none of its creatures says how it fights, the storyteller plays it by how {name} fights.",
    "The roster stays; the fight is no longer played by how they fight",
    "Not theirs",
    "How they fight",
    "How they fight did not save.",
    "Someone else changed how they fight meanwhile. Here it is as it is now; try again.",
    "The leader and nerve answers did not save.",
    "Someone else changed these answers meanwhile. Here they are as they are now; try again.",
    "Hold the line while the archers work; break when the officer falls.",
    "For the storyteller, never shown to players. A prepared fight filled from this company is played by it while the fight has no notes and none of its creatures says how it fights.",
    "That is not a faction of this world.",
    "This map holds no more kingdoms.",
  ]) {
    assert.ok(catalog.messages[line], `${name} lacks: ${line}`);
  }
}

// The legal pages read whole in every language: every line they hand <T> has
// an entry, and it keeps each {slot} the English has, so a link or a bold
// lead the page puts in it still shows. A sentence stays one line,
// never fragments around a link that a translation cannot reorder.
{
  const keys = new Set();
  for (const page of ["terms", "privacy", "licenses"]) {
    const source = fs.readFileSync(new URL(`../src/app/${page}/page.tsx`, import.meta.url), "utf8");
    for (const m of source.matchAll(/\bk=(?:"([^"]*)"|\{"((?:[^"\\]|\\.)*)"\})/g)) {
      keys.add(m[1] ?? JSON.parse(`"${m[2]}"`));
    }
  }
  assert.ok(keys.size > 100, "the legal pages hand their text to <T>");
  const slots = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [name, catalog] of [
    ["fr.json", frCatalog],
    ["es.json", esCatalog],
    ["de.json", deCatalog],
    ["zh.json", zhCatalog],
    ["tr.json", trCatalog],
    ["ru.json", ruCatalog],
  ]) {
    for (const key of keys) {
      const said = key === "this" ? catalog.contexts.this?.["privacy.this-server"] : catalog.messages[key];
      assert.ok(said, `${name} lacks a legal page line: ${key}`);
      assert.equal(slots(said), slots(key), `${name} keeps the slots of: ${key}`);
    }
  }
  assert.equal(
    translate("ru", "The {terms} cover who is responsible for what on a given server."),
    "Кто за что отвечает на конкретном сервере, определяют {terms}.",
    "a slot moves where Russian puts it",
  );
}

// The encounter tracker's health words (healthy, wounded, bloodied, near
// death) went through t(enemy.health), a key no catalog had, so a French
// table read them in English beside a translated "dead" and "fled" (issue
// 1494). Each state reads in every catalog's language.
{
  const { healthState, healthStateLabel } = await import("../src/lib/bestiary/health.ts");
  for (const locale of ["fr", "es", "de", "zh", "tr", "ru"]) {
    for (const hp of [100, 60, 40, 10, 0]) {
      const state = healthState(hp, 100);
      assert.notEqual(healthStateLabel((key) => translate(locale, key), state), state, `${locale} reads "${state}" in English`);
    }
  }
  assert.equal(healthStateLabel((key) => translate("en", key), "near death"), "near death");
}

// Story's Log and Transcript tabs sit side by side (SidePanelRouter.tsx): in
// no language may they read the same. German read "Protokoll" on both.
for (const locale of ["fr", "es", "de", "zh", "tr", "ru"]) {
  const log = translate(locale, "Log");
  const transcript = translate(locale, "Transcript", { context: "table.side.transcript" });
  assert.notEqual(transcript, log, `${locale} names Story's Log and Transcript tabs alike: ${log}`);
}

// The app is Open Game Master and the seat is the GM.
// No catalog says the old name or the old title, but for the
// book's own title and the invite code's prefix. The bundled backgrounds and
// the picture models' notes are shown as written.
{
  const OLD = /(?<![\p{L}_-])(?:ODM|DMs?)(?![\p{L}_-])|Dungeon Master(?!['’]s Guide)|Мастер подземелий|Zindan Efendisi|地下城主(?!指南)/u;
  const read = (file) => JSON.parse(fs.readFileSync(new URL(`../src/lib/${file}`, import.meta.url), "utf8"));
  const shown = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.entries(value).flatMap(([key, entry]) => (key.startsWith("_") ? [] : shown(entry))) : []);
  for (const file of [...["fr", "es", "de", "zh", "tr", "ru"].map((locale) => `i18n/${locale}.json`), "srd/backgrounds.json", "image-models/verified.json"]) {
    // Spanish names the book as its own tables print it.
    const lines = shown(read(file)).map((line) => line.replace(/Guía del (?:DM|Dungeon Master)/g, ""));
    assert.deepEqual(lines.filter((line) => OLD.test(line)).map((line) => line.slice(0, 120)), [], `${file} still says the old name`);
  }
}

console.log("test-i18n-gettext: all assertions and catalog placeholder checks passed");
