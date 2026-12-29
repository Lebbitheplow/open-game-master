// What a sense for other-worldly beings tells its holder, in words. Pure;
// sense-beings.ts reads the board and the record.
//
// Divine Sense (SRD 5.1, paladin): "you know the location of any celestial,
// fiend, or undead within 60 feet of you that is not behind total cover. You
// know the type (celestial, fiend, or undead) of any being whose presence you
// sense, but not its identity". Detect Evil and Good asks the same within 30
// feet of six kinds, and only total cover of some depth stops it.
//
// The use was told and never spent, and the story answered "something is wrong
// here" (arc run 2026-12-28, #95): the server knows what every creature of the
// record is, so it says so.
import type { CreatureType } from "@/lib/bestiary/creature-type";

export type SensedBeing = {
  type: CreatureType;
  // Told to the narrator so the scene can point the right way; never to the
  // player.
  name: string;
  // On a board, the square and how far; off one, only that they are here.
  at: { x: number; y: number; feet: number } | null;
  // On record in the same place, which may be a whole town: how near is the
  // story's to say.
  somewhere?: true;
};

export const DIVINE_SENSE = { feet: 60, types: ["celestial", "fiend", "undead"] as const satisfies readonly CreatureType[] };
export const DETECT_EVIL_AND_GOOD = { feet: 30, types: ["aberration", "celestial", "elemental", "fey", "fiend", "undead"] as const satisfies readonly CreatureType[] };
// SRD 5.1, ranger: "within 1 mile of you ... This feature doesn't reveal the
// creatures' location or number."
export const PRIMEVAL_AWARENESS = { feet: 5280, types: ["aberration", "celestial", "dragon", "elemental", "fey", "fiend", "undead"] as const satisfies readonly CreatureType[] };

const listed = (types: readonly string[]) => `${types.slice(0, -1).join(", ")} or ${types.at(-1)}`;

export function beingsLine(who: string, sense: { feet: number; types: readonly CreatureType[] }, found: readonly SensedBeing[], onBoard: boolean): string {
  const near = found.filter((being) => !being.somewhere);
  const about = found.filter((being) => being.somewhere);
  const each = near.map((being) => `a ${being.type}${being.at ? ` at (${being.at.x},${being.at.y}), ${being.at.feet} feet away` : ""} [${being.name}]`);
  const rest = about.length ? ` Also on record in this place: ${about.map((being) => `a ${being.type} [${being.name}]`).join("; ")}; sensed only if within ${sense.feet} feet and not behind total cover.` : "";
  if (each.length) {
    return `${who} senses ${each.join("; ")}.${rest} Tell the kind and the place of each, plainly. The name in brackets is yours alone: the sense does not say who it is.`;
  }
  if (rest) {
    return `${rest.trim()} Tell the kind and the place if it is, or say plainly that there is none. The name in brackets is yours alone.`;
  }
  return onBoard
    ? `${who} senses no ${listed(sense.types)} within ${sense.feet} feet: say plainly that there is none.`
    : `Nobody on record here is a ${listed(sense.types)}. Unless the story has put one within ${sense.feet} feet, say plainly that there is none.`;
}

export function kindsLine(who: string, found: readonly SensedBeing[]): string {
  const kinds = [...new Set(found.map((being) => being.type))].sort();
  return kinds.length
    ? `On record near ${who}: ${kinds.join(", ")}. Tell each kind plainly, and nothing of where or how many; add a kind the story has put within the distance.`
    : `Nobody on record near ${who} is of those kinds. Unless the story has put one within the distance, say plainly that there is none.`;
}
