// Where a pet stands on the board: on its own token (pet-token.ts), and until
// that is set down, or while its owner rides it, where its owner stands
// (db/battle-maps.ts getTokenByRef). A range to or from a pet is measured
// from here: pet_attack and its Help (pet-walk.ts petCloses walks it in
// first), an enemy's swing at it, the reactions and the auras of its bond.
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { petRef } from "@/lib/battlemap/pet-ref";
import { tilesApart } from "@/lib/dm/board-reach";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";
import type { SummonAttack } from "@/lib/schemas/summon";

type Owner = Pick<CharacterSheet, "id">;
type Named = Pick<SheetPet, "name">;

// The board ref a range to or from the pet is measured with.
export const petPlaceOf = (owner: Owner, pet: Named): string => petRef(owner.id, pet.name);

// The farthest a pet's attack reaches: a ranged one's long range, a melee
// one's reach (5 feet when the block names none).
export function petAttackFeet(attack: Pick<SummonAttack, "reach" | "range" | "longRange">): number {
  return attack.range ? (attack.longRange ?? attack.range) : (attack.reach ?? 5);
}

// How far a creature stands from the pet, in feet, or null off the board.
export function petFeetTo(encounterId: string, owner: Owner, pet: Named, targetId: string): number | null {
  const map = getBattleMapForEncounter(encounterId);
  const from = map ? getTokenByRef(map.id, petPlaceOf(owner, pet)) : null;
  const to = map ? getTokenByRef(map.id, targetId) : null;
  return from && to ? tilesApart(from, to) * 5 : null;
}
