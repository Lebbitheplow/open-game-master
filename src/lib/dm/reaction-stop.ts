// The stop for a player's reaction, before the GM's next call (issue 1247).
//
// SRD 5.1, Reactions: "a reaction is an instant response to a trigger of some
// kind, which can occur on your turn or on someone else's." The engine keeps
// each hit open for the reactions that answer it (last-hit.ts) and the Hand
// deals their cards (hand-react.ts), but nothing held the GM back: a model or
// an agent program rolled one goblin's hit and the next goblin's swing in the
// same reply, so the player saw the first hit only once the fight had moved
// past it. Counterspell was worse off: it is cast "as a creature casts a
// spell", before the spell resolves (casting-answered.ts), and no player could
// say so before the GM's own cast call ran.
//
// So a GM call made in a fight waits first, on a watch stop of power
// "reaction" (foresight.ts openStopFor, WatchCard.tsx), when a player at the
// table could still take a reaction to:
//   - a hit landed earlier in this same GM turn, on their character or on an
//     ally a reaction of theirs covers: the choices are the Hand's own
//     reaction cards for it (hand-react.ts), so the stop asks exactly when the
//     strip would offer one. What answers the hit itself (Shield, Uncanny
//     Dodge) was asked at the hit, before its damage (reaction-at-hit.ts,
//     which takes its choices from hitChoices here), so this asks for what
//     answers the damage (Hellish Rebuke, Parry), and for either after a hit no
//     stop could be made at; or
//   - the creature's spell this call is about to cast (a call that names
//     casterEnemyId and spell), when their Counterspell could answer it
//     (casting-answered.ts checkCasting, before anything is spent).
// One stop asks one player everything their one reaction could answer, and
// it records what it asked (WatchStop.asks), so a hit let stand, or a spell
// let through, is not asked about again. A hit from an earlier GM turn is not
// asked about either: its reply has been read, and what the player did next
// was their answer.
//
// The player picks a reaction, which the held call's resume runs first
// (runReactionAtStop: turn.ts runHeldCalls, backstop-resume.ts), or lets it
// stand. The clock runs only while another player is at the table, as the
// opportunity attack's ask's does (after-roll-timer.ts): alone, the game waits
// for them, and the time running out lets the hit stand. A restart keeps the
// stop open, with the time its clock had left (restart-recovery.ts).
//
// Not asked: a seat no stop reaches (an agent's, a companion's, a player away
// or on the bench: chronal-shift.ts stopReaches), a character who cannot react
// now, a table a person runs (the person paces it), and use_reaction itself.

import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { listPendingForTurn, listOpenPendingRolls, setPendingWatch, type DmTurn, type HeldCall, type PendingRoll, type WatchChoice, type WatchStop } from "@/lib/db/dm-turns";
import { getActiveEncounter, type Encounter } from "@/lib/db/encounters";
import { activePublicEncounter } from "@/lib/db/encounter-view";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { spellFactsFor } from "@/lib/content";
import { lowestSlot } from "@/lib/battlemap/hand-core";
import { offTurnReactionCards } from "@/lib/battlemap/hand-react";
import { turnFromEncounter } from "@/lib/battlemap/hand-table";
import { afterRollDeadline } from "@/lib/dm/after-roll-timer";
import { askedKey, hitAnswer } from "@/lib/dm/at-the-hit";
import { checkCasting } from "@/lib/dm/casting-answered";
import { casterStateProblem, spellHeldProblem } from "@/lib/dm/cast-rules";
import { canReactNow, stopReaches } from "@/lib/dm/chronal-shift";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import type { OpenedStop } from "@/lib/dm/held-call";
import { runHeldCallNow } from "@/lib/dm/held-call";
import type { HandCard } from "@/lib/battlemap/hand-core";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { directCardCalls, type DirectCall, type MessageIntent } from "@/lib/dm/intent-logic";
import { hitIdOf, openHits, type LastHit } from "@/lib/dm/last-hit";
import { reactionRefusal } from "@/lib/dm/reaction-gate";
import type { ToolResult } from "@/lib/dm/tool-errors";
import { sightForReaction } from "@/lib/dm/reaction-sight";
import { textKey } from "@/lib/language/text-logic";
import { isNamed } from "@/lib/srd/feature-names";
import { storerHolding } from "@/lib/srd/spell-storing";
import { says, WATCH_LINES, type WatchSay } from "@/lib/dm/watch-line";
import type { CharacterSheet } from "@/lib/schemas/sheet";

