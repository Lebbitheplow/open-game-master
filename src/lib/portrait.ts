import { copyFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { imagesAvailable } from "@/lib/capabilities";
import { generateStoryImage } from "@/lib/image-generate";
import { scheduleImageVariants } from "@/lib/image-variants";
import type { LibraryCharacter } from "@/lib/db/characters";
import { getCharacter, updateCharacterPortrait } from "@/lib/db/characters";
import { listSheetsForLibraryCharacter, patchSheet } from "@/lib/db/sheets";
import { setNpcPortrait } from "@/lib/db/npcs";
import { companionRepainted } from "@/lib/db/companion-npcs";
import { publishPersisted } from "@/lib/events";
import { enqueueMediaJob } from "@/lib/media-queue";
import { recordsChanged } from "@/lib/workshop/record-events";
import { toEnglishForImage } from "@/lib/image-english";
import type { Campaign } from "@/lib/db/campaigns";
import { presetFor } from "@/lib/worlds/preset";
import { configuredDefaultStorySettings } from "@/lib/runtime-defaults";
import type { CharacterSheet, SheetAttachment } from "@/lib/schemas/sheet";
import { recordMediaFile } from "@/lib/media-access";
import { getAuthorsHomebrew, getHomebrew, homebrewLabel, setSpeciesPicture, tableAuthors } from "@/lib/db/homebrew";
import { homebrewSpeciesId, type SpeciesLook } from "@/lib/homebrew/species-pictures-logic";
import { serverSpeciesName } from "@/lib/characters/species-rules";
import { workshopClassName } from "@/lib/classes/workshop-registry";
import { ancestryOf, findDraconicAncestry } from "@/lib/srd/racial-grants";
import { npcRoleLabel } from "@/lib/placeholders";
import { characterPortraitPrompt, idWords, npcPortraitPrompt, speciesPortraitPrompt, type CharacterLook, type SpeciesSubject } from "@/lib/portrait-prompt";
import { portraitDirection, type PortraitDirection } from "@/lib/art-direction";
import { raceWords } from "@/lib/npc-race";

// One-shot portrait render at character creation. Status lives in memory
// only: a restart mid-job simply drops the entry and the UI falls back to
// the plain icon (the durable truth stays derivable from sheet.portrait).
// Lives on globalThis so dev-mode HMR cannot fork the map.

export type PortraitState = "queued" | "generating" | "failed";

declare global {
  var __odmPortraitStatus: Map<string, PortraitState> | undefined;
}

function statusMap(): Map<string, PortraitState> {
  globalThis.__odmPortraitStatus ??= new Map();
  return globalThis.__odmPortraitStatus;
}

export function portraitStatus(characterId: string): PortraitState | null {
  return statusMap().get(characterId) ?? null;
}

// The table a face is painted for: its art style and world (issue 1237,
// src/lib/art-direction.ts portraitDirection), and its language, which the
// words are rewritten from.
export type PortraitTable = Pick<Campaign, "id" | "settings" | "gameSettings" | "theme">;

function faceDirection(campaign: PortraitTable) {
  return portraitDirection(campaign.settings, presetFor(campaign.gameSettings), campaign.theme);
}

// The look goes to the English rewrite with the job's words only when it
// holds the table's own (its typed style, its theme); the rest is English.
function lookToRewrite(direction: PortraitDirection): string {
  return direction.typed ? direction.style : "";
}

function lookFrom(direction: PortraitDirection, rewritten: string): string {
  return direction.typed ? rewritten : direction.style;
}

// A dragonborn's dragon in a word: the builder's choice, or on a campaign
// sheet (which keeps no racial choices) the race feature that choice wrote.
function dragonOf(choice: string | undefined, features: ReadonlyArray<{ name: string }> = []): string | undefined {
  return (findDraconicAncestry(choice) ?? ancestryOf([...features]))?.id;
}

// What a workshop species' people look like, in its author's words (issue
// 1375), when one of these authors keeps it; "" for any other race.
function speciesLooksOf(race: string, authors: () => string[]): string {
  const id = homebrewSpeciesId(race);
  const entry = id ? getAuthorsHomebrew(authors(), id) : null;
  return entry?.kind === "race" && typeof entry.data.appearance === "string" ? entry.data.appearance.trim() : "";
}

// A library character as a face: the names its homebrew race, background and
// workshop class were given, never their ids (src/lib/portrait-prompt.ts). A
// content-pack species is painted from the builder's name for it: "bhain
// kwai" tells the painter nothing, "Minotaur (Bhain Kwai)" draws a minotaur.
// A hero built at a table on its GM's species finds the species on the GM's
// shelf: without the table, a player's hero of the GM's people was painted
// with no people at all.
export function libraryLook(character: LibraryCharacter, campaignId?: string): CharacterLook {
  const sheet = character.sheet;
  const authors = () => [...(campaignId ? tableAuthors(campaignId) : []), character.userId];
  return {
    gender: sheet.gender ?? "",
    race: homebrewLabel(character.userId, sheet.race, "race", campaignId) ?? serverSpeciesName(sheet.race) ?? idWords(sheet.race),
    speciesLooks: speciesLooksOf(sheet.race, authors),
    ancestry: dragonOf(sheet.racialChoices?.ancestry),
    className: workshopClassName(sheet.class) ?? idWords(sheet.class),
    background: homebrewLabel(character.userId, sheet.background, "background") ?? idWords(sheet.background),
    appearance: sheet.appearance ?? "",
    backstory: sheet.backstory ?? "",
  };
}

// What a companion's face is painted from beyond its campaign sheet, which
// keeps no racial choices: the builder's or the library's sheet when it came
// through one, else only the personality the GM wrote. The appearance given
// here wins over the one the sheet keeps (issue 1238).
export type CompanionPortraitSource = {
  personality: string;
  appearance?: string;
  ancestry?: string;
  // A built companion's own backstory, painted as a hero's is. None for a
  // companion the GM wrote: its brief is its personality, painted below.
  backstory?: string;
  // The face they were met with, asked for when their turn at the painter
  // comes: someone who joins while their portrait as an NPC is still being
  // painted wears that one. Left out where a new face is what was asked for.
  knownFace?: () => SheetAttachment | null;
};

// A companion as a face: the same fields a player's character is painted
// from (issue 569: the gender used to be left out). Its appearance is
// painted whole, as a hero's is: the builder takes 500 characters and shows
// no shorter limit, and a cut at 300 lost what was written last, a staff or
// a scar, with nothing to say so (issue 1233). With neither an appearance
// nor a backstory, its personality stands in.
export function companionLook(sheet: CharacterSheet, source: CompanionPortraitSource): CharacterLook {
  const backstory = source.backstory?.trim() ?? "";
  const appearance = source.appearance?.trim() || sheet.appearance?.trim() || (backstory ? "" : source.personality.slice(0, 160));
  return {
    gender: sheet.gender ?? "",
    race: sheet.raceLabel ?? idWords(sheet.race),
    speciesLooks: speciesLooksOf(sheet.race, () => (sheet.campaignId ? tableAuthors(sheet.campaignId) : [])),
    ancestry: dragonOf(source.ancestry, sheet.features),
    className: workshopClassName(sheet.class) ?? idWords(sheet.class),
    background: sheet.backgroundLabel ?? idWords(sheet.background),
    appearance,
    backstory,
  };
}

// Copy the render into public/uploads/: attachmentSchema pins portrait urls
// to /uploads/ so full-sheet edits keep validating. Exported for the campaign
// cover (src/lib/campaign-cover.ts), which stores its url under the same rule.
export function copyIntoUploads(generatedUrl: string): { id: string; url: string } {
  const source = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", ...generatedUrl.replace(/^\//, "").split("/"));
  const id = crypto.randomUUID();
  const uploadsDir = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", "uploads");
  mkdirSync(uploadsDir, { recursive: true });
  const saved = path.join(/*turbopackIgnore: true*/ uploadsDir, `${id}.png`);
  copyFileSync(source, saved);
  // The copy gets its own smaller copies, as an upload does
  // (src/lib/uploads-store.ts). It had none: the render's stayed beside the
  // render under its other name, so every painted portrait and cover, the
  // pictures drawn smallest and most often, went out whole (about 3 MB) to
  // each token that asked for 256 pixels of it.
  scheduleImageVariants(saved);
  recordMediaFile(`/uploads/${id}.png`);
  return { id, url: `/uploads/${id}.png` };
}

// Campaign sheets are copied from the library at join time, so a sheet
// cloned before the render finished has no portrait yet; fill those in and
// let their campaigns re-render. A manual upload from the library page is
// authoritative and overwrites campaign copies.
export function mirrorToCampaignSheets(
  libraryCharacterId: string,
  portrait: SheetAttachment | null,
  { overwrite = false }: { overwrite?: boolean } = {},
) {
  for (const sheet of listSheetsForLibraryCharacter(libraryCharacterId)) {
    if (!overwrite && sheet.portrait) {
      continue;
    }
    const updated = patchSheet(sheet.id, { portrait });
    if (updated) {
      publishPersisted(sheet.campaignId, "sheet_updated", { sheet: updated });
    }
  }
}

// Fire-and-forget for AI companions: campaign sheets with no library row,
// so the render patches the sheet directly. Same serial media queue.
export function queueCompanionPortrait(
  // The table: its world pack paints the companion in the world's own style
  // rather than its base genre's, and its language is rewritten to English.
  campaign: PortraitTable,
  sheet: CharacterSheet,
  source: CompanionPortraitSource,
): void {
  const map = statusMap();
  const look = companionLook(sheet, source);
  void whenImagesAvailable(() => {
    map.set(sheet.id, "queued");
    return enqueueMediaJob(`portrait ${sheet.id}`, async () => {
    map.set(sheet.id, "generating");
    try {
      const known = source.knownFace?.();
      if (known) {
        const wearing = patchSheet(sheet.id, { portrait: known });
        if (wearing) {
          publishPersisted(campaign.id, "sheet_updated", { sheet: wearing });
        }
        map.delete(sheet.id);
        return;
      }
      const direction = faceDirection(campaign);
      const words = await toEnglishForImage(campaign, { appearance: look.appearance, speciesLooks: look.speciesLooks ?? "", backstory: look.backstory, look: lookToRewrite(direction) });
      const prompt = characterPortraitPrompt({ ...look, appearance: words.appearance, speciesLooks: words.speciesLooks, backstory: words.backstory }, lookFrom(direction, words.look), direction);
      const settings = configuredDefaultStorySettings();
      const image = await generateStoryImage(settings, {
        prompt,
        mode: "fast",
        aspect: "square",
      });
      const copied = copyIntoUploads(image.url);
      const portrait: SheetAttachment = {
        id: copied.id,
        name: `${sheet.name} portrait`,
        type: "image/png",
        url: copied.url,
      };
      const updated = patchSheet(sheet.id, { portrait });
      if (updated) {
        publishPersisted(campaign.id, "sheet_updated", { sheet: updated });
        companionRepainted(updated);
      }
      // A companion kept in its builder's library wears the same face there,
      // until somebody gives the entry one of its own.
      const kept = sheet.libraryCharacterId ? getCharacter(sheet.libraryCharacterId) : null;
      if (kept && !kept.sheet.portrait) {
        updateCharacterPortrait(kept.userId, kept.id, portrait);
      }
      map.delete(sheet.id);
    } catch (error) {
      map.set(sheet.id, "failed");
      console.error(`[portrait] companion generation failed for ${sheet.id}:`, error);
    }
    });
  });
}

// A face for an NPC the DM wrote. Same serial media queue as every other
// render (one iGPU, shared with the DM model), and the same copy into
// public/uploads so the stored path is one /api/upload could have written.
//
// Status is not tracked here the way a character portrait's is: an NPC has
// no creation flow waiting on it, so the panel simply shows the face when
// the row next reports one.
export function queueNpcPortrait(
  campaign: PortraitTable,
  npc: {
    id: string;
    // Who they are at a glance (issue 569: both used to be left out), their
    // distinguishing trait and their personality in words, which is all a
    // face needs. The name is deliberately absent: a render prompt is not
    // improved by a proper noun the model has never seen.
    gender: string;
    // The stored race id (src/lib/npc-race.ts), "" when unrecorded.
    race: string;
    // The stored role: a catalog id or the author's own words.
    role: string;
    trait: string;
    // The engine's own English adjectives (describePersonality).
    personality: string;
  },
): void {
  const direction = faceDirection(campaign);
  void whenImagesAvailable(() =>
    enqueueMediaJob(`npc portrait ${npc.id}`, async () => {
      try {
        const { trait, role, look } = await toEnglishForImage(campaign, { trait: npc.trait, role: npcRoleLabel(npc.role), look: lookToRewrite(direction) });
        const prompt = npcPortraitPrompt({ gender: npc.gender, race: raceWords(npc.race), role, trait, personality: npc.personality }, lookFrom(direction, look), direction);
        const settings = configuredDefaultStorySettings();
        const image = await generateStoryImage(settings, {
          prompt,
          mode: "fast",
          aspect: "square",
        });
        const copied = copyIntoUploads(image.url);
        // The new face reaches the seats as the cast (setNpcPortrait tells
        // it, src/lib/dm/cast.ts), so only those who know this person see
        // it. An npc_updated sent every seat the face of someone not yet
        // introduced, and kept it for replay (issue 733). It was also what
        // told the workshop's Cast and World tools to read the person again,
        // so they are told as every write to a Cast member tells them, by
        // kind and to the story's seats alone.
        if (setNpcPortrait(npc.id, copied.url)) {
          recordsChanged(campaign.id, "npc", "world");
        }
      } catch (error) {
        console.error(`[portrait] npc generation failed for ${npc.id}:`, error);
      }
    }),
  );
}

// Fire-and-forget from the creation routes: renders on the serial media
// queue (single iGPU shared with the DM model) and applies the finished
// portrait to the library character plus any campaign clones. A hero made or
// seated at a table is painted in that table's look and from its language
// (issue 1237); one made in the library alone has no table to follow.
export function queueLibraryPortrait(character: LibraryCharacter, campaign?: PortraitTable): void {
  if (character.sheet.portrait) {
    return;
  }
  const map = statusMap();
  const look = libraryLook(character, campaign?.id);
  void whenImagesAvailable(() => {
    map.set(character.id, "queued");
    return enqueueMediaJob(`portrait ${character.id}`, async () => {
      map.set(character.id, "generating");
      try {
        const prompt = campaign ? await tablePortraitPrompt(look, campaign) : characterPortraitPrompt(look);
        const settings = configuredDefaultStorySettings();
        const image = await generateStoryImage(settings, {
          prompt,
          mode: "fast",
          aspect: "square",
        });
        const copied = copyIntoUploads(image.url);
        const portrait: SheetAttachment = {
          id: copied.id,
          name: `${character.name} portrait`,
          type: "image/png",
          url: copied.url,
        };
        if (!updateCharacterPortrait(character.userId, character.id, portrait)) {
          map.delete(character.id);
          return;
        }
        mirrorToCampaignSheets(character.id, portrait);
        map.delete(character.id);
      } catch (error) {
        map.set(character.id, "failed");
        console.error(`[portrait] generation failed for ${character.id}:`, error);
      }
    });
  });
}

// A hero's prompt in the look of the table they sit at, from its language.
async function tablePortraitPrompt(look: CharacterLook, campaign: PortraitTable): Promise<string> {
  const direction = faceDirection(campaign);
  const words = await toEnglishForImage(campaign, {
    appearance: look.appearance,
    speciesLooks: look.speciesLooks ?? "",
    backstory: look.backstory.slice(0, 200),
    look: lookToRewrite(direction),
  });
  return characterPortraitPrompt({ ...look, appearance: words.appearance, speciesLooks: words.speciesLooks, backstory: words.backstory }, lookFrom(direction, words.look), direction);
}

// ---- a workshop species' faces (issue 1375) ----

declare global {
  var __odmSpeciesPortraitStatus: Map<string, PortraitState> | undefined;
}

function speciesStatusMap(): Map<string, PortraitState> {
  globalThis.__odmSpeciesPortraitStatus ??= new Map();
  return globalThis.__odmSpeciesPortraitStatus;
}

// Where one look's painting is, or null when none is under way (finished,
// or dropped by a restart: the picture on the entry is the durable truth).
export function speciesPortraitStatus(entryId: string, look: SpeciesLook): PortraitState | null {
  return speciesStatusMap().get(`${entryId}:${look}`) ?? null;
}

// What a species' face is painted from: its name, the published people it
// was copied from, its size, and its author's words for its looks, or the
// start of its description when they wrote none.
export function speciesSubject(entry: { name: string; data: Record<string, unknown> }, look: SpeciesLook): SpeciesSubject {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  // The description stands in only when no looks were written, and only its
  // start: it is lore as often as looks, and a CLIP encoder drops the rest.
  const described = text(entry.data.desc).slice(0, 300);
  return {
    look,
    name: entry.name,
    kin: idWords(text(entry.data.parentRace)),
    size: text(entry.data.size),
    appearance: text(entry.data.appearance) || described,
  };
}

// One look of a workshop species painted on the serial media queue and set
// on the entry when it lands, beside whatever its author changed meanwhile.
// Painted from the workshop it was asked from, in that workshop's look and
// from its language; asked from no workshop, in the plain portrait look a
// library hero gets.
export function queueSpeciesPortrait(userId: string, entryId: string, look: SpeciesLook, campaign?: PortraitTable): void {
  const map = speciesStatusMap();
  const key = `${entryId}:${look}`;
  void whenImagesAvailable(() => {
    map.set(key, "queued");
    return enqueueMediaJob(`species portrait ${key}`, async () => {
      map.set(key, "generating");
      try {
        const entry = getHomebrew(userId, entryId);
        if (!entry || entry.kind !== "race") {
          map.delete(key);
          return;
        }
        const subject = speciesSubject(entry, look);
        let prompt = speciesPortraitPrompt(subject);
        if (campaign) {
          const direction = faceDirection(campaign);
          const words = await toEnglishForImage(campaign, { appearance: subject.appearance, look: lookToRewrite(direction) });
          prompt = speciesPortraitPrompt({ ...subject, appearance: words.appearance }, lookFrom(direction, words.look), direction);
        }
        const image = await generateStoryImage(configuredDefaultStorySettings(), { prompt, mode: "fast", aspect: "square" });
        const copied = copyIntoUploads(image.url);
        setSpeciesPicture(userId, entryId, look, copied.url);
        map.delete(key);
      } catch (error) {
        map.set(key, "failed");
        console.error(`[portrait] species generation failed for ${key}:`, error);
      }
    });
  });
}

// Every render above is a promise the UI makes on the creator's behalf ("a
// portrait is painted after you save"). On a host with no image backend the
// promise is never made: nothing is queued, no status is recorded, and the
// sheet simply keeps its icon until the owner uploads a picture. This is what
// keeps a no-AI server from showing "portrait failed" on every new character.
// Exported so the campaign cover render makes the same promise the same way.
export async function whenImagesAvailable(start: () => Promise<unknown> | void): Promise<void> {
  if (!(await imagesAvailable())) {
    return;
  }
  await start();
}
