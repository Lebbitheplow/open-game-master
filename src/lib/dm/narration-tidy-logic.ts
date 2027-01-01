// What the table reads of a turn the model narrated over several calls
// (src/lib/dm/turn-finalize.ts finalize): the fight's bookkeeping taken out of the
// story, and a sentence the turn already said not said again.
//
// Dependency-free so scripts/test-narration-tidy.mjs can import it directly.

import { namesPattern, textKey } from "../language/text-logic.ts";
import { withoutOocLabels } from "./ooc-question.ts";
import { withoutEngineTalk } from "./engine-talk-logic.ts";
import { withoutPlanningOpening } from "./planning-talk-logic.ts";
import { cutPieces, emphasisSpans, enoughLeft, QUOTE, quotedText, setPiece, speechMarkLeft, UNSPOKEN_MARKS, withoutCutSentences, type SentenceCut } from "./quote-logic.ts";
import { ARC_MARKER, DM_TOOL_NAME_PATTERN, withoutRollMarkers, withoutWithdrawnPassage } from "./tool-text.ts";
import type { TableLanguage } from "../schemas/game-settings-options.ts";

// A sentence shorter than this may be said twice on purpose: a shouted
// "Run!", a chant, a name called again.
const MIN_REPEAT_CHARS = 30;

