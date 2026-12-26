import { listLocations } from "@/lib/db/locations";
import { byName } from "@/lib/language/text-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { listFactions } from "@/lib/db/factions";
import { listHomebrew } from "@/lib/db/homebrew";
import { listQuests } from "@/lib/db/quests";
import { listStoryClocks } from "@/lib/db/story-clocks";
import { listRevelations, listStoryClues } from "@/lib/db/story-clues";
import { listBeats } from "@/lib/db/workshop-beats";
import { storyboardInventory } from "@/lib/db/workshop-common";
import type { StoryClock } from "@/lib/story/clocks-logic";
import {
  clueWarnings,
  revelationsOf,
  type Clue,
  type ClueTarget,
  type ClueTargetKind,
  type ClueWarning,
} from "@/lib/story/clues-logic";

// What the Clues and Clocks panels read, gathered once for the workshop's
// Storyboard and the campaign's GM panels alike, so both say the same thing
// about the same rows.

export type PickRow = { id: string; name: string; from?: string };

export type ClueTargets = Record<ClueTargetKind, PickRow[]>;

// What a clue may be found with: the people and places the board's cards
// pick from (this workshop's, then its shared workshop's), the factions, and
// the items on the author's homebrew shelf.
export function clueTargetsFor(campaign: Pick<Campaign, "id" | "ownerUserId" | "kind">): ClueTargets {
  const { inventory } = storyboardInventory(campaign);
  return {
    npc: inventory.npcs,
    location: inventory.locations,
    faction: listFactions(campaign.id).map((faction) => ({ id: faction.id, name: faction.name })),
    item: campaign.ownerUserId
      ? listHomebrew(campaign.ownerUserId, "item").map((entry) => ({ id: entry.id, name: entry.name }))
      : [],
  };
}

// A pick as the routes keep it: only a row the targets hold, with its name
// as it reads now. Anything else drops the pick and keeps the clue.
export function resolveClueTarget(targets: ClueTargets, raw: { kind: ClueTargetKind; id: string } | null | undefined): ClueTarget | null {
  if (!raw) return null;
  const found = targets[raw.kind]?.find((entry) => entry.id === raw.id);
  return found ? { kind: raw.kind, id: found.id, name: found.name } : null;
}

export type RevelationView = {
  id: string;
  title: string;
  learnedAt: string | null;
  learnedHow: string;
  clues: number;
  delivered: number;
  scenes: number;
  neededBy: string[];
  // On this board, kept from a workshop import (its arrows stayed there), or
  // a secret of the world's WorldForge, whose words are edited there.
  source: "board" | "import" | "world";
};

export type CluePayload = {
  revelations: RevelationView[];
  clues: Clue[];
  warnings: ClueWarning[];
  targets: ClueTargets;
};

export function cluePayload(campaign: Pick<Campaign, "id" | "ownerUserId" | "kind">): CluePayload {
  const clues = listStoryClues(campaign.id);
  const beats = listBeats(campaign.id);
  const checks = new Map(revelationsOf(beats, clues).map((check) => [check.revelationId, check]));
  const revelations = listRevelations(campaign.id).map((revelation): RevelationView => {
    const check = checks.get(revelation.id);
    const own = clues.filter((clue) => clue.revelationId === revelation.id);
    return {
      id: revelation.id,
      title: revelation.title,
      learnedAt: revelation.learnedAt,
      learnedHow: revelation.learnedHow,
      clues: own.length,
      delivered: own.filter((clue) => clue.deliveredAt).length,
      scenes: check?.scenes ?? 0,
      neededBy: check?.neededBy ?? [],
      source: revelation.source === "world" ? "world" : check ? "board" : "import",
    };
  });
  // The board's warnings, plus an orphan check against every revelation the
  // campaign holds: an imported clue points at a kept card, not a beat.
  const known = new Set(revelations.map((revelation) => revelation.id));
  const warnings = clueWarnings(beats, clues).filter((warning) => warning.kind !== "orphan" || !known.has(clues.find((clue) => clue.id === warning.aboutId)?.revelationId ?? ""));
  return { revelations, clues, warnings, targets: clueTargetsFor(campaign) };
}

// `place` is what a clock may change when it fills (the living world): the
// campaign's places, by name. Absent from a server before that.
export type ClockAttachOptions = { faction: PickRow[]; quest: PickRow[]; place?: PickRow[] };

export type ClockPayload = { clocks: StoryClock[]; attach: ClockAttachOptions };

// What a clock may belong to: the factions, and the quests. A workshop has
// no quest log yet, so its quests are the Storyboard's "reason to go" cards,
// which become the quests when the workshop is brought into a campaign.
export function clockAttachOptions(campaign: Pick<Campaign, "id" | "kind">): ClockAttachOptions {
  return {
    faction: listFactions(campaign.id).map((faction) => ({ id: faction.id, name: faction.name })),
    quest:
      campaign.kind === "workshop"
        ? listBeats(campaign.id)
            .filter((beat) => beat.kind === "hook")
            .map((beat) => ({ id: beat.id, name: beat.title }))
        : listQuests(campaign.id).map((quest) => ({ id: quest.id, name: quest.title })),
    place: listLocations(campaign.id)
      .map((location) => ({ id: location.id, name: location.name }))
      .sort(byName),
  };
}

export function clockPayload(campaign: Pick<Campaign, "id" | "kind">): ClockPayload {
  return { clocks: listStoryClocks(campaign.id), attach: clockAttachOptions(campaign) };
}
