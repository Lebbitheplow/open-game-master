// One person stands in a fight once. A person of the Cast can reach a fight
// by more than one door: as a guest or companion with a character sheet, as
// the NPC whose record says they go where the party goes
// (party-npcs-fight.ts), and as an arrival the storyteller names
// (encounter-spawn.ts). A lasting companion's sheet is linked to its NPC row;
// a guest's is not (companion-npcs.ts), so a guest whose record also said
// "with the party" took the field twice, once by each. A hero's beast has a
// token of its own from its owner's sheet (pet-token.ts), and is the same
// again. These say whether two of the doors lead to the same person. Must not
// import encounter-tools, encounter-spawn or companion-tools (they import
// this).

import { resolveMonster } from "@/lib/bestiary";
import type { Campaign } from "@/lib/db/campaigns";
import { companionDeparture } from "@/lib/db/companion-departures";
import { companionNpcFor } from "@/lib/db/companion-npcs";
import { getActiveEncounter, listEnemies, type EncounterEnemy } from "@/lib/db/encounters";
import { listNpcs } from "@/lib/db/npcs";
import { listSheets } from "@/lib/db/sheets";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import type { ToolError } from "@/lib/dm/tool-errors";
import { textKey, words } from "@/lib/language/text-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";

type Person = { id: string; name: string; aliases: string[] };

// The Cast member a name belongs to: by name, else by an alias only one of
// them has. Never by likeness: two people may share a first name.
export function personNamed<P extends Person>(cast: readonly P[], name: string): P | null {
  const wanted = textKey(name);
  if (!wanted) {
    return null;
  }
  const byName = cast.find((npc) => textKey(npc.name) === wanted);
  if (byName) {
    return byName;
  }
  const byAlias = cast.filter((npc) => npc.aliases.some((alias) => textKey(alias) === wanted));
  return byAlias.length === 1 ? byAlias[0] : null;
}

// Those of the Cast whom a character sheet at this table puts on the board:
// their own, or their owner's for a hero's beast. The sheet stands for them in
// a fight, or stays away for them. A creature a spell made is nobody of the
// Cast, whatever it is called.
export function castWithSheets(campaignId: string, cast: readonly Person[]): Set<string> {
  return new Set(
    listSheets(campaignId).flatMap((sheet) =>
      [...(sheet.summon ? [] : [sheet.name]), ...sheet.pets.map((pet) => pet.name)].flatMap((name) => personNamed(cast, name)?.id ?? []),
    ),
  );
}

// Whether a creature's name is only what its kind is called ("Guard"), which
// makes it nobody in particular.
export function namedForKind(campaign: Campaign, creature: { slug: string; name: string }): boolean {
  const kind = resolveMonster(creature.slug, campaign.gameSettings, { userIds: spellAuthorsFor(campaign) });
  return [kind?.baseName, kind?.reskinName, creature.slug].some((name) => textKey(name ?? "") === textKey(creature.name));
}

// Who a sheet at this table already puts on the board, with what the GM is
// told of them. The dead put nobody there: they may rise as something else.
function standOnSheets(campaignId: string): Array<{ name: string; told: string }> {
  return listSheets(campaignId).flatMap((sheet) => {
    const pets = sheet.pets.map((pet) => ({ name: pet.name, told: `${pet.name} goes with ${sheet.name} and has a place of its own on the board` }));
    if (sheet.summon || sheet.deathSaves?.dead) {
      return pets;
    }
    const own = `a character sheet of their own (characterId=${sheet.id})`;
    const told = setAgainstParty(sheet)
      ? `${sheet.name} fights against the party as ${own}: send monster "${sheet.name}" for them, with no other creature's block`
      : sheet.isCompanion
        ? `${sheet.name} travels with the party on ${own} and fights as that`
        : `${sheet.name} is a player's character with ${own}`;
    return [{ name: sheet.name, told }, ...pets];
  });
}

// A companion who turned on the party, or came back against it, is asked for
// by `monster` and fights as their own sheet (sheet-foes.ts).
function setAgainstParty(sheet: CharacterSheet): boolean {
  const npc = sheet.isCompanion ? companionNpcFor(sheet) : null;
  const departure = npc ? companionDeparture(npc.id) : null;
  return Boolean(departure?.turned || departure?.gone);
}