// A “ straight after the stop closes a German line („Gut.“), as ” closes an
// English one, and so does the « of a line set »…«. A French line closes on
// a » after a space (« Bien. »), unless a word follows it at once: that » opens
// the next line set the German way.
export const SENTENCE = /[^.!?\n]+(?:[.!?]+(?:["'”’“«)\]]|[ \u00a0\u202f]»(?![\p{L}\p{N}]))*)?\s*|\s+/gu;

const sentencesToCut = (text: string): string[] => {
  const pieces = cutPieces(text, SENTENCE).map((piece) => piece.text);
  return pieces.length ? pieces : [text];
};

// A sentence cut at a line's start leaves the next one's own space there
// (" What do you do next?"); an indented list item keeps its indent.
function tidyBlankLines(text: string): string {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+(?=[^\s*+\-\d])/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Each sentence once, in the order the turn first said it: a later call
// repeating an earlier call's prose (Qwen3.6-35B at Q2 printed a paragraph
// twice), or one reply repeating itself. A part left with nothing is dropped.
// A sentence cut out of a speech leaves the speech its marks, as every other
// cut does (quote-logic.ts withoutCutSentences), and a line or a paragraph
// set in emphasis is a verse or a letter, whose refrain is meant: nothing in
// it is counted or cut (audit 2026-12-06, C13).
export function withoutRepeatedSentences(parts: readonly string[]): string[] {
  const seen = new Set<string>();
  // The short ones are said twice on purpose only inside new prose: a
  // paragraph a later call printed again whole keeps none of its lines
  // (play test 2026-12-19, Qwen3.6-35B: the forced last call repeated the
  // whole reply, and the table read its short lines, „Gut.“ and „Seid
  // vorsichtig.“, a second time).
  const seenShort = new Set<string>();
  const kept: string[] = [];
  for (const part of parts) {
    const verse = emphasisSpans(part);
    const cuts = new Map<number, SentenceCut>();
    const pieces: { index: number; text: string; long: boolean; again: boolean }[] = [];
    for (const piece of cutPieces(part, SENTENCE)) {
      const key = textKey(piece.text);
      if (!key || verse.some(([start, end]) => piece.index >= start && piece.index < end)) {
        continue;
      }
      const long = key.length >= MIN_REPEAT_CHARS;
      const said = long ? seen : seenShort;
      pieces.push({ index: piece.index, text: piece.text, long, again: said.has(key) });
      said.add(key);
    }
    const paragraphs = new Map<number, typeof pieces>();
    for (const piece of pieces) {
      const at = part.lastIndexOf("\n\n", piece.index);
      paragraphs.set(at, [...(paragraphs.get(at) ?? []), piece]);
    }
    for (const paragraph of paragraphs.values()) {
      const whole = paragraph.every((piece) => piece.again) && paragraph.some((piece) => piece.long);
      for (const piece of paragraph) {
        if (piece.again && (piece.long || whole)) {
          // The space after the sentence stays, as the break between paragraphs.
          cuts.set(piece.index, { end: piece.index + piece.text.trimEnd().length, ...speechMarkLeft(piece.text) });
        }
      }
    }
    const tidy = tidyBlankLines(withoutCutSentences(part, cuts));
    if (tidy) {
      kept.push(tidy);
    }
  }
  return kept;
}

// The DM's tools whose names no story uses: the ones with an underscore
// ("move_token", "pc_attack"); "heal", "travel" and "lift" are words too.
const TOOL_NAME = new RegExp(`\\b(?:${DM_TOOL_NAME_PATTERN.split("|").filter((name) => name.includes("_")).join("|")})\\b`);

// A sentence naming one of those tools is the model reasoning aloud ("the
// correct next step is to call move_token for Bram", gpt-oss-20b), never the
// story. So is one holding the story arc's markers ("The [NOW] beat is
// complete.", "[waypoint=3]": tool-text.ts ARC_MARKER, issue 941), cut here
// too for the passages no reply read covered (a reroll, a continued scene).
// The narrator planning its own reply, written into it: "We have the
// end_turn result. Now we should narrate Sera's turn.Sera's turn begins."
// (gpt-oss-20b, live table of 2026-12-12). The sentence naming the tool went
// and the one after it stayed, so the table read "Now we should narrate
// Sera's turn." above the story. English whatever the table's language: it
// is the model's own thought, which it thinks in English. Only words no
// story says of itself: nobody in a scene "narrates" it or "has the result".
const SELF_TALK =
  /\b(?:we|i)\s+(?:now\s+)?(?:should|need\s+to|must|have\s+to|will|can|could)\s+(?:now\s+|then\s+|just\s+)?narrate\b|\b(?:now|next|let'?s|let\s+us|time\s+to)\s+narrate\b|\bwe\s+have\s+the\s+[a-z_ ]{0,30}\bresult\b|\bthe\s+tool\s+(?:call|result)s?\b/i;

export function withoutToolTalk(told: string): string {
  // A whole opening of it goes first: cut sentence by sentence it left the
  // plan standing with holes in it (planning-talk-logic.ts).
  const text = withoutPlanningOpening(told);
  const talk = (piece: string) => TOOL_NAME.test(piece) || ARC_MARKER.test(piece) || SELF_TALK.test(piece);
  if (!talk(text)) {
    return text;
  }
  let out = "";
  for (const piece of sentencesToCut(text)) {
    out += talk(piece) ? (/\s*$/.exec(piece)?.[0] ?? "") : piece;
  }
  return tidyBlankLines(out);
}

// The narrator planning its reply in the table's own language, with no tag
// around it: Qwen3.6-35B at a German table wrote "Der Spieler hat versucht,
// Grima auf den Goblin zulaufen zu lassen ... Ich muss dem Spieler erklären,
// dass ..." into the story (play test 2026-12-20, J#10). The story speaks to
// the heroes, never of "the player" in the third person, and never of what
// the narrator must tell them, so a sentence that does either goes. A
// sentence with a quote mark in it is someone speaking and stays. A language
// with no entry keeps its text.
const TABLE_SELF_TALK: Partial<Record<TableLanguage, { ofPlayer: RegExp; planning: RegExp }>> = {
  german: {
    ofPlayer: /\b(?:der|die)\s+spieler(?:in)?\s+(?:hat|will|möchte|wollte|versucht|fragt|schreibt|sagt)\b/iu,
    // "Ich werde euch alles erzählen, sagt der Alte" is someone in the story
    // telling the heroes something: a sentence that tells it to "euch" or
    // "dir" is not the narrator planning.
    planning:
      /\b(?:ich|wir)\s+(?:muss|müssen|sollte|sollten|soll|werde|werden)\s+(?:jetzt\s+|nun\s+)?(?:dem|den|der)\s+spieler(?:in|s|n)?\b|\b(?:ich|wir)\s+(?:muss|müssen|sollte|sollten|werde|werden)\s+(?:jetzt\s+|nun\s+)?(?:(?!(?:euch|dir|ihm|ihr|ihnen|uns|mir)\b)\p{L}+\s+){0,3}?(?:erzählen|beschreiben|schildern)\s*[,.:]/iu,
  },
  french: {
    ofPlayer: /\b(?:le|la)\s+joueu(?:r|se)\s+(?:a|veut|voulait|essaie|demande|écrit|dit)\b/iu,
    planning: /\b(?:je|nous)\s+(?:dois|devons|devrais|vais|allons)\s+(?:maintenant\s+)?(?:expliquer|dire|répondre)\s+(?:au|à\s+la)\s+joueu(?:r|se)\b/iu,
  },
  spanish: {
    ofPlayer: /\b(?:el|la)\s+jugador(?:a)?\s+(?:ha|quiere|quería|intenta|pregunta|escribe|dice)\b/iu,
    planning: /\b(?:debo|tengo\s+que|voy\s+a|debemos|vamos\s+a)\s+(?:ahora\s+)?(?:explicar|decir|responder)(?:le)?\s+al\s+jugador(?:a)?\b/iu,
  },
};
// The story's own players: a passage with a game in it (a gambler brought in
// as "ein Spieler", a card table, a dice cup, a game of chance) speaks of
// "der Spieler" in the very words the third-person rule reads, as in "Am
// Würfeltisch sitzt ein Mann. Der Spieler hat schon drei Runden gewonnen."
// That passage keeps its sentences. What the narrator must tell "dem
// Spieler" is never the story's, game or no game.
const TABLE_GAME: Partial<Record<TableLanguage, RegExp>> = {
  german:
    /\b(?:ein(?:e[mnrs]?)?\s+(?:\p{L}+\s+)?spieler(?:in|s|n)?|\p{L}+spieler(?:in|s|n)?|(?:karten|würfel)(?:spiel|tisch|becher|runde)\p{L}*|spielkarten|spieltisch\p{L}*|glücksspiel\p{L}*)\b/iu,
  french: /\b(?:une?\s+(?:\p{L}+\s+)?joueu(?:r|se)|joueu(?:r|se)s?\s+de\s+(?:cartes|dés)|(?:jeu|partie)\s+de\s+(?:cartes|dés)|table\s+de\s+jeu|jeu\s+de\s+hasard)\b/iu,
  spanish: /\b(?:una?\s+(?:\p{L}+\s+)?jugador(?:a)?|jugador(?:a|es|as)?\s+de\s+(?:cartas|dados)|(?:juego|partida)\s+de\s+(?:cartas|dados)|mesa\s+de\s+juego|juego\s+de\s+azar)\b/iu,
};
const SPEECH_MARK = /["“”„«»‚‘’]/;

export function withoutTableSelfTalk(text: string, language: TableLanguage): string {
  const talk = TABLE_SELF_TALK[language];
  if (!talk) {
    return text;
  }
  const game = Boolean(TABLE_GAME[language]?.test(text));
  const said = (piece: string) => (talk.planning.test(piece) || (!game && talk.ofPlayer.test(piece))) && !SPEECH_MARK.test(piece);
  if (!sentencesToCut(text).some(said)) {
    return text;
  }
  let out = "";
  for (const piece of sentencesToCut(text)) {
    out += said(piece) ? (/\s*$/.exec(piece)?.[0] ?? "") : piece;
  }
  return tidyBlankLines(out);
}

// A word of another script in the story: Qwen3.6-35B wrote "zu weit für einen
// 近战angriff" into German narration (play test 2026-12-20, r27). The model
// slips a word of its own training language into the sentence, so the check
// is by script, not by phrase: a run of Han, Kana, Hangul, Arabic, Hebrew,
// Thai or Devanagari letters is foreign at every table language the app
// offers, and Cyrillic everywhere but at a Russian table. A run goes alone,
// with the hyphen or the space it leaves behind, when the sentence stays
// readable; a sentence that is mostly foreign goes whole.
//
// Only a slip goes. A group may play in a language the setting does not list
// (Chinese or Ukrainian at a table left on English), and the narrator follows
// theirs: when a player writes in such a script, or the passage is mostly
// written in one, it stands as told. So do a name the table spells in it, a
// word a player wrote, and a line someone says aloud in it.
const FOREIGN_SCRIPTS = ["Han", "Hiragana", "Katakana", "Hangul", "Arabic", "Hebrew", "Thai", "Devanagari"];
const foreignScriptCache = new Map<boolean, { letter: RegExp; run: RegExp }>();

function foreignScript(language: TableLanguage) {
  const cyrillic = language !== "russian";
  let found = foreignScriptCache.get(cyrillic);
  if (!found) {
    const scripts = cyrillic ? [...FOREIGN_SCRIPTS, "Cyrillic"] : FOREIGN_SCRIPTS;
    const letter = `[${scripts.map((script) => `\\p{Script=${script}}`).join("")}]`;
    const punctuation = "[\\u3000-\\u303F\\uFF01-\\uFF0F\\uFF1A-\\uFF20\\u00B7]";
    found = {
      letter: new RegExp(letter, "u"),
      run: new RegExp(`[-\u2013]?${letter}(?:(?:${letter}|${punctuation}|[ \\t])*${letter})?${punctuation}*[-\u2013]?`, "gu"),
    };
    foreignScriptCache.set(cyrillic, found);
  }
  return found;
}

const NAME_OPEN = "\uE000";
const NAME_CLOSE = "\uE001";

// Words between speech marks, for a line said aloud in the script.
const SAID_ALOUD = /["“”„‟«»‚「『][^"“”„‟«»‚「」『』\n]{1,400}["“”‟«»’」』]/gu;

export function withoutForeignScript(text: string, language: TableLanguage, names: readonly string[] = [], written: readonly string[] = []): string {
  const { letter, run } = foreignScript(language);
  if (!letter.test(text)) {
    return text;
  }
  const letters = (piece: string) => (piece.match(/\p{L}/gu) ?? []).length;
  const foreignLetters = (piece: string) => letters((piece.match(run) ?? []).join(""));
  const mostlyForeign = (piece: string) => letter.test(piece) && foreignLetters(piece) * 2 >= letters(piece);
  if (mostlyForeign(text) || written.some(mostlyForeign)) {
    return text;
  }
  // What stays is set aside while the rest is read, and put back as it was.
  const kept = new Map<string, string>();
  const keep = (piece: string) => {
    const mark = `${NAME_OPEN}${kept.size}${NAME_CLOSE}`;
    kept.set(mark, piece);
    return mark;
  };
  let masked = text;
  const spelled = [...new Set(names.map((name) => name.trim()).filter((name) => name && letter.test(name)))].sort((a, b) => b.length - a.length);
  for (const name of spelled) {
    masked = masked.split(name).join(keep(name));
  }
  masked = masked.replace(SAID_ALOUD, (said) => (mostlyForeign(said) ? keep(said) : said));
  masked = masked.replace(run, (found) => {
    const word = found.replace(/^[-\u2013]|[^\p{L}\p{M}\p{N}]+$/gu, "");
    return written.some((line) => line.includes(word)) ? keep(found) : found;
  });
  let out = "";
  for (const piece of sentencesToCut(masked)) {
    if (!letter.test(piece)) {
      out += piece;
      continue;
    }
    const foreign = foreignLetters(piece);
    if (letters(piece) - foreign <= foreign) {
      out += /\s*$/.exec(piece)?.[0] ?? "";
      continue;
    }
    let cleaned = piece.replace(run, (found, at: number, whole: string) => {
      // "A-近战-B" keeps one hyphen between the words it joined.
      const before = whole[at - 1] ?? "";
      const after = whole[at + found.length] ?? "";
      const joined = /[-\u2013]/.test(found[0] ?? "") && /[-\u2013]/.test(found[found.length - 1] ?? "") && /[\p{L}\p{N}]/u.test(before) && /[\p{L}\p{N}]/u.test(after);
      return joined ? "-" : "";
    });
    cleaned = cleaned
      .replace(/[(\[][ \t]*[)\]]/gu, "")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/[ \t]+([,.;:!?])/g, "$1");
    out += cleaned;
  }
  // Last set aside first back: a line said aloud may hold a name.
  for (const [mark, piece] of [...kept].reverse()) {
    out = out.split(mark).join(piece);
  }
  const told = tidyBlankLines(out);
  return told.trim() ? told : text;
}

// A line of nothing but the closers of an aside or a quote nobody opened:
// ")*", "]*", ")_", ")*_" (issue 744). The table read a stray ")*" above the
// paragraph. A model can clip its own aside this way, and withoutSentences
// (claims-logic.ts) cannot see that one. A closer beside any other word is
// the sentence's own, so only a whole line goes; ":)" has a colon, and "(like
// this)*" opens what it closes. A line that does close a bracket still open
// above it ends a multi-line aside, and stays; a "(" that never closed earlier
// in the text keeps a stray line too, which beats unclosing an aside.
const ORPHAN_CLOSERS = /^[ \t]*[)\]]+[*_]+[ \t]*(?:\r?\n|$)/gm;

// A closer with nothing open cancels nothing: an orphan above an aside must
// not hide that aside's opener.
function leftOpen(text: string, open: string, close: string): boolean {
  let depth = 0;
  for (const char of text) {
    if (char === open) {
      depth += 1;
    } else if (char === close && depth > 0) {
      depth -= 1;
    }
  }
  return depth > 0;
}

function closesOpen(before: string, line: string): boolean {
  return (line.includes(")") && leftOpen(before, "(", ")")) || (line.includes("]") && leftOpen(before, "[", "]"));
}

// A line of nothing but a pair of emphasis marks: what is left of a bold
// note once its sentence is cut ("**Beat Complete: ...**" left "**", issue
// 1095). One mark may be a bullet nobody finished and three are a rule
// across the page: both stay as they came.
const STRAY_EMPHASIS = /^[ \t]*(?:\*\*|__)[ \t]*(?:\r?\n|$)/gm;

export function withoutOrphanClosers(text: string): string {
  const out = text
    .replace(ORPHAN_CLOSERS, (line: string, at: number) => (closesOpen(text.slice(0, at), line) ? line : ""))
    .replace(STRAY_EMPHASIS, "");
  return out === text ? text : tidyBlankLines(out);
}

// The same lines as the reply streams to the table's draft (turn.ts): a line
// that so far is only closers and markers is held until it ends, then shown
// or dropped by the rule above. Without it the table watched a ")*" arrive
// and then vanish when the stored passage replaced the draft.
const ORPHAN_LINE = /^[ \t]*[)\]]+[*_]+[ \t\r]*$/;
const MAY_BE_ORPHAN = /^[ \t]*[)\]]*[*_]*[ \t\r]*$/;

