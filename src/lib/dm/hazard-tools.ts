import { blowWeightAfter } from "@/lib/dm/blow-weight-logic";
import { z } from "zod";
import { fallResistances } from "@/lib/dm/genre-a-cyberpunk-defenses";
import { genreFall } from "@/lib/srd/genre-b-combat";
import type { Campaign } from "@/lib/db/campaigns";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { getClock, setClock } from "@/lib/db/clock";
import type { DmTurn } from "@/lib/db/dm-turns";
import { planHazardFx } from "@/lib/battlemap/fx-plan";
import { publishFx, soundOffBoard, tokenPosition } from "@/lib/dm/fx";
import { publishPersisted } from "@/lib/events";
import { applyPcDamage } from "@/lib/dm/pc-damage";
import { openFall } from "@/lib/dm/last-hit";
import { SUFFOCATING } from "@/lib/dm/vitals-logic";
import { handleCastAtPlayer } from "@/lib/dm/cast-tools";
import { resolveSheetRef } from "@/lib/dm/rolls";
import { effectUsed, saveSaid, sheetTarget, thrownSaid } from "@/lib/roll-parts";
import { holdsFeature, isNamed } from "@/lib/srd/feature-names";
import { getParty } from "@/lib/db/party";
import { formationView } from "@/lib/dm/formation-logic";
import { formationPartyIds } from "@/lib/dm/roster";
import { acBreakdownFor, computeSheetDerived } from "@/lib/srd";
import { exhaustionDeaths, hourlyConSaves } from "@/lib/dm/endurance";
import {
  breathHoldMinutes,
  extremeColdSave,
  extremeHeatSave,
  fallingDamageDice,
  frigidWaterSaves,
  heatHoursSoFar,
  suffocationRounds,
  trapProfile,
  type TrapSeverity,
} from "@/lib/srd/hazards";
import { pcResistances } from "@/lib/dm/condition-logic";
import { computeAbilityScore } from "@/lib/dm/roll-riders";
import type { Ability, CharacterSheet } from "@/lib/schemas/sheet";
import { sourceDamage } from "@/lib/dm/roll-card";
import { castSource, fallSource } from "@/lib/roll-sources";
import { springTrapOn } from "@/lib/dm/trap-run";
import { playMoment } from "@/lib/dm/table-sounds";
import { setTrapAt } from "@/lib/dm/set-traps";
import { partNamed, workPartAsGm } from "@/lib/dm/moving-parts-worked";
import { rollExpression } from "@/lib/dice";
import { SAMPLE_TRAPS } from "@/lib/srd/trap-specs";
import { hazardNamesAt, trapAt } from "@/lib/srd/table-hazards";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { hasItemTag } from "@/lib/srd/item-tags";
import { getEnemy, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { enemyFalls } from "@/lib/dm/enemy-fall";
import { ENEMY_HAZARDS, enemiesCaught, springOnEnemy } from "@/lib/dm/enemy-trap";
import { breathOf, coldAdapted } from "@/lib/srd/mt-species-traits";

// Traps and environmental hazards used to be pure narration routed through the
// generic damage_enemy call, so a "dart trap" or a "40-foot fall" dealt
// whatever the model guessed. apply_hazard makes the server own the numbers:
// falling scales at the PHB 1d6-per-10-feet, a trap's save DC and damage come
// from the DMG severity-by-level table against each victim's own tier, and the
// save itself runs through the same cast_at_player engine every monster save
// uses. Detection stays with check_notice (a trap is spotted by passive
// Perception before it is sprung); this tool is the springing.
//
// This module imports the sheet layer, the cast engine, and the damage
// engine; it must never be imported by them.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const HAZARD_TOOL_NAMES = ["apply_hazard"] as const;

const SEVERITY_ENUM = ["setback", "dangerous", "deadly"] as const;

export const hazardTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "apply_hazard",
      description:
        "Resolve a trap, a fall or an environmental hazard against characters or enemies with real 5e numbers. The server takes the damage and DC from the book; never invent them, and never use apply_damage for the environment's harm. Call it BEFORE narrating; narrate what it reports.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          type: {
            type: "string",
            enum: [
              "falling",
              "trap",
              "generic",
              "suffocation",
              "drowning",
              "extreme_cold",
              "extreme_heat",
              "frigid_water",
            ],
            description:
              "Which hazard. Each other field names the type it is for; generic is a bespoke hazard with your own damage, saveAbility and dc.",
          },
          hours: {
            type: "integer",
            minimum: 1,
            maximum: 48,
            description:
              "extreme_cold/extreme_heat only: hours of exposure. The server rolls each hour's save.",
          },
          minutes: {
            type: "integer",
            minimum: 1,
            maximum: 120,
            description: "frigid_water only: minutes in the water so far.",
          },
          roundsWithoutAir: {
            type: "integer",
            description:
              "suffocation/drowning only: rounds already without air; 0 means they have just run out.",
          },
          characterIds: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            description: "Exact characterIds from GAME STATE caught by the hazard. Or pass rank instead.",
          },
          enemyIds: {
            type: "array",
            items: { type: "string" },
            minItems: 1,
            description: "Exact enemyIds from GAME STATE caught by it.",
          },
          rank: {
            type: "string",
            enum: ["front", "rear"],
            description:
              "Instead of characterIds: the first ('front') or last ('rear') in GAME STATE's travel formation.",
          },
          feet: {
            type: "integer",
            description: "falling only: how far the character falls, in feet (1d6 per 10 feet, no save).",
          },
          severity: {
            type: "string",
            enum: [...SEVERITY_ENUM],
            description:
              "trap only: setback is a nuisance, dangerous can drop a careless character, deadly can kill. Default: 'dangerous'.",
          },
          saveAbility: {
            type: "string",
            enum: ["str", "dex", "con", "int", "wis", "cha"],
            description: "trap and generic only: the save the hazard forces. Default: 'dex'.",
          },
          dc: { type: "integer", description: "generic only: the save DC. Default: 13." },
          damage: {
            type: "string",
            description: "generic only: the damage dice ('3d6').",
          },
          damageType: {
            type: "string",
            description: "Damage type (fire, poison). Default: piercing, or bludgeoning for falling.",
          },
          halfOnSave: {
            type: "boolean",
            description: "Whether a successful save halves the damage. Default: true.",
          },
          condition: {
            type: "string",
            description:
              "A condition a failed save also inflicts (poisoned, restrained).",
          },
          trap: {
            type: "string",
            description: `trap only: a trap by its listed name, run by its own numbers instead of severity. SRD: ${SAMPLE_TRAPS.map((trap) => trap.name).join(", ")}; workshop traps are in GAME STATE.`,
          },
          fromX: { type: "integer", description: "trap and generic: x of the square it fires from, for cover on a DEX save." },
          place: { type: "boolean", description: "trap only: set it hidden at fromX, fromY, to spring on the first creature there." },
          fromY: { type: "integer", description: "Its y." },
          reason: { type: "string", description: "Short note on the hazard." },
        },
        required: ["type"],
      },
    },
  },
];

