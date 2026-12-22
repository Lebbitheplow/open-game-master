import { clamp, num, text, type Raw } from "@/lib/homebrew/coerce";

// What making something by downtime asks (SRD 5.1, Crafting, extended to
// the table's own recipes): coin paid when the work starts, the materials
// named, the days of work, the tools a crafter must be proficient with, and
// the character level the work needs. A workshop magic item's recipe
// (item-data.ts `recipe`) and an enhancement's cost (enhancement-data.ts)
// are both this shape, read by src/lib/dm/lifestyle.ts. Pure.

export type CraftCost = {
  gp?: number;
  materials?: string;
  days?: number;
  tool?: string;
  minLevel?: number;
};

export const CRAFT_LIMITS = { gpMax: 1_000_000, daysMax: 365, materialsMax: 200, toolMax: 60 } as const;

// The cost as stored, or null when it says nothing a crafter must meet.
export function checkCraftCost(raw: unknown): CraftCost | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Raw;
  const out: CraftCost = {};
  const gp = num(source.gp);
  if (gp !== null && gp > 0) out.gp = Math.min(CRAFT_LIMITS.gpMax, Math.round(gp));
  const materials = text(source.materials, CRAFT_LIMITS.materialsMax);
  if (materials) out.materials = materials;
  const days = num(source.days);
  if (days !== null && days > 0) out.days = Math.min(CRAFT_LIMITS.daysMax, Math.round(days));
  const tool = text(source.tool, CRAFT_LIMITS.toolMax);
  if (tool) out.tool = tool;
  const level = num(source.minLevel);
  if (level !== null && level > 1) out.minLevel = clamp(level, 1, 20, 1);
  return Object.keys(out).length ? out : null;
}

// "250 gp, 10 days with smith's tools, from level 5; a drake's heartstone".
export function describeCraftCost(cost: CraftCost): string {
  const parts = [
    cost.gp ? `${cost.gp} gp` : "",
    cost.days ? `${cost.days} day${cost.days === 1 ? "" : "s"}${cost.tool ? ` with ${cost.tool}` : ""}` : cost.tool ? `with ${cost.tool}` : "",
    cost.minLevel ? `from level ${cost.minLevel}` : "",
  ].filter(Boolean);
  return [parts.join(", "), cost.materials ?? ""].filter(Boolean).join("; ");
}

// The days a piece of work takes: the author's, else one, so a recipe with
// only a price is still finished by a day's work.
export const craftDays = (cost: CraftCost | null | undefined): number => Math.max(1, cost?.days ?? 1);
