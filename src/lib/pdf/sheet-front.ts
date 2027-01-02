import { contentName } from "@/lib/content/names";
import { formatModifier, type SheetDerived } from "@/lib/srd";
import { formatPrice, purseCopper } from "@/lib/srd/currency";
import { STAT_FILL } from "@/lib/book/book-style";
import { OPENING_HEIGHT } from "@/lib/book/book-sections";
import { heldInspiration } from "@/lib/dm/roll-riders";
import type { PdfCharacter } from "./pdf-character";
import type { SheetCanvas } from "./sheet-canvas";
import { ABILITIES, abilityName, attackRows, attunementWords, featureRows, hitDiceWords, identityRows, itemWords, NO_TEXTS, resourceRows, senseRows, skillRows, speedWords, trainingLines, type SheetWords } from "./sheet-rows";

// The first page: who they are across the scenery, their six abilities, what
// a fight asks for, then skills, attacks and gear, and features side by side.

export type SheetPaper = { width: number; height: number };

// Inside the page's corner pieces and above its folio (book-pdf.ts furniture).
export const EDGE = 30;
export const FOOT = 54;
const GAP = 8;

// Measured off public/assets/ui/portrait-medallion.webp (book-appendix.ts).
const MEDALLION_SCALE = 384 / 311;
const MEDALLION_FACE = 190 / 311;
const MEDALLION = 124;

export const PORTRAIT = "sheet:portrait";

export function bandAcross(s: SheetCanvas, paper: SheetPaper, height = OPENING_HEIGHT): void {
  const band = s.look.art.bands?.[0];
  if (band) s.page.under.push({ k: "image", src: band, x: 0, y: paper.height - height, w: paper.width, h: height, fit: "cover" });
}

function portrait(s: SheetCanvas, x: number, top: number, has: boolean): void {
  const medallion = s.look.art.medallion;
  const face = medallion ? MEDALLION * MEDALLION_FACE : MEDALLION * 0.86;
  const inset = (MEDALLION - face) / 2;
  if (has) s.op({ k: "image", src: PORTRAIT, x: x + inset, y: top - MEDALLION + inset, w: face, h: face, fit: "cover", round: true, ring: s.look.rule });
  else s.op({ k: "path", d: circlePath(face / 2), x: x + MEDALLION / 2, y: top - MEDALLION / 2, fill: STAT_FILL });
  if (!medallion) return;
  const whole = MEDALLION * MEDALLION_SCALE;
  const out = (MEDALLION - whole) / 2;
  s.op({ k: "image", src: medallion, x: x + out, y: top - MEDALLION + out, w: whole, h: whole, fit: "contain" });
}

const circlePath = (r: number) => `M ${-r} 0 A ${r} ${r} 0 1 0 ${r} 0 A ${r} ${r} 0 1 0 ${-r} 0 Z`;

function header(s: SheetCanvas, c: PdfCharacter, words: SheetWords, paper: SheetPaper, hasPortrait: boolean): number {
  const top = paper.height - 22;
  portrait(s, EDGE - 4, top, hasPortrait);
  const x = EDGE + MEDALLION + 4;
  const w = paper.width - EDGE - x;
  const plateTop = top - 14;
  const h = 98;
  s.plate(x, plateTop - h, w, h);
  s.field(x + 8, plateTop - 32, w - 16, 27, c.name, { size: 21, least: 10, font: "displayBold", color: s.look.title });
  s.rule(x + 10, plateTop - 33, w - 20, s.look.rule, 0.8);
  const cell = (w - 16) / 3;
  identityRows(c, words).forEach(([label, value], index) => {
    const cx = x + 8 + (index % 3) * cell;
    const cy = plateTop - 55 - Math.floor(index / 3) * 30;
    s.field(cx, cy, cell - 6, 15, value, { size: 10 });
    s.rule(cx + 2, cy, cell - 10, s.look.rule, 0.4, 0.7);
    s.caption(label, cx + 2, cy - 7.5, { room: cell - 10 });
  });
  return plateTop - h;
}

