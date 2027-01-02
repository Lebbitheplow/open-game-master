// The starter types offered when an author makes a new type (the factions
// design, step 4; ruled in the dev chat, 2026-12-29: "Kind of group:
// properties, with types as presets" and "Presets: Smoebo's seven, all
// editable, offered when you make a new type"). A preset is a starting
// point and nothing more: it fills the new type's form with a name, the
// Factions shelf, the reach its entries start with and two or three fields,
// and from there the type is the author's, to rename, change or empty. The
// game branches on none of them; it reads a faction's reach, wherever that
// came from.
//
// The names are generic so any genre can use them. No field asks for a
// person: who leads a group is a link ("leads", "led by"), which the world
// already reads and can keep hidden. A seat reuses the id the built-in
// Faction type gives it (f_seat), which a world pack's export reads. The
// other place-like fields (a garrison, a hideout, a meeting place) are
// short text: a line for somewhere nobody has made an entry of.
//
// Names are kept in English and shown through the catalogs, as the
// built-in types' are. Pure, no "@/" imports.
import type { FieldDef, WorldType } from "./model.ts";

type PresetField = Pick<FieldDef, "id" | "name" | "kind">;
export type TypePreset = { key: string; name: string; reach: NonNullable<WorldType["reach"]>; fields: readonly PresetField[] };

const text = (id: string, name: string): PresetField => ({ id, name, kind: "text" });
const FOUNDED: PresetField = { id: "f_founded", name: "Founded", kind: "year" };

export const FACTION_PRESETS: readonly TypePreset[] = [
  { key: "government", name: "Government", reach: "nation", fields: [text("f_seat", "Seat of power"), text("f_rule", "Form of rule"), FOUNDED] },
  { key: "force", name: "Armed force", reach: "region", fields: [text("f_numbers", "Numbers under arms"), text("f_garrison", "Garrison"), text("f_colours", "Colours or banner")] },
  { key: "guild", name: "Guild or company", reach: "city", fields: [text("f_trade", "Line of trade"), text("f_seat", "Headquarters"), FOUNDED] },
  { key: "house", name: "House or family", reach: "region", fields: [text("f_seat", "Seat"), text("f_motto", "Motto"), text("f_arms", "Arms or sigil")] },
  { key: "order", name: "Order (faith or creed)", reach: "region", fields: [text("f_creed", "Creed"), text("f_seat", "Seat"), FOUNDED] },
  { key: "outlaws", name: "Outlaw band", reach: "local", fields: [text("f_hideout", "Hideout"), text("f_wanted", "Wanted for"), text("f_mark", "Mark or sign")] },
  { key: "alliance", name: "Alliance or league", reach: "nation", fields: [text("f_meets", "Meeting place"), text("f_terms", "Terms of the pact"), FOUNDED] },
];

// A new type's form filled from a preset: its id and colour stay the
// form's own.
export function typeFromPreset(key: string, blank: Pick<WorldType, "id" | "color">): WorldType | null {
  const preset = FACTION_PRESETS.find((entry) => entry.key === key);
  if (!preset) return null;
  return {
    id: blank.id,
    color: blank.color,
    name: preset.name,
    shelf: "faction",
    loreCategory: "other",
    reach: preset.reach,
    fields: preset.fields.map((field) => ({ ...field, options: [], authorOnly: false, role: "" })),
  };
}
