import type { Campaign } from "@/lib/db/campaigns";
import { listHomebrew, tableAuthors, tableItemEntry, type HomebrewEntry } from "@/lib/db/homebrew";
import { getSheetById } from "@/lib/db/sheets";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { layEnhancement, layProblem, tableEnhancementNamed, tableEnhancements, type Enhancement } from "@/lib/dm/enhance-item";
import { ENHANCE_TARGET_WORDS } from "@/lib/homebrew/enhancement-data";
import { grantItemMath } from "@/lib/dm/mutation-math";
import type { DowntimeProgress } from "@/lib/dm/between-state";
import type { ToolError } from "@/lib/dm/tool-errors";
import { checkCraftCost, craftDays, describeCraftCost, type CraftCost } from "@/lib/homebrew/craft-cost";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { formatCopper, formatPrice } from "@/lib/srd/currency";

// Downtime work from the table's own recipes (the living world build-out,
// Dec 2026): a workshop item with a recipe (item-data.ts `recipe`), which is
// what lets a magic item be crafted at all (SRD 5.1 Crafting makes
// nonmagical objects only), and an enhancement laid on a carried item or the
// body (enhancement-data.ts). Both are the downtime tool's crafting
// activity: `item` names the recipe or the enhancement, `subject` the
// carried item an enhancement goes on. The coin is paid when the work
// starts, each crafter adds a day of work a day, and the work is held on the
// clock with the rest of the character's downtime (between-state.ts).

export type Work =
  | { kind: "item"; entry: HomebrewEntry; cost: CraftCost }
  | { kind: "enhancement"; held: Enhancement; cost: CraftCost };

// The recipe or enhancement `item` names at this table, or null.
export function tableWork(campaignId: string, item: string | undefined): Work | null {
  const name = item?.trim();
  if (!name) return null;
  const entry = tableItemEntry(campaignId, name);
  const recipe = entry ? checkCraftCost(entry.data.recipe) : null;
  if (entry && recipe) return { kind: "item", entry, cost: recipe };
  const held = tableEnhancementNamed(campaignId, name);
  return held ? { kind: "enhancement", held, cost: held.def.cost ?? {} } : null;
}

const workName = (work: Work) => (work.kind === "item" ? work.entry.name : work.held.entry.name);
const purse = (sheet: Pick<CharacterSheet, "gold" | "copper">) => sheet.gold * 100 + (sheet.copper ?? 0);
const proficient = (sheet: CharacterSheet, tool: string) => (sheet.proficiencies.tools ?? []).some((entry) => textKey(entry) === textKey(tool));

// Why this work cannot be done, before any time passes.
export function workProblem(
  campaign: Campaign,
  sheet: CharacterSheet,
  work: Work,
  entry: { subject?: string; helperIds?: string[] },
  progress: DowntimeProgress["crafting"],
): ToolError | null {
  const name = workName(work);
  const { cost } = work;
  if (cost.minLevel && sheet.level < cost.minLevel) {
    return { error: `${name} asks a crafter of level ${cost.minLevel}; ${sheet.name} is level ${sheet.level}.`, refused: "rules" };
  }
  if (cost.tool) {
    for (const id of [sheet.id, ...(entry.helperIds ?? [])]) {
      const crafter = id === sheet.id ? sheet : getSheetById(id);
      if (!crafter || crafter.campaignId !== campaign.id) {
        return { error: `Unknown helper ${id}; use characterIds from GAME STATE.`, retry: true };
      }
      if (!proficient(crafter, cost.tool)) {
        return { error: `${name} is made with ${cost.tool}, and ${crafter.name} is not proficient with them. Their tools: ${(crafter.proficiencies.tools ?? []).join(", ") || "none"}.`, refused: "rules" };
      }
    }
  }
  if (work.kind === "enhancement") {
    const problem = layProblem(campaign.id, sheet, work.held, { name: entry.subject });
    if (problem) return problem;
  }
  const starting = !progress?.recipe || textKey(progress.item) !== textKey(name) || textKey(progress.recipe.on ?? "") !== textKey(entry.subject ?? "");
  const gp = (cost.gp ?? 0) * 100;
  if (starting && purse(sheet) < gp) {
    return { error: `${sheet.name} needs ${formatPrice(gp)} to start ${name} (${describeCraftCost(cost)}), and has ${formatCopper(purse(sheet))}.`, refused: "rules" };
  }
  return null;
}

