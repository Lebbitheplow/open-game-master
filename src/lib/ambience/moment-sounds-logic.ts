// What a thing that just happened sounds like, for the moments the app knows
// without being told: a spell cast, an object broken, a part of the map that
// moves. All are cue ids from catalog.ts; null is silence.
import { spellSting } from "@/lib/battlemap/fx-plan";
import type { PartEffect, PartStyle } from "@/lib/battlemap/moving-parts";
import { textKey } from "@/lib/language/text-logic";
import { itemTags, type TaggedItem } from "@/lib/srd/item-tags";
import type { ObjectMaterial } from "@/lib/srd/objects";
import { scrollSpell } from "@/lib/srd/scrolls";
import type { SpellMech } from "@/lib/srd/spell-mech-types";

// SRD spells with a sound of their own. Every other spell that strikes and
// heals nobody is a spell cast.
const SPELL_SOUNDS: ReadonlyArray<readonly [string | null, readonly string[]]> = [
  // A spell that makes quiet is not announced by a noise.
  [null, ["silence", "pass without trace"]],
  ["teleport", ["misty step", "dimension door", "teleport", "word of recall", "tree stride", "transport via plants", "plane shift", "etherealness"]],
  ["portal_open", ["teleportation circle", "gate"]],
  ["spell_dispel", ["dispel magic", "counterspell", "antimagic field", "remove curse", "dispel evil and good"]],
  ["spell_shield", ["shield", "mage armor", "shield of faith", "sanctuary", "globe of invulnerability", "protection from evil and good", "protection from energy", "protection from poison", "stoneskin", "barkskin", "warding bond", "wall of force", "tiny hut", "resilient sphere", "magic circle", "holy aura", "mind blank", "death ward", "nondetection"]],
  ["spell_transform", ["polymorph", "true polymorph", "alter self", "disguise self", "enlarge/reduce", "shapechange", "animal shapes", "gaseous form", "seeming"]],
  ["curse", ["bane", "bestow curse", "hunter's mark", "geas", "contagion"]],
  ["divine_presence", ["bless", "aid", "divine favor", "hallow", "commune", "augury", "divination", "beacon of hope"]],
  // "A loud knock, audible from as far away as 300 feet" (SRD 5.1, Knock).
  ["door_knock", ["knock"]],
  ["spell_summon", ["find familiar", "find steed", "animate dead", "create undead", "animate objects", "unseen servant", "phantom steed", "faithful hound"]],
  ["whisper_distant", ["message", "speak with dead", "sending"]],
  ["thunder", ["control weather"]],
  ["earth_rumble", ["move earth"]],
];
const spellSounds = new Map(SPELL_SOUNDS.flatMap(([cue, names]) => names.map((name) => [textKey(name), cue] as const)));

// The sound of a spell as it is cast. One that deals damage or heals sounds
// where it lands, so in a fight it is silent here; with no fight on there may
// be no creature for it to land on (a fire bolt at a cobweb), and the cast is
// all there is to hear. `name` is the published spell it runs as.
export function castSound(name: string, mech: Pick<SpellMech, "resolution" | "damageType" | "noDamage"> | null, fighting: boolean): string | null {
  const own = spellSounds.get(textKey(name));
  if (own !== undefined) {
    return own;
  }
  switch (mech?.resolution) {
    case "heal":
      return null;
    case "summon":
      return "spell_summon";
    case "attack":
    case "save":
    case "auto":
      return fighting ? null : spellSting(mech.noDamage ? undefined : mech.damageType);
    default:
      return "magic_cast";
  }
}

// An item used up, by its tags: a draught is drunk, a scroll unrolled. Its own
// tags are read too, which itemTags keeps back while nobody knows what the
// draught does: it is drunk all the same.
export function usedSound(item: TaggedItem | null | undefined): string | null {
  const tags = item ? [...itemTags(item), ...(item.tags ?? [])] : [];
  if (tags.includes("potion") || tags.includes("healing_potion")) {
    return "drink";
  }
  return tags.includes("scroll") || (item && scrollSpell(item)) ? "parchment_unroll" : null;
}

// An object that gives way, by what it is made of.
export function breakSound(material: ObjectMaterial): string | null {
  switch (material) {
    case "glass":
    case "crystal":
    case "ice":
      return "glass_break";
    case "wood":
      return "wood_break";
    case "bone":
      return "bones_rattle";
    case "stone":
      return "stone_collapse";
    case "cloth":
    case "paper":
    case "rope":
      return null;
    default:
      return "armor_clatter";
  }
}

// A part of the map that moves (moving-parts.ts): how it goes says what is
// heard. An illusion fades without a sound, and a creature that wakes is
// heard in its fight.
export function partSound(does: PartEffect, style: PartStyle): string | null {
  if (does.kind === "trap") {
    return "trap_trigger";
  }
  if (does.kind === "creature" || does.kind === "map" || does.kind === "prop" || style === "fade") {
    return null;
  }
  if (style === "flood" || ("to" in does && does.to === "water")) {
    return "water_surge";
  }
  if (style === "crumble") {
    return "stone_collapse";
  }
  return style === "flip" ? "trap_trigger" : "door_secret";
}
