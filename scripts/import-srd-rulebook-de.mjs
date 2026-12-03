// Builds the German rulebook (src/lib/rulebook/srd-5.1-de.json): the same
// book as srd-5.1.json (same page ids, same order, same chapters and parts),
// with the pages, titles and meta lines of the official German print,
// Wizards of the Coast's «Systemreferenzdokument 5.1» (SRD_CC_v5.1_DE.pdf,
// CC-BY-4.0; see docs/LICENSES.md).
//
// It is the Spanish importer (scripts/import-srd-rulebook-es.mjs) over the
// German print: the two prints share one layout, so the reading, the
// markdown and the pairing are the same modules (scripts/lib/srd-pdf*.mjs),
// told the print's language. It reads the PDF itself, so anyone with the
// file can rebuild the book:
//
//   node scripts/import-srd-rulebook-de.mjs [SRD_CC_v5.1_DE.pdf]
//
// The PDF is Wizards' own download
// (https://media.wizards.com/2023/downloads/dnd/SRD_CC_v5.1_DE.pdf); without
// an argument it is looked for at ODM_SRD_DE_PDF, then beside the repository
// at ../tools/rulebook-de/SRD_CC_v5.1_DE.pdf. poppler-utils (pdfinfo,
// pdftohtml) reads it. The file is checked against the sha256 below, since
// every table here was written against that print.
//
// How a page is found. The print's order is its own (Halbling before Mensch,
// the spells by their German names), so nothing is bound by position:
//
// - a rules, race or class page starts at a heading named in MARKS and runs
//   to the next one;
// - a spell, a magic item or a stat block is its own heading in the print,
//   paired with its English page in scripts/data/rulebook-de/entries.json.
//   The pairs were made from what the two prints share (a stat block's Armor
//   Class, hit points, scores and challenge; a spell's level, school and
//   components; an item's kind, rarity and attunement; the dice in the
//   text), and every pair is checked against those again on every run
//   (scripts/lib/srd-pdf-entries.mjs). `--suggest <file>` writes the pairing
//   afresh, with the close calls listed for a reader of German to settle.
//
// The words are quoted as printed. Nobody who speaks German has read this
// book through in the app: the checks here are structural (every page bound,
// no paragraph of the print left out, the same dice on both sides), not a
// proofreading. A wrong word is corrected in FIXES below, never by hand in
// the JSON, which the next run would overwrite.
//
// `--cache <file>` keeps the parsed PDF between runs (a minute's work), for
// working on the tables here; `--report` prints what the checks found.

import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { kindOf, readPdf, readUntaggedTable } from "./lib/srd-pdf.mjs";
import { chunksOf, headingLevels, render, squeeze } from "./lib/srd-pdf-markdown.mjs";
import { signature, suggest } from "./lib/srd-pdf-entries.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const enPath = join(root, "src", "lib", "rulebook", "srd-5.1.json");
const outPath = join(root, "src", "lib", "rulebook", "srd-5.1-de.json");
const entriesPath = join(root, "scripts", "data", "rulebook-de", "entries.json");
const PDF_SHA256 = "36d877d00554f9bbb90289b50db6da89498e812606a9a1bda4769f45d1df1b3a";

const args = process.argv.slice(2);
const valued = new Set(["--cache", "--suggest"]);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null);
const pdfPath =
  args.find((arg, at) => !arg.startsWith("--") && !valued.has(args[at - 1])) ??
  process.env.ODM_SRD_DE_PDF ??
  join(root, "..", "tools", "rulebook-de", "SRD_CC_v5.1_DE.pdf");
const report = args.includes("--report");

function loadBlocks() {
  const cache = option("--cache");
  if (cache && existsSync(cache)) return JSON.parse(readFileSync(cache, "utf8"));
  if (!existsSync(pdfPath)) {
    throw new Error(`no PDF at ${pdfPath}: pass the path to SRD_CC_v5.1_DE.pdf (see this script's header)`);
  }
  const sum = createHash("sha256").update(readFileSync(pdfPath)).digest("hex");
  if (sum !== PDF_SHA256) {
    throw new Error(`${pdfPath} is not the print this script was written against (sha256 ${sum})`);
  }
  const read = readPdf(pdfPath);
  read.untagged = UNTAGGED_TABLES.map((table) => ({ ...table, block: readUntaggedTable(pdfPath, table) }));
  if (cache) writeFileSync(cache, JSON.stringify(read));
  return read;
}

