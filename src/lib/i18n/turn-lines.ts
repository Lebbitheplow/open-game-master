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
import type { EngineLine } from "@/lib/i18n/line-patterns";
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

const ROLLED = /^(-?\d+) vs AC (-?\d+): (?:HIT for ([^;()]+?)( \(CRIT\))?|miss)$/;
const DUPLICATE = /^(-?\d+): strikes a duplicate$/;
const NOT_MADE = /^(.+?) not made: (.+) is out of this attack's reach$/u;

function weaponWord(name: string, locale: Locale): string {
  const attack = contentName("actions", name, locale);
  return attack === name ? contentName("items", name, locale) : attack;
}

// One swing; one this does not know stays as the engine wrote it.
function swingWords(swing: string, t: T, locale: Locale): string {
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
  return short ? t("{weapon} not made: {target} is out of this attack's reach", { weapon: weaponWord(short[1], locale), target: short[2] }) : swing;
}

export function attackWords(found: Record<string, string | undefined>, t: T, locale: Locale): string {
  const { enemy = "", target = "", weapon = "", swings = "", fate } = found;
  const said = t("{enemy} attacks {target} with {weapon} ({swings}).", {
    enemy: unseenWord(enemy, t),
    target,
    weapon: weaponWord(weapon, locale),
    swings: swings.split("; ").map((swing) => swingWords(swing, t, locale)).reduceRight((rest, first) => t("{first}; {rest}", { first, rest })),
  });
  return fate ? `${said} ${t(fate === "dies" ? "{target} dies!" : "{target} falls!", { target })}` : said;
}
