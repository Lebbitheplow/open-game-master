import type { MatchAsk } from "./match-logic.ts";
import type { Block } from "./layout-logic.ts";
import { layoutWork } from "./layout-logic.ts";
import { textKey } from "../language/text-logic.ts";
import { withoutCoordinates } from "./map-grid-logic.ts";
import { finish, finishSliced } from "./slices-logic.ts";
import type { Reading } from "./reading.ts";
import type { Licence } from "../provenance/provenance-logic.ts";
import { bookTitle, titleCase } from "./book-title-logic.ts";
import { partyOf, type Party } from "./party-logic.ts";
import { findPeople, isNamedPerson } from "./people-logic.ts";
import { descendants, sectionsOf, sectionText, tidyHeadings, type Section } from "./sections-logic.ts";
import { findSites } from "./sites-logic.ts";
import { findStatBlocks, type FoundStatBlock } from "./statblock-text-logic.ts";
import { plainStatLines } from "./statblock-words-logic.ts";
import { detectSystem, findCreatureTables, findForeignStatBlocks, type BookSystem } from "./foreign-statblock-logic.ts";
import { areaLabel, rollTableOf, titleAbove, type RollEntry } from "./tables-logic.ts";
import { ABOUT, fold } from "./title-words-logic.ts";
import type { GridGuess } from "./grid-find-logic.ts";
import type { PictureKind } from "./picture-kind-logic.ts";

// What a book becomes before anyone has looked at it: a list of records,
// each with the pages it came from, the words it was read from, and what
// the GM should check. This file reads only what the book's layout says on
// its own (no model): chapters as GM lore, stat blocks, roll tables, keyed
// areas as places, maps, art and one storyboard card per chapter. The model
// pass (ai-logic.ts) adds the people, factions, treasure, fights and story
// on top. The records become a workshop bundle in bundle-logic.ts. Pure.

