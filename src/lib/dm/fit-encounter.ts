import type { Campaign } from "@/lib/db/campaigns";
import { adjustDraft, normalizeRecipe, originOf, variantName } from "@/lib/bestiary/origin-logic";
import { createHomebrewMonster, listHomebrewMonsters } from "@/lib/bestiary/homebrew-monsters";
import { rosterLabel } from "@/lib/bestiary";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { draftFromStats } from "@/lib/bestiary/monster-draft";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { tableAuthors } from "@/lib/db/homebrew";
import { insertEncounterTemplate, type EncounterTemplate } from "@/lib/db/encounter-templates";
import { resolveEnemyRequests } from "@/lib/dm/encounter-spawn";
import { fightLine, normalizeTemplateExtras, rosterSize, TEMPLATE_NAME_MAX, type TemplateEnemy, type TemplateOverride } from "@/lib/dm/encounter-template-logic";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { textKey } from "@/lib/language/text-logic";
import { storedRace } from "@/lib/npc-race";
import { fitFight, remapExtras, remapSlots, type FitLine, type FitPlan, type FitWant } from "@/lib/workshop/fit-fight-logic";

// "Fit to a party" on a prepared fight: the roster read as the fight itself
// would read it, the plan worked out (src/lib/workshop/fit-fight-logic.ts),
// and, when it is kept, a copy of the fight with the creatures it needs. A
// creature whose rating moves becomes one of the author's own, adjusted from
// the original (src/lib/bestiary/adjust-logic.ts); fitting again to the same
// rating uses the one already made.

type Read = {
  row: TemplateEnemy;
  line: FitLine;
  name: string;
  stats: EnemyStats;
  slug: string;
  // An invented foe's rating is a word in its line, with no block to adjust.
  invented: boolean;
};

export type FitProposal = {
  plan: FitPlan;
  rows: Array<{ name: string; count: number; was: number; cr: string; wasCr: string }>;
};

const CR_WORD = /\bcr\s*[:=]?\s*(?:\d{1,2}\s*\/\s*\d{1,2}|\d{1,2}(?:\.\d+)?)/i;

function readRoster(campaign: Campaign, enemies: TemplateEnemy[]): Read[] | { error: string } {
  const authors = spellAuthorsFor(campaign);
  const reads: Read[] = [];
  for (const row of enemies) {
    const request = fightLine(row, (words) => Boolean(storedRace(words)));
    const outcome = resolveEnemyRequests(campaign.gameSettings, [{ ...request, count: 1 }], authors, campaign.id);
    if (!("resolved" in outcome) || !outcome.resolved.length) {
      return { error: `Nothing here is called "${row.monster}", so this fight cannot be measured.` };
    }
    const found = outcome.resolved[0];
    const invented = request.cr !== undefined;
    const dressed = Boolean(request.name || request.mount || request.race || request.gender);
    const person = Boolean(found.sheetFoe || found.fitted) || found.slug === "sheet";
    reads.push({
      row,
      name: found.name,
      stats: found.stats,
      slug: found.slug,
      invented,
      line: { cr: found.stats.cr, count: row.count, scales: !person && !dressed, fixed: person },
    });
  }
  return reads;
}

export function proposeFit(campaign: Campaign, template: Pick<EncounterTemplate, "enemies">, levels: number[], want: FitWant): FitProposal | { error: string } {
  const reads = readRoster(campaign, template.enemies);
  if ("error" in reads) return reads;
  const plan = fitFight(reads.map((read) => read.line), levels, want);
  if (!plan) return { error: "This fight has no roster that can be fitted." };
  return {
    plan,
    rows: reads.map((read, index) => ({
      name: read.name,
      count: plan.lines[index].count,
      was: read.row.count,
      cr: crLabel(plan.lines[index].cr),
      wasCr: crLabel(read.line.cr),
    })),
  };
}

