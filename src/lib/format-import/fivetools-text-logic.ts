// 5etools text as plain words. Its strings carry inline tags,
// "{@spell fireball|phb}", "{@hit 5}", "{@damage 2d6 + 3}", and its prose
// is a tree of "entries" (named sections, lists, tables, insets). The
// workshop's fields hold plain text and the bestiary's attack reader reads
// the words a book prints ("Melee Weapon Attack: +5 to hit ... Hit: 10
// (2d6 + 3) slashing damage."), so each tag becomes those words, and the
// names a tag points at are collected for the server to look up in SRD 5.1.
// Pure.

export type TagRefs = { spell: Set<string>; creature: Set<string>; item: Set<string> };

export const emptyRefs = (): TagRefs => ({ spell: new Set(), creature: new Set(), item: new Set() });

const ATTACK_WORDS: Record<string, string> = {
  mw: "Melee Weapon Attack:",
  rw: "Ranged Weapon Attack:",
  "mw,rw": "Melee or Ranged Weapon Attack:",
  "rw,mw": "Melee or Ranged Weapon Attack:",
  ms: "Melee Spell Attack:",
  rs: "Ranged Spell Attack:",
  "ms,rs": "Melee or Ranged Spell Attack:",
  // The 2024 printing's words, read as the SRD 5.1's own.
  m: "Melee Weapon Attack:",
  r: "Ranged Weapon Attack:",
  "m,r": "Melee or Ranged Weapon Attack:",
};

const ABILITY_NAMES: Record<string, string> = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };

// Where a tag keeps the words it shows in place of its first part: most
// that name a thing ("{@creature goblin|mm|goblins}") at the third; a few
// further along; the rest ("{@quickref difficult terrain||3}", where the
// third part is a chapter) never.
const SHOWN_AT: Record<string, number> = { quickref: 4, deity: 3, classFeature: 5, subclassFeature: 7, class: 5 };
const SHOWN_THIRD = new Set([
  "spell", "item", "creature", "condition", "disease", "background", "race", "optfeature", "feat", "reward", "psionic", "object", "trap",
  "hazard", "cult", "boon", "table", "variantrule", "action", "skill", "sense", "language", "vehicle", "card", "deck", "legroup",
  "itemProperty", "itemMastery", "status", "recipe", "facility", "charoption", "subclass",
]);

// The tags that name something the server can look up.
const REF_TAGS: Record<string, keyof TagRefs> = { spell: "spell", creature: "creature", item: "item" };

function tagWords(tag: string, body: string, refs: TagRefs | null): string {
  const parts = body.split("|");
  const first = (parts[0] ?? "").trim();
  switch (tag) {
    case "h":
      return "Hit: ";
    case "m":
      return "Miss: ";
    case "hom":
      return "Hit or Miss: ";
    case "atk":
    case "atkr":
      return ATTACK_WORDS[first.toLowerCase()] ?? "Attack:";
    case "hit":
      return /^[+-]/.test(first) ? first : `+${first}`;
    case "dc":
      return `DC ${first}`;
    case "recharge":
      return first ? `(Recharge ${first}${first === "6" ? "" : "-6"})` : "(Recharge 6)";
    case "chance":
      return parts[1]?.trim() || `${first} percent`;
    case "d20":
      return parts[1]?.trim() || (/^[+-]/.test(first) ? first : `+${first}`);
    case "scaledice":
    case "scaledamage":
      return (parts[2] ?? first).trim();
    case "hitYourSpellAttack":
      return first || "your spell attack modifier";
    case "actSave":
      return `${ABILITY_NAMES[first.toLowerCase()] ?? first} Saving Throw:`;
    case "actSaveFail":
      return "Failure:";
    case "actSaveSuccess":
      return "Success:";
    case "actSaveSuccessOrFail":
      return "Failure or Success:";
    case "actTrigger":
      return "Trigger:";
    case "actResponse":
      return "Response:";
    case "note":
    case "b":
    case "bold":
    case "i":
    case "italic":
    case "s":
    case "strike":
    case "u":
    case "underline":
    case "sup":
    case "sub":
    case "kbd":
    case "code":
    case "style":
    case "font":
    case "color":
    case "highlight":
    case "help":
      return first;
    case "dice":
    case "damage":
    case "autodice":
      return (parts[1]?.trim() || first).replace(/\s*\+\s*/g, " + ").replace(/\s*-\s*/g, " - ");
    default: {
      const ref = REF_TAGS[tag];
      if (ref && refs && first) refs[ref].add(first);
      const at = SHOWN_AT[tag];
      if (at !== undefined) return (parts[at]?.trim() || first).trim();
      return ((SHOWN_THIRD.has(tag) ? parts[2]?.trim() : "") || first).trim();
    }
  }
}

const TAG = /\{@(\w+)(?:\s([^{}]*))?\}/;

// A string with every tag turned into its words, innermost first.
export function renderTags(value: unknown, refs: TagRefs | null = null): string {
  let text = typeof value === "string" ? value : typeof value === "number" ? String(value) : "";
  for (let guard = 0; guard < 2_000; guard += 1) {
    const match = TAG.exec(text);
    if (!match) break;
    text = text.slice(0, match.index) + tagWords(match[1], match[2] ?? "", refs) + text.slice(match.index + match[0].length);
  }
  return (
    text
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\s+([.,;:])/g, "$1")
      // The 2024 printing writes "Melee Attack Roll: +5, reach 5 ft.": the
      // attack reader reads a bonus "to hit".
      .replace(/(Attack:\s*[+-]\d+)(?!\s*to hit)/g, "$1 to hit")
      .trim()
  );
}

