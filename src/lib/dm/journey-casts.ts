// Spells cast for a road the party has not taken. "Wren casts Pass without
// Trace and we push on" was a refused travel (a forced march the players had
// not chosen) and, all the same, a slot and an hour of concentration spent
// while they made camp (full arc run 2026-12-28, #91). What was cast this turn
// for the walk is taken back with the refusal, and a casting sent after it is
// held once: the players' answer decides whether there is a road at all.
import type { Campaign } from "@/lib/db/campaigns";
import { getDatabase } from "@/lib/db/core";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { listAuditForTurn, listLaterEntriesTouching, type SheetAuditEntry } from "@/lib/db/sheet-audit";
import { getSheetById } from "@/lib/db/sheets";
import type { ToolError } from "@/lib/dm/tool-errors";
import { nameList } from "@/lib/dm/party-split-logic";
import { isNamed } from "@/lib/srd/feature-names";
import { revertAuditEntry } from "@/lib/sheet-undo";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isCantripName } from "@/lib/srd/spell-lists";

// An hour, in rounds: a spell that lasts longer outlives the question, and
// serves the camp as well as the road.
const ROAD_SPELL_ROUNDS = 600;

function lastsAnHourAtMost(entry: SheetAuditEntry): boolean {
  const laid = getSheetById(entry.characterId)?.conditionMeta as ConditionMetaMap | undefined;
  const rounds = Object.entries(laid ?? {}).find(([name]) => isNamed(name, String(entry.delta.condition ?? "")))?.[1]?.rounds;
  return typeof rounds === "number" && rounds <= ROAD_SPELL_ROUNDS;
}

// Takes the travellers' short castings of this turn back, slot, material,
// concentration and effect, and says so for the refusal. "" when there were
// none. A casting something later was built on stays as it is.
export function takeBackRoadCasts(campaign: Campaign, turn: DmTurn, travellers: readonly CharacterSheet[]): string {
  if (turn.actor !== "ai" || getActiveEncounter(campaign.id)) {
    return "";
  }
  const rows = listAuditForTurn(campaign.id, turn.id).filter((entry) => !entry.revertedAt);
  const taken: string[] = [];
  for (const slot of rows.filter((entry) => entry.kind === "use_spell_slot").reverse()) {
    const caster = travellers.find((sheet) => sheet.id === slot.characterId);
    const spell = typeof slot.delta.spell === "string" ? slot.delta.spell : "";
    const laid = caster && spell ? rows.filter((entry) => entry.seq > slot.seq && entry.kind === "set_condition" && entry.reason === `${spell} cast by ${caster.name}`) : [];
    if (!caster || !laid.length || !laid.every(lastsAnHourAtMost)) {
      continue;
    }
    // One call writes its rows in a row: the slot, a concentration it broke,
    // and the effect on each creature.
    const end = laid[laid.length - 1].seq;
    const casting = rows.filter((entry) => entry.seq >= slot.seq && entry.seq <= end).reverse();
    const built = casting.some(
      (entry) => !entry.undoable || listLaterEntriesTouching(campaign.id, entry.characterId, end).some((later) => later.kind !== "undo" && later.patchKeys.some((key) => entry.patchKeys.includes(key))),
    );
    if (built) {
      continue;
    }
    // The whole casting, or none of it: an effect taken off a slot that
    // stayed spent would be worse than the casting standing.
    try {
      getDatabase().transaction(() => {
        for (const entry of casting) {
          const undone = revertAuditEntry(campaign, entry);
          if (!undone.ok) {
            throw new Error(undone.error);
          }
        }
      })();
    } catch (error) {
      console.warn(`[travel] ${spell} could not be taken back: ${error instanceof Error ? error.message : "error"}`);
      continue;
    }
    taken.push(`${spell} (${caster.name})`);
  }
  if (!taken.length) {
    return "";
  }
  return ` ${nameList(taken.reverse())}, cast this turn for the road, ${taken.length === 1 ? "was" : "were"} taken back with it: no slot was spent and nothing is in effect. Do not narrate the casting; cast again when they set out.`;
}

// Asked once a turn, by the casting it held. A restart forgets it, and a
// casting is held once more, which costs the turn one call.
const heldIn = new Map<string, string>();

export function roadCastHeld(campaign: Campaign, turn: DmTurn, rawArguments: string): ToolError | null {
  if (turn.actor !== "ai" || heldIn.get(campaign.id) === turn.id || getActiveEncounter(campaign.id)) {
    return null;
  }
  let args: { spell?: unknown; ritual?: unknown };
  try {
    args = JSON.parse(rawArguments || "{}") as typeof args;
  } catch {
    return null;
  }
  if (typeof args.spell !== "string" || args.ritual === true || isCantripName(args.spell)) {
    return null;
  }
  heldIn.set(campaign.id, turn.id);
  return {
    error: `The march has not begun: the players are being asked whether they push on or camp, so ${args.spell} for the road would be spent on nothing. Nothing was cast. Cast it when they set out. If it was asked for something here and now, send it again and say what for in reason.`,
    retry: true,
  };
}
