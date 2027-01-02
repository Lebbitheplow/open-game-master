import { blowWeightAfter } from "@/lib/dm/blow-weight-logic";
import { randomUUID } from "node:crypto";
import { actionUsed, effectUsed, foeTarget, namedUsed, saveSaid, sheetTarget } from "@/lib/roll-parts";
import { laidBeside } from "@/lib/srd/spell-choice-extras";
import { cursedPart } from "@/lib/dm/creature-spell-hit";
import { hitPointsNow, shrinkMaximum, speakDeath, unmovedByWord, wordOfDeath } from "@/lib/dm/creature-word";
import { withstoodMark, withstoodProblem } from "@/lib/dm/spell-withstood";
import { canAct } from "@/lib/dm/can-act";
import { sheetIntelligence, sparedByIntelligence } from "@/lib/dm/spell-spares-logic";
import { sheetCreatureType } from "@/lib/dm/summon-rules";
import { castFromFoeSheet } from "@/lib/dm/sheet-foe-cast";
import { hasDungeonDelver, shieldMasterSaveBonus, spellSaveAdvantageReach } from "@/lib/srd/feat-combat";
import { tilesBetween } from "@/lib/dm/attack-spatial";
import { z } from "zod";
import { castToNoEffect, spellWardOn } from "@/lib/dm/cast-reach";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, recordEncounterTarget, setEnemyConcentration } from "@/lib/db/encounters";
import { markReactionUsed } from "@/lib/dm/turn-budget";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import type { DmTurn } from "@/lib/db/dm-turns";
import { isValidExpression } from "@/lib/dice";
import { splitDamageExpression } from "@/lib/dm/aoe-parts";
import { secondTypeShare } from "@/lib/dm/damage-parts";
import { spellFactsFor, spellMechanicsFor, spellSchoolFor } from "@/lib/content";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { SaveAbility } from "@/lib/bestiary/statblock";
import { planSpellFx } from "@/lib/battlemap/fx-plan";
import { clearSpellConditionsByName, concentrationRoundsFor } from "@/lib/dm/concentration";
import { durationArgsFor, type ConditionMetaMap } from "@/lib/dm/condition-logic";
import { normalizeAbility } from "@/lib/dm/arg-coerce";
import { resolveEnemyRef } from "@/lib/dm/enemy-damage";
import { prepareEnemyUse, type EnemyUse } from "@/lib/dm/enemy-casting";
import { aimAtHero, aimsAtNamed } from "@/lib/dm/enemy-found";
import { rollCharacterSave, type SaveOrigin } from "@/lib/dm/forced-save";
import { noteSaveDamage, recordTrigger } from "@/lib/dm/last-save";
import { openEffect } from "@/lib/dm/last-hit";
import { castDamage, enemyAttacker } from "@/lib/dm/roll-card";
import type { RollSource } from "@/lib/db/rolls";
import { castSource, effectSource } from "@/lib/roll-sources";
import { asPartOfAHit } from "@/lib/dm/acting-party";
import { publishFx, soundOffBoard, tokenPosition } from "@/lib/dm/fx";
import { applyDmMutation, canonicalCondition } from "@/lib/dm/mutations";
import { resolveSheetRef, unknownSheetRef } from "@/lib/dm/rolls";
import { saveDamageTaken } from "@/lib/srd/trait-rules";
import { conditionImmunity, handleSetCondition } from "@/lib/dm/set-condition";
import { chosenCondition } from "@/lib/dm/spell-riders";
import { spellConditionMeta } from "@/lib/dm/spell-effects";
import { layOnEnemy, turnEndMark } from "@/lib/dm/spell-riders";
import { sanctuaryRefusal } from "@/lib/dm/spell-defenses";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { thoughtShieldBack } from "@/lib/dm/thought-shield";
import { sanctuaryWard } from "@/lib/dm/enemy-conditions";
import { immuneLine, immuneToUse, settleSaveImmunity } from "@/lib/dm/save-immunity";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { outOfReach } from "@/lib/dm/spell-planes";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { saveAgainst } from "@/lib/dm/roll-about";
import { swallowCover } from "@/lib/dm/swallow";
import { openLastHit } from "@/lib/dm/last-hit";
import { reactionsAtHit } from "@/lib/dm/reaction-at-hit";
import { tieToTurn } from "@/lib/dm/turn-tie";
import { enemySpellPool } from "@/lib/dm/enemy-spell-pool";
import { isConditionNamed, isNamed } from "@/lib/srd/feature-names";
import { authoredWardSave } from "@/lib/dm/ar-wbf-warlock-ward";
import { castAtPet } from "@/lib/dm/pet-save";
import { spellAreaShape } from "@/lib/dm/aoe-shape";
import { tracksPlayed } from "@/lib/dm/level-up-tracks";

// cast_at_player: a save forced on ONE character, by an enemy's spell or
// ability or by a hazard (SRD 5.1, Saving Throws). The mirror of
// cast_at_enemy. The character's save is their full save (conditions,
// auras, Brave, Evasion); an enemy caster is held to the enemy action guard
// and to its own block's numbers (src/lib/dm/enemy-casting.ts). Only an
// effect with no creature behind it (a trap, a curse) takes the caller's
// numbers. Split from cast-tools.ts, which re-exports it.

const castAtPlayerSchema = z.object({
  characterId: z.string(),
  source: z.string().max(80).optional(),
  saveAbility: z.preprocess(normalizeAbility, z.enum(["str", "dex", "con", "int", "wis", "cha"])).optional(),
  dc: z.coerce.number().int().min(1).max(30).optional(),
  damage: z.string().max(30).optional(),
  damageType: z.string().max(30).optional(),
  halfOnSave: z.coerce.boolean().optional(),
  condition: z.string().max(40).optional(),
  rounds: z.coerce.number().int().min(1).max(100).optional(),
  // An enemy, or a character fighting on the other side (issue 503), who
  // casts from their own sheet.
  casterEnemyId: z.string().optional(),
  enemyAbility: z.string().max(80).optional(),
  spell: z.string().max(80).optional(),
  reason: z.string().optional(),
  // Set by apply_hazard for a trap: Dungeon Delver saves at advantage and
  // takes half (src/lib/srd/feat-combat.ts).
  hazard: z.enum(["trap"]).optional(),
  // Set by apply_hazard for a named trap, with hazard "trap": the save and
  // its damage are rolled here and the trap lays what a failure leaves, for
  // its own duration and never as save-ends (src/lib/dm/trap-run.ts).
  conditionByTrap: z.boolean().optional(),
  // Set by apply_hazard: the square a trap or hazard comes from, for the
  // cover between it and the character on a Dexterity save.
  fromX: z.coerce.number().int().min(0).optional(),
  fromY: z.coerce.number().int().min(0).optional(),
  // The character's pet is the target instead, making its own save
  // (src/lib/dm/pet-save.ts castAtPet).
  petName: z.string().trim().min(1).max(60).optional(),
});

