import type { MonsterDraft } from "../bestiary/monster-draft.ts";
import { slugOf } from "../language/text-logic.ts";
import { provenanceOf, type Licence, type Provenance } from "../provenance/provenance-logic.ts";

// "Export for another tool": a workshop's creatures, spells, items and feats
// written in the files the rest of the hobby reads, or set as a PDF, so a
// GM's work is never kept in here. This module holds what every format shares: the entry as an
// exporter reads it, whether it may leave at all (its licence), what it must
// carry when it does (the SRD 5.1 credit, a licence notice, the mark that a
// model wrote part of it), and the format list the picker offers. Each
// format's writer is its own module beside this one; export-run-logic.ts
// runs them. Pure, so the page and the tests share every line.

// option_pool: a workshop list of options (invocations of its own), which
// 5etools keeps as optional features; the other formats have no place for one.
// The kinds after it are held by the PDF alone.
export const EXPORT_KINDS = ["monster", "spell", "item", "feat", "option_pool", "race", "class", "archetype", "background", "enhancement", "language", "hazard"] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];

// One entry as the export reads it: a homebrew row's own data, and for a
// creature the stat block the bestiary keeps (MonsterDraft) with its lore.
export type ExportEntry = {
  id: string;
  kind: ExportKind;
  name: string;
  data: Record<string, unknown>;
  monster?: MonsterDraft;
};

export const EXPORT_FORMATS = ["pdf", "5etools", "foundry", "improved-initiative", "fantasy-statblocks", "homebrewery"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

// The other tools' names appear only as the names of their file formats.
export const EXPORT_FORMAT_INFO: Record<ExportFormat, { label: string; kinds: readonly ExportKind[]; extension: string; mime: string }> = {
  "5etools": { label: "5etools homebrew JSON", kinds: ["monster", "spell", "item", "feat", "option_pool"], extension: "json", mime: "application/json" },
  foundry: { label: "Foundry VTT (dnd5e) JSON", kinds: ["monster", "spell", "item", "feat"], extension: "json", mime: "application/json" },
  "improved-initiative": { label: "Improved Initiative JSON", kinds: ["monster", "spell"], extension: "json", mime: "application/json" },
  "fantasy-statblocks": { label: "Fantasy Statblocks YAML", kinds: ["monster"], extension: "yaml", mime: "text/yaml" },
  homebrewery: { label: "Homebrewery Markdown", kinds: ["monster", "spell", "item", "feat"], extension: "md", mime: "text/markdown" },
  // Not another tool's file: the entries set as a book to read and print
  // (src/lib/book/collection-download.ts), so it holds every kind.
  pdf: { label: "PDF", kinds: EXPORT_KINDS, extension: "pdf", mime: "application/pdf" },
};

// What one sentence of the picker says each format is for, in English (the
// dialog words it through its translator).
export const EXPORT_FORMAT_HINTS: Record<ExportFormat, string> = {
  "5etools": "One file of creatures, spells, items, feats and option lists, with your credit in its sources.",
  foundry: "One file per entry, for each document's Import Data in Foundry; several come as a zip.",
  "improved-initiative": "Creatures and spells for the initiative tracker's library.",
  "fantasy-statblocks": "Creature blocks for the Obsidian plugin; several come as a zip.",
  homebrewery: "Stat blocks and spell or item snippets in the page's Markdown.",
  pdf: "One book of everything ticked, laid out to read, print and hand to anybody.",
};

// The words every export carries when a model wrote part of an entry.
export const AI_LINE = "Parts of this entry were drafted by an AI model.";

// The SRD 5.1's own credit line, word for word as the adventure book prints
// it (src/lib/book/book-appendix.ts writeCredits): what CC-BY-4.0 asks of
// anything taken from it.
export const SRD_ATTRIBUTION =
  "This work includes material taken from the System Reference Document 5.1 (“SRD 5.1”) by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.";

export type Clearance =
  | {
      ok: true;
      // The licence it leaves under: "own" for the author's own work.
      licence: Licence;
      // A line the export must carry, or "" for none.
      notice: string;
      ai: boolean;
      provenance: Provenance | null;
    }
  | { ok: false; reason: string };

const fromSrd = (provenance: Provenance) => /\bSRD\b|system reference document/i.test(`${provenance.from ?? ""} ${provenance.source ?? ""}`);

// Whether an entry may leave, and what it carries when it does. An entry
// brought in with no known licence stays its owner's (provenance-logic.ts
// isPrivateProvenance): exporting it would hand it on, so it is refused with
// the way to lift that. The author's own work, an SRD 5.1 copy and anything
// under an open licence leave, each with the notice its licence asks for.
export function clearanceOf(entry: Pick<ExportEntry, "name" | "data">): Clearance {
  const provenance = provenanceOf(entry.data);
  if (provenance?.licence === "unknown") {
    return {
      ok: false,
      reason: `${entry.name} was brought in with no known licence, so it stays for your own use. If you may share it, pick its licence under "Credit and licence" in the entry.`,
    };
  }
  const ai = Boolean(provenance?.ai) || provenance?.origin === "drafted";
  const licence: Licence = provenance?.licence ?? (provenance?.origin === "copied" && fromSrd(provenance) ? "cc-by-4.0" : "own");
  return { ok: true, licence, notice: noticeOf(entry.name, provenance, licence), ai, provenance };
}

function noticeOf(name: string, provenance: Provenance | null, licence: Licence): string {
  if (!provenance) return "";
  if (provenance.origin === "copied" && fromSrd(provenance)) return SRD_ATTRIBUTION;
  const credit = [provenance.authors?.length ? `by ${provenance.authors.join(", ")}` : "", provenance.source ? `from ${provenance.source}` : "", provenance.url ?? ""].filter(Boolean).join(", ");
  switch (licence) {
    case "cc-by-4.0":
      return fromSrd(provenance)
        ? SRD_ATTRIBUTION
        : `${name}${credit ? `, ${credit},` : ""} is licensed under CC-BY-4.0 (https://creativecommons.org/licenses/by/4.0/) and may have been changed in Open Game Master.`;
    case "ogl-1.0a":
      return `${name}${credit ? `, ${credit},` : ""} is Open Game Content under the Open Game License 1.0a: share it with the licence's full text and its Section 15 notices.`;
    case "orc":
      return `${name}${credit ? `, ${credit},` : ""} is licensed under the ORC License: keep its notices when you share it.`;
    case "cc0":
    case "own":
    case "unknown":
      // A copy of an open book's row that names no licence: its document is
      // in the content pack because its licence lets it be.
      return provenance.origin === "copied" && provenance.from ? `${name} is open content from ${provenance.from}: keep that book's licence notice when you share it.` : "";
  }
}

// What a format writes for one entry: its piece of the file (the writer's own
// shape), the parts of the entry the format has no place for, in plain words.
export type Written<T> = { value: T; lost: string[] };

// A file the export hands over.
export type ExportFile = { name: string; text: string };

// A file's name, as the adventure book names its PDF (slugOf), at most 60
// long.
export function fileStem(name: string, fallback = "export"): string {
  return slugOf(name).slice(0, 60).replace(/_+$/, "") || fallback;
}

// Names that stay apart in a zip: a second "Goblin" is "Goblin-2".
export function uniqueNames(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const key = name.toLowerCase();
    const count = (seen.get(key) ?? 0) + 1;
    seen.set(key, count);
    if (count === 1) return name;
    const dot = name.lastIndexOf(".");
    return dot > 0 ? `${name.slice(0, dot)}-${count}${name.slice(dot)}` : `${name}-${count}`;
  });
}
