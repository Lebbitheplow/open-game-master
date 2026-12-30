import type { Faction } from "@/lib/dm/faction-logic";
import { favourOf, nextRank, topRank, type FactionRank } from "@/lib/dm/faction-ranks-logic";
import type { PartyState } from "@/lib/dm/party-logic";

// A faction as the Factions panel reads it (src/app/api/campaigns/
// [campaignId]/factions/route.ts). Everyone reads the table's view: the
// stance, the standing and a faction's ranks with what each pays. The goal, power, a
// rank's hook and what the faction values are the GM's: a hook is prep, and
// a player who reads the values plays to the ladder instead of the world.
// Of its members a player reads those the party has met or heard named, as
// the Cast and the Codex decide it (src/lib/dm/cast-logic.ts): a spy in the
// court, or someone who changed sides out of sight, is not named by the list.

type Member = { id: string; name: string; portraitUrl: string; factionId: string; metAt: string; heardAt: string };
type Sheet = { id: string; name: string };

export type RankView = Omit<FactionRank, "hook"> & { hook?: string };

function rankView(rank: FactionRank, dm: boolean): RankView {
  return dm ? rank : (Object.fromEntries(Object.entries(rank).filter(([key]) => key !== "hook")) as RankView);
}

// What a player reads of a god (the ranks it lays, what it thinks of whom)
// is their own character's part of it: the rank held and the next one up, so
// the ladder is climbed and not read ahead, and nothing at all while the god
// has no tie to them. The rest of the table is told whom each character
// worships. `mine`: the characters the reader plays.
export function factionView(faction: Faction, context: { party: PartyState; npcs: Member[]; sheets: Sheet[]; dm: boolean; mine?: ReadonlySet<string> }) {
  const { party, dm } = context;
  const standing = party.reputation[faction.id] ?? 0;
  const members = context.npcs.filter((npc) => npc.factionId === faction.id && (dm || npc.metAt || npc.heardAt)).map((npc) => ({ id: npc.id, name: npc.name, portraitUrl: npc.portraitUrl }));
  const deity = faction.kind === "deity";
  // A god's favour, worshipper by worshipper: the ones who name it as
  // patron, and anyone else whose favour with it has moved.
  const worshippers = deity
    ? context.sheets
        .filter((sheet) => dm || context.mine?.has(sheet.id))
        .filter((sheet) => party.patrons[sheet.id] === faction.id || favourOf(party.favour, sheet.id, faction.id) !== 0)
        .map((sheet) => {
          const favour = favourOf(party.favour, sheet.id, faction.id);
          return {
            id: sheet.id,
            name: sheet.name,
            favour,
            patron: party.patrons[sheet.id] === faction.id,
            rankId: topRank(faction.ranks, favour)?.id ?? null,
            nextRankId: nextRank(faction.ranks, favour)?.id ?? null,
          };
        })
    : [];
  const told = new Set(worshippers.flatMap((entry) => [entry.rankId, entry.nextRankId]));
  const ranks = deity && !dm ? faction.ranks.filter((rank) => told.has(rank.id)) : faction.ranks;
  const base = {
    id: faction.id,
    name: faction.name,
    blurb: faction.blurb,
    attitude: faction.attitude,
    tags: faction.tags,
    portraitPath: faction.portraitPath,
    kind: faction.kind,
    standing: deity ? 0 : standing,
    rankId: deity ? null : topRank(faction.ranks, standing)?.id ?? null,
    nextRankId: deity ? null : nextRank(faction.ranks, standing)?.id ?? null,
    ranks: ranks.map((rank) => rankView(rank, dm)),
    worshippers,
    // Who names this god as patron: open to everyone, by name alone.
    faithful: deity ? context.sheets.filter((sheet) => party.patrons[sheet.id] === faction.id).map((sheet) => ({ id: sheet.id, name: sheet.name })) : [],
    members,
  };
  // Reach goes with power: the GM's, so a group's size is in no player's answer.
  return dm ? { ...base, goal: faction.goal, power: faction.power, values: faction.values, hidden: faction.hidden, ...(faction.reach ? { reach: faction.reach } : {}) } : base;
}
