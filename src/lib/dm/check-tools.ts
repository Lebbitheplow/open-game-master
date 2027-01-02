import { unnoticedNote } from "@/lib/dm/check-outcome-logic";
import { recordRoll } from "@/lib/dm/roll-record";
import { petsNoticing } from "@/lib/dm/pet-notice";
import { partyKeen } from "@/lib/dm/party-traits-logic";
import { checkParts, checkSaid, saidCheckParts, sheetTarget } from "@/lib/roll-parts";
import { dungeonDelverNotices, hasDungeonDelver } from "@/lib/srd/feat-combat";
import { CHECK_KEY_PROPERTIES, named, NONE } from "@/lib/dm/roll-about";
import { CHECK_KEY_FIELDS } from "@/lib/dm/roll-args";
import { normalizeSkill } from "@/lib/dm/arg-coerce";
import { fieldsTaken } from "@/lib/dm/roll-fields";
import { hiddenThingIn, takenNote, type TakenFields } from "@/lib/dm/roll-fields-logic";
import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById } from "@/lib/db/sheets";
import type { DmTurn } from "@/lib/db/dm-turns";
import { computeSheetDerived, findSkill, SRD_SKILLS } from "@/lib/srd";
import { dcForDifficulty, difficultyOfDc, normalizeDifficulty } from "@/lib/srd/dc";
import { strictnessShift } from "@/lib/dm/safety-logic";
import { resolveRollExpression, resolveSheetRef, rollsMade } from "@/lib/dm/rolls";
import { getActiveEncounter } from "@/lib/db/encounters";
import { revealNoticed } from "@/lib/dm/board-secrets";
import { itemCheckRiders } from "@/lib/srd/item-check-riders";
import { heldDieWaits, rollExtrasFor, spendRollCarriers } from "@/lib/dm/forced-save";
import { rollCharacterD20 } from "@/lib/dm/character-roll";
import { heroFell } from "@/lib/characters/fallen-logic";
import { canAct } from "@/lib/dm/can-act";
import { rollEffectExtras } from "@/lib/dm/effect-tools";
import { exhaustionRollState, mergeAdvantage, rollDerivation, type AdvantageState } from "@/lib/dm/condition-logic";
import { conditionRollRiders } from "@/lib/srd/condition-effects";
import type { RollArgs } from "@/lib/dm/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { getActiveBattleMap } from "@/lib/battlemap/view";
import { normalizeClock } from "@/lib/dm/calendar";
import { getClock } from "@/lib/db/clock";
import { lightHangsOnSense, senseInLight, senseTaken, sightPassiveShift, unawareReason } from "@/lib/dm/notice-logic";
import { otherSense } from "@/lib/dm/light-words";
import { boardLightFor, lightForSheet, offBoardAmbient, rollerLight } from "@/lib/dm/place-light";
import { unlitLightNote } from "@/lib/dm/light-timers";
import { dimLightSpares } from "@/lib/dm/dim-sight";
import { contestedBy, marchStealthProblem, type Opponent, rollContest, tieMeans } from "@/lib/dm/roll-gates";
import { weatherPerceptionRider } from "@/lib/srd/weather";
import { obscuredFor, silencedImmunity } from "@/lib/dm/zone-rules";
import { senseCheckFailure } from "@/lib/srd/sense-checks";
import { sightRotPenalty } from "@/lib/srd/afflictions";
import { badArguments, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { deedUnasked, swayUnasked } from "@/lib/dm/player-word";
import { companionCheckRefusal } from "@/lib/dm/companion-question";
import { deedCheck, swaySkill } from "@/lib/dm/player-word-logic";
import { npcDeceiver, seeThroughActs } from "@/lib/dm/scheme-tools";
import { assumedDc, checkTask, ruleDc, settleCheck } from "@/lib/dm/check-memory";
import { textKey } from "@/lib/language/text-logic";

// Two exploration-pillar tools that were pure narration before: a group skill
// check resolved by the 5e "half the group succeeds" rule, and a passive
// notice gate that decides who spots a hidden thing from passive scores
// instead of the model simply declaring it. Both lean on the same difficulty
// ladder request_roll now uses (src/lib/srd/dc.ts), so a "hard" lock, a "hard"
// group climb, and a "hard" hidden door all read DC 20.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const CHECK_TOOL_NAMES = ["group_check", "check_notice"] as const;

const DIFFICULTY_ENUM = [
  "very_easy",
  "easy",
  "moderate",
  "hard",
  "very_hard",
  "nearly_impossible",
] as const;

export const checkTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "group_check",
      description:
        "Resolve one skill (or raw ability) check attempted by several characters at once. The server rolls each named character from their real sheet and reports who passed. Call it BEFORE narrating the outcome; narrate exactly what it reports.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          skill: {
            type: "string",
            enum: SRD_SKILLS.map((skill) => skill.id),
            description: "Which skill everyone rolls. Give this or ability.",
          },
          ability: {
            type: "string",
            enum: ["str", "dex", "con", "int", "wis", "cha"],
            description: "A raw ability check when no skill fits. Give this or skill.",
          },
          characterIds: {
            type: "array",
            items: { type: "string" },
            description:
              "Exact characterIds from GAME STATE taking part. Omit to include the whole party.",
          },
          difficulty: {
            type: "string",
            enum: [...DIFFICULTY_ENUM],
            description: "How hard the shared task is; the server sets the DC. Prefer this over dc.",
          },
          dc: { type: "integer", description: "An exact DC, only when a specific number is called for." },
          reason: { type: "string", description: "Short note on what the group is attempting." },
          ...CHECK_KEY_PROPERTIES,
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "check_notice",
      description:
        "Who PASSIVELY notices a hidden thing the party is not searching for; pace, light and unconsciousness count. A sneaking hero being seen is their Stealth roll instead.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          sense: {
            type: "string",
            enum: ["perception", "insight", "investigation"],
            description:
              "Which passive score decides it. Default: 'perception'. Perception: traps, ambushers, sounds; insight: a lie, a hidden motive; investigation: a concealed mechanism or clue.",
          },
          by: {
            type: "string",
            enum: ["sight", "hearing"],
            description:
              "Perception only: whether the thing is seen or heard. Default: 'sight'. Off the battle map the server applies the light and a fast pace; a sound ignores the light.",
          },
          light: {
            type: "string",
            enum: ["bright", "dim", "dark"],
            description:
              "Off the battle map, the light where the party is, when you know it. Omit it and the server reads it from the location and the hour.",
          },
          againstEnemyId: {
            type: "string",
            description:
              "A creature of the running fight hiding (or lying, for insight): exact enemyId from GAME STATE. The server rolls its Stealth (or Deception) to set the DC. Out of a fight, use againstMonster.",
          },
          againstMonster: {
            type: "string",
            description: "Out of a fight, who hides or lies: a bestiary creature, or for insight a tracked NPC's exact name. For insight an AI companion's exact name works too. The server rolls its Stealth or Deception to set the DC.",
          },
          difficulty: {
            type: "string",
            enum: [...DIFFICULTY_ENUM],
            description: "How hard the thing is to spot; the server sets the DC. Prefer this over dc.",
          },
          dc: { type: "integer", description: "An exact spot DC, only when a specific number is called for." },
          about: {
            type: "string",
            enum: ["traps_and_secret_doors", NONE],
            description: "Perception or investigation: 'traps_and_secret_doors' for a trap or a secret door, or 'none'.",
          },
          characterIds: {
            type: "array",
            items: { type: "string" },
            description: "Exact characterIds from GAME STATE who could notice. Omit to test the whole party.",
          },
          reason: { type: "string", description: "Short note on the hidden thing." },
        },
        required: [],
      },
    },
  },
];