// `days` of the work: the coin at the start, the days, and the item or the
// enhancement when it is done. Returns the lines and the progress to keep.
export function spendWork(
  campaign: Campaign,
  sheet: CharacterSheet,
  work: Work,
  entry: { subject?: string; helperIds?: string[] },
  progress: DowntimeProgress["crafting"],
  days: number,
): { lines: string[]; crafting: DowntimeProgress["crafting"] | null } {
  const name = workName(work);
  const lines: string[] = [];
  const on = work.kind === "enhancement" && !work.held.def.appliesTo.includes("body") ? entry.subject?.trim() : undefined;
  let held = progress;
  const same = held?.recipe && textKey(held.item) === textKey(name) && textKey(held.recipe.on ?? "") === textKey(on ?? "");
  if (!same) {
    if (held) lines.push(`${sheet.name} sets aside the unfinished ${held.item}; what it took is spent.`);
    const gp = (work.cost.gp ?? 0) * 100;
    if (gp > 0) {
      const paid = Math.max(0, purse(sheet) - gp);
      patchSheetAudited(campaign.id, sheet.id, { gold: Math.floor(paid / 100), copper: paid % 100 }, {
        kind: "modify_gold",
        reason: `${formatPrice(gp)} for ${name}`,
        delta: { delta: -gp / 100, gold: Math.floor(paid / 100) },
      });
      lines.push(`${sheet.name} pays ${formatPrice(gp)} to begin ${name}${work.cost.materials ? ` (${work.cost.materials})` : ""}.`);
    }
    held = {
      item: name,
      valueCp: 0,
      progressCp: 0,
      tool: work.cost.tool ?? "",
      recipe: { kind: work.kind, id: work.kind === "item" ? work.entry.id : work.held.entry.id, days: craftDays(work.cost), done: 0, ...(on ? { on } : {}) },
    };
  }
  const recipe = held!.recipe!;
  const crafters = 1 + (entry.helperIds ?? []).length;
  const done = Math.min(recipe.days, recipe.done + crafters * days);
  if (done < recipe.days) {
    lines.push(`${sheet.name} works on ${name}${on ? ` for ${on}` : ""}: ${done} of ${recipe.days} days done.`);
    return { lines, crafting: { ...held!, recipe: { ...recipe, done } } };
  }
  if (work.kind === "item") {
    const fresh = getSheetById(sheet.id) ?? sheet;
    patchSheetAudited(campaign.id, fresh.id, { equipment: grantItemMath(fresh.equipment, name, 1).equipment }, {
      kind: "grant_item",
      reason: "finished crafting it from its recipe",
      delta: { name, qty: 1 },
    });
    lines.push(`${sheet.name} finishes ${name}; it is in their pack.`);
  } else {
    const laid = layEnhancement(campaign, sheet.id, work.held, { name: on }, { reason: "finished by downtime" });
    lines.push("error" in laid ? `${sheet.name} finishes ${name}, but it cannot be laid: ${laid.error}` : laid.line);
  }
  return { lines, crafting: null };
}

// The GAME STATE line naming what the table's workshop lets downtime make,
// or "" when it has nothing: a recipe with its cost, an enhancement with
// what it goes on. Kept short; the server holds every number.
export function tableWorkLine(campaignId: string): string {
  const recipes = tableAuthors(campaignId)
    .flatMap((author) => listHomebrew(author, "item"))
    .flatMap((entry) => {
      const cost = checkCraftCost(entry.data.recipe);
      return cost ? [`${entry.name} (${describeCraftCost(cost).slice(0, 80)})`] : [];
    })
    .slice(0, 8);
  const enhancements = tableEnhancements(campaignId)
    .map(({ entry, def }) => `${entry.name} (${def.noun}, on ${def.appliesTo.map((target) => (target === "body" ? "the body" : ENHANCE_TARGET_WORDS[target])).join(" or ")}${def.cost ? `; ${describeCraftCost(def.cost).slice(0, 60)}` : ""})`)
    .slice(0, 8);
  if (!recipes.length && !enhancements.length) return "";
  return [
    "This table's own downtime work (downtime activity crafting with item set to the name; the server holds the cost):",
    recipes.length ? `- Recipes: ${recipes.join("; ")}` : "",
    enhancements.length ? `- Enhancements, with subject set to the carried item it goes on: ${enhancements.join("; ")}` : "",
  ].filter(Boolean).join("\n");
}
