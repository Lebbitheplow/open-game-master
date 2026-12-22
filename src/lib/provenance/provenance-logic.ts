// Where a homebrew or bestiary entry came from, recorded by the code that
// made it so the author fills nothing in: written here, copied from SRD 5.1
// (or another open source in the content pack), read from a file or pasted
// text, converted from another tool's format, or drafted by a model. The
// credit (authors, source, address, version, licence) is optional and the
// author's to add.
//
// It lives in the entry's own data under `provenance`, so everything that
// already copies an entry's data carries it with no work of its own: a
// workshop bundle, a version kept before a save, a duplicate, a campaign
// import. The database rim (src/lib/db/homebrew.ts) holds the two rules the
// author cannot undo from a form: the origin an entry arrived with stays, and
// once a model wrote any part of it, it says so for good.
//
// This is the module importers and exporters read and write: build one with
// `importedProvenance` or `convertedProvenance`, put it on an entry's data
// with `withProvenance`, and read any entry's back with `provenanceOf`. Pure.

import { textKey } from "../language/text-logic.ts";

export const PROVENANCE_ORIGINS = ["made", "copied", "imported", "converted", "drafted"] as const;
export type ProvenanceOrigin = (typeof PROVENANCE_ORIGINS)[number];

// The licences an entry's credit can name. A fixed list rather than free
// text, so "can this be shared" is a question code can answer.
export const LICENCES = ["cc-by-4.0", "ogl-1.0a", "cc0", "orc", "own", "unknown"] as const;
export type Licence = (typeof LICENCES)[number];

export const LICENCE_LABELS: Record<Licence, string> = {
  "cc-by-4.0": "CC-BY-4.0",
  "ogl-1.0a": "OGL 1.0a",
  cc0: "CC0",
  orc: "ORC",
  own: "The author's own work",
  unknown: "Unknown",
};

// The file formats an import names. Open, so a later importer adds its own
// without a change here; these are the ones the app writes today.
export const IMPORT_FORMATS = {
  paste: "pasted text",
  pdf: "PDF",
  docx: "Word document",
  markdown: "Markdown",
  text: "plain text",
  notes: "notes archive",
  bundle: "workshop bundle",
} as const;

export type Provenance = {
  origin: ProvenanceOrigin;
  // How it arrived, for imported and converted entries: the format's name
  // (IMPORT_FORMATS or another tool's, "5etools JSON") and the file it was
  // read from, "" for pasted text.
  format?: string;
  file?: string;
  // Copied: what it was copied from ("SRD 5.1", a pack document's title).
  from?: string;
  // The credit, all optional.
  authors?: string[];
  // Who converted it into the format it arrived in, and when its source
  // was released, as another tool's file credits them (5etools
  // `convertedBy` and `dateReleased`): facts of the source, kept as they
  // arrived.
  convertedBy?: string[];
  released?: string;
  source?: string;
  url?: string;
  version?: string;
  licence?: Licence;
  // A model wrote some part of it. Never cleared once set.
  ai?: boolean;
  // When it arrived (an ISO date), for imports.
  at?: string;
};

export const PROVENANCE_LIMITS = { authors: 8, author: 80, source: 160, url: 400, version: 40, format: 60, file: 200, from: 160, released: 40 } as const;

const text = (value: unknown, max: number): string | undefined => {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim().slice(0, max);
  return trimmed || undefined;
};

// Only an http(s) address is kept: a credit link is opened by whoever reads
// the entry, and a javascript: one would run in their page.
function safeUrl(value: unknown): string | undefined {
  const raw = text(value, PROVENANCE_LIMITS.url);
  if (!raw) return undefined;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

// Any value read back as a provenance, or null when it is not one. What a
// bundle, a form or an old row carries is never trusted as it arrived.
export function readProvenance(raw: unknown): Provenance | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const origin = PROVENANCE_ORIGINS.find((value) => value === record.origin);
  if (!origin) return null;
  const names = (value: unknown) =>
    Array.isArray(value)
      ? [...new Set(value.map((author) => text(author, PROVENANCE_LIMITS.author)).filter((author): author is string => Boolean(author)))].slice(0, PROVENANCE_LIMITS.authors)
      : [];
  const authors = names(record.authors);
  const convertedBy = names(record.convertedBy);
  const released = text(record.released, PROVENANCE_LIMITS.released);
  const licence = LICENCES.find((value) => value === record.licence);
  const out: Provenance = { origin };
  const format = text(record.format, PROVENANCE_LIMITS.format);
  const file = text(record.file, PROVENANCE_LIMITS.file);
  const from = text(record.from, PROVENANCE_LIMITS.from);
  const source = text(record.source, PROVENANCE_LIMITS.source);
  const url = safeUrl(record.url);
  const version = text(record.version, PROVENANCE_LIMITS.version);
  const at = typeof record.at === "string" && /^\d{4}-\d{2}-\d{2}/.test(record.at) ? record.at.slice(0, 24) : undefined;
  if (format) out.format = format;
  if (file) out.file = file;
  if (from) out.from = from;
  if (authors.length) out.authors = authors;
  if (convertedBy.length) out.convertedBy = convertedBy;
  if (released) out.released = released;
  if (source) out.source = source;
  if (url) out.url = url;
  if (version) out.version = version;
  if (licence) out.licence = licence;
  if (record.ai === true) out.ai = true;
  if (at) out.at = at;
  return out;
}

