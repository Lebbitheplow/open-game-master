import type { Campaign } from "@/lib/db/campaigns";
import {
  copyExplored,
  getBattleMapForEncounter,
  getTokenByRef,
  listTokens,
  placeToken,
  placeTokens,
  replaceBattleMapTerrain,
  setBattleMapBackdrop,
  setBattleMapMovingParts,
  setBattleMapOutdoors,
  setBattleMapScene,
} from "@/lib/db/battle-maps";
import { getActiveEncounter, getActiveScene, listEnemies } from "@/lib/db/encounters";
import type { XY } from "@/lib/battlemap/types";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { seatMountedParty } from "@/lib/dm/mount-space";
import { placeArrivals } from "@/lib/dm/place-arrivals";
import { startFightWith } from "@/lib/dm/turncoat";

// A fight that breaks out of the scene itself: the chest was a mimic, the
// statue steps down. Any other fight draws its own ground as it opens
// (map-tools.ts createBattleMapForEncounter); this one is on the board the
// party is standing on, every hero where they stood, the furniture and the
// explored rooms as they were, and the creature on its square.
export function fightOnSceneBoard(
  campaign: Campaign,
  input: { monster: string; at: XY; without: string | null; summary: string },
): { name: string } | { error: string } {
  const scene = getActiveScene(campaign.id);
  const ground = scene ? getBattleMapForEncounter(scene.id) : null;
  if (!ground) {
    return { error: "There is no scene on the table." };
  }
  const tokens = listTokens(ground.id);
  const started = startFightWith(campaign, input.monster, input.summary);
  if (!started || typeof started.error === "string") {
    return { error: String(started?.error ?? "No fight could be started here.") };
  }
  const encounter = getActiveEncounter(campaign.id);
  const board = encounter ? getBattleMapForEncounter(encounter.id) : null;
  const [creature] = encounter ? listEnemies(encounter.id) : [];
  if (!encounter || !board || !creature) {
    return { error: "The fight began without a board." };
  }
  replaceBattleMapTerrain(board.id, {
    width: ground.width,
    height: ground.height,
    terrain: ground.drawnTerrain,
    ambient: ground.ambient,
    theme: ground.theme,
    lights: ground.lights,
    seed: ground.seed,
    scene: { doors: ground.doors, labels: ground.labels, zones: ground.zones, overlayPath: ground.overlayPath, drawings: ground.drawings },
    skin: ground.skin,
    addonView: ground.addonView,
    dropFeet: ground.dropFeet,
  });
  setBattleMapScene(board.id, { drawings: ground.drawings });
  setBattleMapOutdoors(board.id, ground.outdoors);
  setBattleMapBackdrop(board.id, ground.backdrop?.path ?? "", ground.backdrop?.transform ?? null);
  setBattleMapMovingParts(board.id, ground.movingParts);
  copyExplored(ground.id, board.id);
  for (const token of tokens) {
    if (token.id === input.without) {
      continue;
    }
    if (token.kind === "pc") {
      const own = getTokenByRef(board.id, token.refId);
      if (own) {
        placeToken(own.id, token.x, token.y);
      }
    } else {
      placeTokens(board.id, campaign.id, [{ kind: token.kind, refId: token.refId, name: token.name, spot: { x: token.x, y: token.y }, stamp: token.stamp, hidden: token.hidden }]);
    }
  }
  seatMountedParty(campaign.id, board.id);
  placeArrivals(campaign, encounter.id, [creature], input.at);
  publishBattleMapUpdate(campaign.id);
  return { name: creature.displayName };
}
