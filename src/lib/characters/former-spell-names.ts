import { renameHomebrewDataRefs } from "@/lib/homebrew/data-refs";
import { renameSheetRefs, type SheetRenamer } from "@/lib/homebrew/sheet-refs";
import { textKey } from "@/lib/language/text-logic";
import type { HomebrewKind } from "@/lib/schemas/homebrew";

// The names the checklist and the subclass tables gave these spells until
// they took the SRD's, which drops the wizard. A character built then still
// holds the old name, and much of the sheet is matched by name: a grant
// against the spells prepared (grantedSpellsOf), a feat's free cast, a
// Signature Spell and a Spell Mastery pick against the spell cast. So the
// whole sheet is read under the new names at once, never one list of it.
// Arcane Hand already led the checklist; only the subclass table held its old
// name. The old names stay the checklist's aliases, so asking by one still
// finds the spell.
//
// Pure, and read by the server alone: a page is sent sheets already healed.
export const FORMER_SPELL_NAMES: Readonly<Record<string, string>> = {
  "Bigby's Hand": "Arcane Hand",
  "Drawmij's Instant Summons": "Instant Summons",
  "Evard's Black Tentacles": "Black Tentacles",
  "Leomund's Secret Chest": "Secret Chest",
  "Leomund's Tiny Hut": "Tiny Hut",
  "Melf's Acid Arrow": "Acid Arrow",
  "Mordenkainen's Faithful Hound": "Faithful Hound",
  "Mordenkainen's Magnificent Mansion": "Magnificent Mansion",
  "Mordenkainen's Private Sanctum": "Private Sanctum",
  "Mordenkainen's Sword": "Arcane Sword",
  "Nystul's Magic Aura": "Arcanist's Magic Aura",
  "Otiluke's Freezing Sphere": "Freezing Sphere",
  "Otiluke's Resilient Sphere": "Resilient Sphere",
  "Otto's Irresistible Dance": "Irresistible Dance",
  "Rary's Telepathic Bond": "Telepathic Bond",
  "Tasha's Hideous Laughter": "Hideous Laughter",
  "Tenser's Floating Disk": "Floating Disk",
};

const CURRENT = new Map(Object.entries(FORMER_SPELL_NAMES).map(([former, name]) => [textKey(former), name] as const));
// A former name as a feature's name writes it ("Tasha's Hideous Laughter"), a
// card's id ("spell:tasha s hideous laughter") or a counter's
// ("free_cast_tasha_s_hideous_laughter").
const FORMER = [...CURRENT.keys()].map((key) => key.replace(/ /g, "[^a-z0-9]")).join("|");
const HELD = new RegExp(FORMER, "i");
const EVERY = new RegExp(FORMER, "gi");

const currentRef: SheetRenamer = (kind, name) => (kind === "spell" ? CURRENT.get(textKey(name)) ?? name : name);

const inWords = (text: string) => text.replace(EVERY, (former) => CURRENT.get(textKey(former)) ?? former);
// The same in an id, whose words are lower case and joined by one character.
const inId = (id: string) =>
  id.replace(EVERY, (former) => {
    const words = former.replace(/[^a-z0-9]/g, " ");
    return textKey(CURRENT.get(words) ?? former).replace(/ /g, /[^a-z0-9]/.exec(former)?.[0] ?? " ");
  });

// Whether any of a stored sheet's JSON holds a former name, so a sheet with
// none (nearly every one) is read without being walked.
export function holdsFormerSpellName(...stored: Array<string | null | undefined>): boolean {
  return stored.some((json) => Boolean(json) && HELD.test(json!));
}

type Counter = { max: number; used: number };
type Named = {
  features?: Array<{ name: string }>;
  resources?: Record<string, Counter> | null;
  handLayout?: { fan: string[]; known: string[] };
  concentratingOn?: string | null;
};

// The sheet with every former name read as today's: the spell lists, the
// feats' and the species' picks, an item's spell, the features that name a
// spell ("Free cast: Tasha's Hideous Laughter (Fey Touched)"), their counters
// with what is spent of them, and the Hand's arrangement.
//
// A spell being concentrated on keeps the name it was cast under until it
// ends: the zones and the conditions it laid are stored on the board and the
// enemies under that name, and end with it by that name.
export function withCurrentSpellNames<T extends object>(sheet: T): T {
  const named = sheet as T & Named;
  const { sheet: renamed } = renameSheetRefs(named, currentRef);
  const out: T & Named = { ...renamed };
  if ("concentratingOn" in named) {
    out.concentratingOn = named.concentratingOn;
  }
  if (Array.isArray(named.features)) {
    out.features = (out.features ?? []).map((feature) => ({ ...feature, name: inWords(feature.name) }));
  }
  if (named.resources) {
    const resources: Record<string, Counter> = {};
    for (const [id, state] of Object.entries(named.resources)) {
      const current = inId(id);
      const other = resources[current];
      resources[current] = other ? { max: Math.max(other.max, state.max), used: Math.max(other.used, state.used) } : state;
    }
    out.resources = resources;
  }
  if (named.handLayout) {
    const cards = (ids: string[]) => [...new Set(ids.map(inId))];
    out.handLayout = { ...named.handLayout, fan: cards(named.handLayout.fan), known: cards(named.handLayout.known) };
  }
  return out;
}

// A workshop entry's data as stored, with the spells it names read the same
// way: a subclass's grants and wider list, a class's own list, a species' and
// an item's spells. Picked from the checklist before the change, they hold
// the old names, and a sheet's spells are matched to them by name.
export function withCurrentEntrySpells(kind: HomebrewKind, stored: string, data: Record<string, unknown>): Record<string, unknown> {
  return holdsFormerSpellName(stored) ? renameHomebrewDataRefs(kind, data, currentRef).data : data;
}
