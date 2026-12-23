import type { Campaign } from "@/lib/db/campaigns";
import { findFactionByName, listFactions } from "@/lib/db/factions";
import { insertFact } from "@/lib/db/facts";
import { getParty } from "@/lib/db/party";
import type { DeedKind, DeedSeverity } from "@/lib/dm/companion-values-logic";
import { reputationWord } from "@/lib/dm/faction-logic";
import { setStanding } from "@/lib/dm/faction-ranks";
import { DEED_WORDS, deedStandingDelta } from "@/lib/dm/faction-ranks-logic";
import { standingWith } from "@/lib/dm/faction-standing";
import { publishEphemeral } from "@/lib/events";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A deed moves standing by itself (issue 870, for real this time). The
// chapter review and the factions block asked the storyteller to remember
// adjust_reputation, and a storyteller that forgets still left every faction
// at "unknown". A deed relationship_beat records already says who it was
// done to and who saw it, so the server reads the factions from that:
//
//   done to a faction's people (a victim who is a member), or to or for the
//   faction the call names              -> their regard moves, the code's way
//   seen by a member                    -> what the faction values weighs
//   done by a god's worshipper          -> what the god values weighs, on
//                                          that worshipper's favour
//
// How far is faction-ranks-logic.ts deedStandingDelta: a step, two for an
// atrocity, never more than two. Each faction moves once per deed.

export type DeedReachInput = {
  // The faction the call named (relationship_beat's faction), if any.
  named: string;
  // The factions of the people it was done to, and of those who saw it.
  victimFactions: readonly string[];
  witnessFactions: readonly string[];
};

const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

export function standingFromDeed(campaign: Campaign, doer: CharacterSheet, beat: DeedKind, severity: DeedSeverity, reach: DeedReachInput): string[] {
  if (campaign.kind === "workshop") {
    return [];
  }
  const factions = listFactions(campaign.id);
  if (!factions.length) {
    return [];
  }
  const named = reach.named.trim() ? findFactionByName(campaign.id, reach.named) : null;
  const patron = doer.isCompanion ? "" : getParty(campaign.id).patrons[doer.id] ?? "";
  const notes: string[] = [];
  for (const faction of factions) {
    const deity = faction.kind === "deity";
    // A companion holds no favour of its own with a god.
    if (deity && doer.isCompanion) continue;
    const isNamed = faction.id === named?.id;
    const doneTo = reach.victimFactions.includes(faction.id);
    const seen = reach.witnessFactions.includes(faction.id) || (deity && patron === faction.id);
    if (!isNamed && !doneTo && !seen) continue;
    const delta = deedStandingDelta(beat, severity, faction.values, { doneTo, named: isNamed, seen });
    if (!delta) continue;
    const before = standingWith(campaign.id, faction, deity ? doer.id : null);
    const moved = setStanding(campaign, faction, before + delta, deity ? doer.id : undefined);
    if (moved.after === before) continue;
    const whose = deity ? `${doer.name}'s favour` : "The party's standing";
    insertFact({
      campaignId: campaign.id,
      category: "world",
      subject: faction.name,
      fact: `${whose} with ${faction.name} ${delta > 0 ? "rose" : "fell"} for a deed by ${doer.name}: ${DEED_WORDS[beat]}.`,
      // How a god takes it is the worshipper's to know (faction-ranks.ts), and
      // one the party has not heard of is the GM's.
      knownBy: faction.hidden ? "dm" : deity ? [doer.id] : "party",
      source: "simulation",
    });
    notes.push(
      `${whose} with ${faction.name} moves to ${signed(moved.after)} (${reputationWord(moved.after)}) for this deed, by the server: do not also call adjust_reputation for it.`,
      ...moved.notes,
    );
  }
  if (notes.length) {
    publishEphemeral(campaign.id, "facts_updated", {});
  }
  return notes;
}
