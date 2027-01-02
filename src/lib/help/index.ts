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
import { hasMessage, hasContext } from "@/lib/i18n/translate";

import glossaryJson from "@/lib/help/glossary.json";
import srdFeaturesJson from "@/lib/help/srd-features.json";
import starterSpellsJson from "@/lib/help/starter-spells.json";
import skillsJson from "@/lib/srd/skills.json";
import { describeBackgroundFeature } from "@/lib/backgrounds";
import { classFeatureDescription, spellClassFor } from "@/lib/classes";
import { traitParagraphs } from "@/lib/content/mechanics";
import { speciesTraitName } from "@/lib/content/names";
import { srdRaceFor } from "@/lib/content/race-options";
import { normalizeRulesText } from "@/lib/help/rules-text";
import { forPlayers } from "@/lib/language/player-text";
import { findNamed, textKey } from "@/lib/language/text-logic";
import { matchResource } from "@/lib/srd/class-resources";
import { resourceGuidance } from "@/lib/srd/class-resources-fr";
import { translate, type Locale } from "@/lib/messages-logic";
import { translateContext } from "@/lib/i18n/translate";
import { guidanceFor } from "@/lib/srd/feature-effects";
import { subclassFeatureDescription } from "@/lib/srd/features";
import { findOptionByFeatureName, optionReqWords } from "@/lib/srd/options";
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

// A feature whose only words were the engine's notes to the GM model ("Call
// pc_attack with smite set so the server spends the slot") has a line of its
// own for the person who plays it.
const PLAYER_LINES = new Map(Object.entries((srdFeaturesJson as { players: Record<string, string> }).players).map(([name, line]) => [textKey(name), line]));

// Any other such note without what is said to the model: the tools it calls
// and what the server does for it.
function playersWords(text: string | null | undefined): string | null {
  if (!text) return null;
  const said = forPlayers(text.replace(/\s*\(the server [^)]*\)/gi, ""))
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !/\bthe server\b/i.test(sentence))
    .join(" ");
  return said || null;
}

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
  // "Fighting Style: Dueling" is led by its own half, "Dueling:".
  const said = [name.trim(), name.trim().split(": ").at(-1)].map((label) => `${label}:`).find((prefix) => text.trim().toLowerCase().startsWith(prefix.toLowerCase()));
  return said ? text.trim().slice(said.length).trim() : text;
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
    const req = optionReqWords(option);
    return req ? `${option.d} (Requires ${req}.)` : option.d;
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
    (resource ? resourceGuidance(resource.id, locale) : null) ??
    PLAYER_LINES.get(textKey(name)) ??
    PLAYER_LINES.get(textKey(baseName(name))) ??
    playersWords(resource?.guidance ?? guidanceFor({ class: classId, features: [], feature: name })) ??
    looseSrdText(classId, name);
  const stripped = stripLeadingLabel(found, name);
  return stripped && locale !== "en" ? translate(locale, stripped) : stripped;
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

// Where a sheet's species trait finds its words (issue 1540). The bundled
// lineages' lines describe themselves, but a workshop species' trait, or a
// content pack's, sits on the sheet as its bare name ("Ember Blood") while
// the paragraph its author wrote is on the species' own row: the chip opens
// that row at the trait, the way a pack background's feature opens its
// background. Null for a bundled lineage, or when the bundled text answers.
export function speciesTraitReference(
  feature: { name: string; source?: string },
  raceId: string | null | undefined,
  classId = "",
  subclass = "",
): { kind: "races"; slug: string; name: string } | null {
  const slug = (raceId ?? "").trim();
  if (feature.source !== "race" || !slug || srdRaceFor(slug) || describeFeature(classId, subclass, feature.name)) {
    return null;
  }
  return { kind: "races", slug, name: feature.name };
}

