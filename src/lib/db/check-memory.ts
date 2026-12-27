import { getDatabase, parseJson } from "@/lib/db/core";
import { normalizeCheckMemory, type CheckMemo } from "@/lib/dm/check-memory-logic";

// The last checks a table asked for (src/lib/dm/check-memory-logic.ts).
//
// One column on the campaign row: a short list read and written whole, and
// rewound with the chapter it belongs to (src/lib/dm/rollback-logic.ts).

export function getCheckMemory(campaignId: string): CheckMemo[] {
  const row = getDatabase()
    .prepare(`SELECT check_memory_json FROM campaigns WHERE id = ?`)
    .get(campaignId) as { check_memory_json?: string } | undefined;
  return normalizeCheckMemory(parseJson(row?.check_memory_json ?? "", null));
}

export function setCheckMemory(campaignId: string, memory: readonly CheckMemo[]) {
  getDatabase()
    .prepare(`UPDATE campaigns SET check_memory_json = ? WHERE id = ?`)
    .run(memory.length ? JSON.stringify(memory) : "", campaignId);
}
