import { AFTER_ROLL_ROWS, type AfterRollRow } from "@/lib/dm/after-roll-table";
import { translate, type Locale } from "./translate";

function templateVars(template: string, text: string): Record<string, string> | null {
  const names: string[] = [];
  const pattern = template.split(/(\{\w+\})/).map((part) => {
    if (/^\{\w+\}$/.test(part)) {
      names.push(part.slice(1, -1));
      return "(.+?)";
    }
    return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }).join("");
  const match = new RegExp(`^${pattern}$`).exec(text);
  return match ? Object.fromEntries(names.map((name, index) => [name, match[index + 1]])) : null;
}

// Match only this option's registered English templates, not arbitrary text
// or actor names. Captured names/amounts are interpolated after translation.
export function afterRollDisplay(option: { id: string; label: string; note: string }, locale: Locale): { label: string; note: string } | null {
  if (locale !== "ru") return null;
  const row: AfterRollRow | undefined = AFTER_ROLL_ROWS.find((entry) => entry.id === option.id);
  if (!row) return null;
  const field = (text: string, templates: Array<string | undefined>) => {
    for (const template of templates) {
      if (!template) continue;
      const vars = templateVars(template, text);
      if (!vars) continue;
      for (const name of ["what", "roll"]) {
        if (vars[name]) vars[name] = translate(locale, vars[name], { context: "afterRoll.kind" });
      }
      return translate(locale, template, { ...vars, context: "afterRoll.text" });
    }
    return null;
  };
  const label = field(option.label, [row.label, row.otherLabel]);
  const note = field(option.note, [row.note, row.otherNote]);
  return label !== null && note !== null ? { label, note } : null;
}
