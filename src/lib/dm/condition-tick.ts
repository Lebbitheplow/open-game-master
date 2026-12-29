import { legendEnded } from "@/lib/dm/genre-b-post-apocalyptic-beast";
import { withWithstood } from "@/lib/dm/spell-withstood";
import { ccTurnStart } from "@/lib/dm/genre-cc-a-turns";
import { settleFrenzies } from "@/lib/dm/frenzy";
import { regainHitPoints } from "@/lib/dm/regain";
import { endRageBound } from "@/lib/dm/rage-bound";
import { settleFullThrottle } from "@/lib/dm/genre-b-steampunk-ends";
import { type Campaign } from "@/lib/db/campaigns";
import type { TurnBudget } from "@/lib/dm/action-budget";
import {
  getEncounter,
  getEnemy,
  listEnemies,
  orderEntryId,
  patchEnemyConditions,
  type Encounter,
} from "@/lib/db/encounters";
import { RAGING } from "@/lib/srd/class-resources";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { getSheetById, listSheets, patchSheet } from "@/lib/db/sheets";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { computeSheetDerived } from "@/lib/srd";
import { rollCharacterSave, rollEnemySave } from "@/lib/dm/forced-save";
import { conditionUsed, saveSaid } from "@/lib/roll-parts";
import { saveModFor } from "@/lib/bestiary/enemy-numbers";
import { endPetTurnStartHolds, tickPetConditions } from "@/lib/dm/pet-conditions";
import {
  ROUNDS_PER_MINUTE,
  effectiveMaxHp,
  endInstancesBoundTo,
  incapacitatedBy,
  instanceIdentity,
  instancesOf,
  likelierSave,
  removeConditionInstances,
  removeConditions,
  tickConditions,
  type ConditionMeta,
  type ConditionMetaMap,
} from "@/lib/dm/condition-logic";
import { tickConcentrationClocks } from "@/lib/dm/concentration-clock";
import { settleRunningOut } from "@/lib/dm/full-duration-settle";
import { settleDying, wakeStable } from "@/lib/dm/death";
import { deathSavesInMinutes, isDying } from "@/lib/dm/death-logic";
import { breakConcentration, endLethargicConcentration, lethargyMeta, withLethargy } from "@/lib/dm/concentration";
import { endConcentrationOnFadedSummons, endSpentConcentration } from "@/lib/dm/concentration-upkeep";
import { PRONE, STABLE_SOURCE, STABLE_WAKE_HOURS_MAX, UNCONSCIOUS, WITNESSED, downConditions, standAsTimePasses } from "@/lib/dm/vitals-logic";
import { freshDeathTrack } from "@/lib/dm/death-logic";
import { holdsFeature } from "@/lib/srd/trait-rules";
import { listEffects, tickEffectRound } from "@/lib/db/active-effects";
import { rollEffectSaves } from "@/lib/dm/effect-saves";
import { partyRegenerates } from "@/lib/dm/party-traits";
import { spellTurnStart } from "@/lib/dm/spell-aura";
import { zoneTurnStart } from "@/lib/dm/zone-triggers";
import { violetRayTurnStart } from "@/lib/dm/prismatic-violet";
import { authoredTurnStart } from "@/lib/dm/authored-turns";
import { readiedSpellOf } from "@/lib/dm/readied-spell";
import { finishCasting } from "@/lib/dm/long-casting";
import { CASTING, castingOf } from "@/lib/dm/long-casting-logic";
import { sweepSummons } from "@/lib/dm/summon-store";
import { textKey } from "@/lib/language/text-logic";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { listedAgainst, saveAgainst } from "@/lib/dm/roll-about";
import { spellSchoolFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { conditionEndLine } from "@/lib/dm/condition-end-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { markTurnEnded, saveHoldAtTurnEnd, type UnseenHold } from "@/lib/dm/unseen-save";
import { settleDoom } from "@/lib/dm/level-up-tracks";
import { DOOMED } from "@/lib/srd/level-up-logic";

// Condition upkeep: timed conditions count down and expire, save-ends
// conditions get their re-save rolled server-side (enemy saves from stat
// blocks, character saves from real sheet modifiers with a published dice
// card). Two clocks drive it. In combat, advancePointer calls
// tickEncounterConditions when the initiative order wraps, one round at a
// time, and startTurnConditions for the combatants whose turns are starting,
// which ends what lasted until then (Dodge, Shield). Outside combat the in-world clock calls tickClockConditions from
// advanceClock (src/lib/db/clock.ts) with the minutes that passed, so a
// poison that outlasted the fight, or was never in one, still wears off on
// the road or over a night's rest (issue #30). Must not import
// encounter-tools or enemy-damage (the imports point the other way, and the
// clock path would close a cycle through map-tools).

// The living enemy a condition instance names as its source
// (condition-logic.ts instanceIdentity: "spell|source").
function forcerOf(key: string) {
  const source = key.split("|")[1];
  const enemy = source ? getEnemy(source) : null;
  return enemy && enemy.status === "alive" ? enemy : null;
}

// What a passing of time leaves uncounted: the conditions (by sheet, lower-
// cased names) and the concentration (by caster) laid in the turn whose own
// automatic minutes these are, and the active effects made since it began
// (src/lib/dm/scene-time.ts). Time the story names counts everything.
export type ClockSpare = { conditions: ReadonlyMap<string, ReadonlySet<string>>; casters: ReadonlySet<string>; since: string };

export function tickEncounterConditions(campaign: Campaign, encounter: Encounter) {
  const lines: string[] = [];

  // Active effects count down with conditions, so an effect and a condition
  // applied in the same breath end in the same breath
  // (src/lib/dm/effects-logic.ts). One the party could not tell was there
  // ends as quietly as it began, and still counts as a change below: its end
  // can move an enemy's maximum on the tracker.
  // What belongs to a turn is counted there (startTurnConditions, and the
  // saves at endTurnSaves): an instance whose source is in the order counts
  // as that source's turn starts, and a holder in the order saves at the end
  // of its own turn. The wrap counts the rest: an instance with no source in
  // the fight, a holder the order does not hold. An active effect likewise,
  // by the turn it began on.
  const inOrder = new Set(encounter.order.map((entry) => orderEntryId(entry)));
  const expired = tickEffectRound(campaign.id, (anchor) => !anchor || !inOrder.has(anchor));
  for (const effect of expired) {
    if (effect.visible) {
      lines.push(`${effect.name} wears off.`);
    }
  }

  const outside: HolderTick = {
    counts: (source) => !source || !inOrder.has(source),
    saves: (holderId) => !inOrder.has(holderId),
  };
  // A spell held to its end leaves what it leaves before the count ends what
  // it holds (full-duration-settle.ts).
  lines.push(...settleRunningOut(campaign, 1, (casterId) => !inOrder.has(casterId)));
  tickEnemyConditions(campaign, encounter, 1, lines, outside);
  tickSheetConditions(campaign, 1, lines, { encounter, ...outside });
  rollEffectSaves(campaign, encounter, (holderId) => !inOrder.has(holderId), lines);
  lines.push(...tickConcentrationClocks(campaign, 1, (casterId) => !inOrder.has(casterId)));
  if (lines.length || expired.length) {
    endSpentConcentration(campaign, lines);
  }
  // A frenzy outliving its rage costs its level of exhaustion (frenzy.ts).
  lines.push(...settleFrenzies(campaign));
  // And what lasted until a rage now over (rage-bound.ts).
  lines.push(...endRageBound(campaign.id).lines);
  // Full Throttle that has ended burns its knight (genre-b-steampunk-ends.ts).
  lines.push(...settleFullThrottle(campaign));

  if (lines.length || expired.length) {
    publishPersisted(campaign.id, "encounter_updated", {
      encounter: activePublicEncounter(campaign.id),
    });
  }
  if (lines.length) {
    noteAtTable(campaign.id, lines);
  }
}

// In-world minutes passing with no encounter running. Minute-based active
// effects are already expired by advanceClock; enemies only exist inside
// encounters, so only the party's sheets tick. A save-ends condition gets
// one save per passage of time rather than one per elapsed round: ten
// minutes of walking is not a hundred saving throws, and one honest roll
// per stretch is how a human DM plays "you can try to shake it off again".
// Returns the death saves the stretch rolled, already shown to the table.
// `startedAt` is the in-world instant the stretch began (the clock has
// already moved to its end), which dates a death those saves bring.
// `spare`: what this stretch does not count down (ClockSpare).
export function tickClockConditions(campaign: Campaign, minutes: number, startedAt?: number, spare?: ClockSpare): string[] {
  const rounds = Math.floor(Math.max(0, minutes) * ROUNDS_PER_MINUTE);
  if (rounds <= 0) {
    return [];
  }
  // Death saves are not save-ends conditions: a dying creature rolls every
  // six seconds until the fall is settled, so a minute decides it. They go
  // first so a creature that turns stable spends the rest of the stretch
  // waiting out its 1d4 hours.
  const deathSaves = listSheets(campaign.id)
    .filter((sheet) => isDying(sheet))
    .flatMap((sheet) => settleDying(campaign, sheet.id, deathSavesInMinutes(minutes), null, startedAt));
  const lines: string[] = [];
  // How long each creature lies senseless into the stretch, read before the
  // stretch runs: one that wakes on its last round has had no time to get up.
  const downFor = new Map(listSheets(campaign.id).map((sheet) => [sheet.id, roundsSenseless(sheet)]));
  const counted = (casterId: string) => !spare?.casters.has(casterId);
  lines.push(...settleRunningOut(campaign, rounds, counted));
  tickSheetConditions(campaign, rounds, lines, { endTurnBound: true, spared: spare ? (sheetId) => spare.conditions.get(sheetId) : undefined });
  // Full Throttle that the stretch ended burns its knight (genre-b-steampunk-ends.ts).
  lines.push(...settleFullThrottle(campaign));
  rollEffectSaves(campaign, null, () => true, lines);
  // A concentration spell lasts no longer than its duration on the road
  // either (src/lib/dm/concentration-clock.ts).
  lines.push(...tickConcentrationClocks(campaign, rounds, counted));
  // A creature stabilized before the wait was kept on the sheet has no
  // timer to run out. Four hours in one stretch is the longest 1d4 asks for,
  // so that much time wakes it.
  if (minutes >= STABLE_WAKE_HOURS_MAX * 60) {
    for (const stale of listSheets(campaign.id)) {
      const sheet = getSheetById(stale.id) ?? stale;
      if (sheet.deathSaves?.stable && !stableWaitOf(sheet.conditionMeta)) {
        const woke = wakeStable(campaign, sheet.id);
        if (woke) {
          lines.push(woke);
        }
      }
    }
  }
  // Read after the stretch woke whom it woke: whoever it leaves awake and
  // able to move, with a round of it left to stand in, is no longer prone
  // (vitals-logic.ts standAsTimePasses).
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const stood = (downFor.get(sheet.id) ?? 0) < rounds ? standAsTimePasses(sheet) : null;
    if (stood) {
      patchSheetAudited(campaign.id, sheet.id, stood, {
        kind: "condition_clock",
        reason: "no longer prone as time passed",
        delta: { ended: [PRONE], added: [] },
      });
    }
  }
  if (lines.length) {
    endSpentConcentration(campaign, lines);
  }
  // Creatures whose spell ran out on the clock go (src/lib/dm/summon-store.ts),
  // and with the last of them the concentration that held them.
  const faded = sweepSummons(campaign);
  lines.push(...faded);
  if (faded.length) {
    endConcentrationOnFadedSummons(campaign, lines);
  }
  // A rage the clock ended: its frenzy costs the level of exhaustion, and
  // what lasted until the rage ended ends (frenzy.ts, rage-bound.ts), as at a
  // round's wrap.
  lines.push(...settleFrenzies(campaign));
  lines.push(...endRageBound(campaign.id).lines);
  if (lines.length) {
    noteAtTable(campaign.id, lines);
  }
  return deathSaves;
}

