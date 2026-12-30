// Mixed and scavenged kit, and the prize (issue 1500, part 3, as ruled
// there): every copy of a creature used to carry the weapon its block
// prints, so six bandits were six scimitars. A group whose author says
// what it is armed with now fields copies with different weapons in hand,
// and at most one of them holds the best of the lot: the prize, which goes
// to the leader when the group has one.
//
// Where an author says it: in the creature's own How it fights
// (tactics-logic.ts), the one text of a block that is the author's own
// words. Each weapon of the SRD's table it names that the block does not
// already print as an attack is a weapon its copies may carry ("armed with
// whatever came to hand: clubs, spears, a few slings, and one longsword").
// No word of the text is read but those names (and, beside the few that are
// verbs too, whether they are used as one), as preferred-attack-logic.ts
// reads it for the attacks a creature reaches for, so a text in any
// language is read alike, and a block that names no such weapon fights as
// printed: a creature from the books costs nothing and changes nothing.
//
// What changes on a copy: the attack of its block that is a weapon of the
// same kind (in hand for a melee weapon, shot for a ranged one) is written
// again as an ordinary stat block line with the drawn weapon's die, damage
// type, reach and range, and the creature's own attack bonus and damage
// modifier. statblock.ts reads that line as it reads any pack row's, so
// nothing that reads attacks knows a kit was drawn. Natural attacks, and a
// weapon attack that does more than its die (poison riding it, a save, a
// grapple), are the creature's own and stay as printed.
//
// Pure: no database, no dice. src/lib/dm/kit.ts throws the lots, and
// scripts/test-kit-logic.mjs drives this directly.
import type { EnemyAttack, EnemyStats, RoutineStep } from "@/lib/bestiary/statblock";
import { parseAttack, type RawAttackRow } from "@/lib/bestiary/attack-parse";
import { unnumbered } from "@/lib/dm/encounter-logic";
import { attackNameBonus, onlyTwoHanded, plainAttackName } from "@/lib/bestiary/attack-text";
import { namesPattern, phraseOffsets, textKey } from "@/lib/language/text-logic";
import { pluralForms } from "@/lib/srd/name-forms";
import { SRD_WEAPONS, weaponNamed, type SrdWeapon } from "@/lib/srd/weapons";

// The die a weapon's row prints and its damage type ("1d8 slashing"), or
// null for a row that rolls none: a blowgun's 1 and a net's restraint are no
// die to put a modifier on, so neither is ever drawn.
export function weaponDie(weapon: Pick<SrdWeapon, "damage">): { dice: string; type: string } | null {
  const match = /^(\d{1,2}d\d{1,2})\s+([a-z]+)$/i.exec(weapon.damage.trim());
  return match ? { dice: match[1], type: match[2].toLowerCase() } : null;
}

// Every weapon of the table a copy can be handed.
export const KIT_WEAPONS: readonly SrdWeapon[] = SRD_WEAPONS.filter((weapon) => weaponDie(weapon) !== null);

const average = (dice: string) => {
  const [count, sides] = dice.toLowerCase().split("d").map(Number);
  return (count * (sides + 1)) / 2;
};

// An attack's name without the tag a block prints in brackets or a "+1".
export const bareName = (name: string) => plainAttackName(name.replace(/\([^)]*\)/g, " "));
// The magic bonus an attack's name says it has (a Vila's "+1 Shortsword").
export const nameBonus = (name: string) => attackNameBonus(name.replace(/\([^)]*\)/g, " "));

// The weapons whose names are also what a creature does ("they dart from
// cover to cover, and maul the weakest"): said so, the word arms nobody.
// English alone has the trouble, since the table's names are English.
const DOING = new Set(["club", "dart", "flail", "lance", "maul", "sling", "spear", "whip"]);
const DOER = /(?:^|\s)(?:they|it|he|she|who|will|would|can|could|may|might|must|never|always|often)\s+$/i;
const DONE_TO = /^\s+(?:the|a|an|its|their|his|her|them|him|it|any|anyone|anybody|everyone|whoever|wildly|blindly|madly)\b/i;
const CLAUSE_OPENS = /(?:^|[.;:!?]|\b(?:and|then))\s*$/i;
const MOVES_OFF = /^\s+(?:away|back|out|off|in|into|between|through|past|around|about|behind|forward|from cover to)\b/i;

