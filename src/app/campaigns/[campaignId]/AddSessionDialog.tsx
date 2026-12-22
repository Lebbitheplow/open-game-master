"use client";

import { ArrowLeft, CalendarDays, ClipboardList, FileAudio, Mic, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/lib/cn";
import { micBlockMessage, micBlockReason } from "@/lib/secure-context";
import { useLocale, useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import type { UploadView } from "@/lib/session-upload/service";
import type { UploadKind } from "@/lib/session-upload/upload-logic";
import { playedDayFor } from "@/lib/session-upload/pick-logic";
import {
  closeAddSession,
  deleteUpload,
  fetchUploads,
  openAddSession,
  uploadAction,
  useAddSessionState,
  type UploadSource,
  type UploadsInfo,
} from "@/app/campaigns/[campaignId]/session-upload-client";
import { SessionRecordPane } from "@/app/campaigns/[campaignId]/SessionRecordPane";
import { clearFailedRecording, recordingState, useRecording } from "@/app/campaigns/[campaignId]/session-recorder";
import { SessionFilePane, SessionPastePane } from "@/app/campaigns/[campaignId]/SessionUploadPane";
import { UploadProgress, UploadProgressLine } from "@/app/campaigns/[campaignId]/SessionUploadProgress";

// "Add a session": a session the table played somewhere else (in person,
// on Discord, last month) brought into the campaign three ways. Everything
// that can have a good default has one: played today, everyone was there,
// the next session's number. The GM picks a way in and goes.

type Step = "choose" | UploadKind | "progress";

const ACTIVE = new Set(["receiving", "queued", "working"]);

function recordingNow(): boolean {
  const status = recordingState().status;
  return status === "recording" || status === "paused" || status === "stopping";
}

function todayInput(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// A day picked as the day it was played: now for today, else the evening.
function playedAtFor(day: string): string {
  if (day === todayInput()) return new Date().toISOString();
  const [year, month, date] = day.split("-").map(Number);
  return new Date(year, (month || 1) - 1, date || 1, 19, 0, 0).toISOString();
}

export function AddSessionDialog({ campaignId }: { campaignId: string }) {
  const t = useT();
  const { open, uploadId, kind, files } = useAddSessionState();
  // Each opening starts afresh, on the way in or upload it was opened on.
  const [opened, setOpened] = useState(0);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpened((count) => count + 1);
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? openAddSession() : closeAddSession())}
      title={t("Add a session")}
      icon={<CalendarDays aria-hidden="true" className="size-5 text-amber-300" />}
      width="w-[min(94vw,38rem)]"
    >
      {open ? <AddSessionContent key={opened} campaignId={campaignId} uploadId={uploadId} kind={kind} files={files} /> : null}
    </Dialog>
  );
}

