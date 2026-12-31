import { randomUUID } from "node:crypto";
import { notifyUsers } from "@/lib/db/notifications";
import { collectExport, type ExportRequest } from "@/lib/export/export-collect";
import { collectCampaignData, renderCampaignData } from "@/lib/export/campaign-data";
import { CONTENT_TYPES, type DocumentFormat, type ExportFormat } from "@/lib/export/export-model";
import { renderStoryDocx } from "@/lib/export/docx";
import { renderStoryHtml } from "@/lib/export/html";
import { renderStoryMarkdown } from "@/lib/export/markdown";
import { renderStoryOdt } from "@/lib/export/odt";
import { storyLook } from "@/lib/export/pdf-look";
import { renderStoryPdf, storyPdfText } from "@/lib/export/pdf";
import { fallbackFontsFor, loadBookFonts } from "@/lib/export/pdf-fonts";
import { downloadSize, missingWritingWarnings, SCRIPT_NAMES } from "@/lib/export/pdf-fonts-logic";
import { campaignDataFilename, exportFilename, type StoryDocument } from "@/lib/export/story-document";
import { translate } from "@/lib/messages-logic";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import { getCampaignById } from "@/lib/db/campaigns";

// A story export runs beside the request that asked for it: the dialog
// starts it, watches it say how far it got, and downloads the file when it
// is done. A campaign with a long history takes as long as it takes, and no
// proxy or browser timeout cuts it off. Kept in memory: a restart loses a
// finished file nobody downloaded, which costs one more press.

export type ExportJobState = "running" | "done" | "failed" | "cancelled";

type ExportJob = {
  id: string;
  campaignId: string;
  userId: string;
  format: ExportFormat;
  state: ExportJobState;
  // "Gathering the quests", "Setting the pages": what it is doing now.
  step: string;
  done: number;
  total: number;
  startedAt: number;
  finishedAt: number | null;
  // The dialog asks every second or so; a job finished long after the last
  // ask is one nobody is watching, and its owner hears from the bell.
  polledAt: number;
  bytes: Uint8Array | null;
  filename: string;
  error: string;
  // Said beside the download: what the file could not hold.
  warnings: string[];
};

export type ExportJobView = Omit<ExportJob, "bytes" | "userId"> & { size: number };

declare global {
  var __odmExportJobs: Map<string, ExportJob> | undefined;
}

function jobs(): Map<string, ExportJob> {
  return (globalThis.__odmExportJobs ??= new Map());
}

// A finished file is kept an hour, and the oldest go first once the kept
// files pass this much memory.
const KEEP_MS = 60 * 60_000;
const KEEP_BYTES = 256 * 1024 * 1024;
const UNWATCHED_MS = 8_000;

function prune(now: number): void {
  const all = jobs();
  for (const [id, job] of all) {
    if (job.finishedAt !== null && now - job.finishedAt > KEEP_MS) all.delete(id);
  }
  let kept = [...all.values()].reduce((sum, job) => sum + (job.bytes?.byteLength ?? 0), 0);
  for (const job of [...all.values()].filter((entry) => entry.bytes).sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0))) {
    if (kept <= KEEP_BYTES) break;
    kept -= job.bytes?.byteLength ?? 0;
    all.delete(job.id);
  }
}

export function viewOf(job: ExportJob): ExportJobView {
  // The file stays on the server until it is asked for; whose it is stays
  // there too.
  const { bytes, ...rest } = job;
  return { ...Object.fromEntries(Object.entries(rest).filter(([key]) => key !== "userId")), size: bytes?.byteLength ?? 0 } as ExportJobView;
}

export function getExportJob(jobId: string, userId: string, campaignId: string): ExportJob | null {
  const job = jobs().get(jobId);
  return job && job.userId === userId && job.campaignId === campaignId ? job : null;
}

// The reader's newest export at this table, so a dialog opened again (or
// after the bell) offers the file that finished while it was closed.
export function latestExportJob(userId: string, campaignId: string): ExportJob | null {
  prune(Date.now());
  return [...jobs().values()].filter((job) => job.userId === userId && job.campaignId === campaignId && job.state !== "cancelled").sort((a, b) => b.startedAt - a.startedAt)[0] ?? null;
}

export function touchExportJob(job: ExportJob): void {
  job.polledAt = Date.now();
}

export function cancelExportJob(job: ExportJob): void {
  if (job.state === "running") {
    job.state = "cancelled";
    job.finishedAt = Date.now();
  }
}

