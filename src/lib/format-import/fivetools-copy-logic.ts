// 5etools copies: an entity may be "this other one, changed", written as
// `_copy: { name, source, _mod: {...} }` with its own fields on top. The
// copy is resolved inside the file (a copy of a copy too); a copy of an
// entity the file does not carry keeps only its own fields and says what it
// was built on, so the review can offer that as its Match to SRD 5.1. The
// `_mod` operations are the ones the 5etools homebrew schema names for
// arrays and text; one this reader does not know is said, not guessed.
// Pure.

type Json = Record<string, unknown>;

export type CopyResult = {
  value: Json;
  // The name of the entity it copies, when the file does not carry it.
  missing: string | null;
  // Operations it could not apply, in plain words.
  unread: string[];
};

const keyOf = (name: unknown, source: unknown) => `${String(name ?? "").toLowerCase()}|${String(source ?? "").toLowerCase()}`;

const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

const nameOf = (item: unknown): string => (item && typeof item === "object" ? String((item as Json).name ?? "") : typeof item === "string" ? item : "");

function replaceText(value: unknown, pattern: RegExp, replacement: string): unknown {
  if (typeof value === "string") return value.replace(pattern, replacement);
  if (Array.isArray(value)) return value.map((entry) => replaceText(entry, pattern, replacement));
  if (value && typeof value === "object") {
    const out: Json = {};
    for (const [key, entry] of Object.entries(value as Json)) out[key] = key === "type" ? entry : replaceText(entry, pattern, replacement);
    return out;
  }
  return value;
}

const PROSE_PROPS = ["trait", "action", "bonus", "reaction", "legendary", "mythic", "legendaryHeader", "mythicHeader", "spellcasting", "variant", "entries", "entriesHigherLevel", "footer"];

const asList = (value: unknown): unknown[] => (Array.isArray(value) ? value : value === undefined ? [] : [value]);

// One operation on one property of the copy.
function applyMod(target: Json, prop: string, mod: Json, unread: string[]): void {
  const mode = String(mod.mode ?? "");
  const current = target[prop];
  switch (mode) {
    case "replaceTxt": {
      const flags = String(mod.flags ?? "g").replace(/[^gimsuy]/g, "");
      let pattern: RegExp;
      try {
        pattern = new RegExp(String(mod.replace ?? ""), flags.includes("g") ? flags : `${flags}g`);
      } catch {
        unread.push(`A text change ("${String(mod.replace ?? "")}") could not be read.`);
        return;
      }
      const replacement = String(mod.with ?? "");
      if (prop === "*") {
        // "*" is every block of prose, as 5etools reads it: never the name,
        // the type or the tags a "goblin" to "hobgoblin" change would break.
        for (const key of PROSE_PROPS) if (key in target) target[key] = replaceText(target[key], pattern, replacement);
      } else {
        target[prop] = replaceText(current, pattern, replacement);
      }
      return;
    }
    case "prependArr":
      target[prop] = [...asList(mod.items), ...asList(current)];
      return;
    case "appendArr":
      target[prop] = [...asList(current), ...asList(mod.items)];
      return;
    case "appendIfNotExistsArr": {
      const list = asList(current);
      const seen = new Set(list.map((item) => JSON.stringify(item)));
      target[prop] = [...list, ...asList(mod.items).filter((item) => !seen.has(JSON.stringify(item)))];
      return;
    }
    case "insertArr": {
      const list = [...asList(current)];
      const index = Math.max(0, Math.min(list.length, Number(mod.index ?? list.length)));
      list.splice(index, 0, ...asList(mod.items));
      target[prop] = list;
      return;
    }
    case "replaceArr": {
      const list = [...asList(current)];
      const replace = mod.replace;
      const index =
        replace && typeof replace === "object" && "index" in (replace as Json)
          ? Number((replace as Json).index)
          : list.findIndex((item) => nameOf(item).toLowerCase() === String(replace ?? "").toLowerCase() || item === replace);
      if (index < 0 || index >= list.length) {
        unread.push(`"${String(typeof replace === "object" ? JSON.stringify(replace) : replace)}" was to be replaced, and the copy has none.`);
        return;
      }
      list.splice(index, 1, ...asList(mod.items));
      target[prop] = list;
      return;
    }
    case "replaceOrAppendArr": {
      const list = [...asList(current)];
      const index = list.findIndex((item) => nameOf(item).toLowerCase() === String(mod.replace ?? "").toLowerCase());
      if (index >= 0) list.splice(index, 1, ...asList(mod.items));
      else list.push(...asList(mod.items));
      target[prop] = list;
      return;
    }
    case "removeArr": {
      const names = new Set(asList(mod.names).map((name) => String(name).toLowerCase()));
      const items = asList(mod.items).map((item) => JSON.stringify(item));
      target[prop] = asList(current).filter((item) => !names.has(nameOf(item).toLowerCase()) && !items.includes(JSON.stringify(item)));
      return;
    }
    case "setProp": {
      const path = String(mod.prop ?? "").split(".").filter(Boolean);
      if (!path.length) return;
      let at = (prop === "*" ? target : ((target[prop] ??= {}) as Json)) as Json;
      for (const step of path.slice(0, -1)) at = (at[step] ??= {}) as Json;
      at[path[path.length - 1]] = clone(mod.value);
      return;
    }
    case "scalarAddProp":
    case "scalarMultProp": {
      const holder = (prop === "*" ? target : target[prop]) as Json | undefined;
      if (!holder || typeof holder !== "object") return;
      const scale = (value: unknown) => {
        const number = Number(typeof value === "string" ? value.replace(/^\+/, "") : value);
        if (!Number.isFinite(number)) return value;
        const next = mode === "scalarAddProp" ? number + Number(mod.scalar ?? 0) : Math.floor(number * Number(mod.scalar ?? 1));
        return typeof value === "string" ? (next >= 0 ? `+${next}` : String(next)) : next;
      };
      const keys = mod.prop === "*" ? Object.keys(holder) : [String(mod.prop ?? "")];
      for (const key of keys) if (key in holder) holder[key] = scale(holder[key]);
      return;
    }
    case "addSenses": {
      const senses = asList(mod.senses).map((sense) => (sense && typeof sense === "object" ? `${(sense as Json).type} ${(sense as Json).range} ft.` : String(sense)));
      target.senses = [...asList(target.senses), ...senses];
      return;
    }
    case "addSkills":
    case "addSaves": {
      const field = mode === "addSkills" ? "skill" : "save";
      const extra = (mod.skills ?? mod.saves ?? {}) as Json;
      const prof = (key: string) => {
        const score = Number(target[key] ?? 10);
        const cr = String(target.cr && typeof target.cr === "object" ? (target.cr as Json).cr : target.cr ?? "0");
        const level = /\//.test(cr) ? 0 : Number(cr) || 0;
        const bonus = 2 + Math.floor(Math.max(0, level - 1) / 4);
        return Math.floor((score - 10) / 2) + bonus * (Number(extra[key]) || 1);
      };
      const own = { ...((target[field] ?? {}) as Json) };
      const SKILL_ABILITY: Record<string, string> = {
        acrobatics: "dex", "animal handling": "wis", arcana: "int", athletics: "str", deception: "cha", history: "int", insight: "wis",
        intimidation: "cha", investigation: "int", medicine: "wis", nature: "int", perception: "wis", performance: "cha",
        persuasion: "cha", religion: "int", "sleight of hand": "dex", stealth: "dex", survival: "wis",
      };
      for (const key of Object.keys(extra)) {
        const ability = mode === "addSkills" ? SKILL_ABILITY[key] : key;
        if (!ability) continue;
        const value = prof(ability);
        own[key] = value >= 0 ? `+${value}` : String(value);
      }
      target[field] = own;
      return;
    }
    case "addSpells":
    case "replaceSpells":
    case "removeSpells":
      unread.push("Its spellcasting was changed by the copy; the spells listed are the original's.");
      return;
    default:
      unread.push(`A change of the "${mode || "unknown"}" kind to its ${prop === "*" ? "text" : prop} could not be applied.`);
  }
}

