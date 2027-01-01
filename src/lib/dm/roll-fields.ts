// The record behind roll-fields-logic.ts: where the party stands, who a check
// is aimed at, and what the roller's traits read that the call left out.
// Asked by request_roll (invoke-roll.ts), group_check (check-tools.ts) and the
// march's rule on stealth (roll-gates.ts).
import { campaignLanguage, type Campaign } from "@/lib/db/campaigns";
import { getCurrentLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { getNpcByName } from "@/lib/db/npcs";
import { getSheetById } from "@/lib/db/sheets";
import { npcCreature } from "@/lib/dm/npc-creature";
import { lightHangsOnSense, type Light } from "@/lib/dm/notice-logic";
import { placeKindHere } from "@/lib/dm/place-light";
import { unnamedTraitFields } from "@/lib/dm/roll-feature-riders";
import { takeFields, terrainOfPlace, type GroundPlace, type TakenFields } from "@/lib/dm/roll-fields-logic";
import type { Opponent } from "@/lib/dm/roll-gates";
import type { RollArgs } from "@/lib/dm/roll-args";
import { dimLightSpares } from "@/lib/dm/dim-sight";
import { textKey } from "@/lib/language/text-logic";
import { placeTree } from "@/lib/overworld/places";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { findSkill } from "@/lib/srd";
import { lostSenses } from "@/lib/srd/sense-checks";

// The favored terrain the party stands in, from the place on record: null
// inside, underground, in a town inland, or with no place on record.
export function groundHere(campaignId: string): { terrain: string; place: string } | null {
  const here = getCurrentLocation(campaignId);
  if (!here) {
    return null;
  }
  const places = listLocations(campaignId);
  const byId = new Map(places.map((place) => [place.id, place]));
  const tree = placeTree(places);
  const around: CampaignLocation[] = [here];
  for (let at = tree.parentOf.get(here.id); at; at = tree.parentOf.get(at)) {
    const place = byId.get(at);
    if (place) {
      around.push(place);
    }
  }
  const ids = new Set(around.map((place) => place.id));
  const parts = tree.descendantsOf(tree.topOf(here.id)).flatMap((id) => (ids.has(id) ? [] : (byId.get(id) ?? [])));
  const ground = (place: CampaignLocation): GroundPlace => ({ name: place.name, scene: place.ambience?.bed || null, kind: place.id === here.id ? placeKindHere(campaignId) : null });
  return terrainOfPlace(around.map(ground), parts.map(ground), campaignLanguage(campaignId));
}

// What the creature a check is aimed at is, every way the record says it.
function kindsOf(campaign: Campaign, opponent: Opponent | null | undefined): string[] {
  if (!opponent) {
    return [];
  }
  const sheet = opponent.sheetId ? getSheetById(opponent.sheetId) : null;
  const npc = sheet || opponent.enemyId ? null : getNpcByName(campaign.id, opponent.name);
  return [sheet?.race, npc ? npcCreature(campaign, npc) : null, npc?.race, opponent.stats.subtype, opponent.stats.type].filter((kind): kind is string => Boolean(kind));
}

// The call's fields a trait of the roller's reads and the call left out, with
// what the server takes for each. Null when nothing was left out.
export function fieldsTaken(
  campaign: Campaign,
  sheet: CharacterSheet,
  args: RollArgs,
  about: { opponent?: Opponent | null; light?: Light | null } = {},
): { fields: TakenFields; taken: string[] } | null {
  const gaps = unnamedTraitFields(sheet, args);
  if (!gaps.length) {
    return null;
  }
  const skill = args.kind === "skill_check" ? (findSkill(textKey(args.skill ?? "").replace(/[\s-]+/g, "_"))?.id ?? null) : null;
  return takeFields(gaps, {
    reason: args.reason ?? "",
    against: args.against,
    tool: args.tool,
    skill,
    ground: gaps.some((gap) => gap.field === "terrain") ? groundHere(campaign.id) : null,
    creature: kindsOf(campaign, about.opponent),
    lost: lostSenses(sheet.conditions).flatMap((key) => [...(key.by ?? [])]),
    lightDecides: lightHangsOnSense(about.light ?? null, skill ?? undefined, Boolean(dimLightSpares(sheet))),
  });
}
