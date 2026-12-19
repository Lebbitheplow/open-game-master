import type { Campaign } from "@/lib/db/campaigns";
import type { Npc } from "@/lib/db/npcs";
import { resolveMonster } from "@/lib/bestiary";
import { normalizeCreatureType } from "@/lib/bestiary/creature-type";
import { tableAuthors } from "@/lib/db/homebrew";

// The creature an NPC is, by the name a creature-keyed rule reads
// (src/lib/srd/roll-keys.ts creatureFits), for the checks the server rolls
// against them itself: a haggle with a shop's keeper, a social check, a
// relationship beat's charm. Those calls name no `creature`, so a Glazed
// Blade's "advantage on Charisma (Persuasion) checks made to interact with
// humanoids and fey" never rode a haggle with a human shopkeeper (issue
// #1416), nor a Belt of Dwarvenkind a dwarf's.
//
// The type their stat block gives ("dragon"), else the people the table
// recorded ("hill_dwarf", which is a humanoid and a dwarf), else a humanoid:
// the people a table talks and trades with are humanoids unless the story
// gave them a stat block that says otherwise. No NPC (a shop with no keeper
// named) is someone behind the counter all the same.
export function npcCreature(campaign: Campaign, npc: Pick<Npc, "statBlock" | "race"> | null | undefined): string {
  const block = npc?.statBlock ? resolveMonster(npc.statBlock, campaign.gameSettings, { userIds: tableAuthors(campaign.id) }) : null;
  const type = block ? normalizeCreatureType(block.stats.type) : null;
  if (type && type !== "humanoid") {
    return type;
  }
  return npc?.race || "humanoid";
}
