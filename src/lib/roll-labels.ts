// How a roll is worded wherever it is stored or shown: the detail the engine
// writes, the chronicle card, cinematic mode's toast and chronicle line. An
// attack or damage roll records its attacker, who goes in front, and its
// detail says what was used and against whom, so each creature is named
// once. A roll nobody at the table made (a trap's, a fall's, the GM's own
// dice) records its source as its attacker, so the source goes in front and
// the character it lands on is named in the detail, as a target is. Every
// other roll, and one stored before the attacker was recorded, keeps the
// sheet it concerns (characterId) in front, as it always has.
// Pure (type imports only), so client components and test scripts import it.
// The kind words are the dictionaries' (rollmap.kind.*); the surface that
// shows them passes its translator.

import type { HazardKind, StoredRoll } from "@/lib/db/rolls";
import { contentName } from "@/lib/content/names";
import { translate, type Locale } from "@/lib/i18n/translate";
import skills from "@/lib/srd/skills.json";
import { textKey } from "@/lib/language/text-logic";
import type { RollParts } from "@/lib/roll-parts";
import { storedSkillLabel } from "@/lib/srd/skill-labels";
import { cardLine, makesWords, rollWords, type CardLine, type RollFront, type RollTranslator as T } from "@/lib/roll-words";

type Worded = Pick<StoredRoll, "kind" | "detail" | "attacker"> & { parts?: RollParts | null; characterId?: string | null };

const ABILITY_NAMES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const DETAIL_NAMES = new Map<string, string>([
  ...Object.entries(ABILITY_NAMES).flatMap(([id, name]): Array<[string, string]> => [[id, name], [textKey(name), name]]),
  ...skills.skills.map((skill): [string, string] => [textKey(skill.id.replaceAll("_", " ")), skill.name]),
  ["death", "Death saving throw"], ["initiative", "Initiative"], ["passive perception", "Passive Perception"],
]);

function russianRollWhat(what: string): string | null {
  const key = textKey(what);
  const known = DETAIL_NAMES.get(key);
  if (known) return translate("ru", known);
  // relationship-tools writes exactly skill + target. The target is an
  // author's name, so only a recognised skill before the delimiter changes.
  const toward = /^(.*?) toward ([\s\S]+)$/.exec(what);
  const socialSkill = toward && DETAIL_NAMES.get(textKey(toward[1]));
  if (toward && socialSkill) return translate("ru", "{skill} toward {target}", { skill: translate("ru", socialSkill), target: toward[2] });
  const abilitySkill = /^(.+) \((.+)\)$/.exec(what);
  if (abilitySkill) {
    const ability = DETAIL_NAMES.get(textKey(abilitySkill[1]));
    const skill = DETAIL_NAMES.get(textKey(abilitySkill[2]));
    if (ability && skill) return `${translate("ru", ability)} (${translate("ru", skill)})`;
  }
  const group = /^group (.+) check$/i.exec(what);
  const save = /^(.+) (?:saving throw|save)$/i.exec(what);
  const check = /^(.+) check$/i.exec(what);
  const subject = group?.[1] ?? save?.[1] ?? check?.[1];
  const name = subject && DETAIL_NAMES.get(textKey(subject));
  if (name) return translate("ru", group ? "Group check: {ability}" : save ? "Saving throw: {ability}" : "Check: {ability}", { ability: translate("ru", name) });
  return null;
}

function localizeRollWhat(what: string, locale: Locale): string {
  if ((locale !== "fr" && locale !== "ru") || !what) return what;
  if (locale === "ru") {
    const known = russianRollWhat(what);
    if (known) return known;
    // Older rolls prefix the sheet's name; only the canonical detail after
    // it is translated. A character's name is never a dictionary key.
    const colon = what.lastIndexOf(": ");
    if (colon > 0) {
      const tail = what.slice(colon + 2);
      const localized = localizeRollWhat(tail, locale);
      if (localized !== tail) return what.slice(0, colon + 2) + localized;
    }
  }
  const key = textKey(what);
  const w = contentName("weapons", key, locale);
  if (w !== key) return w;
  const s = contentName("spells", key, locale);
  if (s !== key) return s;
  return what;
}

function localizeDetail(detail: string, locale: Locale): string {
  if ((locale !== "fr" && locale !== "ru") || !detail) return detail;
  const suffix = locale === "ru" ? /^(.+) \((physical|contest)\)$/.exec(detail) : null;
  if (suffix) return `${localizeDetail(suffix[1], locale)} (${translate(locale, suffix[2], { context: "roll.detail" })})`;
  const vsAt = detail.indexOf(" vs ");
  if (vsAt > 0) {
    return `${localizeRollWhat(detail.slice(0, vsAt), locale)} ${locale === "ru" ? "против" : "c/"} ${detail.slice(vsAt + 4)}`;
  }
  const onAt = detail.indexOf(" on ");
  if (onAt > 0) {
    return `${localizeRollWhat(detail.slice(0, onAt), locale)} ${locale === "ru" ? "по" : "sur"} ${detail.slice(onAt + 4)}`;
  }
  return localizeRollWhat(detail, locale);
}

