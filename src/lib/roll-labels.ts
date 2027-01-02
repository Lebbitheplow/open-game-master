import { hasMessage, type Locale } from "./i18n/translate.ts";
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
import { textKey } from "@/lib/language/text-logic";
import type { RollParts } from "@/lib/roll-parts";
import { rollNameWords } from "@/lib/i18n/line-readers";
import { storedSkillLabel, SRD_SKILLS, skillLabel } from "@/lib/srd/skill-labels";
import { cardLine, makesWords, rollWords, type CardLine, type RollFront, type RollTranslator as T } from "@/lib/roll-words";
import { rollsSentence } from "@/lib/dm/persons-record-logic";

type Worded = Pick<StoredRoll, "kind" | "detail" | "attacker" | "parts"> & { characterId?: string | null };

// Only the existing system-note reader with a complete rollIds set calls
// this. Reproduce the canonical prefix from those ids before reading it;
// a missing/changed source, free narrative or an old unknown note stays literal.
export function personsNoteWords(t: T, raw: string, rolls: readonly (Worded & Pick<StoredRoll, "id" | "requestedBy">)[], sheetName: (id: string | null | undefined) => string | undefined): string {
  if (!hasMessage(t.locale, "{who} rolls {kinds}{detail}.")) return raw;
  const source = rolls.map(roll => ({ id: roll.id, kind: roll.kind, detail: roll.detail, who: rollerName(roll, sheetName(roll.characterId)) ?? (roll.requestedBy === "dm" ? "The GM" : "A player") }));
  const prefix = rollsSentence(source);
  if (!prefix || !raw.startsWith(prefix) || (raw.length > prefix.length && raw[prefix.length] !== " ")) return raw;
  const byId = new Map(rolls.map(roll => [roll.id, roll]));
  const reading = rollsSentence(source, run => {
    const roll = byId.get(run.firstId)!;
    const named = rollerName(roll, sheetName(roll.characterId));
    const who = named ?? t(roll.requestedBy === "dm" ? "The GM" : "A player");
    const detail = run.detail ? rollDetailWords(t, roll, rollFront(roll, sheetName(roll.characterId))) : "";
    const kinds = rollKindsWords(t, run.kinds);
    return t("{who} rolls {kinds}{detail}.", { who, kinds, detail: detail ? ` (${detail})` : "" });
  });
  return reading + personsChangeWords(t, raw.slice(prefix.length));
}

// The kinds of dice a record's sentence names ("to hit and damage").
export function rollKindsWords(t: T, kinds: readonly string[]): string {
  return kinds.map(kind => t(kind, { context: "roll.record.kind" })).join(t(" and "));
}

// Only the suffix of a source-verified human-GM record reaches this reader,
// or what follows the rolls of a note read from its own words
// (src/lib/i18n/roll-note-lines.ts).
// Accept the complete closed changesLine grammar; any unknown clause leaves
// the whole suffix literal. Names are copied, never declined or translated.
export function personsChangeWords(t: T, raw: string): string {
  const patterns: Array<[RegExp, string, string[]]> = [
    [/^ ([^.!?\n]+?) takes (\d+) damage and regains (\d+) hit points \((\d+) HP\)\./, "{name} takes {damage} damage and regains {healed} hit points ({hp} HP).", ["name", "damage", "healed", "hp"]],
    [/^ ([^.!?\n]+?) regains (\d+) hit points \((\d+) HP\)\./, "{name} regains {healed} hit points ({hp} HP).", ["name", "healed", "hp"]],
    [/^ ([^.!?\n]+?) takes (\d+) damage and drops to 0 hit points, dying\./, "{name} takes {damage} damage and drops to 0 hit points, dying.", ["name", "damage"]],
    [/^ ([^.!?\n]+?) takes (\d+) damage and is knocked out, stable at 0 hit points\./, "{name} takes {damage} damage and is knocked out, stable at 0 hit points.", ["name", "damage"]],
    [/^ ([^.!?\n]+?) takes (\d+) damage \((\d+) HP\)\./, "{name} takes {damage} damage ({hp} HP).", ["name", "damage", "hp"]],
    [/^ ([^.!?\n]+?) falls\./, "{names} falls.", ["names"]],
    [/^ ([^.!?\n]+?) fall\./, "{names} fall.", ["names"]],
    [/^ ([^.!?\n]+?) flees\./, "{names} flees.", ["names"]],
    [/^ ([^.!?\n]+?) flee\./, "{names} flee.", ["names"]],
  ];
  let rest = raw;
  const read: string[] = [];
  while (rest) {
    let consumed = false;
    for (const [pattern, key, fields] of patterns) {
      const match = pattern.exec(rest);
      if (!match) continue;
      // Several names are joined by the engine's own "and", the last one.
      const several = /(?:fall|flee)\.$/.test(match[0]);
      read.push(t(key, Object.fromEntries(fields.map((field, index) => [field, several ? match[index + 1].replace(/ and (?!.* and )/, () => t(" and ")) : match[index + 1]]))));
      rest = rest.slice(match[0].length);
      consumed = true;
      break;
    }
    if (!consumed) return raw;
  }
  return read.length ? " " + read.join(" ") : raw;
}