// The author's own creature for a rating: the one fitted to it before, or a
// new one.
function creatureAt(campaign: Campaign, userId: string, read: Read, cr: number): string {
  const mine = listHomebrewMonsters(userId);
  const made = mine.find((monster) => monster.origin?.slug === read.slug && monster.adjust?.cr === cr && Object.keys(monster.adjust).length === 1);
  const monster =
    made ??
    (() => {
      const base = draftFromStats(read.name, read.stats);
      const origin = originOf(base, { name: read.name, slug: read.slug });
      const recipe = normalizeRecipe({ cr });
      const word = cr > read.line.cr ? "Tougher" : "Weaker";
      const taken = mine.map((entry) => entry.draft.name);
      const plain = `${word} ${read.name}`.slice(0, 68);
      const name = taken.some((entry) => textKey(entry) === textKey(plain)) ? variantName(plain, taken) : plain;
      return createHomebrewMonster(userId, { ...adjustDraft(base, origin, {}, recipe), name }, "", { origin, adjust: recipe });
    })();
  return rosterLabel(monster.slug, monster.draft.name, campaign.gameSettings, { userIds: tableAuthors(campaign.id) });
}

export function keepFit(campaign: Campaign, userId: string, template: EncounterTemplate, levels: number[], want: FitWant, name: string): EncounterTemplate | { error: string } {
  const reads = readRoster(campaign, template.enemies);
  if ("error" in reads) return reads;
  const proposal = proposeFit(campaign, template, levels, want);
  if ("error" in proposal) return proposal;
  // A creature made here is its author's, and a table fights with the ones
  // its owner and its GM wrote. Someone else who holds the prep (the lead of
  // a table the AI runs) would be left with a fight naming nothing.
  const makes = reads.some((read, index) => !read.invented && proposal.plan.lines[index].cr !== read.line.cr);
  if (makes && !tableAuthors(campaign.id).includes(userId)) {
    return { error: "This needs creatures made over, which only the owner of the table or its Game Master can add. Ask for another difficulty, or ask them." };
  }
  const enemies = reads.map((read, index): TemplateEnemy => {
    const { count, cr } = proposal.plan.lines[index];
    if (cr === read.line.cr) return { monster: read.row.monster, count };
    if (read.invented) return { monster: read.row.monster.replace(CR_WORD, `cr ${crLabel(cr)}`), count };
    return { monster: creatureAt(campaign, userId, read, cr), count };
  });
  const remap = remapSlots(template.enemies.map((row) => row.count), enemies.map((row) => row.count));
  const moved = remapExtras(template.extras, remap) as Record<string, unknown>;
  // Hit points written for a creature are not the ones of a stronger one. The
  // name and the magic items placed on it are still its own.
  const restated = new Set(
    enemies.flatMap((row, index) => {
      const start = enemies.slice(0, index).reduce((sum, entry) => sum + entry.count, 0);
      return proposal.plan.lines[index].cr === reads[index].line.cr ? [] : Array.from({ length: row.count }, (_, at) => start + at);
    }),
  );
  const overrides = (moved.overrides as TemplateOverride[]).map(({ hp, ...entry }) => (restated.has(entry.slot) || hp === undefined ? entry : { ...entry, hp }));
  // A job is given to a line by its creature's name, which is another where
  // the creature was made over.
  const jobs = (template.extras.jobs ?? []).flatMap((entry) => {
    const lines = template.enemies.flatMap((row, index) => (textKey(row.monster) === textKey(entry.monster) ? [enemies[index].monster] : []));
    return (lines.length ? lines : [entry.monster]).map((monster) => ({ ...entry, monster }));
  });
  return insertEncounterTemplate({
    campaignId: campaign.id,
    name: name.slice(0, TEMPLATE_NAME_MAX),
    enemies,
    battlefield: template.battlefield,
    map: template.map,
    notes: template.notes,
    extras: normalizeTemplateExtras({ ...moved, overrides, jobs }, rosterSize(enemies)),
    createdByUserId: userId,
  });
}
