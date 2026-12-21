// The names a GM's own AI client must take from the app's catalogs when it
// drafts into a workshop (src/lib/agents/authoring-tools.ts). The editors
// offer these as picks, so a person never types one the table does not
// know, and the routes take what they are sent. An agent has no picker: a
// damage type of "banana", a spell school of "chronomancy", a table row
// naming a monster nobody built, or a WorldForge type the world does not
// have would be saved and then quietly mean nothing at the table. Each is
// refused here with the field and the names that would do, so the agent
// fixes the call. Only fields a catalog covers whole are checked; free text
// the editors keep free (a condition immunity, a resistance note) stays so.
// Pure: the catalogs come in as arguments.

import { textKey } from "@/lib/language/text-logic";

type Args = Record<string, unknown>;

const key = (value: string) => textKey(value);

function refusal(error: string, field: string): string {
  return JSON.stringify({ error, field, retry: true, saved: null });
}

function listed(names: readonly string[], most = 24): string {
  const shown = names.slice(0, most).join(", ");
  return names.length > most ? `${shown} and ${names.length - most} more` : shown;
}

// A creature's attacks deal one of the damage types the engine resolves.
export function monsterCatalogProblem(draft: unknown, damageTypes: readonly string[]): string | null {
  const attacks = draft && typeof draft === "object" ? (draft as Args).attacks : undefined;
  if (!Array.isArray(attacks)) return null;
  const known = new Set(damageTypes.map(key));
  for (const [index, attack] of attacks.entries()) {
    const type = attack && typeof attack === "object" ? (attack as Args).type : undefined;
    if (typeof type === "string" && type.trim() && !known.has(key(type))) {
      return refusal(`"${type}" is not a damage type the table knows. Use one of ${listed(damageTypes)}.`, "draft.attacks." + index + ".type");
    }
  }
  return null;
}

export type ClassChoice = { id: string; name: string };

// A spell's school is one of the eight, and the classes that learn it are
// the books' classes or the GM's own, by the id the spell editor ticks.
export function spellCatalogProblem(data: unknown, schools: readonly string[], classes: readonly ClassChoice[]): string | null {
  if (!data || typeof data !== "object") return null;
  const { school, classes: sent } = data as Args;
  if (typeof school === "string" && school.trim() && !new Set(schools.map(key)).has(key(school))) {
    return refusal(`"${school}" is not a school of magic. Use one of ${listed(schools)}.`, "data.school");
  }
  if (Array.isArray(sent)) {
    const ids = new Set(classes.map((entry) => key(entry.id)));
    const stray = sent.find((entry) => typeof entry !== "string" || !ids.has(key(entry)));
    if (stray !== undefined) {
      const choices = classes.map((entry) => (key(entry.id) === key(entry.name) ? entry.id : `${entry.id} (${entry.name})`));
      return refusal(`"${String(stray)}" is not a class that can learn spells here. Use the ids ${listed(choices)}.`, "data.classes");
    }
  }
  return null;
}

export type RowRef = { kind: string; name: string };

// Every row that IS something names something this workshop or the books
// hold: a table rolls an existing table, a monster is in the bestiary or the
// books, an item on the shelf or in the books, a person in the cast, a lore
// entry by its title. `answers` is the lookup the caller makes per kind.
export function rowsCatalogProblem(refs: readonly RowRef[], answers: (ref: RowRef) => boolean): string | null {
  const where: Record<string, string> = {
    table: "a table in this workshop (draft that table first, or list them with odm_workshop_drafts what: tables)",
    monster: "a creature in your bestiary or the books (draft it first with odm_draft_monster, or list yours with odm_workshop_drafts what: monsters)",
    item: "an item on your homebrew shelf or in the books (draft it first with odm_draft_homebrew)",
    npc: "anyone in this workshop's cast",
    lore: "a lore entry in this workshop, by its title",
  };
  for (const ref of refs) {
    if (!answers(ref)) {
      return refusal(`The row "@${ref.kind}: ${ref.name}" names nothing: "${ref.name}" is not ${where[ref.kind] ?? "anything this workshop holds"}.`, "rows");
    }
  }
  return null;
}

// A WorldForge entry takes one of the world's own types.
export function worldTypeProblem(typeId: unknown, types: readonly ClassChoice[]): string | null {
  if (typeId === undefined) return null;
  if (typeof typeId === "string" && types.some((type) => type.id === typeId)) return null;
  const choices = types.map((type) => `${type.id} (${type.name})`);
  return refusal(`"${String(typeId)}" is not one of this world's types. Use one of ${listed(choices)}, or leave typeId out for the first.`, "typeId");
}

// A lore entry's category is one of the lore shelf's.
export function loreCategoryProblem(category: unknown, categories: readonly string[]): string | null {
  if (category === undefined || (typeof category === "string" && new Set(categories).has(category))) return null;
  return refusal(`"${String(category)}" is not a lore category. Use one of ${listed(categories)}.`, "category");
}
