import { allocateSeq, type Campaign } from "@/lib/db/campaigns";
import { createDmTurn, getDmTurn, listOpenPendingRolls, saveDmTurn } from "@/lib/db/dm-turns";
import {
  getActiveEncounter,
  getEnemy,
  listEnemies,
  type Encounter,
  type EncounterEnemy,
} from "@/lib/db/encounters";
import { approachTurn, runAway } from "@/lib/dm/enemy-flight";
import { fleeHold, holdsCalm } from "@/lib/dm/flee-logic";
import { brokenTurn } from "@/lib/dm/morale-turn";
import { settleFinding } from "@/lib/dm/enemy-found";
import { sightedLine } from "@/lib/dm/enemy-found-logic";
import { hiddenNow } from "@/lib/dm/board-hidden";
import { getBattleMapForEncounter } from "@/lib/db/battle-maps";
import { getTokenByRef } from "@/lib/db/battle-maps";
import type { BattleToken } from "@/lib/battlemap/types";
import { tilesApart } from "@/lib/dm/board-reach";

import { getCampaignMessage, insertCampaignMessage, setMessageVariants } from "@/lib/db/messages";
import { getSheetById, listSheets } from "@/lib/db/sheets";
import { effectiveAcFor } from "@/lib/srd";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { trackUtilityCall } from "@/lib/dm/call-tracker";
import { invokeEngine } from "@/lib/dm/invoke";
import { requestDmMessage, requestUtilityMessage } from "@/lib/dm/model";
import { buildDmSystem } from "@/lib/dm/prompt";
import { enqueueDmJob } from "@/lib/dm/queue";
import { setDmStatus } from "@/lib/dm/status";
import { stripToolText } from "@/lib/dm/tool-text";
import { appendVariant, seedVariants, MAX_VARIANTS } from "@/lib/dm/renarrate-logic";
import {
  monsterAdjudication,
  parseMonsterDecision,
  type MonsterDecision,
} from "@/lib/dm/delegation";
import { enqueueNarrationAudio } from "@/lib/tts";
import { mergeLines } from "@/lib/dm/speech";
import { modelLines } from "@/lib/dm/speech-lines";
import { extractStoryText, stripReasoningArtifacts } from "@/lib/story-prompt";
import { canEnemyAct } from "@/lib/dm/can-act";
import { rallyTurn } from "@/lib/dm/rally-turn";
import { potionTurn } from "@/lib/dm/carried";
import { searchTurn } from "@/lib/dm/enemy-search-turn";
import { WITS_WORDS } from "@/lib/dm/intent";
import { aimHold, leavesBe, witsIn } from "@/lib/dm/wits";
import { beyondReach } from "@/lib/dm/fight-away-logic";
import { dominationOrderOf, otherSide, type CombatSide } from "@/lib/dm/combat-sides-logic";
import { sideOf, type Combatant } from "@/lib/dm/combatant";
import { isDefeated } from "@/lib/dm/knockout";
import { rankFoes } from "@/lib/dm/wits-turn";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { spellTurnHold } from "@/lib/srd/condition-effect-queries";
import { attackLine, attackStopOf, standStillLine, stillFromStop } from "@/lib/dm/turn-lines-logic";

// Assisted mode's two model-backed delegations: the AI taking the monsters'
// turn, and the AI saying a DM's beat to the table in full.
//
// Both are deliberately thin. The monsters' turn makes ONE small decision
// call per enemy and then routes the answer through invokeEngine with
// actor.kind "ai", so the dice, the reach checks, the conditions, the damage
// and the audit trail are the engine's exactly as they are when a person
// clicks the same action in the console. Nothing in this file resolves
// anything itself. The beat expansion makes ONE narration call with no tools
// at all, on the same guarantee renarrate.ts is built on: prose changes, the
// mechanical state cannot.
//
// The delegation flags are checked by the ROUTES, not here, so the console's
// explicit "run the monsters now" button still works for a DM who has the
// toggle off but wants the help once.

// ---- the monsters' turn ----

export type MonsterTurnOutcome = {
  // One line per enemy, in initiative order, for the table note and the
  // console's confirmation.
  notes: string[];
  error?: string;
};

