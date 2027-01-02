// Casts and item moves the server makes itself, for what a player asked and
// the story told with no call behind it.
import { spellEngineName, spellFactsFor, spellMechanicsFor } from "@/lib/content";
import { contentName } from "@/lib/content/names";
import { allSpellNames } from "@/lib/srd/spell-lists";
import { asTakenWillingly } from "@/lib/srd/unwilling-saves";
import type { Campaign } from "@/lib/db/campaigns";
import { saveDmTurn, type DmTurn } from "@/lib/db/dm-turns";
import type { CampaignMessage } from "@/lib/db/messages";
import { getSheetById } from "@/lib/db/sheets";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { commanderOf } from "@/lib/dm/companion-command";
import { castCarded, castRolled, companionRitualRequest, namedCreature, slotlessCastCall, type CastCreature } from "@/lib/dm/slotless-cast-logic";
import { storerHolding } from "@/lib/srd/spell-storing";
import type { SlotlessCast } from "@/lib/dm/narration-guard";
import { castAsked, readCastAsked } from "@/lib/dm/cast-asked";
import { aimedAt } from "@/lib/dm/cast-asked-logic";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import type { FightCall } from "@/lib/dm/fight-told";
import { spellAreaShape } from "@/lib/dm/aoe-shape";
import { textKey } from "@/lib/language/text-logic";
import type { EngineItemCall } from "@/lib/dm/item-claims-logic";
import type { TimeCall } from "@/lib/dm/time-told-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { getActiveEncounter, listEnemies } from "@/lib/db/encounters";
import { answerModelCall } from "@/lib/dm/turn-resolve";
import { linesOf, playerLinesSinceDm, turnCalls, type TurnContext } from "@/lib/dm/turn-context";

// Whether a save spell fills an area, by its row or its printed shape: an
// area is the model's to lay, never the server's to guess.
export function castFillsArea(campaign: Campaign, spell: string, mech: SpellMech | null): boolean {
  return Boolean(mech?.area) || ((mech?.resolution === "save" || mech?.resolution === "auto") && Boolean(spellAreaShape(spell, spellAuthorsFor(campaign))));
}

// Everyone a cast may be aimed at who the server keeps numbers for: the
// foes standing in the fight and the rest of the party, with the party's pets
// by name, whose hit points are on their owner's sheet.
export function castListed(context: TurnContext, casterId: string): { creatures: CastCreature[]; pets: string[]; names: string[] } {
  const encounter = getActiveEncounter(context.campaign.id);
  const creatures: CastCreature[] = [
    ...(encounter ? listEnemies(encounter.id).filter((enemy) => enemy.status === "alive").map((enemy) => ({ id: enemy.id, name: enemy.displayName, kind: "enemy" as const })) : []),
    ...context.sheets.filter((entry) => entry.id !== casterId).map((entry) => ({ id: entry.id, name: entry.name, kind: "ally" as const })),
  ];
  const pets = context.sheets.flatMap((entry) => (entry.pets ?? []).map((pet) => pet.name));
  return { creatures, pets, names: [...creatures.map((creature) => creature.name), ...pets] };
}

function soleRitualRequest(context: TurnContext, turn: DmTurn): CampaignMessage | null {
  const began = Date.parse(turn.createdAt);
  const lines = playerLinesSinceDm(context.campaign.id).filter((line) => Date.parse(line.createdAt) <= began);
  if (lines.length !== 1) return null;
  const [line] = lines;
  return line.intent || !line.characterId ? null : line;
}

export function ritualReadingHint(context: TurnContext, turn: DmTurn) {
  if (getActiveEncounter(context.campaign.id)) return undefined;
  const line = soleRitualRequest(context, turn);
  if (!line) return undefined;
  const authors = spellAuthorsFor(context.campaign);
  for (const original of context.sheets) {
    if (!original.isCompanion) continue;
    const sheet = getSheetById(original.id);
    const casting = sheet?.spellcasting;
    if (!sheet || !casting || sheet.summon) continue;
    const spells = new Set([...allSpellNames(casting), ...(casting.spellbook ?? [])]);
    for (const name of spells) {
      const ritual = namedSlotlessRitual(context, turn, sheet, name, authors, line);
      if (ritual) return { casterId: sheet.id, spell: ritual };
    }
  }
  return undefined;
}

function namedSlotlessRitual(context: TurnContext, turn: DmTurn, sheet: CharacterSheet, spell: string, authors: string[], line: CampaignMessage | null): string | null {
  const facts = spellFactsFor(spell, authors);
  if (
    !line?.characterId || !facts?.ritual || facts.homebrew || facts.range.kind !== "self" ||
    context.sheets.filter((entry) => textKey(entry.name) === textKey(sheet.name)).length !== 1 ||
    (facts.concentration && sheet.concentratingOn && textKey(sheet.concentratingOn) !== textKey(facts.name))
  ) return null;
  const commander = commanderOf(context.campaign, sheet);
  if (commander && context.sheetsById.get(line.characterId)?.userId !== commander) return null;
  const mech = spellMechanicsFor({ spell: facts.name, userIds: authors })?.mech;
  if (mech && mech.resolution !== "utility") return null;
  const names = [facts.name, ...facts.aliases, ...(["de", "fr", "es"] as const).map((locale) => contentName("spells", facts.name, locale))];
  if (!companionRitualRequest(line.content, sheet.name, names)) return null;
  const spellKeys = new Set(names.map(textKey));
  const tried = turnCalls(turn.conversation, []).some(({ args }) =>
    (args.characterId === sheet.id || args.casterId === sheet.id || args.casterCharacterId === sheet.id) &&
    typeof args.spell === "string" && spellKeys.has(textKey(args.spell)));
  return tried ? null : facts.name;
}

