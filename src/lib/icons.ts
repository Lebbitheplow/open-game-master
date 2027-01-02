// Complete icon resolver for sheets, lists and catalog checks. GameIcon
// loads this module only for named abilities. Ordinary assets and dealt
// cards already have their file keys and go straight to icon-files.ts.
import table from "@/lib/battlemap/ability-glyph-table.json";
import { glyphKey, type CardGlyph } from "@/lib/battlemap/spell-glyph-logic";
import { listedAbilityGlyph } from "@/lib/battlemap/ability-glyphs";
import { spellGlyphIcon } from "@/lib/battlemap/spell-glyph-table";
import * as files from "@/lib/icon-files";

export { iconSlug, isPainted, type IconKind, type IconRef } from "@/lib/icon-files";

const otherEffects = new Map<string, CardGlyph>();
for (const glyph of Object.keys(table) as Array<keyof typeof table>) {
  for (const name of table[glyph]) otherEffects.set(name, glyph);
}

export function resolvedIcon(icon: files.IconRef): files.IconRef {
  if (!files.needsEffect(icon)) return icon;
  if (icon.kind === "spell") return spellGlyphIcon(icon.key);
  const glyph = otherEffects.get(files.iconSlug(icon.key)) ?? listedAbilityGlyph(icon.key);
  // Nobody listed a homebrew, plugin or story ability. Its class emblem, the
  // glyph of its kind of choice (a maneuver, an invocation), or the one every
  // feat shares says more than a question mark would.
  if (glyph === "unknown" && icon.family) return resolvedIcon({ kind: "family", key: icon.family });
  if (glyph === "unknown" && icon.kind === "feat") return { kind: "glyph", key: "rest-inspiration" };
  return { kind: "glyph", key: glyphKey(glyph) };
}

export function iconPath(kind: files.IconKind, key: string): string {
  const icon = resolvedIcon({ kind, key });
  return files.iconPath(icon.kind, icon.key);
}

export function familyIconPath(family: string): string {
  return iconPath("family", family);
}

export function iconCandidates(ref: files.IconRef): string[] {
  return files.iconCandidates(resolvedIcon(ref));
}