// The print's own title, set over its first chapter, where the legal page
// ends.
const TITLE = "Systemreferenzdokument 5.1";

// Five titles the page prints ahead of the column that ends before them, so
// the walk through the page cannot give them a font. Their type is said here.
const OUT_OF_ORDER = { Dieb: "T2", Zeit: "T1", Netz: "T3", Taub: "T3", Eule: "T3m" };

// Two class features the print sets in a sidebar's small type instead of a
// feature's red heading (still tagged as headings): the monk's first and
// the wizard's spellcasting. They are features like their neighbours.
const MISSET = { "Ungerüstete Verteidigung": "T3", Zauberwirken: "T3" };

// Tables the page prints but the structure tree leaves out: the monk's
// class table, and the wizard's but for its two header rows. Read from the
// page's own layout and set under the caption, or under the header rows.
const UNTAGGED_TABLES = [
  { caption: "Mönch", page: 38, columns: 6 },
  { caption: "Magier", page: 34, columns: 13, skip: 2 },
];

// Where each page starts in the print, in the print's order: the heading's
// type (srd-pdf.mjs kindOf), its words, and the page it opens. "@" opens
// a run of entries. A page runs to the next mark.
const MARKS = [
  ["legal-information", "T1", "Rechtliche Informationen"],
  ["racial-traits", "T0", "Völker"],
  ["elf", "T1", "Elf"], ["halfling", "T1", "Halbling"], ["human", "T1", "Mensch"],
  ["dwarf", "T1", "Zwerg"], ["dragonborn", "T1", "Drachenblütige"], ["gnome", "T1", "Gnom"],
  ["half-elf", "T1", "Halbelf"], ["half-orc", "T1", "Halbork"], ["tiefling", "T1", "Tiefling"],
  ["barbarian", "T0", "Barbar"], ["bard", "T0", "Barde"], ["druid", "T0", "Druide"],
  ["warlock", "T0", "Hexenmeister"], ["fighter", "T0", "Kämpfer"], ["cleric", "T0", "Kleriker"],
  ["wizard", "T0", "Magier"], ["monk", "T0", "Mönch"], ["paladin", "T0", "Paladin"],
  ["rogue", "T0", "Schurke"], ["ranger", "T0", "Waldläufer"], ["sorcerer", "T0", "Zauberer"],
  ["beyond-1st-level", "T0", "Nach der 1. Stufe"],
  ["multiclassing", "T1", "Klassenkombinationen"],
  ["alignment", "T1", "Gesinnung"],
  ["languages", "T1", "Sprachen"],
  ["inspiration", "T1", "Inspiration"],
  ["backgrounds", "T1", "Hintergründe"],
  ["coinage", "T0", "Ausrüstung"],
  ["selling-treasure", "T1", "Schätze verkaufen"],
  ["armor", "T1", "Rüstung"],
  ["weapons", "T1", "Waffen"],
  ["adventuring-gear", "T1", "Abenteurerausrüstung"],
  ["tools", "T1", "Werkzeuge"],
  ["mounts-and-vehicles", "T1", "Reittiere und Fahrzeuge"],
  ["trade-goods", "T1", "Handelswaren"],
  ["expenses", "T1", "Ausgaben"],
  ["feats", "T0", "Talente"],
  ["using-ability-scores", "T0", "Attributswerte verwenden"],
  ["adventuring", "T1", "Zeit"],
  ["combat", "T1", "Der Kampfablauf"],
  ["spellcasting", "T0", "Zauberwirken"],
  ["spell-lists", "T1", "Zauberlisten"],
  ["@spells", "T1", "Beschreibungen der Zauber"],
  ["traps", "T1", "Fallen"],
  ["diseases", "T1", "Krankheiten"],
  ["madness", "T1", "Wahnsinn"],
  ["objects", "T1", "Gegenstände"],
  ["poisons", "T1", "Gifte"],
  ["magic-items", "T0", "Magische Gegenstände"],
  ["@items", "T1", "Das A bis Z magischer Gegenstände"],
  ["sentient-magic-items", "T1", "Intelligente magische Gegenstände"],
  ["artifacts", "T1", "Artefakte"],
  ["monster-statistics", "T0", "Monster"],
  ["@monsters", "T1", "Monster (A)"],
  ["conditions", "T0", "Anhang PH-A: Zustände"],
  ["gods-of-the-multiverse", "T0", "Anhang PH-B: Pantheons in Geschichte und Fantasy-Welten"],
  ["the-planes-of-existence", "T0", "Anhang PH-C: Die Ebenen der Existenz"],
  ["@creatures", "T0", "Anhang MM-A: Sonstige Kreaturen"],
  ["@npcs", "T0", "Anhang MM-B: Nicht-Spieler-Charaktere"],
];

