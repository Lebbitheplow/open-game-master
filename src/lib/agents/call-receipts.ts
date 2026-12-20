// Retry protection for a connected GM agent's writes (issue 1462). An agent
// whose reply was lost on the network cannot tell whether its damage, roll
// or narration landed; sent again, it landed twice. A write sent with a
// requestId keeps the answer it got here, and the same requestId sent again
// gets that answer back without running the call a second time.
//
// The same rules as a player webhook's guarded writes (webhooks.ts
// reserveWebhookWrite): one call per requestId, a different call under a
// used requestId is refused, and a refusal (4xx) frees the requestId because
// a refusal changed nothing.

import { getDatabase } from "@/lib/db/core";

export const RECEIPT_TTL_MS = 24 * 60 * 60_000;

export const REQUEST_ID = /^[A-Za-z0-9_.:-]{1,100}$/;

export type Receipt = { text: string; isError: boolean; campaignId?: string };

// The stored answer for a repeat of this call, or null once the requestId is
// reserved for it. Throws with the sentence for the agent when the requestId
// belongs to another call or to one whose outcome is not known.
export function reserveCallReceipt(grantId: string, requestId: string, tool: string, fingerprint: string): Receipt | null {
  const db = getDatabase();
  return db.transaction((): Receipt | null => {
    db.prepare(`DELETE FROM agent_call_receipts WHERE created_at < ?`).run(Date.now() - RECEIPT_TTL_MS);
    const old = db
      .prepare(`SELECT tool, fingerprint, result FROM agent_call_receipts WHERE grant_id = ? AND request_id = ?`)
      .get(grantId, requestId) as { tool: string; fingerprint: string; result: string | null } | undefined;
    if (old) {
      if (old.tool !== tool || old.fingerprint !== fingerprint) {
        throw new Error("That requestId was already used for a different call. A new call takes a new requestId.");
      }
      if (old.result === null) {
        throw new Error(
          "A call with that requestId is still running, or its outcome is unknown. Read the table (odm_get_campaign) to see whether it landed before you send it again under a new requestId.",
        );
      }
      return JSON.parse(old.result) as Receipt;
    }
    db.prepare(`INSERT INTO agent_call_receipts (grant_id, request_id, tool, fingerprint, result, created_at) VALUES (?, ?, ?, ?, NULL, ?)`)
      .run(grantId, requestId, tool, fingerprint, Date.now());
    return null;
  })();
}

export function finishCallReceipt(grantId: string, requestId: string, receipt: Receipt) {
  getDatabase()
    .prepare(`UPDATE agent_call_receipts SET result = ? WHERE grant_id = ? AND request_id = ?`)
    .run(JSON.stringify(receipt), grantId, requestId);
}

export function releaseCallReceipt(grantId: string, requestId: string) {
  getDatabase().prepare(`DELETE FROM agent_call_receipts WHERE grant_id = ? AND request_id = ?`).run(grantId, requestId);
}