function abilities(s: SheetCanvas, c: PdfCharacter, derived: SheetDerived, { t }: SheetWords, x: number, top: number, width: number): number {
  const h = 66;
  const w = (width - GAP * 5) / 6;
  ABILITIES.forEach((id, index) => {
    const cx = x + index * (w + GAP);
    s.plate(cx, top - h, w, h);
    s.caption(abilityName(t, id), cx + w / 2, top - 10, { align: "center", room: w - 8, size: 7 });
    s.field(cx + 4, top - 40, w - 8, 28, formatModifier(derived.abilityMods[id]), { size: 21, align: "center", font: "bold", color: s.look.title });
    s.rule(cx + 6, top - 42, w - 12, s.look.rule, 0.5);
    s.field(cx + 4, top - 57, w * 0.36, 14, String(c.abilities[id]), { size: 10, align: "center" });
    s.caption(t("Score"), cx + 4 + w * 0.18, top - 62.5, { align: "center", room: w * 0.38, size: 5.4 });
    s.tick(cx + w * 0.46, top - 54, 7.5, c.proficiencies.saves.includes(id));
    s.field(cx + w * 0.56, top - 57, w * 0.4, 14, formatModifier(derived.saves[id]), { size: 10, align: "center" });
    s.caption(t("Save", { context: "table.hand.preview.save" }), cx + w * 0.7, top - 62.5, { align: "center", room: w * 0.5, size: 5.4 });
  });
  return top - h;
}

function vitals(s: SheetCanvas, c: PdfCharacter, derived: SheetDerived, words: SheetWords, x: number, top: number, width: number): number {
  const { t } = words;
  const h = 52;
  const y = top - h;
  const unit = (width - GAP * 6) / 11;
  let cx = x;
  const cell = (span: number, label: string, value: string, size = 17) => {
    const w = unit * span;
    s.plate(cx, y, w, h);
    s.field(cx + 3, y + 17, w - 6, 26, value, { size, align: "center", font: "bold", color: s.look.title });
    s.caption(label, cx + w / 2, y + 7, { align: "center", room: w - 6 });
    cx += w + GAP;
  };
  cell(1.15, t("Armor Class"), String(c.ac));
  cell(1.15, t("Initiative"), formatModifier(derived.initiative));
  const speed = speedWords(c, derived, words);
  cell(1.3, t("Speed"), [speed.walk, ...speed.others].join(", "), 14);
  cell(1.3, t("Proficiency bonus"), formatModifier(derived.proficiencyBonus));

  const hp = unit * 3;
  s.plate(cx, y, hp, h);
  s.caption(t("Hit Points"), cx + hp / 2, top - 9, { align: "center", room: hp - 8, size: 6.6 });
  [[t("Current"), String(c.currentHp)], [t("Maximum"), String(c.maxHp)], [t("Temporary"), c.tempHp ? String(c.tempHp) : ""]].forEach(([label, value], index) => {
    const w = (hp - 8) / 3;
    const left = cx + 4 + index * w;
    s.field(left + 1, y + 15, w - 2, 24, value, { size: 16, align: "center", font: "bold", color: s.look.title });
    s.caption(label, left + w / 2, y + 7, { align: "center", room: w - 4, size: 5.4 });
    if (index) s.op({ k: "line", x1: left, y1: y + 7, x2: left, y2: y + 36, color: s.look.rule, width: 0.4 });
  });
  cx += hp + GAP;
  cell(1.3, t("Hit dice"), hitDiceWords(c), 13);

  const w = x + width - cx;
  s.plate(cx, y, w, h);
  const ticks = (label: string, line: number, count: number) => {
    s.caption(label, cx + 5, line + 1, { room: w - 42, size: 5.4 });
    for (let index = 0; index < 3; index += 1) s.tick(cx + w - 35 + index * 10.5, line - 0.5, 7.5, index < count);
  };
  s.captions(t("Death saves"), cx + 5, top - 9, w - 10, 6.2);
  ticks(t("Successes"), top - 20.5, c.deathSaves?.successes ?? 0);
  ticks(t("Failures"), top - 31, c.deathSaves?.failures ?? 0);
  s.rule(cx + 5, top - 34.5, w - 10, s.look.rule, 0.4, 0.7);
  s.caption(t("Inspiration"), cx + 5, y + 5.5, { room: w - 22, size: 5.8 });
  s.tick(cx + w - 14, y + 4, 8, heldInspiration({ resources: c.resources ?? {} }));
  return y;
}

