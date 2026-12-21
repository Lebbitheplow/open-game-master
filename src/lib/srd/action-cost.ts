import type { CharacterSheet } from "@/lib/schemas/sheet";
import { textKey } from "@/lib/language/text-logic";
import { chargeRuleOf, chargesLeft } from "@/lib/srd/item-charge-rules";
import { sheetResourceDef } from "@/lib/srd/class-resources";
import { workshopUseId, workshopUseIdOnSheet, workshopUseOf } from "@/lib/srd/workshop-uses";
import type { HeldAction } from "@/lib/srd/workshop-actions";

// What a held workshop action costs this character now
// (src/lib/srd/feature-actions.ts ActionCost), read off the sheet: the
// Hand's card shows it and greys when it is short, and the cast guard
// (src/lib/dm/feature-action-cast.ts) spends it, from this one reading.
// Pure and client-safe.

export type ActionPrice =
  | { kind: "none" }
  // Uses or points from a counter on the sheet.
  | { kind: "counter"; id: string; name: string; need: number; left: number; max: number }
  // An item's charge.
  | { kind: "charges"; item: string; left: number; max: number | null }
  // A spell slot of this level or higher.
  | { kind: "slot"; level: number };

export function actionPrice(sheet: CharacterSheet, held: HeldAction): ActionPrice | { error: string } {
  const { action } = held;
  const cost = action.cost;
  switch (cost.kind) {
    case "none":
      return { kind: "none" };
    case "slot":
      return { kind: "slot", level: cost.level };
    case "points": {
      const state = sheet.resources?.[cost.resource];
      const name = sheetResourceDef(cost.resource, sheet)?.displayName ?? cost.resource.replace(/_/g, " ");
      if (!state) return { error: `${action.name} spends ${name}, and ${sheet.name} has none.` };
      return { kind: "counter", id: cost.resource, name, need: cost.amount, left: state.max - state.used, max: state.max };
    }
    case "use": {
      if (held.item) {
        const row = (sheet.equipment ?? []).find((entry) => textKey(entry.name) === textKey(held.source));
        const rule = row ? chargeRuleOf(row) : null;
        if (!row || !rule) return { error: `${action.name} spends a charge of ${held.source}, which holds none.` };
        return { kind: "charges", item: row.name, left: chargesLeft(row, rule), max: typeof rule.max === "number" ? rule.max : null };
      }
      // The server reads the feature's uses from the table; the browser, which
      // has no such table, finds the counter by the tag its id carries.
      const found = workshopUseOf(sheet, held.source, held.owner?.kind === "feat");
      const id = (found ? workshopUseId(found.name, found.use) : null) ?? workshopUseIdOnSheet(sheet.resources, held.source);
      const state = id ? sheet.resources?.[id] : undefined;
      if (!id || !state) return { error: `${action.name} spends a use of ${held.source}, which has no uses on ${sheet.name}'s sheet.` };
      return { kind: "counter", id, name: held.source, need: 1, left: state.max - state.used, max: state.max };
    }
  }
}

// Why the price cannot be paid now, or null. A slot is the cast guard's to
// judge (cast-rules.ts slotPlan), which names the free ones.
export function actionPriceShort(sheet: CharacterSheet, held: HeldAction, price: ActionPrice): string | null {
  if (price.kind === "counter" && price.left < price.need) {
    return `${sheet.name} has ${price.left}/${price.max} ${price.name} left, and ${held.action.name} spends ${price.need}. Nothing was spent.`;
  }
  if (price.kind === "charges" && price.left < 1) {
    return `${price.item} has no charges left for ${held.action.name}. Nothing was spent.`;
  }
  return null;
}

// The workshop counters a held action spends one use of: their own card would
// say "the GM reads its words" for uses the action cards already spend
// (src/lib/battlemap/hand-spells.ts featureCards leaves them out).
export function countersSpentByActions(sheet: CharacterSheet, held: readonly HeldAction[]): Set<string> {
  const out = new Set<string>();
  for (const entry of held) {
    if (entry.action.cost.kind !== "use" || entry.item) continue;
    const price = actionPrice(sheet, entry);
    if ("kind" in price && price.kind === "counter") out.add(price.id);
  }
  return out;
}