// The fight is over: what lasted until the start or the end of somebody's
// next turn (Dodge, Shield, a readied action, Haste's lethargy, a Guiding
// Bolt's mark) has no turn left to wait for, as on the clock
// (tickClockConditions). Left on the sheet it ran on until the clock next
// moved, and into the next fight: a hero who dodged in the last round was
// still dodging when an ambush came (audit 2026-11-13, T03).
export function endTurnBoundAtFightEnd(campaign: Campaign): void {
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (!sheet.conditions.length) {
      continue;
    }
    const tick = tickConditions(sheet.conditions, sheet.conditionMeta, 0, { endTurnBound: true, saves: false });
    if (!tick.expired.length && JSON.stringify(tick.meta) === JSON.stringify(sheet.conditionMeta)) {
      continue;
    }
    // A readied spell never released is lost, and its concentration with it
    // (readied-spell.ts), as when the turn it waited for starts.
    const lostSpell = tick.expired.some((name) => isConditionNamed(name, "readied")) ? readiedSpellOf(sheet)?.spell : undefined;
    if (lostSpell && textKey(sheet.concentratingOn ?? "") === textKey(lostSpell)) {
      breakConcentration(campaign, null, sheet.id, "the readied spell was never released");
    }
    patchSheetAudited(campaign.id, sheet.id, { conditions: tick.conditions, conditionMeta: tick.meta }, {
      kind: "condition_clock",
      reason: tick.expired.length ? `no longer ${tick.expired.join(" or ")} as the fight ends` : "a hold that lasted until a turn ended with the fight",
      delta: { ended: tick.expired, added: [] },
    });
  }
  // The pets' too, which wait on their owners' turns (pet-conditions.ts).
  tickPetConditions(campaign, 0, [], { endTurnBound: true, saves: () => false });
}

