// When a rest ends, as the players say it.
//
// take_rest ran a long rest's eight hours from wherever the clock stood and
// had no way to be told an end. "We camp until first light", said at 16:39,
// was a rest that ended at 00:39, and one said at 11:21 ended at 19:21 the
// same day and helped nobody (arc run 2026-12-28, #8). So a rest has an
// `until`: a clock time, or first light by the season's sun. The party waits
// in camp first and rests the hours before that end.
//
// Pure: no database.
import type { Instant } from "@/lib/dm/calendar";
import { clockTimeOf, minutesUntil } from "@/lib/dm/scene-time-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

// `daybreak`: the end was said as the light of morning rather than a time on
// a clock, so sleeping in a little is still what was asked.
export type RestUntil = { minute: number; daybreak: boolean };

const L = "\\p{L}\\p{N}_";
const at = (body: string) => new RegExp(`(?<![${L}])(?:${body})(?![${L}])`, "iu");

type RestWords = {
  // The morning, however it is named.
  daybreak: string;
  // "until", as it stands before the morning.
  until: string;
  // A night asked for with no end named: it ends in the morning.
  night: string;
  // Resting at all: what the newest posts are read for.
  rest: string;
  // Waiting for the hour a long rest can be had again: "until we can long
  // rest", "until a long rest counts".
  counts: string;
  // What turns the words after it into their opposite, and whether it may
  // stand behind the verb ("wir rasten nicht").
  not: string;
  notAfter?: true;
};

