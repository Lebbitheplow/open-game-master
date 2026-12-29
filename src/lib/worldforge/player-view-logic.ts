// "View as a player": the world as the table's players receive it, for the
// GM to check before play. Pure and free of "@/" imports, so
// scripts/test-player-view.mjs loads it directly; the route that gathers the
// rows is src/app/api/campaigns/[campaignId]/world/player-view/route.ts.
//
// Each part is the projection a player's own request already takes, not a
// second opinion of it:
//   - lore through loreReadableBy and stripSecretBlocks, as the Lore panel's
//     GET answers a player (src/app/api/campaigns/[campaignId]/lore/route.ts);
//   - places as the Region map shows them to a player (overworldView with no
//     secrets, src/lib/db/overworld.ts), so a place hidden until the party
//     goes there is left out until it is visited;
//   - Atlas maps through partyAtlas (src/lib/worldforge/party-atlas.ts);
//   - factions as the Factions panel answers a player (no goal, no power, and
//     none the party has not heard of);
//   - the people the party has met or heard named, less anyone the GM keeps
//     out of the players' Codex (personListed, src/lib/codex/codex-logic.ts);
//   - the WorldForge secrets the party has learned, and only those: one told
//     to some characters is theirs alone, so this player sees neither it nor
//     the entry it was told in, and the preview counts it (`toldSecrets`).
// What never reaches a player is not here at all: hidden truths, the
// author's notes, author-only fields, links the world does not know, drafts.
// The preview names how many entries it left out so the GM can see that
// something was held back without the preview showing what.

import { loreReadableBy, sealedFence, stripSecretBlocks, type LoreReader, type WorldLoreEntry } from "../dm/world-lore-logic.ts";
import { placeHiddenFromPlayers } from "../overworld/place-visibility.ts";
import type { PartyAtlas } from "./party-atlas.ts";
import type { Secret } from "./model.ts";
import { secretReach } from "./secret-reach.ts";
import type { PlaceStateKind } from "../world/place-state-logic.ts";

// `say`: how the entry's title is said, where its WorldForge entry says
// (say.ts). It goes with the entry a player may read and with nothing else:
// the places, people and factions below are names in a list, not a page.
type SaidLore = WorldLoreEntry & { say?: string };
export type PlayerLoreEntry = Omit<SaidLore, "priority" | "canon" | "unpublished" | "audience"> & { audience: null };

// The lore a player who was written nothing by name reads, each body with
// its secret passages taken out and its passages in a language sealed, and how many entries were written for
// named players only. A GM field (the priority, the canon state) is dropped:
// it is the author's working, not the world.
// `original`: how those passages look on the page (LoreReader).
export function playerLore(entries: SaidLore[], original?: LoreReader["original"]): { entries: PlayerLoreEntry[]; forSome: number; heldBack: number } {
  const shown: PlayerLoreEntry[] = [];
  let forSome = 0;
  for (const entry of entries) {
    if (loreReadableBy(entry, false, null)) {
      const { priority: _priority, canon: _canon, unpublished: _unpublished, audience: _audience, ...rest } = entry;
      void _priority;
      void _canon;
      void _unpublished;
      void _audience;
      shown.push({ ...rest, audience: null, body: stripSecretBlocks(entry.body, { sealed: sealedFence, original }) });
    } else if (entry.visibility === "party" && !entry.unpublished && entry.audience) {
      forSome += 1;
    }
  }
  return { entries: shown, forSome, heldBack: entries.length - shown.length - forSome };
}

// `state`: what has happened to the place (held, besieged, razed and so on)
// as far as the party has heard, the way the region map shows it to a
// player (placeStateForSeat with no secrets). Absent for a place at peace or
// whose trouble has not reached them.
export type PlayerPlaceState = { kind: PlaceStateKind; factionName: string };
export type PlayerPlace = { id: string; name: string; visited: boolean; here: boolean; state?: PlayerPlaceState };
export type PlayerFaction = { id: string; name: string; blurb: string; attitude: string };
export type PlayerPerson = { id: string; name: string };
export type PlayerSecret = { id: string; title: string; readIn: string };

export type PlayerWorld = {
  lore: { entries: PlayerLoreEntry[]; forSome: number; heldBack: number };
  places: PlayerPlace[];
  hiddenPlaces: number;
  factions: PlayerFaction[];
  hiddenFactions: number;
  people: PlayerPerson[];
  unknownPeople: number;
  secrets: PlayerSecret[];
  openSecrets: number;
  // Secrets only some characters know (src/lib/worldforge/secret-reach.ts).
  toldSecrets: number;
  atlas: PartyAtlas;
  unshownMaps: number;
};

export function playerWorld(input: {
  lore: SaidLore[];
  original?: LoreReader["original"];
  places: Array<{ id: string; name: string; visited: boolean; isCurrent: boolean; hidden?: boolean; state?: PlayerPlaceState | null }>;
  factions: Array<{ id: string; name: string; blurb: string; attitude: string; hidden?: boolean }>;
  npcs: Array<{ id: string; name: string; metAt: string; heardAt: string; archived?: boolean; hidden?: boolean }>;
  secrets: Secret[];
  atlas: PartyAtlas;
  maps: number;
}): PlayerWorld {
  const lore = playerLore(input.lore, input.original);
  const readable = new Map(lore.entries.map((entry) => [`lore:${entry.id}`, entry.title]));
  const places = input.places.filter((place) => !placeHiddenFromPlayers(place));
  const people = input.npcs.filter((npc) => !npc.archived && !npc.hidden && (npc.metAt || npc.heardAt));
  const learned = input.secrets.filter((secret) => secretReach(secret) === "party");
  const toldSecrets = input.secrets.filter((secret) => secretReach(secret) === "some").length;
  return {
    lore,
    places: places.map((place) => ({
      id: place.id,
      name: place.name,
      visited: place.visited,
      here: place.isCurrent,
      ...(place.state ? { state: { kind: place.state.kind, factionName: place.state.factionName } } : {}),
    })),
    hiddenPlaces: input.places.length - places.length,
    hiddenFactions: input.factions.filter((faction) => faction.hidden).length,
    factions: input.factions.filter((faction) => !faction.hidden).map((faction) => ({ id: faction.id, name: faction.name, blurb: faction.blurb, attitude: faction.attitude })),
    people: people.map((npc) => ({ id: npc.id, name: npc.name })),
    unknownPeople: input.npcs.filter((npc) => !npc.archived).length - people.length,
    // Where the players read it, when the reveal wrote it into lore they may
    // open; a secret only marked learned was told in play.
    secrets: learned.map((secret) => ({ id: secret.id, title: secret.title, readIn: secret.revealedAs ? (readable.get(secret.revealedAs) ?? "") : "" })),
    openSecrets: input.secrets.length - learned.length - toldSecrets,
    toldSecrets,
    atlas: input.atlas,
    unshownMaps: input.maps - input.atlas.maps.length,
  };
}
