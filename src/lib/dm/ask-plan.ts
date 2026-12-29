import { getCampaignById } from "@/lib/db/campaigns";
import { listFactions } from "@/lib/db/factions";
import { listFactsVisibleTo } from "@/lib/db/facts";
import { clipKeepingEnds } from "@/lib/dm/ask-logic";
import { powerWords } from "@/lib/dm/faction-logic";
import { renderArcForPlan } from "@/lib/dm/ask-plan-logic";
import { parsePlanJson, type PlanResult } from "@/lib/dm/ask-proposals-logic";
import { isSecretFact } from "@/lib/dm/fact-logic";
import { storytellerSees, type ViewerCaps } from "@/lib/dm/viewer";

// What the Plan scope of Ask reads beyond an ordinary ask (issue 1227): the
// story's secrets, for the seat that keeps them.
//
// Apart from ask.ts on purpose. That file's privacy rule is that nothing
// GM-side enters an answer, and scripts/test-ask.mjs holds it to that at the
// source level (no arc, no outline, facts read with secrets off). So the
// secret plan is read here and nowhere else, and ask.ts calls this only
// after it has checked the asker itself (runAsk, ask-plan-logic.ts mayPlan).
//
// Everything below is what that seat already reads in its own panels: the
// arc and the outline (the arc route), each faction's goal (the factions
// route), the GM-only facts (the Facts tab). A storyteller's secret is read
// only by a seat that is the storyteller, so a lead who plays a character
// still does not learn who only pretends to care for them.

// The outline's share of a planning record. It is the GM's own prose and can
// run long; the beats below it are what a proposal names.
const OUTLINE_CLIP = 2_400;
const SECRET_FACTS = 30;
const FACTIONS = 12;

// One planning ask's view of the plan: the record the model is shown, and
// the reader for its reply. Both come from ONE reading of the arc. The call
// waits on the storyteller's queue after this is gathered, and a turn ahead
// of it may add or reword beats; a reply says "beat 4" about the beats it was
// shown, so the words recorded with a proposal must be those beats' words.
// Approval then refuses a beat that reads differently (ask-plan-logic.ts
// beatChanged).
export type PlanReading = { evidence: string[]; read: (content: string) => PlanResult | null };

// `caps` are the asker's, and the caller has already found they may plan.
export function planReading(campaignId: string, caps: ViewerCaps, ownedCharacterIds: string[]): PlanReading {
  const campaign = getCampaignById(campaignId);
  if (!campaign) {
    return { evidence: [], read: (content) => parsePlanJson(content, null) };
  }
  const shown = campaign.storyArc;
  const evidence: string[] = [];
  evidence.push(
    campaign.storyArc
      ? `[plan] The secret plan, which no player has read:\n${renderArcForPlan(campaign.storyArc)}`
      : "[plan] No story arc has been written for this campaign yet, so there are no beats to change.",
  );
  if (campaign.dmOutline.trim()) {
    evidence.push(`[outline] The GM's outline:\n${clipKeepingEnds(campaign.dmOutline, OUTLINE_CLIP)}`);
  }
  const secrets = listFactsVisibleTo(campaignId, ownedCharacterIds, true, storytellerSees(caps)).filter((fact) =>
    isSecretFact(fact.knownBy),
  );
  if (secrets.length) {
    evidence.push(
      `Facts the players have not learned:\n${secrets
        .slice(0, SECRET_FACTS)
        .map(
          (fact) =>
            `[secret:${fact.id.slice(0, 8)}] (${fact.category}${fact.subject ? `, about ${fact.subject}` : ""}) ${fact.fact}`,
        )
        .join("\n")}`,
    );
  }
  const factions = listFactions(campaignId);
  if (factions.length) {
    evidence.push(
      `What each faction wants, which the players have not been told:\n${factions
        .slice(0, FACTIONS)
        .map(
          (faction) =>
            `[faction:${faction.name}] ${faction.name} (${faction.attitude} to the party, ${powerWords(faction, " of ")}): ${faction.goal.slice(0, 240) || "no goal written"}`,
        )
        .join("\n")}`,
    );
  }
  return { evidence, read: (content) => parsePlanJson(content, shown) };
}
