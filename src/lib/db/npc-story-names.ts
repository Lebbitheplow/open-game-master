// Who a name is by what the story has said (arc run 2026-12-28, #79), for a
// name the roster itself does not settle (db/npcs.ts getNpcByName): the title
// beside it is one the story uses as a common word, or the person gave the
// name as theirs in a line of their own. Read only when a name missed.
import { getDatabase, parseJson } from "@/lib/db/core";
import type { Npc } from "@/lib/db/npcs";
import { givesName, sameByStoryTitle, tokensOf } from "@/lib/dm/entity-logic";
import { normalizeSpokenLines } from "@/lib/dm/speech";
import { commonWords } from "@/lib/language/text-logic";

// The passages read back: the last sessions, not the whole story.
const STORY_READ = 200;
const LINES_READ = 60;

const describedAs = (npc: Npc) => `${npc.trait} ${npc.role}`;

export function titledInStory(campaignId: string, npcs: readonly Npc[], name: string, described: string): Npc | null {
  const given = tokensOf(name);
  // Everyone whose name holds the other's words. Two such people, and the name
  // is nobody's.
  const near = npcs.filter((npc) =>
    [npc.name, ...npc.aliases].map(tokensOf).some((known) => {
      const [long, short] = known.length > given.length ? [known, given] : [given, known];
      return short.length > 0 && long.length > short.length && short.every((token) => long.includes(token));
    }),
  );
  if (near.length !== 1) {
    return null;
  }
  const rows = getDatabase()
    .prepare(`SELECT content FROM campaign_messages WHERE campaign_id = ? AND author_type = 'dm' ORDER BY seq DESC LIMIT ?`)
    .all(campaignId, STORY_READ) as Array<{ content: string }>;
  const common = commonWords(rows.map((row) => row.content));
  const [npc] = near;
  return [npc.name, ...npc.aliases].some((known) => sameByStoryTitle({ name: known, described: describedAs(npc) }, { name, described }, common)) ? npc : null;
}

export function introducedInStory(campaignId: string, npcs: readonly Npc[], name: string): Npc | null {
  if (!npcs.length || !name.trim()) {
    return null;
  }
  const byId = new Map(npcs.map((npc) => [npc.id, npc]));
  const rows = getDatabase()
    .prepare(`SELECT content, speech_json FROM campaign_messages WHERE campaign_id = ? AND author_type = 'dm' AND speech_json IS NOT NULL ORDER BY seq DESC LIMIT ?`)
    .all(campaignId, LINES_READ) as Array<{ content: string; speech_json: string }>;
  const people = new Set<Npc>();
  for (const row of rows) {
    for (const { line, speaker } of normalizeSpokenLines(parseJson<unknown>(row.speech_json, null))) {
      const npc = speaker.kind === "npc" ? byId.get(speaker.id) : undefined;
      if (npc && row.content.includes(line) && givesName(line, name)) {
        people.add(npc);
      }
    }
  }
  return people.size === 1 ? [...people][0] : null;
}