export const RECORD_KINDS = ["lore", "location", "npc", "faction", "monster", "item", "spell", "species", "table", "map", "encounter", "beat", "art"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

export type DraftRecord = {
  key: string;
  kind: RecordKind;
  name: string;
  pages: number[];
  // The book's own words this record was read from, short, for the review.
  source: string;
  // What the GM should look at before trusting it, in plain words.
  check: string[];
  include: boolean;
  from: "book" | "model";
  data: Record<string, unknown>;
};

// A picture the page uploaded, as the server keeps it.
export type KeptPicture = {
  id: string;
  page: number;
  kind: PictureKind;
  width: number;
  height: number;
  grid: GridGuess | null;
  keys: Array<{ key: string; fx: number; fy: number }>;
  // Words printed near it (a caption, the heading above), for naming it.
  near: string;
  // A map whose caption is about its squares ("12 x 12 grid. Entry F12"),
  // which is no name for it, and the heading it stands under.
  squares?: boolean;
  title?: string;
};

export type Draft = {
  title: string;
  // What it was read from when not a PDF ("docx", "markdown", "text",
  // "notes"; src/lib/doc-import/document-logic.ts), and the licence the GM
  // says its words are under ("unknown" until they say;
  // src/lib/provenance/provenance-logic.ts). A PDF is a published book's.
  format?: string;
  licence?: Licence;
  // The system the book's stat blocks are written for; everything lands in
  // SRD 5.1 terms either way (equivalents.ts).
  system?: BookSystem;
  premise: string;
  // The model's spoiler-free pitch, for the premise (story-logic.ts).
  pitch?: string;
  // Pages with no words on them, when the book has any (a scan).
  wordless?: { pages: number; of: number };
  // Pages whose fonts do not name their letters (story-logic.ts letteringOf).
  lettering?: { shapes: number; lost: number; of: number };
  party: Party | null;
  records: DraftRecord[];
  // Each section's words, in order, for the model pass and the binder.
  sections: Array<{ id: number; title: string; path: string[]; level: number; pageStart: number; pageEnd: number; text: string }>;
  // Ties and secrets the model found, by name (ai-logic.ts), laid over the
  // records in the workshop's WorldForge.
  links?: Array<{ from: string; to: string; label: string }>;
  secrets?: Array<Record<string, unknown>>;
  // Whether the model read the book, and what it could not read.
  model?: { used: boolean; chunks: number; failed: number; note: string };
  // The names in fights and on people have been set beside SRD 5.1.
  settled?: boolean;
  // The creatures no name settled, each with its closest SRD 5.1
  // creatures, for the GM to confirm in the review (matches.ts).
  matches?: MatchAsk[];
};

export const LORE_MAX = 20_000;
const SOURCE_MAX = 1_200;
const LORE_LIMIT = 480;

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
export const slug = (text: string) =>
  plain(text)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "x";

const LORE_CATEGORIES: Array<[RegExp, string]> = [
  [/\b(history|background|legend|origins?|chronicle|past|timeline)\b/i, "history"],
  [/\b(gods?|religion|temple|church|faith|cult|pantheon|deity|shrine)\b/i, "religion"],
  [/\b(magic|spells?|arcane|artifacts?|rituals?)\b/i, "magic"],
  [/\b(factions?|guilds?|orders?|houses?|clans?|organizations?)\b/i, "factions"],
  [/\b(region|geography|lands?|map|wilderness|realm|kingdom|city|town|village|travel)\b/i, "geography"],
  [/\b(people|culture|customs|society|folk|races?)\b/i, "culture"],
];

export function loreCategory(title: string): string {
  for (const [pattern, category] of LORE_CATEGORIES) if (pattern.test(title)) return category;
  return "other";
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf("\n\n", max);
  return (cut > max * 0.6 ? text.slice(0, cut) : text.slice(0, max)).trim();
}

// Long text as parts that each fit, split between paragraphs.
export function parts(text: string, max: number): string[] {
  const out: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    let cut = rest.lastIndexOf("\n\n", max);
    if (cut < max * 0.5) cut = rest.lastIndexOf(" ", max);
    if (cut <= 0) cut = max;
    out.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

// A section's title, or the last line of one that runs over two.
const isTitled = (title: string, line: string) => textKey(plain(title)) === textKey(plain(line)) || textKey(plain(title)).endsWith(` ${textKey(plain(line))}`);
const pagesOf = (blocks: Block[]) => [...new Set(blocks.map((block) => block.page))].sort((a, b) => a - b);

function monsterRecord(found: FoundStatBlock, used: Set<string>): DraftRecord {
  const monster = found.monster;
  monster.name = titleCase(monster.name);
  let key = `monster:${slug(monster.name)}`;
  for (let n = 2; used.has(key); n += 1) key = `monster:${slug(monster.name)}-${n}`;
  used.add(key);
  const check: string[] = [];
  if (!monster.strength) check.push("The six ability scores were not found; the bestiary fills in defaults.");
  if (!monster.actions.length) check.push("No actions were found in this stat block.");
  return {
    key,
    kind: "monster",
    name: monster.name,
    pages: pagesOf(found.blocks),
    source: found.printed.slice(0, SOURCE_MAX),
    check,
    include: true,
    from: "book",
    data: { printed: monster, text: found.printed, ...(found.table ? { table: true } : {}) },
  };
}

// The parts of a book that are about the book, not its story: they stay
// the GM's lore and get no storyboard card.
const FRONT_MATTER = /^(maps?|contents|table of contents|foreword|preface|credits|appendi(x|ces)\b|index|treasure|encounters?$|design notes|acknowledg|legal|licen[cs]e|about the|open game|ogl|introduction$|how to use)/i;

export function* draftWork(reading: Reading, pictures: KeptPicture[]): Generator<void, Draft> {
  const blocks = yield* layoutWork(reading.pages.map(withoutCoordinates), reading.fonts);
  return yield* draftFromBlocksWork(blocks, reading, pictures);
}

// What a draft is read from besides its blocks: the file's name, its own
// title and its bookmarks.
export type DraftHead = Pick<Reading, "fileName" | "title" | "outline"> & {
  // The fewest letters a section needs to be kept as lore: a book's
  // headings over a line or two are its furniture (160), a note of a few
  // lines in someone's notes is a note.
  loreFloor?: number;
};

// The draft of blocks already laid out: a PDF's, from its layout, or a
// Word document's, Markdown's or a notes archive's, read as text
// (src/lib/doc-import/document-logic.ts). Everything after the layout is
// the same for both.
export function* draftFromBlocksWork(printed: Block[], reading: DraftHead, pictures: KeptPicture[]): Generator<void, Draft> {
  const blocks = tidyHeadings(printed);
  const title = bookTitle(reading, blocks);
  const sections = sectionsOf(blocks, reading.outline);
  const system = detectSystem(blocks, reading.fileName);
  const records: DraftRecord[] = [];
  const usedKeys = new Set<string>();
  // The next number to try for each base, so a book of a thousand rooms
  // all called "Room" is not a thousand walks up the same numbers.
  const nextOf = new Map<string, number>();
  const uniqueKey = (base: string) => {
    let key = base;
    for (let n = nextOf.get(base) ?? 2; usedKeys.has(key); n += 1) {
      key = `${base}-${n}`;
      nextOf.set(base, n + 1);
    }
    usedKeys.add(key);
    return key;
  };

  // Stat blocks first: the prose around them leaves them out.
  const lifted = new Map<Block, string>();
  const monsterSections = new Map<number, string[]>();
  for (const section of sections) {
    yield;
    const { blocks: run, from } = plainStatLines(section.heading ? [section.heading, ...section.blocks] : section.blocks);
    const tableRows = findCreatureTables(run);
    for (const found of [...findStatBlocks(run), ...findForeignStatBlocks(run, system), ...tableRows]) {
      const record = monsterRecord(found, usedKeys);
      records.push(record);
      // A creature table stays in the prose too: it is one block for many.
      if (!tableRows.includes(found)) for (const block of found.blocks) lifted.set(from.get(block) ?? block, `[Stat block: ${found.monster.name}]`);
      const list = monsterSections.get(section.id) ?? [];
      list.push(record.key);
      monsterSections.set(section.id, list);
      if (isNamedPerson(found.monster, found.printed)) {
        records.push({
          key: uniqueKey(`npc:${slug(found.monster.name)}`),
          kind: "npc",
          name: found.monster.name.replace(/\s*\([^)]*\)$/, ""),
          pages: record.pages,
          source: record.source,
          check: ["Read as a person from a named humanoid stat block; check who they are."],
          include: true,
          from: "book",
          data: { statBlock: record.key, trait: found.monster.alignment ? `${found.monster.alignment}.` : "" },
        });
      }
    }
  }

  // Roll tables, named by the title above them.
  for (const section of sections) {
    yield;
    section.blocks.forEach((block, index) => {
      if (block.kind !== "table" || lifted.has(block)) return;
      const table = rollTableOf(block, titleAbove(section.blocks, index) || section.title);
      if (!table) return;
      records.push({
        key: uniqueKey(`table:${slug(table.name)}`),
        kind: "table",
        name: table.name,
        pages: [table.page],
        source: (block.rows ?? []).map((row) => row.join(" | ")).join("\n").slice(0, SOURCE_MAX),
        check: [],
        include: true,
        from: "book",
        data: { die: table.die, entries: table.entries satisfies RollEntry[] },
      });
      lifted.set(block, `[Roll table: ${table.name}]`);
    });
  }

  // Keyed areas: a site's numbered rooms as places, the site as their
  // parent, each area's words as how it is laid out (sites-logic.ts).
  const siteOfSection = new Map<number, string>();
  const areaSections = new Set<number>();
  const roomAt = new Map<number, { key: string; name: string }>();
  yield;
  for (const site of findSites(sections, pictures.filter((picture) => picture.kind === "map"), title, lifted)) {
    yield;
    const { section } = site;
    // A room with rooms of its own is the place it already is.
    const room = roomAt.get(section.id);
    const siteName = room?.name ?? site.name;
    const siteKey = room?.key ?? uniqueKey(`location:${slug(siteName)}`);
    for (const id of site.sections) if (!siteOfSection.has(id)) siteOfSection.set(id, siteKey);
    for (const area of site.areas) if (area.section >= 0) areaSections.add(area.section);
    const last = Math.max(section.pageEnd, ...site.areas.map((area) => area.page));
    if (!room) records.push({
      key: siteKey,
      kind: "location",
      name: siteName.slice(0, 120),
      pages: [section.pageStart, last].filter((page, index, all) => all.indexOf(page) === index),
      source: clip(sectionText({ ...section, blocks: site.own.slice(0, 6) }, lifted), SOURCE_MAX),
      check: [],
      include: true,
      from: "book",
      data: { layoutDescription: clip(sectionText({ ...section, blocks: site.own.slice(0, 8) }, lifted), 4_000), partOf: "", connections: [] },
    });
    for (const area of site.areas) {
      const text = sectionText({ ...section, blocks: area.blocks.slice(1) }, lifted) || sectionText({ ...section, blocks: area.blocks }, lifted).replace(/^\*\*[^*]+\*\*\s*/, "");
      const key = uniqueKey(`location:${slug(`${siteName}-${area.key}`)}`);
      const name = areaLabel(area, titleCase(area.name));
      if (area.section >= 0) roomAt.set(area.section, { key, name });
      records.push({
        key,
        kind: "location",
        name,
        pages: pagesOf(area.blocks),
        source: clip(text, SOURCE_MAX),
        check: [],
        include: true,
        from: "book",
        data: { layoutDescription: clip(text, 8_000), partOf: siteName, connections: [], areaKey: area.key, site: siteKey },
      });
    }
  }

  // The people the book gives a line or an entry of their own.
  const cast = new Map(records.filter((record) => record.kind === "npc").map((record) => [textKey(record.name), record]));
  yield;
  for (const person of findPeople(sections)) {
    const known = cast.get(textKey(person.name));
    if (known) {
      known.data = { ...person.data, ...known.data };
      known.pages = [...new Set([...known.pages, ...person.pages])].sort((a, b) => a - b);
      continue;
    }
    records.push({ key: uniqueKey(`npc:${slug(person.name)}`), kind: "npc", name: person.name.slice(0, 120), pages: person.pages, source: person.source, check: [], include: true, from: "book", data: person.data });
  }

  // Every section's words as the GM's lore: the book in the binder, found
  // by the GM's lore search in play. A chapter's own text heads it; long
  // ones are split into numbered parts.
  const loreCandidates: DraftRecord[] = [];
  const sectionsOut: Draft["sections"] = [];
  for (const section of sections) {
    yield;
    const text = sectionText(section, lifted);
    sectionsOut.push({ id: section.id, title: section.title, path: section.path, level: section.level, pageStart: section.pageStart, pageEnd: section.pageEnd, text });
    // A keyed room is a place now; its words are the place's.
    if (plain(text).length < (reading.loreFloor ?? 160) || areaSections.has(section.id)) continue;
    const pieces = parts(text, LORE_MAX);
    const chapter = section.path[0] ?? section.title;
    pieces.forEach((piece, index) => {
      const title = pieces.length > 1 ? `${titleCase(section.title)} (part ${index + 1})` : titleCase(section.title);
      loreCandidates.push({
        key: uniqueKey(`lore:${slug(section.path.join(" "))}${pieces.length > 1 ? `-${index + 1}` : ""}`),
        kind: "lore",
        name: title.slice(0, 200),
        pages: [section.pageStart, section.pageEnd].filter((page, at, all) => all.indexOf(page) === at),
        source: clip(piece, SOURCE_MAX),
        check: [],
        include: true,
        from: "book",
        data: { category: loreCategory(`${section.title} ${chapter}`), body: piece, tags: [chapter.slice(0, 40)].filter(Boolean), visibility: "dm", section: section.id, level: section.level },
      });
    });
  }
  records.push(...(yield* mergeLore(loreCandidates, LORE_LIMIT)));

  // Pictures: maps become battle maps (with their grid when one was found),
  // the rest art, each under the section it was printed in.
  const sectionAt = (page: number): Section | undefined =>
    [...sections].reverse().find((section) => section.id !== 0 && section.pageStart <= page && section.pageEnd >= page) ?? sections.find((section) => section.pageStart <= page);
  const placeNamed = (title: string): string | undefined => {
    const wanted = textKey(plain(title));
    const places = records.filter((record) => record.kind === "location").map((record) => ({ key: record.key, name: textKey(plain(record.name)) }));
    return (places.find((place) => place.name === wanted) ?? places.find((place) => place.name.length >= 6 && (wanted.includes(place.name) || place.name.includes(wanted))))?.key;
  };
  for (const picture of pictures) {
    yield;
    if (picture.kind === "backdrop") continue;
    const section = sectionAt(picture.page);
    const near = plain(picture.near).slice(0, 100);
    if (picture.kind === "map") {
      const caption = plain(picture.near).slice(0, 1_000);
      const own = picture.title ? sections.find((entry) => isTitled(entry.title, picture.title!) && entry.pageStart <= picture.page && entry.pageEnd >= picture.page) : undefined;
      const name = titleCase((picture.squares ? own?.title : undefined) ?? picture.title ?? "").slice(0, 110) || ((picture.squares || near.length > 60 ? "" : near) || (section?.id ? section.title : title)).slice(0, 110);
      const check: string[] = [];
      if (!picture.grid) check.push("No grid was found on this picture; set the map's scale in the map editor.");
      else if (picture.grid.confidence < 0.4) check.push("The grid size is a guess; check the map's scale in the map editor.");
      const at = own ?? section;
      let site = at ? (siteOfSection.get(at.id) ?? siteOfSection.get(at.parent ?? -1)) : undefined;
      // A map at the back of the book is of the place it is named for.
      if (!site && picture.title) site = placeNamed(picture.title);
      // A battle map under a heading of its own is that place, though the
      // book keys no rooms on it.
      if (!site && own && picture.squares) {
        site = uniqueKey(`location:${slug(own.title)}`);
        siteOfSection.set(own.id, site);
        const words = sectionText(own, lifted);
        records.push({
          key: site,
          kind: "location",
          name: titleCase(own.title).slice(0, 120),
          pages: [own.pageStart, own.pageEnd].filter((page, index, all) => all.indexOf(page) === index),
          source: clip(words, SOURCE_MAX),
          check: [],
          include: true,
          from: "book",
          data: { layoutDescription: clip(words, 8_000), partOf: "", connections: [] },
        });
      }
      records.push({
        key: uniqueKey(`map:${slug(name)}`),
        kind: "map",
        name: /map/i.test(name) ? name : `Map: ${name}`.slice(0, 120),
        pages: [picture.page],
        source: picture.squares ? caption : near,
        check,
        include: true,
        from: "book",
        data: { picture: picture.id, grid: picture.grid, keys: picture.keys, width: picture.width, height: picture.height, site: site ?? "", ...(picture.squares ? { caption } : {}) },
      });
    } else {
      records.push({
        key: uniqueKey(`art:${picture.id}`),
        kind: "art",
        name: (near || `Illustration, page ${picture.page}`).slice(0, 120),
        pages: [picture.page],
        source: near,
        check: [],
        include: true,
        from: "book",
        data: { picture: picture.id, section: section?.id ?? 0 },
      });
    }
  }

  // One storyboard card per chapter, in book order, each opening on the
  // chapter's first words and its first read-aloud text.
  // A chapter is a level-1 section with words in it: the cover's title and
  // subtitle are headings too, and no part of the story.
  const chapters: Array<{ chapter: Section; own: Section[] }> = [];
  for (const section of sections) {
    if (section.level !== 1 || FRONT_MATTER.test(section.title.trim()) || ABOUT.test(fold(section.title))) continue;
    yield;
    const own = [section, ...descendants(sections, section.id)];
    if (own.some((part) => part.blocks.some((block) => block.kind !== "heading" && plain(block.text).length >= 80))) chapters.push({ chapter: section, own });
  }
  for (const { chapter, own } of chapters) {
    yield;
    const firstWords = own.flatMap((section) => section.blocks).find((block) => block.kind === "text" && !lifted.has(block) && plain(block.text).length > 80);
    const readAloud = own.flatMap((section) => section.blocks).find((block) => block.kind === "boxed");
    const body = [firstWords ? plain(firstWords.text) : "", readAloud ? `Read aloud: ${plain(readAloud.text)}` : ""].filter(Boolean).join("\n\n");
    records.push({
      key: uniqueKey(`beat:${slug(chapter.title)}`),
      kind: "beat",
      name: titleCase(chapter.title).slice(0, 120),
      pages: [chapter.pageStart],
      source: clip(body, SOURCE_MAX),
      check: [],
      include: true,
      from: "book",
      // A chapter opens the storyboard's run of its pages: a heading card.
      data: { beatKind: "setting", body: clip(body, 4_000), order: chapter.pageStart * 1_000 },
    });
  }

  // The cover and the first pages, headings included (a subtitle such as
  // "An adventure for four characters of 3rd level" is set as one).
  const front = sectionsOut
    .filter((section, index) => index < 5 || (index < 14 && section.pageStart <= 7))
    .map((section) => `${section.title}\n${section.text}`).join("\n\n");
  // The opening words, without the quote marks read-aloud text carries.
  const firstText = plain((sectionsOut.find((section) => plain(section.text).length > 200)?.text ?? "").replace(/^> /gm, ""));
  return {
    title,
    system,
    // (Without the places the layout lifted out: "[Stat block: X]".)
    premise: firstText.replace(/\s*\[(?:Stat block|Roll table): [^\]]*\]/g, "").trim().slice(0, 480),
    party: partyOf(front, reading.fileName),
    records,
    sections: sectionsOut,
  };
}

