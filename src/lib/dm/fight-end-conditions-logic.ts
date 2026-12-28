// What still holds a hero when the fight ends, said in the answer of the
// call that ended it.
//
// A shadow drained a barbarian's Strength until a rest; when the shadow came
// apart, the narration had "the cold pressure on Grusha's arm lifts with it",
// and the sheet kept the drain (full arc run 2026-12-26). The foe's end reads
// as the end of what it did, and nothing in the fight's last answer said
// otherwise. So it lists what is still on each hero of the party, as the
// sheet has it, with the one thing the narrator needs: none of it ended
// because the fight did.
//
// Pure, so scripts/test-fight-end-conditions.mjs loads it directly.

// A fallen hero's state has lines of its own in the same answer.
const SAID_ELSEWHERE = /^(?:unconscious|dying|stable|dead|prone)\b/i;
const HEROES_MAX = 6;

export function stillOnLine(party: ReadonlyArray<{ name: string; conditions: readonly string[] }>): string | null {
  const held = party
    .map((hero) => ({ name: hero.name, conditions: hero.conditions.map((entry) => entry.trim()).filter((entry) => entry && !SAID_ELSEWHERE.test(entry)) }))
    .filter((hero) => hero.conditions.length)
    .slice(0, HEROES_MAX);
  if (!held.length) {
    return null;
  }
  return `Still in effect as the fight ends: ${held.map((hero) => `${hero.name}: ${hero.conditions.join(", ")}`).join("; ")}. None of it ended because the fight did: tell nothing here as lifted, healed or worn off.`;
}
