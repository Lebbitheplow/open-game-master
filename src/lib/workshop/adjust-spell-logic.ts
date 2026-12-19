import { DAMAGE_WORDS } from "@/lib/dm/save-effect";
import { AREA_SHAPES, type AreaShapeId, type SpellRecipe } from "@/lib/workshop/adjust-recipe-logic";

// A spell's quick changes: another damage type, another level, another shape.
// The block the engine casts from and the words the players read move
// together, so a fireball turned to cold says cold. Pure.

type Data = Record<string, unknown>;
const isObject = (value: unknown): value is Data => Boolean(value) && typeof value === "object" && !Array.isArray(value);

// ---- damage ----

const TYPE_KEYS = new Set(["damageType", "secondType", "type"]);

export function spellDamageTypes(data: Data): string[] {
  const found = new Set<string>();
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (isObject(value)) {
      for (const [key, entry] of Object.entries(value)) {
        if (TYPE_KEYS.has(key) && typeof entry === "string" && DAMAGE_WORDS.includes(entry)) found.add(entry);
        else walk(entry);
      }
    }
  };
  walk(data.mech);
  return [...found];
}

// Sentence by sentence, and only where that damage is spoken of: a fire that
// "ignites flammable objects" is the author's to reword.
function retype(text: string, from: string, to: string): string {
  return text.replace(/[^.]+\.?/g, (sentence) =>
    new RegExp(`\\b${from}\\b[^.]*\\bdamage\\b`, "i").test(sentence)
      ? sentence.replace(new RegExp(`\\b${from}\\b`, "gi"), (word) => (word[0] === word[0].toUpperCase() ? to[0].toUpperCase() + to.slice(1) : to))
      : sentence,
  );
}

function swapTypes(value: unknown, from: string, to: string): unknown {
  if (Array.isArray(value)) return value.map((entry) => (entry === from ? to : swapTypes(entry, from, to)));
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, TYPE_KEYS.has(key) && entry === from ? to : swapTypes(entry, from, to)]));
}

// ---- level ----

// "8d6" three times more "1d6" is "11d6"; taken away it never drops below
// one die. Dice of another size are left for the author.
function addDice(base: string, each: string, times: number): string {
  const step = /^(\d+)d(\d+)/.exec(each.replace(/\s+/g, ""));
  if (!step || !times) return base;
  let done = false;
  return base.replace(/(\d+)d(\d+)/g, (found, count: string, sides: string) => {
    if (done || sides !== step[2]) return found;
    done = true;
    return `${Math.max(1, Number(count) + Number(step[1]) * times)}d${sides}`;
  });
}

// What a level is worth is what the spell itself gives for a higher slot;
// one that gives nothing grows by a die of its own a level.
function relevel(value: unknown, times: number, level: number, words: Array<[string, string]>): unknown {
  if (Array.isArray(value)) return value.map((entry) => relevel(entry, times, level, words));
  if (!isObject(value)) return value;
  const out: Data = Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, relevel(entry, times, level, words)]));
  if (typeof value.baseLevel === "number") {
    out.baseLevel = level;
    for (const key of ["base", "dice"] as const) {
      const base = value[key];
      if (typeof base !== "string") continue;
      const die = /d(\d+)/.exec(base)?.[1];
      const each = typeof value.perSlotLevel === "string" ? value.perSlotLevel : die ? `1d${die}` : "";
      const next = addDice(base, each, times);
      if (next !== base) words.push([base, next]);
      out[key] = next;
    }
  }
  if (typeof value.count === "number" && typeof value.perSlotLevel === "number") {
    out.count = Math.max(1, value.count + value.perSlotLevel * times);
  }
  if (typeof value.flat === "number" && typeof value.perSlotLevel === "number") {
    out.flat = Math.max(1, value.flat + value.perSlotLevel * times);
  }
  return out;
}

const ordinal = (level: number) => `${level}${level === 1 ? "st" : level === 2 ? "nd" : level === 3 ? "rd" : "th"}`;

// ---- area ----

// Sizes that catch about as many creatures as each other, so a sphere turned
// to a cone is the same spell in another shape: equal ground covered, to the
// nearest five feet, and a line no longer than the longest published one.
function ground(shape: AreaShapeId, feet: number): number {
  switch (shape) {
    case "cube":
      return feet * feet;
    case "cone":
      return (feet * feet) / 2;
    case "line":
      return feet * 5;
    default:
      return Math.PI * feet * feet;
  }
}