// Where a text names the weapon as a thing, offsets into the text.
function weaponOffsets(text: string, weapon: Pick<SrdWeapon, "name">): number[] {
  const forms = pluralForms(weapon.name);
  const key = textKey(weapon.name);
  if (!DOING.has(key)) {
    return forms.flatMap((form) => phraseOffsets(text, form));
  }
  return [...text.matchAll(namesPattern(forms, "giu"))].flatMap((match) => {
    const before = text.slice(0, match.index);
    const after = text.slice(match.index + match[0].length);
    const infinitive = textKey(match[0]) === key && /\bto\s+$/i.test(before);
    const done = DOER.test(before) || infinitive || DONE_TO.test(after) || (CLAUSE_OPENS.test(before) && MOVES_OFF.test(after));
    return done ? [] : [match.index];
  });
}

// The weapons an author's text names, first named first, each once: whole,
// in the singular or the plural ("slings" is the Sling), never the weapon
// whose name only holds the word ("club" is no Greatclub). One the block
// already prints as an attack is left out: that is the weapon every copy
// has, and naming it is how an author says which attack a creature prefers.
export function kitNamed(text: string, attacks: ReadonlyArray<Pick<EnemyAttack, "name">>): SrdWeapon[] {
  if (!text.trim()) {
    return [];
  }
  const printed = new Set(attacks.map((attack) => textKey(bareName(attack.name))));
  return KIT_WEAPONS.map((weapon, index) => {
    const offsets = weaponOffsets(text, weapon);
    return { weapon, index, at: offsets.length ? Math.min(...offsets) : -1 };
  })
    .filter((entry) => entry.at >= 0 && !printed.has(textKey(entry.weapon.name)))
    .sort((a, b) => a.at - b.at || b.weapon.name.length - a.weapon.name.length || a.index - b.index)
    .map((entry) => entry.weapon);
}

// The attack of a block a drawn weapon takes the place of: the first that
// is itself a weapon of the table, of the same kind (a thrown weapon is in
// the hand), and does nothing but its die and modifier (the two-handed blow
// a versatile weapon prints beside it is the same weapon). Null when the block
// has none: a wolf is handed no spear.
export function attackReplaced<Attack extends EnemyAttack>(attacks: readonly Attack[], weapon: Pick<SrdWeapon, "kind">): Attack | null {
  return (
    attacks.find((attack) => {
      const own = weaponNamed(bareName(attack.name));
      const plain = !attack.riders?.length && (!attack.onHit || onlyTwoHanded(attack.onHit)) && !attack.alternatives?.length && !attack.magical && !attack.spellAttack && !attack.bonusAction;
      return own !== null && own.kind === weapon.kind && plain && flatModifier(attack.damage) !== null;
    }) ?? null
  );
}

// The modifier a plain attack adds to its die ("1d6+2" is 2, "1d8" is 0,
// "1d6-1" is -1); null for damage that is more than one run of dice and a
// number, which is no plain weapon blow.
export function flatModifier(damage: string): number | null {
  const match = /^\d{1,2}d\d{1,2}(?:([+-])(\d{1,2}))?$/i.exec(damage.replace(/\s+/g, ""));
  return match ? Number(match[2] ?? 0) * (match[1] === "-" ? -1 : 1) : null;
}

