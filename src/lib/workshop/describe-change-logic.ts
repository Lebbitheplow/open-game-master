import { normalizeRecipe, type AdjustRecipe } from "@/lib/bestiary/adjust-logic";
import { dealtTypes, THEME_IDS, themeRefused } from "@/lib/bestiary/adjust-themes-logic";
import { attackLabel, abilityLabel } from "@/lib/bestiary/borrow";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { DRAGON_COLORS } from "@/lib/bestiary/half-dragon";
import { addTrait, DAMAGE_TYPES } from "@/lib/bestiary/kit";
import { MONSTER_NAME_MAX, TRAIT_MAX, type MonsterDraft } from "@/lib/bestiary/monster-draft";
import { PHYSICAL_TYPES } from "@/lib/dm/damage-logic";
import { containsPhrase, namesPattern, textKey } from "@/lib/language/text-logic";
import { replyJsonObject } from "@/lib/reply-json-logic";
import { adjustableItem, propertiesFor } from "@/lib/workshop/adjust-item-logic";
import { AREA_SHAPES, normalizeItemRecipe, normalizeSpellRecipe, propertyTypes, type ItemPropertyId, type ItemRecipe, type SpellRecipe } from "@/lib/workshop/adjust-recipe-logic";
import { spellArea, spellDamageTypes } from "@/lib/workshop/adjust-spell-logic";

// "Make this a swamp version": a change asked for in words, answered as the
// same picks the Adjust panel offers plus a name, a look, new names for its
// attacks and a trait or two. The model never writes a number: it chooses
// from what this creature, item or spell can take, every answer is checked
// against that, and what is left comes back as a list the author ticks.
// Pure: the one model call is src/lib/dm/describe-change.ts.

type Data = Record<string, unknown>;

export type Suggestion =
  | { id: string; kind: "name"; to: string }
  | { id: string; kind: "desc"; to: string }
  | { id: string; kind: "rename"; from: string; to: string }
  | { id: string; kind: "trait"; line: string }
  // One pick of the panel's, as the recipe holds it.
  | { id: string; kind: "pick"; part: string; recipe: AdjustRecipe | ItemRecipe | SpellRecipe };

export const DESCRIBE_MAX = 300;

