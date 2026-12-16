// A grapple's grips and the restraint that rides on one, with no database:
// what ends together when a grapple ends, and the restraint nothing ends any
// more because its grapple went by a door that left it behind.
//
// SRD 5.1, Monsters: a crocodile's or a giant frog's bite grapples, and
// "until this grapple ends, the target is restrained". The two are written as
// two conditions naming the same creature (enemy-hit.ts), so every way a
// grapple ends must take the restraint with it.

import { instancesOf, removeConditionInstances, removeConditions, type ConditionMeta, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";

const GRAPPLED = "grappled";
const RESTRAINED = "restrained";

// `spell`: a grapple a spell keeps, which ends with the spell instead.
export type GrappleHold = { name: string; source: string | null; escapeDc: number | null; spell?: string };

// Every grapple on a creature, one for each grappler: two crabs that both
// hold a hero are two instances of the condition (condition-logic.ts
// addConditionInstance), and "each instance of the condition has its own
// duration" (SRD 5.1, Conditions). Only the first was read, so the second
// crab falling, or one escape, freed the hero from both.
export function grapplesOf(conditions: string[], meta: ConditionMetaMap | undefined): GrappleHold[] {
  const name = conditions.find((entry) => isConditionNamed(entry, GRAPPLED));
  return name
    ? instancesOf(meta?.[name]).map((entry) => ({ name, source: entry.source ?? null, escapeDc: typeof entry.escapeDc === "number" ? entry.escapeDc : null, ...(entry.spell ? { spell: entry.spell } : {}) }))
    : [];
}

// The grapple's end: that grappler's grip goes, and so does a restraint the
// same grappler holds, which a constrictor's grapple brings and which lasts
// only "until this grapple ends". Another grappler's grip stays. A grapple
// that names nobody (written before sources were kept) goes whole.
export function withoutGrapple(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  held: { name: string; source: string | null },
): { conditions: string[]; meta: ConditionMetaMap } {
  if (!held.source) {
    return removeConditions(conditions, meta, [held.name]);
  }
  const theirs = (entry: { source?: string }) => entry.source === held.source;
  const loosed = removeConditionInstances(conditions, meta, held.name, theirs);
  const restrained = loosed.conditions.find((entry) => isConditionNamed(entry, RESTRAINED));
  const unbound = restrained ? removeConditionInstances(loosed.conditions, loosed.meta, restrained, theirs) : loosed;
  return { conditions: unbound.conditions, meta: unbound.meta };
}

// The grips `pick` names ended, each with its restraint. A plain removal of
// "grappled" (a kill, clear_condition, a swallow) used to leave a
// crocodile's restraint behind on a hero it no longer held, with no escape
// and no clear the AI was allowed to make. `ended` says what went.
export function withoutGrapples(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  pick: (held: GrappleHold) => boolean,
): { conditions: string[]; meta: ConditionMetaMap; ended: string[] } {
  const picked = grapplesOf(conditions, meta).filter(pick);
  const after = picked.reduce(
    (state, held) => withoutGrapple(state.conditions, state.meta, held),
    { conditions, meta: { ...(meta ?? {}) } as ConditionMetaMap },
  );
  const had = (list: string[], name: string) => list.some((entry) => isConditionNamed(entry, name));
  const count = (list: string[], map: ConditionMetaMap, name: string) => {
    const key = list.find((entry) => isConditionNamed(entry, name));
    return key ? instancesOf(map[key]).length : 0;
  };
  const ended = [GRAPPLED, RESTRAINED].filter(
    (name) => had(conditions, name) && (!had(after.conditions, name) || count(after.conditions, after.meta, name) < count(conditions, meta ?? {}, name)),
  );
  return { ...after, ended };
}

// A restraint that names only the creature that laid it (no spell, web, net,
// pin, duration or save keeps it), when that creature no longer grapples the
// holder or holds it swallowed: what kept it is gone, and nothing in the
// engine will end it. The AI may lift it and an escape frees it
// (ai-gate.ts, grapple.ts). Returns the creatures whose restraints are
// stranded. `isCreature`: whether an id names a creature, so a trap's or a
// net's restraint, whose source is the trap or the net, is never read as one.
export function strandedSources(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  isCreature: (id: string) => boolean,
): Set<string> {
  const key = conditions.find((entry) => isConditionNamed(entry, RESTRAINED));
  const holdsFrom = (name: string, source: string) => {
    const held = conditions.find((entry) => isConditionNamed(entry, name));
    return Boolean(held && instancesOf(meta?.[held]).some((entry) => entry.source === source));
  };
  const sources = (key ? instancesOf(meta?.[key]) : [])
    .filter(plainRestraint)
    .map((instance) => instance.source!)
    .filter((source) => isCreature(source) && !holdsFrom(GRAPPLED, source) && !holdsFrom("swallowed", source));
  return new Set(sources);
}

const plainRestraint = (instance: ConditionMeta) => Boolean(instance.source) && Object.keys(instance).every((field) => field === "source");

// Whether this instance of the condition `name` is a stranded restraint.
export function isStranded(name: string, instance: ConditionMeta, stranded: ReadonlySet<string>): boolean {
  return isConditionNamed(name, RESTRAINED) && plainRestraint(instance) && stranded.has(instance.source!);
}

// The holder with its stranded restraints taken off (strandedSources).
export function withoutStranded(
  conditions: string[],
  meta: ConditionMetaMap | undefined,
  stranded: ReadonlySet<string>,
): { conditions: string[]; meta: ConditionMetaMap; removed: number } {
  const key = conditions.find((entry) => isConditionNamed(entry, RESTRAINED));
  if (!key || !stranded.size) {
    return { conditions, meta: { ...(meta ?? {}) }, removed: 0 };
  }
  const cleared = removeConditionInstances(conditions, meta, key, (entry) => isStranded(key, entry, stranded));
  return { conditions: cleared.conditions, meta: cleared.meta, removed: cleared.removed };
}
