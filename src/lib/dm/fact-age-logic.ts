// A fact that counts from the day it was told ("silent since six days ago")
// is true of that day only, and the sheet says it unchanged for the rest of
// the story: the GM's people were "six days" and "eleven days" into the same
// silence in one act (arc run 2026-12-28, #68). Such a fact is shown with the
// date it was noted on, which stays the same from turn to turn, so the
// narrator can count from it.
//
// The words are those of the languages the engine reads a player's own words
// in. In another language, or for a turn of phrase missed here, the fact is
// shown as before, without its date.
const COUNTS_FROM_THE_TELLING = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[
    "ago|yesterday|today|tonight|tomorrow|last (?:night|week|month)|next (?:week|month)|this (?:morning|evening)",
    "geleden|gisteren|vandaag|morgen|vannacht",
    "vor \\S+ (?:tagen|wochen|monaten|jahren|nächten|stunden)|gestern|heute",
    "il y a \\S+ (?:jours?|semaines?|mois|ans?|nuits?|heures?)|hier|aujourd['’]hui|demain",
    "(?:giorn[oi]|settiman[ae]|mes[ei]|ann[oi]|nott[ei]|or[ae]) fa|ieri|oggi|stanotte|domani",
    "há \\S+ (?:dias?|semanas?|mês|meses|anos?|noites?|horas?)|ontem|hoje|amanhã",
    "hace \\S+ (?:días?|semanas?|mes|meses|años?|noches?|horas?)|ayer|hoy|anoche|mañana",
    "назад|вчера|сегодня|завтра",
  ].join("|")})(?![\\p{L}\\p{N}])`,
  "iu",
);

export function countsFromTheTelling(fact: string): boolean {
  return COUNTS_FROM_THE_TELLING.test(fact.normalize("NFC"));
}
