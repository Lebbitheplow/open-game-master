import type { Campaign } from "@/lib/db/campaigns";
import { resolveEnemyRequests, type ResolvedEnemyRequest } from "@/lib/dm/encounter-spawn";
import { doubleInRoster } from "@/lib/dm/one-body";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { partyLevelsFor, rosterBudget } from "@/lib/dm/party-budget";
import { fightLine, scaleRoster, type RowWeight, type TemplateEnemy } from "@/lib/dm/encounter-template-logic";
import { storedRace } from "@/lib/npc-race";

// Whether a prepared fight runs for the party in front of it (issue 520).
//
// A prepared fight answers to the table's rails as any fight does: no more
// than eight combatants, no more than the table's difficulty allows. Those
// are the table's rules, not the model's: start_encounter holds a person's
// own fights to them too, and the prep readout shows them. What a prepared
// fight cannot do is meet them where it was written for another party (a
// workshop adventure for four at fifth level, played by three at third) or
// for this one before it lost a member. A DM at the table cuts such a fight
// down to the party; the storyteller cannot edit the prep, so the server
// cuts it the same way when it runs (scaleRoster), and the readout says what
// it would run. A fight whose core is beyond the party even alone is held.

export type PreparedFit =
  | { kind: "unknown"; monster: string }
  // The roster as prepared runs.
  | { kind: "fits" }
  // Cut down to `rows`, leaving out `dropped`.
  | { kind: "scaled"; rows: TemplateEnemy[]; dropped: TemplateEnemy[] }
  // Beyond the party even cut down to its strongest creature.
  | { kind: "held" };

// Each row resolved once, the way start_encounter resolves it, then judged
// against the party fighting now (src/lib/dm/party-budget.ts).
// `levels`: the party at the fight, when start_encounter's absent leaves
// someone out of it (issue 740); the whole fighting party otherwise.
export function preparedFit(campaign: Campaign, rows: TemplateEnemy[], levels: number[] = partyLevelsFor(campaign)): PreparedFit {
  const authors = spellAuthorsFor(campaign);
  const resolved: ResolvedEnemyRequest[] = [];
  for (const row of rows) {
    const outcome = resolveEnemyRequests(campaign.gameSettings, [fightLine({ monster: row.monster, count: 1 }, (words) => Boolean(storedRace(words)))], authors, campaign.id);
    if (!("resolved" in outcome)) {
      return { kind: "unknown", monster: "unknownMonster" in outcome ? outcome.unknownMonster : "unknownReturning" in outcome ? outcome.unknownReturning : outcome.badMount };
    }
    resolved.push(outcome.resolved[0]);
  }
  const byRow = new Map(rows.map((row, index) => [row.monster, resolved[index]]));
  const judge = (shaped: TemplateEnemy[]) => {
    const budget = rosterBudget(
      campaign,
      levels,
      shaped.flatMap((row) => Array.from({ length: row.count }, () => byRow.get(row.monster)!)),
    );
    return !budget.tooMany && !budget.tooDeadly;
  };
  if (judge(rows)) {
    return { kind: "fits" };
  }
  // A character fighting as itself (the companion a return is about) is
  // the point of the fight: it is never cut.
  const weights: RowWeight[] = resolved.map((entry) => ({ cr: entry.stats.cr, keep: Boolean(entry.sheetFoe) }));
  const scaled = scaleRoster(rows, weights, judge);
  if (!scaled) {
    return { kind: "held" };
  }
  // What it leaves out by the names the fight would show, not by a
  // workshop monster's "homebrew:<id>" ref.
  return { kind: "scaled", rows: scaled.rows, dropped: scaled.dropped.map((row) => ({ ...row, monster: byRow.get(row.monster)?.name ?? row.monster })) };
}

// The roster without anybody a character sheet already puts on the board:
// the captain an author wrote as a foe may since have joined the party.
// start_encounter refuses the whole list for them (one-body.ts) and asks for
// it again without that one, which is no help to a storyteller who runs a
// prepared fight by its name. Each row is asked as the fight will ask it.
export function withoutDoubles(campaign: Campaign, rows: TemplateEnemy[]): { rows: TemplateEnemy[]; here: TemplateEnemy[] } {
  const authors = spellAuthorsFor(campaign);
  const here = rows.filter((row) =>
    doubleInRoster(campaign, resolveEnemyRequests(campaign.gameSettings, [fightLine(row, (words) => Boolean(storedRace(words)))], authors, campaign.id)),
  );
  return { rows: rows.filter((row) => !here.includes(row)), here };
}
