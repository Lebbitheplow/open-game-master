"use client";

import { useSyncExternalStore } from "react";
import { yieldToMicrophone } from "@/lib/media-level";
import { MonoResampler } from "@/lib/session-upload/resample-logic";
import type { UploadView } from "@/lib/session-upload/service";
import { createUpload, sendPiece, uploadAction } from "@/app/campaigns/[campaignId]/session-upload-client";

// "Record here": one microphone, for a whole session. The sound is taken
// from the microphone as it comes, turned into 16 kHz mono in the page (the
// shape Whisper hears, a quarter of the bytes), and sent to the server a
// few seconds at a time, in order. If the tab closes, everything up to the
// last piece is on the server already, and the GM can add it from the
// dialog. Plain samples rather than the browser's own compressed recording:
// every browser makes them the same way, and each piece stands alone.

export type RecorderStatus = "idle" | "starting" | "recording" | "paused" | "stopping" | "stopped" | "error" | "refused";
// refused: the microphone could not be opened, so nothing was recorded.

export type RecorderState = {
  status: RecorderStatus;
  // Seconds of sound recorded.
  seconds: number;
  // 0 to 1, for the level meter.
  level: number;
  // Seconds recorded but not yet on the server (a slow or dropped link).
  unsent: number;
  error: string;
};

const SEND_EVERY_MS = 5_000;

const TAP_SOURCE = `
class OdmSessionTap extends AudioWorkletProcessor {
  constructor() { super(); this.parts = []; this.count = 0; }
  process(inputs) {
    const channel = inputs[0] && inputs[0][0];
    if (channel) {
      this.parts.push(channel.slice());
      this.count += channel.length;
      if (this.count >= 4096) {
        this.port.postMessage(this.parts);
        this.parts = [];
        this.count = 0;
      }
    }
    return true;
  }
}
registerProcessor("odm-session-tap", OdmSessionTap);
`;

type WakeLock = { release(): Promise<void> };

export class SessionRecorder {
  private readonly campaignId: string;
  private readonly uploadId: string;
  private readonly onChange: (state: RecorderState) => void;
  private state: RecorderState = { status: "idle", seconds: 0, level: 0, unsent: 0, error: "" };
  private stream: MediaStream | null = null;
  private context: AudioContext | null = null;
  private node: AudioNode | null = null;
  private resampler: MonoResampler | null = null;
  private pending: Int16Array[] = [];
  private pendingSamples = 0;
  private sent = 0;
  private sending: Promise<void> = Promise.resolve();
  private timer: ReturnType<typeof setInterval> | null = null;
  private wakeLock: WakeLock | null = null;

  constructor(campaignId: string, uploadId: string, onChange: (state: RecorderState) => void) {
    this.campaignId = campaignId;
    this.uploadId = uploadId;
    this.onChange = onChange;
  }

  private update(patch: Partial<RecorderState>) {
    this.state = { ...this.state, ...patch };
    this.onChange(this.state);
  }