// Best-effort enemy concentration: when a tool call names the casting enemy
// and its spell, and the spell requires concentration, record it on the
// enemy row. Damage to that enemy forces the CON save and a break ends the
// spell's conditions (src/lib/dm/enemy-damage.ts). Replacing a previous
// concentration spell ends the old one's effects immediately, like a PC's.
export function trackEnemyConcentration(
  campaign: Campaign,
  casterEnemyId: string | undefined,
  spellName: string | undefined,
): string | null {
  const spell = (spellName ?? "").trim();
  if (!casterEnemyId || !spell) {
    return null;
  }
  const encounter = getActiveEncounter(campaign.id);
  const enemy = encounter ? resolveEnemyRef(encounter.id, casterEnemyId) : null;
  if (!enemy || enemy.status !== "alive") {
    return null;
  }
  const resolved = spellMechanicsFor({ spell, userIds: spellAuthorsFor(campaign) });
  if (!resolved?.concentration) {
    return null;
  }
  // Eyebite turned on another creature is the same casting: its minute runs
  // on. A new one has let the old go by now (enemy-casting.ts commit).
  if (resolved.mech.sparesSaved && textKey(enemy.concentration ?? "") === textKey(resolved.name)) {
    return null;
  }
  if (enemy.concentration && textKey(enemy.concentration) !== textKey(resolved.name)) {
    clearSpellConditionsByName(campaign, enemy.concentration, undefined, enemy.id);
  }
  setEnemyConcentration(enemy.id, resolved.name, concentrationRoundsFor(resolved.name));
  return `${enemy.displayName} is now concentrating on ${resolved.name}; damage to it forces a CON save and a break ends the effect.`;
}

// What an enemy's effect lays on a character who failed the save: tied to
// the enemy (so it ends when the enemy falls), and, for a spell, recording
// the spell and caster so the enemy's broken concentration ends it
// (src/lib/dm/spell-effects.ts). A repeatable save re-rolls each round.
export function layEnemyCondition(
  campaign: Campaign,
  turn: DmTurn,
  sheet: CharacterSheet,
  use: EnemyUse | null,
  condition: string,
  save: { ability: SaveAbility; dc: number },
  timing: { rounds?: number; saveEnds: boolean },
  reason: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): Record<string, unknown> {
  const fresh = getSheetById(sheet.id) ?? sheet;
  if (use?.spellCondition) {
    // The whole of what the spell lays, as a character's spell lays it on a
    // monster: Hypnotic Pattern's charmed creature is incapacitated too.
    // A spell of several forms keeps each form's lifetime in its own rules
    // (Eyebite's Asleep: a minute, or until the sleeper takes damage).
    const spellEffect = spellConditionMeta(
      { ...use.spellCondition, ...use.spellCondition.variantRules?.[condition] },
      { spell: use.name, casterId: use.enemy.id, slotLevel: use.slotLevel },
      { ability: save.ability, dc: save.dc },
    );
    // Its caster named, so a ward against its kind holds (Protection from
    // Evil and Good: a fiend "can't charm, frighten, or possess the
    // target"); unnamed, a fiend's Charm Person charmed the warded paladin.
    const first = handleSetCondition(campaign, turn.id, fresh, { condition, sourceEnemyId: use.enemy.id }, reason, { spellEffect });
    const also = laidBeside(use.spellCondition, condition).filter((name) => name.toLowerCase() !== condition.toLowerCase());
    const landed = also.filter((name) => !("error" in handleSetCondition(campaign, turn.id, getSheetById(sheet.id) ?? fresh, { condition: name, sourceEnemyId: use.enemy.id }, reason, { spellEffect })));
    // What the spell does at the end of each of their turns (Phantasmal
    // Killer's save and its dice: spell-turn-end.ts), as on a creature.
    const mark = "error" in first ? null : turnEndMark(use.spellCondition, { spell: use.name, casterId: use.enemy.id, slotLevel: use.slotLevel }, sheet.id);
    if (mark) {
      layOnEnemy(sheet.id, [mark]);
    }
    return landed.length && !("error" in first) ? { ...first, alsoApplied: landed } : first;
  }
  // The block's own words for how long it lasts (monster-abilities.ts): a
  // count, a repeat save, a long rest, or a cure. Only a condition the block
  // gives no word for at all falls back to a save each turn, so it cannot
  // last forever by omission.
  const lasting = Boolean(use?.untilLongRest || use?.lasting);
  const laid = [use?.condition, ...(use?.also ?? [])];
  const wakes = condition === "unconscious" || !laid.includes("unconscious");
  if (use?.untilLongRest) {
    // Its own word on damage too: laid with its own meta, it no longer takes
    // set_condition's rule that a sleeper wakes when hurt.
    return handleSetCondition(campaign, turn.id, fresh, { condition, sourceEnemyId: use.enemy.id }, reason, {
      spellEffect: { source: use.enemy.id, untilLongRest: true, ...(use.endsOnDamage && wakes ? { endsOnDamage: true } : {}) },
    });
  }
  const applied = applyDmMutation(
    campaign,
    turn.id,
    "set_condition",
    JSON.stringify({
      characterId: sheet.id,
      condition,
      ...(timing.rounds ? durationArgsFor(timing.rounds) : {}),
      ...(timing.saveEnds || (!timing.rounds && !lasting) ? { saveAbility: save.ability, saveDc: save.dc } : {}),
      ...(use ? { sourceEnemyId: use.enemy.id } : {}),
      reason,
    }),
    sheets,
    sheetsById,
  ).result;
  // "Falls unconscious for 10 minutes or until it takes damage": the first
  // damage ends it (src/lib/dm/spell-effects.ts reads the flag). The sleep
  // when the use lays one ("poisoned and unconscious ... wakes if it takes
  // damage"), else every condition it lays. Marked on the instance this enemy
  // laid, after the condition went on the ordinary way, so a sleep that is not
  // magic stays one Fey Ancestry does not turn.
  // "Until the end of the mummy lord's next turn": tied to that turn, the
  // target's or the creature's (turn-tie.ts), not counted as a round.
  if (use?.until && !("error" in applied)) {
    tieToTurn(
      campaign,
      { kind: "sheet", id: sheet.id },
      condition,
      use.enemy.id,
      { edge: use.until.edge, turnOf: use.until.whose === "source" ? use.enemy.id : sheet.id },
      `${condition} lasts until the ${use.until.edge} of ${use.until.whose === "source" ? `${use.enemy.displayName}'s` : "their"} next turn`,
    );
  }
  if (use?.endsOnDamage && wakes && !("error" in applied)) {
    const now = getSheetById(sheet.id);
    const meta = { ...((now?.conditionMeta ?? {}) as ConditionMetaMap) };
    const key = Object.keys(meta).find((name) => name.toLowerCase() === condition.toLowerCase());
    if (now && key) {
      const entry = meta[key];
      meta[key] = entry.source === use.enemy.id || !entry.others?.length
        ? { ...entry, endsOnDamage: true }
        : { ...entry, others: entry.others.map((other) => (other.source === use.enemy.id ? { ...other, endsOnDamage: true } : other)) };
      patchSheet(sheet.id, { conditionMeta: meta });
    }
  }
  return applied;
}

