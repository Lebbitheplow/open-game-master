// What a "not" turns down at a table that does not play in English: the
// clauses of a player's line that hold a word of refusing, taken out.
//
// English reads the refusal itself (player-word-logic.ts TURNED_DOWN). At
// every other table a line that refused a thing still counted as asking for
// it by naming it, which mattered little while a spell was looked for by its
// English name alone. Now that "Лечение ран" is read as Cure Wounds (issue
// 1568), "Я не буду применять Лечение ран" would have the server cast it.
//
// The whole clause goes, wherever its "not" stands: German and Swedish put it
// after what they refuse ("Ich wirke Segen nicht"). That errs on the side of
// hearing no request, and what is lost here is still read by the utility model
// (src/lib/dm/cast-asked.ts) or left to the narrator, as it was before.
//
// Pure: words in, words out (scripts/test-slotless-cast.mjs).
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

type Refusal = {
  // Whole words of refusing, as regex sources.
  not: string;
  // The words that begin another clause with no comma before them.
  joins: string;
};

const REFUSALS: Record<Exclude<TableLanguage, "english">, Refusal> = {
  danish: { not: "ikke|ingen|intet|aldrig|uden|hverken|i stedet for", joins: "og|men|så" },
  dutch: { not: "niet|geen|nooit|zonder|noch|in plaats van", joins: "en|maar|dan|dus" },
  finnish: { not: "en|et|ei|emme|ette|eivät|enkä|eikä|älä|älkää|ilman|sijaan", joins: "ja|mutta|sitten" },
  french: { not: "ne|n['’]\\p{L}+|pas|jamais|sans|aucune?|ni|au lieu d(?:e|u|es)|plutôt qu(?:e|['’]\\p{L}+)", joins: "et|mais|puis|alors|donc" },
  german: { not: "nicht|kein\\p{L}*|nie|niemals|ohne|statt|anstatt|weder|verzichte[nt]?", joins: "und|aber|sondern|dann|also" },
  hungarian: { not: "nem|ne|sem|se|semmi\\p{L}*|soha|nélkül|helyett", joins: "és|de|hanem|aztán" },
  indonesian: { not: "tidak|tak|ndak|ngg?ak|enggak|gak|ga|belum|jangan|bukan|tanpa|daripada|alih-alih", joins: "dan|tapi|tetapi|lalu" },
  irish: { not: "ní|níl|nílim|nach|ná|gan|níor|in ionad", joins: "agus|ach" },
  italian: { not: "non|mai|senza|nessun\\p{L}*|né|neanche|nemmeno|neppure|invece d(?:i|el|ella|ello|ei|egli|elle)", joins: "e|ma|poi|quindi" },
  norwegian: { not: "ikke|ikkje|ingen|inga|aldri|uten|utan|verken|i stedet for", joins: "og|men|så" },
  portuguese: { not: "não|nunca|nem|jamais|tampouco|sem|nenhuma?|em vez d(?:e|o|a)", joins: "e|mas|depois|então" },
  russian: { not: "не|нет|ни|без|никогда|вместо|нельзя|никак\\p{L}*|отказыва\\p{L}*", joins: "и|а|но|затем|потом|поэтому" },
  spanish: { not: "no|nunca|jamás|ni|tampoco|sin|ningun[ao]?|ningún|en (?:vez|lugar) de", joins: "y|pero|sino|luego|entonces" },
  swedish: { not: "inte|ej|ingen|inget|inga|varken|aldrig|utan|i stället för|istället för", joins: "och|men|så" },
  // Turkish refuses inside the verb: "yapmıyorum", "kullanmayacağım",
  // "yapmam", "yapmadan", "yapmaz", "yapmayalım". Not the bare "kullanma",
  // which is as often the act itself: "İyileştirme" is healing.
  turkish: {
    not: "değil|yok|asla|\\p{L}+m[ıiuü]yor\\p{L}*|\\p{L}+m[ae]y[ae]ca[kğ]\\p{L}*|\\p{L}+m[ae]yece[kğ]\\p{L}*|\\p{L}{2,}m[ae]m|\\p{L}{2,}m[ae]d[ae]n|\\p{L}{2,}m[ae]z(?:s[ıi]n\\p{L}*|l[ae]r|d[ıi]\\p{L}*|s[ae]\\p{L}*)?|\\p{L}{2,}m[ae]y[ae]l[ıi]m|\\p{L}{2,}m[ae]d[ıi]\\p{L}*|hiçbir|yerine",
    joins: "ve|ama|fakat|sonra",
  },
};

const whole = (source: string) => `(?<![\\p{L}\\p{M}\\p{N}])(?:${source})(?![\\p{L}\\p{M}\\p{N}])`;

const patterns = new Map<string, { not: RegExp; breaks: RegExp }>();

function patternsFor(language: Exclude<TableLanguage, "english">): { not: RegExp; breaks: RegExp } {
  let made = patterns.get(language);
  if (!made) {
    const { not, joins } = REFUSALS[language];
    made = { not: new RegExp(whole(not), "iu"), breaks: new RegExp(`([.!?;:,\\n…—–]|${whole(joins)})`, "iu") };
    patterns.set(language, made);
  }
  return made;
}

// The line with every clause that refuses something taken out. A line that
// refuses nothing comes back as it was written, joining words and all, so a
// name with an "and" in it ("Защита от добра и зла") still reads whole.
export function withoutRefused(line: string, language: Exclude<TableLanguage, "english">): string {
  const { not, breaks } = patternsFor(language);
  return line
    .split(breaks)
    .map((piece, at) => (at % 2 === 0 && not.test(piece) ? " " : piece))
    .join("");
}
