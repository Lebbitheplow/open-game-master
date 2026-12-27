import type { Block } from "./layout-logic.ts";

// Roll tables and keyed areas, the two structures an adventure prints in a
// shape that can be read without a model. Pure.

export type RollEntry = { min: number; max: number; text: string };
export type FoundRollTable = { name: string; die: number; entries: RollEntry[]; page: number; block: Block };

const DIE_HEADER = /^(?:1?d(4|6|8|10|12|20|100)|d%|%)$/i;
const RANGE = /^(\d{1,3})(?:\s*[–—-]\s*(\d{1,3}))?$/;
const plain = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

function rangeOf(cell: string, die: number): { min: number; max: number } | null {
  const value = cell.trim().replace(/[–—]/g, "-");
  // "00" on a d100 is the hundred.
  if (value === "00" && die === 100) return { min: 100, max: 100 };
  const match = RANGE.exec(value);
  if (!match) return null;
  const read = (text: string) => (text === "00" && die === 100 ? 100 : Number(text));
  const min = read(match[1]);
  const max = match[2] ? read(match[2]) : min;
  return min >= 1 && max >= min && max <= 1_000 ? { min, max } : null;
}

// A table block whose first column is a die header ("d6", "d100") and die
// ranges ("1", "2–3", "01–05"), or one with no header whose ranges run from
// 1 up to a die's size. The table's name is the title printed just above it.
export function rollTableOf(block: Block, title: string): FoundRollTable | null {
  const rows = sideBySide(block.rows ?? []);
  if (rows.length < 3) return null;
  let die = 0;
  let body = rows;
  const header = DIE_HEADER.exec(plain(rows[0][0] ?? ""));
  if (header) {
    die = header[1] ? Number(header[1]) : 100;
    body = rows.slice(1);
  }
  const entries: RollEntry[] = [];
  for (const row of body) {
    const range = rangeOf(plain(row[0] ?? ""), die || 100);
    const text = plain(row.slice(1).join(" | "));
    if (!range) {
      // A wrapped row: its words belong to the entry above.
      const last = entries[entries.length - 1];
      const words = plain(row.join(" "));
      if (last && words) last.text = `${last.text} ${words}`.trim();
      continue;
    }
    if (!text) continue;
    entries.push({ ...range, text: text.slice(0, 300) });
  }
  if (entries.length < 3) return null;
  const top = Math.max(...entries.map((entry) => entry.max));
  if (!die) {
    die = [4, 6, 8, 10, 12, 20, 100].find((size) => size >= top) ?? 0;
    // Without a header, the rows must start at 1 and reach the die's size,
    // or this is a level table or a price list.
    if (!die || entries[0].min !== 1 || top !== die) return null;
  }
  const name = plain(title || (header ? plain(rows[0].slice(1).join(" ")) : "")) || `d${die} table`;
  return { name: name.slice(0, 120), die, entries: entries.slice(0, 100), page: block.page, block };
}

// Two short tables printed side by side ("d10 | Damage | d10 | Damage")
// read as one table of twice the rows.
function sideBySide(rows: string[][]): string[][] {
  const head = rows[0] ?? [];
  const half = head.length / 2;
  if (head.length < 4 || head.length % 2 || !DIE_HEADER.test(plain(head[0] ?? "")) || !DIE_HEADER.test(plain(head[half] ?? ""))) return rows;
  const left = rows.map((row) => row.slice(0, half));
  const right = rows.slice(1).map((row) => row.slice(half)).filter((row) => row.some((cell) => cell.trim()));
  return [...left, ...right];
}

// The title above a block: the nearest run-in heading or short bold line
// before it in the same section.
export function titleAbove(blocks: Block[], index: number): string {
  for (let back = index - 1; back >= 0 && back >= index - 3; back -= 1) {
    const block = blocks[back];
    if (block.kind === "heading") return plain(block.text);
    if (block.bold && plain(block.text).length <= 80) return plain(block.text);
    if (block.kind === "text" && plain(block.text).length > 80) break;
  }
  return "";
}

export type FoundArea = {
  key: string;
  name: string;
  // The area's own blocks, title first.
  blocks: Block[];
  page: number;
};

