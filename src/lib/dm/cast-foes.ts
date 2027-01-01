// Who of the Cast a fight is about, in it or not (issue 1567). The rules are
// cast-foes-logic.ts; this file reads the roster, the place and the fights.
// Read by the damage path and the target refusals as well as the spawner, so
// it must not import encounter-tools, encounter-spawn or enemy-damage, nor
// the world clock, which reaches most of the rules: with it, party-budget.ts
// loaded first threw on a constant not yet made. What asks how long ago a
// fight was is cast-foes-scene.ts.

import type { Campaign } from "@/lib/db/campaigns";
import { listEnemies, type Encounter } from "@/lib/db/encounters";
import { lastAppearanceOfNpc } from "@/lib/db/foe-history";
import { listRemovals } from "@/lib/db/fight-removals";
import { getCurrentLocation } from "@/lib/db/locations";
import { listNpcs, type Npc } from "@/lib/db/npcs";
import { synthesizeStats } from "@/lib/bestiary/synthesize";
import { personIsHere, standInCr } from "@/lib/dm/cast-foes-logic";
import { bestiaryFor } from "@/lib/bestiary";
import { underItsOwnName } from "@/lib/dm/foe-fit-logic";
import { formatCr } from "@/lib/srd/beast-forms";
import { SRD_CREATURES } from "@/lib/srd/srd-creatures";
import { plannedFoeStats } from "@/lib/dm/planned-foes-logic";
import type { ResolvedEnemyRequest } from "@/lib/dm/encounter-spawn";
import { holdingHint, type ToolError } from "@/lib/dm/tool-errors";
import { findNamed, namesHolding, textKey } from "@/lib/language/text-logic";

// The Cast member an enemy's name is, or null. A person put away (archived)
// is not brought back by a name alone, a companion's own row fights as its
// sheet (sheet-foes.ts), and a name two of them answer to (one by name, one
// by an alias) is nobody's.
export function castMemberNamed<Member extends { id: string; name: string; aliases: string[]; archived: boolean; companionSheetId: string }>(cast: readonly Member[], name: string): Member | null {
  const wanted = textKey(name);
  if (!wanted) {
    return null;
  }
  const matches = cast.filter((npc) => !npc.archived && !npc.companionSheetId && (textKey(npc.name) === wanted || npc.aliases.some((alias) => textKey(alias) === wanted)));
  const [only, ...others] = matches;
  return only && !others.length ? only : null;
}

// Whether a fight can field them by name alone: with a stat block, as the
// row an earlier fight left, or, for a hostile one, with a block fitted to
// the party. Anyone else (the innkeeper a player swings at) needs the GM to
// say what they are: fitted, they would fight as a boss.
export function fieldsByName(npc: Pick<Npc, "id" | "campaignId" | "attitude" | "statBlock" | "state">): boolean {
  if (npc.state.condition === "dead") {
    return false;
  }
  return Boolean(npc.statBlock) || npc.attitude === "hostile" || lastAppearanceOfNpc(npc.campaignId, npc.id) !== null;
}

// The block each person with no stat block fights with, once the party at
// this fight and everyone beside them are known.
export function fitStandIns(campaign: Pick<Campaign, "difficulty">, levels: readonly number[], arriving: readonly ResolvedEnemyRequest[], standing: { own: readonly number[]; led: readonly number[] } = { own: [], led: [] }): void {
  const fitted = arriving.filter((entry) => entry.fitted);
  if (!fitted.length) {
    return;
  }
  const others = arriving.filter((entry) => !entry.fitted);
  const cr = standInCr(
    levels,
    [...standing.own, ...others.filter((entry) => !entry.led).map((entry) => entry.stats.cr)],
    [...standing.led, ...others.filter((entry) => entry.led).map((entry) => entry.stats.cr)],
    fitted.length,
    campaign.difficulty,
  );
  for (const entry of fitted) {
    // A foe the story's plan names is made as the plan describes it, and
    // never above the challenge the GM asked for it.
    const planned = entry.planned;
    entry.stats = planned ? plannedFoeStats(planned.foe, Math.min(cr, planned.asked ?? cr), planned.seed) : synthesizeStats(cr);
  }
}

// What a result says of one fielded so, on their row.
export function fittedLine(entry: Pick<ResolvedEnemyRequest, "fitted" | "stats" | "planned" | "rated"> | undefined): { fitted?: string } {
  if (entry?.rated) {
    return { fitted: `Scaled from challenge ${formatCr(entry.rated.from)} to the ${formatCr(entry.stats.cr)} asked for. Its attacks and defences are on its row.` };
  }
  if (!entry?.fitted) {
    return {};
  }
  if (entry.planned) {
    const asked = entry.planned.asked;
    return {
      fitted: `The story's own foe, made for this fight: challenge ${entry.stats.cr}, fitted to this party${asked !== undefined && asked > entry.stats.cr ? ` (challenge ${asked} would be too deadly for them)` : ""}. Its attacks and defences are on its row.`,
    };
  }
  return { fitted: `No stat block of their own: they fight at challenge ${entry.stats.cr}, fitted to this party.` };
}

// The people of the Cast somebody took out of this fight by hand
// (fight-removal.ts), as if they had never been fielded. Their row is gone, so
// they read as hostile, here and missing, and the storyteller was asked to
// bring straight back in whoever the lead had just taken out.
function takenOut(encounter: Encounter): Set<string> {
  return new Set(
    listRemovals(encounter.id).flatMap((removal) =>
      removal.snapshot.rows.flatMap((row) => (row.table === "encounter_enemies" && row.rowId === removal.enemyId && typeof row.before?.npc_id === "string" ? [row.before.npc_id] : [])),
    ),
  );
}

