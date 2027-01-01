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
import { cutPieces, emphasisBlock } from "./quote-logic.ts";

const SENTENCE = /[^.!?\n]+(?:[.!?]+["'”’)\]*_]*)?\s*|\s+/gu;
const SPEECH_MARK = /["“”„«»]/;
// A letter or a verse set in italics speaks in its writer's voice: "*Let me set
// up the camp before you come.*"
const ITALIC = /^\s*[*_](?![*_])/;
const OUT_OF_CHARACTER = /^[\s*_(>[]*ooc\b/i;
const RULING = /^[\s*_]*\((?:ooc|out of character)\b/i;

// The dice a check can be read off, for "on the stealth ladder".
const SKILLS = "acrobatics|arcana|athletics|deception|history|insight|intimidation|investigation|medicine|nature|perception|performance|persuasion|religion|skill|stealth|survival";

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
    "^[\\s*_]*(?:the fight is paid|now,? (?:for )?the aftermath|the table is reading|the party is split)(?=[.!]|$)",
    "\\bon (?:her|his|their|the|your) spell list\\b",
    "\\bhas no such spell\\b",
    "\\btoo soon (?:since (?:the|your|their|his|her) last|to count as)\\b[^.!?\\n]*\\b(?:rest|sleep)\\b",
    "\\bcounts? as an? (?:short|long) rest\\b",
    "\\bthe server of the (?:day|night|hour|game|table)\\b",
    "\\btoo (?:big|large|small|high|strong|powerful) for an? \\p{L}+ of (?:her|his|their|your) level\\b",
    "\\bturn resolves\\b",
    "\\bwas declared but (?:was )?(?:never|not) (?:landed|made|rolled|resolved|struck)\\b",
    "\\bspell was never cast(?=[.,;!\\u2014\\u2013]|\\s*$)",
    "\\bnothing (?:(?:was|has been) )?spent(?=[.,!]|$)",
    // The attitude alone. "His men are hostile to the party and will not open
    // the gate" tells what they do about it.
    "\\b(?:is|are) (?:still )?(?:indifferent|hostile|friendly) to the party(?: as a whole)?(?=\\s*(?:[.!\\u2014\\u2013]|$))",
    // The next group is from the full epic run of 2027-01-01 (#43), where one
    // passage in six spoke of the rules. What a hero still has to spend this
    // turn, which the table's own screen shows:
    "\\bbonus action\\b",
    "\\bhas (?:still |only )?(?:(?:his|her|their) movement|movement (?:left|and an? (?:re)?action))\\b",
    "\\b(?:has|left is) (?:his|her|their) (?:re)?action\\b(?= left| still| and|,|[.!])",
    "\\baction (?:is|was) spent\\b",
    "\\baction went into\\b",
    "\\bspent every die\\b",
    "\\bno (?:swings?|attacks?|strikes?) left\\b",
    "['\\u2019]s player still owes\\b",
    "\\bturn is still (?:his|hers|theirs)\\b",
    "\\bare (?:all )?held for their turns\\b",
    "\\breadied (?:trigger|action)\\b",
    // A check told as a thing of its own, and a die in somebody's hand:
    `\\b(?:${SKILLS}) check (?:has|had) not (?:yet )?been (?:made|rolled)\\b`,
    "\\bthe d(?:4|6|8|10|12|20)\\b",
    // What a failed look means, explained:
    "^[\\s*_]*(?:that|this|it) (?:is not|isn['\\u2019]t) the same as (?:nothing being|(?:\\p{L}+ ){1,5}being (?:clear|empty|safe|unwatched|there|gone|alone))\\b",
    "\\ba miss (?:here|there) (?:is not|isn['\\u2019]t|only means|means)\\b",
  ].join("|"),
  "iu",
);
// Read with its capitals: "a CON save" is the sheet's, "the con saves him" the
// story's, and "The party is split: Ode at the gate" reads out who is where
// while "is split: half want the bridge" tells an argument.
const SHEET_WORDS = /(?<!\p{L})(?:STR|DEX|CON|INT|WIS|CHA) (?:save|check|saving throw)s?(?!\p{L})|^[\s*_]*The party is split: \p{Lu}/u;
const isEngineTalk = (text: string) => ENGINE_WORDS.test(text) || SHEET_WORDS.test(text);

// Words of the engine's inside a sentence that is otherwise the story's: they
// go and the sentence stays.
const TUCKED_IN: readonly [RegExp, string][] = [
  // "at twenty-five on the stealth ladder he crosses the last hundred yards"
  [new RegExp(`(?<!\\p{L})at [\\p{L}\\d-]+ on the (?:${SKILLS}) ladder,? `, "giu"), ""],
  // "She is indifferent to them, guarded, and she has no reason yet ..."
  [/(?<!\p{L})(is|are) (?:still )?(?:indifferent|hostile|friendly) to (?:them|you|the party), (?=\p{L}+(?:,| and))/giu, "$1 "],
  // "his Survival check reads the room like a chart" is the hero reading it.
  [new RegExp(`(?<!\\p{L})(\\p{Lu}\\p{L}+)['\\u2019]s (?:${SKILLS}) check (?=(?:reads|finds|tells|catches|picks|spots|turns up)(?!\\p{L}))`, "giu"), "$1 "],
  [new RegExp(`(?<!\\p{L})his (?:${SKILLS}) check (?=(?:reads|finds|tells|catches|picks|spots|turns up)(?!\\p{L}))`, "giu"), "he "],
  [new RegExp(`(?<!\\p{L})her (?:${SKILLS}) check (?=(?:reads|finds|tells|catches|picks|spots|turns up)(?!\\p{L}))`, "giu"), "she "],
  // "Fen binds him up with a Medicine check that holds."
  [new RegExp(` with an? (?:${SKILLS}) check that (?:holds|lands|succeeds)(?!\\p{L})`, "giu"), ""],
  // "a d6 of luck she can spend when it counts"
  [/(?<!\p{L})a d(?:6|8|10|12) of (?=\p{L})/giu, "a measure of "],
  // "there is no sound of oars anywhere, which is not the same as no oars anywhere"
  [/, which (?:is not|isn['\u2019]t) the same as (?:no|nothing|there being)(?!\p{L})[^.!?\n]*/giu, ""],
  // "Fen's hand hovers over the axe, but the card names nothing"
  [/,? (?:but|and) the card names (?:nothing|nobody|no one)(?!\p{L})/giu, ""],
  // "her Action Surge refilled and her count steady"
  [/(?<=, )(?:his|her|their) (?:Action Surge|Second Wind|hit dice|spell slots) (?:refilled|restored|back),? (?:and )?/gu, ""],
  [/(?<!\p{L})Action Surge (?:opens|gives|buys|grants) (?:him |her |them )?(?:a second|another|one more) action, and /gu, ""],
  [/(?<!\p{L})\p{Lu}\p{L}+ spends (?:his|her|their|a|one|two|three) hit (?:die|dice), and /gu, ""],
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

// What a clause told before it ran on into the engine's words, when that is
// `least` words or more: "The road runs flat and grey for the first hour of
// the march, and then the server of the day stops them: ...".
function storyBefore(clause: string, least: number): string {
  const from = Math.min(...[ENGINE_WORDS, SHEET_WORDS].map((words) => words.exec(clause)?.index ?? clause.length));
  const turn = [...clause.slice(0, from).matchAll(/[,;:] (?:and |but )?(?:then )?/gu)].at(-1);
  const head = turn && /^[;:]|(?:and|but|then) $/.test(turn[0]) ? clause.slice(0, turn.index) : "";
  return (head.match(/\p{L}+/gu)?.length ?? 0) >= least ? head : "";
}

// One sentence with its engine talk taken out: nothing left when the whole
// of it is the engine's, the sentence less its dashed aside otherwise.
function toldWithout(sentence: string): string {
  const tail = /\s*$/.exec(sentence)?.[0] ?? "";
  const body = sentence.slice(0, sentence.length - tail.length);
  const parts = body.split(DASH);
  const head = parts.length > 1 ? "" : storyBefore(body, STORY_WORDS);
  if (head) {
    return `${head}.${tail}`;
  }
  // Both halves of "Wren has no such spell, no Fog Cloud on her list" are the
  // sheet's; the second alone could be a guest list's.
  if (/\bhas no such spell\b/i.test(body)) {
    return tail;
  }
  // A half set off by dashes that ran on into the engine's words keeps its own
  // beginning, as a whole sentence does.
  const kept = parts.map((part) => (isEngineTalk(part) ? storyBefore(part, MIN_KEPT_WORDS) : part)).filter(Boolean);
  if (!kept.length || !kept.join("").trim() || kept.join("") === parts.join("")) {
    const own = TACKED_ON.exec(body)?.[1] ?? "";
    return own.split(/\s+/).length >= MIN_KEPT_WORDS && !isEngineTalk(own) ? `${own.replace(/[,;:]+$/, "")}${END.exec(body)?.[0].trim() ?? "."}${tail}` : tail;
  }
  let told = kept.join(" \u2014 ").trim();
  // A note to itself in brackets, cut in two at the dash, is none of the story.
  if ((told.match(/\(/g)?.length ?? 0) < (told.match(/\)/g)?.length ?? 0)) {
    return tail;
  }
  if (isEngineTalk(parts[0])) {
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
    if (OUT_OF_CHARACTER.test(paragraph) || (ITALIC.test(paragraph) && emphasisBlock(paragraph))) {
      return paragraph;
    }
    let told = "";
    // A ruling the GM gives in brackets inside the story is the GM's to give,
    // in the words of the rules.
    let ruling = false;
    for (const piece of cutPieces(paragraph, SENTENCE)) {
      ruling ||= RULING.test(piece.text);
      if (ruling) {
        told += piece.text;
        ruling = !piece.text.includes(")");
        continue;
      }
      const cut = SPEECH_MARK.test(piece.text) ? piece.text : TUCKED_IN.reduce((sentence, [words, left]) => sentence.replace(words, left), piece.text);
      // Words that opened the sentence are gone: what follows opens it now.
      const said = cut !== piece.text && /^\s*\p{Lu}/u.test(piece.text) ? cut.replace(/^(\s*)(\p{Ll})/u, (_, gap: string, letter: string) => gap + letter.toUpperCase()) : cut;
      told += isEngineTalk(said) && !SPEECH_MARK.test(said) ? toldWithout(said) : said;
    }
    if (told === paragraph) {
      return paragraph;
    }
    return told.replace(/^[ \t]+/, "").replace(/[ \t]{2,}/g, " ").trimEnd();
  });
  const joined = out.join("");
  return joined === text ? text : joined.replace(/\n{3,}/g, "\n\n").trim();
}
