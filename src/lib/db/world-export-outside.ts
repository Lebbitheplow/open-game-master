import { listFactions } from "@/lib/db/factions";
import { listLoreEntries } from "@/lib/db/lore";
import { countStoryClocks } from "@/lib/db/story-clocks";
import { countStoryClues } from "@/lib/db/story-clues";

// What this world holds that a WorldForge file has no place for. The file is
// the original app's format (src/lib/worldforge/format.ts): a god written to
// it comes back a god (on its type, and on the entry itself), without the
// ranks it keeps and the deeds it judges, and clocks, clues and a lore
// entry's priority are not in it at all. Nothing is invented for them there, because
// the original app would drop fields it does not know; the export says so
// instead, before the file is written, and names the bundle that carries
// them. Counts only: the dialog says how many, never which.
// `gods` is an older host's count: it wrote a god as a plain faction.
export type OutsideWorldFile = { ranks: number; values: number; gods?: number; clocks: number; clues: number; loreKeys: number };

export function outsideWorldFile(campaignId: string): OutsideWorldFile {
  const factions = listFactions(campaignId);
  return {
    ranks: factions.reduce((sum, faction) => sum + faction.ranks.length, 0),
    values: factions.filter((faction) => faction.values.honours.length || faction.values.abhors.length).length,
    clocks: countStoryClocks(campaignId),
    clues: countStoryClues(campaignId),
    // A lore entry's other names travel on its entry; "always keep" and
    // "only when named" do not.
    loreKeys: listLoreEntries(campaignId).filter((entry) => entry.priority === "keep" || entry.priority === "spare").length,
  };
}