const hazardSchema = z.object({
  type: z.enum([
    "falling",
    "trap",
    "generic",
    "suffocation",
    "drowning",
    "extreme_cold",
    "extreme_heat",
    "frigid_water",
  ]),
  characterIds: z.array(z.string()).min(1).optional(),
  // Enemies caught in a trap, a fall or a hazard of the GM's own
  // (src/lib/dm/enemy-trap.ts).
  enemyIds: z.array(z.string()).min(1).optional(),
  // The front or the rear of the travel formation instead of named ids
  // (issue 230).
  rank: z.enum(["front", "rear"]).optional(),
  feet: z.coerce.number().int().min(0).max(1000).optional(),
  roundsWithoutAir: z.coerce.number().int().min(0).max(100).optional(),
  // extreme_cold / extreme_heat: hours of exposure, one save for each.
  hours: z.coerce.number().int().min(1).max(48).optional(),
  // frigid_water: minutes in the water, the first Constitution-score of them free.
  minutes: z.coerce.number().int().min(1).max(120).optional(),
  severity: z.enum(["setback", "dangerous", "deadly"]).optional(),
  saveAbility: z.enum(["str", "dex", "con", "int", "wis", "cha"]).optional(),
  dc: z.coerce.number().int().min(1).max(30).optional(),
  damage: z.string().max(30).optional(),
  damageType: z.string().max(30).optional(),
  halfOnSave: z.coerce.boolean().optional(),
  condition: z.string().max(40).optional(),
  // A trap by name: one of the SRD's sample traps or the table's own.
  trap: z.string().max(80).optional(),
  reason: z.string().optional(),
  // The square a trap or hazard comes from: cover between it and a
  // character counts on a Dexterity save (SRD 5.1, Cover), which the board
  // cannot know without it.
  fromX: z.coerce.number().int().min(0).optional(),
  fromY: z.coerce.number().int().min(0).optional(),
  // A named trap set on the square fromX, fromY instead of sprung now
  // (src/lib/dm/set-traps.ts).
  place: z.coerce.boolean().optional(),
});

