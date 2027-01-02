import { layMindsOnRow } from "@/lib/dm/mind-hold";
import { z } from "zod";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";
import { getCampaignById, type Campaign } from "@/lib/db/campaigns";
import {
  getActiveEncounter,
  getEncounter,
  getEnemy,
  insertEnemy,
  listEnemies,
  patchEnemyConditions,
  patchEnemyHp,
  setEnemyBroken,
  renameEnemy,
  saveEncounter,
  type EncounterEnemy,
  type OrderEntry,
} from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef, insertToken, listTokens, renameTokenByRef } from "@/lib/db/battle-maps";
import { d20Expression, rollExpression } from "@/lib/dice";
import { hitDiceOf, hitDiceText, hitPointsFromRoll } from "@/lib/bestiary/hit-points-logic";
import type { EnemyStats } from "@/lib/bestiary/statblock";
import { serverEnv } from "@/lib/server-env";
import { bestiaryFor, resolveMonster } from "@/lib/bestiary";
import { listNpcs, type Npc } from "@/lib/db/npcs";
import { storedRace } from "@/lib/npc-race";
import { GENDERS, type Gender } from "@/lib/gender";
import { pickedGender } from "@/lib/actor-sex-logic";
import { synthesizeStats } from "@/lib/bestiary/synthesize";
import { applyRecipe } from "@/lib/bestiary/adjust-logic";
import { crRowIndex } from "@/lib/bestiary/derive-cr";
import { draftFromStats } from "@/lib/bestiary/monster-draft";
import { madeUpFoeStats } from "@/lib/bestiary/made-up-foe";
import { encounterCeiling, evaluateEncounter, fitWords } from "@/lib/srd/encounter-math";
import { nameArrivals, spliceIntoOrder, unnumbered } from "@/lib/dm/encounter-logic";
import { plainAttackName } from "@/lib/bestiary/attack-text";
import { searchedBlock } from "@/lib/dm/carried-logic";
import { fieldKit } from "@/lib/dm/kit";
import { fieldRolledItems } from "@/lib/dm/rolled-items";
import { findSpawnTiles } from "@/lib/battlemap/tactics";
import { occupiedTiles } from "@/lib/battlemap/view";
import { enemyFootprint } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import type { SettingRef } from "@/lib/worlds/preset";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { wordedDmRoll } from "@/lib/dm/roll-card";
import { initiativeParts, nameTarget } from "@/lib/roll-parts";
import { argumentsRefusal, type ToolResult } from "@/lib/dm/tool-errors";
import { textKey } from "@/lib/language/text-logic";
import { fieldSheetFoes, sheetFoesByName, type SheetFoe, type SheetFoeEntry } from "@/lib/dm/sheet-foes";
import { smallerRoster, type FitFoe } from "@/lib/dm/foe-fit-logic";
import { creatureBlockOf } from "@/lib/dm/npc-creature";
import { castMemberNamed, fieldsByName, fitStandIns, fittedLine, unknownMonsterRefusal } from "@/lib/dm/cast-foes";
import { plannedEntry } from "@/lib/dm/planned-foes";
import type { PlannedFoe } from "@/lib/dm/planned-foes-logic";
import { fightingParty, keepThePeople, MAX_COMBATANTS, partyLevelsFor } from "@/lib/dm/party-budget";
import { atTheFight } from "@/lib/dm/fight-away-logic";
import { doubleInRoster } from "@/lib/dm/one-body";
import { arrivalsFor, minutesSinceFight, returningRow, searchedFoes, STILL_ABOUT_MINUTES, survivorNamed, unknownReturning } from "@/lib/dm/foe-return";
import { initLegendaryPools } from "@/lib/dm/legendary-tools";
import { isDefeated } from "@/lib/dm/knockout";
import { linkPairs, mountSizeProblem, onOwnToken, takingOwnTurn } from "@/lib/dm/enemy-riders";
import { latestAppearance, lastAppearanceOfNpc } from "@/lib/db/foe-history";
import { paintFightingCast } from "@/lib/dm/fight-portraits";

// Enemy spawning shared by start_encounter and the mid-combat add_enemies
// tool, so reinforcements and summons are real server-tracked combatants
// with stat blocks, initiative slots, and battle-map tokens. Must not
// import encounter-tools or encounter-tools-extra (they import this).

export const enemyRequestSchema = z.object({
  monster: z.string(),
  name: z.string().optional(),
  count: z.number().int().min(1).max(8).optional(),
  cr: z.number().min(0).max(30).optional(),
  // A creature from an earlier fight, by its enemyId there: it comes back
  // as that fight left it (issue #667, src/lib/dm/foe-return.ts). A blank
  // one from a weak caller is the same as none.
  returning: z.preprocess((value) => (typeof value === "string" && value.trim() ? value.trim() : undefined), z.string().max(80).optional()),
  // Who a nameless humanoid foe is, which picks their face (an elf bandit
  // draws the elf bandit plate, PR 710). Loose on purpose: a race or gender
  // the server cannot read leaves the face as it was, never the fight
  // refused.
  race: z.string().max(40).optional(),
  gender: z.string().max(20).optional(),
  // The monster each of them rides (issue 1055, enemy-riders.ts): a row of
  // its own, linked to its rider. A blank one is the same as none.
  mount: z.preprocess((value) => (typeof value === "string" && value.trim() ? value.trim() : undefined), z.string().max(80).optional()),
  // That mount is a controlled one, steered by its rider (ruling 2): it has
  // no turn of its own. Anything but a plain yes is the default, a mount that
  // acts as it wishes.
  controlled: z.preprocess((value) => (value === true || value === "true" ? true : undefined), z.boolean().optional()),
  // Lurking unseen: its token goes down hidden, so the table is never shown
  // it before the GM reveals it (board-secrets.ts). Hiding it after the
  // spawn was too late: the fight had already named it to every seat.
  hidden: z.preprocess((value) => (value === true || value === "true" ? true : undefined), z.boolean().optional()),
});
export type EnemyRequest = z.infer<typeof enemyRequestSchema>;

