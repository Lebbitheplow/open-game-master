import { getCampaignById } from "@/lib/db/campaigns";
import { listSheets } from "@/lib/db/sheets";
import { extractJsonObject } from "@/lib/dm/arc-logic";
import { PLAN_SCHEMAS } from "@/lib/dm/arc-schemas";
import { checkedFacts } from "@/lib/dm/hero-facts-check";
import { factsKey, needsFacts, type HeroFacts } from "@/lib/dm/hero-facts-logic";
import { heroKin, type HeroKin } from "@/lib/dm/hero-kin-logic";
import type { AskPlanner } from "@/lib/dm/main-quest";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

// The heroes' backstories as facts (hero-facts-logic.ts), written once by the
// storyteller and kept on the arc, and whose kin the heroes' people are.

const FACTS_SYSTEM = `You shorten the backstories of the heroes of a D&D 5e campaign for the GM who has to keep them true. Reply with ONLY a strict JSON object, no code fences, shaped exactly: {"heroes": [{"name": string, "facts": string[]}]}

name: the hero's name as it is given. facts: 3 to 8 short sentences, in the order things happened: who did what, to whom, when. Keep every person, place, creature, god and thing that has a name, under that name, and what each is to the hero. Use the backstory's own words. Leave out feelings and scenery. Add nothing and guess nothing.`;

const languageOf = (campaignId: string): TableLanguage => getCampaignById(campaignId)?.gameSettings.tableLanguage ?? "english";

// `known`, with the facts of every long backstory it does not have yet. The
// same list when there is nothing to write, so a caller can tell; one call for
// all of them, once. One the storyteller could not do is read whole, and is
// not asked for again until it is edited.
export async function withHeroFacts(ask: AskPlanner, campaignId: string, known: readonly HeroFacts[] | undefined): Promise<readonly HeroFacts[] | undefined> {
  const long = listSheets(campaignId).filter((sheet) => sheet.backstory && needsFacts(sheet.backstory));
  const missing = long.filter((sheet) => !known?.some((entry) => entry.of === factsKey(sheet.backstory!)));
  if (!missing.length) {
    return known;
  }
  const written = await ask<Array<{ name: string; facts: string[] }>>(campaignId, {
    system: FACTS_SYSTEM,
    user: missing.map((sheet) => `${sheet.name}:\n${sheet.backstory}`).join("\n\n"),
    label: "hero facts",
    what: "answer",
    schema: PLAN_SCHEMAS.heroFacts,
    parse: (raw) => {
      const heroes = (extractJsonObject(raw) as { heroes?: unknown } | null)?.heroes;
      return Array.isArray(heroes)
        ? heroes.map((entry) => ({ name: String(entry?.name ?? ""), facts: (Array.isArray(entry?.facts) ? entry.facts : []).filter((fact: unknown): fact is string => typeof fact === "string") }))
        : null;
    },
  });
  if (!written) {
    return known;
  }
  const language = languageOf(campaignId);
  const fresh = missing.map((sheet, index): HeroFacts => {
    const said = written.plan.find((entry) => entry.name.trim() === sheet.name) ?? (written.plan.length === missing.length ? written.plan[index] : undefined);
    return { of: factsKey(sheet.backstory!), facts: checkedFacts(sheet.backstory!, said?.facts ?? [], language) ?? [] };
  });
  return [...(known ?? []).filter((entry) => long.some((sheet) => entry.of === factsKey(sheet.backstory!))), ...fresh];
}

// Whom the players say is theirs, for a plan to leave to them.
export function kinOfHeroes(campaignId: string): HeroKin[] {
  return heroKin(
    listSheets(campaignId)
      .filter((sheet) => !sheet.isCompanion)
      .map((sheet) => ({ name: sheet.name, told: [sheet.backstory, sheet.hopes].filter(Boolean).join("\n") })),
    languageOf(campaignId),
  );
}
