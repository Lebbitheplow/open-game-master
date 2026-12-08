import { containsPhrase, namesPattern } from "@/lib/language/text-logic";
import { onlyAsks } from "./player-word-logic";

// Deliberately narrow: a conversation about a spell is not a request to
// spend it. Keep ambiguous wording as a question, but accept a polite
// explicit request ("Could you please cast ...?"). The tables play in
// English, German, French and Spanish; read in English and German alone, a
// French table's "Rowan, peux-tu lancer Détection de la magie ?" still spent
// the slot, since every other language's question only ends in "?".
//
// Audit 2026-12-06 (B3): 24 of 30 everyday forms still cast. Added: French
// in statement order ("tu peux lancer ... ?", "tu connais des sorts ?"),
// German Sie and ihr, "would you be able to", "have you got", the Spanish
// conditional ("¿sabrías ...?", "¿serías capaz de ...?"), the companion
// named as the subject ("Can Mira cast ...?", "Kann Mira ...?", "¿Mira puede
// ...?"), a "¿" before the opener or the name, a compound of "zauber"
// ("Heilzauber"), and a question typed with no mark ("Mira, can you cast
// Detect Magic").
const WORD = String.raw`[\p{L}\p{M}\p{N}_]`;
// Openers that ask by their word order, the verb before its subject: these
// ask with or without a question mark.
const INVERTED = String.raw`(?:(?:can|could|are)\s+you|would\s+you\s+be\s+able\s+to|do\s+you\s+(?:know|have)|have\s+you\s+got|(?:kannst|könntest|kennst|beherrschst|hast)\s+du|(?:können|könnten|kennen|beherrschen|haben)\s+sie|(?:könnt|könntet|kennt|beherrscht|habt)\s+ihr|(?:peux|pourrais|sais|saurais|connais|as)-tu|(?:pouvez|pourriez|savez|sauriez|connaissez|avez)-vous|est-ce\s+qu(?:e\s+|['’])(?:tu|vous))`;
// Openers in statement order, which ask only with the mark: French "tu peux
// ... ?", and Spanish, which drops the subject. With no mark "Tu peux lancer
// Lumière." and "Puedes lanzar Luz." are a go-ahead.
const STATED = String.raw`(?:tu\s+(?:peux|pourrais|sais|saurais|connais|as)|vous\s+(?:pouvez|pourriez|savez|sauriez|connaissez|avez)|puedes|podr[ií]as|sabes|sabr[ií]as|te\s+sabes|(?:eres|ser[ií]as)\s+capaz\s+de|conoces|tienes|(?:puede|podr[ií]a|sabe|sabr[ií]a|conoce|tiene)\s+usted)`;
const CAPABILITY = new RegExp(`^¿?\\s*(?:${INVERTED}|${STATED})(?!${WORD})`, "iu");
const UNMARKED = new RegExp(`^(?:${INVERTED})(?!${WORD})`, "iu");
const MAGIC = /(?<![\p{L}\p{M}\p{N}_])(?:cast|spell|spells|magic|ritual|wirk\p{L}*|\p{L}*zauber\p{L}*|magie|lancer|sorts?|sortilèges?|rituel|lanzar|conjuros?|hechizos?|magia)(?![\p{L}\p{M}\p{N}_])/iu;
const EXPLICIT_REQUEST = /(?:^(?:(?:can|could)\s+you\s+please|(?:kannst|könntest)\s+du\s+bitte)\s+|,\s*(?:please|bitte)\s*[?？]$|(?<![\p{L}])(?:s['’]il\s+(?:te|vous)\s+pla[iî]t|por\s+favor)(?![\p{L}]))/iu;
// A request in a table's plain words (audit 2026-12-06, B4): "Kannst du mal
// Magie entdecken wirken?", "Kannst du uns Licht zaubern?", "Peux-tu nous
// lancer Lumière ?" ask for it by the word right behind the opener, and
// beside a casting verb so do "for us", "go ahead and", and a reason for the
// cast ("so we can see", "damit wir etwas sehen", "pour qu'on y voie", "para
// que veamos"). Knowing only please, now and an aim, the reader held 12 of
// 16 such requests as questions about what the companion can do.
const PLAIN_REQUEST = new RegExp(
  [
    String.raw`^(?:(?:kannst|könntest)\s+du|(?:könnt|könntet)\s+ihr|(?:können|könnten)\s+sie)\s+(?:(?:uns|mir)\s+)?(?:uns|mir|bitte|mal|kurz|eben|schnell)(?!${WORD})`,
    String.raw`^(?:(?:peux|pourrais)-tu|(?:pouvez|pourriez)-vous)\s+(?:nous\s|me\s|m['’])`,
  ].join("|"),
  "iu",
);
const WANTED = new RegExp(
  String.raw`(?<!${WORD})(?:for\s+(?:us|me)|go\s+ahead\s+and|so\s+(?:that\s+)?(?:we|i)|damit\s+(?:wir|ich|man)|pour\s+qu(?:e|['’])|para\s+que)(?!${WORD})`,
  "iu",
);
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

// A line with the "¿" and the opener it starts with taken off: "¿Oye Mira,
// puedes ...?" is "Mira, puedes ...?".
function opened(line: string): string {
  return line.replace(/^[¿¡\s]+/u, "").replace(OPENER, "");
}

// The question with its opener and the companion's name taken off the
// front: "Hey Mira, sag mal, kannst du ...?" is "kannst du ...?". A line
// that opens with someone else's name keeps it, and asks that one.
function bareQuestion(line: string, who: RegExp | null): string {
  let rest = opened(line);
  const named = who?.exec(rest);
  if (named?.index === 0 && /^[\s,:!]/u.test(rest.slice(named[0].length))) {
    rest = opened(rest.slice(named[0].length).replace(/^[\s,:!]+/u, ""));
  }
  return rest;
}

// The companion asked about by name, as the subject: "Can Mira cast Detect
// Magic?", "Kann Mira eigentlich Magie entdecken?", "Est-ce que Mira peut
// ...?" ask by their word order; "¿Mira puede lanzar ...?" and "Mira peut
// lancer ... ?" only with the mark.
function aboutThem(who: RegExp): { inverted: RegExp; stated: RegExp } {
  const name = who.source;
  return {
    inverted: new RegExp(`^(?:(?:can|could|does|kann|könnte|kennt|beherrscht|hat)\\s+${name}|est-ce\\s+qu(?:e\\s+|['’])${name}\\s+(?:peut|pourrait|sait|connaît))(?!${WORD})`, "iu"),
    stated: new RegExp(`^(?:${name}\\s+(?:peut|pourrait|sait|connaît|puede|podr[ií]a|sabe|conoce|tiene)|(?:puede|podr[ií]a|sabe|conoce|tiene)\\s+${name})(?!${WORD})`, "iu"),
  };
}

// A question typed with no mark, as chat and dictation write one: a single
// sentence.
function unmarked(line: string): boolean {
  return !/[?？؟]/u.test(line) && !/[.!…;]\s*\S/u.test(line);
}

function questionClauses(line: string): string[] {
  return line.split(/(?<=[?？؟])\s*/u).filter(Boolean);
}

// A question that asks for the spell rather than about it: please, now, the
// table's plain words for a request, or a casting verb with an aim or a
// reason.
function explicitSpellRequest(line: string): boolean {
  return EXPLICIT_REQUEST.test(line) || PLAIN_REQUEST.test(line) || NOW.test(line) || (CASTS.test(line) && (AIMED.test(line) || WANTED.test(line)));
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
  if (!lines.length || lines.some((line) => line.intent?.card)) {
    return false;
  }
  // A named question is for that companion; a bare "can you" may be
  // directed at the companion in the scene without repeating the name.
  const who = name.trim() ? namesPattern(callNames(name), "iu") : null;
  const about = who ? aboutThem(who) : null;
  const questions = spoken.map((line) => bareQuestion(line, who));
  // Every line asks: by its mark, or by its word order alone.
  const byOrder = (at: number) => unmarked(spoken[at]) && (UNMARKED.test(questions[at]) || Boolean(about?.inverted.test(opened(spoken[at]))));
  if (!spoken.every((line, at) => onlyAsks(line, english) || byOrder(at))) {
    return false;
  }
  const capability = (at: number) => CAPABILITY.test(questions[at]) || Boolean(about && (about.inverted.test(opened(spoken[at])) || about.stated.test(opened(spoken[at]))));
  if (questions.some(explicitSpellRequest)) return false;
  const aboutMagic = (line: string) => MAGIC.test(line) || namesSpell(line, spells);
  if (questions.some((line, at) => capability(at) && aboutMagic(line))) return true;
  const addressed = namedCapabilityQuestion(lines, [{ name }], english);
  return Boolean(addressed && CAPABILITY.test(addressed.question) && aboutMagic(addressed.question));
}

// A name has to be at the start, not merely mentioned. Strip the same
// greetings as the cast guard before checking the address.
function isAddressedTo(line: string, name: string): boolean {
  const front = line.replace(OPENER, "");
  return Boolean(name.trim() && bareQuestion(front, namesPattern(callNames(name), "iu")) !== front);
}

// Add facts only for one clearly addressed question. Unlike the tool
// refusal, this cannot assume an unnamed "you" refers to a given caster.
export function namedCapabilityQuestion<T extends { name: string }>(
  lines: readonly Line[],
  participants: readonly T[],
  english: boolean,
): { target: T; question: string } | null {
  const [line] = lines;
  if (!line || lines.length !== 1 || line.intent?.card) return null;
  const spoken = line.content.replace(OUTER_QUOTES, "").trim();
  if (!onlyAsks(spoken, english)) return null;
  const [target, other] = participants.filter(({ name }) => isAddressedTo(spoken, name));
  if (!target || other) return null;
  const clauses = questionClauses(bareQuestion(spoken, namesPattern(callNames(target.name), "iu")));
  if (clauses.slice(1).some((part) => participants.some(({ name }) => isAddressedTo(part, name)))) return null;
  const [question, another] = clauses.filter((part) => CAPABILITY.test(part));
  if (!question || another || clauses.some((part) => explicitSpellRequest(part) || !/[?？؟]$/u.test(part))) return null;
  return { target, question };
}

// Lower-case ordinary words can coincide with a spell such as Light. Only
// use them when the question's wording also makes it about magic.
export function mentionsSpellInQuestion(question: string, name: string): boolean {
  return MAGIC.test(question) ? containsPhrase(question, name) : namesSpell(question, [name]);
}
