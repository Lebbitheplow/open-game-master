// "What does this actually do?" for every game term a player meets.
//
// The app already held rules text in four places, all of it written for the
// DM model rather than for a person: guidance strings on FEATURE_EFFECTS and
// RESOURCE_DEFS, the rules text on authored subclass features, and the
// one-liners on custom genre-class features. This module resolves all of them
// behind one call, and srd-features.json fills the last gap (the 131 SRD
// feature names that had no text anywhere).
//
// Pure data and pure functions with no server imports, so client components
// can import it directly, exactly like src/lib/srd/features.ts.

import glossaryJson from "@/lib/help/glossary.json";
import srdFeaturesJson from "@/lib/help/srd-features.json";
import starterSpellsJson from "@/lib/help/starter-spells.json";
import skillsJson from "@/lib/srd/skills.json";
import { describeBackgroundFeature } from "@/lib/backgrounds";
import { classFeatureDescription, spellClassFor } from "@/lib/classes";
import { srdRaceFor } from "@/lib/content/race-options";
import { normalizeRulesText } from "@/lib/help/rules-text";
import { textKey } from "@/lib/language/text-logic";
import { matchResource } from "@/lib/srd/class-resources";
import { resourceGuidance } from "@/lib/srd/class-resources-fr";
import { translate, type Locale } from "@/lib/messages-logic";
import { displayText } from "@/lib/i18n/display";
import { spellDisplayData, spellDisplayFlag, spellMetadataText, spellMetadataValueText, type SpellDisplayEntry } from "@/lib/i18n/spell-display-logic";
import { displayRulesText } from "@/lib/i18n/rules-display-logic";
import { guidanceFor } from "@/lib/srd/feature-effects";
import { subclassFeatureDescription } from "@/lib/srd/features";
import { findOptionByFeatureName } from "@/lib/srd/options";
import { subclassChoicePickDescription } from "@/lib/srd/subclass-choice-picks";
import { choiceDamageTypeOf } from "@/lib/srd/chosen-element";

export type GlossaryTerm = {
  id: string;
  term: string;
  // The official French name, from Wizards of the Coast's own French SRD 5.1
  // (CC-BY-4.0); present on every entry. The explanation bodies below are
  // this fork's own translations written with that vocabulary, not WotC text.
  fr?: string;
  short: string;
  // The French of `short`, present on every entry.
  shortFr?: string;
  long?: string;
  // The French of `long`, present wherever `long` is.
  longFr?: string;
};

const TERMS = (glossaryJson as { terms: GlossaryTerm[] }).terms;
const TERMS_BY_ID = new Map(TERMS.map((entry) => [entry.id, entry]));

const SRD_FEATURE_TEXT = (srdFeaturesJson as { features: Record<string, string> }).features;
const SRD_FEATURE_BY_CLASS = (
  srdFeaturesJson as { byClass: Record<string, Record<string, string>> }
).byClass;

export function glossaryTerms(): GlossaryTerm[] {
  return TERMS;
}

export function glossaryTerm(id: string): GlossaryTerm | null {
  return TERMS_BY_ID.get(id) ?? null;
}

// Numbered SRD variants ("Indomitable (2 uses)", "Extra Attack (2)") are
// listed in full where the count changes the meaning, and fall back to the
// bare name where it does not.
function baseName(name: string): string {
  const paren = name.indexOf(" (");
  return paren === -1 ? name : name.slice(0, paren);
}

// An entry written for this exact feature name. Checked before the resource
// and effect tables, which read a bracket note away: "Indomitable (2 uses)"
// there is Indomitable, here it is the use count the note gives.
function exactSrdText(classId: string, name: string): string | null {
  const byClass = SRD_FEATURE_BY_CLASS[classId.trim().toLowerCase()];
  return byClass?.[name] ?? SRD_FEATURE_TEXT[name] ?? null;
}

