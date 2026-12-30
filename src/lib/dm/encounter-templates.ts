import type { Campaign } from "@/lib/db/campaigns";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { fightingParty, partyLevelsFor, rosterBudget } from "@/lib/dm/party-budget";
import { baselineFor } from "@/lib/dm/encounter-workbench";
import { rulebookPageIdFor } from "@/lib/rulebook/catalog-rows";
import { translate } from "@/lib/messages-logic";
import { encounterWarnings, type EncounterWarning, type WarnHero } from "@/lib/workshop/encounter-warnings-logic";
import { preparedFit } from "@/lib/dm/prepared-fit";
import { resolveEnemyRequests } from "@/lib/dm/encounter-spawn";
import { resolveMonster } from "@/lib/bestiary";
import { invokeEngine } from "@/lib/dm/invoke";
import { getTemplateSetup, type EncounterTemplate } from "@/lib/db/encounter-templates";
import { layFightSetup } from "@/lib/workshop/fight-setup";
import { getActiveEncounter } from "@/lib/db/encounters";
import { applyTemplateExtras, applyTemplateMap, asFielded } from "@/lib/dm/template-apply";
import { fightLine, rosterSummary, type TemplateEnemy, type TemplateExtras } from "@/lib/dm/encounter-template-logic";
import { storedRace } from "@/lib/npc-race";
import type { FightArrival } from "@/lib/dm/fight-event-logic";
import { preparedOpening, type OpeningOptions } from "@/lib/dm/fight-opening";

// What a prepared encounter is worth, and what happens when the DM deploys
// it. Both answers come from the engine that already owns them: the same
// XP maths start_encounter refuses fights with, and start_encounter itself.

export type TemplateReadout = {
  // "hard for this party", or why the roster cannot be costed.
  verdict: string;
  adjustedXp: number;
  // The ceiling start_encounter will refuse above, at this difficulty.
  ceiling: number;
  // True when deploying would be refused as written: past the ceiling, or
  // more creatures than a fight takes.
  tooDeadly: boolean;
  // What the storyteller runs instead (src/lib/dm/prepared-fit.ts): the
  // creatures it leaves out ("goblin x3"), or held when even the strongest
  // alone is beyond the party. Empty and false when the fight runs as
  // written.
  scaledWithout: string;
  held: boolean;
  // The first monster reference the bestiary could not resolve, if any.
  unknownMonster: string | null;
  count: number;
  // A hand-built monster's name by the ref its roster line carries
  // ("homebrew:<id>", rosterLabel), for the rows that list the roster.
  names: Record<string, string>;
  // Each reinforcement wave of the fight's events that add_enemies would
  // refuse, by the event's place in the list (1 for the first). Costed with
  // the whole roster still standing, the most the engine can face.
  arrivals: ArrivalProblem[];
  // What makes it dangerous, in plain words (encounter-warnings-logic.ts),
  // measured against the party the budget is: a table's own characters, or
  // a workshop's stand-in party by its baseline hit points.
  warnings: EncounterWarning[];
};

type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

// The party the warnings measure a roster against, the one the budget
// counts: the characters fighting at a table, companions included; a
// workshop's declared party, by the baseline hit points of its level.
function readoutParty(campaign: Campaign, levels: number[], t: T): WarnHero[] {
  const sheets = fightingParty(campaign);
  if (sheets.length) {
    return sheets.map((sheet) => ({ id: sheet.id, name: sheet.name, level: sheet.level, maxHp: sheet.maxHp, ally: sheet.isCompanion }));
  }
  return levels.map((level, index) => ({ id: `party-${index}`, name: t("A level {level} character", { level }), level, maxHp: baselineFor(level).hp, ally: false, typical: true }));
}

export type ArrivalProblem =
  | { event: number; kind: "unknown"; name: string }
  | { event: number; kind: "tooMany"; count: number }
  | { event: number; kind: "tooDeadly"; xp: number; ceiling: number };