// The guard's caster for a spell the prose cast with nothing behind it
// (issue 570, narration-guard.ts castSlotless): when the caster's player
// asked for it in words this turn and those words fix the call, the server
// casts it now, through the same rails as a model's call, and the result
// joins the turn's conversation for the rewrite to narrate from. A spell
// that came on a card is the card's to settle (it went back if nothing
// carried it out), and an attack or a heal is never rolled for a player who
// rolls their own dice: it would wait on them as the turn closes.
export function castSlotlessFor(context: TurnContext, turn: DmTurn): (cast: { casterId: string; caster: string; spell: string }) => Promise<SlotlessCast | null> {
  const done = new Set<string>();
  return async (cast) => {
    const key = `${cast.casterId}:${textKey(cast.spell)}`;
    const sheet = getSheetById(cast.casterId);
    const lines = linesOf(context, turn, cast.casterId);
    if (done.has(key) || !sheet) return null;
    const authors = spellAuthorsFor(context.campaign);
    const mech = spellMechanicsFor({ spell: cast.spell, userIds: authors })?.mech ?? null;
    const encounter = getActiveEncounter(context.campaign.id);
    // A companion has no player lines of their own. Recover only the
    // requested, already narrated, self-utility ritual; never choose a
    // target, drop a different concentration, or retry a refused tool.
    const ritual = sheet.isCompanion && !encounter && !sheet.summon && (!mech || mech.resolution === "utility")
      ? namedSlotlessRitual(context, turn, sheet, cast.spell, authors, soleRitualRequest(context, turn))
      : null;
    const { creatures, pets, names } = castListed(context, sheet.id);
    if (!ritual && (castCarded(cast.spell, lines) || !(await castAsked(context.campaign, cast, lines, names)))) {
      return null;
    }
    // Held in a ring they carry, the server cannot tell the ring from their
    // own slots, and casting it here would spend a slot they may have meant
    // to keep (src/lib/dm/spell-storing.ts).
    if (storerHolding(sheet.equipment, cast.spell)) {
      return null;
    }
    done.add(key);
    // Healing or a buff that names nobody the server keeps, out of a fight, is
    // often for someone of the story (issue 1568: a dog with the rot): who, the
    // words are read for once. In a fight the target stays the model's.
    const named = namedCreature(lines, creatures, context.campaign.gameSettings.tableLanguage);
    const aimless = !ritual && !named && !encounter && (mech?.resolution === "heal" || (mech?.resolution === "buff" && mech.buff?.target !== "self"));
    const reading = aimless ? await readCastAsked(context.campaign, cast, lines, names) : null;
    const target = named ?? (reading?.casts ? aimedAt(reading.on, sheet, creatures, pets, context.campaign.gameSettings.tableLanguage) : null);
    const call = ritual
      ? { name: "use_spell_slot", args: { characterId: sheet.id, spell: ritual, ritual: true } }
      : slotlessCastCall((mech && target?.kind !== "enemy" && asTakenWillingly(spellEngineName(cast.spell, authors), mech)) || mech, sheet.id, cast.spell, target, castFillsArea(context.campaign, cast.spell, mech));
    if (!call || (castRolled(call.name) && call.name !== "cast_at_enemy" && sheet.userId && context.realDiceUserIds.has(sheet.userId))) {
      return { owed: true };
    }
    const id = `slotless_${turn.conversation.length}`;
    const rawArguments = JSON.stringify(call.args);
    turn.conversation.push({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: call.name, arguments: rawArguments } }] });
    const outcome = await answerModelCall(context, turn, { id, name: call.name, rawArguments, engine: true });
    turn.conversation.push({ role: "tool", tool_call_id: id, content: JSON.stringify(outcome) });
    saveDmTurn(turn);
    if (typeof outcome.error === "string") {
      return "refused" in outcome && outcome.refused ? { refused: outcome.error } : { owed: true };
    }
    return { rolled: castRolled(call.name), ...(ritual ? { ritual: true } : {}) };
  };
}

// One hand-off the engine carries out itself (issue 1097, item-claims.ts
// settleItemClaims): through the same rails as a model's call, and beside
// them in the turn's conversation, so a turn read again finds it recorded
// and a turn taken back takes it back too.
export async function runItemCall(context: TurnContext, turn: DmTurn, call: EngineItemCall | FightCall | TimeCall): Promise<Record<string, unknown>> {
  const id = `item_${turn.conversation.length}`;
  const rawArguments = JSON.stringify(call.args);
  turn.conversation.push({ role: "assistant", content: "", tool_calls: [{ id, type: "function", function: { name: call.name, arguments: rawArguments } }] });
  const outcome = await answerModelCall(context, turn, { id, name: call.name, rawArguments, engine: true });
  turn.conversation.push({ role: "tool", tool_call_id: id, content: JSON.stringify(outcome) });
  saveDmTurn(turn);
  return outcome as Record<string, unknown>;
}
