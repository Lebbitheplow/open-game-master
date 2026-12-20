// The keepsakes a background hands a new character: the Entertainer's favor
// of an admirer, the Soldier's insignia of rank, the Urchin's pet mouse.
// No equipment table lists them, so the background's line stays as written
// on the sheet (adventuring-gear.ts resolveGearLine), and nothing said what
// they were: the ⓘ card read "No details available", use_item spent one as
// if it were a potion, and the storyteller met a bare "Favor of an admirer"
// in the inventory (issue 1480).
//
// A keepsake is kept, never used up (use_item refuses it and the
// storyteller narrates it instead: src/lib/dm/item-logic.ts
// itemUseProblem); it has no rules of its own, and the line here says what
// it is, in ODM's words, for the ⓘ card (kit-gear-card.ts) and the
// storyteller's inventory line (src/lib/dm/equipment-line.ts). It is not an
// item row: a lucky charm bought at a market is goods no list has, and the
// purchase still asks what it is. Keyed by the name the sheet carries,
// which is the background's line, tidied (src/lib/srd/backgrounds.json).
//
// Pure and small.
import { textKey } from "@/lib/language/text-logic";

const KEEPSAKES: Record<string, string> = {
  "Favor of an admirer": "A love letter, a lock of hair or a small trinket from someone who admires you.",
  "Con tools": "The props of a favorite con: weighted dice, marked cards, stoppered bottles of colored water, or a signet ring of a noble who never was.",
  "Letter of introduction from your guild": "A letter from your guild that vouches for you as a member in good standing.",
  "Scroll of pedigree": "A scroll that traces your family's line and the rank it claims.",
  "Trophy from an animal you killed": "A tooth, claw, horn or strip of hide from a beast you hunted.",
  "Letter from a dead colleague": "A letter from a colleague who has since died, asking a question you have not yet answered.",
  "Lucky charm": "A small charm you keep for luck, such as a rabbit's foot or a stone with a hole through it.",
  "Insignia of rank": "The badge of the rank you held as a soldier.",
  "Trophy from a fallen enemy": "Something taken from an enemy who fell in battle: a dagger, a broken blade or a scrap of a banner.",
  "Map of your home city": "A map of the city you grew up in, marked with the ways you know through it.",
  "Pet mouse": "A pet mouse that rides in your pocket.",
  "Token of your parents": "A small token to remember your parents by.",
};

const BY_KEY = new Map(Object.entries(KEEPSAKES).map(([name, note]) => [textKey(name), { name, note }]));

// Every keepsake, by the name the sheet carries.
export const KEEPSAKE_NAMES: readonly string[] = Object.keys(KEEPSAKES);

// What a keepsake is, or null for anything else.
export function keepsakeNote(name: string): string | null {
  return BY_KEY.get(textKey(name))?.note ?? null;
}

export function isKeepsake(name: string): boolean {
  return BY_KEY.has(textKey(name));
}