// English is read at every table (the model writes a reason in it), the
// others at their own, as the readers of hit dice and of a turn's end do.
const WORDS: Partial<Record<TableLanguage, RestWords>> = {
  english: {
    daybreak: "(?:the\\s+)?(?:first\\s+light|dawn|day\\s?break|sun\\s?rise|sun[- ]?up|(?:next\\s+)?morning|day\\s?light)",
    until: "until|till|til|'til|through\\s+to",
    night: "(?:for|through|out)\\s+the\\s+night(?!['’])|overnight|the\\s+night\\s+through|(?:a|the)\\s+(?:full\\s+|whole\\s+|good\\s+)?night'?s\\s+(?:rest|sleep|camp)|sleep\\s+the\\s+night",
    rest: "rest|rests|rested|resting|sleep|sleeps|sleeping|camp|camps|camping|bed|beds|bedding|bedrolls?|nap|naps|breather|turn(?:s|ing)?\\s+in(?=\\s*(?:[.,;!?]|$)|\\s+(?:for|early|now))|overnight|lie\\s+down|lay\\s+down",
    counts:
      "(?:until|till|til|'til)\\s+(?:then|it\\s+counts|it's\\s+possible)|(?:until|till|til|'til)\\s+(?:[\\p{L}'’]+\\s+){0,4}?(?:can|could|able|may|allowed|ready)\\s+(?:[\\p{L}'’]+\\s+){0,4}?(?:rest|sleep|camp)|(?:until|till|til|'til)\\s+(?:(?:a|the|our|another|next)\\s+){0,2}(?:long\\s+)?rest\\s+(?:[\\p{L}'’]+\\s+){0,3}?(?:possible|counts?|available|allowed|ready|works?)",
    not: "not|never|no|cannot|can't|don't|won't|without|instead\\s+of|rather\\s+than",
  },
  german: {
    daybreak: "(?:zum\\s+|zur\\s+)?(?:ersten\\s+licht|morgengrauen|morgendämmerung|tagesanbruch|sonnenaufgang|(?:nächsten\\s+)?morgen|es\\s+hell\\s+wird)",
    until: "bis",
    night: "(?:für|über|durch)\\s+die\\s+nacht|die\\s+nacht\\s+(?:über|durch)|die\\s+ganze\\s+nacht|nachtlager|nachtruhe",
    rest: "rast\\p{L}*|ruh\\p{L}*|schlaf\\p{L}*|schläf\\p{L}*|lager\\p{L}*|nachtlager|nachtruhe|ausruhen|übernacht\\p{L}*|pause",
    counts:
      "bis\\s+dahin|bis\\s+(?:[\\p{L}]+\\s+){0,5}?(?:rasten|ruhen|schlafen|rast\\s+(?:machen|einlegen))\\s+(?:können|dürfen|kann|darf)|bis\\s+(?:[\\p{L}]+\\s+){0,3}?rast\\s+(?:[\\p{L}]+\\s+){0,2}?(?:möglich|zählt|erlaubt|geht)",
    not: "nicht|nie|kein\\p{L}*|ohne|statt",
    notAfter: true,
  },
  french: {
    daybreak: "(?:à\\s+|au\\s+|aux\\s+)?(?:l'aube|l'aurore|(?:lever\\s+du\\s+)(?:jour|soleil)|petit\\s+matin|(?:lendemain\\s+)?matin|premières?\\s+lueurs?|demain\\s+matin)",
    until: "jusqu['’]?(?:à|au|aux|en)?",
    night: "(?:pour|toute)\\s+la\\s+nuit|une\\s+(?:bonne\\s+)?nuit\\s+de\\s+(?:repos|sommeil)|passer\\s+la\\s+nuit|passons\\s+la\\s+nuit",
    rest: "repos\\p{L}*|dor\\p{L}*|camp\\p{L}*|sommeil|bivoua\\p{L}*|nuit|pause",
    counts:
      "jusque[- ]là|jusqu['’]à\\s+(?:ce\\s+(?:que|qu['’])\\s*|pouvoir\\s+)(?:[\\p{L}'’]+\\s+){0,5}?(?:repos\\p{L}*|dormir)|(?:jusqu['’]à\\s+ce\\s+qu['’]un|avant\\s+qu['’]un)\\s+(?:long\\s+)?repos\\s+(?:long\\s+)?(?:[\\p{L}'’]+\\s+){0,2}?(?:possible|compte)",
    not: "ne|n'|pas|jamais|sans",
  },
  spanish: {
    daybreak: "(?:el\\s+|la\\s+|las\\s+)?(?:amanecer|alba|salida\\s+del\\s+sol|primera\\s+luz|primeras\\s+luces|mañana)",
    until: "hasta",
    night: "(?:por|toda)\\s+la\\s+noche|pasar\\s+la\\s+noche|pasamos\\s+la\\s+noche",
    rest: "descans\\p{L}*|dorm\\p{L}*|duerm\\p{L}*|acamp\\p{L}*|campamento|noche|siesta|pausa",
    counts:
      "hasta\\s+entonces|hasta\\s+(?:que\\s+)?(?:[\\p{L}]+\\s+){0,3}?(?:podamos|pueda|puedan|poder)\\s+(?:[\\p{L}]+\\s+){0,4}?(?:descans\\p{L}*|dormir|acampar)|hasta\\s+que\\s+(?:un\\s+|el\\s+)?descanso\\s+(?:[\\p{L}]+\\s+){0,3}?(?:posible|cuente)",
    not: "no|nunca|sin",
  },
};

const readable = (language: TableLanguage): RestWords[] => [WORDS.english!, ...(language !== "english" && WORDS[language] ? [WORDS[language]!] : [])];

// Whether a sentence holds these words and does not deny them: "we can't wait
// until dawn" is no rest until dawn, "we sleep; nobody can stop us" is one.
function says(sentence: string, body: string, words: RestWords): boolean {
  if (!at(body).test(sentence)) {
    return false;
  }
  const few = `(?:\\s+[${L}'’]+){0,3}?\\s+`;
  return !at(`(?:${words.not})${few}(?:${body})`).test(sentence) && !(words.notAfter && at(`(?:${body})(?:\\s+[${L}]+){0,2}?\\s+(?:${words.not})`).test(sentence));
}

