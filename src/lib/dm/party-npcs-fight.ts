// The NPCs the party travels with take the field beside it when a fight
// opens, and the fight's end writes back what it did to them. The rules
// are src/lib/dm/party-npcs-fight-logic.ts; this file reads the roster and
// writes the rows. Ported from carlitose's fork (PR #1000).

import type { Campaign } from "@/lib/db/campaigns";
import { withSide } from "@/lib/dm/combat-sides-logic";
import { getCurrentLocation } from "@/lib/db/locations";
import { textKey, words } from "@/lib/language/text-logic";
import { resolveMonster } from "@/lib/bestiary";
import { getNpcById, listNpcs, setNpcState, type Npc } from "@/lib/db/npcs";
import { listRecentMessages } from "@/lib/db/messages";
import { insertEnemy, listEnemies, saveEncounter, setEncounterSides, type Encounter, type EncounterEnemy } from "@/lib/db/encounters";
import { lastAppearanceOfNpc, latestAppearance } from "@/lib/db/foe-history";
import { groupInitiatives, resolveEnemyRequests, type ResolvedEnemyRequest } from "@/lib/dm/encounter-spawn";
import { arrivalsFor } from "@/lib/dm/foe-return";
import { personIsHere } from "@/lib/dm/cast-foes-logic";
import { KNOCKED_OUT } from "@/lib/dm/knockout";
import { partyFollowers } from "@/lib/dm/npc-state-logic";
import { sheetNamesById } from "@/lib/db/sheets";
import { creatureBlockOf } from "@/lib/dm/npc-creature";
import { castWithSheets, namedForKind } from "@/lib/dm/one-body";
import { allyBlockAt, allyField, foeStateAfterFight, MOST_FRIENDS, plainTrade, roleBlockServes, spokenOf, stateAfterFight, UNARMED_ALLY_BLOCK, type AllyField } from "@/lib/dm/party-npcs-fight-logic";
import { MAX_COMBATANTS, partyLevelsFor } from "@/lib/dm/party-budget";
import { plannedEntry } from "@/lib/dm/planned-foes";
import { openAside } from "@/lib/dm/turn-seats";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { spellAuthorsFor } from "@/lib/dm/spell-authors";

// How far back a scene's own words reach: the last posts before the fight.
const SCENE_POSTS = 8;

// The friends the scene has beside the party who do not travel with it: at
// the party's place in the record, friendly, and spoken of as the fight
// opened. Being in the same town is not being in the room, so the place
// alone fields nobody.
function friendsHere(campaign: Campaign, summary: string, npcs: readonly Npc[], place: string): Set<string> {
  const scene = [summary, ...listRecentMessages(campaign.id, SCENE_POSTS).filter((post) => post.authorType !== "system").map((post) => post.content)].filter(Boolean);
  const cast = npcs.map((npc) => ({ npc, names: [npc.name, ...npc.aliases] }));
  return new Set(
    spokenOf(cast, scene)
      .filter(({ person, as }) => person.npc.attitude === "friendly" && personIsHere({ names: as, location: person.npc.location }, place, scene.join("\n")))
      .slice(0, MOST_FRIENDS)
      .map(({ person }) => person.npc.id),
  );
}

