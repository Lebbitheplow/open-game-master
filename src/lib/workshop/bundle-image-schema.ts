import { z } from "zod";

// A bundle's byte budgets and its one picture field. Split from
// src/lib/workshop/bundle-schema.ts (which re-exports them) so the region
// map schemas in ./bundle-realm-schema.ts can share them without an import
// cycle.

// Sixty-four megabytes: still one in-memory JSON parse, but with room for a
// workshop's art. Prose alone never gets near this (four megabytes is
// roughly a novel); the budget exists for base64-encoded backdrops and
// portraits, each individually capped below at the same 8 MB the upload
// route enforces.
export const MAX_BUNDLE_BYTES = 64 * 1024 * 1024;

// A bundle an importer addon made on this server (src/lib/addons/run-importer.ts):
// it never crosses a request, and its pictures are files the addon wrote
// rather than uploads, so a whole adventure's art fits. Each picture is
// still held to MAX_BUNDLE_IMAGE_BYTES.
export const MAX_ADDON_BUNDLE_BYTES = 256 * 1024 * 1024;

// Per-image binary cap, matching /api/upload's MAX_FILE_SIZE so nothing can
// arrive by bundle that could not have been uploaded by hand.
export const MAX_BUNDLE_IMAGE_BYTES = 8 * 1024 * 1024;

// A little over MAX_BUNDLE_IMAGE_BYTES * 4/3: base64 overhead plus header.
export const MAX_IMAGE_DATA_URL_CHARS = 11_300_000;

export const IMAGE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

// "" means "no image": absent art is an empty string rather than a missing
// key so a bundle diff shows the field either way.
export const bundleImageSchema = z
  .string()
  .max(MAX_IMAGE_DATA_URL_CHARS)
  .refine((value) => value === "" || IMAGE_DATA_URL.test(value), {
    message: "Images must be PNG, JPEG or WebP data URLs.",
  })
  .default("");
