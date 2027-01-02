// A reply's calls with the spells that ride an ability check in front of the
// check they are for (check-cast-logic.ts): the rim turn.ts asks.

import { spellFactsFor, spellMechanicsFor } from "@/lib/content";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { spellNamesAt } from "@/lib/dm/cast-asked";
import { castMovesTo, castsForChecks, type CheckCaster, type OrderedCall } from "@/lib/dm/check-cast-logic";
import { aiPlaysSheet } from "@/lib/dm/companion-command";
import type { TurnCall } from "@/lib/dm/intent-logic";
import { resolveSheetRef, type ParsedToolCall } from "@/lib/dm/rolls";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { argsObject } from "@/lib/dm/turn-context";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { conditionEffectsFor } from "@/lib/srd/condition-effects";

const ROLLS_CHECKS: ReadonlySet<string> = new Set(["request_roll", "group_check", "social_check", "take_action", "scene_check"]);
const CASTS: ReadonlySet<string> = new Set(["cast_buff", "use_spell_slot"]);

// The condition a cantrip lays that the next ability check spends. Only one
// that costs nothing: a slot is never spent on a reading of words.
function checkRider(campaign: Campaign, spell: string): string | null {
  const authors = spellAuthorsFor(campaign);
  if (spellFactsFor(spell, authors)?.level !== 0) {
    return null;
  }
  const buff = spellMechanicsFor({ spell, userIds: authors })?.mech.buff;
  return buff && conditionEffectsFor(buff.condition)?.consumedBy === "check" ? buff.condition : null;
}

function castersOf(campaign: Campaign, sheets: readonly CharacterSheet[]): CheckCaster[] {
  return sheets.flatMap((sheet) => {
    const lists = sheet.spellcasting ? [sheet.spellcasting, ...(sheet.spellcasting.casters ?? [])] : [];
    const held = [...new Set(lists.flatMap((list) => list.cantrips ?? []))].filter((spell) => checkRider(campaign, spell));
    return held.length ? [{ id: sheet.id, name: sheet.name, ai: aiPlaysSheet(campaign, sheet), spells: held.map((spell) => ({ spell, names: spellNamesAt(campaign, spell) })) }] : [];
  });
}

// `linesOf`: what each hero's player typed this turn. `made`: the turn's calls
// so far, with their answers. `added`: the calls the model did not send, which
// its echoed message must hold for their answers to have a call.
export function castsBeforeChecks(
  campaign: Campaign,
  calls: readonly ParsedToolCall[],
  table: { sheets: CharacterSheet[]; sheetsById: Map<string, CharacterSheet>; linesOf: (characterId: string) => readonly string[]; made: readonly TurnCall[]; callIndex: number },
): { calls: ParsedToolCall[]; added: ParsedToolCall[] } {
  const { sheets, sheetsById } = table;
  const asSent = { calls: [...calls], added: [] };
  const fight = getActiveEncounter(campaign.id);
  // In a fight a casting is somebody's action, and its order is the turn's.
  if ((fight && fight.kind !== "scene") || !calls.some((call) => ROLLS_CHECKS.has(call.name))) {
    return asSent;
  }
  const casters = castersOf(campaign, sheets);
  if (!casters.length) {
    return asSent;
  }
  const idOf = (ref: unknown) => (typeof ref === "string" ? resolveSheetRef(ref, sheets, sheetsById)?.id : undefined);
  const idsOf = (refs: unknown) => (Array.isArray(refs) ? refs.flatMap((ref) => idOf(ref) ?? []) : []);
  const spellOf = (args: Record<string, unknown>, casterId: string | undefined) =>
    casters.find((caster) => caster.id === casterId)?.spells.find((entry) => entry.names.some((name) => textKey(name) === textKey(String(args.spell ?? ""))))?.spell;
  const read = (call: ParsedToolCall): OrderedCall => {
    const args = argsObject(call.rawArguments);
    const who = idOf(args.characterId);
    if (ROLLS_CHECKS.has(call.name)) {
      const kind = String(args.kind ?? "");
      if (args.petName || (call.name === "request_roll" && kind !== "skill_check" && kind !== "ability_check")) {
        return {};
      }
      const group = idsOf(args.characterIds);
      return { rolls: who ? [who] : group.length ? group : call.name === "group_check" ? sheets.map((sheet) => sheet.id) : [] };
    }
    const spell = CASTS.has(call.name) && !args.onNpc ? spellOf(args, who) : undefined;
    const targets = idsOf(args.targetCharacterIds);
    return who && spell ? { cast: { casterId: who, spell, targetIds: targets.length ? targets : [who] } } : {};
  };
  let ordered = [...calls];
  const added: ParsedToolCall[] = [];
  const checking = new Set(ordered.flatMap((call) => read(call).rolls ?? []));
  const lines = sheets.flatMap((sheet) => table.linesOf(sheet.id).map((content) => ({ characterId: sheet.id, content })));
  for (const due of castsForChecks({ lines, casters, party: sheets, checking, language: campaign.gameSettings.tableLanguage })) {
    const same = (cast: OrderedCall["cast"]) => cast?.casterId === due.casterId && cast.spell === due.spell;
    // Cast this turn already, or ruled against: a call the engine only sent
    // back to be made again settled nothing.
    const settled = table.made.some((call) => call.result?.retry !== true && CASTS.has(call.name) && same(read({ name: call.name, rawArguments: JSON.stringify(call.args) }).cast));
    const rider = checkRider(campaign, due.spell);
    if (settled || !rider || getSheetById(due.targetId)?.conditions.some((name) => textKey(name) === textKey(rider))) {
      continue;
    }
    const check = ordered.findIndex((call) => read(call).rolls?.includes(due.targetId));
    const sent = ordered.findIndex((call) => same(read(call).cast));
    if (sent >= 0 && sent < check && ordered[sent].name === "cast_buff") {
      continue;
    }
    const cast: ParsedToolCall = {
      id: sent >= 0 ? ordered[sent].id : `asked-cast-${table.callIndex}-${added.length}`,
      name: "cast_buff",
      rawArguments: JSON.stringify({ characterId: due.casterId, spell: due.spell, targetCharacterIds: [due.targetId], reason: "asked for before the check" }),
    };
    if (sent < 0) {
      added.push(cast);
    }
    const rest = ordered.filter((_, at) => at !== sent);
    const before = rest.findIndex((call) => read(call).rolls?.includes(due.targetId));
    ordered = [...rest.slice(0, before), cast, ...rest.slice(before)];
  }
  // One the words say nothing plain of, sent after the check it is for.
  for (let at = 0; at < ordered.length; at += 1) {
    const to = ordered[at].name === "cast_buff" ? castMovesTo(ordered.map(read), at) : null;
    if (to !== null) {
      const [cast] = ordered.splice(at, 1);
      ordered.splice(to, 0, cast);
    }
  }
  return { calls: ordered, added };
}
