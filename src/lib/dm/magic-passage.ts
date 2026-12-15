import type { Campaign } from "@/lib/db/campaigns";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import { containsPhrase, textKey } from "@/lib/language/text-logic";
import { getClock, setClock } from "@/lib/db/clock";
import { getCurrentLocation, listLocations, type CampaignLocation } from "@/lib/db/locations";
import { getSheetById } from "@/lib/db/sheets";
import { listRealms } from "@/lib/db/realms";
import { patchSheetAudited } from "@/lib/dm/audited-patch";
import { placeTree } from "@/lib/overworld/places";
import { planeOf } from "@/lib/realms/realm-logic";
import {
  SANCTUARY_PREFIX,
  designatesSanctuary,
  passageRuleFor,
  planeNamed,
  rodPlanes,
  sanctuaryLine,
  sanctuaryOf,
} from "@/lib/realms/passage-logic";

// The casting half of travel by spell (issue 1352, Phase 3): what a travel
// spell asks before its slot is spent, and what it leaves on the clock once it
// is. The cast guard (src/lib/dm/cast-guard.ts) calls both; the move half,
// where the party lands, is src/lib/dm/magic-arrival.ts. The rules are
// src/lib/realms/passage-logic.ts.
//
// Nothing here asks the model for a new field: the plane a rod or a Gate
// names, a sanctuary being set and Find the Path's destination are read from
// the cast's own `reason`, the sheet and the places on record.

const DAY_MINUTES = 24 * 60;

// The campaign's own planes, by name, beside the SRD's.
export function planeRealmNames(campaignId: string): string[] {
  return listRealms(campaignId)
    .filter((realm) => realm.kind === "plane" || realm.kind === "demiplane")
    .map((realm) => realm.name)
    .filter(Boolean);
}

// The place on record a text names, the longest name first ("the Old Mill
// Road" before "the Old Mill").
export function placeNamedIn(campaignId: string, text: string): CampaignLocation | null {
  return (
    listLocations(campaignId)
      .filter((place) => containsPhrase(text, place.name))
      .sort((a, b) => b.name.length - a.name.length)[0] ?? null
  );
}

// The plane a place lies on, as realm-logic planeOf reads it.
export function planeOfPlace(campaignId: string, realmId: string): string {
  return planeOf(listRealms(campaignId), realmId);
}

// What stops a travel spell before anything is spent:
// - Plane Shift through use_spell_slot is its travel mode, and needs "a
//   forked, metal rod worth at least 250 gp, attuned to a particular plane of
//   existence": a rod that names no plane goes nowhere, and of two rods the
//   reason says which;
// - Find the Path fails on "a destination on another plane of existence", so
//   a place on record named in the reason that lies on another plane is
//   refused before the slot goes.
export function passageCastProblem(campaign: Campaign, sheet: CharacterSheet, spell: string, reason: string): ToolError | null {
  const key = textKey(spell);
  if (key === "plane shift") {
    const known = planeRealmNames(campaign.id);
    const rods = rodPlanes((sheet.equipment ?? []).map((item) => item.name), known);
    // A bare rod is attuned the first time it carries anyone: to the plane
    // the cast names, written into its name for good, so it never goes
    // anywhere else. A live table's GM granted "Forked Brass Rod" for the
    // rod the player took "attuned to the Plane of Fire", and the spell the
    // story set up was refused.
    const bare = (sheet.equipment ?? []).findIndex((item) => containsPhrase(item.name, "rod") && rodPlanes([item.name], known).length === 0);
    const asked = planeNamed(reason, known);
    if (!rods.length && bare >= 0 && asked) {
      const equipment = [...(sheet.equipment ?? [])];
      equipment[bare] = { ...equipment[bare], name: `${equipment[bare].name} (attuned to the ${asked})` };
      patchSheetAudited(campaign.id, sheet.id, { equipment }, { kind: "gear", reason: `the rod is attuned to the ${asked} by its first Plane Shift` });
      return null;
    }
    if (!rods.length && bare >= 0) {
      return { error: `${sheet.name}'s rod is attuned to no plane yet: say in reason which plane Plane Shift goes to, and the rod is attuned to it for good. Nothing was spent.`, retry: true };
    }
    if (!rods.length) {
      return {
        error: `Plane Shift needs a forked metal rod attuned to the plane it goes to (SRD 5.1: worth at least 250 gp, attuned to a particular plane of existence), and ${sheet.name} carries none that names its plane. A rod on the sheet named for its plane is the component; a bare rod is attuned to nothing. Its banishing mode at a creature is pc_attack. Nothing was spent.`,
        refused: "rules",
      };
    }
    if (rods.length > 1 && !planeNamed(reason, rods)) {
      return { error: `${sheet.name} carries rods attuned to ${rods.join(" and ")}: say in reason which plane Plane Shift goes to. Nothing was spent.`, retry: true };
    }
  }
  if (key === "find the path") {
    const target = placeNamedIn(campaign.id, reason);
    const here = getCurrentLocation(campaign.id);
    if (target && planeOfPlace(campaign.id, target.realmId) !== planeOfPlace(campaign.id, here?.realmId ?? "")) {
      return { error: `Find the Path finds only a place on the caster's own plane, and ${target.name} lies on another: the spell would fail. Nothing was spent.`, refused: "rules" };
    }
  }
  return null;
}