export const REACTION_POWER = "reaction" as const;

// `say`: the line in fields, for a card in another language (watch-line.ts):
// the spell's own sentence has them, a hit's prompt is the Hand card's words
// and stays the English line.
type Found = { watcher: CharacterSheet; choices: WatchChoice[]; asks: string[]; line: string; say?: WatchSay };

function argsOf(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const isReactionStop = (pending: PendingRoll) => pending.parkedFor === "watch" && pending.watch?.power === REACTION_POWER;

// What each player was already asked in this GM turn, as `${watcherId}|${ask}`.
function askedIn(turnId: string): Set<string> {
  const asked = new Set<string>();
  for (const pending of listPendingForTurn(turnId)) {
    if (!isReactionStop(pending) || !pending.characterId) continue;
    for (const key of pending.watch?.asks ?? []) asked.add(`${pending.characterId}|${key}`);
  }
  return asked;
}

const sameCall = (a: HeldCall, b: HeldCall) => (a.id && b.id ? a.id === b.id : a.name === b.name && a.rawArguments === b.rawArguments);

// Whether the call now being let go came off a reaction stop of this turn
// (its calls are still on it while they run, takeHeldCalls). Another player's
// reaction may then still stop it; a Portent stop's call is left alone, as its
// number is armed on this very run.
function releasedByReactionStop(turnId: string, call: HeldCall): boolean {
  return listPendingForTurn(turnId).some((pending) => isReactionStop(pending) && pending.status !== "pending" && pending.watch?.taken && Boolean(pending.watch.calls[0]) && sameCall(pending.watch.calls[0], call));
}

// A choice's name, told apart from another of the same name (two hits, each
// with its own Uncanny Dodge) by whom it answers.
function choiceNames(cards: Array<{ name: string; answers?: { attacker?: string } }>): string[] {
  const counts = new Map<string, number>();
  for (const card of cards) counts.set(card.name, (counts.get(card.name) ?? 0) + 1);
  return cards.map((card) => ((counts.get(card.name) ?? 0) > 1 && card.answers?.attacker ? `${card.name} (${card.answers.attacker})` : card.name));
}

// A record that did something to the character: an attack with a swing that
// hit, or a fall, a spell's missiles or an effect's damage.
const landed = (hit: LastHit) => hit.source !== "attack" || hit.swings.some((swing) => swing.hit);

function turnedOnto(card: HandCard, calls: DirectCall[], view: PublicEncounter, sheets: CharacterSheet[]) {
  return (card.pickOf ?? []).flatMap((id) => {
    const sheet = sheets.find((entry) => entry.id === id);
    const name = sheet?.name ?? view.enemies.find((enemy) => enemy.id === id)?.name;
    const onto = sheet ? { targetCharacterId: id } : { targetEnemyId: id };
    return name ? [{ card, name: `${card.name}, onto ${name}`, calls: calls.map((one) => ({ ...one, args: { ...one.args, ...onto } })) }] : [];
  });
}

// The reactions `watcher` could take to a hit of this GM turn they were not
// yet asked about: the Hand's live reaction cards that answer one. A card
// answers the record it names, and Shield, offered once against the earliest
// hit since its +5 covers every hit after it, is asked again only for a new
// hit that landed, not for a later miss. No other is asked again for a hit the
// player let stand: every later blow once brought the whole list back. Each is
// one the server would take now: measured from where the watcher stands, and
// what they can see from there (reaction-sight.ts).
//
// `at`: the one hit whose damage is still to roll, and which reactions may be
// taken to it then (reaction-at-hit.ts).
export function hitChoices(campaignId: string, turnId: string, watcher: CharacterSheet, sheets: CharacterSheet[], asked: Set<string>, at?: { hitId: string; fits: (feature: string) => boolean }): Omit<Found, "watcher"> | null {
  const struck = sheets.map((sheet) => ({ sheet, hits: openHits(campaignId, sheet.id).filter((hit) => (at ? hitIdOf(hit) === at.hitId : hit.dmTurn === turnId)) })).filter((entry) => entry.hits.length);
  if (!struck.length) return null;
  const thisTurn = new Set(struck.flatMap((entry) => entry.hits.map(hitIdOf)));
  const unasked = new Map(struck.map((entry) => [entry.sheet.id, entry.hits.filter((hit) => !asked.has(`${watcher.id}|hit:${hitIdOf(hit)}`))]));
  const unaskedIds = new Set([...unasked.values()].flat().map(hitIdOf));
  if (!unaskedIds.size) return null;
  const view = activePublicEncounter(campaignId);
  if (!view) return null;
  // Cutting Words keeps its card after the hit, for the damage roll: the bard
  // let the blow go by once, and the card is there without the table waiting.
  const words = askedKey("Cutting Words", watcher.id);
  const letGo = new Set(struck.flatMap((entry) => entry.hits).filter((hit) => hit.swings.some((swing) => swing.asked?.includes(words))).map(hitIdOf));
  const fits = (feature: string, hitId: string | undefined) => (at ? at.fits(feature) : !(letGo.has(hitId ?? "") && isNamed(feature, "cutting words")));
  const encounter = getActiveEncounter(campaignId);
  const foes = [...view.enemies.filter((enemy) => enemy.status === "alive"), ...sheets.filter((sheet) => sheet.id !== watcher.id)];
  const cards = offTurnReactionCards([{ sheet: watcher, turn: turnFromEncounter(view, watcher, { myTurn: false }), foes, ...(encounter ? sightForReaction(encounter, watcher) : {}) }], view.lastHits ?? [], sheets, view.lastSaves ?? [])
    .filter((card) => {
      const hitId = card.answers?.hitId;
      if (card.cost !== "reaction" || card.disabled || card.compose || !hitId || !thisTurn.has(hitId)) return false;
      return unaskedIds.has(hitId) || (card.answers?.andLater === true && (unasked.get(card.answers.characterId) ?? []).some(landed));
    })
    .flatMap((card) => {
      const calls = directCardCalls(card.intent as MessageIntent, watcher.id) ?? [];
      // A blow turned onto somebody asks whom: a choice for each creature the
      // server would let it land on (PublicLastHit.turnsOnto).
      return calls.length && card.pickOf ? turnedOnto(card, calls, view, sheets) : [{ card, name: card.name, calls }];
    })
    .filter((entry) => entry.calls.length > 0 && fits(String(entry.calls.at(-1)?.args.feature ?? ""), entry.card.answers?.hitId));
  if (!cards.length) return null;
  const names = choiceNames(cards.map((entry) => ({ name: entry.name, answers: entry.card.answers })));
  const choices: WatchChoice[] = cards.map((entry, index) => ({ name: names[index], rolls: [], calls: entry.calls.map((one) => ({ name: one.name, args: one.args })) }));
  // Every record on the characters asked about is asked now, a miss among
  // them: one let pass is not asked about again.
  const asks = [...new Set(cards.flatMap((entry) => (unasked.get(entry.card.answers!.characterId) ?? []).map((hit) => `hit:${hitIdOf(hit)}`)))];
  return { choices, asks, line: `${cards[0].card.prompt ?? "A hit landed"}.` };
}

// Whether `sheet` could Counterspell `spell` from this creature now: the
// spell held with a 3rd-level slot or better left (or a ring that stores
// it), able to cast and to react, and every refusal of checkCasting passed.
function canCounter(campaignId: string, encounter: Encounter, sheet: CharacterSheet, enemyId: string, spell: string): boolean {
  const held = !spellHeldProblem(sheet, "Counterspell", spellFactsFor("Counterspell")) && lowestSlot(sheet, 3) !== null;
  const ring = storerHolding(sheet.equipment ?? [], "Counterspell") !== null;
  if ((!held && !ring) || casterStateProblem(sheet) || reactionRefusal(campaignId, sheet, encounter, "Counterspell")) return false;
  return !("error" in checkCasting({ encounter, sheet, targetEnemyId: enemyId, spell }));
}

// Counterspell against the creature's spell this call is about to cast.
function castChoices(campaignId: string, encounter: Encounter, call: HeldCall, watcher: CharacterSheet, asked: Set<string>): Omit<Found, "watcher"> | null {
  const args = argsOf(call.rawArguments);
  const spell = typeof args.spell === "string" ? args.spell.trim() : "";
  const ref = typeof args.casterEnemyId === "string" ? args.casterEnemyId : "";
  const enemy = spell && ref ? resolveEnemyRef(encounter.id, ref) : null;
  if (!enemy || enemy.status !== "alive") return null;
  const key = `cast:${enemy.id}:${textKey(spell)}:${call.id ?? call.rawArguments}`;
  if (asked.has(`${watcher.id}|${key}`) || !canCounter(campaignId, encounter, watcher, enemy.id, spell)) return null;
  return {
    choices: [{ name: "Counterspell", rolls: [], calls: [{ name: "use_reaction", args: { characterId: watcher.id, feature: "Counterspell", spell, targetEnemyId: enemy.id } }] }],
    asks: [key],
    ...says(WATCH_LINES.casting, { who: enemy.displayName, spell }),
  };
}

// The first player at the table whose reaction could answer something now,
// with everything it could answer.
function reactionFor(campaign: Campaign, turn: DmTurn, call: HeldCall): Found | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter || !encounter.orderReady) return null;
  const sheets = listSheets(campaign.id);
  const reachable = sheets.filter((sheet) => stopReaches(campaign.id, sheet) && canReactNow(campaign.id, sheet));
  if (!reachable.length) return null;
  const asked = askedIn(turn.id);
  for (const watcher of reachable) {
    const cast = castChoices(campaign.id, encounter, call, watcher, asked);
    const hits = hitChoices(campaign.id, turn.id, watcher, sheets, asked);
    if (!cast && !hits) continue;
    return {
      watcher,
      choices: [...(cast?.choices ?? []), ...(hits?.choices ?? [])],
      asks: [...(cast?.asks ?? []), ...(hits?.asks ?? [])],
      line: [cast?.line, hits?.line].filter(Boolean).join(" "),
      ...(cast?.say && !hits ? { say: cast.say } : {}),
    };
  }
  return null;
}

