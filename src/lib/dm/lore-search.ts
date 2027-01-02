import { toldFact } from "@/lib/world/news-told-logic";
import type { WorldLoreEntry } from "@/lib/dm/world-lore-logic";
import { markFences } from "@/lib/dm/world-lore-logic";
import { hasInlineDice } from "@/lib/dm/inline-dice-logic";
import { loreAsRolled } from "@/lib/db/inline-rolls";
import { campaignLanguage } from "@/lib/db/campaigns";
import { getDatabase } from "@/lib/db/core";
import { listLoreWithEmbeddings } from "@/lib/db/lore";
import { embed, similarityOf } from "@/lib/embeddings";
import { searchScenes } from "@/lib/dm/memory-index";
import { computeIdf, fuseRanked, lexicalScore } from "@/lib/dm/fusion-logic";
import { hasWorldDoc, worldView } from "@/lib/db/world-forge";
import { listPrepCards } from "@/lib/db/prep-cards";
import { getCampaignById } from "@/lib/db/campaigns";
import { bestPassage } from "@/lib/dm/passage";
import { isTurnNote } from "@/lib/dm/turn-notes";
import { placementOf } from "@/lib/dm/prep-logic";
import { parseRef, typeFor } from "@/lib/worldforge/model";
import { canonAdmits, canonMeaning, eventLine, secretStanding } from "@/lib/worldforge/canon";
import { fieldLines } from "@/lib/worldforge/time";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { accountOf } from "@/lib/worldforge/account";
import { secretReach } from "@/lib/worldforge/secret-reach";
import { sheetNamesById } from "@/lib/db/sheets";
import { normalizeReach, powerWords } from "@/lib/dm/faction-logic";
import { ruledSentence } from "@/lib/world/ruler-logic";
import { rulerReader } from "@/lib/world/ruler";
import { standingSentences } from "@/lib/world/standing-logic";
import { subjectSentence } from "@/lib/world/subject-logic";
import { culturesSaid, cultureTies } from "@/lib/worldforge/culture-ties";

// search_lore: the DM's world-knowledge search. One query runs against
// every canon source at once: the lead's world lore entries, the
// server-tracked fact register, public party notes, the semantic chapter
// memory, and the prep cards an imported storyboard left (DM-only, issue
// #301). recall_story remains the tool for "what happened in chapter N";
// this one answers "what is true about X".
//
// A long body answers with the passage nearest the query rather than its
// opening (issue #302, src/lib/dm/passage.ts); the whole entry is still one
// read_card or one lore page away.
//
// WorldForge's records follow the canon policy every model path shares
// (src/lib/worldforge/canon.ts, audit WF-14): a retired entry or event is left
// out, and a draft or alternate one answers with a canon line saying what it
// is, so the DM never takes another telling for history. Secrets answer too,
// each saying whether the party has learned it.

export const searchLoreTool = {
  type: "function",
  function: {
    name: "search_lore",
    description:
      "Search the campaign's established canon: world lore, tracked facts, party notes, past chapters, and an imported storyboard's GM-only prep cards. Call it before inventing details about places, factions, history, or NPCs that may already be established. A long entry answers with the passage nearest the query.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        query: {
          type: "string",
          description: "What to look up about the world, its people, places, or history.",
        },
        category: {
          type: "string",
          enum: [
            "geography",
            "factions",
            "history",
            "magic",
            "culture",
            "religion",
            "npc",
            "location",
            "promise",
            "any",
          ],
          description: "A filter; 'any' searches everything.",
        },
      },
      required: ["query"],
    },
  },
} as const;

const RESULT_LIMIT = 8;
const TEXT_CLIP = 400;

// Fact categories that a tool-call category filter maps onto.
const FACT_CATEGORY_MAP: Record<string, string[]> = {
  npc: ["npc"],
  location: ["location"],
  promise: ["promise"],
  geography: ["location", "world"],
  factions: ["world", "npc"],
  history: ["world", "lore"],
  magic: ["lore", "world"],
  culture: ["lore", "world"],
  religion: ["lore", "world"],
};