// The dice a weapon rolls in this creature's hand, by what the block prints
// for the one it had. A big creature's weapon rolls its dice over (SRD 5.1,
// Ogre: "Greatclub ... 13 (2d8 + 4)", Hill Giant: 3d8, of a 1d8 weapon), and
// Brute adds one die (Bugbear, Gladiator), so a giant handed an axe swings a
// giant's axe. A block whose dice are the table's, or are its author's own,
// rolls the table's.
function diceInHand(weapon: SrdWeapon, stats: Pick<EnemyStats, "traits">, replaced: EnemyAttack): string | null {
  const die = weaponDie(weapon)?.dice;
  const own = weaponNamed(bareName(replaced.name));
  const [count, sides] = (die ?? "").split("d").map(Number);
  const [ownCount, ownSides] = (own ? (weaponDie(own)?.dice ?? "") : "").split("d").map(Number);
  const [printed, printedSides] = (/^\d+d\d+/.exec(replaced.damage.replace(/\s+/g, ""))?.[0] ?? "").split("d").map(Number);
  if (!die || !(printed > ownCount) || printedSides !== ownSides) {
    return die ?? null;
  }
  const brute = stats.traits.some((trait) => /^brute\b/i.test(trait));
  const more = brute ? count + printed - ownCount : count * (printed / ownCount);
  return Number.isInteger(more) ? `${more}d${sides}` : die;
}

const signed = (value: number) => (value < 0 ? `-${Math.abs(value)}` : `+${value}`);

// The line a stat block would print for this weapon in this creature's
// hand (SRD 5.1, Monsters, Actions: "Melee Weapon Attack: +4 to hit, reach
// 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage."), as the row a pack
// gives for an action, so parseAttack reads it like any other. A reach
// weapon reaches 10 feet; a thrown one prints its range beside its reach; a
// weapon with no long range written reaches twice its normal one, as
// weapons.ts says of such a row.
// `dice` are the ones it rolls there (diceInHand), the table's unless told.
// `bonus` is a magic weapon's (carried-logic.ts): in the name, as an item
// list writes it ("Longsword +1"), and already in the two numbers given.
export function kitAttackRow(weapon: SrdWeapon, toHit: number, modifier: number, dice = weaponDie(weapon)?.dice, bonus = 0): RawAttackRow | null {
  const die = weaponDie(weapon);
  if (!die || !dice) {
    return null;
  }
  const properties = weapon.properties ?? [];
  const range = weapon.rangeFt ? `range ${weapon.rangeFt}/${weapon.longRangeFt ?? weapon.rangeFt * 2} ft.` : "";
  const reach = `reach ${properties.includes("reach") ? 10 : 5} ft.`;
  const thrown = weapon.kind === "melee" && properties.includes("thrown") && range;
  const where = weapon.kind === "ranged" ? range || "range 30/60 ft." : thrown ? `${reach} or ${range}` : reach;
  const kind = weapon.kind === "ranged" ? "Ranged" : thrown ? "Melee or Ranged" : "Melee";
  const amount = Math.max(1, Math.floor(average(dice) + modifier));
  const rolled = modifier ? `${dice} ${modifier < 0 ? "-" : "+"} ${Math.abs(modifier)}` : dice;
  return {
    name: bonus > 0 ? `${weapon.name} +${bonus}` : weapon.name,
    desc: `${kind} Weapon Attack: ${signed(toHit)} to hit, ${where}, one target. Hit: ${amount} (${rolled}) ${die.type} damage.`,
  };
}

// A Multiattack routine names its attacks ("two with its scimitar"): the
// steps that named the attack a weapon replaced name the new one.
function renamedRoutines(routines: RoutineStep[][] | undefined, from: string, to: string): RoutineStep[][] | undefined {
  return routines?.map((routine) => routine.map((step) => (textKey(step.attack) === textKey(from) ? { ...step, attack: to } : step)));
}

// The lines of a block that name the weapon replaced name the new one, in
// the number and the case each was written in: a Multiattack that counts
// "two scimitar attacks" counts the spear's (enemy-profile.ts), and a
// legendary "makes one scimitar attack" is still an attack it has.
function renamedLines(lines: string[], from: string, to: string): string[] {
  const forms = pluralForms(from).map((form, index) => ({ form, to: pluralForms(to)[index] ?? to }));
  return lines.map((line) =>
    line.replace(namesPattern(forms.map((entry) => entry.form), "giu"), (found) => {
      const name = forms.find((entry) => textKey(entry.form) === textKey(found))?.to ?? to;
      return found === found.toLowerCase() ? name.toLowerCase() : name;
    }),
  );
}

