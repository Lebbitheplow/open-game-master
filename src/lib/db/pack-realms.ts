import { createRealm, updateRealm } from "@/lib/db/realms";
import { getLocationByName, insertKnownLocation } from "@/lib/db/locations";
import { HOME_REALM } from "@/lib/realms/realm-logic";
import { packRealmIndex } from "@/lib/worlds/pack-realms";
import type { WorldPack } from "@/lib/worlds/types";

// A campaign made in a world of several lands (issue 1352,
// src/lib/worlds/pack-realms.ts). The pack's first realm is the land the
// table starts in, so it names the campaign's home realm; every other one
// is made undiscovered, the GM's until the party reaches or hears of it.
// Each place the pack files in a realm is made a known place there, so the
// land's map has it before anyone travels. A place filed in no realm stays
// what it always was, a name in the GM's world hints. The pack's own
// climate is the home realm's sky.
//
// A pack of one land with no climate changes nothing: no realm row is
// written and a single-realm table sees today's app.
export function seedPackRealms(campaignId: string, pack: Pick<WorldPack, "climate" | "realms" | "locations">): void {
  const realms = pack.realms ?? [];
  if (!realms.length && !pack.climate) {
    return;
  }
  const ids: string[] = [];
  realms.forEach((realm, index) => {
    if (index === 0) {
      updateRealm(campaignId, HOME_REALM, {
        name: realm.name,
        kind: realm.kind,
        climate: realm.climate ?? pack.climate ?? "",
        flavor: realm.blurb,
      });
      ids.push(HOME_REALM);
      return;
    }
    const made = createRealm(campaignId, {
      name: realm.name,
      kind: realm.kind,
      climate: realm.climate ?? "",
      flavor: realm.blurb,
      discovered: false,
    });
    ids.push("error" in made ? HOME_REALM : made.id);
  });
  if (!realms.length) {
    updateRealm(campaignId, HOME_REALM, { climate: pack.climate ?? "" });
    return;
  }
  for (const place of pack.locations ?? []) {
    const index = packRealmIndex(pack, place.realm);
    if (index < 0 || !place.name.trim() || getLocationByName(campaignId, place.name)) {
      continue;
    }
    insertKnownLocation({ campaignId, name: place.name, layoutDescription: place.blurb, realmId: ids[index] ?? HOME_REALM });
  }
}