// The difficulty readout the plan asks for, computed the way the engine
// computes it, so a template that reads "deadly" is a template
// start_encounter will treat as deadly.
export function templateDifficulty(
  campaign: Campaign,
  enemies: TemplateEnemy[],
  extras?: Pick<TemplateExtras, "events">,
  t: T = enT,
): TemplateReadout {
  const levels = partyLevelsFor(campaign);
  const authors = spellAuthorsFor(campaign);
  const names: Record<string, string> = {};
  for (const row of enemies) {
    if (row.monster.startsWith("homebrew:")) {
      const own = resolveMonster(row.monster, campaign.gameSettings, { userIds: authors });
      if (own) {
        names[row.monster] = own.baseName;
      }
    }
  }
  // Each line as start_encounter will read it ("bandit as Raider",
  // "goblin riding wolf", "Sludge Wraith cr 2").
  const requests = enemies.map((row) => fightLine(row, (words) => Boolean(storedRace(words))));
  const outcome = resolveEnemyRequests(
    campaign.gameSettings,
    requests,
    authors,
    // The table's cast, as start_encounter reads it: an NPC with a stat
    // block, a companion come back against the party (issue 503).
    campaign.id,
  );
  if (!("resolved" in outcome)) {
    return {
      verdict: "unknown monster",
      adjustedXp: 0,
      ceiling: 0,
      tooDeadly: false,
      scaledWithout: "",
      held: false,
      unknownMonster: "unknownMonster" in outcome ? outcome.unknownMonster : "unknownReturning" in outcome ? outcome.unknownReturning : outcome.badMount,
      count: 0,
      names,
      arrivals: [],
      warnings: [],
    };
  }
  // The same rails start_encounter reads (src/lib/dm/party-budget.ts).
  const budget = rosterBudget(campaign, levels, outcome.resolved);
  const refused = budget.tooDeadly || budget.tooMany;
  const fit = refused ? preparedFit(campaign, enemies) : null;
  return {
    verdict: `${budget.evaluation.verdict.replace(/_/g, " ")} for this party`,
    adjustedXp: budget.stagedXp,
    ceiling: budget.ceiling,
    tooDeadly: refused,
    scaledWithout: fit?.kind === "scaled" ? rosterSummary(fit.dropped) : "",
    held: fit?.kind === "held",
    unknownMonster: null,
    count: outcome.resolved.length,
    names,
    arrivals: arrivalProblems(campaign, levels, authors, requests, outcome.resolved, extras?.events ?? []),
    warnings: encounterWarnings(
      {
        foes: outcome.resolved.map((entry) => {
          const page = entry.slug.startsWith("homebrew:") ? null : rulebookPageIdFor("monster", entry.name);
          return { ref: entry.slug, name: entry.name, count: 1, stats: entry.stats, ...(page ? { href: `/rulebook?page=${encodeURIComponent(page)}` } : {}) };
        }),
        heroes: readoutParty(campaign, levels, t),
      },
      t,
    ),
  };
}

// A reinforcement wave is add_enemies at the table (fight-events.ts), which
// refuses a name nobody knows, more than eight standing and a fight past the
// ceiling; refused there, the wave became a private GM note mid-fight and
// the prep never said so. Asked here the way the fight will ask it.
function arrivalProblems(
  campaign: Campaign,
  levels: number[],
  authors: ReturnType<typeof spellAuthorsFor>,
  requests: Parameters<typeof resolveEnemyRequests>[1],
  roster: Parameters<typeof rosterBudget>[2],
  events: NonNullable<TemplateExtras["events"]>,
): ArrivalProblem[] {
  const problems: ArrivalProblem[] = [];
  const entryOf = events.some((event) => event.trigger.kind === "falls") ? slotEntries(campaign, authors, requests) : [];
  events.forEach((event, index) => {
    const arrivals: FightArrival[] = event.actions.flatMap((action) => (action.kind === "reinforce" ? action.enemies : []));
    if (!arrivals.length) {
      return;
    }
    const outcome = resolveEnemyRequests(campaign.gameSettings, arrivals, authors, campaign.id);
    if (!("resolved" in outcome)) {
      const name = "unknownMonster" in outcome ? outcome.unknownMonster : "unknownReturning" in outcome ? outcome.unknownReturning : outcome.badMount;
      problems.push({ event: index + 1, kind: "unknown", name });
      return;
    }
    // A wave that comes when one of the roster falls comes with that one out.
    const fallen = event.trigger.kind === "falls" ? (entryOf[event.trigger.slot] ?? -1) : -1;
    const facing = [...roster.filter((_, at) => at !== fallen), ...outcome.resolved];
    const budget = rosterBudget(campaign, levels, facing);
    if (budget.tooMany) {
      problems.push({ event: index + 1, kind: "tooMany", count: facing.filter((entry) => !entry.led).length });
    } else if (budget.evaluation.adjustedXp > budget.ceiling) {
      problems.push({ event: index + 1, kind: "tooDeadly", xp: budget.evaluation.adjustedXp, ceiling: budget.ceiling });
    }
  });
  return problems;
}

