// The spells on a tracked person's mind, laid, read and ended
// (mind-hold-logic.ts has what each spell makes of them). One end for all of
// them, `release`, so that a charm that runs out by the clock, by harm, with
// its caster's concentration or by another's magic leaves the same thing
// behind: their own attitude, and a step colder where the spell says they know.
//
// Doors that lay one: a story save (story-saves.ts), a feature used on
// somebody with no fight on (counter-saves.ts, authored-spend-effects.ts), and
// the end of a fight that left somebody charmed (enemy-damage.ts). Doors that
// end one: the clock (clock.ts), concentration (concentration.ts), harm
// (npc-state-tools.ts, the fight's end) and a cure (mutations.ts).
import type { Campaign } from "@/lib/db/campaigns";
import { nowIso } from "@/lib/db/core";
import { getClock } from "@/lib/db/clock";
import { getActiveEncounter, listEnemies, patchEnemyConditions, type EncounterEnemy } from "@/lib/db/encounters";
import { getCurrentLocation } from "@/lib/db/locations";
import { getNpcById, getNpcByName, listNpcs, markNpcMet, setNpcAttitude, setNpcState, upsertNpc, type Npc } from "@/lib/db/npcs";
import { getSheetById } from "@/lib/db/sheets";
import { addConditionInstance, instancesOf, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { immuneToCondition } from "@/lib/dm/damage-logic";
import { colder, endedLine, laidLine, mindConditions, mindRuleFor, withMindHold, type MindHold, type MindRule } from "@/lib/dm/mind-hold-logic";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isConditionNamed } from "@/lib/srd/feature-names";

// Somebody nobody tracks is put on the record for what lasts past the scene;
// a minute's sleep is told and over.
const WORTH_A_RECORD_MINUTES = 10;

const minutesOf = (rounds: number | null) => (rounds === null ? null : Math.max(1, Math.ceil(rounds / 10)));

export type MindCast = {
  spell: string;
  rule: MindRule;
  // How long it lasts, in rounds; null for one with no count.
  rounds: number | null;
  slotLevel?: number | null;
  what?: string;
};

function holdOf(caster: Pick<CharacterSheet, "id" | "name">, cast: MindCast, now: number): MindHold {
  const minutes = minutesOf(cast.rounds);
  const { kind, charms, harmEnds, knows } = cast.rule;
  return {
    by: caster.name,
    byId: caster.id,
    spell: cast.spell,
    kind,
    until: minutes === null ? null : now + minutes,
    laid: nowIso(),
    ...(charms ? { charms } : {}),
    ...(harmEnds ? { harmEnds } : {}),
    ...(knows ? { knows } : {}),
    ...(cast.slotLevel ? { slotLevel: cast.slotLevel } : {}),
    ...(cast.what?.trim() && (kind === "course" || kind === "obeys") ? { what: cast.what.trim().slice(0, 120) } : {}),
  };
}

// Lays one on each person named, and the lines the cast's answer says of it.
export function layMindHolds(campaign: Campaign, caster: Pick<CharacterSheet, "id" | "name">, names: readonly string[], cast: MindCast): string[] {
  const now = getClock(campaign.id).instant;
  const hold = holdOf(caster, cast, now);
  const lasts = hold.until === null || hold.until - now >= WORTH_A_RECORD_MINUTES;
  return names.map((name) => {
    const known = getNpcByName(campaign.id, name);
    const npc = known ?? (lasts ? upsertNpc({ campaignId: campaign.id, name: name.slice(0, 80), location: getCurrentLocation(campaign.id)?.name ?? undefined }) : null);
    if (!npc) {
      return laidLine(name, hold, now);
    }
    markNpcMet(npc.id);
    setNpcState(npc.id, { ...npc.state, minds: withMindHold(npc.state.minds ?? [], hold) });
    return `${laidLine(npc.name, hold, now)}${known ? "" : ` They are tracked as "${npc.name}" from here; when a name is learned, send npc_state with revealedName.`}`;
  });
}

