import { getCampaignById, latestSeq, setStoryArc, type Campaign } from "@/lib/db/campaigns";
import { completeBeat, type ArcBeat, type ArcDelta, type StoryArc } from "@/lib/dm/arc-logic";
import { GUESS_IS_NOT_EVENT } from "@/lib/dm/fact-logic";
import { requestDmMessage } from "@/lib/dm/model";
import { objectiveUnproven, parseShown } from "@/lib/dm/story-evidence-logic";
import { passageLines, playSince, storyRecord, unseenPlaces } from "@/lib/dm/story-evidence";
import { activeBeat, beatGated, lastBeat, markReady, openActBeats, skipsAllowed } from "@/lib/dm/waypoint-logic";
import { actRecord, closeBeatsTickedOut, judgeWaypoints } from "@/lib/dm/waypoint-tick";
import { publishEphemeral } from "@/lib/events";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { stripReasoningArtifacts } from "@/lib/story-prompt";

// Whether a beat written without steps has happened. It has only its one
// sentence to go by, so a model is asked, and its yes counts only with a
// line of the story that shows it (story-evidence-logic.ts).

const JUDGE_SYSTEM = `You are checking whether one specific story beat of a D&D campaign has actually happened yet.

You are given the beat and play from the story. Reply with ONLY the word NO if it has not clearly and fully happened in that play. If it has, reply with ONLY the word YES, a colon, and the line that shows it happening, copied word for word from the play in quotation marks: YES: "the words". Working toward the beat, planning it, being offered it or seeing it from afar is NO. ${GUESS_IS_NOT_EVENT}`;

const RECENT = 8;
const RECENT_CHARS = 6_000;
const PASSAGES = { passageChars: 360, totalChars: 3_000, perStep: 4 };

// One call. True when the play since `fromSeq` shows the beat, in words that
// stand in it.
async function beatShown(campaign: Campaign, beat: ArcBeat, fromSeq: number): Promise<boolean> {
  const play = playSince(campaign.id, fromSeq);
  if (!play.length) {
    return false;
  }
  const recent = play.slice(-RECENT).map((line) => `${line.who}: ${line.content}`).join("\n\n").slice(-RECENT_CHARS);
  const earlier = passageLines([beat.text], play.slice(0, -RECENT), campaign, PASSAGES).map((line) => line.replace(/^\(for step 1\) /, ""));
  const { message, error } = await requestDmMessage(
    campaign.settings,
    [
      { role: "system", content: JUDGE_SYSTEM },
      { role: "user", content: [`Beat: ${beat.text}`, earlier.length ? `Earlier lines that speak of it:\n${earlier.join("\n")}` : "", `Recent play:\n${recent}`].filter(Boolean).join("\n\n") },
    ],
    { meta: { task: "beat_judge" }, timeoutMs: arcTextTimeoutMs() },
  );
  if (error) {
    return false;
  }
  const raw = stripReasoningArtifacts(typeof message?.content === "string" ? message.content : "").trim();
  const quote = parseShown(raw);
  const missing = quote === null ? "no" : objectiveUnproven(beat.text, quote, storyRecord(campaign, play, ""), unseenPlaces(campaign.id));
  if (process.env.DM_DEBUG) {
    console.log(`[dm-debug] beat judge: "${beat.text.slice(0, 80)}" -> ${raw.slice(0, 80)}${missing ? ` (${missing})` : ""}`);
  }
  return missing === null;
}

// Closes a beat the story has shown. The saga's last one is marked as told,
// and closes once the players have answered it.
function land(campaignId: string, number: number, text: string): boolean {
  const arc = getCampaignById(campaignId)?.storyArc;
  // By its words: the call was out for seconds and the plan may have moved.
  if (!arc || arc.beats[number - 1]?.text !== text) {
    return false;
  }
  if (lastBeat(arc) === number) {
    setStoryArc(campaignId, markReady(arc, number, latestSeq(campaignId)), arc);
    return closeBeatsTickedOut(campaignId) > 0;
  }
  const advanced = completeBeat(arc, number);
  if (!advanced) {
    return false;
  }
  setStoryArc(campaignId, advanced.arc, arc);
  publishEphemeral(campaignId, "arc_updated", {});
  return true;
}

// Backstop for complete_beat. The GM reliably NARRATES a beat landing but
// only calls the tool about half the time (measured on qwen3.6-35b), so
// chapter pacing cannot rest on the tool alone. This is one tiny model call,
// and only when a chapter is already long enough to close, so a short
// chapter never pays for it. Any failure is a silent NO: the chapter simply
// stays open until the next check or the cap. `sinceSeq` bounds what the
// judge may read: play after the previous beat landed, inside the open
// chapter. Reading further back let the scene that finished one beat be
// credited for the next (issue #31).
export async function judgeBeatCompleted(campaignId: string, sinceSeq: number): Promise<boolean> {
  try {
    const campaign = getCampaignById(campaignId);
    const active = campaign?.storyArc ? activeBeat(campaign.storyArc) : null;
    return Boolean(campaign && active && (await beatShown(campaign, active.beat, sinceSeq)) && land(campaignId, active.number, active.beat.text));
  } catch {
    return false;
  }
}

// What the chapter's refresh says is finished, checked before the plan takes
// it (arc.ts). It reads a chapter's summary, and marked a beat done two
// fights before the party reached it, a thread resolved that the players had
// only spoken of, and the finale played on the line that put its last choice
// to them (full campaign of 2026-12-28). So: a beat it names is read against
// the play, by its steps or as a sentence, and closes only on that; its
// skips never end an act the table has hardly played, nor the saga
// (waypoint-logic.ts skipsAllowed); and a thread the party has on its
// quest log is the quest check's to finish (quest-check.ts), which runs next
// and reads the play too. What is left of the delta is applied as it was.
const CLAIMS = 3;
export async function settleRefreshClaims(campaignId: string, arc: StoryArc, delta: ArcDelta, onLog: ReadonlySet<string>): Promise<ArcDelta> {
  const open = new Map(openActBeats(arc).map((entry) => [entry.number, entry.beat]));
  const claimed = delta.beatsDone.filter((number) => open.has(number));
  try {
    if (claimed.some((number) => beatGated(open.get(number)))) {
      await judgeWaypoints(campaignId);
    }
    const from = actRecord(campaignId, arc).from;
    for (const number of claimed.filter((entry) => !open.get(entry)?.waypoints?.length).slice(0, CLAIMS)) {
      const campaign = getCampaignById(campaignId);
      const beat = open.get(number);
      if (campaign && beat && (await beatShown(campaign, beat, from))) {
        land(campaignId, number, beat.text);
      }
    }
    closeBeatsTickedOut(campaignId);
  } catch (error) {
    console.error(`[arc] campaign ${campaignId}: the refresh's finished beats could not be checked`, error);
  }
  const settled = getCampaignById(campaignId)?.storyArc ?? arc;
  // A beat this same answer writes anew, or says the story stands in, is one
  // it still wants played: it once skipped the beat it had just rewritten to
  // "the party must reach the lower hold", and the act ended there.
  const wanted = new Set([...delta.beatRewrites.map((rewrite) => rewrite.beat), delta.activeBeat]);
  return {
    ...delta,
    beatsDone: [],
    beatsSkipped: skipsAllowed(settled, delta.beatsSkipped.filter((number) => !wanted.has(number)), actRecord(campaignId, settled).closed.length),
    subArcUpdates: delta.subArcUpdates.filter((update) => update.status === "active" || !onLog.has(update.id)),
  };
}