// The square the hazard comes from, as cast_at_player reads it.
function fromOf(args: z.infer<typeof hazardSchema>): { fromX?: number; fromY?: number } {
  return args.fromX !== undefined && args.fromY !== undefined ? { fromX: args.fromX, fromY: args.fromY } : {};
}

// Slow Fall and Feather Fall answer a fall that has landed (use_reaction,
// src/lib/dm/reaction-tools.ts); a turn out of a fight offers use_reaction
// only to a party holding one.
export function partyCanSlowAFall(sheets: readonly CharacterSheet[]): boolean {
  return sheets.some(
    (sheet) =>
      holdsFeature(sheet, "slow fall") ||
      [sheet.spellcasting, ...(sheet.spellcasting?.casters ?? [])].some((caster) =>
        [...(caster?.known ?? []), ...(caster?.prepared ?? [])].some((name) => isNamed(name, "feather fall")),
      ),
  );
}

export function handleApplyHazard(
  campaign: Campaign,
  turn: DmTurn,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: z.infer<typeof hazardSchema>;
  try {
    args = hazardSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: apply_hazard needs a type and characterIds (or rank).", error, rawArguments);
  }
  // The GM's trap set on a square, hidden from the players' boards; the
  // first creature to step on it springs it (set-traps.ts).
  if (args.place) {
    if (args.type !== "trap" || !args.trap?.trim() || args.fromX === undefined || args.fromY === undefined) {
      return { error: "place sets a named trap on a square: type 'trap', its name in trap, and the square in fromX and fromY. Nothing was set.", retry: true };
    }
    const set = setTrapAt(campaign, { name: args.trap, at: { x: args.fromX, y: args.fromY }, by: { kind: "enemy", id: "gm", name: "" }, hidden: true });
    return "error" in set ? set : { ok: true, placed: set.line };
  }
  // A moving part of the board by its name: it does what it was drawn to do,
  // to whoever stands there (moving-parts.ts).
  // Its whole name first, then a trap of the rules: a part called "Pit" does
  // not answer for the Spiked Pit.
  const words = args.type === "trap" ? (args.trap?.trim() ?? "") : "";
  const part = words ? (partNamed(campaign, words, { whole: true }) ?? (trapAt(words, campaign.id) ? null : partNamed(campaign, words))) : null;
  if (part) {
    const worked = workPartAsGm(campaign, part.id, "go", turn);
    return "error" in worked ? { error: worked.error, refused: "rules" } : { ok: true, moved: part.name, note: `${worked.full} The board shows it: narrate it, and do not roll its harm again.` };
  }
  // Who walks first or last, from the formation in force (issue 230).
  let named = args.characterIds ?? [];
  let rankLine = "";
  if (!named.length && (args.rank || !args.enemyIds?.length)) {
    if (!args.rank) {
      return { error: "apply_hazard needs characterIds (or enemyIds), or rank 'front' or 'rear' for whoever walks there in the travel formation.", retry: true };
    }
    const { placed } = formationView(getParty(campaign.id).marchingOrder, formationPartyIds(campaign, sheets));
    const walker = args.rank === "front" ? placed[0] : placed[placed.length - 1];
    if (!walker) {
      return { error: "The party has set no travel formation, so nobody is at the front or the rear. Name the characterIds the hazard catches.", retry: true };
    }
    named = [walker];
    rankLine = `${sheetsById.get(walker)?.name ?? "The character"} walks at the ${args.rank} of the travel formation, so the hazard catches them first.`;
  }

  // An enemy is caught by a trap, a fall or a hazard of the GM's own; the
  // air, the weather and frigid water are the characters' (enemy-trap.ts).
  let caught: { encounter: Encounter; enemies: EncounterEnemy[] } | null = null;
  if (args.enemyIds?.length) {
    if (!(ENEMY_HAZARDS as readonly string[]).includes(args.type)) {
      return { error: `apply_hazard's enemyIds take a trap, a fall or a generic hazard; ${args.type.replace(/_/g, " ")} is for characters. Nothing was rolled.`, retry: true };
    }
    const found = enemiesCaught(campaign.id, args.enemyIds);
    if ("error" in found) {
      return found;
    }
    caught = found;
  }
  const result = resolveHazard(campaign, turn, args, named, sheets, sheetsById, caught);
  return rankLine && !("error" in result) ? { ...result, formation: rankLine } : result;
}

