import { endShadowInvisibility } from "@/lib/dm/one-with-shadows";
import { z } from "zod";
import { normalizeAbility } from "@/lib/dm/arg-coerce";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { markSurge } from "@/lib/dm/genre-gh-last-one-out";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import type { DmTurn } from "@/lib/db/dm-turns";
import { publishPersisted } from "@/lib/events";
import { conditionTurnShape } from "@/lib/srd/condition-effects";
import { dashCount, type TurnBudget } from "@/lib/dm/action-budget";
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { pcMoveBudget } from "@/lib/battlemap/view";
import { addSheetCondition } from "@/lib/dm/action-common";
import { counterSpend, kiSpend } from "@/lib/dm/bonus-actions";
import { ACTIONS, priceAction, type Price } from "@/lib/dm/action-price";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { chargerShove } from "@/lib/dm/ar-wbf-feat-turn";
import { canAct, canEnemyAct } from "@/lib/dm/can-act";
import { heldTurnRefusal, ownTurnOf } from "@/lib/dm/held-turn";
import { holdsFeat } from "@/lib/srd/feat-effects";
import { spendHitDice } from "@/lib/dm/hit-dice";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { charmedBy } from "@/lib/dm/enemy-profile";
import { slowedSpeed } from "@/lib/dm/vitals-logic";
import { characterEscape } from "@/lib/dm/grapple";
import { callsManacles, foesManacles, manaclesUse } from "@/lib/dm/manacles";
import { setCarriedTrap } from "@/lib/dm/set-traps";
import { workNamedPart } from "@/lib/dm/moving-parts-worked";
import { squeezeSlip } from "@/lib/dm/ar-ws-squeeze";
import { handleEnemyTakeAction } from "@/lib/dm/enemy-actions";
import { pin } from "@/lib/dm/grappler-pin";
import { readyAction, searchAction, objectAction } from "@/lib/dm/object-actions";
import { improviseAction, sceneNarration } from "@/lib/dm/improvise";
import { IMPROVISED_CONDITIONS, IMPROVISED_DAMAGE } from "@/lib/dm/improvise-logic";
import { DIFFICULTY_TIERS } from "@/lib/srd/dc";
import { SRD_SKILLS } from "@/lib/srd";
import { skillIdOf } from "@/lib/srd/companion-build";
import { ABILITIES } from "@/lib/schemas/abilities";
import { READIABLE } from "@/lib/dm/readied-kinds";
import { readiedReleaseFor } from "@/lib/dm/readied-release";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { readySpell } from "@/lib/dm/readied-spell";
import { applyDmMutation } from "@/lib/dm/mutations";
import { DODGING } from "@/lib/dm/condition-logic";
import { handleMountAction } from "@/lib/dm/mount-combat";
import { familiarAction } from "@/lib/dm/familiar-help";
import { contest, help, hide } from "@/lib/dm/combat-actions";
import { payGrapplingStrike } from "@/lib/dm/maneuver-reactions";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { badArguments, toolError, type ToolError, type ToolResult } from "@/lib/dm/tool-errors";
import { hasDestination, planActionWalk, walkActionPlan, type ActionWalk } from "@/lib/dm/action-walk";
import { fittedText } from "@/lib/dm/fitted-text";
import { shakeAwake } from "@/lib/dm/shake-awake";
import { steadyAim } from "@/lib/dm/steady-aim";
import { studyFoes } from "@/lib/dm/leader";
import { conditionBlocksDash } from "@/lib/srd/condition-effect-queries";
import { hitDiceLeft } from "@/lib/srd/hit-dice-left";

// The rest of a 5e turn: the actions that are not attacks or spells, plus
// reactions. Dodge, Dash, Disengage, Hide, Help, Grapple, and Shove all had
// no representation at all before this, so the model narrated them freely
// with no mechanical consequence; grapples in particular were pure fiction.
//
// Each one lands as real state: Dodge writes a condition the attack engine
// reads, Grapple and Shove run the SRD contested check through the real dice
// engine, Dash flags the doubled movement the battle map honors. Ready,
// Search, Use an Object and the escape from a grapple joined them later
// (src/lib/dm/object-actions.ts, src/lib/dm/grapple.ts), and the features
// that move an action to the bonus action are read in
// src/lib/dm/bonus-actions.ts and priced in src/lib/dm/action-price.ts.
// use_reaction lives in reaction-tools.ts.
//
// This module must not be imported by encounter-tools (the import points the
// other way); it imports the enemy helpers and the sheet layer only.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

