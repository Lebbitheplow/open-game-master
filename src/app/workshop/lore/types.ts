import type { LoreStyle, LoreVisibility, WorldLoreCategory } from "@/lib/dm/world-lore-logic";
import type { LorePriority } from "@/lib/dm/lore-keys-logic";

// What the lore panel shows of an entry, and the words it uses for the
// categories. Shared by the campaign's list and the workshop's rows so both
// name a faction a faction.

export type LoreEntryView = {
  id: string;
  category: WorldLoreCategory;
  title: string;
  body: string;
  tags: string[];
  pinned: boolean;
  visibility: LoreVisibility;
  imagePath: string;
  audience?: string[] | null;
  // The characters it is kept to, for a WorldForge secret told to some of
  // the party (src/lib/dm/world-lore-logic.ts WorldLoreEntry).
  toldTo?: string[];
  attachmentPath?: string;
  style?: LoreStyle;
  // How the title is said, where its WorldForge entry says
  // (src/lib/worldforge/say.ts). Every reader of the entry is sent it.
  say?: string;
  // The story's seat only (src/lib/dm/lore-keys-logic.ts).
  aliases?: string[];
  priority?: LorePriority;
  updatedAt?: string;
  // The story's seat only: the body as a player who reads none of its
  // passages in a language is sent it, where the page has one a dictionary
  // can write (src/lib/language/table-dictionaries.ts).
  playerBody?: string;
  // And as this seat reads it: every word, and how each passage looks.
  writtenBody?: string;
  // At a table, the totals already kept for the [[dice]] in the body, by
  // which die it is (src/lib/db/inline-rolls.ts); absent in a workshop,
  // where a tap only tries the roll.
  rolled?: Record<number, number>;
};

export type LoreDraft = {
  category: WorldLoreCategory;
  title: string;
  body: string;
  tags: string;
  visibility: LoreVisibility;
  imagePath: string;
  audience: string[] | null;
  // Kept to some characters by its secret: who reads it is not this form's.
  told?: boolean;
  attachmentPath: string;
  style: LoreStyle;
  aliases: string[];
  priority: LorePriority;
};

export function blankLoreDraft(): LoreDraft {
  return { category: "geography", title: "", body: "", tags: "", visibility: "party", imagePath: "", audience: null, attachmentPath: "", style: "plain", aliases: [], priority: "normal" };
}

export function draftFromEntry(entry: LoreEntryView): LoreDraft {
  return {
    category: entry.category,
    title: entry.title,
    body: entry.body,
    tags: entry.tags.join(", "),
    visibility: entry.visibility,
    imagePath: entry.imagePath,
    audience: entry.toldTo ? null : (entry.audience ?? null),
    ...(entry.toldTo ? { told: true } : {}),
    attachmentPath: entry.attachmentPath ?? "",
    style: entry.style ?? "plain",
    aliases: entry.aliases ?? [],
    priority: entry.priority ?? "normal",
  };
}

// An earlier save (src/lib/db/record-versions.ts loreVersionData) as the
// form's draft. Its other names are not part of a version: WorldForge keeps
// them, so the ones the entry has now stay.
export function draftFromVersion(data: Record<string, unknown>, current: LoreDraft): LoreDraft {
  const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
  return {
    ...current,
    category: (text(data.category, current.category) as LoreDraft["category"]) || current.category,
    title: text(data.title, current.title),
    body: text(data.body, current.body),
    tags: Array.isArray(data.tags) ? data.tags.filter((tag): tag is string => typeof tag === "string").join(", ") : current.tags,
    visibility: data.visibility === "dm" ? "dm" : "party",
    imagePath: text(data.imagePath, ""),
    audience: Array.isArray(data.audience) ? data.audience.filter((id): id is string => typeof id === "string") : null,
    attachmentPath: text(data.attachmentPath, ""),
    style: data.style === "parchment" || data.style === "notice" ? data.style : "plain",
    priority: data.priority === "keep" || data.priority === "spare" ? data.priority : "normal",
  };
}

export const CATEGORY_LABELS: Record<WorldLoreCategory, string> = {
  geography: "Geography",
  factions: "Factions",
  history: "History",
  magic: "Magic",
  culture: "Culture",
  religion: "Religion",
  other: "Other",
};
