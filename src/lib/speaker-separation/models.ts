// The two model files that tell voices apart, downloaded once when an
// admin asks (Admin > Speech), beside the speech models where an update
// leaves them be. Both are small ONNX networks run on the CPU by the ONNX
// runtime the server already ships for built-in Whisper and memory, on
// every desktop the apps run on; nothing native is added.
//
//   segmentation.onnx  pyannote segmentation 3.0 (MIT, CNRS): who of up to
//                      three voices talks in each 17 ms of a ten-second window
//   voiceprint.onnx    3D-Speaker CAM++ trained on VoxCeleb (Apache-2.0,
//                      Alibaba DAMO): a voice print for a stretch of speech
//
// Fetched from Hugging Face at pinned commits, each file checked against
// its SHA-256, the way Kokoro's narration model is (kokoro-install.ts).

import { statSync } from "node:fs";
import path from "node:path";
import { downloadKokoroAsset } from "@/lib/kokoro-install";
import type { KokoroAsset } from "@/lib/kokoro-assets";
import { hostPlatform } from "@/lib/host-platform";

const FOLDER = "voices-1";

export const SEPARATION_ASSETS: KokoroAsset[] = [
  {
    file: "segmentation.onnx",
    bytes: 5_992_913,
    sha256: "220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079",
    url: "https://huggingface.co/csukuangfj/sherpa-onnx-pyannote-segmentation-3-0/resolve/9403a6902bb58e3d5ae8c7e77c3422de279db2e0/model.onnx",
  },
  {
    file: "voiceprint.onnx",
    bytes: 29_596_979,
    sha256: "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5",
    url: "https://huggingface.co/csukuangfj/speaker-embedding-models/resolve/7829dca2f727a909e19d85983779c16db91a8f98/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx",
  },
];

const TOTAL_BYTES = SEPARATION_ASSETS.reduce((sum, asset) => sum + asset.bytes, 0);
export const SEPARATION_DOWNLOAD_MB = Math.round(TOTAL_BYTES / 1_000_000);

export function separationDirectory(): string {
  // A test or a host that keeps its own copies names a folder holding the
  // two files.
  const own = process.env.SPEAKER_SEPARATION_MODELS?.trim();
  if (own) return own;
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "models", "speech", FOLDER);
}

// The Android app's world has no ONNX runtime to load.
export function separationSupported(): boolean {
  return hostPlatform() !== "android";
}

export function separationInstalled(): boolean {
  const root = separationDirectory();
  return (
    separationSupported() &&
    SEPARATION_ASSETS.every(({ file, bytes }) => statSync(path.join(/*turbopackIgnore: true*/ root, file), { throwIfNoEntry: false })?.size === bytes)
  );
}

type Install = { active: boolean; loaded: Record<string, number>; error: string };

declare global {
  var __odmSeparationInstall: Install | undefined;
}

export type SeparationStatus = {
  supported: boolean;
  installed: boolean;
  status: "idle" | "installing" | "ready" | "error";
  // 0 to 1 while installing.
  progress: number;
  downloadMb: number;
  error: string;
};

export function separationStatus(): SeparationStatus {
  const state = globalThis.__odmSeparationInstall;
  const installed = separationInstalled();
  const loaded = Object.values(state?.loaded ?? {}).reduce((sum, bytes) => sum + bytes, 0);
  return {
    supported: separationSupported(),
    installed,
    status: state?.active ? "installing" : state?.error ? "error" : installed ? "ready" : "idle",
    progress: state?.active ? loaded / TOTAL_BYTES : installed ? 1 : 0,
    downloadMb: SEPARATION_DOWNLOAD_MB,
    error: state?.error ?? "",
  };
}

// Starts the download (or finds it done) and returns at once.
export function installSeparation(): SeparationStatus {
  const status = separationStatus();
  if (!status.supported || status.status === "installing" || status.installed) return status;
  const state: Install = { active: true, loaded: {}, error: "" };
  globalThis.__odmSeparationInstall = state;
  const root = separationDirectory();
  void (async () => {
    try {
      for (const asset of SEPARATION_ASSETS) {
        await downloadKokoroAsset(root, asset, (bytes) => (state.loaded[asset.file] = bytes));
      }
    } catch (error) {
      state.error = error instanceof Error ? error.message : String(error);
      console.error("[speech] voice separation install failed", error);
    } finally {
      state.active = false;
    }
  })();
  return separationStatus();
}
