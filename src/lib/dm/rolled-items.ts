// Magic items on enemies, step 2, the engine's half (issue 1500; the rule
// and its one table are src/lib/dm/rolled-items-logic.ts): the lots thrown
// as creatures are fielded, the table's catalog read, and what a creature
// is found with put on it the way an author's pick is (carried.ts
// placeCarried), so a rolled thing and a placed one are the same thing from
// then on.
import { defaultRng } from "@/lib/dice";
import { searchItems } from "@/lib/content";
import type { Campaign } from "@/lib/db/campaigns";
import { getEncounter, listEnemies } from "@/lib/db/encounters";
import { placeCarried } from "@/lib/dm/carried";
import { foeRows } from "@/lib/dm/combatant";
import { partyTier } from "@/lib/dm/hoard-logic";
import { leaderOf } from "@/lib/dm/morale-logic";
import { partyLevelsFor } from "@/lib/dm/party-budget";
import { drawItem, inHand, inPack, rolledCap, rollsAnItem, type CatalogItem } from "@/lib/dm/rolled-items-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { serverEnv } from "@/lib/server-env";

// ENEMY_ITEMS=none: nobody is found with anything, as before this rule. For
// a harness that queues its dice in the order the engine throws them, as
// ENEMY_HIT_POINTS=average and ENEMY_MORALE=steady are.
export function enemyItemsRolled(): boolean {
  return serverEnv("ENEMY_ITEMS") !== "none";
}

// Rolled silently, as a copy's hit points and its kit are (kit.ts lot):
// what a goblin has in its pouch is no roll the table makes. A lot of one
// throws nothing. Drawn straight from the dice's own generator: a table with a
// content pack has some 400 uncommon things to choose among, and an
// expression rolls no die past a d100, so the fight failed to start.
const lot = (sides: number) => (sides > 1 ? defaultRng(sides) - 1 : 0);

// The magic items this table's catalog offers, each with the rarity it
// records: the content pack's and the table's own workshop entries. Every
// page is read until the rows run out (shop-tools.ts packItemsOfKind).
const PAGE = 200;
function magicCatalog(campaign: Campaign): CatalogItem[] {
  const found: CatalogItem[] = [];
  const userIds = spellAuthorsFor(campaign);
  for (let offset = 0; offset < PAGE * 20; offset += PAGE) {
    const page = searchItems({ kind: "magic_item", limit: PAGE, offset, levelUp: campaign.gameSettings.levelUp === true, userIds });
    found.push(...page.map((item) => ({ name: item.name, slug: item.slug, rarity: item.rarity, category: item.category, source: item.source })));
    if (page.length < PAGE) {
      break;
    }
  }
  return found;
}

// Each of these creatures, new to the story's fights, may be found with one
// thing (rolled-items-logic.ts). `freshIds` in the order they were fielded,
// which is the order their lots are thrown in: for each one the rule lets
// carry anything, its chance; for one that carries, which thing. A creature
// the rule passes over throws no die. The leader is the side's as it stands
// when this is called (morale-logic.ts leaderOf): by the ratings as a fight
// opens, and the one a prepared fight named once its plan is laid.
// Returns whether anybody was given anything.
export function fieldRolledItems(campaign: Campaign, encounterId: string, freshIds: readonly string[]): boolean {
  if (!freshIds.length || !enemyItemsRolled()) {
    return false;
  }
  const encounter = getEncounter(encounterId);
  const side = encounter ? foeRows(encounter, listEnemies(encounterId)) : [];
  const leaderId = leaderOf(side.map((enemy) => ({ id: enemy.id, cr: enemy.cr, leads: enemy.leads === true })));
  const party = partyTier(partyLevelsFor(campaign).map((level) => ({ level })));
  let catalog: CatalogItem[] | null = null;
  let given = false;
  for (const id of freshIds) {
    const enemy = side.find((row) => row.id === id);
    const cap = enemy ? rolledCap({ stats: enemy.stats, leads: enemy.id === leaderId, fresh: true }, party) : null;
    if (!enemy || !cap || !rollsAnItem(cap, lot)) {
      continue;
    }
    catalog ??= magicCatalog(campaign);
    const item = drawItem(inHand(enemy.stats, cap.rarity), inPack(catalog, cap.rarity), lot);
    if (item && placeCarried(campaign, enemy, [item])) {
      given = true;
    }
  }
  return given;
}
