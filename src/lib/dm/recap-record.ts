import type { Campaign } from "@/lib/db/campaigns";
import { listEndedFights, listEnemies } from "@/lib/db/encounters";
import { listNpcs } from "@/lib/db/npcs";
import { foeRows } from "@/lib/dm/combatant";
import { protectedMoments } from "@/lib/dm/compaction";
import { tableT } from "@/lib/dm/lend-character";
import { requestUtilityMessage } from "@/lib/dm/model";
import {
  correctionLines,
  foeList,
  parseFixedText,
  parseRecapFaults,
  RECAP_CHECK_SYSTEM,
  RECAP_FIX_SYSTEM,
  strangeNames,
  untoldFights,
  withoutFaults,
  type RecapFault,
  type RecordedFight,
  type StretchRecord,
} from "@/lib/dm/recap-record-logic";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { arcTextTimeoutMs } from "@/lib/model-client";

// The record a chapter's summary and an act's recap are written from and read
// against (recap-record-logic.ts).

// What the server holds of a stretch of play: its fights, the people first
// met in it, and what the characters' own records gained. `from` and `to` are
// the stretch's first and last message.
export function stretchRecord(campaignId: string, from: { seq: number; at: string }, to: { seq: number; at: string }): StretchRecord {
  const within = (at: string) => Boolean(at) && at >= from.at && at <= to.at;
  const fights = listEndedFights(campaignId)
    .filter((fight) => within(fight.createdAt))
    .flatMap((fight): RecordedFight[] => {
      const foes = foeRows(fight, listEnemies(fight.id));
      return foes.length
        ? [{ foes: foes.map((foe) => foe.displayName), rounds: Math.max(1, fight.round), slain: foes.filter((foe) => foe.status === "dead").length, fled: foes.filter((foe) => foe.status === "fled").length }]
        : [];
    });
  return {
    fights,
    met: listNpcs(campaignId).filter((npc) => within(npc.metAt)).map((npc) => npc.name),
    deeds: protectedMoments(campaignId, from.seq, to.seq, 12).map((line) => line.replace(/^- /, "")),
  };
}

// The fight as the server tells it when the writer would not.
export function fightTold(campaign: Campaign, fight: RecordedFight): string {
  return tableT(campaign)("There was a fight with {foes} (rounds: {rounds}, slain: {slain}, driven off: {fled}).", {
    foes: foeList(fight.foes),
    rounds: fight.rounds,
    slain: fight.slain,
    fled: fight.fled,
  });
}

export function withFights(campaign: Campaign, text: string, fights: readonly RecordedFight[]): string {
  return [text.trim(), ...fights.map((fight) => fightTold(campaign, fight))].filter(Boolean).join(" ");
}

async function ask(campaign: Campaign, system: string, user: string, task: string): Promise<string> {
  try {
    const { message, error } = await requestUtilityMessage(
      campaign.settings,
      [
        { role: "system", content: withLanguage(system, campaign.gameSettings.tableLanguage) },
        { role: "user", content: user },
      ],
      { timeoutMs: arcTextTimeoutMs(), thinking: false, maxOutputTokens: 1_000, meta: { task } },
    );
    return error || typeof message?.content !== "string" ? "" : message.content;
  } catch {
    return "";
  }
}

// The most of its sources a small call is shown.
const SOURCE_CHARS = 9_000;

// A written account, made true to the record: what is wrong with it is named
// to the writer once, and what is still wrong after that the server puts
// right. `owed`: the fights it has to tell. `sources`: everything it was
// written from. `passages`: what of that bears on it, for a small call.
// `proofread`: read by a second call for what contradicts the sources.
export async function trueToRecord(
  campaign: Campaign,
  text: string,
  input: { owed: readonly RecordedFight[]; sources: string; passages: string; proofread?: boolean },
): Promise<string> {
  const language = campaign.gameSettings.tableLanguage;
  const passages = input.passages.slice(0, SOURCE_CHARS);
  const missing = untoldFights(text, input.owed, input.sources, language);
  const strangers = strangeNames(text, input.sources, language);
  let faults: RecapFault[] = [];
  if (input.proofread) {
    faults = parseRecapFaults(await ask(campaign, RECAP_CHECK_SYSTEM, `The recap:\n${text}\n\n${passages}`, "recap_check"), text, input.sources);
  }
  if (!missing.length && !strangers.length && !faults.length) {
    return text;
  }
  const fixed = parseFixedText(
    await ask(campaign, RECAP_FIX_SYSTEM, `The account:\n${text}\n\nWhat to put right:\n${correctionLines(missing, faults, strangers)}\n\n${passages}`, "recap_fix"),
  );
  // Another account altogether, or a stub of one, is no correction.
  const better = fixed.length * 2 >= text.length ? fixed : text;
  return withFights(campaign, withoutFaults(better, faults), untoldFights(better, input.owed, input.sources, language));
}
