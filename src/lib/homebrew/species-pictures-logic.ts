// A workshop species' own pictures (issue 1375): up to three looks, the
// same three every bundled species plate is painted in
// (src/lib/placeholders.ts PlaceholderGender), each a picture the author
// uploaded or had painted. Without them a species named "Vhal'Thir, undead
// elf" drew the living elf's plate in the builder and a class plate
// everywhere else, so a world's own peoples never showed their own faces.
//
// Pure and client-safe: the builder, the editor, the server's face route
// and the bundle code all read pictures through here.

import { isUploadedImagePath } from "@/lib/uploads";
// placeholders.ts imports this module back for speciesFaceUrl; the cycle is
// safe because neither reads the other at load time.
import { normalizeGender, type PlaceholderGender } from "@/lib/placeholders";

export const SPECIES_LOOKS = ["feminine", "masculine", "neutral"] as const satisfies readonly PlaceholderGender[];
export type SpeciesLook = (typeof SPECIES_LOOKS)[number];
export type SpeciesPictures = Partial<Record<SpeciesLook, string>>;

// What the painter reads for a species' face before its lore: a line or
// two on skin, eyes, build and what marks them. Its description is lore
// as often as looks, and an image model reads the first words and drops
// the rest.
export const SPECIES_APPEARANCE_MAX = 400;

// The pictures a species' data holds, each a path the server wrote
// (/uploads/<uuid>.<ext>); anything else is dropped, never served.
export function readSpeciesPictures(raw: unknown): SpeciesPictures {
  const out: SpeciesPictures = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return out;
  }
  for (const look of SPECIES_LOOKS) {
    const value = (raw as Record<string, unknown>)[look];
    if (isUploadedImagePath(value)) {
      out[look] = value;
    }
  }
  return out;
}

export function hasSpeciesPictures(pictures: SpeciesPictures): boolean {
  return SPECIES_LOOKS.some((look) => Boolean(pictures[look]));
}

// The picture for a hero of this gender: their own look, else the neutral
// one, else whichever the author gave. An author who painted one picture
// meant it for every hero of the species: a feminine hero of a species with
// only a masculine picture still wears the species' face, not a stranger's.
export function speciesPictureFor(pictures: SpeciesPictures, gender: string | null | undefined): string | null {
  const look = normalizeGender(gender);
  return pictures[look] ?? pictures.neutral ?? pictures.feminine ?? pictures.masculine ?? null;
}

// A look as the gender a sheet stores (src/lib/gender.ts), for the readers
// that take a sheet's gender: the face route's answer for one look is the
// answer a hero of that gender would get.
export function genderOfLook(look: SpeciesLook): string {
  return look === "masculine" ? "Male" : look === "feminine" ? "Female" : "";
}

// The homebrew id a sheet's race names ("homebrew:<id>"), or null.
export function homebrewSpeciesId(race: string | null | undefined): string | null {
  const ref = String(race ?? "").trim();
  const id = ref.startsWith("homebrew:") ? ref.slice("homebrew:".length) : "";
  return id && id.length <= 64 && !id.includes("/") ? id : null;
}

// Where a hero of a workshop species gets their face when they have no
// portrait of their own: the server's face route, which answers with the
// species' picture for this look or, without one, the plate the hero would
// have drawn (src/app/api/homebrew/[id]/face/route.ts). Every face on a
// table (tokens, the party rail, the turn order, the story log, the home
// tiles) reaches a picture through characterPlaceholder, and only the
// server knows a species' pictures and who may see them.
export function speciesFaceUrl(homebrewId: string, look: { class?: string | null; gender?: string | null; genre?: string | null }): string {
  const query = new URLSearchParams({ look: normalizeGender(look.gender) });
  if (look.class) query.set("class", look.class);
  if (look.genre) query.set("genre", look.genre);
  return `/api/homebrew/${encodeURIComponent(homebrewId)}/face?${query}`;
}
