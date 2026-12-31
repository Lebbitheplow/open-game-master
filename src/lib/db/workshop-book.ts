import { readFileSync } from "node:fs";
import path from "node:path";
import { campaignAppearance } from "@/lib/appearance-themes";
import { isCustomThemeChoice } from "@/lib/custom-themes/client";
import { getCampaignById } from "@/lib/db/campaigns";
import { exportWorkshopBundle, type PrivateEntry } from "@/lib/db/workshop-bundle-export";
import { resolveMonster } from "@/lib/bestiary";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { getEntryDetail } from "@/lib/content";
import { parseRoster } from "@/lib/dm/encounter-template-logic";
import { compareNames, textKey } from "@/lib/language/text-logic";
import { isUploadedImagePath } from "@/lib/uploads";
import { encodeBundleImage, MAX_BUNDLE_IMAGE_BYTES } from "@/lib/workshop/bundle";
import { privateSourceOf } from "@/lib/db/private-sources";
import { adventureBookOf } from "@/lib/book/book-logic";
import { entryCredit } from "@/lib/book/book-entry-logic";
import { bookContentsOf, type BookItem, type BookPick } from "@/lib/book/book-pick-logic";
import { statBlockOf } from "@/lib/book/book-statblock-logic";
import type { AdventureBook, BookImage, BookStatBlock } from "@/lib/book/book-model";

// A workshop read out as an adventure book (src/lib/book/book-model.ts):
// the bundle export reads every record and picture, and this adds what a
// book prints that a bundle leaves to the other server: each creature's
// whole block, and the cover.

export const BOOK_PRIVATE_REFUSAL =
  "This workshop was imported from a published book for your own table, so it cannot be printed as a book for others. Its words and pictures belong to the book's publisher.";

// The same, when it is not the workshop but something from the shelf: the
// author is told which, since leaving out what uses it is now a choice.
// A licence frees an entry that only lacked one. One brought in from a
// published book keeps its mark (private-sources.ts), so the licence is not
// offered there: picking it changed nothing and gave the same words again.
export function bookEntryRefusal(entries: PrivateEntry[]): string {
  const way = entries.some((entry) => entry.marked) ? "" : `, or pick its licence under "Credit and licence" in the entry if you may share it`;
  return `A book is for handing on, and it would print what you may only use yourself: ${entries.map((entry) => entry.name).join(", ")}. Leave out the parts that use it${way}.`;
}

// The visual theme the workshop is set to, or its genre's.
function workshopTheme(workshopId: string): string {
  const settings = getCampaignById(workshopId)?.gameSettings;
  return isCustomThemeChoice(settings?.appearanceTheme) ? settings.appearanceTheme : campaignAppearance(settings);
}

// A workshop's things as the dialog lists them (book-pick-logic.ts). Read
// through the export, so the list is what a book of everything would hold.
export function workshopBookContents(workshopId: string): { items: BookItem[]; theme: string } | { error: string; status: number } {
  if (privateSourceOf(workshopId)) {
    return { error: BOOK_PRIVATE_REFUSAL, status: 403 };
  }
  const exported = exportWorkshopBundle(workshopId, { name: "Contents", blurb: "contents", inspiredBy: "contents", shelf: "used" }, { images: false });
  return "error" in exported ? { error: exported.error, status: 400 } : { items: bookContentsOf(exported.bundle, exported.ids), theme: workshopTheme(workshopId) };
}

// The manifest of a quick book: the workshop's own title and description.
// "Inspired by" is a declaration only the author can make (DmSharePanel), so
// it is never guessed: the export needs a word there, and the book is marked
// as saying nothing instead.
function quickManifest(campaign: { title: string; description: string }): Record<string, unknown> {
  const line = campaign.description.trim().split("\n")[0].trim();
  return { name: campaign.title.trim().slice(0, 70) || "Workshop", blurb: line.slice(0, 200) || "-", inspiredBy: "-" };
}

export type BookResult = { book: AdventureBook; skippedImages: number; theme: string } | { error: string; status: number };

function imageAt(relPath: unknown): BookImage {
  if (!isUploadedImagePath(relPath)) return "";
  try {
    const bytes = readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", relPath));
    return bytes.length <= MAX_BUNDLE_IMAGE_BYTES ? encodeBundleImage(relPath, bytes) : "";
  } catch {
    return "";
  }
}

