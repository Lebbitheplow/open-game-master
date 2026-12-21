"use client";

import { DOCUMENT_LIMITS } from "@/lib/doc-import/document-logic";
import type { ImportView } from "@/lib/pdf-import/view";
import type { SendProgress } from "@/app/workshop/pdf-import/send-book";

// A Word document, Markdown, text or a notes archive sent to the adventure
// import, as send-book.ts sends a PDF: read in the page
// (src/lib/doc-import/read-document.ts), the import opened, its parts sent
// a batch at a time, the job started. The same job and review follow.

type T = (key: string, vars?: Record<string, string | number>) => string;

type SendOptions = { campaignId?: string; onProgress: (progress: SendProgress) => void; signal: { cancelled: boolean } };

async function call<R>(t: T, url: string, init: RequestInit): Promise<R> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init.headers ?? {}) } });
  } catch {
    throw new Error(t("Could not reach the server. Nothing was lost; try again."));
  }
  const data = (await response.json().catch(() => ({}))) as R & { error?: string };
  if (!response.ok) throw new Error(data.error || t("The server would not take that. Try again."));
  return data;
}

export async function sendDocument(t: T, file: File, options: SendOptions): Promise<{ item: ImportView; skipped: string[] }> {
  options.onProgress({ phase: "opening", done: 0, total: 0 });
  let reader: typeof import("@/lib/doc-import/read-document");
  try {
    reader = await import("@/lib/doc-import/read-document");
  } catch {
    throw new Error(t("The document reader could not be loaded. Check your connection, reload the page and pick the file again."));
  }
  let read: Awaited<ReturnType<typeof reader.readDocument>>;
  try {
    read = await reader.readDocument(file);
  } catch (error) {
    throw new Error(error instanceof reader.DocumentRefusal ? t(error.message) : t("That file could not be read."));
  }
  const opened = await call<{ import: ImportView }>(t, "/api/pdf-imports", {
    method: "POST",
    body: JSON.stringify({ ...read.head, ...(options.campaignId ? { campaignId: options.campaignId } : {}) }),
  });
  const id = opened.import.id;
  for (let at = 0; at < read.parts.length; at += DOCUMENT_LIMITS.batch) {
    if (options.signal.cancelled) throw new Error(t("Stopped."));
    const batch = read.parts.slice(at, at + DOCUMENT_LIMITS.batch);
    await call(t, `/api/pdf-imports/${id}/text`, { method: "POST", body: JSON.stringify({ parts: batch }) });
    options.onProgress({ phase: "pages", done: Math.min(read.parts.length, at + batch.length), total: read.parts.length });
  }
  options.onProgress({ phase: "starting", done: 0, total: 0 });
  const started = await call<{ import: ImportView }>(t, `/api/pdf-imports/${id}`, { method: "POST", body: JSON.stringify({ action: "start" }) });
  return { item: started.import, skipped: read.skipped };
}
