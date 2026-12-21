import { isAiDrafted, withAiMark } from "@/lib/agents/ai-draft-logic";
import { createHomebrew, deleteHomebrew, getHomebrew, listHomebrew, type HomebrewEntry, archiveHomebrew } from "@/lib/db/homebrew";
import { updateHomebrewCarried, type RenameCarried } from "@/lib/db/homebrew-rename";
import {
  draftFromData,
  draftToData,
  describeMonster,
  readMonster,
  type MonsterDraft,
  type MonsterReadout,
} from "@/lib/bestiary/monster-draft";
import { isPlainRecipe, type AdjustRecipe } from "@/lib/bestiary/adjust-logic";
import { normalizeOrigin, normalizeRecipe, type MonsterOrigin } from "@/lib/bestiary/origin-logic";
import { textKey } from "@/lib/language/text-logic";
import { provenanceOf, readProvenance, type Provenance } from "@/lib/provenance/provenance-logic";

// The DB rim for hand-built monsters.
//
// They live in homebrew_entries under kind "monster", which is a row that
// already existed and that the content search already returns
// (src/lib/content/index.ts). Storing them anywhere else would have meant a
// second monster table the pickers do not know about.
//
// Owned by a USER rather than by a campaign, like every other homebrew kind.
// That is the right scope: a DM who builds a monster in one workshop should
// find it in the next one without exporting anything.

export type HomebrewMonster = {
  id: string;
  slug: string;
  draft: MonsterDraft;
  desc: string;
  readout: MonsterReadout;
  summary: string;
  updatedAt: string;
  // Who saved it last, in a shared workshop (src/lib/db/workshop-coauthors.ts).
  updatedBy?: string;
  // What it was copied from, and the adjustments on it, where it has any.
  origin?: MonsterOrigin;
  adjust?: AdjustRecipe;
  // Where it came from (src/lib/provenance/provenance-logic.ts), or absent
  // for a monster saved before that was kept.
  provenance?: Provenance;
  // A model drafted it (the bestiary's "Draft a creature", or the GM's own
  // AI client over MCP).
  aiDrafted?: boolean;
};

// Where the AI-drafted mark lives on a monster's data: one key, the way a
// library character keeps its ai_drafted column, until entries carry their
// provenance, when this is the one line that changes.
const aiDraftedOf = (data: Record<string, unknown>): boolean => data.aiDrafted === true;
const aiDraftedMark = (on: boolean): Record<string, unknown> => (on ? { aiDrafted: true } : {});

// What a save says of where the monster came from. Left out, the stored one
// stays: an app older than this sends neither, and a save from it must not
// cut a copy off from its original.
// `provenance` is the mark a draft from the GM's own AI client carries
// (src/lib/agents/ai-draft-logic.ts); a later save keeps it.
export type MonsterHistory = { origin?: MonsterOrigin | null; adjust?: AdjustRecipe; provenance?: unknown };

export function historyFrom(raw: { origin?: unknown; adjust?: unknown; provenance?: unknown }): MonsterHistory {
  return {
    ...(raw.origin === undefined ? {} : { origin: normalizeOrigin(raw.origin) }),
    ...(raw.adjust === undefined ? {} : { adjust: normalizeRecipe(raw.adjust) }),
    ...(raw.provenance === undefined ? {} : { provenance: raw.provenance }),
  };
}

function historyData(history: MonsterHistory, stored: Record<string, unknown> = {}): { origin?: unknown; adjust?: unknown } {
  const origin = history.origin === undefined ? stored.origin : history.origin;
  const adjust = history.adjust === undefined ? stored.adjust : history.adjust;
  // Adjustments mean nothing without the block they are laid over.
  return origin ? { origin, ...(adjust && !isPlainRecipe(normalizeRecipe(adjust)) ? { adjust } : {}) } : {};
}

function hydrate(entry: HomebrewEntry): HomebrewMonster {
  const draft = draftFromData(entry.name, entry.data);
  const origin = normalizeOrigin(entry.data.origin);
  const provenance = provenanceOf(entry.data);
  return {
    id: entry.id,
    slug: `homebrew:${entry.id}`,
    draft,
    desc: typeof entry.data.desc === "string" ? entry.data.desc : "",
    readout: readMonster(draft),
    summary: describeMonster(draft),
    updatedAt: entry.updatedAt,
    ...(entry.updatedBy ? { updatedBy: entry.updatedBy } : {}),
    ...(origin ? { origin, adjust: normalizeRecipe(entry.data.adjust) } : {}),
    ...(provenance ? { provenance } : {}),
    ...(aiDraftedOf(entry.data) || isAiDrafted(entry.data) ? { aiDrafted: true } : {}),
  };
}

