import type { Campaign } from "@/lib/db/campaigns";
import { getFaction, listFactions } from "@/lib/db/factions";
import { insertFact } from "@/lib/db/facts";
import { getParty } from "@/lib/db/party";
import { listSheets } from "@/lib/db/sheets";
import { tableNote } from "@/lib/dm/between-io";
import { reputationWord, type Faction } from "@/lib/dm/faction-logic";
import { setStanding } from "@/lib/dm/faction-ranks";
import { DEED_WORDS, deedStandingDelta } from "@/lib/dm/faction-ranks-logic";
import { standingWith } from "@/lib/dm/faction-standing";
import { publishEphemeral } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { lawBook } from "@/lib/world/law";
import { fallStakes, hasFallen, placeDeed, placeStakes, type Stake } from "@/lib/world/place-credit-logic";
import { byTheParty, placeCauseWords, type PlaceCause, type PlaceHistoryEntry, type PlaceState, type PlaceStateKind } from "@/lib/world/place-state-logic";

// Credit and blame at the table (src/lib/world/place-credit-logic.ts is the
// pure half). Standing moves only through src/lib/dm/faction-ranks.ts
// setStanding, so a rank reached or lost for what the party did to a place
// pays, is taken back and animates exactly as one reached through
// adjust_reputation or a deed. Zero model calls.

const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

// Who of the party did it: the characters named, or every player character.
function doers(campaignId: string, cause: PlaceCause): CharacterSheet[] {
  const sheets = listSheets(campaignId).filter((sheet) => !sheet.isCompanion);
  return cause.kind === "characters" ? sheets.filter((sheet) => cause.ids.includes(sheet.id)) : sheets;
}

// Moves the party's standing by each stake, writes the fact the party reads
// for it, and says it once at the table in words (never a number ticking):
// the players see that what they did was noticed, and the storyteller reads
// the line next turn. Returns the storyteller's words, rank changes included.
function settle(campaign: Campaign, stakes: readonly Stake[], cause: PlaceCause, lead: string): string[] {
  const who = placeCauseWords(cause) || "the party";
  const notes: string[] = [];
  const said: string[] = [];
  for (const stake of stakes) {
    const faction = getFaction(stake.factionId);
    // A god's favour is a worshipper's own and moves by the deed below.
    if (!faction || faction.campaignId !== campaign.id || faction.kind === "deity") continue;
    const before = standingWith(campaign.id, faction);
    const moved = setStanding(campaign, faction, before + stake.delta);
    if (moved.after === before) continue;
    insertFact({
      campaignId: campaign.id,
      category: "world",
      subject: faction.name,
      fact: `The party's standing with ${faction.name} ${stake.delta > 0 ? "rose" : "fell"}: ${who} ${stake.why}.`,
      // A reason the world does not know (a tie kept hidden) is the
      // storyteller's alone.
      knownBy: faction.hidden || stake.secret ? "dm" : "party",
      source: "simulation",
    });
    notes.push(`The party's standing with ${faction.name} moves to ${signed(moved.after)} (${reputationWord(moved.after)}): ${who} ${stake.why}${stake.secret ? " (a secret: the world does not know how they stand)" : ""}. By the server: do not also call adjust_reputation for it.`, ...moved.notes);
    // The word that spreads does not name one the party has not heard of,
    // nor give away a tie the world does not know.
    if (faction.hidden || stake.secret) continue;
    const word = reputationWord(moved.after);
    said.push(`${word} ${word === "unknown" ? "to" : "by"} ${faction.name}`);
  }
  if (said.length) {
    tableNote(campaign, `${lead} The party is now ${said.join(", ")}.`, "system-party");
  }
  return notes;
}

