import { textKey } from "../language/text-logic.ts";
import { titleCase } from "./book-title-logic.ts";
import { clip, slug, SOURCE_MAX, type DraftRecord, type KeptPicture } from "./draft-logic.ts";
import type { Block } from "./layout-logic.ts";
import { mapName, nameIn } from "./map-name-logic.ts";
import { placeOfMap, roomOfMap, type Place } from "./map-place-logic.ts";
import { gridChecks, mapNamed } from "./picture-turn-logic.ts";
import { sectionText, type Section } from "./sections-logic.ts";
import { fold } from "./title-words-logic.ts";

// A book's pictures as records: maps become battle maps, with their grid
// when one was found and the place they are of, and the rest art, each under
// the section it was printed in. Pure.

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
const CLOSE = 3;
const unique = (numbers: number[]) => numbers.filter((value, index, all) => all.indexOf(value) === index);

// A section's title, or the last line of one that runs over two.
const isTitled = (title: string, line: string) => textKey(plain(title)) === textKey(plain(line)) || textKey(plain(title)).endsWith(` ${textKey(plain(line))}`);

export type DraftedBook = {
  title: string;
  sections: Section[];
  // The records read so far, which the places a map needs are added to.
  records: DraftRecord[];
  // The site each section belongs to.
  siteOfSection: Map<number, string>;
  lifted: Map<Block, string>;
  uniqueKey: (key: string) => string;
};

export function* pictureRecords(pictures: KeptPicture[], book: DraftedBook): Generator<void, void> {
  const { sections, records, siteOfSection, title } = book;
  const sectionAt = (page: number): Section | undefined =>
    [...sections].reverse().find((section) => section.id !== 0 && section.pageStart <= page && section.pageEnd >= page) ?? sections.find((section) => section.pageStart <= page);
  const siteAt = (section: Section | undefined) => (section ? (siteOfSection.get(section.id) ?? siteOfSection.get(section.parent ?? -1)) : undefined);
  const places = (): Place[] =>
    records
      .filter((record) => record.kind === "location")
      .map((record) => ({ key: record.key, name: record.name, partOf: String(record.data.partOf ?? ""), page: record.pages[0] ?? 0, areaKey: String(record.data.areaKey ?? ""), text: String(record.data.layoutDescription ?? "") }));
  // A site a map is printed by: one whose rooms are pages away is another's.
  const closeTo = (site: string | undefined, page: number) => {
    const whole = records.find((record) => record.key === site);
    if (!whole) return undefined;
    const pages = [whole, ...records.filter((record) => record.data.site === site && record.kind === "location")].flatMap((record) => record.pages);
    return pages.some((at) => Math.abs(at - page) <= CLOSE) ? site : undefined;
  };
  const mapped = new Set<string>();
  for (const picture of pictures) {
    yield;
    if (picture.kind === "backdrop") continue;
    const section = sectionAt(picture.page);
    const near = plain(picture.near).slice(0, 100);
    if (picture.kind === "art") {
      records.push({
        key: book.uniqueKey(`art:${picture.id}`),
        kind: "art",
        name: (near || `Illustration, page ${picture.page}`).slice(0, 120),
        pages: [picture.page],
        source: near,
        check: [],
        include: true,
        from: "book",
        // What it would need as a map, should the GM say it is one
        // (picture-turn-logic.ts).
        data: { picture: picture.id, section: section?.id ?? 0, grid: picture.grid, keys: picture.keys, width: picture.width, height: picture.height, site: siteAt(section) ?? "" },
      });
      continue;
    }
    const caption = plain(picture.near).slice(0, 1_000);
    const own = picture.title ? sections.find((entry) => isTitled(entry.title, picture.title!) && entry.pageStart <= picture.page && entry.pageEnd >= picture.page) : undefined;
    const called = titleCase(picture.squares ? (own?.title ?? nameIn(picture.title ?? "")) : (picture.title ?? "")).slice(0, 110);
    // Its name says what it is of before the page it is on does: a map at the
    // back of the book is nowhere near its place. "Appendix Mission 2: Map"
    // is no name, and still says which.
    const named = placeOfMap(called || near.slice(0, 60), places());
    // Failing a name of its own, its place's, or the part of the book it is
    // printed in.
    const place = named ? records.find((record) => record.key === named.key)?.name : "";
    const name = called || titleCase(place || (section?.id ? nameIn(section.title) : "") || title).slice(0, 110);
    let site = named?.key ?? closeTo(siteAt(own ?? section), picture.page);
    if (!named?.rooms && site && mapped.has(site)) site = roomOfMap(site, picture.page, picture.keys.map(({ key }) => key), places()) ?? site;
    // A map under a name of its own, that the book tells of and keys no
    // rooms on, is that place's.
    if (!named && called && (picture.named || (own && picture.squares))) site = toldPlace(called, own, picture, book) ?? site;
    if (site && !named?.rooms) mapped.add(site);
    records.push({
      key: book.uniqueKey(`map:${slug(name)}`),
      kind: "map",
      name: mapNamed(name),
      pages: [picture.page],
      source: picture.squares ? caption : near,
      check: gridChecks(picture.grid),
      include: true,
      from: "book",
      data: {
        picture: picture.id,
        section: (own ?? section)?.id ?? 0,
        grid: picture.grid,
        keys: picture.keys,
        width: picture.width,
        height: picture.height,
        site: site ?? "",
        ...(named?.rooms ? { rooms: named.rooms } : {}),
        ...(picture.squares ? { caption } : {}),
      },
    });
  }
}