// `quick`: the whole workshop with nothing filled in, under its own title.
export function workshopBook(workshopId: string, asked: unknown, only: BookPick | null = null, quick = false): BookResult {
  const campaign = getCampaignById(workshopId);
  if (!campaign) {
    return { error: "That workshop does not exist.", status: 404 };
  }
  const manifestInput = quick ? quickManifest(campaign) : asked;
  // The shelf a book prints is what the adventure uses: a stranger's copy
  // has no use for the GM's other homebrew.
  const manifest = manifestInput && typeof manifestInput === "object" ? { ...manifestInput, shelf: "used" } : manifestInput;
  const exported = exportWorkshopBundle(workshopId, manifest, { only });
  if ("error" in exported) {
    return { error: exported.error, status: 400 };
  }
  const { bundle } = exported;
  // A book is for handing on, like a world pack, so a workshop from a
  // published book, or one taking a book's creature or item from the shelf,
  // is refused the same way (workshop-bundle-export.ts workshopPrivateSource).
  if (bundle.privateSource) {
    return { error: privateSourceOf(workshopId) ? BOOK_PRIVATE_REFUSAL : bookEntryRefusal(exported.privateEntries), status: 403 };
  }
  const owner = { userId: campaign.ownerUserId };

  // Every creature the book names, once: the hand-built ones from the shelf
  // the bundle carries, then whatever the fights and the Cast name.
  const blocks = new Map<string, { block: BookStatBlock; xp: number }>();
  const byRef = new Map<string, { name: string; xp: number; cr: number }>();
  const keep = (ref: string, name: string, stats: EnemyStats, hitDice?: string, words: Pick<BookStatBlock, "lore" | "credit"> = {}) => {
    const key = textKey(name);
    if (!blocks.has(key)) {
      blocks.set(key, { block: { ...statBlockOf(name, stats, { hitDice }), ...words }, xp: stats.xp });
    }
    byRef.set(textKey(ref), { name: blocks.get(key)!.block.name, xp: stats.xp, cr: stats.cr });
  };
  for (const monster of bundle.monsters) {
    const stats = monster.stats as EnemyStats | null;
    if (stats && typeof stats.ac === "number" && typeof stats.maxHp === "number") {
      keep(monster.name, monster.name, { ...stats, traits: stats.traits ?? [], attacks: stats.attacks ?? [] }, undefined, { lore: monster.desc, credit: entryCredit(monster.name, { provenance: monster.provenance }) });
    }
  }
  const refs = [
    ...bundle.encounters.flatMap((encounter) => parseRoster(encounter.enemies).map((row) => row.monster)),
    ...bundle.npcs.map((npc) => npc.statBlock).filter(Boolean),
  ];
  for (const ref of refs) {
    if (byRef.has(textKey(ref))) continue;
    const resolved = resolveMonster(ref, campaign.gameSettings, owner);
    if (!resolved) continue;
    const row = getEntryDetail("monsters", resolved.slug);
    const hitDice = typeof row?.data?.hit_dice === "string" ? row.data.hit_dice : undefined;
    keep(ref, resolved.reskinName ?? resolved.baseName, resolved.stats, hitDice);
  }
  const creatures = [...blocks.values()].map((entry) => entry.block).sort((a, b) => compareNames(a.name, b.name));

  // The cover the workshop has, else the first picture that would make one.
  const cover =
    imageAt(campaign.cover?.url) ||
    bundle.overworld?.backdrop ||
    bundle.lore.find((entry) => entry.image)?.image ||
    bundle.maps.find((map) => map.backdrop)?.backdrop ||
    "";
  const pregenPortraits = bundle.pregens.map((pregen) => imageAt((pregen.sheet as { portrait?: { url?: unknown } | null }).portrait?.url));

  const book = adventureBookOf(bundle, {
    cover,
    creatures,
    creatureOf: (ref) => byRef.get(textKey(ref)) ?? null,
    pregenPortraits,
    mapSeedKeys: exported.ids.maps,
    creditOf: (entry) => entryCredit(entry.name, entry.data as Record<string, unknown>),
  });
  const uncredited = { blurb: book.blurb === "-" ? "" : book.blurb, version: "", inspiredBy: "", uncredited: true };
  return { book: quick ? { ...book, ...uncredited } : book, skippedImages: exported.skippedImages, theme: workshopTheme(workshopId) };
}