// A page whose mark is a section of its own in the English page too, so the
// heading stays on the page instead of becoming its title.
const KEEPS_ITS_MARK = new Set(["adventuring"]);

// A page's title where it is not its mark's words: the two chapters the
// print opens straight into their first section are named by the print's own
// cross-references (siehe «Abenteuer», «Kampf»), and the coins, set under the
// chapter title «Ausrüstung» with no heading, by the word their text opens on.
const TITLES = {
  coinage: "Münzen",
  adventuring: "Abenteuer",
  combat: "Kampf",
  "nonplayer-characters": "Nicht-Spieler-Charaktere",
};

// The book's chapters. The print names most of them; the four it does not
// (it opens the classes on «Barbar», prints no title over alignment and
// backgrounds or over traps and poisons, and binds the appendices one by
// one) are this book's own binding and carry a plain translation of the
// English chapter's name, for a reader of German to better.
const CHAPTER_TITLES = {
  races: "Völker",
  classes: "Klassen", // not printed
  "beyond-1st-level": "Nach der 1. Stufe",
  personality: "Persönlichkeit und Hintergrund", // not printed
  equipment: "Ausrüstung",
  feats: "Talente",
  "ability-scores": "Attributswerte verwenden",
  adventuring: "Abenteuer",
  combat: "Kampf",
  spellcasting: "Zauberwirken",
  spells: "Beschreibungen der Zauber",
  "running-the-game": "Das Spiel leiten", // not printed
  "magic-items": "Magische Gegenstände",
  monsters: "Monster",
  creatures: "Sonstige Kreaturen",
  npcs: "Nicht-Spieler-Charaktere",
  appendix: "Anhänge", // the print binds each as «Anhang PH-A», «PH-B», «PH-C»
};

// The three books are this app's own binding (the print has no parts), so
// their names and blurbs are translations of the English book's, not quotes.
// The role keeps the name the print itself uses («der SL», Spielleiter).
const PART_TITLES = { players: "Spieler", "dungeon-master": "Der Spielleiter", monsters: "Monster" };
const PART_BLURBS = {
  players: "Das Spielerhandbuch, soweit das SRD es öffnet: einen Helden erschaffen, das Spiel spielen und alle Zauber.",
  "dungeon-master": "Das Spielleiterhandbuch, soweit das SRD es öffnet: Gefahren zum Leiten und alle magischen Gegenstände.",
  monsters: "Das Monsterhandbuch, soweit das SRD es öffnet: alle Spielwerte, die Tiere und die Leute der Welt.",
};

// The spells chapter groups by level, as the print's own spell lists name
// the levels («Zaubertricks (0. Grad)», «1. Grad»).
const LEVEL_GROUPS = ["Zaubertricks", "1. Grad", "2. Grad", "3. Grad", "4. Grad", "5. Grad", "6. Grad", "7. Grad", "8. Grad", "9. Grad"];
const ENGLISH_LEVELS = ["Cantrips", "1st Level", "2nd Level", "3rd Level", "4th Level", "5th Level", "6th Level", "7th Level", "8th Level", "9th Level"];

// Two entries the print names alike: the Amulet of Health and the Periapt of
// Health are both «Anhänger der Gesundheit». Each page keeps the printed
// title; entries.json tells the second from the first as «… #2».
const NAMED_ALIKE = new Set(["Anhänger der Gesundheit"]);