// The stop before this call, opened, or null when nobody's reaction waits on
// it. `answered`: the call was just let go by a stop. Registered for
// held-call.ts runHeld, which cannot import this module.
export function reactionStopFor(campaign: Campaign, turn: DmTurn, call: HeldCall, answered: boolean): string | null {
  if (turn.actor === "human_dm" || call.name === "use_reaction" || (answered && !releasedByReactionStop(turn.id, call))) {
    return null;
  }
  const found = reactionFor(campaign, turn, call);
  if (!found) {
    return null;
  }
  const deadline = afterRollDeadline(campaign.id, found.watcher.userId) ?? null;
  const stop: OpenedStop = { watcher: found.watcher, power: REACTION_POWER, choices: found.choices, asks: found.asks, deadline };
  return globalThis.__odmOpenStop?.(campaign, turn.id, [call], stop, found.line, found.say) ?? null;
}

globalThis.__odmReactionStop = reactionStopFor;

// The calls the watcher's pick runs, or none: they let it stand, it ran out,
// or the stop is not a reaction's. Nor at a hit whose damage is still to roll:
// the held call reads that answer where it reaches the hit (reaction-at-hit.ts).
export function reactionCallsOf(stop: WatchStop): Array<{ name: string; rawArguments: string }> {
  if (stop.power !== REACTION_POWER || !stop.shift || stop.hit) return [];
  const picked = stop.choices?.[stop.chosen ?? 0];
  return (picked?.calls ?? []).map((one) => ({ name: one.name, rawArguments: JSON.stringify(one.args) }));
}

