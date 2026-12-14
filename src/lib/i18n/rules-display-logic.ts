// Render only exact pieces of known rules. Never substitute a similar spell
// or translate words inside an author's sentence.
import { displayText } from "./display";
import { translate, type Locale } from "./translate";
import { ruTables } from "./ru-tables";
import { normalizeRulesText } from "@/lib/help/rules-text";
import { classFeatureName, contentName } from "@/lib/content/names";
import { abilityDisplayName, classHealthText } from "./game-terms-logic";
import { damageTypeWord } from "@/lib/dm/damage-logic";

let dictionary: Record<string, string> | undefined;
let normalized = new Map<string, string>();
type ReviewedSpan = { paragraphs: number; english: string; russian: string };
let spans = new Map<string, ReviewedSpan[]>();
// Content descriptions normalise several equivalent trait-heading styles
// before reaching the dialog. Use that same normalisation for exact lookup
// so `_**Trait.**_` cannot leave part of a reviewed definition in English.
const rulesKey = (text: string) => normalizeRulesText(text).replace(/^(?:>[ \t]?)+/gm, "").replace(/^#{1,6}\s+/gm, "").replace(/^\s*[-*+]\s+/gm, "- ").replace(/\s*\{#[\w-]+\}/g, "").replace(/\s+/g, " ");
const inlineRule = (text: string) => text.replace(/^#{1,6}\s+/gm, "").replace(/\s*\{#[\w-]+\}/g, "");
function knownRules(text: string): string {
  const current = ruTables()?.display;
  if (current !== dictionary) {
    dictionary = current;
    normalized = new Map(Object.entries(current ?? {}).map(([en, ru]) => [rulesKey(en), ru]));
    spans = new Map();
    for (const [english, russian] of Object.entries(current ?? {})) {
      const paragraphs = normalizeRulesText(english).split(/\n\s*\n/);
      if (paragraphs.length < 2) continue;
      const first = rulesKey(paragraphs[0]);
      const candidates = spans.get(first) ?? [];
      candidates.push({ paragraphs: paragraphs.length, english: rulesKey(english), russian });
      spans.set(first, candidates);
    }
    for (const candidates of spans.values()) candidates.sort((a, b) => b.paragraphs - a.paragraphs);
  }
  return current?.[text] ?? normalized.get(rulesKey(text)) ?? translate("ru", text);
}

// An editor may project one unchanged published field, but must never scan
// fragments of a newly authored description for accidental dictionary hits.
export function reviewedRulesText(locale: Locale, text: string): string {
  return locale === "ru" ? knownRules(text) : text;
}

export function displayRulesText(locale: Locale, text: string, classId?: string): string {
  if (locale !== "ru") return displayText(locale, text);
  const whole = knownRules(text);
  if (whole !== text) return whole;
  const blocks = text.split(/(\n\s*\n)/);
  const out: string[] = [];
  for (let index = 0; index < blocks.length;) {
    const block = blocks[index];
    const header = block.split("\n").find(line => line.trim().startsWith("|"));
    const damageColumn = header?.split("|").findIndex(cell => cell.trim() === "Damage Type") ?? -1;
    // Info dialogs prepend metadata and append scaling. Match a reviewed
    // complete definition across its paragraphs before translating any of
    // those paragraphs individually. Only entire exact spans participate.
    const span = spans.get(rulesKey(block))?.find(candidate =>
      index + candidate.paragraphs * 2 - 1 <= blocks.length &&
      rulesKey(blocks.slice(index, index + candidate.paragraphs * 2 - 1).join("")) === candidate.english,
    );
    if (span) {
      out.push(span.russian, blocks[index + span.paragraphs * 2 - 1] ?? "");
      index += span.paragraphs * 2;
      continue;
    }
    const known = knownRules(block);
    const rendered = known !== block ? known : block.split("\n").map(line => {
      if (line.trim().startsWith("|")) {
        // Table cells are exact fields, never words substituted inside prose.
        return line.split(/(?<!\\)\|/).map((cell, column) => {
          const value = cell.trim();
          if (column === damageColumn) {
            const damage = damageTypeWord(value.toLowerCase(), locale);
            if (damage !== value.toLowerCase()) return cell.replace(value, damage);
          }
          const known = knownRules(value);
          const translated = known !== value ? inlineRule(known) : value.split(/(,\s*)/).map(part => {
            const rule = knownRules(part);
            if (rule !== part) return inlineRule(rule);
            const feature = classId ? classFeatureName(classId, part, locale) : abilityDisplayName(part, locale);
            if (feature !== part) return inlineRule(feature);
            const match = /^(\*\*|\*|_)?(.*?)(\*\*|\*|_)?$/.exec(part)!;
            const name = contentName("spells", match[2], locale);
            return name !== match[2] ? `${match[1] ?? ""}${name}${match[3] ?? ""}` : part;
          }).join("");
          return value ? cell.replace(value, translated) : cell;
        }).join("|");
      }
      const heading = /^(\s*(?:#{1,6}\s*|\*\*|[-*] ))(.+?)(\*\*)?$/.exec(line);
      if (heading) {
        const full = knownRules(line);
        const label = knownRules(heading[2]);
        const feature = label !== heading[2] ? label : classId ? classFeatureName(classId, label, locale) : abilityDisplayName(label, locale);
        return full !== line ? full : `${heading[1]}${feature.replace(/^#{1,6}\s+/, "")}${heading[3] ?? ""}`;
      }
      return knownRules(line);
    }).join("\n");
    out.push(rendered, blocks[index + 1] ?? "");
    index += 2;
  }
  return out.join("");
}

export function displayRulesMeta(locale: Locale, text: string): string {
  const exact = displayText(locale, text);
  if (locale !== "ru" || exact !== text) return exact;
  return text.split(" · ").map(part => {
    const health = classHealthText(part, locale);
    return health !== part ? health : part.split(/(, )/).map(value => displayText(locale, value)).join("");
  }).join(" · ");
}
