import { FEW, isTitleLine, saysMap, type BookPage } from "./map-page-logic.ts";
import type { Picture } from "./reading.ts";
import { readsAsProse, type PrintedLine } from "./runs-logic.ts";

// What a map is called, from the words the book prints by it. A line of the
// text beside it, the licence at the page's foot and the monster table under
// it are no names, however near. Pure.

// "Appendix B: Map of the mill" is the map of the mill, and "Annexe 5 :
// Cuisine" the kitchen's; "Appendix A: Maps" names no map at all.
const APPENDIX = /^(?:appendix|annexe?|ap[e\u00e9]ndice|anexo|anhang|appendice|ek|\u043f\u0440\u0438\u043b\u043e\u0436\u0435\u043d\u0438\u0435)\s*(?:[A-Z]|\d{1,2}|[IVX]{1,4})?\s*[:.\u2013\u2014-]\s*/iu;
const ONLY_MAPS = /^(?:maps?|cartes?|mapas?|karten?|mappe|haritalar|\u043a\u0430\u0440\u0442\u044b|\u5730\u56fe)[.:]?$/iu;
export function mapName(title: string): string {
  const own = title.replace(APPENDIX, "").trim();
  // "Mapa. Sendero en el bosque": the word, and then the name.
  const named = own.replace(/^(?:maps?|cartes?|mapas?|karten?)\s*[.:]\s+(?=\p{L})/iu, "").trim();
  return ONLY_MAPS.test(named) || /^(?:appendix|annexe?|ap[e\u00e9]ndice|anhang)\b/iu.test(named) ? "" : named;
}

// Words, not what a scan's text layer makes of a drawing.
export const readable = (title: string) => (title.match(/\p{L}/gu)?.length ?? 0) >= Math.max(3, title.replace(/\s/g, "").length * 0.6);

// Who drew it, and what it is, printed after its name: "The Sunless Hollow
// by Someone", "Goblin Hall - an adventure for low levels".
const AFTER = /\s*(?:[-\u2013\u2014,|]\s*)?\(?\b(?:by|von|par|por)\s+\p{Lu}.*$|\s+[-\u2013\u2014]\s+an?\s(?:\S+\s)?(?:adventure|dungeon|scenario|one)\b.*$/iu;
// A table's heading, a scale, a level's bare number.
const TABLE = /(?<![\p{L}\d])\d*d\d+(?!\p{L})|\btables?\b|\(roll|^(?:random|wandering)\b.*\b(?:encounters?|monsters?|doors?|treasures?)\b|^(?:room|area|encounter)s? (?:keys?|descriptions?|information|notes)\b|^(?:map )?(?:key|legend|scale|notes?|credits?|background|introduction)\b\W*$/iu;
const BYLINE = /^(?:(?:created|written|designed|drawn|map|art|cartography) )?(?:by|von|par|por)\b/iu;
// It breaks off: the line goes on under it.
const BROKEN = /[,;:&\u2013\u2014-]$|(?:^|\s)(?:the|an?|and|or|of|to|in|on|at|as|with|from|for|by|near|is|are|was|has|que|de|del|la|el|los|las|y|con|en|est\u00e1n?|le|les|du|des|et|un|une|dans|der|die|das|den|dem|und|mit|im|ein|eine)$/iu;

// A line that goes on from the one over it, a room of a key ("1898 gold",
// "*10 - Dragon", "B: Lucky", "Room #2"), what a line on the map stands for
// ("Black line: bulkhead"), an aside.
const NO_NAME = /^(?!\d(?:st|nd|rd|th) )(?:\P{L}*\p{Ll}|[\p{P}\p{S}\s]*\d)|^\(|^\p{L}\s?[:.)]\s|^(?:room|area)s? ?#?\d|^(?:treasure|traps?|monsters?)\s?:|:\s+\p{Ll}/u;

// The name in a line, or nothing when it has none.
export function nameIn(line: string): string {
  const said = line.replace(/\s*\b(?:https?|www)\b.*$/i, "");
  const name = mapName(said).replace(AFTER, "").replace(/\s*[([][^)\]]*$/, "").trim();
  if (!readable(name) || readsAsProse(said) || BYLINE.test(said) || TABLE.test(name) || BROKEN.test(name)) return "";
  if (NO_NAME.test(name) || name.split(/\s+/).length > 10 || /\p{L}{26}/u.test(name)) return "";
  // A title set twice, once for its shadow.
  const half = name.slice(0, name.length / 2).trim();
  return half.length > 4 && name === `${half} ${half}` ? half : name;
}

const near = (line: PrintedLine, picture: Pick<Picture, "x" | "w">) => line.right >= picture.x - 10 && line.x <= picture.x + picture.w + 10;

// The lines of a paragraph set at one distance: how many go on from this one,
// up or down the page.
function follow(lines: PrintedLine[], line: PrintedLine, away: 1 | -1, most: number): number {
  let last = line;
  let count = 0;
  while (count < most) {
    const next = lines
      .filter((other) => (other.y - last.y) * away > 1 && (other.y - last.y) * away <= last.size * 1.7 && Math.abs(other.size - last.size) < 1 && other.right > last.x && other.x < last.right)
      .sort((a, b) => (a.y - b.y) * away)[0];
    if (!next) break;
    last = next;
    count += 1;
  }
  return count;
}

// The words printed just under or over a picture, line by line. A line of a
// paragraph (two more follow it, away from the picture) is not a caption.
export function captionLines(page: BookPage, picture: Picture, ofMap: (words: string) => boolean): string[] {
  const bottom = picture.y + picture.h;
  const others = page.page.pictures;
  return page.lines
    .filter((line) => {
      const under = line.y >= bottom && line.y <= bottom + 30;
      const over = line.y <= picture.y && line.y >= picture.y - 24;
      if (!under && !over) return false;
      const squares = ofMap(line.text);
      // A map's scale is often set from the page's edge, under a narrower map.
      if (!near(line, picture)) return squares && !others.some((other) => near(line, other));
      return squares || follow(page.lines, line, under ? 1 : -1, 2) < 2;
    })
    .map((line) => line.text);
}

// The headings a picture stands under, the nearest first: lines over it set
// larger than the book's words.
export function headingsOver(page: BookPage, picture: Picture, body: number): string[] {
  // Where a page is all picture, the few words on it are its titles.
  // A picture of the whole page has its title on it.
  const from = picture.h >= page.page.h * 0.9 ? page.page.h * 0.25 : picture.y + 2;
  const over = page.lines
    .filter((line) => line.y <= from && /\p{L}{3}/u.test(line.text) && (isTitleLine(line, body) || (page.letters < FEW && line.text.length <= 60 && !readsAsProse(line.text))))
    // Three lines or more at one distance are a paragraph, set large or not.
    .filter((line) => follow(page.lines, line, 1, 2) + follow(page.lines, line, -1, 2) < 2 || saysMap(line.text))
    .sort((a, b) => b.y - a.y);
  return [...over.filter((line) => near(line, picture)), ...over.filter((line) => !near(line, picture))].map((line) => line.text.slice(0, 140));
}

// The biggest words on a page: what a one-page adventure is called.
export const pageTitles = (page: BookPage): string[] =>
  [...page.lines]
    .filter((line) => /\p{L}{3}/u.test(line.text) && line.text.length <= 80)
    .sort((a, b) => b.size - a.size)
    .slice(0, 4)
    .map((line) => line.text);
