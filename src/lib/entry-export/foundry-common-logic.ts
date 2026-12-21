import { AI_LINE, type Clearance } from "./export-entry-logic.ts";
import { paragraphs } from "./entry-text-logic.ts";

// What the Foundry VTT dnd5e documents share: ids, descriptions in HTML,
// damage parts, activities and the flags that carry an entry's provenance.
// The documents follow the system's data model since its 4.0 release, where
// every roll an item makes is an activity (attack, save, damage, heal,
// utility); a document imported into an older system is read by its own
// migration. Pure.

type Json = Record<string, unknown>;

export const FLAG_SCOPE = "open-game-master";

export const DAMAGE_TYPES = new Set(["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"]);

// A document or activity id: sixteen letters and digits, the same every time
// the same entry is exported, so a second import of the file finds its own
// activities again.
export function foundryId(seed: string): string {
  const letters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let hash = 2166136261;
  let out = "";
  for (let round = 0; out.length < 16; round += 1) {
    for (const char of `${seed}#${round}`) {
      hash ^= char.codePointAt(0)!;
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    let value = hash;
    for (let digit = 0; digit < 4 && out.length < 16; digit += 1) {
      out += letters[value % letters.length];
      value = Math.floor(value / letters.length);
    }
  }
  return out;
}

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// A description: its paragraphs, the licence's notice and the model's part
// for everyone, and what the export could not carry in a GM-only block
// (the system shows a "secret" section to the GM alone).
export function descriptionHtml(text: string, clearance: Clearance & { ok: true }, lost: string[]): string {
  const body = paragraphs(text).map((part) => `<p>${escape(part)}</p>`);
  if (clearance.notice) body.push(`<p><em>${escape(clearance.notice)}</em></p>`);
  if (clearance.ai) body.push(`<p><em>${escape(AI_LINE)}</em></p>`);
  if (lost.length) {
    body.push(`<section class="secret"><p><strong>Not carried over from Open Game Master:</strong></p><ul>${lost.map((line) => `<li>${escape(line)}</li>`).join("")}</ul></section>`);
  }
  return body.join("");
}

// "2d6+3" as a part with its own formula, so the number is the block's and
// not one the system works out from an ability.
export function damagePart(dice: string, type: string): Json {
  const clean = dice.replace(/\s+/g, "").replace(/−/g, "-");
  const simple = /^(\d+)d(\d+)$/.exec(clean);
  const kind = type.toLowerCase();
  return simple
    ? { number: Number(simple[1]), denomination: Number(simple[2]), bonus: "", types: DAMAGE_TYPES.has(kind) ? [kind] : [], custom: { enabled: false, formula: "" }, scaling: { mode: "", number: null, formula: "" } }
    : { number: null, denomination: null, bonus: "", types: DAMAGE_TYPES.has(kind) ? [kind] : [], custom: { enabled: true, formula: clean }, scaling: { mode: "", number: null, formula: "" } };
}

export type Activation = { type: string; value: number | null; condition?: string };

const BLANK_TARGET = { template: { count: "", contiguous: false, type: "", size: "", width: "", height: "", units: "ft" }, affects: { count: "", type: "", choice: false, special: "" }, prompt: true, override: false };

export function activity(seed: string, type: "attack" | "save" | "damage" | "heal" | "utility", activation: Activation, extra: Json): Json {
  const id = foundryId(seed);
  return {
    _id: id,
    type,
    activation: { type: activation.type, value: activation.value, condition: activation.condition ?? "", override: false },
    consumption: { targets: [], scaling: { allowed: false, max: "" }, spellSlot: true },
    description: { chatFlavor: "" },
    duration: { concentration: false, value: "", units: "inst", special: "", override: false },
    effects: [],
    range: { units: "self", special: "", override: false },
    target: BLANK_TARGET,
    uses: { spent: 0, max: "", recovery: [] },
    sort: 0,
    ...extra,
  };
}

export function activities(list: Json[]): Json {
  return Object.fromEntries(list.map((entry) => [entry._id as string, entry]));
}

const ABILITY_WORDS: Record<string, string> = { strength: "str", dexterity: "dex", constitution: "con", intelligence: "int", wisdom: "wis", charisma: "cha" };

// A save a book's words describe: "DC 13 Dexterity saving throw, taking 22
// (4d10) fire damage on a failed save, or half as much damage on a
// successful one". Null when the words hold no save.
export function saveIn(text: string): { dc: number; ability: string; damage: Array<{ dice: string; type: string }>; half: boolean } | null {
  const save = /DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw/i.exec(text);
  if (!save) return null;
  const damage = [...text.matchAll(/\((\d+d\d+(?:\s*[+−-]\s*\d+)?)\)\s+(\w+) damage/gi)].map((match) => ({ dice: match[1], type: match[2].toLowerCase() }));
  return { dc: Number(save[1]), ability: ABILITY_WORDS[save[2].toLowerCase()], damage, half: /half as much/i.test(text) };
}

export function saveActivity(seed: string, activation: Activation, save: { ability: string; dc: number | null; damage: Array<{ dice: string; type: string }>; half: boolean }): Json {
  return activity(seed, "save", activation, {
    damage: { onSave: save.half ? "half" : "none", parts: save.damage.map((part) => damagePart(part.dice, part.type)) },
    save: { ability: [save.ability], dc: save.dc === null ? { calculation: "spellcasting", formula: "" } : { calculation: "", formula: String(save.dc) } },
  });
}

// "Fire Breath (Recharge 5–6)", "Spit (3/Day)": the uses a name prints.
export function usesInName(name: string): { name: string; uses: Json } | null {
  const recharge = /\s*\(Recharge (\d)(?:[–-]6)?\)\s*$/i.exec(name);
  if (recharge) return { name: name.slice(0, recharge.index), uses: { spent: 0, max: "1", recovery: [{ period: "recharge", type: "recoverAll", formula: recharge[1] }] } };
  const daily = /\s*\((\d+)\/Day(?: each)?\)\s*$/i.exec(name);
  if (daily) return { name: name.slice(0, daily.index), uses: { spent: 0, max: daily[1], recovery: [{ period: "day", type: "recoverAll", formula: "" }] } };
  return null;
}

export const NO_USES = { spent: 0, max: "", recovery: [] };

export function flagsOf(clearance: Clearance & { ok: true }, lost: string[]): Json {
  return {
    [FLAG_SCOPE]: {
      ...(clearance.provenance ? { provenance: clearance.provenance } : {}),
      licence: clearance.licence,
      ...(clearance.ai ? { aiContent: true } : {}),
      ...(lost.length ? { notExported: lost } : {}),
    },
  };
}

export function sourceOf(clearance: Clearance & { ok: true }, book: string): Json {
  return {
    book,
    page: "",
    custom: clearance.provenance?.source ?? "Open Game Master",
    license: clearance.licence === "own" ? "" : clearance.licence.toUpperCase(),
    rules: "2014",
  };
}
