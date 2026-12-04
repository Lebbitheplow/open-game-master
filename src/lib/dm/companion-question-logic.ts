import { namesPattern } from "@/lib/language/text-logic";
import { onlyAsks } from "./player-word-logic";

// Deliberately narrow: a conversation about a spell is not a request to
// spend it. Keep ambiguous wording as a question, but accept a polite
// explicit request ("Could you please cast ...?"). The tables play in
// English, German, French and Spanish; read in English and German alone, a
// French table's "Rowan, peux-tu lancer Détection de la magie ?" still spent
// the slot, since every other language's question only ends in "?".
const CAPABILITY = /^¿?\s*(?:(?:can|could|are)\s+you|do you (?:know|have)|(?:kannst|könntest|kennst|beherrschst|hast)\s+du|(?:peux|pourrais|sais|connais|as)-tu|(?:pouvez|pourriez|savez|connaissez|avez)-vous|est-ce\s+que\s+(?:tu|vous)|puedes|podr[ií]as|sabes|conoces|tienes|(?:puede|podr[ií]a|sabe|conoce|tiene)\s+usted)(?![\p{L}\p{M}\p{N}_])/iu;
const MAGIC = /(?<![\p{L}\p{M}\p{N}_])(?:cast|spell|spells|magic|ritual|wirk\p{L}*|zauber\p{L}*|magie|lancer|sorts?|sortilèges?|rituel|lanzar|conjuros?|hechizos?|magia)(?![\p{L}\p{M}\p{N}_])/iu;
const EXPLICIT_REQUEST = /(?:^(?:(?:can|could)\s+you\s+please|(?:kannst|könntest)\s+du\s+bitte)\s+|,\s*(?:please|bitte)\s*[?？]$|(?<![\p{L}])(?:s['’]il\s+(?:te|vous)\s+pla[iî]t|por\s+favor)(?![\p{L}]))/iu;
// At a table a question that aims the spell or asks for it now is a request:
// "Can you cast Cure Wounds on him?", "Can you cast Detect Magic on the
// chest?" (rulings follow normal table practice). A target counts only beside
// a casting verb, so "Are you good at magic?" still only asks, and "at all"
// names no target. Spanish "a" aims only after lanzar: in English "as a
// ritual" names none.
const CASTS = /(?<![\p{L}\p{M}\p{N}_])(?:cast|wirk\p{L}*|zauber\p{L}*|lancer|lanzar)(?![\p{L}\p{M}\p{N}_])/iu;
const AIMED = /(?<![\p{L}\p{M}\p{N}_])(?:on|onto|upon|at(?!\s+all(?![\p{L}\p{M}\p{N}_]))|auf|sur|sobre)\s+\p{L}|(?<![\p{L}\p{M}\p{N}_])lanzar(?![\p{L}\p{M}\p{N}_]).*\sa\s+\p{L}/iu;
const NOW = /(?<![\p{L}\p{M}\p{N}_])(?:now|jetzt|sofort|maintenant|tout\s+de\s+suite|ahora)(?![\p{L}\p{M}\p{N}_])/iu;
const OUTER_QUOTES = /^\s*["'“”‘’„‚«»‹›]+|["'“”‘’„‚«»‹›]+\s*$/gu;
// The words a line may open with before it asks: a greeting or a call for
// attention, alone or before the name ("Hey Mira, kannst du Detect Magic?",
// "Sag mal, ...", "Dis-moi, ...", "Oye, ..."). Read only from the front, the
// question behind "Hey Mira," was no question, and the cast went through
// (issue 1214).
const OPENER = /^(?:(?:hey|hi|hello|oh|okay|ok|so|well|say|listen|hallo|na|also|sag\s+mal|hör\s+mal|du|hé|eh|salut|dis(?:-moi)?|écoute|oye|hola|bueno|dime|oiga)(?![\p{L}\p{M}\p{N}_])[\s,:!]*)+/iu;

type Line = { content: string; intent?: { card?: string } | null };

// The names the companion answers to: the whole name, and each capitalized
// part of it ("Mira" for "Mira Steinfeld").
function callNames(name: string): string[] {
  const parts = name.split(/\s+/u).filter((part) => part.length > 1 && /^\p{Lu}/u.test(part));
  return [name, ...parts].filter((entry) => entry.trim());
}

// The question with its opener and the companion's name taken off the
// front: "Hey Mira, sag mal, kannst du ...?" is "kannst du ...?". A line
// that opens with someone else's name keeps it, and asks that one.
function bareQuestion(line: string, who: RegExp | null): string {
  let rest = line.replace(OPENER, "");
  const named = who?.exec(rest);
  if (named?.index === 0 && /^[\s,:!]/u.test(rest.slice(named[0].length))) {
    rest = rest.slice(named[0].length).replace(/^[\s,:!]+/u, "").replace(OPENER, "");
  }
  return rest;
}

// A spell named as one: "Do you know Cure Wounds?", "Kennst du Identify?"
// asks about a spell with no word for magic in it. Only a name written with
// its capital counts, so "Can you light the way?" and "Can you shield me?"
// stay ordinary questions about the companion, not about a spell.
function namesSpell(line: string, spells: readonly string[]): boolean {
  const named = spells.filter((spell) => spell.trim().length > 1);
  if (!named.length) {
    return false;
  }
  return [...line.matchAll(namesPattern(named, "giu"))].some((match) => match.index > 0 && /^\p{Lu}/u.test(match[0]));
}

// Whether every player line since the GM last spoke only asks the companion
// named `name` what they can cast. `spells` are the spell names on their
// sheet, read as naming magic.
export function companionCastIsOnlyAQuestion(lines: readonly Line[], name: string, english: boolean, spells: readonly string[] = []): boolean {
  const spoken = lines.map((line) => line.content.replace(OUTER_QUOTES, "").trim());
  if (!lines.length || lines.some((line) => line.intent?.card) || !spoken.every((line) => onlyAsks(line, english))) {
    return false;
  }
  // A named question is for that companion; a bare "can you" may be
  // directed at the companion in the scene without repeating the name.
  const who = name.trim() ? namesPattern(callNames(name), "iu") : null;
  const questions = spoken.map((line) => bareQuestion(line, who));
  return !questions.some((line) => EXPLICIT_REQUEST.test(line) || NOW.test(line) || (CASTS.test(line) && AIMED.test(line))) &&
    questions.some((line) => CAPABILITY.test(line) && (MAGIC.test(line) || namesSpell(line, spells)));
}