// Every entity of one kind with its copies resolved, in the file's order.
export function resolveCopies(list: Json[]): CopyResult[] {
  const byKey = new Map<string, Json>();
  for (const entity of list) byKey.set(keyOf(entity.name, entity.source), entity);
  const done = new Map<Json, CopyResult>();
  const resolving = new Set<Json>();
  const resolve = (entity: Json): CopyResult => {
    const known = done.get(entity);
    if (known) return known;
    const copy = entity._copy as Json | undefined;
    if (!copy || typeof copy !== "object") {
      const result = { value: entity, missing: null, unread: [] };
      done.set(entity, result);
      return result;
    }
    const unread: string[] = [];
    const base = byKey.get(keyOf(copy.name, copy.source)) ?? [...byKey.values()].find((other) => String(other.name ?? "").toLowerCase() === String(copy.name ?? "").toLowerCase() && other !== entity);
    let value: Json;
    let missing: string | null = null;
    if (base && !resolving.has(base)) {
      resolving.add(entity);
      const parent = resolve(base);
      resolving.delete(entity);
      unread.push(...parent.unread);
      missing = parent.missing;
      value = clone(parent.value);
      // What a copy never inherits: the original's identity and its own
      // copy instruction.
      delete value._copy;
      delete value.srd;
      delete value.basicRules;
    } else {
      value = {};
      missing = String(copy.name ?? "") || null;
    }
    const mods = (copy._mod ?? {}) as Json;
    for (const [prop, raw] of Object.entries(mods)) {
      for (const mod of asList(raw)) {
        if (typeof mod === "string") {
          // Shorthand: "remove" deletes the property.
          if (mod === "remove") delete value[prop];
          else unread.push(`A change of the "${mod}" kind to its ${prop} could not be applied.`);
        } else if (mod && typeof mod === "object") applyMod(value, prop, mod as Json, unread);
      }
    }
    for (const [key, field] of Object.entries(entity)) {
      if (key === "_copy") continue;
      value[key] = clone(field);
    }
    const result = { value, missing, unread };
    done.set(entity, result);
    return result;
  };
  return list.map(resolve);
}