// What a map says it is the map of: "Map of the Old Mill", "Carte de la
// Halte".
const OF_IT = /^(?:the )?(?:map|carte|mapa|karte|plan)s? (?:of|de|du|del|des|von|der) (?:the |la |le |les |los |las |der |dem |den )?(?=\S)|\s+map$/iu;
const MOST_TOLD = 4;
const bare = (name: string) => fold(name).replace(/^(?:the|an?|la|le|les|el|los|las|der|die|das) (?=\S)/, "");

// A place made for a map the book names and speaks of: from the part of the
// book that has its name, or else the paragraphs that say it.
function toldPlace(called: string, own: Section | undefined, picture: KeptPicture, book: DraftedBook): string | null {
  const name = mapName(called).replace(OF_IT, "");
  const wanted = bare(name);
  if (wanted.length < 5 || wanted === bare(book.title) || name.split(" ").length > 7) return null;
  const words = (section: Section) => sectionText(section, book.lifted);
  const section = picture.squares && own ? own : book.sections.find((entry) => entry.id !== 0 && bare(entry.title) === wanted && plain(words(entry)).length > 40);
  let text = section ? words(section) : "";
  let pages = section ? [section.pageStart, section.pageEnd] : [];
  if (!section) {
    // One word alone ("Barrow") is any barrow the book speaks of.
    if (!wanted.includes(" ") && !picture.named) return null;
    const telling = book.sections.flatMap((entry) =>
      words(entry)
        .split("\n\n")
        .filter((paragraph) => plain(paragraph).length > 40 && ` ${fold(paragraph)} `.includes(` ${wanted} `))
        .map((paragraph) => ({ paragraph, page: entry.pageStart })),
    );
    if (!telling.length) return null;
    text = telling.slice(0, MOST_TOLD).map(({ paragraph }) => paragraph).join("\n\n");
    pages = telling.slice(0, MOST_TOLD).map(({ page }) => page);
  }
  const key = book.uniqueKey(`location:${slug(name)}`);
  if (section && !book.siteOfSection.has(section.id)) book.siteOfSection.set(section.id, key);
  book.records.push({
    key,
    kind: "location",
    name: titleCase(name).replace(/^\p{Ll}/u, (letter) => letter.toUpperCase()).slice(0, 120),
    pages: unique(pages),
    source: clip(text, SOURCE_MAX),
    check: [],
    include: true,
    from: "book",
    data: { layoutDescription: clip(text, 8_000), partOf: "", connections: [] },
  });
  return key;
}