// The fight is over and no foe is left to strike: a rage ends as it does
// when a barbarian's turn passes with no attack made and no damage taken (SRD
// 5.1, Rage), which the next six seconds are. Left on the sheet it ran until
// the clock next moved: a barbarian raged through a search, a rite and a
// talk, and broke an object with the rage's bonus (arc run 2026-12-26, #15).
// Persistent Rage (barbarian 15) keeps its minute, which the clock ends.
export function endRagesAtFightEnd(campaign: Campaign): void {
  const lines: string[] = [];
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const ragingAs = sheet.conditions.find((entry) => entry.toLowerCase() === RAGING);
    if (!ragingAs || holdsFeature(sheet, "Persistent Rage")) {
      continue;
    }
    const cleared = removeConditions(sheet.conditions, sheet.conditionMeta, [ragingAs]);
    patchSheetAudited(campaign.id, sheet.id, { conditions: cleared.conditions, conditionMeta: cleared.meta }, {
      kind: "clear_condition",
      reason: "the fight ended with no foe left to strike",
      delta: { condition: ragingAs },
    });
    lines.push(`${sheet.name}'s rage ends: the fight is over.`);
  }
  if (lines.length) {
    // What lasted until the rage ended ends with it (rage-bound.ts).
    lines.push(...endRageBound(campaign.id).lines);
    noteAtTable(campaign.id, lines);
  }
}

// The rounds a creature stays senseless from now: none awake, its
// unconscious's own count (a stable creature's 1d4 hours, a Sleep spell's
// minute), the longest 1d4 hours for a stable creature with no count kept,
// and no end for any other.
function roundsSenseless(sheet: { conditions: string[]; conditionMeta: unknown; deathSaves?: { stable?: boolean } | null }): number {
  if (!sheet.conditions.some((entry) => isConditionNamed(entry, UNCONSCIOUS))) {
    return 0;
  }
  const counted = (sheet.conditionMeta as ConditionMetaMap | undefined)?.[UNCONSCIOUS]?.rounds;
  if (typeof counted === "number") {
    return counted;
  }
  return sheet.deathSaves?.stable ? STABLE_WAKE_HOURS_MAX * 60 * ROUNDS_PER_MINUTE : Number.POSITIVE_INFINITY;
}

// Whether this sheet's unconscious is the wait of a stabilized creature.
function stableWaitOf(meta: ConditionMetaMap | undefined): boolean {
  return (meta as ConditionMetaMap | undefined)?.[UNCONSCIOUS]?.source === STABLE_SOURCE;
}

// The turns of these combatants are starting: whatever lasted "until the
// start of their next turn" ends now. advancePointer calls this with every
// combatant the pointer reached or walked past, since an enemy's turn is
// taken inside the DM turn that follows the move. Quiet on purpose: a Dodge
// ending is not news, and the sheet update carries it to the table.
export function startTurnConditions(
  campaign: Campaign,
  encounter: Encounter,
  combatantIds: string[],
  // The turn that is ending, as the pointer held it before it moved on.
  // advancePointer passes it; a caller that does not leaves the stored row
  // to be read, which holds it until the pointer's save. Null where no turn
  // ended: the first turns of a fight (turns-begin.ts beginFirstTurns).
  endedTurn?: { budget: TurnBudget | null } | null,
  // The character the pointer landed on while enemies it walked past still
  // take their turns (src/lib/dm/held-turn.ts): what lasts until the start
  // of their turn holds until those enemies have acted.
  held: string[] = [],
): { lostTurns: string[] } {
  if (!combatantIds.length) {
    return { lostTurns: [] };
  }
  if (endedTurn !== null) {
    endTurnRage(campaign, encounter, combatantIds[0], endedTurn);
  }
  startTurnFeatures(campaign, combatantIds);
  partyRegenerates(campaign, combatantIds.filter((id) => !held.includes(id)));
  let enemiesChanged = endTurnStartHolds(campaign, encounter.id, new Set(combatantIds.filter((id) => !held.includes(id))));
  // A count that belongs to these turns runs down now: "for 1 minute" from
  // a caster's (or a monster's) turn ends ten of its turns later, where it
  // began (SRD 5.1); a concentration spell's clock with them. The turns
  // walked past start before the one landed on, so theirs count first, and an
  // enemy among them that cannot act as its turn comes has lost that turn
  // (audit 2026-11-13, T04): counted together, "stunned for 1 round" from the
  // character landed on ran out as that character's turn began, before the
  // enemy walked past it had played the turn it was meant to cost, and the
  // enemy acted. A held landing (held-turn.ts) counts once its turn begins.
  const landing = combatantIds[combatantIds.length - 1];
  const before = combatantIds.slice(0, -1);
  enemiesChanged = countTurnStarts(campaign, encounter, before) || enemiesChanged;
  const lostTurns = listEnemies(encounter.id)
    .filter((enemy) => before.includes(enemy.id) && enemy.status === "alive" && incapacitatedBy(enemy.conditions))
    .map((enemy) => enemy.id);
  if (!held.includes(landing)) {
    enemiesChanged = countTurnStarts(campaign, encounter, [landing]) || enemiesChanged;
  }
  // Running spells act at the start of a turn: Spirit Guardians around its
  // caster, Phantasmal Killer's dread, Heroism's temporary hit points
  // (src/lib/dm/spell-aura.ts).
  // With them, the authored subclass features' (Elder Champion, Aura of Conquest, Dread Lord): authored-hooks.ts.
  const spellLines = [...spellTurnStart(campaign, encounter, combatantIds), ...authoredTurnStart(campaign, encounter, combatantIds)];
  // The spell areas on the board: those that ran out go, the rest strike (zone-triggers.ts).
  spellLines.push(...zoneTurnStart(campaign, encounter, combatantIds));
  // The vermin lord's swarms and the grave knight's garden (genre-cc-a-turns.ts).
  spellLines.push(...ccTurnStart(campaign, encounter, combatantIds));
  // Prismatic Spray's violet ray asks its WIS save as the caster's turn starts (prismatic.ts).
  spellLines.push(...violetRayTurnStart(campaign, combatantIds));
  if (enemiesChanged || spellLines.length) {
    publishPersisted(campaign.id, "encounter_updated", {
      encounter: activePublicEncounter(campaign.id),
    });
  }
  if (spellLines.length) {
    noteAtTable(campaign.id, spellLines);
  }
  return { lostTurns };
}

