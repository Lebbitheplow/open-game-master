import spellManifest from "@/lib/srd/manifest/spells.json";
import { spellFactsFor } from "@/lib/content";
import { materialComponents } from "@/lib/dm/cast-materials";
import { magicItemNamed } from "@/lib/srd/magic-items";
import { matchGear } from "@/lib/srd/adventuring-gear";
import { inferredComponentWorth, type PricedComponent } from "@/lib/srd/component-worth-logic";

// The priced components of every spell the content pack holds, read for a
// grant that names no worth (src/lib/srd/component-worth-logic.ts). A
// server without the pack has no component prices, so nothing is priced and
// the rule stays as strict as before.
function pricedComponents(): PricedComponent[] {
  // The Player's Handbook's spells, whose SRD 5.1 text prints the prices.
  const names = (spellManifest as { spells?: Array<{ n: string; b: string }> }).spells?.filter((spell) => spell.b === "phb").map((spell) => spell.n) ?? [];
  return names.flatMap((name) => {
    const facts = spellFactsFor(name);
    return materialComponents(facts).map((component) => ({ spell: facts?.name ?? name, what: component.what, gp: component.gp }));
  });
}

// The worth a grant of this item takes when the GM gave none: a catalogued
// magic item or piece of gear has its own price and is never priced here.
export function componentWorthFor(itemName: string): { gp: number; spells: string[] } | null {
  if (magicItemNamed(itemName) || matchGear(itemName)) {
    return null;
  }
  return inferredComponentWorth(itemName, pricedComponents());
}
