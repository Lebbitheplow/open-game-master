// What the session-upload routes share: who the table's speakers can be,
// and an upload as the browser sees it.

import { listMembers, type Campaign } from "@/lib/db/campaigns";
import { countUploadLines } from "@/lib/db/voice-transcript";
import { rememberedSpeakers, uploadsAhead, type SessionUpload } from "@/lib/db/session-uploads";
import { listSheets } from "@/lib/db/sheets";
import { voiceViews, type VoiceView } from "@/lib/speaker-separation/voices";
import { guessSpeaker, speakerKey, type SpeakerCandidate, type SpeakerChoice, type UploadStatus } from "./upload-logic.ts";

// The people a voice can be: each member (by their character's name when
// they play one, as the story knows them), the GM seat, or a guest.
export type SpeakerOption = SpeakerChoice & { names: string[] };

export function speakerOptions(campaign: Campaign): SpeakerOption[] {
  const sheets = listSheets(campaign.id).filter((sheet) => !sheet.userId.startsWith("comp_"));
  const options: SpeakerOption[] = [];
  for (const member of listMembers(campaign.id)) {
    if (member.userId.startsWith("comp_")) continue;
    if (member.userId === campaign.dmUserId) {
      options.push({ kind: "gm", label: "GM", names: [member.username, "GM", "DM"] });
      continue;
    }
    const own = sheets.filter((sheet) => sheet.userId === member.userId);
    const label = own.length === 1 ? own[0].name : member.username;
    options.push({ kind: "member", userId: member.userId, label, names: [member.username, ...own.map((sheet) => sheet.name)] });
  }
  if (!campaign.dmUserId) {
    options.push({ kind: "gm", label: "GM", names: ["GM", "DM"] });
  }
  options.push({ kind: "guest", label: "Guest", names: [] });
  return options;
}

function candidates(options: SpeakerOption[]): SpeakerCandidate[] {
  return options.flatMap((option) => (option.kind === "member" ? [{ userId: option.userId, names: option.names, label: option.label }] : []));
}

// Who each name is: what the GM picked for this upload, else what the
// table was told before, else a member or character of that name, else
// the GM seat's names, else nothing yet.
export function nameSpeakers(
  campaign: Campaign,
  names: string[],
  picked: Record<string, SpeakerChoice>,
  options = speakerOptions(campaign),
): Record<string, SpeakerChoice | null> {
  const remembered = rememberedSpeakers(campaign.id);
  const gmNames = new Set(options.filter((option) => option.kind === "gm").flatMap((option) => option.names.map(speakerKey)));
  const out: Record<string, SpeakerChoice | null> = {};
  for (const name of names) {
    const key = speakerKey(name);
    out[name] = picked[key] ?? guessSpeaker(name, remembered, candidates(options)) ?? (gmNames.has(key) ? { kind: "gm", label: "GM" } : null);
  }
  return out;
}

// Each track's speaker, the same way.
export function trackSpeakers(campaign: Campaign, upload: SessionUpload): Record<string, SpeakerChoice | null> {
  return nameSpeakers(
    campaign,
    upload.files.flatMap((file) => (file.track ? [file.track] : [])),
    upload.speakers,
  );
}

export type UploadView = {
  id: string;
  kind: SessionUpload["kind"];
  status: UploadStatus;
  stage: SessionUpload["stage"];
  doneSeconds: number;
  totalSeconds: number;
  stageStartedAt: string | null;
  stageStartSeconds: number;
  part: number;
  parts: number;
  ahead: number;
  engine: string;
  error: string;
  sessionNumber: number | null;
  playedAt: string;
  attendees: string[];
  keepAudio: boolean;
  received: number;
  bytes: number;
  files: Array<{ name: string; track: string; seconds: number | null }>;
  tracks: Record<string, SpeakerChoice | null>;
  // The voices a one-microphone recording was told apart into (servers
  // with speakerSeparation), how many, and how many nobody has named.
  voices: VoiceView[];
  voiceCount: number;
  unnamed: number;
  lines: number;
  createdAt: string;
  finishedAt: string | null;
};

export function uploadView(campaign: Campaign, upload: SessionUpload): UploadView {
  const voices = voiceViews(upload);
  return {
    id: upload.id,
    kind: upload.kind,
    status: upload.status,
    stage: upload.stage,
    doneSeconds: upload.doneSeconds,
    totalSeconds: upload.totalSeconds,
    stageStartedAt: upload.stageStartedAt,
    stageStartSeconds: upload.progress.stageStartSeconds ?? 0,
    part: upload.progress.beats?.length ?? 0,
    parts: upload.progress.parts ?? 0,
    ahead: upload.status === "queued" ? uploadsAhead(upload) : 0,
    engine: upload.engine,
    error: upload.error,
    sessionNumber: upload.sessionNumber,
    playedAt: upload.playedAt,
    attendees: upload.attendees,
    keepAudio: upload.keepAudio,
    received: upload.progress.received ?? 0,
    bytes: upload.files.reduce((sum, file) => sum + file.bytes, 0),
    files: upload.files.map((file) => ({ name: file.name, track: file.track, seconds: file.seconds })),
    tracks: trackSpeakers(campaign, upload),
    voices,
    voiceCount: voices.length,
    unnamed: voices.filter((voice) => !voice.choice && !voice.guess).length,
    lines: countUploadLines(upload.id),
    createdAt: upload.createdAt,
    finishedAt: upload.finishedAt,
  };
}
