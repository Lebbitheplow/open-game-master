"use client";

import { FileAudio, RefreshCw, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import type { UploadView } from "@/lib/session-upload/service";
import { parsePastedText } from "@/lib/session-upload/upload-logic";
import { createUpload, sendFile, uploadAction } from "@/app/campaigns/[campaignId]/session-upload-client";

const ACCEPT = ".mp3,.m4a,.mp4,.aac,.wav,.ogg,.oga,.opus,.webm,.flac,.zip,audio/*";

function megabytes(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

// Upload a recording: pick a file (or a zip of tracks from a Discord bot),
// watch it go up in pieces, carry on after a dropped connection.
export function SessionFilePane({
  campaignId,
  details,
  limits,
  resume,
  onAdded,
}: {
  campaignId: string;
  details: { playedAt: string; attendees: string[] };
  limits: { bytes: number; piece: number };
  // An upload cut off earlier: the same file picked again carries on.
  resume: UploadView | null;
  onAdded: (upload: UploadView) => void;
}) {
  const t = useT();
  const [file, setFile] = useState<File | null>(null);
  const [received, setReceived] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // The upload being sent, once the server has made it: a failed send
  // carries on into the same one.
  const [uploadId, setUploadId] = useState<string | null>(resume?.id ?? null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function send(picked: File) {
    setError("");
    if (picked.size > limits.bytes) {
      setError(t("That file is over {size}. Save the recording as MP3 or FLAC (a 4-hour session is about 150 MB as MP3), or split it.", { size: megabytes(limits.bytes) }));
      return;
    }
    let id = uploadId;
    if (resume && id === resume.id && (resume.bytes !== picked.size || resume.files[0]?.name !== picked.name)) {
      id = null;
    }
    setSending(true);
    abort.current = new AbortController();
    try {
      let from = 0;
      if (!id) {
        const { upload } = await createUpload(campaignId, { kind: "upload", fileName: picked.name, bytes: picked.size, playedAt: details.playedAt, attendees: details.attendees });
        id = upload.id;
        setUploadId(id);
      } else {
        from = id === resume?.id ? resume.received : received;
      }
      await sendFile(campaignId, id, picked, from, limits.piece, setReceived, abort.current.signal);
      const { upload } = await uploadAction(campaignId, id, "finish");
      onAdded(upload);
    } catch (failure) {
      if (!abort.current.signal.aborted) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    } finally {
      setSending(false);
    }
  }

  const percent = file ? Math.round((received / Math.max(1, file.size)) * 100) : 0;
  return (
    <div className="reveal space-y-4">
      <label
        className={cn(
          "flex min-h-32 cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-amber-500/40 bg-stone-900/40 px-4 py-6 text-center",
          "hover:border-amber-400/70 hover:bg-stone-900/70 focus-within:ring-2 focus-within:ring-amber-400/50",
          sending && "pointer-events-none opacity-60",
        )}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          const dropped = event.dataTransfer.files[0];
          if (dropped && !sending) {
            setFile(dropped);
            void send(dropped);
          }
        }}
      >
        <FileAudio aria-hidden="true" className="size-7 text-amber-200" />
        <span className="font-display text-sm tracking-wide text-amber-100">{resume ? t("Pick the same file to carry on") : t("Choose a recording")}</span>
        <span className="text-xs leading-5 text-stone-400">
          {t("MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC, up to {size} and 6 hours. A zip from a Discord recording bot, one track per person, is fine too.", { size: megabytes(limits.bytes) })}
        </span>
        <input
          type="file"
          accept={ACCEPT}
          className="sr-only"
          disabled={sending}
          onChange={(event) => {
            const picked = event.target.files?.[0];
            if (picked) {
              setFile(picked);
              void send(picked);
            }
          }}
        />
      </label>

      {file ? (
        <div className="live-in space-y-1.5">
          <p className="flex items-center gap-2 text-sm text-stone-200">
            <Upload aria-hidden="true" className="size-4 text-amber-300" />
            <span className="min-w-0 truncate">{file.name}</span>
          </p>
          <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t("Uploaded")}>
            <div className="bar-ease h-full rounded-full bg-amber-400/80" style={{ width: `${Math.max(2, percent)}%` }} />
          </div>
          <p role="status" className="text-xs text-stone-400">
            {sending ? t("Uploading: {done} of {total}.", { done: megabytes(received), total: megabytes(file.size) }) : null}
          </p>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-red-300">{error}</p>
          {file && uploadId ? (
            <button type="button" onClick={() => void send(file)} className={ui.btnSecondary}>
              <RefreshCw aria-hidden="true" className="size-4" /> {t("Carry on uploading")}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// Paste a transcript, or write what happened: the GM's words go into the
// story as written; a transcript is written up like a recording's.
export function SessionPastePane({
  campaignId,
  details,
  maxChars,
  onAdded,
}: {
  campaignId: string;
  details: { playedAt: string; attendees: string[] };
  maxChars: number;
  onAdded: (upload: UploadView) => void;
}) {
  const t = useT();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const kind = text.trim() ? parsePastedText(text).kind : null;

  async function add() {
    setBusy(true);
    setError("");
    try {
      const { upload } = await createUpload(campaignId, { kind: "paste", text, playedAt: details.playedAt, attendees: details.attendees });
      onAdded(upload);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="reveal space-y-3">
      <label className="block space-y-1.5">
        <span className="text-sm text-stone-200">{t("What happened")}</span>
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, maxChars))}
          rows={10}
          placeholder={t("Paste a transcript (lines like “Mara: I open the door”), or write what happened in your own words.")}
          className={cn(ui.input, "min-h-48 resize-y leading-6")}
        />
      </label>
      <p role="status" className="text-xs leading-5 text-stone-400">
        {kind === "transcript"
          ? t("Read as a transcript: each person's lines are kept, and the story is written from them.")
          : kind === "notes"
            ? t("Read as notes: they go into the story as you wrote them.")
            : t("Lines that start with a name and a colon are read as a transcript; anything else as your notes.")}
      </p>
      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}
      <button type="button" disabled={busy || !text.trim()} onClick={() => void add()} className={ui.btnPrimary}>
        {t("Add to the story")}
      </button>
    </div>
  );
}
