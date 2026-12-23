// Extra feats at the doors (issue 1542): who may bring one through, whose
// name it carries, and which of a hero's own come along to a table. The
// feat itself is given and taken back in src/lib/srd/extra-feats.ts; this
// module reads the catalog and the seats for it.
import { classGrantsFor, featFactsFor, legalityAuthors, spellFactsFor, type ContextInput } from "@/lib/characters/catalog";
import { capsFor, type Campaign } from "@/lib/db/campaigns";
import { subclassExtrasFor } from "@/lib/db/subclass-extras";
import { getUserById } from "@/lib/db/users";
import { hydrateHomebrewGear, tableAuthors } from "@/lib/db/homebrew";
import { deriveAc } from "@/lib/srd";
import type { CharacterSheet, CreateSheetInput, ExtraFeat, FullPatchSheetInput } from "@/lib/schemas/sheet";
import {
  changeExtraFeats,
  giftPatch,
  plainExtra,
  seatedExtras,
  withExtraFeats,
  withoutExtraFeats,
  writeFeatList,
  type ExtraFeatContext,
  type GiftChange,
  type GiftPicks,
  type Giver,
} from "@/lib/srd/extra-feats";

// The catalog a feat's pieces are read from: the table's authors, or the
// owner's own shelf in the library.
export function extraFeatContextFor(authors: string[]): ExtraFeatContext {
  return {
    classOf: (classId) => classGrantsFor(classId, authors),
    featOf: (name) => featFactsFor(name, authors),
    spellOf: (name) => spellFactsFor(name, authors),
    subclassExtras: subclassExtrasFor(authors),
  };
}

export const giverName = (userId: string): string => (getUserById(userId)?.username ?? "").slice(0, 60);

type DoorInput = Omit<ContextInput, "sheet"> & { sheet: CreateSheetInput };

export type AtDoor = {
  // The character without its extras, which is what the rules judge.
  sheet: CreateSheetInput;
  baseline: ContextInput["baseline"];
  // The extras to give it once it has passed.
  extras: ExtraFeat[];
  mode: GiftPicks;
  problems: string[];
};

// What a door does with extra feats. Nothing a request says about who gave
// one, or what it added, is believed: an edit keeps the extras the stored
// character has, whatever it sends (they are given and taken back by their
// own routes); a new character's are its maker's; a file's are its new
// owner's.
export function extrasAtDoor(input: DoorInput): AtDoor {
  const { door, level, sheet, baseline } = input;
  const context = extraFeatContextFor(legalityAuthors(input));
  const stored = baseline ? withoutExtraFeats(baseline.sheet, baseline.level, context) : null;
  const bareBaseline = baseline && stored ? { ...baseline, sheet: stored.sheet } : baseline;
  const base = { baseline: bareBaseline, problems: [] as string[] };

  if (door === "library" && baseline && stored) {
    // A builder that knows extra feats sends the character without them, and
    // says so by sending the field. One from before it sends the scores and
    // training with everything they added still in, which comes off here.
    const bare = sheet.extraFeats ? { ...sheet, extraFeats: undefined } : withoutExtraFeats({ ...sheet, extraFeats: baseline.sheet.extraFeats }, level, context).sheet;
    return { ...base, sheet: bare, extras: stored.extras, mode: "lenient" };
  }
  if (!sheet.extraFeats?.length) {
    return { ...base, sheet: sheet.extraFeats ? { ...sheet, extraFeats: undefined } : sheet, extras: [], mode: "strict" };
  }
  if (door === "stored") {
    const { sheet: bare, extras } = withoutExtraFeats(sheet, level, context);
    return { ...base, sheet: bare, extras, mode: "lenient" };
  }
  const owned = (entry: ExtraFeat): ExtraFeat => {
    const plain = plainExtra(entry);
    delete plain.campaignId;
    delete plain.allowedAt;
    return { ...plain, by: giverName(input.userId) };
  };
  if (door === "import") {
    const { sheet: bare, extras } = withoutExtraFeats(sheet, level, context);
    return { ...base, sheet: bare, extras: extras.map(owned), mode: "waits" };
  }
  const bare = { ...sheet, extraFeats: undefined };
  if (door === "table" && input.campaign && !steers(input.campaign as Campaign, input.userId)) {
    return {
      ...base,
      sheet: bare,
      extras: [],
      mode: "strict",
      problems: ["A feat beyond what the level earned is a gift from whoever runs the story; ask them to give it once you are seated."],
    };
  }
  return { ...base, sheet: bare, extras: door === "engine" ? [] : sheet.extraFeats.map(owned), mode: "strict" };
}