// Offer the GM one choice per kind of arrival, once, even for a whole
// pack. A named NPC or a custom reskin may only share the monster's stats.
export function arrivalSounds(campaign: Campaign, arrivals: EncounterEnemy[]) {
  if (!campaign.gameSettings.ambienceEnabled) return {};
  const bySlug = new Map(bestiaryFor(campaign.gameSettings).map((entry) => [entry.slug, entry]));
  const suggestions = arrivals.flatMap(({ slug, displayName }) => {
    const entry = bySlug.get(slug);
    if (!entry?.sounds || !Object.values(entry.sounds).some(Boolean)) return [];
    if (displayName !== entry.name && unnumbered(displayName).base !== entry.name) return [];
    bySlug.delete(slug);
    return [{ name: entry.name, ...entry.sounds }];
  });
  return suggestions.length ? { optionalStings: suggestions } : {};
}

export type ResolvedEnemyRequest = {
  slug: string;
  name: string;
  stats: ReturnType<typeof synthesizeStats>;
  // A character who fights as its own sheet on the foes' side (issue 503:
  // a companion come back against the party, or one that turned on it): no
  // enemy row is made for it; `stats` is what the fight is budgeted on
  // (src/lib/dm/sheet-foes.ts).
  sheetFoe?: SheetFoe;
  // The Cast NPC this enemy is (issue #667): their next fight finds them.
  npcId?: string;
  // The row of an earlier fight this creature comes back from, as it was
  // left there (src/lib/dm/foe-return.ts).
  returning?: string;
  // Which entry of the request it came from: a monster and its count are
  // one group of identical creatures, on one initiative roll.
  group?: number;
  // An SRD race id and a gender for the face, "" or absent for unspecified.
  race?: string;
  gender?: Gender;
  // Come back from a fight where the table saw what it really is
  // (reveal_enemy): it arrives without its disguise.
  revealed?: true;
  // The entry this creature carries as its mount (issue 1055): made as a row
  // of its own beside its rider's, which is linked to it once both exist.
  carries?: ResolvedEnemyRequest;
  // That rider steers it: a controlled mount, with no turn of its own.
  led?: true;
  // Its token goes down hidden from the players (enemyRequestSchema).
  hidden?: true;
  // A Cast NPC with no stat block, at a challenge fitted to the party
  // (cast-foes.ts fitStandIns).
  fitted?: true;
  // A listed creature asked for at another challenge than its own, and the
  // one its block prints (atChallenge).
  rated?: { from: number };
  // A foe the story's plan names (planned-foes.ts), fitted the same way and
  // made as the creature the plan describes. `asked`: the challenge the GM
  // sent for it, which it never fights above.
  planned?: { foe: PlannedFoe; seed: string; asked?: number };
};

// A resolved foe as the refusals that offer a smaller roster read it.
export function fitFoe(entry: ResolvedEnemyRequest): FitFoe {
  return {
    slug: entry.slug,
    name: entry.name,
    cr: entry.stats.cr,
    type: entry.stats.type,
    ...(entry.npcId || entry.sheetFoe || entry.returning || entry.fitted || entry.rated ? { fixed: true } : {}),
    ...(entry.carries || entry.led ? { paired: true } : {}),
  };
}

// The rider whose initiative each row takes, by index: a controlled mount
// rolls none ("The initiative of a controlled mount changes to match yours
// when you mount it", SRD 5.1, Controlling a Mount).
export function ledIndexes(rows: readonly ResolvedEnemyRequest[]): Array<number | undefined> {
  return carriedIndexes(rows).map((riderAt, mountAt) => (rows[mountAt].led ? riderAt : undefined));
}

// Which row each row carries, by index, for linkPairs (enemy-riders.ts).
export function carriedIndexes(rows: readonly ResolvedEnemyRequest[]): Array<number | undefined> {
  return rows.map((entry) => {
    const at = entry.carries ? rows.indexOf(entry.carries) : -1;
    return at >= 0 ? at : undefined;
  });
}

// The look a request told, as stored values. A Cast NPC's own record is
// read instead (src/lib/db/encounter-view.ts), so it is not copied here.
function toldLook(request: EnemyRequest): { race?: string; gender?: Gender } {
  const race = storedRace(request.race);
  const told = textKey(String(request.gender ?? ""));
  const gender = GENDERS.find((entry) => textKey(entry) === told);
  return { ...(race ? { race } : {}), ...(gender ? { gender } : {}) };
}

// The block a fresh creature fights with: its own roll of the block's hit
// dice for its hit points (issue 1500; src/lib/bestiary/hit-points-logic.ts),
// so the copies of one creature are no longer clones. Rolled silently, as
// its initiative is, and written into its own block, so its row and its
// block agree and it keeps that maximum if a later fight finds it again.
// Two kinds keep the block's own number: one come back from an earlier
// fight, which is as that fight left it, and a Cast NPC, who is one person
// and the same person in every fight.
// ENEMY_HIT_POINTS=average fields everyone at the block's number, as before
// (the test suites, which queue their dice in the order the engine throws
// them and count a goblin's 7 hit points down).
// `stats`: the block the copy fights with, when its kit was drawn
// (fieldedCopies below); its hit dice are the entry's either way.
export function fieldedStats(entry: ResolvedEnemyRequest, carried: boolean, stats: EnemyStats = entry.stats): EnemyStats {
  if (carried || entry.npcId || entry.sheetFoe || serverEnv("ENEMY_HIT_POINTS") === "average") {
    return stats;
  }
  const total = rollExpression(hitDiceText(hitDiceOf(stats))).total;
  return { ...stats, maxHp: hitPointsFromRoll(stats, total) };
}

