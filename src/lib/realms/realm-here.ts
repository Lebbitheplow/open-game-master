// The realm the party stands in, read for everything that changes with it
// (issue 1352, Phase 4): the sky, the odds of the road, the world pack and
// the narrator's brief, and which rows of memory reach the GM. The rules are
// src/lib/realms/realm-scope-logic.ts; this reads the rows they need.
//
// Every reader here answers as a single-realm table always did when the
// campaign has no realm beyond its home one (hasRealms), with one indexed
// query and nothing else, so a table that never crosses pays nothing.
import type { Campaign } from "@/lib/db/campaigns";
import { getLocationByName, listLocations } from "@/lib/db/locations";
import { getRealm, hasRealms, partyRealm } from "@/lib/db/realms";
import { worldPack } from "@/lib/worlds";
import { settingInRealm, type SettingRef } from "@/lib/worlds/preset";
import { realmClimate, realmTag } from "@/lib/realms/realm-scope-logic";
import { HOME_REALM, type Realm } from "@/lib/realms/realm-logic";
import { placeTree } from "@/lib/overworld/places";
import type { Climate } from "@/lib/srd/weather";
import { textKey } from "@/lib/language/text-logic";

// The party's realm on a table of several, or null on a table of one (where
// every row is the party's and nothing is scoped).
export function realmScope(campaignId: string): string | null {
  return hasRealms(campaignId) ? partyRealm(campaignId) : null;
}

// The realm the party stands in, on a table of several; null otherwise.
export function realmHere(campaignId: string): Realm | null {
  const scope = realmScope(campaignId);
  return scope === null ? null : getRealm(campaignId, scope);
}

// The setting the party plays in now: the campaign's, or the realm's own
// world pack and flavor while they are there.
export function settingHere(campaign: Pick<Campaign, "id" | "gameSettings">): SettingRef {
  return settingInRealm(campaign.gameSettings, realmHere(campaign.id));
}

// The climate of one realm of the campaign: its own, its pack's, or the
// campaign's genre.
export function climateOfRealm(campaign: Pick<Campaign, "id" | "gameSettings">, realmId: string): Climate {
  const realm = hasRealms(campaign.id) ? getRealm(campaign.id, realmId) : null;
  const pack = realm?.packId ? worldPack(realm.packId) : null;
  return realmClimate(realm?.climate ?? "", pack?.baseGenre ?? null, campaign.gameSettings?.genre);
}

// How often trouble finds the party where it stands, as a share of the
// campaign's usual odds (100).
export function dangerHere(campaignId: string): number {
  return realmHere(campaignId)?.danger ?? 100;
}

// The realm a place belongs to, by name, or null for a place nobody has
// recorded. A room filed under a town is the town's realm.
export function realmOfPlace(campaignId: string, name: string): string | null {
  const place = name.trim() ? getLocationByName(campaignId, name) : null;
  return place ? place.realmId : null;
}

// The realm a new row of memory belongs to, written by the GM's tools: the
// party's realm when the party is away from home and the row is about a
// place of that realm, world-wide otherwise (realm-scope-logic.ts realmTag).
export function realmTagFor(campaignId: string, subject: string): string {
  const scope = realmScope(campaignId);
  if (scope === null || scope === HOME_REALM) {
    return HOME_REALM;
  }
  return realmTag(scope, realmOfPlace(campaignId, subject));
}

// A place the narration named that lies in another realm than the party's,
// with that realm's name, or null (a place of this realm, an unknown place,
// a table of one realm).
export function placeAcrossRealms(campaignId: string, name: string): { place: string; realm: string } | null {
  const scope = realmScope(campaignId);
  if (scope === null) {
    return null;
  }
  const place = name.trim() ? getLocationByName(campaignId, name) : null;
  if (!place || place.realmId === scope) {
    return null;
  }
  const realm = getRealm(campaignId, place.realmId);
  return { place: place.name, realm: realm?.name || "another realm" };
}

// The places of the party's realm, by name key, for the readers that rank or
// cut by realm: a place nobody filed reads as the home realm, as its row does.
export function placeRealms(campaignId: string): Map<string, string> {
  const places = listLocations(campaignId);
  const tree = placeTree(places);
  const byId = new Map(places.map((place) => [place.id, place]));
  return new Map(places.map((place) => [textKey(place.name), byId.get(tree.topOf(place.id))?.realmId ?? place.realmId]));
}
