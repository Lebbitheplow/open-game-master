// The two invocations that build on a Pact of the Chain familiar, read by the
// pet doors. Before this both were names on the sheet that changed nothing.
//
//   Voice of the Chain Master (SRD 5.1): "You can communicate telepathically
//     with your familiar and perceive through your familiar's senses as long
//     as you are on the same plane of existence. Additionally, while
//     perceiving through your familiar's senses, you can also speak through
//     your familiar in your own voice". Find Familiar alone reaches 100 feet
//     and gives no voice. A familiar has no square of its own (ruling D2,
//     pet-place.ts), so nothing here is measured: GAME STATE tells the GM.
//   Investment of the Chain Master (the option's own text, options.json):
//     "Your familiar gains a flying or swimming speed, its attacks count as
//     magical, it can be commanded as a bonus action, and it can impose your
//     spell save DC on its effects."

import { holdsFeature } from "@/lib/srd/feature-names";
import { spellSaveDcFor } from "@/lib/srd";
import type { CharacterSheet, SheetPet } from "@/lib/schemas/sheet";

const VOICE = "Voice of the Chain Master";
const INVESTMENT = "Investment of the Chain Master";

type Holder = Pick<CharacterSheet, "features">;

// Whether this pet is a familiar its owner has invested.
export function investedFamiliar(owner: Holder | null | undefined, pet: Pick<SheetPet, "kind">): boolean {
  return pet.kind === "familiar" && Boolean(owner) && holdsFeature(owner!, INVESTMENT);
}

// The DC a familiar's own effect asks for: its owner's spell save DC once
// invested. The text lets it, so a block whose own DC is higher keeps it.
export function investedDc(owner: CharacterSheet, pet: Pick<SheetPet, "kind">, dc: number | undefined): number | undefined {
  if (dc === undefined || !investedFamiliar(owner, pet)) {
    return dc;
  }
  return Math.max(dc, spellSaveDcFor(owner, "Find Familiar") ?? 0);
}

// What GAME STATE says of a bound familiar under these invocations.
export function chainMasterLines(sheet: CharacterSheet): string[] {
  const familiar = (sheet.pets ?? []).find((pet) => pet.kind === "familiar" && !pet.pocketed);
  if (!familiar) {
    return [];
  }
  return [
    ...(holdsFeature(sheet, VOICE)
      ? [`  ${VOICE}: ${sheet.name} and ${familiar.name} speak by telepathy, and ${sheet.name} can perceive through its senses and speak through it in their own voice, at any distance on the same plane.`]
      : []),
    ...(investedFamiliar(sheet, familiar)
      ? [`  ${INVESTMENT}: ${familiar.name} has a flying or a swimming speed, and ${sheet.name} can command its attack (pet_attack) with a bonus action; the server makes the attack magical and uses ${sheet.name}'s spell save DC for its effects.`]
      : []),
  ];
}