// The counts that belong to these combatants' turns run down a round: the
// conditions they are the source of (or whose count began on their turn),
// their concentration clocks, and the active effects begun on their turns.
// Returns whether anything changed. Exported for the held turn that begins
// later (held-turn.ts startHeldTurn).
export function countTurnStarts(campaign: Campaign, encounter: Encounter, ids: string[]): boolean {
  if (!ids.length) {
    return false;
  }
  const starting = new Set(ids);
  const counted: string[] = [];
  const ownTurn: HolderTick = { counts: (source) => Boolean(source && starting.has(source)), saves: () => false };
  // Settled before the conditions count: a banished fiend or a creature
  // held by Flesh to Stone, its own minute run out first, was gone from the
  // spell when the clock asked what it held (full-duration-settle.ts).
  counted.push(...settleRunningOut(campaign, 1, (casterId) => starting.has(casterId)));
  tickEnemyConditions(campaign, encounter, 1, counted, ownTurn);
  tickSheetConditions(campaign, 1, counted, { encounter, ...ownTurn });
  counted.push(...tickConcentrationClocks(campaign, 1, (casterId) => starting.has(casterId)));
  // An active effect begun on one of these turns counts its round now: "for
  // 1 round" from a turn lasts until that turn comes again, not to the wrap.
  const worn = tickEffectRound(campaign.id, (anchor) => Boolean(anchor && starting.has(anchor)));
  counted.push(...worn.filter((effect) => effect.visible).map((effect) => `${effect.name} wears off.`));
  if (counted.length) {
    endSpentConcentration(campaign, counted);
    noteAtTable(campaign.id, counted);
  }
  return counted.length > 0 || worn.length > 0;
}

// Whatever lasted "until the start of the next turn" of these combatants
// ends: on the creatures' rows and on the sheets (Dodge, Shield, a
// protector's Protection). Returns whether a creature's row changed.
export function endTurnStartHolds(campaign: Campaign, encounterId: string, starting: Set<string>): boolean {
  if (!starting.size) {
    return false;
  }
  let enemiesChanged = false;
  for (const enemy of listEnemies(encounterId)) {
    const ended = endInstancesBoundTo(enemy.conditions, enemy.conditionMeta as ConditionMetaMap, starting);
    if (ended.changed) {
      patchEnemyConditions(enemy.id, ended.conditions, ended.meta);
      enemiesChanged = true;
    }
  }
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    const ended = endInstancesBoundTo(sheet.conditions, sheet.conditionMeta as ConditionMetaMap, starting);
    const ending = ended.ended;
    if (!ended.changed) {
      continue;
    }
    // A readied spell never released is lost, and the concentration that
    // held it ends with it (src/lib/dm/readied-spell.ts).
    const lostSpell = ending.some((name) => name.toLowerCase() === "readied")
      ? readiedSpellOf(sheet)?.spell
      : undefined;
    if (lostSpell && textKey(sheet.concentratingOn ?? "") === textKey(lostSpell)) {
      breakConcentration(campaign, null, sheet.id, "the readied spell was never released");
    }
    // Audited, as everything the pointer writes to a sheet is: the turn that
    // moved it gives back what it ended when it is reverted (issue #622).
    patchSheetAudited(campaign.id, sheet.id, { conditions: ended.conditions, conditionMeta: ended.meta }, {
      kind: "condition_clock",
      reason: ending.length ? `no longer ${ending.join(" or ")} as their turn starts` : "a hold that lasted until their turn ended",
      delta: { ended: ending, added: [] },
    });
  }
  endPetTurnStartHolds(campaign, starting);
  return enemiesChanged;
}

// What a character's features do at the start of their turn. Survivor
// (Champion 18): at or under half their hit points and above 0, they regain
// 5 + their Constitution modifier.
function startTurnFeatures(campaign: Campaign, combatantIds: string[]) {
  const lines: string[] = [];
  for (const id of combatantIds) {
    const sheet = getSheetById(id);
    if (!sheet || sheet.deathSaves?.dead || !holdsFeature(sheet, "survivor")) {
      continue;
    }
    const max = effectiveMaxHp(sheet);
    if (sheet.currentHp <= 0 || sheet.currentHp > Math.floor(max / 2)) {
      continue;
    }
    // Through the healing door (regain.ts), which bars what may not regain.
    const regained = regainHitPoints(campaign, null, sheet, Math.max(0, 5 + computeSheetDerived(sheet).abilityMods.con), "Survivor, as their turn starts");
    if (regained > 0) {
      lines.push(`${sheet.name} regains ${regained} hit points (Survivor).`);
    }
  }
  if (lines.length) {
    noteAtTable(campaign.id, lines);
  }
}