export function createOrphanCloserFilter() {
  let shown = "";
  let held = "";
  const drops = (line: string, before: string) => ORPHAN_LINE.test(line) && !closesOpen(before, line);
  return {
    push(chunk: string): string {
      let text = held + chunk;
      held = "";
      let out = "";
      while (text) {
        const before = shown + out;
        const atLineStart = !before || before.endsWith("\n");
        const end = text.indexOf("\n");
        if (end < 0) {
          if (atLineStart && MAY_BE_ORPHAN.test(text)) {
            held = text;
          } else {
            out += text;
          }
          break;
        }
        if (!atLineStart || !drops(text.slice(0, end), before)) {
          out += text.slice(0, end + 1);
        }
        text = text.slice(end + 1);
      }
      shown += out;
      return out;
    },
    flush(): string {
      const out = held && !drops(held, shown) ? held : "";
      held = "";
      shown += out;
      return out;
    },
  };
}

// What the table reads of a turn's parts (turn.ts finalize), and what a
// reroll keeps of the parts before its own take (renarrate.ts). One tidy for
// both: a reroll that reassembled the raw parts brought back the closer
// lines, tool talk and fight bookkeeping the table never read.
// `party` are the party's characters by name, for the label a reply may open
// on (withoutLineLabels).
// The engine's words in the story's voice go first of all, while an
// out-of-character answer still carries its label (engine-talk-logic.ts): it
// may well speak of the rules.
export function tableNarrationParts(parts: readonly string[], names: readonly string[], language: TableLanguage, party: readonly string[] = [], spelling: { names: readonly string[]; written: readonly string[] } = { names: [], written: [] }): string[] {
  return withoutRepeatedSentences(
    parts.map((part) => withoutOrphanClosers(withoutForeignScript(withoutTableSelfTalk(withoutToolTalk(withoutCombatBookkeeping(withoutRollMarkers(withoutLineLabels(withoutCompanionLabel(withoutOocLabels(withoutEngineTalk(withoutWithdrawnPassage(part), language))), party)), names, language)), language), language, [...names, ...party, ...spelling.names], spelling.written))),
  );
}

