"use client";

import { useSyncExternalStore } from "react";
import type { UploadView } from "@/lib/session-upload/service";
import type { SpeakerChoice, UploadKind } from "@/lib/session-upload/upload-logic";
import { CRC_START, crcUpdate, crcValue, descriptorBytes, directoryBytes, packLayout, type PackEntry } from "@/lib/session-upload/zip-pack-logic";

// The browser's side of bringing in a session played elsewhere: one place
// that opens "Add a session" from wherever the table offers it (the header,
// the phone's menu, the empty chronicle, the between-sessions banner), and
// the calls the dialog makes.

// A recording on its way in: a File the page picked or was dropped, or one
// the app hands over from the phone's share sheet (src/lib/shell-host.ts,
// takeSharedRecordings), read a piece at a time without being held whole.
export type UploadSource = {
  name: string;
  size: number;
  lastModified: number;
  slice(start: number, end: number): Blob | Promise<Blob>;
};

type OpenState = { open: boolean; uploadId: string | null; kind: UploadKind | null; files: UploadSource[] | null };
let state: OpenState = { open: false, uploadId: null, kind: null, files: null };
const listeners = new Set<() => void>();

function set(next: OpenState) {
  state = next;
  for (const listener of listeners) listener();
}

// Opens the dialog, on a way in when one is named, or on an upload's
// progress. Files given (shared to the app, dropped on the dialog) open
// the upload with them already chosen.
export function openAddSession(options: { kind?: UploadKind; uploadId?: string; files?: UploadSource[] } = {}): void {
  const files = options.files?.length ? options.files : null;
  set({ open: true, uploadId: options.uploadId ?? null, kind: files ? "upload" : (options.kind ?? null), files });
}

export function closeAddSession(): void {
  set({ ...state, open: false, files: null });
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
  file: UploadSource,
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
        offset = await sendPiece(campaignId, uploadId, offset, await file.slice(offset, Math.min(file.size, offset + piece)));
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

// Several recordings as one zip of tracks (zip-pack-logic.ts), built as it
// is sent: each piece asked for is cut from the files it covers, and their
// checksums are reckoned on the way, catching up on any stretch a resumed
// upload skipped. One recording goes as it is.
export function uploadSourceFor(files: UploadSource[]): UploadSource {
  if (files.length === 1) return files[0];
  const entries: PackEntry[] = files.map((file) => ({ name: file.name, size: file.size, lastModified: file.lastModified }));
  const layout = packLayout(entries);
  const sums = files.map(() => ({ state: CRC_START, upTo: 0 }));
  const READ = 4 * 1024 * 1024;

  async function bytesOf(blob: Blob): Promise<Uint8Array> {
    return new Uint8Array(await blob.arrayBuffer());
  }
  // The checksum of entry `index` carried up to `to`, reading what it has not seen.
  async function sumTo(index: number, to: number): Promise<void> {
    const sum = sums[index];
    while (sum.upTo < to) {
      const end = Math.min(to, sum.upTo + READ);
      sum.state = crcUpdate(sum.state, await bytesOf(await files[index].slice(sum.upTo, end)));
      sum.upTo = end;
    }
  }
  async function crcOf(index: number): Promise<number> {
    await sumTo(index, files[index].size);
    return crcValue(sums[index].state);
  }

  return {
    name: "tracks.zip",
    size: layout.size,
    lastModified: Math.max(...files.map((file) => file.lastModified)),
    async slice(start, end) {
      const parts: Uint8Array[] = [];
      for (const segment of layout.segments) {
        const length = segment.kind === "header" ? segment.bytes.length : segment.size;
        const from = Math.max(start, segment.start);
        const to = Math.min(end, segment.start + length);
        if (from >= to) continue;
        const a = from - segment.start;
        const b = to - segment.start;
        if (segment.kind === "header") {
          parts.push(segment.bytes.slice(a, b));
        } else if (segment.kind === "data") {
          const sum = sums[segment.entry];
          await sumTo(segment.entry, a);
          const bytes = await bytesOf(await files[segment.entry].slice(a, b));
          if (b > sum.upTo) {
            sum.state = crcUpdate(sum.state, bytes.subarray(sum.upTo - a));
            sum.upTo = b;
          }
          parts.push(bytes);
        } else if (segment.kind === "descriptor") {
          parts.push(descriptorBytes(await crcOf(segment.entry), files[segment.entry].size).slice(a, b));
        } else {
          const crcs: number[] = [];
          for (let index = 0; index < files.length; index += 1) crcs.push(await crcOf(index));
          parts.push(directoryBytes(layout, entries, crcs).slice(a, b));
        }
      }
      return new Blob(parts as BlobPart[]);
    },
  };
}