function looseSrdText(classId: string, name: string): string | null {
  const byClass = SRD_FEATURE_BY_CLASS[classId.trim().toLowerCase()];
  return byClass?.[baseName(name)] ?? SRD_FEATURE_TEXT[baseName(name)] ?? null;
}

// The guidance strings were written to be read in a tool result, where naming
// the feature first is useful. In a dialog already titled with that name it
// just stutters, so a leading "Feature name:" is trimmed off.
function stripLeadingLabel(text: string | null, name: string): string | null {
  if (!text) {
    return text;
  }
  const prefix = `${name.trim()}:`;
  return text.trim().toLowerCase().startsWith(prefix.toLowerCase())
    ? text.trim().slice(prefix.length).trim()
    : text;
}

// One line explaining a feature on a sheet. Resolution runs most specific
// first: a Life Domain cleric's Divine Strike says "radiant", a Nature
// Domain one says "cold", and only a feature with no subclass-specific
// meaning falls through to the shared SRD text. `locale` reads a matched
// resource's line in the reader's words (class-resources-fr.ts); the stored
// English def stays what the engine and the DM's tools read.
export function describeFeature(classId: string, subclass: string, name: string, locale: Locale = "en"): string | null {
  // An option pick ("Invocation: Agonizing Blast") explains itself from the
  // option list, before any of the feature tables are consulted.
  const option = findOptionByFeatureName(name);
  if (option) {
    if (locale !== "ru") return option.req ? `${option.d} (Requires ${option.req}.)` : option.d;
    return option.req ? `${displayText(locale, option.d)} (${translate(locale, "Requires")} ${displayText(locale, option.req)}.)` : displayText(locale, option.d);
  }
  // A workshop subclass's pick ("Bloodline (Storm)") from the subclasses the
  // page registered (issue #833).
  const pick = subclassChoicePickDescription(name);
  if (pick) {
    return pick;
  }
  // Written beside such a pick: the element its option deals in. The
  // element's sentence stays the engine's English: it quotes the subclass's
  // own rules text (rulebook prose, not a table word).
  const element = choiceDamageTypeOf(name);
  if (element) {
    return `The element of the ${element.label} chosen: ${element.type}. Elemental Affinity, where the subclass has it, adds to spells of this damage type and resists it.`;
  }
  const resource = matchResource(name);
  const found =
    subclassFeatureDescription(classId, subclass, name) ??
    classFeatureDescription(classId, name) ??
    exactSrdText(classId, name) ??
    // The background's feature sits on the sheet as "Shelter of the
    // Faithful (Acolyte)"; the bare name finds its text.
    describeBackgroundFeature(baseName(name)) ??
    (resource ? resourceGuidance(resource.id, locale) ?? resource.guidance : null) ??
    guidanceFor({ class: classId, features: [], feature: name }) ??
    looseSrdText(classId, name);
  if (!found) return null;
  if (locale !== "ru") {
    const stripped = stripLeadingLabel(found, name);
    return stripped && locale !== "en" ? translate(locale, stripped) : stripped;
  }
  const localized = displayText(locale, found);
  return localized !== found ? localized : displayText(locale, stripLeadingLabel(found, name) ?? found);
}

// Where a sheet's feature chip finds text the bundled tables do not hold: a
// content-pack background's feature ("Servant's Invisibility (Court
// Servant)") is written on the pack's background row, so the chip opens that
// row, which shows the background and its feature. Null when the bundled
// text answers, or the feature is not the background's.
export function backgroundFeatureReference(
  feature: { name: string; source?: string },
  background: string | null | undefined,
  classId = "",
  subclass = "",
): { kind: "backgrounds"; slug: string; name: string } | null {
  const slug = (background ?? "").trim();
  if (feature.source !== "background" || !slug || describeFeature(classId, subclass, feature.name)) {
    return null;
  }
  return { kind: "backgrounds", slug, name: baseName(feature.name) };
}