// The label the Party list gives a companion (prompt.ts: "nobody: AI
// companion under your control (party member)"), copied into the story after
// the companion's name. Qwen3.6-35B wrote "Rhazul Kaldrex [AI companion under
// your control] schüttelt den Kopf" twice in one German play (2026-12-20).
// The label is the server's own English words, so only those, in brackets or
// parentheses, go; the name and the sentence stay.
const COMPANION_LABEL = /[ \t]*[[(][ \t]*(?:nobody:[ \t]*)?AI companion under your control(?:[ \t]*\([^()\n]{0,80}\))?[^\]()\n]{0,80}[\])]/gi;

export function withoutCompanionLabel(text: string): string {
  return text.replace(COMPANION_LABEL, "");
}

// The label the transcript gives a player's line ("[Avery] ...", "[Bram |
// attempt] ..."), written by the storyteller at the head of its own reply or
// of a paragraph: gpt-oss-20b opened four passages of a fourteen-turn play on
// "[Avery] You grip your shortsword", and another on a line of nothing but
// "[Bram | turn]" (2026-11-24). Once it had read one of its own back in the
// transcript it wrote the next the same way. It is a label, like an agent
// program's "[Game Master]" (tool-text.ts): it goes, and the narration under
// it stays. Only a party character's own name, as the server writes it, so
// the story's "[Softly]" and a letter's "[unsigned]" are left alone.
export function withoutLineLabels(text: string, party: readonly string[]): string {
  const names = [...new Set(party.map((name) => name.trim()).filter((name) => name.length >= 2))].sort((a, b) => b.length - a.length);
  if (!names.length || !text.includes("[")) {
    return text;
  }
  // The name as the label writes it, whichever apostrophe or hyphen it was
  // copied with (text-logic.ts namesPattern).
  const named = namesPattern(names, "u").source;
  const out = text.replace(new RegExp(`^[ \\t]*\\[[ \\t]*${named}[ \\t]*(?:\\|[^\\]\\n]{0,24})?\\][ \\t]*`, "gmu"), "");
  return out === text ? text : tidyBlankLines(out);
}

// A line shorter than this said back is a cry taken up or a name repeated,
// not the player's post copied out.
const MIN_ECHO_WORDS = 4;

// What the table reads of a turn's parts with the players' own lines of the
// beat taken out where the reply copied one out as a paragraph of its own.
// Three players posted in one beat and gpt-oss-20b opened its reply on all
// three lines, each under its transcript label ("[Kara] “We'll take the job,
// Elder. ...”"); the labels went (withoutLineLabels) and the table read its
// own words back as the GM's first three paragraphs (live table of
// 2026-12-12). Only a whole paragraph that is one whole line, word for word:
// a sentence quoted inside the story, or a line retold in other words, is
// the story's. The turn is never emptied: a reply that is nothing but the
// players' lines stays as it is, for the empty-reply checks to judge.
export function withoutPlayerEchoes(parts: readonly string[], lines: readonly string[]): string[] {
  const said = new Set(lines.map((line) => textKey(line)).filter((key) => (key.match(WORD)?.length ?? 0) >= MIN_ECHO_WORDS));
  if (!said.size) {
    return [...parts];
  }
  const kept = parts
    .map((part) =>
      part
        .split(/\n{2,}/)
        .filter((paragraph) => !said.has(textKey(paragraph)))
        .join("\n\n")
        .trim(),
    )
    .filter(Boolean);
  return kept.length ? kept : [...parts];
}

