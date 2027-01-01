// Which factions the party is dealing with, for the GM's factions block and
// for the tool groups a compact call opens (issue 870): a faction named in
// recent play since its standing last moved, by its name or a member's, and
// the ones a chapter that just closed dealt with without its standing
// moving. The rules are in src/lib/dm/faction-logic.ts.
import { listFactions } from "@/lib/db/factions";
import { listRecentMessages } from "@/lib/db/messages";
import { listNpcs } from "@/lib/db/npcs";
import { getParty, setParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { factionsNamedSince, factionsToSettle, renderFactionsForPrompt, type Faction, type FactionMember, type NamedLine } from "@/lib/dm/faction-logic";
import { getActiveEncounter, getEncounterSource } from "@/lib/db/encounters";
import { findNamed } from "@/lib/language/text-logic";
import { placeFactionsFor } from "@/lib/world/place-changes";
import { getCurrentLocation } from "@/lib/db/locations";
import { lawBook, partyLawBook } from "@/lib/world/law";
import { outlawSaid } from "@/lib/world/outlaw-logic";
import { rulerHere } from "@/lib/world/ruler";
import { standingSaid } from "@/lib/world/standing-logic";
import { isNarration } from "@/lib/dm/ooc-question";

// The lines of play read for names: about the last few exchanges.
const RECENT_LINES = 40;

// `scene`: the factions the scene itself brings in, whatever the lines say:
// the one whose fight is on, the one that rules where the party stands (its
// law is the one that answers here: src/lib/world/ruler.ts), and the ones
// behind what has happened to that place and the places around it. A fight keeps whose it is
// where that group, or one it serves, says how it fights or is led
// (fight-prep-logic.ts readFightSource); one that says neither is brought in
// by its name in the lines, as any other group is.
//
// `recent`: the ones the lines name whether or not their standing has moved
// since. `named` starts again when it moves, so the mark asks for no second
// move; the party is still dealing with them, and the turn after a bargain is
// kept is no turn to forget what they want.
export type FactionAttention = { named: Map<string, number>; settle: string[]; scene: Set<string>; recent: Set<string> };

function sceneFactions(campaignId: string, factions: readonly Faction[]): Set<string> {
  const scene = new Set(placeFactionsFor(campaignId));
  const fight = getActiveEncounter(campaignId);
  const source = fight ? getEncounterSource(fight.id) : null;
  const whose = source ? findNamed(factions, source.name, (faction) => [faction.name]) : null;
  if (whose) scene.add(whose.id);
  const ruler = rulerHere(campaignId);
  if (ruler) scene.add(ruler.faction.id);
  return scene;
}

function membersOf(campaignId: string): FactionMember[] {
  return listNpcs(campaignId)
    .filter((npc) => npc.factionId)
    .map((npc) => ({ name: npc.name, factionId: npc.factionId }));
}

export function factionAttention(campaignId: string): FactionAttention {
  const factions = listFactions(campaignId);
  if (!factions.length) {
    return { named: new Map(), settle: [], scene: new Set(), recent: new Set() };
  }
  const messages = listRecentMessages(campaignId, RECENT_LINES);
  const lines: NamedLine[] = messages
    .filter((message) => message.authorType !== "system" && !message.content.startsWith("(ooc)"))
    .map((message) => ({ content: message.content, createdAt: message.createdAt }));
  const party = getParty(campaignId);
  const review = party.factionReview;
  // Shown until the GM has narrated once since the chapter closed.
  const settle = review && !messages.some((message) => isNarration(message) && message.createdAt > review.at) ? review.ids : [];
  const members = membersOf(campaignId);
  const recent = new Set(factionsNamedSince(factions, lines, members, {}).keys());
  return {
    named: factionsNamedSince(factions.filter((faction) => recent.has(faction.id)), lines, members, party.reputationMovedAt),
    settle,
    scene: sceneFactions(campaignId, factions),
    recent,
  };
}

// Whether a faction is in play now: its tools are offered unasked.
export function factionsInPlay(campaignId: string): boolean {
  const attention = factionAttention(campaignId);
  return attention.settle.length > 0 || attention.named.size > 0;
}

// At a chapter's close: the factions it dealt with whose standing did not
// move during it, kept for the next GM turn.
export function recordFactionReview(campaignId: string, transcript: string, chapterStartedAt: string, closedAt: string): void {
  const factions = listFactions(campaignId);
  if (!factions.length) {
    return;
  }
  const party = getParty(campaignId);
  const ids = factionsToSettle(factions, transcript, membersOf(campaignId), party.reputationMovedAt, chapterStartedAt);
  setParty(campaignId, { ...party, factionReview: ids.length ? { ids, at: closedAt } : null });
}

// The GM's factions block for a turn: every faction with the party's standing
// and rank, each god with its worshippers' favour, and what play has dealt
// with lately. `forTable`: the reply is read by every player (an answer out
// of character), so it is given who worships whom, nobody's favour, and none
// the party has not heard of.
export function factionsBlockFor(campaignId: string, options: { forTable?: boolean } = {}): string {
  const factions = listFactions(campaignId).filter((faction) => !options.forTable || !faction.hidden);
  if (!factions.length) {
    return "";
  }
  const party = getParty(campaignId);
  const characters = factions.some((faction) => faction.kind === "deity")
    ? listSheets(campaignId).filter((sheet) => !sheet.isCompanion).map((sheet) => ({ id: sheet.id, name: sheet.name }))
    : [];
  return renderFactionsForPrompt(factions, party.reputation, true, factionAttention(campaignId), { favour: options.forTable ? {} : party.favour, patrons: party.patrons, characters, namesOnly: options.forTable }, lawWords(campaignId, factions, options.forTable === true));
}

// What the block says of the law and of the ties between groups (the
// factions design, step 3; issue 1776): whether each group is outlawed
// where the party stands, and how two groups of the scene stand with one
// another. Asked of the one book every reader asks (src/lib/world/law.ts),
// once a turn and only for what the block lists. `forTable`: the words are
// read by every player, so only what the party knows of what the world
// knows: no secret warrant, no hidden tie, nothing of a group or a war it
// has not heard of.
function lawWords(campaignId: string, factions: readonly Faction[], forTable: boolean): { mark: (factionId: string) => string; tie: (fromId: string, toId: string) => string } {
  let book: ReturnType<typeof lawBook> | null = null;
  const read = () => (book ??= (forTable ? partyLawBook : lawBook)(campaignId));
  const here = getCurrentLocation(campaignId);
  const byId = new Map(factions.map((faction) => [faction.id, faction]));
  return {
    mark: (factionId) => (here ? outlawSaid(read().outlawry(factionId, here.id, { party: forTable, marker: true })) : ""),
    tie: (fromId, toId) => {
      const other = byId.get(toId);
      return other ? standingSaid({ id: toId, name: other.name, standing: read().standing(fromId, toId) }, forTable) : "";
    },
  };
}