// The reaction picked at a stop, run before the calls it held, as the
// engine runs any held call (a roll in it may still wait on its player).
// What the GM is told of it, or null when nothing was picked.
export function runReactionAtStop(campaign: Campaign, turn: DmTurn, watcherName: string, stop: WatchStop): ToolResult | null {
  const calls = reactionCallsOf(stop);
  if (!calls.length) return null;
  const picked = stop.choices?.[stop.chosen ?? 0]?.name ?? "a reaction";
  const results: ToolResult[] = [];
  for (const call of calls) {
    try {
      results.push(runHeldCallNow(campaign, turn, { name: call.name, rawArguments: call.rawArguments, toolCallId: null }) ?? { error: `${call.name} could not be run.`, retry: true });
    } catch (error) {
      console.error(`[reaction-stop] ${call.name} threw:`, error);
      results.push({ error: `${call.name} failed on the server, so nothing came of it.`, retry: true });
    }
  }
  const result = results.at(-1) ?? {};
  const refused = typeof result.error === "string";
  return {
    note: refused
      ? `Before this call ran, ${watcherName}'s player chose ${picked} as a reaction, and the server refused it: ${result.error}`
      : `Before this call ran, ${watcherName}'s player took ${picked} as a reaction; the server resolved it (below). Narrate it, then what this call did.`,
    result,
  };
}