// The block an ally fights with. `joins`: they take their turns; a friend
// who only happens to be there, with no fighter's trade, keeps out of it
// until the GM has them act.
function allyEntry(campaign: Campaign, npc: Npc, field: AllyField, travels: boolean, level: number): { entry: ResolvedEnemyRequest; joins: boolean } | null {
  const authors = { userIds: spellAuthorsFor(campaign) };
  // One who is no person fights as what they are, bound or free: a manticore
  // the party had won over took the ladder's shortsword (issue 1785). Its
  // claws cannot be taken from it, so only captivity keeps it out.
  const creature = creatureBlockOf(campaign, npc);
  const free = creature ? npc.state.custody !== "captive" : field.block === null;
  const own = npc.statBlock ? resolveEnemyRequests(campaign.gameSettings, [{ monster: npc.name }], authors.userIds, campaign.id) : null;
  if (own && "resolved" in own && own.resolved[0]?.npcId === npc.id) {
    return { entry: own.resolved[0], joins: free && own.resolved[0].slug !== UNARMED_ALLY_BLOCK };
  }
  const plain = (block: string) => {
    const outcome = resolveEnemyRequests(campaign.gameSettings, [{ monster: block, name: npc.name }]);
    return "resolved" in outcome ? outcome.resolved[0] : undefined;
  };
  if (creature) {
    return { entry: { slug: creature.slug, name: npc.name, stats: creature.stats }, joins: free };
  }
  if (field.block) {
    const entry = plain(field.block);
    return entry ? { entry, joins: false } : null;
  }
  // Somebody the plan made a creature for is that creature on either side.
  const planned = plannedEntry(campaign.id, { monster: npc.name, name: npc.name });
  if (planned) {
    return { entry: planned, joins: true };
  }
  // A word of the role the bestiary has as a whole word of a creature's name:
  // its nearest match holds "host" in "Ghost" and "of" in half the book.
  const fights = (word: string) => {
    const block = word.length > 3 ? resolveMonster(word, campaign.gameSettings, authors) : null;
    return block !== null && block.slug !== UNARMED_ALLY_BLOCK && words(block.baseName).some((own) => textKey(own) === word);
  };
  const plainly = plainTrade(npc, fights);
  const trade = npc.role && !plainly ? resolveMonster(npc.role, campaign.gameSettings, authors) : null;
  const fighter = trade !== null && trade.slug !== UNARMED_ALLY_BLOCK;
  // Somebody the party had held goes along with it and owes it no fight; a
  // clerk is a clerk wherever they travel. Both stand there as themselves, out
  // of the fighting, until the GM has them act.
  const wasHeld = Boolean(npc.state.freedBy) && [...sheetNamesById(campaign.id).values()].some((name) => textKey(name) === textKey(npc.state.freedBy ?? ""));
  if (!fighter && (wasHeld || plainly)) {
    const entry = plain(UNARMED_ALLY_BLOCK);
    return entry ? { entry, joins: false } : null;
  }
  // A passer-by is what their trade says; somebody the story counts on
  // stands as firmly as the party's level asks of anyone beside it.
  if (!travels && !npc.arcCastId) {
    const entry = trade ? { slug: trade.slug, name: npc.name, stats: trade.stats } : plain(UNARMED_ALLY_BLOCK);
    return entry ? { entry, joins: fighter } : null;
  }
  const ladder = plain(allyBlockAt(level)) ?? plain("guard");
  const entry = ladder && trade && fighter && roleBlockServes(trade.stats, ladder.stats, level) ? { slug: trade.slug, name: npc.name, stats: trade.stats } : ladder;
  return entry ? { entry, joins: !wasHeld && (travels || fighter) } : null;
}

const castOnTheirOwn = (campaignId: string) => listNpcs(campaignId).filter((npc) => !npc.archived && !npc.companionSheetId);

const followingParty = (campaignId: string, npcs: readonly Npc[]) =>
  new Set(
    partyFollowers(
      npcs.map((npc) => ({ id: npc.id, name: npc.name, aliases: npc.aliases, state: npc.state })),
      [...sheetNamesById(campaignId).values()],
    ),
  );

// Recorded at another place than the party's (its textKey).
const leftBehind = (npc: Npc, here: string) => here !== "" && npc.location.trim() !== "" && textKey(npc.location) !== here;

// Who fieldPartyNpcs would look to field as a fight of this opening line
// breaks out, asked before there is one (fight-placement.ts).
export function npcsBesideParty(campaign: Campaign, summary: string): Npc[] {
  const npcs = castOnTheirOwn(campaign.id);
  const following = followingParty(campaign.id, npcs);
  const place = getCurrentLocation(campaign.id)?.name ?? "";
  const friends = friendsHere(campaign, summary, npcs, place);
  const onSheets = castWithSheets(campaign.id, npcs);
  return npcs.filter((npc) => !onSheets.has(npc.id) && allyField(npc.state) && (following.has(npc.id) ? !leftBehind(npc, textKey(place)) : friends.has(npc.id)));
}