const SKILL_IDS = SRD_SKILLS.map((skill) => skill.id) as [string, ...string[]];

// A skill written by its name ("Sleight of Hand") is its id; anything else
// is left for the schema to refuse with the list.
const skillKey = (value: unknown) => (typeof value === "string" ? (skillIdOf(value) ?? value) : value);

export const ACTION_TOOL_NAMES = ["take_action", "use_reaction"] as const;

export const actionTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "take_action",
      description:
        "Resolve a character or an enemy taking a 5e action that is not an attack or a spell. Pin is the Grappler feat's, on the creature they grapple. Improvise: a fight action no other tool names, the deed in reason; never a blow at a creature (weapon, thrown thing, punch, kick), which is pc_attack. One call rolls it, a contest against targetEnemyId or a check against difficulty, and a win lands condition and damage. Grapple and Shove each replace ONE attack of the Attack action, so a character with Extra Attack can grapple and still swing. Ready commits ONE action (`readied`, or a spell in `spell`) to their reaction until their next turn; its result says how to release it. Call it BEFORE narrating the action; narrate exactly what it reports.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          action: { type: "string", enum: [...ACTIONS] },
          bonus: {
            type: "boolean",
            // Which feature takes which action is said by the refusal
            // (bonus-routes.ts noBonusRoute, action-price.ts).
            description: "As a bonus action: Cunning Action, Fast Hands, Expeditious Retreat or a monk's ki. The server checks the feature and spends the ki.",
          },
          mount: { type: "boolean", description: "The mount's own action (dash, disengage, dodge)." },
          petName: { type: "string", description: "Help: their familiar helps instead." },
          targetEnemyId: {
            type: "string",
            description:
              "Grapple, Shove, Pin, Help or Improvise: the enemy acted against, exact enemyId from GAME STATE. For Help, the enemy the ally attacks (within 5 feet of the helper); omit to help an ability check.",
          },
          targetCharacterId: {
            type: "string",
            description: "Help, Wake or manacles: the ally helped, woken or bound, exact characterId from GAME STATE.",
          },
          shove: {
            type: "string",
            enum: ["prone", "push"],
            description: "Shove only: knock the target prone (the default) or push it 5 feet back.",
          },
          trigger: {
            type: "string",
            description: "Ready only, and required for it: what the action waits for ('the ogre comes through the door').",
          },
          readied: {
            type: "string",
            enum: [...READIABLE],
            // The tool that releases each is named in the result of Ready (object-actions.ts readyAction).
            description: "Ready only: the action the trigger releases, attack (the default) or another. The result names its release tool; a spell goes in `spell`.",
          },
          // The eighteen skill ids are left out of the schema, since they
          // cost the trimmed set of a 48K table its spare room, a model knows
          // them, and a wrong one is refused with the list (takeActionSchema).
          skill: { type: "string", description: "Search: perception (the default) or investigation. Improvise: the character's skill." },
          ability: { type: "string", enum: [...ABILITIES], description: "Improvise: an ability instead of a skill. Escape from manacles: dex slips, str breaks." },
          contestSkill: { type: "string", description: "Improvise: the creature's opposing skill or ability, if unusual." },
          difficulty: { type: "string", enum: [...DIFFICULTY_TIERS], description: "Improvise, search: the DC; needed with no creature." },
          condition: { type: "string", enum: [...IMPROVISED_CONDITIONS], description: "Improvise: what a win does to the creature." },
          damage: { type: "string", enum: [...IMPROVISED_DAMAGE], description: "Improvise: a win's damage, with damageType: 1d10 a falling shelf, 4d10 a cave-in." },
          damageType: { type: "string" },
          distanceFt: { type: "integer", minimum: 0, description: "Improvise on the battle map (required): feet to the thing used, as narrated, never a guess." },
          item: {
            type: "string",
            description: "Use an Object only: a carried object (consumables are use_item). Manacles or Thieves' Tools on a target bind, unlock or pick; captors out of a fight send Manacles and targetCharacterId alone.",
          },
          scene: { type: "string", description: "Improvise: the thing used, in the narration's words." },
          enemyId: {
            type: "string",
            description: "An enemy's Dash, Disengage, Dodge, Escape, Wake, Search or Rally: its exact enemyId from GAME STATE. Omit characterId; with Manacles it binds targetCharacterId.",
          },
          toward: { type: "string", description: "Dash or Disengage: who to move beside (id or name); the server walks them there." },
          spell: {
            type: "string",
            // How it is released is in the result (readied-spell.ts readySpell).
            description: "Ready only: a one-action spell to ready instead of an attack. The server casts it now (slot, concentration); the result says how to release it.",
          },
          level: {
            type: "integer",
            minimum: 1,
            maximum: 9,
            description: "Ready with a spell only: the slot level to cast it from. Omit for the spell's own level.",
          },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["action"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "use_reaction",
      description:
        "Resolve a character spending their reaction on a feature or spell that answers someone else's turn; the server applies it. The server keeps each character's open hits (GAME STATE), so a reaction to a hit that already landed (Shield, Uncanny Dodge, Deflect Missiles, Cutting Words, Protection) re-resolves that attack and gives back what the rules give back. Also Slow Fall and Feather Fall (after a fall), Hellish Rebuke, and Counterspell (call it BEFORE the enemy's spell is resolved: a countered spell spends the enemy's action and is not cast). Subclass reactions resolve the same way (feature). Only the holder of a feature uses it, and a refusal spends nothing. Opportunity attacks are not taken here: on a battle map the server rolls them itself; off the map it resolves the swing. One reaction per round, refreshed at the start of their turn.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          feature: {
            type: "string",
            description:
              "What they react with, by name (Shield, Uncanny Dodge, Cutting Words). Subclass reactions go by name too: against the hit, Spectral Defense, Spirit Shield, Protective Field, Guardian Coil, Song of Defense, Body of the Astral Self, Arcane Deflection, Combat Inspiration, Shadowy Dodge and Dampen Elements; onto the protector (targetCharacterId), Divine Allegiance, Aura of the Guardian and Protective Bond; at an enemy (targetEnemyId), Storm's Fury, Halo of Spores, Vigilant Rebuke (only when someone just made an INT, WIS or CHA save: name the creature that forced it), Ascendant Aspect, Opportunist, Hold the Line, Soul of Vengeance, Slayer's Counter, Voice of Authority, Inspiring Surge, Tipsy Sway (1 ki), Retaliation and Stand Against the Tide; a move of up to half their speed with no opportunity attacks (x and y), Skirmisher and Relentless Avenger.",
          },
          targetCharacterId: {
            type: "string",
            description:
              "The ally the reaction is for: exact characterId from GAME STATE. Protection's, Cutting Words' or Feather Fall's ally.",
          },
          targetEnemyId: {
            type: "string",
            description:
              "The enemy the reaction answers: exact enemyId from GAME STATE. Hellish Rebuke's attacker, Counterspell's caster, Deflect Missiles' shooter (to throw the missile back, 1 ki), an opportunity attack's target off the map, the creature Misdirection turns the blow onto (a character: targetCharacterId).",
          },
          spell: {
            type: "string",
            description: "Counterspell only: the spell the enemy is casting, as its stat block names it.",
          },
          variant: {
            type: "string",
            description: "Cauterizing Flames only: 'heal' (targetCharacterId) or 'burn' (targetEnemyId).",
          },
          level: {
            type: "integer",
            minimum: 1,
            maximum: 9,
            description: "Slot level of a reaction spell cast higher, or Song of Defense's; omit for the spell's own level. The server spends the slot.",
          },
          hit: {
            type: "string",
            description:
              "The open hit it answers (its hitId in GAME STATE), when the character has several.",
          },
          x: { type: "integer", minimum: 0, description: "Skirmisher, Relentless Avenger only: the column of the square the character moves to." },
          y: { type: "integer", minimum: 0, description: "Skirmisher, Relentless Avenger only: the row of the square the character moves to." },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["characterId", "feature"],
      },
    },
  },
];