// A rage ends early when the barbarian's turn ends and they have neither
// attacked a hostile creature since their last turn nor taken damage since
// then (SRD 5.1, Rage). Persistent Rage (barbarian 15) lifts that.
//
// The turn that just ended belongs to the combatant before the first one
// starting. What they did with it is on the turn budget, which the pointer
// clears in memory as it moves and saves afterwards, so the stored row still
// holds the budget of the turn that ended: it is read from there. No budget
// of theirs means nothing was spent, an attack least of all.
function endTurnRage(
  campaign: Campaign,
  encounter: Encounter,
  firstStarting: string,
  endedTurn?: { budget: TurnBudget | null },
) {
  const place = encounter.order.findIndex((entry) => orderEntryId(entry) === firstStarting);
  if (place < 0 || encounter.order.length < 2) {
    return;
  }
  const ended = encounter.order[(place - 1 + encounter.order.length) % encounter.order.length];
  if (ended.kind !== "pc") {
    return;
  }
  const sheet = getSheetById(ended.characterId);
  const ragingAs = sheet?.conditions.find((entry) => entry.toLowerCase() === RAGING);
  if (!sheet || !ragingAs) {
    return;
  }
  if (holdsFeature(sheet, "Persistent Rage")) {
    return;
  }
  const meta = sheet.conditionMeta as ConditionMetaMap;
  const budget = endedTurn ? endedTurn.budget : (getEncounter(encounter.id)?.turnBudget ?? null);
  const attacked = budget !== null && budget.ownerId === sheet.id && budget.attacksMade > 0;
  if (attacked || meta[ragingAs]?.stoked) {
    // Fed this turn: the count starts again for the next one.
    if (meta[ragingAs]?.stoked) {
      const rest = { ...meta[ragingAs] };
      delete rest.stoked;
      patchSheetAudited(campaign.id, sheet.id, { conditionMeta: { ...meta, [ragingAs]: rest } }, {
        kind: "condition_clock",
        reason: "their rage was fed this turn",
        delta: { ended: [], added: [] },
      });
    }
    return;
  }
  const cleared = removeConditions(sheet.conditions, sheet.conditionMeta, [ragingAs]);
  patchSheetAudited(campaign.id, sheet.id, { conditions: cleared.conditions, conditionMeta: cleared.meta }, {
    kind: "clear_condition",
    reason: "their turn passed with no attack made and no damage taken",
    delta: { condition: ragingAs },
  });
  noteAtTable(campaign.id, [
    `${sheet.name}'s rage ends: their turn passed with no attack made and no damage taken.`,
  ]);
}

// Which instances a tick counts and which holders save in it (tickConditions).
type HolderTick = {
  counts?: (source: string | undefined) => boolean;
  saves?: (holderId: string) => boolean;
  // Only these holders are looked at.
  only?: Set<string>;
  // Of the saves due, the ones rolled now, by holdKey (endTurnSaves).
  due?: (holderId: string, key: string) => boolean;
};

// One hold a creature can save against at the end of its turn: a save-ends
// instance of a condition (its source's identity and DC, as the save that
// ends it matches them), or an active effect's save by the effect's id.
function holdKey(holderId: string, name: string, key: string, dc: number): string {
  return `${holderId}|${name}|${key}|${dc}`;
}

function effectHoldKey(holderId: string, effectId: string): string {
  return `${holderId}|effect|${effectId}`;
}

// What holds these enemies as their turns begin, by holdKey. The pointer
// walks past an enemy and its turn is played in the DM turn after; the save
// it makes as that turn ends comes at the next move, by which time the
// character who went next may have laid a new hold on it (Hold Person). That
// hold had no turn of the creature's under it, so it is not saved against
// until the end of the creature's next turn (SRD 5.1, Hold Person: "at the
// end of each of its turns"). advancePointer keeps this list as it walks
// past them, held-turn.ts reads it again once their turns are known to be
// over (what was laid during one counts), and endTurnSaves takes it at the
// next move.
export function turnHoldKeys(campaign: Campaign, encounterId: string, enemyIds: string[]): string[] {
  const holders = new Set(enemyIds);
  const keys: string[] = [];
  for (const enemy of listEnemies(encounterId)) {
    if (!holders.has(enemy.id)) {
      continue;
    }
    for (const name of enemy.conditions) {
      for (const instance of instancesOf((enemy.conditionMeta as ConditionMetaMap)[name])) {
        if (instance.saveEnds) {
          keys.push(holdKey(enemy.id, name, instanceIdentity(instance), instance.saveEnds.dc));
        }
      }
    }
  }
  for (const effect of listEffects(campaign.id)) {
    if (effect.targetKind === "enemy" && holders.has(effect.targetId) && effect.saveAbility && effect.saveDc) {
      keys.push(effectHoldKey(effect.targetId, effect.id));
    }
  }
  return keys;
}

// The enemies the last move walked past that will save against a hold as
// the pointer next moves (endTurnSaves): those holding one their turn ended
// under (walkedHolds), any one on a row written before that list. For a watch
// stop before the move (src/lib/dm/turn-hold.ts).
export function walkedEnemiesHeld(campaign: Campaign, encounter: Encounter): string[] {
  const walked = encounter.legendary.walked ?? [];
  const recorded = encounter.legendary.walkedHolds ? new Set(encounter.legendary.walkedHolds) : null;
  return walked.filter((id) => turnHoldKeys(campaign, encounter.id, [id]).some((hold) => !recorded || recorded.has(hold)));
}

// A hold saved against only far from its source (Dreadful Aspect) or only out
// of its sight (Fear: "If the creature ends its turn in a location where it
// doesn't have line of sight to you, the creature can make a Wisdom saving
// throw"): unseen-save.ts, the one rule a pet's clock reads too.
function heldClose(encounter: Encounter | undefined, holderId: string, instance: ConditionMeta | undefined): UnseenHold {
  return encounter ? saveHoldAtTurnEnd(encounter.id, holderId, instance) : null;
}