// Every creature of a fight with its kit drawn, where its author armed its
// kind with more than the block prints (issue 1500; src/lib/dm/kit.ts),
// which also puts the weapon in its name. `name` is the one it was numbered
// under. Drawn before the group's initiative die, because the weapon is part
// of the name the initiative is recorded under; each copy's hit points are
// still rolled after it, as it is made (fieldedStats above), so the dice
// fall in the order they always did. Kit is for a creature new to the
// story's fights, as rolled hit points are: one come back is as it left,
// and a Cast NPC or a character fighting from a sheet carries arms of their
// own.
export function fieldedCopies(arrivals: ReadonlyArray<{ entry: ResolvedEnemyRequest; name: string; carried: boolean }>): Array<{ stats: EnemyStats; name: string }> {
  return fieldKit(
    arrivals.map(({ entry, name, carried }) => ({
      stats: entry.stats,
      name,
      group: `${entry.slug}:${textKey(entry.name)}`,
      fresh: !carried && !entry.npcId && !entry.sheetFoe,
    })),
  );
}

// One initiative roll for each group of identical creatures: "The GM makes
// one roll for an entire group of identical creatures, so each member of
// the group acts at the same time" (SRD 5.1, Initiative). A group is one
// entry of the enemies list, a monster with its count. Rolled silently, a
// record for the DM alone, as an enemy's save is.
// `follows[i]`: the row whose count row i takes with no roll of its own.
export function groupInitiatives(campaignId: string, rows: ResolvedEnemyRequest[], names: string[], follows: ReadonlyArray<number | undefined> = []): number[] {
  const rolled = new Map<number, number>();
  const totals = rows.map((entry, index) => {
    if (follows[index] !== undefined) {
      return 0;
    }
    const held = entry.group === undefined ? undefined : rolled.get(entry.group);
    if (held !== undefined) {
      return held;
    }
    const size = entry.group === undefined ? 1 : rows.filter((row) => row.group === entry.group).length;
    // A group is named as its kind is, with how many roll as one; a creature
    // alone by the name it will fight under. Neither has an id yet.
    const said = size > 1 ? initiativeParts(nameTarget("enemy", entry.name), size) : initiativeParts(nameTarget("enemy", names[index]));
    // One roll for the whole group, so a face forced on any of them is the
    // group's (src/lib/dice-script-logic.ts).
    const who = entry.group === undefined ? names[index] : names.filter((_, at) => rows[at].group === entry.group);
    const total = wordedDmRoll(campaignId, null, "initiative", said, d20Expression(entry.stats.dexMod), { roller: "enemy", kind: "initiative", who }).total;
    if (entry.group !== undefined) {
      rolled.set(entry.group, total);
    }
    return total;
  });
  return totals.map((total, index) => (follows[index] === undefined ? total : (totals[follows[index]] ?? total)));
}

// A listed creature asked for at another challenge than it prints, scaled to
// it by the workshop's own scaling (bestiary/adjust-logic.ts). The rating was
// read only for a name the bestiary lacks, so an act's boss sent as a bandit
// at challenge 2 stood with a bandit's 11 hit points and fell to one arrow
// (arc run 2027-01-01). Null when nothing changes.
function atChallenge(stats: EnemyStats, asked: number | undefined): { stats: EnemyStats; from: number } | null {
  if (asked === undefined || crRowIndex(asked) === crRowIndex(stats.cr)) {
    return null;
  }
  return { stats: applyRecipe(draftFromStats("", stats), { cr: asked }).stats, from: stats.cr };
}