type Entry = string | number | Record<string, unknown> | null | undefined;

const asArray = (value: unknown): Entry[] => (Array.isArray(value) ? (value as Entry[]) : value === undefined || value === null ? [] : [value as Entry]);

function cellText(cell: unknown, refs: TagRefs | null): string {
  if (cell && typeof cell === "object" && !Array.isArray(cell)) {
    const record = cell as Record<string, unknown>;
    if (record.type === "cell") {
      const roll = record.roll as Record<string, unknown> | undefined;
      if (roll) return roll.exact !== undefined ? String(roll.exact) : `${roll.min ?? ""}-${roll.max ?? ""}`;
      return entriesText(record.entry, refs).join(" ");
    }
  }
  return entriesText(cell, refs).join(" ");
}

// The paragraphs an entries tree holds, each a line: a named section opens
// with its name ("Nimble Escape. The goblin can..."), a list's items are
// bulleted, a table is its rows.
export function entriesText(value: unknown, refs: TagRefs | null = null, depth = 0): string[] {
  if (depth > 12) return [];
  const out: string[] = [];
  for (const entry of asArray(value)) {
    if (typeof entry === "string" || typeof entry === "number") {
      const line = renderTags(entry, refs);
      if (line) out.push(line);
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const name = renderTags(record.name, refs);
    switch (record.type) {
      case "list": {
        for (const item of asArray(record.items)) {
          const lines = entriesText(item, refs, depth + 1);
          if (lines.length) out.push(`• ${lines.join(" ")}`);
        }
        break;
      }
      case "item":
      case "itemSub":
      case "itemSpell": {
        const body = entriesText(record.entries ?? record.entry, refs, depth + 1).join(" ");
        out.push([name ? `${name.replace(/[.:]$/, "")}.` : "", body].filter(Boolean).join(" "));
        break;
      }
      case "table": {
        if (name || record.caption) out.push(renderTags(record.caption ?? record.name, refs));
        const labels = asArray(record.colLabels).map((label) => renderTags(label, refs));
        if (labels.some(Boolean)) out.push(labels.join(" | "));
        for (const row of asArray(record.rows)) {
          const cells = Array.isArray(row) ? row : asArray((row as Record<string, unknown> | null)?.row);
          out.push(cells.map((cell) => cellText(cell, refs)).join(" | "));
        }
        break;
      }
      case "inline":
      case "inlineBlock":
        out.push(entriesText(record.entries, refs, depth + 1).join(" "));
        break;
      case "link":
        out.push(renderTags(record.text, refs));
        break;
      case "dice":
        out.push(asArray(record.toRoll).map((die) => (die && typeof die === "object" ? `${(die as Record<string, unknown>).number ?? 1}d${(die as Record<string, unknown>).faces ?? 6}` : String(die))).join(" + "));
        break;
      case "abilityDc":
        out.push(`${name || "Spell"} save DC = 8 + your proficiency bonus + your ${asArray(record.attributes).map((key) => ABILITY_NAMES[String(key)] ?? key).join(" or ")} modifier`);
        break;
      case "abilityAttackMod":
        out.push(`${name || "Spell"} attack modifier = your proficiency bonus + your ${asArray(record.attributes).map((key) => ABILITY_NAMES[String(key)] ?? key).join(" or ")} modifier`);
        break;
      case "refClassFeature":
      case "refSubclassFeature":
      case "refOptionalfeature": {
        const ref = String(record.classFeature ?? record.subclassFeature ?? record.optionalfeature ?? "").split("|")[0];
        if (ref) out.push(ref);
        break;
      }
      case "image":
      case "gallery":
      case "hr":
      case "flowchart":
        break;
      case "statblock":
      case "statblockInline":
        if (name || record.dataType) out.push(name || renderTags(record.dataType, refs));
        break;
      default: {
        // entries, section, inset, insetReadaloud, variant, variantSub,
        // quote, options and anything newer that holds entries.
        const body = entriesText(record.entries ?? record.items ?? record.entry, refs, depth + 1);
        if (!body.length) {
          if (name) out.push(name);
          break;
        }
        if (name) {
          out.push(`${name.replace(/[.:]$/, "")}. ${body[0]}`);
          out.push(...body.slice(1));
        } else {
          out.push(...body);
        }
      }
    }
  }
  return out.filter((line) => line.trim());
}

// The same, as one text with a blank line between paragraphs.
export function entriesProse(value: unknown, refs: TagRefs | null = null): string {
  return entriesText(value, refs).join("\n\n");
}

// The die range a table's first cell gives ("1", "2-3", "01-05", "00" for
// 100), or null when the cell is not one.
export function rollRange(cell: string): { min: number; max: number } | null {
  const match = /^\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*$/.exec(cell);
  if (!match) return null;
  const value = (digits: string) => (Number(digits) === 0 ? 100 : Number(digits));
  const min = value(match[1]);
  const max = match[2] ? value(match[2]) : min;
  return { min: Math.min(min, max), max: Math.max(min, max) };
}