// Whether a reply is mostly the last turn's narration said again: a player
// who repeats a line ("I attack it") got back the paragraph the model wrote
// last time, with no tool, so the new action never happened (gpt-oss-20b and
// Qwen3.6-35B both did it in a fight of identical lines). Two sentences at
// least, most of them the last narration's, each nearly word for word
// (sameSentence): a German table asked about a rope and read the book it had
// opened the turn before told again with a word or two changed (issue 1191).
// Matched only word for word, that copy was posted as the turn's story, and
// the paragraph cut below left a piece of the old passage standing.
//
// Read as the table would read it: a reply that tells something new in a
// paragraph of its own and pastes an old one under it keeps the new one, and
// only the paste is cut (withoutEarlierPassages, issues 1104 and 1109). What
// is left once the paste is gone is a repeat when most of it is old too, when
// nothing is left, or when the paste was most of the reply (issue 1265).
export function repeatsNarration(text: string, previous: string): boolean {
  return repeatsPassages(text, [previous]);
}

// The same reading against several passages at once, as withoutEarlierPassages
// cuts: a paragraph pasted from any of them goes before the rest is judged.
// A paste is also a repeat when it is most of the reply (pasteIsMostOf): the
// line or two left under it is no telling of the turn.
function repeatsPassages(text: string, passages: readonly string[]): boolean {
  if (toldWhole(text, passages)) {
    return true;
  }
  const told = passages.map(longSentences).filter((sentences) => sentences.length > 0);
  if (!told.length || longSentences(text).length < 2) {
    return false;
  }
  const paragraphs = text.split(/\n{2,}/);
  const pasted = paragraphs.filter((paragraph) => pastedFromAny(paragraph, told));
  if (pasteIsMostOf(pasted, paragraphs)) {
    return true;
  }
  const old = (sentence: readonly string[]) => told.some((passage) => passage.some((before) => sameSentence(sentence, before)));
  const left = paragraphs
    .filter((paragraph) => !pasted.includes(paragraph))
    .flatMap(longSentences);
  return !left.length || left.filter(old).length / left.length >= 0.6;
}

// A reply that is an earlier passage, or a whole paragraph of one, word for
// word: a terse narrator's loop ("You swing your sword. The goblin dodges. It
// hisses at you. What do you do?", eight replies running) holds no sentence
// long enough for the reading above, and was never a repeat (audit
// 2026-12-06, C7). Eight words at least, so a call or a closing question said
// again stays the model's to say. A stored passage opens on its turn's dice
// cards, which are no part of what it told.
const MIN_WHOLE_WORDS = 8;

function toldWhole(text: string, passages: readonly string[]): boolean {
  const key = textKey(text);
  if ((key.match(WORD)?.length ?? 0) < MIN_WHOLE_WORDS) {
    return false;
  }
  return passages.some((passage) => {
    const told = withoutRollMarkers(passage);
    return textKey(told) === key || told.split(/\n{2,}/).some((paragraph) => textKey(paragraph) === key);
  });
}

// The marks that close a quotation or an aside in the table's languages: a
// German „…“ closes on “, a French « … » on a » set off by a space.
const CLOSERS = "\"'”’“»«›‹)\\]」』";
const CLOSERS_ONLY = new RegExp(`^[${CLOSERS}\\s]+$`, "u");
const ENDS_ON_QUESTION = new RegExp(`[?？¿؟][\\s${CLOSERS}]*$`, "u");
// What stands after a reply's last words and is none of them: a die's emoji,
// a rule across the page, the space around them.
const AFTER_LAST_WORDS = new RegExp(`[^\\p{L}\\p{N}.!?…？¿؟${CLOSERS}]+$`, "u");

// The question a narration ends on: its last sentence, when that asks one.
// A closing mark SENTENCE leaves on its own ("“" after „Was wollt ihr?",
// " »" after « Que voulez-vous ?) is the end of the sentence before it, so a
// German or French table's closing question is read as one too.
//
// Read as the voices read it: a question set in emphasis ("**What do you
// do?**"), in a block quote, or with a mark after it is still the question
// the reply ends on. Each closed a reply of its own and none was one, so the
// note that names the repeated line never fired (audit 2026-12-06, C10).
export function closingQuestion(text: string): string | null {
  const spoken = text.replace(UNSPOKEN_MARKS, "").replace(AFTER_LAST_WORDS, "");
  // Untrimmed, so the space a French closer stands after stays with it.
  const pieces = (spoken.trim().match(SENTENCE) ?? []).filter((piece) => piece.trim());
  while (pieces.length > 1 && CLOSERS_ONLY.test(pieces[pieces.length - 1])) {
    const closer = pieces.pop() ?? "";
    pieces[pieces.length - 1] += closer;
  }
  const last = pieces.at(-1)?.trim();
  return last && ENDS_ON_QUESTION.test(last) ? last : null;
}

// The line the newest narrations all ended on, word for word, when at least
// `runs` in a row did: a table heard "What does <hero> do?" at the end of
// five replies running (2026-10-23), and read it as the DM stuck in a loop.
export function repeatedClosing(narrations: readonly string[], runs = 2): string | null {
  const recent = narrations.slice(-runs);
  if (recent.length < runs) {
    return null;
  }
  const endings = recent.map(closingQuestion);
  const first = endings[0];
  if (!first) {
    return null;
  }
  const key = textKey(first);
  return endings.every((ending) => ending !== null && textKey(ending) === key) ? first : null;
}

// Read after the transcript, with the moment, so the cached prompt ahead of
// it is untouched.
export function closingVarietyNote(line: string): string {
  return `[Variety] Your last replies all ended on the same line ("${line}"). End this one another way: on what someone says or does, a sound, or the choice in front of the party, without that line.`;
}

// A line shorter than this may well be said again: "Run!", a name called.
const MIN_SPOKEN_WORDS = 4;

// The lines said aloud in a passage, each as its words: what stands inside a
// pair of quotation marks of any table language (quote-logic.ts QUOTE).
function spokenLines(text: string): string[][] {
  return [...text.matchAll(QUOTE)]
    .map((match) => textKey(quotedText(match)).match(WORD) ?? [])
    .filter((said) => said.length >= MIN_SPOKEN_WORDS);
}

// The line said aloud in the newest passage that one of the passages just
// before it already said, word for word or nearly: seven in ten of the
// longer line's words, looser than a sentence of the story (sameSentence),
// since a warning said again comes back in other words ("Die alten Götter
// warnen mich. Hier liegt... eine Falle." from one NPC, then the same from a
// second, issue 1190). Null when nothing was said again.
export function repeatedSpeech(narrations: readonly string[], lookback = 3): string | null {
  const recent = narrations.slice(-lookback);
  if (recent.length < 2) {
    return null;
  }
  const earlier = recent.slice(0, -1).flatMap(spokenLines);
  const newest = recent[recent.length - 1];
  for (const match of newest.matchAll(QUOTE)) {
    const line = quotedText(match);
    const said = textKey(line).match(WORD) ?? [];
    if (said.length >= MIN_SPOKEN_WORDS && earlier.some((before) => sameSentence(said, before, 0.7))) {
      return line;
    }
  }
  return null;
}

