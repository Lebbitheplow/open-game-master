// The reactions that answer a hit, taken before its damage is rolled.
//
// SRD 5.1 puts Shield's trigger at "when you are hit by an attack", and a
// reaction at once after its trigger: at a table the GM says "17 to hit", the
// player says "Shield", and only then are damage dice picked up. Here the hit
// landed first. The player read "14 damage, you are at 3", chose knowing what
// the choice was worth, and the engine gave the hit points back. So a GM's call
// whose attack hits stops at the hit, as the Cloud Rune's does (cloud-rune.ts,
// held-call.ts stopAfterThrow): the player is shown the roll, never the damage,
// and takes a reaction or lets the blow land. Their answer rides on the stop
// itself, and the call, run again on the same dice to the same hit, reads it
// here.
//
//   - What acts on the roll (Shield, Defensive Duelist, Protection, Warding
//     Flare) is resolved at once: a hit it turns rolls no damage and sets
//     nothing off, and a critical it undoes rolls a normal hit's dice.
//   - What acts on the blow (Uncanny Dodge, Deflect Missiles) is chosen at the
//     hit all the same, and worked out once the damage is rolled, before the
//     character takes any of it (`landed`).
//
// The reaction is use_reaction's own, run against the hit as an undecided
// record (last-hit.ts layUndecidedHit) that holds the swing and nothing else,
// so every rule, refusal and price is the one it always had.
//
// Each swing keeps what was offered (SwingRecord.asked), so the Hand deals no
// second card for it and use_reaction refuses a second try. A reaction to the
// damage (Hellish Rebuke, Parry) is asked after it, as before.
//
// Not asked, and answered after the hit lands as before (reaction-refund.ts):
// a seat no stop reaches (chronal-shift.ts stopReaches), a table a person runs,
// whose GM is the one to ask, and a hit with no held call to stop or one a
// player's own roll has already landed in (held-call.ts canStopAfterThrow).

import type { Campaign } from "@/lib/db/campaigns";
import { listPendingForTurn, markHitAnswerRead, type DmTurn, type WatchStop } from "@/lib/db/dm-turns";
import type { Encounter } from "@/lib/db/encounters";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import type { Advantage, RollResult } from "@/lib/dice";
import { afterRollDeadline } from "@/lib/dm/after-roll-timer";
import { askedKey, hitAnswer } from "@/lib/dm/at-the-hit";
import { shownName } from "@/lib/dm/board-hidden";
import { canReactNow, stopReaches } from "@/lib/dm/chronal-shift";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { canStopAfterThrow, runHeldCallNow, stopAfterThrow } from "@/lib/dm/held-call";
import { afterCuts, d20FacesOf, hitIdOf, layUndecidedHit, takeHit, type BlowCut, type LastHit, type SwingRecord } from "@/lib/dm/last-hit";
import type { BlowFlags } from "@/lib/dm/pc-damage";
import { onTheBlow } from "@/lib/dm/reaction-kinds";
import { hitChoices, REACTION_POWER } from "@/lib/dm/reaction-stop";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { says, WATCH_LINES } from "@/lib/dm/watch-line";
import type { RollUsed } from "@/lib/roll-parts";
import type { RollNoteId } from "@/lib/roll-words";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export type HitNow = {
  campaign: Campaign;
  turn: DmTurn;
  encounter: Encounter;
  struck: CharacterSheet;
  attacker: { kind: "enemy"; id: string; name: string };
  attack: string;
  used?: RollUsed;
  note?: RollNoteId;
  type: string;
  ranged: boolean;
  flags?: BlowFlags;
  // The attack roll, or null for missiles that strike without one.
  roll: { outcome: RollResult; vsAc: number; advantage: Advantage; crit: boolean; critOnTwenty: boolean } | null;
  // Which swing of the call this is, so each hit of a routine is asked apart.
  swing: number;
};

export type Met = {
  hit: boolean;
  crit: boolean;
  // For the hit log, once the swing is done (last-hit.ts swing `met`).
  log: { roll?: Pick<SwingRecord, "total" | "faces" | "natural" | "advantage">; cuts?: BlowCut[]; uncut?: number; asked?: string[]; labels?: string[] };
  // What the GM is told, one entry a reaction.
  told: Array<Record<string, unknown>>;
  // The blow's damage once its dice are in, as the reactions leave it.
  landed(blow: { amount: number; type?: string; parts?: Array<{ amount: number; type: string }> }): number;
};

type Pick_ = { watcher: CharacterSheet; name: string; calls: Array<{ name: string; args: Record<string, unknown> }> };

