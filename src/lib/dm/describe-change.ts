import { withLanguage } from "@/lib/dm/table-language-logic";
import type { Campaign } from "@/lib/db/campaigns";
import { CR_TABLE } from "@/lib/bestiary/derive-cr";
import type { MonsterDraft } from "@/lib/bestiary/monster-draft";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { requestUtilityMessage } from "@/lib/dm/model";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { AREA_SHAPES } from "@/lib/workshop/adjust-recipe-logic";
import { sizeForShape, spellArea } from "@/lib/workshop/adjust-spell-logic";
import { DESCRIBE_SYSTEM, describeAsk, readSuggestions, type Suggestion } from "@/lib/workshop/describe-change-logic";

// The one model call behind "or say it in your own words" in the Adjust
// panels (src/lib/workshop/describe-change-logic.ts). It writes nothing: the
// suggestions go back to the panel, where the author ticks what they want
// and still has to apply and save it.

type Subject = { kind: "monster"; draft: MonsterDraft } | { kind: "item" | "spell"; name: string; data: Record<string, unknown> };

export async function describeChange(campaign: Campaign, subject: Subject, asked: string): Promise<{ suggestions: Suggestion[] } | { error: string }> {
  const { message, error } = await requestUtilityMessage(
    campaign.settings,
    [
      { role: "system", content: withLanguage(DESCRIBE_SYSTEM, campaign.gameSettings.tableLanguage) },
      { role: "user", content: describeAsk(subject, asked, campaign.theme || campaign.gameSettings.genre.replace(/_/g, " ")) },
    ],
    { meta: { task: "describe_change" }, timeoutMs: arcTextTimeoutMs() },
  );
  if (error) {
    return { error: "The model could not be reached." };
  }
  const area = subject.kind === "spell" ? spellArea(subject.data) : null;
  const suggestions = readSuggestions(subject, stripReasoningArtifacts(String(message?.content ?? "")), {
    rungs: CR_TABLE.map((row) => row.cr),
    sizeOf: (shape) => {
      const to = AREA_SHAPES.find((value) => value === shape);
      return area && to ? sizeForShape(area, to) : null;
    },
  });
  return suggestions ? { suggestions } : { error: "The model suggested nothing this can use. Try saying it another way." };
}
