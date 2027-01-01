import { LUCK_SPEND } from "@/lib/dm/roll-riders";
import { roadRageWakes } from "@/lib/dm/genre-gb-road-rage";
import { WITNESSED } from "@/lib/dm/vitals-logic";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import { holdsGenreFeature } from "@/lib/srd/genre-b-combat";
import { recordSteadied, recordTrigger } from "@/lib/dm/last-save";
import { currentActor } from "@/lib/dm/acting-party";
import { deathSaveFeat } from "@/lib/srd/feat-combat";
import { WOUND_CLOSURE, wearsWorkingItem } from "@/lib/srd/magic-items";
import type { SystemGlyph } from "@/lib/system-glyphs";
import { triageWake } from "@/lib/dm/genre-a-dark-fantasy-vitals";
import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import { insertCharacterEvent } from "@/lib/db/character-events";
import { noteDeathMoment } from "@/lib/dm/revival";
import { insertCampaignMessage } from "@/lib/db/messages";
import { recordRoll } from "@/lib/dm/roll-record";
import { deathSaveParts, dieParts, dieSaid, sheetTarget } from "@/lib/roll-parts";
import { rollExpression } from "@/lib/dice";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import type { CharacterSheet, DeathSaves, FullPatchSheetInput } from "@/lib/schemas/sheet";
import { effectiveMaxHp } from "@/lib/dm/condition-logic";
import { conditionDeathSaveAdvantage } from "@/lib/srd/condition-effect-queries";
import { horrorDeathSaveAdvantage } from "@/lib/srd/genre-a-horror-holds";
import { resolveRollExpression, type RollArgs } from "@/lib/dm/rolls";
import { heldDieWaits, rollExtrasFor, settleHeldDie, spendRollCarriers } from "@/lib/dm/forced-save";
import { settleRows } from "@/lib/dm/after-roll-settle";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import {
  downConditions,
  stableTimer,
  wakeConditions,
  withoutStableTimer,
} from "@/lib/dm/vitals-logic";
import {
  applyDeathSaveRoll,
  freshDeathTrack,
  stableDeathTrack,
  isDying,
  isMassiveDamage,
  MOST_SAVES_TO_SETTLE,
  onDamageAtZero,
} from "@/lib/dm/death-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { heldDeath, ragesBeyondDeath, ragingOnConditions } from "@/lib/dm/mt-fb-rage-death-logic";

// The dying engine: a PC dropping to 0 HP gets a server-tracked death-save
// state, saves roll automatically at the top of their skipped combat turns
// (and, outside a fight, as game time passes: settleDying), and healing or
// stabilizing clears the track. Every write is audited so
// the party lead can undo it. This module must not import mutations.ts or
// encounter-tools.ts (both import it).
//
// The body follows the track (src/lib/dm/vitals-logic.ts): a character who
// drops is unconscious and prone, one who is healed wakes and stays prone,
// and a stable one regains a hit point once 1d4 hours have passed.

type DeathExtra = Pick<FullPatchSheetInput, "currentHp" | "conditions" | "conditionMeta" | "resources">;

function writeDeathState(
  campaign: Campaign,
  turnId: string | null,
  sheet: CharacterSheet,
  deathSaves: DeathSaves,
  kind: string,
  reason: string,
  extraPatch: DeathExtra = {},
) {
  const patch = { deathSaves, ...extraPatch };
  const updated = patchSheet(sheet.id, patch);
  const entry = insertSheetAudit({
    campaignId: campaign.id,
    characterId: sheet.id,
    turnId,
    kind,
    delta: { deathSaves, ...extraPatch },
    reason,
    seq: allocateSeq(campaign.id),
    before: sheet,
    patch,
  });
  publishPersisted(campaign.id, "sheet_audit", { entry, characterName: sheet.name });
  if (updated) {
    publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
  }
}

// The death record every way a character dies writes (exhaustion-death.ts too).
export function recordDeath(campaign: Campaign, sheet: CharacterSheet, cause: string, at?: number) {
  // When, in the world's time: the window a revival spell holds to.
  noteDeathMoment(campaign.id, sheet.id, at);
  // On the fight's record too, as an enemy's death is (enemy-damage.ts), for
  // what answers "a creature within 30 ft dies" (Anchor of the Living).
  recordTrigger(campaign.id, { kind: "death", forcer: { id: sheet.id, name: sheet.name }, creatureType: "humanoid", killerId: currentActor()?.ref ?? null, enemy: false });
  insertCharacterEvent({
    libraryCharacterId: sheet.libraryCharacterId,
    campaignCharacterId: sheet.id,
    campaignId: campaign.id,
    seq: allocateSeq(campaign.id),
    kind: "death",
    summary: `Died: ${cause}.`,
  });
}

