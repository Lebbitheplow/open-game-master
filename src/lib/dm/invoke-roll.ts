// request_roll, for both callers of the engine.
//
// The AI's turn loop (turn.ts) used to carry its own copy of this, and the
// two drifted: the copy skipped the table's strictness and rolled for the
// dead. There is one now. The model's call differs in three things only:
// a parked roll remembers the tool call it answers, so the model can be
// resumed with the result, the refusals are worded for a model, and a field
// it leaves unnamed that the character's traits would read is taken from the
// record (roll-fields.ts).
// A roll an AI GM asked for here is marked so, on its record or on the card
// dealt for it (`aiAsked` below, which every caller says): the mark is what
// lets its total pay for a number that GM sends afterwards
// (src/lib/dm/ai-gate.ts).
// Everything else is shared: the expression comes from the sheet, conditions
// can decide the roll outright, a held die waits for its holder to spend it
// after the dice land (src/lib/dm/after-roll.ts) whether they are physical or
// digital, an initiative roll feeds the encounter, and a damage roll aimed at
// an enemy applies itself.
import { hostilesNotInBlock } from "@/lib/dm/cast-foes-scene";
import { seatHolds } from "@/lib/dice/held-rolls";
import { recordRoll } from "@/lib/dm/roll-record";
import { cardRoller } from "@/lib/dm/roll-card";
import { kindAndRoller } from "@/lib/db/rolls";
import { beforeRollWords, ownBeforeRollChoices } from "@/lib/dm/before-roll-logic";
import { recordRequestedSave } from "@/lib/dm/requested-save";
import { afterRollOptions, canWaitOnRoll } from "@/lib/dm/after-roll-logic";
import { allyChoicesFor, reactionFreeFor, rollsCanWait } from "@/lib/dm/after-roll";
import { settleAllyHelp } from "@/lib/dm/ally-settle";
import { noteShift, takeShift } from "@/lib/dm/chronal-shift";
import { takeFate } from "@/lib/dm/fate-turn";
import { takeLineage } from "@/lib/dm/lineage-watch";
import { LUCK_SPEND } from "@/lib/dm/roll-riders";
import { foretoldLeft } from "@/lib/dm/foretold-logic";
import { claimedAdvantage } from "@/lib/dm/pc-attack-options";
import { giveHelp, rulingOnHelp } from "@/lib/dm/help-claim";
import { askedUnder, assumedDc, checkTask, ruleDc, settleCheck, settleContest, standingAnswer, takeOverruled, tellRaisedDc } from "@/lib/dm/check-memory";
import { alliesNamedIn } from "@/lib/dm/help-claim-logic";
import { outcomeMeans } from "@/lib/dm/check-outcome-logic";
import { countTowardGoal, GOAL_HINT } from "@/lib/dm/scene-goal";
import { heldHelp } from "@/lib/dm/help-logic";
import { heldInspiration } from "@/lib/dm/roll-riders";
import { mergeAdvantage } from "@/lib/dm/condition-logic";
import { handleGroupCheck } from "@/lib/dm/check-tools";
import { sneakingGroup } from "@/lib/dm/group-sneak";
import { nameList } from "@/lib/dm/party-split-logic";
import { fieldsTaken } from "@/lib/dm/roll-fields";
import { takenNote } from "@/lib/dm/roll-fields-logic";
import { lightHangsOnSense, senseInLight, senseTaken } from "@/lib/dm/notice-logic";
import { lightOffers, rollerLight } from "@/lib/dm/place-light";
import { dimLightSpares } from "@/lib/dm/dim-sight";
import { findSkill } from "@/lib/srd";
import { ABILITY_NAMES } from "@/lib/srd/legality/types";
import { textKey } from "@/lib/language/text-logic";
import { rolledAdvantage, rollExpression } from "@/lib/dice";
import { heroRollTag } from "@/lib/dice-script-logic";
import { fightActionRefusal, freeCheckNote } from "@/lib/dm/fight-check-logic";
import { ownBudget } from "@/lib/dm/gear-store";
import { ownTurnOf } from "@/lib/dm/held-turn";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getFoe } from "@/lib/dm/sheet-foe";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { createPendingRoll, listOpenPendingRolls, publicPendingRoll, setPendingCombatNote, type DmTurn } from "@/lib/db/dm-turns";
import { getSheetById } from "@/lib/db/sheets";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { insertCampaignMessage } from "@/lib/db/messages";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { heldDieWaits, rollExtrasFor, settleHeldDie, spendRollCarriers } from "@/lib/dm/forced-save";
import { settleRows } from "@/lib/dm/after-roll-settle";
import { autoApplyDamageRoll, serverLandsDamageRoll } from "@/lib/dm/enemy-damage";
import { heldInitiative, recordInitiativeRoll } from "@/lib/dm/encounter-tools";
import { applyInitiativeRefills } from "@/lib/dm/feature-hooks";
import {
  customRollIsCheck,
  resolveRollExpression,
  resolvedAdvantage,
  resolveSheetRef,
  rollArgsSchema,
  unknownSheetRef,
  rollDcFor,
  type RollArgs,
} from "@/lib/dm/rolls";
import { rollMeant, saveNamingSkill } from "@/lib/dm/roll-args";
import { strictnessShift } from "@/lib/dm/safety-logic";
import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { moteAfterRoll, moteOf } from "@/lib/dm/authored-mote";
import { applyRollGates, throwGatedContest, tieMeans } from "@/lib/dm/roll-gates";
import { afterRollDeadline, armAfterRollKeep } from "@/lib/dm/after-roll-timer";
import { badArguments, invalidArguments, toolError, type ToolResult } from "@/lib/dm/tool-errors";
import { deedUnasked, swayUnasked } from "@/lib/dm/player-word";
import { companionCheckRefusal } from "@/lib/dm/companion-question";
import { deedCheck, swaySkill } from "@/lib/dm/player-word-logic";
import { rollPetCheck } from "@/lib/dm/pet-check-roll";
import { rollAbility, rollSkill } from "@/lib/roll-parts";

const skillRowOf = (skill: string | undefined) => findSkill(textKey(skill ?? "").replace(/[\s-]+/g, "_"));

// A roll the model names as a hit die (#932).
const HIT_DIE = /\bhit[\s-]*di(?:e|ce)\b/i;

// Automatic failures whose line waits for the end of the turn that made
// them, by turn: who failed what, and the posting of its line. In memory
// only: a turn that never ends posts nothing, and its narration says what
// happened either way.
const heldAutoFails = new Map<string, Array<{ characterId: string; what: string; post: () => void }>>();