// Turns a difficulty tier and/or explicit dc into a concrete DC, tier label,
// and any error. Shared by both tools; an explicit dc wins over the tier.
function resolveDc(
  difficulty: unknown,
  dc: unknown,
  shift = 0,
  // The storyteller's call: one with no difficulty is rolled at moderate, and
  // told so, in place of being sent back.
  assume = false,
): { dc: number; label: string; assumed?: string } | ToolError {
  const explicit = typeof dc === "number" && Number.isFinite(dc) ? Math.round(dc) : null;
  const tier = normalizeDifficulty(difficulty);
  const value = explicit ?? (tier ? dcForDifficulty(tier, shift) : null);
  if (value === null && assume) {
    const moderate = dcForDifficulty("moderate", shift);
    return { dc: moderate, label: difficultyOfDc(moderate), assumed: `No difficulty was sent, so it was judged at moderate (DC ${moderate}). Send difficulty next time.` };
  }
  if (value === null) {
    return { error: "Pass a difficulty tier (very_easy .. nearly_impossible) or an exact dc.", retry: true };
  }
  return { dc: value, label: difficultyOfDc(value) };
}

// The characters a group tool acts on: the named ones, or the whole party
// when none are named. Bad ids are dropped; an all-bad list is an error.
function resolveTargets(
  ids: unknown,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): CharacterSheet[] {
  if (!Array.isArray(ids) || !ids.length) {
    // Nobody named is the party as it stands: the dead left behind are none of
    // it (one the GM names by id still counts as a failure, below).
    return sheets.filter((sheet) => !heroFell(sheet));
  }
  const resolved: CharacterSheet[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const sheet = resolveSheetRef(typeof id === "string" ? id : undefined, sheets, sheetsById);
    if (sheet && !seen.has(sheet.id)) {
      seen.add(sheet.id);
      resolved.push(sheet);
    }
  }
  return resolved;
}

