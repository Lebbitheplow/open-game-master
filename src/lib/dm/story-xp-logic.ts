// How much experience the story pays, as rules the server keeps (arc run,
// F50, F51, F177, F179). Pure: the numbers and the reading of a reason; the
// database side is src/lib/dm/story-xp.ts.
//
// The run: a short story (three acts, eleven chapters) from level 1. The
// server paid 30 a chapter and 37 for the first fight, 127 by the end of act
// 1 where level 2 needs 300. What levelled the party was the model: 200 each
// for a fight the server had paid two minutes before, and 700 each at level 3
// one scene after another paid fight. Three rules replace that luck:
//
//   - A deed is sized by the hero's level. One award pays at most what a hard
//     fight is worth to a hero of that level, and the story awards of one
//     chapter at most what a deadly one is (the per-character table the
//     encounter builder uses, src/lib/srd/encounter-math.ts). SRD 5.1 prices
//     monsters, not deeds; this is the ordinary table's yardstick for one.
//   - A fight is paid once. An award whose reason names a foe of a fight the
//     server already paid is that fight's, however it is worded.
//   - An act's end is a milestone: it brings each hero to at least the level
//     the story's pace calls for, one level at a time.
import { unnumbered } from "@/lib/dm/encounter-logic";
import { textKey } from "@/lib/language/text-logic";
import { XP_BUDGETS } from "@/lib/srd/encounter-math";

const budget = (level: number) => XP_BUDGETS[Math.min(Math.max(Math.round(level), 1), 20) - 1];

// Who experience is for. A creature a spell or a feature made (a paladin's
// steed, conjured wolves, a steel defender) is its stat block: it has no class
// to level in, and its numbers follow its maker where its rules say so
// (standing-summons-level.ts). It takes no share of the party's either: a
// warhorse stood in a party of four, took a fifth of every fight and climbed
// to 3rd level with 33 hit points.
export function earnsExperience(sheet: { summon?: object | null }): boolean {
  return !sheet.summon;
}

// The most one story award pays a hero of this level.
export function deedCeiling(level: number): number {
  return budget(level).hard;
}

// The most the story awards of one chapter pay a hero of this level.
export function chapterAllowance(level: number): number {
  return budget(level).deadly;
}

// A hero an award names: their level, and the story experience this chapter
// has already paid them.
export type AwardHero = { name: string; level: number; paid: number };

export type SizedAward =
  | { xp: number; held: null }
  // `by`: which ceiling held it; `hero`: whose (the lowest room among those
  // named, since one call pays everyone the same); `most`: that hero's room.
  | { xp: number; held: { by: "deed" | "chapter"; hero: AwardHero; most: number } };

// What an award of `asked` each comes to. One call pays every hero the same,
// so the hero with the least room sets it.
export function sizeStoryAward(asked: number, heroes: readonly AwardHero[]): SizedAward {
  let tightest: { by: "deed" | "chapter"; hero: AwardHero; most: number } | null = null;
  for (const hero of heroes) {
    const deed = deedCeiling(hero.level);
    const left = Math.max(0, chapterAllowance(hero.level) - hero.paid);
    const most = Math.min(deed, left);
    if (!tightest || most < tightest.most) {
      tightest = { by: left < deed ? "chapter" : "deed", hero, most };
    }
  }
  if (!tightest || asked <= tightest.most) {
    return { xp: asked, held: null };
  }
  return { xp: tightest.most, held: tightest };
}

// What the tool's answer says about an award that was sized, so the GM tells
// the number that was paid and does not send the rest again.
export function sizedAwardNote(asked: number, sized: SizedAward): string {
  if (!sized.held) {
    return "";
  }
  const { by, hero, most } = sized.held;
  if (by === "deed") {
    return `Paid ${sized.xp} XP each, not ${asked}: one deed is worth at most what a hard fight is at the hero's level (${most} XP at level ${hero.level}). Tell it as ${sized.xp} XP; do not send the rest again.`;
  }
  const all = chapterAllowance(hero.level);
  return sized.xp > 0
    ? `Paid ${sized.xp} XP each, not ${asked}: that is the last of the story experience this chapter gives a level ${hero.level} hero (${all} XP in all). Fights, the chapter's end and the act's end pay more. Tell it as ${sized.xp} XP.`
    : `No experience was added: the heroes have had all the story experience this chapter gives at their level (${all} XP each at level ${hero.level}). Fights, the chapter's end and the act's end pay more. Narrate on without an award.`;
}

// The reasons the server writes for its own awards: a fight's share
// (enemy-damage.ts), a chapter's and an act's milestone (chapter-close.ts,
// story-xp.ts). Everything else on an AI table's record is a story award.
export const FIGHT_SHARE = /^encounter (?:victory$|ended: )/;
const SERVER_AWARD = /^(?:encounter (?:victory$|ended: )|(?:chapter|act) \d+ milestone$)/;