const takeActionSchema = z.object({
  characterId: z.string().optional(),
  action: z.enum(ACTIONS),
  readied: z.enum(READIABLE).optional(),
  bonus: z.coerce.boolean().optional(),
  // A controlled mount's Dash, Disengage or Dodge (SRD 5.1, Controlling a Mount).
  mount: z.coerce.boolean().optional(),
  // A familiar's own Help (familiar-help.ts).
  petName: z.string().trim().min(1).max(60).optional(),
  targetEnemyId: z.string().optional(),
  targetCharacterId: z.string().optional(),
  shove: z.enum(["prone", "push"]).optional(),
  trigger: fittedText(200).optional(),
  // The schema offers no skill enum (it cost a 48K table's trimmed set its
  // room), so a skill by its name ("Sleight of Hand") is its id here, and a
  // wrong one is refused with the list.
  skill: z.preprocess(skillKey, z.enum(SKILL_IDS)).optional(),
  // An ability by its rules name ("Strength", "DEX") is its id, as every
  // other tool reads one (arg-coerce.ts); a skill name is left as it came.
  ability: z.preprocess(normalizeAbility, z.enum(ABILITIES)).optional(),
  contestSkill: z.preprocess((value) => skillKey(normalizeAbility(value)), z.enum([...SKILL_IDS, ...ABILITIES])).optional(),
  difficulty: z.enum(DIFFICULTY_TIERS).optional(),
  condition: z.enum(IMPROVISED_CONDITIONS).optional(),
  damage: z.enum(IMPROVISED_DAMAGE).optional(),
  damageType: z.string().max(40).optional(),
  // A null or empty distance is none given: coerced, it read as 0 feet, the
  // thing in hand, and the reach check it exists for passed unasked.
  distanceFt: z.preprocess((value) => (value === null || value === "" ? undefined : value), z.coerce.number().int().min(0).optional()),
  item: z.string().max(80).optional(),
  scene: z.string().max(160).optional(),
  enemyId: z.string().optional(),
  spell: z.string().max(80).optional(),
  level: z.coerce.number().int().min(1).max(9).optional(),
  toward: z.string().max(120).optional(),
  reason: z.string().optional(),
});

