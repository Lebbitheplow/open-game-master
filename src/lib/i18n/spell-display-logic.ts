import { contentName } from "@/lib/content/names";
import { spellSupportWord, type SpellSupport } from "@/lib/srd/spell-support";
import { displaySpellSchool, displayText } from "./display";
import { displayRulesText } from "./rules-display-logic";
import { translate, translateContext, type Locale } from "./translate";
import { ruTables } from "./ru-tables";

// These notes are also instructions in cast results. Localize the player
// view only; the server's support data and protocol stay unchanged.
export function spellSupportLabel(support: SpellSupport, locale: Locale): string {
  return translateContext(locale, spellSupportWord(support), "spellbook.support.status");
}

export function spellSupportNote(support: SpellSupport, locale: Locale): string {
  const heading = translateContext(locale, support.kind === "partial" ? "Partly by hand" : "Narrated", "spellbook.support.note");
  return `**${heading}.** ${displayText(locale, support.manual)}`;
}

// A spell named Reset must not replace the unrelated Reset UI label.
// Keep custom labels and authors' titles out of canonical-name lookup.
export function spellDisplayTitle(locale: Locale, title: string, reference?: { kind: string; slug: string; name?: string }, preserveText = false): string {
  if (preserveText || reference?.slug.startsWith("homebrew:")) return title;
  if (locale === "ru" && reference?.kind === "spells" && (!reference.name || reference.name === title)) {
    return contentName("spells", { name: title, slug: reference.slug }, locale);
  }
  if (locale === "ru" && reference?.kind === "items" && (!reference.name || reference.name === title)) {
    return contentName("items", { name: title, slug: reference.slug }, locale);
  }
  return displayText(locale, title);
}

// v1 API flags may be yes/no strings; v2 uses booleans. A nonempty "no"
// must never add concentration, ritual casting or a material component.
export const spellDisplayFlag = (value: unknown): boolean =>
  value === true || value === 1 || (typeof value === "string" && /^(yes|true)$/i.test(value.trim()));

export type SpellDisplayEntry = {
  data?: Record<string, unknown>;
  source?: string;
  documentSlug?: string;
  level?: unknown;
  school?: unknown;
  concentration?: unknown;
  ritual?: unknown;
};

function componentParts(value: unknown): RegExpExecArray | null {
  if (typeof value !== "string") return null;
  const parts = /^([VSM](?:\s*,\s*[VSM])*)(?:\s*\(([\s\S]+)\))?$/.exec(value);
  // A parenthetical verbal instruction is not a material component.
  return parts && (!parts[2] || parts[1].split(/\s*,\s*/).includes("M")) ? parts : null;
}

// The engine may correct the row's school/level independently of its raw
// source data. Read those canonical fields for display without rewriting
// the source object used by commands, filters or the rules engine.
export function spellDisplayData(entry: SpellDisplayEntry | undefined): Record<string, unknown> | undefined {
  if (!entry?.data) return undefined;
  const data = { ...entry.data };
  if (typeof entry.level === "number" && Number.isFinite(entry.level)) data.level_int = entry.level;
  if (typeof entry.school === "string" && entry.school) data.school = entry.school;
  if (typeof entry.concentration === "boolean") data.requires_concentration = data.concentration = entry.concentration;
  if (typeof entry.ritual === "boolean") data.can_be_cast_as_ritual = data.ritual = entry.ritual;
  if (entry.source === "srd" || entry.documentSlug === "odm-expanded") {
    // These two producers derive material from the component header with
    // a first-parenthesis regex. Keep the full original header material,
    // including nested parentheses, in this display copy only.
    const material = componentParts(data.components)?.[2];
    if (material) data.material = material;
  }
  return data;
}

export function spellMetadataValueText(locale: Locale, field: string, value: string): string {
  if (locale === "ru" && field === "components" && /^[VSM](?:\s*,\s*[VSM])*$/.test(value)) {
    return value.split(/\s*,\s*/).map(letter => translate(locale, letter, { context: "spell.component" })).join(", ");
  }
  const concentration = field === "duration" ? /^concentration,\s*(.+)$/i.exec(value) : null;
  if (concentration && locale === "ru") {
    const duration = translateContext(locale, concentration[1], "spell.metadata.duration");
    if (duration !== concentration[1]) return `${translate(locale, "Concentration")}, ${duration.charAt(0).toLowerCase()}${duration.slice(1)}`;
  }
  if (field === "school") value = displaySpellSchool(locale, value);
  const metadata = { context: `spell.metadata.${field}` };
  return translateContext(locale, value, metadata.context);
}