const words = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
// One of the options it was given, as they were spelled to it, without the
// words in brackets that explain one.
const choice = (value: unknown) => words(typeof value === "number" ? String(value) : value, 60).replace(/\s*\(.*$/, "").toLowerCase();

// ---- what the model is asked ----

export const DESCRIBE_SYSTEM = [
  "You adapt a creature, magic item or spell for a tabletop RPG, for a Game Master who accepts or refuses each change.",
  "Answer with one JSON object and nothing else, with every key listed, in that order.",
  'A key with options takes one of them. "none" means the request does not ask for that, and for most keys of most requests it is the right answer.',
  "Never write a number, a die or a DC of your own: the game works those out. Keep names short and concrete.",
].join(" ");

type Subject = { kind: "monster"; draft: MonsterDraft } | { kind: "item" | "spell"; name: string; data: Data };

const oneOf = (values: readonly string[]) => ["none", ...values].join(" | ");

// Every choice is asked for and "none" is one of its answers. Left free to
// leave a key out, a small model filled them all: asked for a boss it made a
// minion too, with another damage type and a theme.
const ASKED = `"asked": in a few words, what the request wants changed`;

const damageAsk = (deals: readonly string[]) =>
  deals.length
    ? [
        ...(deals.length > 1 ? [`"damage_from", which of its damage types the request turns into another: ${oneOf(deals)}`] : []),
        `"damage_to", the damage type that fits the request better than ${deals.join(" or ")}: ${oneOf(DAMAGE_TYPES)}`,
      ]
    : [];

const PROPERTY_MEANS: Record<ItemPropertyId, string> = {
  elemental: "elemental (extra damage of one type)",
  bane: "bane (made to kill one kind of creature)",
  resistance: "resistance (guards its wearer against one damage type)",
  adamantine: "adamantine (turns critical hits)",
  silent: "silent (light and quiet to wear)",
};

function monsterAsk(draft: MonsterDraft): string[] {
  const stats = draft.stats;
  return [
    `The creature: ${draft.name}, a ${stats.size ?? "Medium"} ${stats.type ?? "monstrosity"}, challenge ${crLabel(stats.cr)}.`,
    stats.attacks.length ? `Its attacks: ${stats.attacks.map(attackLabel).join("; ")}.` : "",
    stats.specials?.length ? `Its abilities: ${stats.specials.map(abilityLabel).join("; ")}.` : "",
    "Keys:",
    ASKED,
    `"strength", as the request speaks of it: the same | weaker | tougher | much tougher | minion (a weak one of many) | elite (the best of its kind) | boss (the leader, or fights the party alone)`,
    ...damageAsk(dealtTypes(stats)),
    `"theme", the other kind of creature it becomes: ${oneOf(THEME_IDS.filter((id) => !themeRefused(stats, id) && id !== stats.type))}`,
    `"dragon", for a half-dragon: ${oneOf(DRAGON_COLORS)}`,
    `"name": a new name that fits`,
    `"look": one or two sentences on how it looks and behaves now`,
    `"renames": a list of {"from": one of its attacks or abilities above, "to": a name that fits better}, or []`,
    `"trait": {"name": a new trait, "text": one sentence on what it does, with no numbers}, or null when the request gives it nothing new to do`,
  ];
}

function itemAsk(name: string, data: Data): string[] {
  const offered = propertiesFor(data);
  return [
    `The item: ${name}. ${words(data.desc, 400)}`,
    "Keys:",
    ASKED,
    ...(offered.length ? [`"property", what it does besides: ${oneOf(offered.map((id) => PROPERTY_MEANS[id]))}`] : []),
    ...offered.filter((id) => propertyTypes(id).length).map((id) => `"${id}_type", for ${id}: ${oneOf(propertyTypes(id))}`),
    ...(adjustableItem(data) ? [`"bonus", its magic bonus, only when the request speaks of how strong it is: ${oneOf(["1", "2", "3"])}`] : []),
    `"name": a new name that fits`,
    `"look": one or two sentences on how it looks`,
  ];
}

function spellAsk(name: string, data: Data): string[] {
  return [
    `The spell: ${name}, level ${String(data.level ?? 1)}. ${words(data.desc, 600)}`,
    "Keys:",
    ASKED,
    ...damageAsk(spellDamageTypes(data)),
    Number(data.level ?? 0) >= 1 ? `"level", the spell level the request names: ${oneOf(["1", "2", "3", "4", "5", "6", "7", "8", "9"])}` : "",
    spellArea(data) ? `"shape", another shape the request names: ${oneOf(AREA_SHAPES)}` : "",
    `"name": a new name that fits`,
    `"look": one sentence on how the casting looks`,
  ];
}

export function describeAsk(subject: Subject, asked: string, setting: string): string {
  const lines = subject.kind === "monster" ? monsterAsk(subject.draft) : subject.kind === "item" ? itemAsk(subject.name, subject.data) : spellAsk(subject.name, subject.data);
  return [`Setting: ${setting}`, `The request: ${asked}`, ...lines, `The request again: ${asked}`].filter(Boolean).join("\n");
}

// ---- what came back ----

const rungsFor: Record<string, number> = { weaker: -1, tougher: 1, "much tougher": 3 };

// Which of its damage types turns into another: the one named, else the one
// that is no plain blow.
function turnedFrom(deals: readonly string[], named: string): string {
  return deals.find((type) => type === named) ?? deals.find((type) => !PHYSICAL_TYPES.includes(type)) ?? "";
}

function monsterSuggestions(draft: MonsterDraft, reply: Data, rungs: readonly number[]): Suggestion[] {
  const out: Suggestion[] = [];
  const stats = draft.stats;
  const pick = (part: string, recipe: AdjustRecipe) => {
    if (Object.keys(recipe).length) out.push({ id: part, kind: "pick", part, recipe });
  };
  const strength = choice(reply.strength);
  const power = rungsFor[strength];
  if (power) {
    const at = rungs.indexOf(stats.cr);
    const cr = at >= 0 ? rungs[Math.min(rungs.length - 1, Math.max(0, at + power))] : undefined;
    if (cr !== undefined && cr !== stats.cr) pick("cr", normalizeRecipe({ cr }));
  }
  pick("role", normalizeRecipe({ role: strength }));
  pick("damage", normalizeRecipe({ damage: { from: turnedFrom(dealtTypes(stats), choice(reply.damage_from)), to: choice(reply.damage_to) } }));
  const theme = normalizeRecipe({ theme: { id: choice(reply.theme), color: choice(reply.dragon) } }).theme;
  if (theme && !themeRefused(stats, theme.id)) pick("theme", { theme });
  const known = [...stats.attacks, ...(stats.specials ?? [])].map((row) => row.name);
  for (const row of Array.isArray(reply.renames) ? (reply.renames as Data[]).slice(0, 8) : []) {
    const name = known.find((entry) => textKey(entry) === textKey(words(row?.from, 80)));
    const to = words(row?.to, 60);
    if (name && to && textKey(name) !== textKey(to) && !known.some((entry) => textKey(entry) === textKey(to))) out.push({ id: `rename:${textKey(name)}`, kind: "rename", from: name, to });
  }
  const trait = (reply.trait && typeof reply.trait === "object" ? reply.trait : {}) as Data;
  const name = words(trait.name, 60).replace(/[.:]+$/, "");
  const text = words(trait.text, 300);
  // A number in it is one nobody balanced.
  if (name && text && !/\d/.test(text) && !stats.traits.some((line) => containsPhrase(line, name))) out.push({ id: `trait:${textKey(name)}`, kind: "trait", line: `${name}: ${text}`.slice(0, TRAIT_MAX) });
  return out;
}

function itemSuggestions(data: Data, reply: Data): Suggestion[] {
  const id = choice(reply.property);
  const recipe = normalizeItemRecipe({ bonus: Number(choice(reply.bonus)), property: { id, type: choice(reply[`${id}_type`]) } });
  return [
    ...(recipe.bonus && adjustableItem(data) ? [{ id: "bonus", kind: "pick" as const, part: "bonus", recipe: { bonus: recipe.bonus } }] : []),
    ...(recipe.property && propertiesFor(data).includes(recipe.property.id) ? [{ id: "property", kind: "pick" as const, part: "property", recipe: { property: recipe.property } }] : []),
  ];
}

function spellSuggestions(data: Data, reply: Data, sizeOf: (shape: string) => number | null): Suggestion[] {
  const out: Suggestion[] = [];
  const damage = normalizeSpellRecipe({ damage: { from: turnedFrom(spellDamageTypes(data), choice(reply.damage_from)), to: choice(reply.damage_to) } }).damage;
  if (damage) out.push({ id: "damage", kind: "pick", part: "damage", recipe: { damage } });
  const level = normalizeSpellRecipe({ level: Number(choice(reply.level)) }).level;
  if (level && Number(data.level ?? 0) >= 1 && level !== data.level) out.push({ id: "level", kind: "pick", part: "level", recipe: { level } });
  const shape = choice(reply.shape);
  const feet = sizeOf(shape);
  const area = feet ? normalizeSpellRecipe({ area: { shape, feet } }).area : undefined;
  if (area && area.shape !== spellArea(data)?.shape) out.push({ id: "area", kind: "pick", part: "area", recipe: { area } });
  return out;
}

// The model's reply as a list to tick, or null when none of it can be used.
export function readSuggestions(subject: Subject, raw: string, help: { rungs: readonly number[]; sizeOf: (shape: string) => number | null }): Suggestion[] | null {
  const reply = replyJsonObject(raw);
  if (!reply || typeof reply !== "object" || Array.isArray(reply)) return null;
  const source = reply as Data;
  const now = subject.kind === "monster" ? subject.draft.name : subject.name;
  const name = words(source.name, MONSTER_NAME_MAX);
  const look = words(source.look, 600);
  const out: Suggestion[] = [
    ...(name && textKey(name) !== textKey(now) ? [{ id: "name", kind: "name" as const, to: name }] : []),
    ...(subject.kind === "monster" ? monsterSuggestions(subject.draft, source, help.rungs) : subject.kind === "item" ? itemSuggestions(subject.data, source) : spellSuggestions(subject.data, source, help.sizeOf)),
    ...(look ? [{ id: "desc", kind: "desc" as const, to: look }] : []),
  ];
  return out.length ? out : null;
}

// ---- the ticked ones, applied ----

export function pickedRecipe<R>(recipe: R, ticked: readonly Suggestion[]): R {
  return ticked.reduce((current, entry) => (entry.kind === "pick" ? { ...current, ...entry.recipe } : current), recipe);
}

function renamed(draft: MonsterDraft, from: string, to: string): MonsterDraft {
  const key = textKey(from);
  const name = (value: string) => (textKey(value) === key ? to : value);
  // Whole words only: a "Bite" made "Gnaw" leaves a frostbite alone.
  const whole = namesPattern([from], "giu");
  const line = (value: string) => value.replace(whole, (found) => (found === found.toLowerCase() ? to.toLowerCase() : to));
  const stats = draft.stats;
  const entries = <T extends { name: string; desc: string }>(rows: T[]) => rows.map((row) => ({ ...row, name: line(row.name), desc: line(row.desc) }));
  return {
    ...draft,
    stats: {
      ...stats,
      attacks: stats.attacks.map((row) => ({ ...row, name: name(row.name) })),
      ...(stats.specials ? { specials: stats.specials.map((row) => ({ ...row, name: name(row.name) })) } : {}),
      ...(stats.routines ? { routines: stats.routines.map((steps) => steps.map((step) => ({ ...step, attack: name(step.attack) }))) } : {}),
      traits: stats.traits.map(line),
      ...(stats.fullTraits ? { fullTraits: stats.fullTraits.map(line) } : {}),
      ...(stats.fullLegendary ? { fullLegendary: stats.fullLegendary.map(line) } : {}),
      ...(stats.printed
        ? { printed: { ...stats.printed, traits: entries(stats.printed.traits), actions: entries(stats.printed.actions), reactions: entries(stats.printed.reactions), legendary: entries(stats.printed.legendary), ...(stats.printed.bonus ? { bonus: entries(stats.printed.bonus) } : {}) } }
        : {}),
    },
  };
}

export function applyToMonster(draft: MonsterDraft, ticked: readonly Suggestion[]): MonsterDraft {
  return ticked.reduce((current, entry) => {
    if (entry.kind === "name") return { ...current, name: entry.to };
    if (entry.kind === "trait") return addTrait(current, entry.line);
    if (entry.kind === "rename") {
      // A damage type picked beside it may have renamed the breath already.
      const held = [...current.stats.attacks, ...(current.stats.specials ?? [])].some((row) => textKey(row.name) === textKey(entry.from));
      return held ? renamed(current, entry.from, entry.to) : current;
    }
    return current;
  }, draft);
}

export function describedLook(ticked: readonly Suggestion[]): string | null {
  return ticked.find((entry) => entry.kind === "desc")?.to ?? null;
}
