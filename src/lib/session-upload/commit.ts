// A session played elsewhere, its story written, goes into the campaign as
// a session like any other: started and ended through the same session
// hold (src/lib/dm/session-hold.ts), so everything that keys on a session
// ending (its recap, its Discord post, the sessions list) runs for it too,
// and its beats are stored as the GM's story text, as a human GM's typed
// beats are (src/lib/dm/beats.ts), so chapters, Ask, memory and the
// export read them without knowing where they came from.

import { getCampaignById } from "@/lib/db/campaigns";
import { maybeCloseChapter } from "@/lib/dm/chapter-close";
import { compactHistoryInBackground } from "@/lib/dm/compaction";
import { recordBeat } from "@/lib/dm/beats";
import { pauseDmQueue, resumeDmQueue, runningDmJob } from "@/lib/dm/queue";
import { afterSessionEnded } from "@/lib/dm/session-end";
import { endSession, openSessionHasPlay, sessionHoldOn, startSession } from "@/lib/dm/session-hold";

// The queue's pause reason while a session is written in: no storyteller
// turn starts between its first beat and its end.
export const UPLOAD_REASON = "session-upload";

const TURN_WAIT_MS = 5 * 60_000;

async function turnLanded(campaignId: string): Promise<void> {
  const until = Date.now() + TURN_WAIT_MS;
  while (runningDmJob(campaignId)?.kind === "turn" && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
}

export type PlayedSession = {
  playedAt: number;
  endedAt: number;
  beats: string[];
  uploadId: string;
  attendees: string[];
};

// How far an earlier run got, so a restart part of the way through never
// starts the session twice or writes a beat twice.
export type CommitProgress = { started: boolean; written: number };

// Writes the session in and returns its number. onProgress is told each
// step as it lands, for the job to keep.
export async function addPlayedSession(
  campaignId: string,
  by: { id: string; username: string },
  session: PlayedSession,
  resume: CommitProgress = { started: false, written: 0 },
  onProgress: (progress: CommitProgress) => void = () => {},
): Promise<number> {
  // A storyteller turn under way lands first, as End session waits for one.
  await turnLanded(campaignId);
  pauseDmQueue(campaignId, UPLOAD_REASON);
  try {
    const campaign = getCampaignById(campaignId);
    if (!campaign) {
      throw new Error("The campaign is gone.");
    }
    if (!resume.started) {
      // A session open at the table and played in is that session: it ends
      // first, as its own, and this one follows it. An open session nobody
      // has played in yet (a campaign that never plays here) is this one.
      if (!sessionHoldOn(campaignId) && openSessionHasPlay(campaignId)) {
        const ended = endSession(campaignId, by);
        afterSessionEnded(campaign, by, ended.hold, { already: ended.already });
      }
      if (sessionHoldOn(campaignId)) {
        startSession(campaignId, by, { at: session.playedAt, source: "upload", uploadId: session.uploadId, recap: false });
      }
      onProgress({ started: true, written: 0 });
    }
    for (let index = resume.written; index < session.beats.length; index += 1) {
      recordBeat(campaign, by.id, { body: session.beats[index], kind: "scene", source: "recording" }, { upkeep: "caller" });
      onProgress({ started: true, written: index + 1 });
      // Chapters close as they do for a GM's beats at the table: each beat
      // is a piece of story finished.
      await maybeCloseChapter(campaignId, { beatCompleted: true }).catch((error) => {
        console.error("[session-upload] chapter upkeep failed", error);
      });
    }
    const { hold, already } = endSession(campaignId, by, {
      at: session.endedAt,
      source: "upload",
      uploadId: session.uploadId,
      attendees: session.attendees,
    });
    afterSessionEnded(getCampaignById(campaignId) ?? campaign, by, hold, { already });
    compactHistoryInBackground(campaignId);
    return hold.number;
  } finally {
    resumeDmQueue(campaignId, UPLOAD_REASON);
  }
}