// Where each roster slot (one creature of a line's count, as the fight's
// events name them: expandRoster) stands in the resolved list. That list
// puts each rider's mount after it and fields a Cast member once whatever
// the count, so a slot is not its index there: a wave that comes when the
// second line's creature falls took out the first line's mount instead.
// Each line only adds to the list, so resolving the roster line by line
// says which entries are whose; a slot with no entry of its own (a Cast
// member's second copy) is null.
function slotEntries(campaign: Campaign, authors: ReturnType<typeof spellAuthorsFor>, requests: Parameters<typeof resolveEnemyRequests>[1]): Array<number | null> {
  const entries: Array<number | null> = [];
  let before = 0;
  requests.forEach((request, line) => {
    const outcome = resolveEnemyRequests(campaign.gameSettings, requests.slice(0, line + 1), authors, campaign.id);
    const resolved = "resolved" in outcome ? outcome.resolved : [];
    const own = resolved.slice(before).flatMap((entry, at) => (entry.carries ? [] : [before + at]));
    before = resolved.length;
    for (let copy = 0; copy < Math.max(1, Math.round(request.count ?? 1)); copy += 1) {
      entries.push(own[copy] ?? null);
    }
  });
  return entries;
}

export type DeployOutcome =
  | { ok: true; result: Record<string, unknown>; mapError?: string }
  | { ok: false; error: string };

// Deploying is not a second way to start a fight. It fills in the same form
// the console offers and pushes it through the same façade, so every refusal
// the engine already makes (a fight is running, too deadly, unknown monster)
// still happens and still says the same thing. The GM says what the
// console's Start a fight form says as it opens (fight-opening.ts): sent only
// the roster, the summary and the fight's own ground, a GM who deployed it
// could not leave an away hero out or catch the foes by surprise.
export async function deployTemplate(
  campaign: Campaign,
  userId: string,
  template: EncounterTemplate,
  options: OpeningOptions = {},
  // Whose factions the plan names (template-apply.ts applyTemplateExtras).
  groupsOf = campaign.id,
): Promise<DeployOutcome> {
  const opening = preparedOpening(template, template.enemies, options);
  const outcome = await invokeEngine(
    campaign,
    { kind: "human", userId },
    { name: "start_encounter", args: opening.args },
    // Its creatures are found with their things once the plan is laid
    // (template-apply.ts), not as they are made.
    { prepared: true },
  );
  if (!outcome.ok) {
    return { ok: false, error: outcome.error };
  }
  // The saved map settings are applied after the fight exists, because the
  // board they replace is the one start_encounter just made. A map that
  // cannot be applied is reported and does not undo the fight: the enemies
  // are already rolled into initiative, and a half-deployed encounter is
  // worse than one on the generator's own map.
  const mapError = applyTemplateMap(campaign, template);
  // The rest of the plan lands on whatever board the fight ended up with:
  // where each enemy starts, who is hidden, the overrides, and the note.
  applyTemplateExtras(campaign, userId, template, groupsOf);
  // A set-up saved from a test of it: the foes as the moment left them
  // (issue 685). The party's part is a test table's alone.
  const setup = getTemplateSetup(template.id);
  if (setup) {
    layFightSetup(campaign, template, setup);
  }
  const begun = asFielded(outcome.result, getActiveEncounter(campaign.id)?.id);
  const result = opening.buildingLeftOut
    ? { ...begun, building: "No building was drawn: this prepared fight lays out its own saved map and positions." }
    : begun;
  return mapError ? { ok: true, result, mapError } : { ok: true, result };
}
