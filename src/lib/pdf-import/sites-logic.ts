import { titleCase } from "./book-title-logic.ts";
import type { Block } from "./layout-logic.ts";
import { sectionText, type Section } from "./sections-logic.ts";
import { areaTitle, findAreas, inRun, type AreaTitle } from "./tables-logic.ts";
import { ABOUT, fold } from "./title-words-logic.ts";

// The keyed sites of a book: a place and its numbered rooms, wherever the
// book prints the rooms' titles. Pure.

export type SiteArea = AreaTitle & { blocks: Block[]; page: number; section: number };
export type Site = { name: string; section: Section; areas: SiteArea[]; sections: number[]; own: Block[] };

const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

// Numbered paragraphs are rooms only when they read like rooms (walls,
// doors, feet across), the book calls them areas, or a map is printed
// beside them; otherwise they are a numbered list of steps.
const ROOM_WORDS =
  /(?<!\p{L})(?:room|chamber|hall|corridor|passage|tunnel|doors?|walls?|ceiling|floor|stairs|feet|ft\.|north|south|east|west|cave|cavern|alcove|vault|cell|den|sala|cueva|puerta|pasillo|pared(?:es)?|techo|suelo|t\u00fanel|salle|grotte|porte|couloir|murs?|plafond|h\u00f6hle|raum|t\u00fcr|gang|w\u00e4nde?|decke|\u043a\u043e\u043c\u043d\u0430\u0442\u0430|\u0434\u0432\u0435\u0440\u044c|\u0441\u0442\u0435\u043d[\u0430\u044b]|\u043f\u0435\u0449\u0435\u0440\u0430|oda|ma\u011fara|kap\u0131|duvar)(?!\p{L})/iu;
const KEYED = /^(?:keyed |numbered )?(?:areas?|rooms?|locations?|dungeon key|key to)\b/i;

export type MapAt = { page: number };

function looksLikeSite(areas: SiteArea[], texts: string[], maps: MapAt[], section: Section): boolean {
  if (areas.some((area) => area.placed) || KEYED.test(section.title)) return true;
  if (maps.some((map) => map.page >= section.pageStart - 1 && map.page <= section.pageEnd + 1)) return true;
  const roomy = texts.filter((text) => ROOM_WORDS.test(text)).length;
  return roomy >= Math.max(2, Math.ceil(texts.length / 2));
}

// The rooms titled inside one section's own words, though it may hold only
// one of them.
function runIn(section: Section): SiteArea[] {
  const many = findAreas(section.blocks);
  if (many.length) return many.map((area) => ({ ...area, placed: many.some((other) => other.key === area.key && areaTitle(other.blocks[0])?.placed), section: -1 }));
  const at = section.blocks.findIndex((block) => areaTitle(block)?.placed);
  if (at < 0) return [];
  const end = section.blocks.findIndex((block, index) => index > at && block.kind === "heading" && block.level <= 3);
  return [{ ...areaTitle(section.blocks[at])!, blocks: section.blocks.slice(at, end < 0 ? undefined : end), page: section.blocks[at].page, section: -1 }];
}

export function findSites(sections: Section[], maps: MapAt[], bookName: string, lifted: Map<Block, string>): Site[] {
  const childrenOf = new Map<number, Section[]>();
  for (const child of sections) if (child.parent !== null) childrenOf.set(child.parent, [...(childrenOf.get(child.parent) ?? []), child]);
  const found: Site[] = [];
  const lone: Site[] = [];
  for (const section of sections) {
    // A room's key is a heading of its own (each room then a section under
    // the site's) or a run-in title inside the site's text; both count.
    const children = (childrenOf.get(section.id) ?? []).flatMap((child) => {
      const title = child.heading ? areaTitle(child.heading) : null;
      return title ? [{ ...title, blocks: [child.heading!, ...child.blocks], page: child.pageStart, section: child.id }] : [];
    });
    const areas = inRun([...children, ...runIn(section)]);
    if (!areas.length) continue;
    // The site is its section; rooms keyed in the book's opening pages, with
    // no section of their own, are under the run-in title above them
    // ("Rooms and Locations") or else the book itself.
    const first = section.blocks.indexOf(areas[0].blocks[0]);
    const above = first > 0 ? section.blocks.slice(0, first).reverse().find((block) => block.kind === "heading") : undefined;
    const name = titleCase(section.id !== 0 && !ABOUT.test(fold(section.title)) ? section.title : above ? plain(above.text) : bookName);
    const keyed = new Set(areas.flatMap((area) => area.blocks));
    const own = section.blocks.filter((block) => !areaTitle(block) || !keyed.has(block));
    const site = { name, section, areas, sections: [section.id, ...areas.map((area) => area.section).filter((id) => id >= 0)], own };
    if (areas.length < 2) {
      if (areas[0].placed) lone.push(site);
      continue;
    }
    if (looksLikeSite(areas, areas.map((area) => sectionText({ ...section, blocks: area.blocks }, lifted)), maps, section)) found.push(site);
  }
  return joinSites(found, lone, bookName);
}

// One dungeon told over several chapters: "Area 4" alone in one, 5 and 6 in
// the next. Its numbers run on, so its rooms are one site's, named for the
// book, not a site to a chapter.
function joinSites(found: Site[], lone: Site[], bookName: string): Site[] {
  const all = [...found, ...lone].sort((a, b) => a.section.id - b.section.id);
  const placed = all.filter((site) => site.areas.every((area) => area.placed));
  const keys = placed.flatMap((site) => site.areas.map((area) => area.key.toUpperCase()));
  if (!lone.length || placed.length < 2 || new Set(keys).size !== keys.length) return found;
  const joined: Site = {
    name: titleCase(bookName),
    section: placed[0].section,
    areas: placed.flatMap((site) => site.areas),
    sections: placed.flatMap((site) => site.sections),
    own: [],
  };
  return [...found.filter((site) => !placed.includes(site)), joined];
}
