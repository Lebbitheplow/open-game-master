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

type Line = { content: string; intent?: { card?: string } | null };

export function companionCastIsOnlyAQuestion(lines: readonly Line[], name: string, english: boolean): boolean {
  const spoken = lines.map((line) => line.content.replace(OUTER_QUOTES, "").trim());
  if (!lines.length || lines.some((line) => line.intent?.card) || !spoken.every((line) => onlyAsks(line, english))) {
    return false;
  }
  const who = name ? namesPattern([name], "iu") : null;
  const questions = spoken.map((line) => {
    const named = who?.exec(line);
    // A named question is for that companion; a bare "can you" may be
    // directed at the companion in the scene without repeating the name.
    return named?.index === 0 && /^[\s,:]/u.test(line.slice(named[0].length))
      ? line.slice(named[0].length).replace(/^[\s,:]+/u, "")
      : line;
  });
  return !questions.some((line) => EXPLICIT_REQUEST.test(line) || NOW.test(line) || (CASTS.test(line) && AIMED.test(line))) &&
    questions.some((line) => CAPABILITY.test(line) && MAGIC.test(line));
}