// What a reaction's own result adds to the line written here. Its `applied`
// speaks of hit points coming back, and nothing has landed.
const KEPT = ["spent", "rolled", "reduction", "throwBack", "attack", "attackRefused", "next"] as const;

function answeredStop(turnId: string, watcherId: string, hit: NonNullable<WatchStop["hit"]>) {
  return listPendingForTurn(turnId).find((pending) => {
    const at = pending.watch?.hit;
    return (
      pending.parkedFor === "watch" &&
      pending.watch?.power === REACTION_POWER &&
      pending.status !== "pending" &&
      pending.characterId === watcherId &&
      Boolean(at) &&
      !at?.read &&
      at?.attackerId === hit.attackerId &&
      at?.struckId === hit.struckId &&
      at?.swing === hit.swing &&
      at?.rolled === hit.rolled
    );
  });
}

const featureOf = (calls: Pick_["calls"]): string => String(calls.at(-1)?.args.feature ?? "");

function swingOf(hit: HitNow): SwingRecord {
  const own = { attack: hit.attack, hit: true, raw: 0, type: hit.type, ranged: hit.ranged, ...(hit.flags ? { flags: hit.flags } : {}) };
  if (!hit.roll) {
    return { ...own, total: 0, faces: [], natural: null, advantage: "none", vsAc: 0, crit: false };
  }
  const { outcome, vsAc, advantage, crit, critOnTwenty } = hit.roll;
  return {
    ...own,
    total: outcome.total,
    faces: d20FacesOf(outcome),
    natural: outcome.natural ?? null,
    advantage,
    vsAc,
    crit,
    // A critical that can become a normal hit says so by holding the normal
    // figure (last-hit.ts): none is rolled yet.
    ...(crit ? { normal: { raw: 0, type: hit.type, from: 0 } } : {}),
    ...(crit && critOnTwenty ? { plain: { raw: 0, from: 0 } } : {}),
  };
}

// Runs a reaction against the swing as an undecided record, and hands back the
// swing as it left it.
function runOn(hit: HitNow, swing: SwingRecord, pick: Pick_): { swing: SwingRecord; labels: string[]; result: ToolResult } {
  const { campaign, turn, struck } = hit;
  const laid = lay(hit, swing);
  if (!laid) {
    return { swing, labels: [], result: {} };
  }
  const id = hitIdOf(laid);
  let result: ToolResult = {};
  for (const call of pick.calls) {
    // The card was dealt against this hit's record in an earlier run.
    const args = call.name === "use_reaction" ? { ...call.args, hit: id } : call.args;
    result = runHeldCallNow(campaign, turn, { name: call.name, rawArguments: JSON.stringify(args), toolCallId: null }) ?? { error: `${call.name} could not be run.`, retry: true };
    // A ring whose spell did not come out casts nothing.
    if (typeof result.error === "string") break;
  }
  const after = takeHit(campaign.id, struck.id, id);
  // What the reaction spent was told with the undecided hit on the board's
  // record: told again without it.
  publishEncounter(campaign.id);
  return { swing: after?.swings[0] ?? swing, labels: after?.answered ?? [], result };
}

function lay(hit: HitNow, swing: SwingRecord): LastHit | null {
  return layUndecidedHit(hit.campaign.id, hit.struck.id, swing, {
    attacker: hit.attacker,
    attack: hit.attack,
    ...(hit.used ? { used: hit.used, ...(hit.note ? { note: hit.note } : {}) } : {}),
    type: hit.type,
    ranged: hit.ranged,
    ...(hit.roll ? {} : { source: "missile" as const }),
  });
}

function tell(pick: Pick_, result: ToolResult, outcome: string): Record<string, unknown> {
  const who = pick.watcher.name;
  return typeof result.error === "string"
    ? { reaction: pick.name, by: who, outcome: `${who}'s player chose it as the attack hit, and the server refused it: ${result.error}` }
    : { reaction: pick.name, by: who, outcome, ...Object.fromEntries(KEPT.filter((key) => result[key] !== undefined).map((key) => [key, result[key]])) };
}

