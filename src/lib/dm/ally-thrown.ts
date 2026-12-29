// A weapon thrown by a creature that fights on the party's side (arc run
// F114): Vesh, travelling with the party on a guard's stat block, threw her
// spear 35 feet and went on stabbing with it, since a stat block's "Spear,
// melee or ranged" says nothing of how many it carries. A hero's thrown
// weapon already leaves the hand and lies by its target (gear-ground.ts);
// an ally's now does too: it lies by the creature it was thrown at until
// the ally stands within 5 feet of that creature and uses it again (it is
// picked up on the way), or the fight ends and it is taken back.
//
// Only the party's side: a foe's block is a kind of creature, and a table
// lets a pack of orcs have javelins enough.
//
// Kept in the fight's ammunition tally (Encounter.ammoSpent), under the
// ally's own id, which the heroes' recovery passes over: no sheet has it.
import { getEnemy, setEncounterAmmoSpent, type Encounter } from "@/lib/db/encounters";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { sideOf } from "@/lib/dm/combatant";

const MARK = "|thrown|";

type Thrown = { key: string; attack: string; targetRef: string };

function marks(encounter: Pick<Encounter, "ammoSpent">, allyId: string): Thrown[] {
  return Object.keys(encounter.ammoSpent).flatMap((key) => {
    if (!key.startsWith(`${allyId}${MARK}`)) {
      return [];
    }
    const rest = key.slice(allyId.length + MARK.length);
    const at = rest.lastIndexOf("|");
    return at < 0 ? [] : [{ key, attack: rest.slice(0, at), targetRef: rest.slice(at + 1) }];
  });
}

// The ally's thrown `attack`, if it is out of their hands.
export function thrownAway(encounter: Pick<Encounter, "ammoSpent">, allyId: string, attack: string): Thrown | null {
  return marks(encounter, allyId).find((mark) => mark.attack === attack) ?? null;
}

function write(encounter: Encounter, tally: Encounter["ammoSpent"]) {
  encounter.ammoSpent = tally;
  setEncounterAmmoSpent(encounter.id, tally);
}

export function markThrown(encounter: Encounter, allyId: string, attack: string, targetRef: string) {
  write(encounter, { ...encounter.ammoSpent, [`${allyId}${MARK}${attack}|${targetRef}`]: 1 });
}

export function takeBack(encounter: Encounter, mark: Thrown) {
  const tally = { ...encounter.ammoSpent };
  delete tally[mark.key];
  write(encounter, tally);
}

// What the allies take back as the fight ends, as the table reads it.
export function alliesTakeBack(encounter: Pick<Encounter, "ammoSpent">): string[] {
  const lines: string[] = [];
  for (const key of Object.keys(encounter.ammoSpent)) {
    const at = key.indexOf(MARK);
    if (at < 0) {
      continue;
    }
    const ally = getEnemy(key.slice(0, at));
    const rest = key.slice(at + MARK.length);
    const attack = rest.slice(0, Math.max(0, rest.lastIndexOf("|")));
    if (ally && ally.status === "alive" && attack) {
      lines.push(`${ally.displayName} takes back the ${attack} they threw`);
    }
  }
  return lines;
}

// One use of an attack by a creature of the fight, asked as its swing is
// planned (enemy-attack.ts at a character, enemy-strike.ts at another
// creature). `skipped`: the weapon lies out of reach and this use does not
// happen. `notes`: what the result says of a weapon picked up or thrown.
export function thrownWeaponUse(
  encounter: Encounter,
  attacker: { id: string; displayName: string },
  attack: { name: string; mode?: "melee" | "ranged" | "both" },
  ranged: boolean,
  target: { id: string; name: string },
): { skipped?: string; notes: string[] } {
  if (attack.mode !== "both" || sideOf(encounter, "enemy", attacker.id) !== "party") {
    return { notes: [] };
  }
  const notes: string[] = [];
  const gone = thrownAway(encounter, attacker.id, attack.name);
  if (gone) {
    const apart = tilesBetween(encounter.id, attacker.id, gone.targetRef);
    if (apart !== null && apart > 1) {
      return {
        skipped: `${attacker.displayName} threw their ${attack.name} and it lies ${apart * 5} ft away, by the creature it was thrown at: they use it again once they stand within 5 ft of it (move them there and it is picked up), or after the fight. Another attack of theirs can be made now.`,
        notes,
      };
    }
    takeBack(encounter, gone);
    notes.push(`${attacker.displayName} picks their ${attack.name} back up`);
  }
  if (ranged) {
    markThrown(encounter, attacker.id, attack.name, target.id);
    notes.push(`${attacker.displayName}'s ${attack.name} leaves their hand: it lies by ${target.name} until they stand within 5 ft of it again, or the fight ends`);
  }
  return { notes };
}
