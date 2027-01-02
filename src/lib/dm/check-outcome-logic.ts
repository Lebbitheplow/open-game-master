// What a check's result means, said with the result. Pure.
//
// A check answered "success: false" and one fixed sentence. What a failure
// means was left to the narrator, and a full campaign's narrator told failed
// checks as successes (an Insight of 6 against 15 "tells her exactly what is
// hidden"), as certainty ("no trigger, no wire, no pressure plate" after a
// failed search for traps), as a hint ("his instincts itch: something about
// the door is wrong"), and at no price at all (a group that failed its swim
// "coughs once"); the same lore question was asked four times, each miss
// ending in "the gap stays a gap" (arc run 2026-12-26, F26, F57, F60, F69,
// F72, F124, F127). So the answer now says, by the kind of check:
//   - what a miss gives (nothing of what a success would have told) and
//     what it must not be told as;
//   - that a deed's miss costs something, and the tools that apply a price;
//   - when the same question has been missed before, or the check guards the
//     story's beat, only that the story goes on at a price or by another door;
//   - what a success gives: a fact, stated;
//   - and for a check sent with no difficulty, where the total falls.

import { DIFFICULTY_TIERS, dcForDifficulty } from "@/lib/srd/dc";

export type CheckFamily = "lore" | "search" | "read" | "sway" | "deed";

// Each skill's family. A check with a tool, or a bare Strength, Dexterity or
// Constitution check, is a deed; a bare Intelligence check is lore, a bare
// Wisdom check a search, a bare Charisma check a sway.
const SKILL_FAMILY: Record<string, CheckFamily> = {
  arcana: "lore",
  history: "lore",
  nature: "lore",
  religion: "lore",
  medicine: "lore",
  investigation: "search",
  perception: "search",
  survival: "search",
  insight: "read",
  persuasion: "sway",
  deception: "sway",
  intimidation: "sway",
  performance: "sway",
  athletics: "deed",
  acrobatics: "deed",
  stealth: "deed",
  sleight_of_hand: "deed",
  animal_handling: "deed",
};
const ABILITY_FAMILY: Record<string, CheckFamily> = { str: "deed", dex: "deed", con: "deed", int: "lore", wis: "search", cha: "sway" };

export function checkFamily(check: { skill?: string | null; ability?: string | null; tool?: string | null }): CheckFamily {
  if (check.tool) {
    return "deed";
  }
  return (check.skill ? SKILL_FAMILY[check.skill] : undefined) ?? ABILITY_FAMILY[check.ability ?? ""] ?? "deed";
}

const PRICE = "apply it with its tool (apply_hazard or apply_damage for harm, pass_time for time lost, remove_item for a thing lost, set_condition for a state)";

// One instruction each. A failed search was told "they find nothing" beside
// "that is not nothing being there", and the table read the first half: "one
// unbroken face of rock, no worked edge, no door, no hollow" where there was a
// door, "the columns add up" over a cooked book; and once the find itself, on
// a 2 against 15 (epic run 2027-01-01, #5). So a miss says what was gone
// through and that they cannot tell, which neither clears the place nor gives
// the find.
const MISS: Record<CheckFamily, string> = {
  lore: "A miss: they do not know. Say what they tried to recall or work out, and that it does not come. Never the answer or a hunch of it, and never that there is nothing to know; say where it might be had.",
  search: "A miss: they cannot tell. Say what they went through, and that they cannot say whether there is anything there. Never that the place is clear, safe, honest or empty (\"no trap\", \"nobody near\", \"the columns add up\"), and never the find or a hint of it.",
  read: "A miss: they cannot tell what this person is about. Never what is hidden, never that the person is honest or hides nothing, and the person does not give it away in the same breath.",
  sway: "A miss: the person is not moved. Show their answer, in words or in what they do.",
  deed: `A miss costs something now: seen or heard, time or footing lost, hurt, a thing broken or dropped. Name that price once and ${PRICE}, and tell it; never narrate the attempt as having worked, nor as done and then undone. Whoever is alerted acts on it in this same telling.`,
};

// What a success gives. It was told as a mood: a Perception of 26, a Nature
// of 24 and an Investigation of 13 on one turn found "something the party will
// have to walk closer to hear" (arc run 2026-12-28, #57). A deed or a word
// that works shows itself in what happens next.
const HIT: Partial<Record<CheckFamily, string>> = {
  lore: "A success. If they were working something, it works. If they were asking, answer: state outright one new fact they can act on, the name, cause, weakness, place or number itself. Not that it feels old, wrong or meaningful, and not that they would have to look closer.",
  search: "A success: they find something. State outright what it is and where, the count or the way itself (\"four men and a boat\", never \"a number they can use\"), and what it opens to them. If nothing is hidden here, say they are sure of that, and give the one useful thing the place does show. Not a feeling, and not that they would have to look closer.",
  read: "A success: they read this person. State outright what the person wants, fears or keeps back, not that something is off.",
};

// A miss is the miss of one deed. Vesper cast Message to the roof and crept up
// to the door, and the Stealth that failed took the whisper with it: "it never
// leaves her lips" (full epic run 2027-01-01, B21).
const ONLY_THIS = "Only what was rolled for failed: a spell cast, a word spoken and anything else their post did still happens.";