  async start(): Promise<void> {
    this.update({ status: "starting", error: "" });
    try {
      yieldToMicrophone();
      this.stream = await navigator.mediaDevices.getUserMedia({
        // The whole table, not one voice at a headset: echo cancelling
        // would carve the room's voices out as echoes.
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
      });
    } catch {
      this.update({ status: "refused", error: "The microphone could not be opened. Allow it for this site in the browser's settings, then try again." });
      return;
    }
    const context = new AudioContext();
    this.context = context;
    this.resampler = new MonoResampler(context.sampleRate);
    const source = context.createMediaStreamSource(this.stream);
    try {
      const url = URL.createObjectURL(new Blob([TAP_SOURCE], { type: "text/javascript" }));
      await context.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);
      const tap = new AudioWorkletNode(context, "odm-session-tap");
      tap.port.onmessage = (event: MessageEvent<Float32Array[]>) => this.take(event.data);
      source.connect(tap);
      this.node = tap;
    } catch {
      // A browser without audio worklets still has the older processor.
      const processor = context.createScriptProcessor(4096, 1, 1);
      processor.onaudioprocess = (event) => this.take([new Float32Array(event.inputBuffer.getChannelData(0))]);
      source.connect(processor);
      processor.connect(context.destination);
      this.node = processor;
    }
    await this.keepAwake();
    this.timer = setInterval(() => this.flush(), SEND_EVERY_MS);
    window.addEventListener("beforeunload", this.warnOnLeave);
    this.update({ status: "recording" });
  }

  private warnOnLeave = (event: BeforeUnloadEvent) => {
    if (this.state.status === "recording" || this.state.status === "paused" || this.state.unsent > 0) {
      event.preventDefault();
    }
  };

  // A phone that dims its screen mid-session stops the page, and with it
  // the recording: the screen is kept on while recording, where allowed.
  private async keepAwake() {
    const wake = (navigator as Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLock> } }).wakeLock;
    try {
      this.wakeLock = (await wake?.request("screen")) ?? null;
    } catch {
      this.wakeLock = null;
    }
  }

  private take(parts: Float32Array[]) {
    if (this.state.status !== "recording" || !this.resampler) return;
    const length = parts.reduce((sum, part) => sum + part.length, 0);
    const mono = new Float32Array(length);
    let at = 0;
    let energy = 0;
    for (const part of parts) {
      mono.set(part, at);
      at += part.length;
    }
    for (let index = 0; index < mono.length; index += 8) energy += mono[index] * mono[index];
    const samples = this.resampler.push([mono]);
    const pcm = new Int16Array(samples.length);
    for (let index = 0; index < samples.length; index += 1) {
      const value = Math.max(-1, Math.min(1, samples[index]));
      pcm[index] = value < 0 ? value * 0x8000 : value * 0x7fff;
    }
    this.pending.push(pcm);
    this.pendingSamples += pcm.length;
    const rms = Math.sqrt(energy / Math.max(1, mono.length / 8));
    this.update({ seconds: this.state.seconds + samples.length / 16_000, level: Math.min(1, rms * 4), unsent: this.unsentSeconds() });
  }

  private unsentSeconds(): number {
    return this.pendingSamples / 16_000;
  }

  // What has been recorded so far goes to the server, after whatever is
  // still on its way. A piece that fails stays queued and goes with the next.
  private flush(): Promise<void> {
    if (!this.pendingSamples) return this.sending;
    const joined = new Int16Array(this.pendingSamples);
    let at = 0;
    for (const part of this.pending) {
      joined.set(part, at);
      at += part.length;
    }
    this.pending = [];
    this.pendingSamples = 0;
    const bytes = new Uint8Array(joined.buffer);
    this.sending = this.sending.then(async () => {
      try {
        this.sent = await sendPiece(this.campaignId, this.uploadId, this.sent, bytes);
      } catch {
        // Back in the queue, in front of what came since.
        this.pending.unshift(joined);
        this.pendingSamples += joined.length;
      }
      this.update({ unsent: this.unsentSeconds() });
    });
    return this.sending;
  }

  pause() {
    if (this.state.status === "recording") this.update({ status: "paused", level: 0 });
  }

  resume() {
    if (this.state.status === "paused") this.update({ status: "recording" });
  }

  // Stops the microphone and sends the rest. Resolves once everything is
  // on the server (a few tries over a minute), or rejects with what is
  // still missing.
  async stop(): Promise<void> {
    this.update({ status: "stopping", level: 0 });
    const tail = this.resampler?.flush();
    if (tail?.length) {
      const pcm = new Int16Array(tail.length);
      for (let index = 0; index < tail.length; index += 1) pcm[index] = Math.max(-1, Math.min(1, tail[index])) * 0x7fff;
      this.pending.push(pcm);
      this.pendingSamples += pcm.length;
    }
    this.release();
    for (let attempt = 0; attempt < 8 && this.pendingSamples; attempt += 1) {
      await this.flush();
      if (this.pendingSamples) await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
    }
    await this.sending;
    if (this.pendingSamples) {
      this.update({ status: "error", error: "The last part of the recording could not reach the server. Check the connection and press Add it to the story again." });
      throw new Error("unsent");
    }
    this.update({ status: "stopped", unsent: 0 });
  }

  // Lets go of the microphone and the screen without sending anything more.
  release() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.node?.disconnect();
    this.node = null;
    void this.context?.close().catch(() => undefined);
    this.context = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    void this.wakeLock?.release().catch(() => undefined);
    this.wakeLock = null;
    window.removeEventListener("beforeunload", this.warnOnLeave);
  }
}

// The one recording a page makes, outside any dialog: closing "Add a
// session" leaves it running, the table shows it under the header, and
// the dialog picks it up again when opened.
type Active = { campaignId: string; uploadId: string; recorder: SessionRecorder; state: RecorderState };
let active: Active | null = null;
const listeners = new Set<() => void>();
const IDLE: RecorderState = { status: "idle", seconds: 0, level: 0, unsent: 0, error: "" };

function changed() {
  for (const listener of listeners) listener();
}

export function useRecording(): Active | null {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => active,
    () => null,
  );
}

export function recordingState(): RecorderState {
  return active?.state ?? IDLE;
}

export async function startRecording(campaignId: string, attendees: string[]): Promise<void> {
  if (active) return;
  const { upload } = await createUpload(campaignId, { kind: "record", playedAt: new Date().toISOString(), attendees });
  const entry: Active = { campaignId, uploadId: upload.id, recorder: null as unknown as SessionRecorder, state: IDLE };
  entry.recorder = new SessionRecorder(campaignId, upload.id, (state) => {
    if (active?.uploadId === entry.uploadId) {
      active = { ...active, state };
      changed();
    }
  });
  active = entry;
  changed();
  await entry.recorder.start();
  if (active?.state.status === "refused") {
    // The microphone was refused: nothing was recorded, so nothing is kept.
    await uploadAction(campaignId, upload.id, "cancel").catch(() => undefined);
  }
}

export function pauseRecording(): void {
  active?.recorder.pause();
}

export function resumeRecording(): void {
  active?.recorder.resume();
}

// Stops, sends the rest and hands the recording to the server's job.
export async function stopRecording(): Promise<UploadView> {
  const current = active;
  if (!current) throw new Error("Nothing is being recorded.");
  await current.recorder.stop();
  const { upload } = await uploadAction(current.campaignId, current.uploadId, "finish");
  active = null;
  changed();
  return upload;
}

export async function discardRecording(): Promise<void> {
  const current = active;
  if (!current) return;
  current.recorder.release();
  active = null;
  changed();
  await uploadAction(current.campaignId, current.uploadId, "cancel").catch(() => undefined);
}

// A refused microphone leaves nothing to keep: the way back clears it.
export function clearFailedRecording(): void {
  if (active?.state.status === "refused") {
    active.recorder.release();
    active = null;
    changed();
  }
}
