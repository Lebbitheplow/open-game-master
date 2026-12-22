import { listQuests } from "@/lib/db/quests";
import { copyStoryClocks } from "@/lib/db/story-clocks";
import { copyLearned, copyStoryClues, repointClues } from "@/lib/db/story-clues";
import { listBeats } from "@/lib/db/workshop-beats";
import { getWorldDoc } from "@/lib/db/world-forge";
import { originFrom, originKey } from "@/lib/worldforge/import-merge";
import { textKey } from "@/lib/language/text-logic";

// A workshop's clues and clocks arriving in a campaign, beside the board and
// the factions they belong to (src/lib/db/content-import.ts calls this once
// the rows they point at have been copied and the board compiled).
//
// Nothing here needs a control of its own on the import screen: clues are
// part of the Storyboard, so they come with it; a clue hung on a WorldForge
// secret comes with that secret, so it also arrives when only the World is
// brought in; a clock comes with what it belongs to (a faction's with that
// faction, a quest's and a threat's with the Storyboard, since that is where
// its quest and its story are).
//
// A clue keeps its revelation's card id: the import keeps every card as a
// prep card under that same id (src/lib/db/workshop-storyboard.ts), so the
// clue still points at its secret. What a clue is found with, and what a
// clock belongs to, is mapped to the campaign's copy; a pick whose row did
// not travel is dropped and the clue or clock kept.

type Resolve = (kind: "npcs" | "locations" | "factions", sourceRowId: string) => string | null;

export function importStoryPrep(input: {
  sourceId: string;
  campaignId: string;
  storyboard: boolean;
  // The WorldForge secrets that arrived with this import (arrivedSecrets).
  // Absent when the World was not brought in.
  secrets?: ReadonlyMap<string, string>;
  resolve: Resolve;
}): number {
  const { sourceId, campaignId, storyboard, resolve } = input;
  const secrets = input.secrets ?? new Map<string, string>();
  let copied = 0;
  if (storyboard || secrets.size) {
    copied += copyStoryClues(sourceId, campaignId, {
      keepState: false,
      // Without the Storyboard only a secret's own clues travel: a clue on a
      // board card would arrive pointing at a card that stayed behind.
      ...(storyboard ? {} : { only: (clue) => secrets.has(clue.revelationId) }),
      // A secret given another id here (its own was taken) takes its clues
      // along under the new one.
      revelation: (clue) => secrets.get(clue.revelationId) ?? clue.revelationId,
      target: (clue) => {
        if (!clue.target) return null;
        if (clue.target.kind === "item") return clue.target;
        const kind = clue.target.kind === "npc" ? "npcs" : clue.target.kind === "location" ? "locations" : "factions";
        const id = resolve(kind, clue.target.id);
        return id ? { ...clue.target, id } : null;
      },
    });
  }
  // A quest clock follows its "reason to go" card into the quest that card
  // became, which the board compile names after the card's title.
  const hookTitle = new Map(listBeats(sourceId).filter((beat) => beat.kind === "hook").map((beat) => [beat.id, textKey(beat.title)]));
  const questByTitle = new Map(listQuests(campaignId).map((quest) => [textKey(quest.title), quest.id]));
  copied += copyStoryClocks(
    sourceId,
    campaignId,
    (clock) => {
      if (clock.attachKind === "faction") {
        const id = resolve("factions", clock.attachId);
        return id ? { kind: "faction", id } : null;
      }
      if (clock.attachKind === "quest") {
        const id = questByTitle.get(hookTitle.get(clock.attachId) ?? "");
        return id ? { kind: "quest", id } : null;
      }
      return null;
    },
    (clock) => (clock.attachKind === "faction" ? resolve("factions", clock.attachId) !== null : storyboard),
  );
  return copied;
}

// A whole campaign or workshop copied (src/lib/db/campaign-clone.ts): every
// clue and clock comes along. A workshop's board is copied under new card
// ids, so a clue finds its secret again by the card's title; a campaign's
// kept cards keep their ids. A campaign's copy keeps what its party was
// given and learned, because a copy of a table is a copy of its story so far.
export function cloneStoryPrep(input: {
  sourceId: string;
  campaignId: string;
  workshop: boolean;
  idMap: ReadonlyMap<string, string>;
}): number {
  const { sourceId, campaignId, workshop, idMap } = input;
  const secretsAt = (id: string) => new Map(listBeats(id).filter((beat) => beat.kind === "secret").map((beat) => [textKey(beat.title), beat.id]));
  const sourceSecretTitle = new Map(listBeats(sourceId).filter((beat) => beat.kind === "secret").map((beat) => [beat.id, textKey(beat.title)]));
  const copiedSecrets = secretsAt(campaignId);
  const mapped = (kind: string, id: string) => idMap.get(`${kind}:${id}`) ?? null;
  let copied = copyStoryClues(sourceId, campaignId, {
    keepState: !workshop,
    target: (clue) => {
      if (!clue.target || clue.target.kind === "item") return clue.target;
      const kind = clue.target.kind === "npc" ? "npcs" : clue.target.kind === "location" ? "locations" : "factions";
      const id = mapped(kind, clue.target.id);
      return id ? { ...clue.target, id } : null;
    },
  });
  if (workshop) {
    // The copies were written with the source's card ids; point each at the
    // copied board's card of the same title.
    for (const [sourceCard, title] of sourceSecretTitle) {
      const copy = copiedSecrets.get(title);
      if (copy) repointClues(campaignId, sourceCard, copy);
    }
  } else {
    copyLearned(sourceId, campaignId);
  }
  const questTitle = workshop
    ? new Map(listBeats(sourceId).filter((beat) => beat.kind === "hook").map((beat) => [beat.id, textKey(beat.title)]))
    : new Map(listQuests(sourceId).map((quest) => [quest.id, textKey(quest.title)]));
  const questByTitle = workshop
    ? new Map(listBeats(campaignId).filter((beat) => beat.kind === "hook").map((beat) => [textKey(beat.title), beat.id]))
    : new Map(listQuests(campaignId).map((quest) => [textKey(quest.title), quest.id]));
  copied += copyStoryClocks(sourceId, campaignId, (clock) => {
    if (clock.attachKind === "faction") {
      const id = mapped("factions", clock.attachId);
      return id ? { kind: "faction", id } : null;
    }
    if (clock.attachKind === "quest") {
      const id = questByTitle.get(questTitle.get(clock.attachId) ?? "");
      return id ? { kind: "quest", id } : null;
    }
    return null;
  });
  return copied;
}

// The source's WorldForge secrets that the campaign's world now holds, each
// by its id there and its id here. The copy records where every row came
// from (src/lib/worldforge/import-merge.ts), and gives a row another id when
// the campaign already had one under the same, so the ids are read from that
// record rather than assumed equal.
export function arrivedSecrets(sourceId: string, campaignId: string): Map<string, string> {
  const out = new Map<string, string>();
  const doc = getWorldDoc(campaignId);
  const from = new Map(getWorldDoc(sourceId).secrets.map((secret) => [originFrom(`campaign:${sourceId}`, "secrets", secret.id), secret.id]));
  for (const secret of doc.secrets) {
    const there = from.get(doc.origins?.[originKey("secrets", secret.id)]?.from ?? "");
    if (there) out.set(there, secret.id);
  }
  return out;
}