function skillColumn(s: SheetCanvas, c: PdfCharacter, derived: SheetDerived, words: SheetWords, x: number, top: number, w: number): void {
  const { t } = words;
  const rows = skillRows(c, derived, words);
  const step = 12.3;
  const h = rows.length * step + 23;
  let y = s.panel(x, top - h, w, h, t("Skills"));
  for (const row of rows) {
    y -= step;
    s.tick(x + 6, y + 2, 7, row.trained);
    s.tick(x + 14.5, y + 2, 7, row.expert);
    s.field(x + 22, y - 0.5, 21, 12.5, row.bonus, { size: 9, align: "center", font: "bold" });
    s.words(row.name, x + 45, y + 3, { size: 8.6, room: w - 70 });
    s.words(row.ability, x + w - 13, y + 3, { size: 6.4, font: "display", color: s.look.label, align: "center", room: 20 });
  }
  let under = top - h - GAP;
  const senses = senseRows(c, derived, words);
  const senseH = senses.length * 15 + 6;
  s.plate(x, under - senseH, w, senseH);
  senses.forEach(([label, value], index) => {
    const line = under - 15 - index * 15;
    s.field(x + 4, line - 2, 34, 14, value, { size: 10, align: "center", font: "bold", color: s.look.title });
    s.caption(label, x + 41, line + 2, { room: w - 47 });
  });
  under -= senseH + GAP;
  const y2 = s.panel(x, FOOT, w, under - FOOT, t("Proficiencies and languages"));
  s.field(x + 4, FOOT + 3, w - 8, y2 - FOOT - 4, trainingLines(c, words), { size: 8.6, multiline: true });
}

const ATTACK_ROWS = 6;
const RESOURCE_ROWS = 6;

function actionColumn(s: SheetCanvas, c: PdfCharacter, derived: SheetDerived, words: SheetWords, x: number, top: number, w: number): void {
  const { t, locale } = words;
  const step = 14.5;
  const attacks = attackRows(c, derived, words);
  let h = ATTACK_ROWS * step + 33;
  let y = s.panel(x, top - h, w, h, t("Attacks"));
  const cols = [w * 0.35, w * 0.11, w * 0.31, w * 0.23 - 12];
  const at = (index: number) => x + 6 + cols.slice(0, index).reduce((sum, width) => sum + width, 0);
  [t("Name"), t("To hit"), t("Damage"), t("Range")].forEach((label, index) => s.caption(label, at(index) + 2, y - 8, { room: cols[index] - 4, size: 5.4 }));
  y -= 10;
  for (let index = 0; index < ATTACK_ROWS; index += 1) {
    const row = attacks[index];
    y -= step;
    s.field(at(0), y, cols[0], 13.5, row?.name ?? "", { size: 9 });
    s.field(at(1), y, cols[1], 13.5, row?.toHit ?? "", { size: 9, font: "bold", align: "center" });
    s.field(at(2), y, cols[2], 13.5, row?.damage ?? "", { size: 8.6 });
    s.field(at(3), y, cols[3], 13.5, row?.range ?? "", { size: 8 });
    s.rule(x + 7, y, w - 14, s.look.rule, 0.3, 0.55);
  }
  top -= h + GAP;

  const resources = resourceRows(c, words);
  const shown = Math.max(3, Math.min(RESOURCE_ROWS, resources.length));
  h = shown * step + 23;
  y = s.panel(x, top - h, w, h, t("Resources"));
  for (let index = 0; index < shown; index += 1) {
    const row = resources[index];
    y -= step;
    const boxes = row && !row.unlimited && row.max <= 8 ? row.max : 0;
    // "Lay on Hands (HP pool)": the numbers beside it say as much.
    s.field(x + 6, y, w * 0.44, 13.5, row && row.name.length > 24 ? row.name.replace(/\s*\([^)]*\)$/, "") : (row?.name ?? ""), { size: 8.8, least: 5 });
    if (boxes) for (let box = 0; box < boxes; box += 1) s.tick(x + 8 + w * 0.45 + box * 9, y + 3, 7, box < row.used);
    else s.field(x + 6 + w * 0.45, y, w * 0.28, 13.5, row && !row.unlimited ? `${row.max - row.used}/${row.max}` : "", { size: 9 });
    if (row) s.words(row.rest, x + w - 7 - w * 0.095, y + 4, { size: 6.6, font: "italic", room: w * 0.19, align: "center" });
    s.rule(x + 7, y, w - 14, s.look.rule, 0.3, 0.55);
  }
  top -= h + GAP;

  const strip = 19;
  const low = s.panel(x, FOOT, w, top - FOOT, t("Gear"));
  const attuned = attunementWords(c, words);
  if (attuned) s.words(attuned, x + w - 8, top - 12, { size: 7.5, font: "italic", align: "right", room: w * 0.45 });
  s.field(x + 4, FOOT + strip + 1, w - 8, low - FOOT - strip - 2, c.equipment.map((item) => itemWords(item, words)).join(c.equipment.length > 14 ? ", " : "\n"), { size: 8.8, multiline: true });
  s.rule(x + 7, FOOT + strip, w - 14, s.look.rule, 0.4);
  s.caption(t("Coin"), x + 8, FOOT + 6.5, { room: 40 });
  s.field(x + 50, FOOT + 2, w - 56, 15, formatPrice(purseCopper({ gold: c.gold, copper: c.copper ?? 0 }), " ", locale), { size: 10, font: "bold" });
}

