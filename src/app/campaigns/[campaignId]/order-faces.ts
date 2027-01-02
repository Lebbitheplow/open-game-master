import type { FaceLookup } from "@/app/campaigns/[campaignId]/BoardChrome";
import { familyIconPath } from "@/lib/icon-files";
import { characterPlaceholder, npcPlaceholder } from "@/lib/placeholders";
import { enemyFace } from "@/lib/enemy-face-logic";
import { sheetFormFace } from "@/lib/form-face-logic";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Faces for the turn order, by the same rule the board uses: the form a
// character is in (Wild Shape, Polymorph), else own portrait, then the
// plate, then the class emblem (docs/visual-overhaul-plan.md 5.1). Shared by
// the encounter panel and the TV's initiative ribbon, so the two never draw
// a combatant differently.
export function orderFaceLookup(
  sheets: CharacterSheet[] | undefined,
  enemies: PublicEncounter["enemies"],
  genre: string | null | undefined,
): FaceLookup {
  const sheetsById = new Map((sheets ?? []).map((sheet) => [sheet.id, sheet]));
  const enemiesById = new Map(enemies.map((enemy) => [enemy.id, enemy]));
  return (entry) => {
    const sheet = sheetsById.get(entry.id);
    if (sheet) {
      return [
        sheetFormFace(sheet, genre) ?? sheet.portrait?.url,
        characterPlaceholder({ race: sheet.race, class: sheet.class, gender: sheet.gender }),
        familyIconPath(`class-${sheet.class}`),
      ];
    }
    const enemy = enemiesById.get(entry.id);
    if (enemy) {
      return [enemyFace(enemy, genre)];
    }
    return entry.kind === "npc" ? [entry.face, npcPlaceholder(null, entry.name)] : [];
  };
}
