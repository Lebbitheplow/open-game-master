import type { AdventureBook, BookEntry, BookEntryPart } from "./book-model.ts";
import { groupedEntries } from "./book-entry-logic.ts";
import { chapter } from "./book-sections.ts";
import { BODY, heading, INK, labelled, LEADING, MUTED, prose, span, type Writer } from "./book-style.ts";

// The homebrew chapter: every kind the workshop builds, under its own
// heading, each entry with its line, its labelled lines, its words and its
// features, traits or options.

// A part's name opens its first paragraph, as a rulebook sets a feature.
function part(w: Writer, entry: BookEntryPart): void {
  const name = entry.own ? w.t(entry.name) : entry.name;
  const level = entry.level ? w.t("Level {level}", { level: entry.level }) : "";
  const head = [name, level ? `(${level})` : ""].filter(Boolean).join(" ");
  const text = entry.text.trim();
  // One paragraph runs on from its name; a longer text keeps its own shape.
  if (text && !/\n|\*|^#|^\|/m.test(text)) {
    w.flow.text([span(head ? `${head.replace(/[.:]$/, "")}. ` : "", "bold", BODY, INK), span(text, "serif", BODY, INK)], LEADING, { align: "justify" });
  } else {
    if (head) w.flow.text([span(head, "bold", BODY, INK)], LEADING, { align: "left", keep: 2 });
    if (text) prose(w, text, { after: 2 });
  }
  w.flow.advance(3);
}

// What a licence asks a copy to say, and a model's part in it, small under
// the entry or the creature.
export function creditLines(w: Writer, credit: string[]): void {
  for (const line of credit) {
    w.flow.text([span(w.t(line), "italic", 7, MUTED)], 8.6, { align: "left" });
    w.flow.advance(1);
  }
}

export function entryBlock(w: Writer, entry: BookEntry): void {
  heading(w, entry.name, { level: 3 });
  if (entry.line) w.flow.text([span(w.t(entry.line), "italic", 8.8, MUTED)], 11.5, { align: "left", keep: 1 });
  for (const row of entry.lines) labelled(w, w.t(row.label, row.level ? { level: row.level } : undefined), row.text, { size: 9 });
  if (entry.lines.length) w.flow.advance(2);
  if (entry.text) prose(w, entry.text);
  if (entry.higher) {
    w.flow.text([span(`${w.t("At Higher Levels.")} `, "bold", BODY, INK), span(entry.higher.replace(/\s*\n\s*/g, " "), "serif", BODY, INK)], LEADING, { align: "justify" });
    w.flow.advance(4);
  }
  if (entry.after) prose(w, entry.after);
  for (const row of entry.parts) part(w, row);
  creditLines(w, entry.credit);
  w.flow.advance(3);
}

export function writeEntries(w: Writer, book: AdventureBook, title: string): void {
  chapter(w, "entries", title);
  for (const [index, group] of groupedEntries(book.entries).entries()) {
    heading(w, w.t(group.title), { anchor: `entries:${index}`, contents: true });
    for (const entry of group.entries) entryBlock(w, entry);
  }
}
