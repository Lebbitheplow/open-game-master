import { engineFeatNamed, FEAT_TWINS } from "@/lib/srd/feat-effects";
import { SRD_ARMOR } from "@/lib/srd/armor";
import { magicItemNamed } from "@/lib/srd/magic-items";
import { bundledSpellFacts } from "@/lib/srd/spell-facts";
import { SRD_WEAPONS } from "@/lib/srd/weapons";
import { textKey } from "@/lib/language/text-logic";
import { findDisease, findPoison } from "@/lib/srd/afflictions";
import { isPublishedLanguage } from "@/lib/homebrew/language-data";
import { findSampleTrap } from "@/lib/srd/trap-specs";

// A workshop entry under a published name is never that entry at the table:
// a spell called Revivify is the published Revivify on every list, a feat
// called Sharpshooter runs as the published feat, a "Longsword" on a sheet is
// the published longsword. So a published name is refused for a new entry,
// in the editor (this, pure, against the bundled names) and on the server
// (src/app/api/homebrew, which adds the content pack's names), with the
// reason and what to do instead. Kinds whose entries are picked by their own
// id (species, backgrounds, subclasses) can share a name freely. A hazard is
// found by name, the SRD's first (src/lib/srd/table-hazards.ts), so a
// workshop "Wyvern Poison" was saved and then never read.

const key = textKey;

export function publishedNameProblem(kind: string, name: string, morePublished?: (name: string) => boolean, describe?: (key: string, vars: Record<string, string>) => void): string | null {
  const words = (key: string, vars: Record<string, string>) => { describe?.(key, vars); return key.replace(/\{(\w+)\}/g, (whole, key: string) => vars[key] ?? whole); };
  const wanted = key(name);
  if (!wanted) {
    return null;
  }
  if (kind === "spell") {
    const known = bundledSpellFacts(name);
    if (known || morePublished?.(name)) {
      return words("{name} is a published spell's name, and at a table that name is always the published spell. Give your version a name of its own.", { name: known?.name ?? name.trim() });
    }
  }
  if (kind === "feat") {
    const known = engineFeatNamed(name);
    if (known || FEAT_TWINS[wanted]) {
      return words('{name} is a feat the engines already run by that name, so a workshop feat called that would never be read. Give yours a name of its own and set "Runs as" to {feat} to keep its rules.', { name: known ?? name.trim(), feat: known ?? "the feat" });
    }
  }
  if (kind === "item") {
    const exact =
      SRD_WEAPONS.some((weapon) => key(weapon.name) === wanted) ||
      SRD_ARMOR.some((armor) => key(armor.name) === wanted) ||
      magicItemNamed(name) !== null ||
      Boolean(morePublished?.(name));
    if (exact) {
      return words("{name} is published gear's name, and on a sheet that name is the published item, whatever this entry says. Give yours a name of its own.", { name: name.trim() });
    }
  }
  if (kind === "hazard") {
    const known = findSampleTrap(name)?.name ?? findPoison(name)?.name ?? findDisease(name)?.name ?? null;
    if (known) {
      return words("{name} is an SRD trap, poison or disease, and at a table that name is always the SRD's. Give yours a name of its own.", { name: known });
    }
  }
  if (kind === "language" && isPublishedLanguage(name)) {
    return words("{name} is a published language, and it is offered everywhere already. Give yours a name of its own.", { name: name.trim() });
  }
  return null;
}