// The rest of what a failed save of an enemy's ability lays, after its first
// condition (src/lib/dm/save-effect.ts): the conditions listed with it
// ("blinded and deafened"), and the one a failure by a margin adds ("If the
// saving throw fails by 5 or more, the target is also frightened"). `total`
// is the save rolled, null for one failed without a roll, which no margin
// is read from. Returns the conditions that landed.
export function layFailedSaveExtras(
  campaign: Campaign,
  turn: DmTurn,
  sheet: CharacterSheet,
  use: EnemyUse,
  save: { ability: SaveAbility; dc: number; total: number | null },
  timing: { rounds?: number; saveEnds: boolean },
  reason: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): string[] {
  const margin = use.failBy && save.total !== null && save.dc - save.total >= use.failBy.margin ? [use.failBy.condition] : [];
  const landed: string[] = [];
  for (const name of [...(use.also ?? []), ...margin]) {
    const standing = getSheetById(sheet.id);
    if (!standing || standing.currentHp <= 0) {
      break;
    }
    const condition = canonicalCondition(name);
    const applied = layEnemyCondition(campaign, turn, standing, use, condition, save, timing, reason, sheets, sheetsById);
    if (!("error" in applied)) {
      landed.push(condition);
    }
  }
  return [...landed, ...layStrain(campaign, turn, sheet, use, reason)];
}

// The fatigue, strife or rattled a failed save lays at a table that plays the
// Level Up add-on (save-strain.ts), nothing at any other.
function layStrain(campaign: Campaign, turn: DmTurn, sheet: CharacterSheet, use: EnemyUse, reason: string): string[] {
  if (!use.strain?.length || !tracksPlayed(campaign)) {
    return [];
  }
  const landed: string[] = [];
  for (const { name, levels, rounds } of use.strain) {
    let last: string | null = null;
    for (let each = 0; each < (levels ?? 1); each += 1) {
      const standing = getSheetById(sheet.id);
      if (!standing || standing.currentHp <= 0) {
        break;
      }
      const applied = handleSetCondition(campaign, turn.id, standing, { condition: name, sourceEnemyId: use.enemy.id, ...(rounds ? durationArgsFor(rounds) : {}) }, reason);
      if ("error" in applied) {
        break;
      }
      last = typeof applied.condition === "string" ? applied.condition : name;
    }
    if (last) {
      landed.push(last);
    }
  }
  return landed;
}

// The darts of a spell that hits without a roll or a save, at one character:
// rolled whole, landed through the damage path, and kept as a hit
// (last-hit.ts, source "missile") so Shield can answer it. While Shield is
// up a Magic Missile deals them nothing (SRD 5.1, Shield: "you take no
// damage from magic missile").
function autoSpellAtPlayer(
  campaign: Campaign,
  turn: DmTurn,
  sheet: CharacterSheet,
  use: EnemyUse | null,
  spell: string,
  cast: { damage?: string; damageType?: string; secondType?: string; source?: string; trap?: boolean; ward: string | null },
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  if (!cast.damage || !isValidExpression(cast.damage)) {
    return { error: `${spell} hits without a save: send its damage dice, or cast it from a creature whose block lists it. Nothing was spent.`, retry: true };
  }
  const waits = use?.commit();
  if (waits) {
    return waits;
  }
  // A creature's spell at a character is a trigger (Counterspell and the
  // features that answer a casting: src/lib/dm/last-save.ts).
  if (use?.spell) recordTrigger(campaign.id, { kind: "cast", characterId: sheet.id, forcer: { id: use.enemy.id, name: use.enemy.displayName }, spell: use.spell });
  const source = (cast.source ?? (use ? `${use.enemy.displayName}'s ${spell}` : spell)).trim() || spell;
  if (cast.ward) {
    return { ok: true, target: sheet.name, source, ...castToNoEffect(cast.ward) };
  }
  // A spell no creature cast is the roll of the source the GM named, else of
  // the spell itself. The hit's record below is handed the same value.
  const caster = use ? ({ kind: "enemy", id: use.enemy.id, name: use.enemy.displayName } as const) : castSource(cast.source, spell, cast.trap);
  // "When you are ... targeted by the magic missile spell" (SRD 5.1, Shield):
  // asked before its darts' damage is rolled (reaction-at-hit.ts).
  const encounter = getActiveEncounter(campaign.id);
  const met = use && encounter && isNamed(spell, "magic missile")
    ? reactionsAtHit({ campaign, turn, encounter, struck: getSheetById(sheet.id) ?? sheet, attacker: { kind: "enemy", id: use.enemy.id, name: use.enemy.displayName }, attack: spell, type: cast.damageType ?? "force", ranged: true, flags: { magical: true, spell: true }, roll: null, swing: 0 })
    : null;
  if (met && !met.hit) {
    return { ok: true, target: sheet.name, source, damage: 0, reactions: met.told, ...(use?.corrections.length ? { corrected: use.corrections } : {}) };
  }
  const hitLog = openLastHit(campaign.id, sheet.id);
  const outcome = castDamage(campaign, turn, caster, spell, sheetTarget(sheet), { dice: cast.damage, type: cast.damageType });
  const shielded = isNamed(spell, "magic missile") && (getSheetById(sheet.id) ?? sheet).conditions.some((entry) => isConditionNamed(entry, "shielded"));
  const cursed = shielded || outcome.total <= 0 ? null : cursedPart(campaign, turn, use, sheet);
  const dealt = shielded ? 0 : Math.max(0, outcome.total) + (cursed?.amount ?? 0);
  // A spell of two types: each part meets the character's defences on its
  // own, as one wound (a save spell's parts below). It landed as the first.
  const [, secondDice] = cast.damage && cast.damageType ? (splitDamageExpression(cast.damage, cast.secondType) ?? []) : [];
  const secondRolled = secondDice && cast.damageType && cast.secondType ? secondTypeShare(outcome, cast.damageType, { dice: secondDice, type: cast.secondType }) : null;
  const split = secondRolled !== null && cast.damageType && cast.secondType
    ? [{ amount: Math.max(0, outcome.total - secondRolled), type: cast.damageType }, { amount: secondRolled, type: cast.secondType }]
    : null;
  const parts = cursed ? [...(split ?? [{ amount: outcome.total, type: cast.damageType ?? "" }]), cursed] : split;
  const hpBefore = (getSheetById(sheet.id) ?? sheet).currentHp;
  const applied =
    dealt > 0 && parts
      ? applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { amount: dealt, parts, magical: true, spell: true, reason: source })
      : dealt > 0
      ? // The hit's record is hitLog's (acting-party.ts asPartOfAHit).
        asPartOfAHit(() => applyDmMutation(
          campaign,
          turn.id,
          "apply_damage",
          JSON.stringify({ characterId: sheet.id, amount: dealt, ...(cast.damageType ? { type: cast.damageType } : {}), magical: true, spell, reason: source }),
          sheets,
          sheetsById,
        ).result)
      : {};
  hitLog.swing(outcome, 0, { hit: dealt > 0, crit: false, raw: dealt, advantage: "none", ...(cast.damageType ? { type: cast.damageType } : {}), ...(parts && dealt > 0 ? { parts } : {}), ranged: true, attack: spell, flags: { magical: true, spell: true }, ...(met ? { met: met.log } : {}) });
  hitLog.close({
    attacker: caster,
    attack: spell,
    type: cast.damageType ?? "force",
    ranged: true,
    source: "missile",
  });
  const missileWeight = blowWeightAfter(sheet.name, hpBefore, applied);
  return {
    ...applied,
    ok: true,
    target: sheet.name,
    source,
    damage: dealt,
    // How bad it was, in words, as an enemy's blow says it (blow-weight-logic.ts).
    ...(missileWeight ? { weight: missileWeight } : {}),
    ...(shielded ? { shield: `Shield is up: ${sheet.name} takes no damage from ${spell}.` } : { note: `${spell} hits without a roll or a save.` }),
    ...(use?.corrections.length ? { corrected: use.corrections } : {}),
  };
}

