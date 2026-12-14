// The rulebook (/rulebook): the SRD 5.1 bound as pages, its markdown, its
// search, and the three routes that serve it.
//
// The book's claims worth guarding: it is the whole reference document (every
// chapter, every spell, monster and magic item, the legal notice); every
// page parses into blocks that leave no markdown behind; the quick links a
// table reaches for land on anchors that exist; search puts the rule itself
// first; and the routes are closed to anyone not signed in.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-rulebook-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
register("./lib/register-routes.mjs", import.meta.url);

const { rulebookContents, rulebookPage, rulebookPages, rulebookSearch, localeFromAcceptLanguage, QUICK_LINKS } = await import(
  "../src/lib/rulebook/book.ts"
);
const { crosswalkFor } = await import("../src/lib/rulebook/crosswalk.ts");
const { anchorSlug, blockText, inlineText, parseBook, parseInline, stripInline } = await import(
  "../src/lib/rulebook/markdown.ts"
);
const { queryTerms, snippetFor, stem } = await import("../src/lib/rulebook/search.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

function anchorsOf(blocks, out = []) {
  for (const block of blocks) {
    if (block.anchor) out.push(block.anchor);
    if (block.blocks) anchorsOf(block.blocks, out);
  }
  return out;
}

try {
  await test("Turkish contents keep page ids, rule anchors and Turkish search", () => {
    assert.equal(rulebookContents("tr").pageCount, rulebookContents("en").pageCount);
    assert.equal(localeFromAcceptLanguage("tr-TR,en;q=0.8"), "tr");
    const fireball = rulebookPage("fireball", "tr");
    assert.equal(fireball.page.title, "Ateş Topu");
    assert.match(fireball.page.md, /8d6 ateş hasarı/);
    assert.equal(fireball.page.folio, rulebookPage("fireball").page.folio);
    for (const { at, page } of QUICK_LINKS) {
      if (at) assert.ok(anchorsOf(parseBook(rulebookPage(page, "tr").page.md)).includes(at), `${page}#${at}`);
    }
    assert.equal(rulebookSearch("ATEŞ TOPU", 1, "tr").hits[0]?.page, "fireball");
    assert.equal(rulebookSearch("Fırsat saldırıları", 1, "tr").hits[0]?.at, "opportunity-attacks");
    assert.match(rulebookPage("legal-information", "tr").page.md, /Wizards of the Coast LLC/);
  });
  await test("Russian contents keep page ids, rule anchors and Russian search", () => {
    assert.equal(rulebookContents("ru").pageCount, rulebookContents("en").pageCount);
    assert.equal(localeFromAcceptLanguage("ru-RU,en;q=0.8"), "ru");
    const fireball = rulebookPage("fireball", "ru");
    assert.equal(fireball.page.title, "Огненный шар");
    assert.match(fireball.page.md, /8d6 урона огнём/);
    assert.equal(fireball.page.folio, rulebookPage("fireball").page.folio);
    for (const { at, page } of QUICK_LINKS) {
      if (at) assert.ok(anchorsOf(parseBook(rulebookPage(page, "ru").page.md)).includes(at), `${page}#${at}`);
    }
    assert.equal(rulebookSearch("ОГНЕННЫЙ ШАР", 1, "ru").hits[0]?.page, "fireball");
    assert.equal(rulebookSearch("Провоцированные атаки", 1, "ru").hits[0]?.at, "opportunity-attacks");
    assert.match(rulebookPage("legal-information", "ru").page.md, /Wizards of the Coast LLC/);
    // Twelve boxed sidebars carry their English anchor in a bold title: the
    // marker becomes the anchor and never shows in the title.
    const sidebars = [];
    const walk = (blocks) => {
      for (const block of blocks) {
        if (block.kind === "sidebar") sidebars.push(block);
        if (block.blocks) walk(block.blocks);
      }
    };
    for (const page of rulebookPages("ru")) walk(parseBook(page.md));
    assert.deepEqual(sidebars.filter((box) => box.title?.includes("{#")).map((box) => box.title), []);
    assert.equal(sidebars.find((box) => box.anchor === "hiding")?.title, "Скрытность");
  });
  // ---- the book ----
  await test("the book holds every chapter of the SRD in order", () => {
    const { chapters, pageCount } = rulebookContents();
    assert.deepEqual(
      chapters.map((chapter) => chapter.title),
      [
        "Races",
        "Classes",
        "Beyond 1st Level",
        "Personality and Background",
        "Equipment",
        "Feats",
        "Using Ability Scores",
        "Adventuring",
        "Combat",
        "Spellcasting",
        "Spells",
        "Running the Game",
        "Magic Items",
        "Monsters",
        "Creatures",
        "Nonplayer Characters",
        "Appendices",
      ],
    );
    assert.equal(pageCount, rulebookPages().length);
    const count = (id) => chapters.find((chapter) => chapter.id === id).entries.length;
    assert.equal(count("classes"), 12);
    assert.equal(count("races"), 10, "racial traits and the nine SRD races");
    assert.equal(count("spells"), 319, "every SRD 5.1 spell");
    assert.ok(count("magic-items") >= 240);
    assert.ok(count("monsters") + count("creatures") + count("npcs") >= 318);
  });

  await test("the contents bind the chapters as the players', the Game Master's and the monsters' books", () => {
    const { parts, chapters } = rulebookContents();
    assert.deepEqual(
      parts.map((part) => [part.numeral, part.title, part.chapters]),
      [
        ["I", "Players", chapters.slice(0, 11).map((chapter) => chapter.id)],
        ["II", "The Game Master", ["running-the-game", "magic-items"]],
        ["III", "Monsters", ["monsters", "creatures", "npcs"]],
      ],
    );
    const claimed = parts.flatMap((part) => part.chapters);
    assert.equal(new Set(claimed).size, claimed.length, "no chapter is in two books");
    assert.deepEqual(
      chapters.map((chapter) => chapter.id).filter((id) => !claimed.includes(id)),
      ["appendix"],
      "only the appendices stand outside the three books",
    );
    for (const part of parts) assert.match(part.blurb, /Player's Handbook|Dungeon Master's Guide|Monster Manual/);
  });

  await test("folios count every page once, from 1", () => {
    const folios = rulebookContents().chapters.flatMap((chapter) => chapter.entries.map((entry) => entry.folio));
    assert.deepEqual(folios, folios.map((_, index) => index + 1));
  });

  await test("page ids are unique and safe for an address", () => {
    const ids = rulebookPages().map((page) => page.id);
    assert.equal(new Set(ids).size, ids.length);
    for (const id of ids) assert.match(id, /^[a-z0-9-]{1,96}$/);
  });

  await test("spells are grouped by level, cantrips first", () => {
    const spells = rulebookContents().chapters.find((chapter) => chapter.id === "spells").entries;
    assert.equal(spells[0].group, "Cantrips");
    assert.equal(spells.at(-1).group, "9th Level");
    const fireball = spells.find((entry) => entry.title === "Fireball");
    assert.equal(fireball.group, "3rd Level");
    assert.equal(fireball.meta, "3rd-level evocation");
  });

  await test("a monster keeps its family beside a plain name", () => {
    const page = rulebookPage("adult-red-dragon-chromatic").page;
    assert.equal(page.title, "Adult Red Dragon");
    assert.equal(page.family, "Chromatic");
    assert.equal(page.meta, "Huge dragon, chaotic evil");
    assert.equal(rulebookPage("druid-npc").page.title, "Druid");
    assert.equal(rulebookPage("druid").page.kind, "class");
  });

  await test("a page knows its chapter and the pages either side", () => {
    const combat = rulebookPage("combat");
    assert.equal(combat.chapter.numeral, "IX");
    assert.equal(combat.prev.id, "adventuring");
    assert.equal(combat.next.id, "spellcasting");
    assert.equal(rulebookPage("racial-traits").prev, null);
    assert.equal(rulebookPage("legal-information").next, null);
    assert.equal(rulebookPage("no-such-page"), null);
  });

  await test("the legal notice carries the CC-BY-4.0 attribution", () => {
    const legal = rulebookPage("legal-information").page.md;
    assert.match(legal, /System Reference Document 5\.1/);
    assert.match(legal, /Creative Commons Attribution 4\.0/);
    assert.equal(rulebookContents().source.license, "CC-BY-4.0");
  });

  await test("every quick link lands on an anchor that exists", () => {
    assert.ok(QUICK_LINKS.length >= 10);
    for (const link of QUICK_LINKS) {
      const found = rulebookPage(link.page);
      assert.ok(found, `${link.label}: no page ${link.page}`);
      if (link.at) assert.ok(anchorsOf(parseBook(found.page.md)).includes(link.at), `${link.label}: no #${link.at}`);
    }
  });

  await test("links between pages point at pages that exist", () => {
    for (const page of rulebookPages()) {
      for (const match of page.md.matchAll(/\]\(page:([^)]+)\)/g)) {
        assert.ok(rulebookPage(match[1]), `${page.id} links to a missing page ${match[1]}`);
      }
    }
  });

  // A hyphen the PDF broke across a line kept its space ("self- destructive")
  // and a few came through as soft or Unicode hyphens: the import mends them
  // (scripts/import-srd-rulebook.mjs). A suspended hyphen ("a 5- to 20-foot
  // cone"), the conversion's "Table- X" captions and the blink dog's line,
  // which the SRD does not print, are left as they are.
  await test("no word is split at a hyphen the PDF broke across a line", () => {
    for (const page of rulebookPages()) {
      assert.ok(!/[­‐‑]/.test(page.md), `${page.id} keeps a soft or Unicode hyphen`);
      for (const match of page.md.matchAll(/(\w+)- (?!to\b|or\b|and\b)([a-z]+)/g)) {
        if (match[1] === "Table" || (page.id === "blink-dog" && match[0] === "long- standing")) continue;
        assert.fail(`${page.id} splits "${match[0]}"`);
      }
    }
  });

  // ---- the markdown ----
  await test("every page parses with no markdown left in its text", () => {
    for (const page of rulebookPages()) {
      const text = parseBook(page.md).map(blockText).join(" ");
      assert.ok(!/\*\*|__|\]\(/.test(text), `${page.id} leaves markdown behind`);
      assert.ok(!/(^|\s)#{1,6}\s/.test(text), `${page.id} leaves a heading mark behind`);
    }
  });

  await test("headings, tables, captions, lists and sidebars parse", () => {
    const blocks = parseBook(
      [
        "Some **bold** words.",
        "",
        "## Grappling",
        "",
        "**Table- The Barbarian**",
        "",
        "| Level | Rages |",
        "|:-----:|------:|",
        "| 1st   | 2     |",
        "|       |       |",
        "",
        "- one",
        "  carried on",
        "- two",
        "",
        "># Combat Step by Step",
        ">",
        ">1. **Determine surprise.** The GM decides.",
        "",
        "## Grappling",
      ].join("\n"),
    );
    assert.deepEqual(
      blocks.map((block) => block.kind),
      ["paragraph", "heading", "table", "list", "sidebar", "heading"],
    );
    const table = blocks[2];
    assert.equal(table.caption, "The Barbarian");
    assert.deepEqual(table.align, ["center", "right"]);
    assert.deepEqual(table.rows, [["1st", "2"]], "the empty trailing row is dropped");
    assert.deepEqual(blocks[3].items, ["one carried on", "two"]);
    assert.equal(blocks[4].title, "Combat Step by Step");
    assert.equal(blocks[4].anchor, "combat-step-by-step");
    assert.equal(blocks[4].blocks[0].kind, "list");
    assert.equal(blocks[1].anchor, "grappling");
    assert.equal(blocks[5].anchor, "grappling-2", "a repeated heading gets its own anchor");
  });

  await test("inline runs: bold italic, italic, links, and stray asterisks", () => {
    const nodes = parseInline("***Bite***. *Melee Weapon Attack:* +14 to hit, see [Nightmare](page:nightmare).");
    assert.equal(nodes[0].bold && nodes[0].italic, true);
    assert.equal(inlineText(nodes), "Bite. Melee Weapon Attack: +14 to hit, see Nightmare.");
    const link = nodes.find((node) => typeof node !== "string" && node.page);
    assert.equal(link.page, "nightmare");
    assert.equal(stripInline("*If you lose your book"), "If you lose your book", "an unclosed opener is dropped");
    assert.equal(stripInline("2 * 3 = 6"), "2 * 3 = 6", "a spaced asterisk is kept");
    assert.equal(stripInline("[a site](https://example.com)"), "a site", "outside links become plain text");
    assert.equal(anchorSlug("Two-Weapon Fighting"), "two-weapon-fighting");
  });

  // ---- search ----
  await test("stems join the forms of a word", () => {
    assert.equal(stem("grappling"), stem("grapple"));
    assert.equal(stem("grappled"), stem("grapple"));
    assert.equal(stem("attacks"), stem("attack"));
    assert.equal(stem("abilities"), stem("ability"));
    assert.deepEqual(queryTerms("the rules of hiding"), [stem("rules"), stem("hiding")]);
    assert.deepEqual(queryTerms("the"), ["the"], "a query of only stop words still searches");
  });

  const top = (query) => rulebookSearch(query).hits[0];
  await test("search puts the rule itself first", () => {
    assert.deepEqual([top("grapple").page, top("grapple").at], ["combat", "grappling"]);
    assert.deepEqual([top("opportunity attack").page, top("opportunity attack").at], ["combat", "opportunity-attacks"]);
    assert.deepEqual([top("concentration").page, top("concentration").at], ["spellcasting", "concentration"]);
    assert.deepEqual([top("long rest").page, top("long rest").at], ["adventuring", "long-rest"]);
    assert.deepEqual([top("exhaustion").page, top("exhaustion").at], ["conditions", "exhaustion"]);
    assert.deepEqual([top("sneak attack").page, top("sneak attack").at], ["rogue", "sneak-attack"]);
  });

  await test("search finds an entry by its name", () => {
    assert.equal(top("fireball").page, "fireball");
    assert.equal(top("Bag of Holding").page, "bag-of-holding");
    assert.equal(top("adult red dragon").page, "adult-red-dragon-chromatic");
  });

  await test("search reads a half-typed last word", () => {
    const pages = rulebookSearch("grapp").hits.map((hit) => hit.page);
    assert.ok(pages.includes("combat"));
    assert.ok(rulebookSearch("zzzzqx").hits.length === 0);
    assert.deepEqual(rulebookSearch("   ").hits, []);
  });

  await test("a hit carries the page's matched words, as written, for the reader to mark", () => {
    const [hit] = rulebookSearch("grappling").hits;
    assert.ok(hit.words.includes("grappling"), hit.words.join(","));
    assert.ok(hit.words.some((word) => word.startsWith("grappl") && word !== "grappling"), hit.words.join(","));
    assert.ok(hit.words.every((word) => word === word.toLowerCase()));
    assert.ok(!hit.words.includes("the"));
    // A half-typed last word marks the words it starts.
    assert.ok(rulebookSearch("grapp").hits[0].words.every((word) => word.startsWith("grapp")));
  });

  await test("search keeps at most three passages a page and forty in all", () => {
    const { hits } = rulebookSearch("attack");
    assert.ok(hits.length <= 40);
    const perPage = new Map();
    for (const hit of hits) perPage.set(hit.page, (perPage.get(hit.page) ?? 0) + 1);
    assert.ok([...perPage.values()].every((count) => count <= 3));
  });

  await test("a snippet opens near the first word that matched", () => {
    const text = `${"Filler words. ".repeat(40)}The grappled creature is held fast.`;
    const snippet = snippetFor(text, [stem("grapple")]);
    assert.match(snippet, /grappled/);
    assert.ok(snippet.length < 240);
    assert.equal(snippetFor("Short text.", ["x"]), "Short text.");
  });

  // ---- the French book ----
  // The same binding in the official French print (srd-5.1-fr.json, built by
  // scripts/import-srd-rulebook-fr.mjs): identical page ids in the identical
  // order, the print's titles and text, and the three pages no wave covers
  // falling back to their English page. The English assertions above stay
  // bound to the default locale.
  await test("the French book binds the same pages under the same ids", () => {
    const enPages = rulebookPages();
    const frPages = rulebookPages("fr");
    assert.equal(frPages.length, enPages.length);
    assert.deepEqual(frPages.map((page) => page.id), enPages.map((page) => page.id));
    const frContents = rulebookContents("fr");
    assert.equal(frContents.pageCount, rulebookContents().pageCount);
    assert.deepEqual(
      frContents.chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
      rulebookContents().chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
    );
    // The folios a bookmark keeps hold in both books.
    assert.deepEqual(
      frContents.chapters.flatMap((chapter) => chapter.entries.map((entry) => [entry.id, entry.folio])),
      rulebookContents().chapters.flatMap((chapter) => chapter.entries.map((entry) => [entry.id, entry.folio])),
    );
  });

  await test("the French book reads the print's titles and words", () => {
    const frContents = rulebookContents("fr");
    assert.deepEqual(
      frContents.chapters.map((chapter) => chapter.title),
      [
        "Races",
        "Classes",
        "Au-delà du niveau 1",
        "Personnalité et historique",
        "Équipement",
        "Dons",
        "Utiliser les valeurs de caractéristique",
        "Aventure",
        "Combat",
        "Sorts",
        "Description des sorts",
        "Conduite du jeu",
        "Objets magiques",
        "Monstres",
        "Créatures diverses",
        "Personnages non-joueurs",
        "Annexes",
      ],
    );
    assert.deepEqual(frContents.parts.map((part) => part.title), ["Joueurs", "Le maître du jeu", "Monstres"]);
    assert.equal(frContents.source.title, "Document de Référence du Système 5.1");
    const goblin = rulebookPage("goblin", "fr").page;
    assert.equal(goblin.title, "Gobelin");
    assert.equal(goblin.meta, "Humanoïde (gobelin) de taille P, neutre mauvais");
    assert.match(goblin.md, /Classe d’armure/);
    const fireball = rulebookPage("fireball", "fr").page;
    assert.equal(fireball.title, "Boule de feu");
    assert.equal(fireball.meta, "Évocation du 3e niveau");
    assert.equal(fireball.group, "Niveau 3", "the spells chapter groups by the French level names");
    assert.equal(rulebookPage("mage-hand", "fr").page.group, "Sorts mineurs");
    // The chapter blurbs are the English book's (the FR print prints none);
    // the parts carry the French the reader shows.
    assert.equal(frContents.chapters[0].blurb, rulebookContents().chapters[0].blurb);
    assert.match(frContents.parts[0].blurb, /Manuel des joueurs/);
    assert.match(frContents.parts[0].blurb, /créer un héros/);
  });

  await test("the French book ends with the print's whole legal notice", () => {
    // CC-BY-4.0 asks every work to carry Wizards' attribution statement; the
    // French book's last page is where its readers find it, so the statement
    // must be there in full (the wave once lost its first words).
    const legal = rulebookPage("legal-information", "fr").page;
    assert.equal(legal.title, "Informations juridiques");
    assert.ok(legal.md.startsWith("Le Document de Référence du Système 5.1 vous est fourni à titre gratuit"), legal.md.slice(0, 80));
    assert.match(
      legal.md,
      /Ce travail comprend la documentation tirée du Document de Référence du Système 5\.1 \(« SRD 5\.1 »\) par Wizards of the Coast LLC et disponible à l'adresse https:\/\/dnd\.wizards\.com\/fr\/resources\/systems-reference-document\. Le SRD 5\.1 est distribué en vertu de la licence Creative Commons Attribution 4\.0 International disponible à l'adresse https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/legalcode\.fr\./,
    );
    assert.equal(rulebookContents("fr").source.licenseUrl, "https://creativecommons.org/licenses/by/4.0/legalcode.fr");
  });

  await test("the crosswalk speaks the reader's language but reads the English book's names", () => {
    const walk = crosswalkFor(rulebookPage("fireball", "fr").page, "fr");
    assert.equal(walk.support, "engine", "Boule de feu stays an engine spell");
    assert.match(walk.where, /Les outils d’incantation gèrent ses jets/);
    const magicItems = crosswalkFor(rulebookPage("magic-items", "fr").page, "fr");
    assert.match(magicItems.where, /Atelier : Objets \(harmonisation, effets, propriétés additionnelles, charges, sorts\)/);
    const enFireball = crosswalkFor(rulebookPage("fireball").page, "en");
    assert.equal(enFireball.support, "engine");
    assert.match(enFireball.where, /The cast tools roll it/);
  });

  await test("the magic-items chapter's rules pages read French, binding unchanged", () => {
    const enArtifacts = rulebookPage("artifacts").page;
    const frArtifacts = rulebookPage("artifacts", "fr").page;
    assert.equal(frArtifacts.title, "Les artefacts");
    assert.match(frArtifacts.md, /L’orbe des dragons/);
    assert.match(rulebookPage("magic-items", "fr").page.md, /Harmonisation/);
    assert.equal(rulebookPage("sentient-magic-items", "fr").page.title, "Les objets magiques intelligents");
    // The binding never moves: same neighbours as the English book.
    assert.equal(rulebookPage("artifacts", "fr").next?.id, "adamantine-armor");
    assert.equal(rulebookPage("artifacts", "fr").prev?.id, "sentient-magic-items");
    const frFireball = rulebookPage("fireball", "fr");
    assert.equal(frFireball.prev.id, rulebookPage("fireball").prev.id);
    assert.equal(frFireball.next.id, rulebookPage("fireball").next.id);
  });

  const topFr = (query) => rulebookSearch(query, undefined, "fr").hits[0];
  await test("the French book's search stems French and finds the French words", () => {
    assert.equal(topFr("boule de feu").page, "fireball");
    assert.deepEqual([topFr("lutte").page, topFr("lutte").at], ["combat", "lutte"]);
    assert.equal(topFr("dragon noir adulte").page, "adult-black-dragon-chromatic");
    assert.equal(topFr("sac contenant").page, "adventuring-gear");
    // The English query reads the English book by default, and vice versa.
    assert.equal(rulebookSearch("boule de feu").hits.length, 0, "no French words in the English book's index");
    assert.equal(topFr("grapple"), undefined, "no English words in the French book's index");
    // A French hit carries the French words the reader marks.
    const [hit] = rulebookSearch("lutte", undefined, "fr").hits;
    assert.ok(hit.words.includes("lutte"), hit.words.join(","));
    // The snippet finds the matching word by the book's stems too: the
    // English stem of « travaux » is not a prefix of the French one, so an
    // English-stemmed snippet opened at the passage's first words instead.
    const work = rulebookSearch("travaux", undefined, "fr").hits.find((item) => item.at === "tests-de-constitution");
    assert.match(work.snippet, /travaux/, work.snippet);
  });

  // ---- the Spanish book ----
  // The same binding again in the official Spanish print (srd-5.1-es.json,
  // built by scripts/import-srd-rulebook-es.mjs from the PDF itself).
  await test("the Spanish book binds the same pages under the same ids", () => {
    const enPages = rulebookPages();
    const esPages = rulebookPages("es");
    assert.deepEqual(esPages.map((page) => page.id), enPages.map((page) => page.id));
    assert.deepEqual(esPages.map((page) => [page.chapter, page.kind]), enPages.map((page) => [page.chapter, page.kind]));
    const esContents = rulebookContents("es");
    assert.deepEqual(
      esContents.chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
      rulebookContents().chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
    );
    assert.deepEqual(
      esContents.chapters.flatMap((chapter) => chapter.entries.map((entry) => [entry.id, entry.folio])),
      rulebookContents().chapters.flatMap((chapter) => chapter.entries.map((entry) => [entry.id, entry.folio])),
    );
    // Every page is the print's own: none falls back to its English page.
    const english = new Map(enPages.map((page) => [page.id, page.md]));
    assert.deepEqual(esPages.filter((page) => page.md === english.get(page.id)).map((page) => page.id), []);
  });

  await test("the Spanish book reads the print's titles and words", () => {
    const esContents = rulebookContents("es");
    assert.deepEqual(
      esContents.chapters.map((chapter) => chapter.title),
      [
        "Razas",
        "Clases",
        "Más allá del nivel 1",
        "Personalidad y trasfondo",
        "Equipo",
        "Dotes",
        "Uso de las puntuaciones de característica",
        "Aventuras",
        "Combate",
        "Lanzamiento de conjuros",
        "Descripciones de conjuros",
        "Dirigir el juego",
        "Objetos mágicos",
        "Monstruos",
        "Criaturas diversas",
        "Personajes no jugadores",
        "Apéndices",
      ],
    );
    assert.deepEqual(esContents.parts.map((part) => part.title), ["Jugadores", "El Game Master", "Monstruos"]);
    assert.equal(esContents.source.title, "Documento de referencia del sistema 5.1");
    const goblin = rulebookPage("goblin", "es").page;
    assert.equal(goblin.title, "Goblin");
    assert.equal(goblin.meta, "Humanoide Pequeño (trasgo), neutral malvado");
    assert.match(goblin.md, /\*\*Clase de Armadura:\*\* 15 \(armadura de cuero, escudo\)/);
    assert.match(goblin.md, /\| FUE \| DES \| CON \| INT \| SAB \| CAR \|/);
    assert.match(goblin.md, /###### Acciones/);
    const fireball = rulebookPage("fireball", "es").page;
    assert.equal(fireball.title, "Bola de fuego");
    assert.equal(fireball.meta, "Evocación nivel 3");
    assert.equal(fireball.group, "Nivel 3", "the spells chapter groups by the Spanish level names");
    assert.equal(rulebookPage("mage-hand", "es").page.group, "Trucos");
    assert.equal(rulebookPage("adult-red-dragon-chromatic", "es").page.title, "Dragón rojo adulto");
    assert.equal(rulebookPage("adult-red-dragon-chromatic", "es").page.family, "Chromatic", "the family is the binding's, as the group letters are");
    assert.equal(rulebookPage("bag-of-holding", "es").page.title, "Bolsa de contención");
    assert.equal(rulebookPage("barbarian", "es").page.title, "Bárbaro");
    assert.match(rulebookPage("barbarian", "es").page.md, /\*\*Table- El bárbaro\*\*/);
    // The binding never moves: same neighbours as the English book.
    assert.equal(rulebookPage("fireball", "es").prev.id, rulebookPage("fireball").prev.id);
    assert.equal(rulebookPage("fireball", "es").next.id, rulebookPage("fireball").next.id);
  });

  await test("every Spanish page parses with no markdown left in its text", () => {
    for (const page of rulebookPages("es")) {
      const text = parseBook(page.md).map(blockText).join(" ");
      assert.ok(!/\*\*|__|\]\(/.test(text), `${page.id} leaves markdown behind`);
      assert.ok(!/(^|\s)#{1,6}\s/.test(text), `${page.id} leaves a heading mark behind`);
      assert.ok(!/[\u00ad\u2010\u2011\u00a0]/.test(page.md), `${page.id} keeps a soft hyphen or a hard space`);
    }
  });

  await test("a Spanish stat block and its English page say the same numbers", () => {
    // The pairs are checked when the book is built; here, that the built
    // book still holds them.
    const numbers = (md) => [/(?:Armor Class\*\*|Clase de Armadura:\*\*) (\d+)/.exec(md)?.[1], [...md.replace(/\u2212/g, "-").matchAll(/(\d+) \([+-]\d+\)/g)].slice(0, 6).map((match) => match[1]).join(",")].join("|");
    const esPages = new Map(rulebookPages("es").map((page) => [page.id, page]));
    let checked = 0;
    for (const page of rulebookPages()) {
      if (page.kind !== "monster" || !/\*\*Armor Class\*\*/.test(page.md)) continue;
      assert.equal(numbers(esPages.get(page.id).md), numbers(page.md), `${page.id} and «${esPages.get(page.id).title}» are not the same creature`);
      checked += 1;
    }
    assert.equal(checked, 317, "every stat block of the book is compared");
  });

  await test("the Spanish book ends with the print's whole legal notice", () => {
    const legal = rulebookPage("legal-information", "es").page;
    assert.equal(legal.title, "Información legal");
    assert.ok(legal.md.startsWith("El Documento de referencia del sistema 5.1 se te entrega de manera gratuita"), legal.md.slice(0, 80));
    assert.ok(
      legal.md.includes(
        "Esta obra incluye materiales extraídos del Documento de referencia del sistema 5.1 (“SRD 5.1”) de Wizards of the Coast LLC, que está disponible en https://dnd.wizards.com/es/resources/systems-reference-document. El SRD 5.1 tiene la licencia Creative Commons Atribución/Reconocimiento 4.0 Licencia Pública Internacional, que está disponible en https://creativecommons.org/licenses/by/4.0/legalcode.es.",
      ),
    );
    assert.equal(rulebookContents("es").source.licenseUrl, "https://creativecommons.org/licenses/by/4.0/legalcode.es");
  });

  const topEs = (query) => rulebookSearch(query, undefined, "es").hits[0];
  await test("the Spanish book's search stems Spanish and finds the Spanish words", () => {
    assert.equal(topEs("bola de fuego").page, "fireball");
    assert.equal(topEs("dragón rojo adulto").page, "adult-red-dragon-chromatic");
    assert.equal(topEs("bolsa de contención").page, "bag-of-holding");
    assert.deepEqual([topEs("ataques de oportunidad").page, topEs("ataques de oportunidad").at], ["combat", "ataques-de-oportunidad"]);
    assert.equal(rulebookSearch("bola de fuego").hits.length, 0, "no Spanish words in the English book's index");
    assert.equal(topEs("grapple"), undefined, "no English words in the Spanish book's index");
  });

  await test("the Spanish book's crosswalk reads the English book's names", () => {
    // « Bola de fuego » is the engine's Fireball; the line itself is English
    // until someone translates it.
    const walk = crosswalkFor(rulebookPage("fireball", "es").page, "es");
    assert.equal(walk.support, "engine");
    assert.equal(walk.where, crosswalkFor(rulebookPage("fireball").page, "en").where);
  });

  // ---- the German book ----
  // The same binding again in the official German print (srd-5.1-de.json,
  // built by scripts/import-srd-rulebook-de.mjs from the PDF itself).
  await test("the German book binds the same pages under the same ids", () => {
    const enPages = rulebookPages();
    const dePages = rulebookPages("de");
    assert.deepEqual(dePages.map((page) => page.id), enPages.map((page) => page.id));
    assert.deepEqual(dePages.map((page) => [page.chapter, page.kind]), enPages.map((page) => [page.chapter, page.kind]));
    const deContents = rulebookContents("de");
    assert.deepEqual(
      deContents.chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
      rulebookContents().chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
    );
    assert.deepEqual(
      deContents.chapters.flatMap((chapter) => chapter.entries.map((entry) => [entry.id, entry.folio])),
      rulebookContents().chapters.flatMap((chapter) => chapter.entries.map((entry) => [entry.id, entry.folio])),
    );
    // Every page is the print's own: none falls back to its English page.
    const english = new Map(enPages.map((page) => [page.id, page.md]));
    assert.deepEqual(dePages.filter((page) => page.md === english.get(page.id)).map((page) => page.id), []);
  });

  await test("the German book reads the print's titles and words", () => {
    const deContents = rulebookContents("de");
    assert.deepEqual(
      deContents.chapters.map((chapter) => chapter.title),
      [
        "Völker",
        "Klassen",
        "Nach der 1. Stufe",
        "Persönlichkeit und Hintergrund",
        "Ausrüstung",
        "Talente",
        "Attributswerte verwenden",
        "Abenteuer",
        "Kampf",
        "Zauberwirken",
        "Beschreibungen der Zauber",
        "Das Spiel leiten",
        "Magische Gegenstände",
        "Monster",
        "Sonstige Kreaturen",
        "Nicht-Spieler-Charaktere",
        "Anhänge",
      ],
    );
    assert.deepEqual(deContents.parts.map((part) => part.title), ["Spieler", "Der Spielleiter", "Monster"]);
    assert.equal(deContents.source.title, "Systemreferenzdokument 5.1");
    const goblin = rulebookPage("goblin", "de").page;
    assert.equal(goblin.title, "Goblin");
    assert.equal(goblin.meta, "Kleiner Humanoide (Goblinoide), neutral böse");
    assert.match(goblin.md, /\*\*Rüstungsklasse\*\* 15 \(Lederrüstung, Schild\)/);
    assert.match(goblin.md, /\| STR \| GES \| KON \| INT \| WEI \| CHA \|/);
    assert.match(goblin.md, /###### Aktionen/);
    const fireball = rulebookPage("fireball", "de").page;
    assert.equal(fireball.title, "Feuerball");
    assert.equal(fireball.meta, "Hervorrufungszauber 3. Grades");
    assert.equal(fireball.group, "3. Grad", "the spells chapter groups by the German level names");
    assert.equal(rulebookPage("mage-hand", "de").page.group, "Zaubertricks");
    // The print makes Tiny Hut a 2nd-level spell; the group stays the binding's.
    assert.equal(rulebookPage("tiny-hut", "de").page.group, "3. Grad");
    assert.equal(rulebookPage("adult-red-dragon-chromatic", "de").page.title, "Ausgewachsener roter Drache");
    assert.equal(rulebookPage("adult-red-dragon-chromatic", "de").page.family, "Chromatic", "the family is the binding's, as the group letters are");
    assert.equal(rulebookPage("bag-of-holding", "de").page.title, "Nimmervoller Beutel");
    assert.equal(rulebookPage("barbarian", "de").page.title, "Barbar");
    assert.match(rulebookPage("barbarian", "de").page.md, /\*\*Table- Barbar\*\*/);
    // The two class tables the print's structure leaves out are read from its page.
    assert.match(rulebookPage("monk", "de").page.md, /\| Stufe \| Übungsbonus \| Kampfkünste \| Ki-Punkte \| Ungerüstete Bewegung \| Merkmale \|/);
    assert.match(rulebookPage("wizard", "de").page.md, /\| 20\. \| \+6 \| Lieblingszauber \| 5 \| 4 \| 3 \| 3 \| 3 \| 3 \| 2 \| 2 \| 1 \| 1 \|/);
    // The print names the Amulet and the Periapt of Health alike; each keeps its own meta line.
    assert.equal(rulebookPage("amulet-of-health", "de").page.meta, "Wundersamer Gegenstand, selten (erfordert Einstimmung)");
    assert.equal(rulebookPage("periapt-of-health", "de").page.meta, "Wundersamer Gegenstand, ungewöhnlich");
    // The binding never moves: same neighbours as the English book.
    assert.equal(rulebookPage("fireball", "de").prev.id, rulebookPage("fireball").prev.id);
    assert.equal(rulebookPage("fireball", "de").next.id, rulebookPage("fireball").next.id);
  });

  await test("every German page parses with no markdown left in its text", () => {
    for (const page of rulebookPages("de")) {
      const text = parseBook(page.md).map(blockText).join(" ");
      assert.ok(!/\*\*|__|\]\(/.test(text), `${page.id} leaves markdown behind`);
      assert.ok(!/(^|\s)#{1,6}\s/.test(text), `${page.id} leaves a heading mark behind`);
      assert.ok(!/[­‐‑ ]/.test(page.md), `${page.id} keeps a soft hyphen or a hard space`);
    }
  });

  await test("a German stat block and its English page say the same numbers", () => {
    // The pairs are checked when the book is built; here, that the built
    // book still holds them.
    const numbers = (md) => [/(?:Armor Class\*\*|Rüstungsklasse\*\*) (\d+)/.exec(md)?.[1], [...md.replace(/−/g, "-").matchAll(/(\d+) \([+-]\d+\)/g)].slice(0, 6).map((match) => match[1]).join(",")].join("|");
    const dePages = new Map(rulebookPages("de").map((page) => [page.id, page]));
    let checked = 0;
    for (const page of rulebookPages()) {
      if (page.kind !== "monster" || !/\*\*Armor Class\*\*/.test(page.md)) continue;
      assert.equal(numbers(dePages.get(page.id).md), numbers(page.md), `${page.id} and «${dePages.get(page.id).title}» are not the same creature`);
      checked += 1;
    }
    assert.equal(checked, 317, "every stat block of the book is compared");
  });

  await test("the German book ends with the print's whole legal notice", () => {
    const legal = rulebookPage("legal-information", "de").page;
    assert.equal(legal.title, "Rechtliche Informationen");
    assert.ok(legal.md.startsWith("Das Systemreferenzdokument 5.1 wird gemäß den Bedingungen der Lizenz Creative Commons Namensnennung 4.0 International"), legal.md.slice(0, 80));
    assert.ok(
      legal.md.includes(
        "Dieses Werk enthält Material aus dem Systemreferenzdokument 5.1 („SRD 5.1”) von Wizards of the Coast LLC, das unter https://dnd.wizards.com/de/resources/systems-reference-document verfügbar ist. Das SRD 5.1 ist lizenziert gemäß der Lizenz Creative Commons Namensnennung 4.0 International, die unter https://creativecommons.org/licenses/by/4.0/legalcode.de verfügbar ist.",
      ),
    );
    assert.ok(legal.md.endsWith("Abschnitt 5 der Lizenz CC-BY-4.0 enthält einen Gewährleistungsausschluss und eine Beschränkung unserer Haftung gegenüber dem Ersteller des Werks."), legal.md.slice(-80));
    assert.equal(rulebookContents("de").source.licenseUrl, "https://creativecommons.org/licenses/by/4.0/legalcode.de");
  });

  const topDe = (query) => rulebookSearch(query, undefined, "de").hits[0];
  await test("the German book's search stems German and finds the German words", () => {
    assert.equal(topDe("feuerball").page, "fireball");
    assert.equal(topDe("ausgewachsener roter drache").page, "adult-red-dragon-chromatic");
    assert.equal(topDe("nimmervoller beutel").page, "bag-of-holding");
    assert.deepEqual([topDe("gelegenheitsangriffe").page, topDe("gelegenheitsangriffe").at], ["combat", "gelegenheitsangriffe"]);
    assert.equal(rulebookSearch("feuerball").hits.length, 0, "no German words in the English book's index");
    assert.equal(topDe("grapple"), undefined, "no English words in the German book's index");
  });

  await test("the German book's crosswalk reads the English book's names", () => {
    const walk = crosswalkFor(rulebookPage("fireball", "de").page, "de");
    assert.equal(walk.support, "engine");
    assert.equal(walk.where, crosswalkFor(rulebookPage("fireball").page, "en").where);
  });

  // ---- the Chinese book ----
  // No official Chinese SRD 5.1 exists. srd-5.1-zh.json is a contributor's
  // Simplified Chinese translation of the English book (discussion #1307),
  // bound under the same page ids, its headings carrying the English anchors.
  await test("the Chinese book binds the same pages under the same ids", () => {
    const enPages = rulebookPages();
    const zhPages = rulebookPages("zh");
    assert.deepEqual(zhPages.map((page) => page.id), enPages.map((page) => page.id));
    assert.deepEqual(zhPages.map((page) => [page.chapter, page.kind]), enPages.map((page) => [page.chapter, page.kind]));
    assert.deepEqual(
      rulebookContents("zh").chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
      rulebookContents().chapters.map((chapter) => [chapter.id, chapter.numeral, chapter.pages]),
    );
    // Every page is in Chinese: none falls back to its English page.
    assert.deepEqual(zhPages.filter((page) => !/\p{Script=Han}/u.test(page.md)).map((page) => page.id), []);
    assert.equal(rulebookPage("fireball", "zh").next.id, rulebookPage("fireball").next.id);
  });

  await test("a Chinese heading keeps the English anchor, so links into the book still land", () => {
    const combat = parseBook(rulebookPage("combat", "zh").page.md);
    const english = parseBook(rulebookPage("combat").page.md);
    const anchors = (blocks) => blocks.filter((block) => block.kind === "heading").map((block) => block.anchor);
    assert.deepEqual(anchors(combat), anchors(english));
    assert.ok(combat.filter((block) => block.kind === "heading").every((block) => !/\{#/.test(block.text)), "the anchor mark is not shown");
  });

  const topZh = (query) => rulebookSearch(query, undefined, "zh").hits[0];
  await test("the Chinese book's search finds Chinese words inside a run of characters", () => {
    assert.equal(topZh("火球").page, "fireball");
    assert.ok(rulebookSearch("豁免", undefined, "zh").hits.length > 0);
    assert.equal(rulebookSearch("火球").hits.length, 0, "no Chinese words in the English book's index");
  });

  await test("the request's Accept-Language picks the book", () => {
    assert.equal(localeFromAcceptLanguage("es"), "es");
    assert.equal(localeFromAcceptLanguage("es-MX,es;q=0.9,en;q=0.8"), "es");
    assert.equal(localeFromAcceptLanguage("it-IT,es;q=0.9"), "es");
    assert.equal(localeFromAcceptLanguage("de-DE,es;q=0.9"), "de");
    assert.equal(localeFromAcceptLanguage("de-AT"), "de");
    assert.equal(localeFromAcceptLanguage("es;q=0,en"), "en");
    assert.equal(localeFromAcceptLanguage(null), "en");
    assert.equal(localeFromAcceptLanguage("fr"), "fr");
    assert.equal(localeFromAcceptLanguage("fr-CA"), "fr");
    assert.equal(localeFromAcceptLanguage("en"), "en");
    assert.equal(localeFromAcceptLanguage("en-GB,en;q=0.9,fr;q=0.8"), "en", "the first language the app speaks wins");
    assert.equal(localeFromAcceptLanguage("it-IT,fr;q=0.9"), "fr", "an app language after an unknown one still wins");
    assert.equal(localeFromAcceptLanguage("it"), "en");
    assert.equal(localeFromAcceptLanguage("en;q=0.2,fr;q=0.9"), "fr", "the higher weight wins, not the earlier tag");
    assert.equal(localeFromAcceptLanguage("fr;q=0,en"), "en", "a language weighted q=0 is refused");
    assert.equal(localeFromAcceptLanguage("fr;q=0"), "en");
  });

  // ---- the routes ----
  const { createUser } = await import("../src/lib/db/users.ts");
  const { mintSession } = await import("../src/lib/auth.ts");
  const contentsRoute = await import("../src/app/api/rulebook/route.ts");
  const pageRoute = await import("../src/app/api/rulebook/pages/[id]/route.ts");
  const searchRoute = await import("../src/app/api/rulebook/search/route.ts");
  const params = (id) => ({ params: Promise.resolve({ id }) });

  await test("the routes are closed to a caller who is not signed in", async () => {
    globalThis.__odmTestToken = "";
    assert.equal((await contentsRoute.GET(new Request("http://x/api/rulebook"))).status, 401);
    assert.equal((await pageRoute.GET(new Request("http://x/api/rulebook/pages/combat"), params("combat"))).status, 401);
    assert.equal((await searchRoute.GET(new Request("http://x/api/rulebook/search?q=cover"))).status, 401);
  });

  await test("a signed-in reader gets contents, pages and search", async () => {
    const user = createUser(`reader-${randomBytes(3).toString("hex")}`, "x");
    globalThis.__odmTestToken = mintSession(user.id).token;
    const contents = await (await contentsRoute.GET(new Request("http://x/api/rulebook"))).json();
    assert.equal(contents.chapters.length, 17);
    assert.equal(contents.chapters[0].entries[0].md, undefined, "the contents carry no page text");
    const combat = await pageRoute.GET(new Request("http://x/api/rulebook/pages/combat"), params("combat"));
    assert.equal(combat.status, 200);
    assert.match((await combat.json()).page.md, /Initiative/);
    const missing = await pageRoute.GET(new Request("http://x"), params("../etc/passwd"));
    assert.equal(missing.status, 404);
    const found = await (await searchRoute.GET(new Request("http://x/api/rulebook/search?q=cover"))).json();
    assert.equal(found.hits[0].at, "cover");
    const long = await searchRoute.GET(new Request(`http://x/api/rulebook/search?q=${"a".repeat(5000)}`));
    assert.equal(long.status, 200, "an overlong query is cut, not refused");

    // The reader's Accept-Language picks the book the routes answer with.
    const inFrench = { headers: { "Accept-Language": "fr" } };
    const frContents = await (await contentsRoute.GET(new Request("http://x/api/rulebook", inFrench))).json();
    assert.equal(frContents.chapters.find((chapter) => chapter.id === "spells").title, "Description des sorts");
    const frPage = await (await pageRoute.GET(new Request("http://x/api/rulebook/pages/fireball", inFrench), params("fireball"))).json();
    assert.equal(frPage.page.title, "Boule de feu");
    const frFound = await (await searchRoute.GET(new Request(`http://x/api/rulebook/search?q=${encodeURIComponent("boule de feu")}`, inFrench))).json();
    assert.equal(frFound.hits[0].page, "fireball");
    const inSpanish = { headers: { "Accept-Language": "es-ES,es;q=0.9" } };
    const esPage = await (await pageRoute.GET(new Request("http://x/api/rulebook/pages/fireball", inSpanish), params("fireball"))).json();
    assert.equal(esPage.page.title, "Bola de fuego");
    const esOwn = await pageRoute.GET(new Request("http://x/api/rulebook/pages/fireball", { headers: { "Accept-Language": "fr", "X-Odm-Locale": "es" } }), params("fireball"));
    assert.equal((await esOwn.json()).page.title, "Bola de fuego", "the reader's own choice wins over the browser's");
    const inGerman = { headers: { "Accept-Language": "de-DE,de;q=0.9" } };
    const dePage = await (await pageRoute.GET(new Request("http://x/api/rulebook/pages/fireball", inGerman), params("fireball"))).json();
    assert.equal(dePage.page.title, "Feuerball");
    const deFound = await (await searchRoute.GET(new Request(`http://x/api/rulebook/search?q=${encodeURIComponent("feuerball")}`, { headers: { "X-Odm-Locale": "de" } }))).json();
    assert.equal(deFound.hits[0].page, "fireball");
    // A request without the header keeps reading the English book.
    const enContents = await (await contentsRoute.GET(new Request("http://x/api/rulebook"))).json();
    assert.equal(enContents.chapters.find((chapter) => chapter.id === "spells").title, "Spells");

    // The reader's own X-Odm-Locale wins over Accept-Language, so every
    // response that reads the book names both in Vary: otherwise a cache
    // keyed on Accept-Language alone could hand one reader's French book to
    // another reader's English request.
    const own = { headers: { "Accept-Language": "en", "X-Odm-Locale": "fr" } };
    const ownPage = await pageRoute.GET(new Request("http://x/api/rulebook/pages/fireball", own), params("fireball"));
    assert.equal((await ownPage.json()).page.title, "Boule de feu");
    const responses = [
      await contentsRoute.GET(new Request("http://x/api/rulebook")),
      await pageRoute.GET(new Request("http://x/api/rulebook/pages/combat"), params("combat")),
      await searchRoute.GET(new Request("http://x/api/rulebook/search?q=cover")),
    ];
    for (const response of responses) {
      const vary = (response.headers.get("vary") ?? "").toLowerCase().split(",").map((name) => name.trim());
      assert.ok(vary.includes("accept-language") && vary.includes("x-odm-locale"), `Vary: ${response.headers.get("vary")}`);
    }
  });

  console.log(`\n${passed} rulebook checks passed`);
} finally {
  globalThis.__odmTestToken = "";
  removeTempDir(dir);
}
