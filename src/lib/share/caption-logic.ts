// The words that go with a shared picture or file: the player's title, their
// tags and the credit link. Tags belong in the post's text, where a platform
// reads them, never drawn on the picture. Pure (scripts/test-share-card.mjs).

import { asciiSlugOf, textKey } from "@/lib/language/text-logic";

export const OGM_SITE = "https://opengamemaster.com";
export const CREDIT_WORDS = "Made with Open Game Master";
// The credit every post's text ends with, the link last so a platform turns
// it into a link (and previews it).
export const CREDIT_LINE = `${CREDIT_WORDS} ${OGM_SITE}`;

// Offered under the Tags field, to tap rather than type. Never a trademarked
// game name: the player may type one, the app does not suggest it.
export const SUGGESTED_TAGS = ["ttrpg", "OpenGameMaster", "tabletop", "fantasy", "rpg"] as const;

export const MAX_TAGS = 12;
export const MAX_TITLE = 90;

// One tag as a platform reads it: a leading #, no spaces or punctuation
// inside (letters of any script, digits and underscores stay). Empty when
// nothing is left.
export function normalizeTag(raw: string): string {
  const body = raw
    .trim()
    .replace(/^#+/, "")
    .replace(/[^\p{L}\p{M}\p{N}_]+/gu, "");
  return body ? `#${body.slice(0, 40)}` : "";
}

// Tags typed in one go ("dice, #nat20 cleric") or one at a time, normalized,
// without repeats (compared without case), at most MAX_TAGS.
export function parseTags(input: string | string[]): string[] {
  const parts = Array.isArray(input) ? input : input.split(/[\s,]+/);
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const part of parts) {
    const tag = normalizeTag(part);
    const key = textKey(tag);
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
    if (tags.length >= MAX_TAGS) break;
  }
  return tags;
}

export function cleanTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().slice(0, MAX_TITLE);
}

// The post's text: the title (or what the card is of), the tags, and the
// credit with the link last, so it is the one link a platform previews.
export function buildCaption(input: { title?: string; fallback?: string; tags?: string[] }): string {
  return [captionWords(input), CREDIT_LINE].filter(Boolean).join("\n\n");
}

// The caption without its credit line, for a platform that takes the link
// apart from the words (src/lib/share/social-logic.ts).
export function captionWords(input: { title?: string; fallback?: string; tags?: string[] }): string {
  const title = cleanTitle(input.title ?? "") || cleanTitle(input.fallback ?? "");
  const tags = parseTags(input.tags ?? []);
  return [title, tags.join(" ")].filter(Boolean).join("\n\n");
}

// A file name from the title or what the card is of: ASCII so every share
// sheet and file system takes it, "open-game-master" when nothing is left
// (a title in another script).
export function shareFileName(label: string, extension: "png" | "pdf"): string {
  const slug = asciiSlugOf(label).replace(/_/g, "-").slice(0, 60).replace(/-+$/, "");
  return `${slug || "open-game-master"}.${extension}`;
}