// Pairs the prints themselves disagree on: the German print makes Minor
// Illusion an abjuration and Tiny Hut a 2nd-level spell, rolls the clay
// golem's and the young white dragon's hit dice as d8 and the awakened
// tree's as 6d12 (the hit points are the English book's), gives the horned
// devil the hit points of the later English printings (178, as the Spanish
// print does, where the English book here has 148), and names no rarity
// where the English figurine is "rarity by figurine".
const PRINTS_DIFFER = new Set(["minor-illusion", "tiny-hut", "clay-golem", "young-white-dragon-chromatic", "awakened-tree", "horned-devil", "figurine-of-wondrous-power"]);

// Four classes whose English page sets a heading the print does not (a
// «Barbarian Paths» over the one path): their headings take the levels the
// other eight classes' twins have.
const CLASS_LEVELS = { T1: 3, T2: 3, T3: 4 };

// A box the print sets away from the entry it belongs to, so that cut at the
// entries' headings it would close another entry: the insect swarms'
// variants, printed under the ravens' swarm.
const BOXES = { "Variante: Insektenschwarm": "Insektenschwarm" };

// A table the print sets as plain lines under a bold line of column names:
// the six levels of exhaustion. Drawn as the table it is.
const LINES_AS_TABLES = { conditions: "Stufe Effekt" };

// The spell lists print each spell on a line of its own, which the English
// book sets as a list: so does this one.
const LISTS_OF_NAMES = new Set(["spell-lists"]);

// Corrections to the print's words, by page: [page id, printed, corrected].
// Empty until a reader of German finds one.
const FIXES = [];

const en = JSON.parse(readFileSync(enPath, "utf8"));
const { blocks, report: walk, untagged } = loadBlocks();
for (const block of blocks) {
  if (block.lost && OUT_OF_ORDER[squeeze(block.raw)]) block.kind = OUT_OF_ORDER[squeeze(block.raw)];
  if (block.tag === "H2" && kindOf(block) === "p" && MISSET[squeeze(block.raw)]) block.kind = MISSET[squeeze(block.raw)];
}
for (const table of untagged ?? []) {
  const at = blocks.findIndex((block) => kindOf(block) === "CAP" && squeeze(block.raw) === table.caption);
  const head = blocks[at + 1];
  const tagged = head?.type === "table";
  if (!table.block || at < 0 || tagged !== Boolean(table.skip) || (tagged && head.rows.length !== table.skip)) {
    throw new Error(`the print's untagged table «${table.caption}» on page ${table.page} was not read (a --cache from before it?)`);
  }
  if (tagged) head.rows.push(...table.block.rows);
  else blocks.splice(at + 1, 0, table.block);
}
const kinds = blocks.map(kindOf);
const HEADINGS = ["T0", "T1", "T2", "T3", "T3m"];
const problems = [];
const notes = [];

// ---- the print cut at its marks ----
const regions = new Map();
{
  let from = 0;
  const found = MARKS.map(([target, kind, text]) => {
    const at = blocks.findIndex((block, index) => index >= from && kinds[index] === kind && squeeze(block.raw) === text);
    if (at < 0) throw new Error(`the print has no ${kind} heading «${text}» after block ${from}`);
    from = at + 1;
    return { target, at };
  });
  found.forEach(({ target, at }, nth) => {
    regions.set(target, { mark: blocks[at], blocks: blocks.slice(at + 1, found[nth + 1]?.at ?? blocks.length) });
    blocks[at].used = "mark";
  });
  if (found[0].at !== 0) throw new Error("the print does not open on its legal page");
}

const nextSolid = (list, from) => {
  let at = from;
  while (at < list.length && kindOf(list[at]) === "blank") at += 1;
  return at;
};