// Every tracked NPC following the party, and every friend the scene has
// beside it, on the board on its side. NPCs the fight already has (one named
// among the foes) are left where the caller put them, and so is one who
// has a sheet of their own at the table: a guest fights as that, and stood on
// the board twice (one-body.ts). Rows carry no XP: nobody earns anything for
// an ally. `arriving`: the one NPC who comes to a fight already on
// (fight-away.ts), whatever place their record still has them at.
export function fieldPartyNpcs(campaign: Campaign, encounter: Encounter, taken: ReadonlySet<string>, arriving?: string): EncounterEnemy[] {
  const npcs = castOnTheirOwn(campaign.id);
  const following = followingParty(campaign.id, npcs);
  const onSheets = castWithSheets(campaign.id, npcs);
  // A row of their name with no link to them (a name two of the Cast answer
  // to, one back from the dead) is them on the board already. A guard who is
  // only "Guard" is not the party's friend of that name.
  const shown = new Set(
    listEnemies(encounter.id)
      .filter((row) => !namedForKind(campaign, { slug: row.slug, name: row.displayName }))
      .map((row) => textKey(row.displayName)),
  );
  // Only who is where the fight is: one left behind when the party split
  // does not take the board.
  const place = getCurrentLocation(campaign.id)?.name ?? "";
  const here = textKey(place);
  const friends = friendsHere(campaign, encounter.summary, npcs, place);
  const levels = partyLevelsFor(campaign);
  const level = Math.max(1, Math.floor(levels.reduce((sum, each) => sum + each, 0) / Math.max(1, levels.length)));
  const fielded: Array<{ entry: ResolvedEnemyRequest; field: AllyField; joins: boolean }> = [];
  // Those who travel with the party first: a full board leaves out a
  // bystander, never the captain.
  for (const npc of [...npcs.filter((each) => following.has(each.id)), ...npcs.filter((each) => !following.has(each.id) && friends.has(each.id))]) {
    const travels = following.has(npc.id);
    if (arriving !== undefined && npc.id !== arriving) {
      continue;
    }
    const elsewhere = arriving === undefined && travels && leftBehind(npc, here);
    if (elsewhere || taken.has(npc.id) || onSheets.has(npc.id) || shown.has(textKey(npc.name)) || fielded.length >= MAX_COMBATANTS) {
      continue;
    }
    const field = allyField(npc.state);
    if (!field) {
      continue;
    }
    const stands = allyEntry(campaign, npc, field, travels, level);
    if (!stands) {
      continue;
    }
    const { entry, joins } = stands;
    const last = entry.returning ? null : lastAppearanceOfNpc(campaign.id, npc.id);
    fielded.push({
      entry: { ...entry, name: npc.name, npcId: npc.id, group: undefined, ...(last ? { returning: latestAppearance(last.id)?.id ?? last.id } : {}) },
      field,
      joins,
    });
  }
  if (!fielded.length) {
    return [];
  }
  const entries = fielded.map((item) => item.entry);
  const arrivals = arrivalsFor(campaign, entries, null);
  const carries = "carries" in arrivals ? arrivals.carries : entries.map(() => null);
  const names = entries.map((entry) => entry.name);
  const initiatives = groupInitiatives(campaign.id, entries, names);
  let sides = encounter.sides;
  const rows = fielded.map(({ entry, field }, index) => {
    const carried = carries[index]?.arrives;
    const conditions = [...new Set([...(carried?.conditions ?? []), ...field.conditions])];
    const conditionMeta = { ...(carried?.conditionMeta ?? {}), ...(field.down ? { unconscious: { source: KNOCKED_OUT } } : {}) };
    const row = insertEnemy({
      encounterId: encounter.id,
      campaignId: campaign.id,
      slug: entry.slug,
      displayName: entry.name,
      initiative: initiatives[index],
      stats: entry.stats,
      npcId: entry.npcId,
      arrives: {
        currentHp: field.down ? 0 : (carried?.currentHp ?? entry.stats.maxHp),
        conditions,
        conditionMeta,
        xp: 0,
        carriedFrom: carried?.carriedFrom ?? "",
      },
    });
    sides = withSide(sides, "enemy", row.id, "party");
    return row;
  });
  encounter.sides = sides;
  setEncounterSides(encounter.id, sides);
  const aside = rows.flatMap((row, index) => {
    const helpless = fielded[index].field.conditions.length > 0;
    // Friendly only while a spell has them so: no fighter of the party's.
    const charmed = row.conditions.some((entry) => isConditionNamed(entry, "charmed"));
    return helpless || charmed || !fielded[index].joins ? [{ id: row.id, helpless }] : [];
  });
  if (aside.length) {
    openAside(encounter, aside);
    saveEncounter(encounter);
  }
  return rows;
}

// The rows of a fight that stood on the party's side for a tracked NPC.
export function partyNpcRows(encounter: Encounter, enemies: readonly EncounterEnemy[]): EncounterEnemy[] {
  return enemies.filter((enemy) => enemy.npcId && encounter.sides[enemy.id] === "party");
}

// The fight is over: an NPC who fell in it beside the party is dead or down
// in their record, so the story cannot walk them on unhurt. Returns the
// names whose record changed.
export function settlePartyNpcs(encounter: Encounter, enemies: readonly EncounterEnemy[]): string[] {
  const changed: string[] = [];
  for (const row of partyNpcRows(encounter, enemies)) {
    const npc = row.npcId ? getNpcById(row.npcId) : null;
    if (!npc) {
      continue;
    }
    const next = stateAfterFight(npc.state, row);
    if (next.condition !== npc.state.condition || next.restraint !== npc.state.restraint) {
      setNpcState(npc.id, next);
      changed.push(`${npc.name}: ${next.condition !== npc.state.condition ? next.condition : "no longer bound"}`);
    }
  }
  return changed;
}

// And a tracked NPC the fight killed on the other side is dead in their
// record too (audit 2026-12-06, E8): the roster then says so for as long as
// they are listed, where it went on calling them hostile and at their old
// place. Nothing is returned for the GM: the killing blow's own result said
// they were slain.
export function settleFoeNpcs(encounter: Encounter, enemies: readonly EncounterEnemy[]): void {
  for (const row of enemies) {
    const npc = row.npcId && encounter.sides[row.id] !== "party" ? getNpcById(row.npcId) : null;
    if (!npc) {
      continue;
    }
    const next = foeStateAfterFight(npc.state, row);
    if (next.condition !== npc.state.condition) {
      setNpcState(npc.id, next);
    }
  }
}
