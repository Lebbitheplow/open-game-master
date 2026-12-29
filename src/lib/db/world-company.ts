import { resolveMonster, rosterLabel } from "@/lib/bestiary/index";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import { tableAuthors } from "@/lib/db/homebrew";
import { jobFromStats, type CompanyUnit } from "@/lib/workshop/company-logic";
import type { CompanyJob, CompanyRow, CompanySize } from "@/lib/worldforge/company";

// A usual company read against the table's creatures (issue #1500, part 2):
// each row's creature found the way a fight finds it, so a row is good
// exactly when the creature can be fielded here. The rules are in
// src/lib/worldforge/company.ts and src/lib/workshop/company-logic.ts.

export type CompanyView = {
  ref: string;
  // What the creature is called and its rating ("1/2"); both "" when it
  // cannot be found (removed since, or from a book this server lacks).
  name: string;
  cr: string;
  found: boolean;
  // The job the row has, and whether the author gave it or the stat block
  // did: the editor shows the second as the picker's first choice.
  job: CompanyJob;
  authored: boolean;
  // What the stat block alone gives it, for the picker's "as its stat block
  // reads" choice.
  guess: CompanyJob;
  size: CompanySize;
};

function monsterOf(campaign: Campaign, ref: string) {
  const monster = resolveMonster(ref, campaign.gameSettings, { userIds: tableAuthors(campaign.id) });
  // A homebrew ref is that row or nothing (world-bindings.ts resolveBinding).
  return monster && (!ref.startsWith("homebrew:") || monster.slug === ref) ? monster : null;
}

export function companyView(campaignId: string, rows: readonly CompanyRow[]): CompanyView[] {
  const campaign = rows.length ? getCampaignById(campaignId) : null;
  return rows.map((row) => {
    const monster = campaign ? monsterOf(campaign, row.ref) : null;
    const guess = monster ? jobFromStats(monster.stats) : "line";
    return {
      ref: row.ref,
      name: monster ? monster.reskinName ?? monster.baseName : "",
      cr: monster ? crLabel(monster.stats.cr) : "",
      found: Boolean(monster),
      job: row.job ?? guess,
      authored: Boolean(row.job),
      guess,
      size: row.size,
    };
  });
}

// Whether a ref names a creature this table can field: what a new row must.
export function companyRefFound(campaignId: string, ref: string): boolean {
  const campaign = getCampaignById(campaignId);
  return Boolean(campaign && monsterOf(campaign, ref));
}

// The company as the fill reads it. A row whose creature is gone is left
// out, and named, so the author learns why the fight is short of it.
export function companyUnits(campaign: Campaign, rows: readonly CompanyRow[]): { units: CompanyUnit[]; missing: number } {
  const units: CompanyUnit[] = [];
  let missing = 0;
  for (const row of rows) {
    const monster = monsterOf(campaign, row.ref);
    if (!monster) {
      missing += 1;
      continue;
    }
    units.push({
      monster: rosterLabel(monster.slug, monster.reskinName ?? monster.baseName, campaign.gameSettings, { userIds: tableAuthors(campaign.id) }),
      cr: monster.stats.cr,
      job: row.job ?? jobFromStats(monster.stats),
      size: row.size,
    });
  }
  return { units, missing };
}