function tickEnemyConditions(campaign: Campaign, encounter: Encounter, by: number, lines: string[], options: HolderTick = {}) {
  const lethargic: string[] = [];
  for (const enemy of listEnemies(encounter.id)) {
    if (enemy.status !== "alive" || !enemy.conditions.length || (options.only && !options.only.has(enemy.id))) {
      continue;
    }
    const tick = tickConditions(enemy.conditions, enemy.conditionMeta, by, {
      counts: options.counts,
      saves: options.saves ? options.saves(enemy.id) : true,
    });
    let conditions = tick.conditions;
    let meta = tick.meta;
    for (const name of tick.expired) {
      lines.push(conditionEndLine(enemy.displayName, name, (enemy.conditionMeta as ConditionMetaMap | undefined)?.[name]));
    }
    // Haste running out costs an enemy its next turn as it costs a character
    // (tickSheetConditions below). This clock only runs at the round wrap.
    const hastedAs = tick.expired.find((name) => name.toLowerCase() === "hasted");
    if (hastedAs) {
      ({ conditions, meta } = withLethargy(conditions, meta, lethargyMeta(enemy.id)));
      lines.push(`${enemy.displayName} is overcome by lethargy as Haste ends and loses its next turn.`);
      lethargic.push(enemy.id);
    }
    // One effect, one save, as a character's below: conditions one source laid
    // together with the same save (the Stone Rune's charm, incapacitation and
    // stupor) end together on one roll. A hold with no source is its own.
    const effectSaves = new Map<string, boolean>();
    for (const listed of tick.savesDue) {
      if (!conditions.includes(listed.name) || (options.due && !options.due(enemy.id, holdKey(enemy.id, listed.name, listed.key, listed.dc)))) {
        continue;
      }
      const effect = listed.key === "|" ? null : `${listed.key}|${listed.ability}|${listed.dc}`;
      const settled = effect ? effectSaves.get(effect) : undefined;
      if (settled !== undefined) {
        if (settled) {
          const removed = removeConditionInstances(conditions, meta, listed.name, (instance) => instanceIdentity(instance) === listed.key && instance.saveEnds?.dc === listed.dc);
          conditions = removed.conditions;
          meta = removed.meta;
          lines.push(`${enemy.displayName} is no longer ${listed.name}: the same save ended it.`);
        }
        continue;
      }
      // A hold that lets the creature pick its save (Nature's Wrath) takes the
      // one it is likelier to pass now, as it stands (restrained: not Dexterity).
      const due = listed.or ? { ...listed, ability: likelierSave(conditions, listed.ability, listed.or, listed.dc, (each) => saveModFor(enemy.stats, each)) } : listed;
      // Each source's hold asks its own save; this is one of them.
      const holds = (instance: ConditionMeta) => instanceIdentity(instance) === due.key && instance.saveEnds?.dc === due.dc;
      const instance = instancesOf((meta as ConditionMetaMap)[due.name]).find(holds);
      const held = instance ? heldClose(encounter, enemy.id, instance) : "held";
      if (held === "first") {
        meta = markTurnEnded(meta, due.name, holds);
      }
      if (!instance || held) {
        continue;
      }
      // The creature's full save (src/lib/dm/forced-save.ts), as the first
      // one was: its conditions (restrained is DEX disadvantage), a spell a
      // character left on it (Bane's d4), lasting effects, and Magic
      // Resistance against a spell's hold.
      const outcome = rollEnemySave(
        campaign.id,
        { ...enemy, conditions, conditionMeta: meta },
        due.ability,
        due.dc,
        {
          magical: Boolean(instance.spell) || instance.magical === true,
          // A creature with Legendary Resistance spends one to end what binds
          // it, as it would against the first save (src/lib/dm/legendary-tools.ts).
          resist: true,
          against: due.name,
          // On the record like every roll, for the DM's eyes (enemy saves are
          // rolled silently at the table).
          record: { save: saveSaid("end", conditionUsed(due.name)) },
        },
      );
      const shown = outcome.total === null ? "an automatic failure" : String(outcome.total);
      if (effect) {
        effectSaves.set(effect, outcome.success);
      }
      if (outcome.success) {
        const removed = removeConditionInstances(conditions, meta, due.name, holds);
        ({ conditions, meta } = withWithstood(campaign, removed.conditions, removed.meta, instance));
        lines.push(
          removed.ended
            ? `${enemy.displayName} shakes off ${due.name} (${due.ability.toUpperCase()} save ${shown} vs DC ${due.dc}).`
            : `${enemy.displayName} throws off one hold of ${due.name} (${due.ability.toUpperCase()} save ${shown} vs DC ${due.dc}); another still holds it.`,
        );
      } else {
        lines.push(
          `${enemy.displayName} stays ${due.name} (${due.ability.toUpperCase()} save ${shown} vs DC ${due.dc}).`,
        );
      }
    }
    if (
      conditions.length !== enemy.conditions.length ||
      JSON.stringify(meta) !== JSON.stringify(enemy.conditionMeta)
    ) {
      patchEnemyConditions(enemy.id, conditions, meta);
    }
  }
  // Once every row is written: the lethargy incapacitates (endLethargicConcentration).
  lines.push(...endLethargicConcentration(campaign, [], lethargic));
}

