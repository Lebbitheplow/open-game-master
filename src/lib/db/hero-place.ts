import { getCurrentLocation, getLocationByName, type CampaignLocation } from "@/lib/db/locations";
import { getParty } from "@/lib/db/party";
import { getSheetById } from "@/lib/db/sheets";
import { placeAway } from "@/lib/dm/party-split-logic";

// Where one hero stands. The campaign has one current place, the scene's; a
// hero a split left elsewhere stands where the split left them, and their
// shops, their counter and their prices are that place's (arc run 2026-12-28,
// #10: three heroes were at a temple's market while the Market panel showed
// the empty square the fourth had stayed in). Somebody with no hero, or a
// hero in the scene, is where the scene is. Null for a place not on record.
export function getHeroPlace(campaignId: string, sheetId: string | null | undefined): CampaignLocation | null {
  const away = sheetId ? getParty(campaignId).away : [];
  if (sheetId && away.length) {
    const sheet = getSheetById(sheetId);
    const place = sheet ? placeAway(away, sheetId, [sheet]) : null;
    if (place !== null) {
      return getLocationByName(campaignId, place);
    }
  }
  return getCurrentLocation(campaignId);
}