// One candidate from any source. Everything competes in a single fused
// ranking: previously each source was scored on whichever scale happened to
// apply (cosine when it had an embedding, a keyword fraction when it did
// not, and searchScenes' own similarity for chapters), then all four were
// sorted against each other as though those numbers meant the same thing.
type LoreCandidate = {
  id: string;
  source: string;
  ref: string;
  text: string;
  // What lexical scoring reads, which is usually wider than the shown text.
  haystack: string;
  embedding: Buffer | null;
  // Pre-computed similarity for sources that already did the cosine work.
  similarity?: number | null;
  // What a WorldForge record that is not canon is (canonMeaning), shown with
  // the result.
  canon?: string;
  // A lore entry with [[dice]] in it, rolled only if it is among the results
  // (src/lib/db/inline-rolls.ts), so the model reads numbers.
  lore?: WorldLoreEntry;
};

export async function handleSearchLore(
  campaignId: string,
  rawArguments: string,
): Promise<ToolResult> {
  let args: { query?: unknown; category?: unknown };
  try {
    args = JSON.parse(rawArguments || "{}");
  } catch (error) {
    return badArguments("Invalid arguments: search_lore needs a query.", error, rawArguments);
  }
  const query = String(args.query ?? "").trim();
  if (!query) {
    return { error: "Give a query describing what to look up.", retry: true };
  }
  const category = String(args.category ?? "any");

  let queryVector: Float32Array | null = null;
  try {
    [queryVector] = await embed([query], { query: true });
  } catch (error) {
    // Keyword fallback carries the search.
    console.error("[lore-search] embedding failed", error);
  }

  const candidates: LoreCandidate[] = [];
  const db = getDatabase();
  const language = campaignLanguage(campaignId);
  // The passage of a body nearest the query, scored the way the ranking
  // scores (lexical, against the query's own terms); the head when nothing
  // in the body answers.
  const passageIdf = computeIdf([query], language);
  const passage = (body: string) => bestPassage(body, (text) => lexicalScore(query, text, passageIdf, language), TEXT_CLIP);

  // Lead-authored world lore.
  if (
    category === "any" ||
    ["geography", "factions", "history", "magic", "culture", "religion"].includes(category)
  ) {
    for (const { entry, embedding } of listLoreWithEmbeddings(campaignId)) {
      if ((category !== "any" && entry.category !== category) || (entry.canon && !canonAdmits(entry.canon, "play"))) {
        continue;
      }
      candidates.push({
        id: `lore:${entry.id}`,
        source: "world lore",
        ref: `${entry.category}: ${entry.title}`,
        text: passage(markFences(entry.body)),
        haystack: `${entry.title} ${entry.tags.join(" ")} ${entry.body}`,
        embedding,
        ...(entry.canon ? { canon: canonMeaning(entry.canon) } : {}),
        ...(hasInlineDice(entry.body) ? { lore: entry } : {}),
      });
    }
  }

  // The prep cards of an imported storyboard (src/lib/db/prep-cards.ts):
  // DM-only, like the arc they feed, and the DM is the caller. Each says
  // where it stands in the arc, so a card the render held back for room
  // still surfaces when the scene reaches it.
  if (category === "any" || ["history", "geography", "location", "npc"].includes(category)) {
    const arc = getCampaignById(campaignId)?.storyArc ?? null;
    for (const card of listPrepCards(campaignId)) {
      const placement = placementOf(arc, card.cardId);
      // Found below as the WorldForge secret it uses, with who keeps it. One
      // the arc holds is listed for its place in it.
      if (card.secretId && category === "any" && !placement) {
        continue;
      }
      const standing =
        placement?.kind === "beat"
          ? `beat ${placement.number}, ${placement.status}`
          : placement?.kind === "event"
            ? `planned event ${placement.id}, ${placement.status}`
            : card.role;
      candidates.push({
        id: `prep:${card.id}`,
        source: "prep card (GM-only storyboard)",
        ref: `${card.title} (${standing}; read_card ${placement?.kind === "event" ? placement.id : placement?.kind === "beat" ? placement.number : `"${card.title}"`} for the whole card)`,
        text: passage(`${card.trigger ? `When: ${card.trigger}\n\n` : ""}${card.body || card.title}${card.cues ? `\n\n${card.cues}` : ""}`),
        haystack: `${card.title} ${card.trigger} ${card.cues} ${card.body}`,
        embedding: null,
      });
    }
  }

  // The table's WorldForge (src/lib/worldforge/model.ts): each entry's
  // article, fields and hidden truth, and the dated events of its history.
  // The DM is the caller, so the hidden truths come too, marked as such; a
  // retired entry is history the world no longer holds to.
  if (category === "any" || ["npc", "location", "factions", "history", "geography", "culture", "religion", "magic"].includes(category)) {
    for (const candidate of worldForgeCandidates(campaignId, category)) {
      candidates.push(candidate);
    }
  }

  // Server-tracked facts (DM-only facts included; the DM is the caller).
  const factCategories = category === "any" ? null : (FACT_CATEGORY_MAP[category] ?? null);
  const factRows = db
    .prepare(
      `SELECT id, category, subject, fact, known_by, source, embedding FROM world_facts
       WHERE campaign_id = ? AND status = 'active'`,
    )
    .all(campaignId) as Array<{
    id: string;
    category: string;
    subject: string;
    fact: string;
    known_by: string;
    source: string;
    embedding: Buffer | null;
  }>;
  for (const row of factRows) {
    if (isTurnNote({ subject: row.subject, knownBy: row.known_by })) {
      continue;
    }
    if (factCategories && !factCategories.includes(row.category)) {
      continue;
    }
    // What the party heard is told as they heard it, so no secret behind it,
    // an arc's own name among them, reads as something they know.
    const told = toldFact(row);
    candidates.push({
      id: `fact:${row.id}`,
      source: "fact",
      ref: `${row.category}${told.subject ? `: ${told.subject}` : ""}`,
      text: told.fact.slice(0, TEXT_CLIP),
      haystack: `${row.subject} ${row.fact}`,
      embedding: row.embedding,
    });
  }

  // Public active party notes (never private notes or pending suggestions).
  const noteRows = db
    .prepare(
      `SELECT id, title, body, embedding FROM campaign_notes
       WHERE campaign_id = ? AND character_id IS NULL
         AND visibility = 'public' AND status = 'active'`,
    )
    .all(campaignId) as Array<{
    id: string;
    title: string;
    body: string;
    embedding: Buffer | null;
  }>;
  for (const row of noteRows) {
    candidates.push({
      id: `note:${row.id}`,
      source: "party note",
      ref: row.title || "note",
      text: passage(row.body),
      haystack: `${row.title} ${row.body}`,
      embedding: row.embedding,
    });
  }

  // Chapter memory: verbatim scenes from the semantic index, already fused
  // and MMR-diversified in searchScenes. They join the same pool so a
  // transcript excerpt can genuinely outrank a lore entry.
  try {
    const scenes = await searchScenes(campaignId, query);
    for (const scene of scenes) {
      candidates.push({
        id: `scene:${scene.chapterIndex}:${scene.seqStart}`,
        source: "past chapter",
        ref: `chapter ${scene.chapterIndex}`,
        text: scene.text.slice(0, TEXT_CLIP),
        haystack: scene.text,
        embedding: null,
        similarity: scene.similarity || null,
      });
    }
  } catch {
    // Chapter memory unavailable; the other sources still answer.
  }

  const idf = computeIdf(candidates.map((candidate) => candidate.haystack), language);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const results = fuseRanked(
    candidates.map((candidate) => ({
      id: candidate.id,
      lexical: lexicalScore(query, candidate.haystack, idf, language),
      similarity:
        candidate.similarity !== undefined
          ? candidate.similarity
          : similarityOf(queryVector, candidate.embedding),
    })),
    { limit: RESULT_LIMIT },
  )
    .map((id) => byId.get(id))
    .filter((candidate): candidate is LoreCandidate => candidate !== undefined)
    .map(({ source, ref, text, canon, lore }) => ({
      source,
      ref,
      text: lore ? passage(markFences(loreAsRolled(campaignId, lore).body)) : text,
      ...(canon ? { canon } : {}),
    }));
  if (!results.length) {
    return {
      results: [],
      note: "Nothing established matches. You may invent this detail freely; keep it consistent with what you do know.",
    };
  }
  return {
    results,
    // Retrieval has no relevance cut-off (fusion-logic.ts).
    // A past chapter's scene is the play of that chapter, in the present
    // tense, whatever has happened since (src/lib/dm/recall.ts says the
    // same of its excerpts). Said only when one is among the results.
    note: `These are established canon, nearest to your query first; some may not concern it. Stay strictly consistent with every one that does. ${results.some((result) => result.source === "past chapter") ? "A past chapter result is the play of that chapter, as things stood then: where your game state, a tracked fact or a later chapter says something has changed since, the change is how things stand now. " : ""}One with a canon line is not established: follow what that line says. If none does, this detail is not established and you may invent it, consistent with what you do know.`,
  };
}

