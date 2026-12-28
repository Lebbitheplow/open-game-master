// What a spell of finding answers with (finding-spells-logic.ts): the words
// for what the caster learns, and for Detect Magic the magic the server
// itself knows of in the caster's scene, each with its school.

import type { Campaign } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { AURAS_LISTED, auraLine, findingOf, type KnownAura } from "@/lib/dm/finding-spells-logic";
import { sceneSheets } from "@/lib/dm/party-split";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { isMagicItem } from "@/lib/srd/magic-items";

// The spells in effect on the party and the magic items it carries: what a
// Detect Magic cast among them shows, as far as the record goes.
function knownAuras(campaign: Campaign, schoolOf: (spell: string) => string | null): KnownAura[] {
  const auras: KnownAura[] = [];
  for (const sheet of sceneSheets(campaign.id, listSheets(campaign.id)) as CharacterSheet[]) {
    for (const condition of sheet.conditions) {
      const school = schoolOf(condition);
      if (school) {
        auras.push({ what: condition, on: `on ${sheet.name}`, school });
      }
    }
    for (const item of sheet.equipment) {
      if (isMagicItem(item)) {
        auras.push({ what: item.name, on: `${sheet.name} carries it`, school: null });
      }
    }
  }
  return auras.slice(0, AURAS_LISTED);
}

// The fields a spell of finding adds to its cast's answer, {} for any other.
export function findingAnswer(campaign: Campaign, spell: string, schoolOf: (spell: string) => string | null): { learns?: string; auras?: string[] } {
  const finding = findingOf(spell);
  if (!finding) {
    return {};
  }
  const auras = finding.auras ? knownAuras(campaign, schoolOf).map(auraLine) : [];
  return { learns: finding.learns, ...(auras.length ? { auras } : {}) };
}
