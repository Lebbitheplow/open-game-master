import { Flow, geometryFor, type ImageSize } from "@/lib/book/book-flow";
import type { BookLook } from "@/lib/book/book-look-logic";
import { heading, labelled, ornamentRule, prose, span, type Writer } from "@/lib/book/book-style";
import { breakLines, type Faces } from "@/lib/book/book-type";
import { formatModifier } from "@/lib/srd";
import { contentName } from "@/lib/content/names";
import type { PdfCharacter } from "./pdf-character";
import { attackRows, featureRows, itemWords, resourceRows, type SheetTexts, type SheetWords } from "./sheet-rows";
import type { SheetDerived } from "@/lib/srd";

// The pages after the sheet, set as the adventure book is: what each feature
// and feat does, what the magic gear does, the creatures at their side, and
// their story whole. Only what there is: a fresh fighter has no such page.

type Entry = { name: string; text: string };

const SMALL = 9;

function entries(w: Writer, title: string, rows: Entry[], locale?: string): void {
  if (!rows.length) return;
  heading(w, title);
  for (const row of rows) {
    w.flow.stop();
    w.flow.need(SMALL * 4);
    w.flow.text([span(row.name, "bold", 10, w.look.title)], 12.5, { align: "left", keep: 1 });
    w.flow.keepWithNext();
    prose(w, row.text.charAt(0).toLocaleUpperCase(locale) + row.text.slice(1), { size: SMALL, after: 2.5 });
    w.flow.advance(3);
  }
}

// A name said twice ("Extra Attack" from two classes) is explained once.
const once = (rows: Entry[]) => rows.filter((row, index) => row.text.trim() && rows.findIndex((other) => other.name === row.name && other.text === row.text) === index);

export function detailFlow(c: PdfCharacter, derived: SheetDerived, texts: SheetTexts, words: SheetWords, paper: "letter" | "a4", faces: Faces, look: BookLook, imageSize: ImageSize): Flow | null {
  const { t, locale } = words;
  const rows = featureRows(c, texts, words);
  const features = once([...rows.features, ...rows.feats]);
  const gear = once(c.equipment.map((item) => ({ name: itemWords(item, words), text: texts.items.get(item.name) ?? "" })));
  const attacks = attackRows(c, derived, words).slice(6);
  const resources = resourceRows(c, words).slice(6);
  const pets = c.pets ?? [];
  // A sheet made long ago keeps the GM's brief of a companion here, which the
  // first page already carries whole when it is short.
  const stories: Entry[] = [
    { name: t("Appearance"), text: c.appearance ?? "" },
    { name: t("Backstory"), text: c.backstory },
    { name: t("Notes"), text: c.notes },
  ].filter((entry) => entry.text.trim());
  if (!features.length && !gear.length && !attacks.length && !resources.length && !pets.length && !stories.length) return null;

  const geometry = { ...geometryFor(paper), inner: 46, outer: 46 };
  const flow = new Flow(geometry, faces, imageSize);
  flow.head = c.name;
  const w: Writer = { flow, t, refs: new Map(), contents: [], locale, look };
  flow.newPage();
  const at = flow.wide(34);
  const named = (size: number) => breakLines(faces, [span(c.name, "displayBold", size, look.title)], { width: 1e6 })[0];
  let size = 17;
  while (size > 8 && (named(size)?.width ?? 0) > at.w) size -= 0.5;
  for (const piece of named(size)?.pieces ?? []) flow.op({ k: "text", x: at.x + piece.x, y: at.y - 16, text: piece.text, font: piece.font, size: piece.size, color: piece.color });
  ornamentRule(w, at.x, at.y - 24, at.w, { at: "middle" });

  if (attacks.length) {
    heading(w, t("Attacks"));
    for (const row of attacks) labelled(w, row.name, `${row.toHit}, ${row.damage}, ${row.range}`, { size: SMALL });
  }
  if (resources.length) {
    heading(w, t("Resources"));
    for (const row of resources) labelled(w, row.name, row.unlimited ? row.rest : `${row.max - row.used}/${row.max}, ${row.rest}`, { size: SMALL });
  }
  entries(w, t("Features and traits"), features, locale);
  entries(w, t("Gear"), gear, locale);
  if (pets.length) {
    heading(w, t("Companions"));
    for (const pet of pets) {
      w.flow.stop();
      w.flow.need(SMALL * 5);
      w.flow.text([span(pet.name, "bold", 10, w.look.title), span(`  ${contentName("monsters", pet.form, locale)}`, "italic", SMALL)], 12.5, { align: "left", keep: 1 });
      labelled(w, t("Armor Class"), String(pet.ac), { size: SMALL });
      labelled(w, t("Hit Points"), `${pet.hp}/${pet.maxHp}`, { size: SMALL });
      labelled(w, t("Speed"), [t("{speed} ft", { speed: pet.speed }), pet.fly ? t("Fly {n} ft", { n: pet.fly }) : ""].filter(Boolean).join(", "), { size: SMALL });
      for (const attack of pet.attacks) labelled(w, attack.name, `${formatModifier(attack.toHit)}, ${attack.damage} ${attack.type}`.trim(), { size: SMALL });
      if (pet.notes) prose(w, pet.notes, { size: SMALL });
      w.flow.advance(3);
    }
  }
  for (const entry of stories) {
    heading(w, entry.name);
    prose(w, entry.text, { size: 9.6, dropCap: entry.name === t("Backstory") });
  }
  return flow;
}