const MONSTER_SYSTEM =
  'You play one monster\'s turn in a Dungeons & Dragons 5th Edition fight. You are given its stat block, its condition, and every player character it can see with their hit points and armour class. Choose exactly ONE thing for it to do and answer with STRICT JSON only, no code fences, shaped: {"action": "enemy_attack" | "set_condition" | "retreat" | "enemy_flees" | "hold", "targetCharacterId": string, "attack": string, "why": string}. Prefer enemy_attack and name the target by the id given to you; "attack" is the name of one attack from the stat block, or "" to let the server pick. Use retreat for one that falls back and stays in the fight (a hurt archer, a skirmisher): it Dashes away from the party. Use enemy_flees only for a beast or a coward that is badly hurt and has a reason to leave the fight. Use hold only when there is genuinely nothing it can do. Play the monster as its stat block and nature suggest: a wolf pack flanks, an archer stays back, a brute hits whoever is closest. Never invent an attack, a spell or a target that is not listed. "why" is one short clause.';

// Feet between two tokens, the same nearest-square measure the engine checks
// (src/lib/dm/board-reach.ts), so the model is told the distance its attack
// will be judged by.
function feetBetween(a: BattleToken, b: BattleToken): number {
  return tilesApart(a, b) * 5;
}


function describeEnemy(enemy: EncounterEnemy): string {
  const attacks = enemy.stats.attacks?.map((attack) => attack.name).filter(Boolean) ?? [];
  return [
    `${enemy.displayName} (CR ${enemy.cr}), ${enemy.currentHp} of ${enemy.maxHp} hit points, AC ${enemy.ac}, speed ${enemy.stats.speed || "30 ft."}.`,
    attacks.length ? `Attacks: ${attacks.join(", ")}.` : "Attacks: none listed.",
    enemy.stats.traits?.length ? `Traits: ${enemy.stats.traits.join("; ")}.` : "",
    enemy.conditions.length ? `Currently ${enemy.conditions.join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function describeFoes(
  foes: Combatant[],
  distances: Map<string, number | null>,
): string {
  return foes
    .map((foe) => {
      const body = foe.kind === "sheet" ? foe.sheet : foe.enemy;
      const feet = distances.get(foe.id);
      const where = feet === null || feet === undefined ? "" : `, ${feet} ft. away`;
      const state = body.conditions.length ? `, ${body.conditions.join(", ")}` : "";
      return `- ${foe.name} (id ${foe.id}): ${body.currentHp} of ${body.maxHp} hit points, AC ${foe.kind === "sheet" ? effectiveAcFor(foe.sheet) : foe.enemy.ac}${where}${state}`;
    })
    .join("\n");
}

// How this monster fights and whom the engine expects it to go for (issue
// 1501, step 4: its wits, src/lib/dm/intent.ts), in one line of this small
// call's own prompt. The storyteller's prompt carries none of it. Advice and
// no more: whatever target the model names is played, and the line only says
// what the engine itself would do with the turn.
function describeWits(encounter: Encounter, enemy: EncounterEnemy, likely: Combatant): string {
  const wits = witsIn(encounter, enemy);
  return `${wits ? `${WITS_WORDS[wits]} ` : ""}Likely target: ${likely.name} (id ${likely.id}).`;
}

// One decision for one monster. Returns null when the model is unreachable or
// answers with nonsense, and the caller falls back to the engine's own
// basic attack on the target its wits pick, so a delegated monster's turn
// can never silently vanish because a model was having a bad day.
async function decideMonsterTurn(
  campaign: Campaign,
  enemy: EncounterEnemy,
  foes: string,
  wits: string,
): Promise<MonsterDecision | null> {
  const { message, error } = await trackUtilityCall(campaign.id, "monster", () =>
    requestUtilityMessage(
      campaign.settings,
      [
        { role: "system", content: MONSTER_SYSTEM },
        {
          role: "user",
          content: `The monster:\n${describeEnemy(enemy)}\n\nHow it fights: ${wits}\n\n${foes}`,
        },
      ],
      { meta: { task: "monster_turn" }, timeoutMs: arcTextTimeoutMs() },
    ),
  );
  if (error) {
    return null;
  }
  return parseMonsterDecision(stripReasoningArtifacts(String(message?.content ?? "")));
}

// The living enemies in the fight, in initiative order, skipping the ones the
// engine would refuse for anyway: stunned, held, surprised, or with their
// action this round already played (issue #666: they were played anyway, and
// the table read the engine's refusal). Exported so the console can say how
// many monsters a press would move before the DM presses it. Not the
// initiative order itself: a person may run the monsters before it is set.
export function monstersReady(campaignId: string): EncounterEnemy[] {
  return livingEnemies(campaignId).filter((enemy) => !idleReason(campaignId, enemy));
}

function livingEnemies(campaignId: string): EncounterEnemy[] {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return [];
  }
  return listEnemies(encounter.id)
    .filter((enemy) => enemy.status === "alive" && enemy.currentHp > 0)
    .sort((a, b) => (b.initiative ?? 0) - (a.initiative ?? 0));
}

// Everyone standing against a side: characters by their sheets and not by
// the order, which a person may run the monsters before it is set, and the
// creatures fighting on the other side, less any the party has not been shown.
function standingAgainst(campaignId: string, encounter: Encounter, side: CombatSide): Combatant[] {
  const against = otherSide(side);
  const unseen = hiddenNow(encounter.id);
  return [
    ...listSheets(campaignId)
      .filter((sheet) => sheet.currentHp > 0 && !beyondReach(encounter, sheet.id) && sideOf(encounter, "sheet", sheet.id, sheet) === against)
      .map((sheet) => ({ kind: "sheet" as const, id: sheet.id, name: sheet.name, side: against, sheet })),
    ...listEnemies(encounter.id)
      .filter((row) => !isDefeated(row) && !unseen.has(row.id) && !beyondReach(encounter, row.id) && sideOf(encounter, "enemy", row.id, row) === against)
      .map((row) => ({ kind: "enemy" as const, id: row.id, name: row.displayName, side: against, enemy: row })),
  ];
}

// Why the engine would refuse this enemy its action now, or null.
function idleReason(campaignId: string, enemy: EncounterEnemy): "incapacitated" | "surprised" | "already_acted" | null {
  const encounter = getActiveEncounter(campaignId);
  const allowed = canEnemyAct({ enemy, encounter, kind: "action" });
  if (allowed.ok || allowed.reason === "no_initiative") {
    return null;
  }
  return allowed.reason === "incapacitated" || allowed.reason === "surprised" || allowed.reason === "already_acted" ? allowed.reason : null;
}

// The DM hands the monsters over for one pass: every living enemy acts once,
// highest initiative first.
//
// It does not consult the initiative pointer, and that is deliberate. In
// human-DM mode the pointer is the DM's (src/lib/dm/initiative.ts); the server
// never advances it on their behalf, so "whose turn is it" is a question only
// they can answer. What this does is the thing they asked for: the monsters
// take their turn, now.
export async function playMonsterTurns(campaign: Campaign): Promise<MonsterTurnOutcome> {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return { notes: [], error: "No fight is running." };
  }
  const ready = new Set(monstersReady(campaign.id).map((enemy) => enemy.id));
  if (!ready.size) {
    return { notes: [], error: "Nothing is left standing to act." };
  }
  // Every living one in order: the ones that cannot act say why, as the
  // AI's backstop does (turn-lines-logic.ts).
  const enemies = livingEnemies(campaign.id);

  // Every delegated action hangs on ONE AI turn, so the engine's own
  // per-turn bookkeeping (which enemies have already acted, which characters
  // were resolved) sees the whole pass as one turn rather than a string of
  // unrelated ones.
  const turn = createDmTurn(campaign.id, [], "ai");
  const notes: string[] = [];

  await enqueueDmJob(campaign.id, async () => {
    setDmStatus(campaign.id, "thinking");
    try {
      for (const enemy of enemies) {
        if (!ready.has(enemy.id)) {
          const idle = idleReason(campaign.id, enemy);
          if (idle === "incapacitated") {
            const by = incapacitatedBy(enemy.conditions) ?? spellTurnHold(enemy.conditions, "action") ?? "held";
            notes.push(standStillLine(enemy.displayName, { why: "incapacitated", by }));
          } else if (idle === "surprised") {
            notes.push(standStillLine(enemy.displayName, { why: "surprised" }));
          }
          continue;
        }
        // Whoever stands against it now, read inside the loop: the first
        // goblin may have dropped the target the second one was about to
        // pick. By side, as the server's own play reads it (combatant.ts):
        // the enemies for a creature the party dominates, and that creature
        // among the marks of the ones it now fights. Its friends were shown
        // to it as "the party it can see", and every blow was refused.
        const side = sideOf(encounter, "enemy", enemy.id);
        const foes = standingAgainst(campaign.id, encounter, side);
        if (!foes.length) {
          continue;
        }
        // An NPC travelling with the party is the GM's to play.
        if (enemy.npcId && side === "party") {
          notes.push(standStillLine(enemy.displayName, { why: "other" }));
          continue;
        }
        const map = getBattleMapForEncounter(encounter.id);
        const attacker = map ? getTokenByRef(map.id, enemy.id) : null;
        const distances = new Map<string, number | null>(
          foes.map((foe) => {
            const token = map ? getTokenByRef(map.id, foe.id) : null;
            return [
              foe.id,
              attacker && token ? feetBetween(attacker, token) : null,
            ];
          }),
        );

        // What the rules decide is not the model's to choose (issue #621): a
        // turned or fleeing creature runs, a calmed one holds.
        const fresh = getEnemy(enemy.id) ?? enemy;
        if (fleeHold(fresh.conditions)) {
          const everyone = listSheets(campaign.id);
          notes.push(runAway(campaign, turn, fresh, everyone, new Map(everyone.map((sheet) => [sheet.id, sheet])), fleeHold(fresh.conditions) ?? "fleeing"));
          continue;
        }
        // Nor is a broken nerve (issue 1501, morale-turn.ts): it gets away or yields.
        const table = listSheets(campaign.id);
        const broke = brokenTurn(campaign, turn, fresh, table, new Map(table.map((sheet) => [sheet.id, sheet])));
        if (broke) {
          notes.push(broke);
          continue;
        }
        // Badly hurt and carrying a healing potion, it drinks (issue 1500,
        // carried.ts): the engine's to play, as the backstop plays it.
        const drank = potionTurn(campaign, turn, fresh);
        if (drank) {
          notes.push(drank);
          continue;
        }
        // A leader whose side has broken calls it back (rally-turn.ts): the
        // engine's to play, with no word asked of the monster's model.
        const rallied = rallyTurn(campaign, turn, fresh);
        if (rallied) {
          notes.push(rallied);
          continue;
        }
        if (holdsCalm(fresh.conditions)) {
          notes.push(`${enemy.displayName} is calmed and holds.`);
          continue;
        }
        // Command's Approach walks it to its caster first; within 5 feet its turn ends.
        const drawn = approachTurn(campaign, turn, fresh, listSheets(campaign.id), new Map(listSheets(campaign.id).map((sheet) => [sheet.id, sheet])));
        if (drawn) {
          notes.push(drawn.line);
          if (drawn.ended) {
            continue;
          }
        }
        // "The party it can see": a hero its side has not found is left out
        // of what the monster's model is shown and of the fallback's nearest
        // target (issue 1501, enemy-found.ts), so its choice is not one the
        // engine then refuses. One in its side's plain view is found here.
        const inSight = foes.flatMap((foe): Combatant[] => {
          if (foe.kind !== "sheet") {
            return [foe];
          }
          const settled = settleFinding(campaign, encounter, fresh, foe.sheet);
          if (settled.note) {
            notes.push(sightedLine(foe.name));
          }
          return settled.found ? [{ ...foe, sheet: getSheetById(foe.id) ?? foe.sheet }] : [];
        });
        if (!inSight.length) {
          notes.push(searchTurn(campaign, turn, fresh, enemy.displayName) ?? standStillLine(enemy.displayName, { why: "no_target" }));
          continue;
        }
        // Whom its wits send it for among them (wits-turn.ts): said to the
        // monster's model, and played if that model gives no usable answer.
        const fight = getActiveEncounter(campaign.id) ?? encounter;
        // Nor is it shown one it cannot strike at all (its charmer, a hero in
        // another creature's belly): the model's choice of them was refused
        // and the turn lost.
        const open = inSight.filter((foe) => {
          const body = foe.kind === "sheet" ? foe.sheet : foe.enemy;
          return !aimHold(fresh, body).barred && !leavesBe(fight, fresh, body);
        });
        // A Dominate spell's order says whom it attacks, and no model is asked.
        const order = dominationOrderOf(fresh.conditions, fresh.conditionMeta as Record<string, Record<string, unknown>>);
        const sent = open.find((foe) => foe.id === order);
        const [first] = rankFoes(campaign, fight, fresh, open);
        const likely = sent ?? open.find((foe) => foe.id === first?.id);
        if (!likely) {
          notes.push(standStillLine(enemy.displayName, { why: "no_target" }));
          continue;
        }
        const decision = sent
          ? null
          : await decideMonsterTurn(
              campaign,
              enemy,
              `${side === "party" ? "The foes it can see" : "The party it can see"}:\n${describeFoes(open, distances)}`,
              describeWits(fight, fresh, likely),
            );
        // Falling back is a run from the party that keeps it in the fight:
        // a Dash and the walk away (enemy-flight.ts).
        if (decision?.action === "retreat") {
          const everyone = listSheets(campaign.id);
          notes.push(runAway(campaign, turn, fresh, everyone, new Map(everyone.map((sheet) => [sheet.id, sheet])), "falling back"));
          continue;
        }
        // No usable decision: a plain attack on the target its wits pick,
        // which is exactly what the engine's own skipped-enemy fallback does.
        const call = decision
          ? monsterAdjudication(enemy.id, decision)
          : {
              name: "enemy_attack",
              args: { enemyId: enemy.id, targetCharacterId: likely.id },
            };
        if (!call) {
          notes.push(`${enemy.displayName} holds.`);
          continue;
        }

        const outcome = await invokeEngine(campaign, { kind: "ai", turnId: turn.id }, call);
        if (!outcome.ok) {
          // The rules refusing is a real answer (out of reach, incapacitated,
          // already down). The monster's turn passes rather than being
          // retried into something the engine would allow, and the table is
          // told why in its own words: the tool's sentence, written for the
          // model, used to go to the table whole (issue #666).
          const stop = outcome.why ? attackStopOf(outcome.why.stop) : null;
          const target = foes.find((foe) => foe.id === call.args.targetCharacterId)?.name ?? "its target";
          // Its turn not come yet stops any of its actions, not only an attack.
          notes.push(
            stop === "turn"
              ? standStillLine(enemy.displayName, { why: "waiting" })
              : call.name !== "enemy_attack"
              ? `${enemy.displayName} holds.`
              : standStillLine(
                  enemy.displayName,
                  stop
                    ? stillFromStop(stop, {
                        target,
                        closedIn: Boolean(outcome.why?.movedTo),
                        ...(outcome.why?.heldGround ? { holder: outcome.why.heldGround } : {}),
                        ...(outcome.why?.stopBy ? { by: outcome.why.stopBy } : {}),
                        ...(stop === "commanded" ? { line: outcome.error } : {}),
                      })
                    : { why: "other" },
                ),
          );
          continue;
        }
        notes.push(summarizeMonsterCall(enemy, decision, outcome.result));
      }
    } finally {
      setDmStatus(campaign.id, "idle");
    }
  });

  // Same close as invokeEngine performs for a person: a parked roll keeps the
  // turn open so the answer lands on it, anything else is finished. Re-read
  // rather than closing the object created above, because every adjudication
  // in the pass wrote its own bookkeeping onto the stored row.
  const closing = getDmTurn(turn.id);
  if (closing) {
    const parked = listOpenPendingRolls(campaign.id).some(
      (pending) => pending.turnId === closing.id,
    );
    closing.status = parked ? "awaiting_rolls" : "done";
    saveDmTurn(closing);
  }

  if (notes.length) {
    const seq = allocateSeq(campaign.id);
    const message = insertCampaignMessage({
      campaignId: campaign.id,
      seq,
      authorType: "system",
      glyph: "cue-battle",
      content: `The monsters act: ${notes.join(" ")}`,
    });
    publishWithSeq(campaign.id, seq, "message_added", { message });
  }
  return { notes };
}

function summarizeMonsterCall(
  enemy: EncounterEnemy,
  decision: MonsterDecision | null,
  result: Record<string, unknown>,
): string {
  const why = decision?.why ? ` (${decision.why})` : "";
  if (typeof result.attack === "string") {
    // The same line the AI's backstop writes (turn-lines-logic.ts): an
    // attack with no swings says what happened instead of "()".
    return `${attackLine({
      name: enemy.displayName,
      target: String(result.target ?? "a hero"),
      attack: result.attack,
      swings: Array.isArray(result.swings) ? (result.swings as Array<Record<string, unknown>>) : [],
      vsAc: result.vsAc,
      fell: Boolean(result.dropped || result.dead || result.down),
      died: result.dead === true,
      note: result.note,
    })}${why}`;
  }
  return `${enemy.displayName} acts${why}.`;
}

// ---- saying a beat out loud ----

// The narration guard, in one sentence, on top of a tools-free call. A beat
// is a record of play that ALREADY happened, so the expansion has nothing to
// decide: every die is already rolled and every hit point already spent.
const EXPAND_DIRECTIVE =
  "[System] The Game Master ran this stretch at the table and wrote down what happened in one line. Say it to the players in full, in your narrating voice, as the moment they are living through. Every mechanical fact stays exactly as the GM wrote it: the same events, the same outcomes, the same people. Add colour, not consequence. Introduce no new event, no die roll, no decision and no NPC the line does not already contain, do not call any tool, and do not carry the scene past where the GM left it. Two or three short paragraphs at most.";

export type ExpandOutcome = { content: string } | { error: string };

// The AI saying a DM's beat to the table. The expansion is stored as a second
// TAKE on the beat's own message rather than as a new message, which is why
// this reuses renarrate's variant machinery: the DM's own line stays as take
// one, the prose is take two and is what the table reads, and flipping back is
// the swipe control the chat already has. Nothing new appears in the
// transcript, so chapters, compaction, retrieval and the export see one beat.
export async function expandBeat(
  campaign: Campaign,
  messageId: string,
  recent: string[],
): Promise<ExpandOutcome> {
  const message = getCampaignMessage(messageId);
  if (!message || message.campaignId !== campaign.id) {
    return { error: "That beat is gone." };
  }
  const beat = message.content.trim();
  if (!beat) {
    return { error: "There is nothing written down to say." };
  }

  const prompt = [
    { role: "system" as const, content: buildDmSystem(campaign, []) },
    ...(recent.length
      ? [{ role: "user" as const, content: `Recently at this table:\n${recent.join("\n")}` }]
      : []),
    { role: "user" as const, content: `${EXPAND_DIRECTIVE}\nThe GM wrote: ${beat}` },
  ];

  let narration = "";
  let failure = "";
  await enqueueDmJob(campaign.id, async () => {
    setDmStatus(campaign.id, "narrating");
    try {
      const { message: reply, error } = await requestDmMessage(campaign.settings, prompt, {
        // No tools at all, on top of toolChoice "none": an expansion that
        // called a tool would invent mechanics the DM already resolved by
        // hand at the table.
        toolChoice: "none",
        meta: { task: "beat_expand" },
      });
      if (error) {
        failure = "The model is unavailable; the beat stands as you wrote it.";
        return;
      }
      narration = stripToolText(extractStoryText(reply?.content)).trim();
    } finally {
      setDmStatus(campaign.id, "idle");
    }
  });

  if (failure) {
    return { error: failure };
  }
  if (!narration) {
    return { error: "The model returned nothing; the beat stands as you wrote it." };
  }
  const spoken = await modelLines(campaign, narration, `expand ${messageId}`);

  // Re-read after the call: the DM may have edited the beat while the model
  // was working.
  const current = getCampaignMessage(messageId);
  if (!current || current.campaignId !== campaign.id) {
    return { error: "That beat is gone." };
  }
  const appended = appendVariant(seedVariants(current.variants ?? [], current.content), narration);
  if (appended.capped) {
    return { error: `That is all ${MAX_VARIANTS} takes; pick one.` };
  }
  const updated = setMessageVariants(messageId, appended.variants, appended.index, mergeLines(current.speech, spoken));
  if (!updated) {
    return { error: "Could not store the spoken take." };
  }
  publishPersisted(campaign.id, "message_updated", { message: updated });
  if (campaign.gameSettings.ttsEnabled) {
    void enqueueNarrationAudio(
      campaign.id,
      updated.id,
      updated.content,
      updated.speech,
      campaign.gameSettings,
      updated.speaker ?? null,
    );
  }
  return { content: updated.content };
}
