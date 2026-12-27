// How bad a blow on a hero was, in words, for the answer of the call that
// landed it.
//
// The answer gave hit points as figures, which the narrator is told never to
// restate, and no word for what they mean. Seventeen of a barbarian's twenty
// hit points went in one enemy turn and the table read "the first swing
// lands, driving her back"; a hit for two was never told at all (full arc run
// 2026-12-26). The narrator tells what it is given words for, so the answer
// says it: how much of what the hero had left is gone, where that leaves
// them, and that the hit is to be told.
//
// Pure, so scripts/test-blow-weight.mjs loads it directly.

// `taken`: what the hero lost to this call's blows. `hp` and `maxHp`: where
// that leaves them. Null for a blow that took nothing, and for one that
// dropped the hero, which has a note of its own.
export function blowWeight(name: string, taken: number, hp: number, maxHp: number): string | null {
  if (taken <= 0 || hp <= 0 || maxHp <= 0) {
    return null;
  }
  const lost = taken / (hp + taken);
  const size = lost >= 0.6 ? `a grave wound: most of what ${name} had left is gone` : lost >= 0.3 ? `a hard blow: a good part of what ${name} had left` : "a light wound";
  const state = hp * 4 <= maxHp ? `; ${name} is nearly down` : hp * 2 <= maxHp ? `; ${name} is bloodied` : "";
  return `${size}${state}. Tell this hit, as bad as that.`;
}

// The same from the "hp/max" pair a result carries.
export function blowWeightOf(name: string, taken: number, pair: string | undefined): string | null {
  const read = /^(\d{1,4})\s*\/\s*(\d{1,4})$/.exec(pair?.trim() ?? "");
  return read ? blowWeight(name, taken, Number(read[1]), Number(read[2])) : null;
}

// The same for a blow of which only the damage's own answer is left to read
// (a fall, a hazard's save, an enemy's spell): the hit points the hero stood
// at before it, and the answer, which says where they stand now. One that
// floored them has a note of its own, as above.
export function blowWeightAfter(name: string, hpBefore: number, applied: Readonly<Record<string, unknown>>): string | null {
  if (applied.dropped === true || typeof applied.hp !== "string") {
    return null;
  }
  const now = /^(\d{1,4})\s*\//.exec(applied.hp.trim());
  return now ? blowWeightOf(name, hpBefore - Number(now[1]), applied.hp) : null;
}
