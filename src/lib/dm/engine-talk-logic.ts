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

const SENTENCE = /[^.!?\n]+(?:[.!?]+["'”’)\]*_]*)?\s*|\s+/gu;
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
    "\\bthe (?:server|engine) (?:(?:has|had|will|would|is|was|can|must|going|to|already|now|then|just|also) ){0,3}(?:resolv|record|track|enforc|appl(?:y|ie)|treat|block)(?:e|ed|es|d|s|ing)?\\b",
    "\\bthe (?:server|engine) (?:has |had |already )?rolled\\b",
    // "The server will roll each save one at a time": the dice, never a
    // serving girl's eyes or an engine down its track.
    "\\bthe (?:server|engine) (?:(?:will|would|is|going|to|now|then|just|also) ){0,3}roll(?:s|ing)?\\b[^.!?\\n]{0,40}\\b(?:saves?|saving throws?|checks?|dice|die|d20|attacks?|damage|initiative)\\b",
    // "The man's story is registered with the party" (issue 1681): what a
    // call wrote down, told as a thing that happened in the room.
    "\\b(?:is|are|was|were|been|gets?) (?:now |already )?(?:registered|logged|tracked|recorded) (?:with|for|to) the party\\b",
    "\\b(?:is|are|was|were|been|gets?) (?:now |already )?(?:registered|logged|tracked|recorded|updated) (?:on|in) (?:the |his |her |their |your )?(?:character sheets?|sheets?|quest log|roster of npcs|npc list)\\b",
    "\\bthe game state\\b",
    // The next group is from the full arc run of 2026-12-28 (#64, #71): the
    // GM's working notes, the sheet's and the rulebook's words, and a turn
    // order read out as one.
    // The GM's own chores only: a letter in the story says "Let me have it, or
    // the river takes the town."
    "^[\\s*_]*(?:now,? )?let me (?:check|resolve|roll|process|verify|update|tick|record|apply|handle|set up|advance the|place (?:them|the (?:party|tokens?|foes|enem\\p{L}+)))\\b",
    "^[\\s*_]*(?:the fight is paid|now,? (?:for )?the aftermath|the table is reading|the party is split)(?=[.:!]|$)",
    "\\bon (?:her|his|their|the|your) spell list\\b",
    "\\bhas no such spell\\b",
    "\\b(?:STR|DEX|CON|INT|WIS|CHA) (?:save|check|saving throw)s?\\b",
    "\\btoo soon (?:since|to count)\\b[^.!?\\n]*\\b(?:rest|sleep)\\b",
    "\\bcounts? as an? (?:short|long) rest\\b",
    "\\bfull long rest\\b",
    "\\bserver of the\\b",
    "\\bfor an? \\p{L}+ of (?:her|his|their|your) level\\b",
    "\\bact before [^.!?\\n]{1,40}\\bturn\\b",
    "\\bturn resolves\\b",
    "\\bwas declared but\\b",
    "\\bspell was never cast\\b",
    "\\bnothing (?:(?:was|is|has been) )?spent(?=[.,!]|$)",
    "\\b(?:is|are) (?:still )?(?:indifferent|hostile|friendly) to the party\\b",
  ].join("|"),
  "iu",
);

// Words of the engine's inside a sentence that is otherwise the story's: they
// go and the sentence stays.
const TUCKED_IN: readonly [RegExp, string][] = [
  // "at twenty-five on the stealth ladder he crosses the last hundred yards"
  [/(?<!\p{L})at [\p{L}\d-]+ on the \p{L}+ ladder,? /giu, ""],
  // "She is indifferent to them, guarded, and she has no reason yet ..."
  [/(?<!\p{L})(is|are) (?:still )?(?:indifferent|hostile|friendly) to (?:them|you|the party), (?=\p{L}+(?:,| and))/giu, "$1 "],
];

// A clause this long told something before the engine's words began.
const STORY_WORDS = 7;
// The engine's words tacked on to a sentence of the story's own: "the wind
// has the ridge, and the server will roll each save". The story keeps its half,
// without the "and as" that led on to the rest.
const TACKED_ON = /^([\s\S]*?\S),?\s+(?:(?:and|but|so|then|while|as|because)\s+)+(?=the (?:server|engine)\b)/i;
const MIN_KEPT_WORDS = 4;

const DASH = /\s*[\u2014\u2013]\s*/;
const END = /[.!?]+["'”’)\]]*\s*$/;

// One sentence with its engine talk taken out: nothing left when the whole
// of it is the engine's, the sentence less its dashed aside otherwise.
function toldWithout(sentence: string): string {
  const tail = /\s*$/.exec(sentence)?.[0] ?? "";
  const body = sentence.slice(0, sentence.length - tail.length);
  // The story ran on into it: "The road runs flat and grey for the first hour
  // of the march, and then the server of the day stops them: ...".
  const from = ENGINE_WORDS.exec(body)?.index ?? 0;
  const turn = [...body.slice(0, from).matchAll(/[,;:] (?:and |but )?(?:then )?|\s*[\u2014\u2013]\s*/gu)].at(-1);
  const head = turn && /^[;:]|(?:and|but|then) $/.test(turn[0]) ? body.slice(0, turn.index) : "";
  if ((head.match(/\p{L}+/gu)?.length ?? 0) >= STORY_WORDS && !DASH.test(body)) {
    return `${head}.${tail}`;
  }
  // Both halves of "Wren has no such spell, no Fog Cloud on her list" are the
  // sheet's; the second alone could be a guest list's.
  if (/\bhas no such spell\b/i.test(body)) {
    return tail;
  }
  const parts = body.split(DASH);
  const kept = parts.filter((part) => !ENGINE_WORDS.test(part));
  if (!kept.length || kept.length === parts.length || !kept.join("").trim()) {
    const own = TACKED_ON.exec(body)?.[1] ?? "";
    return own.split(/\s+/).length >= MIN_KEPT_WORDS && !ENGINE_WORDS.test(own) ? `${own.replace(/[,;:]+$/, "")}${END.exec(body)?.[0].trim() ?? "."}${tail}` : tail;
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
  if (language !== "english") {
    return text;
  }
  const paragraphs = text.split(/(\n{2,})/);
  const out = paragraphs.map((paragraph) => {
    if (OUT_OF_CHARACTER.test(paragraph)) {
      return paragraph;
    }
    let told = "";
    for (const piece of cutPieces(paragraph, SENTENCE)) {
      const said = SPEECH_MARK.test(piece.text) ? piece.text : TUCKED_IN.reduce((sentence, [words, left]) => sentence.replace(words, left), piece.text);
      told += ENGINE_WORDS.test(said) && !SPEECH_MARK.test(said) ? toldWithout(said) : said;
    }
    if (told === paragraph) {
      return paragraph;
    }
    return told.replace(/^[ \t]+/, "").replace(/[ \t]{2,}/g, " ").trimEnd();
  });
  const joined = out.join("");
  return joined === text ? text : joined.replace(/\n{3,}/g, "\n\n").trim();
}
