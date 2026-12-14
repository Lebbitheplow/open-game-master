import { describeContentEntry } from "@/lib/help";
import { backgroundFeatureLabel } from "@/lib/content/names";
import { textKey } from "@/lib/language/text-logic";
import { displayRulesText } from "./rules-display-logic";
import { translate, type Locale } from "./translate";

type PublishedEntry = { source?: string; slug?: string; name?: string; data?: Record<string, unknown> };

// Open5e v2 separates a feat's flavor, prerequisites and benefits, and a
// background's flavor, feature title and feature body. Project each complete
// source field before assembling its display markup. An English generated
// heading must not prevent an already translated body from being found.
// The canonical English assembler, user data and foreign rendering are unchanged.
export function structuredPublishedDescription(kind: string, entry: PublishedEntry | undefined, locale: Locale, focus?: string): string | null | undefined {
  if (locale !== "ru" || entry?.source !== "open5e" || !entry.data) return undefined;
  const data = entry.data;
  if (kind === "items") {
    // The assembler normalizes source Markdown, including table captions.
    // Look up each unchanged published field before its spelling changes.
    const projected = { ...data };
    let changed = false;
    for (const key of ["desc", "description", "traits", "benefits"]) {
      const source = data[key];
      if (typeof source !== "string") continue;
      const russian = displayRulesText(locale, source);
      if (russian !== source) {
        projected[key] = russian;
        changed = true;
      }
    }
    return changed ? describeContentEntry(projected, focus) : undefined;
  }
  if (!["feats", "backgrounds"].includes(kind)) return undefined;
  const sourceText = (value: unknown) => describeContentEntry({ desc: value }) ?? "";
  const project = (value: unknown) => displayRulesText(locale, sourceText(value));
  const feature = typeof data.feature === "string" ? data.feature.trim() : "";
  const featureText = sourceText(data.feature_desc);
  const featurePart = feature ? `**${translate(locale, "Feature: {feature}", {
    feature: backgroundFeatureLabel(entry.slug ?? entry.name ?? "", feature, locale),
  })}.**${featureText ? ` ${displayRulesText(locale, featureText)}` : ""}` : "";
  if (focus && feature && featureText && textKey(focus) === textKey(feature)) return featurePart;

  const primary = { ...data };
  delete primary.feature;
  delete primary.feature_desc;
  delete primary.effects_desc;
  const parts = [displayRulesText(locale, describeContentEntry(primary) ?? "")].filter(Boolean);
  const effects = sourceText(data.effects_desc);
  const prerequisite = sourceText(data.prerequisite);
  if (prerequisite) {
    const translated = project(data.prerequisite);
    // Some sources put their entire rule in this field with no effects_desc.
    // Some already carry the metadata label. Preserve both without duplication.
    parts.push(/^Prerequisite:\s*/i.test(prerequisite) && translated !== prerequisite
      ? translated : translate(locale, "Prerequisite: {text}", { text: translated }));
  }
  if (effects) {
    parts.push(displayRulesText(locale, effects).split(/\n\s*\n/)
      .map(benefit => `- ${benefit.trim().replace(/^[-*+]\s+/, "")}`).join("\n"));
  }
  if (featurePart) parts.push(featurePart);
  return parts.join("\n\n") || null;
}
