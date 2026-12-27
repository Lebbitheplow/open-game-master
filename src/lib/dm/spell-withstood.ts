import type { Campaign } from "@/lib/db/campaigns";
import { spellMechanicsFor } from "@/lib/content";
import { addConditionInstance, instancesOf, type ConditionMeta, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { saveImmunityMark } from "@/lib/dm/save-immunity";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { spellDurationRounds } from "@/lib/dm/spell-effects";
import { textKey } from "@/lib/language/text-logic";

// A held spell turned on a creature each turn that leaves one alone once it
// has saved (SRD 5.1, Eyebite: "You can't target a creature again if it has
// succeeded on a saving throw against this casting of eyebite"). The success
// leaves a mark that names the spell and its caster, so it goes when that
// casting's concentration does, as everything the casting laid goes
// (concentration.ts), and the next casting may take the creature again.

type Holder = { conditions?: readonly string[]; conditionMeta?: unknown };

function sparesTheSaved(campaign: Campaign, spell: string): string | null {
  const row = spellMechanicsFor({ spell, userIds: spellAuthorsFor(campaign) });
  return row?.mech.sparesSaved ? row.name : null;
}

// The refusal when this creature already saved against the casting this
// caster holds, or null.
export function withstoodProblem(campaign: Campaign, input: { spell: string; caster: { id: string; name: string }; target: Holder & { name: string } }): { error: string; refused: "rules" } | null {
  const spell = sparesTheSaved(campaign, input.spell);
  if (!spell) {
    return null;
  }
  const mark = saveImmunityMark(spell);
  const held = input.target.conditions?.find((entry) => textKey(entry) === mark);
  const theirs = held && instancesOf((input.target.conditionMeta as ConditionMetaMap | undefined)?.[held]).some((entry) => entry.source === input.caster.id);
  return theirs
    ? { error: `${input.target.name} succeeded on a save against this casting of ${spell}, and ${input.caster.name} cannot target them with it again. Nothing was spent; pick another target.`, refused: "rules" }
    : null;
}

// The mark a success leaves: its name and record, or null for a spell that
// keeps no such count.
export function withstoodMark(campaign: Campaign, spell: string | undefined, casterId: string | undefined): [string, ConditionMeta] | null {
  const name = spell && casterId ? sparesTheSaved(campaign, spell) : null;
  if (!name) {
    return null;
  }
  const rounds = spellDurationRounds(name);
  return [saveImmunityMark(name), { spell: name, source: casterId, ...(rounds ? { rounds } : {}) }];
}

// A later save that threw the spell off (Eyebite's Sickened) leaves it too.
export function withWithstood(
  campaign: Campaign,
  conditions: string[],
  meta: ConditionMetaMap,
  thrownOff: ConditionMeta | undefined,
): { conditions: string[]; meta: ConditionMetaMap } {
  const mark = withstoodMark(campaign, thrownOff?.spell, thrownOff?.source);
  return mark ? addConditionInstance(conditions, meta, ...mark) : { conditions, meta };
}