// What a refused target is told when it was taken out of the fight by hand,
// or null: a name the storyteller read before then, which is no typo and is
// nobody to bring back in.
export function takenOutLine(encounter: Encounter, ref: string | undefined): string | null {
  const gone = findNamed(listRemovals(encounter.id), ref ?? "", (removal) => [removal.name, removal.enemyId]);
  return gone ? `${gone.name} was taken out of this fight and is not in it: go on without it.` : null;
}

// A camp of named bandits is told by its first few, not all twenty.
const MOST_NAMED = 4;

// The free, living, hostile people at the party's place who are not in this
// fight. One an earlier fight saw fall, flee or make peace is not among
// them: that fight's own survivors are listed apart (foe-return.ts). Nor is
// one taken out of this one by hand.
export function hostilesNotIn(campaign: Pick<Campaign, "id">, encounter: Encounter | null, told = ""): Npc[] {
  const rows = encounter ? listEnemies(encounter.id) : [];
  const present = new Set([...rows.flatMap((row) => (row.npcId ? [row.npcId] : [])), ...(encounter ? takenOut(encounter) : [])]);
  const shown = new Set(rows.map((row) => textKey(row.displayName)));
  const place = getCurrentLocation(campaign.id)?.name ?? "";
  const about = [told, encounter?.summary ?? ""].filter(Boolean).join("\n");
  return listNpcs(campaign.id).filter((npc) => {
    if (npc.attitude !== "hostile" || npc.archived || npc.companionSheetId || present.has(npc.id)) {
      return false;
    }
    if (npc.state.condition === "dead" || npc.state.condition === "unconscious" || npc.state.custody === "captive" || npc.state.withParty) {
      return false;
    }
    const names = [npc.name, ...npc.aliases];
    if (names.some((name) => shown.has(textKey(name))) || !personIsHere({ names, location: npc.location }, place, about)) {
      return false;
    }
    const last = lastAppearanceOfNpc(campaign.id, npc.id);
    return !last || (last.status === "alive" && last.currentHp > 0);
  }).slice(0, MOST_NAMED);
}

export function rosterEntry(npc: Npc): string {
  return fieldsByName(npc)
    ? JSON.stringify({ monster: npc.name })
    : `{"monster":"<the nearest creature: commoner, guard, noble...>","name":${JSON.stringify(npc.name)}}`;
}

// The living Cast member a refused target names, who is not in the fight.
export function outsider(campaignId: string, encounter: Encounter | null, ref: string): Npc | null {
  const npc = castMemberNamed(listNpcs(campaignId), ref);
  if (!npc || npc.state.condition === "dead" || (encounter && listEnemies(encounter.id).some((row) => row.npcId === npc.id))) {
    return null;
  }
  return lastAppearanceOfNpc(campaignId, npc.id)?.status === "dead" ? null : npc;
}

// A target who is a person of the story and not in the fight: how to bring
// them in. Listing the enemies there are ("Use one of: Giant Rat 1, Giant
// Rat 2") sent the blow meant for the boss into a servant.
export function outsiderRefusal(campaignId: string, encounter: Encounter | null, ref: string | undefined, tail = ""): ToolError | null {
  const npc = encounter && ref?.trim() && !takenOutLine(encounter, ref) ? outsider(campaignId, encounter, ref) : null;
  if (!npc) {
    return null;
  }
  return {
    error: `${npc.name} is not in this fight, so nothing reaches them yet and nobody in it stands in for them. Bring them in with add_enemies {"enemies":[${rosterEntry(npc)}]}, then send this again.${tail ? ` ${tail.trim()}` : ""}`,
    retry: true,
  };
}

// The refusal of a roster naming a monster nobody knows. It says how a
// person of the story is fielded, and that the rest of the roster waits on
// them: a refused boss used to be answered by a call without the boss.
//
// `campaign` and `levels`: the table and who fights, so the refusal can carry
// the call that fields the name all the same (foe-fit-logic.ts).
export function unknownMonsterRefusal(campaign: Pick<Campaign, "id" | "difficulty" | "gameSettings">, monster: string, enemies: ReadonlyArray<{ monster: string; name?: string; count?: number }>, levels: readonly number[], picks = ""): ToolError {
  const campaignId = campaign.id;
  const roster = enemies.length;
  const cast = listNpcs(campaignId).filter((npc) => !npc.archived && !npc.companionSheetId);
  const person = castMemberNamed(cast, monster);
  const who = person
    ? ` ${person.name} is in the Cast with no stat block: send ${rosterEntry(person)}.`
    : holdingHint(monster, namesHolding(cast, monster, (npc) => [npc.name]).map((npc) => npc.name));
  // A mount nobody knows is no entry of its own, and a person of the Cast has
  // their own way in above.
  const asked = person ? undefined : enemies.find((entry) => entry.monster === monster);
  const all = Math.min(enemies.reduce((sum, entry) => sum + (entry.count ?? 1), 0), 8);
  const way = asked ? underItsOwnName(asked, standInCr(levels, [], [], all, campaign.difficulty), [...bestiaryFor(campaign.gameSettings), ...SRD_CREATURES]) : " Use a real monster slug or name, or pass cr for an invented enemy; for someone of the story, monster is the nearest creature and name is theirs.";
  return {
    error: `Unknown monster "${monster}".${who}${way}${picks ? ` ${picks}` : ""}${roster > 1 ? " Nobody was fielded: send the whole list again with this one put right, not left out." : ""}`,
    retry: true,
  };
}
