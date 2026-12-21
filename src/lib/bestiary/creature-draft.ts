import { fnv1a, mulberry32 } from "@/lib/battlemap/generate";
import type { Campaign } from "@/lib/db/campaigns";
import { requestUtilityMessage } from "@/lib/dm/model";
import { withLanguage } from "@/lib/dm/table-language-logic";
import { arcTextTimeoutMs } from "@/lib/model-client";
import { stripReasoningArtifacts } from "@/lib/story-prompt";
import { readMonster, type MonsterDraft, type MonsterReadout } from "@/lib/bestiary/monster-draft";
import {
  assembleCreature,
  DRAFT_SYSTEM,
  draftAsk,
  readDraftReply,
  retryAsk,
  rollPicks,
  type DraftInput,
  type DraftPicks,
} from "@/lib/bestiary/creature-draft-logic";

// The one model call behind the bestiary's "Draft a creature"
// (src/lib/bestiary/creature-draft-logic.ts), and its rolled twin for a
// server with no model. It writes nothing: the draft opens in the editor
// unsaved, where the author changes and keeps it.

export type CreatureDraftResult = {
  draft: MonsterDraft;
  desc: string;
  readout: MonsterReadout;
  picks: DraftPicks;
  // "ai" when a model chose the picks, "rolled" when the catalogue did.
  drafted: "ai" | "rolled";
  // What the model named that is not an option, dropped after it was asked
  // again; empty when every pick was one.
  dropped: string[];
};

// How many times a reply naming things outside the catalogue is sent back.
export const DRAFT_RETRIES = 1;

function finish(picks: DraftPicks, input: DraftInput, drafted: CreatureDraftResult["drafted"], dropped: string[]): CreatureDraftResult {
  const { draft, desc } = assembleCreature(picks, input);
  return { draft, desc, readout: readMonster(draft), picks, drafted, dropped };
}

// The seed: the same idea, rating, role and place roll the same creature,
// and "Roll again" passes another.
export function rollDraft(input: DraftInput, seed: string): CreatureDraftResult {
  const rng = mulberry32(fnv1a(`${seed}|${input.idea}|${input.cr}|${input.role}|${input.environment}`));
  return finish(rollPicks(input, rng), input, "rolled", []);
}

export async function aiDraft(campaign: Campaign, input: DraftInput): Promise<CreatureDraftResult | { error: string }> {
  const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
    { role: "system", content: withLanguage(DRAFT_SYSTEM, campaign.gameSettings.tableLanguage) },
    { role: "user", content: draftAsk(input, campaign.theme || campaign.gameSettings.genre.replace(/_/g, " ")) },
  ];
  let reading: ReturnType<typeof readDraftReply> | null = null;
  for (let attempt = 0; attempt <= DRAFT_RETRIES; attempt += 1) {
    const { message, error } = await requestUtilityMessage(campaign.settings, messages, { meta: { task: "creature_draft" }, timeoutMs: arcTextTimeoutMs() });
    if (error) {
      return { error: "The model could not be reached. Roll a draft instead, or try again." };
    }
    const text = stripReasoningArtifacts(String(message?.content ?? ""));
    reading = readDraftReply(text, input);
    if (reading.picks && !reading.problems.length) break;
    // Asked again with what was wrong, so a small model that strayed from
    // the lists gets a second go before anything is dropped.
    messages.push({ role: "assistant", content: text }, { role: "user", content: retryAsk(reading.problems) });
  }
  if (!reading?.picks) {
    return { error: "The model's answer could not be read. Roll a draft instead, or try again." };
  }
  return finish(reading.picks, input, "ai", reading.problems);
}