// Resolves every requested enemy before anything is created. Returns the
// flat per-individual list, or the first unresolvable monster reference.
//
// `authors` is whose hand-built monsters count as resolvable
// (src/lib/bestiary/homebrew-monsters.ts): everyone who runs the table
// (src/lib/db/homebrew.ts tableAuthors) rather than whoever pressed the
// button, because a monster prepared for this table by any of its DM seats
// should answer to its name no matter which seat starts the fight.
export function resolveEnemyRequests(
  setting: SettingRef,
  requests: EnemyRequest[],
  authors?: string | string[],
  // The table, for its Cast: an NPC named here with a stat block fights as
  // that block, under their own name (src/lib/npcs/forge.ts statBlock).
  campaignId?: string,
): { resolved: ResolvedEnemyRequest[] } | { unknownMonster: string } | { unknownReturning: string } | { badMount: string } {
  const resolved: ResolvedEnemyRequest[] = [];
  // The mount an entry asks for, one for each rider it fields: an enemy of
  // its own, on one initiative roll with the entry's other mounts (they are
  // identical creatures), one size larger than its rider at least.
  const trouble: { size: string | null; unknown: string | null } = { size: null, unknown: null };
  const field = (rider: ResolvedEnemyRequest, request: EnemyRequest, group: number) => {
    resolved.push(request.hidden ? { ...rider, hidden: true } : rider);
    if (!request.mount) {
      return;
    }
    const block = resolveMonster(request.mount, setting, { userIds: authorList });
    if (!block) {
      trouble.unknown ??= request.mount;
      return;
    }
    const name = block.reskinName || block.baseName;
    trouble.size ??= mountSizeProblem(rider, { name, stats: block.stats });
    resolved.push({ slug: block.slug, name, stats: block.stats, group: requests.length + group, carries: rider, ...(request.controlled ? { led: true as const } : {}) });
  };
  const authorList = Array.isArray(authors) ? authors : authors ? [authors] : [];
  const everyone = campaignId ? listNpcs(campaignId) : [];
  const cast = everyone.filter((npc) => npc.statBlock);
  // A companion who left the party and comes back against it, or one that
  // turned on it, fights as themselves: once, whatever the count.
  const sheetFoes = campaignId ? sheetFoesByName(campaignId) : new Map<string, SheetFoeEntry>();
  for (const [group, request] of requests.entries()) {
    const count = request.count ?? 1;
    const wanted = textKey(request.monster);
    // A creature from an earlier fight, named by its id there or, alone, by
    // the name the tracker showed: it fights as its own row's block, once
    // (issue #667, foe-return.ts).
    if (request.returning && campaignId) {
      const row = returningRow(campaignId, request.returning);
      if (!row) {
        return { unknownReturning: request.returning };
      }
      field(carriedEntry(row), request, group);
      continue;
    }
    const foe = sheetFoes.get(wanted);
    if (foe && request.mount) {
      return { badMount: `${foe.name} fights as their own character sheet, which rides as a character does: leave mount out here and use mount_up for them.` };
    }
    if (foe) {
      if (!resolved.some((entry) => entry.sheetFoe && textKey(entry.name) === wanted)) {
        resolved.push({ slug: "sheet", name: foe.name, stats: foe.stats, sheetFoe: foe.foe });
      }
      continue;
    }
    const survivor = campaignId ? survivorNamed(campaignId, setting, request) : null;
    if (survivor) {
      // One who fought before the Cast had them is theirs from here on, or
      // their record would field them a second time (party-npcs-fight.ts).
      const known = survivor.npcId ? null : castMemberNamed(everyone, survivor.displayName);
      field({ ...carriedEntry(survivor), ...(known ? { npcId: known.id } : {}) }, request, group);
      continue;
    }
    const npc = cast.find((entry) => textKey(entry.name) === wanted || entry.aliases.some((alias) => textKey(alias) === wanted));
    const match = npc
      ? (() => {
          const block = resolveMonster(npc.statBlock, setting, { userIds: authorList });
          return block ? { ...block, reskinName: npc.name } : null;
        })()
      : resolveMonster(request.monster, setting, { userIds: authorList });
    if (!match && request.cr === undefined) {
      const standIn = campaignId ? castStandIn(campaignId, everyone, request) : null;
      if (!standIn) {
        // A foe the story's plan names fights as the creature made for it
        // (planned-foes.ts): "The Wardenless" was an unknown monster, and
        // the plan's own villain could not be fielded by its name.
        const planned = campaignId ? plannedEntry(campaignId, request) : null;
        if (!planned) {
          return { unknownMonster: request.monster };
        }
        for (let index = 0; index < count; index += 1) {
          field({ ...planned, group, ...toldLook(request) }, request, group);
        }
        continue;
      }
      // One person, whatever the count, as below.
      if (!resolved.some((entry) => entry.npcId === standIn.npcId)) {
        field(standIn, request, group);
      }
      continue;
    }
    // The plan's foe sent with a challenge of the GM's own guessing: the
    // saga's villain went in at 11, then 9, was refused as too deadly both
    // times, and fought as a renamed elemental. It is made for this party
    // instead, never above the challenge asked.
    const guessed = !match && !npc && campaignId ? plannedEntry(campaignId, request) : null;
    if (guessed) {
      for (let index = 0; index < count; index += 1) {
        field({ ...guessed, group, ...toldLook(request) }, request, group);
      }
      continue;
    }
    // A name the bestiary does not know, with a rating: what its name says it
    // is decides its kind (made-up-foe.ts).
    const printed = match ? match.stats : madeUpFoeStats(request.cr ?? 0.5, `${request.monster} ${request.name ?? ""}`);
    const scaled = match && !npc ? atChallenge(match.stats, request.cr) : null;
    const stats = scaled?.stats ?? printed;
    const rated = scaled ? { rated: { from: scaled.from } } : {};
    const displayName =
      request.name?.trim() || match?.reskinName || match?.baseName || request.monster.trim();
    if (npc && campaignId) {
      // A Cast NPC is one person, whatever the count (a count of 2 made two
      // of them), and comes back from their last fight as it left them.
      const last = lastAppearanceOfNpc(campaignId, npc.id);
      if (!resolved.some((entry) => entry.npcId === npc.id)) {
        field({
          slug: match?.slug ?? "custom",
          name: displayName,
          stats,
          npcId: npc.id,
          ...(last ? { returning: latestAppearance(last.id)?.id ?? last.id } : {}),
        }, request, group);
      }
      continue;
    }
    const look = toldLook(request);
    // One enemy fielded under a Cast member's own name is that person, stat
    // block in the Cast or not. The AI GM's set_npc writes no stat block, so
    // the villain it registered and then fielded as {monster:"cultist",
    // name:"Sister Anne"} was a stranger to her own Cast record: no face of
    // hers in the fight. Her look is the Cast's from then on, as it is for
    // one with a stat block (toldLook). A count above one is a group under a
    // shared label, never one person.
    const named = campaignId && count === 1 ? castMemberNamed(everyone, request.name ?? request.monster) : null;
    // Where they were last seen fighting. One who died there is not brought
    // back by a name: a creature under a dead person's name is a creature
    // of its own, as it was before names linked anybody (a fight a name
    // used to start is never refused for it).
    const last = named && campaignId ? lastAppearanceOfNpc(campaignId, named.id) : null;
    const lastRow = last ? (latestAppearance(last.id) ?? last) : null;
    if (named && lastRow?.status !== "dead") {
      // One person, as above: once in a call, and back from their last
      // fight as it left them (so one already standing here is refused as
      // a Cast member with a stat block is, foe-return.ts).
      if (!resolved.some((entry) => entry.npcId === named.id)) {
        field({
          slug: match?.slug ?? "custom",
          name: displayName,
          // Back from an earlier fight, they are who they were there.
          ...(lastRow ? { stats: printed, returning: lastRow.id } : { stats, ...rated }),
          npcId: named.id,
        }, request, group);
      }
      continue;
    }
    for (let index = 0; index < count; index += 1) {
      field({ slug: match?.slug ?? "custom", name: displayName, stats, group, ...rated, ...look }, request, group);
    }
  }
  if (trouble.unknown) {
    return { unknownMonster: trouble.unknown };
  }
  if (trouble.size) {
    return { badMount: trouble.size };
  }
  return { resolved };
}