// A run of entries cut at its entry headings. In the stat blocks a family's
// heading («Dämonen», «Golems») has no text of its own and is dropped;
// one that has (the half-dragon template, the customizing of an NPC) is an
// entry too, and takes the stat block printed under it when MERGES says so.
const MERGES = { "Halbdrachen-Vorlage": "Halbroter Drachenveteran" };
function entriesOf(region, startsEntry, statBlocks) {
  const entries = [];
  const lead = [];
  let current = null;
  let merging = null;
  for (let at = 0; at < region.length; at += 1) {
    const block = region[at];
    const kind = kindOf(block);
    const title = squeeze(block.raw ?? "");
    if (kind === startsEntry) {
      if (merging && MERGES[merging.title] === title) {
        merging.blocks.push(block);
        current = merging;
        merging = null;
        continue;
      }
      current = { title, blocks: [] };
      entries.push(current);
      block.used = "entry";
      continue;
    }
    if (statBlocks && HEADINGS.includes(kind)) {
      const next = nextSolid(region, at + 1);
      const bare = next >= region.length || HEADINGS.includes(kindOf(region[next]));
      if (kind === "T1" || bare) {
        block.used = "family";
        current = null;
        continue;
      }
      current = { title, blocks: [], section: true };
      if (MERGES[title]) merging = current;
      entries.push(current);
      block.used = "entry";
      continue;
    }
    if (kind === "blank") continue;
    (current ? current.blocks : lead).push(block);
  }
  return { entries, lead };
}

const text = (list) => list.filter((block) => block.type === "text").map((block) => squeeze(block.raw)).filter(Boolean).join("\n");
const runs = {
  spells: { ...entriesOf(regions.get("@spells").blocks, "T3", false), kind: "spell", pages: en.pages.filter((page) => page.kind === "spell") },
  items: { ...entriesOf(regions.get("@items").blocks, "T3", false), kind: "item", pages: en.pages.filter((page) => page.kind === "item") },
  monsters: { ...entriesOf(regions.get("@monsters").blocks, "T3m", true), kind: "monster", pages: en.pages.filter((page) => page.chapter === "monsters" && page.kind === "monster") },
  creatures: { ...entriesOf(regions.get("@creatures").blocks, "T3m", true), kind: "monster", pages: en.pages.filter((page) => page.chapter === "creatures") },
  npcs: { ...entriesOf(regions.get("@npcs").blocks, "T3m", true), kind: "monster", pages: en.pages.filter((page) => page.chapter === "npcs" && page.kind === "monster") },
};
for (const run of Object.values(runs)) {
  for (const [box, owner] of Object.entries(BOXES)) {
    const from = run.entries.find((entry) => entry.blocks.some((block) => squeeze(block.raw ?? "") === box));
    const to = run.entries.find((entry) => entry.title === owner);
    if (!from || !to || from === to) continue;
    const at = from.blocks.findIndex((block) => squeeze(block.raw ?? "") === box);
    to.blocks.push(...from.blocks.splice(at));
  }
}
for (const [name, run] of Object.entries(runs)) {
  const seen = new Map();
  for (const entry of run.entries) {
    const nth = (seen.get(entry.title) ?? 0) + 1;
    seen.set(entry.title, nth);
    entry.key = nth === 1 ? entry.title : `${entry.title} #${nth}`;
    if (nth > 1 && !NAMED_ALIKE.has(entry.title)) problems.push(`${name}: the print names two entries «${entry.title}»`);
    entry.sig = signature(run.kind, `${text(entry.blocks)}\n${entry.title}`, "de");
  }
}

if (option("--suggest")) {
  const out = {};
  for (const [name, run] of Object.entries(runs)) {
    const english = run.pages.map((page) => ({ id: page.id, title: page.title, sig: signature(run.kind, `${page.md}\n${page.title}`, "en") }));
    const { pairs, unpaired } = suggest(english, run.entries.map((entry) => ({ title: entry.key, sig: entry.sig })));
    out[name] = Object.fromEntries(pairs.map((pair) => [pair.id, pair.es]));
    const close = pairs.filter((pair) => pair.es && pair.margin < 0.1);
    console.log(`${name}: ${pairs.filter((pair) => pair.es).length} of ${english.length} paired, ${unpaired.length} print entries left over, ${close.length} close calls`);
    for (const pair of pairs.filter((each) => !each.es)) console.log(`  no pair: ${pair.id} (${pair.title})`);
    for (const title of unpaired) console.log(`  left over: ${title}`);
    for (const pair of close) console.log(`  close: ${pair.id} = ${pair.es} (${pair.margin.toFixed(3)})`);
  }
  writeFileSync(option("--suggest"), `${JSON.stringify(out, null, 1)}\n`);
  process.exit(0);
}