function tickSheetConditions(
  campaign: Campaign,
  by: number,
  lines: string[],
  // `encounter` is the fight being ticked; the clock path has none.
  // `spared`: the conditions of a sheet, by lower-cased name, this tick
  // leaves as they are (ClockSpare).
  options?: { endTurnBound?: boolean; encounter?: Encounter; spared?: (sheetId: string) => ReadonlySet<string> | undefined } & HolderTick,
) {
  for (const stale of listSheets(campaign.id)) {
    const sheet = getSheetById(stale.id) ?? stale;
    if (!sheet.conditions.length || !Object.keys(sheet.conditionMeta).length || (options?.only && !options.only.has(sheet.id))) {
      continue;
    }
    const spared = options?.spared?.(sheet.id);
    const left = spared?.size ? sheet.conditions.filter((name) => spared.has(name.toLowerCase())) : [];
    const tick = tickConditions(left.length ? sheet.conditions.filter((name) => !left.includes(name)) : sheet.conditions, sheet.conditionMeta, by, {
      endTurnBound: options?.endTurnBound,
      counts: options?.counts,
      saves: options?.saves ? options.saves(sheet.id) : true,
    });
    let conditions = left.length ? [...tick.conditions, ...left] : tick.conditions;
    let meta = left.length
      ? { ...tick.meta, ...Object.fromEntries(left.flatMap((name) => ((sheet.conditionMeta as ConditionMetaMap)[name] ? [[name, (sheet.conditionMeta as ConditionMetaMap)[name]]] : []))) }
      : tick.meta;
    // SRD 5.1, Haste: when the spell ends, however it ends, the target cannot
    // move or take actions until after its next turn. A broken concentration
    // applies it in concentration.ts; running out applies it here. Time that
    // went on past the end (a long stretch on the clock) has already used up
    // the lethargy's one round.
    const hastedAs = tick.expired.find((name) => name.toLowerCase() === "hasted");
    const hasteLeft = hastedAs
      ? ((sheet.conditionMeta as ConditionMetaMap)[hastedAs]?.rounds ?? by)
      : 0;
    if (hastedAs && by - hasteLeft < 1) {
      // In a fight the lethargy holds through the creature's next turn and
      // ends with it; on the clock it is the one round of six seconds.
      ({ conditions, meta } = withLethargy(conditions, meta, options?.encounter ? lethargyMeta(sheet.id) : { rounds: 1, source: "haste" }));
      lines.push(`${sheet.name} is overcome by lethargy as Haste ends and loses their next turn.`);
    }
    // The wait of a stabilized creature ran out: it regains its hit point
    // and wakes, which writes the conditions itself.
    if (tick.expired.includes(UNCONSCIOUS) && stableWaitOf(sheet.conditionMeta)) {
      const woke = wakeStable(campaign, sheet.id);
      if (woke) {
        lines.push(woke);
        tick.expired.splice(tick.expired.indexOf(UNCONSCIOUS), 1);
      }
    }
    // A spell of a minute or more whose rounds have run out, as its caster's
    // turn starts: it takes effect now (long-casting.ts), once the tick is
    // written below.
    const finishing = tick.expired.some((name) => name.toLowerCase() === CASTING) ? castingOf(sheet) : null;
    // Witnessed's minute ran out at 0 hit points: the road warrior falls,
    // unconscious and dying (vitals-logic.ts WITNESSED).
    const fallsNow = tick.expired.some((name) => name.toLowerCase() === WITNESSED) && sheet.currentHp <= 0 && !sheet.deathSaves?.dead;
    if (fallsNow) {
      ({ conditions, conditionMeta: meta } = downConditions({ conditions, conditionMeta: meta }));
      patchSheet(sheet.id, { deathSaves: freshDeathTrack() });
      lines.push(`${sheet.name}'s Witnessed minute ends at 0 hit points: they fall unconscious and are dying.`);
    }
    // Legend of the Pack's minute ran out: the beast's doubled hit points go.
    const shrunk = legendEnded(campaign, sheet, tick.expired);
    if (shrunk) {
      lines.push(shrunk);
    }
    for (const name of tick.expired) {
      if ((finishing && name.toLowerCase() === CASTING) || name === DOOMED) {
        continue;
      }
      lines.push(conditionEndLine(sheet.name, name, (sheet.conditionMeta as ConditionMetaMap | undefined)?.[name]));
    }
    // One effect, one save: conditions one source laid together with the
    // same save to end them (Crawler Mucus's poison and its paralysis) end
    // together on one roll, "ending the effect on itself on a success" (SRD
    // 5.1 Poisons; issue #570, EQP-15). A hold with no source is its own.
    const effectSaves = new Map<string, boolean>();
    const effectOf = (due: (typeof tick.savesDue)[number]) => (due.key === "|" ? null : `${due.key}|${due.ability}|${due.dc}`);
    for (const listed of tick.savesDue) {
      if (!conditions.includes(listed.name) || (options?.due && !options.due(sheet.id, holdKey(sheet.id, listed.name, listed.key, listed.dc)))) {
        continue;
      }
      // A hold that lets the character pick its save (Nature's Wrath).
      const due = listed.or ? { ...listed, ability: likelierSave(conditions, listed.ability, listed.or, listed.dc, (each) => computeSheetDerived(sheet).saves[each]) } : listed;
      const holds = (instance: ConditionMeta) => instanceIdentity(instance) === due.key && instance.saveEnds?.dc === due.dc;
      const holding = instancesOf((meta as ConditionMetaMap)[due.name]).find(holds);
      const held = heldClose(options?.encounter, sheet.id, holding);
      if (held === "first") {
        meta = markTurnEnded(meta, due.name, holds);
      }
      if (held) {
        continue;
      }
      const effect = effectOf(listed);
      const settled = effect ? effectSaves.get(effect) : undefined;
      if (settled !== undefined) {
        if (settled) {
          const removed = removeConditionInstances(conditions, meta, due.name, (instance) => instanceIdentity(instance) === due.key && instance.saveEnds?.dc === due.dc);
          conditions = removed.conditions;
          meta = removed.meta;
          lines.push(`${sheet.name} is no longer ${due.name}: the same save ended it.`);
        }
        continue;
      }
      // The save every other save is (src/lib/dm/forced-save.ts): a
      // paladin's aura, Bless and Bane, exhaustion, lasting effects, a held
      // die, a halfling's Lucky, and the traits keyed to what it resists
      // (Brave against fear, Fey Ancestry against charm).
      const heldBefore = new Set(getSheetById(sheet.id)?.conditions ?? sheet.conditions);
      // A spell's hold is a save against that spell, as its first save was
      // (cast-at-player.ts): Gnome Cunning, Magic Resistance and a Mantle of
      // Spell Resistance answer it, and so do the traits keyed to the
      // caster's type and the spell's school. An enemy's repeat save was
      // told so; a character's was not, so those traits helped with the
      // first save against Hold Person and none after (finding K06).
      const forcer = forcerOf(due.key);
      const save = rollCharacterSave(
        campaign,
        null,
        getSheetById(sheet.id) ?? sheet,
        due.ability,
        due.dc,
        saveSaid("end", conditionUsed(due.name)),
        holding?.spell
          ? saveAgainst({ condition: due.name, magical: true, spellBy: forcer?.stats?.type, school: spellSchoolFor(holding.spell, spellAuthorsFor(campaign)) })
          : { against: listedAgainst(due.name) },
        // The creature whose effect it is (its source), which forced it.
        forcer,
      );
      // A carrier the save spent (an inspiration die) is gone from the
      // stored sheet; the conditions this tick writes back must not restore it.
      const heldAfter = new Set(getSheetById(sheet.id)?.conditions ?? []);
      const spent = [...heldBefore].filter((name) => !heldAfter.has(name));
      if (spent.length) {
        const cleared = removeConditions(conditions, meta, spent);
        conditions = cleared.conditions;
        meta = cleared.meta;
      }
      const shown = save.total ?? "failed";
      if (effect) {
        effectSaves.set(effect, save.success);
      }
      if (save.success) {
        // This source's hold goes; another source's keeps the condition.
        const removed = removeConditionInstances(
          conditions,
          meta,
          due.name,
          (instance) => instanceIdentity(instance) === due.key && instance.saveEnds?.dc === due.dc,
        );
        ({ conditions, meta } = withWithstood(campaign, removed.conditions, removed.meta, holding));
        lines.push(
          removed.ended
            ? `${sheet.name} shakes off ${due.name} (${due.ability.toUpperCase()} save ${shown} vs DC ${due.dc}).`
            : `${sheet.name} throws off one hold of ${due.name} (${due.ability.toUpperCase()} save ${shown} vs DC ${due.dc}); another still holds it.`,
        );
      } else {
        lines.push(
          `${sheet.name} stays ${due.name} (${due.ability.toUpperCase()} save ${shown} vs DC ${due.dc}).`,
        );
      }
    }
    if (
      conditions.length !== sheet.conditions.length ||
      JSON.stringify(meta) !== JSON.stringify(sheet.conditionMeta)
    ) {
      // Polymorph's duration running out reverts the transformation with
      // the condition.
      const polymorphEnded =
        sheet.wildShape?.kind === "polymorph" &&
        sheet.conditions.some((name) => name.toLowerCase() === "polymorphed") &&
        !conditions.some((name) => name.toLowerCase() === "polymorphed");
      if (polymorphEnded) {
        lines.push(`${sheet.name} reverts to their own body as the polymorph ends.`);
      }
      const patch = {
        conditions,
        conditionMeta: meta,
        ...(polymorphEnded ? { wildShape: null } : {}),
      };
      // Audited, on the clock and in a fight alike: the turn that moved the
      // clock or the initiative pointer takes back what the time ended, the
      // saves that shook a condition off and the counts it ran down
      // (issue #622). The event log folds the bare counts into one line.
      const ended = sheet.conditions.filter((name) => !conditions.includes(name));
      const when = options?.encounter ? "" : " as time passed";
      patchSheetAudited(campaign.id, sheet.id, patch, {
        kind: "condition_clock",
        reason: ended.length ? `no longer ${ended.join(" or ")}${when}` : "time counted down on their conditions",
        delta: { ended, added: conditions.filter((name) => !sheet.conditions.includes(name)) },
      });
    }
    // The lethargy incapacitates, and that ends their own concentration
    // (endLethargicConcentration), once this tick is written.
    if (hastedAs && by - hasteLeft < 1) {
      lines.push(...endLethargicConcentration(campaign, [sheet.id]));
    }
    // A doom's hours running out is the death it promised, once this tick is
    // written (level-up-tracks.ts).
    const met = tick.expired.includes(DOOMED) ? settleDoom(campaign, null, sheet.id) : null;
    if (met) {
      lines.push(met);
    }
    const finished = finishing ? finishCasting(campaign, sheet.id, finishing, Boolean(options?.encounter)) : null;
    if (finished) {
      lines.push(finished);
    }
  }
  // The pets beside them, whose turn is their owner's (pet-conditions.ts):
  // the same counts, and their saves as their owner's turn ends. Before, a
  // condition on a pet had no clock at all.
  tickPetConditions(campaign, by, lines, {
    encounterId: options?.encounter?.id,
    endTurnBound: options?.endTurnBound,
    counts: options?.counts,
    saves: options?.saves,
    only: options?.only,
    due: options?.due ? (ownerId, name, key, dc) => options.due!(ownerId, holdKey(ownerId, name, key, dc)) : undefined,
  });
}