// A group that failed its swim "coughed once" and went on unharmed (F57).
const GROUP_MISS = `A failed group check costs the group something now: harm, exhaustion, time or gear lost, or a worse place to stand on the far side. Name that price once and ${PRICE}. They may still get where they were going, not unscathed.`;

// The story does not stop on a check. This is said in place of what a miss
// means, never beside it: a check that guarded the story was answered with
// "tell nothing they would have learned" and "they get through at a price" in
// one note, and each narrator kept the half it liked (epic run 2027-01-01,
// #5).
const THROUGH: Record<CheckFamily, string> = {
  lore: "they get the answer they were after, at a price",
  search: "they find what they were after, at a price",
  read: "they read this person, at a price",
  sway: "the person gives way, at a price",
  deed: "they get through, at a price",
};
const through = (family: CheckFamily) => `A miss that does not stop the story: ${THROUGH[family]} (time, a resource, harm, a complication, an enemy forewarned), or another way opens now. Say which, name the price once and ${PRICE}.`;

// Whether a miss lets them through at a price instead of closing the door: the
// check guards the story's current beat, or this is the third miss at the
// same question. What the claims reader must not take for a miss told as a
// success (src/lib/dm/story-faith-logic.ts).
export function missGetsThrough(missesBefore: number, guardsBeat: boolean): boolean {
  return guardsBeat || missesBefore >= 2;
}

// What the result means, for the note the GM narrates from. `missesBefore`:
// how many times running this question was missed before this roll.
// `guardsBeat`: the check stands in the way of the story's current beat.
export function outcomeMeans(input: {
  check: { skill?: string | null; ability?: string | null; tool?: string | null };
  success: boolean;
  missesBefore: number;
  guardsBeat: boolean;
  // A group's check: what a deed's miss costs falls on the group.
  group?: boolean;
  // A success: something the plan still has to tell, that the find may be.
  untold?: string | null;
}): string | null {
  const family = checkFamily(input.check);
  if (input.success) {
    const hit = HIT[family];
    return hit ? `${hit}${input.untold ? ` ${input.untold}` : ""}` : null;
  }
  if (missGetsThrough(input.missesBefore, input.guardsBeat)) {
    return `${through(family)}${input.missesBefore >= 2 ? ` This is miss ${input.missesBefore + 1} at the same question: it is not rolled again.` : ""}`;
  }
  const miss = family === "deed" ? `${input.group ? GROUP_MISS : MISS.deed} ${ONLY_THIS}` : MISS[family];
  if (input.missesBefore === 1) {
    return `${miss} This is the second miss at the same question: do not ask for the same check again unless something has changed. Offer another way.`;
  }
  return miss;
}


// What nobody noticed (check_notice). "Keep it hidden; do not describe it" was
// answered with a paragraph on the hidden one's bronze armor and the light
// under her skin, told as "a figure" (arc run 2026-12-28, #56). So the answer
// names what stays out of the telling and for whom, what is told in its place,
// and how it may still come out. `hidden`: the creature it was rolled against.
export function unnoticedNote(input: { sense: string; dc: number; why: string; missedBy: readonly string[]; hidden: string | null }): string {
  const { sense, hidden, dc } = input;
  const who = input.missedBy.join(", ");
  if (sense === "insight") {
    return `No one sees through ${hidden ?? "it"}: ${input.why}. ${who} take${input.missedBy.length === 1 ? "s" : ""} it as it was said or shown: tell it so, with nothing that hints at more. A hero who presses the point rolls for it (request_roll insight, DC ${dc}).`;
  }
  const kept = hidden
    ? `${hidden} is hidden from ${who}: leave them out of the narration altogether. No figure, no shape, no voice, no spot where somebody stands, and not under another word for them.`
    : `It is hidden from ${who}: leave it out of the narration altogether, unnamed and undescribed, with no hint that something was overlooked.`;
  return `No one notices ${hidden ?? "it"}: ${input.why}. ${kept} Tell the scene as it looks without ${hidden ? "them" : "it"}. A hero who then searches rolls for it (request_roll ${sense}, DC ${dc})${hidden ? `, and ${hidden} is seen once they act in the open` : ""}.`;
}

// A card with no DC cannot fail. Every check has one before its dice now
// (check-memory.ts assumedDc), and only a card dealt before that is read
// against the ladder, so the telling is held to what it beats.
export function ladderReading(total: number, shift = 0): string {
  const rungs = DIFFICULTY_TIERS.map((tier) => ({ tier, dc: dcForDifficulty(tier, shift) }));
  const met = rungs.filter((rung) => total >= rung.dc).at(-1);
  const next = rungs.find((rung) => total < rung.dc);
  const label = (rung: { tier: string; dc: number }) => `${rung.tier.replaceAll("_", " ")} (DC ${rung.dc})`;
  return `No difficulty was set, so judge the total against the ladder: ${total} ${met ? `meets ${label(met)}` : "meets nothing on it"}${next ? ` and falls short of ${label(next)}` : ""}. Decide how hard the task is and narrate what that gives; next time send difficulty with the roll.`;
}
