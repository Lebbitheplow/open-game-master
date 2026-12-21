import { createHash, randomUUID } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { mkdir, open, readdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { ASSETS, REVISION, TOTAL_BYTES, kokoroAssetUrl, type KokoroAsset } from "./kokoro-assets.ts";
import { hostPlatform } from "./host-platform.ts";

type Install = { active: boolean; loaded: number; error: string };

declare global {
  var __odmKokoroInstall: Install | undefined;
  var __odmKokoroDownloads: Map<string, Promise<void>> | undefined;
  var __odmKokoroRuntime: Map<string, Promise<string>> | undefined;
}

// Reuse the speech volume that survives a Docker or desktop app update.
export function kokoroDirectory() {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "models", "speech", "kokoro", REVISION);
}

// The Android app's world has no ONNX runtime to load. Asked of the host at
// run time: the apps ship one server built on Linux, where a bundled
// process.platform check is compiled to a constant.
function runsHere() {
  return hostPlatform() !== "android";
}

export function kokoroInstalled(root = kokoroDirectory()) {
  return runsHere() && ASSETS.every(({ file, bytes }) =>
    statSync(path.join(/*turbopackIgnore: true*/ root, file), { throwIfNoEntry: false })?.size === bytes,
  );
}

export function kokoroStatus() {
  const state = globalThis.__odmKokoroInstall;
  const installed = kokoroInstalled();
  return {
    supported: runsHere(),
    installed,
    installing: Boolean(state?.active),
    loaded: installed ? TOTAL_BYTES : state?.loaded ?? 0,
    total: TOTAL_BYTES,
    error: state?.error ?? "",
  };
}

async function verified(file: string, asset: KokoroAsset) {
  if (statSync(file, { throwIfNoEntry: false })?.size !== asset.bytes) return false;
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex") === asset.sha256;
}

// Only named, pinned assets. Keep the last complete file until its replacement
// passes both checks. A retry reuses files that were already verified.
// One fetch of a file at a time: Realtime narration fetches the MP3 encoder
// on its own (kokoroRuntimeFile below), and a second fetch would sweep the
// first one's partial file away as stale.
export async function downloadKokoroAsset(root: string, asset: KokoroAsset, progress: (bytes: number) => void) {
  const target = path.join(/*turbopackIgnore: true*/ root, asset.file);
  const downloads = (globalThis.__odmKokoroDownloads ??= new Map());
  for (let running = downloads.get(target); running; running = downloads.get(target)) {
    await running.catch(() => undefined);
  }
  const job = fetchAsset(target, asset, progress);
  downloads.set(target, job);
  try {
    await job;
  } finally {
    if (downloads.get(target) === job) downloads.delete(target);
  }
}

async function fetchAsset(target: string, asset: KokoroAsset, progress: (bytes: number) => void) {
  if (await verified(target, asset)) {
    progress(asset.bytes);
    return;
  }
  await mkdir(path.dirname(target), { recursive: true });
  // A host stopped mid-download leaves its partial file behind (92 MB for
  // the model). Only one install runs at a time, so any found here is stale.
  const stem = path.basename(target) + ".";
  for (const name of await readdir(path.dirname(target))) {
    if (name.startsWith(stem) && name.endsWith(".part")) await rm(path.join(/*turbopackIgnore: true*/ path.dirname(target), name), { force: true });
  }
  const partial = target + "." + randomUUID() + ".part";
  const hash = createHash("sha256");
  const response = await fetch(kokoroAssetUrl(asset), { cache: "no-store", signal: AbortSignal.timeout(15 * 60_000) });
  if (!response.ok || !response.body) throw new Error("Model download failed");
  const handle = await open(partial, "wx");
  try {
    let size = 0;
    try {
      const reader = response.body.getReader();
      for (;;) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        size += chunk.length;
        if (size > asset.bytes) {
          await reader.cancel();
          throw new Error("Model file too large");
        }
        hash.update(chunk);
        await handle.writeFile(chunk);
        progress(size);
      }
    } finally {
      await handle.close();
    }
    if (size !== asset.bytes || hash.digest("hex") !== asset.sha256) throw new Error("Model file did not verify");
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
}

// A runtime file of the download, fetched and verified on first use when
// the full download never ran. Realtime narration encodes its MP3 with the
// same pinned lamejs, which kokoro-assets.ts keeps out of package.json. A
// failed fetch is tried again by the next caller.
export function kokoroRuntimeFile(file: "runtime/lamejs.mjs"): Promise<string> {
  const ready = (globalThis.__odmKokoroRuntime ??= new Map());
  const root = kokoroDirectory();
  const target = path.join(/*turbopackIgnore: true*/ root, file);
  let job = ready.get(target);
  if (!job) {
    const asset = ASSETS.find((entry) => entry.file === file);
    if (!asset) return Promise.reject(new Error("Unknown runtime file"));
    job = downloadKokoroAsset(root, asset, () => undefined).then(() => target);
    job.catch(() => ready.delete(target));
    ready.set(target, job);
  }
  return job;
}

export function installKokoro() {
  const status = kokoroStatus();
  if (!status.supported || status.installing || status.installed) return status;
  const state: Install = { active: true, loaded: 0, error: "" };
  globalThis.__odmKokoroInstall = state;
  void (async () => {
    let complete = 0;
    for (const asset of ASSETS) {
      await downloadKokoroAsset(kokoroDirectory(), asset, (bytes) => { state.loaded = complete + bytes; });
      complete += asset.bytes;
    }
  })().catch(() => {
    state.error = "Kokoro could not be downloaded or verified. Check the host's connection and free space, then retry.";
  }).finally(() => { state.active = false; });
  return kokoroStatus();
}
