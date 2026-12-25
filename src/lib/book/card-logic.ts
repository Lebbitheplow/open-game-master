import type { EnemyStats } from "../bestiary/statblock.ts";
import { sealedFence, stripSecretBlocks } from "../dm/world-lore-logic.ts";
import { AI_LINE, clearanceOf, fileStem } from "../entry-export/export-entry-logic.ts";
import { hitDiceFor } from "../entry-export/creature-logic.ts";
import { featWords, itemLines, itemWords, spellWords } from "../entry-export/entry-text-logic.ts";
import type { BookStatBlock } from "./book-model.ts";
import { statBlockOf } from "./book-statblock-logic.ts";
import { accountOf } from "../worldforge/account.ts";
import { typeFor, type Calendar, type Entry, type Shelf, type WorldType } from "../worldforge/model.ts";
import { fieldLines } from "../worldforge/time.ts";

// One entry on one page, set in the adventure book's type (card-pdf.ts): a
// creature's block, a spell's, an item's or a feat's card, or a handout the
// players may read. The model is plain data, as the book's is, built here
// from the workshop's own fields, so the layout, the picture and the PDF all
// read the same thing. A handout keeps only what the players may read: never
// a secret passage, a hidden truth, the author's notes or a field the author
// keeps to themselves, and an entry for the GM's eyes alone is no handout at
// all. Pure.

export type CardSize = "page" | "half";

export type PrintCard =
  | { kind: "creature"; name: string; block: BookStatBlock; lore: string; credit: string[] }
  | { kind: "entry"; name: string; line: string; lines: Array<{ label: string; text: string }>; body: string; higher: string; credit: string[] }
  | { kind: "handout"; name: string; eyebrow: string; title: string; body: string; image: string; style: "plain" | "parchment" | "notice"; facts: Array<{ label: string; text: string }> };

// The small lines a card ends on: the licence's notice and a model's part.
function creditOf(data: Record<string, unknown>, name: string): string[] {
  const clearance = clearanceOf({ name, data });
  return clearance.ok ? [clearance.notice, clearance.ai ? AI_LINE : ""].filter(Boolean) : [];
}

export function creatureCard(name: string, stats: EnemyStats, data: Record<string, unknown> = {}): PrintCard {
  const hitDice = hitDiceFor(stats.maxHp, stats.size ?? "Medium", stats.abilities?.con ?? 10);
  return {
    kind: "creature",
    name,
    block: statBlockOf(name, stats, hitDice ? { hitDice } : {}),
    lore: typeof data.desc === "string" ? data.desc.trim() : "",
    credit: creditOf(data, name),
  };
}

export function entryCard(kind: "spell" | "item" | "feat", name: string, data: Record<string, unknown>): PrintCard {
  const credit = creditOf(data, name);
  if (kind === "spell") {
    const words = spellWords(data);
    return {
      kind: "entry",
      name,
      line: words.line,
      lines: [
        { label: "Casting Time:", text: words.castingTime },
        { label: "Range:", text: words.range },
        { label: "Components:", text: words.components },
        { label: "Duration:", text: words.duration },
      ],
      body: words.desc,
      higher: words.higher,
      credit,
    };
  }
  if (kind === "item") {
    const words = itemWords(data);
    return { kind: "entry", name, line: words.line, lines: itemLines(words).map((line) => ({ label: `${line.label}:`, text: line.text })), body: words.desc, higher: "", credit };
  }
  const words = featWords(data);
  return { kind: "entry", name, line: words.prerequisite ? `Prerequisite: ${words.prerequisite}` : "Feat", lines: [], body: [words.desc, words.uses].filter(Boolean).join("\n\n"), higher: "", credit };
}

export type HandoutVerdict = { card: PrintCard } | { refused: string };