async function render(campaignId: string, doc: StoryDocument, format: DocumentFormat, job: ExportJob, t: (key: string, vars?: Record<string, string | number>) => string): Promise<Uint8Array | null> {
  switch (format) {
    case "html":
      return new TextEncoder().encode(renderStoryHtml(doc));
    case "md":
      return new TextEncoder().encode(renderStoryMarkdown(doc));
    case "docx":
      return renderStoryDocx(doc);
    case "odt":
      return renderStoryOdt(doc);
    case "pdf": {
      // The first PDF with Korean or Thai in it may wait on a download: the
      // dialog says what it fetches and how much, then sets the pages.
      const fallback = await fallbackFontsFor(storyPdfText(doc), {
        onFetch: (download) => {
          job.step = t("Fetching a typeface for {writing} ({size}), once for this server", { writing: t(SCRIPT_NAMES[download.scripts[0]]), size: downloadSize(download.bytes) });
        },
      });
      if (job.state !== "running") return null;
      job.step = t("Setting the pages");
      const pdf = await renderStoryPdf(doc, {
        fonts: await loadBookFonts(),
        fallbacks: fallback.fonts,
        look: storyLook(campaignId),
        onProgress: (done, total) => {
          job.done = Math.round(done);
          job.total = total;
        },
        cancelled: () => job.state !== "running",
      });
      if (pdf) job.warnings.push(...missingWritingWarnings(pdf.missing, t));
      return pdf?.bytes ?? null;
    }
  }
}

// The file a job is to write, or null once it was cancelled.
async function fileFor(request: ExportRequest, format: ExportFormat, job: ExportJob, t: (key: string, vars?: Record<string, string | number>) => string): Promise<{ bytes: Uint8Array; filename: string } | null> {
  if (format === "json") {
    job.step = t("Gathering the campaign");
    await new Promise((resolve) => setImmediate(resolve));
    const data = collectCampaignData(request.campaignId, request.reader);
    if (!data) throw new Error(t("Campaign not found."));
    if (data.portraitsLeftOut) job.warnings.push(t("Portraits too big for the file and left out: {count}", { count: data.portraitsLeftOut }));
    return { bytes: new TextEncoder().encode(renderCampaignData(data)), filename: campaignDataFilename(data) };
  }
  const doc = await collectExport(request, {
    onSection: (index, total, title) => {
      job.step = t("Gathering {section}", { section: title });
      job.done = index;
      job.total = total;
    },
    cancelled: () => job.state !== "running",
  });
  if (job.state !== "running") return null;
  if (!doc) throw new Error(t("Campaign not found."));
  job.step = format === "pdf" ? t("Setting the pages") : t("Writing the file");
  job.done = 0;
  job.total = 1;
  const bytes = await render(request.campaignId, doc, format, job, t);
  return bytes ? { bytes, filename: exportFilename(doc, format) } : null;
}

export function startExportJob(request: ExportRequest, format: ExportFormat): ExportJob {
  const now = Date.now();
  prune(now);
  // One export at a time per reader and table: a new press replaces one
  // still running.
  for (const job of jobs().values()) {
    if (job.userId === request.reader.userId && job.campaignId === request.campaignId) cancelExportJob(job);
  }
  const campaign = getCampaignById(request.campaignId);
  const locale = localeOfTableLanguage(campaign?.gameSettings.tableLanguage);
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key, vars);
  const job: ExportJob = {
    id: randomUUID(),
    campaignId: request.campaignId,
    userId: request.reader.userId,
    format,
    state: "running",
    step: t("Starting"),
    done: 0,
    total: request.sections.length,
    startedAt: now,
    finishedAt: null,
    polledAt: now,
    bytes: null,
    filename: "",
    error: "",
    warnings: [],
  };
  jobs().set(job.id, job);
  void (async () => {
    try {
      const file = await fileFor(request, format, job, t);
      if (job.state !== "running" || !file) return;
      job.bytes = file.bytes;
      job.filename = file.filename;
      job.state = "done";
      job.finishedAt = Date.now();
      job.step = t("Ready");
      if (job.finishedAt - job.polledAt > UNWATCHED_MS) {
        notifyUsers([job.userId], {
          campaignId: job.campaignId,
          kind: "export_ready",
          body: t("Your export of {title} is ready. Open Export story at the table to download it.", { title: campaign?.title ?? "" }),
        });
      }
    } catch (error) {
      if (job.state !== "running") return;
      job.state = "failed";
      job.finishedAt = Date.now();
      job.error = error instanceof Error && error.message ? error.message : t("The export could not be written.");
      console.error("[export] failed", job.campaignId, error);
    }
  })();
  return job;
}

export function exportJobFile(job: ExportJob): { bytes: Uint8Array; filename: string; contentType: string } | null {
  return job.state === "done" && job.bytes ? { bytes: job.bytes, filename: job.filename, contentType: CONTENT_TYPES[job.format] } : null;
}