// Someone of the Cast asked for by name whom no monster answers to: as the
// row their last fight left (one who died there is refused, foe-return.ts),
// or, hostile and never yet in a fight, with a block fitted to the party
// (cast-foes.ts fitStandIns, which rates them again once the whole roster is
// known). The storyteller's set_npc writes no stat block, so the boss it had
// registered could not be fielded at all (issue 1567).
function castStandIn(campaignId: string, cast: readonly Npc[], request: EnemyRequest): ResolvedEnemyRequest | null {
  const npc = castMemberNamed(cast, request.monster) ?? castMemberNamed(cast, request.name ?? "");
  if (!npc) {
    return null;
  }
  const last = lastAppearanceOfNpc(campaignId, npc.id);
  if (last) {
    const row = latestAppearance(last.id) ?? last;
    return { ...(grownSince(campaignId, row) ?? carriedEntry(row)), npcId: npc.id };
  }
  const campaign = fieldsByName(npc) && npc.attitude === "hostile" ? getCampaignById(campaignId) : null;
  if (!campaign) {
    return null;
  }
  // One the record says is a creature fights as that creature, not as a
  // challenge rating with one plain blow (issue 1785).
  const creature = creatureBlockOf(campaign, npc);
  if (creature) {
    return { slug: creature.slug, name: request.name?.trim() || npc.name, stats: creature.stats, npcId: npc.id };
  }
  // One the plan names as a foe is made as the plan describes them.
  const planned = plannedEntry(campaignId, { monster: npc.name })?.planned;
  const entry: ResolvedEnemyRequest = { slug: "custom", name: request.name?.trim() || npc.name, stats: synthesizeStats(0), npcId: npc.id, fitted: true, ...(planned ? { planned } : {}) };
  fitStandIns(campaign, partyLevelsFor(campaign), [entry]);
  return entry;
}

// The story's own boss, back a day or more after an earlier fight: made again
// for the party as it stands now. Their row froze them at the challenge of
// that day, so an antagonist met at 2nd level, or who had stood beside the
// party as one of its guards, fought the last act as they were then. Sooner
// than that they come back hurt, as the fight left them (foe-return.ts).
function grownSince(campaignId: string, row: EncounterEnemy): ResolvedEnemyRequest | null {
  if (row.status === "dead" || (minutesSinceFight(campaignId, row) ?? 0) < STILL_ABOUT_MINUTES) {
    return null;
  }
  const now = plannedEntry(campaignId, { monster: row.displayName });
  return now?.planned?.foe.boss && now.stats.cr > row.cr ? now : null;
}

// A creature from an earlier fight, fighting as that row had it: its block,
// its name, who it is.
function carriedEntry(row: EncounterEnemy): ResolvedEnemyRequest {
  // Its look comes back with it (src/lib/actor-sex-logic.ts): a row from
  // before the column keeps the pick the board drew it with, from its id. A
  // Cast NPC's is read from the Cast instead.
  const gender = row.gender || (row.npcId ? "" : pickedGender(row.id));
  // One spared at the end of a fight the party held left what it had there,
  // for them to take, once (carried-logic.ts searchedBlock).
  const fight = getEncounter(row.encounterId);
  const stats = fight && fight.status !== "active" && searchedFoes(fight).some((enemy) => enemy.id === row.id) ? searchedBlock(row.stats) : row.stats;
  return {
    slug: row.slug,
    name: stats !== row.stats && row.stats.kit ? plainAttackName(row.displayName) : row.displayName,
    stats,
    returning: row.id,
    ...(row.npcId ? { npcId: row.npcId } : {}),
    ...(row.race ? { race: row.race } : {}),
    ...(gender ? { gender } : {}),
    ...(row.revealed ? { revealed: true as const } : {}),
  };
}

// What a spawn's result says of one that went down hidden: the model's
// words are its own (the table's events are kept from naming it, the
// narration is not), so it is told to keep the creature out of them, and
// how it comes out (board-secrets.ts). Said here, where a hidden foe is,
// rather than on the field, which every call carries.
export const UNSEEN_SPAWN_NOTE = "Hidden from the players: off their board and order. Do not name it until it is shown: its attack gives it away, a check_notice against it can spot it, or clear_condition hidden.";

// Foes that came in hidden hold the hidden condition (the Hide action's,
// combat-actions.ts): the rules read them as unseen (advantage on the first
// swing) and their own attack gives them away (enemy-attack.ts), which puts
// the figure on the players' board (src/lib/db/hide-watch.ts). Written
// before their tokens are, which go down hidden themselves.
export function enterHidden(enemies: readonly EncounterEnemy[], ids: ReadonlySet<string>) {
  for (const enemy of enemies) {
    if (ids.has(enemy.id) && !enemy.conditions.some((entry) => entry.trim().toLowerCase() === "hidden")) {
      patchEnemyConditions(enemy.id, [...enemy.conditions, "hidden"]);
    }
  }
}

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const addEnemiesTool: ToolDef = {
  type: "function",
  function: {
    name: "add_enemies",
    description:
      "Bring NEW enemies into the ongoing fight: reinforcements arriving, summoned creatures, an ambusher revealing itself. Call it BEFORE narrating them, never instead: they become real server-tracked combatants with initiative slots and map tokens. The server refuses more than 8 living enemies, or reinforcements past this party's XP ceiling.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        enemies: {
          type: "array",
          minItems: 1,
          maxItems: 4,
          items: {
            type: "object",
            properties: {
              monster: {
                type: "string",
                description: "Monster slug or name ('goblin', 'Gutter Punk').",
              },
              name: {
                type: "string",
                description: "In-world display name, to reskin one.",
              },
              count: { type: "integer", minimum: 1, maximum: 8 },
              cr: {
                type: "number",
                description:
                  "Only for an invented enemy: its challenge rating.",
              },
              returning: { type: "string", description: "An earlier fight's enemyId." },
              race: { type: "string", description: "A humanoid's people (elf, dwarf...), for their face." },
              gender: { type: "string", enum: [...GENDERS] },
              mount: { type: "string" },
              controlled: { type: "boolean" },
              hidden: { type: "boolean" },
            },
            required: ["monster"],
          },
        },
        reason: { type: "string", description: "Short in-fiction cause of their arrival." },
      },
      required: ["enemies"],
    },
  },
};

