// The lines the table reads when the server plays a creature's turn itself, in
// the reader's language: who has no turn and why, whom a creature goes for,
// and the attack with every swing of it. The engine's side is
// src/lib/dm/turn-lines-logic.ts and src/lib/dm/ally-turn-logic.ts;
// fight-lines.ts reads these beside its own sentences.
//
// A missed swing, a second swing, a death and a creature "goes for" a hero
// with a dot in the name all stood in English inside a French note: the chat
// read one shape of the attack line, and the engine writes several.
import { contentName } from "@/lib/content/names";
import { compileLine, readLine, type CompiledLine, type EngineLine } from "@/lib/i18n/line-patterns";
import type { Locale, TranslateVars } from "@/lib/i18n/translate";

type T = (english: string, vars?: TranslateVars) => string;

export const TURN_SENTENCES: readonly EngineLine[] = [
  "Skipped enemy turns resolve automatically:",
  // ally-turn-logic.ts
  "{name} is bound and takes no turns.",
  "{name} lies senseless and takes no turns.",
  "{name} keeps out of the fighting.",
  "{name} joins the turn order.",
  "{name} is not at this fight.",
  "{name} is behind a shut door and comes in on their own turn.",
  "{name} opens the door and comes into the fight.",
  "{name} holds back this turn.",
  "{name} holds their ground: no foe is within their reach.",
  // turn-lines-logic.ts aimLine
  "{name} goes for {target}, who is already hurt.",
  "{name} goes for {target}, the nearest.",
  // enemy-found-logic.ts, morale-turn.ts
  "{name} is in plain view and no longer hidden.",
  "{name} searches and finds no one.",
  "{name} is broken and flees the fight.",
  "{name} is broken and has nowhere to run: it yields.",
  "{name} is broken, and goes where {steed} carries it.",
];

// turn-lines-logic.ts tableName: a creature the table may not be told of.
export const unseenWord = (name: string, t: T): string => {
  if (name !== "Someone unseen") return name;
  const word = t("someone unseen");
  return `${word.charAt(0).toLocaleUpperCase()}${word.slice(1)}`;
};

// turn-lines-logic.ts attackLine, whole: who, whom, with what, each swing, and
// what it did to them.
export const attackPattern = (name: string) =>
  new RegExp(`(?<=^|\\s)(?<enemy>${name}) attacks (?<target>${name}) with (?<weapon>[^\\n(:;]+?) \\((?<swings>[^\\n]+?)\\)\\.(?: \\k<target> (?<fate>falls|dies)!)?(?=\\s|$)`, "gu");

// Why one swing of a routine was not made, or missed whatever it rolled.
export const SWING_REASONS: readonly EngineLine[] = [
  "{owner}'s mount is out of this attack's reach",
  "{owner}'s {name} is out of this attack's reach",
  "its Multiattack's melee attacks leave one attack at range a turn",
  "its Multiattack's melee attacks leave {count} attacks at range a turn",
  "it follows only a hit, and the attack before it missed",
  "{name} fell to what answered its earlier swing and makes no more attacks",
  "{name} is inside {other}: total cover against attacks and other effects from outside it.",
  "{name} is inside {other}: from there only {other} can be reached.",
  "underwater: a ranged attack past the {weapon}'s normal range misses",
  {
    says: "{name} threw their {weapon} and it lies {feet} ft away, by the creature it was thrown at: they use it again once they stand within 5 ft of it (move them there and it is picked up), or after the fight. Another attack of theirs can be made now.",
    shows: "{name} threw their {weapon}, which lies {feet} ft away",
  },
  "{caster}'s Wind Wall stands between them: the shot at {name} is deflected upward and misses.",
  "Wind Wall stands between them: the shot at {name} is deflected upward and misses.",
];
const COUNTED = Object.fromEntries(["bonus", "count", "feet"].map((slot) => [slot, "\\d+"]));
let reasons: CompiledLine[] | null = null;

const ROLLED = /^(-?\d+) vs AC (-?\d+): (?:HIT for ([^;()]+?)( \(CRIT\))?|miss)$/;
const DUPLICATE = /^(-?\d+): strikes a duplicate$/;
const NOT_MADE = /^([^:]+?) not made: (.+)$/u;
const OUT_OF_REACH = /^(.+) is out of this attack's reach$/u;
const MISSED = /^([^:]+?): (.+)$/u;

// A routine names each of its attacks ("Scimitar, Bite").
const weaponWord = (names: string, locale: Locale): string =>
  names
    .split(", ")
    .map((name) => {
      const attack = contentName("actions", name, locale);
      return attack === name ? contentName("items", name, locale) : attack;
    })
    .join(", ");

function reasonWords(why: string, t: T, locale: Locale): string | null {
  reasons ??= SWING_REASONS.map((line) => compileLine(line, COUNTED));
  return readLine(reasons, why, t, (slot, value) => (slot === "weapon" ? weaponWord(value, locale) : value));
}

// One swing; null for one this does not know.
function swingWords(swing: string, t: T, locale: Locale): string | null {
  const rolled = ROLLED.exec(swing);
  if (rolled) {
    const [, roll, ac, dmg, crit] = rolled;
    return dmg === undefined
      ? t("{roll} vs AC {ac}: {outcome}", { roll, ac, outcome: t("MISS") })
      : t("{roll} vs AC {ac}: {outcome} for {dmg}", { roll, ac, outcome: t(crit ? "CRIT" : "HIT"), dmg });
  }
  const duplicate = DUPLICATE.exec(swing);
  if (duplicate) return t("{roll}: strikes a duplicate", { roll: duplicate[1] });
  const short = NOT_MADE.exec(swing);
  if (short) {
    const weapon = weaponWord(short[1], locale);
    const why = reasonWords(short[2], t, locale);
    const away = why === null ? OUT_OF_REACH.exec(short[2]) : null;
    return away
      ? t("{weapon} not made: {target} is out of this attack's reach", { weapon, target: away[1] })
      : t("{weapon} not made: {why}", { weapon, why: why ?? short[2] });
  }
  const missed = MISSED.exec(swing);
  const why = missed && reasonWords(missed[2], t, locale);
  return missed && why ? t("{weapon}: {why}", { weapon: weaponWord(missed[1], locale), why }) : null;
}

// Null when no swing in the bracket is the engine's: a person wrote the line.
// One unknown swing among others stays as the engine wrote it.
export function attackWords(found: Record<string, string | undefined>, t: T, locale: Locale): string | null {
  const { enemy = "", target = "", weapon = "", swings = "", fate } = found;
  const written = swings.split("; ");
  const read = written.map((swing) => swingWords(swing, t, locale));
  if (read.every((swing) => swing === null)) return null;
  const said = t("{enemy} attacks {target} with {weapon} ({swings}).", {
    enemy: unseenWord(enemy, t),
    target,
    weapon: weapon === "an attack" ? t(weapon) : weaponWord(weapon, locale),
    swings: read.map((swing, index) => swing ?? written[index]).reduceRight((rest, first) => t("{first}; {rest}", { first, rest })),
  });
  return fate ? `${said} ${t(fate === "dies" ? "{target} dies!" : "{target} falls!", { target })}` : said;
}