// A lore entry as the players' handout: its title, shelf and picture, and its
// body without the passages fenced as secret. One in a language is sealed:
// a page handed to everybody cannot tell who reads it.
export function loreHandout(entry: { title: string; category: string; body: string; visibility: string; imagePath?: string; style?: string }, image = ""): HandoutVerdict {
  if (entry.visibility === "dm") return { refused: "This entry is for the GM's eyes only. Set it to be read by the party to make a handout of it." };
  const body = stripSecretBlocks(entry.body, { sealed: sealedFence });
  return {
    card: {
      kind: "handout",
      name: entry.title,
      eyebrow: entry.category.replace(/_/g, " "),
      title: entry.title,
      body,
      image,
      style: entry.style === "notice" || entry.style === "parchment" ? entry.style : "plain",
      facts: [],
    },
  };
}

// A WorldForge entry as the players' handout: its name, its type, its
// picture, the one line and the article everyone reads, what a traveller
// sees on arriving, and the fields not kept for the author. The hidden
// truth, the author's notes, secrets and links are never passed in, and
// what is passed is filtered again here.
export function worldHandout(input: {
  name: string;
  typeName: string;
  tagline: string;
  article: string;
  arrival: string;
  fields: Array<{ name: string; text: string; authorOnly: boolean }>;
  // A lore entry's own "Read by": "dm" for the GM alone.
  visibility?: string;
  image?: string;
}): HandoutVerdict {
  if (input.visibility === "dm") return { refused: "This entry is for the GM's eyes only. Set it to be read by the party to make a handout of it." };
  const article = stripSecretBlocks(input.article, { sealed: sealedFence });
  const tagline = input.tagline.trim() && !article.startsWith(input.tagline.replace(/\.\.\.$/, "").trim()) ? input.tagline.trim() : "";
  const body = [tagline ? `*${tagline}*` : "", article, stripSecretBlocks(input.arrival, { sealed: sealedFence })].filter((part) => part.trim()).join("\n\n");
  return {
    card: {
      kind: "handout",
      name: input.name,
      eyebrow: input.typeName,
      title: input.name,
      body,
      image: input.image ?? "",
      style: "parchment",
      facts: input.fields.filter((field) => !field.authorOnly && field.text.trim()).map((field) => ({ label: `${field.name}:`, text: field.text.trim() })),
    },
  };
}

// A WorldForge entry's handout from the world as it is kept: the page's
// Handout and the table's Show this now read the entry the same way, so
// what is printed and what the players are shown are one text.
export function worldHandoutOf(
  doc: { types: WorldType[]; calendars: Calendar[] },
  entity: { name: string; shelf: Shelf; tagline: string; text: string; portrait: string; entry: Entry; table: Record<string, string | number | boolean> },
  typeName?: string,
): HandoutVerdict {
  const type = typeFor(doc, entity.shelf, entity.entry.typeId);
  return worldHandout({
    name: entity.name,
    typeName: typeName ?? type.name,
    tagline: entity.tagline,
    article: accountOf(entity),
    arrival: entity.shelf === "location" && entity.entry.article && entity.text ? entity.text : "",
    fields: fieldLines(type, entity.entry, doc.calendars, true).map(({ def, text }) => ({ name: def.name, text, authorOnly: def.authorOnly })),
    visibility: typeof entity.table.visibility === "string" ? entity.table.visibility : undefined,
    image: entity.portrait,
  });
}

// A handout card as the words a table's handout shows: its fields first,
// as the printed page sets them, then its text.
export function handoutWords(card: PrintCard): string {
  if (card.kind !== "handout") return "";
  const facts = card.facts.map((fact) => `**${fact.label}** ${fact.text}`).join("\n");
  return [facts, card.body].filter((part) => part.trim()).join("\n\n");
}

// The file a card saves as.
export function cardFileName(card: PrintCard, extension: "pdf" | "png"): string {
  return `${fileStem(card.name, "card")}${card.kind === "handout" ? "_handout" : ""}.${extension}`;
}