// Read after the transcript with the closing note: the table took a warning
// said a second time as the scene stuck in a loop, and nothing in the prompt
// told the model it had been heard (issue 1190).
export function speechVarietyNote(line: string): string {
  return `[Variety] "${line}" has now been said more than once in your recent replies, in these words or nearly. The table heard it: nobody says it again, nor the same thing in other words. Whoever speaks next answers what the players just said with something new (what they saw, why it matters to them, what they want), or leaves the players room to act.`;
}

// Whether a reply is mostly one of the recent narrations said again, not only
// the newest: after two rolls Qwen3.6-35B wrote, word for word, the passage
// from four replies back (the loot of a body searched long before), and the
// table read the story jumping backwards (issue 942).
//
// The passages are also read together, as the paragraph cut reads them
// (withoutEarlierPassages): a reply that pasted one paragraph from the newest
// passage and another from the one before was no repeat of either alone, and
// the cut then took both (issue 1265). Qwen3.6-35B searched an inn for a
// counter-phrase, the table watched a whole reply stream, and read only the
// inscription it found and "The Mark of Ash." once the paste was gone.
export function repeatsEarlierNarration(text: string, earlier: readonly string[]): boolean {
  return earlier.some((previous) => repeatsNarration(text, previous)) || repeatsPassages(text, earlier);
}

// What a reply that repeats an earlier passage still tells that is new: the
// paragraphs of it that are no repeat on their own, or "" when too little is
// left to be a telling of the turn (a line or two). The rescue that copies an
// earlier passage twice used to stop the turn with an error the player read
// (play run 38, K1#31: a rest and a Constitution roll, then the old scene
// again); a new tail of the copy now stands, and with none the turn is
// answered from what its tools did (empty-turn.ts), never with an error.
const FRESH_MIN_WORDS = 15;

export function freshPartOfRepeat(text: string, earlier: readonly string[]): string {
  const kept = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph && !repeatsEarlierNarration(paragraph, earlier) && !earlier.some((previous) => previous.includes(paragraph)));
  const fresh = kept.join("\n\n");
  return (fresh.match(WORD) ?? []).length >= FRESH_MIN_WORDS && !repeatsEarlierNarration(fresh, earlier) ? fresh : "";
}

// How many of the GM's newest passages a reply is held against.
export const REPEAT_LOOKBACK = 8;

export const WORD = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

// The sentences of a passage long enough to count as told again, as their
// words.
function longSentences(text: string): string[][] {
  return (text.match(SENTENCE) ?? [])
    .filter((piece) => textKey(piece).length >= MIN_REPEAT_CHARS)
    .map((piece) => textKey(piece).match(WORD) ?? []);
}

// One sentence said again with a word or two changed: "You stand over the
// dead bandit, your breath pluming in the cold air." after "You stand over
// the dead Sentry, ...". Most of the longer one's words, counted with their
// repeats: `share` of them.
export function sameSentence(now: readonly string[], before: readonly string[], share = 0.85): boolean {
  const longer = Math.max(now.length, before.length);
  if (Math.min(now.length, before.length) < 6) {
    return now.join(" ") === before.join(" ");
  }
  const left = new Map<string, number>();
  for (const word of before) {
    left.set(word, (left.get(word) ?? 0) + 1);
  }
  let shared = 0;
  for (const word of now) {
    const count = left.get(word) ?? 0;
    if (count > 0) {
      shared += 1;
      left.set(word, count - 1);
    }
  }
  return shared / longer >= share;
}

// What the table reads of a turn, with every paragraph the GM already told
// in one of its newest passages taken out. A reply that is mostly an earlier
// passage is asked for anew (repeatsEarlierNarration); this is the reply that
// tells something new and then pastes old paragraphs under it. Qwen3.6-35B
// closed three replies of one fight on the paragraph it had closed the one
// before with, and told the kill of a second bandit with the four paragraphs
// that had told the first one's, "Sentry" changed to "bandit" (issues 1104
// and 1109). A paragraph goes when it holds two long sentences or more and
// three in four of them stand, nearly word for word, in one earlier passage.
// The turn is never emptied: a reply that is nothing but old paragraphs
// stays as it is, for the checks above to send back.
// Whether a paragraph's long sentences were pasted from one earlier passage:
// two at least, and three in four of them standing in it nearly word for word.
function pastedFrom(sentences: readonly (readonly string[])[], passage: readonly (readonly string[])[]): boolean {
  return sentences.length >= 2 && sentences.filter((sentence) => passage.some((before) => sameSentence(sentence, before))).length / sentences.length >= 0.75;
}

function pastedFromAny(paragraph: string, told: readonly (readonly (readonly string[])[])[]): boolean {
  const sentences = longSentences(paragraph);
  return told.some((passage) => pastedFrom(sentences, passage));
}

// Whether the pasted paragraphs hold four in five of the words: what is left
// once they are cut is a line or two, not the turn told (issue 1265). A new
// sentence over one pasted paragraph (issues 1104, 1109 and 1191) is well
// under that, and the cut keeps it.
const MOSTLY_PASTED = 0.8;

function pasteIsMostOf(pasted: readonly string[], paragraphs: readonly string[]): boolean {
  const count = (texts: readonly string[]) => texts.reduce((sum, text) => sum + (textKey(text).match(WORD)?.length ?? 0), 0);
  const all = count(paragraphs);
  return all > 0 && count(pasted) / all >= MOSTLY_PASTED;
}