// A material is free author prose, unlike an enum such as casting time.
// Only the copied definition's own unchanged material is a projection.
export function publishedSpellMaterialText(data: Record<string, unknown>, locale: Locale): string {
  const value = typeof data.material === "string" ? data.material : "";
  if (locale !== "ru" || !value) return value;
  const origin = data.copiedFrom as { source?: string; slug?: string; name?: string } | undefined;
  if (!origin?.slug || (origin.source !== "published" && origin.source !== "bundled")) return value;
  const bindings = ruTables()?.spellMaterials?.[origin.slug];
  return bindings?.some(row => row.name === origin.name && row.values.includes(value)) ? spellMetadataValueText(locale, "material", value) : value;
}

// Read the selected definition's own fields, never another like-named spell.
export function spellMetadataText(data: Record<string, unknown>, locale: Locale): string {
  const t = (key: string) => translate(locale, key, { context: "spell.metadata.label" });
  const valueText = (field: string, value: string) => spellMetadataValueText(locale, field, value);
  const componentLine = componentParts(data.components);
  const componentsText = (value: string) => componentLine
    ? componentLine[1].split(/\s*,\s*/).map(letter => translate(locale, letter, { context: "spell.component" })).join(", ")
    : /^[VSM](?:\s*,\s*[VSM])*$/.test(value)
    ? value.split(/\s*,\s*/).map(letter => translate(locale, letter, { context: "spell.component" })).join(", ")
    : valueText("components", value);
  const parts: string[] = [];
  const level = data.level_int ?? data.spell_level ?? data.level;
  const school = typeof data.school === "string" ? data.school : (data.school as { name?: string } | undefined)?.name;
  if (level !== undefined) parts.push(`${t("Level")}: ${displayRulesText(locale, String(level))}`);
  if (school) parts.push(`${t("School")}: ${valueText("school", school)}`);
  for (const [key, label] of [["casting_time", "Casting Time"], ["range", "Range"], ["components", "Components"], ["duration", "Duration"]]) {
    const value = key === "range" ? data.range_text ?? data.range : data[key];
    if (typeof value === "string" && value) parts.push(`${t(label)}: ${key === "components" ? componentsText(value) : valueText(key, value)}`);
  }
  if (!data.components) {
    const components = [["V", data.requires_verbal_components ?? data.verbal], ["S", data.requires_somatic_components ?? data.somatic], ["M", data.requires_material_components ?? data.material]].filter(([, present]) => spellDisplayFlag(present)).map(([letter]) => letter);
    if (components.length) parts.push(`${t("Components")}: ${componentsText(components.join(", "))}`);
  }
  // v1 stores the material prose in material; v2 uses a boolean there and
  // keeps the actual component in material_specified. Never guess it from
  // another spell or derive a price from an unspecified currency field.
  const material = data.material_specified ?? (typeof data.material === "string" && data.material ? data.material : componentLine?.[2]);
  if (typeof material === "string" && material) parts.push(`${t("Material")}: ${valueText("material", material)}`);
  if (typeof data.reaction_condition === "string" && data.reaction_condition) parts.push(`${t("Reaction trigger")}: ${valueText("reaction", data.reaction_condition)}`);
  if (spellDisplayFlag(data.requires_concentration ?? data.concentration) && !/concentration|концентраци/i.test(String(data.duration ?? ""))) parts.push(`${t("Concentration")}: ${t("Yes")}`);
  if (spellDisplayFlag(data.can_be_cast_as_ritual ?? data.ritual)) parts.push(`${t("Ritual")}: ${t("Yes")}`);
  if (spellDisplayFlag(data.material_consumed)) parts.push(`${t("Material consumed")}: ${t("Yes")}`);
  return parts.join("\n\n");
}