function AddSessionContent({
  campaignId,
  uploadId,
  kind,
  files,
}: {
  campaignId: string;
  uploadId: string | null;
  kind: UploadKind | null;
  files: UploadSource[] | null;
}) {
  const t = useT();
  const locale = useLocale();
  const recording = useRecording();
  const [info, setInfo] = useState<UploadsInfo | null>(null);
  const [error, setError] = useState("");
  const [step, setStep] = useState<Step>(() => (uploadId ? "progress" : files ? "upload" : recordingNow() ? "record" : (kind ?? "choose")));
  const [current, setCurrent] = useState<string | null>(uploadId);
  // Recordings handed in (shared to the app, dropped on the dialog), and
  // the day they say they were made: a phone saves a recording when it stops.
  const [handed, setHanded] = useState<{ files: UploadSource[]; round: number } | null>(files ? { files, round: 0 } : null);
  const [dragging, setDragging] = useState(false);
  const [day, setDay] = useState(() => (files ? playedDayFor(files, new Date()) : todayInput()));
  const [absent, setAbsent] = useState<string[]>([]);
  const [editingDetails, setEditingDetails] = useState(false);

  const load = useCallback(() => {
    return fetchUploads(campaignId)
      .then((next) => {
        setInfo(next);
        setError("");
      })
      .catch((failure: unknown) => setError(failure instanceof Error ? failure.message : String(failure)));
  }, [campaignId]);

  useEffect(() => {
    void load();
  }, [load]);

  const uploads = useMemo(() => info?.uploads ?? [], [info]);
  const shown = uploads.find((upload) => upload.id === current) ?? null;
  // While anything is under way the dialog reads it again every two seconds.
  const busy = uploads.some((upload) => ACTIVE.has(upload.status) && upload.kind !== "record") || (shown ? ACTIVE.has(shown.status) : false);
  useEffect(() => {
    if (!busy) return;
    const timer = window.setInterval(() => void load(), 2000);
    return () => window.clearInterval(timer);
  }, [busy, load]);

  const attendees = (info?.members ?? []).map((member) => member.userId).filter((id) => !absent.includes(id));
  const details = { playedAt: playedAtFor(day), attendees };
  const everyone = absent.length === 0;
  const dayWords =
    day === todayInput()
      ? t("today")
      : new Date(playedAtFor(day)).toLocaleDateString(locale, {
          weekday: "short",
          month: "short",
          day: "numeric",
        });

  function added(upload: UploadView) {
    setInfo((previous) =>
      previous
        ? {
            ...previous,
            uploads: [upload, ...previous.uploads.filter((entry) => entry.id !== upload.id)],
          }
        : previous,
    );
    setCurrent(upload.id);
    setStep("progress");
  }

  function changed(upload: UploadView) {
    setInfo((previous) =>
      previous
        ? {
            ...previous,
            uploads: previous.uploads.map((entry) => (entry.id === upload.id ? upload : entry)),
          }
        : previous,
    );
  }

  // Earlier ones worth a word: under way, failed, or cut off mid-way.
  const earlier = uploads.filter(
    (upload) => upload.id !== current && upload.id !== recording?.uploadId && (ACTIVE.has(upload.status) || upload.status === "failed" || upload.status === "waiting"),
  );
  const cutOffFile = uploads.find((upload) => upload.kind === "upload" && upload.status === "receiving" && upload.received > 0) ?? null;
  const canHear = info?.canTranscribe ?? true;
  // A page on a plain http address has no microphone at all (the browser's
  // rule); recording is offered where the page can open one.
  const micBlocked = micBlockReason();

  // A recording dropped anywhere on the dialog while it offers the ways in
  // goes straight to the upload, as if picked there.
  const takesDrop = step === "choose" && canHear;
  function dropped(list: File[]) {
    if (!list.length) return;
    if (!handed) setDay(playedDayFor(list, new Date()));
    setHanded((previous) => ({ files: list, round: (previous?.round ?? 0) + 1 }));
    setStep("upload");
  }

  return (
    <div
      className={cn("relative space-y-4 rounded-xl", dragging && "ring-2 ring-amber-400/60")}
      data-add-session=""
      onDragOver={(event) => {
        if (!takesDrop || !event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        setDragging(false);
        if (!takesDrop) return;
        event.preventDefault();
        dropped(Array.from(event.dataTransfer.files));
      }}
    >
      {dragging ? (
        <div
          aria-hidden="true"
          className="live-in pointer-events-none absolute -inset-2 z-10 flex items-center justify-center rounded-xl border-2 border-dashed border-amber-400/70 bg-stone-950/85 font-display text-sm tracking-wide text-amber-100"
        >
          {t("Drop the recording to upload it")}
        </div>
      ) : null}
      {step !== "choose" && !(step === "record" && recording && recording.state.status !== "error" && recording.state.status !== "refused") ? (
        <button
          type="button"
          onClick={() => {
            clearFailedRecording();
            // Files handed in were the way in; back at the choice they are let go.
            setHanded(null);
            setStep("choose");
          }}
          className={cn(ui.btnSmall, "h-10")}
        >
          <ArrowLeft aria-hidden="true" className="size-4" /> {t("Back")}
        </button>
      ) : null}

      {step === "choose" || step === "upload" || step === "paste" ? (
        <div className="rounded-lg border border-stone-800 bg-stone-900/30 px-3 py-2 text-sm text-stone-300">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              {t("Session {n}, played {day}, {who}.", {
                n: info?.nextSession ?? 1,
                day: dayWords,
                who: everyone ? t("everyone was there") : t("{count} were there", { count: attendees.length }),
              })}
            </span>
            <button
              type="button"
              onClick={() => setEditingDetails((value) => !value)}
              aria-expanded={editingDetails}
              className="text-amber-300 underline-offset-2 hover:underline"
            >
              {editingDetails ? t("Done") : t("Change")}
            </button>
          </p>
          {editingDetails ? (
            <div className="reveal mt-3 space-y-3">
              <label className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-stone-400">{t("Played on")}</span>
                <input
                  type="date"
                  value={day}
                  max={todayInput()}
                  onChange={(event) => setDay(event.target.value || todayInput())}
                  className={cn(ui.input, "h-10 w-auto")}
                />
              </label>
              <fieldset className="space-y-1.5">
                <legend className="text-xs text-stone-400">{t("Who was there")}</legend>
                <div className="flex flex-wrap gap-2">
                  {(info?.members ?? []).map((member) => {
                    const there = !absent.includes(member.userId);
                    return (
                      <button
                        key={member.userId}
                        type="button"
                        aria-pressed={there}
                        onClick={() => setAbsent((list) => (there ? [...list, member.userId] : list.filter((id) => id !== member.userId)))}
                        className={cn(ui.btnSmall, "h-10", there && "border-amber-400/60 text-amber-100")}
                      >
                        {member.username}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            </div>
          ) : null}
          {info?.endsOpenSession ? (
            <p className="mt-2 text-xs leading-5 text-amber-200/90">
              {t("Session {open} is still open at the table. Adding this one ends it first, as it stands.", { open: info.endsOpenSession })}
            </p>
          ) : null}
        </div>
      ) : null}

      {step === "choose" ? (
        <>
          <div className="stagger grid gap-2 sm:grid-cols-3">
            <WayIn
              icon={<Mic className="size-6" />}
              title={t("Record here")}
              hint={t("Record the session as you play, from this device.")}
              disabled={!canHear || Boolean(micBlocked)}
              onPick={() => setStep("record")}
            />
            <WayIn
              icon={<FileAudio className="size-6" />}
              title={t("Upload a recording")}
              hint={t("A recording from a phone, a recorder or a Discord bot. You can drop it here too.")}
              disabled={!canHear}
              onPick={() => setStep("upload")}
            />
            <WayIn
              icon={<ClipboardList className="size-6" />}
              title={t("Paste or write")}
              hint={t("A transcript, or a few lines of what happened.")}
              onPick={() => setStep("paste")}
            />
          </div>
          {!canHear ? (
            <p className="text-xs leading-5 text-amber-200/90">
              {t(
                "This server cannot turn speech into text yet, so recordings wait until an admin installs it under Admin > Speech. Pasting and writing work now.",
              )}
            </p>
          ) : micBlocked ? (
            <p className="text-xs leading-5 text-amber-200/90">
              {t(micBlockMessage(micBlocked))} {t("Uploading a recording works from here.")}
            </p>
          ) : (
            <p className="text-xs leading-5 text-stone-400">
              {t(
                "A recording is written down on this server, then a story is written from it in 15-minute parts. Players read the story and the transcript; the audio is deleted once it is written down.",
              )}
            </p>
          )}
          {cutOffFile ? (
            <EarlierRow
              upload={cutOffFile}
              campaignId={campaignId}
              onOpen={() => {
                setCurrent(cutOffFile.id);
                setStep("upload");
              }}
              onGone={load}
            />
          ) : null}
          {earlier
            .filter((upload) => upload !== cutOffFile)
            .map((upload) => (
              <EarlierRow
                key={upload.id}
                upload={upload}
                campaignId={campaignId}
                onOpen={() => {
                  setCurrent(upload.id);
                  setStep("progress");
                }}
                onGone={load}
              />
            ))}
        </>
      ) : null}

      {step === "record" ? <SessionRecordPane campaignId={campaignId} attendees={details.attendees} onAdded={added} onBack={() => setStep("choose")} /> : null}
      {step === "upload" && info ? (
        <SessionFilePane
          key={handed?.round ?? -1}
          campaignId={campaignId}
          details={details}
          limits={info.limits}
          resume={shown?.status === "receiving" ? shown : null}
          initial={handed?.files ?? null}
          onAdded={added}
        />
      ) : null}
      {step === "paste" && info ? <SessionPastePane campaignId={campaignId} details={details} maxChars={info.limits.pasteChars} onAdded={added} /> : null}
      {step === "progress" && shown && info ? <UploadProgress campaignId={campaignId} upload={shown} speakers={info.speakers} onChanged={changed} /> : null}

      {error ? (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function WayIn({
  icon,
  title,
  hint,
  disabled = false,
  onPick,
}: {
  icon: React.ReactNode;
  title: string;
  hint: string;
  disabled?: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onPick}
      className={cn(
        ui.tile,
        ui.tileHover,
        "min-h-28 text-stone-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 disabled:cursor-not-allowed disabled:opacity-45",
      )}
    >
      <span aria-hidden="true" className="text-amber-200">
        {icon}
      </span>
      <span className="font-display text-sm tracking-wide text-amber-100">{title}</span>
      <span className="text-xs leading-5 text-stone-400">{hint}</span>
    </button>
  );
}

// An upload from before: under way (open it), failed (open it to retry),
// a recording cut off when its page closed (add what was kept, or not), a
// file whose upload stopped (pick it again to carry on).
function EarlierRow({ upload, campaignId, onOpen, onGone }: { upload: UploadView; campaignId: string; onOpen: () => void; onGone: () => void }) {
  const t = useT();
  const cutOffTake = upload.kind === "record" && upload.status === "receiving";
  const cutOffFile = upload.kind === "upload" && upload.status === "receiving";
  async function addTake() {
    await uploadAction(campaignId, upload.id, "finish").catch(() => undefined);
    onOpen();
    onGone();
  }
  async function remove() {
    await deleteUpload(campaignId, upload.id).catch(() => undefined);
    onGone();
  }
  return (
    <div className="live-in flex flex-wrap items-center gap-2 rounded-lg border border-stone-800 bg-stone-900/30 p-2">
      <div className="min-w-0 flex-1">
        {cutOffTake ? (
          <p className="text-sm text-stone-200">
            {t("A recording stopped when its page closed. {minutes} min of it reached the server.", {
              minutes: Math.max(1, Math.round(upload.received / 32_000 / 60)),
            })}
          </p>
        ) : cutOffFile ? (
          <p className="text-sm text-stone-200">
            {t("{name} stopped uploading part of the way.", {
              name: upload.files[0]?.name ?? t("A recording"),
            })}
          </p>
        ) : (
          <UploadProgressLine upload={upload} compact />
        )}
      </div>
      {cutOffTake ? (
        <button type="button" onClick={() => void addTake()} className={cn(ui.btnSecondary, "h-10")}>
          {t("Add what was kept")}
        </button>
      ) : (
        <button type="button" onClick={onOpen} className={cn(ui.btnSmall, "h-10")}>
          {cutOffFile ? t("Carry on") : t("Open")}
        </button>
      )}
      {!ACTIVE.has(upload.status) || cutOffTake || cutOffFile ? (
        <button type="button" onClick={() => void remove()} aria-label={t("Remove")} className={cn(ui.btnSmall, "h-10")}>
          <Trash2 aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
