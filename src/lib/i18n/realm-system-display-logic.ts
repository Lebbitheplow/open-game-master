import templates from "./realm-system-templates.json";
import { contentName } from "@/lib/content/names";
import { coinCode, type Denomination } from "@/lib/srd/currency";
import { PASSAGE_RULES } from "@/lib/realms/passage-logic";
import { displayText } from "./display";
import { realmErrorDisplay } from "./realm-display-logic";
import { translate, type Locale } from "./translate";

const context = "realm.system-result";
const nothing = "Nothing moved: the clock and the march are as they were.";
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const spellLabels = Object.values(PASSAGE_RULES).map(rule => escape(rule.label)).sort((a, b) => b.length - a.length).join("|");
const frames = templates.map(row => {
  const names: number[] = [];
  let end = 0, pattern = "";
  for (const match of row.english.matchAll(/\{v(\d+)\}/g)) {
    pattern += escape(row.english.slice(end, match.index));
    const index = Number(match[1]), expression = row.variables[index];
    names.push(index);
    pattern += expression === "NOTHING_MOVED" ? `(${escape(nothing)})`
      : /^(Math\.|days$|others$|rule\.others$|dealt$|off\.percent$)/.test(expression) ? "(\\d+(?:\\.\\d+)?)"
        : expression === "label" || expression === "rule.label" ? `(${spellLabels})`
          : expression === "HIRED_VESSEL" ? "(sailing ship)"
          : expression === "where" ? "((?: on the [\\s\\S]+?)?)"
            : expression === "hereName" ? "((?: \\(the party is in [\\s\\S]+\\))?)"
            : expression === "who" ? "((?: \\([\\s\\S]+ and up to (?:eight|\\d+) others\\))?)"
              : expression.includes('" after rolling the familiarity table"') ? "((?: after rolling the familiarity table)?)"
                : expression === 'days === 1 ? "" : "s"' ? "(s?)" : "([\\s\\S]*?)";
    end = match.index + match[0].length;
  }
  pattern += escape(row.english.slice(end));
  return { ...row, names, whole: new RegExp(`^${pattern}$`), pattern: new RegExp(`^${pattern}(?=\\s|$)`) };
});

// Used only for engine-owned travel replies at the human console boundary.
// The registered complete frames come from the pinned upstream sources.
// An unknown line, extra authored suffix or a failed parse stays verbatim.
export function realmSystemText(raw: string, locale: Locale): string {
  if (locale !== "ru" || !raw) return raw;
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, { ...vars, context });
  const exact = realmErrorDisplay(raw, locale);
  if (exact !== raw) return exact;
  const varsFor = (row: typeof frames[number], match: RegExpExecArray): Record<string, string> => {
    const vars: Record<string, string> = {};
    row.names.forEach((index, at) => {
      let value = match[at + 1];
      const expression = row.variables[index];
      if (expression === "NOTHING_MOVED") value = t(nothing);
      else if (expression === 'days === 1 ? "" : "s"') value = "";
      else if (expression === "label" || expression === "rule.label") value = contentName("spells", value, locale);
      else if (expression.includes("formatPrice(")) value = value.replace(/\b(gp|sp|cp)\b/g, code => coinCode(code as Denomination, locale));
      else if (expression === "HIRED_VESSEL") value = displayText(locale, value[0].toUpperCase() + value.slice(1));
      else if (expression === "off.direction" || expression === "familiarity") value = t(value);
      else if (expression === 'roll.rolls.join(", then ")') value = value.split(", then ").join(", затем ");
      else if (expression.includes('"by sea" : "overland"')) value = t(value);
      else if (expression.includes('"portal" : "teleportation circle"')) value = translate(locale, value === "portal" ? "Portal" : "Teleportation circle");
      else if (expression === "where" && value.startsWith(" on the ")) value = t(" on the {plane}", { plane: value.slice(8) });
      else if (expression === "hereName" && value.startsWith(" (the party is in ")) value = t(" (the party is in {name})", { name: value.slice(18, -1) });
      else if (expression === "who") {
        const who = /^ \(([\s\S]+) and up to (eight|\d+) others\)$/.exec(value);
        if (who) value = t(" ({caster} and up to {count} others)", { caster: who[1], count: who[2] === "eight" ? 8 : who[2] });
      } else if (expression.includes('" after rolling the familiarity table"') && value) value = t(value);
      vars[`v${index}`] = value;
    });
    return vars;
  };
  const read = (rest: string, depth: number): string | null => {
    if (!rest) return "";
    if (depth > 30) return null;
    if (rest === nothing) return t(nothing);
    // Try the complete reply before its possible prefix: a person's name
    // or a place may itself contain full stops and spaces ("A. B.").
    for (const row of frames) {
      const match = row.whole.exec(rest);
      if (match) return t(row.english, varsFor(row, match));
    }
    for (const row of frames) {
      const match = row.pattern.exec(rest);
      if (!match || !match[0]) continue;
      const tail = rest.slice(match[0].length);
      const space = /^\s*/.exec(tail)![0];
      const next = read(tail.slice(space.length), depth + 1);
      if (next !== null) return t(row.english, varsFor(row, match)) + space + next;
    }
    return null;
  };
  const whole = read(raw, 0);
  if (whole !== null) return whole;
  if (raw.endsWith(` ${nothing}`)) {
    const head = raw.slice(0, -nothing.length - 1), shown = realmErrorDisplay(head, locale);
    if (head !== shown) return `${shown} ${t(nothing)}`;
  }
  return raw;
}

const tools = new Set(["travel", "move_party", "use_spell_slot", "cast_buff", "cast_at_enemy", "aoe_damage", "heal"]);
export function realmSystemResult(tool: string, result: unknown, locale: Locale): unknown {
  if (locale !== "ru" || !tools.has(tool) || !result || typeof result !== "object" || Array.isArray(result)) return result;
  const raw = result as Record<string, unknown>;
  let shown = raw;
  for (const key of ["note", "passage", "error"] as const) {
    if (typeof raw[key] !== "string") continue;
    const value = realmSystemText(raw[key], locale);
    if (value !== raw[key]) { if (shown === raw) shown = { ...raw }; shown[key] = value; }
  }
  return shown;
}
