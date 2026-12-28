import type { Campaign } from "@/lib/db/campaigns";
import { getCampaignById } from "@/lib/db/campaigns";
import { listMessagesInSeqRange } from "@/lib/db/messages";
import { listSheets } from "@/lib/db/sheets";
import { worldView, updateWorldEntity, patchWorldDoc } from "@/lib/db/world-forge";
import { applyForge } from "@/lib/db/world-forge-io";
import { claimProposalRun, endedSessions, finishProposalRun, getProposalRun, saveProposals } from "@/lib/db/session-proposals";
import { publishEphemeral } from "@/lib/events";
import { ask } from "@/lib/dm/world-ai";
import { handleAdjustReputation } from "@/lib/dm/faction-tools";
import { recordsChanged } from "@/lib/workshop/record-events";
import { rowHash } from "@/lib/worldforge/ops";
import { AI_DRAFT_TAG } from "@/lib/provenance/provenance-logic";
import { parseRef } from "@/lib/worldforge/model";
import { secretReach } from "@/lib/worldforge/secret-reach";
import {
  CHUNKS_MAX,
  appendNote,
  chunkLines,
  fallbackProposals,
  mergeProposals,
  newRef,
  proposalMessages,
  readProposalReply,
  transcriptLines,
  type Proposal,
  type WorldDigest,
} from "@/lib/worldforge/session-proposals-logic";

// Reads a session that ended and proposes what the campaign's world should
// learn from it (the rules: src/lib/worldforge/session-proposals-logic.ts).
// It runs on its own after the session's end, never inside a turn, and
// costs the narrator's prompt nothing: the storyteller's helper model reads
// the session a chunk at a time, one call each. When no model answers the
// first chunk, the names the session says that the world lacks are offered
// instead. Nothing is written to the world until the GM applies a proposal.

function digestOf(campaignId: string): WorldDigest {
  const { doc, entities } = worldView(campaignId);
  return {
    entries: entities.map((entity) => ({ ref: entity.ref, name: entity.name, aliases: entity.aliases })),
    types: doc.types.map((type) => ({ id: type.id, name: type.name, shelf: type.shelf })),
    // One told to some characters is left out: they talk of it at the table,
    // which reads as learned, and applying that would tell everyone. The
    // Secrets view tells the rest when the GM means to.
    secrets: doc.secrets.filter((secret) => secretReach(secret) === "none").map((secret) => ({ id: secret.id, title: secret.title })),
    factions: entities.filter((entity) => entity.shelf === "faction").map((entity) => entity.name),
  };
}

function sessionLines(campaignId: string, fromSeq: number, toSeq: number) {
  const heroes = new Map(listSheets(campaignId).map((sheet) => [sheet.id, sheet.name]));
  return transcriptLines(
    listMessagesInSeqRange(campaignId, fromSeq, toSeq).map((message) => ({
      seq: message.seq,
      authorType: message.authorType,
      who:
        message.authorType === "dm"
          ? message.speaker && message.speaker.kind !== "narrator"
            ? message.speaker.name
            : "Storyteller"
          : (message.characterId && heroes.get(message.characterId)) || "A player",
      content: message.content,
    })),
  );
}

export async function readSession(campaign: Campaign, sessionNumber: number): Promise<{ proposals: Proposal[]; source: string } | { error: string }> {
  const span = endedSessions(campaign.id).find((entry) => entry.number === sessionNumber);
  if (!span) return { error: "That session has not ended, or never was." };
  const lines = sessionLines(campaign.id, span.fromSeq, span.toSeq);
  if (!lines.length) return { proposals: [], source: "model" };
  const world = digestOf(campaign.id);
  const heroes = listSheets(campaign.id).map((sheet) => sheet.name);
  const chunks = chunkLines(lines);
  const lists: Proposal[][] = [];
  for (const [index, chunk] of chunks.slice(0, CHUNKS_MAX).entries()) {
    const reply = await ask(campaign, proposalMessages(chunk, world, sessionNumber));
    if (typeof reply !== "string") {
      // No model, or none answering: the names, read without one.
      if (index === 0) return { proposals: fallbackProposals(lines, world, heroes), source: "names" };
      break;
    }
    lists.push(readProposalReply(reply, chunk, world));
  }
  const proposals = mergeProposals(lists.map((list) => list.map((proposal) => ({ ...proposal, source: "model" as const }))));
  return { proposals, source: chunks.length > CHUNKS_MAX || lists.length < Math.min(chunks.length, CHUNKS_MAX) ? "model,partly" : "model" };
}