// One trait's words out of a species' row, by the name the sheet holds: the
// paragraph under that heading, or, for the pick of the species' own choice
// ("Heritage (Storm)"), the words its author gave that option. Null when the
// row has neither, and the card shows the species whole.
function speciesTraitWords(data: Record<string, unknown>, name: string): string | null {
  const paragraph = findNamed([...traitParagraphs(textOf(data.traits))], name, ([trait]) => [trait]);
  if (paragraph?.[1].trim()) return paragraph[1].trim();
  const group = data.variants as { label?: unknown; options?: unknown } | undefined;
  const options = Array.isArray(group?.options) ? (group.options as Array<{ name?: unknown; description?: unknown }>) : [];
  const picked = findNamed(options, name, (option) => [`${String(group?.label ?? "")} (${String(option?.name ?? "")})`]);
  return typeof picked?.description === "string" && picked.description.trim() ? picked.description.trim() : null;
}

// The bundled lineage lines. Racial traits are written to describe themselves
// ("Darkvision 60 ft", "Powerful Build (count as one size larger for
// carrying)"), so the trait list IS the description. A pack slug or the
// pack's "odm-" copy of a bundled race resolves to the same entry.
export function describeRace(raceId: string, locale: Locale = "en"): string | null {
  const race = srdRaceFor(raceId);
  if (!race) return null;
  if (locale === "zh") {
    return race.traits.map((line) => speciesTraitName(race.id, line, locale)).join("。") + "。";
  }
  return race.traits.join(". ") + ".";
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
  const abilityTerm = ability?.term ?? skill.ability.toUpperCase();
  // The two names switch together or not at all: the Spanish and German
  // catalogs carry some skills untranslated ("Athletics": "Athletics") beside
  // every ability's name, and read "Athletics usa Fuerza" when each was
  // looked up alone.
  const skillRead = hasMessage(locale, skill.name) ? t(skill.name) : skill.name;
  const abilityRead = hasMessage(locale, abilityTerm) ? t(abilityTerm) : abilityTerm;
  const catalogNames = skillRead !== skill.name && abilityRead !== abilityTerm;
  const skillName = catalogNames ? skillRead : locale === "fr" && skill.fr ? skill.fr : skill.name;
  const abilityName = catalogNames ? abilityRead : locale === "fr" && ability?.fr ? ability.fr : abilityTerm;
  return `${t("{skill} uses {ability}.", { skill: skillName, ability: abilityName })} ${
    (ability?.short && hasMessage(locale, ability.short) ? t(ability.short) : locale === "fr" && ability?.shortFr ? ability.shortFr : ability?.short) ?? ""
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
export function describeContentEntry(data: Record<string, unknown> | undefined, focus?: string, t?: ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale }): string | null {
  if (!data) {
    return null;
  }
  const focusFeature = typeof data.feature === "string" ? data.feature.trim() : "";
  const focusText = textOf(data.feature_desc).trim();
  if (focus && focusFeature && focusText && textKey(focus) === textKey(focusFeature)) {
    return normalizeRulesText(`**${t ? t("Feature: {feature}", { feature: focusFeature }) : `Feature: ${focusFeature}`}.** ${focusText}`) || null;
  }
  // A species' trait asked by name: that trait's words alone, under a card
  // already titled with its name.
  const trait = focus ? speciesTraitWords(data, focus) : null;
  if (trait) {
    return normalizeRulesText(trait) || null;
  }
  const parts: string[] = [];
  for (const key of ["desc", "description", "traits", "benefits"]) {
    const text = textOf(data[key]);
    if (text.trim()) {
      parts.push(text);
      break;
    }
  }
  // A Level Up feat keeps its flavor line in desc and its rules in
  // effects_desc, one benefit per entry.
  const effects = textOf(data.effects_desc);
  if (effects.trim()) {
    const prerequisite = typeof data.prerequisite === "string" && data.prerequisite.trim()
      ? `*${t ? t("Prerequisite: {text}", { text: data.prerequisite.trim() }) : `Prerequisite: ${data.prerequisite.trim()}`}*\n\n`
      : "";
    parts.push(
      `${prerequisite}${effects
        .split("\n\n")
        .map((line) => `- ${line}`)
        .join("\n")}`,
    );
  }
  // A spell's row keeps what the M in "V, S, M" is, and what a higher slot
  // does, beside its text: the card of a spell showed neither.
  const material = spellMaterial(data);
  if (material) {
    parts.push(`**${t ? t("Components") : "Components"}.** ${material}`);
  }
  const higher = textOf(data.higher_level).trim();
  if (higher && !parts.join("\n").includes(higher.slice(0, 60))) {
    parts.push(`**${t ? t("At higher levels") : "At higher levels"}.** ${higher}`);
  }
  // A background's feature is a field of its own.
  const feature = typeof data.feature === "string" ? data.feature.trim() : "";
  const featureText = textOf(data.feature_desc).trim();
  if (feature && featureText) {
    parts.push(`**${t ? t("Feature: {feature}", { feature }) : `Feature: ${feature}`}.** ${featureText}`);
  } else if (feature) {
    parts.push(`**${t ? t("Feature: {feature}", { feature }) : `Feature: ${feature}`}.**`);
  }
  const joined = normalizeRulesText(parts.join("\n\n"));
  return joined ? joined : null;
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

// A pack row spells its flags "yes" and "no" (both truthy); a homebrew row
// keeps booleans.
const flagged = (value: unknown) =>
  value === true || value === 1 || (typeof value === "string" && /^(yes|true)$/i.test(value.trim()));

// Whether a spell's row says it takes concentration (a pack's "yes", a
// homebrew row's true): the spell tiles mark it (issue 252).
export function spellRowConcentrates(data: Record<string, unknown> | undefined): boolean {
  return Boolean(data && flagged(data.concentration));
}

// How long a spell lasts, as its row says it. "Concentration, up to 1 minute"
// says in one line what the flag beside it marks.
export function spellDuration(data: Record<string, unknown>): string {
  const said = String(data.duration ?? "").trim().replace(/^concentration,?\s*/i, "");
  return said.charAt(0).toUpperCase() + said.slice(1);
}

// "V, S, M (a pinch of sand)": nothing for a spell that takes no material, or
// whose row does not say which.
function spellMaterial(data: Record<string, unknown>): string {
  const components = spellComponents(data);
  const inside = /\(([^]+)\)\s*$/.exec(String(data.components ?? ""))?.[1];
  const material = (inside ?? (typeof data.material === "string" ? data.material : "")).trim().replace(/\.$/, "");
  return material && /\bM\b/.test(components) ? `${components} (${material.charAt(0).toLowerCase()}${material.slice(1)})` : "";
}

// V, S and M, without what the M is: that is in the spell's own text.
export function spellComponents(data: Record<string, unknown>): string {
  const said = String(data.components ?? "").replace(/\s*\(.*$/, "").trim();
  return /^none$/i.test(said) ? "" : said;
}

// The one-line summary shown under a spell's name in a picker: level, school,
// how it is cast, how long it lasts, what it takes, and the flags that change
// how it is cast.
export function spellSummary(data: Record<string, unknown> | undefined, t?: ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale }): string {
  if (!data) {
    return "";
  }
  const level = Number(data.level_int ?? data.level ?? 0);
  const school = String(
    (data.school as { name?: string })?.name ?? data.school ?? "",
  ).toLowerCase();
  if (t?.locale && hasContext(t.locale, "spell.metadata.range")) {
    const schoolName = t(school.charAt(0).toUpperCase() + school.slice(1));
    return [level === 0 ? t("{school} cantrip", { school: schoolName }) : t("level {level} {school}", { level, school: schoolName }),
      ...["casting_time", "range"].map(field => translateContext(t.locale!, String(data[field] ?? ""), field === "range" ? "spell.metadata.range" : "spell.metadata.casting_time")),
      translateContext(t.locale, spellDuration(data), "spell.metadata.duration"), spellComponents(data),
      flagged(data.concentration) ? t("Concentration") : "", flagged(data.ritual) ? t("Ritual") : ""].filter(Boolean).join(" · ");
  }
  const parts = [
    level === 0 ? `${school} cantrip` : `level ${level} ${school}`.trim(),
    String(data.casting_time ?? ""),
    String(data.range ?? ""),
    spellDuration(data),
    spellComponents(data),
    flagged(data.concentration) ? "concentration" : "",
    flagged(data.ritual) ? "ritual" : "",
  ].filter(Boolean);
  return parts.join(" · ");
}
