// What a name a tool was sent is on a character's sheet: a spell they hold, a
// feature with uses they have, an item they carry. A small GM model sends the
// right name to the wrong tool (a potion's name as heal's reason, Lay on
// Hands as a spell, a scroll's spell to use_spell_slot), and the tool that
// got it could only say what the name is not: "No spell called Lay on Hands
// is known", or nothing at all while heal rolled the potion's dice for free.
// With this the answer says what the name is and which tool takes it (audit
// of 2026-12-06, B6).
//
// Pure: sheets and words in, the answer out (scripts/test-wrong-tool-routing.mjs).

import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { heldUnlimitedState, sheetCounter, sheetResourceDef, type ResourceDef } from "@/lib/srd/class-resources";
import { isNamed } from "@/lib/srd/feature-names";
import { rowName } from "@/lib/srd/item-row";
import { healsOf } from "@/lib/srd/item-tags";
import { scrollHolding } from "@/lib/dm/learn-rules";
import { containsPhrase } from "@/lib/language/text-logic";
import type { ToolError } from "@/lib/dm/tool-errors";

type Holder = Pick<CharacterSheet, "name" | "level" | "class" | "features" | "equipment"> & {
  id?: string;
  classes?: CharacterSheet["classes"];
  feats?: CharacterSheet["feats"];
  resources?: CharacterSheet["resources"];
  spellcasting?: CharacterSheet["spellcasting"];
};

export type SheetCounter = { id: string; name: string; variant?: string };

const HEALS: ReadonlySet<ResourceDef["effect"]["kind"]> = new Set(["heal_self", "heal_pool", "heal_dice_pool", "heal_target"]);

function holdsCounter(sheet: Holder, def: ResourceDef): boolean {
  return Boolean(sheet.resources?.[def.id]) || heldUnlimitedState(def, sheet) !== null;
}

// The feature with uses this name is on the sheet: by the counter's own name
// or id ("Lay on Hands", "second_wind"), or by the choice of a family the
// sheet holds ("Turn Undead" for "Channel Divinity: Turn Undead"), which
// use_resource takes as its variant.
export function counterNamed(sheet: Holder, name: string): SheetCounter | null {
  const own = sheetCounter(name, sheet);
  if (own && holdsCounter(sheet, own)) {
    return { id: own.id, name: own.displayName };
  }
  for (const feature of sheet.features ?? []) {
    if (!isNamed(feature.name, name)) {
      continue;
    }
    const family = sheetCounter(feature.name, sheet);
    if (family && holdsCounter(sheet, family)) {
      return { id: family.id, name: feature.name, variant: name.trim() };
    }
  }
  return null;
}

// A spell name sent to a cast tool by a character who does not hold it as a
// spell: the feature it is, or the scroll of it they carry, with the tool
// that takes each. Null when it is neither, and the cast tool's own refusal
// stands.
export function castElsewhere(sheet: Holder, spell: string, known: string | null): ToolError | null {
  const scroll = scrollHolding(sheet.equipment ?? [], known ?? spell);
  if (scroll) {
    return {
      error: `${sheet.name} has not prepared ${known ?? spell} but carries ${scroll.name}: read it first with use_item (item "${scroll.name}"), then cast ${known ?? spell} with this tool. Nothing was spent.`,
      retry: true,
    };
  }
  const counter = counterNamed(sheet, spell);
  return counter
    ? {
        error: `${counter.name} is ${sheet.name}'s class feature, not a spell: call use_resource with resource "${counter.id}"${counter.variant ? ` and variant "${counter.variant}"` : ""}. Nothing was spent.`,
        retry: true,
      }
    : null;
}

export type HealSource =
  | { kind: "item"; holder: Holder; item: string }
  | { kind: "resource"; holder: Holder; id: string; name: string; pool: boolean }
  | { kind: "spell"; holder: Holder; spell: string };

const saidHolds = (said: readonly string[], ...names: Array<string | undefined>) =>
  names.some((name) => Boolean(name) && said.some((words) => containsPhrase(words, name as string)));

// What the table's language calls a spell or an item the sheet names in
// English (content/names.ts contentName); the name as it is where it has none.
type LocalName = (kind: "spells" | "items", name: string) => string;

