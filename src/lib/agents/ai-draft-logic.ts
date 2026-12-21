// The mark an entry carries when a GM's own AI client drafted it over MCP
// (src/lib/agents/authoring-tools.ts). It is written in the shape of the
// per-entry provenance the workshop's importers keep under `provenance`
// (origin "drafted", ai: true, where it came from and when), so the reader
// that shows an entry's origin reads it as any other provenance; and like
// that record's AI flag it is never taken off by a later save: once a model
// wrote part of an entry, the entry says so.
//
// Records with no data object of their own say it the way they already can:
// a lore entry or a WorldForge entry by a tag, a roll table by its own flag.
// Pure.

import { textKey } from "../language/text-logic.ts";

export const AI_DRAFT_TAG = "ai-draft";

export type AiDraftMark = { origin: "drafted"; ai: true; source?: string; at?: string };

const SOURCE_MAX = 160;

export function aiDraftMark(source: string, at: string): AiDraftMark {
  const said = source.replace(/\s+/g, " ").trim().slice(0, SOURCE_MAX);
  return { origin: "drafted", ai: true, ...(said ? { source: said } : {}), ...(/^\d{4}-\d{2}-\d{2}/.test(at) ? { at: at.slice(0, 24) } : {}) };
}

// A mark as sent or stored, or null when it is not one. Anything else under
// `provenance` is left to the code that owns that field.
export function readAiDraftMark(raw: unknown): AiDraftMark | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.ai !== true) return null;
  return aiDraftMark(typeof record.source === "string" ? record.source : "", typeof record.at === "string" ? record.at : "");
}

// An entry's data with the mark a request carried, when it carried one.
export function withAiMark<T extends Record<string, unknown>>(data: T, sent: unknown): T {
  const mark = readAiDraftMark(sent);
  return mark ? { ...data, provenance: mark } : data;
}

// A save over an AI-drafted entry keeps its mark: the editor sends the
// fields it shows, and the mark is not one of them.
export function keepAiMark(before: Record<string, unknown>, after: Record<string, unknown>): Record<string, unknown> {
  const was = readAiDraftMark(before.provenance);
  if (!was) return after;
  const now = after.provenance;
  if (readAiDraftMark(now)) return after;
  if (now && typeof now === "object" && !Array.isArray(now)) return { ...after, provenance: { ...(now as Record<string, unknown>), ai: true } };
  return { ...after, provenance: was };
}

export function isAiDrafted(data: Record<string, unknown> | null | undefined): boolean {
  return Boolean(data && readAiDraftMark(data.provenance));
}

// A tag list with the AI-draft tag on it, once, however the GM wrote it.
export function withAiTag(tags: readonly string[]): string[] {
  const mark = textKey(AI_DRAFT_TAG);
  return tags.some((tag) => textKey(tag) === mark) ? [...tags] : [...tags, AI_DRAFT_TAG];
}