// ---- budget plumbing ----

// Lives in src/lib/dm/turn-budget.ts; re-exported for the callers that
// learned it here.
export { attacksAllowedFor } from "@/lib/dm/turn-budget";
export { handleUseReaction } from "@/lib/dm/reaction-tools";

// ---- take_action ----

// The board's own count of the movement left once the Dash is stored, so the
// GM narrates the distance the map will let them walk, not a guess.
function movementLeftAfterDash(campaignId: string, sheet: CharacterSheet): string | null {
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const token = map ? getTokenByRef(map.id, sheet.id) : null;
  if (!encounter || !map || !token) {
    return null;
  }
  const live = getSheetById(sheet.id) ?? sheet;
  const { tiles } = pcMoveBudget(campaignId, encounter, map, live, token);
  return `Movement left this turn: ${tiles * 5} ft, counted by the board.`;
}

// What a Dash or Disengage reports about the walk: where it went, or the
// movement still owed. With no destination on a battle map the GM is told
// nothing has moved, so a narrated run is walked or left to the player
// (issue #666: a companion's Dash committed its action and it stood still).
function walkFields(
  campaignId: string,
  moved: ReturnType<typeof walkActionPlan> | null,
  mover: Pick<CharacterSheet, "id" | "name" | "isCompanion">,
  plan: ActionWalk | null,
): Record<string, unknown> {
  if (moved) {
    return moved;
  }
  if (plan || !onTheBoard(campaignId, mover.id)) {
    return {};
  }
  return {
    moveOwed: mover.isCompanion
      ? `Nothing has moved yet: walk ${mover.name} with move_token to where they go, or pass toward with the action.`
      : `Nothing has moved yet: if their player said where ${mover.name} goes, walk them there with move_token; otherwise their player moves their own token.`,
  };
}

function onTheBoard(campaignId: string, refId: string): boolean {
  const encounter = getActiveEncounter(campaignId);
  const map = encounter ? getBattleMapForEncounter(encounter.id) : null;
  return Boolean(map && getTokenByRef(map.id, refId));
}

// An enemy's Dash or Disengage with somewhere to go (issue #666): the walk
// is checked once the action itself can be taken, and walked once it is.
function enemyActionAndWalk(
  campaign: Campaign,
  turn: DmTurn,
  args: z.infer<typeof takeActionSchema>,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  const enemyId = args.enemyId as string;
  const encounter = getActiveEncounter(campaign.id);
  const enemy = encounter && hasDestination(args) ? resolveEnemyRef(encounter.id, enemyId) : null;
  // The act's own gates first (tool-errors.ts): a dead or spent enemy hears
  // that, not a word about the square it named.
  const gate = enemy && encounter ? canEnemyAct({ enemy, encounter, kind: args.bonus ? "bonus" : "action" }) : null;
  const plan = enemy && gate?.ok ? planActionWalk(campaign, turn, { id: enemy.id, name: enemy.displayName }, args.action, args, false) : null;
  if (plan && "error" in plan) {
    return toolError(plan);
  }
  const acted = handleEnemyTakeAction(campaign, turn, {
    enemyId,
    action: args.action,
    bonus: args.bonus,
    ability: args.ability,
    item: args.item,
    targetCharacterId: args.targetCharacterId,
    targetEnemyId: args.targetEnemyId,
  });
  if (acted.error || !enemy || !hasDestination(args)) {
    return acted;
  }
  // A bonus route (Nimble Escape, Aggressive) the gate above did not see:
  // the destination is checked now, and a bad one leaves the walk owed.
  const late = plan ?? planActionWalk(campaign, turn, { id: enemy.id, name: enemy.displayName }, args.action, args, false, true);
  if (!late || "error" in late) {
    return { ...acted, ...(late ? { moveOwed: late.error } : {}) };
  }
  return { ...acted, ...walkActionPlan(campaign, turn, late, sheets, sheetsById) };
}

