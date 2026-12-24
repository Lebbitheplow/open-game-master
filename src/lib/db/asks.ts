import { getDatabase, nowIso, parseJson } from "@/lib/db/core";
import type { AskCitation, AskVisibility } from "@/lib/dm/ask-logic";
import { PLAN_SCOPE, type PlanProposal, type ProposalState, type StoredAskScope } from "@/lib/dm/ask-plan-logic";
import { readStoredProposals } from "@/lib/dm/ask-proposals-logic";

// Storage for Ask: out-of-character questions to the DM and their grounded
// answers. See the campaign_asks comment in src/lib/db/schema for why these are not
// campaign_messages rows.
//
// PRIVACY mirrors dm_whispers: the SSE stream only ever carries a
// contentless ask_activity event, and each client fetches the rows it may
// read. A private ask publishes nothing at all.
//
// A planning ask (scope 'plan', issue 1227) holds the story's secrets in its
// answer, so it is under a stricter rule than its visibility column: it is
// stored private whatever the request said, it is listed only to its own
// asker and only while that seat may still plan, and it never joins the
// thread of an ordinary ask, whose answer the table may be shown.

export type CampaignAsk = {
  id: string;
  campaignId: string;
  userId: string;
  characterId: string | null;
  visibility: AskVisibility;
  scope: StoredAskScope;
  question: string;
  answer: string;
  citations: AskCitation[];
  // What a planning answer proposed, each waiting on its asker. Empty for
  // every other scope.
  proposals: PlanProposal[];
  status: "answered" | "failed";
  createdAt: string;
};

type AskRow = {
  id: string;
  campaign_id: string;
  user_id: string;
  character_id: string | null;
  visibility: AskVisibility;
  scope: StoredAskScope;
  question: string;
  answer: string;
  citations_json: string;
  proposals_json: string;
  status: "answered" | "failed";
  created_at: string;
};

function mapAsk(row: AskRow): CampaignAsk {
  return {
    id: row.id,
    campaignId: row.campaign_id,
    userId: row.user_id,
    characterId: row.character_id,
    visibility: row.visibility,
    scope: row.scope,
    question: row.question,
    answer: row.answer,
    citations: parseJson<AskCitation[]>(row.citations_json, []),
    proposals: readStoredProposals(parseJson<unknown>(row.proposals_json, [])),
    status: row.status,
    createdAt: row.created_at,
  };
}

export function insertAsk(input: {
  campaignId: string;
  userId: string;
  characterId: string | null;
  visibility: AskVisibility;
  scope: StoredAskScope;
  question: string;
  answer: string;
  citations: AskCitation[];
  proposals?: PlanProposal[];
  status: "answered" | "failed";
}): CampaignAsk {
  const plan = input.scope === PLAN_SCOPE;
  const id = crypto.randomUUID();
  getDatabase()
    .prepare(
      `INSERT INTO campaign_asks
         (id, campaign_id, user_id, character_id, visibility, scope, question, answer, citations_json, proposals_json, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      input.campaignId,
      input.userId,
      input.characterId,
      // Decided here and not by the caller, so no route can store a planning
      // ask the table could read.
      plan ? "private" : input.visibility,
      input.scope,
      input.question,
      input.answer,
      JSON.stringify(input.citations),
      JSON.stringify(plan ? (input.proposals ?? []) : []),
      input.status,
      nowIso(),
    );
  return mapAsk(
    getDatabase().prepare(`SELECT * FROM campaign_asks WHERE id = ?`).get(id) as AskRow,
  );
}

// Everything this member may read: their own asks plus every table-visible
// one. Oldest first, so the panel reads like a conversation.
//
// `plans` says whether this member may plan right now (ask-plan-logic.ts
// mayPlan). Without it their own planning asks are left out too: a seat that
// handed the story on keeps no copy of its secrets in the Ask panel. Another
// member's planning ask is never listed, whatever its visibility column says.
export function listAsksForUser(
  campaignId: string,
  userId: string,
  plans: boolean,
  limit = 100,
): CampaignAsk[] {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM campaign_asks
       WHERE campaign_id = ?
         AND ((user_id = ? AND (scope != 'plan' OR ?)) OR (visibility = 'table' AND scope != 'plan'))
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(campaignId, userId, plans ? 1 : 0, limit) as AskRow[];
  return rows.reverse().map(mapAsk);
}

export function getAskById(askId: string): CampaignAsk | null {
  const row = getDatabase().prepare(`SELECT * FROM campaign_asks WHERE id = ?`).get(askId) as AskRow | undefined;
  return row ? mapAsk(row) : null;
}

// Marks one proposal of a planning ask approved or declined. Bookkeeping
// for the panel only: the change itself was made (or not) by the route that
// makes it for a hand edit. Null when there is no such proposal.
export function setProposalState(askId: string, index: number, state: ProposalState): CampaignAsk | null {
  const ask = getAskById(askId);
  if (!ask || ask.scope !== PLAN_SCOPE || !ask.proposals[index]) {
    return null;
  }
  const proposals = ask.proposals.map((proposal, at) => (at === index ? { ...proposal, state } : proposal));
  getDatabase().prepare(`UPDATE campaign_asks SET proposals_json = ? WHERE id = ?`).run(JSON.stringify(proposals), askId);
  return getAskById(askId);
}

// The asker's own recent thread, newest last. Feeds follow-up questions
// back into the prompt so "what about her brother?" resolves.
//
// Two threads, never mixed: the planning talk, and everything else. A
// planning answer quotes the secret arc, and an ordinary ask's answer may be
// shown to the table, so a planning answer in its prompt would be a leak one
// follow-up away.
export function listRecentAsksForThread(
  campaignId: string,
  userId: string,
  plan: boolean,
  limit = 6,
): CampaignAsk[] {
  const rows = getDatabase()
    .prepare(
      `SELECT * FROM campaign_asks
       WHERE campaign_id = ? AND user_id = ? AND status = 'answered'
         AND (scope = 'plan') = ?
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
    )
    .all(campaignId, userId, plan ? 1 : 0, limit) as AskRow[];
  return rows.reverse().map(mapAsk);
}