// Rendering only: stored details and the English engine/prompt lines stay
// untouched. A custom roll's description belongs to its author.
export function rollDetailLabel(t: T, kind: string, detail: string, actorName?: string): string {
  const locale = t.locale ?? "en";
  if (locale === "ru" && kind === "skill_check") {
    // The relationship roll records this complete template. Match before
    // generic "vs/on" handling: those words and colons can be in NPC names.
    // Prefer the actual actor prefix: names themselves can contain colons
    // and even another "skill toward" phrase. The target stays verbatim.
    const prefix = actorName ? `${actorName}: ` : "";
    const tail = prefix && detail.startsWith(prefix) ? /^([a-z_ ]+) toward ([\s\S]+)$/.exec(detail.slice(prefix.length)) : null;
    const social = tail ? [detail, actorName!, tail[1], tail[2]] : /^([\s\S]+?): ([a-z_ ]+) toward ([\s\S]+)$/.exec(detail);
    const skill = social && skills.skills.find(row => textKey(row.id.replaceAll("_", " ")) === textKey(social[2].replaceAll("_", " ")));
    if (social && skill) return `${social[1]}: ${translate(locale, "{skill} toward {target}", { skill: translate(locale, skill.name), target: social[3] })}`;
  }
  return kind === "custom" ? detail : localizeDetail(detail, locale);
}


// A stored roll's words as a seat reads them (issue #1064). Parts that make
// the words are read alone, in the reader's language
// (src/lib/roll-words.ts): a site whose family has moved wrote no sentence.
// Any other roll, and one stored before its parts, is shown by the sentence
// its site wrote, through the guarded legacy reader. `front` identifies
// the roller already shown by the card without matching authored names.
function rollDetailWords(t: T, said: Pick<StoredRoll, "detail"> & { kind?: string; parts?: RollParts | null }, front: RollFront | null, tidy: (words: string) => string = (words) => words.trim(), actorName?: string): string {
  if (makesWords(said.parts)) {
    const skillId = said.parts.used?.kind === "skill" ? said.parts.used.key : undefined;
    // The card spaces a canonical skill id before interpolation. Applying
    // spacing to the finished sentence would also rewrite people's names.
    if (tidy === spaced && skillId && skills.skills.some((skill) => skill.id === skillId)) {
      const cardT: T = Object.assign((key: string, vars?: Record<string, string | number>) =>
        t(key, vars?.id === skillId ? { ...vars, id: skillId.replaceAll("_", " ") } : vars), { locale: t.locale, featureName: t.featureName });
      return rollWords(cardT, said.parts, front);
    }
    return rollWords(t, said.parts, front);
  }
  const storedDetail = said.detail ?? "";
  const detail = tidy === spaced ? storedDetail : storedDetail.trim();
  // Only a whole canonical skill id may be spaced. Names and authored
  // descriptions can contain underscores too, in every supported locale.
  const skill = said.kind === "skill_check" ? bareSkillWords(t, detail) : detail;
  if (skill !== detail) return skill;
  const known = DETAIL_NAMES.has(textKey(detail.replaceAll("_", " ")));
  return rollDetailLabel(t, said.kind ?? "", said.kind !== "custom" && known ? tidy(detail) : detail, actorName);
}

function bareSkillWords(t: T, words: string): string {
  return t.locale && t.locale !== "en" ? storedSkillLabel(words, t.locale) : words;
}

// A roll card waiting on its player's dice, as its two faces read it.
type Waiting = { kind: string; detail: string; reason: string; parts?: RollParts | null; carry?: { line?: CardLine } | null };

// The card's words: from its parts where they make them, as its roll will
// read once it lands. A waiting card without worded parts can still show a
// recognized bare skill in the reader's language; custom sentences stay as
// written.
// A title that opens with the card's character (`front`) has the words leave
// that name out, as the roll's own card will.
export function pendingWords(t: T, pending: Waiting, front: RollFront | null = null): string {
  if (makesWords(pending.parts)) return rollWords(t, pending.parts, front);
  return pending.kind === "skill_check" ? bareSkillWords(t, pending.detail) : pending.detail;
}

// What the card says besides: its reason. Where the parts make the words,
// a card whose site says a line of its own in fields reads that line in the
// reader's language (`reason` keeps its English). A card that was given
// none of its own carries its words again as its reason
// (src/lib/roll-words.ts cardReason): that copy is the English sentence, so
// it is not shown under a title that already says the words (`titled`), and
// on a card with no such title it is the words, in the reader's language.
export function pendingReason(t: T, pending: Waiting, titled: boolean): string {
  if (makesWords(pending.parts)) {
    if (pending.carry?.line) {
      return cardLine(t, pending.kind, pending.parts, pending.carry.line);
    }
    if (pending.reason === pending.detail) {
      return titled ? "" : rollWords(t, pending.parts);
    }
  }
  // In an older card, translate the copied title but not a reason the
  // player or narrator provided independently.
  if (pending.reason === pending.detail) {
    const words = pendingWords(t, pending);
    if (words !== pending.detail) return titled ? "" : words;
  }
  return pending.reason;
}

