import { nameTables } from "@/lib/i18n/fr-tables";
import { findNamed } from "@/lib/language/text-logic";
import skillsJson from "@/lib/srd/skills.json";
import type { SrdSkill } from "@/lib/srd/srd-types";
import { translate, type Locale } from "@/lib/i18n/translate";

export const SRD_SKILLS = skillsJson.skills as SrdSkill[];

// The character sheet and dice both read the same catalog; another
// language only needs to install a names table at catalog load time.
export function skillLabel(skillId: string, locale: Locale, fallback = skillId): string {
  const skill = findNamed(SRD_SKILLS, skillId, (entry) => [entry.id]);
  if (!skill) return fallback;
  if (locale === "ru") return translate(locale, skill.name);
  const shown = locale === "fr" ? skill.fr : nameTables(locale)?.skills?.[skill.id];
  // Chinese falls back to its catalog; Spanish, with no skills table, keeps
  // the English name its sheet showed (its catalog's few skill keys belong
  // to other screens and would translate some skills and not others).
  return shown || (locale === "zh" ? translate(locale, skill.name) : skill.name);
}

// Old skill-check cards sometimes carry only the bare English label.
// Never look for that word inside freeform instructions or narration.
export function storedSkillLabel(label: string, locale: Locale): string {
  const skill = findNamed(SRD_SKILLS, label, (entry) => [entry.id, entry.name]);
  return skill ? skillLabel(skill.id, locale) : label;
}