// Takes holds off one person: the rest stay, and whoever knows they were
// charmed feels a step worse of the party than they did before it. Said for
// the living only.
function release(npc: Npc, ended: readonly MindHold[]): string[] {
  if (!ended.length) {
    return [];
  }
  const fresh = getNpcById(npc.id) ?? npc;
  const over = new Set(ended.map((hold) => `${hold.byId}|${textKey(hold.spell)}`));
  const { minds, ...rest } = fresh.state;
  const left = (minds ?? []).filter((hold) => !over.has(`${hold.byId}|${textKey(hold.spell)}`));
  const found = fresh.state.condition === "dead" ? undefined : ended.find((hold) => hold.knows);
  setNpcState(fresh.id, { ...rest, ...(left.length ? { minds: left } : {}), ...(found ? { known: { by: found.by, spell: found.spell } } : {}) });
  const attitude = found ? colder(fresh.attitude) : fresh.attitude;
  if (attitude !== fresh.attitude) {
    setNpcAttitude(fresh.id, attitude, fresh.lastShiftTurn);
  }
  return fresh.state.condition === "dead" ? [] : ended.map((hold) => endedLine(fresh.name, hold, attitude));
}

const held = (campaignId: string) => listNpcs(campaignId).filter((npc) => npc.state.minds?.length);

// The clock moved on to `now`. `since`: the minutes are a turn's own, which
// what it has just laid is spared.
export function settleMindsByClock(campaignId: string, now: number, since?: string): string[] {
  return held(campaignId).flatMap((npc) => release(npc, (npc.state.minds ?? []).filter((hold) => hold.until !== null && hold.until <= now && !(since && hold.laid >= since))));
}

// The caster no longer holds the spell.
export function endMindsOfSpell(campaignId: string, casterId: string, spell: string): string[] {
  return held(campaignId).flatMap((npc) => release(npc, (npc.state.minds ?? []).filter((hold) => hold.byId === casterId && textKey(hold.spell) === textKey(spell))));
}

// Somebody shook them awake.
export function wakeMinds(npc: Npc): string[] {
  return release(npc, (npc.state.minds ?? []).filter((hold) => hold.kind === "asleep"));
}

// They came to harm. A sleeper wakes of it, and the dead are held by nothing.
export function endMindsByHarm(npc: Npc, dead = false): string[] {
  return release(npc, (npc.state.minds ?? []).filter((hold) => dead || hold.harmEnds || hold.kind === "asleep"));
}

// ---- a fight ----

// Their row in the fight that is on, or null.
export function fightRowOf(campaignId: string, npcId: string): { row: EncounterEnemy; withParty: boolean } | null {
  const encounter = getActiveEncounter(campaignId);
  const row = encounter ? listEnemies(encounter.id).find((enemy) => enemy.npcId === npcId && enemy.status === "alive") : undefined;
  return encounter && row ? { row, withParty: encounter.sides[row.id] === "party" } : null;
}

// What holds them while their row is on the board: the board's conditions say
// it, since a blow or a save there ends a charm, and a spell cast there lays
// one. A hold that shows as no condition (Calm Emotions) is as the record has it.
function mindsOnRow(npc: Npc, row: EncounterEnemy, now: number): MindHold[] {
  const meta = row.conditionMeta as ConditionMetaMap;
  const instances = (name: string) => row.conditions.filter((entry) => isConditionNamed(entry, name)).flatMap((entry) => instancesOf(meta[entry]));
  const kept = (npc.state.minds ?? []).filter((hold) => {
    const [shown] = mindConditions(hold, now).conditions;
    return !shown || instances(shown).some((instance) => instance.source === hold.byId && textKey(instance.spell ?? "") === textKey(hold.spell));
  });
  return ["charmed", "unconscious"].flatMap((name) => instances(name).map((instance) => ({ name, instance }))).reduce<MindHold[]>((holds, { name, instance }) => {
    const caster = instance.source ? getSheetById(instance.source) : null;
    if (!caster || !instance.spell || !instance.rounds || holds.some((hold) => hold.byId === caster.id && textKey(hold.spell) === textKey(instance.spell ?? ""))) {
      return holds;
    }
    const rule = name === "unconscious" ? { kind: "asleep" as const } : mindRuleFor(instance.spell, { condition: name, endsOnDamage: instance.endsOnDamage });
    return rule ? withMindHold(holds, holdOf(caster, { spell: instance.spell, rule, rounds: instance.rounds, slotLevel: instance.slotLevel }, now)) : holds;
  }, kept);
}