// Sentences, so a "not" in one says nothing of the next.
const sentences = (text: string) => text.split(/(?<=[.!?;:\n])\s+|\n+/u).filter((part) => part.trim());

// take_rest's `until` as sent: "06:00", "first light", "until dawn". Null for
// anything that names neither a clock time nor the morning.
export function restUntilOf(said: string, sunrise: number): RestUntil | null {
  const text = said.trim();
  const clock = clockTimeOf(text);
  if (clock !== null) {
    return { minute: clock, daybreak: false };
  }
  return Object.values(WORDS).some((words) => new RegExp(`^(?:(?:${words.until})\\s+)?(?:${words.daybreak})$`, "iu").test(text)) ? { minute: sunrise * 60, daybreak: true } : null;
}

// Whether words ask to rest until the morning: "we camp until first light",
// "bis zum Morgengrauen", or a night's rest with no end named. A clause that
// says the opposite ("we can't wait until dawn") does not.
export function restsUntilDaybreak(text: string, language: TableLanguage): boolean {
  return sentences(text).some((sentence) =>
    readable(language).some(
      (words) => says(sentence, `(?:${words.until})\\s+(?:${words.daybreak})`, words) || (says(sentence, words.night, words) && says(sentence, words.rest, words)),
    ),
  );
}

// Whether words ask to wait out the hours until a long rest counts again: "we
// wait until we can long rest" (a player's report, 2027-01-02: it took the
// storyteller a wait, then a rest, and often only one of them came).
export function waitsUntilItCounts(text: string, language: TableLanguage): boolean {
  return sentences(text).some((sentence) => readable(language).some((words) => says(sentence, words.counts, words)));
}

// take_rest's `until` sent as that same hour: "it counts".
export function untilItCounts(said: string): boolean {
  return /\bcounts?\b/i.test(said) || Object.values(WORDS).some((words) => at(words.counts).test(said) || at(words.counts).test(`until ${said}`));
}

// Whether the players' words ask for a rest at all. At a table whose language
// is not read here nobody can say, and the rest is given (null counts as
// asked by whoever asks).
export function asksForRest(text: string, language: TableLanguage): boolean | null {
  if (!text.trim()) {
    return false;
  }
  const read = readable(language).some((words) => sentences(text).some((sentence) => says(sentence, words.rest, words)));
  return read || (WORDS[language] ? false : null);
}

// How much longer than the morning asked for a party sleeps to make the
// night count (one long rest in 24 hours, measured end to end).
export const SLEEP_IN_MINUTES = 3 * 60;

export type RestPlan = {
  // The whole time the clock moves: the wait in camp, then the rest.
  minutes: number;
  // Of that, the minutes in camp before the rest began.
  waited: number;
  // It ends later than the end asked for: the rest needs its hours
  // ("needs"), or the party sleeps in until the night counts ("sleptIn").
  over?: "needs" | "sleptIn";
  // It ends at the end asked for, too short for the rest it was called.
  cut?: true;
};

// How long a rest of `length` minutes begun at `start` takes when it is to
// end at `until`. `countsFrom`: the first instant a long rest may end at and
// count for those only the 24-hour rule keeps from it. `helps`: whether
// somebody gains from the rest run its whole length from now.
export function planRest(input: { start: Instant; length: number; until: RestUntil; countsFrom?: Instant; helps: boolean }): RestPlan {
  const { start, length, until, helps } = input;
  const gap = minutesUntil(start, until.minute);
  if (gap >= length) {
    const short = (input.countsFrom ?? 0) - (start + gap);
    return until.daybreak && short > 0 && short <= SLEEP_IN_MINUTES
      ? { minutes: gap + short, waited: gap + short - length, over: "sleptIn" }
      : { minutes: gap, waited: gap - length };
  }
  // Morning is nearer than the rest is long: the rest needs its hours, if it
  // helps anyone. If it does not, it ends when the players said.
  return helps ? { minutes: length, waited: 0, over: "needs" } : { minutes: gap, waited: 0, cut: true };
}
