import { textKey } from "@/lib/language/text-logic";
// A small, public receipt for the shared transcript. Neither the prose nor
// a tool's requested arguments can turn into an outcome: only the cast
// guard supplies these records, as part of the engine's tool reply.
export type RitualOutcome = { casterId: string; caster: string; spell: string } & (
  | { kind: "ritual-completed"; minutes: number }
  | { kind: "ritual-refused" }
);

type ToolReply = { name: string; result: Record<string, unknown> | null };
const MAX_OUTCOMES = 24;
// The tools a ritual is cast through: the plain cast, the one that lays an
// effect or calls a creature, and summon_pet, which is Find Familiar cast.
const CAST_TOOLS = new Set(["use_spell_slot", "cast_buff", "summon_pet"]);

function receipt(value: unknown): RitualOutcome | null {
  if (!value || typeof value !== "object") return null;
  const r = value as Record<string, unknown>;
  if (typeof r.casterId !== "string" || !r.casterId || r.casterId.length > 128 ||
      typeof r.caster !== "string" || !r.caster || r.caster.length > 200 ||
      typeof r.spell !== "string" || !r.spell || r.spell.length > 200) return null;
  const fields = { casterId: r.casterId, caster: r.caster, spell: r.spell };
  if (r.kind === "ritual-completed" && typeof r.minutes === "number" && Number.isSafeInteger(r.minutes) && r.minutes >= 0) {
    return { kind: r.kind, ...fields, minutes: r.minutes };
  }
  return r.kind === "ritual-refused" ? { kind: r.kind, ...fields } : null;
}

export function readRitualOutcomes(value: unknown): RitualOutcome[] {
  return Array.isArray(value) ? value.slice(0, MAX_OUTCOMES).flatMap((entry) => receipt(entry) ?? []) : [];
}

export function sharedRitualOutcomes(
  calls: readonly ToolReply[],
  visibleCasterIds: ReadonlySet<string>,
  scope: { publicInput: boolean; playerWhispers: boolean; splitParty: boolean },
): RitualOutcome[] {
  if (!scope.publicInput || scope.playerWhispers || scope.splitParty || calls.some((call) => call.name === "send_whisper")) return [];
  const completed = new Set<string>();
  const result: RitualOutcome[] = [];
  const keyOf = (r: RitualOutcome) => JSON.stringify([r.casterId, textKey(r.spell)]);
  for (const { name, result: reply } of calls) {
    if (!reply || !CAST_TOOLS.has(name)) continue;
    const r = receipt(reply.ritualOutcome);
    if (!r || !visibleCasterIds.has(r.casterId)) continue;
    if (r.kind === "ritual-completed" && reply.ok === true && !reply.error && !reply.dryRun) {
      completed.add(keyOf(r));
      result.push(r);
    } else if (r.kind === "ritual-refused" && reply.refused === "rules" && typeof reply.error === "string") {
      result.push(r);
    }
  }
  const refusals = new Set<string>();
  return result.filter((r) => {
    if (r.kind === "ritual-completed") return true;
    const key = keyOf(r);
    if (completed.has(key) || refusals.has(key)) return false;
    refusals.add(key);
    return true;
  }).slice(0, MAX_OUTCOMES);
}