function resolveHazard(
  campaign: Campaign,
  turn: DmTurn,
  args: z.infer<typeof hazardSchema>,
  named: string[],
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
  caught: { encounter: Encounter; enemies: EncounterEnemy[] } | null,
): ToolResult {
  const enemies = caught?.enemies ?? [];
  const ctx = caught ? { campaign, turn, encounter: caught.encounter, sheets, sheetsById } : null;
  // Resolve the victims once; bad ids are reported, not silently dropped.
  const targets: CharacterSheet[] = [];
  const unknown: string[] = [];
  for (const id of named) {
    const stale = resolveSheetRef(id, sheets, sheetsById);
    const sheet = stale ? getSheetById(stale.id) ?? stale : null;
    if (sheet && !targets.some((entry) => entry.id === sheet.id)) {
      targets.push(sheet);
    } else if (!sheet) {
      unknown.push(id);
    }
  }
  if (!targets.length && (!enemies.length || unknown.length)) {
    return { error: `No valid characterIds${unknown.length ? `: ${unknown.join(", ")}` : ""}.`, retry: true };
  }

  const source = (args.reason ?? "").trim() || defaultSource(args);
  // What this hazard's rolls name as their source (roll-sources.ts): the
  // words the GM gave for it, a trap by them when it is one. Given none, it
  // is the GM's own dice, which a sentence still calls "a trap" or "the
  // hazard". Built once here and handed to the two doors that roll for it
  // (the save asked of a character, the trap sprung on a creature), so
  // everyone one hazard catches names the same source. A fall is the fall.
  const by = castSource(args.reason, null, args.type === "trap", source);
  const damageType =
    args.damageType?.trim() || (args.type === "falling" ? "bludgeoning" : "piercing");

  // Falling has no save: flat bludgeoning applied straight to each victim.
  if (args.type === "falling") {
    const dice = fallingDamageDice(args.feet ?? 0);
    if (dice === "0") {
      return { ok: true, type: "falling", feet: args.feet ?? 0, note: "Too short a fall to hurt." };
    }
    const perTarget = targets.map((sheet) => {
      // Feather Fall: a slow descent and no falling damage, and so no prone.
      if (sheet.conditions.some((entry) => entry.trim().toLowerCase() === "feather fall")) {
        return { name: sheet.name, damage: 0, note: `${sheet.name} drifts down under Feather Fall and lands unhurt.` };
      }
      // Cat's Grace, Spring Heels, Sky Legs (src/lib/srd/genre-b-combat.ts genreFall).
      const genre = genreFall(sheet, args.feet ?? 0);
      const ownDice = genre.feet === (args.feet ?? 0) ? dice : fallingDamageDice(genre.feet);
      if (genre.immune || ownDice === "0") {
        return { name: sheet.name, damage: 0, note: `${sheet.name} lands unhurt (${genre.notes.join("; ")}).` };
      }
      // A fall: nobody made it, so the roll names the fall, as an enemy's
      // fall does (src/lib/dm/enemy-fall.ts), and the character is its target.
      const thrown = sourceDamage(campaign, turn, fallSource(), { characterId: sheet.id, targets: [sheetTarget(sheet)] }, thrownSaid("fall", ownDice, { type: "bludgeoning", at: genre.feet }));
      const rolled = genre.halved ? { ...thrown, total: Math.floor(thrown.total / 2) } : thrown;
      // Kept so Slow Fall and Feather Fall can answer it (src/lib/dm/last-hit.ts).
      const fall = openFall(campaign.id, sheet.id);
      // The server rolled these dice, so they land as rolled (20d6 can pass
      // the 200 a typed amount is held to), and a fall that hurts leaves the
      // creature prone.
      const applied = applyPcDamage(campaign, turn.id, sheet, {
        amount: rolled.total,
        type: damageType,
        knocksProne: true,
        // A fall or a hazard: no creature dealt it (Emissary of Redemption).
        noCreature: true,
        reason: source,
        resists: fallResistances(sheet, damageType),
      });
      fall.close(rolled.total);
      const pos = tokenPosition(campaign.id, sheet.id);
      if (pos) {
        publishFx(
          campaign.id,
          planHazardFx({
            to: pos.at,
            toTokenId: pos.tokenId,
            hazard: "falling",
            damageType,
            amount: rolled.total,
          }),
        );
      } else {
        soundOffBoard(campaign.id, (nowhere) => planHazardFx({ to: nowhere, hazard: "falling", damageType }));
      }
      // How bad the landing was, in words, as an enemy's blow says it
      // (blow-weight-logic.ts): the figures are never restated.
      const weight = blowWeightAfter(sheet.name, sheet.currentHp, applied);
      return { name: sheet.name, damage: rolled.total, ...applied, ...(weight ? { weight } : {}) };
    });
    return {
      ok: true,
      type: "falling",
      feet: args.feet ?? 0,
      dice,
      results: [...perTarget, ...(ctx ? enemies.map((enemy) => enemyFalls(ctx.campaign, turn, ctx.encounter, enemy, args.feet ?? 0, sheets, sheetsById)) : [])],
      note: `${dice} bludgeoning to each; the server applied it.${partyCanSlowAFall(sheets) ? " A character who declared Feather Fall or Slow Fall answers it now: use_reaction." : ""}`,
    };
  }

  // suffocation / drowning: no save and no damage roll. A creature can hold
  // its breath for 1 + CON mod minutes, then survives CON-mod rounds before it
  // drops to 0 HP and is dying (PHB). The server owns that math from each
  // victim's real Constitution and applies the drop itself, so how long
  // someone lasts and when they go down is never the model's to fudge.
  if (args.type === "suffocation" || args.type === "drowning") {
    const out = args.roundsWithoutAir ?? 0;
    const perTarget = targets.map((sheet) => {
      const conMod = computeSheetDerived(sheet).abilityMods.con;
      const survival = suffocationRounds(conMod);
      // A lineage's own breath (src/lib/srd/mt-species-traits.ts): one that
      // breathes water never drowns, one whose breath never ends never runs
      // out of air while it can hold it (awake), and Hold Breath's hour or
      // quarter hour stands in for the 1 + Constitution modifier minutes.
      const breath = breathOf(sheet);
      const spared = args.type === "drowning" && breath.water
        ? `${breath.water}: breathes water and does not drown`
        : breath.unending && !sheet.conditions.includes("unconscious") && sheet.currentHp > 0
          ? `${breath.unending}: holds their breath indefinitely`
          : null;
      if (spared) {
        return { name: sheet.name, immune: spared, dropped: false };
      }
      if (out <= survival) {
        return {
          name: sheet.name,
          holdBreathMinutes: breath.holdMinutes ?? breathHoldMinutes(conMod),
          survivalRounds: survival,
          roundsWithoutAir: out,
          roundsLeft: survival - out,
          dropped: false,
        };
      }
      // Past the limit: they drop straight to 0 HP and begin dying. Damage
      // equal to their whole HP pool (temp and beast form included) floors
      // them at 0 and hands them to the server's death-save machinery,
      // however large the pool is.
      const pool = sheet.currentHp + (sheet.tempHp ?? 0) + (sheet.wildShape?.beastHp ?? 0);
      const applied =
        pool > 0
          ? applyPcDamage(campaign, turn.id, sheet, {
              amount: pool,
              noCreature: true,
              reason: `${source} (out of air)`,
            })
          : { ok: true };
      // Still without air: nothing heals or stabilizes them until the
      // condition is cleared (src/lib/dm/mutations.ts heal, stabilize.ts).
      const down = getSheetById(sheet.id);
      if (down && !down.deathSaves?.dead && !down.conditions.includes(SUFFOCATING)) {
        const updated = patchSheet(down.id, { conditions: [...down.conditions, SUFFOCATING] });
        if (updated) {
          publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
        }
      }
      return {
        name: sheet.name,
        survivalRounds: survival,
        roundsWithoutAir: out,
        dropped: true,
        ...applied,
      };
    });
    return {
      ok: true,
      type: args.type,
      results: perTarget,
      note: "Breath math resolved from Constitution; anyone past their limit is at 0 HP, dying and suffocating. They cannot be healed or stabilized until they can breathe: once they reach air, call clear_condition with suffocating. Narrate the struggle for air.",
    };
  }

  // Extreme cold / heat (DMG): one CON save per hour of exposure; a failure
  // is a level of exhaustion, which the exhaustion track enforces from
  // there. Cold resistance or immunity shrugs it off entirely.
  if (args.type === "extreme_cold" || args.type === "extreme_heat") {
    const cold = args.type === "extreme_cold";
    const count = args.hours ?? 1;
    // The DCs are the rule's, never the call's: a `dc` sent with the weather
    // once replaced them. The heat's goes on from the hours each character
    // has already spent in it (heatHoursSoFar).
    const now = getClock(campaign.id).instant;
    const heat = { ...(getClock(campaign.id).heat ?? {}) };
    const perTarget = targets.map((sheet) => {
      const shrug = exposureShrug(sheet, cold);
      if (shrug) {
        return { name: sheet.name, immune: shrug };
      }
      const before = cold ? 0 : heatHoursSoFar(heat[sheet.id], now, count);
      const hours = Array.from({ length: count }, (_, index) => ({
        hour: before + index + 1,
        dc: (cold ? extremeColdSave() : extremeHeatSave(before + index + 1)).dc,
      }));
      if (!cold) {
        heat[sheet.id] = { hours: before + count, until: now };
      }
      const saves = hourlyConSaves({
        campaign,
        turn,
        sheet,
        hours,
        disadvantage: !cold && heatHampers(sheet),
        said: (hour) => saveSaid("at_hour", effectUsed(cold ? "the_cold" : "the_heat"), { named: true, at: hour }),
        reason: source,
        sheets,
        sheetsById,
      });
      return { name: sheet.name, saves };
    });
    if (!cold) {
      // Read again after the saves, so nothing they wrote to the clock is lost.
      setClock(campaign.id, { ...getClock(campaign.id), heat });
    }
    return {
      ok: true,
      type: args.type,
      hours: count,
      results: perTarget,
      note: `One Constitution save for each of ${count} hour${count === 1 ? "" : "s"} of exposure${
        cold ? " (DC 10)" : " (DC 5 for the first hour in a row, one higher each further hour; medium or heavy armor or heavy clothing at disadvantage)"
      }; each failure is a level of exhaustion, applied by the server. ${
        cold ? "Cold weather gear or" : "Fire"
      } resistance negates it. Narrate the toll.${exhaustionDeaths(perTarget)}`,
    };
  }

  // Frigid water: the Constitution score's minutes are free, then a DC 10
  // Constitution save each further minute, a level of exhaustion on a
  // failure; resistance to cold passes them all (frigidWaterSaves).
  if (args.type === "frigid_water") {
    const minutes = args.minutes ?? 1;
    const perTarget = targets.map((sheet) => {
      if (pcResistances(sheet).includes("cold")) {
        return { name: sheet.name, immune: "cold resistance: unaffected by the water's cold" };
      }
      const con = computeAbilityScore(sheet, "con");
      const hours = frigidWaterSaves(con, minutes);
      if (!hours.length) {
        return { name: sheet.name, minutesLeft: con - minutes, note: `${sheet.name} can stand ${con} minutes in the water (their Constitution score) before it tells.` };
      }
      const saves = hourlyConSaves({
        campaign,
        turn,
        sheet,
        hours,
        said: (minute) => saveSaid("at_minute", effectUsed("frigid_water"), { named: true, at: minute }),
        reason: source,
        sheets,
        sheetsById,
      });
      return { name: sheet.name, saves };
    });
    return {
      ok: true,
      type: "frigid_water",
      minutes,
      results: perTarget,
      note: `Minutes in frigid water up to the Constitution score are free; each one after is a DC 10 Constitution save, a level of exhaustion on each failure, applied by the server. Cold resistance negates it. Narrate the cold.${exhaustionDeaths(perTarget)}`,
    };
  }

  // A named trap runs by its own numbers (src/lib/dm/trap-run.ts).
  if (args.type === "trap" && args.trap) {
    const found = trapAt(args.trap, campaign.id);
    if (!found) {
      const own = hazardNamesAt(campaign.id).trap;
      return { error: `No trap is named "${args.trap}". The SRD's sample traps are ${SAMPLE_TRAPS.map((trap) => trap.name).join(", ")}${own.length ? `; this table's are ${own.join(", ")}` : ""}. Leave trap out to use the severity table.`, retry: true };
    }
    // A volley (Poison Darts' four) is dealt out at random among the
    // creatures named, each missile its own attack, hit and save (SRD 5.1
    // Traps; issue #570, EQP-20: one dart per victim was all that flew).
    const volley = found.trap.volley ?? 0;
    playMoment(campaign, "trap_trigger");
    // Characters and enemies alike, each by their own engine (an enemy's
    // save from its stat block: enemy-trap.ts).
    const victims = [...targets, ...enemies];
    const spring = (victim: CharacterSheet | EncounterEnemy) =>
      ctx && "displayName" in victim
        ? springOnEnemy(ctx, getEnemy(victim.id) ?? victim, found.name, found.trap, fromOf(args))
        : springTrapOn(campaign, turn, victim as CharacterSheet, found.name, found.trap, sheets, sheetsById, fromOf(args));
    const results = volley > 0 && victims.length
      ? Array.from({ length: volley }, (_, dart) => {
          const pick = victims.length > 1 ? rollExpression(`1d${victims.length}`).total - 1 : 0;
          return { dart: dart + 1, ...spring(victims[pick]) };
        })
      : victims.map(spring);
    return {
      ok: true,
      type: "trap",
      trap: found.name,
      results,
      note: `${found.trap.summary} Rolled and applied by the server; narrate the outcome per character.`,
    };
  }

  // trap / generic: a save-then-damage effect. Each victim gets their own
  // profile (a trap scales to that character's level) and runs through the
  // shared cast_at_player engine, so conditions, resistances, and the save
  // roll are all handled the same way as a monster's breath weapon.
  const halfOnSave = args.halfOnSave ?? true;
  if (args.type === "trap") {
    playMoment(campaign, "trap_trigger");
  }
  const perTarget = targets.map((sheet) => {
    let saveAbility: string;
    let dc: number;
    let damage: string;
    if (args.type === "trap") {
      const severity: TrapSeverity = args.severity ?? "dangerous";
      const profile = trapProfile(severity, sheet.level ?? 1);
      saveAbility = args.saveAbility ?? profile.saveAbility;
      dc = profile.saveDc;
      damage = profile.damageDice;
    } else {
      saveAbility = args.saveAbility ?? "dex";
      dc = args.dc ?? 13;
      damage = args.damage ?? "";
    }
    const result = handleCastAtPlayer(
      campaign,
      turn,
      JSON.stringify({
        characterId: sheet.id,
        source,
        saveAbility,
        dc,
        damage: damage || undefined,
        damageType,
        halfOnSave,
        condition: args.condition,
        ...(args.type === "trap" ? { hazard: "trap" } : {}),
        ...fromOf(args),
      }),
      sheets,
      sheetsById,
      by,
    );
    return { name: sheet.name, ...result };
  });
  // An enemy in the same trap or hazard: the severity's DC and the party's
  // tier for the damage (the trap was built against them), or the GM's own
  // numbers, its save rolled from its stat block.
  const enemyRows = ctx
    ? enemies.map((enemy) => {
        const level = Math.max(1, ...sheets.map((sheet) => sheet.level ?? 1));
        const profile = args.type === "trap" ? trapProfile(args.severity ?? "dangerous", level) : null;
        const ability = (args.saveAbility ?? profile?.saveAbility ?? "dex") as Ability;
        const dice = profile ? profile.damageDice : (args.damage ?? "");
        return springOnEnemy(
          ctx,
          getEnemy(enemy.id) ?? enemy,
          source,
          {
            kind: "mechanical",
            trigger: source,
            save: { ability, dc: profile?.saveDc ?? args.dc ?? 13, halfOnSave },
            ...(dice ? { damage: { dice, type: damageType } } : {}),
            ...(args.condition ? { condition: args.condition } : {}),
            summary: source,
          },
          fromOf(args),
          "saveEnds",
          by,
        );
      })
    : [];

  return {
    ok: true,
    type: args.type,
    ...(args.type === "trap" ? { severity: args.severity ?? "dangerous" } : {}),
    results: [...perTarget, ...enemyRows],
    note: "Saves and damage applied by the server; narrate the outcome per character.",
  };
}

// What keeps a character from the weather's toll: resistance to cold or
// fire, or cold weather gear against the cold (the SRD's weather rules).
// A watch stop reads it too: such a character rolls no save (foresight-saves.ts).
export function exposureShrug(sheet: CharacterSheet, cold: boolean): string | null {
  const wanted = cold ? "cold" : "fire";
  if (pcResistances(sheet).includes(wanted)) {
    return `${wanted} resistance: unaffected by the ${cold ? "cold" : "heat"}`;
  }
  if (cold && sheet.equipment.some((item) => hasItemTag(item, "cold_weather_gear"))) {
    return "dressed for the cold: unaffected";
  }
  // SRD 5.1, Extreme Cold: "creatures naturally adapted to cold climates"
  // succeed without a roll (a goliath's Mountain Born).
  const adapted = cold ? coldAdapted(sheet) : null;
  if (adapted) {
    return `${adapted}: at home in the cold, unaffected`;
  }
  return null;
}

// Medium or heavy armor, or heavy clothing, puts the heat's saves at
// disadvantage.
function heatHampers(sheet: CharacterSheet): boolean {
  const category = acBreakdownFor(sheet).armor?.category;
  return (
    category === "medium" ||
    category === "heavy" ||
    sheet.equipment.some((item) => hasItemTag(item, "heavy_clothing") || hasItemTag(item, "cold_weather_gear"))
  );
}

function defaultSource(args: z.infer<typeof hazardSchema>): string {
  if (args.type === "falling") return "the fall";
  if (args.type === "trap") return "a trap";
  if (args.type === "suffocation") return "suffocation";
  if (args.type === "drowning") return "drowning";
  if (args.type === "frigid_water") return "frigid water";
  return "the hazard";
}
