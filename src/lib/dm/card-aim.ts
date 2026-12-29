// Who a player's card for this casting aims at, for a call that left them
// out. A Call Lightning card aimed at a soldier came back as an aoe_damage
// naming the four heroes and no enemy (arc run 2026-12-28, #2): the card is
// the player's word, so the creatures and the square it names are read off it.
import { textKey } from "@/lib/language/text-logic";
import { playerLinesSinceDm } from "@/lib/dm/player-lines";

export type CardAim = { enemyIds: string[]; allyIds: string[]; at?: { x: number; y: number }; toward?: { x: number; y: number } };

export function cardAimOf(campaignId: string, casterId: string, spell: string): CardAim | null {
  const line = playerLinesSinceDm(campaignId).findLast(
    (message) => message.characterId === casterId && message.intent?.card === "spell" && !message.cardReturned && textKey(message.intent.spell ?? "") === textKey(spell),
  );
  const intent = line?.intent;
  if (!intent) {
    return null;
  }
  const aimed = [...new Set([...(intent.targetId ? [intent.targetId] : []), ...(intent.shares ?? []).map((share) => share.id)])];
  return {
    enemyIds: intent.targetKind === "enemy" ? aimed : [],
    allyIds: intent.targetKind === "ally" ? aimed : [],
    ...(intent.atX !== undefined && intent.atY !== undefined ? { at: { x: intent.atX, y: intent.atY } } : {}),
    ...(intent.towardX !== undefined && intent.towardY !== undefined ? { toward: { x: intent.towardX, y: intent.towardY } } : {}),
  };
}