// These combatants' turns have ended: each makes the saves its save-ends
// conditions grant "at the end of each of its turns" (SRD 5.1, Hold Person),
// one per source holding it. advancePointer calls this as the pointer moves:
// for the character whose turn it was, the ones it walked past, and the
// enemies whose turns the DM turn since the last move has taken.
// `heldAtStart`: for those enemies, what held them as their turns began
// (turnHoldKeys); a hold laid on one of them since saves at a later turn's end.
export function endTurnSaves(
  campaign: Campaign,
  encounter: Encounter,
  holderIds: string[],
  heldAtStart?: { holders: string[]; keys: string[] },
) {
  if (!holderIds.length) {
    return;
  }
  const ending = new Set(holderIds);
  const lines: string[] = [];
  const startedUnder = heldAtStart ? new Set(heldAtStart.keys) : null;
  const checked = new Set(heldAtStart?.holders ?? []);
  const due = (holderId: string, key: string) => !startedUnder || !checked.has(holderId) || startedUnder.has(key);
  const ownSave: HolderTick = { counts: () => false, saves: (holderId) => ending.has(holderId), only: ending, due };
  tickEnemyConditions(campaign, encounter, 0, lines, ownSave);
  tickSheetConditions(campaign, 0, lines, { encounter, ...ownSave });
  rollEffectSaves(campaign, encounter, (holderId, effectId) => ending.has(holderId) && due(holderId, effectHoldKey(holderId, effectId)), lines);
  if (lines.length) {
    endSpentConcentration(campaign, lines);
    publishPersisted(campaign.id, "encounter_updated", {
      encounter: activePublicEncounter(campaign.id),
    });
    noteAtTable(campaign.id, lines);
  }
}

function noteAtTable(campaignId: string, lines: string[]) {
  const seq = tableNoteSeq(campaignId);
  const message = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "system",
    glyph: "cue-bell",
    content: lines.join(" "),
  });
  publishWithSeq(campaignId, seq, "message_added", { message });
}
