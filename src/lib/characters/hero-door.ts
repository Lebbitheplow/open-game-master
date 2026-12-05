import type { Campaign } from "@/lib/db/campaigns";
import { listSheets, listSheetsForUser } from "@/lib/db/sheets";
import { fallenHero, heroDoorOpen, heroJoinLevel, livingHero } from "@/lib/characters/fallen-logic";
import { fieldedSheets } from "@/lib/dm/roster";

export type HeroDoor = {
  // Whether this player may seat another hero (fallen-logic.ts heroDoorOpen).
  open: boolean;
  // Their fallen hero when every one of theirs at the table has died.
  fallen: { id: string; name: string; level: number } | null;
  // The level a hero joins at, and the campaign as that seat joins it: the
  // table's own, or a copy whose start level is the level this hero plays
  // at, so the admission, the adaptation and the preview all judge the hero
  // at that level without each door passing a level of its own.
  level: number;
  campaign: Campaign;
};

// The levels of the party a hero joins once the adventure is under way: its
// living heroes in play, one waiting on a bench left out as a fight leaves
// it out. Empty in a lobby, which seats everyone at the table's start
// whatever level a sheet waiting there was built at.
// `without` leaves one player's own heroes out: a player coming back to the
// table is measured against the others (src/lib/dm/leave-table.ts).
export function partyInPlay(campaign: Campaign, without = ""): number[] {
  if (campaign.status === "lobby") {
    return [];
  }
  return fieldedSheets(campaign, listSheets(campaign.id))
    .filter((sheet) => livingHero(sheet) && sheet.userId !== without)
    .map((sheet) => sheet.level);
}

// One answer for every door that seats a hero: the builder and the library
// (POST /sheet), a ready-made hero (/sheet/pregen), one the GM offered
// (/sheet/offered) and the confirm sheet before them (/sheet/preview).
export function heroDoorFor(campaign: Campaign, userId: string): HeroDoor {
  const own = listSheetsForUser(campaign.id, userId);
  const fallen = fallenHero(own);
  const level = heroJoinLevel(own, campaign.startingLevel, partyInPlay(campaign));
  return {
    // A finished campaign seats no replacement: the story is over.
    open: heroDoorOpen(own, campaign.gameSettings.multiCharacter) && !(campaign.status === "ended" && own.length > 0),
    fallen: fallen ? { id: fallen.id, name: fallen.name, level: fallen.level } : null,
    level,
    campaign: level === campaign.startingLevel ? campaign : { ...campaign, startingLevel: level },
  };
}
