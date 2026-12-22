import path from "node:path";
import { z } from "zod";
import { isErrorResponse, requirePrepAuthority } from "@/lib/campaign-api";
import { isAgentRequest } from "@/lib/dm/agent-turn";
import { listMembers } from "@/lib/db/campaigns";
import { createUpload, listUploads } from "@/lib/db/session-uploads";
import { nextSessionNumber, openSessionHasPlay, sessionHoldOn } from "@/lib/dm/session-hold";
import { kickUploadJobs } from "@/lib/session-upload/job";
import { speakerOptions, uploadView } from "@/lib/session-upload/service";
import { roomFor } from "@/lib/session-upload/storage";
import { sessionEngine } from "@/lib/session-upload/transcribe";
import { MAX_PASTE_CHARS, MAX_UPLOAD_BYTES, parsePastedText, UPLOAD_PIECE_BYTES } from "@/lib/session-upload/upload-logic";
import { looksLikeAudioName } from "@/lib/session-upload/audio-format-logic";
import { isPlaytest, isWorkshop } from "@/lib/workshop/kind";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Sessions played elsewhere, brought in (src/lib/session-upload). The GM,
// or the party lead where the AI runs the story: whoever keeps the story's
// record (requirePrepAuthority). Players see what comes of it, the story
// and the transcript, not the uploads.

const createSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("upload"),
    fileName: z.string().trim().min(1).max(240),
    bytes: z.number().int().positive(),
    playedAt: z.string().datetime().optional(),
    attendees: z.array(z.string().max(80)).max(40).optional(),
    keepAudio: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("record"),
    playedAt: z.string().datetime().optional(),
    attendees: z.array(z.string().max(80)).max(40).optional(),
    keepAudio: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("paste"),
    text: z.string().trim().min(1).max(MAX_PASTE_CHARS),
    playedAt: z.string().datetime().optional(),
    attendees: z.array(z.string().max(80)).max(40).optional(),
  }),
]);

export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const { campaign } = context;
  const engine = await sessionEngine();
  return Response.json({
    uploads: listUploads(campaignId).map((upload) => uploadView(campaign, upload)),
    // What the dialog needs before anything is sent: whether the server can
    // hear a recording at all, the next session's number, and whether a
    // session open at the table will be ended to make room for this one.
    canTranscribe: engine !== null,
    engine: engine?.label ?? "",
    nextSession: nextSessionNumber(campaignId) + (!sessionHoldOn(campaignId) && openSessionHasPlay(campaignId) ? 1 : 0),
    endsOpenSession: !sessionHoldOn(campaignId) && openSessionHasPlay(campaignId) ? nextSessionNumber(campaignId) : null,
    speakers: speakerOptions(campaign).map((option) =>
      option.kind === "member" ? { kind: option.kind, userId: option.userId, label: option.label } : { kind: option.kind, label: option.label },
    ),
    members: listMembers(campaignId)
      .filter((member) => !member.userId.startsWith("comp_"))
      .map((member) => ({ userId: member.userId, username: member.username })),
    limits: { bytes: MAX_UPLOAD_BYTES, piece: UPLOAD_PIECE_BYTES, pasteChars: MAX_PASTE_CHARS },
  });
}

export async function POST(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requirePrepAuthority(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  if (isAgentRequest(request)) {
    return Response.json({ error: "Only a person at the table can add a session." }, { status: 403 });
  }
  const { campaign, user } = context;
  if (isWorkshop(campaign) || isPlaytest(campaign)) {
    return Response.json({ error: "Only a campaign has sessions." }, { status: 400 });
  }
  if (campaign.status !== "active") {
    return Response.json({ error: campaign.status === "lobby" ? "Start the adventure first, then add its sessions." : "The campaign has ended." }, { status: 400 });
  }
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Say whether you are recording, uploading a file, or pasting text, and send what it needs." }, { status: 400 });
  }
  const body = parsed.data;
  const members = new Set(listMembers(campaignId).map((member) => member.userId));
  const attendees = (body.attendees ?? [...members]).filter((id) => members.has(id));
  const playedAt = body.playedAt ?? new Date().toISOString();

  if (body.kind === "paste") {
    if (!parsePastedText(body.text).lines.length) {
      return Response.json({ error: "There is nothing to add in that text." }, { status: 400 });
    }
    const upload = createUpload({ campaignId, createdBy: user.id, kind: "paste", status: "queued", playedAt, attendees, text: body.text });
    kickUploadJobs();
    return Response.json({ upload: uploadView(campaign, upload) }, { status: 201 });
  }

  if (!(await sessionEngine())) {
    return Response.json(
      { error: "This server cannot turn speech into text yet. An admin can install the built-in engine under Admin > Speech. You can still paste a transcript or write notes." },
      { status: 409 },
    );
  }
  if (body.kind === "upload") {
    const name = body.fileName;
    if (!looksLikeAudioName(name) && path.extname(name).toLowerCase() !== ".zip") {
      return Response.json({ error: "Send an MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC file, or a zip of them." }, { status: 400 });
    }
    if (body.bytes > MAX_UPLOAD_BYTES) {
      return Response.json({ error: "That file is over 2 GB. Save the recording as MP3 or FLAC (a 4-hour session is about 150 MB as MP3), or split it." }, { status: 413 });
    }
    if ((await roomFor(body.bytes)) === false) {
      return Response.json({ error: "The server's disk does not have room for that recording right now." }, { status: 507 });
    }
    const upload = createUpload({
      campaignId,
      createdBy: user.id,
      kind: "upload",
      status: "receiving",
      playedAt,
      attendees,
      keepAudio: body.keepAudio,
      files: [{ name, stored: "upload-original", bytes: body.bytes, track: "", seconds: null }],
    });
    return Response.json({ upload: uploadView(campaign, upload) }, { status: 201 });
  }
  const upload = createUpload({
    campaignId,
    createdBy: user.id,
    kind: "record",
    status: "receiving",
    playedAt,
    attendees,
    keepAudio: body.keepAudio,
    files: [{ name: "Recording", stored: "recording.pcm", bytes: 0, track: "", seconds: null }],
  });
  return Response.json({ upload: uploadView(campaign, upload) }, { status: 201 });
}