export function withoutEarlierPassages(parts: readonly string[], earlier: readonly string[]): string[] {
  const told = earlier.map(longSentences).filter((sentences) => sentences.length > 0);
  if (!told.length) {
    return [...parts];
  }
  const paragraphs = parts.map((part) => part.split(/\n{2,}/));
  // A letter, an inscription or a verse the table hears again is not cut: it
  // is the words asked for, and without it the table read only the line that
  // introduced it (audit 2026-12-06, C3; issue 1204 leaves a line said again
  // standing for the same reason).
  const pasted = paragraphs.flat().filter((paragraph) => !setPiece(paragraph) && pastedFromAny(paragraph, told));
  // A turn that is mostly paste was a repeat, which the checks above send
  // back while they can. One that reaches the table anyway reaches it as the
  // table watched it stream, not cut down to the line or two that was new.
  if (pasteIsMostOf(pasted, paragraphs.flat())) {
    return [...parts];
  }
  const kept = paragraphs
    .map((part) =>
      part
        .filter((paragraph) => !pasted.includes(paragraph))
        .join("\n\n")
        .trim(),
    )
    .filter(Boolean);
  // Only a question or a short line left is no telling of the turn either.
  return kept.some((part) => longSentences(part).length > 0) ? kept : [...parts];
}

// How many words a paragraph needs to count as told twice: a shorter line is a
// refrain, a cry or a one-line answer, which a story repeats on purpose.
const MIN_REPEAT_WORDS = 6;

// The paragraph's text as a repeat check compares it: words only, case, spacing
// and punctuation squashed. Empty for a paragraph too short to count, or one
// that is wholly a quotation or an emphasised block (a letter, a verse, a
// spoken refrain: setPiece). Nor one that asks the table something: "Kara, it
// is your turn. What do you do?" is said again every round, and the players
// wait for it.
function paragraphKey(paragraph: string): string {
  if (setPiece(paragraph) || ENDS_ON_QUESTION.test(paragraph)) {
    return "";
  }
  const key = textKey(paragraph);
  return (key.match(WORD) ?? []).length >= MIN_REPEAT_WORDS ? key : "";
}

// What the table reads of a turn with every paragraph taken out that an
// earlier paragraph of this same message, or any paragraph of the GM's
// newest messages `earlier` (the scene's window, not only the few passages
// withoutEarlierPassages reads), already told word for word. Qwen3.6-35B
// printed again a paragraph of three replies back and, in another message,
// short paragraphs each of which the sentence-wise check let stand (play run,
// K4#14 and K4#21). A cut never takes the answer: when the paragraphs that
// stay are too little of it (enoughLeft), or the turn is mostly what was told
// before (pasteIsMostOf: the notice a player asked to hear again), the parts
// stand as they were.
export function withoutRepeatedParagraphs(parts: readonly string[], earlier: readonly string[]): string[] {
  const told = new Set<string>();
  for (const message of earlier) {
    for (const paragraph of message.split(/\n{2,}/)) {
      const key = paragraphKey(paragraph);
      if (key) {
        told.add(key);
      }
    }
  }
  const again: string[] = [];
  const kept = parts
    .map((part) =>
      part
        .split(/\n{2,}/)
        .filter((paragraph) => {
          const key = paragraphKey(paragraph);
          if (!key || !told.has(key)) {
            told.add(key);
            return true;
          }
          again.push(paragraph);
          return false;
        })
        .join("\n\n")
        .trim(),
    )
    .filter(Boolean);
  const before = parts.join("\n\n").trim();
  const after = kept.join("\n\n");
  const mostly = pasteIsMostOf(again, parts.flatMap((part) => part.split(/\n{2,}/)));
  return after === before || mostly || !enoughLeft(before, after) ? [...parts] : kept;
}

// Sent once when a reply with no call wrote the story arc's bookkeeping
// (tool-text.ts ARC_MARKER): Qwen3.6-35B handed the party a journal in words
// and ticked its step as "[waypoint=3]" (issue 941). The step ticks, and the
// beat completes, only from the calls themselves. Quotes the model's own
// marked sentences so it knows which ones.
export function arcBookkeepingPrompt(text: string): string {
  const marked = (text.match(/[^.!?\n]+[.!?]*/g) ?? []).map((piece) => piece.trim()).filter((piece) => ARC_MARKER.test(piece));
  return `[System] That reply wrote the story arc's bookkeeping into the story (${marked.map((piece) => `"${piece}"`).join(", ")}). The table never reads it, and it changes nothing: a waypoint is ticked only by the call that does what it names (grant_item for a thing gained, move_party for a place reached, set_npc or npc_reaction for a person met, end_encounter for a fight won), with that step's number as \`waypoint\`, and a beat ends only with complete_beat. Make the calls this moment needs and write nothing beside them: the table keeps the rest of that reply as the story.`;
}

// The players' newest lines may be a question as well as a move: a table
// that asked about a rope was told a book's passage again, and a note that
// spoke only of resolving an action pointed nowhere (issue 1191).
export const REPEATED_NARRATION_PROMPT =
  "[System] That reply repeats one of your earlier narrations almost word for word. The players have spoken again, and this is a new moment: answer their newest lines. If they acted, resolve what they just did with the tools (in a fight: the attack, move or spell they declared, on their turn); if they asked or said something, answer that. Then narrate only what is new.";

// The same when this turn's tools already decided something the repeat was the
// only telling of: two palm strikes in a row that land read almost alike, and
// the second was taken for the first said again and never told (full arc run
// 2026-12-28, #90). "Resolve it with the tools" is the wrong way out there.
export const REPEATED_RESULT_PROMPT =
  "[System] That reply says one of your earlier narrations again almost word for word, so the table has not read it. What your tools did this turn is new and still untold: tell that result now, in other words and with what is different this time, and call no tool to do it over.";

