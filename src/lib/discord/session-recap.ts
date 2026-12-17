import { readFile } from "node:fs/promises";
import path from "node:path";
import { storyConfigured, storytellerConfigured } from "@/lib/capabilities";
import { getCampaignById, getCampaignSummaryState, latestSeq, type Campaign } from "@/lib/db/campaigns";
import { listChapters } from "@/lib/db/chapters";
import { deedsInSpan, getDiscordLink, recordDiscordPost } from "@/lib/db/discord";
import { listActiveFacts } from "@/lib/db/facts";
import { getCurrentLocation } from "@/lib/db/locations";
import { listMessagesInSeqRange, type CampaignMessage } from "@/lib/db/messages";
import { listQuests } from "@/lib/db/quests";
import { postToDiscord, type DiscordFile } from "@/lib/discord/discord";
import {
  MAX_ATTACHMENT_BYTES,
  cleanRecap,
  fallbackRecap,
  recapInstruction,
  recapPayload,
  sessionHighlights,
  type FightRow,
} from "@/lib/discord/discord-logic";
import { requestDmMessage } from "@/lib/dm/model";
import { storyLines } from "@/lib/dm/recap";
import { recapMaterial, renderRecapMaterial, sessionTranscript } from "@/lib/dm/recap-logic";
import { lastSessionSpan } from "@/lib/dm/session-hold";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { stripToolText } from "@/lib/dm/tool-text";
import { forEachEventSince } from "@/lib/events";
import { redactSecrets } from "@/lib/redact-secrets";
import { extractStoryText, stripReasoningArtifacts } from "@/lib/story-prompt";
import { hiddenFromSeat } from "@/lib/table-delivery";
import { isGeneratedImagePath } from "@/lib/uploads";
import { readUploadedImage } from "@/lib/uploads-store";

// The recap a campaign's Discord channel gets when a session ends
// (docs/sharing.md). It runs beside the table, not on the GM's queue: the
// session's hold has just paused that queue, and the post should not wait
// for the next session to start.
//
// Everything it reads is what every seat at the table was shown: the
// session's own lines with the creatures nobody has seen kept out (as a
// player's screen has them), the facts the whole party knows and the quests
// that are not the GM's secret (the party's track of recap-logic.ts, never
// the GM's whispered one, and no world arcs at all), the chapters the Story
// panel shows, and the heroes' timelines. The model is told the rest: no
// secrets, no dice.

declare global {
  var __odmDiscordRecaps: Set<Promise<void>> | undefined;
}

function jobs(): Set<Promise<void>> {
  return (globalThis.__odmDiscordRecaps ??= new Set());
}

// Starts the recap of the session that just ended, if the campaign has a
// channel. Returns whether one was started. The caller does not wait: the
// session has ended whether or not Discord answers.
export function queueSessionRecap(campaignId: string, sessionNumber: number): boolean {
  const link = getDiscordLink(campaignId);
  if (!link) {
    return false;
  }
  const running = jobs();
  const job: Promise<void> = postSessionRecap(campaignId, sessionNumber)
    .catch((error) => {
      console.error(`[discord] session recap failed: ${redactSecrets(error instanceof Error ? error.message : String(error), [link.webhookUrl])}`);
    })
    .finally(() => {
      running.delete(job);
    });
  running.add(job);
  return true;
}

// For tests and shutdown: resolves once no recap is being written or sent.
export async function discordRecapsSettled(): Promise<void> {
  while (jobs().size) {
    await Promise.allSettled([...jobs()]);
  }
}

export async function postSessionRecap(campaignId: string, sessionNumber: number): Promise<void> {
  const link = getDiscordLink(campaignId);
  const campaign = getCampaignById(campaignId);
  if (!link || !campaign) {
    return;
  }
  const span = lastSessionSpan(campaignId, sessionNumber) ?? { number: sessionNumber, fromSeq: 1, toSeq: latestSeq(campaignId) };
  // A creature the GM keeps off the board is "someone unseen" here as it is
  // on a player's screen (src/lib/table-delivery.ts).
  const messages = hiddenFromSeat(campaignId, false, listMessagesInSeqRange(campaignId, span.fromSeq, span.toSeq));
  // A session with no message of its own did no quest: counted from now,
  // not from the epoch, or every quest ever finished would be its own.
  const startedAt = messages[0]?.createdAt ?? new Date().toISOString();
  const fights: FightRow[] = [];
  forEachEventSince(campaignId, span.fromSeq - 1, (event) => {
    if (event.seq > span.toSeq || event.type !== "encounter_summary") {
      return;
    }
    const summary = (event.payload as { summary?: Partial<FightRow> } | null)?.summary;
    if (summary && typeof summary.outcome === "string") {
      fights.push({ outcome: summary.outcome, rounds: Number(summary.rounds) || 0, kills: Number(summary.kills) || 0, fled: Number(summary.fled) || 0, spared: Number(summary.spared) || 0 });
    }
  });
  const deeds = deedsInSpan(campaignId, span.fromSeq, span.toSeq);
  const chapters = listChapters(campaignId);
  const closedHere = chapters.filter(
    (chapter) => chapter.status === "closed" && chapter.seqEnd !== null && chapter.seqEnd >= span.fromSeq && chapter.seqEnd <= span.toSeq,
  );
  const highlights = sessionHighlights({
    fights,
    deeds,
    quests: listQuests(campaignId),
    chapters,
    span: { fromSeq: span.fromSeq, toSeq: span.toSeq, startedAt },
  });
  const recap = await recapText(campaign, sessionNumber, messages, deeds, closedHere);
  const files = await sessionPictures(messages);
  const payload = recapPayload({
    sessionNumber,
    campaignTitle: campaign.title,
    recap,
    highlights,
    pictureNames: files.map((file) => file.name),
  });
  const sent = await postToDiscord(link.webhookUrl, payload, files);
  recordDiscordPost(campaignId, link.webhookUrl, {
    at: new Date().toISOString(),
    ok: sent.ok,
    kind: "recap",
    ...(sent.ok ? {} : { error: sent.error }),
  });
}

