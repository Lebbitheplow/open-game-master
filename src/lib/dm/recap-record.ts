import type { Campaign } from "@/lib/db/campaigns";
import { getActiveEncounter, listEndedFights, listEnemies, listFalls } from "@/lib/db/encounters";
import { listLocations } from "@/lib/db/locations";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { foeRows } from "@/lib/dm/combatant";
import { protectedMoments } from "@/lib/dm/compaction";
import { tableT } from "@/lib/dm/lend-character";
import { requestUtilityMessage } from "@/lib/dm/model";
import {
  copiedSentences,
  correctionLines,
  fallFact,
  foeList,
  parseFixedText,
  parseRecapFaults,
  RECAP_CHECK_SYSTEM,
  RECAP_FIX_SYSTEM,
  strangeNames,
  untoldFights,
  withoutFaults,
  wrongKills,
  type Fall,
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
  const places = new Map(listLocations(campaignId).map((place) => [place.id, place.name]));
  const fights = listEndedFights(campaignId)
    .filter((fight) => within(fight.createdAt))
    .flatMap((fight): RecordedFight[] => {
      const foes = foeRows(fight, listEnemies(fight.id));
      const own = new Set(foes.map((foe) => foe.displayName));
      return foes.length
        ? [{ place: fight.locationId ? (places.get(fight.locationId) ?? "") : "", falls: listFalls(fight.id).filter((fall) => own.has(fall.foe)), foes: foes.map((foe) => foe.displayName), rounds: Math.max(1, fight.round), slain: foes.filter((foe) => foe.status === "dead").length, fled: foes.filter((foe) => foe.status === "fled").length }]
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

const heroNames = (campaignId: string) => listSheets(campaignId).map((sheet) => sheet.name);

// The dead of the fight running now and of the last few that ended: what a
// deed recorded at the table is about.
const LATE_FIGHTS = 3;
function lateFalls(campaignId: string): Fall[] {
  const active = getActiveEncounter(campaignId);
  return [...listEndedFights(campaignId).slice(-LATE_FIGHTS), ...(active?.kind === "fight" ? [active] : [])].flatMap((fight) => listFalls(fight.id));
}

// What the fights' record holds against a deed about to be recorded: who did
// kill the foe it gives to somebody else, or null.
export function killOnRecord(campaign: Campaign, summary: string): string | null {
  const wrong = wrongKills(summary, lateFalls(campaign.id), heroNames(campaign.id), campaign.gameSettings.tableLanguage)[0];
  return wrong ? wrong.falls.map(fallFact).join("; ") : null;
}

// A text with each sentence that gives a kill to the wrong hero replaced by
// what the record holds.
export function killsPutRight(campaign: Campaign, text: string, falls: readonly Fall[]): string {
  const t = tableT(campaign);
  const line = (fall: Fall) => (fall.with ? t("{hero} killed {foe} with {means}.", { hero: fall.by, foe: fall.foe, means: fall.with }) : t("{hero} killed {foe}.", { hero: fall.by, foe: fall.foe }));
  return wrongKills(text, falls, heroNames(campaign.id), campaign.gameSettings.tableLanguage).reduce((now, { wrong, falls: own }) => now.replace(wrong, () => own.map(line).join(" ")), text);
}

// The same for a deed a model read out of older play.
export const deedPutRight = (campaign: Campaign, summary: string) => killsPutRight(campaign, summary, listEndedFights(campaign.id).flatMap((fight) => listFalls(fight.id)));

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
// `fights`: every fight of the stretch, for who killed whom. `own`: what no
// sentence may be lifted from whole.
export async function trueToRecord(
  campaign: Campaign,
  text: string,
  input: { owed: readonly RecordedFight[]; fights: readonly RecordedFight[]; sources: string; passages: string; proofread?: boolean; own?: string },
): Promise<string> {
  const language = campaign.gameSettings.tableLanguage;
  const passages = input.passages.slice(0, SOURCE_CHARS);
  const missing = untoldFights(text, input.owed, input.sources, language);
  const strangers = strangeNames(text, input.sources, language);
  const falls = input.fights.flatMap((fight) => fight.falls);
  const kills = wrongKills(text, falls, heroNames(campaign.id), language);
  const copies = (written: string) => (input.own ? copiedSentences(written, input.own) : []);
  const copied = copies(text);
  let faults: RecapFault[] = [];
  if (input.proofread) {
    faults = parseRecapFaults(await ask(campaign, RECAP_CHECK_SYSTEM, `The recap:\n${text}\n\n${passages}`, "recap_check"), text, input.sources);
  }
  if (!missing.length && !strangers.length && !faults.length && !kills.length && !copied.length) {
    return text;
  }
  const wrong = [...kills.map((kill) => ({ wrong: kill.wrong, shown: kill.falls.map(fallFact).join("; ") })), ...faults];
  const fixed = parseFixedText(
    await ask(campaign, RECAP_FIX_SYSTEM, `The account:\n${text}\n\nWhat to put right:\n${correctionLines(missing, wrong, strangers, copied)}\n\n${passages}`, "recap_fix"),
  );
  // Another account altogether, or a stub of one, is no correction.
  // What was lifted whole is asked for shorter, and counts for neither side.
  const owing = text.length - copied.reduce((sum, sentence) => sum + sentence.length, 0);
  const better = fixed.length * 2 >= owing && fixed ? fixed : text;
  const kept = copies(better).reduce((now, sentence) => now.replace(sentence, ""), killsPutRight(campaign, withoutFaults(better, faults), falls));
  return withFights(campaign, kept.replace(/ {2,}/g, " "), untoldFights(better, input.owed, input.sources, language));
}
