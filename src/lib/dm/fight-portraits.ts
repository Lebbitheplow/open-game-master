// A Cast member who takes the field with no face is painted one. The Cast
// form paints a person when its author asks; the AI GM's set_npc never does,
// so the villain it registered and then fielded fought behind a stand-in for
// good. Painting everyone the AI names would fill the one image queue the
// table's pictures share with shopkeepers and passers-by, so the trigger is
// the fight: the few people the story sets against the party.
//
// It asks no new setting. The table's own two (pictures on, and pictures
// drawn unasked) decide it, and a host with no image backend queues nothing
// (src/lib/portrait.ts whenImagesAvailable). The face reaches the running
// fight as any change to the cast does (src/lib/dm/cast.ts).
import type { Campaign } from "@/lib/db/campaigns";
import { getNpcById, type Npc } from "@/lib/db/npcs";
import { fightPortraitWanted } from "@/lib/enemy-face-logic";
import { describePersonality } from "@/lib/npcs/forge";
import { queueNpcPortrait } from "@/lib/portrait";

// Who has been sent to the painter since the server started, so a villain
// who flees and comes back before the render lands is not queued twice. In
// memory only: after a restart a face still missing is asked for again at
// their next fight. On globalThis so dev-mode HMR cannot fork the set.
declare global {
  var __odmFightPortraits: Set<string> | undefined;
}

function asked(): Set<string> {
  globalThis.__odmFightPortraits ??= new Set();
  return globalThis.__odmFightPortraits;
}

type PaintingCampaign = Pick<Campaign, "id" | "settings" | "gameSettings" | "theme">;

// The Cast members among these enemies who want a face painted, each once.
export function castToPaint(campaign: PaintingCampaign, enemies: ReadonlyArray<{ npcId?: string | null }>): Npc[] {
  const ids = [...new Set(enemies.flatMap((enemy) => (enemy.npcId ? [enemy.npcId] : [])))];
  return ids.flatMap((id) => {
    const npc = getNpcById(id);
    return npc && fightPortraitWanted(campaign.settings, npc) ? [npc] : [];
  });
}

// Fire-and-forget, from the two places a fight gains enemies (start_encounter
// and add_enemies). `queue` is the painter, passed in by the test.
export function paintFightingCast(
  campaign: PaintingCampaign,
  enemies: ReadonlyArray<{ npcId?: string | null }>,
  queue: typeof queueNpcPortrait = queueNpcPortrait,
): void {
  for (const npc of castToPaint(campaign, enemies)) {
    if (asked().has(npc.id)) {
      continue;
    }
    asked().add(npc.id);
    queue(campaign, {
      id: npc.id,
      gender: npc.gender,
      race: npc.race,
      role: npc.role,
      trait: npc.trait,
      personality: describePersonality(npc.agency.personality),
    });
  }
}
