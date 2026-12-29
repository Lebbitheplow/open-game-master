// What a player character's held conditions add to their own attack roll:
// Bless's +1d4, Bane's -1d4, a flat bonus a condition names, True Strike's
// advantage, and a mote's Bardic Inspiration die, which bursts at the throw;
// and the die a feature adds to a weapon's attack roll (Prodigy's Precision).
// pc-attack-situation.ts rolls these, and the Hand's attack and spell cards
// print them (src/lib/battlemap/hand-attack-lines.ts), so a blessed card says
// +9+1d4 and its odds count the die: it said +9.
//
// Pure: the Hand imports it.
import { holdsMoteDie } from "@/lib/dm/after-roll-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { SaveAbilityId } from "@/lib/srd/condition-effect-types";
import { conditionRollRiders, type ConditionRollRiders } from "@/lib/srd/condition-effects";
import type { BondRider } from "@/lib/dm/emboldening-bond-logic";
import { tunedAttackDie } from "@/lib/srd/genre-b-steampunk-attacks";

// An unspent Bardic Inspiration die: the size rides in the condition name,
// "bardic inspiration (d8)", as use_resource writes it.
function heldInspiration(conditions: string[]): { condition: string; die: string } | null {
  for (const condition of conditions) {
    const match = /^bardic inspiration \((d\d{1,2})\)$/i.exec(condition.trim());
    if (match) {
      return { condition, die: match[1].toLowerCase() };
    }
  }
  return null;
}

// `bond`: Emboldening Bond's d4 when another bonded creature stands in reach
// this turn, read off the board by the engine (src/lib/dm/emboldening-bond.ts
// bondRider); the Hand, which reads no distances, passes none.
// `swing`: the weapon attack the roll is for, by the weapon's SRD row; absent
// for a spell attack. A feature's die on a weapon's attack roll rides here too
// (Prodigy's Precision, src/lib/srd/genre-b-steampunk-attacks.ts).
export function attackRollExtras(
  sheet: Pick<CharacterSheet, "conditions" | "conditionMeta"> & Partial<Pick<CharacterSheet, "class" | "classes" | "features">>,
  bond: BondRider | null = null,
  swing?: { base?: string | null; ability?: SaveAbilityId | null },
  // The ability a spell attack is made with; a weapon's is on `swing`.
  castWith?: SaveAbilityId | null,
): ConditionRollRiders {
  const riders = conditionRollRiders(sheet.conditions, "attack", castWith ?? swing?.ability ?? undefined);
  if (bond) {
    riders.diceSuffix += `+${bond.dice}`;
    riders.notes.push(bond.note);
    riders.spent.push(bond.spend);
  }
  const tuned = tunedAttackDie(sheet, swing);
  if (tuned) {
    riders.diceSuffix += `+${tuned.dice}`;
    riders.notes.push(tuned.note);
  }
  // A held Bardic Inspiration die is the holder's to add once the d20 is
  // rolled (SRD 5.1): the attack adds it only to a miss it can turn into a
  // hit (forced-save.ts settleHeldDie). A mote's die bursts at the throw
  // (authored-mote.ts), so it still rides the roll from the start.
  const inspiration = holdsMoteDie(sheet) ? heldInspiration(sheet.conditions) : null;
  if (inspiration) {
    riders.diceSuffix += `+1${inspiration.die}`;
    riders.notes.push(`spends their Bardic Inspiration die: +1${inspiration.die} to the attack roll`);
    riders.spent.push(inspiration.condition);
  }
  return riders;
}

// An aura another character sheds on this one's attack rolls (Warlord of the
// Wastes: "Allies within 30 ft gain +1 to attack rolls while they can see
// you"). Who stands where is the server's to say (src/lib/dm/genre-b-auras.ts
// genreBAuraAttack); what it adds to the roll and how it reads is said here
// once, for pc_attack (src/lib/dm/pc-attack-damage.ts foldDamageRiders) and for
// the Hand's cards (src/lib/battlemap/hand-attack-lines.ts attackRollLine, fed
// by the board view's verdict on the viewer's own square), so a card cannot
// say +7 where the roll adds +8.
export type AttackAura = { bonus: number; features: string[] };

export function attackAuraExtras(aura: AttackAura | null | undefined): { flat: number; note: string } | null {
  if (!aura?.bonus) {
    return null;
  }
  return { flat: aura.bonus, note: `${aura.features.join(", ")}: ${aura.bonus > 0 ? "+" : ""}${aura.bonus} to hit` };
}

// The suffix split as a card shows it: the flat part joins the bonus, the
// dice ride beside it ("+1d4", "-1d4").
export function splitRollSuffix(suffix: string): { flat: number; dice: string } {
  let flat = 0;
  let dice = "";
  for (const match of suffix.replace(/\s+/g, "").matchAll(/([+-])(\d+)(d\d+)?/g)) {
    if (match[3]) {
      dice += `${match[1]}${match[2]}${match[3]}`;
    } else {
      flat += (match[1] === "-" ? -1 : 1) * Number(match[2]);
    }
  }
  return { flat, dice };
}