// `archived`: forgotten monsters too, for play (an NPC's stat block or a
// prepared encounter that names one still fights with it).
export function listHomebrewMonsters(userId: string, options: { archived?: boolean } = {}): HomebrewMonster[] {
  return listHomebrew(userId, "monster", { archived: options.archived ?? false }).map(hydrate);
}

export function getHomebrewMonster(userId: string, id: string): HomebrewMonster | null {
  const entry = getHomebrew(userId, id);
  return entry && entry.kind === "monster" ? hydrate(entry) : null;
}

export function createHomebrewMonster(
  userId: string,
  draft: MonsterDraft,
  desc: string,
  history: MonsterHistory = {},
  provenance: Provenance | null = null,
  marks: { aiDrafted?: boolean } = {},
): HomebrewMonster {
  return hydrate(
    createHomebrew(
      userId,
      {
        kind: "monster",
        name: draft.name,
        data: withAiMark({ ...draftToData(draft, desc), ...historyData(history), ...aiDraftedMark(marks.aiDrafted === true) }, history.provenance),
      },
      { provenance: readProvenance(provenance) },
    ),
  );
}

// A new name is carried to the NPCs, fights and roll tables of the author's
// tables that named the monster by its old one (src/lib/db/homebrew-rename.ts).
export function updateHomebrewMonster(
  userId: string,
  id: string,
  draft: MonsterDraft,
  desc: string,
  history: MonsterHistory = {},
  // The credit and a model's part as the editor sends them; left out, the
  // stored provenance stays (homebrew.ts updateHomebrew merges either way).
  provenance: Provenance | null = null,
): (HomebrewMonster & { carried: RenameCarried }) | null {
  const existing = getHomebrew(userId, id);
  if (!existing || existing.kind !== "monster") {
    return null;
  }
  const updated = updateHomebrewCarried(userId, id, {
    name: draft.name,
    // An edit keeps the mark: the creature was still drafted by a model.
    data: withAiMark({ ...draftToData(draft, desc), ...historyData(history, existing.data), ...(provenance ? { provenance } : {}), ...aiDraftedMark(aiDraftedOf(existing.data)) }, history.provenance),
  });
  return updated ? { ...hydrate(updated.entry), carried: updated.carried } : null;
}

// Forgetting a monster archives it (src/lib/db/homebrew.ts archiveHomebrew):
// it leaves the bestiary and its pickers, and an NPC or an encounter that
// already names it still fights with its block.
export function deleteHomebrewMonster(userId: string, id: string, options: { purge?: boolean } = {}): boolean {
  const existing = getHomebrew(userId, id);
  if (!existing || existing.kind !== "monster") {
    return false;
  }
  return options.purge ? deleteHomebrew(userId, id) : archiveHomebrew(userId, id);
}

// The lookup resolveMonster needs: a reference a DM typed, against the
// monsters this DM has built. Accepts the "homebrew:<id>" slug the content
// pickers hand out, or the monster's name, because the roster box in the
// encounter prep panel takes names and a DM will type the one they wrote.
export function findHomebrewMonster(userId: string, ref: string): HomebrewMonster | null {
  const trimmed = ref.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.startsWith("homebrew:")) {
    return getHomebrewMonster(userId, trimmed.slice("homebrew:".length));
  }
  const lowered = textKey(trimmed);
  return (
    listHomebrewMonsters(userId, { archived: true }).find(
      (monster) => textKey(monster.draft.name) === lowered,
    ) ?? null
  );
}

// The same lookup across whoever runs a table (src/lib/db/homebrew.ts
// tableAuthors), the first author's monster first: what a fight at that
// table resolves, whichever of its DMs prepared the monster.
export function findTableMonster(userIds: string[], ref: string): HomebrewMonster | null {
  for (const userId of [...new Set(userIds.filter(Boolean))]) {
    const found = findHomebrewMonster(userId, ref);
    if (found) {
      return found;
    }
  }
  return null;
}
