import { featFactsFor } from "@/lib/characters/catalog";
import { textKey } from "@/lib/language/text-logic";
import { featEngineTag } from "@/lib/srd/feat-combat";
import { featTwinOf } from "@/lib/srd/feat-effects";

// How much of a feat's rules its line on the sheet carries. A longer one is
// read whole when the table names it (named-rules.ts).
export const FEAT_LINE_CHARS = 360;

// A feat on the prompt: its name, the tag of what the server applies, the
// feat ODM knows it as when a content pack's feat has the same rules, and
// its rules text (ODM's own words, or the pack's) cut at a word near
// FEAT_LINE_CHARS, saying so: a cut that read as the end had the GM deny what
// the next line of the feat gives (issue 1668). The model used to see the name
// alone, and a Level Up or Tome of Heroes feat meant nothing to it (issue #147).
export function featPromptLine(feat: string, ownerUserId: string | string[] | undefined, campaignId?: string): string {
  const tag = featEngineTag(feat, campaignId);
  const twin = featTwinOf(feat, campaignId);
  const known = twin !== textKey(feat) ? ` (${twin.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())}'s rules)` : "";
  const text = (featFactsFor(feat, ownerUserId)?.desc ?? "").replace(/\s+/g, " ").trim();
  const cut = text.length <= FEAT_LINE_CHARS ? text : `${text.slice(0, FEAT_LINE_CHARS).replace(/\s+\S*$/, "")}... (its text says more)`;
  return `${feat}${known}${tag ? ` ${tag}` : ""}${cut ? `: ${cut}` : ""}`;
}