function holdAutoFail(turnId: string, characterId: string, what: string, post: () => void) {
  const held = (heldAutoFails.get(turnId) ?? []).filter((entry) => entry.characterId !== characterId || entry.what !== what);
  heldAutoFails.set(turnId, [...held, { characterId, what, post }]);
}

function dropHeldAutoFail(turnId: string, characterId: string, what: string) {
  const held = heldAutoFails.get(turnId);
  if (held) {
    heldAutoFails.set(turnId, held.filter((entry) => entry.characterId !== characterId || entry.what !== what));
  }
}

// The turn is ending: the failures it still stands by are told to the table
// (src/lib/dm/turn.ts).
export function postHeldAutoFails(turnId: string): number {
  const held = heldAutoFails.get(turnId) ?? [];
  heldAutoFails.delete(turnId);
  for (const entry of held) {
    entry.post();
  }
  return held.length;
}

// The line a check that fails with no dice leaves at the table, where a
// roll's card would have been: "Avery's Perception check fails
// automatically, with no dice to roll: darkness: sees nothing without a
// light or darkvision."
function postAutoFailLine(campaignId: string, name: string, args: RollArgs, skill: string | null, notes: string[]) {
  const roll = args.kind === "saving_throw" ? "save" : "check";
  const what = skill ? `${skill} check` : args.ability ? `${ABILITY_NAMES[args.ability] ?? args.ability} ${roll}` : args.kind.replaceAll("_", " ");
  const seq = tableNoteSeq(campaignId);
  const message = insertCampaignMessage({
    campaignId,
    seq,
    authorType: "system",
    glyph: "die-d20",
    content: `${name}'s ${what} fails automatically, with no dice to roll${notes.length ? `: ${notes.join("; ")}` : ""}.`,
  });
  publishWithSeq(campaignId, seq, "message_added", { message });
}

