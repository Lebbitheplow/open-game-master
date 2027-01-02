// Where a person is, from the scenes they were in (arc run 2026-12-28, #81):
// the place set_npc gave them once stood for the rest of the story, so two
// people the party had carried home were still "at the Convergence" in the
// prompt and in the file. Somebody who speaks to the party is where the party
// is. Zero model calls.
import { getCurrentLocation, getLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { listNpcs, setNpcPlace, type Npc } from "@/lib/db/npcs";
import type { SpokenLine } from "@/lib/dm/speech";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import { asTheyLie } from "@/lib/overworld/filing-logic";
import { placeTree } from "@/lib/overworld/places";

// Whether what is recorded already puts them in this place or in the same
// settlement: the innkeeper met at the market is "usually found" at the inn,
// and the record says that better than the market does. It is free text, so it
// is read for the names of the places there.
export function alreadyThere(recorded: string, place: Pick<CampaignLocation, "id">, places: readonly CampaignLocation[]): boolean {
  if (!textKey(recorded)) {
    return false;
  }
  const lying = asTheyLie(places);
  const tree = placeTree([...lying]);
  const top = tree.topOf(place.id);
  return lying.some((one) => tree.topOf(one.id) === top && [one.name, ...one.aliases].some((name) => containsPhrase(recorded, name)));
}

// A GM's passage was told: the people it gives a line to are where it was
// told. Not somebody held elsewhere, nor the dead, whose voices come from
// somewhere else than their mouths; and whoever a speaker holds prisoner is
// where the speaker is. Nor anyone `afar`: read as elsewhere while they were
// given the line, in a letter or a sending (presence.ts), which moved them to
// the party's town and lost where they really were.
export function noteWhereabouts(campaignId: string, speech: readonly SpokenLine[], placeId: string | null, afar: ReadonlySet<string> = new Set()): void {
  const speakers = new Set(speech.flatMap(({ speaker }) => (speaker.kind === "npc" && speaker.id && !afar.has(speaker.id) ? [speaker.id] : [])));
  const place = speakers.size ? ((placeId ? getLocation(placeId) : null) ?? getCurrentLocation(campaignId)) : null;
  if (!place) {
    return;
  }
  const places = listLocations(campaignId);
  const cast = listNpcs(campaignId);
  const move = (npc: Npc) => {
    if (!alreadyThere(npc.location, place, places)) {
      setNpcPlace(npc.id, { location: place.name });
    }
  };
  for (const npc of cast) {
    if (!speakers.has(npc.id) || npc.archived || npc.state.condition === "dead" || npc.state.custody === "captive") {
      continue;
    }
    move(npc);
    const names = new Set([npc.name, ...npc.aliases].map(textKey));
    cast.filter((held) => held.id !== npc.id && held.state.custody === "captive" && names.has(textKey(held.state.heldBy))).forEach(move);
  }
}