// Death outright on a character (Divine Word's lowest tier, Power Word Kill
// through a foe path): the same audited death state and death record failed
// saves write, so the audit trail can take it back, a revival spell reads
// when it happened, and the character's story keeps it. A bare sheet patch
// left none of the three.
export function killOutright(campaign: Campaign, turnId: string | null, sheet: CharacterSheet, cause: string): CharacterSheet | null {
  writeDeathState(campaign, turnId, sheet, { successes: 0, failures: 3, stable: false, dead: true }, "death_state", cause, { currentHp: 0 });
  recordDeath(campaign, sheet, cause);
  return getSheetById(sheet.id);
}

// `rollIds`: the rolls whose cards this line is the home of (a death save
// and the die of the stable wait it rolls; roll-record.ts `home: "line"`).
function tableNote(campaign: Campaign, content: string, glyph: SystemGlyph, rollIds: readonly string[] = []) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph,
    content,
    rollIds,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

// "1 success, 2 failures": each count with its own noun, as the table reads
// it. "(1 successes, 1 failures)" was every first save's line.
function tally(track: { successes: number; failures: number }): string {
  return `${track.successes} success${track.successes === 1 ? "" : "es"}, ${track.failures} failure${track.failures === 1 ? "" : "s"}`;
}

export function describeTrack(track: DeathSaves): string {
  if (!track) {
    return "";
  }
  if (track.dead) {
    return "DEAD";
  }
  if (track.stable) {
    return "stable at 0 HP";
  }
  return `dying: ${tally(track)}`;
}

