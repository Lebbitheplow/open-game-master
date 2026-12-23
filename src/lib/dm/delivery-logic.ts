// How a line of dialogue is said: whispered, shouted, through tears. Two
// readings find it, and neither writes anything into the story:
//
// - the claims reader, beside who speaks the line (claims-logic.ts), stored
//   with that line (speech.ts SpokenLine.how) and never in its words;
// - the line's own tag ("...," she whispers), read here when the passage is
//   voiced (src/lib/tts-segments.ts). It costs no model call, so a person's
//   narration, an unread reply, a line nobody the table knows speaks ("a
//   hooded figure whispers") and a passage written before this all have it.
//
// Directions kept in the prose itself ("[whisper] Come here.") would have to
// be taken out again by the transcript, the chronicle, the exports, every
// translation and the prompt that reads the story back, and a direction
// inside a line's quotation marks hides the line from its speaker. Pure.

import { QUOTE_OPEN } from "./quote-logic.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

export const DELIVERIES = ["whisper", "soft", "shout", "laugh", "cry", "angry", "afraid"] as const;
export type Delivery = (typeof DELIVERIES)[number];

export function normalizeDelivery(raw: unknown): Delivery | undefined {
  return DELIVERIES.find((delivery) => delivery === raw);
}

// The same delivery in words, for a voice that takes directions
// (src/lib/tts-backend.ts). Finishes the sentence "Read it ...".
export const DELIVERY_DIRECTIONS: Record<Delivery, string> = {
  whisper: "in a whisper, with almost no voice",
  soft: "quietly and gently",
  shout: "shouting at the top of the voice",
  laugh: "laughing while speaking",
  cry: "through tears, the voice breaking",
  angry: "in anger",
  afraid: "in fear, the voice trembling",
};

// The verbs of a tag that whispers or shouts, by their stems, in every table
// language. Only these two: they are the ones a listener misses, and a tag
// says them outright. The rest is the reader's to tell.
const VERBS: Record<TableLanguage, { whisper: string; shout: string }> = {
  // "...," she says over the shouting crowd: a shout with an article is
  // something she hears, not how she says it.
  english: { whisper: "whisper", shout: "(?<!(?<!\\p{L})(?:the|a|of|their) )(?:shout|yell|bellow|scream|roar)" },
  danish: { whisper: "hvisk", shout: "råb|skrig|skreg|brøl" },
  dutch: { whisper: "fluister", shout: "schreeuw|brul" },
  finnish: { whisper: "kuiska|kuiski", shout: "huuta|huusi|huuda|karju|kilju" },
  french: { whisper: "chuchot|murmur", shout: "cri(?:e|a|é)|hurl" },
  german: { whisper: "flüster|wisper|raunt", shout: "schrei|schrie|brüll" },
  hungarian: { whisper: "suttog", shout: "kiált|kiabál|ordít|üvölt" },
  indonesian: { whisper: "(?:ber|mem)?bisik", shout: "(?:ber|men)?teriak" },
  irish: { whisper: "ch?ogair|ch?ogar|gcogar", shout: "scread|bh?éic|liúigh" },
  italian: { whisper: "sussurr|bisbigli", shout: "grid(?:a|ò)|url(?:a|ò)" },
  norwegian: { whisper: "hvisk|kviskr", shout: "rop(?:er|te)|skrik|skrek|brøl" },
  portuguese: { whisper: "sussurr|cochich", shout: "grit(?:a|o)|berr(?:a|o)" },
  russian: { whisper: "(?:про|за)?шепт|(?:про|за)?шепч|шепн|шёпот", shout: "(?:за|вы|про)?крич|(?:вы|вс)?крикн|(?:за)?ор(?:ёт|ал)" },
  spanish: { whisper: "susurr", shout: "grit(?:a|ó|o)|chill(?:a|ó)" },
  swedish: { whisper: "viska", shout: "rop(?:ar|ade)|skrik|skrek|vrål" },
  turkish: { whisper: "fısılda", shout: "bağır|haykır" },
};

// Letters by Unicode: \b takes "é" or "ş" for a gap.
const PATTERNS = Object.fromEntries(
  Object.entries(VERBS).map(([language, verbs]) => [
    language,
    { whisper: new RegExp(`(?<!\\p{L})(?:${verbs.whisper})`, "iu"), shout: new RegExp(`(?<!\\p{L})(?:${verbs.shout})`, "iu") },
  ]),
) as Record<TableLanguage, { whisper: RegExp; shout: RegExp }>;

const firstWords = (text: string, count: number) => text.trim().split(/\s+/).slice(0, count).join(" ");

// How the quoted line at [start, end) of a passage is said, by its own tag:
// the words after it up to the sentence's end, or the lead-in before it that
// ends on a comma or a colon. A verb further off tells of somebody else
// ("...," says Marla over the shouting crowd), so only a tag's first words
// count, and fewer of them when the words after the line open a sentence of
// their own ("Run!" Marla yells. / "Run." Marla hears a scream.).
export function deliveryInTag(text: string, start: number, end: number, language: TableLanguage | undefined): Delivery | undefined {
  const patterns = language ? PATTERNS[language] : undefined;
  if (!patterns) {
    return undefined;
  }
  const said = (words: string) => (patterns.whisper.test(words) ? "whisper" : patterns.shout.test(words) ? "shout" : undefined);
  const after = text.slice(end).split(/[.!?…\n]/)[0].split(QUOTE_OPEN)[0].replace(/^[\s,–—-]+/, "");
  const tag = said(firstWords(after, /^\p{Lu}/u.test(after) ? 3 : 5));
  if (tag) {
    return tag;
  }
  const before = text.slice(0, start).split(/[.!?…\n]/).at(-1)?.split(QUOTE_OPEN).at(-1)?.trimEnd() ?? "";
  return /[,:]$/.test(before) ? said(before.trim().split(/\s+/).slice(-4).join(" ")) : undefined;
}
