// The storyteller's move of some of the party, held against where the two
// places lie (same-site-logic.ts): an errand in the same town, a room of the
// same house or a doorway parts nobody. The database half.

import type { Campaign } from "@/lib/db/campaigns";
import { getCurrentLocation, getLocationByName, listLocations } from "@/lib/db/locations";
import { listRecentMessages } from "@/lib/db/messages";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { nameList, sceneLines, unanswered } from "@/lib/dm/party-split-logic";
import { sceneGoes, siteBond } from "@/lib/dm/same-site-logic";

export type OneScene = {
  // Whether the scene, and everyone in it, goes to the place named.
  goes: boolean;
  // Everyone in it, by sheet id: who such a move takes.
  all: string[];
  // What the storyteller is told of it.
  note: string;
};

// Null for a move that parts the party for real, or that parts nobody at all.
// `goers`: who the move names, by sheet id; `present`: who is in the scene.
export function oneSceneMove(
  campaign: Campaign,
  move: { to: string; partOf: string; distance: string | null; scene?: string; goers: readonly string[]; present: readonly string[] },
): OneScene | null {
  const here = getCurrentLocation(campaign.id);
  const going = move.present.filter((id) => move.goers.includes(id));
  const staying = move.present.filter((id) => !move.goers.includes(id));
  // Naming somebody who is elsewhere cuts the scene or fetches them.
  if (!here || !going.length || !staying.length || move.goers.some((id) => !move.present.includes(id))) {
    return null;
  }
  const known = getLocationByName(campaign.id, move.to);
  const party = getParty(campaign.id);
  const waiting = unanswered(sceneLines(listRecentMessages(campaign.id, 60), party.away, party.cut).lines);
  const bond = siteBond({
    from: { name: here.name, partOf: here.parentName ?? "", scene: here.ambience?.bed || null },
    to: { name: known?.name ?? move.to, partOf: known?.parentName || move.partOf, scene: known?.ambience?.bed || move.scene || null },
    distance: move.distance,
    places: listLocations(campaign.id).map((place) => ({ name: place.name, partOf: place.parentName ?? "", scene: place.ambience?.bed || null })),
    stayersSaid: waiting.filter((line) => line.characterId && staying.includes(line.characterId)).map((line) => line.content).join("\n"),
    language: campaign.gameSettings.tableLanguage,
  });
  if (!bond) {
    return null;
  }
  const names = new Map(listSheets(campaign.id).map((sheet) => [sheet.id, sheet.name]));
  const told = (ids: readonly string[]) => nameList(ids.flatMap((id) => names.get(id) ?? []));
  const goes = sceneGoes(bond, going.length, staying.length);
  const [there, still] = [told(going), told(staying)];
  const note = goes
    ? `${known?.name ?? move.to} is part of the same place as ${here.name}, so nobody has parted: the scene is there, with ${still} only a few steps behind. Tell all of them in this one reply.`
    : `${known?.name ?? move.to} is part of the same place as ${here.name}, so nobody has parted: the scene stays at ${here.name} and holds both. Tell ${there} at ${known?.name ?? move.to} and ${still} at ${here.name} in this one reply; ${going.length === 1 ? "that errand needs" : "their errand needs"} no other move_party.`;
  return { goes, all: [...move.present], note };
}