type CopiedFromLike = { name?: unknown; source?: unknown; document?: unknown };

// The content pack's SRD document, and the licence the SRD 5.1 is offered
// under that the app credits on /licenses.
const SRD_DOCUMENT = "wotc-srd";

// An entry's provenance: the one it carries, or, for an entry saved before
// provenance was kept, what its own data says (a copy of a catalog row says
// what it was copied from). Null when nothing says.
export function provenanceOf(data: Record<string, unknown> | null | undefined): Provenance | null {
  if (!data) return null;
  const stored = readProvenance(data.provenance);
  if (stored) return stored;
  const copied = data.copiedFrom as CopiedFromLike | undefined;
  if (copied && typeof copied === "object" && copied.source !== "homebrew") return copiedProvenance(copied);
  return null;
}

// A licence as a document or a file names it ("Open Gaming License",
// "Creative Commons Attribution 4.0", "CC-BY-4.0"), or null when it names
// none this list holds. For an importer reading a source's own metadata.
export function licenceFromText(value: unknown): Licence | null {
  const raw = typeof value === "string" ? value.toLowerCase() : "";
  if (!raw) return null;
  if (/\bcc[- ]?0\b|creative commons 0|creative commons zero|public domain/.test(raw)) return "cc0";
  if (/cc[- ]?by(?:[- ]4\.0)?\b|creative commons attribution/.test(raw)) return "cc-by-4.0";
  if (/\bogl\b|open gam(?:e|ing) licen[cs]e/.test(raw)) return "ogl-1.0a";
  if (/\borc\b/.test(raw)) return "orc";
  return null;
}

export function madeHere(): Provenance {
  return { origin: "made" };
}

// A copy of a published or bundled catalog row: SRD 5.1 for the SRD's own
// rows and the bundled tables, else the pack document it names.
export function copiedProvenance(copied: CopiedFromLike): Provenance {
  const document = typeof copied.document === "string" ? copied.document : "";
  const srd = copied.source === "bundled" || !document || document === SRD_DOCUMENT || /systems? reference document|^5e core rules$/i.test(document);
  return srd ? { origin: "copied", from: "SRD 5.1", licence: "cc-by-4.0" } : { origin: "copied", from: document.slice(0, PROVENANCE_LIMITS.from) };
}

export function importedProvenance(input: { format: string; file?: string; at?: string; licence?: Licence; source?: string; authors?: string[]; ai?: boolean }): Provenance {
  return readProvenance({ origin: "imported", licence: "unknown", ...input }) ?? { origin: "imported", licence: "unknown" };
}

export function convertedProvenance(input: { format: string; file?: string; at?: string; licence?: Licence; source?: string; authors?: string[]; url?: string; version?: string; convertedBy?: string[]; released?: string }): Provenance {
  return readProvenance({ origin: "converted", licence: "unknown", ...input }) ?? { origin: "converted", licence: "unknown" };
}

// Drafted by a model: the workshop's own (a creature drafted from an idea,
// a world outline's monster, a session's proposals) with nothing more to
// say, or a GM's own AI client over MCP, which names itself and the time
// (src/lib/agents/authoring-tools.ts).
export function draftedProvenance(input: { source?: string; at?: string } = {}): Provenance {
  return readProvenance({ origin: "drafted", ai: true, ...input }) ?? { origin: "drafted", ai: true };
}

// Records with no data object of their own (a lore entry, a WorldForge
// entry) say a model drafted them with this tag, which they already keep,
// show, search and carry in a bundle; `taggedProvenance` reads it back as
// the same drafted provenance a homebrew entry stores, so one line
// (src/app/workshop/ProvenanceLine.tsx) shows both.
export const AI_DRAFT_TAG = "ai-draft";

export function withAiTag(tags: readonly string[]): string[] {
  return tags.some((tag) => textKey(tag) === textKey(AI_DRAFT_TAG)) ? [...tags] : [...tags, AI_DRAFT_TAG];
}

export function taggedProvenance(tags: readonly string[] | null | undefined): Provenance | null {
  return (tags ?? []).some((tag) => textKey(tag) === textKey(AI_DRAFT_TAG)) ? draftedProvenance() : null;
}

// Whether a model wrote any part of an entry, from its data.
export function aiWrote(data: Record<string, unknown> | null | undefined): boolean {
  return provenanceOf(data)?.ai === true;
}

// The same provenance, saying a model wrote part of it.
export function withAi(provenance: Provenance | null): Provenance {
  return { ...(provenance ?? madeHere()), ai: true };
}

export function withProvenance<T extends Record<string, unknown>>(data: T, provenance: Provenance | null): T {
  if (!provenance) {
    if (!("provenance" in data)) return data;
    const rest = { ...data };
    delete (rest as Record<string, unknown>).provenance;
    return rest;
  }
  return { ...data, provenance };
}