// What a character sent "rally" is told. The word is in the one action list
// both kinds of creature share, so the model can send it for the wrong one.
const RALLY_IS_AN_ENEMYS = {
  error: "Rally is an enemy leader's action, calling its broken side back: send it with enemyId on that leader's turn, not characterId. Nothing was spent.",
  retry: true,
} as const;

export function handleTakeAction(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments: take_action's arguments are not JSON.", error, rawArguments);
  }
  const parsed = takeActionSchema.safeParse(raw);
  if (!parsed.success) {
    // The field and its fault, so the model fixes that field rather than
    // guessing (an ability sent as "athletics" was answered with a list of
    // fields it had sent right).
    const issue = parsed.error.issues[0];
    return { error: `Invalid arguments: take_action field ${issue.path.join(".")}: ${issue.message}. Nothing was spent.`, retry: true };
  }
  // A hero's action at an enemy, its id in enemyId with no target named: "Hedda
  // walks up to the labourer and grapples him" is Hedda's grapple of him. It
  // was sent back with nothing done (epic run 2027-01-01, S4).
  // Only on that hero's own turn: on the enemy's, the two ids read the other way.
  const acting = parsed.data.enemyId?.trim() ? resolveSheetRef(parsed.data.characterId, sheets, sheetsById) : null;
  const aimed = turn.actor === "ai" && acting && !parsed.data.targetEnemyId?.trim() && !parsed.data.targetCharacterId?.trim() && ownTurnOf(getActiveEncounter(campaign.id), acting.id);
  const args = aimed ? { ...parsed.data, targetEnemyId: parsed.data.enemyId, enemyId: undefined } : parsed.data;
  // An enemy's action (src/lib/dm/enemy-actions.ts, issue #621). With both
  // ids and a target besides, which creature acts is the model's to say, not
  // the server's to guess.
  if (args.enemyId?.trim()) {
    if (args.characterId?.trim()) {
      return { error: "take_action is one creature's action: characterId for a character or enemyId for an enemy, not both. Drop enemyId for the character's action, or characterId for the enemy's. Nothing was spent.", retry: true };
    }
    return enemyActionAndWalk(campaign, turn, args, sheets, sheetsById);
  }
  // Captors out of a fight manacling a character, or unlocking their own
  // set (manacles.ts): the GM's people, who are no creature on record.
  if (!args.characterId?.trim() && args.action === "use_object" && args.targetCharacterId?.trim() && callsManacles(args.item)) {
    return captorsManacles(campaign, turn, args);
  }
  const staleSheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  const sheet = staleSheet ? (getSheetById(staleSheet.id) ?? staleSheet) : null;
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  // The controlled mount's own action, not the rider's (mount-combat.ts).
  if (args.mount) {
    return handleMountAction(campaign, sheet, args.action);
  }
  // The familiar's own Help, not its owner's (familiar-help.ts).
  if (args.petName) {
    return familiarAction(campaign, sheet, { petName: args.petName, action: args.action, targetCharacterId: args.targetCharacterId, targetEnemyId: args.targetEnemyId });
  }
  // An enemy leader's alone (issue 1501, rally.ts): a character has no broken
  // side to call back, so the call is sent again for the leader. Said before
  // anything is asked of the character's own turn.
  if (args.action === "rally") {
    return RALLY_IS_AN_ENEMYS;
  }
  // A bonus action whether or not the call says `bonus`, and never one that
  // is readied, so it asks its own questions of the turn.
  if (args.action === "steady_aim") {
    return steadyAim(campaign, sheet);
  }
  const encounter = getActiveEncounter(campaign.id);
  // Revelation in Flesh's slip out of a grapple or a nonmagical restraint: 5
  // feet of movement, no action and no check (ar-ws-squeeze.ts).
  const slip = args.action === "escape" ? squeezeSlip(campaign, sheet, encounter) : null;
  if (slip && "done" in slip) {
    return slip.done;
  }
  // Off their turn, the action they readied: released with their reaction,
  // priced by nothing else (readied-release.ts). Readying is never a release.
  // A pin is never readied (it is not among the readiable actions), nor a wake.
  const readied = args.action === "ready" || args.action === "pin" || args.action === "wake" ? null : readiedReleaseFor(sheet, encounter, args.action);
  if (readied && "error" in readied) {
    return toolError(readied);
  }
  if (!readied) {
    const allowed = canAct({ sheet, encounter, kind: args.bonus ? "bonus" : "action" });
    if (!allowed.ok) {
      return toolError(allowed);
    }
    const heldOff = heldTurnRefusal(encounter, sheet);
    if (heldOff) {
      return heldOff;
    }
  }

  // The action is priced here and paid for below, by `spend`, once the
  // action's own checks have passed: a grapple refused for size or a Help
  // with no ally named leaves the turn its action.
  const budget = budgetFor(
    encounter,
    sheet.id,
    attacksAllowedFor(sheet),
    conditionTurnShape(sheet.conditions),
  );
  // Under Fire's route opens while an ally lies at 0 hit points.
  const allyDown = sheets.some((entry) => entry.id !== sheet.id && (getSheetById(entry.id) ?? entry).currentHp <= 0 && !(getSheetById(entry.id) ?? entry).deathSaves?.dead);
  const price: Price | ToolError = readied
    ? { budget: null }
    : priceAction(sheet, budget && encounter ? budget : null, args.action, args.bonus === true, { allyDown, skill: args.skill });
  if ("error" in price) {
    return toolError(price);
  }
  // Where a Dash or Disengage goes (action-walk.ts, issue #666): checked
  // once the action can be paid for, before anything is spent.
  const plan = planActionWalk(campaign, turn, sheet, args.action, args, Boolean(readied));
  if (plan && "error" in plan) {
    return toolError(plan);
  }
  const costs: Record<string, unknown> = {};
  const spend = (flags: Partial<Pick<TurnBudget, "dashed" | "dashes" | "disengaged">> = {}) => {
    // An action, or the reaction a readied one is released with, ends One
    // with Shadows' invisibility (one-with-shadows.ts); a bonus action does not.
    const shadow = readied || !args.bonus ? endShadowInvisibility(campaign.id, sheet.id, readied ? "takes a reaction" : "takes an action") : null;
    if (shadow) {
      costs.oneWithShadows = shadow;
    }
    if (readied) {
      Object.assign(costs, readied.release());
      return;
    }
    if (encounter && price.budget) {
      storeBudget(encounter, { ...price.budget, ...flags });
    }
    if (price.ki) {
      const covered = kiSpend(getSheetById(sheet.id) ?? sheet, price.ki, price.feature ?? "ki");
      if (!("error" in covered)) {
        const updated = patchSheet(sheet.id, { resources: covered.resources });
        if (updated) {
          publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
        }
        costs.ki = `${price.ki} ki (${price.feature})`;
      }
    }
    if (price.counter) {
      const covered = counterSpend(getSheetById(sheet.id) ?? sheet, price.counter.id, price.counter.feature);
      if (!("error" in covered)) {
        const updated = patchSheet(sheet.id, { resources: covered.resources });
        if (updated) {
          publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
        }
        costs.uses = `1 use (${price.counter.feature})`;
        // Adrenaline Surge's Dash or Disengage opens Last One Out to the
        // survivor's allies (genre-gh-last-one-out.ts).
        if (price.counter.feature === "Adrenaline Surge") {
          markSurge(campaign.id, args.action);
        }
      }
    }
    if (price.note) {
      costs.cost = price.note;
    }
  };
  const inFight = encounter !== null && (encounter.kind ?? "fight") === "fight";

  // What `spend` recorded (a release's reaction, ki, a counted use) rides
  // every action's reply, whichever handler wrote it.
  const resolveAction = (): Record<string, unknown> => {
  switch (args.action) {
    case "dodge": {
      spend();
      // Until their next turn, attacks against them have disadvantage and
      // they have advantage on DEX saves.
      addSheetCondition(campaign, sheet, DODGING, { untilTurnOf: sheet.id });
      // Dwarven Fortitude (a dwarf's feat): a Dodge in a fight may spend one
      // hit die to heal. Spent whenever the dwarf is hurt and has a die
      // left, since a hurt dwarf who dodges is the case the feat is for.
      const fortitude = inFight ? dwarvenFortitude(campaign, turn, getSheetById(sheet.id) ?? sheet) : null;
      return {
        ok: true,
        action: "Dodge",
        ...costs,
        applied: `${sheet.name} is dodging: every attack against them rolls at disadvantage until their next turn, and they have advantage on Dexterity saves. The server applies it.${fortitude ? ` ${fortitude}` : ""}`,
      };
    }
    case "dash": {
      // "The increase equals your speed, after applying any modifiers" (SRD
      // 5.1, Dash): at speed 0 it buys nothing, as the Hand's card says, and
      // a grappled hero's action was spent on it.
      // Exhaustion's 0 as well (vitals-logic.ts slowedSpeed).
      if (inFight && slowedSpeed(sheet) === 0) {
        return { error: `${sheet.name}'s speed is 0, so a Dash goes nowhere. Nothing was spent.`, refused: "rules" };
      }
      const worn = conditionBlocksDash(sheet.conditions);
      if (worn) {
        return { error: `${sheet.name} is at ${worn} and cannot Dash. Nothing was spent.`, refused: "rules" };
      }
      // Each Dash adds the speed again, so a second one (Cunning Action,
      // Action Surge) is never a spend that buys nothing.
      spend(price.budget ? { dashed: true, dashes: dashCount(price.budget) + 1 } : { dashed: true });
      const moved = plan ? walkActionPlan(campaign, turn, plan, sheets, sheetsById) : null;
      const left = moved && "walked" in moved ? null : movementLeftAfterDash(campaign.id, sheet);
      return {
        ok: true,
        action: "Dash",
        ...costs,
        applied: `${sheet.name} adds their speed to their movement this turn; the battle map allows the extra distance.${left ? ` ${left}` : ""}`,
        ...walkFields(campaign.id, moved, sheet, plan),
      };
    }
    case "disengage": {
      spend({ disengaged: true });
      const moved = plan ? walkActionPlan(campaign, turn, plan, sheets, sheetsById) : null;
      return {
        ok: true,
        action: "Disengage",
        ...costs,
        applied: `${sheet.name} can move out of every enemy's reach this turn without provoking an opportunity attack.`,
        ...walkFields(campaign.id, moved, sheet, plan),
      };
    }
    case "hide":
      return hide(campaign, turn, sheet, encounter, spend, costs);
    case "help":
      return help(campaign, sheet, encounter, args, sheets, sheetsById, spend);
    case "grapple":
    case "shove": {
      // Each is "a special melee attack" (SRD 5.1, Grappling; Shoving a
      // Creature), and "a charmed creature can't attack the charmer" (Charmed):
      // refused as pc_attack refuses it (pc-attack-gate.ts). Brom, charmed by
      // a goblin, grappled it and shoved it prone.
      const ref = args.targetEnemyId?.trim() ?? "";
      const aimed = ref && encounter ? resolveEnemyRef(encounter.id, ref) : null;
      if (ref && charmedBy(sheet.conditions, sheet.conditionMeta, aimed?.id ?? ref)) {
        return { error: `${sheet.name} is charmed by ${aimed?.displayName ?? "that creature"} and cannot attack it: a ${args.action} is a melee attack. Nothing was spent; pick another target.`, refused: "rules" };
      }
      if (price.feature !== "Grappling Strike") {
        // Charger's shove after a 10-foot straight run pushes 10 feet more.
        const charge = chargerShove(encounter, sheet.id, price.feature);
        if (charge) {
          costs.charger = charge.note;
        }
        return contest(campaign, turn, sheet, encounter, args, spend, costs, undefined, charge?.tiles ?? 0);
      }
      // The Superiority Die rides the Athletics check; it is paid with the
      // bonus action, once the contest's own checks pass.
      return contest(campaign, turn, sheet, encounter, args, spend, costs, () => {
        const strike = payGrapplingStrike(campaign, turn.id, sheet, args.targetEnemyId);
        return "error" in strike ? strike : { die: strike.die, label: "Grappling Strike" };
      });
    }
    case "ready":
      // A readied spell is cast now and held (src/lib/dm/readied-spell.ts);
      // its casting is the Ready action's cost.
      if (args.spell?.trim()) {
        return readySpell(campaign, turn, sheet, { spell: args.spell, level: args.level, trigger: args.trigger, inFight }, (castArgs) =>
          applyDmMutation(campaign, turn.id, "use_spell_slot", JSON.stringify(castArgs), sheets, sheetsById).result,
        );
      }
      return readyAction(campaign, sheet, args.trigger, inFight, { spend: () => spend() }, args.readied ?? "attack");
    case "search": {
      const skill = args.skill ?? "perception";
      // With Insight, the hero studies the enemy for its leader (issue 1501,
      // step 5, leader.ts): what the Hand's Study card sends.
      if (skill === "insight") {
        return studyFoes(campaign, turn, sheet, encounter, () => spend());
      }
      if (skill !== "perception" && skill !== "investigation") {
        return { error: `Search is a Perception or an Investigation check, not ${skill}. Nothing was spent.`, retry: true };
      }
      return searchAction(campaign, turn, sheet, skill, { spend: () => spend() }, { difficulty: args.difficulty, reason: args.reason });
    }
    case "use_object":
      // Manacles put on, opened or picked (manacles.ts), a lever or a wheel of
      // the board they stand beside (moving-parts.ts, which spends the turn's
      // object interaction itself), a carried trap set on the board
      // (set-traps.ts); else the plain use.
      return manaclesUse(campaign, turn, sheet, args, () => spend()) ?? workNamedPart(campaign, sheet, `${args.item ?? ""} ${args.reason ?? ""}`, turn) ?? setCarriedTrap(campaign, turn, sheet, args.item, () => spend()) ?? objectAction(
        campaign,
        turn,
        sheet,
        args.item,
        args.reason,
        { spend: () => spend() },
        price.feature === "Fast Hands" ? "their bonus action (Fast Hands)" : undefined,
      );
    case "escape":
      return characterEscape(campaign, turn, sheet, () => spend(), args.ability);
    case "pin":
      return pin(campaign, turn, sheet, encounter, args.targetEnemyId, () => spend());
    case "wake":
      return shakeAwake(campaign, sheet, args, sheets, sheetsById, () => spend());
    case "rally":
      // Turned away above, before this character's turn was asked anything.
      return RALLY_IS_AN_ENEMYS;
    case "steady_aim":
      // Answered above, as a bonus action.
      return steadyAim(campaign, sheet);
    case "improvise":
      return improviseAction(
        campaign,
        turn,
        sheet,
        encounter,
        args,
        turn.actor === "ai"
          ? {
              quoted: args.scene,
              distanceFt: args.distanceFt,
              narration: sceneNarration(campaign.id, encounter?.summary ?? null),
              language: campaign.gameSettings.tableLanguage,
              released: Boolean(readied),
            }
          : null,
        sheets,
        sheetsById,
        () => spend(),
      );
  }
  };
  const outcome = resolveAction();
  return "error" in outcome ? outcome : { ...costs, ...outcome, ...(slip ? { [slip.key]: slip.note } : {}) };
}

