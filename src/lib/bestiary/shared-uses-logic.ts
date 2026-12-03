import { abilityKey, limitKey, type MonsterAbility } from "@/lib/dm/monster-abilities";

// Which of a monster's abilities share one recharge or one day's uses (a
// dragon's two breaths), as the monster editor's "Shares its uses with"
// picks it (src/app/workshop/bestiary/AbilityMore.tsx). The engine keeps a
// shared limit under the group's label (monster-abilities.ts limitKey), so
// two abilities share only when they carry the same label, or one carries
// the other's name. The picker offered only the other abilities' names: a
// pack dragon's "Breath Weapons" was none of them, so it showed blank, and
// picking "Fire Breath" or "None" on Cold Breath split the two breaths
// without a word. Pure.

type Option = { value: string; label: string };

// The ability with its group set, or with none rather than an empty field.
function grouped(row: MonsterAbility, group: string | undefined): MonsterAbility {
  const next = { ...row, group };
  if (!group) {
    delete next.group;
  }
  return next;
}

// The labels this ability can share under: every group the block already
// uses, then each other ability that is in none, by name.
export function sharedUseOptions(specials: MonsterAbility[], index: number): Option[] {
  const groups = new Map<string, string>();
  for (const row of specials) {
    const label = row.group?.trim();
    if (label && !groups.has(abilityKey(label))) {
      groups.set(abilityKey(label), label);
    }
  }
  const loose = specials
    .filter((row, at) => at !== index && !row.group && row.name.trim() && !groups.has(abilityKey(row.name)))
    .map((row) => row.name.trim());
  return [...groups.values(), ...loose].map((label) => ({ value: label, label }));
}

// The label it shares under now: its own, or one another ability carries
// that is this one's name.
export function sharedUseValue(specials: MonsterAbility[], index: number): string {
  const own = specials[index];
  if (own?.group) {
    return own.group;
  }
  const key = own ? abilityKey(own.name) : "";
  return specials.find((row, at) => at !== index && row.group && abilityKey(row.group) === key)?.group ?? "";
}

// The block with this ability sharing under `choice` ("" for none). The
// label is written on every ability it links, so both carry it. Leaving a
// group labelled with this ability's own name relabels the ones left, or
// frees the one left, since that name alone would still tie them to it.
export function shareUses(specials: MonsterAbility[], index: number, choice: string): MonsterAbility[] {
  const own = specials[index];
  if (!own) {
    return specials;
  }
  const was = limitKey(own);
  const members = new Set(specials.flatMap((row, at) => (at !== index && limitKey(row) === was ? [at] : [])));
  const first = specials[Math.min(...members)];
  const named = abilityKey(own.name) === was && members.size > 0;
  const relabel = named ? (members.size === 1 ? undefined : first.name) : null;
  const key = choice ? abilityKey(choice) : "";
  return specials.map((row, at) => {
    if (at === index) {
      return grouped(row, choice || undefined);
    }
    const left = relabel !== null && members.has(at) ? grouped(row, relabel) : row;
    // The ability the label names, in no group of its own, carries it too.
    return key && !left.group && abilityKey(left.name) === key ? grouped(left, choice) : left;
  });
}