function localizeRollWhat(what: string, locale: Locale): string {
  if (locale !== "fr" || !what) return what;
  const key = textKey(what);
  const w = contentName("weapons", key, "fr");
  if (w !== key) return w;
  const s = contentName("spells", key, "fr");
  if (s !== key) return s;
  return what;
}

function localizeDetail(detail: string, locale: Locale): string {
  if (locale !== "fr" || !detail) return detail;
  const vsAt = detail.indexOf(" vs ");
  if (vsAt > 0) {
    return `${localizeRollWhat(detail.slice(0, vsAt), locale)} c/ ${detail.slice(vsAt + 4)}`;
  }
  const onAt = detail.indexOf(" on ");
  if (onAt > 0) {
    return `${localizeRollWhat(detail.slice(0, onAt), locale)} sur ${detail.slice(onAt + 4)}`;
  }
  return localizeRollWhat(detail, locale);
}

// Only sentences emitted by the older roll writers. Free custom rolls and
// unrelated prose never enter these recognizers; structured parts win first.
function legacyRollDetail(t: T, kind: string, detail: string): string {
  if (!t.locale || kind === "custom") return detail;
  if (kind === "skill_check") {
    const social = /^(?:(.*): )?([\w ]+) toward ([\s\S]+)$/.exec(detail);
    if (social) {
      const skill = SRD_SKILLS.find(row => row.id.replaceAll("_", " ") === social[2].replaceAll("_", " ").toLowerCase() || row.name.toLowerCase() === social[2].replaceAll("_", " ").toLowerCase());
      if (skill) return `${social[1] ? `${social[1]}: ` : ""}${t("{skill} toward {target}", { skill: skillLabel(skill.id, t.locale), target: social[3] })}`;
    }
  }
  if (["ability_check", "saving_throw"].includes(kind)) {
    const ability = /^(?:(.*): )?(STR|DEX|CON|INT|WIS|CHA) (check|save)$/.exec(detail);
    if (ability && ability[3] === (kind === "saving_throw" ? "save" : "check")) return `${ability[1] ? `${ability[1]}: ` : ""}${t(ability[3] === "save" ? "{ability} save" : "{ability} check", { ability: t(ability[2]) })}`;
    if (kind === "saving_throw" && detail === "death") return t("Death saving throw");
  }
  if (kind === "initiative" && detail === "initiative") return t("Initiative");
  if (["attack", "damage", "saving_throw"].includes(kind)) {
    const against = /^(.+?) (vs|on) ([\s\S]+)$/.exec(detail);
    const original = against?.[1] ?? detail;
    const weapon = contentName("weapons", original, t.locale);
    const named = weapon !== original ? weapon : contentName("spells", original, t.locale);
    if (named !== original || (against && kind !== "saving_throw")) {
      return against ? t(against[2] === "vs" ? "{what} vs {target}" : "{what} on {target}", { what: named, target: against[3] }) : named;
    }
  }
  return detail;
}

