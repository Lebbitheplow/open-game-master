import type { FrTables } from "./fr-tables.ts";

// Keep the overlay on the display side of the boundary: stored names and
// mechanics always use the original ids and English names.
export type PrintedAbilityTranslations = Record<string, {
  sourceName: string;
  sourceDocument: string;
  // Exact public-pack identity for older records keyed by a rulebook page.
  // It is source metadata, not a translated or rewritten machine identifier.
  sourceSlug?: string;
  // Closed published refs which the real resolver stores while serving
  // this canonical source. They never rename an engine id or author copy.
  sourceAliases?: string[];
  abilities: Record<string, { name: string; desc: string }>;
  // Labels copied from the approved complete translation of this exact
  // parent definition. Only its engine-derived options may use them.
  optionNames?: Record<string, Record<string, string>>;
  // Original structured attack inputs of this exact published definition.
  // Used only to verify a display label against the engine's public facts.
  attackInputs?: Record<string, { attack_bonus?: number; damage_dice?: string; damage_bonus?: number }>;
  // Original layout or separated continuation of a reviewed full ability.
  // This parser witness never replaces a saved action or its prose.
  abilityInputs?: Record<string, { name: string; desc: string }>;
  // Exact native lair lines point into the same owner's existing complete
  // translation. No second copy of the translated rule is maintained.
  lairOptions?: Record<string, {
    source: "ability" | "description";
    key: string;
    block: number;
    item: number;
    sourceFormat?: "flat-list-separators";
  }>;
  legendary: Record<string, string>;
}>;
export type PublishedCreatureDescription = {
  sourceName: string;
  documentSlug: string;
  slug: string;
  english: string;
  russian: string;
  sourceRecovery?: {
    description: string | null;
    reader: string | null;
    additionalReaders?: string[];
    fields: Record<string, unknown>;
  };
};
export type PublishedClassSourceRepair = {
  sourceName: string;
  sourceSlug: string;
  documentSlug: string;
  features: Array<{ name: string; desc: string; levels: number[] }>;
  replacement: { name?: string; desc: string };
};
type PrintedSourceRequirement = {
  section: "traits" | "actions" | "bonus" | "reactions" | "legendary";
  fragment: {
    name: string;
    desc: string;
    engine: "runs" | "text";
    engineNormalized?: { desc: string; engine: "runs" | "text" };
  };
};
export type PrintedSourceRepair = {
  id: string;
  sourceName: string;
  sourceDocument: string;
  section: "traits" | "actions" | "bonus" | "reactions" | "legendary";
  fragments: { name: string; savedName?: string; savedNames?: string[]; desc: string; engine: "runs" | "text"; engineNormalized?: { desc: string; engine: "runs" | "text" } }[];
  completeSection?: true;
  requires?: PrintedSourceRequirement[];
  translation: { name: string; desc: string };
} & ({ mode?: "replace"; additionalTranslations?: { name: string; desc: string; engine: "runs" | "text" }[] } | {
  mode: "append";
  requires: PrintedSourceRequirement[];
});
export type RuTables = FrTables & {
  display: Record<string, string>;
  printedAbilities?: PrintedAbilityTranslations;
  printedSourceRepairs?: PrintedSourceRepair[];
  creatureDescriptions?: Record<string, PublishedCreatureDescription>;
  classSourceRepairs?: PublishedClassSourceRepair[];
  spellMaterials?: Record<string, { name: string; values: string[] }[]>;
};
const STORE = "__ogmRuTables";

export function installRuTables(tables: RuTables): void {
  (globalThis as typeof globalThis & { [STORE]?: RuTables })[STORE] = tables;
}

export function ruTables(): RuTables | null {
  return (globalThis as typeof globalThis & { [STORE]?: RuTables })[STORE] ?? null;
}
