import { setFloor, type Floor } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { floorAfterRelease } from "@/lib/dm/encounter-tools";
import { answeredSpotlight, spotlightWaiting } from "@/lib/dm/spotlight-logic";
import { publishPersisted } from "@/lib/events";
import { playerIdOf } from "@/lib/lent-character-logic";

// A spotlighted player has answered the GM: their move, their line, or the
// direction they send as party lead, which the GM answers at once all the
// same. Once every spotlighted player has, the spotlight gives way to the
// fight's floor or the open table. A direction used not to count, so a
// spotlight its player had answered that way stayed up over the next turns.
// Under "All active" the answer is the character's it was made as, and the
// spotlight waits on each hero it names (issue 1185).
// A character somebody stands in for is answered by that person (issue 997).
// Synchronous, so a caller's read of the floor and this write stay atomic.
// Returns whether the spotlight still waits on someone.
export function answerSpotlight(campaignId: string, floor: Floor, userId: string, characterId?: string | null): boolean {
  if (floor.mode !== "spotlight") {
    return false;
  }
  const owners = floor.characterIds?.length ? new Map(listSheets(campaignId).map((sheet) => [sheet.id, playerIdOf(sheet)])) : null;
  const answered = answeredSpotlight(floor, userId, characterId, (id) => owners?.get(id));
  const allAnswered = !spotlightWaiting(answered);
  if (allAnswered || answered !== floor) {
    const next: Floor = allAnswered ? floorAfterRelease(campaignId) : answered;
    setFloor(campaignId, next);
    publishPersisted(campaignId, "floor_changed", { floor: next });
  }
  return !allAnswered;
}