// What is on their mind now, in a fight or out of one.
export function mindsNow(campaignId: string, npc: Npc): MindHold[] {
  const now = getClock(campaignId).instant;
  const fighting = fightRowOf(campaignId, npc.id);
  return fighting ? mindsOnRow(npc, fighting.row, now) : (npc.state.minds ?? []).filter((hold) => hold.until === null || hold.until > now);
}

// Somebody under a spell takes the field under it.
export function layMindsOnRow(campaignId: string, row: EncounterEnemy): EncounterEnemy {
  const npc = row.npcId ? getNpcById(row.npcId) : null;
  const now = getClock(campaignId).instant;
  let conditions = row.conditions;
  let meta = { ...(row.conditionMeta as ConditionMetaMap) };
  for (const hold of npc?.state.minds ?? []) {
    const shown = mindConditions(hold, now);
    for (const name of shown.conditions.filter((each) => !immuneToCondition(row, each))) {
      const laid = addConditionInstance(conditions, meta, name, {
        ...(shown.rounds ? { rounds: shown.rounds } : {}),
        spell: hold.spell,
        source: hold.byId,
        ...(hold.slotLevel ? { slotLevel: hold.slotLevel } : {}),
        ...(hold.harmEnds || hold.kind === "asleep" ? { endsOnDamage: true } : {}),
      });
      conditions = laid.conditions;
      meta = laid.meta;
    }
  }
  return conditions === row.conditions ? row : (patchEnemyConditions(row.id, conditions, meta) ?? row);
}

// The fight is over: what it ended is ended on the record, and a charm laid in
// it goes on after it.
export function settleMindsAfterFight(campaign: Campaign, rows: readonly EncounterEnemy[]): string[] {
  const now = getClock(campaign.id).instant;
  return rows.flatMap((row) => {
    const npc = row.npcId ? getNpcById(row.npcId) : null;
    if (!npc) {
      return [];
    }
    if (row.status === "dead") {
      return endMindsByHarm(npc, true);
    }
    const stands = mindsOnRow(npc, row, now);
    const lines = release(npc, (npc.state.minds ?? []).filter((hold) => !stands.includes(hold)));
    const laid = stands.filter((hold) => !(npc.state.minds ?? []).includes(hold));
    if (laid.length) {
      const fresh = getNpcById(npc.id) ?? npc;
      setNpcState(npc.id, { ...fresh.state, minds: laid.reduce(withMindHold, fresh.state.minds ?? []) });
    }
    return lines;
  });
}

// ---- cures ----

// The holds another's magic can lift from them: a curse lifter ends a Geas,
// Greater Restoration any charm, and Dispel Magic whatever a spell laid (the
// stronger ones only on a check, which `beats` makes). SRD 5.1.
export function endMindsByMagic(npc: Npc, cure: string, slotLevel: number, beats: (spell: string, dc: number) => boolean): string[] {
  const key = textKey(cure);
  const holds = npc.state.minds ?? [];
  const lifted =
    key === textKey("Remove Curse")
      ? holds.filter((hold) => textKey(hold.spell) === textKey("Geas"))
      : key === textKey("Greater Restoration")
        ? holds.filter((hold) => hold.charms).slice(0, 1)
        : key === textKey("Dispel Magic")
          ? holds.filter((hold) => hold.slotLevel && (hold.slotLevel <= Math.max(3, slotLevel) || beats(hold.spell, 10 + hold.slotLevel)))
          : [];
  return release(npc, lifted);
}