const SHELF_CATEGORY: Record<string, string[]> = {
  npc: ["npc"],
  location: ["location", "geography"],
  faction: ["factions"],
  lore: ["history", "magic", "culture", "religion", "geography"],
};

function worldForgeCandidates(campaignId: string, category: string): LoreCandidate[] {
  if (!hasWorldDoc(campaignId)) {
    return [];
  }
  const { doc, entities } = worldView(campaignId);
  const out: LoreCandidate[] = [];
  const inCategory = (shelf: string) => category === "any" || (SHELF_CATEGORY[shelf] ?? []).includes(category);
  // Who rules a place is told as the location line tells it (prompt.ts): one
  // by a hidden tie, or by a group the party has not heard of, is a secret.
  let rulerAt: ReturnType<typeof rulerReader> | null = null;
  const ruled = (entity: (typeof entities)[number]): string => {
    const said = ruledSentence(entity.table);
    if (!said) return "";
    rulerAt ??= rulerReader(campaignId, doc.links);
    const ruler = rulerAt(entity.id);
    return ruler?.open && !ruler.faction.hidden ? said : `(secretly: ${said})`;
  };
  // Whose culture a Cast member or a group is of, where they are from and
  // whose subject they are (the factions design, step 5): facts no field or
  // article says, told only to a search that finds the entry. What the world
  // does not know (a hidden tie, a ruler nobody has heard of, a culture's
  // entry or a place kept from the players) is a secret, and a land that is
  // retired is history the world no longer holds to, so it is not told.
  const secretly = (said: string) => (said ? `(secretly: ${said})` : "");
  let facts: { linksFrom: Map<string, typeof doc.links>; cultures: Map<string, (typeof entities)[number]>; names: Map<string, string>; places: Map<string, (typeof entities)[number]> } | null = null;
  const belongs = (entity: (typeof entities)[number]): string => {
    if (entity.shelf !== "npc" && (entity.shelf !== "faction" || entity.table.god)) return "";
    if (!facts) {
      facts = { linksFrom: new Map(), cultures: new Map(), names: new Map(entities.map((other) => [other.ref, other.name])), places: new Map(entities.filter((other) => other.shelf === "location").map((other) => [other.name, other])) };
      for (const link of doc.links) facts.linksFrom.set(link.from, [...(facts.linksFrom.get(link.from) ?? []), link]);
      for (const other of entities) {
        if (other.shelf === "lore" && other.table.category === "culture" && canonAdmits(other.entry.canon, "play")) facts.cultures.set(other.ref, other);
      }
    }
    const { linksFrom, cultures, names, places } = facts;
    const nameOf = (ref: string) => names.get(ref) ?? "";
    const culture = culturesSaid(cultureTies(linksFrom.get(entity.ref) ?? [], entity.ref, nameOf, (ref) => cultures.has(ref)).map((tie) => (cultures.get(tie.to)?.table.visibility === "dm" ? { ...tie, hidden: true } : tie)), nameOf);
    const { homeland: from, subjectByHomeland, subjectByHome } = entity.table;
    const land = places.get(String(from ?? ""));
    const seat = places.get(String(subjectByHomeland ?? subjectByHome ?? ""));
    const unknown = (place: typeof land) => Boolean(place?.table.hidden && !place.table.visited && !place.table.here);
    const homeland = land && canonAdmits(land.entry.canon, "play") ? `Homeland: ${from}.` : "";
    const subject = seat && canonAdmits(seat.entry.canon, "play") ? subjectSentence(entity.table) : "";
    return [
      culture.open,
      secretly(culture.secret),
      entity.table.homelandSecret || unknown(land) ? secretly(homeland) : homeland,
      entity.table.subjectSecret || unknown(seat) ? secretly(subject) : subject,
    ].filter(Boolean).join(" ");
  };
  for (const entity of entities) {
    if (!canonAdmits(entity.entry.canon, "play") || !inCategory(entity.shelf)) {
      continue;
    }
    const type = typeFor(doc, entity.shelf, entity.entry.typeId);
    const fields = fieldLines(type, entity.entry, doc.calendars, false)
      .map(({ def, text }) => `${def.name}: ${text}`)
      .join("; ");
    const article = accountOf(entity);
    const kept =
      entity.shelf === "location" ? ruled(entity)
      : entity.shelf === "faction" && entity.table.reach ? `${powerWords({ power: Number(entity.table.power), reach: normalizeReach(entity.table.reach) })}.`
      : "";
    // How a group stands with the others and where it is outlawed (the
    // factions design, step 3): the block names only the ties of the scene,
    // so the rest is answered here. What the world does not know is a secret.
    const stands = entity.shelf === "faction" ? standingSentences(entity.table) : { open: "", secret: "" };
    const body = [article, fields, kept, belongs(entity), stands.open, secretly(stands.secret), entity.entry.hiddenTruth ? `(secretly: ${entity.entry.hiddenTruth})` : ""].filter(Boolean).join(" ");
    if (!body.trim()) {
      continue;
    }
    out.push({
      id: `world:${entity.ref}`,
      source: "worldforge",
      ref: `${type.name}: ${entity.name}`,
      text: body.slice(0, TEXT_CLIP),
      haystack: `${entity.name} ${entity.aliases.join(" ")} ${entity.entry.aliases.join(" ")} ${entity.tags.join(" ")} ${body}`,
      embedding: null,
      ...(entity.entry.canon !== "canon" ? { canon: canonMeaning(entity.entry.canon) } : {}),
    });
  }
  const nameOf = new Map(entities.filter((entity) => canonAdmits(entity.entry.canon, "play")).map((entity) => [entity.ref, entity.name]));
  if (category === "any" || category === "history") {
    for (const event of doc.events.filter((entry) => canonAdmits(entry.canon, "play"))) {
      const names = event.refs.map((ref) => nameOf.get(ref)).filter(Boolean).join(", ");
      out.push({
        id: `world-event:${event.id}`,
        source: "worldforge timeline",
        ref: eventLine(event, doc.calendars, true),
        text: `${event.body}${names ? ` (involves ${names})` : ""}`.slice(0, TEXT_CLIP),
        haystack: `${event.title} ${event.era} ${event.body} ${names}`,
        embedding: null,
        ...(event.canon !== "canon" ? { canon: canonMeaning(event.canon) } : {}),
      });
    }
  }
  // Secrets, each saying where it stands with the party: one it has learned
  // is established for it, one told to some characters is theirs alone, the
  // rest are the DM's alone.
  const heroes = doc.secrets.some((secret) => secretReach(secret) === "some") ? sheetNamesById(campaignId) : new Map<string, string>();
  for (const secret of doc.secrets) {
    const subject = parseRef(secret.subject);
    if (category !== "any" && !(subject && inCategory(subject.shelf))) {
      continue;
    }
    const about = nameOf.get(secret.subject) ?? "";
    const knowers = secret.knownBy.map((ref) => nameOf.get(ref)).filter(Boolean).join(", ");
    out.push({
      id: `world-secret:${secret.id}`,
      source: "worldforge secret",
      ref: `${secret.title}${about ? ` (about ${about})` : ""}`,
      text: `${secretStanding(secret, (id) => heroes.get(id) ?? "")}.${secret.notes ? ` ${secret.notes}` : ""}${knowers ? ` Known by ${knowers}.` : ""}`.slice(0, TEXT_CLIP),
      haystack: `${secret.title} ${about} ${secret.notes} ${knowers}`,
      embedding: null,
    });
  }
  return out;
}