// What a new entry is stored with: the provenance its maker declared (an
// importer's, a duplicate's inherited one), else a catalog copy's, else
// written here.
export function provenanceForCreate(data: Record<string, unknown>): Provenance {
  return provenanceOf(data) ?? madeHere();
}

// What a save keeps. The origin and how it arrived are the stored entry's
// (an author retyping the form cannot make an import "made here"), the
// credit is the save's when it sends a provenance at all (a save that sends
// none, an app older than this, keeps the stored one), and a model's part is never
// forgotten: a save that does not say so keeps it, and one that does adds
// it. An entry stored before provenance was kept takes what the save sends,
// or stays without.
export function mergeProvenance(stored: unknown, incoming: unknown): Provenance | null {
  const before = readProvenance(stored);
  const after = readProvenance(incoming);
  if (!before) return after;
  if (!after) return before;
  const merged: Provenance = { origin: before.origin };
  for (const key of ["format", "file", "from", "at", "released"] as const) {
    const value = before[key];
    if (value) merged[key] = value;
  }
  if (before.convertedBy?.length) merged.convertedBy = before.convertedBy;
  // The credit is the author's to write and to clear: the save's, whole.
  for (const key of ["source", "url", "version", "licence"] as const) {
    const value = after[key];
    if (value) (merged as Record<string, unknown>)[key] = value;
  }
  if (after.authors?.length) merged.authors = after.authors;
  if (before.ai || after.ai) merged.ai = true;
  return merged;
}

// Content brought in with no known licence stays its owner's: it plays at
// their table, and anything that would hand it on (a bundle, a world pack)
// is marked for their own use only. The author's own work, an open licence
// or anything written here is free to share.
//
// "Unknown" is said, not assumed: the importers of outside text and files
// say it (importedProvenance), while an entry from an OGM workshop bundle
// that carried no provenance is its sharer's deliberate share, already
// marked when it was private (src/lib/db/private-sources.ts).
export function isPrivateProvenance(provenance: Provenance | null | undefined): boolean {
  if (!provenance) return false;
  if (provenance.origin !== "imported" && provenance.origin !== "converted") return false;
  return provenance.licence === "unknown";
}

// The one plain line that says why.
export const PRIVATE_LINE = "Brought in with no known licence, so it stays yours: it plays at your table, and a bundle that carries it is for your own use. Pick its licence to share it.";

// The mark a bundle carrying private entries is given (bundle-schema.ts
// privateSource), naming the first few.
export function privateMarkOf(names: string[]): string {
  if (!names.length) return "";
  const shown = names.slice(0, 3).join(", ");
  return `Brought in with no known licence: ${shown}${names.length > 3 ? ` and ${names.length - 3} more` : ""}`.slice(0, 200);
}

// The quiet line an entry shows, as parts the screen words through its
// translator: what it is ("Imported from pasted text"), then the credit
// and the model's part, each one short.
export type ProvenanceParts = {
  origin: { key: string; vars: Record<string, string> };
  licence?: string;
  credit?: string;
  ai: boolean;
  isPrivate: boolean;
};

export function provenanceParts(provenance: Provenance): ProvenanceParts {
  const origin = ((): ProvenanceParts["origin"] => {
    switch (provenance.origin) {
      case "made":
        return { key: "Made here", vars: {} };
      case "copied":
        return { key: "Copied from {from}", vars: { from: provenance.from ?? "the books" } };
      case "imported":
        return provenance.file
          ? { key: "Imported from {file} ({format})", vars: { file: provenance.file, format: provenance.format ?? "a file" } }
          : { key: "Imported from {format}", vars: { format: provenance.format ?? "a file" } };
      case "converted":
        return provenance.file
          ? { key: "Converted from {format}, {file}", vars: { format: provenance.format ?? "another tool's format", file: provenance.file } }
          : { key: "Converted from {format}", vars: { format: provenance.format ?? "another tool's format" } };
      case "drafted":
        return { key: "Drafted by a model", vars: {} };
    }
  })();
  const credit = [
    provenance.authors?.join(", "),
    provenance.source,
    provenance.version ? `v${provenance.version.replace(/^v/i, "")}` : "",
    provenance.released ?? "",
    provenance.convertedBy?.length ? `converted by ${provenance.convertedBy.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(", ");
  return {
    origin,
    ...(provenance.licence ? { licence: LICENCE_LABELS[provenance.licence] } : {}),
    ...(credit ? { credit } : {}),
    // "Drafted by a model" already says it.
    ai: Boolean(provenance.ai) && provenance.origin !== "drafted",
    isPrivate: isPrivateProvenance(provenance),
  };
}

// The same line in English, for places with no translator (a bundle's
// report, a log).
export function provenanceLine(provenance: Provenance): string {
  const parts = provenanceParts(provenance);
  const origin = parts.origin.key.replace(/\{(\w+)\}/g, (_, key: string) => parts.origin.vars[key] ?? "");
  return [origin, parts.credit, parts.licence ? `licence ${parts.licence}` : "", parts.ai ? "a model wrote part of it" : ""].filter(Boolean).join(" · ");
}
