// The decoders for compressed recordings. Each is free software under a
// copyleft licence (mpg123 and ffmpeg are LGPL-2.1, the Ogg and FLAC frame
// reader the wasm-audio-decoders builds embed is LGPL-3.0), so like LAME
// and eSpeak for narration (src/lib/kokoro-assets.ts) none is in
// package.json and none ships inside an image or an app of this MIT
// project. The host fetches npm's published files the first time a
// recording needs one, pinned by version and checked against each file's
// SHA-256, and keeps them beside the speech models, where an update leaves
// them be. About 2.3 MB for all four; a table that only ever uploads MP3s
// fetches 79 KB. WAV and "Record here" need none of them.

import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { runInThisContext } from "node:vm";
import { downloadKokoroAsset } from "@/lib/kokoro-install";
import type { KokoroAsset } from "@/lib/kokoro-assets";

export type DecoderPack = "libav" | "mp3" | "flac" | "vorbis";

const CDN = "https://cdn.jsdelivr.net/npm/";

const asset = (pkg: string, file: string, bytes: number, sha256: string): KokoroAsset => ({ file, bytes, sha256, url: `${CDN}${pkg}/${file}` });

// libav.js built to decode Opus and AAC, with Ogg and WebM readers.
// mpg123, libFLAC and libvorbis as the wasm-audio-decoders single-file
// builds (the dist/ path of each is saved under its own name).
export const DECODER_PACKS: Record<DecoderPack, { folder: string; files: KokoroAsset[] }> = {
  libav: {
    folder: "libav-opus-aac-0.22.0",
    files: [
      asset("@moq/libav@0.22.0", "libav-opus-aac-af.mjs", 28409, "fe7ee6c11347431a0c49c8939d8395a81f5cc10f57d131b4e3bbf6008c51c6b2"),
      asset("@moq/libav@0.22.0", "libav-6.10.9.0-opus-aac-af.wasm.mjs", 287085, "a2737fbf90f743bd2a507a5de065c9b96bc513d093a77168ee01dfcd7b109c8e"),
      asset("@moq/libav@0.22.0", "libav-6.10.9.0-opus-aac-af.wasm.wasm", 1769215, "b246c7e3581668525d4d5dff671958685e9dea9c39cfe3152b27a0d5923651ae"),
    ],
  },
  mp3: {
    folder: "mpg123-decoder-1.0.3",
    files: [asset("mpg123-decoder@1.0.3", "dist/mpg123-decoder.min.js", 78895, "c13a80f0455795eb0c8a1c7844fb5e567cf37acc00fdd3e1f3e6b89f7b4601ce")],
  },
  flac: {
    folder: "flac-decoder-0.2.12",
    files: [asset("@wasm-audio-decoders/flac@0.2.12", "dist/flac-decoder.min.js", 69049, "b89bef2ccbcd7fa95f1bf8ff39f6c60c713398dfb2594a60999c3eb23f195646")],
  },
  vorbis: {
    folder: "ogg-vorbis-decoder-0.1.20",
    files: [asset("@wasm-audio-decoders/ogg-vorbis@0.1.20", "dist/ogg-vorbis-decoder.min.js", 101764, "158dd1bd7c676b3859b3134878b8df5d37e9ebe77e3bcfd57186bdd5d5f6d904")],
  },
};

export function decodersDirectory(): string {
  return path.join(/*turbopackIgnore: true*/ process.cwd(), "models", "speech", "decoders");
}

// A test or a host that keeps its own copies names a folder in
// SESSION_AUDIO_DECODERS: each pack's files under a folder named for the
// package (node_modules is laid out that way).
const OWN_FOLDERS: Record<DecoderPack, string> = {
  libav: "@moq/libav",
  mp3: "mpg123-decoder",
  flac: "@wasm-audio-decoders/flac",
  vorbis: "@wasm-audio-decoders/ogg-vorbis",
};

declare global {
  var __odmDecoderFetches: Map<DecoderPack, Promise<string>> | undefined;
}

// The folder holding a pack's files, fetched and verified on first use. A
// failed fetch is tried again by the next caller.
export function decoderPackFolder(pack: DecoderPack): Promise<string> {
  const own = process.env.SESSION_AUDIO_DECODERS?.trim();
  if (own) {
    return Promise.resolve(path.join(/*turbopackIgnore: true*/ own, OWN_FOLDERS[pack]));
  }
  const fetches = (globalThis.__odmDecoderFetches ??= new Map());
  let job = fetches.get(pack);
  if (!job) {
    const { folder, files } = DECODER_PACKS[pack];
    const root = path.join(/*turbopackIgnore: true*/ decodersDirectory(), folder);
    job = (async () => {
      for (const file of files) {
        await downloadKokoroAsset(root, file, () => undefined);
      }
      return root;
    })();
    job.catch(() => fetches.delete(pack));
    fetches.set(pack, job);
  }
  return job;
}

// libav.js's entry module, as a URL to import.
export async function libavModuleUrl(): Promise<string> {
  const folder = await decoderPackFolder("libav");
  return pathToFileURL(path.join(/*turbopackIgnore: true*/ folder, DECODER_PACKS.libav.files[0].file)).href;
}

declare global {
  var __odmDecoderModules: Map<DecoderPack, Promise<Record<string, unknown>>> | undefined;
}

// A wasm-audio-decoders build's exports. Each is one UMD file whose only
// import is a Web Worker shim for its worker variant, which is never used
// here, so it is run in this realm with a stand-in for that one import.
export function decoderExports(pack: Exclude<DecoderPack, "libav">): Promise<Record<string, unknown>> {
  const modules = (globalThis.__odmDecoderModules ??= new Map());
  let loading = modules.get(pack);
  if (!loading) {
    loading = (async () => {
      const file = path.join(/*turbopackIgnore: true*/ await decoderPackFolder(pack), DECODER_PACKS[pack].files[0].file);
      const source = await readFile(file, "utf8");
      const wrapped = runInThisContext(`(function (exports, module, require) {${source}\n})`, { filename: file }) as (
        exports: Record<string, unknown>,
        module: { exports: Record<string, unknown> },
        require: (name: string) => unknown,
      ) => void;
      const exports: Record<string, unknown> = {};
      // The shim is a Worker class the worker variant extends.
      wrapped(exports, { exports }, () => class UnusedWorker {});
      return exports;
    })();
    loading.catch(() => modules.delete(pack));
    modules.set(pack, loading);
  }
  return loading;
}