export function isStoryAward(reason: string): boolean {
  return !SERVER_AWARD.test(reason);
}

// A foe's name as a reason would carry it: its words without the number a
// group is told apart by ("Drowned Sailor 2") or the weapon a copy shows
// ("Ash Raider 3, spear"), the short ones aside ("The",
// "of", "in": any language's, by length, so no word list is kept).
function foeWords(name: string): string[] {
  const words = textKey(unnumbered(name).base).split(" ").filter((word) => word && !/^\d+$/.test(word));
  const long = words.filter((word) => word.length >= 4);
  return long.length ? long : words.filter((word) => word.length >= 3);
}

// Whether a reason's word is this word of the name, as written or with an
// ending ("sailors" for "sailor", "goblins" for "goblin"). A short word takes
// one letter more, so "bat" is not "battle".
function wordIn(reason: readonly string[], word: string): boolean {
  const slack = word.length >= 4 ? 2 : 1;
  return reason.some((entry) => entry === word || (entry.startsWith(word) && entry.length - word.length <= slack));
}

// The foe a reason names, or null: every telling word of one foe's name is in
// it. The run's two: "The three drowned sailors in the undercroft, and
// whatever was steering them" after a fight with Drowned Sailor 1 to 3, and
// "The thrall in Orsk's face is destroyed on the shingle and its anchor is
// broken" after the fight with "The thrall in Orsk's face". A reason that
// shares one word of a longer name ("the sailors' widows") names nobody.
export function foeNamedIn(reason: string, foes: readonly string[]): string | null {
  const words = textKey(reason).split(" ").filter(Boolean);
  if (!words.length) {
    return null;
  }
  for (const foe of foes) {
    const telling = foeWords(foe);
    if (telling.length && telling.every((word) => wordIn(words, word))) {
      return unnumbered(foe).base;
    }
  }
  return null;
}

// What an act's end pays a hero. The pace: after N acts a hero stands at
// least at the level the campaign began at plus N, so a short story (three
// acts) meets its finale two levels up and a long one keeps climbing. Never
// more than the hero's next level in one act's end, so a table that played
// many acts under the old pace is not thrown several levels at once; and
// only what is still missing, so chapters and fights count toward it and a
// party ahead of the pace gets nothing here.
type Pace = { startingLevel: number; actsEnded: number };
export function actMilestoneXp(
  hero: { level: number; xp: number },
  pace: Pace,
  thresholds: readonly number[],
  levelForXp: (xp: number) => number,
): number {
  const now = Math.max(hero.level, levelForXp(hero.xp));
  const goal = levelAfterAct(hero, pace, levelForXp);
  if (goal <= now) {
    return 0;
  }
  return Math.max(0, (thresholds[goal - 1] ?? 0) - hero.xp);
}

// The level a hero has once an act's end has been paid: what the acts to come
// are planned for, before anybody has levelled up on their sheet.
export function levelAfterAct(hero: { level: number; xp: number }, pace: Pace, levelForXp: (xp: number) => number): number {
  const now = Math.max(hero.level, levelForXp(hero.xp));
  return Math.max(now, Math.min(20, pace.startingLevel + pace.actsEnded, now + 1));
}

// The line the table reads when an act's end brought heroes a level. It names
// the level: the GM was asked about a line that did not, agreed with the
// number the player guessed, and told a 2nd level hero to take the 4th (full
// epic run, #37).
export function actMilestoneLine(heroes: readonly { name: string; level: number }[]): string {
  const byLevel = new Map<number, string[]>();
  for (const hero of heroes) {
    byLevel.set(hero.level, [...(byLevel.get(hero.level) ?? []), hero.name]);
  }
  return [...byLevel]
    .map(([level, names]) => {
      const listed = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
      return `The act's end brings ${listed} the experience for a new level: you can now take level ${level} from your sheet.`;
    })
    .join(" ");
}

// Each hero's level and the next one, for an answer outside the story: what a
// player asks about a level is answered from these and not from the number in
// the question.
export function levelFacts(
  heroes: readonly { name: string; level: number; xp: number }[],
  thresholds: readonly number[],
  levelForXp: (xp: number) => number,
): string {
  if (!heroes.length) {
    return "";
  }
  const said = heroes.map(({ name, level, xp }) => {
    const reached = levelForXp(xp);
    const next = thresholds[Math.max(level, reached)];
    const later = next === undefined ? "" : `; level ${Math.max(level, reached) + 1} needs ${next} XP and is not earned yet`;
    return reached > level
      ? `${name} is level ${level} with ${xp} XP and can take level ${reached} now, from the sheet${later}`
      : `${name} is level ${level} with ${xp} XP${later}`;
  });
  return `Each hero's level as their sheet has it: ${said.join(". ")}. If the question is about a level, answer with these numbers, also when the player names another one.`;
}