// Starts a session's reading in the background, once at a time. Tells the
// GM's seats when the list is ready. False when it is already being read.
export function queueSessionProposals(campaignId: string, sessionNumber: number): boolean {
  if (!claimProposalRun(campaignId, sessionNumber)) return false;
  void (async () => {
    const campaign = getCampaignById(campaignId);
    if (!campaign) return;
    try {
      const outcome = await readSession(campaign, sessionNumber);
      finishProposalRun(campaignId, sessionNumber, outcome);
    } catch {
      finishProposalRun(campaignId, sessionNumber, { error: "The session could not be read. Try again." });
    }
    const run = getProposalRun(campaignId, sessionNumber);
    publishEphemeral(campaignId, "world_proposals_ready", { session: sessionNumber, count: run?.proposals.filter((entry) => entry.status === "open").length ?? 0 });
  })();
  return true;
}

// The GM's own words for a proposal, taken in the list before applying.
export type ProposalEdit = { id: string; name?: string; typeId?: string; summary?: string; label?: string; text?: string; direction?: "up" | "down" };

export type ApplyReport = { applied: string[]; failed: Array<{ id: string; why: string }> };

// Applies the ticked proposals, each with the GM's edits, through the paths
// the world already writes by: the forge's apply for new entries and links,
// the entry's own save (three-way, so a GM's newer words are never written
// over: a note is added after them) for notes, the secrets slice for a
// secret the party learned, adjust_reputation's own step for standing.
export function applyProposals(campaign: Campaign, sessionNumber: number, edits: ProposalEdit[]): ApplyReport | { error: string; status: number } {
  const run = getProposalRun(campaign.id, sessionNumber);
  if (!run || run.status !== "ready") return { error: "That session's proposals are not ready.", status: 404 };
  const byId = new Map(run.proposals.map((proposal) => [proposal.id, proposal]));
  const chosen = edits.map((edit) => ({ edit, proposal: byId.get(edit.id) })).filter((pair): pair is { edit: ProposalEdit; proposal: Proposal } => Boolean(pair.proposal && pair.proposal.status === "open"));
  const report: ApplyReport = { applied: [], failed: [] };
  const merged = (proposal: Proposal, edit: ProposalEdit): Proposal => {
    switch (proposal.kind) {
      case "new":
        return { ...proposal, name: edit.name?.trim() || proposal.name, typeId: edit.typeId || proposal.typeId, summary: edit.summary ?? proposal.summary };
      case "link":
        return { ...proposal, label: edit.label || proposal.label };
      case "note":
        return { ...proposal, text: edit.text?.trim() || proposal.text };
      case "standing":
        return { ...proposal, direction: edit.direction ?? proposal.direction };
      default:
        return proposal;
    }
  };
  const picked = chosen.map(({ proposal, edit }) => merged(proposal, edit));

  // New entries and links in one forge apply, so a link may join two
  // entries this same apply makes.
  const news = picked.filter((proposal) => proposal.kind === "new");
  const links = picked.filter((proposal) => proposal.kind === "link");
  if (news.length || links.length) {
    const forged = applyForge(campaign.id, {
      // One a model proposed carries the ai-draft tag, the drafted-by-a-model
      // provenance a record with no data of its own keeps
      // (src/lib/provenance/provenance-logic.ts); one read from the names
      // alone, with no model, is the GM's own pick.
      entities: news.map((proposal) => (proposal.kind === "new" ? { key: proposal.id, name: proposal.name, typeId: proposal.typeId, summary: proposal.summary, aliases: [], hiddenTruth: "", tags: proposal.source === "model" ? [AI_DRAFT_TAG] : [] } : null)),
      links: links.map((proposal) => {
        if (proposal.kind !== "link") return null;
        const end = (ref: string) => {
          if (!ref.startsWith("new:")) return ref;
          // By the name the list proposed, so a new entry the GM renamed
          // before applying still takes its links.
          const made = news.find((entry) => {
            const proposed = byId.get(entry.id);
            return proposed?.kind === "new" && newRef(proposed.name) === ref;
          });
          return made?.id ?? ref;
        };
        return { from: end(proposal.from), to: end(proposal.to), label: proposal.label, fromName: proposal.fromName, toName: proposal.toName };
      }),
      stubs: [],
    });
    for (const made of forged.made) report.applied.push(made.key);
    for (const failed of forged.failed) report.failed.push({ id: failed.key, why: failed.error });
    // A link is applied when the world holds it now, its new ends read as
    // the entries this apply made; the forge's report says why one is not.
    const madeRefs = new Map(forged.made.map((row) => [row.key, row.ref]));
    const refOf = (ref: string) => {
      if (!ref.startsWith("new:")) return ref;
      const entry = news.find((candidate) => {
        const proposed = byId.get(candidate.id);
        return proposed?.kind === "new" && newRef(proposed.name) === ref;
      });
      return entry ? (madeRefs.get(entry.id) ?? "") : "";
    };
    const held = worldView(campaign.id).doc.links;
    for (const proposal of links) {
      if (proposal.kind !== "link") continue;
      const from = refOf(proposal.from);
      const to = refOf(proposal.to);
      if (from && to && held.some((link) => link.from === from && link.to === to && link.label === proposal.label)) report.applied.push(proposal.id);
      else report.failed.push({ id: proposal.id, why: forged.linksLeft.find((link) => link.label === proposal.label)?.why ?? "it could not be linked" });
    }
  }

  for (const proposal of picked) {
    if (proposal.kind === "note") {
      const entity = worldView(campaign.id).entities.find((entry) => entry.ref === proposal.ref);
      if (!entity) {
        report.failed.push({ id: proposal.id, why: "that entry is no longer in the world" });
        continue;
      }
      // A lore entry's words are its body; every other entry's, its article.
      const key = parseRef(proposal.ref)?.shelf === "lore" ? "text" : "article";
      const current = key === "text" ? entity.text : entity.entry.article;
      const written = updateWorldEntity(campaign.id, proposal.ref, { [key]: appendNote(current, proposal.text, sessionNumber), base: { [key]: current } } as Parameters<typeof updateWorldEntity>[2]);
      if ("error" in written) report.failed.push({ id: proposal.id, why: written.error });
      else report.applied.push(proposal.id);
    } else if (proposal.kind === "secret") {
      const { doc } = worldView(campaign.id);
      const secret = doc.secrets.find((entry) => entry.id === proposal.secretId);
      if (!secret) {
        report.failed.push({ id: proposal.id, why: "that secret is no longer in the world" });
        continue;
      }
      // Told to some since the session was read.
      if (secretReach(secret) === "some") {
        report.failed.push({ id: proposal.id, why: "that secret was told to some characters only. Tell the rest of the party from Secrets" });
        continue;
      }
      const { conflicts } = patchWorldDoc(campaign.id, { ops: { secrets: { upsert: [{ row: { ...secret, partyKnows: true }, base: rowHash(secret) }], remove: [] } } });
      if (conflicts.length) report.failed.push({ id: proposal.id, why: conflicts.join(" ") });
      else report.applied.push(proposal.id);
    } else if (proposal.kind === "standing") {
      const result = handleAdjustReputation(campaign, JSON.stringify({ faction: proposal.faction, delta: proposal.direction === "up" ? 1 : -1, reason: proposal.quote.text }));
      if ("error" in result) report.failed.push({ id: proposal.id, why: String(result.error) });
      else report.applied.push(proposal.id);
    }
  }

  const applied = new Set(report.applied);
  saveProposals(
    campaign.id,
    sessionNumber,
    run.proposals.map((proposal) => (applied.has(proposal.id) ? { ...merged(proposal, edits.find((edit) => edit.id === proposal.id) ?? { id: proposal.id }), status: "applied" as const } : proposal)),
  );
  if (report.applied.length) {
    publishEphemeral(campaign.id, "world_updated", { at: Date.now() });
    recordsChanged(campaign.id, "npc", "lore", "location", "faction", "world");
  }
  return report;
}

export function dismissProposals(campaignId: string, sessionNumber: number, ids: string[]): boolean {
  const run = getProposalRun(campaignId, sessionNumber);
  if (!run) return false;
  const gone = new Set(ids);
  saveProposals(campaignId, sessionNumber, run.proposals.map((proposal) => (gone.has(proposal.id) && proposal.status === "open" ? { ...proposal, status: "dismissed" as const } : proposal)));
  return true;
}