// Those lines of a block: what it is told of an attack besides the attack.
function renamedText(stats: EnemyStats, from: string, to: string): Partial<EnemyStats> {
  return {
    traits: renamedLines(stats.traits, from, to),
    ...(stats.fullTraits ? { fullTraits: renamedLines(stats.fullTraits, from, to) } : {}),
    ...(stats.fullLegendary ? { fullLegendary: renamedLines(stats.fullLegendary, from, to) } : {}),
  };
}

// A block with one weapon written into it: the attack it replaces written
// again (its place in the list kept, so the block's first attack stays its
// first), and the routines and the lines that named it renamed. Null when
// the weapon cannot be put in this creature's hand. `bonus`: a magic
// weapon's, on the attack roll and the damage alike (SRD 5.1, Magic Items,
// Weapon +1, +2, or +3), which also makes the blow a magical one. The bonus
// of the weapon it replaces goes with that weapon: two do not add up. `from`:
// the attack to write over, when the caller knows which; else the first the
// kit's own rule finds (attackReplaced).
export function withWeaponWritten(stats: EnemyStats, weapon: SrdWeapon, bonus = 0, from: EnemyAttack | null = attackReplaced(stats.attacks, weapon)): { stats: EnemyStats; attack: EnemyAttack } | null {
  const replaced = from && stats.attacks.includes(from) ? from : null;
  const modifier = replaced ? flatModifier(replaced.damage) : null;
  const more = bonus - (replaced ? nameBonus(replaced.name) : 0);
  const row = replaced && modifier !== null ? kitAttackRow(weapon, replaced.toHit + more, modifier + more, diceInHand(weapon, stats, replaced) ?? undefined, bonus) : null;
  const parsed = row ? parseAttack(row) : null;
  if (!replaced || !parsed) {
    return null;
  }
  const written = bonus > 0 ? { ...parsed, magical: true } : parsed;
  const routines = renamedRoutines(stats.routines, replaced.name, written.name);
  return {
    attack: written,
    stats: {
      ...stats,
      ...renamedText(stats, bareName(replaced.name), written.name),
      attacks: stats.attacks.map((attack) => (attack === replaced ? written : attack)),
      ...(routines ? { routines } : {}),
    },
  };
}

// A block with one weapon of its kit swapped in, and the weapon noted. The
// block itself when the weapon cannot be handed to this creature.
export function withKitWeapon(stats: EnemyStats, weapon: SrdWeapon, prize = false): EnemyStats {
  const written = withWeaponWritten(stats, weapon);
  return written ? { ...written.stats, kit: { weapon: weapon.name, ...(prize ? { prize: true as const } : {}) } } : stats;
}

// The weapons of a text this block's copies can in fact be handed.
export function kitFor(stats: Pick<EnemyStats, "attacks" | "tactics">): SrdWeapon[] {
  return kitNamed(stats.tactics ?? "", stats.attacks).filter((weapon) => attackReplaced(stats.attacks, weapon) !== null);
}

// The prize of a kit: the one weapon of it whose die is better than every
// other's ("a proper sword among the clubs"). None when two share the best
// die, or the kit is one weapon: then nothing marks one copy out.
export function prizeOf(kit: readonly SrdWeapon[]): SrdWeapon | null {
  if (kit.length < 2) {
    return null;
  }
  const ranked = kit.map((weapon) => ({ weapon, worth: average(weaponDie(weapon)?.dice ?? "0d0") })).sort((a, b) => b.worth - a.worth);
  return ranked[0].worth > ranked[1].worth ? ranked[0].weapon : null;
}

// A copy as it is about to be fielded: the block it would fight with, and
// whether it may be handed kit at all (one back from an earlier fight is as
// that fight left it, and a Cast NPC is one person with their own arms).
export type KitCopy = { stats: EnemyStats; group: string; fresh: boolean };