export function handleCastAtPlayer(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  // The source a caller inside the engine already knows this harm by (a trap
  // or hazard apply_hazard sprang): its roll names that one, not one read
  // back from the call's words.
  by?: RollSource,
): ToolResult {
  // The caster's clear view of a hidden hero ends the hiding on the way
  // (enemy-found.ts): said in whichever result the cast comes back with, so
  // the storyteller reads why a hero the state called hidden was aimed at.
  const learned: { sighted?: string } = {};
  const out = castAtPlayer(campaign, turn, rawArguments, sheets, sheetsById, by, learned);
  return learned.sighted && !out.error ? { ...out, found: learned.sighted } : out;
}

function castAtPlayer(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  by: RollSource | undefined,
  learned: { sighted?: string },
): ToolResult {
  let args: z.infer<typeof castAtPlayerSchema>;
  try {
    args = castAtPlayerSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: cast_at_player needs characterId, and saveAbility and dc unless an enemy's ability or spell sets them.", error, rawArguments);
  }
  const staleSheet = resolveSheetRef(args.characterId, sheets, sheetsById);
  const sheet = staleSheet ? (getSheetById(staleSheet.id) ?? staleSheet) : null;
  if (!sheet) {
    return unknownSheetRef("characterId", args.characterId, sheets);
  }
  // At the character's pet: its own save from its own block (SRD 5.1, Saving
  // Throws), where the GM once chose the damage on apply_damage.
  if (args.petName) {
    const atPet = castAtPet(campaign, turn, { ...args, petName: args.petName, saveAbility: args.saveAbility as SaveAbility | undefined }, sheet);
    const tracked = "error" in atPet || "heldBySlow" in atPet ? null : trackEnemyConcentration(campaign, args.casterEnemyId, args.spell);
    return tracked ? { ...atPet, enemyConcentration: tracked } : atPet;
  }
  // casterEnemyId naming a character on the other side: their own cast,
  // from their sheet (sheet-foe-cast.ts, issue 503).
  const fromSheet = castFromFoeSheet(campaign, turn, sheet.id, args, sheets, sheetsById);
  if (fromSheet) {
    return fromSheet;
  }
  if (sheet.deathSaves?.dead) {
    return { error: `${sheet.name} is DEAD; nothing can affect them. The enemy may target someone else or take another action.`, retry: true };
  }
  // Blink, Etherealness, Maze took them off the Material Plane (spell-planes.ts).
  const away = args.casterEnemyId ? outOfReach(sheet) : null;
  // The enemy is the DM's to play: a target it cannot reach is another action
  // to pick, not a refusal to narrate.
  if (away) {
    return { error: `${away.error} Nothing was spent.`, retry: true };
  }
  // Swallowed: total cover against effects from outside (swallow.ts).
  const casterRef = args.casterEnemyId ? (resolveEnemyRef(getActiveEncounter(campaign.id)?.id ?? "", args.casterEnemyId)?.id ?? args.casterEnemyId) : null;
  const inside = swallowCover(casterRef ? { kind: "enemy", id: casterRef } : null, { kind: "sheet", id: sheet.id });
  if (inside) {
    return { error: `${inside} Nothing was spent.`, retry: true };
  }
  // A spell for some creature types only (Hold Person: a humanoid) passes
  // over a character of another type: a satyr, centaur or fairy is fey.
  const kinds = args.spell ? spellMechanicsFor({ spell: args.spell, userIds: spellAuthorsFor(campaign) })?.mech.targetTypes : undefined;
  const kind = sheetCreatureType(sheet).toLowerCase();
  if (kinds?.length && !kinds.some((type) => kind.includes(type))) {
    return { error: `${args.spell} affects only ${kinds.join(" or ")} creatures, and ${sheet.name} is ${kind}. Nothing was spent; the enemy may target someone else or take another action.`, retry: true };
  }

  // An enemy caster acts through the enemy guard and its own block: its
  // action (or a legendary action bought for it), the ability's printed save,
  // DC and dice, its recharge, its spell list and slots.
  let use: EnemyUse | null = null;
  let ward: string | null = null;
  if (args.casterEnemyId) {
    const prepared = prepareEnemyUse(campaign, {
      casterEnemyId: args.casterEnemyId,
      enemyAbility: args.enemyAbility,
      spell: args.spell,
      source: args.source,
      targetIds: [sheet.id],
      sent: { save: args.saveAbility, dc: args.dc, damage: args.damage },
      turn,
    });
    if ("error" in prepared) {
      return prepared;
    }
    // A spell or an ability aimed at one hero is held as an attack is: not
    // at a hero the caster's side has not found (issue 1501, enemy-found.ts).
    // An area resolved on one character catches whoever stands in it. Asked
    // once the use itself is allowed and before any save is rolled.
    const fight = getActiveEncounter(campaign.id);
    const aim = fight && aimsAtNamed(campaign, prepared.enemy, { ability: args.spell ? undefined : prepared.name, spell: args.spell }) ? aimAtHero(campaign, turn, fight, prepared.enemy, sheet) : null;
    if (aim && "refused" in aim) {
      return aim.refused;
    }
    if (aim) {
      learned.sighted = aim.sighted;
    }
    // Withstood before, and immune to it for the while its block says
    // (save-immunity.ts): no save is asked, and the creature keeps its action.
    if (immuneToUse(getSheetById(sheet.id) ?? sheet, prepared)) {
      return { error: `${immuneLine(sheet.name, prepared)} Nothing was spent; ${prepared.enemy.displayName} may target someone else or do something else.`, retry: true };
    }
    // Saved against this casting of Eyebite already (spell-withstood.ts).
    const withstood = withstoodProblem(campaign, { spell: prepared.name, caster: { id: prepared.enemy.id, name: prepared.enemy.displayName }, target: getSheetById(sheet.id) ?? sheet, holding: prepared.repeats === true });
    if (withstood) {
      return withstood;
    }
    // Sanctuary answers a harmful spell as it answers an attack; the refused
    // caster keeps its action for another target.
    const warded = sanctuaryWard(campaign.id, prepared.enemy, sheet, sanctuaryRefusal);
    if (warded) {
      return warded;
    }
    // A Globe of Invulnerability or an Antimagic Field around the target: the
    // spell is cast, its use spent, and does nothing to them (zone-rules.ts).
    ward = spellWardOn({ encounterId: prepared.enemy.encounterId, casterId: prepared.enemy.id, targetId: sheet.id, targetName: sheet.name, facts: args.spell ? spellFactsFor(args.spell, spellAuthorsFor(campaign)) : null });
    // Among the Dead: an undead's harmful spell at this warlock alone asks
    // the save its attack does, and a failure loses the spell. "This doesn't
    // protect you from area effects": a spell with an area asks none, even
    // resolved on one character (ar-wbf-warlock-ward.ts).
    const aimed = prepared.spell ?? args.spell;
    if (!ward && aimed && !spellAreaShape(aimed, spellAuthorsFor(campaign))) {
      ward = authoredWardSave(campaign, turn, prepared.enemy, sheet, "spell").lost;
    }
    use = prepared;
  }
  // Hideous Laughter at a character of Intelligence 4 or less (a polymorphed
  // hero's beast mind, a beast companion): cast, spent, no effect.
  const laughed = use?.spell ?? args.spell;
  ward = ward ?? (laughed ? sparedByIntelligence(laughed, spellMechanicsFor({ spell: laughed, userIds: spellAuthorsFor(campaign) })?.mech.sparesIntAtMost, { name: sheet.name, int: sheetIntelligence(sheet) }) : null);
  // A spell that hits without a roll or a save (Magic Missile, SRD 5.1:
  // "Each dart hits a creature of your choice"): no save is asked, and the
  // darts land as one hit kept for Shield to answer. It once asked for a
  // save the spell does not allow, and nothing kept it for Shield.
  // Sleep or Color Spray from a creature: its pool of hit points against this
  // one character, no save (src/lib/dm/enemy-spell-pool.ts).
  if (use?.hitPointPool) {
    if (ward) {
      return use.commit() ?? { ok: true, target: sheet.name, source: use.name, ...castToNoEffect(ward) };
    }
    return enemySpellPool(campaign, turn, use, { sheets: [getSheetById(sheet.id) ?? sheet], enemies: [] });
  }
  const castName = use?.name || args.spell;
  const castMech = castName ? spellMechanicsFor({ spell: castName, userIds: spellAuthorsFor(campaign) })?.mech : undefined;
  // Power Word Kill: no save and no dice, their hit points decide it
  // (creature-word.ts).
  const kills = wordOfDeath(castMech);
  if (castName && kills !== null) {
    const waits = use?.commit();
    if (waits) {
      return waits;
    }
    if (use) recordTrigger(campaign.id, { kind: "cast", characterId: sheet.id, forcer: { id: use.enemy.id, name: use.enemy.displayName }, spell: castName });
    return { ok: true, target: sheet.name, source: use ? `${use.enemy.displayName}'s ${castName}` : castName, ...(ward ? castToNoEffect(ward) : speakDeath(campaign, turn, sheet, castName, kills)) };
  }
  const unsaved = castName && !use?.save && !args.saveAbility ? spellMechanicsFor({ spell: castName, userIds: spellAuthorsFor(campaign) }) : null;
  if (castName && unsaved?.mech.resolution === "auto") {
    return autoSpellAtPlayer(campaign, turn, sheet, use, castName, { damage: (use?.fromBlock ? use.damage : undefined) ?? args.damage, damageType: (use?.fromBlock ? use.damageType : undefined) ?? args.damageType ?? unsaved.mech.damageType, secondType: use?.secondType ?? unsaved.mech.secondType, source: args.source, trap: args.hazard === "trap", ward }, sheets, sheetsById);
  }
  const byBlock = Boolean(use?.fromBlock);
  const ability = (use?.save ?? args.saveAbility) as SaveAbility | undefined;
  const dc = use?.dc ?? args.dc;
  // A hazard with no creature behind it names its own save: nothing else
  // could supply it. An enemy's ability or spell brings the block's.
  if (!ability || !dc) {
    return {
      error: "cast_at_player needs saveAbility and dc for a hazard with no creature behind it; an enemy's ability or spell (casterEnemyId with enemyAbility or spell) brings its own.",
      retry: true,
    };
  }
  const damage = byBlock ? use?.damage : args.damage;
  const damageType = (byBlock ? use?.damageType : undefined) ?? args.damageType;
  const halfOnSave = byBlock ? Boolean(use?.halfOnSave) : Boolean(args.halfOnSave);
  // A creature's spell of several conditions lays the one the storyteller
  // named for it (Bestow Curse's nine, Eyebite's three), its first otherwise.
  const picked = byBlock && use?.spellCondition?.variants?.length ? chosenCondition(use.spellCondition, args.condition ?? null) : null;
  const conditionName = byBlock ? (picked && !("error" in picked) ? picked.name : use?.condition) : args.condition;
  const rounds = byBlock ? use?.rounds : args.rounds;
  const saveEnds = byBlock ? Boolean(use?.saveEnds) : !args.rounds;
  if (!damage && !conditionName && !(byBlock && use?.strain && tracksPlayed(campaign))) {
    return {
      error: use?.fromBlock
        ? `${use.name} forces no save with damage or a condition on ${use.enemy.displayName}'s block; narrate what it does, or use its attacks.`
        : "cast_at_player needs damage and/or condition; otherwise nothing happens.",
      retry: true,
    };
  }
  if (damage && !isValidExpression(damage)) {
    return { error: `Invalid damage expression "${damage}".`, retry: true };
  }
  const waits = use?.commit();
  if (waits) {
    return waits;
  }
  // A creature's spell at a character is a trigger (Counterspell and the
  // features that answer a casting: src/lib/dm/last-save.ts).
  if (use && (use.spell ?? args.spell)) recordTrigger(campaign.id, { kind: "cast", characterId: sheet.id, forcer: { id: use.enemy.id, name: use.enemy.displayName }, spell: use.spell ?? args.spell });
  if (ward) {
    return { ok: true, target: sheet.name, source: use ? `${use.enemy.displayName}'s ${use.name}` : args.spell, ...castToNoEffect(ward) };
  }

  const source = (args.source ?? (use ? `${use.enemy.displayName}'s ${use.name}` : "the effect")).trim() || "the effect";
  // Power Word Stun: "If the target has 150 hit points or fewer, it is
  // stunned. Otherwise, the spell has no effect." No first save: the one it
  // prints comes at the end of each of their turns.
  const atMost = use?.spellCondition?.hpAtMost;
  if (use && conditionName && atMost !== undefined) {
    const now = getSheetById(sheet.id) ?? sheet;
    const unmoved = hitPointsNow(now) > atMost ? unmovedByWord(now.name, use.name, atMost) : null;
    const spared = castMech?.immuneIfImmuneTo ? conditionImmunity(campaign, now, castMech.immuneIfImmuneTo, true, use.enemy.id) : null;
    const laid = unmoved || spared ? null : layEnemyCondition(campaign, turn, now, use, canonicalCondition(conditionName), { ability, dc }, { rounds, saveEnds }, source, sheets, sheetsById);
    return {
      ok: true,
      target: now.name,
      source,
      ...(laid && !("error" in laid) ? { conditionApplied: canonicalCondition(conditionName), duration: `until they succeed on a ${ability.toUpperCase()} save (DC ${dc}) at the end of one of their turns` } : {}),
      ...(laid && "error" in laid ? { conditionRefused: String(laid.error) } : {}),
      ...(unmoved || spared ? { note: unmoved ?? `${now.name} is unaffected by ${use.name}: ${spared}.` } : {}),
      ...(use.corrections.length ? { corrected: use.corrections } : {}),
    };
  }
  // The same source in fields, for the save's own words: the GM's words as
  // written, a creature's use as that creature's, else the engine's own name
  // for what nobody named.
  const typedSource = args.source?.trim();
  const usedBy = !typedSource && args.source === undefined ? use : null;
  const savedFrom = typedSource ? namedUsed(typedSource) : usedBy ? actionUsed({ name: usedBy.name }) : effectUsed("the_effect");
  // The save a requested roll would be (src/lib/dm/forced-save.ts):
  // conditions, exhaustion, a nearby paladin's aura, the lasting effects on
  // saves, the traits keyed to what it resists, and a held Bardic
  // Inspiration die, which the roll spends.
  const base0: Record<string, unknown> = {};
  // Mage Slayer: advantage on the save against a spell cast by a creature
  // within 5 feet. Dungeon Delver: advantage against a trap.
  // Off the battle map the distance is the fiction's; a melee character
  // is read as beside the caster, as the attack engine reads reach.
  // Spellbreaker's magic resistance reaches 30 feet the same way.
  const reach = spellSaveAdvantageReach(sheet);
  const nearCaster =
    use?.enemy && (use.spell || args.spell) && reach
      ? (tilesBetween(use.enemy.encounterId, sheet.id, use.enemy.id) ?? 1) <= reach.tiles
      : false;
  const trapWard = args.hazard === "trap" && hasDungeonDelver(sheet);
  const claim = nearCaster && reach
    ? { advantage: "advantage" as const, reason: `${reach.feat}: the caster is within ${reach.tiles * 5} feet` }
    : trapWard
      ? { advantage: "advantage" as const, reason: "Dungeon Delver: a trap" }
      : null;
  // Cover between the effect's origin (the caster, or the square a trap
  // fires from) and the character counts on a Dexterity save, unless the
  // spell says it does not (SRD 5.1, Cover; Sacred Flame).
  const castSpell = use?.spell ?? args.spell;
  const coverless = castSpell ? spellMechanicsFor({ spell: castSpell, userIds: spellAuthorsFor(campaign) })?.mech.ignoresCover === true : false;
  const origin: SaveOrigin | undefined = use?.enemy
    ? { ref: use.enemy.id }
    : args.fromX !== undefined && args.fromY !== undefined
      ? { at: { x: args.fromX, y: args.fromY } }
      : undefined;
  const save = rollCharacterSave(
    campaign,
    turn,
    sheet,
    ability,
    dc,
    saveSaid("vs", savedFrom, { of: usedBy ? foeTarget(usedBy.enemy) : null, named: true }),
    saveAgainst({
      condition: conditionName,
      damageType,
      magical: use?.magical || Boolean(args.spell),
      spellBy: args.spell ? use?.enemy.stats.type : undefined,
      school: castSpell ? spellSchoolFor(castSpell, spellAuthorsFor(campaign)) : null,
    }),
    use?.enemy ?? null,
    claim,
    // A spell cast at them alone: Shield Master's shield on a Dexterity save.
    true,
    coverless ? { cover: 0 } : { ...(origin ? { origin } : {}) },
  );
  if (claim) {
    base0.featAdvantage = claim.reason;
  }
  const saved = save.success;
  const base: Record<string, unknown> = {
    ...base0,
    ok: true,
    target: sheet.name,
    source,
    saveAbility: ability,
    dc,
    ...(save.total === null ? { autoFailed: true } : { save: save.total }),
    saved,
    ...(save.notes.length ? { conditionEffects: save.notes } : {}),
    ...(use?.corrections.length ? { corrected: use.corrections } : {}),
  };
  if (use && settleSaveImmunity(campaign.id, sheet.id, use, saved) && saved) {
    base.immune = immuneLine(sheet.name, use);
  }
  const leaves = use && saved ? withstoodMark(campaign, use.spell, use.enemy.id) : null;
  if (leaves) {
    handleSetCondition(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { condition: leaves[0], sourceEnemyId: use!.enemy.id }, `saved against ${use!.name}`, { spellEffect: leaves[1] });
  }

  if (damage) {
    // The card shows the dice as rolled; the save halves or stops what lands.
    // A hazard with no creature behind it is the roll of the source its
    // caller hands in (a trap's save is the roll of the same trap its darts
    // were). Called on its own, it is the roll of the source the call names
    // (a trap, when the call says it is one), else of its spell, else the
    // GM's own dice.
    const caster = use ? enemyAttacker(use.enemy) : (by ?? castSource(args.source, args.spell, args.hazard === "trap", source));
    const outcome = castDamage(campaign, turn, caster, use?.name || args.spell, sheetTarget(sheet), { dice: damage, type: damageType });
    // The one save-for-half rule every path shares, Evasion included
    // (src/lib/srd/trait-rules.ts).
    const taken = saveDamageTaken({ total: outcome.total, saved, halfOnSave, ability, sheet });
    // A creature's spell of two types: each share is halved on its own and
    // meets the character's defences on its own, as one wound. The whole sum
    // used to land as the first type.
    const secondType = byBlock ? use?.secondType : undefined;
    const [, secondDice] = splitDamageExpression(damage, secondType) ?? [];
    const secondRolled = secondDice && damageType && secondType
      ? secondTypeShare(outcome, damageType, { dice: secondDice, type: secondType })
      : null;
    const shareOf = (total: number) => saveDamageTaken({ total, saved, halfOnSave, ability, sheet }).damage;
    let typedParts = secondRolled !== null && damageType && secondType
      ? [
          { amount: shareOf(outcome.total - secondRolled), type: damageType },
          { amount: shareOf(secondRolled), type: secondType },
        ]
      : null;
    let dealt = typedParts ? typedParts.reduce((sum, part) => sum + part.amount, 0) : taken.damage;
    // Shield Master: a successful Dexterity save against an effect aimed at
    // them alone costs the reaction to take no damage at all. The caster is
    // the creature whose turn is under way, for surprise's "no reaction until
    // that turn ends" (can-act.ts): the pointer alone let a hero whose lost
    // turn came after an ambusher's answer its spell in the round it lost.
    if (saved && dealt > 0 && ability === "dex" && shieldMasterSaveBonus(sheet) > 0) {
      const live = getActiveEncounter(campaign.id);
      if (live && !live.reactionsUsed.includes(sheet.id) && canAct({ sheet, encounter: live, kind: "reaction", actingId: use?.enemy.id ?? null }).ok) {
        markReactionUsed(live, sheet.id);
        dealt = 0;
        base.shieldMaster = `Shield Master: the reaction turns the successful save into no damage at all; ${sheet.name}'s reaction is used until their next turn.`;
      }
    }
    // Dungeon Delver: resistance to the damage dealt by traps.
    if (trapWard && dealt > 0) {
      typedParts = typedParts?.map((part) => ({ ...part, amount: Math.floor(part.amount / 2) })) ?? null;
      dealt = typedParts ? typedParts.reduce((sum, part) => sum + part.amount, 0) : Math.floor(dealt / 2);
      base.dungeonDelver = "Dungeon Delver: resistance to trap damage, halved.";
    }
    if (taken.evasion) {
      base.evasion = taken.evasion;
    }
    // Disintegrate: a character it drops to 0 is dust, not dying.
    const disintegrates = Boolean((use?.spell ?? args.spell) && spellMechanicsFor({ spell: use?.spell ?? args.spell ?? "", userIds: spellAuthorsFor(campaign) })?.mech.riders?.disintegrates);
    // Harm "can't reduce the target's hit points below 1".
    const floor = castMech?.riders?.hpFloor;
    if (dealt > 0) {
      // Damage the caster dealt through the save, for what answers being damaged
      // by a creature (Hellish Rebuke: src/lib/dm/last-save.ts).
      // With what a success would have spared, for a save turned after it
      // landed (save-turned.ts): the same half-or-none rule, read as made.
      const onSuccess = saveDamageTaken({ total: outcome.total, saved: true, halfOnSave, ability, sheet }).damage;
      let spared = saved ? 0 : Math.max(0, dealt - (trapWard ? Math.floor(onSuccess / 2) : onSuccess));
      const cursed = args.spell ? cursedPart(campaign, turn, use, sheet) : null;
      if (cursed) {
        typedParts = [...(typedParts ?? [{ amount: dealt, type: damageType ?? "" }]), cursed];
        dealt += cursed.amount;
        // A success that takes no damage takes none of the curse's either.
        spared += !saved && onSuccess <= 0 ? cursed.amount : 0;
      }
      if (use?.enemy) noteSaveDamage(campaign.id, sheet.id, use.enemy.id, dealt, damageType ?? "", Boolean(use.spell ?? args.spell), spared);
      const reason = `${source} (${ability.toUpperCase()} save ${saved ? "succeeded" : "failed"})`;
      // Kept for a reaction to damage taken (last-hit.ts openEffect): a save's
      // damage is no attack's, so until now Deflect Energy had nothing to answer.
      // This record is the damage's only one: the apply_damage below is told
      // so (acting-party.ts asPartOfAHit), since a hazard's save and a set
      // trap's reach this handler outside any counted call.
      const effect = openEffect(campaign.id, sheet.id);
      const hpBefore = (getSheetById(sheet.id) ?? sheet).currentHp;
      const applied = disintegrates
        ? applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { amount: dealt, type: damageType, ...(typedParts ? { parts: typedParts } : {}), magical: true, disintegrate: true, reason })
        : floor
        ? applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, { amount: dealt, type: damageType, ...(typedParts ? { parts: typedParts } : {}), magical: true, spell: true, floor, reason })
        : typedParts
          ? applyPcDamage(campaign, turn.id, getSheetById(sheet.id) ?? sheet, {
              amount: dealt,
              parts: typedParts,
              magical: use?.magical === true,
              spell: Boolean(use?.spell ?? args.spell),
              reason,
            })
        : asPartOfAHit(() => applyDmMutation(
            campaign,
            turn.id,
            "apply_damage",
            JSON.stringify({
              characterId: sheet.id,
              amount: dealt,
              type: damageType,
              ...(use?.magical ? { magical: true } : {}),
              ...((use?.spell ?? args.spell) ? { spell: use?.spell ?? args.spell } : {}),
              reason,
            }),
            sheets,
            sheetsById,
          ).result);
      // The record is handed the source its roll names. A creature's spell
      // is on record as that spell's effect, as it always was; the creature
      // is its dealer, for a reaction to its damage roll (Cutting Words).
      effect.close({ raw: dealt, type: typedParts ? "" : (damageType ?? ""), by: caster.kind === "hazard" ? caster : effectSource(source), ...(use?.enemy ? { dealer: { id: use.enemy.id, name: use.enemy.displayName, rolled: outcome.total, throwId: randomUUID() } } : {}) });
      // Thought Shield: the psychic damage a warlock took goes back to the caster.
      const back = thoughtShieldBack(campaign, turn, sheet, use?.enemy.id, { amount: dealt, type: typedParts ? undefined : damageType, parts: typedParts ?? undefined, flags: { magical: use?.magical === true, spell: Boolean(use?.spell ?? args.spell) } }, sheets, sheetsById);
      // How bad it was, in words, as an enemy's blow says it
      // (blow-weight-logic.ts): a spell's or a hazard's harm was told from
      // figures alone, which the narrator is told never to restate.
      const weight = blowWeightAfter(sheet.name, hpBefore, applied);
      Object.assign(base, { damage: dealt, ...applied, ...back, ...(weight ? { weight } : {}) });
      const shrunk = use && !saved && castMech?.riders?.shrinksMaxHp ? shrinkMaximum(campaign, turn, sheet, { spell: use.name, casterId: use.enemy.id }, typeof base.damageApplied === "number" ? base.damageApplied : dealt) : null;
      if (shrunk) {
        base.effects = [shrunk];
      }
    } else {
      base.damage = 0;
    }
  }

  // The effect on the board: a beam from the caster when an enemy cast it,
  // a burst alone otherwise (a trap, a hazard, an unseen caster).
  {
    const to = tokenPosition(campaign.id, sheet.id);
    if (to) {
      const casterId = use?.enemy.id ?? args.casterEnemyId;
      const from = casterId ? tokenPosition(campaign.id, casterId) : null;
      if (from && !from.hidden) {
        const encounter = getActiveEncounter(campaign.id);
        recordEncounterTarget(encounter?.id ?? "", encounter?.round ?? 0, casterId ?? "", sheet.id);
      }
      publishFx(
        campaign.id,
        planSpellFx({
          ...(from && !from.hidden ? { from: from.at, fromTokenId: from.tokenId } : {}),
          to: to.at,
          toTokenId: to.tokenId,
          resolution: "save",
          ...(use ? {} : { hazard: Boolean(args.hazard) }),
          saved,
          halfOnSave,
          ...(typeof base.damage === "number" && base.damage > 0 ? { damage: base.damage } : {}),
          ...(damageType ? { damageType } : {}),
        }),
      );
    } else {
      soundOffBoard(campaign.id, (nowhere) => planSpellFx({ to: nowhere, resolution: "save", hazard: !use && Boolean(args.hazard), saved, halfOnSave, ...(damageType ? { damageType } : {}) }));
    }
  }

  const standing = getSheetById(sheet.id);
  const trapLays = args.hazard === "trap" && args.conditionByTrap === true;
  if (conditionName && !saved && standing && standing.currentHp > 0 && !trapLays) {
    const condition = canonicalCondition(conditionName);
    const applied = layEnemyCondition(
      campaign,
      turn,
      sheet,
      use,
      condition,
      { ability, dc },
      { rounds, saveEnds },
      source,
      sheets,
      sheetsById,
    );
    const extras = use?.fromBlock ? layFailedSaveExtras(campaign, turn, sheet, use, { ability, dc, total: save.total }, { rounds, saveEnds }, source, sheets, sheetsById) : [];
    if (!("error" in applied)) {
      base.conditionApplied = [condition, ...(Array.isArray(applied.alsoApplied) ? applied.alsoApplied : []), ...extras].join(", ");
      base.duration = rounds
        ? `${rounds} round${rounds === 1 ? "" : "s"}${saveEnds ? `, or until a successful ${ability.toUpperCase()} save (DC ${dc}) at the end of one of their turns` : ""}`
        : `until they succeed on a ${ability.toUpperCase()} save (DC ${dc}) at the end of one of their turns`;
    } else {
      // A trait or a cap refused it: the narration must not bind them.
      base.conditionRefused = String(applied.error);
    }
  }
  // A failure by a margin with no first condition (a breath that also
  // frightens on a failure by 5), or with a level of strife alone: only those.
  if (!conditionName && !saved && use?.fromBlock && (use.failBy || use.strain)) {
    const extras = layFailedSaveExtras(campaign, turn, sheet, use, { ability, dc, total: save.total }, { rounds, saveEnds }, source, sheets, sheetsById);
    if (extras.length) {
      base.conditionApplied = extras.join(", ");
    }
  }
  if (saved && conditionName) {
    base.note = `${sheet.name} shakes it off: no ${conditionName}.`;
  }
  // The second save the same use forces (src/lib/dm/ability-entries.ts).
  if (use?.followUp) {
    base.next = `${use.name} also forces a second save on the creatures its text names: resolve it with cast_at_player or aoe_damage, casterEnemyId ${use.enemy.id} and enemyAbility "${use.followUp}".`;
  }
  // A concentration spell cast by a named enemy is tracked even when the
  // save succeeded (Hold Person holds nobody yet the hag still concentrates).
  const tracked = trackEnemyConcentration(campaign, args.casterEnemyId, use?.spell ?? args.spell);
  if (tracked) {
    base.enemyConcentration = tracked;
  }
  return base;
}
