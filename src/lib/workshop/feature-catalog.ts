import { subclassFeatureDescription, subclassMayCast, subclassNamesFor, subclassTableFor } from "@/lib/srd/features";
import { effectsFor } from "@/lib/srd/feature-effects";
import { authoredFeatureTags, heldAuthored } from "@/lib/srd/authored-effects";
import { optionLabelsOpenedBy } from "@/lib/srd/options";
import { isThirdCasterFeature } from "@/lib/srd/third-caster";
import { searchNamed, textKey } from "@/lib/language/text-logic";
import { populateResources } from "@/lib/srd/class-resources";

// Every subclass feature the bundled tables carry, for the workshop's
// subclass editor to borrow from: a DM building "Oath of Ash" picks the
// Champion's Improved Critical or the Oath of Vengeance's Vow of Enmity
// instead of retyping it, and the row keeps the name the engines key their
// effects by. Pure; the editor runs it in the browser.

export const FEATURE_CLASSES = [
  "barbarian", "bard", "cleric", "druid", "fighter", "monk",
  "paladin", "ranger", "rogue", "sorcerer", "warlock", "wizard",
] as const;

export type CatalogFeature = {
  reading?: { name?: string; text?: string };
  classId: string;
  subclass: string;
  level: number;
  name: string;
  text: string;
  // On a row the server found (src/lib/workshop/feature-rows.ts): its own
  // key, its class by name, and where it is from.
  slug?: string;
  className?: string;
  source?: "bundled" | "open5e" | "homebrew";
  document?: string;
};

let cached: CatalogFeature[] | null = null;

export function subclassFeatureCatalog(): CatalogFeature[] {
  if (cached) {
    return cached;
  }
  const out: CatalogFeature[] = [];
  for (const classId of FEATURE_CLASSES) {
    for (const subclass of subclassNamesFor(classId)) {
      const table = subclassTableFor(classId, subclass);
      for (const [level, names] of Object.entries(table?.levels ?? {})) {
        for (const name of names) {
          out.push({
            classId,
            subclass,
            level: Number(level),
            name,
            text: subclassFeatureDescription(classId, subclass, name) ?? "",
          });
        }
      }
    }
  }
  cached = out;
  return out;
}

// What a borrow box's words find in a catalog, the nearest first: a feature
// by its name, by its subclass's, or by class, subclass and feature typed
// together ("paladin aura"). Every find and not the first rows of them, since
// the list scrolls: cut to twenty-four in table order, "oath" was three
// oaths' features and never the other six's.
export function featuresMatching<T extends CatalogFeature>(all: T[], query: string): T[] {
  if (textKey(query).length < 2) {
    return [];
  }
  return searchNamed(all, query, (entry) =>
    [entry.name, entry.subclass, [entry.className ?? entry.classId, entry.subclass, entry.name].filter(Boolean).join(" ")].filter(Boolean),
  );
}

// Whether a feature of this name, held by a character of this class, is one
// the engines run rather than one the DM reads: a rider, a defence, a spend
// or a reaction somewhere in feature-effects.ts or the authored layer.
export function engineRunsFeature(classId: string, name: string): string | null {
  // An Eldritch Knight's or Arcane Trickster's Spellcasting gives a fighter
  // or rogue subclass their slots and spells known (src/lib/srd/
  // subclass-tables.ts castingProfileOf); a feature that opens a pick-list
  // (Combat Superiority's maneuvers) opens it.
  if (isThirdCasterFeature(name) && subclassMayCast(classId)) {
    return "[spell slots]";
  }
  const picks = optionLabelsOpenedBy(classId, name);
  if (picks.length) {
    return `[opens ${picks.join(", ")} picks]`;
  }
  // As a subclass grants it: from this class, so a feature borrowed from
  // another class's subclass reads as the engines run it there.
  const sheet = { class: classId, level: 20, features: [{ name, classId, source: "class" }] };
  const tag = authoredFeatureTags(sheet).get(name);
  if (tag) {
    return tag;
  }
  // A narrated row is the DM's to hold, so only a row with a hook counts.
  if (heldAuthored(sheet).some(({ entry }) => entry.effects?.length || entry.spends?.length || entry.reactions?.length || entry.counter || entry.heldBy)) {
    return "[server]";
  }
  if (effectsFor({ class: classId, features: [{ name }] }).length) {
    return "[server]";
  }
  // A feature with uses the engine counts (Action Surge, Rage, Second Wind,
  // Ki): its counter is on the sheet and its card in the Hand, though no
  // rider or defence names it, so the row said nothing of it.
  const counted = populateResources([{ name, classId, source: "class" }], 20, {}, undefined);
  return Object.keys(counted).length ? "[uses counted]" : null;
}