function setPassage(campaignId: string, passage: NonNullable<ReturnType<typeof getClock>["passage"]>) {
  setClock(campaignId, { ...getClock(campaignId), passage });
}

// What a travel spell leaves once its slot is spent: a passage on the clock
// that the next move_party lands (Teleport, Teleportation Circle, Plane Shift,
// Word of Recall, Transport via Plants, Gate), a ward (Forbiddance), a
// sanctuary (Word of Recall where none is set), or a line saying what the
// spell does not do (Tree Stride, Find the Path). The line rides the cast's
// result for the GM to read.
export function openPassage(campaign: Campaign, sheet: CharacterSheet, spell: string, reason: string): { passage?: string } {
  const key = textKey(spell);
  const clock = getClock(campaign.id);
  const here = getCurrentLocation(campaign.id);
  if (key === "forbiddance") {
    if (!here) {
      return {};
    }
    const wards = [
      ...(clock.wards ?? []).filter((ward) => ward.until > clock.instant && textKey(ward.place) !== textKey(here.name)),
      { place: here.name, until: clock.instant + DAY_MINUTES },
    ];
    setClock(campaign.id, { ...clock, wards });
    return { passage: `Forbiddance wards ${here.name} for a day: no teleport, teleportation circle, Plane Shift or Gate brings anyone into it until then.` };
  }
  if (key === "tree stride") {
    return { passage: "Tree Stride carries only its caster, from tree to tree within 500 feet: it reaches no other place, so no move_party follows it." };
  }
  if (key === "find the path") {
    const target = placeNamedIn(campaign.id, reason);
    return target
      ? { passage: `${sheet.name} knows how far ${target.name} is and which way it lies, and the shortest way at every fork, while they concentrate and stay on its plane.` }
      : { passage: "Find the Path finds a fixed place the caster is familiar with on this plane: the GM names it, and the spell fails on one that moves, one on another plane or one that is not specific." };
  }
  const rule = passageRuleFor(spell);
  if (!rule) {
    return {};
  }
  const base = { spell: rule.spell, casterId: sheet.id, caster: sheet.name, at: clock.instant, from: here?.name ?? "" };
  if (rule.spell === "word of recall") {
    const fresh = getSheetById(sheet.id) ?? sheet;
    const features = fresh.features ?? [];
    const sanctuary = sanctuaryOf(features.map((feature) => feature.name));
    if (!sanctuary || designatesSanctuary(reason)) {
      if (!here) {
        return { passage: "Word of Recall needs a place to set its sanctuary, and the party stands nowhere yet: it has no effect." };
      }
      patchSheetAudited(campaign.id, sheet.id, {
        features: [...features.filter((feature) => !feature.name.startsWith(SANCTUARY_PREFIX)), { name: sanctuaryLine(here.name), source: "story" as const }],
      }, { kind: "word_of_recall", reason: `${here.name} is ${sheet.name}'s sanctuary` });
      return { passage: `${here.name} is now ${sheet.name}'s sanctuary: a later Word of Recall brings them back here. Nobody moved. (SRD 5.1: the place must be dedicated to or strongly linked to their deity; that is the GM's to judge.)` };
    }
    if (here && textKey(sanctuary) === textKey(here.name)) {
      return { passage: `${sheet.name} already stands in their sanctuary: the spell has no effect.` };
    }
    setPassage(campaign.id, { ...base, to: sanctuary });
    return { passage: `Nobody has moved yet: call move_party to ${sanctuary} with ${sheet.name} and up to five others, and the server lands them there.` };
  }
  const known = planeRealmNames(campaign.id);
  const rods = rule.spell === "plane shift" ? rodPlanes((sheet.equipment ?? []).map((item) => item.name), known) : [];
  const plane = rule.spell === "plane shift" ? (rods.length === 1 ? rods[0] : planeNamed(reason, rods.length ? rods : known)) : rule.spell === "gate" ? planeNamed(reason, known) : null;
  setPassage(campaign.id, { ...base, ...(plane ? { plane } : {}) });
  const who = rule.others === null ? "" : ` (${sheet.name} and up to ${rule.others === 8 ? "eight" : rule.others} others)`;
  const where = plane ? ` on the ${plane.replace(/^the /i, "")}` : "";
  return {
    passage: `Nobody has moved yet: the next move_party names where ${rule.label} takes them${where}${who}, and the server lands them there${rule.spell === "teleport" ? " after rolling the familiarity table" : ""}.`,
  };
}

// Forbiddance at a place or at a bigger place it is part of, still standing.
export function wardOver(campaignId: string, place: CampaignLocation | null, name: string): string | null {
  const clock = getClock(campaignId);
  const wards = (clock.wards ?? []).filter((ward) => ward.until > clock.instant);
  if (!wards.length) {
    return null;
  }
  const names = new Set([textKey(name)]);
  if (place) {
    const places = listLocations(campaignId);
    const tree = placeTree(places);
    const seen = new Set([place.id]);
    for (let at = tree.parentOf.get(place.id); at && !seen.has(at); at = tree.parentOf.get(at)) {
      seen.add(at);
      const parent = places.find((entry) => entry.id === at);
      if (!parent) {
        break;
      }
      names.add(textKey(parent.name));
    }
  }
  return wards.find((ward) => names.has(textKey(ward.place)))?.place ?? null;
}
