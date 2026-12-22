"use client";

import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import type { UploadView } from "@/lib/session-upload/service";
import { progressFraction, progressWords, type SpeakerChoice } from "@/lib/session-upload/upload-logic";
import { patchUpload, uploadAction } from "@/app/campaigns/[campaignId]/session-upload-client";
import type { UploadLine } from "@/lib/db/voice-transcript";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { SessionVoices } from "@/app/campaigns/[campaignId]/SessionVoices";

// Where an upload stands, in words and a bar, with what the GM can do
// there: cancel it, try a failed one again, say who each voice is.

function viewOf(upload: UploadView) {
  return {
    status: upload.status,
    stage: upload.stage,
    doneSeconds: upload.doneSeconds,
    totalSeconds: upload.totalSeconds,
    stageStartedAt: upload.stageStartedAt,
    stageStartSeconds: upload.stageStartSeconds,
    error: upload.error,
    sessionNumber: upload.sessionNumber,
    part: upload.part,
    parts: upload.parts,
    ahead: upload.ahead,
    voiceCount: upload.voiceCount,
    unnamed: upload.unnamed,
  };
}

// The progress line and bar, for the dialog and the table's strip.
export function UploadProgressLine({ upload, compact = false }: { upload: UploadView; compact?: boolean }) {
  const t = useT();
  // The time left is read from the clock: a tick a second keeps it honest
  // between the server's answers.
  const [now, setNow] = useState(() => Date.now());
  const active = upload.status === "working" || upload.status === "queued";
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active]);
  const fraction = progressFraction(viewOf(upload));
  const words = progressWords(viewOf(upload), now, t);
  const failed = upload.status === "failed";
  return (
    <div className={cn("min-w-0", compact ? "space-y-1" : "space-y-2")}>
      <p
        key={`${upload.status}-${upload.stage}`}
        role="status"
        className={cn("live-in flex items-start gap-2 text-sm", failed ? "text-red-300" : upload.status === "done" ? "text-emerald-200" : "text-stone-200")}
      >
        {active ? <Loader2 aria-hidden="true" className="mt-0.5 size-4 shrink-0 animate-spin text-amber-300" /> : null}
        {upload.status === "done" ? <Check aria-hidden="true" className="tick-in mt-0.5 size-4 shrink-0" /> : null}
        <span className="min-w-0">{words}</span>
      </p>
      {active || upload.status === "done" ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)} aria-label={t("How far along")}>
          <div className="bar-ease h-full rounded-full bg-amber-400/80" style={{ width: `${Math.max(3, Math.round(fraction * 100))}%` }} />
        </div>
      ) : null}
    </div>
  );
}

