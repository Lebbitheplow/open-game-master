import type { CampaignMessage } from "@/lib/db/messages";
import type { WorldFact } from "@/lib/db/facts";
import { isNarration } from "@/lib/dm/ooc-question";
import { stems } from "@/lib/language/language";
import { textKey } from "@/lib/language/text-logic";

type CastMember = { id: string; name: string; aliases?: readonly string[]; human?: boolean; witnessIds?: readonly string[] };
type Fact = Pick<WorldFact, "id" | "subject" | "fact" | "knownBy" | "witnessedBy" | "status" | "category">;
export type FactQuestion = { question: string; speaker: string; facts: readonly Fact[] };
type TableLanguage = Parameters<typeof stems>[1];

const QUOTED = /^(?:"([^"\n]+)"|„([^“\n]+)“|“([^”\n]+)”|«([^»\n]+)»|「([^」\n]+)」|『([^』\n]+)』)$/u;
const ADDRESSED = /^([^,:!?：\n]{1,80})\s*[,，:：]\s*([^?!？\n]+)[?？]$/u;

// One spoken line whose last sentence asks a single named NPC or companion
// something the party has on record (Bjark1997, PR 1278): with a local model
// the NPC answered from a rumour in the transcript, or from what it guessed
// a scene earlier, while the newer record on file said otherwise. Mixed moves,
// a line to a player's own character, an ambiguous name and a question no
// party-visible record touches keep the ordinary turn with no cue.
export function matchFactQuestion(
  history: readonly CampaignMessage[], cast: readonly CastMember[], facts: readonly Fact[], language: TableLanguage,
): FactQuestion | null {
  let lastNarration = history.length - 1;
  while (lastNarration >= 0 && !isNarration(history[lastNarration])) lastNarration--;
  const moves = history.slice(lastNarration + 1).filter((line) => line.authorType === "player");
  if (moves.length !== 1 || moves[0].intent) return null;
  const spoken = moves[0].content.trim().match(QUOTED)?.slice(1).find(Boolean)?.trim();
  if (!spoken || spoken.length > 420) return null;
  // "Ivo. Is the bridge down?" asks in its last sentence, as the companion
  // dialogue path reads it (direct-npc-question.ts).
  const question = spoken.split(/(?<=[.!?])\s+|(?<=[。！？])/u).filter(Boolean).at(-1)?.trim() ?? "";
  const address = question.match(ADDRESSED);
  if (!address) return null;
  const key = textKey(address[1]);
  if (!key) return null;
  const listeners = cast.filter((person) => [person.name, ...(person.aliases ?? [])].some((name) => textKey(name) === key));
  if (listeners.length !== 1 || listeners[0].human) return null;
  const person = listeners[0];
  const wanted = new Set(stems(address[2], language));
  // Only what the whole party knows, still standing: a storyteller's secret
  // or one player's private fact is never put in an NPC's mouth, and a
  // retired record is the stale account this cue is here to overrule. A
  // record about the world is common knowledge; anything else the speaker
  // must have been there for (witness-logic.ts).
  const candidates = facts.flatMap((f) => {
    if (f.knownBy !== "party" || f.status !== "active" ||
        (f.category !== "world" && !f.witnessedBy.some((id) => id === person.id || person.witnessIds?.includes(id)))) return [];
    const overlap = [...new Set(stems(f.subject, language))].filter((term) => wanted.has(term)).length;
    return overlap ? [{ f, overlap }] : [];
  }).sort((a, b) => b.overlap - a.overlap);
  return candidates.length ? { question, speaker: person.name, facts: candidates.slice(0, 3).map(({ f }) => f) } : null;
}

// The records ride beside the question, where the GM reads them last, and
// the GM still answers in the NPC's own voice and on the stream. Putting the
// record in place of the reply kept the facts but cost the NPC their voice,
// the stream and a second model call on every matched turn.
export function factQuestionCue(match: FactQuestion | null): string {
  if (!match) return "";
  const who = JSON.stringify(match.speaker);
  return [
    `[On record] ${who} is asked: ${JSON.stringify(match.question)}. What the party has on record about it, as it stands now:`,
    ...match.facts.map(({ fact }) => `- ${fact}`),
    `${who} answers in their own voice and never against these records: a rumour, a guess or an older account said earlier in the scene does not overrule them. What the records do not say, ${who} does not know for certain, and says so or offers it plainly as a guess.`,
  ].join("\n");
}
