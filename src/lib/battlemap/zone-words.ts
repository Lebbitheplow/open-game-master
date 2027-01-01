// A spell area as a person reads it on the board: its name on the tag, and
// the line that says what it does. The server writes both in English
// (src/lib/dm/zone-view.ts) because the model reads the same words
// (zones-describe.ts), so they are read here, at display time. Pure, and it
// never imports the zone tables: the browser has no use for them.
import { chipName, conditionWord } from "@/lib/battlemap/hand-display";
import { contentName } from "@/lib/content/names";
import type { Locale } from "@/lib/messages-logic";
import { textKey } from "@/lib/language/text-logic";

export type WordsT = ((key: string, vars?: Record<string, string | number>) => string) & { locale?: Locale };

// The areas no rules table names: gear poured on the ground, what an area
// turns into, a subclass's or a genre's own. A closed list, so an area the
// table named itself (a workshop copy) is never read as a word of ours.
const NAMED: Readonly<Record<string, (t: WordsT) => string>> = {
  "caltrops": (t) => t("Caltrops"),
  "ball bearings": (t) => t("Ball Bearings"),
  "oil": (t) => t("Oil"),
  "burning oil": (t) => t("Burning Oil"),
  "burning web": (t) => t("Burning Web"),
  "frigid air": (t) => t("Frigid Air"),
  "ink cloud": (t) => t("Ink Cloud"),
  "blade of disaster": (t) => t("Blade of Disaster"),
  "tentacle of the deeps": (t) => t("Tentacle of the Deeps"),
  "spirit totem": (t) => t("Spirit Totem"),
  "spreading spores": (t) => t("Spreading Spores"),
  "eldritch cannon": (t) => t("Eldritch Cannon"),
  "dread lord": (t) => t("Dread Lord"),
  "wild surge": (t) => t("Wild Surge"),
  "smoke bomb": (t) => t("Smoke Bomb"),
  "gear swarm": (t) => t("Gear Swarm"),
  "dissolving mist": (t) => t("Dissolving Mist"),
  "dawnlight": (t) => t("Dawnlight"),
  "quarantine ring": (t) => t("Quarantine Ring"),
  "garden of grief": (t) => t("Garden of Grief"),
  "rat tide": (t) => t("Rat Tide"),
  "sanctified ground": (t) => t("Sanctified Ground"),
  "warding sigil": (t) => t("Warding Sigil"),
  "grounding rig": (t) => t("Grounding Rig"),
};

// An area's name in the reader's language: the spell's, the item's or the
// trap's from the rules tables, a feature's, then the list above. A name none
// of them knows stays as it was written.
export function zoneName(name: string, t: WordsT): string {
  const locale = t.locale ?? "en";
  if (locale === "en") return name;
  for (const table of ["spells", "items", "hazards"] as const) {
    const named = contentName(table, name, locale);
    if (named !== name) return named;
  }
  const feature = chipName(name, locale);
  if (feature !== name) return feature;
  const key = textKey(name);
  return Object.hasOwn(NAMED, key) ? NAMED[key](t) : name;
}

// The whole line on hover. An area sent without its summary (a server older
// than the field) shows the line it came with.
export function zoneLabel(zone: { spell: string; label: string; summary?: string }, t: WordsT): string {
  if ((t.locale ?? "en") === "en" || !zone.summary) return zone.label;
  return t("{name}: {what}", { name: zoneName(zone.spell, t), what: t(zone.summary) });
}

// What a Silence does to whoever stands in it (view-moves.ts addSilenceChips).
export const SILENCE_NOTE = "no sound inside: no spell with a verbal component, immune to thunder damage";

// A condition row of a figure (view-stage.ts): the server words most rows in
// the table's language already, but a condition's own name and the Silence
// chip are the engine's.
export function stageRowLabel(label: string, t: WordsT): string {
  const locale = t.locale ?? "en";
  if (locale === "en") return label;
  const silenced = /^Deafened \((.+)\)$/.exec(label);
  if (silenced) return t("Deafened ({spell})", { spell: zoneName(silenced[1], t) });
  return conditionWord(label, t, locale);
}

export function stageRowNote(note: string, t: WordsT): string {
  return note === SILENCE_NOTE ? t("no sound inside: no spell with a verbal component, immune to thunder damage") : note;
}
