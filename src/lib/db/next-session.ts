import type { Campaign } from "@/lib/db/campaigns";
import { getDatabase, parseJson } from "@/lib/db/core";
import { listFactions } from "@/lib/db/factions";
import { listQuests } from "@/lib/db/quests";
import { listSheets } from "@/lib/db/sheets";
import { listStoryClocks } from "@/lib/db/story-clocks";
import { listRevelations, listStoryClues } from "@/lib/db/story-clues";
import { getWorldDoc, hasWorldDoc } from "@/lib/db/world-forge";
import { nextSessionOf, type NextSession, type NextSessionInput } from "@/lib/story/next-session-logic";

// The rows the Next session page is gathered from (the choosing is
// src/lib/story/next-session-logic.ts). Read-only: opening the page changes
// nothing at the table.

const RECENT_MESSAGES = 30;

function roster(enemiesJson: string): string {
  return (parseJson<unknown[]>(enemiesJson, []) ?? [])
    .map((row) => {
      const entry = (typeof row === "string" ? { monster: row } : row) as { monster?: unknown; count?: unknown } | null;
      const name = typeof entry?.monster === "string" ? entry.monster.trim() : "";
      if (!name) return "";
      const count = Math.max(1, Math.round(Number(entry?.count) || 1));
      return count > 1 ? `${count} ${name}` : name;
    })
    .filter(Boolean)
    .join(", ");
}

export function nextSessionInputFor(campaign: Campaign): NextSessionInput {
  const db = getDatabase();
  const arc = campaign.storyArc;
  const npcNames = (waypoints: Array<{ kind: string; text: string }> | undefined) =>
    (waypoints ?? []).filter((waypoint) => waypoint.kind === "npc").map((waypoint) => waypoint.text);
  const activeIndex = arc ? arc.beats.findIndex((beat) => beat.status === "active") : -1;
  const factionName = new Map(listFactions(campaign.id).map((faction) => [faction.id, faction.name]));
  const quests = listQuests(campaign.id);
  const questName = new Map(quests.map((quest) => [quest.id, quest.title]));
  const revelations = listRevelations(campaign.id);
  const clues = listStoryClues(campaign.id);
  const recent = (
    db
      .prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? ORDER BY seq DESC LIMIT ?`)
      .all(campaign.id, RECENT_MESSAGES) as Array<{ content: string }>
  )
    .map((row) => row.content)
    .join("\n");

  // Treasure the prep names: an item a clue is found with, and an item a
  // WorldForge entry stands for (its homebrew record), by name.
  const treasure: NextSessionInput["treasure"] = clues
    .filter((clue) => clue.target?.kind === "item" && !clue.deliveredAt)
    .map((clue) => ({ id: clue.target!.id, name: clue.target!.name, where: `A clue is found with it: ${clue.text}` }));
  if (hasWorldDoc(campaign.id)) {
    const refs = Object.values(getWorldDoc(campaign.id).entries)
      .flatMap((entry) => entry.bindings ?? [])
      .filter((binding) => binding.kind === "item" && binding.ref.startsWith("homebrew:") && !binding.ref.startsWith("homebrew:@"))
      .map((binding) => binding.ref.slice("homebrew:".length));
    for (const id of new Set(refs)) {
      const row = db.prepare(`SELECT name FROM homebrew_entries WHERE id = ?`).get(id) as { name: string } | undefined;
      if (row) treasure.push({ id, name: row.name, where: "Named in the world's WorldForge entries." });
    }
  }

  return {
    scene: typeof campaign.scene === "string" ? campaign.scene : "",
    activeBeat:
      arc && activeIndex >= 0
        ? { index: activeIndex + 1, text: arc.beats[activeIndex].text, cardId: arc.beats[activeIndex].cardId, npcs: npcNames(arc.beats[activeIndex].waypoints) }
        : null,
    pendingBeats: arc
      ? arc.beats
          .map((beat, index) => ({ beat, index }))
          .filter(({ beat }) => beat.status === "pending")
          .map(({ beat, index }) => ({ index: index + 1, text: beat.text, npcs: npcNames(beat.waypoints) }))
      : [],
    events: arc ? arc.events.map((event) => ({ id: event.id, name: event.name, trigger: event.trigger, status: event.status })) : [],
    clocks: listStoryClocks(campaign.id).map((clock) => ({
      id: clock.id,
      name: clock.name,
      segments: clock.segments,
      filled: clock.filled,
      fills: clock.fills,
      attachKind: clock.attachKind,
      attachName: clock.attachKind === "faction" ? factionName.get(clock.attachId) ?? "" : clock.attachKind === "quest" ? questName.get(clock.attachId) ?? "" : "",
    })),
    revelations: revelations.map((revelation) => ({ id: revelation.id, title: revelation.title, learned: Boolean(revelation.learnedAt) })),
    clues: clues.map((clue) => ({
      id: clue.id,
      revelationId: clue.revelationId,
      text: clue.text,
      with: clue.target?.name ?? "",
      delivered: Boolean(clue.deliveredAt),
    })),
    quests: quests
      .filter((quest) => quest.status !== "hidden" || quest.visibility === "dm")
      .map((quest) => ({ id: quest.id, title: quest.title, status: quest.status, objectives: quest.objectives.map((objective) => ({ text: objective.text, done: objective.done })) })),
    npcs: (
      db
        .prepare(`SELECT id, name, trait, updated_at, archived FROM npcs WHERE campaign_id = ?`)
        .all(campaign.id) as Array<{ id: string; name: string; trait: string | null; updated_at: string; archived: number }>
    ).map((row) => ({ id: row.id, name: row.name, trait: row.trait ?? "", lastSeen: row.updated_at, archived: row.archived === 1 })),
    recentText: recent,
    encounters: (
      db
        .prepare(`SELECT id, name, enemies_json, cued FROM encounter_templates WHERE campaign_id = ? ORDER BY created_at, rowid`)
        .all(campaign.id) as Array<{ id: string; name: string; enemies_json: string; cued: number }>
    ).map((row) => ({ id: row.id, name: row.name, roster: roster(row.enemies_json), cued: row.cued === 1 })),
    treasure,
    carried: listSheets(campaign.id).flatMap((sheet) => sheet.equipment.map((item) => item.name)),
  };
}

export function nextSessionFor(campaign: Campaign): NextSession {
  return nextSessionOf(nextSessionInputFor(campaign));
}