// ---- the pages ----
const pairs = JSON.parse(readFileSync(entriesPath, "utf8"));
const sources = new Map();
for (const [name, run] of Object.entries(runs)) {
  const byKey = new Map(run.entries.map((entry) => [entry.key, entry]));
  const used = new Set();
  for (const page of run.pages) {
    const key = pairs[name]?.[page.id];
    const entry = key && byKey.get(key);
    if (!entry) {
      problems.push(`${name}: ${page.id} is paired with «${key ?? ""}», which the print does not carry`);
      continue;
    }
    if (used.has(key)) problems.push(`${name}: «${key}» is paired twice`);
    used.add(key);
    const english = signature(run.kind, page.md, "en");
    if (english.hard !== entry.sig.hard && !entry.section && !PRINTS_DIFFER.has(page.id)) {
      problems.push(`${name}: ${page.id} (${english.hard}) and «${key}» (${entry.sig.hard}) disagree`);
    }
    sources.set(page.id, { title: entry.title, blocks: entry.blocks });
  }
  for (const entry of run.entries) {
    if (!used.has(entry.key)) problems.push(`${name}: «${entry.key}» is paired with no page`);
  }
  // The line or two that only introduce an alphabetical run are on no page
  // of the English book either.
  if (run.lead.length && name !== "npcs") notes.push(`${name}: ${run.lead.length} paragraphs before the first entry are left out («${text(run.lead).slice(0, 80)}»)`);
  for (const block of run.lead) block.used = "lead";
}

const strip = (title) => title.replace(/^Anhang [A-Z]+-[A-Z]: /, "");
for (const [target, region] of regions) {
  if (target.startsWith("@")) continue;
  let list = region.blocks;
  let title = strip(squeeze(region.mark.raw));
  if (KEEPS_ITS_MARK.has(target)) list = [region.mark, ...list];
  if (target === "racial-traits") {
    // The chapter opens on «Volksmerkmale», which is this page's title.
    const at = nextSolid(list, 0);
    title = squeeze(list[at].raw);
    list[at].used = "title";
    list = list.slice(at + 1);
  }
  if (target === "legal-information") {
    // The legal page ends where the cover's own title starts; the cover's
    // line asking for errata to be mailed to Wizards is about their PDF.
    const cover = list.findIndex((block) => squeeze(block.raw ?? "") === TITLE);
    for (const block of list.slice(cover)) block.used = "cover";
    list = list.slice(0, cover);
  }
  sources.set(target, { title: TITLES[target] ?? title, blocks: list });
}
{
  // The NPC appendix opens on a few lines and «NSCs anpassen», which
  // the English book binds twice: with the opening lines as the appendix's
  // own page, and alone as a page among the NPCs.
  const custom = sources.get("customizing-npcs");
  const heading = regions.get("@npcs").blocks.find((block) => squeeze(block.raw ?? "") === custom?.title);
  if (!custom || !heading) problems.push("npcs: the print's «NSCs anpassen» was not found");
  else sources.set("nonplayer-characters", { title: TITLES["nonplayer-characters"], blocks: [...runs.npcs.lead, heading, ...custom.blocks] });
}

