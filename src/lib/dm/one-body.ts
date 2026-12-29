// One person stands in a fight once. A person of the Cast can reach a fight
// by more than one door: as a guest or companion with a character sheet, as
// the NPC whose record says they go where the party goes
// (party-npcs-fight.ts), and as an arrival the storyteller names
// (encounter-spawn.ts). A lasting companion's sheet is linked to its NPC row;
// a guest's is not (companion-npcs.ts), so a guest whose record also said
// "with the party" took the field twice, once by each. These say whether two
// of the doors lead to the same person. Must not import encounter-tools,
// encounter-spawn or companion-tools (they import this).

import { resolveMonster } from "@/lib/bestiary";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEnemies, type EncounterEnemy } from "@/lib/db/encounters";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type Person = { id: string; name: string; aliases: string[] };

// The Cast member a name belongs to: by name, else by an alias only one of
// them has. Never by likeness: two people may share a first name.
export function personNamed<P extends Person>(cast: readonly P[], name: string): P | null {
  const wanted = textKey(name);
  if (!wanted) {
    return null;
  }
  const byName = cast.find((npc) => textKey(npc.name) === wanted);
  if (byName) {
    return byName;
  }
  const byAlias = cast.filter((npc) => npc.aliases.some((alias) => textKey(alias) === wanted));
  return byAlias.length === 1 ? byAlias[0] : null;
}

// Those of the Cast who have a character sheet at this table: the sheet
// stands for them in a fight, or stays away for them. A creature a spell
// made is nobody of the Cast, whatever it is called.
export function castWithSheets(campaignId: string, cast: readonly Person[]): Set<string> {
  return new Set(
    listSheets(campaignId).flatMap((sheet) => {
      const npc = sheet.summon ? null : personNamed(cast, sheet.name);
      return npc ? [npc.id] : [];
    }),
  );
}

// A roster that names a companion or guest of the party as one of its
// creatures would put a second figure of them on the board. Refused before
// anything is created; null when it names none. One who fights against the
// party as their own sheet (sheet-foes.ts) is asked for by `monster` and is
// not this.
export function companionInRoster(
  campaign: Pick<Campaign, "id">,
  requests: ReadonlyArray<{ monster: string; name?: string; count?: number }>,
): ToolError | null {
  const companions = listSheets(campaign.id).filter((sheet) => sheet.isCompanion && !sheet.summon);
  if (!companions.length) {
    return null;
  }
  const cast = listNpcs(campaign.id);
  const personOf = (name: string) => personNamed(cast, name)?.id ?? "";
  for (const request of requests) {
    const name = request.name?.trim() ?? "";
    if (!name || (request.count ?? 1) !== 1) {
      continue;
    }
    const person = personOf(name);
    const same = (sheet: CharacterSheet) => textKey(sheet.name) === textKey(name) || (person !== "" && personOf(sheet.name) === person);
    const sheet = companions.find(same);
    if (sheet) {
      return {
        error: `${sheet.name} travels with the party on a character sheet of their own (characterId=${sheet.id}) and fights as that, so a creature under their name would be a second one of them. Send the list again without them. Nobody was fielded.`,
        retry: true,
      };
    }
  }
  return null;
}

// The row of the running fight that is this person already, or null: linked
// to them in the Cast, or under their very name where that is not merely the
// name of a kind of creature ("Guard").
export function standsInFight(campaign: Pick<Campaign, "id" | "gameSettings">, name: string): EncounterEnemy | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return null;
  }
  const person = personNamed(listNpcs(campaign.id), name);
  const wanted = textKey(name);
  return (
    listEnemies(encounter.id).find((row) => {
      if (row.status !== "alive") {
        return false;
      }
      if (row.npcId) {
        return row.npcId === person?.id;
      }
      return textKey(row.displayName) === wanted && textKey(resolveMonster(row.slug, campaign.gameSettings)?.baseName ?? row.slug) !== wanted;
    }) ?? null
  );
}