export function buildDraft(reading: Reading, pictures: KeptPicture[]): Draft {
  return finish(draftWork(reading, pictures));
}

// The same, a slice at a time (slices-logic.ts): what the job runs.
export function buildDraftSliced(reading: Reading, pictures: KeptPicture[]): Promise<Draft> {
  return finishSliced(draftWork(reading, pictures));
}

export function buildDraftFromBlocksSliced(blocks: Block[], head: DraftHead): Promise<Draft> {
  return finishSliced(draftFromBlocksWork(blocks, head, []));
}

// Too many lore entries for one workshop: the smallest are folded into the
// entry before them (their neighbour in the book) until the count fits.
function* mergeLore(entries: DraftRecord[], limit: number): Generator<void, DraftRecord[]> {
  const out = [...entries];
  while (out.length > limit) {
    yield;
    let smallest = 1;
    for (let index = 2; index < out.length; index += 1) {
      if (String(out[index].data.body).length < String(out[smallest].data.body).length) smallest = index;
    }
    const into = out[smallest - 1];
    const body = `${String(into.data.body)}\n\n**${out[smallest].name}**\n\n${String(out[smallest].data.body)}`;
    if (body.length > LORE_MAX) {
      // Nothing small enough to fold: the last ones are dropped, and the
      // review says so.
      out.length = limit;
      break;
    }
    into.data = { ...into.data, body };
    into.pages = [...new Set([...into.pages, ...out[smallest].pages])].sort((a, b) => a - b);
    out.splice(smallest, 1);
  }
  return out;
}
