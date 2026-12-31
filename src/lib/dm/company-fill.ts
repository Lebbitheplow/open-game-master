import type { Campaign } from "@/lib/db/campaigns";
import { getFaction } from "@/lib/db/factions";
import { getLoreEntry } from "@/lib/db/lore";
import { companyUnits } from "@/lib/db/world-company";
import { getWorldDoc, hasWorldDoc } from "@/lib/db/world-forge";
import type { TemplateEnemy, TemplateJob } from "@/lib/dm/encounter-template-logic";
import { partyLevelsFor } from "@/lib/dm/party-budget";
import { fillFromCompany } from "@/lib/workshop/company-logic";
import type { FitWant } from "@/lib/workshop/fit-fight-logic";
import { companyLeadWaysOf, companyOf, companyTacticsOf, keepsCompany } from "@/lib/worldforge/company";
import { readFightSource, type FightSource } from "@/lib/dm/fight-prep-logic";
import { parseRef } from "@/lib/worldforge/model";
import { servesChain } from "@/lib/worldforge/group-ties";
import { cultureOfLine } from "@/lib/worldforge/culture-ties";
import { nearestLeadWays } from "@/lib/dm/lead-ways-logic";
import { byName } from "@/lib/language/text-logic";

// "Fill from faction" on a prepared fight (issue #1500, part 2): the
// factions and cultures of this table that list a usual company, and one of
// them turned into a roster for the party the fight's own readout measures
// against. The rules are in src/lib/workshop/company-logic.ts; nothing here
// is written, the form keeps the roster.

export type CompanySource = { ref: string; name: string; kind: "faction" | "culture" };

// The row behind an entry that may keep a company, or null: a god, a lore
// entry filed elsewhere, or a row of another table.
function sourceOf(campaignId: string, ref: string): CompanySource | null {
  const parsed = parseRef(ref);
  if (parsed?.shelf === "faction") {
    const faction = getFaction(parsed.id);
    return faction && faction.campaignId === campaignId && keepsCompany("faction", { deity: faction.kind === "deity" }) ? { ref, name: faction.name, kind: "faction" } : null;
  }
  if (parsed?.shelf === "lore") {
    const lore = getLoreEntry(parsed.id);
    return lore && lore.campaignId === campaignId && keepsCompany("lore", { category: lore.category }) ? { ref, name: lore.title, kind: "culture" } : null;
  }
  return null;
}

// Whose fight a prepared fight says it is (its plan's `source`), with how
// they fight: null when the ref names no faction or culture of this table
// any more, or one that says nothing of how it fights or is led.
export function fightSource(campaignId: string, ref: string): FightSource | null {
  if (!ref || !hasWorldDoc(campaignId)) return null;
  const source = sourceOf(campaignId, ref);
  if (!source) return null;
  // A group's own word first, then that of the groups it serves, nearest
  // first (the factions design, step 1: "Fighting style is inherited, and a
  // group's own always wins"), one fact at a time: the text of how they
  // fight, and each of the three answers on how they are led. A hidden tie
  // passes it down as a known one does: nobody is shown where it came from,
  // and the line the storyteller reads still names the fight's own group.
  // A god in the chain keeps no style and gives none; the chain goes on
  // through it. A culture serves nobody.
  // Last, the culture (step 5: "then the faction, then the culture"): the
  // first culture of the nearest group in that line that names one. A fight
  // that names a culture as its own reads that culture, as it always has.
  const doc = getWorldDoc(campaignId);
  const nameOf = (other: string) => sourceOf(campaignId, other)?.name ?? getFaction(parseRef(other)?.id ?? "")?.name ?? other;
  // A link to a group deleted since stays in the document until the world is
  // next saved. It is no tie, here as on the shelf: the next one served leads.
  const here = (link: { to: string }) => getFaction(parseRef(link.to)?.id ?? "")?.campaignId === campaignId;
  const groups = [ref, ...(source.kind === "faction" ? servesChain(doc.links, ref, nameOf, here).filter((other) => sourceOf(campaignId, other)) : [])];
  const culture = source.kind === "faction" ? cultureOfLine(doc.links, groups, nameOf, (other) => sourceOf(campaignId, other)?.kind === "culture") : null;
  const line = [...groups, ...(culture ? [culture] : [])].map((other) => doc.entries[other]);
  return readFightSource({
    name: source.name,
    tactics: line.map(companyTacticsOf).find(Boolean) ?? "",
    leadWays: nearestLeadWays(line.map(companyLeadWaysOf)),
  });
}

export function companySources(campaignId: string): CompanySource[] {
  if (!hasWorldDoc(campaignId)) return [];
  return Object.entries(getWorldDoc(campaignId).entries)
    .flatMap(([ref, entry]) => {
      const source = companyOf(entry).length ? sourceOf(campaignId, ref) : null;
      return source ? [source] : [];
    })
    .sort(byName);
}

export type CompanyRoster = {
  name: string;
  enemies: TemplateEnemy[];
  leaderSlot: number | null;
  // Each fielded creature's job, as its author gave it or, where they did
  // not say, as its stat block read on the day of the fill. Read once, here:
  // the fight keeps what it was filled with, and a copy in a fight never
  // reads a stat block for its job.
  jobs: TemplateJob[];
  // Creatures of the company left at home so the fight fits, and how many
  // rows name a creature this table no longer has.
  left: string[];
  missing: number;
  fits: boolean;
  party: number;
};

// A middling fight: the one the rules call the usual. "Fit to a party" makes
// it harder or easier afterwards, for this party or another.
const FILL_WANT: FitWant = "medium";

// `refused`: "none" when the entry lists no company (or is not one of this
// table's), "gone" when none of its creatures can be fielded here any more.
// The route says each in the reader's language.
export function fillFromFaction(campaign: Campaign, ref: string): CompanyRoster | { refused: "none" | "gone" } {
  const source = sourceOf(campaign.id, ref);
  const rows = source ? companyOf(getWorldDoc(campaign.id).entries[ref]) : [];
  if (!source || !rows.length) return { refused: "none" };
  const { units, missing } = companyUnits(campaign, rows);
  const levels = partyLevelsFor(campaign);
  const fill = fillFromCompany(units, levels, FILL_WANT);
  if (!fill) return { refused: "gone" };
  return { name: source.name, enemies: fill.rows, leaderSlot: fill.leaderSlot, jobs: fill.jobs, left: fill.left, missing, fits: fill.plan.fits, party: levels.length };
}
