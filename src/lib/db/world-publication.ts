// Which lore rows WorldForge holds back from players: those whose world
// entry is not canon yet (draft, alternate, retired). Canon and visibility
// stay separate decisions. Visibility is the author's choice of audience
// (the table, or the DM alone); canon is whether the entry is settled. A
// player reads an entry only when both allow it, so a draft never reaches the
// table and a deliberately private canon entry stays private
// (worldforge-workshop-integration-audit WF-01).
//
// Read straight from the world document rather than through world-forge.ts,
// which itself reads the lore module.
import { getDatabase, parseJson } from "@/lib/db/core";
import { parseRef, readDoc, type Canon } from "@/lib/worldforge/model";
import { secretToldTo } from "@/lib/worldforge/secret-reach";

// How a world's document has its lore rows stand, read once for both
// answers:
//   - `held`: the rows held back, each with the state that holds it back,
//     for the paths that hand lore to a model: they follow the canon policy
//     (src/lib/worldforge/canon.ts, WF-14), so a draft is marked, an
//     alternate marked as another telling, and a retired entry left out;
//   - `told`: the rows a secret was told in to some of the party's
//     characters, each with those characters (sheet ids). The secret is the
//     one record of who was told (Secret.toldTo), so the entry opens to the
//     table the moment the secret reads as the party's: "Tell the rest",
//     the secret's own switch, or a mark of play (story_learned, which a
//     rewind takes back and the limit with it).
export type LoreStanding = { held: Map<string, Exclude<Canon, "canon">>; told: Map<string, string[]> };

export function loreStanding(campaignId: string): LoreStanding {
  const row = getDatabase().prepare(`SELECT doc_json FROM world_forge WHERE campaign_id = ?`).get(campaignId) as
    | { doc_json: string }
    | undefined;
  const held: LoreStanding["held"] = new Map();
  const told: LoreStanding["told"] = new Map();
  if (!row) {
    return { held, told };
  }
  const doc = readDoc(parseJson<unknown>(row.doc_json, {}));
  for (const [ref, entry] of Object.entries(doc.entries)) {
    const parsed = parseRef(ref);
    if (parsed?.shelf === "lore" && entry.canon !== "canon") {
      held.set(parsed.id, entry.canon);
    }
  }
  const some = doc.secrets.filter((secret) => secret.revealedAs && secretToldTo(secret).length);
  if (some.length) {
    const marked = new Set(
      (getDatabase().prepare(`SELECT revelation_id FROM story_learned WHERE campaign_id = ?`).all(campaignId) as Array<{ revelation_id: string }>).map((mark) => mark.revelation_id),
    );
    for (const secret of some) {
      const entry = parseRef(secret.revealedAs);
      if (entry?.shelf === "lore" && !marked.has(secret.id)) {
        told.set(entry.id, secretToldTo(secret));
      }
    }
  }
  return { held, told };
}