const addArgsSchema = z.object({
  enemies: z.array(enemyRequestSchema).min(1).max(4),
  reason: z.string().optional(),
});

// What a tool's result says of a pair, on each of its two rows: the GM plays
// the mount's turn to move them, and aims at either by its own enemyId.
export function pairLine(enemies: readonly EncounterEnemy[], enemy: EncounterEnemy): { rides?: string; carries?: string } {
  const mount = enemy.ridesEnemyId ? enemies.find((entry) => entry.id === enemy.ridesEnemyId) : null;
  if (mount?.ledBy === enemy.id) {
    return { rides: `${mount.displayName} (enemyId=${mount.id}), a controlled mount: one token for the pair, moved on ${enemy.displayName}'s turn by ${mount.displayName}'s move_token, at ${mount.displayName}'s speed.` };
  }
  if (enemy.ledBy) {
    const steers = enemies.find((entry) => entry.id === enemy.ledBy);
    return { carries: `${steers?.displayName ?? "its rider"} (enemyId=${enemy.ledBy}), who steers it: no turn of its own and no attacks. On ${steers?.displayName ?? "its rider"}'s turn it moves with move_token and may take_action dash, disengage or dodge.` };
  }
  if (mount) {
    return { rides: `${mount.displayName} (enemyId=${mount.id}): one token for the pair, moved by ${mount.displayName}'s move_token on its own turn. ${enemy.displayName} has no movement of its own.` };
  }
  const rider = enemies.find((entry) => entry.ridesEnemyId === enemy.id);
  return rider ? { carries: `${rider.displayName} (enemyId=${rider.id}), on ${rider.displayName}'s token: it keeps its own turn and attacks, and its move carries them both.` } : {};
}

// Accepts the documented {enemies:[...]} shape, or flat monster/name/count
// keys (the textual-salvage path cannot produce arrays).
function parseAddArgs(rawArguments: string): z.infer<typeof addArgsSchema> | null {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch {
    return null;
  }
  const nested = addArgsSchema.safeParse(raw);
  if (nested.success) {
    return nested.data;
  }
  const flat = enemyRequestSchema.extend({ reason: z.string().optional() }).safeParse(raw);
  if (flat.success) {
    // Every field an enemy takes (encounter-tools.ts parseStartArgs).
    const { reason, ...enemy } = flat.data;
    return { enemies: [enemy], reason };
  }
  return null;
}