// In a fight a captor is a creature with a turn: its binding is its own
// action, sent with its enemyId, so it is spent and its reach measured.
function captorsManacles(campaign: Campaign, turn: DmTurn, args: z.infer<typeof takeActionSchema>): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (encounter && (encounter.kind ?? "fight") === "fight") {
    return { error: "In a fight, a captor's manacles are its own Use an Object: send its enemyId with the call. Nothing was spent.", retry: true };
  }
  return foesManacles(campaign, turn, { kind: "captors" }, args, () => {}) ?? { error: "Manacles need targetCharacterId. Nothing was spent.", retry: true };
}

// Dwarven Fortitude: one hit die spent on the Dodge, rolled and added to
// the hit points with the Constitution modifier (src/lib/dm/hit-dice.ts, the
// short rest's spend). Null when the feat, a wound or a die is missing.
function dwarvenFortitude(campaign: Campaign, turn: DmTurn, sheet: CharacterSheet): string | null {
  if (!holdsFeat(sheet, "Dwarven Fortitude") || sheet.currentHp <= 0 || sheet.currentHp >= sheet.maxHp) {
    return null;
  }
  if (!sheet.hitDice || hitDiceLeft(sheet) < 1) {
    return null;
  }
  const out = spendHitDice({ campaign, turnId: turn.id, sheetId: sheet.id, requested: 1, songDie: null, reason: "Dwarven Fortitude", requestedBy: "dm" });
  if ("error" in out) {
    return null;
  }
  const healed = getSheetById(sheet.id);
  return `Dwarven Fortitude: one hit die spent, ${sheet.name} is at ${healed?.currentHp ?? sheet.currentHp}/${sheet.maxHp} hit points.`;
}