function storyColumn(s: SheetCanvas, c: PdfCharacter, words: SheetWords, x: number, top: number, w: number): void {
  const { t, locale } = words;
  const conditions = [...(c.conditions ?? []).map((entry) => contentName("conditions", entry, locale)).map((entry) => entry.charAt(0).toLocaleUpperCase(locale) + entry.slice(1)), c.exhaustion ? `${t("Exhaustion")} ${c.exhaustion}` : ""].filter(Boolean).join(", ");
  const conditionH = 46;
  const personaH = 128;
  const h = top - FOOT - conditionH - personaH - GAP * 2;
  const { features, feats } = featureRows(c, NO_TEXTS, words);
  let y = s.panel(x, top - h, w, h, t("Features and traits"));
  s.field(x + 4, top - h + 3, w - 8, y - (top - h) - 4, [...features, ...feats].map((row) => row.name).join("\n"), { size: 8.8, multiline: true });
  top -= h + GAP;
  y = s.panel(x, top - conditionH, w, conditionH, t("Conditions"));
  s.field(x + 4, top - conditionH + 3, w - 8, y - (top - conditionH) - 4, conditions, { size: 8.8, multiline: true });
  top -= conditionH + GAP;
  y = s.panel(x, FOOT, w, top - FOOT, t("Personality"));
  const p = c.persona;
  const persona = p && (p.trait || p.ideal || p.bond || p.flaw)
    ? ([[t("Trait"), p.trait], [t("Ideal"), p.ideal], [t("Bond"), p.bond], [t("Flaw"), p.flaw]] as Array<[string, string]>).filter(([, text]) => text).map(([label, text]) => `${label}: ${text}`).join("\n")
    : c.personality;
  s.field(x + 4, FOOT + 3, w - 8, y - FOOT - 4, persona, { size: 8.6, multiline: true });
}

export function writeFront(s: SheetCanvas, c: PdfCharacter, derived: SheetDerived, words: SheetWords, paper: SheetPaper, hasPortrait: boolean): void {
  bandAcross(s, paper);
  const width = paper.width - EDGE * 2;
  let y = header(s, c, words, paper, hasPortrait) - 16;
  y = abilities(s, c, derived, words, EDGE, y, width) - GAP;
  y = vitals(s, c, derived, words, EDGE, y, width) - GAP - 2;
  const left = width * 0.27;
  const right = width * 0.32;
  const middle = width - left - right - GAP * 2;
  skillColumn(s, c, derived, words, EDGE, y, left);
  actionColumn(s, c, derived, words, EDGE + left + GAP, y, middle);
  storyColumn(s, c, words, EDGE + left + middle + GAP * 2, y, right);
}
