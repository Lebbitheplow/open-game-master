// A standing companion's numbers follow its maker's level, as a ranger's
// beast's do (pet-level-logic.ts). The steel defender's hit points are 2 + the
// artificer's Intelligence modifier + five times their artificer level, and
// its rend carries their spell attack and proficiency bonus; the homunculus,
// the rigger's drones, the vermin lord's dire rat, the machinist's clockwork
// familiar and the packmaster's bonded beasts read the same from their
// maker. Each was built once with the numbers of that day, so a steel
// defender made at 3rd level kept its 20 hit points to the end of the
// campaign. At each level-up the blocks are built again from the maker as
// they now stand, and each companion on the board takes the new numbers and
// keeps its own wounds and conditions: a raised hit point maximum raises its
// current hit points by as much, and one at 0 stays down.
//
// Called after a level-up lands (src/lib/dm/level-up-followers.ts).

import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById, patchSheet, setSheetSummon } from "@/lib/db/sheets";
import { publishPersisted } from "@/lib/events";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { authoredSpendFor } from "@/lib/srd/authored-effects";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { LEGEND_OF_THE_PACK } from "@/lib/srd/genre-b-post-apocalyptic-conditions";
import type { SummonForm } from "@/lib/srd/summon-forms";
import { summonsOf } from "@/lib/dm/summon-store";
import { STEEL_DEFENDER, steelDefenderForm } from "@/lib/dm/summon-defender";
import { HOMUNCULUS, homunculusForm } from "@/lib/dm/infusion-servant";
import { DIRE_RAT, DRONES, direRatForm, droneForms } from "@/lib/dm/genre-a-summons";
import { FAMILIAR, familiarForms } from "@/lib/dm/genre-gb-familiars";
import { BONDED_BEAST, bondedForms } from "@/lib/dm/genre-b-post-apocalyptic-beast";

// The blocks a maker's companions of one kind take now, in the order they
// were made (the primary drone first). Null when the maker no longer holds
// the feature: what stands keeps its numbers.
function formsNow(maker: CharacterSheet, spell: string): SummonForm[] | null {
  if (textKey(spell) === textKey(HOMUNCULUS)) {
    return [homunculusForm(maker)];
  }
  const held = authoredSpendFor(maker, spell);
  if (!held) {
    return null;
  }
  const level = held.held.level;
  switch (textKey(spell)) {
    case textKey(STEEL_DEFENDER):
      return [steelDefenderForm(maker, level)];
    case textKey(DRONES):
      return droneForms(maker, level);
    case textKey(DIRE_RAT):
      return [direRatForm(maker, level)];
    case textKey(FAMILIAR):
      return familiarForms(maker, level);
    case textKey(BONDED_BEAST):
      return bondedForms(maker, level);
    default:
      return null;
  }
}

// Read as it is asked for, not as this file loads: the files that name them
// sit on an import loop with the combat engine, and whichever loads first
// decides which are there yet.
const kinds = () => [STEEL_DEFENDER, HOMUNCULUS, DRONES, DIRE_RAT, FAMILIAR, BONDED_BEAST];

// Which block a standing companion takes: the one of its own form (the
// bonded beast or Twin Bond's scout), else the one in its place in the
// order they were made, else the last (a third drone the features no longer
// give keeps the second's block).
function blockFor(forms: SummonForm[], creature: CharacterSheet, index: number): SummonForm {
  const named = forms.filter((form) => textKey(form.name) === textKey(creature.summon?.form ?? ""));
  if (named.length && new Set(forms.map((form) => form.name)).size > 1) {
    return named[0];
  }
  return forms[Math.min(index, forms.length - 1)];
}

// Rebuilds the maker's standing companions; returns a line for each one whose
// numbers moved.
export function rescaleStandingSummons(campaign: Campaign, maker: CharacterSheet): string[] {
  const lines: string[] = [];
  for (const spell of kinds()) {
    const standing = summonsOf(campaign.id, maker.id, spell)
      .map((stale) => getSheetById(stale.id) ?? stale)
      .filter((creature) => creature.summon && !creature.summon.unbound);
    if (!standing.length) {
      continue;
    }
    const forms = formsNow(maker, spell);
    if (!forms?.length) {
      continue;
    }
    standing.forEach((creature, index) => {
      const form = blockFor(forms, creature, index);
      // Legend of the Pack's minute doubles the beast's hit points, and
      // halves them again when it ends (legendEnded): the doubling rides on.
      const grown = creature.conditions.some((entry) => isConditionNamed(entry, LEGEND_OF_THE_PACK));
      const maxHp = Math.max(1, Math.min(500, grown ? form.hp * 2 : form.hp));
      const gained = maxHp - creature.maxHp;
      const currentHp = creature.currentHp > 0 ? Math.max(1, Math.min(maxHp, creature.currentHp + gained)) : 0;
      const level = maker.level;
      const record = creature.summon!;
      const summon = {
        ...record,
        size: form.size,
        attacks: form.attacks.slice(0, 4).map((attack) => ({ ...attack })),
        immune: form.immune ?? "",
        conditionImmune: form.conditionImmune ?? "",
        traits: (form.traits ?? "").slice(0, 400),
      };
      const moved =
        maxHp !== creature.maxHp ||
        currentHp !== creature.currentHp ||
        form.ac !== creature.ac ||
        level !== creature.level ||
        JSON.stringify(summon) !== JSON.stringify(record);
      if (!moved) {
        return;
      }
      setSheetSummon(creature.id, summon);
      const updated = patchSheet(creature.id, {
        maxHp,
        currentHp,
        ac: form.ac,
        level,
        hitDice: { ...creature.hitDice, total: level, spent: Math.min(creature.hitDice.spent, level) },
      });
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
        const attack = form.attacks[0];
        lines.push(`${updated.name} grows with ${maker.name}: ${updated.currentHp}/${updated.maxHp} HP, AC ${updated.ac}${attack ? `, ${attack.name} +${attack.toHit} (${attack.damage} ${attack.type})` : ""}.`);
      }
    });
  }
  return lines;
}