// An English bold heading for a turn, a round or the fight itself, read only
// at an English table: "**Bram's Turn**", "**Round 1:**", "**Combat
// begins.**", "**End of Avery's Turn.**".
// A bold line that ends on a question is the story's ("**Björn, it's your
// turn. What do you do?**"), and stays.
const ENGLISH_COMBAT_HEADING = /\*\*[^*\n]{0,40}?\b(?:turn|round|combat|initiative)\b[^*\n]{0,30}?(?<![?？][ \t]*)\*\*[ \t]*[.:!]?/gi;
// An item number alone on its line: what cutting a sentence that quoted a
// board square leaves of "1. Shadow 1 (moves to (7,13))" (dm/claims-logic.ts
// metaQuotes, at every table). It counts as an item of the order it sat in.
const LONE_NUMBER = /^[ \t]*\d{1,2}\.[ \t]*\n/gm;
const BARE_ITEM = /^\d{1,2}\.[ \t]*(?=\n)/;
// What is left of a recited order once its names went: "1. 2. **Avery** **Bram**".
const NUMBERS_LEFT = /(?:^|(?<=\s))\d{1,2}\.(?:\s+\d{1,2}\.)+(?:\s+\*\*[^*\n]{1,40}\*\*)*/g;
// A bulleted line in a fight that opens on a combatant's name and goes on to
// its numbers or a bold summary is a tally of the fight, not the story: "*
// **Masked Thug 1 attacks Bram.**", "- Goblin 1: 7/7 HP", "* **Avery** (14)".
const BULLET_LINE = /^[ \t]*[*•-][ \t]+(.+)$/gm;
const BOLD_WHOLE = /^(\*\*|__).*\1[.:!]?$/;
// A colon, an opening bracket, or a hyphen or dash of either length.
const TALLY_OPENING = /^[ \t]*[:(\-\u2013\u2014]/;
// A person called by name ("- Mira, derrière toi !"), a line that quotes
// someone or one that asks a question is the story.
const CALLED_BY_NAME = /^[ \t]*,[ \t]*\D/;
const QUOTED_OR_ASKED = /[“”"«»„]|[?？][\s'’*_)]*$/;

// Whether a bulleted line's body is the fight's bookkeeping. Any bulleted
// line that held a combatant's name went before (audit 2026-12-06, C9): a
// French line of dialogue set off by a dash ("- Tu vas payer pour ça, Björn
// !"), and the choices a GM offered that named one ("- pull Mira clear of the
// oil").
function tallyLine(body: string, names: readonly string[]): boolean {
  const opened = body.replace(/^(?:\*\*|__)[ \t]*/, "");
  const name = names.find((candidate) => textKey(opened.slice(0, candidate.length)) === textKey(candidate) && !/^[\p{L}\p{N}]/u.test(opened.slice(candidate.length)));
  if (!name) {
    return false;
  }
  const rest = opened.slice(name.length).replace(/^(?:\*\*|__)/, "");
  if (CALLED_BY_NAME.test(rest) || QUOTED_OR_ASKED.test(rest)) {
    return false;
  }
  // A number of its own, past the ones the fight's names carry ("Goblin 1").
  return BOLD_WHOLE.test(body.trim()) || TALLY_OPENING.test(rest) || /\d/.test(names.reduce((text, known) => text.replaceAll(known, ""), rest));
}
const ITEM_NUMBER = /^\d{1,2}\.[ \t]*(?:\*\*)?[ \t]*/;
const ITEM_TAIL = /^(?:\*\*)?(?:[ \t]*\([^)\n]{1,12}\))?(?:\*\*)?/;

// Where an item of a recited order ends and whether it names one of the
// fight's own combatants ("2. **Silent Cultist 2** (CURRENT)"), or null. A
// lone number is an item with no name.
function itemEnd(text: string, at: number, names: readonly string[]): { end: number; named: boolean } | null {
  const bare = BARE_ITEM.exec(text.slice(at));
  if (bare) {
    return { end: at + bare[0].length, named: false };
  }
  const end = namedItemEnd(text, at, names);
  return end < 0 ? null : { end, named: true };
}

function namedItemEnd(text: string, at: number, names: readonly string[]): number {
  const number = ITEM_NUMBER.exec(text.slice(at));
  if (!number) {
    return -1;
  }
  const start = at + number[0].length;
  const name = names.find((candidate) => textKey(text.slice(start, start + candidate.length)) === textKey(candidate));
  if (!name) {
    return -1;
  }
  const end = start + name.length;
  return end + (ITEM_TAIL.exec(text.slice(end))?.[0].length ?? 0);
}

// The turn order recited as a numbered list of the fight's own names, on its
// own lines or run together: "1. Avery (14) 2. Silent Cultist 2 3. Bram (9)".
function withoutNamedRuns(text: string, names: readonly string[]): string {
  let out = "";
  let from = 0;
  while (from < text.length) {
    const found = text.slice(from).search(/\d{1,2}\./);
    if (found < 0) {
      out += text.slice(from);
      break;
    }
    const start = from + found;
    let item = itemEnd(text, start, names);
    let items = 0;
    let named = 0;
    let runEnd = start;
    while (item) {
      items += 1;
      named += item.named ? 1 : 0;
      runEnd = item.end;
      const gap = /^\s*/.exec(text.slice(runEnd))?.[0].length ?? 0;
      item = itemEnd(text, runEnd + gap, names);
    }
    if (items >= 2 && named >= 1) {
      // The clause that introduced the list goes with it: "The updated
      // order is:", or a bold heading of its own, "**Ordine di iniziativa:**".
      out = (out + text.slice(from, start)).replace(/[^.!?\n]*:(?:\*\*)?\s*$/, "");
      from = runEnd;
    } else {
      out += text.slice(from, start + 1);
      from = start + 1;
    }
  }
  return out;
}

// The fight's bookkeeping written into the story while a fight runs: the
// recited order and a bulleted summary, found by the fight's own names at
// every table, and the English headings above at an English table only. The
// board and the turn strip show both; Qwen3.6-35B at Q2 wrote them in most
// fights. `names` are the fight's combatants; none means no fight, and the
// text is left as it is.
export function withoutCombatBookkeeping(text: string, names: readonly string[], language: TableLanguage): string {
  const known = [...new Set(names.map((name) => name.trim()).filter((name) => name.length >= 2))].sort((a, b) => b.length - a.length);
  if (!known.length) {
    return text;
  }
  const unbulleted = text.replace(BULLET_LINE, (line, body: string) => (tallyLine(body, known) ? "" : line));
  // The order goes by its names before the English headings do: a bold
  // "**Avery (your turn)**" item is a heading's shape and, cut first, would
  // break the run it sits in.
  const unlisted = withoutNamedRuns(unbulleted, known).replace(LONE_NUMBER, "");
  const stripped = (language === "english" ? unlisted.replace(ENGLISH_COMBAT_HEADING, "") : unlisted).replace(NUMBERS_LEFT, "");
  return tidyBlankLines(stripped.replace(/\*\*\s*\*\*/g, ""));
}