export function handleAddEnemies(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
): ToolResult {
  const encounter = getActiveEncounter(campaign.id);
  if (!encounter) {
    return { error: "No active encounter; use start_encounter to begin a fight.", retry: true };
  }
  const args = parseAddArgs(rawArguments);
  if (!args) {
    // With each field zod refused and why (#875).
    return argumentsRefusal('Invalid add_enemies arguments. Send {"enemies":[{"monster":"goblin","count":2}]}.', addArgsSchema, rawArguments);
  }
  const outcome = resolveEnemyRequests(campaign.gameSettings, args.enemies, spellAuthorsFor(campaign), campaign.id);
  const double = doubleInRoster(campaign, outcome);
  if (double) {
    return double;
  }
  if ("unknownMonster" in outcome) {
    return unknownMonsterRefusal(campaign, outcome.unknownMonster, args.enemies, fightingParty(campaign, atTheFight(encounter, sheets)).map((sheet) => sheet.level));
  }
  if ("unknownReturning" in outcome) {
    return unknownReturning(campaign.id, outcome.unknownReturning);
  }
  if ("badMount" in outcome) {
    return { error: `${outcome.badMount} Nobody was added.`, refused: "rules" };
  }

  // Characters named here fight as their own sheets (sheet-foes.ts): fielded
  // below, once the enemy rows are in.
  const rows = outcome.resolved.filter((entry) => !entry.sheetFoe);
  const foes = outcome.resolved.flatMap((entry) => (entry.sheetFoe ? [entry.sheetFoe] : []));
  // A creature from an earlier fight comes in as it was left (issue #667).
  const arrivals = arrivalsFor(campaign, rows, encounter.id);
  if ("error" in arrivals) {
    return arrivals;
  }
  const existing = listEnemies(encounter.id);
  // Who is standing against the party now: one knocked out, dead or fled
  // is out of the fight and takes no place under the cap nor in the budget
  // (issue #667: a knocked-out goblin kept a reinforcement out).
  // Nor does an ally: the captain at the party's side counted as one of the
  // foes, and she and her guards made the smallest reinforcement too deadly.
  const standing = existing.filter((enemy) => !isDefeated(enemy) && encounter.sides[enemy.id] !== "party");
  const arrivingStanding = outcome.resolved.filter((entry) => {
    const rowIndex = rows.indexOf(entry);
    return rowIndex < 0 || !arrivals.carries[rowIndex]?.knockedOut;
  });
  // A controlled mount takes no turn and is no combatant under the cap, nor
  // in the multiplier; its XP counts (issue 1055, ruling 3).
  if (takingOwnTurn(standing, encounter).length + arrivingStanding.filter((entry) => !entry.led).length > MAX_COMBATANTS) {
    return { error: `Too many combatants: keep the fight to ${MAX_COMBATANTS} living enemies or fewer.`, retry: true };
  }
  // Budget check over the whole living opposition, reinforcements included,
  // against the characters fighting it (src/lib/dm/party-budget.ts).
  const partyLevels = fightingParty(campaign, atTheFight(encounter, sheets)).map((sheet) => sheet.level);
  fitStandIns(campaign, partyLevels, arrivingStanding, {
    own: takingOwnTurn(standing, encounter).map((enemy) => enemy.cr),
    led: standing.filter((enemy) => enemy.ledBy).map((enemy) => enemy.cr),
  });
  const evaluation = evaluateEncounter(partyLevels, [
    ...takingOwnTurn(standing, encounter).map((enemy) => enemy.cr),
    ...arrivingStanding.filter((entry) => !entry.led).map((entry) => entry.stats.cr),
  ], [
    ...standing.filter((enemy) => enemy.ledBy).map((enemy) => enemy.cr),
    ...arrivingStanding.filter((entry) => entry.led).map((entry) => entry.stats.cr),
  ]);
  const ceiling = encounterCeiling(campaign.difficulty, evaluation.thresholds.deadly);
  if (evaluation.adjustedXp > ceiling) {
    return {
      error: `Too deadly: with these reinforcements the adjusted XP is ${evaluation.adjustedXp} vs an allowed ceiling of ${ceiling}. Add fewer or weaker enemies.${fitWords(partyLevels, ceiling, { asked: arrivingStanding.filter((entry) => !entry.led).length, beside: takingOwnTurn(standing, encounter).map((enemy) => enemy.cr), led: standing.filter((enemy) => enemy.ledBy).map((enemy) => enemy.cr) })}${keepThePeople(campaign, partyLevels, arrivingStanding, standing.length > 0)}${smallerRoster(partyLevels, ceiling, arrivingStanding.map(fitFoe), { own: takingOwnTurn(standing, encounter).map((enemy) => enemy.cr), led: standing.filter((enemy) => enemy.ledBy).map((enemy) => enemy.cr) })}`,
      retry: true,
    };
  }

  // A creature that fled this same fight takes the field again on its own
  // row; the rest arrive on rows of their own.
  const rejoining = rows.flatMap((entry, index) => {
    const carry = arrivals.carries[index];
    return carry?.rejoin ? [{ id: carry.rejoin, carry, hidden: entry.hidden }] : [];
  });
  const arriving = rows.flatMap((entry, index) => (arrivals.carries[index]?.rejoin ? [] : [{ entry, carry: arrivals.carries[index] }]));
  // Numbered with the enemies already in the fight, as one run per kind
  // (issue 98). One who stood alone under a plain name takes a number now
  // that there are more of them: in the tracker, in the order, on the board.
  // A creature come back from an earlier fight keeps its name there, so it
  // is numbered as one already here.
  const carriedHere = arriving.filter((arrival) => arrival.carry);
  const freshHere = arriving.filter((arrival) => !arrival.carry);
  const before = [...existing.map((enemy) => enemy.displayName), ...carriedHere.map((arrival) => arrival.entry.name)];
  const { names: freshNames, renames } = nameArrivals(before, freshHere.map((arrival) => arrival.entry.name));
  const carriedNames = carriedHere.map((arrival) => arrival.entry.name);
  const renamed: Array<{ enemy: EncounterEnemy; name: string }> = [];
  for (const { index, name } of renames) {
    if (index < existing.length) {
      renamed.push({ enemy: existing[index], name });
    } else {
      carriedNames[index - existing.length] = name;
    }
  }
  for (const { enemy, name } of renamed) {
    renameEnemy(enemy.id, name);
    for (const entry of encounter.order) {
      if (entry.kind === "enemy" && entry.enemyId === enemy.id) {
        entry.name = name;
      }
    }
  }
  const numberedAs = (arrival: (typeof arriving)[number]) =>
    arrival.carry ? carriedNames[carriedHere.indexOf(arrival)] : freshNames[freshHere.indexOf(arrival)];
  // Each one's kit, before anything names it: the weapon a copy drew is part
  // of the name its initiative is recorded under.
  const copies = fieldedCopies(arriving.map((arrival) => ({ entry: arrival.entry, name: numberedAs(arrival), carried: Boolean(arrival.carry) })));
  const nameOf = (arrival: (typeof arriving)[number]) => copies[arriving.indexOf(arrival)].name;
  // Enemy initiative rolls silently at spawn, like start_encounter: once
  // for each group of identical creatures. One back from an earlier fight
  // is no member of a group here and rolls alone.
  const initiatives = groupInitiatives(
    campaign.id,
    arriving.map((arrival) => (arrival.carry ? { ...arrival.entry, group: undefined } : arrival.entry)),
    arriving.map(nameOf),
    ledIndexes(arriving.map((arrival) => arrival.entry)),
  );
  const arrived = arriving.map((arrival, index) =>
    insertEnemy({
      encounterId: encounter.id,
      campaignId: campaign.id,
      slug: arrival.entry.slug,
      displayName: nameOf(arrival),
      initiative: initiatives[index],
      stats: fieldedStats(arrival.entry, Boolean(arrival.carry), copies[index].stats),
      ...(arrival.entry.npcId ? { npcId: arrival.entry.npcId } : {}),
      race: arrival.entry.race,
      gender: arrival.entry.gender,
      revealed: arrival.entry.revealed,
      ...(arrival.carry ? { arrives: arrival.carry.arrives } : {}),
    }),
  ).map((enemy) => layMindsOnRow(campaign.id, enemy));
  // What a newcomer is found with (rolled-items.ts), as at a fight's start:
  // after its initiative and its hit dice.
  const fresh = arrived.flatMap((enemy, index) => (!arriving[index].carry && !arriving[index].entry.npcId && !arriving[index].entry.sheetFoe ? [enemy.id] : []));
  const made = fieldRolledItems(campaign, encounter.id, fresh) ? arrived.map((enemy) => getEnemy(enemy.id) ?? enemy) : arrived;
  // Each rider on its mount (enemy-riders.ts). One who rejoins on the row it
  // fled on is not among these, so its mount arrives beside it, unridden.
  const inserted = linkPairs(made, carriedIndexes(arriving.map((arrival) => arrival.entry)), arriving.map((arrival) => arrival.entry.led));
  const back = rejoining.flatMap(({ id, carry }) => {
    // Turned back to fight, so its nerve is whole again, as it is for one who
    // comes back to a later fight on a new row (morale.ts).
    setEnemyBroken(id, false);
    const row = patchEnemyHp(id, carry.arrives.currentHp, "alive");
    return row ? [row] : [];
  });
  // Legendary pools for the arrivals, the lair flag kept (issue #667: a
  // reinforcement had none until its first turn), and what one come back
  // kept of its pools.
  const kept = new Map(
    arriving.flatMap((arrival, index) => (arrival.carry?.legendary ? [[inserted[index].id, arrival.carry.legendary] as const] : [])),
  );
  initLegendaryPools(encounter, inserted, encounter.legendary.lair, kept);

  // Splice into a locked order without moving the pointer off the current
  // PC; during initiative collection the order builds later from the DB.
  if (encounter.orderReady) {
    // A controlled mount takes no place of its own (enemy-riders.ts).
    const newEntries: OrderEntry[] = takingOwnTurn(inserted, encounter).map((enemy) => ({
      kind: "enemy",
      enemyId: enemy.id,
      name: enemy.displayName,
      initiative: enemy.initiative ?? 0,
    }));
    const spliced = spliceIntoOrder(encounter.order, encounter.turnIndex, newEntries);
    encounter.order = spliced.order;
    encounter.turnIndex = spliced.turnIndex;
  }
  saveEncounter(encounter);
  // Those asked for unseen go down hidden (enemyRequestSchema hidden).
  const unseenIds = new Set([
    ...made.flatMap((enemy, index) => (arriving[index].entry.hidden ? [enemy.id] : [])),
    ...rejoining.flatMap((entry) => (entry.hidden ? [entry.id] : [])),
  ]);
  enterHidden([...inserted, ...back], unseenIds);

  // Tokens: cluster near existing enemies, or enter far from the party.
  const map = getBattleMapForEncounter(encounter.id);
  if (map) {
    for (const { enemy, name } of renamed) {
      renameTokenByRef(map.id, enemy.id, name);
    }
    const tokens = listTokens(map.id);
    // A creature back on the field comes in as a newcomer does; its old
    // token went when it fled.
    // A mount with its rider on it stands on its rider's token (ruling 1).
    const placing = [...onOwnToken(inserted), ...back.filter((enemy) => !getTokenByRef(map.id, enemy.id))];
    // Each arrival is set down where its whole space is open, among the
    // whole spaces of those already there (a rider's pair read as the
    // mount's size): read by single squares, an ogre came in overlapping
    // the creature beside it, and anyone could land inside a Large token.
    const spots = findSpawnTiles(
      map.terrain,
      map.width,
      map.height,
      occupiedTiles(map, tokens, null, tokenFootprint),
      placing.length,
      tokens.filter((token) => token.kind === "enemy").map((token) => ({ x: token.x, y: token.y })),
      tokens.filter((token) => token.kind === "pc").map((token) => ({ x: token.x, y: token.y })),
      placing.map((enemy) => enemyFootprint(getEnemy(enemy.id) ?? enemy)),
    );
    placing.forEach((enemy, index) => {
      const spot = spots[index];
      if (spot) {
        insertToken({
          mapId: map.id,
          campaignId: campaign.id,
          kind: "enemy",
          refId: enemy.id,
          name: enemy.displayName,
          x: spot.x,
          y: spot.y,
          hidden: unseenIds.has(enemy.id),
        });
      }
    });
    publishBattleMapUpdate(campaign.id);
  }
  const fielded = foes.length ? fieldSheetFoes(campaign, foes) : [];
  publishEncounter(campaign.id);
  // A Cast member arrived with no face is painted one (fight-portraits.ts).
  paintFightingCast(campaign, inserted);

  return {
    ok: true,
    ...arrivalSounds(campaign, [...inserted, ...back].filter((enemy) => !unseenIds.has(enemy.id))),
    added: [
      ...[...inserted, ...back].map((enemy) => {
        const carry = arriving.find((_, index) => inserted[index]?.id === enemy.id)?.carry ?? rejoining.find((entry) => entry.id === enemy.id)?.carry;
        return {
          enemyId: enemy.id,
          name: enemy.displayName,
          ac: enemy.ac,
          hp: `${enemy.currentHp}/${enemy.maxHp}`,
          ...(carry ? { returning: carry.line } : fittedLine(arriving.find((_, index) => inserted[index]?.id === enemy.id)?.entry)),
          ...(unseenIds.has(enemy.id) ? { hidden: UNSEEN_SPAWN_NOTE } : {}),
          ...pairLine(inserted, enemy),
        };
      }),
      ...fielded.map((sheet) => ({ characterId: sheet.id, name: sheet.name, ac: sheet.ac, hp: `${sheet.currentHp}/${sheet.maxHp}`, side: "foe" })),
    ],
    // Told, so the next call and the next passage use the name on the board.
    ...(renamed.length
      ? { renamed: renamed.map(({ enemy, name }) => ({ enemyId: enemy.id, was: enemy.displayName, name })) }
      : {}),
    note: "The reinforcements are in the fight and on the map. They act at their initiative; narrate their arrival now.",
  };
}
