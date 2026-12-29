// SRD 5.1, Command Word: "A command word is a word or phrase that must be
// spoken for an item to work. A magic item that requires a command word can't
// be activated in an area where sound is prevented, as in the area of the
// silence spell." Which items need one is their row's to say (GearDef.spoken,
// read from the item's own text by scripts/generate-magic-items.mjs), and
// someone who cannot speak says none: the gagged and the silenced, and a druid
// in beast form or a polymorphed creature ("it can't speak", Polymorph).
//
// Pure: use_item asks it (item-use.ts, kindle-item.ts) and the Hand shuts the
// item's card in the same words.
import { MUTE } from "@/lib/dm/cast-rules";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet, EquipmentItem } from "@/lib/schemas/sheet";
import { itemRunsAs } from "@/lib/srd/item-row";
import { gearDefNamed, gearDefOfRow } from "@/lib/srd/magic-gear";

// `silence`: who cast the Silence they stand in ("" for one nobody named), or
// null outside any (zone-rules.ts silenceAround).
export function commandWordProblem(sheet: Pick<CharacterSheet, "name" | "conditions" | "wildShape">, item: EquipmentItem, silence: string | null): string | null {
  const def = gearDefOfRow(item);
  // A workshop copy says what it does and not that it is spoken to: the
  // published item it works as does (item-row.ts itemRunsAs).
  if (!def?.spoken && !gearDefNamed(itemRunsAs(item) ?? "")?.spoken && !def?.weapon?.kindles) {
    return null;
  }
  if (silence !== null) {
    return `${item.name} works by a command word, and ${sheet.name} stands inside ${silence ? `${silence}'s ` : ""}Silence, where no sound is made. Nothing was spent.`;
  }
  const mute = sheet.conditions.find((entry) => MUTE.includes(textKey(entry))) ?? (sheet.wildShape ? `in the form of a ${sheet.wildShape.form}` : null);
  return mute ? `${item.name} works by a command word, and ${sheet.name} is ${mute}: they cannot speak it. Nothing was spent.` : null;
}
