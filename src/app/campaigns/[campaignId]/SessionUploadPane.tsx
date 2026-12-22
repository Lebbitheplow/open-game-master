"use client";

import { FileAudio, RefreshCw, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import type { UploadView } from "@/lib/session-upload/service";
import { MAX_TRACKS, parsePastedText } from "@/lib/session-upload/upload-logic";
import { pickProblem, type PickProblem } from "@/lib/session-upload/pick-logic";
import { createUpload, patchUpload, sendFile, uploadAction, uploadSourceFor, type UploadSource } from "@/app/campaigns/[campaignId]/session-upload-client";

const ACCEPT = ".mp3,.m4a,.mp4,.aac,.wav,.ogg,.oga,.opus,.webm,.flac,.zip,audio/*";

function megabytes(bytes: number): string {
  return bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

type Details = { playedAt: string; attendees: string[] };

// Upload a recording: pick a file (or a zip of tracks from a Discord bot,
// or several tracks at once), watch it go up in pieces, carry on after a
// dropped connection. Files handed in (shared to the app, dropped on the
// dialog) start at once: choosing them was the GM's go.
export function SessionFilePane({
  campaignId,
  details,
  limits,
  resume,
  initial,
  onAdded,
}: {
  campaignId: string;
  details: Details;
  limits: { bytes: number; piece: number };
  // An upload cut off earlier: the same file picked again carries on.
  resume: UploadView | null;
  initial: UploadSource[] | null;
  onAdded: (upload: UploadView) => void;
}) {
  const t = useT();
  const [files, setFiles] = useState<UploadSource[]>([]);
  const [received, setReceived] = useState(0);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  // The upload being sent, once the server has made it: a failed send
  // carries on into the same one.
  const [uploadId, setUploadId] = useState<string | null>(resume?.id ?? null);
  const abort = useRef<AbortController | null>(null);
  // What the upload was made with, and what the dialog says now: a date or
  // a seat changed while it uploads is sent before the job starts.
  const sentDetails = useRef<Details | null>(null);
  const latest = useRef(details);
  useEffect(() => {
    latest.current = details;
  }, [details]);
  const [source, setSource] = useState<UploadSource | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  function problemWords(problem: PickProblem): string {
    switch (problem.kind) {
      case "notAudio":
        return t("{name} is not a recording this server can read. Send an MP3, M4A, WAV, OGG, OPUS, WEBM or FLAC file, or a zip of them.", { name: problem.name });
      case "empty":
        return t("{name} is empty.", { name: problem.name });
      case "zipWithOthers":
        return t("Send a zip on its own, or the recordings without it.");
      case "tooMany":
        return t("That is {count} recordings; a session can have at most {max} tracks.", { count: problem.count, max: problem.max });
      case "tooBig":
        return t("Those recordings come to over {size}. Save them as MP3 or FLAC (a 4-hour session is about 150 MB as MP3), or split them.", {
          size: megabytes(problem.max),
        });
    }
  }

  function pick(picked: UploadSource[]) {
    if (!picked.length || sending) return;
    setError("");
    const problem = pickProblem(picked, limits.bytes, MAX_TRACKS);
    if (problem) {
      setFiles(picked);
      setError(problemWords(problem));
      return;
    }
    const next = uploadSourceFor(picked);
    setFiles(picked);
    setReceived(0);
    setSource(next);
    void send(next);
  }

  async function send(upload: UploadSource) {
    setError("");
    let id = uploadId;
    if (resume && id === resume.id && (resume.bytes !== upload.size || resume.files[0]?.name !== upload.name)) {
      id = null;
    }
    setSending(true);
    abort.current = new AbortController();
    try {
      let from = 0;
      if (!id) {
        const made = { ...latest.current };
        const { upload: created } = await createUpload(campaignId, { kind: "upload", fileName: upload.name, bytes: upload.size, playedAt: made.playedAt, attendees: made.attendees });
        id = created.id;
        sentDetails.current = made;
        setUploadId(id);
      } else {
        from = id === resume?.id ? resume.received : received;
      }
      await sendFile(campaignId, id, upload, from, limits.piece, setReceived, abort.current.signal);
      const now = latest.current;
      const before = sentDetails.current;
      // Today reads as "now" on every render, so the day is what is compared.
      const day = (iso: string) => new Date(iso).toDateString();
      if (before && (day(before.playedAt) !== day(now.playedAt) || before.attendees.join() !== now.attendees.join())) {
        await patchUpload(campaignId, id, { playedAt: now.playedAt, attendees: now.attendees });
      }
      const { upload: finished } = await uploadAction(campaignId, id, "finish");
      onAdded(finished);
    } catch (failure) {
      if (!abort.current.signal.aborted) {
        setError(failure instanceof Error ? failure.message : String(failure));
      }
    } finally {
      setSending(false);
    }
  }

  // Handed in with the dialog: sent once, when the pane first shows (a
  // tick later: an effect body starts no state change of its own).
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !initial?.length) return;
    started.current = true;
    const timer = window.setTimeout(() => pick(initial), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  const total = source?.size ?? files.reduce((sum, file) => sum + file.size, 0);
  const percent = files.length ? Math.round((received / Math.max(1, total)) * 100) : 0;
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
          event.stopPropagation();
          pick(Array.from(event.dataTransfer.files));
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
          multiple
          className="sr-only"
          disabled={sending}
          onChange={(event) => {
            pick(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      </label>

      {files.length ? (
        <div className="live-in space-y-1.5" data-upload-files="">
          <ul className="stagger space-y-1">
            {files.slice(0, 6).map((file, index) => (
              <li key={`${file.name}-${index}`} className="flex items-center gap-2 text-sm text-stone-200">
                <Upload aria-hidden="true" className="size-4 shrink-0 text-amber-300" />
                <span className="min-w-0 flex-1 truncate">{file.name}</span>
                <span className="shrink-0 text-xs tabular-nums text-stone-400">{megabytes(file.size)}</span>
              </li>
            ))}
          </ul>
          {files.length > 6 ? <p className="text-xs text-stone-400">{t("and {count} more", { count: files.length - 6 })}</p> : null}
          {files.length > 1 ? (
            <p className="text-xs leading-5 text-stone-400">{t("Each recording is read as one person's track, the way a Discord recording bot saves them. You say who is who next.")}</p>
          ) : null}
          <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={t("Uploaded")}>
            <div className="bar-ease h-full rounded-full bg-amber-400/80" style={{ width: `${Math.max(2, percent)}%` }} />
          </div>
          <p role="status" className="text-xs text-stone-400">
            {sending ? t("Uploading: {done} of {total}.", { done: megabytes(received), total: megabytes(total) }) : null}
          </p>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="space-y-2">
          <p className="text-sm text-red-300">{error}</p>
          {source && uploadId ? (
            <button type="button" onClick={() => void send(source)} className={ui.btnSecondary}>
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