// Called from apply_damage after the HP math lands. `preSheet` is the
// pre-mutation sheet. Returns extra fields merged into the tool result.
export function applyDamageDeathHook(
  campaign: Campaign,
  // Null for damage the server applies outside a DM turn, such as an
  // opportunity attack triggered by a player's own token move.
  turnId: string | null,
  preSheet: CharacterSheet,
  math: { currentHp: number; dropped: boolean; overkill: number },
  crit: boolean,
  // The blow that dropped them was a melee attack meant to knock out.
  nonlethal = false,
): Record<string, unknown> {
  if (math.currentHp > 0) {
    return {};
  }
  const fresh = getSheetById(preSheet.id);
  if (!fresh) {
    return {};
  }

  // Already at 0 with a track: damage as large as the hit point maximum
  // kills outright, anything less adds automatic failures and breaks
  // stabilization.
  if (!math.dropped && fresh.deathSaves && !fresh.deathSaves.dead) {
    if (isMassiveDamage(math.overkill, effectiveMaxHp(fresh))) {
      const track = { ...freshDeathTrack(), failures: 3, dead: true };
      writeDeathState(campaign, turnId, fresh, track, "death_state", "massive damage at 0 HP");
      recordDeath(campaign, fresh, "killed outright by massive damage");
      tableNote(campaign, `${fresh.name} is killed outright by massive damage.`, "cue-death");
      return { dead: true, note: `${fresh.name} is killed INSTANTLY (massive damage while at 0 HP). This death is real; narrate it.` };
    }
    const struck = onDamageAtZero(fresh.deathSaves, crit);
    // Rage Beyond Death: the third failure does not kill while the rage lasts.
    const heldOff = heldDeath(fresh, struck);
    const next = heldOff ?? struck;
    writeDeathState(
      campaign,
      turnId,
      fresh,
      next,
      "death_state",
      "damage while dying",
      fresh.deathSaves.stable ? { conditionMeta: withoutStableTimer(fresh.conditionMeta) } : {},
    );
    if (next.dead) {
      recordDeath(campaign, fresh, "wounds suffered while dying");
      tableNote(campaign, `${fresh.name} has died of their wounds.`, "cue-death");
      return { dead: true, note: `${fresh.name} is DEAD (their death-save failures reached 3).` };
    }
    return {
      dying: describeTrack(next),
      note: `${fresh.name} takes an automatic death-save failure${crit ? " (two, critical hit)" : ""}: now ${describeTrack(next)}.${heldOff ? ` Three failures would kill them, and Rage Beyond Death holds the death off: they die when the rage ends, if they are still at 0 hit points then.` : ""}`,
    };
  }

  if (math.dropped) {
    // "The attacker can make this choice the instant the damage is dealt.
    // The creature falls unconscious and is stable" (SRD 5.1, Knocking a
    // Creature Out): no death saves, the stable wait for the hit point, and
    // no instant death, which the attacker chose not to deal.
    if (nonlethal) {
      const wait = rollStableTimer(campaign, fresh, { turnId });
      writeDeathState(campaign, turnId, fresh, stableDeathTrack(), "death_state", "knocked out", {
        conditions: wait.conditions,
        conditionMeta: wait.conditionMeta,
      });
      return {
        knockedOut: true,
        note: `${fresh.name} is knocked out: unconscious and stable at 0 HP, making no death saves. They regain 1 hit point in ${wait.hours} hour${wait.hours === 1 ? "" : "s"}, or sooner if healed.`,
      };
    }
    if (isMassiveDamage(math.overkill, effectiveMaxHp(fresh))) {
      const track = { ...freshDeathTrack(), failures: 3, dead: true };
      writeDeathState(campaign, turnId, fresh, track, "death_state", "massive damage");
      recordDeath(campaign, fresh, "killed outright by massive damage");
      tableNote(campaign, `${fresh.name} is killed outright by massive damage.`, "cue-death");
      return { dead: true, note: `${fresh.name} is killed INSTANTLY (massive damage). This death is real; narrate it.` };
    }
    // Road Rage: a road warrior within 30 feet answers the drop (genre-gb-road-rage.ts).
    const raged = roadRageWakes(campaign, fresh);
    if (raged.length) {
      tableNote(campaign, raged.join(" "), "cue-death");
    }
    // Witnessed: a road warrior with the day's use keeps fighting at 0 for a
    // minute, the use spent, stable while it lasts (vitals-logic.ts WITNESSED).
    const witnessed = !ragesBeyondDeath(fresh) ? witnessedUse(fresh) : null;
    if (witnessed) {
      // The use is spent in the same write: patched after it, it was never
      // published, and the audit's "before" held it already spent, so an undo
      // never gave it back (issue #1430).
      writeDeathState(campaign, turnId, fresh, { ...freshDeathTrack(), stable: true }, "death_state", "dropped to 0 HP, Witnessed", {
        conditions: [...fresh.conditions.filter((entry) => entry !== WITNESSED), WITNESSED],
        conditionMeta: { ...((fresh.conditionMeta as ConditionMetaMap | undefined) ?? {}), [WITNESSED]: { rounds: 10, source: "Witnessed" } },
        resources: witnessed,
      });
      return {
        note: `${fresh.name} is at 0 HP and Witnessed keeps them fighting: conscious and on their feet for 1 minute (10 rounds), making no death saves; when the minute ends, still at 0, they fall unconscious and dying. Healing any amount ends it.`,
      };
    }
    // A raging zealot stays on their feet (Rage Beyond Death), dying all the same.
    const ragingOn = ragesBeyondDeath(fresh);
    writeDeathState(
      campaign,
      turnId,
      fresh,
      freshDeathTrack(),
      "death_state",
      "dropped to 0 HP",
      ragingOn ? ragingOnConditions(fresh) : downConditions(fresh),
    );
    if (ragingOn) {
      return {
        dying: true,
        note: `${fresh.name} is at 0 HP and DYING, and Rage Beyond Death keeps them on their feet while they rage: they act on their turns, the server rolls their death saves, and each blow at 0 is a failure. Three failures kill them only when the rage ends with them still at 0 hit points; healing any amount ends the dying.`,
      };
    }
    return {
      dying: true,
      note: `${fresh.name} is unconscious and DYING at 0 HP. The server rolls their death saves automatically: on their turns in combat, and one every 6 seconds of game time outside it. Healing any amount revives them; the stabilize tool stops the dying after a successful DC 10 Medicine check or a healer's kit.`,
    };
  }
  return {};
}

// Witnessed's use, spent: the resources after it, or null when the warrior
// holds no use of it.
function witnessedUse(sheet: CharacterSheet): CharacterSheet["resources"] | null {
  const pool = sheet.resources?.[WITNESSED_POOL];
  if (!pool || pool.used >= pool.max || !holdsGenreFeature(sheet, "road_warrior", "Witnessed")) {
    return null;
  }
  return { ...sheet.resources, [WITNESSED_POOL]: { ...pool, used: pool.used + 1 } };
}
const WITNESSED_POOL = "post_apocalyptic_witnessed";

