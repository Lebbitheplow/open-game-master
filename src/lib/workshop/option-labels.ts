import { hasContext, translate, translateContext, type Locale } from "@/lib/i18n/translate";
import { skillLabel, SRD_SKILLS } from "@/lib/srd/skill-labels";
import { ITEM_TAGS } from "@/lib/schemas/item-tags";

// Labels of closed system choices only. Authors' labels and all values
// continue to travel separately through the controls.
export function workshopOptionLabel(label: string, locale: Locale): string {
  if (!hasContext(locale, "workshop.option")) return label;
  const skill = SRD_SKILLS.find(row => row.id === label.toLowerCase().replaceAll(" ", "_"));
  if (skill) return skillLabel(skill.id, locale);
  for (const context of ["workshop.option", "item.rarity", "item.worn-place", "weapon.category", "weapon.property"]) {
    const read = translateContext(locale, label, context);
    if (read !== label) return read;
  }
  return translate(locale, label);
}
// A chip may also hold a typed value not in its published/system list.
export function workshopChoiceLabel(value: string, options: readonly (string | { value: string; label?: string })[], locale: Locale): string {
  const found = options.find(option => (typeof option === "string" ? option : option.value) === value);
  return found === undefined ? value : workshopOptionLabel(typeof found === "string" ? found : found.label ?? found.value, locale);
}
export function itemTagLabel(tag: string, locale: Locale): string {
  return hasContext(locale, "item.tag") && (ITEM_TAGS as readonly string[]).includes(tag)
    ? translate(locale, tag.replaceAll("_", " "), { context: "item.tag" }) : tag.replaceAll("_", " ");
}
export function armorTrainingLabel(value: string, locale: Locale): string {
  const key = ({ light: "Light armor", medium: "Medium armor", heavy: "Heavy armor", shields: "Shields" } as Record<string, string>)[value];
  return hasContext(locale, "workshop.option") && key ? translate(locale, key) : value;
}