// The model's recap of the session, or, with no storyteller set up or a call
// that failed, the summaries of the chapters it closed; empty when there is
// neither, and the card carries the highlights alone.
async function recapText(
  campaign: Campaign,
  sessionNumber: number,
  messages: CampaignMessage[],
  deeds: Array<{ kind: string; summary: string }>,
  closedHere: Array<{ title: string; summary: string }>,
): Promise<string> {
  const fallback = cleanRecap(fallbackRecap(closedHere));
  const lines = storyLines(campaign.id, messages);
  if (!lines.length || campaign.settings.textProvider === "none") {
    return fallback;
  }
  if (!storyConfigured(campaign.settings) && !(await storytellerConfigured())) {
    return fallback;
  }
  // The party's track only: facts the whole party knows and the quests that
  // are not the GM's secret. No world arcs are even handed in.
  const partyTrack = renderRecapMaterial(
    recapMaterial(
      {
        facts: listActiveFacts(campaign.id, 60),
        quests: listQuests(campaign.id).map((quest) => ({ title: quest.title, source: quest.visibility === "dm" ? "dm-secret" : quest.source, objectives: quest.objectives })),
        arcs: [],
      },
      false,
    ),
  );
  const { summary } = getCampaignSummaryState(campaign.id);
  const location = getCurrentLocation(campaign.id);
  const { message, error } = await requestDmMessage(
    campaign.settings,
    [
      { role: "system", content: withLanguage(recapInstruction(sessionNumber), campaign.gameSettings.tableLanguage) },
      {
        role: "user",
        content: [
          closedHere.length ? `Chapters closed this session:\n${closedHere.map((chapter) => `${chapter.title}: ${chapter.summary}`).join("\n")}` : "",
          summary ? `The current chapter so far:\n${summary}` : "",
          location ? `Where the party is now: ${location.name}` : "",
          deeds.length ? `Milestones this session:\n${deeds.slice(0, 12).map((deed) => `- ${deed.summary}`).join("\n")}` : "",
          partyTrack,
          `Session ${sessionNumber}, from its start to where it stopped:\n${sessionTranscript(lines)}`,
        ]
          .filter(Boolean)
          .join("\n\n"),
      },
    ],
    { toolChoice: "none", meta: { task: "recap" } },
  );
  if (error) {
    return fallback;
  }
  const text = cleanRecap(stripToolText(stripReasoningArtifacts(extractStoryText(message?.content) ?? "")));
  return text || fallback;
}

const PICTURE_TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };

// Up to two of the session's pictures, its first and its last, as files to
// attach. A painted scene is read through its 1024-wide copy when there is
// one: Discord shows it no larger, and the post stays small.
async function sessionPictures(messages: CampaignMessage[]): Promise<DiscordFile[]> {
  const urls = messages.map((message) => message.generatedImage?.url).filter((url): url is string => typeof url === "string" && url !== "");
  const picked = [...new Set(urls.length > 1 ? [urls[0], urls[urls.length - 1]] : urls)];
  const files: DiscordFile[] = [];
  let total = 0;
  for (const url of picked) {
    const file = await pictureFile(url, files.length + 1);
    if (file && total + file.bytes.byteLength <= MAX_ATTACHMENT_BYTES) {
      files.push(file);
      total += file.bytes.byteLength;
    }
  }
  return files;
}

async function pictureFile(url: string, index: number): Promise<DiscordFile | null> {
  if (isGeneratedImagePath(url)) {
    // The guard above is the traversal check: the name is letters, digits,
    // dashes and underscores with one extension, so it joins safely.
    const name = url.slice("/generated/".length);
    const stem = name.replace(/\.[^.]+$/, "");
    const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "generated");
    for (const candidate of [`${stem}.w1024.webp`, name]) {
      const extension = candidate.split(".").pop() ?? "";
      try {
        const bytes = await readFile(path.join(/*turbopackIgnore: true*/ dir, candidate));
        return { name: `scene-${index}.${extension === "jpeg" ? "jpg" : extension}`, bytes, mime: PICTURE_TYPES[extension] ?? "image/png" };
      } catch {
        // No such copy: try the next.
      }
    }
    return null;
  }
  const upload = await readUploadedImage(url);
  if (!upload) {
    return null;
  }
  const extension = upload.type === "image/jpeg" ? "jpg" : upload.type.slice("image/".length);
  return { name: `scene-${index}.${extension}`, bytes: upload.bytes, mime: upload.type };
}