// Called from heal after HP is restored: any healing ends the dying state.
export function healDeathHook(
  campaign: Campaign,
  turnId: string | null,
  preSheet: CharacterSheet,
): Record<string, unknown> {
  if (preSheet.deathSaves?.dead || preSheet.currentHp > 0) {
    return {};
  }
  const fresh = getSheetById(preSheet.id);
  if (!fresh || fresh.currentHp <= 0) {
    return {};
  }
  // A sheet that reached 0 before the track or the conditions were kept has
  // nothing to clear.
  const asleep = fresh.conditions.some((entry) => entry.toLowerCase() === "unconscious");
  if (!fresh.deathSaves && !asleep) {
    return {};
  }
  writeDeathState(
    campaign,
    turnId,
    fresh,
    null,
    "death_state",
    "healed while dying",
    wakeConditions(fresh),
  );
  return {
    note: `${fresh.name} is no longer dying; they are conscious again, and prone until they stand.`,
  };
}

// A stabilized creature's wait for its hit point: 1d4 hours, rolled here so
// the table sees the die. Returns the condition metadata carrying the wait.
// Its card joins the turn its caller holds (`turnId`; inside a GM call, that
// call's own), or, `onLine`, is left to the line its caller posts (a death
// save's), which lists `rollId`.
export function rollStableTimer(campaign: Campaign, sheet: CharacterSheet, where: { turnId?: string | null; onLine?: boolean } = {}) {
  const outcome = rollExpression("1d4");
  const roll = recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "custom",
    parts: dieParts(dieSaid("regains_hp", { of: sheetTarget(sheet) })),
    result: outcome,
    ...(where.onLine ? { home: "line" as const } : { turnId: where.turnId ?? null }),
    // Thrown here, on the server's dice.
    landing: null,
  });
  const held = downConditions(sheet);
  return {
    hours: outcome.total,
    conditions: held.conditions,
    conditionMeta: stableTimer(held, outcome.total),
    rollId: roll.id,
  };
}

// The hit point a stable creature regains when its wait is over. Called by
// the condition clocks (src/lib/dm/condition-tick.ts); returns the line for
// the table, or null when the character is not waiting.
export function wakeStable(campaign: Campaign, characterId: string): string | null {
  const sheet = getSheetById(characterId);
  const track = sheet?.deathSaves;
  if (!sheet || !track?.stable || track.dead || sheet.currentHp > 0) {
    return null;
  }
  // Triage's patient wakes with the d4's hit points (genre-a-dark-fantasy-vitals.ts).
  const woken = wakeConditions(sheet);
  const triage = triageWake(sheet, woken);
  const hp = Math.min(Math.max(1, sheet.maxHp), triage?.hp ?? 1);
  writeDeathState(campaign, null, sheet, null, "death_state", "stable, and the hours have passed", {
    currentHp: hp,
    ...(triage ? { conditions: triage.conditions, conditionMeta: triage.conditionMeta } : woken),
  });
  return `${sheet.name} comes round with ${hp} hit point${hp === 1 ? "" : "s"}.`;
}

// A feature that answers a death save in its place (Searing Vengeance,
// src/lib/dm/searing-vengeance.ts), registered by its module: this one must
// not import what that one needs (an enemy's damage imports this file).
// Kept on globalThis, as the dice script's hook is (src/lib/dice.ts): the
// registering module can load while this one is still evaluating (an import
// cycle through an enemy's damage), before a module-level binding exists.
type DeathSaveStandIn = (campaign: Campaign, sheet: CharacterSheet) => string | null;
declare global {
  var __odmDeathSaveStandIn: DeathSaveStandIn | undefined;
}
export function registerDeathSaveStandIn(hook: DeathSaveStandIn) {
  globalThis.__odmDeathSaveStandIn = hook;
}

