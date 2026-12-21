"use client";

import { useSyncExternalStore } from "react";
import type { UploadView } from "@/lib/session-upload/service";
import type { SpeakerChoice, UploadKind } from "@/lib/session-upload/upload-logic";

// The browser's side of bringing in a session played elsewhere: one place
// that opens "Add a session" from wherever the table offers it (the header,
// the phone's menu, the empty chronicle, the between-sessions banner), and
// the calls the dialog makes.

type OpenState = { open: boolean; uploadId: string | null; kind: UploadKind | null };
let state: OpenState = { open: false, uploadId: null, kind: null };
const listeners = new Set<() => void>();

function set(next: OpenState) {
  state = next;
  for (const listener of listeners) listener();
}

// Opens the dialog, on a way in when one is named, or on an upload's
// progress.
export function openAddSession(options: { kind?: UploadKind; uploadId?: string } = {}): void {
  set({ open: true, uploadId: options.uploadId ?? null, kind: options.kind ?? null });
}

export function closeAddSession(): void {
  set({ ...state, open: false });
}

export function useAddSessionState(): OpenState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
    () => state,
  );
}

export type UploadsInfo = {
  uploads: UploadView[];
  canTranscribe: boolean;
  engine: string;
  nextSession: number;
  endsOpenSession: number | null;
  speakers: SpeakerChoice[];
  members: Array<{ userId: string; username: string }>;
  limits: { bytes: number; piece: number; pasteChars: number };
};

async function json<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw Object.assign(new Error(body.error || "The server could not do that."), { status: response.status, body });
  }
  return body;
}

const base = (campaignId: string) => `/api/campaigns/${campaignId}/session-uploads`;

export function fetchUploads(campaignId: string): Promise<UploadsInfo> {
  return fetch(base(campaignId), { cache: "no-store" }).then((response) => json<UploadsInfo>(response));
}

export function createUpload(campaignId: string, body: Record<string, unknown>): Promise<{ upload: UploadView }> {
  return fetch(base(campaignId), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((response) =>
    json<{ upload: UploadView }>(response),
  );
}

export function uploadAction(campaignId: string, uploadId: string, action: "finish" | "cancel" | "retry" | "write"): Promise<{ upload: UploadView }> {
  return fetch(`${base(campaignId)}/${uploadId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) }).then((response) =>
    json<{ upload: UploadView }>(response),
  );
}

export function patchUpload(campaignId: string, uploadId: string, body: Record<string, unknown>): Promise<{ upload: UploadView }> {
  return fetch(`${base(campaignId)}/${uploadId}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((response) =>
    json<{ upload: UploadView }>(response),
  );
}

export function deleteUpload(campaignId: string, uploadId: string): Promise<unknown> {
  return fetch(`${base(campaignId)}/${uploadId}`, { method: "DELETE" }).then((response) => json(response));
}

// One piece, sent; answers how many bytes the server now holds.
export async function sendPiece(campaignId: string, uploadId: string, offset: number, bytes: Blob | Uint8Array): Promise<number> {
  const response = await fetch(`${base(campaignId)}/${uploadId}/pieces?offset=${offset}`, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: bytes as BodyInit,
  });
  const body = (await response.json().catch(() => ({}))) as { received?: number; error?: string };
  if (response.status === 409 && typeof body.received === "number") {
    return body.received;
  }
  if (!response.ok || typeof body.received !== "number") {
    throw new Error(body.error || "A piece of the recording did not arrive.");
  }
  return body.received;
}

// A file sent in pieces from wherever the server's copy stops, each tried
// again a few times, so a dropped connection resumes instead of starting
// over. onProgress gets the bytes the server holds.
export async function sendFile(
  campaignId: string,
  uploadId: string,
  file: File,
  from: number,
  piece: number,
  onProgress: (received: number) => void,
  signal: AbortSignal,
): Promise<void> {
  let offset = from;
  while (offset < file.size) {
    if (signal.aborted) throw new DOMException("cancelled", "AbortError");
    let tries = 0;
    for (;;) {
      try {
        offset = await sendPiece(campaignId, uploadId, offset, file.slice(offset, offset + piece));
        break;
      } catch (error) {
        tries += 1;
        if (tries >= 4 || signal.aborted) throw error;
        await new Promise((resolve) => setTimeout(resolve, 1500 * tries));
      }
    }
    onProgress(offset);
  }
}
