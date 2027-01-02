import { BEAT_LABELS, type BeatKind } from "../workshop/board.ts";
import { frameBand } from "./book-look-logic.ts";
import type { Op } from "./book-flow.ts";
import { textKey } from "../language/text-logic.ts";
import { breakLines, type RGB } from "./book-type.ts";
import type { AdventureBook, BookClock, BookClue, BookFight, BookLead, BookPlace, BookScene } from "./book-model.ts";
import { BODY, corners, heading, INK, labelled, LEADING, lozenge, MUTED, ornamentRule, pageOf, PARCHMENT, picture, pictureNeeds, prose, sidebar, span, type Writer } from "./book-style.ts";

// The front of the adventure book and its story: the cover, the contents,
// the introduction and the numbered scenes. The appendices are in
// book-appendix.ts.

const CREAM: RGB = [0.98, 0.95, 0.86];
// The cover's own metal, which shows on any theme's dark ground.
const BRASS: RGB = [0.85, 0.7, 0.4];
const COVER_BAND = 25;

// How far down a chapter's first page its scenery reaches, and where the
// title starts, over the part that has faded into the paper.
export const OPENING_HEIGHT = 158;
const OPENING_TITLE = 122;

// Centered lines drawn straight onto the page, for the cover.
function centered(w: Writer, text: string, font: "display" | "displayBold" | "italic" | "serif", size: number, top: number, color: RGB, maxLines = 4): number {
  const g = w.flow.geometry;
  const width = g.width - 2 * 64;
  const lines = breakLines(w.flow.faces, [span(text, font, size, color)], { width, align: "center" }).slice(0, maxLines);
  let y = top;
  for (const line of lines) {
    y -= size * 1.18;
    for (const piece of line.pieces) {
      // A soft shadow first, so the words hold on a bright painting.
      w.flow.op({ k: "text", x: 64 + piece.x + size * 0.04, y: y - size * 0.04, text: piece.text, font: piece.font, size: piece.size, color: [0, 0, 0], opacity: 0.6 });
      w.flow.op({ k: "text", x: 64 + piece.x, y, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
    }
  }
  return y;
}

// Shade over a painted cover, at the top and the foot, deep behind the words
// and fading out past them, so they read on any picture. The bands lie on top
// of each other, each to its own depth: bands laid side by side would show a
// seam at every edge.
export function coverShade(page: { width: number; height: number }, top: number, foot: number): Op[] {
  const STEPS = 48;
  const FADE = 130;
  const depth = (step: number) => 0.72 * (1 - step / STEPS) ** 2 * (1 + (2 * step) / STEPS);
  return [top, foot].flatMap((solid, end) =>
    Array.from({ length: STEPS }, (_, step): Op => {
      const h = Math.min(page.height, solid + (FADE * step) / (STEPS - 1));
      // What this band adds to those that reach further.
      const opacity = 1 - (1 - depth(step)) / (1 - depth(step + 1));
      return { k: "rect", x: 0, y: end ? 0 : page.height - h, w: page.width, h, fill: [0.06, 0.04, 0.03], opacity };
    }),
  );
}

export function partyLine(w: Writer, book: AdventureBook): string {
  if (book.form === "collection") return w.t("A homebrew collection");
  return book.party.size === 1
    ? w.t("An adventure for one character of level {level}", { level: book.party.level })
    : w.t("An adventure for {size} characters of level {level}", { size: book.party.size, level: book.party.level });
}

export function writeCover(w: Writer, book: AdventureBook): void {
  const flow = w.flow;
  const g = flow.geometry;
  const art = w.look.art;
  flow.newPage("cover");
  const painted = Boolean(book.cover && flow.imageSize(book.cover));
  if (painted) {
    flow.op({ k: "image", src: book.cover, x: 0, y: 0, w: g.width, h: g.height, fit: "cover" });
  } else {
    // Bound in the theme: its material under a shade the title reads on, or
    // its own colour, dark.
    flow.op({ k: "rect", x: 0, y: 0, w: g.width, h: g.height, fill: w.look.title.map((part) => part * 0.44) as RGB });
    if (art.texture) {
      flow.op({ k: "image", src: art.texture, x: 0, y: 0, w: g.width, h: g.height, fit: "cover" });
      flow.op({ k: "rect", x: 0, y: 0, w: g.width, h: g.height, fill: [0.05, 0.03, 0.04], opacity: 0.5 });
    }
  }
  if (art.frame) {
    flow.op({ k: "frame", src: art.frame.src, x: 0, y: 0, w: g.width, h: g.height, band: frameBand(COVER_BAND, art.frame.slice), slice: art.frame.slice });
    corners(w, art.coverCorner, art.coverCornerLower, 6, 118);
  } else {
    // A thin gold frame inside the trim.
    flow.op({ k: "rect", x: 22, y: 22, w: g.width - 44, h: g.height - 44, stroke: w.look.rule, width: 1.2 });
    flow.op({ k: "rect", x: 27, y: 27, w: g.width - 54, h: g.height - 54, stroke: w.look.rule, width: 0.5 });
  }
  let size = 46;
  while (size > 24 && breakLines(flow.faces, [span(book.title, "displayBold", size, CREAM)], { width: g.width - 128 }).length > 3) size -= 2;
  let y = centered(w, book.title, "displayBold", size, g.height - 96, CREAM, 3);
  ornamentRule(w, g.width / 2 - 90, y - 18, 180, { at: "middle", weight: 1.1, color: BRASS });
  if (book.blurb) y = centered(w, book.blurb, "italic", 13, y - 28, CREAM, 3);
  // Behind the frame and the words, now that the title's length is known.
  if (painted) flow.page.ops.splice(1, 0, ...coverShade(g, g.height - y + 12, 150));
  // With no cover of its own, a window on the theme's scenery.
  if (!painted && art.panel && flow.imageSize(art.panel)) {
    const window = { w: g.width - 2 * 58, h: 206 };
    const foot = Math.min(y - 34 - window.h, g.height * 0.32);
    const box = { x: 58, y: Math.max(foot, 170), ...window };
    flow.op({ k: "image", src: art.panel, ...box, fit: "cover" });
    flow.op({ k: "rect", ...box, stroke: BRASS, width: 2 });
    flow.op({ k: "rect", x: box.x - 5, y: box.y - 5, w: box.w + 10, h: box.h + 10, stroke: BRASS, width: 0.6 });
    for (const x of [box.x - 5, box.x + box.w + 5]) for (const at of [box.y - 5, box.y + box.h + 5]) lozenge(w, x, at, 4, BRASS);
  }
  let foot = art.mark ? 104 : 92;
  if (book.author) {
    centered(w, w.t("by {author}", { author: book.author }), "italic", 12, foot, CREAM, 1);
    foot += 22;
  }
  centered(w, partyLine(w, book), "display", 11.5, foot + 18, CREAM, 2);
  // The maker's mark, small at the foot of the cover, inside the frame.
  if (art.mark) flow.op({ k: "image", src: art.mark, x: g.width / 2 - 11, y: 60, w: 22, h: 22, fit: "contain" });
  centered(w, w.t("Made with Open Game Master"), "display", 9, 56, [0.93, 0.83, 0.58], 1);
}

// Opens a chapter at the top of a page: its kicker, its title, a picture
// across both columns when it has one, and its place in the contents.
export function chapter(w: Writer, id: string, title: string, options: { kicker?: string; art?: string } = {}): void {
  const flow = w.flow;
  const fresh = flow.page && flow.page.kind === "body" && !flow.page.ops.length && flow.col === 0;
  w.onChapterEnd?.();
  flow.head = title;
  if (!fresh) flow.newPage();
  flow.page.head = title;
  // The scenery bleeds off the top of the page, under the title.
  const bands = w.look.art.bands ?? [];
  const band = bands.length ? bands[flow.pages.filter((page) => page.opening).length % bands.length] : "";
  if (band) {
    const g = flow.geometry;
    flow.page.opening = true;
    flow.under({ k: "image", src: band, x: 0, y: g.height - OPENING_HEIGHT, w: g.width, h: OPENING_HEIGHT, fit: "cover" });
    flow.advance(OPENING_TITLE - g.top);
  }
  flow.anchor(id);
  w.contents.push({ id, title, level: 1 });
  const art = options.art && flow.imageSize(options.art) ? options.art : "";
  const artHeight = art ? Math.min(210, flow.fullWidth() * 0.42) : 0;
  const titleLines = breakLines(flow.faces, [span(title, "displayBold", 26, w.look.title)], { width: flow.fullWidth() });
  // The kicker would stand on the scenery, where small capitals are lost.
  const kicker = band ? "" : options.kicker;
  const height = artHeight + (artHeight ? 14 : 0) + (kicker ? 16 : 0) + titleLines.length * 30 + 22;
  const at = flow.wide(height);
  let y = at.y;
  if (art) {
    flow.op({ k: "image", src: art, x: at.x, y: y - artHeight, w: at.w, h: artHeight, fit: "cover" });
    flow.op({ k: "rect", x: at.x, y: y - artHeight, w: at.w, h: artHeight, stroke: w.look.rule, width: 0.8 });
    y -= artHeight + 14;
  }
  if (kicker) {
    y -= 11;
    flow.op({ k: "text", x: at.x, y, text: kicker.toUpperCase(), font: "display", size: 9, color: w.look.label });
    y -= 5;
  }
  for (const line of titleLines) {
    y -= 28;
    for (const piece of line.pieces) flow.op({ k: "text", x: at.x + piece.x, y, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
    y -= 2;
  }
  ornamentRule(w, at.x, y - 9, at.w, { at: "middle", weight: 1.1 });
}

// The contents, from where the last pass put each chapter and scene.
export function writeContents(w: Writer, previous: Writer["contents"]): void {
  chapter(w, "contents", w.t("Contents"));
  w.contents.pop();
  for (const entry of previous) {
    const page = w.refs.get(entry.id);
    const main = entry.level === 1;
    if (main) w.flow.stop();
    const size = main ? 11 : BODY;
    const leading = main ? 17 : LEADING;
    const number = page === undefined ? "" : String(page + 1);
    const indent = main ? 0 : 12;
    const numberWidth = w.flow.faces.serif.widthOf(number, size);
    const lines = w.flow.text([span(entry.title, main ? "displayBold" : "serif", size, main ? w.look.title : INK)], leading, {
      indent,
      align: "left",
      narrow: { count: 99, width: w.flow.width - indent - numberWidth - 14 },
      keep: 1,
    });
    // The page number at the column's right edge, on the entry's last line,
    // with dots leading to it.
    const last = w.flow.page.ops.filter((op) => op.k === "text").at(-1);
    if (last && last.k === "text" && lines.length) {
      const end = last.x + w.flow.faces[last.font]!.widthOf(last.text, last.size) + 4;
      const right = w.flow.x + w.flow.width;
      const dotWidth = w.flow.faces.serif.widthOf(". ", size);
      const dots = Math.max(0, Math.floor((right - numberWidth - 4 - end) / dotWidth));
      if (dots > 1) w.flow.op({ k: "text", x: right - numberWidth - 4 - dots * dotWidth, y: last.y, text: ". ".repeat(dots), font: "serif", size, color: MUTED });
      w.flow.op({ k: "text", x: right - numberWidth, y: last.y, text: number, font: "serif", size, color: INK });
    }
    if (main) w.flow.advance(2);
  }
}

function leadText(w: Writer, lead: BookLead): string {
  const scene = `${lead.to}. ${lead.title}`;
  const page = pageOf(w, `scene:${lead.to}`);
  const target = page ? `${scene} (${page})` : scene;
  if (lead.kind === "choice") return lead.label ? w.t("If {condition}: {scene}", { condition: lead.label, scene: target }) : w.t("Or: {scene}", { scene: target });
  if (lead.kind === "optional") return lead.label ? w.t("Only if {condition}: {scene}", { condition: lead.label, scene: target }) : w.t("Perhaps: {scene}", { scene: target });
  return w.t("Then: {scene}", { scene: target });
}

function leads(w: Writer, list: BookLead[]): void {
  if (!list.length) return;
  w.flow.advance(2);
  for (const lead of list) {
    w.flow.text([span("→ ", "bold", BODY, w.look.title), span(leadText(w, lead), "italic", BODY, INK)], LEADING, { align: "left", keep: 1 });
  }
  w.flow.advance(4);
}

const DIFFICULTY: Record<string, string> = {
  trivial: "Trivial",
  easy: "Easy",
  medium: "Medium",
  hard: "Hard",
  deadly: "Deadly",
  beyond_deadly: "Beyond deadly",
};

export function fightBox(w: Writer, fight: BookFight, book: AdventureBook): void {
  sidebar(w, fight.name || w.t("The fight"), () => {
    const roster = fight.roster
      .map((row) => {
        const page = pageOf(w, `creature:${textKey(row.name)}`);
        return `${row.count > 1 ? `${row.count} × ` : ""}${row.name}${page ? ` (${page})` : ""}`;
      })
      .join(", ");
    labelled(w, w.t("Creatures:"), roster);
    if (fight.difficulty) {
      labelled(
        w,
        w.t("Difficulty:"),
        w.t("{difficulty} for {party} ({xp} XP)", {
          difficulty: w.t(DIFFICULTY[fight.difficulty] ?? fight.difficulty, { context: "fight.difficulty" }),
          party: book.party.size === 1 ? w.t("one character of level {level}", { level: book.party.level }) : w.t("{size} characters of level {level}", { size: book.party.size, level: book.party.level }),
          xp: fight.xp.toLocaleString(w.locale),
        }),
      );
    }
    labelled(w, w.t("Battlefield:"), fight.battlefield);
    if (fight.notes.trim()) {
      w.flow.advance(1);
      prose(w, fight.notes, { after: 2 });
    }
    picture(w, fight.map, { maxHeight: 200, caption: fight.name });
  });
}

// What only the GM knows of a place, a person, a faction or a lore entry.
export function truthLine(w: Writer, truth: string): void {
  if (!truth.trim()) return;
  // One paragraph runs on from its label; a longer truth keeps its shape.
  if (!/\n/.test(truth.trim())) return labelled(w, w.t("The truth, for the GM:"), truth);
  w.flow.text([span(w.t("The truth, for the GM:"), "bold", BODY)], LEADING, { align: "left", keep: 2 });
  prose(w, truth);
}

export function placeBlock(w: Writer, place: BookPlace, level: 2 | 3 = 3): void {
  const looks = { maxHeight: 180 };
  const map = { maxHeight: 210, caption: place.name };
  const below = pictureNeeds(w, place.picture, looks) || pictureNeeds(w, place.map, map);
  heading(w, place.name, { level, under: below && below + (place.partOf ? 14 : 3) });
  if (place.partOf) w.flow.text([span(w.t("Part of {place}", { place: place.partOf }), "italic", 8.5, MUTED)], 11, { align: "left", keep: 1 });
  picture(w, place.picture, looks);
  picture(w, place.map, map);
  prose(w, place.description);
  truthLine(w, place.truth);
  if (place.connections.length) labelled(w, w.t("Leads to:"), place.connections.join(", "));
}

// "Find the ring in the well (The Old Mill)": the ways to a secret.
export function clueList(w: Writer, title: string, clues: BookClue[]): void {
  if (!clues.length) return;
  if (title) w.flow.text([span(title, "bold", BODY)], LEADING, { align: "left", keep: 2 });
  prose(w, clues.map((clue) => `- ${clue.text.replace(/\s*\n\s*/g, " ")}${clue.where ? ` (${clue.where})` : ""}`).join("\n"));
}

const PACE: Record<BookClock["pace"], string> = {
  day: "It moves on with every day that passes.",
  week: "It moves on with every week that passes.",
  manual: "It moves on when the GM says so.",
};

// A clock as a row of boxes to tick at the table, the filled ones shaded.
export function clockBlock(w: Writer, clock: BookClock): void {
  heading(w, clock.name, { level: 3 });
  if (clock.about) w.flow.text([span(clock.about, "italic", 8.8, MUTED)], 11.5, { align: "left", keep: 1 });
  const size = Math.min(12, (w.flow.width - 4) / clock.segments - 3);
  w.flow.need(size + LEADING * 2);
  for (let index = 0; index < clock.segments; index += 1) {
    w.flow.op({ k: "rect", x: w.flow.x + 1 + index * (size + 3), y: w.flow.y - size - 2, w: size, h: size, ...(index < clock.filled ? { fill: w.look.title } : {}), stroke: w.look.title, width: 0.9 });
  }
  w.flow.advance(size + 7);
  labelled(w, w.t("When it fills:"), clock.fills);
  prose(w, w.t(PACE[clock.pace]), { size: 8.8, italic: true });
}

function sceneBody(w: Writer, scene: BookScene, book: AdventureBook): void {
  labelled(w, w.t("Where:"), scene.place ? "" : scene.where);
  labelled(w, w.t("Who:"), scene.who);
  picture(w, scene.map, { maxHeight: 220, caption: scene.title });
  prose(w, scene.body);
  clueList(w, w.t("Clues that lead here:"), scene.clues);
  if (scene.place) placeBlock(w, scene.place);
  if (scene.fight) fightBox(w, scene.fight, book);
  leads(w, scene.leads);
}

export function writeScene(w: Writer, scene: BookScene, book: AdventureBook): void {
  const id = `scene:${scene.number}`;
  heading(w, `${scene.number}. ${scene.title}`, { anchor: id, contents: true });
  const label = BEAT_LABELS[scene.kind as BeatKind];
  if (label) {
    w.flow.text([span(w.t(label).toUpperCase(), "display", 8, w.look.label)], 11, { align: "left", keep: 1 });
    w.flow.advance(2);
  }
  if (scene.kind === "secret") {
    sidebar(w, w.t("For the GM only"), () => sceneBody(w, scene, book), PARCHMENT);
    return;
  }
  sceneBody(w, scene, book);
}

export function writeIntroduction(w: Writer, book: AdventureBook): void {
  chapter(w, "introduction", w.t("Introduction"), { kicker: book.title });
  if (book.premise.trim()) {
    prose(w, book.premise, { size: 10.6, italic: true, after: 6, dropCap: true });
  }
  sidebar(w, w.t("Running this adventure"), () => {
    prose(w, `${partyLine(w, book)}.`, { after: 2 });
    prose(w, w.t("The scenes are numbered. Each one ends with where the story can go next, and every creature's statistics are in the appendix."), { after: 2 });
    if (book.pregens.length) prose(w, w.t("Ready-made characters are at the back of the book for players who want to start at once."), { after: 0 });
  });
  if (book.background.length) {
    heading(w, w.t("Background"));
    for (const card of book.background) {
      if (card.title) heading(w, card.title, { level: 3 });
      prose(w, card.body);
    }
  }
  if (book.hooks.length) {
    heading(w, w.t("Adventure Hooks"));
    for (const hook of book.hooks) {
      if (hook.title) heading(w, hook.title, { level: 3 });
      labelled(w, w.t("Who:"), hook.who);
      prose(w, hook.body);
      leads(w, hook.leads);
    }
  }
  if (book.houseRules.trim()) {
    heading(w, w.t("House Rules"));
    prose(w, book.houseRules);
  }
}

export function writeAdventure(w: Writer, book: AdventureBook): void {
  if (!book.scenes.length && !book.places.length && !book.fights.length && !book.clocks.length && !book.clues.length) return;
  chapter(w, "adventure", w.t("The Adventure"), { kicker: book.title });
  for (const scene of book.scenes) writeScene(w, scene, book);
  if (book.places.length) {
    heading(w, w.t("More Places"), { anchor: "places", contents: true });
    for (const place of book.places) placeBlock(w, place);
  }
  if (book.fights.length) {
    heading(w, w.t("More Encounters"), { anchor: "fights", contents: true });
    for (const fight of book.fights) fightBox(w, fight, book);
  }
  if (book.clocks.length) {
    heading(w, w.t("Progress Clocks"), { anchor: "clocks", contents: true });
    prose(w, w.t("Each clock counts toward something the players may still stop. Shade a box whenever it moves on."), { size: 8.8, italic: true });
    for (const clock of book.clocks) clockBlock(w, clock);
  }
  if (book.clues.length) {
    heading(w, w.t("More Clues"), { anchor: "clues", contents: true });
    clueList(w, "", book.clues);
  }
}
