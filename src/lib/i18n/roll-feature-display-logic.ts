import { registeredClassFeatureName } from "@/lib/content/names";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { RollTranslator } from "@/lib/roll-words";

// Active sheets carry the feature's granting class. A departed portrait row
// does not, and must not acquire a class just because its caption matches.
export type RollFeatureSheet = Pick<CharacterSheet, "id" | "class"> & Partial<Pick<CharacterSheet, "features" | "classes">>;

export function withRollFeatureNames<T extends RollTranslator>(t: T, sheets: readonly RollFeatureSheet[], rollerId?: string | null): T {
  if (t.locale !== "ru") return t;
  return Object.assign((key: string, vars?: Record<string, string | number>) => t(key, vars), t, {
    featureName(name: string, owner?: Parameters<NonNullable<RollTranslator["featureName"]>>[1]): string {
      // An explicit source wins over the roller, even when it is unknown.
      // Names alone cannot identify a sheet: two people may share one.
      const id = owner ? (owner.kind === "sheet" ? owner.id : undefined) : rollerId;
      const sheet = id ? sheets.find(candidate => candidate.id === id) : undefined;
      if (!sheet?.features) return name;
      const matches = sheet.features.filter(feature => feature.name === name);
      if (!matches.length || matches.some(feature => feature.source !== "class")) return name;
      const labels = new Set(matches.map(feature => {
        const classId = feature.classId ?? sheet.class;
        // A multiclass grant must belong to a class this sheet actually has.
        if (classId !== sheet.class && !sheet.classes?.some(entry => entry.id === classId)) return name;
        return registeredClassFeatureName(classId, name, "ru") ?? name;
      }));
      return labels.size === 1 ? [...labels][0] : name;
    },
  }) as T;
}