// A god weighs the act as the deed it is, on each worshipper who did it.
function favourFor(campaign: Campaign, cause: PlaceCause, before: PlaceState | null, kind: PlaceStateKind | null, place: string): string[] {
  const deed = placeDeed(before, kind);
  const gods = listFactions(campaign.id).filter((faction) => faction.kind === "deity");
  if (!deed || !gods.length) return [];
  const patrons = getParty(campaign.id).patrons;
  const notes: string[] = [];
  for (const sheet of doers(campaign.id, cause)) {
    const god = gods.find((faction) => faction.id === patrons[sheet.id]);
    if (!god) continue;
    const delta = deedStandingDelta(deed.beat, deed.severity, god.values, { doneTo: false, named: false, seen: true });
    if (!delta) continue;
    const was = standingWith(campaign.id, god, sheet.id);
    const moved = setStanding(campaign, god, was + delta, sheet.id);
    if (moved.after === was) continue;
    insertFact({
      campaignId: campaign.id,
      category: "world",
      subject: god.name,
      fact: `${sheet.name}'s favour with ${god.name} ${delta > 0 ? "rose" : "fell"} for what was done at ${place}: ${DEED_WORDS[deed.beat]}.`,
      // The worshipper's to know, not the party's (faction-ranks.ts).
      knownBy: [sheet.id],
      source: "simulation",
    });
    notes.push(`${sheet.name}'s favour with ${god.name} moves to ${signed(moved.after)} (${reputationWord(moved.after)}) for it, by the server.`, ...moved.notes);
  }
  return notes;
}

export type PlaceCredit = {
  place: string;
  before: PlaceState | null;
  history: readonly PlaceHistoryEntry[];
  change: { kind: PlaceStateKind | null; factionId?: string; factionName?: string };
  cause: PlaceCause;
  // Who openly rules the place: its owner while nobody holds it
  // (place-credit-logic.ts placeOwner).
  ruler?: { id: string; name: string } | null;
  // The ruler whose garrison the place's owner is (placeStakes).
  keptFor?: { id: string; name: string } | null;
};

// A place changed by the party's hand: standing with the factions that had a
// stake in it, and the favour of the doers' gods. Nothing when the world or a
// faction did it, and nothing in a workshop, which has no party.
export function creditPlaceChange(campaign: Campaign, credit: PlaceCredit): string[] {
  if (!byTheParty(credit.cause) || campaign.kind === "workshop") {
    return [];
  }
  const notes = [
    ...settle(campaign, placeStakes(credit.place, credit.before, credit.history, credit.change, credit.ruler ?? null, credit.keptFor ?? null), credit.cause, `Word spreads of what ${placeCauseWords(credit.cause) || "the party"} did at ${credit.place}.`),
    ...favourFor(campaign, credit.cause, credit.before, credit.change.kind, credit.place),
  ];
  if (notes.length) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return notes;
}

// A faction brought down by the party: what is left of it, its enemies and
// its allies each hear who did it. Each other faction's own view of the
// fallen one is asked of the one reader of a tie between groups
// (src/lib/world/law.ts): what an author wrote, else what the places and the
// people of the table say.
export function creditFactionFall(campaign: Campaign, fallen: Faction, cause: PlaceCause): string[] {
  if (!byTheParty(cause) || campaign.kind === "workshop" || fallen.kind === "deity") {
    return [];
  }
  const book = lawBook(campaign.id);
  const views = listFactions(campaign.id).flatMap((faction) => {
    const view = faction.id === fallen.id ? null : book.standing(faction.id, fallen.id);
    return view?.acts ? [{ id: faction.id, stance: view.acts, secret: view.secret }] : [];
  });
  const notes = settle(campaign, fallStakes(fallen, views), cause, `Word spreads that ${placeCauseWords(cause) || "the party"} brought down ${fallen.name}.`);
  if (notes.length) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return notes;
}

// A faction's power was spent to nothing by the GM's hand, who said who
// brought it down (the faction route): the fall is news, the party's at once
// when it was the party's doing, and the party's part in it moves standing.
export function factionFell(campaign: Campaign, fallen: Faction, cause: PlaceCause): string[] {
  if (!hasFallen(fallen.power) || fallen.kind === "deity") {
    return [];
  }
  const who = placeCauseWords(cause);
  insertFact({
    campaignId: campaign.id,
    category: "world",
    subject: fallen.name,
    fact: `${fallen.name} is broken${who ? `, brought down by ${who}` : ""}.`,
    knownBy: byTheParty(cause) ? "party" : "dm",
    source: "manual",
    news: true,
  });
  publishEphemeral(campaign.id, "facts_updated", {});
  return creditFactionFall(campaign, fallen, cause);
}