// A stored roll's words as a seat reads them (issue #1064). Parts that make
// the words are read alone, in the reader's language
// (src/lib/roll-words.ts): a site whose family has moved wrote no sentence.
// Any other roll, and one stored before its parts, is shown by the sentence
// its site wrote, except for a known, bare skill label or the existing
// French lookup for weapon and spell names.
// `front` is who the surface shows before the words: where the words name
// that same creature as who rolls, they leave the name out.
function rollDetailWords(t: T, said: Pick<StoredRoll, "detail" | "kind"> & { parts?: RollParts | null }, front: RollFront | null, tidy: (words: string) => string = (words) => words.trim()): string {
  if (makesWords(said.parts)) return tidy(rollWords(t, said.parts, front));
  const detail = tidy(said.detail ?? "");
  // An older check stored only its skill's English name ("Athletics"). Every
  // language that has skill names reads it by that name, as its sheet does:
  // a French row read "Athletics" while German read "Athletik". Anything
  // more than the bare name goes on to the reader above.
  const skill = said.kind === "skill_check" ? bareSkillWords(t, detail) : detail;
  return skill !== detail ? skill : hasMessage(t.locale, "{skill} toward {target}") ? legacyRollDetail(t, said.kind, detail) : localizeDetail(detail, t.locale ?? "en");
}

// A bare skill name in the reader's language, or the words unchanged. English
// keeps the card's own words as written.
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
  const detail = pending.kind === "skill_check" ? bareSkillWords(t, pending.detail) : pending.detail;
  // The same gate as the landed card's words (rollDetailWords): ungated, a
  // waiting card read "death" as "Death saving throw" in English and named
  // the weapon in French above a landed card that still said it in English.
  return hasMessage(t.locale, "{skill} toward {target}") ? legacyRollDetail(t, pending.kind, detail) : detail;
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

// The same, as a seat reads it: the server's two are the dictionaries'
// words, and a trap or an effect goes by the name its roll's words give it.
function shownRoller(t: T, roll: Pick<StoredRoll, "attacker">, sheetName: string | undefined): string | undefined {
  const by = roll.attacker;
  if (by?.kind === "hazard" && by.hazard === "fall") {
    return t("The fall");
  }
  if (by?.kind === "hazard" && by.hazard === "gm") {
    return t("The GM");
  }
  if (by?.kind === "hazard" && (by.hazard === "trap" || by.hazard === "effect")) {
    return rollNameWords(t, by.hazard, by.name);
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
  return t(ROLL_KIND_KEYS[kind] ?? "Roll");
}

// The chronicle card's line: "Goblin · Attack roll (Club vs Aria)".
export function rollCardLabel(t: T, roll: Worded, sheetName: string | undefined): string {
  const who = shownRoller(t, roll, sheetName);
  const detail = rollDetailWords(t, roll, who ? rollFront(roll, sheetName) : null, spaced);
  return `${who ? `${who} · ` : ""}${rollKindLabel(t, roll.kind)}${detail ? ` (${detail})` : ""}`;
}

// Cinematic mode's roll pill, up to the dice: "Goblin · Club vs Aria".
export function rollToastLead(t: T, roll: Worded & Pick<StoredRoll, "requestedBy">, sheetName: string | undefined): string {
  const who = shownRoller(t, roll, sheetName);
  const what = rollDetailWords(t, roll, who ? rollFront(roll, sheetName) : null) || rollKindLabel(t, roll.kind);
  return `${who ? `${who} · ` : roll.requestedBy === "dm" ? t("The GM · ") : ""}${what}`;
}

// Cinematic mode's chronicle line, up to the dice. A roll without an
// attacker keeps the reading it always had: its detail alone, which for a
// roll stored before the attacker was recorded still opens with the roller's
// name. So only an attacker counts as in front here: the words of a roll
// without one stand alone, and keep who rolls.
export function rollChronicleLead(t: T, roll: Worded, sheetName: string | undefined): string {
  const label = rollKindLabel(t, roll.kind);
  const detail = rollDetailWords(t, roll, roll.attacker ? rollFront(roll, sheetName) : null);
  if (roll.attacker) {
    return `${shownRoller(t, roll, sheetName)} · ${detail || label}`;
  }
  return detail || (sheetName ? `${sheetName} · ${label}` : label);
}