export function sizeForShape(from: { shape: AreaShapeId; feet: number }, to: AreaShapeId): number {
  if (from.shape === to) return from.feet;
  const area = ground(from.shape, from.feet);
  const feet = to === "cube" ? Math.sqrt(area) : to === "cone" ? Math.sqrt(area * 2) : to === "line" ? area / 5 : Math.sqrt(area / Math.PI);
  return Math.min(to === "line" ? 120 : 300, Math.max(5, Math.round(feet / 5) * 5));
}

export function areaWords(shape: AreaShapeId, feet: number): string {
  switch (shape) {
    case "sphere":
      return `${feet}-foot-radius sphere`;
    case "cylinder":
      return `${feet}-foot-radius, 40-foot-high cylinder`;
    case "line":
      return `${feet}-foot line that is 5 feet wide`;
    default:
      return `${feet}-foot ${shape}`;
  }
}

const AREA_TEXT = /\b\d+-foot(?:[- ]radius)?(?:,? ?\d+-foot[- ](?:high|tall|wide))?[- ]?\s*(?:sphere|cube|cone|line|cylinder)\b(?: that is \d+ feet wide)?|\bline \d+ feet long and \d+ feet wide\b/i;

// The area the spell has, where it is one burst: a lasting cloud is laid by
// the published spell it runs as, whatever its block says.
export function spellArea(data: Data): { shape: AreaShapeId; feet: number } | null {
  const mech = isObject(data.mech) ? data.mech : {};
  if (mech.area !== true || !/^instant/i.test(String(data.duration ?? ""))) return null;
  const worded = /(\d+)-foot(?:[- ]radius)?(?:,? ?\d+-foot[- ](?:high|tall|wide))?[- ]?\s*(sphere|cube|cone|line|cylinder)\b/i.exec(`${String(data.range ?? "")} ${String(data.desc ?? "")}`);
  const line = /\bline (\d+) feet long\b/i.exec(String(data.desc ?? ""));
  const shape = AREA_SHAPES.find((value) => value === mech.areaShape) ?? AREA_SHAPES.find((value) => value === worded?.[2].toLowerCase()) ?? (line ? "line" : undefined);
  const feet = typeof mech.areaFeet === "number" && mech.areaFeet > 0 ? mech.areaFeet : Number(worded?.[1] ?? line?.[1] ?? 0);
  return shape && feet ? { shape, feet } : null;
}

// ---- the whole recipe ----

export function applySpellRecipe(data: Data, recipe: SpellRecipe): Data {
  let out: Data = { ...data };
  let desc = String(data.desc ?? "");
  let higher = String(data.higher_level ?? "");
  const damage = recipe.damage;
  if (damage) {
    out.mech = swapTypes(out.mech, damage.from, damage.to);
    desc = retype(desc, damage.from, damage.to);
    higher = retype(higher, damage.from, damage.to);
  }
  const level = Number(data.level ?? 0);
  if (recipe.level && level >= 1 && recipe.level !== level) {
    const words: Array<[string, string]> = [];
    out = { ...out, level: recipe.level, mech: relevel(out.mech, recipe.level - level, recipe.level, words) };
    for (const [from, to] of words) desc = desc.split(new RegExp(`\\b${from.replace(/[+]/g, "\\s*\\+\\s*")}\\b`)).join(to);
    higher = higher
      .replace(new RegExp(`\\b${ordinal(level + 1)} level or higher\\b`, "gi"), `${ordinal(recipe.level + 1)} level or higher`)
      .replace(new RegExp(`\\babove ${ordinal(level)}\\b`, "gi"), `above ${ordinal(recipe.level)}`);
  }
  const area = recipe.area;
  const now = spellArea(data);
  if (area && now && (area.shape !== now.shape || area.feet !== now.feet)) {
    const words = areaWords(area.shape, area.feet);
    out.mech = { ...(isObject(out.mech) ? out.mech : {}), areaShape: area.shape, areaFeet: area.feet };
    desc = AREA_TEXT.test(desc) ? desc.replace(AREA_TEXT, words) : `${desc}\n\nIts area is a ${words}.`.trim();
    const fromCaster = area.shape === "cone" || area.shape === "line";
    const wasFromCaster = /^self\b/i.test(String(data.range ?? ""));
    if (fromCaster) out.range = `Self (${areaWords(area.shape, area.feet)})`;
    else if (wasFromCaster) out.range = "60 feet";
  }
  return { ...out, desc, ...(data.higher_level === undefined ? {} : { higher_level: higher }) };
}