// ---- group_check ----

const groupCheckSchema = z.object({
  ...CHECK_KEY_FIELDS,
  // "Wisdom (Perception)" is Perception, as request_roll reads it
  // (arg-coerce.ts normalizeSkill): sent so, the group failed on totals of 0.
  skill: z.preprocess(normalizeSkill, z.string().optional()),
  ability: z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  characterIds: z.array(z.string()).optional(),
  difficulty: z.unknown().optional(),
  dc: z.unknown().optional(),
  reason: z.string().optional(),
});

export function handleGroupCheck(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // Who the group is up against, for one hero's contest that stands for
  // several (group-sneak.ts): one roll of theirs sets the bar for everyone.
  opponent?: Opponent,
): ToolResult {
  let args: z.infer<typeof groupCheckSchema>;
  try {
    args = groupCheckSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: group_check needs a skill or ability and a difficulty.", error, rawArguments);
  }
  if (!args.skill && !args.ability) {
    return { error: "group_check needs a skill (e.g. stealth) or an ability (e.g. str).", retry: true };
  }
  // A normal or fast march allows no stealth (src/lib/dm/roll-gates.ts).
  const marching = marchStealthProblem(campaign.id, args.skill);
  if (marching) {
    return marching;
  }
  const sent = resolveDc(args.difficulty, args.dc, strictnessShift(campaign.gameSettings.gm?.strictness ?? "standard"), turn.actor === "ai");
  if ("error" in sent) {
    return sent;
  }
  const targets = resolveTargets(args.characterIds, sheets, sheetsById);
  if (!targets.length) {
    return { error: "No valid characters for the group check; use characterIds from GAME STATE.", retry: true };
  }
  const kind = args.skill ? "skill_check" : "ability_check";
  // A repeated try at the same task keeps its DC, for a group as for one
  // character (check-memory.ts); a person at the console rules freely. The
  // tool carries no field for what made a task harder (request_roll's
  // `harder`): its definition rides the trimmed prompt, which has no room
  // for one, and a group's task that changed is told as a new task in its
  // reason.
  const checked = { skill: args.skill ? (findSkill(textKey(args.skill).replace(/[\s-]+/g, "_"))?.id ?? args.skill) : null, ability: args.skill ? null : (args.ability ?? null) };
  const task = checkTask(campaign, sheets.map((sheet) => sheet.name), checked, args.reason);
  // With no difficulty sent, the DC the same task stood at (check-memory.ts).
  const assumed = sent.assumed && !opponent ? assumedDc(campaign, task) : null;
  const ruling = turn.actor === "ai" && !opponent ? ruleDc(campaign, task, assumed?.dc ?? sent.dc, undefined) : null;
  // A group's check is each participant's attempt, held to the words as
  // request_roll holds one character's (invoke-roll.ts): a question sways
  // no one and chooses no climb (issue 1189: "How do we get up there?" rolled
  // the whole party's Athletics).
  // Nor does a companion asked only what they can cast roll in place of the
  // spell (issue 1214, companion-question.ts).
  const unasked =
    (swaySkill(args.skill)
      ? targets.map((sheet) => swayUnasked(campaign.id, turn, sheet, args.skill)).find(Boolean)
      : deedCheck({ kind, skill: args.skill, ability: args.ability })
        ? deedUnasked(campaign.id, turn, targets, args.skill)
        : null) ?? targets.map((sheet) => companionCheckRefusal(campaign, turn.id, getSheetById(sheet.id) ?? sheet)).find(Boolean);
  if (unasked) {
    return unasked;
  }
  // The sense each participant's check was made by where the call named none.
  const sensed = new Map<string, "sight" | "hearing" | "none">();
  const senseNotes: string[] = [];
  // A trait a participant holds may read a field the model left unnamed: the
  // server takes it from the record for that participant, as request_roll
  // does (src/lib/dm/roll-fields.ts).
  const filled = new Map<string, TakenFields>();
  const taken: string[] = [];
  if (turn.actor === "ai") {
    const keyed = { kind, skill: args.skill, ability: args.ability, about: args.about, creature: args.creature, terrain: args.terrain, by: args.by, reason: args.reason } as RollArgs;
    for (const sheet of targets) {
      const fresh = getSheetById(sheet.id) ?? sheet;
      const took = fieldsTaken(campaign, fresh, keyed, { light: rollerLight(campaign.id, fresh, args.seenIn) });
      if (took) {
        filled.set(sheet.id, took.fields);
        taken.push(...took.taken);
      }
    }
    // The light a participant stands in decides a check by sight, read only
    // when the call names the sense (invoke-roll.ts asks request_roll alike).
    // The light answers it (notice-logic.ts senseInLight): in the dark a
    // group goes by ear, and in dim light by sight at disadvantage.
    const unlit = args.by === undefined ? targets.filter((sheet) => filled.get(sheet.id)?.by === undefined && lightHangsOnSense(rollerLight(campaign.id, getSheetById(sheet.id) ?? sheet, args.seenIn), args.skill, Boolean(dimLightSpares(sheet)))) : [];
    for (const sheet of unlit) {
      const light = rollerLight(campaign.id, getSheetById(sheet.id) ?? sheet, args.seenIn);
      const sense = senseInLight(light, campaign.gameSettings.tableLanguage === "english" ? otherSense(args.reason ?? "") : null);
      sensed.set(sheet.id, sense);
      senseNotes.push(senseTaken(sheet.name, light, sense));
    }
  }

  // Thrown once nothing can refuse the group's own rolls, as for one hero.
  const contest = opponent ? rollContest(campaign, turn, opponent, { skill: args.skill, ability: args.ability }) : null;
  const bar = contest?.dc ?? ruling?.dc;
  const dc = bar === undefined ? sent : { dc: bar, label: difficultyOfDc(bar) };
  const results: Array<{ name: string; total: number; success: boolean; why?: string }> = [];
  for (const stale of targets) {
    const sheet = getSheetById(stale.id) ?? stale;
    const rollArgs = {
      kind,
      skill: args.skill,
      ability: args.ability,
      about: args.about,
      creature: args.creature,
      terrain: args.terrain,
      by: args.by ?? sensed.get(sheet.id),
      ...filled.get(sheet.id),
    } as unknown as RollArgs;
    // The dead take no part, and count as a failure for the group; so do
    // those who cannot act, at 0 hit points, asleep or turned to stone (SRD
    // 5.1: "incapacitated ..., can't move or speak, and is unaware of its
    // surroundings"; finding doors-14 of the 2026-11-09 gap sweep).
    if (!canAct({ sheet, encounter: null, kind: "action" }).ok) {
      results.push({ name: sheet.name, total: 0, success: false, why: "cannot act, so nothing was rolled for them" });
      continue;
    }
    const waits = heldDieWaits(sheet, dc.dc);
    const resolved = resolveRollExpression(
      rollArgs,
      sheet,
      { ...rollExtrasFor(campaign, sheet, rollArgs.kind), ...(args.seenIn ? { light: rollerLight(campaign.id, sheet, args.seenIn) } : {}), keepHeldDie: waits },
    );
    if ("error" in resolved || "autoFail" in resolved) {
      // An auto-fail (paralysis) or an unresolvable skill counts as a failed
      // participant rather than aborting the whole group's attempt.
      // It says why: a bare 0 read as a roll of 0.
      results.push({ name: sheet.name, total: 0, success: false, why: "error" in resolved ? resolved.error : `fails with no roll: ${resolved.notes.join("; ")}` });
      continue;
    }
    // An inspiration die or a held Help is spent by the roll it rides.
    spendRollCarriers(campaign.id, sheet.id, resolved.spendInspiration);
    // "Aria: group stealth check", said in fields: the check is the skill or
    // the ability the resolver says it is, by its id.
    const parts = saidCheckParts(resolved.parts ?? checkParts({ ability: args.ability }), checkSaid("group"), sheetTarget(sheet));
    // Each player's own d20 (src/lib/dm/character-roll.ts): a seat on
    // physical dice rolls theirs (issue #896), and the group is settled once
    // every roll is in.
    const rolled = rollCharacterD20(campaign, sheet, {
      kind,
      expression: resolved.expression,
      parts,
      dc: dc.dc,
      ...(args.reason ? { reason: args.reason } : {}),
      settleHeldDie: waits,
    });
    recordRoll({
      campaignId: campaign.id,
      characterId: sheet.id,
      requestedBy: "dm",
      kind,
      parts,
      dc: dc.dc,
      result: rolled,
      turn,
    });
    results.push({ name: sheet.name, total: rolled.total, success: rolled.total >= dc.dc });
  }

  const successes = results.filter((entry) => entry.success).length;
  const passed = successes * 2 >= results.length;
  // What the miss means and costs, and the try put on record.
  const means = contest ? null : settleCheck(campaign, turn.id, "", checked, task, { reason: args.reason ?? "", dc: dc.dc, success: passed, total: null, group: true });
  return {
    ok: true,
    check: args.skill ?? args.ability,
    dc: dc.dc,
    difficulty: dc.label,
    successes,
    total: results.length,
    passed,
    results,
    ...(ruling?.kept ? { dcNote: `rolled at DC ${ruling.dc}, not the ${ruling.kept.sent} sent: this is the same task as before ("${ruling.kept.prior.reason}"), and a repeated try keeps its DC. A task that has changed is told as the new task it is in reason.` } : {}),
    ...(assumed ? { difficultyNote: assumed.note } : {}),
    ...(contest ? { contest: `${contest.name} rolled ${contest.skill} ${contest.total}; ${tieMeans(contest)}.` } : {}),
    ...(senseNotes.length ? { senseNotes } : {}),
    ...(taken.length ? { taken: takenNote(taken) } : {}),
    ...(means ? { means } : {}),
    note: passed
      ? `The group succeeds: ${successes} of ${results.length} made it, at least half. Narrate the shared success.`
      : `The group fails: only ${successes} of ${results.length} made it, short of half. Narrate the shared setback.`,
  };
}

