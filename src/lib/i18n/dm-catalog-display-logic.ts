import { ADJUDICATIONS, type CatalogEntry, type CatalogField, type AdjudicationCategory } from "@/lib/dm/invoke-catalog";
import { CATEGORY_LABELS } from "@/lib/dm/catalog-types";
import { CONDITION_OPTIONS, DAMAGE_TYPE_OPTIONS, SKILL_OPTIONS } from "@/lib/dm/catalog-vocab";
import { NPC_RACE_OPTIONS } from "@/lib/npc-race";
import { SPELL_CREATURES } from "@/lib/srd/spell-creatures";
import { skillLabel } from "@/lib/srd/skill-labels";
import { contentName } from "@/lib/content/names";
import { damageTypeWord } from "@/lib/dm/damage-logic";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { translate, translateContext, type Locale } from "./translate";
import { realmSystemResult } from "./realm-system-display-logic";
import { gmCatalogResultDisplay } from "./gm-tracker-display-logic";

// The engine's catalog also drives the human GM's forms. Only its known
// immutable entries are interface text; form values and author-created
// metadata must never be translated as a side effect of changing language.
const knownEntries = new Set(ADJUDICATIONS);
const animatedObjects = new Map(SPELL_CREATURES.filter(creature => creature.name === `Animated Object (${creature.size})`).map(creature => [creature.name, creature.size]));
const sources = new WeakMap<CatalogEntry, CatalogEntry>();

type Groups = Array<{ category: AdjudicationCategory; label: string; entries: CatalogEntry[] }>;
const groupSources = new WeakMap<Groups, Groups>();

export function dmCatalogEntryDisplay(entry: CatalogEntry, locale: Locale): CatalogEntry {
  const source = sources.get(entry) ?? entry;
  if (locale !== "ru") return source;
  if (sources.has(entry) || !knownEntries.has(source)) return entry;
  const show = (text: string, context: string) => {
    const variables = { context: `dm.catalog.${source.name}.${context}` };
    const specific = translateContext(locale, text, variables.context);
    return specific === text ? translate(locale, text, { context: "dm.catalog" }) : specific;
  };
  // These options come from immutable SRD lists. Reuse the same terms as
  // the sheet, creature library and spell picker; never infer a term from
  // a person's entered value or from part of a name.
  const optionLabel = (field: CatalogField, option: NonNullable<CatalogField["options"]>[number]): string => {
    if (DAMAGE_TYPE_OPTIONS.includes(option)) return damageTypeWord(option.value, locale);
    if (CONDITION_OPTIONS.includes(option)) return conditionWord(option.value, (key, vars) => translate(locale, key, vars), locale);
    if (SKILL_OPTIONS.includes(option) || (source.name === "take_action" && field.name === "skill" && SKILL_OPTIONS.some(known => known.value === option.value && known.label === option.label))) return skillLabel(option.value, locale, option.label);
    if (NPC_RACE_OPTIONS.includes(option)) return contentName("species", { name: option.label, source: "srd" }, locale);
    if ((source.name === "cast_at_enemy" || source.name === "cast_buff") && field.name === "variant") {
      const size = animatedObjects.get(option.label);
      return size ? translate(locale, "Animated Object ({size})", { size: translate(locale, size) }) : contentName("monsters", { name: option.label, source: "srd" }, locale);
    }
    return show(option.label, `${field.name}.option.${option.value}`);
  };
  const field = (value: CatalogField): CatalogField => ({
    ...value,
    label: value.kind === "number" && value.label === "How many"
      ? translate(locale, value.label, { context: "dm.catalog.quantity" })
      : show(value.label, `${value.name}.label`),
    ...(value.help ? { help: show(value.help, `${value.name}.help`) } : {}),
    ...(value.placeholder ? { placeholder: show(value.placeholder, `${value.name}.placeholder`) } : {}),
    ...(value.options ? { options: value.options.map(option => ({ ...option, label: optionLabel(value, option) })) } : {}),
    ...(value.other ? { other: {
      ...value.other,
      label: show(value.other.label, `${value.name}.other.label`),
      ...(value.other.placeholder ? { placeholder: show(value.other.placeholder, `${value.name}.other.placeholder`) } : {}),
    } } : {}),
    ...(value.host?.older ? { host: { ...value.host, older: {
      ...value.host.older,
      label: show(value.host.older.label, `${value.name}.older.label`),
      ...(value.host.older.help ? { help: show(value.host.older.help, `${value.name}.older.help`) } : {}),
    } } } : {}),
  });
  const displayed: CatalogEntry = {
    ...source,
    label: show(source.label, "label"),
    summary: show(source.summary, "summary"),
    fields: source.fields.map(field),
    ...(source.confirm ? { confirm: { ...source.confirm, message: show(source.confirm.message, "confirm") } } : {}),
  };
  sources.set(displayed, source);
  return displayed;
}

export function dmCatalogGroupsDisplay(groups: Groups, locale: Locale): Groups {
  if (locale !== "ru") return groupSources.get(groups) ?? groups;
  if (groupSources.has(groups)) return groups;
  const displayed = groups.map(group => group.label === CATEGORY_LABELS[group.category] ? {
    ...group,
    label: translate(locale, group.label, { context: `dm.catalog.category.${group.category}` }),
    entries: group.entries.map(entry => dmCatalogEntryDisplay(entry, locale)),
  } : group);
  groupSources.set(displayed, groups);
  return displayed;
}

// These notes are generated by set_quest, beside the structured quest it
// returned. Only the exact engine templates receive a display projection;
// the quest's title, objectives and original API result remain untouched.
export function dmCatalogResultDisplay(toolName: string, result: unknown, locale: Locale, args?: Record<string, unknown>): unknown {
  if (toolName !== "set_quest") return gmCatalogResultDisplay(toolName, realmSystemResult(toolName, result, locale), locale, args);
  if (locale !== "ru" || toolName !== "set_quest" || !result || typeof result !== "object" || Array.isArray(result)) return result;
  const data = result as Record<string, unknown>;
  if (data.ok !== true || typeof data.note !== "string" || !data.quest || typeof data.quest !== "object" || Array.isArray(data.quest)) return result;
  const quest = data.quest as Record<string, unknown>;
  if (typeof quest.id !== "string" || typeof quest.title !== "string" || !Array.isArray(quest.objectives)) return result;
  const title = quest.title;
  const retained = "The objectives sent were not whole lines, so the quest keeps the steps it had.";
  const existing = `"${title}" was already in the log, so it was updated rather than added again.`;
  const retainedText = () => translate(locale, retained, { context: "dm.result.quest.retainedObjectives" });
  const existingText = () => translate(locale, '"{title}" was already in the log, so it was updated rather than added again.', { title, context: "dm.result.quest.existing" });
  if (data.note === retained && quest.objectives.length > 0) return { ...data, note: retainedText() };
  if (data.note === existing) return { ...data, note: existingText() };
  if (data.note === `${existing} ${retained}` && quest.objectives.length > 0) return { ...data, note: `${existingText()} ${retainedText()}` };
  return result;
}
