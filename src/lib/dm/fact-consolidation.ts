import { campaignLanguage } from "@/lib/db/campaigns";
import { listActiveFacts, listActiveFactVectors } from "@/lib/db/facts";
import { sheetNamesById } from "@/lib/db/sheets";
import { bufferToVector, cosine, embed } from "@/lib/embeddings";
import { embedPendingFacts } from "@/lib/dm/memory-index";
import { computeIdf, fuseRanked, lexicalScore } from "@/lib/dm/fusion-logic";
import { chunkScenes, type ChunkableMessage } from "@/lib/dm/scene-logic";
import { isTurnNote } from "@/lib/dm/turn-notes";
import { renderFactsOnFile, type ShownFact } from "@/lib/dm/fact-consolidation-logic";

// The facts on file an extraction call is handed (chapter close, history
// compaction; src/lib/dm/fact-consolidation-logic.ts), nearest to the
// passage it summarizes first: those are the ones its new facts may repeat,
// update or contradict. Ranked by the same fusion as retrieval, each fact's
// vector against the passage's scene pieces and its words against the
// passage's, with no cut-off; the rest follow newest first, and the fact
// sheet's budget decides how many are shown.
export async function factsOnFileFor(
  campaignId: string,
  messages: ChunkableMessage[],
): Promise<{ text: string; shown: ShownFact[] }> {
  // What one character alone knows stays off the list: the call writes facts
  // the whole party reads, and would be handed it to reword as one.
  // Nor do the notes the server left the next turn (turn-notes.ts).
  const facts = listActiveFacts(campaignId).filter((fact) => !Array.isArray(fact.knownBy) && !isTurnNote(fact));
  if (!facts.length) {
    return { text: "", shown: [] };
  }
  const pieces = chunkScenes(messages, sheetNamesById(campaignId)).map((scene) => scene.text);
  const similarity = new Map<string, number>();
  if (pieces.length) {
    try {
      await embedPendingFacts(campaignId);
      const pieceVectors = await embed(pieces);
      for (const row of listActiveFactVectors(campaignId)) {
        const vector = bufferToVector(row.embedding);
        if (vector) {
          similarity.set(row.id, Math.max(...pieceVectors.map((piece) => cosine(piece, vector))));
        }
      }
    } catch (error) {
      // No embedder on this host: words and recency carry the ranking.
      console.error("[fact-consolidation] embedding failed", error);
    }
  }
  const passage = pieces.join("\n\n");
  const haystack = (fact: (typeof facts)[number]) => `${fact.subject} ${fact.fact}`;
  const language = campaignLanguage(campaignId);
  const idf = computeIdf(facts.map(haystack), language);
  const ranked = fuseRanked(
    facts.map((fact) => ({
      id: fact.id,
      lexical: lexicalScore(passage, haystack(fact), idf, language),
      similarity: similarity.get(fact.id) ?? null,
    })),
    { limit: facts.length },
  );
  // A stable sort: the unranked keep their newest-first order behind the
  // ranked ones.
  const position = new Map(ranked.map((id, at) => [id, at]));
  return renderFactsOnFile(
    facts.slice().sort((a, b) => (position.get(a.id) ?? ranked.length) - (position.get(b.id) ?? ranked.length)),
  );
}