// ---- check_notice ----

const checkNoticeSchema = z.object({
  sense: z.enum(["perception", "insight", "investigation"]).optional(),
  by: z.enum(["sight", "hearing"]).optional(),
  light: z.enum(["bright", "dim", "dark"]).optional(),
  againstEnemyId: z.string().max(80).optional(),
  againstMonster: z.string().max(80).optional(),
  difficulty: z.unknown().optional(),
  dc: z.unknown().optional(),
  characterIds: z.array(z.string()).optional(),
  about: z.enum(["traps_and_secret_doors", NONE]).optional(),
  reason: z.string().optional(),
});

// The passive score a sense reads. Perception carries its feat/feature bonus
// (Observant, keen senses) through the derived value; insight/investigation
// take the plain 10 + skill modifier, which is faithful for all but the rare
// Observant investigator and keeps the gate simple. Exported for the
// surprise check an ambush makes (src/lib/dm/encounter-open.ts).
export function passiveScore(
  campaign: Campaign,
  sheet: CharacterSheet,
  sense: "perception" | "insight" | "investigation",
  situational: AdvantageState[] = [],
  // The sense a notice relies on, for a form's or a summon's keen one.
  by?: string,
) {
  const derived = computeSheetDerived(sheet);
  const base =
    sense === "perception"
      ? derived.passivePerception
      : sense === "investigation"
        ? derived.passiveInvestigation
        : 10 + (derived.skills[sense] ?? 0);
  const keen = sense === "perception" && partyKeen(sheet, by);
  return base + passiveModifier(campaign, sheet, sense, keen ? [...situational, "advantage"] : situational);
}