// One automatic death save, rolled server-side when the initiative pointer
// passes a dying PC. Publishes the dice card and a table note so both the
// players and the model (via history) see the result. The note is the home
// of the save's card, and of the stable wait's die when the save rolls one
// (issue #915): the save joins no turn, in a fight or out of one.
// `at`: the in-world instant of this save when the clock has already moved
// past it (settleDying on the clock), for the moment of a death it brings.
export function rollDeathSave(campaign: Campaign, characterId: string, turnId: string | null = null, at?: number): string | null {
  const sheet = getSheetById(characterId);
  const track = sheet?.deathSaves;
  if (!sheet || !track || track.stable || track.dead || sheet.currentHp > 0) {
    return null;
  }
  // Three failures held off by Rage Beyond Death: nothing more to roll.
  if (track.failures >= 3 && ragesBeyondDeath(sheet)) {
    return null;
  }
  const instead = globalThis.__odmDeathSaveStandIn?.(campaign, sheet) ?? null;
  if (instead) {
    tableNote(campaign, instead, "cue-heal");
    return instead;
  }
  // SRD 5.1, Periapt of Wound Closure: "you stabilize whenever you are
  // dying at the start of your turn." The save this would have been is not
  // rolled; the wearer waits out the stable creature's 1d4 hours.
  if (wearsWorkingItem(sheet.equipment, sheet, WOUND_CLOSURE)) {
    const wait = rollStableTimer(campaign, sheet, { onLine: true });
    writeDeathState(campaign, turnId, sheet, stableDeathTrack(), "death_state", WOUND_CLOSURE, {
      conditions: wait.conditions,
      conditionMeta: wait.conditionMeta,
    });
    const line = `${sheet.name}'s ${WOUND_CLOSURE} closes their wounds: they are stable (unconscious at 0 HP) and regain 1 hit point in ${wait.hours} hour${wait.hours === 1 ? "" : "s"}.`;
    tableNote(campaign, line, "cue-heal", [wait.rollId]);
    return line;
  }
  // A death save is a saving throw tied to no ability: it takes what every
  // save takes (exhaustion, Bless and Bane, a paladin's aura, a Ring of
  // Protection, a held inspiration die, a halfling's Lucky) through the one
  // roll builder every other save uses (src/lib/dm/rolls.ts).
  // Beacon of Hope: death saves with advantage (condition-effects.ts).
  const hope = conditionDeathSaveAdvantage(sheet.conditions);
  // Diehard: advantage on death saves; Survivor: on the first of a fall
  // (src/lib/srd/feat-combat.ts).
  const feat = deathSaveFeat(sheet, track);
  // Death's Old Acquaintance (survivor): advantage on death saves.
  const claim = hope ?? feat ?? horrorDeathSaveAdvantage(sheet);
  const waits = heldDieWaits(sheet, 10);
  const resolved = resolveRollExpression(
    {
      kind: "saving_throw",
      ...(claim ? { advantage: "advantage", advantageReason: `${claim}: advantage` } : {}),
    } as RollArgs,
    sheet,
    { ...rollExtrasFor(campaign, sheet, "saving_throw"), death: true, keepHeldDie: waits },
  );
  if ("error" in resolved || "autoFail" in resolved) {
    return null;
  }
  spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
  // The player's own death save (src/lib/dm/character-roll.ts): on physical
  // dice they roll it, and one thrown for them waits on what they hold
  // (Lucky, Bardic Inspiration: WAVE1 R4) before it counts.
  const outcome = rollCharacterD20(campaign, sheet, {
    kind: "saving_throw",
    tag: { roller: "hero", kind: "death_save", who: sheet.name },
    expression: resolved.expression,
    parts: deathSaveParts([]),
    dc: 10,
    // A held die is added only to a death save it turns into a success, and
    // then what a seat with no card holds for any failed save (Favored by the
    // Gods), which a player's own card offers here too. No die added on a
    // natural 1: two failures, whatever is added.
    settle: (thrown) => {
      const withDie = waits ? settleHeldDie(campaign.id, sheet.id, thrown, 10, true) : thrown;
      // On a natural 1 the settle takes only what replaces the die (Lucky, Chronal Shift).
      return settleRows(campaign, sheet, withDie, { kind: "saving_throw", dc: 10, death: true, luckRode: resolved.spendInspiration?.split("|").includes(LUCK_SPEND) === true });
    },
  });
  // What the save spent (an inspiration die, a luck point) is gone from the
  // stored sheet. The writes below start from it: from the copy read before
  // the spend, a natural 20 or a third success wrote the spent carrier back
  // with the conditions, and the audit's pre-image still held it (#622).
  const current = getSheetById(characterId) ?? sheet;
  const advantage = /^2d20kh1/.test(resolved.expression) ? "advantage" : /^2d20kl1/.test(resolved.expression) ? "disadvantage" : "none";
  const notes = [...(resolved.conditionNotes ?? []), ...(hope ? [`${hope}: advantage`] : []), ...(feat ? [`${feat}: advantage`] : [])];
  // Their own dice, through the door above: entered at the table, they are
  // on record and sent as theirs.
  const roll = recordRoll({
    campaignId: campaign.id,
    characterId: sheet.id,
    requestedBy: "dm",
    kind: "saving_throw",
    parts: deathSaveParts(notes),
    dc: 10,
    ...(advantage === "none" ? {} : { advantage }),
    result: outcome,
    home: "line",
  });
  const applied = applyDeathSaveRoll(track, outcome.natural ?? outcome.total, outcome.total);
  // A death save that succeeds steadies them (last-save.ts): Defy Death answers it.
  if (applied.outcome === "revive" || applied.outcome === "stable" || applied.outcome === "success") {
    recordSteadied(campaign.id, sheet.id, { id: sheet.id, name: sheet.name }, "death save");
  }
  // Every line names the roll, the deciding one too: outside a fight the
  // save has no GM message to carry its dice, so the line is all the table sees.
  const rolled = (result: string) => `${sheet.name} death save: rolled ${outcome.total}, ${result}.`;
  if (applied.outcome === "revive") {
    writeDeathState(campaign, turnId, current, null, "death_state", "natural 20 death save", {
      currentHp: 1,
      ...wakeConditions(current),
    });
    const line = `${rolled("natural 20")} ${sheet.name} rolls a natural 20 on their death save and regains 1 HP!`;
    tableNote(campaign, line, "cue-heal", [roll.id]);
    return line;
  }
  // Rage Beyond Death: stable or dead on the track, a raging zealot stays up
  // until the rage ends (mt-fb-rage-death.ts fallAsRageEnds lands either).
  if ((applied.outcome === "stable" || applied.outcome === "dead") && ragesBeyondDeath(current)) {
    writeDeathState(campaign, turnId, current, heldDeath(current, applied.track) ?? applied.track, "death_state", "automatic death save");
    const line = applied.outcome === "stable"
      ? `${rolled("success")} ${sheet.name} succeeds their third death save and is stable at 0 HP, still raging on their feet.`
      : `${rolled("failure")} ${sheet.name} fails their third death save. Rage Beyond Death holds the death off: they die when the rage ends, if they are still at 0 hit points then.`;
    tableNote(campaign, line, applied.outcome === "stable" ? "cue-heal" : "cue-death", [roll.id]);
    return line;
  }
  if (applied.outcome === "stable") {
    const wait = rollStableTimer(campaign, current, { onLine: true });
    writeDeathState(campaign, turnId, current, applied.track, "death_state", "automatic death save", {
      conditions: wait.conditions,
      conditionMeta: wait.conditionMeta,
    });
    const line = `${rolled("success")} ${sheet.name} succeeds their third death save and is stable (unconscious at 0 HP). They regain 1 hit point in ${wait.hours} hour${wait.hours === 1 ? "" : "s"}.`;
    tableNote(campaign, line, "cue-heal", [roll.id, wait.rollId]);
    return line;
  }
  writeDeathState(campaign, turnId, current, applied.track, "death_state", "automatic death save");
  if (applied.outcome === "dead") {
    recordDeath(campaign, current, "failed death saving throws", at);
    const line = `${rolled("failure")} ${sheet.name} fails their final death save and dies.`;
    tableNote(campaign, line, "cue-death", [roll.id]);
    return line;
  }
  const line = `${sheet.name} death save: rolled ${outcome.total}, ${
    applied.outcome === "success" ? "success" : "failure"
  } (${tally(applied.track)}).`;
  tableNote(campaign, line, "die-d20", [roll.id]);
  return line;
}

// Death saves outside a fight: the same roll as the initiative pointer's,
// once per six seconds, in order, until the fall is settled (stable, dead
// or up at 1 HP) or `rolls` runs out. Returns each roll's line, which the
// table has already been shown, for the tool result the GM narrates from.
// `from` is the in-world instant the stretch began when the clock has
// already moved to its end: each save then falls six seconds after the last,
// so a death on the third save of an eight-hour rest is dated eight hours
// back, and Revivify's minute is long gone when the party wakes.
export function settleDying(
  campaign: Campaign,
  characterId: string,
  rolls: number = MOST_SAVES_TO_SETTLE,
  turnId: string | null = null,
  from?: number,
): string[] {
  const lines: string[] = [];
  for (let count = 0; count < rolls; count += 1) {
    const sheet = getSheetById(characterId);
    if (!sheet || !isDying(sheet)) {
      break;
    }
    const at = from === undefined ? undefined : from + (count + 1) / 10;
    const line = rollDeathSave(campaign, characterId, turnId, at);
    if (!line) {
      break;
    }
    lines.push(line);
  }
  return lines;
}