// The bundled lineage lines. Racial traits are written to describe themselves
// ("Darkvision 60 ft", "Powerful Build (count as one size larger for
// carrying)"), so the trait list IS the description. A pack slug or the
// pack's "odm-" copy of a bundled race resolves to the same entry.
export function describeRace(raceId: string, locale: Locale = "en"): string | null {
  const race = srdRaceFor(raceId);
  return race ? race.traits.map(trait => displayText(locale, trait)).join(". ") + "." : null;
}

const SKILLS = (skillsJson as { skills: Array<{ id: string; name: string; fr?: string; ability: string }> })
  .skills;

// A skill's line: which ability it uses, plus the glossary note on skills.
// The translator comes from the caller (home/types.ts agoLabel pattern), so
// the sentence and the names it weaves follow the reader's language; the
// glossary note itself stays English this pass.
export function describeSkill(
  t: (key: string, vars?: Record<string, string | number>) => string,
  skillId: string,
  locale: Locale = "en",
): string | null {
  const skill = SKILLS.find((entry) => entry.id === skillId.trim().toLowerCase());
  if (!skill) {
    return null;
  }
  const ability = glossaryTerm(skill.ability);
  const skillName = locale === "ru" ? translate(locale, skill.name) : locale === "fr" && skill.fr ? skill.fr : skill.name;
  const abilityName =
    locale === "ru" ? translate(locale, ability?.term ?? skill.ability.toUpperCase()) : locale === "fr" && ability?.fr ? ability.fr : ability?.term ?? skill.ability.toUpperCase();
  return `${t("{skill} uses {ability}.", { skill: skillName, ability: abilityName })} ${
    locale === "ru" ? displayText(locale, ability?.short ?? "") : (locale === "fr" && ability?.shortFr ? ability.shortFr : ability?.short) ?? ""
  }`.trim();
}

function textOf(value: unknown): string {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .map((entry) => {
        if (typeof entry === "string") {
          return entry;
        }
        const trait = entry as { name?: unknown; desc?: unknown } | null;
        const desc = typeof trait?.desc === "string" ? trait.desc : "";
        const name = typeof trait?.name === "string" ? trait.name : "";
        return name && desc ? `**${name}.** ${desc}` : desc;
      })
      .filter(Boolean)
      .join("\n\n");
  }
  return "";
}

// The description carried on a content-pack or homebrew row. Pack rows keep
// the source's own field names, which differ between v1, v2 and the authored
// layer, so every spelling is tried, and the pieces some sources keep apart
// (a feat's benefits, a background's feature, a 2024 species' trait list)
// are put back together. Null when there is nothing to show.
// `focus` names the part asked about: a background's feature chip on a sheet
// opens the feature alone, not three paragraphs of the background's story
// with the feature at their foot.
export function describeContentEntry(data: Record<string, unknown> | undefined, focus?: string): string | null {
  if (!data) {
    return null;
  }
  const focusFeature = typeof data.feature === "string" ? data.feature.trim() : "";
  const focusText = textOf(data.feature_desc).trim();
  if (focus && focusFeature && focusText && textKey(focus) === textKey(focusFeature)) {
    return normalizeRulesText(`**Feature: ${focusFeature}.** ${focusText}`) || null;
  }
  const parts: string[] = [];
  for (const key of ["desc", "description", "traits", "benefits"]) {
    const text = textOf(data[key]);
    if (text.trim()) {
      parts.push(text);
      break;
    }
  }
  const higher = textOf(data.higher_level ?? data.higherLevel);
  if (higher.trim() && !parts.some(part => part.includes(higher.trim()))) {
    parts.push("**At Higher Levels**", higher);
  }
  // A Level Up feat keeps its flavor line in desc and its rules in
  // effects_desc, one benefit per entry.
  const effects = textOf(data.effects_desc);
  if (effects.trim()) {
    const prerequisite = typeof data.prerequisite === "string" && data.prerequisite.trim()
      ? `*Prerequisite: ${data.prerequisite.trim()}*\n\n`
      : "";
    parts.push(
      `${prerequisite}${effects
        .split("\n\n")
        .map((line) => `- ${line}`)
        .join("\n")}`,
    );
  }
  // A background's feature is a field of its own.
  const feature = typeof data.feature === "string" ? data.feature.trim() : "";
  const featureText = textOf(data.feature_desc).trim();
  if (feature && featureText) {
    parts.push(`**Feature: ${feature}.** ${featureText}`);
  } else if (feature) {
    parts.push(`**Feature: ${feature}.**`);
  }
  const joined = normalizeRulesText(parts.join("\n\n"));
  return joined ? joined : null;
}

