"use client";

import { Braces, Download, Eye, FileCode, FileText, FileType, Loader2, NotebookText, Printer, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePdfPreview } from "@/components/pdf/usePdfPreview";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { readLoad, readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { KitButton, PanelError, TickMark } from "./PanelKit";

// Export the story: one dialog for the whole campaign or one session, every
// format, and a checklist of what goes in (all of it, by default). The file
// is written on the server as a job that says how far it has got, so a long
// campaign never times out, and it downloads the moment it is done. A
// player's copy holds only what they may see; the GM may take a GM's copy
// with the secrets marked.

type Format = "html" | "md" | "pdf" | "docx" | "odt" | "json";
type SectionRow = { id: string; title: string; hint: string; count: number };
type JobView = {
  id: string;
  format: Format;
  state: "running" | "done" | "failed" | "cancelled";
  step: string;
  done: number;
  total: number;
  startedAt: number;
  filename: string;
  error: string;
  warnings: string[];
  size: number;
};
type Offer = { sections: SectionRow[]; sessions: Array<{ number: number; ended: boolean }>; canGmCopy: boolean; latestJob: JobView | null };

const FORMATS: Array<{ format: Format; label: string; hint: string; icon: LucideIcon }> = [
  { format: "html", label: "Web page", hint: "Opens in any browser and keeps every letter", icon: FileCode },
  { format: "pdf", label: "PDF", hint: "Pages to print or keep", icon: Printer },
  { format: "md", label: "Markdown", hint: "Plain text for notes apps and wikis", icon: NotebookText },
  { format: "docx", label: "Word (.docx)", hint: "To edit in Word", icon: FileText },
  { format: "odt", label: "OpenDocument (.odt)", hint: "To edit in LibreOffice", icon: FileType },
  { format: "json", label: "Campaign data (.json)", hint: "Party, places and fights, for other programs", icon: Braces },
];

// The last format chosen on this device: someone who always wants a PDF
// picks it once (AGENTS.md, defaults over toggles).
const FORMAT_KEY = "ogm-export-format";

function rememberedFormat(): Format {
  try {
    const saved = window.localStorage.getItem(FORMAT_KEY);
    return FORMATS.some((entry) => entry.format === saved) ? (saved as Format) : "html";
  } catch {
    return "html";
  }
}

function download(campaignId: string, jobId: string) {
  const anchor = document.createElement("a");
  anchor.href = `/api/campaigns/${campaignId}/export/jobs/${jobId}/file`;
  anchor.download = "";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function sizeOf(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ExportDialog({
  open,
  onOpenChange,
  campaignId,
  steersStory,
  session = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaignId: string;
  steersStory: boolean;
  // Opened from a session (the transcript, a recap): that session first.
  session?: number | null;
}) {
  const t = useT();
  const [scope, setScope] = useState<number | null>(session);
  const [copy, setCopy] = useState<"player" | "gm">("player");
  const [format, setFormat] = useState<Format>("html");
  const [offer, setOffer] = useState<Offer | null>(null);
  const [error, setError] = useState("");
  const [off, setOff] = useState<Set<string>>(() => new Set());
  const [job, setJob] = useState<JobView | null>(null);
  const downloaded = useRef<string | null>(null);
  // The job this dialog saw running: only that one downloads by itself. A
  // file finished before the dialog opened waits for a press.
  const watched = useRef<string | null>(null);
  // The job started to be looked at first: it opens as pages instead.
  const looking = useRef<string | null>(null);
  const { preview, dialog: pdfDialog } = usePdfPreview();
  // Which file this dialog has handed over, for the button's words.
  const [fetched, setFetched] = useState<string | null>(null);

  // Each opening starts from where it was opened and the format last used.
  const [opened, setOpened] = useState(false);
  if (open !== opened) {
    setOpened(open);
    if (open) {
      setScope(session);
      setFormat(rememberedFormat());
      setError("");
    }
  }

  // Campaign data is the whole campaign and picks no sections: one session
  // leaves it out, and so does a host from before it.
  const offersData = hostOffers(useCapabilities(), "campaignData") && scope === null;
  const formats = FORMATS.filter((entry) => entry.format !== "json" || offersData);
  const picked: Format = format === "json" && !offersData ? "html" : format;
  const asData = picked === "json";

  // What each section holds for this reader, in this scope and copy.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const params = new URLSearchParams({ copy });
    if (scope !== null) params.set("session", String(scope));
    void readLoad<Offer>(t, fetch(`/api/campaigns/${campaignId}/export/sections?${params}`), t("What can be exported")).then((outcome) => {
      if (cancelled) return;
      if (outcome.payload) {
        setOffer(outcome.payload);
        // A finished file from before (the dialog was closed while it was
        // written) is offered again; one still running is watched again.
        const latest = outcome.payload.latestJob;
        if (latest?.state === "running") watched.current = latest.id;
        setJob((current) => current ?? latest);
      } else {
        setError(outcome.error);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [campaignId, copy, open, scope, t]);

  // Watched while it runs; downloaded once, the moment it is done.
  const running = job?.state === "running";
  useEffect(() => {
    if (!open || !job || job.state !== "running") return;
    const timer = window.setTimeout(async () => {
      const outcome = await readLoad<{ job: JobView }>(t, fetch(`/api/campaigns/${campaignId}/export/jobs/${job.id}`), t("The export"));
      if (outcome.payload) setJob(outcome.payload.job);
      else setJob({ ...job, state: "failed", error: outcome.error });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [campaignId, job, open, t]);
  useEffect(() => {
    if (job?.state === "done" && watched.current === job.id && downloaded.current !== job.id && open) {
      downloaded.current = job.id;
      if (looking.current === job.id) {
        preview(t("Preview"), async () => {
          const response = await fetch(`/api/campaigns/${campaignId}/export/jobs/${job.id}/file`);
          if (!response.ok) throw new Error(t("The file is no longer kept. Export it again."));
          return { name: job.filename, bytes: new Uint8Array(await response.arrayBuffer()) };
        });
        return;
      }
      download(campaignId, job.id);
      setFetched(job.id);
    }
  }, [campaignId, job, open, preview, t]);

  const start = useCallback(async (look = false) => {
    if (!offer) return;
    const sections = offer.sections.filter((row) => row.count > 0 && !off.has(row.id)).map((row) => row.id);
    try {
      window.localStorage.setItem(FORMAT_KEY, picked);
    } catch {
      // A private window keeps no choice; the default stands.
    }
    setError("");
    const outcome = await readWrite<{ job: JobView }>(
      t,
      fetch(`/api/campaigns/${campaignId}/export/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: picked, sections, session: scope, copy }),
      }),
      t("The export did not start."),
    );
    if (outcome.error !== null) {
      setError(outcome.error);
      return;
    }
    downloaded.current = null;
    watched.current = outcome.payload.job.id;
    looking.current = look ? outcome.payload.job.id : null;
    setJob(outcome.payload.job);
  }, [campaignId, copy, off, offer, picked, scope, t]);

  const cancel = useCallback(async () => {
    if (!job) return;
    await fetch(`/api/campaigns/${campaignId}/export/jobs/${job.id}`, { method: "DELETE" }).catch(() => undefined);
    setJob(null);
  }, [campaignId, job]);

  const rows = offer?.sections ?? [];
  const filled = rows.filter((row) => row.count > 0);
  const empty = rows.filter((row) => row.count === 0);
  const chosen = filled.filter((row) => !off.has(row.id));
  const percent = job && job.total > 0 ? Math.min(100, Math.round((job.done / job.total) * 100)) : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={scope === null ? t("Export the story") : t("Export session {n}", { n: scope })}
      icon={<GameIcon icon={{ kind: "glyph", key: "ui-export" }} size="size-6" />}
      width="w-[min(94vw,36rem)]"
    >
      <div className="space-y-4 text-sm">
        {offer && offer.sessions.length ? (
          <label className="block">
            <span className="mb-1 block text-xs text-stone-400">{t("What to export")}</span>
            <Select<string>
              label={t("What to export")}
              value={scope === null ? "all" : String(scope)}
              onChange={(value) => setScope(value === "all" ? null : Number(value))}
              options={[
                { value: "all", label: t("The whole campaign") },
                ...[...offer.sessions].reverse().map((entry) => ({ value: String(entry.number), label: entry.ended ? t("Session {n}", { n: entry.number }) : t("Session {n}, in play", { n: entry.number }) })),
              ]}
              className="w-full"
            />
          </label>
        ) : null}

        {steersStory && offer?.canGmCopy ? (
          <div>
            <span className="mb-1 block text-xs text-stone-400">{t("Whose copy")}</span>
            <SegmentedControl
              label={t("Whose copy")}
              value={copy}
              onChange={setCopy}
              options={[
                { value: "player", label: t("Players' copy") },
                { value: "gm", label: t("GM copy") },
              ]}
              optionClassName="min-h-10"
            />
            <p className="mt-1 text-xs text-stone-500">
              {copy === "gm" ? t("Holds every secret, marked as one. Keep it to yourself.") : t("Only what the players have learned: safe to hand round the table.")}
            </p>
          </div>
        ) : null}

        <fieldset>
          <legend className="mb-1 text-xs text-stone-400">{t("Format")}</legend>
          <div role="radiogroup" aria-label={t("Format")} className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {formats.map((entry) => (
              <button
                key={entry.format}
                type="button"
                role="radio"
                aria-checked={picked === entry.format}
                onClick={() => setFormat(entry.format)}
                className={cn(
                  "motion-press flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors",
                  picked === entry.format ? "border-amber-400/70 bg-amber-400/10 text-amber-100" : "border-stone-700/60 text-stone-300 hover:border-stone-500",
                )}
              >
                <entry.icon className="size-4 shrink-0 text-amber-300/80" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-sm">{t(entry.label)}</span>
                  <span className="block text-[11px] text-stone-500">{t(entry.hint)}</span>
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        {asData ? (
          <p className="text-xs text-stone-400">
            {t("Holds the party, places, people, portraits, quests, fights and the times the party split up. Never players' names, notes or backstories.")}
          </p>
        ) : (
          <fieldset>
            <legend className="mb-1 text-xs text-stone-400">{t("What goes in")}</legend>
            {!offer && !error ? (
              <p className="flex items-center gap-1.5 text-xs text-stone-500">
                <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("Counting what there is...")}
              </p>
            ) : null}
            <ul className="space-y-1">
              {filled.map((row) => {
                const checked = !off.has(row.id);
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={checked}
                      onClick={() =>
                        setOff((current) => {
                          const next = new Set(current);
                          if (next.has(row.id)) next.delete(row.id);
                          else next.add(row.id);
                          return next;
                        })
                      }
                      className="motion-press flex min-h-11 w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-stone-900/60"
                    >
                      <TickMark checked={checked} />
                      <span className="min-w-0">
                        <span className={cn("block text-sm", checked ? "text-stone-100" : "text-stone-500")}>
                          {row.title} <span className="tabular-nums text-xs text-stone-500">{row.count}</span>
                        </span>
                        <span className="block text-[11px] text-stone-500">{row.hint}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {empty.length ? <p className="mt-1 px-2 text-[11px] text-stone-500">{t("Nothing yet for: {list}.", { list: empty.map((row) => row.title).join(", ") })}</p> : null}
          </fieldset>
        )}

        {error ? <PanelError>{error}</PanelError> : null}

        {job && job.state === "running" ? (
          <div className="reveal space-y-1.5" role="status" aria-live="polite">
            <p className="flex items-center gap-1.5 text-xs text-stone-300">
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {job.step}
            </p>
            <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" aria-hidden="true">
              <div className="bar-ease h-full rounded-full bg-amber-400/80" style={{ width: `${Math.max(6, percent)}%` }} />
            </div>
            <p className="text-[11px] text-stone-500">{t("You can close this: the file keeps being written, and the bell says when it is ready.")}</p>
          </div>
        ) : null}
        {job && job.state === "done" ? (
          <div className="reveal space-y-1" role="status" aria-live="polite">
            <p className="text-xs text-emerald-300">{t("Ready: {file} ({size}).", { file: job.filename, size: sizeOf(job.size) })}</p>
            {job.warnings.map((warning) => (
              <p key={warning} className="text-xs text-amber-200">{warning}</p>
            ))}
          </div>
        ) : null}
        {job && job.state === "failed" ? <PanelError>{job.error}</PanelError> : null}

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-stone-800 pt-3">
          {job?.state === "done" ? (
            <KitButton
              tone="secondary"
              onClick={() => {
                download(campaignId, job.id);
                setFetched(job.id);
              }}
            >
              <Download className="size-3.5" /> {fetched === job.id ? t("Download again") : t("Download")}
            </KitButton>
          ) : null}
          {running ? (
            <KitButton onClick={() => void cancel()}>
              <X className="size-3.5" /> {t("Stop")}
            </KitButton>
          ) : (
            <>
            {picked === "pdf" ? (
              <button type="button" className={ui.btnSecondary} disabled={!offer || !chosen.length} onClick={() => void start(true)} data-testid="story-preview">
                <Eye className="size-4" aria-hidden="true" /> {t("Preview")}
              </button>
            ) : null}
            <button type="button" className={cn(ui.btnPrimary, "min-w-36")} disabled={!offer || (!asData && !chosen.length)} onClick={() => void start()}>
              <Download className="size-4" /> {job?.state === "done" ? t("Export again") : t("Export")}
            </button>
            </>
          )}
        </div>
        {offer && !asData && !chosen.length ? <p className="text-right text-[11px] text-stone-500">{t("Tick at least one thing to put in.")}</p> : null}
      </div>
      {pdfDialog}
    </Dialog>
  );
}
