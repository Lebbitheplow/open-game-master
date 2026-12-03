import { namesPattern } from "@/lib/language/text-logic";
import { onlyAsks } from "./player-word-logic";

// Deliberately narrow: a conversation about a spell is not a request to
// spend it. Keep ambiguous wording as a question, but accept a polite
// explicit request ("Could you please cast ...?").
const CAPABILITY = /^(?:(?:can|could|are)\s+you|do you (?:know|have)|(?:kannst|könntest|kennst|beherrschst|hast)\s+du)(?![\p{L}\p{M}\p{N}_])/iu;
const MAGIC = /(?<![\p{L}\p{M}\p{N}_])(?:cast|spell|spells|magic|ritual|wirk\p{L}*|zauber\p{L}*|magie)(?![\p{L}\p{M}\p{N}_])/iu;
const EXPLICIT_REQUEST = /(?:^(?:(?:can|could)\s+you\s+please|(?:kannst|könntest)\s+du\s+bitte)\s+|,\s*(?:please|bitte)\s*[?？]$)/iu;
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
  return !questions.some((line) => EXPLICIT_REQUEST.test(line)) &&
    questions.some((line) => CAPABILITY.test(line) && MAGIC.test(line));
}