// A passive check takes -5 when the character would roll the check at
// disadvantage and +5 at advantage (SRD 5.1, Passive Checks): the same
// conditions, exhaustion and lasting effects an active check reads, plus
// what an effect adds to checks outright. `situational` is what the moment
// adds (dim light, fog, an obscured zone, Dungeon Delver): merged with the
// rest, so two disadvantages are still -5, not -10 (SRD 5.1, Advantage and
// Disadvantage: "you don't roll more than one additional d20").
function passiveModifier(
  campaign: Campaign,
  sheet: CharacterSheet,
  sense: "perception" | "insight" | "investigation",
  situational: AdvantageState[],
): number {
  const ability = sense === "investigation" ? "int" : "wis";
  const effect = rollEffectExtras(campaign.id, sheet.id, "skill_check");
  // Items that ride checks (Eyes of the Eagle, a Stone of Good Luck, a Hat
  // of Mental Acuity's Wisdom), and the ones that hinder them.
  const items = itemCheckRiders(sheet.equipment, sense, { ability });
  const state = mergeAdvantage([
    ...rollDerivation(sheet.conditions, "skill_check", ability).sources,
    exhaustionRollState(sheet.exhaustion ?? 0, "skill_check").advantage,
    ...conditionRollRiders(sheet.conditions, "check", ability).advantageSources,
    ...(effect.effectAdvantage ? ["advantage" as const] : []),
    ...(effect.effectDisadvantage ? ["disadvantage" as const] : []),
    ...(items.advantage ? ["advantage" as const] : []),
    ...(items.disadvantage ? ["disadvantage" as const] : []),
    ...situational,
  ]);
  const swing = state === "advantage" ? 5 : state === "disadvantage" ? -5 : 0;
  // Sight rot's penalty (src/lib/srd/afflictions.ts); its blindness at -5 is
  // the blinded condition's own.
  const rot = sense === "insight" ? 0 : sightRotPenalty(sheet.conditions);
  return swing + (effect.effectBonus ?? 0) + items.bonus - rot;
}

