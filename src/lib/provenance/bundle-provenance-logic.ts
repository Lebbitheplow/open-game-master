import { provenanceOf, readProvenance, type Provenance } from "./provenance-logic.ts";

// What a workshop bundle says of where its creatures and entries came from,
// for its preview: each one that carries a provenance, by kind and name.
// Pure; reads only the bundle's own arrays.

export type BundleProvenanceRow = { kind: string; name: string; provenance: Provenance };

export const BUNDLE_PROVENANCE_ROWS = 400;

export function bundleProvenance(bundle: {
  monsters: Array<{ name: string; provenance?: unknown }>;
  homebrew: Array<{ kind: string; name: string; data: Record<string, unknown> }>;
}): BundleProvenanceRow[] {
  const rows: BundleProvenanceRow[] = [];
  for (const monster of bundle.monsters) {
    const provenance = readProvenance(monster.provenance);
    if (provenance) rows.push({ kind: "monster", name: monster.name, provenance });
  }
  for (const entry of bundle.homebrew) {
    const provenance = provenanceOf(entry.data);
    if (provenance) rows.push({ kind: entry.kind, name: entry.name, provenance });
  }
  return rows.slice(0, BUNDLE_PROVENANCE_ROWS);
}
