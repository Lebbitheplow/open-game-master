import { writeEnemyPhase } from "@/lib/db/enemy-form";
import { getActiveEncounter, saveEncounter, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import type { Campaign } from "@/lib/db/campaigns";
import { insertCampaignMessage } from "@/lib/db/messages";
import { publishWithSeq } from "@/lib/events";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { legendaryProfile } from "@/lib/dm/legendary-logic";
import { ledgerAfterPhase, phaseChanges, phaseLine, phaseShift, poolAfterPhase } from "@/lib/bestiary/phase-logic";

// A blow that crosses a phase's line (src/lib/bestiary/phase-logic.ts): the
// enemy's row takes the new block, its legendary pool the new count, and the
// table one line. The model is told in the blow's own result, the one time
// it changes, and reads the new block in GAME STATE from then on: no tool
// and no field of its own (the #1500/#1501 ruling: the server decides).
export function shiftEnemyPhase(
  campaign: Campaign,
  encounter: Encounter,
  enemy: EncounterEnemy,
  hp: { currentHp: number; dropped: boolean },
): { currentHp: number; result: string } | null {
  const shift = phaseShift(enemy.stats, { currentHp: hp.currentHp, maxHp: enemy.maxHp, dropped: hp.dropped });
  if (!shift) {
    return null;
  }
  writeEnemyPhase(enemy.id, shift.stats, shift.maxHp);
  // A phase that changes the legendary count changes what is left of this
  // round's pool by as much; the pool refills to the new count at its turn.
  const before = legendaryProfile(enemy.stats);
  const after = legendaryProfile(shift.stats);
  const live = getActiveEncounter(campaign.id) ?? encounter;
  let changed = false;
  const pool = live.legendary.pools[enemy.id];
  if (pool && before && after && before.actionsPerRound !== after.actionsPerRound) {
    live.legendary.pools[enemy.id] = { ...pool, actions: poolAfterPhase(pool.actions, before.actionsPerRound, after.actionsPerRound) };
    changed = true;
  }
  // What a phase brings is ready: its specials' recharge and uses, and new
  // spellcasting's slots, start unspent on the fight's ledger.
  const ledger = live.legendary.abilities?.[enemy.id];
  const fresh = shift.entered.reduce((held, phase) => ledgerAfterPhase(held, phase), ledger);
  if (fresh !== ledger && fresh) {
    live.legendary.abilities = { ...(live.legendary.abilities ?? {}), [enemy.id]: fresh };
    changed = true;
  }
  if (changed) {
    saveEncounter(live);
  }
  const last = shift.entered[shift.entered.length - 1];
  const line = phaseLine(enemy.displayName, last);
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({ campaignId: campaign.id, seq, authorType: "system", glyph: "cue-battle", content: line });
  publishWithSeq(campaign.id, seq, "message_added", { message });
  const changes = shift.entered.map(phaseChanges).filter(Boolean).join("; ");
  return {
    currentHp: shift.currentHp,
    result: `${line} The server switched its stat block${changes ? `: ${changes}` : ""}. Narrate the change; GAME STATE shows the block as it now stands.`,
  };
}