export const OWN_STEALTH_NOTE =
  "This settles only what the party notices. Whether a character of the party is seen or heard as they sneak or hide is their own Stealth: request_roll kind skill_check skill stealth, againstMonster naming who watches, before you narrate it.";

export function handleCheckNotice(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: z.infer<typeof checkNoticeSchema>;
  try {
    args = checkNoticeSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: check_notice needs a difficulty and optionally a sense.", error, rawArguments);
  }
  const sense = args.sense ?? "perception";
  const targets = resolveTargets(args.characterIds, sheets, sheetsById);
  if (!targets.length) {
    return { error: "No valid characters to test; use characterIds from GAME STATE.", retry: true };
  }
  // Dungeon Delver reads what the hidden thing is, and a model's call may
  // leave it out while a character tested holds the feat: taken from the
  // call's reason, as request_roll's fields are (roll-fields-logic.ts).
  const delver = turn.actor === "ai" && sense !== "insight" && args.about === undefined && targets.some((sheet) => hasDungeonDelver(sheet));
  const hiddenThing = delver ? hiddenThingIn(args.reason ?? "") : null;
  if (hiddenThing) {
    args = { ...args, about: hiddenThing };
  }
  // A creature that hides or lies sets the DC with its own roll (SRD 5.1,
  // Contests; src/lib/dm/roll-gates.ts); a tie keeps a hider hidden and a lie
  // unseen.
  let contest: ReturnType<typeof rollContest> | null = null;
  let againstNote: string | null = null;
  const sent = resolveDc(args.difficulty, args.dc, strictnessShift(campaign.gameSettings.gm?.strictness ?? "standard"), turn.actor === "ai");
  // A tracked NPC's lie or act (issue 501), named where a stat block would
  // be: their Deception sets the DC, from their stat block or their nature
  // (src/lib/dm/scheme-tools.ts). No parameter of its own, so the compact
  // core costs nothing more.
  const deceiver = sense === "insight" && args.againstMonster && !args.againstEnemyId ? npcDeceiver(campaign, args.againstMonster, sheets) : null;
  if (deceiver) {
    contest = rollContest(campaign, turn, deceiver, { skill: sense, hiding: true, contestSkill: "deception" });
  } else if (args.againstEnemyId || args.againstMonster) {
    const found = contestedBy(campaign, { againstEnemyId: args.againstEnemyId, againstMonster: args.againstMonster, ...("error" in sent || sent.assumed ? {} : { dc: sent.dc }) }, turn.actor === "ai");
    if ("error" in found) {
      return found;
    }
    againstNote = found.note ?? null;
    contest = found.opponent ? rollContest(campaign, turn, found.opponent, {
      skill: sense,
      hiding: true,
      contestSkill: sense === "insight" ? "deception" : "stealth",
      // One roll answers every character tested: a liar's charm over the
      // one it lies to gives its Deception advantage (SRD 5.1, Charmed).
      roller: targets.length === 1 ? targets[0] : null,
    }) : null;
  }
  const dc = contest
    ? { dc: contest.dc, label: difficultyOfDc(contest.dc) }
    : sent;
  if ("error" in dc) {
    return dc;
  }

  // Rain and fog: disadvantage on Perception by sight when the party is
  // under the sky (no board, or an outdoor one).
  const board = getActiveBattleMap(campaign.id);
  const underSky = !board || board.outdoors;
  const clock = getClock(campaign.id);
  const weather =
    sense === "perception" && underSky
      ? weatherPerceptionRider(normalizeClock(campaign.clock).weather)
      : { disadvantage: false, passiveMod: 0, note: null };
  // Off the board the light is the place's, a lit torch or lantern and
  // darkvision on top; on a board, the light on each character's own square
  // (src/lib/dm/place-light.ts, which a rolled check reads too).
  const ambient = offBoardAmbient(campaign.id, args.light ?? null);
  const noticedBy: string[] = [];
  const noticers: CharacterSheet[] = [];
  const petOwners: string[] = [];
  const missedBy: string[] = [];
  const shifts: string[] = [];
  // Those who miss before any passive score is compared: each has a line in
  // `applied` saying why, and the note does not blame their score.
  let countedOut = 0;
  for (const sheet of targets) {
    const fresh = getSheetById(sheet.id) ?? sheet;
    // Their creatures notice by their own senses, whatever their owner does.
    if (sense === "perception") {
      const seen = petsNoticing(campaign, fresh, { dc: dc.dc, by: args.by, ambient, weather: weather.disadvantage });
      noticedBy.push(...seen.map((name) => `${name} (${sheet.name}'s)`));
      if (seen.length) {
        petOwners.push(fresh.id);
      }
    }
    // The dead and the unconscious notice nothing.
    const unaware = unawareReason(fresh);
    if (unaware) {
      shifts.push(`${sheet.name}: ${unaware}`);
      missedBy.push(sheet.name);
      countedOut += 1;
      continue;
    }
    // Blinded or deafened: nothing is noticed by the lost sense (srd/sense-checks.ts).
    const senseless = sense === "perception" ? senseCheckFailure(fresh.conditions, { by: args.by ?? "sight" }) : null;
    if (senseless) {
      shifts.push(`${sheet.name}: ${senseless}`);
      missedBy.push(sheet.name);
      countedOut += 1;
      continue;
    }
    const seenBy = ambient ? lightForSheet(ambient, fresh, campaign.id) : boardLightFor(campaign.id, fresh);
    const sight =
      sense === "perception"
        ? sightPassiveShift({
            pace: clock.travelPace,
            byEar: args.by === "hearing",
            spared: dimLightSpares(fresh),
            ...(seenBy ? { light: seenBy } : {}),
          })
        : { shift: 0, blind: false, disadvantage: false, notes: [] };
    // In the dark with a torch unlit in the pack: said, so the GM can light it.
    const unlit = sight.blind ? unlitLightNote(fresh) : null;
    if (sight.notes.length) {
      shifts.push(`${sheet.name}: ${sight.notes.join(", ")}${unlit ? ` (${unlit})` : ""}`);
    }
    if (sight.blind) {
      missedBy.push(sheet.name);
      countedOut += 1;
      continue;
    }
    // Inside Silence a creature is deafened: nothing is heard there (zone-rules.ts).
    if (sense === "perception" && args.by === "hearing" && silencedImmunity(campaign.id, fresh.id)) {
      shifts.push(`${sheet.name}: deafened inside Silence`);
      missedBy.push(sheet.name);
      countedOut += 1;
      continue;
    }
    // Standing in an obscured spell area: disadvantage on Perception by sight (zone-rules.ts).
    const veiled = sense === "perception" && args.by !== "hearing" ? obscuredFor(campaign.id, fresh.id) : null;
    if (veiled) {
      shifts.push(`${sheet.name}: ${veiled}`);
    }
    // Dungeon Delver: advantage to notice a trap or a secret door.
    const delving = sense !== "insight" && dungeonDelverNotices(fresh, named(args.about));
    if (delving) {
      shifts.push(`${sheet.name}: Dungeon Delver, +5`);
    }
    const situational: AdvantageState[] = [
      ...(weather.disadvantage ? ["disadvantage" as const] : []),
      ...(sight.disadvantage ? ["disadvantage" as const] : []),
      ...(veiled ? ["disadvantage" as const] : []),
      ...(delving ? ["advantage" as const] : []),
    ];
    const passive = passiveScore(campaign, fresh, sense, situational, args.by) + sight.shift;
    if (passive >= dc.dc) {
      noticedBy.push(sheet.name);
      noticers.push(fresh);
    } else {
      missedBy.push(sheet.name);
    }
  }
  const anyNoticed = noticedBy.length > 0;
  // Why no one noticed, without blaming a passive score that was never
  // compared: a dead or blinded character's passive is not under the DC.
  const whyMissed =
    countedOut === 0
      ? `every passive ${sense} is under DC ${dc.dc}`
      : countedOut === targets.length
        ? "none of them can notice it (applied says why)"
        : `applied says why some cannot notice it, and every other passive ${sense} is under DC ${dc.dc}`;
  // Whoever beat an NPC's act sees through it, and only their player is told.
  const seenThrough = deceiver && noticers.length ? seeThroughActs(campaign, turn, deceiver.name, noticers) : [];
  // The party's passive scores decide what the party notices, never whether
  // the party is noticed. A hero sneaking back into a searched bandit camp
  // got two check_notice calls and no Stealth roll, and the narration let the
  // sneak succeed (issue 1226). Out of a fight, until the turn has rolled a
  // Stealth check, the result says where the sneak goes.
  const ownStealth = turn.actor === "ai" && !getActiveEncounter(campaign.id) && !rollsMade(Array.isArray(turn.conversation) ? turn.conversation : [], sheets).some((roll) => roll.skill === "stealth");
  // What the notice turned up goes on the players' board: the creature it
  // was against, a secret door near whoever noticed, a GM-only marker its
  // reason names (board-secrets.ts). Not for insight, which sees a lie.
  const shown = anyNoticed && sense !== "insight"
    ? revealNoticed(campaign, {
        againstEnemyId: typeof args.againstEnemyId === "string" ? args.againstEnemyId : undefined,
        aboutDoors: args.about === "traps_and_secret_doors",
        reason: typeof args.reason === "string" ? args.reason : "",
        noticerIds: [...new Set([...noticers.map((sheet) => sheet.id), ...petOwners])],
      })
    : [];
  return {
    ok: true,
    sense,
    dc: dc.dc,
    difficulty: dc.label,
    noticedBy,
    missedBy,
    anyNoticed,
    ...(againstNote ? { againstNote } : dc === sent && "assumed" in sent ? { difficultyNote: sent.assumed } : {}),
    ...(weather.note ? { weather: weather.note } : {}),
    ...(contest ? { contest: `${contest.name} rolled ${contest.skill} ${contest.total}; a tie ${sense === "insight" ? "tells them nothing" : "keeps it hidden"}, so the DC is ${contest.dc}.` } : {}),
    ...(shifts.length ? { applied: shifts } : {}),
    ...(hiddenThing ? { taken: takenNote([`about ${hiddenThing}`]) } : {}),
    ...(seenThrough.length ? { seenThrough } : {}),
    ...(ownStealth ? { ownStealth: OWN_STEALTH_NOTE } : {}),
    ...(shown.length ? { shown } : {}),
    note: seenThrough.length
      ? `${seenThrough.join(" ")} Tell no one else: play the act on as before, and let those players decide what to do with it.`
      : anyNoticed
      ? `${noticedBy.join(", ")} notice${noticedBy.length === 1 ? "s" : ""} it (passive ${sense} vs DC ${dc.dc}); ${missedBy.length ? `${missedBy.join(", ")} do not` : "everyone catches it"}. Tell those who noticed outright what it is and where, and nobody else.`
      : unnoticedNote({ sense, dc: dc.dc, why: whyMissed, missedBy, hidden: contest?.name ?? null }),
  };
}