// What a reaction did, not yet told to the GM when the calls after it were
// held again behind a newer stop: it rides on that stop to the answer of the
// first call it lets go (turn.ts runHeldCalls).
export function carryReactionNote(turnId: string, note: Record<string, unknown> | null) {
  if (!note) return;
  const newest = listPendingForTurn(turnId).filter((pending) => pending.parkedFor === "watch" && pending.status === "pending" && pending.watch).at(-1);
  if (newest?.watch) {
    setPendingWatch(newest.id, { ...newest.watch, reactedFirst: newest.watch.reactedFirst ? { ...note, later: newest.watch.reactedFirst } : note });
  }
}

// A reaction card played from the Hand while a stop waits on that very
// character: it answers the stop, so the call held behind it goes on with the
// reaction first rather than after it. The stop's id once answered, or null
// when no stop waits on them or the card names nothing the engine can run. At a
// hit whose damage is still to roll, only what answers that hit does: a card for
// an earlier one (it names its hit), or for damage taken, is played on its own.
export function answerReactionStopWithCard(campaignId: string, characterId: string, intent: MessageIntent, answer: (pendingId: string, chosen: number) => boolean): string | null {
  const pending = listOpenPendingRolls(campaignId).find((entry) => isReactionStop(entry) && entry.characterId === characterId);
  const calls = pending?.watch ? directCardCalls(intent, characterId) : null;
  if (!pending?.watch || !calls?.length) return null;
  const campaign = pending.watch.hit ? getCampaignById(campaignId) : null;
  const holder = getSheetById(characterId);
  if (pending.watch.hit && (intent.hit || !campaign || !holder || !hitAnswer(campaign, holder, String(calls.at(-1)?.args.feature ?? "")))) return null;
  const choice: WatchChoice = { name: intent.feature ?? intent.spell ?? "Reaction", rolls: [], calls: calls.map((one) => ({ name: one.name, args: one.args })) };
  const choices = [...(pending.watch.choices ?? []), choice];
  if (!setPendingWatch(pending.id, { ...pending.watch, choices })) return null;
  return answer(pending.id, choices.length - 1) ? pending.id : null;
}