// A skill's id in a card's words reads as words ("sleight_of_hand").
const spaced = (words: string) => words.replaceAll("_", " ");

// One target: "Club vs Aria".
export function rollAgainst(what: string, target: string): string {
  return `${what} vs ${target}`;
}

// An area's creatures, or what a fall lands on: "Fireball on Goblin 1, Goblin 2".
// An area that caught only creatures the table cannot see names none.
export function rollOn(what: string, targets: string[]): string {
  return targets.length ? `${what} on ${targets.join(", ")}` : what;
}

// The two sources that are never given a name, in front of a roll. They are
// chosen by what the source is and never by its name, which is what a
// sentence calls it (src/lib/roll-sources.ts).
const SERVER_NAMED: Partial<Record<HazardKind, string>> = { fall: "The fall", gm: "The GM" };

// Who made the roll: its attacker, else the sheet it concerns. A trap's or a
// hazard's own name is as it was given.
export function rollerName(roll: Pick<StoredRoll, "attacker">, sheetName: string | undefined): string | undefined {
  const by = roll.attacker;
  if (!by) {
    return sheetName;
  }
  return by.kind === "hazard" ? (SERVER_NAMED[by.hazard] ?? by.name) : by.name;
}

// The same, as a seat reads it: the server's two are the dictionaries' words.
function shownRoller(t: T, roll: Pick<StoredRoll, "attacker">, sheetName: string | undefined): string | undefined {
  const by = roll.attacker;
  if (by?.kind === "hazard" && by.hazard === "fall") {
    return t("The fall");
  }
  if (by?.kind === "hazard" && by.hazard === "gm") {
    return t("The GM");
  }
  return rollerName(roll, sheetName);
}

// Who a card shows in front of a roll, by what it is: the attacker, else the
// sheet the roll concerns where the surface has its name. A source (a trap,
// the fall, the GM) is nobody a roll's words name as rolling. What the words
// are told, so they do not name that creature a second time.
export function rollFront(roll: Pick<Worded, "attacker" | "characterId">, sheetName: string | undefined): RollFront | null {
  const by = roll.attacker;
  if (by) {
    return by.kind === "hazard" ? null : { kind: by.kind, id: by.id };
  }
  return sheetName && roll.characterId ? { kind: "sheet", id: roll.characterId } : null;
}

// A roll kind as the table reads it, on every card and in cinematic mode.
export const ROLL_KIND_KEYS: Record<string, string> = {
  skill_check: "Skill check",
  saving_throw: "Saving throw",
  ability_check: "Ability check",
  attack: "Attack roll",
  damage: "Damage",
  initiative: "Initiative",
  custom: "Roll",
};

export function rollKindLabel(t: T, kind: string): string {
  return t(ROLL_KIND_KEYS[kind] ?? "Roll", { context: "roll.kind" });
}

export function rollOutcomeLabel(t: T, roll: Pick<StoredRoll, "kind" | "success">): string {
  if (roll.success === null) return rollKindLabel(t, roll.kind);
  if (roll.kind === "attack") return roll.success ? t("Hit", { context: "cine.verdict.hit" }) : t("Miss");
  return roll.success ? t("Success") : t("Failed", { context: "cine.verdict.failed" });
}


// The chronicle card's line: "Goblin · Attack roll (Club vs Aria)".
export function rollCardLabel(t: T, roll: Worded, sheetName: string | undefined): string {
  const who = shownRoller(t, roll, sheetName);
  const detail = rollDetailWords(t, roll, who ? rollFront(roll, sheetName) : null, spaced, sheetName);
  return `${who ? `${who} · ` : ""}${rollKindLabel(t, roll.kind)}${detail ? ` (${detail})` : ""}`;
}

// Cinematic mode's roll pill, up to the dice: "Goblin · Club vs Aria".
export function rollToastLead(t: T, roll: Worded & Pick<StoredRoll, "requestedBy">, sheetName: string | undefined): string {
  const who = shownRoller(t, roll, sheetName);
  const what = rollDetailWords(t, roll, who ? rollFront(roll, sheetName) : null, undefined, sheetName) || rollKindLabel(t, roll.kind);
  return `${who ? `${who} · ` : roll.requestedBy === "dm" ? t("The GM · ") : ""}${what}`;
}

// Cinematic mode's chronicle line, up to the dice. A roll without an
// attacker keeps the reading it always had: its detail alone, which for a
// roll stored before the attacker was recorded still opens with the roller's
// name. So only an attacker counts as in front here: the words of a roll
// without one stand alone, and keep who rolls.
export function rollChronicleLead(t: T, roll: Worded, sheetName: string | undefined): string {
  const label = rollKindLabel(t, roll.kind);
  const detail = rollDetailWords(t, roll, roll.attacker ? rollFront(roll, sheetName) : null, undefined, sheetName);
  if (roll.attacker) {
    return `${shownRoller(t, roll, sheetName)} · ${detail || label}`;
  }
  return detail || (sheetName ? `${sheetName} · ${label}` : label);
}