// "1. Entrance", "A3. Guard Post", "K1: Main Bar", "5- Office", "Area 8A:
// Plunder", "Sala 3. La cripta": the keyed areas of a site.
const PLACE = "area|room|location|chamber|zone|site|\\u00e1rea|sala|habitaci\\u00f3n|zona|salle|pi\\u00e8ce|lieu|raum|bereich|ort|stanza|\\u043a\\u043e\\u043c\\u043d\\u0430\\u0442\\u0430|\\u0437\\u043e\\u043d\\u0430|\\u043b\\u043e\\u043a\\u0430\\u0446\\u0438\\u044f|oda|b\\u00f6lge|\\u533a\\u57df|\\u623f\\u95f4";
const KEY = "[A-Z]{0,2}\\d{1,3}[a-zA-Z]?";
const PLACED = new RegExp(`^(?:\\p{L}+ )?(?:${PLACE}) (${KEY})\\s*(?:[.:)]|\\s?[-\\u2013\\u2014])?\\s+(.{2,80}?)[.:]?$`, "iu");
const AREA_TITLE = new RegExp(`^\\(?(${KEY})(?:[.:)]|\\s?[-\\u2013\\u2014])\\s+(.{2,80}?)[.:]?$`);
const AREA_LEAD = new RegExp(`^\\*\\*(${KEY})[.:]\\s+([^*]{2,80}?)[.:]?\\*\\*`);
// "(1) Outdoors. Grass and shrubs.": the key in brackets, the room's name
// its first sentence.
const AREA_BRACKET = new RegExp(`^\\*{0,2}\\((${KEY})\\)\\*{0,2}\\s+([^.]{2,60})\\.`);
// "3. Pool Room - This room is lit by a dim red glow": a room's name at the
// head of its own words, with nothing but capitals to tell it by. The first
// words of a sentence are not a name ("2. The players choose. Then...").
const AREA_RUN = new RegExp(`^(${KEY})[.:]\\s+(\\p{Lu}[\\p{L}'\\u2019]*(?: (?:of|the|and|to|in|de|la|\\p{Lu}[\\p{L}'\\u2019]*)){0,4})\\s*(?:[:.]|\\s[-\\u2013\\u2014])\\s*(?=\\p{Lu})`, "u");

// A site's rooms are lettered too ("A. Guard post", "B. The cave"), but a
// letter alone keys a room only beside others: findAreas asks for a run.
const LETTERED = /^([A-Z])(?:[.)]|\s[-\u2013\u2014])\s+(\p{Lu}.{2,70}?)[.:]?$/u;

export type AreaTitle = { key: string; name: string; placed?: boolean };

// A title as a keyed area's, wherever it was read from. `placed` says the
// book calls it an area or a room in so many words.
export function areaOf(title: string): AreaTitle | null {
  const text = plain(title);
  // A scan's specks read as signs: a name is mostly letters.
  if ((text.match(/[\p{L}\s]/gu) ?? []).length < text.length * 0.7) return null;
  const placed = PLACED.exec(text);
  if (placed) return { key: placed[1], name: placed[2].trim(), placed: true };
  const match = AREA_TITLE.exec(text);
  return match && /\p{L}{2}/u.test(match[2]) ? { key: match[1], name: match[2].trim() } : null;
}

export function areaTitle(block: Block): AreaTitle | null {
  if (block.kind === "heading") {
    const lettered = LETTERED.exec(plain(block.text));
    return areaOf(block.text) ?? (lettered ? { key: lettered[1], name: lettered[2].trim() } : null);
  }
  if (block.kind === "table") return null;
  const text = block.text.trim();
  const lead = AREA_LEAD.exec(text) ?? AREA_BRACKET.exec(text) ?? AREA_RUN.exec(plain(text));
  return lead ? { key: lead[1], name: lead[2].trim() } : null;
}

// How a room is listed: "8A. Plunder", however the book sets its key.
export const areaLabel = (area: { key: string; name: string }, name = area.name): string => `${area.key}. ${name}`.slice(0, 120);

// Lettered titles are rooms when they run in order from the first.
export function inRun<T extends { key: string }>(areas: T[]): T[] {
  const letters = areas.filter((area) => /^[A-Z]$/.test(area.key));
  const runs = letters.length >= 2 && letters.every((area, index) => area.key.charCodeAt(0) === 65 + index);
  return runs ? areas : areas.filter((area) => !/^[A-Z]$/.test(area.key));
}

// The keyed areas in a run of blocks: each from its title to the next.
// Two or more make a keyed site; one alone is a numbered paragraph.
export function findAreas(blocks: Block[]): FoundArea[] {
  const out: FoundArea[] = [];
  let current: FoundArea | null = null;
  for (const block of blocks) {
    const title = areaTitle(block);
    if (title) {
      current = { key: title.key, name: title.name, blocks: [block], page: block.page };
      out.push(current);
      continue;
    }
    if (current && block.kind === "heading" && block.level <= 3) current = null;
    else if (current) current.blocks.push(block);
  }
  const kept = inRun(out);
  return kept.length >= 2 ? kept : [];
}
