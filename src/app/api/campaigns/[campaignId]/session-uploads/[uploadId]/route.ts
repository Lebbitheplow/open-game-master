import { z } from "zod";
import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { listMembers } from "@/lib/db/campaigns";
import { deleteUploadRow, getCampaignUpload, rememberSpeaker, updateUpload } from "@/lib/db/session-uploads";
import { deleteUploadLines, relabelUploadTrack } from "@/lib/db/voice-transcript";
import { announceTranscriptChange } from "@/lib/voice/transcript-view";
import { kickUploadJobs, stopUploadJob, uploadJobRunning } from "@/lib/session-upload/job";
import { speakerOptions, trackSpeakers, uploadView } from "@/lib/session-upload/service";
import { deleteUploadFiles, storedBytes } from "@/lib/session-upload/storage";
import { speakerKey, speakerLabel, type SpeakerChoice } from "@/lib/session-upload/upload-logic";
import { deleteVoiceSamples, nameVoice, voicesToName } from "@/lib/speaker-separation/voices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ campaignId: string; uploadId: string }> };

async function load(request: Request, params: Params["params"]) {
  const { campaignId, uploadId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const upload = getCampaignUpload(campaignId, uploadId);
  if (!upload) {
    return Response.json({ error: "That upload is gone." }, { status: 404 });
  }
  return { ...context, upload };
}

export async function GET(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  return Response.json({ upload: uploadView(loaded.campaign, loaded.upload) });
}

const actionSchema = z.object({ action: z.enum(["finish", "cancel", "retry", "write"]) });

// finish: every piece is in, start the job. cancel: stop it, keep nothing.
// retry: a failed one goes again from where it stopped. write: one waiting
// for voices to be named goes on without them (servers with
// speakerSeparation); its lines keep "Speaker 1", "Speaker 2".
export async function POST(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  const { campaign } = loaded;
  let upload = loaded.upload;
  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Say finish, cancel, retry or write." }, { status: 400 });
  }
  const action = parsed.data.action;
  if (action === "finish") {
    if (upload.status !== "receiving") {
      return Response.json({ upload: uploadView(campaign, upload) });
    }
    const file = upload.files[0];
    const have = await storedBytes(upload.id, file.stored);
    if (upload.kind === "upload" && have < file.bytes) {
      return Response.json({ error: "Some of the file has not arrived yet.", received: have }, { status: 409 });
    }
    if (upload.kind === "record" && have < 16_000) {
      return Response.json({ error: "Nothing was recorded. Check the microphone and try again." }, { status: 400 });
    }
    upload = updateUpload(upload.id, { status: "queued", files: [{ ...file, bytes: have }] }) ?? upload;
    kickUploadJobs();
    return Response.json({ upload: uploadView(campaign, upload) });
  }
  if (action === "cancel") {
    if (upload.status === "done" || upload.stage === "finishing") {
      return Response.json({ error: "That session is already going into the story. Edit or delete its beats in the chronicle instead." }, { status: 409 });
    }
    upload = updateUpload(upload.id, { status: "cancelled", finishedAt: new Date().toISOString() }) ?? upload;
    if (uploadJobRunning(upload.id)) {
      // The job cleans up after itself as it stops.
      stopUploadJob(upload.id);
    } else {
      deleteUploadLines(upload.id);
      await deleteUploadFiles(upload.id);
    }
    await deleteVoiceSamples(upload.id);
    return Response.json({ upload: uploadView(campaign, upload) });
  }
  if (action === "write") {
    if (upload.status !== "waiting") {
      return Response.json({ upload: uploadView(campaign, upload) });
    }
    upload = updateUpload(upload.id, { status: "queued", progress: { ...upload.progress, skipNames: true } }) ?? upload;
    kickUploadJobs();
    return Response.json({ upload: uploadView(campaign, upload) });
  }
  if (upload.status !== "failed") {
    return Response.json({ upload: uploadView(campaign, upload) });
  }
  upload = updateUpload(upload.id, { status: "queued", error: "", finishedAt: null }) ?? upload;
  kickUploadJobs();
  return Response.json({ upload: uploadView(campaign, upload) });
}

const speakerSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("member"), userId: z.string().max(80), label: z.string().trim().min(1).max(80) }),
  z.object({ kind: z.literal("gm"), label: z.string().trim().min(1).max(80) }),
  z.object({ kind: z.literal("guest"), label: z.string().trim().min(1).max(80) }),
]);

const patchSchema = z.object({
  playedAt: z.string().datetime().optional(),
  attendees: z.array(z.string().max(80)).max(40).optional(),
  keepAudio: z.boolean().optional(),
  // Who each track's voice is, by the track's name.
  tracks: z.record(z.string().max(160), speakerSchema).optional(),
  // Who each voice of a one-microphone recording is, by its number (null:
  // not named after all). Servers with speakerSeparation.
  voices: z.record(z.string().regex(/^[1-9]\d?$/), speakerSchema.nullable()).optional(),
});

export async function PATCH(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  const { campaign } = loaded;
  let upload = loaded.upload;
  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "That change could not be read." }, { status: 400 });
  }
  const body = parsed.data;
  const members = new Set(listMembers(campaign.id).map((member) => member.userId));
  if (body.tracks) {
    const known = new Set(upload.files.map((file) => file.track).filter(Boolean));
    const allowed = speakerOptions(campaign);
    const speakers = { ...upload.speakers };
    for (const [track, choice] of Object.entries(body.tracks)) {
      if (!known.has(track)) continue;
      if (choice.kind === "member" && !members.has(choice.userId)) {
        return Response.json({ error: "That person is not at this table." }, { status: 400 });
      }
      const picked: SpeakerChoice =
        choice.kind === "member" ? (allowed.find((option) => option.kind === "member" && option.userId === choice.userId) ?? choice) : choice;
      speakers[speakerKey(track)] = picked;
      // Told once, kept for the next upload.
      rememberSpeaker(campaign.id, track, picked);
      relabelUploadTrack(upload.id, track, speakerLabel(picked, track));
    }
    upload = updateUpload(upload.id, { speakers }) ?? upload;
  }
  if (body.voices) {
    const allowed = speakerOptions(campaign);
    for (const [number, choice] of Object.entries(body.voices)) {
      if (choice?.kind === "member" && !members.has(choice.userId)) {
        return Response.json({ error: "That person is not at this table." }, { status: 400 });
      }
      const picked: SpeakerChoice | null =
        choice?.kind === "member" ? (allowed.find((option) => option.kind === "member" && option.userId === choice.userId) ?? choice) : choice;
      await nameVoice(campaign, upload.id, Number(number), picked);
    }
    // The last voice named: the story the session was waiting on goes ahead.
    if (upload.status === "waiting" && !voicesToName(upload.id).length) {
      upload = updateUpload(upload.id, { status: "queued" }) ?? upload;
      kickUploadJobs();
    }
  }
  // Named speakers show in Story > Transcript once the session is in it.
  if (body.tracks || body.voices) announceTranscriptChange(campaign.id);
  upload =
    updateUpload(upload.id, {
      playedAt: body.playedAt,
      attendees: body.attendees?.filter((id) => members.has(id)),
      keepAudio: body.keepAudio,
    }) ?? upload;
  return Response.json({ upload: uploadView(campaign, upload), tracks: trackSpeakers(campaign, upload) });
}

// Takes the upload off the list. One still under way is cancelled first.
// A session already in the story stays in it: its beats are the GM's to
// edit or delete in the chronicle, its transcript in the transcript.
export async function DELETE(request: Request, { params }: Params) {
  const loaded = await load(request, params);
  if (loaded instanceof Response) return loaded;
  const { upload } = loaded;
  if (uploadJobRunning(upload.id)) {
    updateUpload(upload.id, { status: "cancelled" });
    stopUploadJob(upload.id);
  }
  if (upload.status !== "done") {
    deleteUploadLines(upload.id);
  }
  await deleteUploadFiles(upload.id);
  await deleteVoiceSamples(upload.id);
  deleteUploadRow(upload.id);
  return Response.json({ ok: true });
}
