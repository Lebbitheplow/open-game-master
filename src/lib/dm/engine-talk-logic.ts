// The engine's words in the story's voice, taken out of what the table reads.
//
// A narrator that was just refused a call, or just read a server note, tells
// the table about it as if it were part of the scene: "Pip's perception goes
// unrolled ... nothing that can be pinned to a number", "the table says it is
// no longer her turn to act, and a spell cast off her own turn is refused, not
// fumbled. Nothing was tried, and no slot was spent.", "the roll says the bar
// does not move", "The map is right now", and the server's own note on a
// party that parted, copied out: "The scene follows those who went." (full
// arc run 2026-12-26; the reader's aside kind was asked of all of them and
// filed none). The players are in a flooded tunnel, not at a rules desk.
//
// No model call and no new round: the sentence goes. When the engine's words
// sit in an aside set off by dashes, only the aside goes and the story around
// it stays ("Grusha and Tobin still heave, but there is nothing left to hold
// back"). English phrasings, read at an English table, as the other fixed
// phrasings are (claims-logic.ts metaQuotes); a line somebody says aloud and
// an out-of-character answer, which may well speak of the rules, are left.
//
// Pure, so scripts/test-engine-talk.mjs loads it directly.

import type { TableLanguage } from "../schemas/game-settings-options.ts";
import { cutPieces } from "./quote-logic.ts";

const SENTENCE = /[^.!?\n]+(?:[.!?]+["'”’)\]]*)?\s*|\s+/gu;
const SPEECH_MARK = /["“”„«»]/;
const OUT_OF_CHARACTER = /^[\s*_(>[]*ooc\b/i;

// Each phrasing is one no scene says of itself. "Unrolled" alone is a map on
// a table, and "the server" may carry a tray: both are held to the words that
// make them the engine's.
const ENGINE_WORDS = new RegExp(
  [
    "\\b(?:check|roll|perception|insight|stealth|investigation|arcana|save|attack)\\b[^.!?\\n]{0,30}\\bunrolled\\b",
    "\\bpinned to a number\\b",
    "\\bthe table says (?:it|that|she|he|they)\\b",
    "\\brefused,? not fumbled\\b",
    "\\bno (?:spell )?slot (?:was|is|has been|had been) spent\\b",
    "\\b(?:the|a|that) roll (?:that )?says\\b",
    "\\bthe (?:dice|die) says?\\b",
    "\\bthe map is (?:right|correct) now\\b",
    "\\bthe map (?:is|has been) (?:corrected|fixed|updated)\\b",
    "\\bthe scene follows those who\\b",
    "\\bholds the others for now\\b",
    "\\bthe (?:server|engine) (?:has |had |already )?(?:resolved|rolled|recorded|tracked|enforced|applied|treats|blocks|records|tracks|enforces|resolves|applies)\\b",
    "\\bthe game state\\b",
  ].join("|"),
  "i",
);

const DASH = /\s*[\u2014\u2013]\s*/;
const END = /[.!?]+["'”’)\]]*\s*$/;

// One sentence with its engine talk taken out: nothing left when the whole
// of it is the engine's, the sentence less its dashed aside otherwise.
function toldWithout(sentence: string): string {
  const tail = /\s*$/.exec(sentence)?.[0] ?? "";
  const body = sentence.slice(0, sentence.length - tail.length);
  const parts = body.split(DASH);
  const kept = parts.filter((part) => !ENGINE_WORDS.test(part));
  if (!kept.length || kept.length === parts.length || !kept.join("").trim()) {
    return tail;
  }
  let told = kept.join(" \u2014 ").trim();
  if (ENGINE_WORDS.test(parts[0])) {
    told = told.charAt(0).toUpperCase() + told.slice(1);
  }
  if (!END.test(told)) {
    told = `${told.replace(/[,;:]+$/, "")}${END.exec(body)?.[0].trim() ?? "."}`;
  }
  return `${told}${tail}`;
}

export function withoutEngineTalk(text: string, language: TableLanguage): string {
  if (language !== "english" || !ENGINE_WORDS.test(text)) {
    return text;
  }
  const paragraphs = text.split(/(\n{2,})/);
  const out = paragraphs.map((paragraph) => {
    if (OUT_OF_CHARACTER.test(paragraph) || !ENGINE_WORDS.test(paragraph)) {
      return paragraph;
    }
    let told = "";
    for (const piece of cutPieces(paragraph, SENTENCE)) {
      told += ENGINE_WORDS.test(piece.text) && !SPEECH_MARK.test(piece.text) ? toldWithout(piece.text) : piece.text;
    }
    return told.replace(/^[ \t]+/, "").replace(/[ \t]{2,}/g, " ").trimEnd();
  });
  const joined = out.join("");
  return joined === text ? text : joined.replace(/\n{3,}/g, "\n\n").trim();
}