// A spell's own complete definition, not another book's like-named entry.
// Keep the prose empty for lite search rows so the info dialog still loads
// their full entry lazily. A table author's text remains as authored.
export function describeSpellDisplayEntry(entry: SpellDisplayEntry | undefined, locale: Locale): string | null {
  const data = spellDisplayData(entry);
  const prose = describeContentEntry(data);
  if (!data || !prose) return null;
  const language = entry?.source === "homebrew" ? "en" : locale;
  return [spellMetadataText(data, language), displayRulesText(language, prose)].filter(Boolean).join("\n\n");
}

export type StarterSpells = {
  why: string;
  cantrips: Array<{ n: string; d: string }>;
  spells: Array<{ n: string; d: string }>;
};

const STARTERS = (starterSpellsJson as { classes: Record<string, StarterSpells> }).classes;

// Opening spell suggestions for a class. A new player who does not know 5e
// cannot search for a spell whose name they have never heard, so the builder
// offers these as one-tap picks next to the full list. Custom genre casters
// borrow the list of whichever SRD class they cast from.
export function starterSpellsFor(classId: string): StarterSpells | null {
  return STARTERS[spellClassFor(classId)] ?? STARTERS[classId] ?? null;
}

// Sheets store spells, feats and items by name, not by slug. This is the same
// transform scripts/lib/open5e-normalize.mjs uses, so most names resolve
// straight to their pack row; InfoDialog falls back to a search by name when
// a row uses a slug of its own.
export function contentSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Whether a spell's row says it takes concentration (a pack's "yes", a
// homebrew row's true): the spell tiles mark it (issue 252).
export function spellRowConcentrates(data: Record<string, unknown> | undefined): boolean {
  return Boolean(data && spellDisplayFlag(data.requires_concentration ?? data.concentration));
}

// The one-line summary shown under a spell's name in a picker: level, school
// and the flags that change how it is cast.
export function spellSummary(data: Record<string, unknown> | undefined, locale: Locale = "en"): string {
  if (!data) {
    return "";
  }
  const level = Number(data.level_int ?? data.spell_level ?? data.level ?? 0);
  const school = String(
    (data.school as { name?: string })?.name ?? data.school ?? "",
  ).toLowerCase();
  const flags = [
    spellDisplayFlag(data.requires_concentration ?? data.concentration) ? "concentration" : "",
    spellDisplayFlag(data.can_be_cast_as_ritual ?? data.ritual) ? "ritual" : "",
  ].filter(Boolean);
  const parts = [
    level === 0 ? `${school} cantrip` : `level ${level} ${school}`.trim(),
    String(data.casting_time ?? ""),
    String(data.range_text ?? data.range ?? ""),
    ...flags,
  ].filter(Boolean);
  if (locale === "ru") {
    return [
      translate(locale, level === 0 ? "Cantrip · {school}" : "Level {level} · {school}", { level, school: spellMetadataValueText(locale, "school", school) }),
      spellMetadataValueText(locale, "casting_time", String(data.casting_time ?? "")),
      spellMetadataValueText(locale, "range", String(data.range_text ?? data.range ?? "")),
      ...flags.map(text => displayText(locale, text)),
    ].filter(Boolean).join(" · ");
  }
  return parts.join(" · ");
}