// The armor class a library sheet shows, where an extra feat moved a score or
// a training it reads. A table derives its own on every write; a library
// keeps the number its builder sent, which knew nothing of the gift.
export function armorClassOnShelf<T extends CreateSheetInput>(sheet: T, level: number, userId: string): T {
  if (sheet.acOverride !== false) {
    return sheet;
  }
  const classes = (sheet.classes ?? []).length > 1 ? sheet.classes : undefined;
  return { ...sheet, ac: deriveAc({ ...sheet, level, classes, equipment: hydrateHomebrewGear(userId, sheet.equipment) }) };
}

export const steers = (campaign: Campaign, userId: string): boolean => capsFor(campaign, userId).steersStory;

// A library character's extras as it sits down at a table, on a sheet its
// door has passed. `ownerId` is whose library it is: a pregen the GM offers
// brings what the GM gave it, whoever plays it. `held` is what the seat it
// replaces had decided.
export function seatExtraFeats(
  sheet: CreateSheetInput,
  level: number,
  seat: { campaign: Campaign; authors: string[]; ownerId: string; userId: string; held?: readonly ExtraFeat[] | null },
): CreateSheetInput {
  if (!sheet.extraFeats?.length && !seat.held?.length) {
    return sheet;
  }
  const context = extraFeatContextFor(seat.authors);
  const { sheet: bare, extras } = withoutExtraFeats(sheet, level, context);
  const ownStory = steers(seat.campaign, seat.ownerId);
  const brought =
    seat.ownerId === seat.userId
      ? extras
      : // The GM's own pregen: at this table its extras are the GM's gifts.
        extras.map((entry) => (ownStory ? { ...entry, campaignId: seat.campaign.id } : entry));
  const entries = seatedExtras(brought, { campaignId: seat.campaign.id, ownStory, held: seat.held });
  const given = withExtraFeats(bare, level, entries, context, "lenient");
  if (given.ok) {
    return given.sheet;
  }
  // Lenient giving refuses one thing: a feat the hero has already, earned
  // since. The extra gives way to it.
  const kept = entries.filter((entry) => entry.state || !bare.feats.some((feat) => feat === entry.feat));
  const again = withExtraFeats(bare, level, kept, context, "lenient");
  return again.ok ? again.sheet : bare;
}

// A table's sheet with a patch and the feats that change with it: the patch
// first, as whoever sent it saw the sheet, then the feats on what it makes,
// each with everything it gives or takes away. A patch that writes the feat
// list whole (an app from before extra feats, the storyteller's tool) is
// read for what it adds and drops.
export function withGifts(
  sheet: CharacterSheet,
  patch: FullPatchSheetInput,
  change: GiftChange | undefined,
  giver: Giver & { campaignId: string },
): { ok: true; patch: FullPatchSheetInput } | { ok: false; problems: string[] } {
  if (!patch.feats && !change) {
    return { ok: true, patch };
  }
  const { feats, ...rest } = patch;
  const base = { ...sheet, ...rest } as CharacterSheet;
  const context = extraFeatContextFor(tableAuthors(giver.campaignId));
  const listed = feats ? writeFeatList(base, base.level, feats, giver, context) : base;
  const changed = change ? changeExtraFeats(listed, base.level, change, giver, context) : { ok: true as const, sheet: listed };
  return changed.ok ? { ok: true, patch: { ...rest, ...giftPatch(base, changed.sheet) } } : changed;
}