// Words that open a name without being anybody's own: "Captain" is no Captain
// Hale in particular, and "Hale" is.
const TITLES = new Set(["the", "old", "young", "sir", "dame", "lord", "lady", "master", "mistress", "captain", "sergeant", "commander", "brother", "sister", "father", "mother", "king", "queen", "prince", "princess", "baron", "baroness", "duke", "duchess", "count", "countess", "doctor", "guard"]);

// What somebody of more names than one is called for short: "Corwin" for
// Corwin Hale. Empty for one who has a single name.
function calledShort(name: string): string {
  const own = words(name).map(textKey);
  return own.length > 1 ? (own.find((word) => !TITLES.has(word)) ?? "") : "";
}

type RosterEntry = { slug: string; name: string; npcId?: string; group?: number; sheetFoe?: unknown };

// A roster that names as one of its creatures somebody a sheet already puts on
// the board would put a second figure of them there. Read from what the roster
// resolved to, so a name sent as `monster`, a person's own stat block and a
// row back from an earlier fight are all found. Refused before anything is
// created; null when it names none. A group under a shared label is nobody in
// particular.
//
// A first name alone counts too: "Durgan" among the enemies, beside the
// party's own Durgan Ironvale, was a second one of him on the board, and both
// read "Durgan" in the turn order (player report, discussion 1819). Somebody
// the Cast has under that very name is another person who shares it, and two
// who give their names in full are told apart.
export function doubleInRoster(
  campaign: Campaign,
  outcome: { resolved: readonly RosterEntry[] } | { unknownMonster: string } | { unknownReturning: string } | { badMount: string },
): ToolError | null {
  const entries: readonly RosterEntry[] =
    "resolved" in outcome ? outcome.resolved : "unknownMonster" in outcome ? [{ slug: "", name: outcome.unknownMonster }] : [];
  const standing = entries.length ? standOnSheets(campaign.id) : [];
  if (!standing.length) {
    return null;
  }
  const cast = listNpcs(campaign.id);
  const byPerson = new Map(standing.flatMap((entry) => {
    const person = personNamed(cast, entry.name);
    return person ? [[person.id, entry] as const] : [];
  }));
  for (const entry of entries) {
    if (entry.sheetFoe || (entry.group !== undefined && entries.filter((other) => other.group === entry.group).length > 1)) {
      continue;
    }
    const wanted = textKey(entry.name);
    const person = entry.npcId ?? personNamed(cast, entry.name)?.id;
    const found =
      standing.find((one) => textKey(one.name) === wanted) ?? (person ? byPerson.get(person) : standing.find((one) => wanted !== "" && calledShort(one.name) === wanted));
    if (found && !namedForKind(campaign, entry)) {
      return {
        error: `${found.told}, so a creature under their name would be a second one of them. Send the list again without it; somebody who only looks like them goes under a name that tells the two apart. Nobody was fielded.`,
        retry: true,
      };
    }
  }
  return null;
}

// The living companion or guest at this table who is this person already, or
// null: a second sheet would be a second one of them, and take over the row
// behind the first.
export function companionAlready(campaignId: string, name: string): CharacterSheet | null {
  const cast = listNpcs(campaignId);
  const wanted = textKey(name);
  const person = personNamed(cast, name)?.id;
  return (
    listSheets(campaignId).find(
      (sheet) =>
        sheet.isCompanion &&
        !sheet.summon &&
        !sheet.deathSaves?.dead &&
        (textKey(sheet.name) === wanted || (person !== undefined && personNamed(cast, sheet.name)?.id === person)),
    ) ?? null
  );
}

// The row of the running fight that is this person already, or null: linked
// to them in the Cast, or under their very name where that is not merely the
// name of a kind of creature.
export function standsInFight(campaign: Campaign, name: string): EncounterEnemy | null {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return null;
  }
  const person = personNamed(listNpcs(campaign.id), name);
  const wanted = textKey(name);
  return (
    listEnemies(encounter.id).find((row) => {
      if (row.status !== "alive") {
        return false;
      }
      if (row.npcId) {
        return row.npcId === person?.id;
      }
      return textKey(row.displayName) === wanted && !namedForKind(campaign, { slug: row.slug, name });
    }) ?? null
  );
}