export function UploadProgress({
  campaignId,
  upload,
  speakers,
  onChanged,
}: {
  campaignId: string;
  upload: UploadView;
  speakers: SpeakerChoice[];
  onChanged: (upload: UploadView) => void;
}) {
  const t = useT();
  const capabilities = useCapabilities();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const tracks = Object.entries(upload.tracks);
  // An older host sends no voices; this one may have none to show yet.
  const voices = hostOffers(capabilities, "speakerSeparation") && upload.voices?.length ? upload.voices : null;
  const active = upload.status === "working" || upload.status === "queued" || upload.status === "receiving";

  async function act(action: "cancel" | "retry") {
    if (action === "cancel") {
      const sure = await appConfirm(t("Stop bringing this session in? Nothing of it is kept: no transcript, no story, no audio."), {
        title: t("Cancel this session?"),
        actionLabel: t("Cancel it"),
        tone: "danger",
      });
      if (!sure) return;
    }
    setBusy(true);
    setError("");
    try {
      onChanged((await uploadAction(campaignId, upload.id, action)).upload);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  async function name(track: string, choice: SpeakerChoice) {
    setError("");
    try {
      onChanged((await patchUpload(campaignId, upload.id, { tracks: { [track]: choice } })).upload);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <div className="space-y-4">
      <UploadProgressLine upload={upload} />
      {active ? (
        <p className="text-xs leading-5 text-stone-400">
          {t("You can close this and carry on. It keeps going on the server, even through a restart, and the bell rings when the session is in the story.")}
        </p>
      ) : null}

      {tracks.length ? (
        <section aria-labelledby={`who-${upload.id}`} className="reveal space-y-2">
          <h3 id={`who-${upload.id}`} className="font-display text-sm tracking-wide text-amber-100">
            {t("Who is who")}
          </h3>
          <p className="text-xs leading-5 text-stone-400">
            {t("Each track of the recording is one person. Say who each is once; the next recording remembers.")}
          </p>
          <ul className="stagger space-y-2">
            {tracks.map(([track, choice]) => (
              <li key={track} className="flex flex-wrap items-center gap-2">
                <span className="min-w-[6rem] flex-1 truncate text-sm text-stone-200" title={track}>
                  {track}
                </span>
                <SpeakerSelect
                  label={t("Who is {name}?", { name: track })}
                  value={choice}
                  speakers={speakers}
                  fallback={track}
                  onChange={(next) => void name(track, next)}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {voices ? <SessionVoices campaignId={campaignId} upload={upload} speakers={speakers} onChanged={onChanged} /> : null}

      {upload.status === "done" && !tracks.length && upload.kind !== "paste" ? (
        <UnnamedLines campaignId={campaignId} upload={upload} speakers={speakers} />
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {upload.status === "failed" ? (
          <button type="button" disabled={busy} onClick={() => void act("retry")} className={ui.btnPrimary}>
            <RefreshCw aria-hidden="true" className="size-4" /> {t("Try again")}
          </button>
        ) : null}
        {(active || upload.status === "waiting") && upload.stage !== "finishing" ? (
          <button type="button" disabled={busy} onClick={() => void act("cancel")} className={ui.btnSecondary}>
            <X aria-hidden="true" className="size-4" /> {t("Cancel this session")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function choiceKey(choice: SpeakerChoice | null): string {
  if (!choice) return "";
  return choice.kind === "member" ? `member:${choice.userId}` : `${choice.kind}:${choice.label}`;
}

export function SpeakerSelect({
  label,
  value,
  speakers,
  fallback,
  unnamed,
  onChange,
}: {
  label: string;
  value: SpeakerChoice | null;
  speakers: SpeakerChoice[];
  fallback: string;
  /** What an unnamed pick reads; a track shows its file's name by default. */
  unnamed?: string;
  onChange: (choice: SpeakerChoice) => void;
}) {
  const t = useT();
  const current = choiceKey(value);
  return (
    <select
      aria-label={label}
      value={current}
      onChange={(event) => {
        const picked = speakers.find((choice) => choiceKey(choice) === event.target.value);
        if (picked) onChange(picked.kind === "guest" ? { kind: "guest", label: fallback } : picked);
      }}
      className={cn(ui.input, "h-10 w-auto min-w-[10rem] py-0 pr-9")}
    >
      {!current ? <option value="">{unnamed ?? t("Not named yet ({name})", { name: fallback })}</option> : null}
      {value?.kind === "guest" ? <option value={current}>{t("Guest: {name}", { name: value.label })}</option> : null}
      {speakers.map((choice) =>
        choice.kind === "guest" && value?.kind === "guest" ? null : (
          <option key={choiceKey(choice)} value={choiceKey(choice)}>
            {choice.kind === "guest" ? t("A guest") : choice.label}
          </option>
        ),
      )}
    </select>
  );
}

// One microphone heard the whole table: the lines come in as "Speaker",
// and the GM can say who said any of them.
function UnnamedLines({ campaignId, upload, speakers }: { campaignId: string; upload: UploadView; speakers: SpeakerChoice[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<UploadLine[] | null>(null);
  const [shown, setShown] = useState(40);
  useEffect(() => {
    if (!open || lines) return;
    void fetch(`/api/campaigns/${campaignId}/session-uploads/${upload.id}/lines`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : { lines: [] }))
      .then((body: { lines: UploadLine[] }) => setLines(body.lines));
  }, [open, lines, campaignId, upload.id]);
  async function label(line: UploadLine, choice: SpeakerChoice) {
    const speaker = { label: choice.kind === "guest" ? t("A guest") : choice.label, userId: choice.kind === "member" ? choice.userId : undefined };
    setLines((current) => current?.map((entry) => (entry.id === line.id ? { ...entry, speaker: speaker.label, userId: speaker.userId ?? "" } : entry)) ?? null);
    await fetch(`/api/campaigns/${campaignId}/session-uploads/${upload.id}/lines`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: [line.id], speaker }),
    });
  }
  // "Speaker 2": a voice told apart but never named.
  const unnamed = lines?.filter((line) => /^Speaker( \d+)?$/.test(line.speaker)).length ?? 0;
  return (
    <section className="space-y-2">
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className={ui.btnSmall}>
        {open ? t("Hide who said what") : t("Say who said what")}
      </button>
      {open ? (
        <div className="reveal space-y-2">
          <p className="text-xs leading-5 text-stone-400">
            {lines
              ? t("One microphone heard everyone, so the lines say Speaker. Name the ones that matter; {count} are still unnamed.", { count: unnamed })
              : t("Reading the transcript...")}
          </p>
          <ul className="stagger max-h-[45vh] space-y-2 overflow-y-auto pr-1">
            {(lines ?? []).slice(0, shown).map((line) => (
              <li key={line.id} className="rounded-lg border border-stone-800 bg-stone-900/40 p-2">
                <p className="text-sm leading-6 text-stone-200">{line.text}</p>
                <div className="mt-1.5">
                  <SpeakerSelect
                    label={t("Who said: {line}", { line: line.text.slice(0, 60) })}
                    value={/^Speaker( \d+)?$/.test(line.speaker) ? null : speakers.find((choice) => choice.label === line.speaker) ?? { kind: "guest", label: line.speaker }}
                    speakers={speakers}
                    fallback={line.speaker}
                    onChange={(choice) => void label(line, choice)}
                  />
                </div>
              </li>
            ))}
          </ul>
          {lines && lines.length > shown ? (
            <button type="button" onClick={() => setShown((value) => value + 40)} className={ui.btnSmall}>
              {t("Show more lines")}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