function healingItem(sheet: Holder, said: readonly string[], local: LocalName): EquipmentItem | null {
  return sheet.equipment.find((item) => item.qty > 0 && healsOf(item) !== null && saidHolds(said, item.name, item.srdName, local("items", rowName(item)))) ?? null;
}

function healingCounter(sheet: Holder, said: readonly string[]): ResourceDef | null {
  for (const id of Object.keys(sheet.resources ?? {})) {
    const def = sheetResourceDef(id, sheet);
    if (def && HEALS.has(def.effect.kind) && saidHolds(said, def.displayName, ...def.match)) {
      return def;
    }
  }
  return null;
}

function healingSpellHeld(sheet: Holder, said: readonly string[], heals: (spell: string) => boolean, local: LocalName): string | null {
  const casting = sheet.spellcasting;
  const held = casting ? [casting, ...(casting.casters ?? [])].flatMap((entry) => [...(entry.cantrips ?? []), ...entry.known, ...entry.prepared]) : [];
  return held.find((spell) => saidHolds(said, spell, local("spells", spell)) && heals(spell)) ?? null;
}

// What the words sent with a heal (its reason, a spell field naming no
// spell) name among the party's own: a healing item one of them carries, a
// healing feature one of them has, a healing spell one of them holds. The
// sheets come whoever heals first, then the one healed, then the rest. Null
// when the words name none of them: the dice are then the GM's own ruling (a
// healing spring), which heal rolls as before.
export function healSourceNamed(said: readonly string[], sheets: readonly Holder[], healingSpell: (spell: string) => boolean, local: LocalName = (_kind, name) => name): HealSource | null {
  for (const holder of sheets) {
    const item = healingItem(holder, said, local);
    if (item) {
      return { kind: "item", holder, item: item.name };
    }
  }
  for (const holder of sheets) {
    const def = healingCounter(holder, said);
    if (def) {
      return { kind: "resource", holder, id: def.id, name: def.displayName, pool: def.effect.kind === "heal_pool" || def.effect.kind === "heal_dice_pool" };
    }
  }
  for (const holder of sheets) {
    const spell = healingSpellHeld(holder, said, healingSpell, local);
    if (spell) {
      return { kind: "spell", holder, spell };
    }
  }
  return null;
}

// The retry a heal gets for healing that is an item's, a feature's or a
// spell's: the tool that spends it, with the arguments to send. A target of
// `npc` is someone with no sheet, by the name the call gave: told only to
// send dice, a model healing a wounded traveller with Lay on Hands sent
// "10" as dice, was refused again, and left them bleeding (issue 1681).
export function healElsewhere(source: HealSource, target: { id: string } | { npc: string }, amount?: number): ToolError {
  const who = `characterId "${source.holder.id ?? source.holder.name}"`;
  const onto = "npc" in target ? `, targetCharacterId "${target.npc}"` : source.holder.id === target.id ? "" : `, targetCharacterId "${target.id}"`;
  switch (source.kind) {
    case "item":
      if ("npc" in target) {
        return { error: `${source.holder.name} carries ${source.item}, and ${target.npc} has no sheet: call remove_item with ${who} and item "${source.item}" to use it up, then tell what it does for ${target.npc}, with no figure. Nothing was used yet.`, retry: true };
      }
      return { error: `${source.holder.name} carries ${source.item}, and its healing comes from using it up: call use_item with ${who}, item "${source.item}"${onto}. Nothing was healed.`, retry: true };
    case "resource":
      return {
        error: `${source.name} is ${source.holder.name}'s own feature, and its healing comes from spending it: call use_resource with ${who}, resource "${source.id}"${onto}${source.pool && amount ? `, amount ${amount}` : ""}. Nothing was healed.`,
        retry: true,
      };
    case "spell":
      if ("npc" in target) {
        return { error: `${source.spell} is a spell ${source.holder.name} holds, and ${target.npc} has no sheet: call use_spell_slot with ${who}, spell "${source.spell}", onNpc "${target.npc}". Nothing was healed.`, retry: true };
      }
      return {
        error: `${source.spell} is a spell ${source.holder.name} holds: call heal with spell "${source.spell}" and casterId "${source.holder.id ?? source.holder.name}", no dice or amount, and the server spends the slot and rolls it. Nothing was healed.`,
        retry: true,
      };
  }
}