// A foe's hit on a character, before its damage is rolled: what the reactions
// to it make of it. A player with one to take and no answer yet is asked: the
// call stops here and never returns.
export function reactionsAtHit(hit: HitNow): Met {
  const { campaign, turn, encounter, struck, attacker } = hit;
  const first = swingOf(hit);
  let swing = first;
  const onBlow: Pick_[] = [];
  const asked: string[] = [];
  const labels: string[] = [];
  const told: Met["told"] = [];
  const key = { attackerId: attacker.id, struckId: struck.id, swing: hit.swing, rolled: first.total };

  const ask = (watcher: CharacterSheet) => {
    if (!canStopAfterThrow() || !stopReaches(campaign.id, watcher) || !canReactNow(campaign.id, watcher)) return;
    const laid = lay(hit, swing);
    if (!laid) return;
    const found = hitChoices(campaign.id, turn.id, watcher, listSheets(campaign.id), new Set(), {
      hitId: hitIdOf(laid),
      fits: (feature) => hitAnswer(campaign, watcher, feature) !== null,
    });
    takeHit(campaign.id, struck.id, hitIdOf(laid));
    if (!found) return;
    const offered = found.choices.map((choice) => hitAnswer(campaign, watcher, featureOf(choice.calls ?? []))).filter((name): name is string => name !== null);
    const words = { who: shownName(encounter.id, attacker.id, attacker.name), attack: hit.attack, target: struck.name };
    const { line, say } = !hit.roll
      ? says(WATCH_LINES.missiles, words)
      : swing.crit
        ? says(WATCH_LINES.criticalHit, words)
        : says(WATCH_LINES.hit, { ...words, total: swing.total });
    stopAfterThrow(
      campaign,
      turn,
      { watcher, power: REACTION_POWER, choices: found.choices, hit: key, asks: [...new Set(offered.map((name) => askedKey(name, watcher.id)))], deadline: afterRollDeadline(campaign.id, watcher.userId) ?? null },
      line,
      say,
    );
  };

  if (turn.actor !== "human_dm" && encounter.orderReady) {
    for (const one of [struck, ...listSheets(campaign.id).filter((sheet) => sheet.id !== struck.id)]) {
      // Turned already: there is no hit left to answer.
      if (!swing.hit) break;
      const watcher = getSheetById(one.id) ?? one;
      const answer = answeredStop(turn.id, watcher.id, key);
      if (!answer?.watch) {
        ask(watcher);
        continue;
      }
      markHitAnswerRead(answer.id);
      asked.push(...(answer.watch.asks ?? []));
      const chosen = answer.watch.shift ? answer.watch.choices?.[answer.watch.chosen ?? 0] : undefined;
      if (!chosen?.calls?.length) continue;
      const pick: Pick_ = { watcher, name: chosen.name, calls: chosen.calls };
      if (onTheBlow(hitAnswer(campaign, watcher, featureOf(pick.calls)) ?? "")) {
        onBlow.push(pick);
        continue;
      }
      const was = swing;
      const out = runOn(hit, was, pick);
      swing = out.swing;
      // A reroll that came up 20 is a critical hit (SRD 5.1); the damage is
      // still to roll, so it rolls a critical's dice.
      if (swing.hit && !swing.crit && swing.natural === 20 && was.natural !== 20 && hit.roll?.critOnTwenty) {
        swing = { ...swing, crit: true };
      }
      labels.push(...out.labels);
      told.push(
        tell(
          pick,
          out.result,
          !swing.hit
            ? "the attack no longer hits: no damage is rolled, and nothing that follows a hit happens"
            : was.crit && !swing.crit
              ? "the attack still hits, no longer as a critical hit"
              : !was.crit && swing.crit
                ? "the attack still hits, now as a critical hit"
                : "the attack still hits",
        ),
      );
    }
  }

  const rolled = swing.total !== first.total || swing.natural !== first.natural || swing.advantage !== first.advantage;
  const log: Met["log"] = {
    ...(rolled ? { roll: { total: swing.total, faces: swing.faces, natural: swing.natural, advantage: swing.advantage } } : {}),
    ...(asked.length ? { asked } : {}),
    ...(labels.length ? { labels } : {}),
  };
  return {
    hit: swing.hit,
    crit: swing.hit && swing.crit,
    log,
    told,
    landed(blow) {
      const early = swing.cuts ?? [];
      let now: SwingRecord = { ...swing, raw: afterCuts(blow.amount, early), ...(blow.type ? { type: blow.type } : {}), ...(blow.parts?.length ? { parts: blow.parts } : {}) };
      for (const pick of onBlow) {
        const out = runOn(hit, now, pick);
        told.push(tell(pick, out.result, `the ${now.raw} damage becomes ${out.swing.raw} before it lands`));
        now = out.swing;
        log.labels = [...(log.labels ?? []), ...out.labels];
      }
      if (now.cuts?.length) {
        log.cuts = now.cuts;
        log.uncut = blow.amount;
      }
      return now.raw;
    },
  };
}