// Which weapon each copy of a fight draws, by index; null for a copy that
// fights as printed. Copies of one kind (`group`) draw from that kind's
// kit. The prize is held by exactly one of them: the side's leader when it
// is one of the kind (`leaderAt`, an index, or null), else whichever copy
// the lot names; everyone else draws from the rest. `lot(n)` answers a
// whole number from 0 to n - 1.
export function drawKit(copies: readonly KitCopy[], leaderAt: number | null, lot: (sides: number) => number): Array<{ weapon: SrdWeapon; prize: boolean } | null> {
  const drawn: Array<{ weapon: SrdWeapon; prize: boolean } | null> = copies.map(() => null);
  const groups = new Map<string, number[]>();
  copies.forEach((copy, index) => {
    if (copy.fresh) {
      groups.set(copy.group, [...(groups.get(copy.group) ?? []), index]);
    }
  });
  for (const members of groups.values()) {
    const kit = kitFor(copies[members[0]].stats);
    if (!kit.length) {
      continue;
    }
    // One creature alone is no group: it has nobody to be told apart from,
    // and takes the first weapon its author named.
    const prize = members.length > 1 ? prizeOf(kit) : null;
    const rest = prize ? kit.filter((weapon) => weapon !== prize) : kit;
    const holder = prize ? (leaderAt !== null && members.includes(leaderAt) ? leaderAt : members[lot(members.length)]) : null;
    for (const index of members) {
      drawn[index] = index === holder && prize ? { weapon: prize, prize: true } : { weapon: members.length > 1 ? rest[lot(rest.length)] : rest[0], prize: false };
    }
  }
  return drawn;
}

// "Goblin 3, spear": the weapon in the copy's name, since being seen is the
// point of it (the ruling's own example). encounter-logic.ts unnumbered
// reads the name back to its kind and number.
export function kitName(name: string, weapon: Pick<SrdWeapon, "name">): string {
  return `${name}, ${weapon.name.toLowerCase()}`;
}

// The prize changing hands: a prepared fight names its leader once its
// creatures exist (template-apply.ts), after the lots were thrown, so the
// copy the lot gave the prize hands it to the leader and takes the
// leader's weapon. Only what a weapon is moves: the attacks, the routines
// and lines that name them, and the note of what is carried. Null when there is
// nothing to hand over: the leader holds it already, or was armed from no
// kit (another kind of creature, which leads in its own arms).
export function prizeHandedOver(leader: EnemyStats, holder: EnemyStats): { leader: EnemyStats; holder: EnemyStats } | null {
  if (!leader.kit || leader.kit.prize || !holder.kit?.prize) {
    return null;
  }
  // Both are one kind, so a line or a routine is on both blocks or on neither.
  const arms = (to: EnemyStats, from: EnemyStats): EnemyStats => ({
    ...to,
    attacks: from.attacks,
    traits: from.traits,
    ...(from.fullTraits ? { fullTraits: from.fullTraits } : {}),
    ...(from.fullLegendary ? { fullLegendary: from.fullLegendary } : {}),
    ...(from.routines ? { routines: from.routines } : {}),
    kit: from.kit,
  });
  return { leader: arms(leader, holder), holder: arms(holder, leader) };
}

// What the prize is when the fight is won: one line of the end's result, and
// the storyteller grants it the usual way (the ruling on issue 1500: "among
// the fallen: the chieftain's longsword"). Null when nobody beaten held one;
// one that got away took it along. `beaten` are the foes killed or knocked
// out; a block a spell had changed still remembers its own arms.
export function prizeLine(beaten: ReadonlyArray<{ displayName: string; stats: Pick<EnemyStats, "kit" | "polymorphedFrom"> }>): string | null {
  const prizes = beaten.flatMap(({ displayName, stats }) => {
    const kit = stats.kit ?? stats.polymorphedFrom?.stats.kit;
    const { base, number } = unnumbered(displayName);
    return kit?.prize ? [`${number === null ? base : `${base} ${number}`}'s ${kit.weapon.toLowerCase()}`] : [];
  });
  return prizes.length ? `Among the fallen: ${prizes.join(" and ")}, the best weapon they carried. It is on no sheet: grant_item it if a hero takes it.` : null;
}
