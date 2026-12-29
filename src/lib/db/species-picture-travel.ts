import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { variantFileName } from "@/lib/image-format";
import { scheduleImageVariants } from "@/lib/image-variants";
import { recordMediaFile } from "@/lib/media-access";
import { readSpeciesPictures, SPECIES_LOOKS, type SpeciesLook } from "@/lib/homebrew/species-pictures-logic";
import { admitUpload } from "@/lib/upload-budget";
import { decodeBundleImage, encodeBundleImage, type BundleImage } from "@/lib/workshop/bundle";

// A workshop species' faces (issue 1375) on their way to another server: a
// workshop bundle and a character file carry each as a data URL, as an NPC's
// portrait travels, and the importer's side writes them as its own uploads.
// A stored path would name a file the other server does not have.

type Entry = { kind: string; name: string; data: Record<string, unknown> };
export type PictureBudget = { remaining: number; skipped: number };

const publicPath = (url: string) => path.join(/*turbopackIgnore: true*/ process.cwd(), "public", ...url.replace(/^\//, "").split("/"));

// One stored face as a data URL (the caller has checked the path is one of
// ours, src/lib/uploads.ts isUploadedImagePath): its 1024-pixel copy when one was made (a
// painted face is a 1 MB PNG, its copy a tenth of that), else the original;
// "" when it cannot travel (gone, too big, the budget spent).
export function travellingPicture(url: string, budget: PictureBudget): string {
  const file = publicPath(url);
  const smaller = path.join(path.dirname(file), variantFileName(path.basename(file), 1024));
  let encoded = "";
  try {
    encoded = existsSync(smaller) ? encodeBundleImage(smaller, readFileSync(smaller)) : encodeBundleImage(file, readFileSync(file));
  } catch {
    // A face whose file is gone stays behind; the species still travels.
  }
  if (!encoded || encoded.length > budget.remaining) {
    if (encoded || existsSync(file)) budget.skipped += 1;
    return "";
  }
  budget.remaining -= encoded.length;
  return encoded;
}

// A species' data as it travels: its faces inline. Any other entry, and a
// species with none, as it is.
export function travellingEntryData(kind: string, data: Record<string, unknown>, budget: PictureBudget): Record<string, unknown> {
  if (kind !== "race" || data.pictures === undefined) {
    return data;
  }
  const pictures: Partial<Record<SpeciesLook, string>> = {};
  for (const [look, url] of Object.entries(readSpeciesPictures(data.pictures)) as Array<[SpeciesLook, string]>) {
    const encoded = travellingPicture(url, budget);
    if (encoded) pictures[look] = encoded;
  }
  const rest = { ...data };
  delete rest.pictures;
  return Object.keys(pictures).length ? { ...rest, pictures } : rest;
}

// The faces a bundle's species carry, decoded, by the entry's place in the
// list: what an import weighs against the importer's upload budget before it
// writes anything.
export function arrivingSpeciesPictures(homebrew: Entry[]): Array<Partial<Record<SpeciesLook, BundleImage>>> {
  return homebrew.map((entry) => {
    const out: Partial<Record<SpeciesLook, BundleImage>> = {};
    const raw = entry.kind === "race" ? entry.data.pictures : null;
    if (!raw || typeof raw !== "object") return out;
    for (const look of SPECIES_LOOKS) {
      const value = (raw as Record<string, unknown>)[look];
      const image = typeof value === "string" ? decodeBundleImage(value) : null;
      if (image) out[look] = image;
    }
    return out;
  });
}

// The entries with their faces written by `save` and named by the paths it
// gave; a face that would not decode is dropped, never stored as text.
export function withLandedPictures<T extends Entry>(
  homebrew: T[],
  images: Array<Partial<Record<SpeciesLook, BundleImage>>>,
  save: (image: BundleImage) => string,
): T[] {
  return homebrew.map((entry, index) => {
    if (entry.kind !== "race" || entry.data.pictures === undefined) return entry;
    const pictures: Partial<Record<SpeciesLook, string>> = {};
    for (const [look, image] of Object.entries(images[index] ?? {}) as Array<[SpeciesLook, BundleImage]>) {
      const url = save(image);
      if (url) pictures[look] = url;
    }
    const data = { ...entry.data };
    delete data.pictures;
    return { ...entry, data: Object.keys(pictures).length ? { ...data, pictures } : data };
  });
}

// For the arrivals that land outside a workshop import (a character file, a
// PDF's shelf in WorldForge): the faces written within the importer's upload
// budget, each picture once. Over the budget the species still land, without
// their faces, and `skipped` says how many stayed behind.
export function landSpeciesPictures<T extends Entry>(account: { id: string; isAdmin?: boolean }, homebrew: T[]): { homebrew: T[]; skipped: number } {
  const images = arrivingSpeciesPictures(homebrew);
  const all = images.flatMap((byLook) => Object.values(byLook));
  if (!all.length) {
    return { homebrew: withLandedPictures(homebrew, images, () => ""), skipped: 0 };
  }
  if (admitUpload({ id: account.id, isAdmin: account.isAdmin }, all.reduce((sum, image) => sum + image.bytes.length, 0), all.length)) {
    return { homebrew: withLandedPictures(homebrew, images.map(() => ({})), () => ""), skipped: all.length };
  }
  const dir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "uploads");
  mkdirSync(dir, { recursive: true });
  const seen = new Map<string, string>();
  const save = (image: BundleImage) => {
    const key = createHash("sha256").update(image.bytes).digest("hex");
    const known = seen.get(key);
    if (known) return known;
    const file = `${crypto.randomUUID()}.${image.ext}`;
    const saved = path.join(/*turbopackIgnore: true*/ dir, file);
    writeFileSync(saved, image.bytes);
    scheduleImageVariants(saved);
    recordMediaFile(`/uploads/${file}`);
    seen.set(key, `/uploads/${file}`);
    return `/uploads/${file}`;
  };
  return { homebrew: withLandedPictures(homebrew, images, save), skipped: 0 };
}
