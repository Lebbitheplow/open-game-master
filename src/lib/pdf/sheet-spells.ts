import type { SheetDerived } from "@/lib/srd";
import { OPENING_HEIGHT } from "@/lib/book/book-sections";
import type { PdfCharacter } from "./pdf-character";
import { SheetCanvas } from "./sheet-canvas";
import { bandAcross, EDGE, FOOT, type SheetPaper } from "./sheet-front";
import { casterRows, slotRows, spellRows, type SheetTexts, type SheetWords, type SpellRow } from "./sheet-rows";

// The spell pages: what casting is rolled with, the slots as boxes to tick,
// and every spell with what it costs to cast, so the book stays shut in play.

const ROW = 15;
const SLOT_BOX = 8;

type Column = { label: string; width: number };

const columns = ({ t }: SheetWords, width: number): Column[] => {
  const shares: Array<[string, number]> = [["", 0.035], [t("Name"), 0.285], [t("Casting time"), 0.145], [t("Range"), 0.14], [t("Components"), 0.1], [t("Duration"), 0.175], ["", 0.12]];
  return shares.map(([label, share]) => ({ label, width: share * width }));
};

function head(s: SheetCanvas, c: PdfCharacter, derived: SheetDerived, words: SheetWords, paper: SheetPaper): number {
  const { t } = words;
  const width = paper.width - EDGE * 2;
  const casters = casterRows(c, derived, words);
  const { slots, pact } = slotRows(c);
  const top = paper.height - 34;
  const h = 34 + casters.length * 20;
  s.plate(EDGE, top - h, width, h);
  s.words(t("Spellcasting"), EDGE + 10, top - 21, { size: 17, font: "displayBold", color: s.look.title, room: width * 0.38 });
  const cols = [0.42, 0.62, 0.81];
  [t("Spellcasting ability"), t("Spell save DC"), t("Spell attack")].forEach((label, index) => s.caption(label, EDGE + width * cols[index], top - 20, { room: width * 0.18 }));
  s.rule(EDGE + 8, top - 27, width - 16, s.look.rule, 0.7);
  casters.forEach((row, index) => {
    const y = top - 45 - index * 20;
    s.field(EDGE + 8, y, width * 0.38, 17, row.name, { size: 12 });
    [row.ability, row.dc, row.attack].forEach((value, at) => s.field(EDGE + width * cols[at] - 2, y, width * 0.17, 17, value, { size: 12, font: "bold", color: s.look.title }));
  });
  const slotTop = top - h - 8;
  const slotH = 46;
  s.plate(EDGE, slotTop - slotH, width, slotH);
  const cells = [...slots.map((slot) => ({ ...slot, label: t("Level {level}", { level: slot.level }) })), ...(pact ? [{ ...pact, label: `${t("Pact magic")} ${pact.level}` }] : [])];
  const w = (width - 12) / cells.length;
  cells.forEach((cell, index) => {
    const x = EDGE + 6 + index * w;
    s.caption(cell.label, x + w / 2, slotTop - 11, { align: "center", room: w - 4, size: 5.8 });
    // Two rows of boxes at most: a level 20 caster has four of a level.
    const shown = Math.min(cell.max, 8);
    const perRow = Math.max(1, Math.min(4, shown));
    for (let box = 0; box < shown; box += 1) {
      const row = Math.floor(box / 4);
      const inRow = Math.min(perRow, shown - row * 4);
      s.tick(x + w / 2 - (inRow * (SLOT_BOX + 2) - 2) / 2 + (box % 4) * (SLOT_BOX + 2), slotTop - 24 - row * 11, SLOT_BOX, box < cell.used);
    }
    if (!shown) s.rule(x + w / 2 - 6, slotTop - 21, 12, s.look.rule, 0.5, 0.5);
    if (index) s.op({ k: "line", x1: x, y1: slotTop - slotH + 13, x2: x, y2: slotTop - 6, color: s.look.rule, width: 0.3, opacity: 0.6 });
  });
  s.words(t("Tick a box when its slot is spent."), EDGE + width - 8, slotTop - slotH + 4, { size: 7, font: "italic", align: "right", room: width - 16 });
  return slotTop - slotH - 8;
}

const marksOf = (row: SpellRow, { t }: SheetWords) => [row.line.concentration ? t("Concentration") : "", row.line.ritual ? t("Ritual") : ""].filter(Boolean).join(", ");

export function spellPages(c: PdfCharacter, derived: SheetDerived, texts: SheetTexts, words: SheetWords, paper: SheetPaper, fresh: (opening: boolean) => SheetCanvas): SheetCanvas[] {
  const { t } = words;
  const width = paper.width - EDGE * 2;
  const cols = columns(words, width - 12);
  const rows = spellRows(c, texts, words);
  const out: SheetCanvas[] = [];
  let s = fresh(true);
  let y = 0;
  let tableTop = 0;
  const at = (index: number) => EDGE + 6 + cols.slice(0, index).reduce((sum, column) => sum + column.width, 0);

  const open = (first: boolean) => {
    if (!first) s = fresh(false);
    out.push(s);
    if (first) {
      bandAcross(s, paper, OPENING_HEIGHT);
      tableTop = head(s, c, derived, words, paper);
    } else tableTop = paper.height - 46;
    s.plate(EDGE, FOOT, width, tableTop - FOOT, { studs: true, opacity: 0.72 });
    cols.forEach((column, index) => column.label && s.caption(column.label, at(index) + 2, tableTop - 11, { room: column.width - 4 }));
    s.rule(EDGE + 6, tableTop - 15, width - 12, s.look.rule, 0.7);
    y = tableTop - 16;
  };
  const line = (row: SpellRow | null) => {
    y -= ROW;
    if (row ? row.prepared !== null : true) s.tick(at(0) + 2, y + 4, 7.5, row?.prepared ?? false);
    const values = row ? [row.name, row.line.time, row.line.range, row.line.components, row.line.duration, marksOf(row, words)] : ["", "", "", "", "", ""];
    values.forEach((value, index) => s.field(at(index + 1), y + 0.5, cols[index + 1].width, ROW - 1, value, { size: index ? 8 : 9.4, least: 5.5, font: index === 0 && row?.prepared !== false ? "bold" : index === 5 ? "italic" : "serif" }));
    s.rule(EDGE + 6, y, width - 12, s.look.rule, 0.3, 0.5);
  };
  const group = (level: number) => {
    y -= ROW + 3;
    s.words(level === 0 ? t("Cantrips") : t("Level {level}", { level }), EDGE + 9, y + 4, { size: 10.5, font: "displayBold", color: s.look.title });
    s.rule(EDGE + 6, y, width - 12, s.look.rule, 0.6);
  };

  open(true);
  let level = -1;
  for (const row of rows) {
    const starts = row.level !== level;
    if (y - ROW * (starts ? 2 : 1) - 4 < FOOT + 3) {
      open(false);
      // A level that runs over the page names itself again.
      if (!starts) group(row.level);
    }
    if (starts) group(row.level);
    level = row.level;
    line(row);
  }
  // Room to write in the next ones.
  if (y - ROW > FOOT + 3) y -= 5;
  while (y - ROW > FOOT + 3) line(null);
  return out;
}