const pages = [];
const unborrowed = [];
for (const enPage of en.pages) {
  const source = sources.get(enPage.id);
  if (!source) {
    problems.push(`no German print for ${enPage.id} (${enPage.chapter}, ${enPage.kind})`);
    continue;
  }
  for (const block of source.blocks) block.used ??= enPage.id;
  const chunks = chunksOf(source.blocks, "de");
  if (LISTS_OF_NAMES.has(enPage.id)) {
    for (let at = chunks.length - 1; at >= 0; at -= 1) {
      if (chunks[at].heading || chunks[at].md.includes("\n")) continue;
      chunks[at].md = `- ${chunks[at].md}`;
      if (chunks[at + 1]?.md?.startsWith("- ")) chunks.splice(at, 2, { md: `${chunks[at].md}\n${chunks[at + 1].md}` });
    }
  }
  const levels = headingLevels(enPage.md);
  const rendered = render(chunks, levels, enPage.kind === "class" ? CLASS_LEVELS : undefined);
  if (!rendered.borrowed) unborrowed.push(`${enPage.id} (EN ${levels.length}, DE ${rendered.headings})`);
  let md = rendered.md;
  if (LINES_AS_TABLES[enPage.id]) {
    const names = LINES_AS_TABLES[enPage.id].split(" ");
    const lines = new RegExp(`^(>?)\\*\\*${names.join(" ")}\\*\\*((?:\\n>?\\n>?\\d+ [^\\n]+)+)`, "m");
    if (!lines.test(md)) problems.push(`${enPage.id}: no lines under «${names.join(" ")}» to draw as a table`);
    md = md.replace(lines, (_, quote, body) => {
      const rows = [...body.matchAll(/(\d+) ([^\n]+)/g)].map((row) => `${quote}| ${row[1]} | ${row[2]} |`);
      return [`${quote}| ${names.join(" | ")} |`, `${quote}|---|---|`, ...rows].join("\n");
    });
  }
  for (const [id, printed, corrected] of FIXES) {
    if (id !== enPage.id) continue;
    if (!md.includes(printed)) problems.push(`${id}: the fix for «${printed}» finds nothing to fix`);
    md = md.replaceAll(printed, corrected);
  }
  const page = { id: enPage.id, chapter: enPage.chapter, title: source.title, kind: enPage.kind, md };
  // The entry's italic first line; a template's page reaches its stat
  // block's line further down.
  const paragraphs = md.split("\n\n");
  const first = /^\*([^*\n]+)\*$/.exec(paragraphs[0]) ?? (enPage.meta ? paragraphs.map((each) => /^\*([^*\n]+)\*$/.exec(each)).find(Boolean) : null);
  if (first && ["spell", "monster", "item"].includes(enPage.kind)) page.meta = first[1].trim();
  else if (enPage.meta) notes.push(`${enPage.id}: no meta line where the English page has one`);
  if (enPage.group) {
    if (enPage.kind === "spell") {
      // The group is the binding's (the English page's level, which orders
      // the chapter), named as the print names it; the print's own level is
      // checked against it.
      const level = ENGLISH_LEVELS.indexOf(enPage.group);
      const printed = /zaubertrick/i.test(page.meta ?? "") ? 0 : Number(/(\d)/.exec(page.meta ?? "")?.[1] ?? NaN);
      if (level < 0) problems.push(`${enPage.id}: no level group «${enPage.group}» in the English book`);
      if (printed !== level && !PRINTS_DIFFER.has(enPage.id)) problems.push(`${enPage.id}: «${page.meta}» is not the English page's ${enPage.group}`);
      page.group = LEVEL_GROUPS[level];
    } else {
      // The entry chapters keep the English book's letter groups, which
      // follow the binding order the two books share.
      page.group = enPage.group;
    }
  }
  if (enPage.family) page.family = enPage.family;
  pages.push(page);
}

// Nothing the print says is left out without a reason given above.
const unused = blocks.filter((block, at) => !block.used && kinds[at] !== "blank");
if (unused.length) {
  problems.push(`${unused.length} blocks of the print are on no page, the first: «${text(unused.slice(0, 3)).slice(0, 200)}»`);
}

if (report) {
  console.log(`the walk: ${walk.letters} letters, ${walk.unmatched} without a font, ${walk.lost.length} pieces out of order`);
  console.log(`${unborrowed.length} pages set their own heading levels:\n  ${unborrowed.join("\n  ")}`);
  for (const note of notes) console.log(`note: ${note}`);
}
if (problems.length) {
  for (const problem of problems) console.error(problem);
  if (!report) process.exit(1);
}

const book = {
  source: {
    title: TITLE,
    publisher: "Wizards of the Coast LLC",
    license: "CC-BY-4.0",
    licenseUrl: "https://creativecommons.org/licenses/by/4.0/legalcode.de",
    conversion: "https://dnd.wizards.com/de/resources/systems-reference-document",
  },
  parts: en.parts.map((part) => ({ ...part, title: PART_TITLES[part.id] ?? part.title, blurb: PART_BLURBS[part.id] ?? part.blurb })),
  // The chapter blurbs keep the English book's words: the print opens every
  // chapter straight into its first section and prints none.
  chapters: en.chapters.map((chapter) => ({ ...chapter, title: CHAPTER_TITLES[chapter.id] ?? chapter.title })),
  pages,
};
if (problems.length) process.exit(1);
writeFileSync(outPath, `${JSON.stringify(book)}\n`);
console.log(`Wrote ${pages.length} German pages to ${outPath.slice(root.length + 1)}`);
