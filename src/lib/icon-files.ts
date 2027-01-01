// Painted icons (public/assets/icons, catalogue in scripts/icon-set.mjs).
//
// An icon is addressed by what it is and what it is called, the same way the
// catalogue keys it: a spell or a class feature by its name, an item by its
// name, an option by its kind and name, a condition or an action by its id.
// The path is computed, not looked up in the full manifest; a small index of
// the painted slugs says which files exist, so a name with no painting
// (homebrew, a pack item beyond the SRD) is skipped for its family's icon,
// then for nothing, and never asked of the server (PAINTED below).
// Pure, so scripts/test-icons.mjs drives it.

import { iconSlug } from "@/lib/icon-slug";
import paintedIcons from "@/lib/painted-icons.json";
import inventoryArt from "./inventory-art.json";
import scales from "./inventory-genre-scales.json";
import legacyInventoryArt from "@/lib/legacy-inventory-art.json";
import { magicItemBonus, rowName } from "@/lib/srd/item-row";

export { iconSlug };

export type IconKind = "spell" | "item" | "inventory" | "feature" | "option" | "feat" | "condition" | "action" | "glyph" | "family";

// Older item and family paths whose picture is now a circular inventory
// painting. They point at that file instead of keeping a copy of it, so the
// apps carry each painting once.
const INVENTORY_PAINTED = legacyInventoryArt as Record<string, string>;

// Shops have a display name, while the inventory can also have a rules
// row. Both bonus spellings of an item use the same compact picture.
export function itemArtSlug(name: string): string {
  const slug = iconSlug(rowName({ name }));
  if (slug === "wand-of-the-war-mage") return "wand-of-the-war-mage-1-2-or-3";
  if (slug === "weapon" && magicItemBonus(name)) return "weapon-1-2-or-3";
  return slug;
}

export function iconPath(kind: IconKind, key: string): string {
  const slug = kind === "item" ? itemArtSlug(key) : iconSlug(key);
  const painting = INVENTORY_PAINTED[`${kind}/${slug}`];
  if (painting) return `/assets/icons/inventory/${painting}.webp`;
  return `/assets/icons/${kind}/${slug}.webp`;
}

// Families: spell-<school>, item-<kind>, class-<classId>, option-<kind>, damage-<type>.
export function familyIconPath(family: string): string {
  return iconPath("family", family);
}

// Inventory gear retains its canonical name so a genre painting can override
// a shared form or a generic fallback. Unidentified items never carry it.
export type IconRef = {
  kind: IconKind;
  key: string;
  family?: string | null;
  genreItem?: string;
  material?: "mithral" | "adamantine";
  enchantment?: { glow: string; bonus?: number; element?: string };
};

// Reuse the framing tables for the two equipment folders so the initial
// bundle doesn't ship a second copy of all their filenames.
export const itemArtScales: Readonly<Record<string, number>> = { ...scales.genre, ...scales.named };

// The remaining slugs are written by scripts/generate-icons.mjs beside
// the manifest. scripts/test-hand-look.mjs holds all three to the folders.
// A path is still computed, never looked up, but a name with no painting is
// no longer asked for: a level-up page of pack spells used to fire a hundred
// requests for files that are not there. Glyphs are named in code only and
// are not listed.
const PAINTED: Record<string, Set<string>> = Object.fromEntries(
  Object.entries(paintedIcons as Record<string, string[]>).map(([kind, slugs]) => [kind, new Set(slugs)]),
);
PAINTED.item = new Set(Object.keys(itemArtScales));
PAINTED.inventory = new Set(Object.keys(inventoryArt));

// Resolve a catalog name only on surfaces that actually display it.
export function needsEffect(icon: IconRef): boolean {
  return icon.kind === "feature" || icon.kind === "feat" || icon.kind === "option" || icon.kind === "spell" ||
    (icon.kind === "family" && icon.key.startsWith("option-"));
}

// Whether the file an icon path names is one the catalogue painted.
export function isPainted(src: string): boolean {
  const match = /^\/assets\/icons\/([a-z]+)\/([^/]+)\.webp$/.exec(src);
  if (!match) return true;
  if (["feature", "option", "feat", "spell"].includes(match[1])) return false;
  const set = PAINTED[match[1]];
  return set ? set.has(match[2]) : true;
}

// The paths to try, in order: only the paintings that exist.
export function iconCandidates(ref: IconRef): string[] {
  const paths = [iconPath(ref.kind, ref.key)];
  if (ref.family) paths.push(familyIconPath(ref.family));
  return paths.filter(isPainted);
}
