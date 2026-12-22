"use client";

import { AudioLines, ClipboardList, FileAudio, Loader2, Mic } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { lazy, Suspense, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { currentPathname, currentQuery, replaceAddress } from "@/lib/navigation";
import { shellHost } from "@/lib/shell-host";
import { ui } from "@/lib/ui";
import type { UploadView } from "@/lib/session-upload/service";
import { progressFraction, timerWords } from "@/lib/session-upload/upload-logic";
import { fetchUploads, openAddSession, useAddSessionState } from "@/app/campaigns/[campaignId]/session-upload-client";
import { useRecording } from "@/app/campaigns/[campaignId]/session-recorder";

// Where a session being brought in shows at the table, for whoever brings
// it: a chip above the composer beside the engine's other background work
// (UtilityCallStrip), that opens its progress. The recording made here
// shows as a running clock, so the GM can browse the table while it runs.
export function SessionUploadStrip({ campaignId }: { campaignId: string }) {
  const t = useT();
  const recording = useRecording();
  const { open } = useAddSessionState();
  const [uploads, setUploads] = useState<UploadView[]>([]);
  const active = uploads.filter((upload) => upload.status === "queued" || upload.status === "working");
  // Written down, and waiting for the GM to say who its voices are.
  const waiting = uploads.filter((upload) => upload.status === "waiting");

  // Read on arrival and whenever the dialog closes; every five seconds
  // while one is under way.
  useEffect(() => {
    if (open) return;
    let cancelled = false;
    const read = () =>
      fetchUploads(campaignId)
        .then((info) => !cancelled && setUploads(info.uploads))
        .catch(() => undefined);
    void read();
    return () => {
      cancelled = true;
    };
  }, [campaignId, open]);
  const running = active.length > 0;
  useEffect(() => {
    if (!running || open) return;
    const timer = window.setInterval(() => {
      void fetchUploads(campaignId)
        .then((info) => setUploads(info.uploads))
        .catch(() => undefined);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [campaignId, running, open]);

  const state = recording?.state;
  const taking = state && (state.status === "recording" || state.status === "paused" || state.status === "stopping");
  if (!taking && !active.length && !waiting.length) return null;
  return (
    <div className="stagger flex flex-wrap items-center gap-1.5 px-3 py-1.5" data-session-upload-strip="">
      {taking ? (
        <button
          type="button"
          onClick={() => openAddSession({ kind: "record" })}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-red-500/40 bg-red-950/40 px-3 text-[12px] text-red-100 hover:border-red-400/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 sm:min-h-8"
        >
          <span aria-hidden="true" className={cn("size-2 rounded-full bg-red-400", state.status === "recording" && "breathe")} />
          {state.status === "paused" ? t("Recording paused") : t("Recording")}
          <span className="tabular-nums">{timerWords(state.seconds)}</span>
        </button>
      ) : null}
      {active.map((upload) => (
        <button
          key={upload.id}
          type="button"
          onClick={() => openAddSession({ uploadId: upload.id })}
          aria-live="polite"
          className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-stone-700/60 bg-stone-900/60 px-3 text-[12px] text-stone-300 hover:border-amber-500/50 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 sm:min-h-8"
        >
          <Loader2 aria-hidden="true" className="size-3.5 animate-spin text-amber-400/80" />
          {upload.status === "queued"
            ? t("A session waits its turn")
            : upload.unnamed
              ? // Its voices are told apart: they can be named while it is written down.
                t("Bringing a session in: {percent}%. Say who is speaking", { percent: Math.round(progressFraction(upload) * 100) })
              : t("Bringing a session in: {percent}%", { percent: Math.round(progressFraction(upload) * 100) })}
        </button>
      ))}
      {waiting.map((upload) => (
        <button
          key={upload.id}
          type="button"
          onClick={() => openAddSession({ uploadId: upload.id })}
          className="reveal-pop inline-flex min-h-10 items-center gap-1.5 rounded-full border border-amber-500/50 bg-amber-950/40 px-3 text-[12px] text-amber-100 hover:border-amber-400/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 sm:min-h-8"
        >
          <AudioLines aria-hidden="true" className="size-3.5 text-amber-300" />
          {t("Say who is speaking")}
        </button>
      ))}
    </div>
  );
}

// The chronicle of a campaign whose sessions are played elsewhere, before
// the first one is in: what will appear here and how it gets here.
export function FirstSessionCard({ mayAdd }: { mayAdd: boolean }) {
  const t = useT();
  return (
    <div className="reveal mx-auto max-w-xl rounded-xl border border-amber-500/25 bg-stone-950/70 p-5 text-center shadow-elev-1" data-first-session="">
      <p className="font-display text-lg tracking-wide text-amber-100">{mayAdd ? t("Add your first session") : t("No sessions yet")}</p>
      <p className="mt-2 text-sm leading-6 text-stone-300">
        {mayAdd
          ? t("Play wherever your table plays, at the kitchen table or on Discord. Bring each session here afterwards and it becomes the campaign's story: a transcript, the story written from it, and chapters as they close.")
          : t("Your GM brings each session here after you play, and its story appears on this page.")}
      </p>
      {mayAdd ? (
        <div className="stagger mt-4 grid gap-2 sm:grid-cols-3">
          <button type="button" onClick={() => openAddSession({ kind: "record" })} className={cn(ui.btnSecondary, "h-12")}>
            <Mic aria-hidden="true" className="size-4" /> {t("Record here")}
          </button>
          <button type="button" onClick={() => openAddSession({ kind: "upload" })} className={cn(ui.btnSecondary, "h-12")}>
            <FileAudio aria-hidden="true" className="size-4" /> {t("Upload")}
          </button>
          <button type="button" onClick={() => openAddSession({ kind: "paste" })} className={cn(ui.btnSecondary, "h-12")}>
            <ClipboardList aria-hidden="true" className="size-4" /> {t("Paste or write")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

const AddSessionDialog = lazy(() => import("@/app/campaigns/[campaignId]/AddSessionDialog").then((module) => ({ default: module.AddSessionDialog })));

// The dialog, loaded the first time it is opened: most visits to a table
// never open it, and its recorder and panes stay off the table's first load.
export function AddSessionHost({ campaignId }: { campaignId: string }) {
  const { open } = useAddSessionState();
  const [wanted, setWanted] = useState(open);
  if (open && !wanted) setWanted(true);
  return wanted ? (
    <Suspense fallback={null}>
      <AddSessionDialog campaignId={campaignId} />
    </Suspense>
  ) : null;
}

const WAYS = new Set(["record", "upload", "paste"]);

// A link that opens Add a session: ?addSession=record, upload or paste
// from anywhere, and ?addSession=shared from the apps, whose share sheet
// handed them recordings for this campaign (src/lib/shell-host.ts,
// takeSharedRecordings). The word is taken out of the address once read,
// so a reload or Back does not open the dialog again.
export function AddSessionLink() {
  const wanted = useSearchParams().get("addSession");
  useEffect(() => {
    if (!wanted) return;
    const query = currentQuery();
    query.delete("addSession");
    const path = currentPathname();
    replaceAddress(query.size ? `${path}?${query}` : path);
    if (wanted === "shared") {
      const take = shellHost()?.takeSharedRecordings;
      void (take ? take() : Promise.resolve([]))
        .catch(() => [])
        .then((files) => openAddSession(files.length ? { files } : { kind: "upload" }));
    } else if (WAYS.has(wanted)) {
      openAddSession({ kind: wanted as "record" | "upload" | "paste" });
    }
  }, [wanted]);
  return null;
}
