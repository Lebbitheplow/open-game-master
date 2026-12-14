// The lands a world pack names (issue 1352): a world of more than one
// continent, island or plane says which, and which of its places and
// factions belong to each. The first realm is the land a campaign starts
// in; the rest wait, undiscovered, until the story reaches them
// (src/lib/db/pack-realms.ts seeds them).
//
// Client-safe and pure, like ./types.ts, which places these on the pack:
// the creator's checks (./draft-check.ts), the bundled-pack validator
// (scripts/validate-world-packs.mjs) and the seeding all read the same
// rules from here.
import { z } from "zod";
import { CLIMATES } from "@/lib/srd/weather";
import { REALM_KINDS } from "@/lib/realms/realm-logic";
import { textKey } from "@/lib/language/text-logic";

// A world of a dozen lands is already more than a table travels in a
// campaign; past that a pack is describing a cosmos, not a setting.
export const PACK_REALMS_MAX = 12;

export const packClimateSchema = z.enum(CLIMATES);

export const packRealmSchema = z.object({
  name: z.string().min(1).max(60),
  kind: z.enum(REALM_KINDS).default("realm"),
  blurb: z.string().max(200).default(""),
  // Its own sky, when it is not the world's.
  climate: packClimateSchema.optional(),
});

export type PackRealm = z.infer<typeof packRealmSchema>;

type Filed = { name: string; realm?: string };
type PackLands = { realms?: ReadonlyArray<{ name: string }>; locations?: readonly Filed[]; factions?: readonly Filed[] };

// What is wrong with a pack's lands, one plain line each: two realms of one
// name, or a place or faction filed in a realm the pack does not name.
// Empty for a pack of one land, which names none.
export function packRealmProblems(pack: PackLands): string[] {
  const problems: string[] = [];
  const names = new Set<string>();
  for (const realm of pack.realms ?? []) {
    const key = textKey(realm.name);
    if (names.has(key)) problems.push(`Two realms are both called "${realm.name}".`);
    names.add(key);
  }
  for (const [label, list] of [
    ["Place", pack.locations ?? []],
    ["Faction", pack.factions ?? []],
  ] as const) {
    for (const entry of list) {
      if (entry.realm && !names.has(textKey(entry.realm))) {
        problems.push(`${label} "${entry.name}" is filed in "${entry.realm}", which is not one of the pack's realms.`);
      }
    }
  }
  return problems;
}

// Which of the pack's realms a name means: its index, or -1 for none.
export function packRealmIndex(pack: { realms?: ReadonlyArray<{ name: string }> }, name: string | undefined): number {
  if (!name) return -1;
  const key = textKey(name);
  return (pack.realms ?? []).findIndex((realm) => textKey(realm.name) === key);
}
