import type { Campaign } from "@/lib/db/campaigns";
import type { CampaignMessage } from "@/lib/db/messages";
import { hasWorldDoc, loreAliasesOf, worldView } from "@/lib/db/world-forge";
import { similarityOf } from "@/lib/embeddings";
import { canonAdmits } from "@/lib/worldforge/canon";
import { activateLore, orderPinned, planLorePicks, type KeyText, type WorldLinkEnds, type WorldName } from "@/lib/dm/lore-keys-logic";
import { selectLore, type LoreMoment } from "@/lib/dm/lore-selection";
import { loreExcerpt, renderLoreBlock, type LoreTrace, type WorldLoreEntry } from "@/lib/dm/world-lore-logic";
import { computeIdf, lexicalScore } from "@/lib/dm/fusion-logic";
import { clipKeepingEnds } from "@/lib/dm/ask-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings";

// The WORLD LORE block of one turn, from the entries the turn may read: the
// pinned ones, the ones the recent turns name by a key or reach by a link
// (src/lib/dm/lore-keys-logic.ts), and the close matches lore-selection.ts
// keeps, laid out inside the budget by the author's priority. Shared by the
// turn (src/lib/dm/context-retrieval.ts) and the GM's "What the storyteller
// sees" preview (src/app/api/campaigns/[campaignId]/lore/preview/route.ts),
// so the preview is the turn's own choice and not a second one.

// How much of the recent turns the keys read: the newest message whole
// enough to keep its end, and the few before it. Keys are names, so a short
// window is enough, and a long one would keep a place named an hour ago
// riding every turn.
const KEY_NEWEST_CHARS = 1_200;
const KEY_RECENT_CHARS = 1_600;
const KEY_RECENT_MESSAGES = 5;

export function buildKeyText(
  campaign: Pick<Campaign, "scene">,
  history: Array<Pick<CampaignMessage, "content">>,
): KeyText {
  const said = history.map((message) => message.content ?? "").filter((text) => text.trim());
  const newest = said.at(-1) ?? "";
  const recent = said.slice(-1 - KEY_RECENT_MESSAGES, -1).join("\n");
  return {
    newest: clipKeepingEnds(newest, KEY_NEWEST_CHARS, Math.round(KEY_NEWEST_CHARS * 0.4), () => " "),
    scene: campaign.scene ?? "",
    recent: recent.length > KEY_RECENT_CHARS ? recent.slice(-KEY_RECENT_CHARS) : recent,
  };
}

// The names and links WorldForge holds for the keys: every entry that is not
// lore, by its names, and every link between two entries. A retired entry is
// history the world no longer holds to, and is neither named nor followed.
function worldKeys(campaignId: string): { others: WorldName[]; links: WorldLinkEnds[]; aliases: Map<string, string[]> } {
  if (!hasWorldDoc(campaignId)) {
    return { others: [], links: [], aliases: new Map() };
  }
  const { doc, entities } = worldView(campaignId);
  const live = entities.filter((entity) => canonAdmits(entity.entry.canon, "play"));
  const refs = new Set(live.map((entity) => entity.ref));
  return {
    others: live
      .filter((entity) => entity.shelf !== "lore")
      .map((entity) => ({ ref: entity.ref, name: entity.name, aliases: [...entity.aliases, ...entity.entry.aliases] })),
    links: doc.links.filter((link) => refs.has(link.from) && refs.has(link.to)).map((link) => ({ from: link.from, to: link.to })),
    aliases: loreAliasesOf(campaignId, doc),
  };
}

export function loreForTurn(input: {
  campaignId: string;
  lore: Array<{ entry: WorldLoreEntry; embedding: Buffer | null }>;
  moment: LoreMoment;
  keys: KeyText;
  queryVector: Float32Array | null;
  askVector: Float32Array | null;
  budget: number;
  language: TableLanguage;
  // The entry as the block shows it, for the ones it shows whole (pinned and
  // picked): the turn rolls their [[dice]] (src/lib/db/inline-rolls.ts).
  show?: (entry: WorldLoreEntry) => WorldLoreEntry;
  // Only what rides whatever is said: the pinned entries, nothing picked.
  pinnedOnly?: boolean;
}): { text: string; trace: LoreTrace } {
  const { lore, moment, language } = input;
  if (input.pinnedOnly) {
    return renderLoreBlock({
      pinned: orderPinned(lore.map(({ entry }) => entry).filter((entry) => entry.pinned)).map(input.show ?? ((entry: WorldLoreEntry) => entry)),
      picked: [],
      budget: input.budget,
    });
  }
  const world = worldKeys(input.campaignId);
  const entries = lore.map(({ entry }) => entry);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const activation = activateLore({
    entries: entries.map((entry) => ({
      id: entry.id,
      title: entry.title,
      aliases: world.aliases.get(entry.id) ?? [],
      pinned: entry.pinned,
      priority: entry.priority ?? "normal",
      body: entry.body,
    })),
    others: world.others,
    links: world.links,
    text: input.keys,
  });
  const unpinned = lore.filter(({ entry }) => !entry.pinned);
  const selection = selectLore(
    unpinned.map(({ entry, embedding }) => ({
      id: entry.id,
      title: entry.title,
      tags: entry.tags,
      body: entry.body,
      similarity: similarityOf(input.queryVector, embedding),
      askSimilarity: similarityOf(input.askVector, embedding),
    })),
    moment,
    language,
  );
  const picks = planLorePicks({
    activation,
    matched: selection.picked.map((pick) => ({ id: pick.id, reason: pick.reason })),
    priorityOf: (id) => byId.get(id)?.priority ?? "normal",
  });
  const picked = new Set(picks.map((pick) => pick.id));
  const held = [
    ...activation.capped.filter((entry) => !picked.has(entry.id)).map((entry) => ({ id: entry.id, reason: entry.reason, close: true })),
    ...selection.held.filter((entry) => !picked.has(entry.id)),
  ];
  // A long body shows the passage nearest the moment, scored against the
  // query's own terms the way search_lore's passages are.
  const query = moment.query;
  const show = input.show ?? ((entry: WorldLoreEntry) => entry);
  const passageIdf = computeIdf([query], language);
  return renderLoreBlock({
    pinned: orderPinned(entries.filter((entry) => entry.pinned)).map(show),
    picked: picks.map((pick) => ({ entry: show(byId.get(pick.id)!), reason: pick.reason })),
    held: held.map((entry) => ({ entry: byId.get(entry.id)!, reason: entry.reason, close: entry.close })),
    budget: input.budget,
    excerpt: (entry, max) => loreExcerpt(entry, max, query ? (text) => lexicalScore(query, text, passageIdf, language) : undefined),
  });
}