export function handleRequestRoll(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // Players who roll real dice at the table: their rolls park for them to
  // enter instead of being rolled by the server.
  realDiceUserIds: Set<string>,
  // Set by the AI's turn loop: the tool call a parked roll answers.
  model: { toolCallId: string | null } | undefined,
  // An AI GM sent this call itself: the turn loop's model, or a GM at the
  // engine's AI door (src/lib/dm/invoke.ts: a connected agent program). Every
  // caller says it; it is not worked out here, from `model` or from the
  // turn. The roll is then marked as asked for, and so is a card dealt for
  // it (roll-record.ts `asked`). A call the server makes itself says no,
  // though it may pass `model` for its cards to answer (initiative-ask.ts).
  aiAsked: boolean,
): ToolResult {
  const campaignId = campaign.id;
  const needs = model
    ? "Invalid request_roll arguments. Send JSON with kind, and skill/ability/dc or expression as documented."
    : "Pick a roll kind, and a skill, ability or DC to go with it.";
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments(needs, error, rawArguments);
  }
  const parsed = rollArgsSchema.safeParse(raw);
  if (!parsed.success) {
    // Each field zod refused, with its reason, at the console as for the
    // model: the fixed line answered a valid call with one null optional in
    // it, and named no field (#875, gap sweep 2026-11-09).
    return invalidArguments(needs, parsed.error, raw);
  }
  // The AI's save that names a skill is that skill's check (roll-args.ts).
  const meant = aiAsked ? rollMeant(saveNamingSkill(parsed.data)) : { args: parsed.data, note: null };
  let args: RollArgs = meant.args;
  // A hit die is spent, not rolled as a check: a request_roll for one rolled
  // a d20 and healed nobody, and the narration healed the player anyway
  // (#932). Asked before anything is rolled.
  if (model && HIT_DIE.test(`${args.reason ?? ""} ${args.skill ?? ""} ${args.expression ?? ""}`)) {
    return {
      error:
        "Hit dice are spent through take_rest, never request_roll: send take_rest kind short with spend [{characterId, dice}]. Inside the short rest just taken it spends them with no more time passing, and a player's own dice roll them. Nothing was rolled.",
      retry: true,
    };
  }
  args = {
    ...args,
    dc: rollDcFor(args, raw, strictnessShift(campaign.gameSettings.gm?.strictness ?? "standard")),
  };

  // The character as stored, not the turn's copy: `sheets` is the party as
  // the turn opened, so what an earlier call of the same turn did to the
  // roller was not in it. A level of exhaustion from the forced march just
  // resolved rolled the next check with no disadvantage, and a torch just
  // lit left a check by sight in the dark (play-test 2026-12-19).
  const missing = aiAsked && !args.characterId?.trim() ? alliesNamedIn(args.reason ?? "", sheets) : [];
  // With one hero at the table there is nobody else a check could be for.
  const heroes = sheets.filter((entry) => !entry.summon);
  const only = aiAsked && !args.characterId?.trim() && heroes.length === 1 && canWaitOnRoll(args.kind) && args.kind !== "initiative" ? heroes[0] : null;
  const opened = resolveSheetRef(args.characterId, sheets, sheetsById) ?? (missing.length === 1 ? missing[0] : only);
  // The storyteller left characterId out, and its reason names one character
  // and no other ("Wren asks the shadow-thing whether ..."): the roll is
  // theirs (arc run 2026-12-28, #76). Two names are not guessed between.
  const rollerNote = opened && !args.characterId?.trim() ? `characterId was missing: rolled for ${opened.name}, ${missing.length === 1 ? "whom the reason names" : "the only hero here"}.` : null;
  if (opened && rollerNote) {
    args = { ...args, characterId: opened.id };
  }
  const sheet = opened ? (getSheetById(opened.id) ?? opened) : opened;
  // The AI's advantage stands only on a circumstance the server cannot see
  // (the same rule as pc_attack's); the DM console rules freely. A claim set
  // aside is said back with what the server reads it from (`claimNote`):
  // dropped in silence, a helped check rolled one d20 and nobody was told
  // (arc run 2026-12-26, F30).
  let claimNote: string | null = null;
  // What the call left out and the server took from the record, for the answer.
  const taken: string[] = [];
  // A claim with its reason and no source is the ally it names helping, else a
  // circumstance the server cannot see: the roll was sent back to be told
  // which of the two.
  if (turn.actor === "ai" && args.advantage && args.advantage !== "none" && args.advantageSource === undefined && args.advantageReason?.trim()) {
    const byAlly = args.advantage === "advantage" && (args.kind === "skill_check" || args.kind === "ability_check") && alliesNamedIn(args.advantageReason, sheets).some((ally) => ally.id !== sheet?.id);
    args = { ...args, advantageSource: byAlly ? "help" : "other" };
    taken.push(`advantageSource ${args.advantageSource}`);
  }
  // Inspiration they do not hold buys nothing, and the check is made without
  // it: the call was sent back for a field no dice turn on.
  if (aiAsked && args.useInspiration && sheet && !heldInspiration(sheet)) {
    args = { ...args, useInspiration: undefined };
    claimNote = `${sheet.name} holds no Inspiration, so this was rolled without it. The GM awards it with set_condition condition "inspiration".`;
  }
  const claimsHelp = turn.actor === "ai" && args.advantage === "advantage" && args.advantageSource === "help";
  if (turn.actor === "ai" && args.advantage && args.advantage !== "none") {
    if (claimsHelp && (args.kind === "skill_check" || args.kind === "ability_check")) {
      // Ruled on below, from who is there to help.
      args = { ...args, advantage: "none" };
    } else if (args.advantage === "advantage" && args.advantageSource === "inspiration" && sheet && heldInspiration(sheet)) {
      // The claim says what useInspiration says, and they hold it: spent as
      // that field spends it.
      args = { ...args, advantage: "none", useInspiration: true };
    } else {
      const claim = claimedAdvantage({ requested: args.advantage, source: args.advantageSource, reason: args.advantageReason, byAi: true, on: "check" });
      args = { ...args, advantage: claim.requested };
      claimNote = claim.requested === "none" ? claim.note : null;
    }
  }
  // An ally's help with a check (SRD 5.1, Working Together), claimed on the
  // call or written by the players beside the check (help-claim.ts). A Help
  // already held from take_action is spent by the resolver itself.
  const help =
    turn.actor === "ai" && sheet && !args.petName && (args.kind === "skill_check" || args.kind === "ability_check") && !heldHelp(sheet, { check: true })
      ? rulingOnHelp(campaign, sheet, sheets, { claimed: claimsHelp, claimReason: args.advantageReason, reason: args.reason, tool: args.tool })
      : null;
  const helper = help?.granted ? help.helper : null;
  if (helper) {
    args = { ...args, advantage: mergeAdvantage([args.advantage ?? "none", "advantage"]) };
  } else if (help && !help.granted) {
    claimNote = help.note;
  }
  // What the answer says of a claim or a DC the server set aside, whichever
  // way the roll goes on (thrown here, or dealt to its player).
  const kept: { dcNote: string | null; senseNote: string | null; againstNote: string | null; rollerNote: string | null; difficultyNote: string | null; formNote: string | null } = { formNote: meant.note, dcNote: null, senseNote: null, againstNote: null, rollerNote, difficultyNote: null };
  const claimFields = () => ({ ...(claimNote ? { advantageNote: claimNote } : {}), ...(kept.dcNote ? { dcNote: kept.dcNote } : {}), ...(kept.difficultyNote ? { difficultyNote: kept.difficultyNote } : {}), ...(kept.senseNote ? { senseNote: kept.senseNote } : {}), ...(kept.againstNote ? { againstNote: kept.againstNote } : {}), ...(kept.formNote ? { formNote: kept.formNote } : {}), ...(kept.rollerNote ? { rollerNote: kept.rollerNote } : {}), ...(taken.length ? { taken: takenNote(taken) } : {}) });
  // The dead roll nothing: not a check, not a save, not initiative. A pet's
  // check is the pet's roll, its owner only named in characterId.
  if (sheet && !args.petName) {
    const fresh = getSheetById(sheet.id) ?? sheet;
    if (fresh.deathSaves?.dead) {
      return {
        error: `${fresh.name} is dead and makes no rolls. Only magic that raises the dead brings them back.`,
        refused: "rules",
      };
    }
  }
  // A roll to sway someone answers an attempt, and a player who only asked
  // a question or listened made none (src/lib/dm/player-word.ts swayUnasked).
  if (sheet && args.kind === "skill_check" && swaySkill(args.skill)) {
    const unasked = swayUnasked(campaignId, turn, sheet, args.skill);
    if (unasked) {
      return unasked;
    }
  }
  // So does a deed's check (a climb, a sneak) when no one at the table chose
  // one, only asked (issue 1189, player-word.ts deedUnasked).
  if (sheet && deedCheck(args)) {
    const unasked = deedUnasked(campaignId, turn, [sheet], args.skill);
    if (unasked) {
      return unasked;
    }
  }
  // A companion the players only asked what they can cast answers from
  // their sheet; a check in place of the spell is a cast in all but name
  // (issue 1214, companion-question.ts).
  if (sheet && (args.kind === "skill_check" || args.kind === "ability_check")) {
    const unasked = companionCheckRefusal(campaign, turn.id, getSheetById(sheet.id) ?? sheet);
    if (unasked) {
      return unasked;
    }
  }
  // A pet's own check (issue 1219): its owner in characterId, held to the
  // owner's player's words above as the owner's own check would be.
  if (args.petName) {
    return sheet ? rollPetCheck(campaign, turn, getSheetById(sheet.id) ?? sheet, args) : toolError(unknownSheetRef("characterId", args.characterId, sheets, "A pet's check names its owner in characterId and the pet in petName. Nothing was rolled."));
  }
  // A contest is the character's check against the creature, and the server
  // rolls the creature's side. A call that named the creature in characterId,
  // or no one, was refused only as "needs a valid characterId", which says
  // nothing about where the creature goes, and the model sent it again for
  // the creature's other skill (issue 1028).
  if (!sheet && (args.againstEnemyId || args.againstMonster)) {
    return toolError(
      unknownSheetRef(
        "characterId",
        args.characterId,
        sheets,
        "A contest is ONE request_roll for the party character who makes the check, with their own skill; the creature goes in againstEnemyId or againstMonster, and the server rolls its side. Nothing was rolled.",
      ),
    );
  }
  // A check, a save and initiative are a party character's own roll. A call
  // that left characterId out was refused only as "needs a valid characterId
  // from GAME STATE": gpt-oss-20b sent the same Stealth check back three
  // times, the turn ran out of calls, and the sneak was told with no roll
  // (the sneak smoke of issue 1226). The refusal names who can roll.
  if (!sheet && (args.kind === "skill_check" || args.kind === "ability_check" || args.kind === "saving_throw" || args.kind === "initiative")) {
    return toolError(unknownSheetRef("characterId", args.characterId, sheets, `${args.kind} is rolled by the party character who makes it: send it again with their characterId. Nothing was rolled.`));
  }
  // No stealth on a normal or fast march, and the creature a contest is
  // against (src/lib/dm/roll-gates.ts). Its check, which sets the DC, is
  // thrown below once nothing here can refuse the character's own roll.
  const roller = sheet ? (getSheetById(sheet.id) ?? sheet) : null;
  const gated = applyRollGates(campaign, args, roller, aiAsked);
  if ("error" in gated) {
    return toolError(gated);
  }
  args = gated.args;
  kept.againstNote = gated.note ?? null;
  // Nobody is quiet for somebody else: one hero's Stealth that is told as
  // several sneaking is the group's check (group-sneak-logic.ts), and one
  // that is theirs alone says so.
  let aloneNote: string | null = null;
  if (aiAsked && roller && !args.petName && args.kind === "skill_check" && skillRowOf(args.skill)?.id === "stealth" && (getActiveEncounter(campaignId)?.kind ?? "scene") === "scene") {
    const { group, beside } = sneakingGroup(campaign, turn, roller, sheets, args.reason ?? "");
    if (group.length > 1) {
      const { about, creature, terrain, by, seenIn, dc, reason } = args;
      const spent = args.useInspiration || args.luck ? ` ${roller.name}'s ${args.useInspiration ? "Inspiration" : "luck point"} was not spent.` : "";
      return {
        ...handleGroupCheck(campaign, turn, JSON.stringify({ skill: "stealth", characterIds: group.map((sheet) => sheet.id), about, creature, terrain, by, seenIn, dc, reason }), group, sheetsById, gated.opponent),
        ...claimFields(),
        groupNote: `${nameList(group.map((sheet) => sheet.name))} sneak together, so this was rolled as their group_check: each rolled their own Stealth, and it holds when at least half make it.${spent}`,
      };
    }
    aloneNote = beside.length ? `This hides ${roller.name} alone. Anyone who goes along rolls their own: group_check with skill stealth and their characterIds.` : null;
  }
  // A repeated try at the same task keeps the DC it had, unless the call
  // says what made it harder (check-memory.ts): a rite was DC 20 three times
  // and DC 25 on the fourth, once the party had brought what was asked for
  // (arc run 2026-12-26, F194). A contest's DC is the creature's own roll,
  // and a person at the console rules freely.
  const checked =
    sheet && !args.petName && (args.kind === "skill_check" || args.kind === "ability_check")
      ? { skill: args.kind === "skill_check" ? (skillRowOf(args.skill)?.id ?? null) : null, ability: args.ability ?? null, tool: args.tool ?? null }
      : null;
  const question = checked ? checkTask(campaign, sheets.map((entry) => entry.name), checked, args.reason) : null;
  const task = gated.opponent ? null : question;
  // No difficulty sent: the bar stands before the dice are read
  // (check-memory.ts assumedDc), for a check as for a save.
  if (aiAsked && sheet && args.dc === undefined && !gated.opponent && (checked || args.kind === "saving_throw")) {
    const assumed = assumedDc(campaign, task);
    args = { ...args, dc: assumed.dc };
    kept.difficultyNote = assumed.note;
  }
  const dcRuling = task && aiAsked && typeof args.dc === "number" ? ruleDc(campaign, task, args.dc, args.harder) : null;
  if (dcRuling) {
    args = { ...args, dc: dcRuling.dc };
    kept.dcNote = dcRuling.note;
  }
  // The check of a ruling the table overruled, asked again: the roll the
  // ruling kept answers it, with no new dice; where the ruling named no DC a
  // new roll is made as the first was. Before, it was rolled afresh as a
  // bare d20, and the advantage and Guidance of the first were gone (arc run
  // 2026-12-26, F195).
  const overruled = task && aiAsked && sheet ? takeOverruled(campaign, sheet.id, task) : null;
  if (overruled && "stands" in overruled) {
    return {
      ok: true,
      total: overruled.stands.total,
      dc: overruled.stands.dc,
      success: overruled.stands.success,
      ...claimFields(),
      // Its own field: the turn writes a roll answer's `note` itself.
      stands: "This is the roll the table's ruling kept, judged at the DC the table chose. Nothing was rolled again: narrate from it.",
    };
  }
  const redo = overruled && "redo" in overruled ? overruled.redo : null;
  // The same hero asking the same question again, with nothing changed since
  // the miss, is answered with that roll (check-memory-logic.ts standingMiss).
  // Luck or Inspiration spent on it buys a roll, as at any table.
  const asked = (of: CharacterSheet) =>
    aiAsked && checked ? askedUnder(campaign, of, checked, { reason: args.reason ?? "", seenIn: args.seenIn, eased: args.advantage === "advantage", against: gated.opponent?.name }) : null;
  const asking = sheet && !overruled && !args.luck && !args.useInspiration ? asked(getSheetById(sheet.id) ?? sheet) : null;
  const stands = sheet && checked && question && asking ? standingAnswer(campaign, turn.id, sheet.id, checked, question, { reason: args.reason ?? "", asked: asking, dc: task ? (args.dc ?? null) : null }) : null;
  if (stands) {
    return { ok: true, total: stands.total, dc: stands.dc, success: false, ...(stands.means ? { means: stands.means } : {}), ...claimFields(), stands: stands.note };
  }
  if (redo?.advantage) {
    args = { ...args, advantage: mergeAdvantage([args.advantage ?? "none", "advantage"]) };
  }
  // In combat a character's attack belongs to the attack engine, which
  // adjudicates against the enemy's AC and applies the damage itself.
  if (args.kind === "attack" && sheet && getActiveEncounter(campaignId)) {
    return {
      error: model
        ? "Character attacks in combat go through pc_attack: call it with characterId, targetEnemyId, and the weapon (or an attack-roll spell by name). The server rolls to-hit from their sheet, adjudicates against the enemy's AC, and applies damage itself."
        : "Use Player attacks for a swing in combat: it rolls to hit from their sheet, compares it to the enemy's AC and applies the damage.",
      retry: true,
    };
  }
  // Nor is a Hide or a Grapple a bare check there (fight-check-logic.ts):
  // the AI's own call on the character's turn is sent to take_action. A
  // person at the console rolls what they rule.
  if (aiAsked && sheet) {
    const action = fightActionRefusal(
      { kind: args.kind, skillId: skillRowOf(args.skill)?.id ?? null, againstEnemyId: args.againstEnemyId, againstMonster: args.againstMonster },
      sheet.name,
      ownTurnOf(getActiveEncounter(campaignId), sheet.id),
    );
    if (action) {
      return action;
    }
  }
  // Out of a fight there is no one on the board to swing at: the AI's attack
  // roll with no fight running rolled a bare d20 that hit nobody, and
  // gpt-oss-20b and Qwen3.6-35B, each rolling one after the last goblin fell,
  // narrated a hit on a goblin already dead. A person at the console rolls
  // what they rule.
  if (args.kind === "attack" && sheet && model && !getActiveEncounter(campaignId)) {
    // Not so of a boss that fight never had (issue 1567).
    const standing = hostilesNotInBlock(campaign);
    return {
      error: standing
        ? `No fight is running, so the roll hits nobody. ${standing} Then resolve the swing with pc_attack.`
        : "No fight is running, so there is nobody to attack: every enemy of the last fight is down or gone. If the character attacks someone who stands, start the fight with start_encounter and resolve the swing with pc_attack; otherwise narrate what they do instead.",
      refused: "rules",
    };
  }
  // Nor is there an order to roll for: start_encounter rolls every side's
  // initiative as the fight opens. The AI's initiative roll with no fight
  // running threw a d20 into nothing, and the start_encounter that followed
  // rolled it again (audit of 2026-12-06, B7). Asked of `aiAsked`, so a GM
  // program at the AI door is told as the turn loop's model is; a person at
  // the console rolls what they rule.
  if (args.kind === "initiative" && sheet && aiAsked && !getActiveEncounter(campaignId)) {
    return {
      error: "No fight is running, so there is no initiative to roll. Call start_encounter with the enemies: it rolls initiative for every creature as the fight opens. Nothing was rolled.",
      retry: true,
    };
  }
  // The same holds for the damage: a party character's damage on an enemy
  // with no attack roll behind it would skip the hit, the action and the
  // turn. Damage aimed at an enemy from nobody's sheet (an NPC ally the
  // story never recruited) still lands.
  if (args.kind === "damage" && args.targetEnemyId && sheet && getActiveEncounter(campaignId)) {
    return {
      error: model
        ? `${sheet.name}'s damage on an enemy comes from pc_attack (or the spell tools), which roll the hit first and apply the damage themselves; request_roll does not apply a party character's damage to an enemy.`
        : `${sheet.name}'s damage on an enemy comes from Player attacks or a cast form, which roll the hit first; a bare damage roll does not land on an enemy.`,
      retry: true,
    };
  }

  // The AI's custom d20 for a party character is a check, a save or an
  // attack with a modifier it made up (customRollIsCheck, issue 942): sent
  // back to the kind that reads the sheet. A person at the console rolls
  // what they rule.
  if (model && sheet && customRollIsCheck(args)) {
    return {
      error: `A d20 for ${sheet.name} is a check, a save or an attack, and the server rolls it from their sheet: send kind ability_check or saving_throw with the ability, skill_check with the skill, or pc_attack for a swing, with no expression. Nothing was rolled.`,
      retry: true,
    };
  }

  // An initiative roll for a character the fight already ordered rolls
  // nothing (src/lib/dm/encounter-tools.ts heldInitiative): it would change
  // no count and only throw dice in front of the table.
  if (args.kind === "initiative" && sheet) {
    const held = heldInitiative(campaignId, sheet.id);
    if (held) {
      return { error: held, refused: "rules" };
    }
    // Nor does one for a character whose initiative card is already with
    // their player in this fight: the AI's fight asks its real-dice seats
    // itself (src/lib/dm/initiative-ask.ts), and a model that also asked
    // put a second card for the same roll in front of them.
    const fight = getActiveEncounter(campaignId);
    const carded = fight
      ? listOpenPendingRolls(campaignId).some(
          (pending) => pending.kind === "initiative" && pending.characterId === sheet.id && pending.createdAt >= fight.createdAt,
        )
      : false;
    if (carded) {
      return {
        error: model
          ? `${sheet.name}'s initiative roll card is already with their player, so nothing was rolled. The order locks once every initiative is in.`
          : `${sheet.name} already has an initiative roll to make. The order locks once every initiative is in.`,
        refused: "rules",
      };
    }
  }

  // A check aimed at a creature the roller charmed (SRD 5.1, Charmed): an
  // enemy row, or a character fighting on the other side (sheet-foe.ts).
  const aimedAt = sheet && args.againstEnemyId ? getFoe(args.againstEnemyId.trim()) : null;
  const charmedTarget = sheet && aimedAt && charmedBy(aimedAt.conditions, aimedAt.conditionMeta, sheet.id) ? aimedAt.displayName : undefined;
  // A check or a save in the open can wait on its player once its dice land
  // (src/lib/dm/after-roll.ts): a roll behind the screen cannot.
  const fresh = sheet ? (getSheetById(sheet.id) ?? sheet) : null;
  const canWait = (Boolean(model) || (args.visibility ?? "public") === "public") && canWaitOnRoll(args.kind) && rollsCanWait(fresh);
  // The player rolls this kind of roll themselves, on screen or with dice
  // in hand (src/lib/dice/held-rolls.ts).
  const ownDice = sheet ? seatHolds(realDiceUserIds, sheet.userId, args.kind) : false;
  // A roll that waits for nobody (a companion's, an agent's seat, one behind
  // the screen) has its held Bardic Inspiration or Dark One's Own Luck die
  // settled once the d20 is seen, as a forced save's is (forced-save.ts
  // settleHeldDie): riding the roll, it was spent on one that had passed.
  // With no DC named nobody can say whether it would have, and the die rides
  // as before. Dice thrown at the table settle as they land
  // (pending-roll-land.ts).
  const settles = Boolean(fresh) && !canWait && canWaitOnRoll(args.kind) && args.kind !== "initiative" && heldDieWaits(fresh!, args.dc) && !(ownDice && rollsCanWait(fresh));
  // What a check by sight looks at may lie in other light than the roller
  // stands in (a lit room seen from a dark hall): named, it is the light the
  // check reads (place-light.ts rollerLight).
  const seenIn = sheet && args.seenIn && (args.kind === "skill_check" || args.kind === "ability_check") ? rollerLight(campaignId, sheet, args.seenIn) : null;
  const extras = sheet
    ? { ...rollExtrasFor(campaign, sheet, args.kind), ...(seenIn ? { light: seenIn } : {}), ...(charmedTarget ? { charmedTarget } : {}), keepHeldDie: canWait || settles }
    : { encumbrance: campaign.gameSettings.variantRules.encumbrance };
  // A trait of the character's may read a field the model left unnamed
  // (src/lib/dm/roll-about.ts): the server takes it from the record, rolls,
  // and the answer says what was taken (roll-fields.ts). The roll was sent
  // back for it, and a ranger's every check took two calls (#4).
  const skillRow = args.kind === "skill_check" ? skillRowOf(args.skill) : null;
  if (turn.actor === "ai" && sheet) {
    const light = "light" in extras ? extras.light : null;
    const filled = fieldsTaken(campaign, getSheetById(sheet.id) ?? sheet, args, { opponent: gated.opponent, light });
    if (filled) {
      args = { ...args, ...(filled.fields as Partial<RollArgs>) };
      taken.push(...filled.taken);
    }
    // The light they stand in decides a check by sight (SRD 5.1, Vision and
    // Light), which the engine reads only when the call names the sense: a
    // Perception check in the dark that named none rolled as in daylight
    // (finding K08).
    // The light answers it, and the result says what was taken
    // (notice-logic.ts senseInLight).
    if (args.kind === "skill_check" && args.by === undefined && lightHangsOnSense(light, skillRow?.id, Boolean(dimLightSpares(sheet)))) {
      args = { ...args, by: senseInLight(light) };
      kept.senseNote = `${senseTaken(sheet.name, light)}${light === "dark" ? lightOffers(campaignId, sheet) : ""}`;
    }
  }
  const resolved = resolveRollExpression(args, sheet, extras);
  if ("error" in resolved) {
    return toolError(resolved);
  }
  // What the rules that answer this roll read of it before it is on record:
  // its fields where it has them, as a stored roll is read.
  const flight = { detail: resolved.detail, parts: "parts" in resolved ? (resolved.parts ?? null) : null };
  if ("autoFail" in resolved) {
    // Failed for the dark the roller stands in, with no light named for what
    // they look at: the model may know that place is lit.
    const unlitSight = turn.actor === "ai" && args.seenIn === undefined && args.by === "sight" && "light" in extras && extras.light === "dark";
    // No dice, so no card: the table is shown the check and why it failed.
    // With nothing on screen, a table that asked for a Perception check in
    // the dark read the silence as the GM refusing to roll (a player's
    // report, 2026-11-28). A roll behind the screen shows nothing.
    if (sheet && (model || (args.visibility ?? "public") === "public")) {
      const post = () => postAutoFailLine(campaignId, sheet.name, args, skillRow?.name ?? null, resolved.notes);
      // The storyteller's failure for the dark, with no light named for what
      // is looked at, is the one it often takes back: the same check comes
      // again with seenIn and rolls. Posted at once, the table read a failure
      // and then a success for one search (arc run 2026-12-26, #18). It waits
      // for the turn's end, and is dropped when that check rolls after all.
      if (unlitSight) {
        holdAutoFail(turn.id, sheet.id, skillRow?.id ?? args.ability ?? args.kind, post);
      } else {
        post();
      }
    }
    return {
      ok: true,
      success: false,
      autoFailed: true,
      ...claimFields(),
      note: `${sheet?.name ?? "The character"} automatically fails: ${resolved.notes.join("; ")}.${
        model ? " No dice are rolled; the table is shown the failure and its reason. Narrate it." : ""
      }${unlitSight ? ` If the story has already shown it to them, or it is lit, send it again with seenIn: the table is not told of this failure until your turn ends, and not at all if the check then rolls.${lightOffers(campaignId, sheet!)}` : ""}`,
    };
  }
  // The same check, rolling after all: a failure held for it is not told.
  if (sheet) {
    dropHeldAutoFail(turn.id, sheet.id, skillRow?.id ?? args.ability ?? args.kind);
  }
  // Every refusal is behind us, so the creature's side of a contest is thrown
  // now, once, and the character's roll is set against it (issue 1028). A
  // character who fails outright, above, leaves it unthrown: the contest is
  // already lost.
  const contest = gated.opponent ? throwGatedContest(campaign, turn, args, gated.opponent, roller) : null;
  if (contest) {
    args = contest.args;
  }
  // The help is given now that the roll is sure to be made: an allied
  // creature of the fight spends its action on it, and the table reads who
  // helped.
  if (dcRuling) {
    tellRaisedDc(campaign, dcRuling);
  }
  // A roll made again after an overruled ruling carries what the first had.
  if (redo && (redo.advantage || redo.dice.length)) {
    const dice = redo.dice.filter((die) => !resolved.expression.includes(`+${die}`));
    resolved.expression = `${resolved.expression}${dice.map((die) => `+${die}`).join("")}`;
    resolved.conditionNotes = [`rolled as the overruled roll was: ${[redo.advantage ? "advantage" : "", ...redo.dice].filter(Boolean).join(", ")}`, ...(resolved.conditionNotes ?? [])];
  }
  if (helper && sheet) {
    giveHelp(campaign, helper, sheet, skillRow?.name ?? `${args.ability ? `${ABILITY_NAMES[args.ability] ?? args.ability} ` : ""}check`);
    resolved.conditionNotes = [`with ${helper.name}'s help: advantage (Working Together)`, ...(resolved.conditionNotes ?? [])];
  }

  // The inspiration die and a held Help are already baked into the
  // expression, so they are spent either way.
  // A Creation bard's mote rides the die being spent (authored-mote.ts).
  const mote = sheet ? moteOf(sheet, resolved.spendInspiration) : null;
  if (sheet) {
    spendRollCarriers(campaignId, sheet.id, resolved.spendInspiration);
  }

  // The try put on record (check-memory.ts), with what a miss means once its
  // result is known: null while the dice are still with their player.
  const recordTry = (success: boolean | null, total: number | null): string | null => {
    if (!sheet || !checked || typeof args.dc !== "number") {
      return null;
    }
    const under = asked(getSheetById(sheet.id) ?? sheet);
    if (!task) {
      // A contest: no DC to remember, and a miss means what any miss does.
      if (question && under) {
        return settleContest(campaign, turn.id, sheet.id, checked, question, { reason: args.reason ?? "", dc: args.dc, success, total, asked: under });
      }
      return success === false ? outcomeMeans({ check: checked, success: false, missesBefore: 0, guardsBeat: false }) : null;
    }
    return settleCheck(campaign, turn.id, sheet.id, checked, task, { reason: args.reason ?? "", dc: args.dc, success, total, ...(dcRuling?.raised ? { raisedFrom: dcRuling.raised.from } : {}), ...(under ? { asked: under } : {}) });
  };
  const contestLine = contest ? `${contest.contest.name} rolled ${contest.contest.skill} ${contest.contest.total}; ${tieMeans(contest.contest)}.` : null;
  // Portent replaces the d20 before it is thrown, so a wizard holding a number
  // decides here: the roll waits unthrown, and the model waits with it. So
  // does a druid's Weal or a sorcerer's Restore Balance on their own roll
  // (before-roll-logic.ts, issue #908): both are chosen before the throw.
  // Not on initiative: the watch leaves it be (a ruling the maintainer has
  // still to make), and so does a wizard's own card.
  const beforeOwn = canWait && fresh ? ownBeforeRollChoices(fresh, { kind: args.kind, expression: resolved.expression, reactionFree: reactionFreeFor(campaignId, fresh.id) }) : [];
  const foretelling = canWait && fresh && args.kind !== "initiative" ? foretoldLeft(fresh).length > 0 || beforeOwn.length > 0 : false;
  // A save asked with a DC goes on record with the foe whose turn it is as
  // it lands (recordRequestedSave, below): a card that waits carries the
  // ability, so the roll that lands from it is put on record too.
  const requestedSave = args.kind === "saving_throw" && args.dc !== undefined && args.ability ? { requestedSave: args.ability } : null;
  if (sheet && (foretelling || ownDice)) {
    const pending = createPendingRoll({
      campaignId,
      turnId: turn.id,
      toolCallId: model?.toolCallId ?? null,
      userId: sheet.userId,
      characterId: sheet.id,
      kind: args.kind,
      // What the roll says of itself, as the resolver gives it: fields that
      // make its words where it is asked for by name, else the words typed
      // for it (src/lib/dm/rolls.ts `said`).
      ...resolved.said,
      expression: resolved.expression,
      advantage: rolledAdvantage(resolved.expression, resolvedAdvantage(resolved)),
      dc: args.dc ?? null,
      reason: args.reason?.slice(0, 200) ?? "",
      targetEnemyId: args.kind === "damage" ? args.targetEnemyId ?? null : null,
      // The mote the spent inspiration die carried, set off as the roll lands,
      // and the tool a check is made with, for the offers that read it once
      // the player's dice are in (after-roll.ts optionsForPending).
      ...(mote || args.tool || requestedSave ? { carry: { ...(mote ? { mote } : {}), ...(args.tool ? { tool: args.tool } : {}), ...requestedSave } } : {}),
      asked: aiAsked,
      // The screen holds while the player's dice are on their way.
      visibility: model ? "public" : args.visibility ?? "public",
      ...(ownDice ? {} : { parkedFor: "foretold" as const }),
    });
    // What the server's throw would have told the model of the contest and
    // the conditions, for the answer the resumed turn writes: dice entered
    // at the table are told it too, as a foretold roll is.
    const told = [contestLine, ...(resolved.conditionNotes ?? [])].filter(Boolean).join("; ");
    if (told) {
      setPendingCombatNote(pending.id, told);
    }
    publishPersisted(campaignId, "roll_pending", { pendingRoll: publicPendingRoll(pending) });
    recordTry(null, null);
    return {
      ok: true,
      parked: true,
      ...claimFields(),
      note: foretelling ? `Waiting on ${sheet.name} to roll or to use ${beforeRollWords(fresh, beforeOwn)}.` : `Waiting on ${sheet.name} to enter ${resolved.expression}.`,
    };
  }

  try {
    const purpose = sheet ? heroRollTag(args.kind, sheet.name) : undefined;
    let outcome = rollExpression(resolved.expression, undefined, { purpose });
    // A Chronal Shift a watching wizard set on this roll at the stop before
    // it (src/lib/dm/chronal-shift.ts): it goes the wrong way, and the d20s
    // are thrown again, the new roll standing.
    if (sheet && typeof args.dc === "number" && canWaitOnRoll(args.kind)) {
      const by = takeShift(campaignId, purpose, outcome.total >= args.dc);
      if (by) {
        const first = outcome.total;
        outcome = rollExpression(resolved.expression, undefined, { purpose });
        noteShift(campaignId, `${by} used Chronal Shift: ${sheet.name} rolled the ${args.kind.replaceAll("_", " ")} again (${first} became ${outcome.total}), and the new roll stands.`);
      }
    }
    // Convergent Future or Bend Luck set on it at the stop (fate-turn.ts).
    if (sheet && typeof args.dc === "number" && canWaitOnRoll(args.kind)) {
      outcome = takeFate(campaignId, purpose, sheet.name, outcome, args.dc)?.outcome ?? outcome;
      // Saving Face, Lucky Footwork, Inspired Ingenuity or Bountiful Luck (lineage-watch.ts).
      outcome = takeLineage(campaignId, purpose, sheet.name, outcome, { dc: args.dc }, args.kind === "saving_throw" ? rollAbility(flight) : null)?.outcome ?? outcome;
    }
    if (settles && sheet && args.dc !== undefined) {
      outcome = settleHeldDie(campaignId, sheet.id, outcome, args.dc);
    }
    if (sheet && !canWait && canWaitOnRoll(args.kind) && args.kind !== "initiative" && typeof args.dc === "number") {
      // Then a fail-turning feature of a seat with no card
      // (after-roll-settle.ts), a mote's die that burst at the throw or not.
      outcome = settleRows(campaign, sheet, outcome, { kind: args.kind, dc: args.dc, check: { skill: args.kind === "skill_check" ? rollSkill(flight) : null, tool: args.tool }, save: args.kind === "saving_throw" ? rollAbility(flight) : null, luckRode: resolved.spendInspiration?.split("|").includes(LUCK_SPEND) === true });
    }
    // The server threw it: the dice wait on the player when something they
    // hold could change the result, or a wizard beside them could make them
    // roll it again, and the model waits with them.
    const options = canWait && sheet && fresh
      // A luck point spent before the throw (luck: true) was this roll's one.
      ? [
          ...afterRollOptions(fresh, { kind: args.kind, outcome, dc: args.dc ?? null, spent: resolved.spendInspiration?.split("|").includes(LUCK_SPEND) ? ["lucky"] : [], reactionFree: reactionFreeFor(campaignId, fresh.id), check: { skill: args.kind === "skill_check" ? rollSkill(flight) : null, tool: args.tool } }),
          ...allyChoicesFor(campaignId, fresh, { kind: args.kind, outcome, dc: args.dc ?? null, save: args.kind === "saving_throw" ? rollAbility(flight) : null }),
        ]
      : [];
    if (sheet && !options.length && canWaitOnRoll(args.kind) && args.kind !== "initiative" && typeof args.dc === "number") {
      // Nothing of the roller's own or another player's is left to ask: one
      // seat with no card may help a roll that still fails (ally-settle.ts).
      outcome = settleAllyHelp(campaign, sheet, outcome, { kind: args.kind, dc: args.dc, save: args.kind === "saving_throw" ? rollAbility(flight) : null });
    }
    if (sheet && options.length) {
      const pending = createPendingRoll({
        campaignId,
        turnId: turn.id,
        toolCallId: model?.toolCallId ?? null,
        userId: sheet.userId,
        characterId: sheet.id,
        kind: args.kind,
        ...resolved.said,
        expression: resolved.expression,
        advantage: rolledAdvantage(resolved.expression, resolvedAdvantage(resolved)),
        dc: args.dc ?? null,
        reason: args.reason?.slice(0, 200) ?? "",
        // The tool a check is made with, for the offers that read it again
        // as the roll changes (after-roll.ts optionsForPending).
        ...(args.tool || requestedSave ? { carry: { ...(args.tool ? { tool: args.tool } : {}), ...requestedSave } } : {}),
        asked: aiAsked,
        parkedFor: "after_roll",
        thrown: { outcome, options, choosing: false, landing: { status: "fallback", physical: false, source: "digital" }, deadline: afterRollDeadline(campaignId, sheet.userId) },
      });
      // What the digital answer would have told the model, for the answer the
      // resumed turn writes.
      const told = [contestLine, ...(resolved.conditionNotes ?? [])].filter(Boolean).join("; ");
      if (told) {
        setPendingCombatNote(pending.id, told);
      }
      publishPersisted(campaignId, "roll_pending", { pendingRoll: publicPendingRoll(pending) });
      armAfterRollKeep(pending.id, pending.thrown?.deadline);
      recordTry(null, null);
      return {
        ok: true,
        parked: true,
        ...claimFields(),
        note: `Waiting on ${sheet.name} to decide what to do with their roll.`,
      };
    }
    // Stored, sent and added to the turn by the one door for a roll's record
    // (roll-record.ts). The log every seat may replay carries what a PLAYER
    // may see: a roll that is not public is kept there with its number taken
    // out (src/lib/table-delivery.ts tablePayload). A blind roll is sent to
    // every seat that way, and whoever is allowed the number re-fetches it
    // from GET /rolls, exactly as the DM re-fetches their own enemy numbers.
    // A roll behind the screen ("dm", "self") is sent whole to the seats that
    // may read it and to no other.
    const roll = recordRoll({
      campaignId,
      characterId: sheet?.id ?? null,
      requestedBy: "dm",
      // Free text about the sheet's own roll: its owner reads as the roller,
      // and an attack or damage roll says so. With no sheet it is the GM's.
      ...kindAndRoller(args.kind, null, cardRoller(sheet)),
      ...resolved.said,
      advantage: rolledAdvantage(resolved.expression, resolvedAdvantage(resolved)),
      dc: args.dc ?? null,
      result: outcome,
      // A screen is a person's tool; the model's rolls are the table's.
      visibility: model ? "public" : args.visibility ?? "public",
      turn,
      // Thrown here, on the server's dice.
      landing: null,
      // A total the server lands itself, below, leaves nothing to send.
      asked: aiAsked && !(args.kind === "damage" && args.targetEnemyId && serverLandsDamageRoll(campaignId, args.targetEnemyId)),
    });
    const combatNote =
      args.kind === "initiative"
        ? recordInitiativeRoll(campaignId, sheet?.id ?? null, roll.total)
        : null;
    // Superior Inspiration, Perfect Self: a use back on rolling initiative.
    const refilled = args.kind === "initiative" && sheet ? applyInitiativeRefills(campaign, sheet.id) : [];
    const moteLine = sheet ? moteAfterRoll(campaign, sheet, mote, args.kind, outcome) : null;
    const applied =
      args.kind === "damage" && args.targetEnemyId
        ? autoApplyDamageRoll(
            campaign,
            turn,
            args.targetEnemyId,
            roll,
            sheets,
            sheetsById,
            args.damageType,
          )
        : null;
    // A save asked of a player in a fight goes on record with the foe whose
    // turn it is (requested-save.ts): Vigilant Rebuke answers it as it does a forced save.
    if (args.kind === "saving_throw" && sheet && args.dc !== undefined) {
      recordRequestedSave(campaignId, sheet.id, args.ability, roll.total >= args.dc, args.dc);
    }
    const means = args.dc !== undefined ? recordTry(roll.total >= args.dc, roll.total) : null;
    // A goal that takes several successes is counted by the server
    // (scene-goal.ts): this roll moves it, or opens the one its reason
    // writes. A repeated try in a fight with no goal running is told how.
    const goal = sheet && task && checked && typeof args.dc === "number"
      ? countTowardGoal(campaign, sheet, sheets.map((entry) => entry.name), { reason: args.reason ?? "", stems: task.stems, check: checked.skill ?? checked.tool ?? checked.ability ?? "check", dc: args.dc, total: roll.total, success: roll.total >= args.dc })
      : null;
    const goalHint = !goal && aiAsked && dcRuling?.repeated && getActiveEncounter(campaignId) ? GOAL_HINT : null;
    // Rolled on the character's own turn with the action unspent: the answer
    // says the check cost none and where a deed that takes one goes
    // (fight-check-logic.ts freeCheckNote). The AI's call only: a person at
    // the console rules what a check costs.
    const fight = aiAsked && sheet ? getActiveEncounter(campaignId) : null;
    const budget = fight && sheet ? ownBudget(fight, getSheetById(sheet.id) ?? sheet) : null;
    const freeCheck =
      fight && sheet
        ? freeCheckNote({ kind: args.kind, skillId: skillRow?.id ?? null }, sheet.name, ownTurnOf(fight, sheet.id), Boolean(budget) && !budget?.actionUsed && !budget?.attacksMade)
        : null;
    return {
      ok: true,
      total: roll.total,
      dice: outcome.terms,
      ...(args.dc !== undefined ? { dc: args.dc, success: roll.total >= args.dc } : {}),
      ...(means ? { means } : {}),
      ...(goal ? { goal: goal.goal, ...(goal.ended ? { goalEnded: goal.ended } : {}) } : {}),
      ...(goalHint ? { goalHint } : {}),
      ...(freeCheck ? { action: freeCheck } : {}),
      ...(contestLine ? { contest: contestLine } : {}),
      ...(aloneNote ? { alone: aloneNote } : {}),
      ...(outcome.crit ? { crit: outcome.crit } : {}),
      ...(resolved.conditionNotes ? { conditionEffects: resolved.conditionNotes } : {}),
      ...claimFields(),
      ...(combatNote ? { combat: combatNote } : {}),
      ...(refilled.length ? { refilled } : {}),
      ...(moteLine ? { mote: moteLine } : {}),
      ...(applied ? { applied } : {}),
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid dice expression.", retry: true };
  }
}
