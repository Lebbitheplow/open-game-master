// Whether an attack-roll spell uses a five-foot melee attack. This is
// reach and attack positioning, not whether the attack uses a weapon or
// a spellcasting ability.
//
// Its own pure module so the Hand (src/lib/battlemap/hand-spells.ts) reads
// the rule pc_attack reads, without pulling in the database-bound module the
// attack riders live in (src/lib/dm/spell-attack-riders.ts re-exports it).
//
// `attack` is a workshop spell's own stored block, whose editor offers
// "melee (touch)": set so with a touch, self or 5-foot range, it is a touch.
// Only enemies read the block before, so a player's melee spell rolled as a
// ranged one. A longer range is a reach, as Thorn Whip's 30 feet are: a copy
// of it keeps its reach and plays as the published spell does, so "melee"
// alone never shortens a spell to 5 feet. A published row's "melee" and one
// parsed from words or taken from the spell a copy runs as are not passed.
export function isMeleeSpellAttack(spell: string, rangeKind: string | undefined, attack?: "melee" | "ranged", rangeFeet?: number): boolean {
  // `rangeFeet` is given only for a range in feet; touch and self give none.
  const touchRange = rangeFeet === undefined || rangeFeet <= 5;
  // These two cantrips carry a melee weapon strike despite their spell
  // range being Self. The ranged default would give them disadvantage
  // at the only distance at which they can attack (issue #1224).
  const namedMelee = /^(?:vampiric touch|flame blade|booming blade|green-flame blade)$/i.test(spell.trim());
  return (attack === "melee" && touchRange) || rangeKind === "touch" || namedMelee;
}
