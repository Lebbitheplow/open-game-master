import type { BattleMap } from "@/lib/db/battle-maps";
import { getCampaignById } from "@/lib/db/campaigns";
import type { Encounter, EncounterEnemy } from "@/lib/db/encounters";
import { footprintDistance, nearestFootprintTile, type Footprint } from "@/lib/battlemap/footprint";
import type { TokenIntent } from "@/lib/battlemap/intent";
import { hasLineOfSight } from "@/lib/battlemap/los";
import { reachableTiles } from "@/lib/battlemap/movement";
import type { BattleToken, XY } from "@/lib/battlemap/types";
import { dominationOrderOf, type CombatSide } from "@/lib/dm/combat-sides-logic";
import { nerveBroken, sideOf } from "@/lib/dm/combatant";
import { incapacitatedBy } from "@/lib/dm/condition-logic";
import { findingFor } from "@/lib/dm/enemy-found";
import { isHiding } from "@/lib/dm/enemy-found-logic";
import { enemyMoveTraits } from "@/lib/dm/enemy-move-traits";
import { enemyAttackProfile } from "@/lib/dm/enemy-profile";
import { fleeHold } from "@/lib/dm/flee-logic";
import { projectIntents, witsOf, type IntentProjectionInput } from "@/lib/dm/intent";
import { isDefeated } from "@/lib/dm/knockout";
import { keepsAside } from "@/lib/dm/legendary-logic";
import { aimHold, leaderOfFoes, leavesBe, unseenAim, walkTiles } from "@/lib/dm/wits";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { spellTurnHold } from "@/lib/srd/condition-effect-queries";

// What each enemy looks about to do, as one viewer's board shows it (the
// guess and its redaction: src/lib/dm/intent.ts). Each creature's mark is
// read as the server's own play of its turn reads it (src/lib/dm/
// wits-turn.ts): the same side, the same wits, the same walk, the same hit
// points and the same holds, so the badge and the blow agree.
//
// Reads the rows the view has already read. `occupiedBy`: the squares taken
// by everyone but the mover (view.ts occupiedTiles, which this must not
// import: the view imports this).
export function viewIntents(input: {
  campaignId: string;
  encounter: Encounter;
  map: BattleMap;
  tokens: BattleToken[];
  enemiesById: Map<string, EncounterEnemy>;
  sheetsById: Map<string, CharacterSheet>;
  footprintOf: (token: BattleToken) => Footprint;
  occupiedBy: (mover: BattleToken) => Set<number>;
  shownTokenIds: Set<string>;
  enemyNumbers: boolean;
}): TokenIntent[] {
  const { campaignId, encounter, tokens, enemiesById, sheetsById, footprintOf } = input;
  const holderOf = (token: BattleToken | undefined) => (token?.kind === "enemy" ? enemiesById.get(token.refId) : token?.kind === "pc" ? sheetsById.get(token.refId) : undefined);
  // A character's and an enemy's side by this fight, anything else with the
  // party, as tokenSides reads them.
  const sides = new Map(tokens.map((token): [string, CombatSide] => [
    token.id,
    token.kind === "enemy" || token.kind === "pc" ? sideOf(encounter, token.kind === "enemy" ? "enemy" : "sheet", token.refId, holderOf(token)) : "party",
  ]));
  const tokenById = new Map(tokens.map((token) => [token.id, token]));
  const led = leaderOfFoes(encounter, [...enemiesById.values()]) !== null;
  return projectIntents({
    round: encounter.round,
    declared: encounter.intents,
    enemies: tokens.flatMap((token): IntentProjectionInput["enemies"] => {
      const enemy = token.kind === "enemy" ? enemiesById.get(token.refId) : undefined;
      // One this viewer is not shown says nothing: no reading is made for it.
      if (!enemy || enemy.status !== "alive" || !input.shownTokenIds.has(token.id)) {
        return [];
      }
      const side = sides.get(token.id) ?? "foe";
      const ordered = dominationOrderOf(enemy.conditions, enemy.conditionMeta as Record<string, Record<string, unknown>>);
      const moveTiles = walkTiles(encounter, enemy, token);
      return [{
        id: enemy.id,
        stats: enemy.stats,
        conditions: enemy.conditions,
        token: { id: token.id, x: token.x, y: token.y, footprint: footprintOf(token) },
        moveTiles,
        // Turned, or fleeing a spell, it spends its turn running, as a
        // creature whose nerve broke does.
        broken: nerveBroken(encounter, enemy) || fleeHold(enemy.conditions) !== null,
        wits: witsOf(enemy.stats.abilities?.int, led && side === "foe" && !enemy.ledBy),
        side,
        waits: (Boolean(enemy.npcId) && side === "party") || incapacitatedBy(enemy.conditions) !== null || spellTurnHold(enemy.conditions, "attack") !== null,
        sentAt: ordered ? (tokens.find((entry) => entry.refId === ordered)?.id ?? null) : null,
        holds: (tokenId) => {
          const foe = holderOf(tokenById.get(tokenId));
          if (!foe) {
            return {};
          }
          const hold = aimHold(enemy, foe);
          return { ...hold, barred: hold.barred || leavesBe(encounter, enemy, foe), aside: keepsAside(encounter, foe.id) };
        },
        lands: landsThisTurn(input, enemy, token, moveTiles),
        job: enemy.job,
      }];
    }),
    marks: tokens.flatMap((token): IntentProjectionInput["marks"] => {
      const side = sides.get(token.id);
      const at = { id: token.id, refId: token.refId, x: token.x, y: token.y, footprint: footprintOf(token), side };
      if (token.kind === "pc") {
        const pc = sheetsById.get(token.refId);
        return [{
          ...at,
          // A hero the enemies have not found is nobody's likely mark
          // (issue 1501, src/lib/dm/enemy-found.ts): the engine would not
          // aim there, and the badge must not say it will.
          hidden: token.hidden || (side === "party" && unfoundByFoes(campaignId, encounter, pc)),
          down: (pc?.currentHp ?? 1) <= 0,
          unseen: pc ? unseenAim("sheet", pc.conditions) : false,
          ...(pc ? { hp: pc.currentHp, maxHp: pc.maxHp } : {}),
        }];
      }
      // A creature fighting on a side is a mark for the other one: the ogre
      // the party dominates, for the goblins it now fights.
      const row = token.kind === "enemy" ? enemiesById.get(token.refId) : undefined;
      return row && !isDefeated(row)
        ? [{ ...at, hidden: token.hidden, unseen: unseenAim("enemy", row.conditions), hp: row.currentHp, maxHp: row.maxHp }]
        : [];
    }),
    shownTokenIds: input.shownTokenIds,
    enemyNumbers: input.enemyNumbers,
  });
}

// Whether the enemies' side has not found this hero. Read only for a hero
// holding the hidden condition, so a board where nobody hides pays nothing.
function unfoundByFoes(campaignId: string, encounter: Encounter, sheet: CharacterSheet | undefined): boolean {
  if (!sheet || !isHiding(sheet.conditions)) {
    return false;
  }
  const campaign = getCampaignById(campaignId);
  return campaign ? findingFor(campaign, encounter, "foe", sheet).state === "unfound" : false;
}

// Whether an attack of this creature's reaches a mark from a square it can
// stand on this turn, as enemy-approach.ts reachesThisTurn finds it when the
// server plays the turn (which the view cannot import). The walk is worked
// out once, and only when the ranking asks (a creature of ordinary sense with
// someone hurt near enough) and the mark is out of reach from where it stands.
function landsThisTurn(
  input: { encounter: Encounter; map: BattleMap; tokens: BattleToken[]; footprintOf: (token: BattleToken) => Footprint; occupiedBy: (mover: BattleToken) => Set<number> },
  enemy: EncounterEnemy,
  token: BattleToken,
  moveTiles: number,
): (tokenId: string) => boolean {
  const { map, tokens, footprintOf } = input;
  const mine = footprintOf(token);
  const profiles = enemy.stats.attacks.filter((attack) => !attack.bonusAction).map((attack) => enemyAttackProfile(attack, enemy.stats.traits ?? []));
  let squares: XY[] | null = null;
  const walked = () => {
    const reached = moveTiles > 0
      ? reachableTiles(map.terrain, map.width, map.height, input.occupiedBy(token), token, moveTiles, mine, false, enemyMoveTraits(map.width, tokens, token, input.encounter.id))
      : new Map<number, unknown>();
    return [...reached.keys()].map((index) => ({ x: index % map.width, y: Math.floor(index / map.width) }));
  };
  return (tokenId) => {
    const mark = tokens.find((entry) => entry.id === tokenId);
    if (!mark) {
      return false;
    }
    const theirs = footprintOf(mark);
    const hitsFrom = (at: XY) => {
      const distance = footprintDistance(at, mine, mark, theirs);
      if (!profiles.some((profile) => (profile.melee && distance <= profile.reachTiles) || (profile.ranged && distance <= profile.longRangeTiles))) {
        return false;
      }
      const to = nearestFootprintTile(mark, theirs, at);
      const from = nearestFootprintTile(at, mine, to);
      return distance <= 1 || hasLineOfSight(map.terrain, map.width, from.x, from.y, to.x, to.y);
    };
    return hitsFrom(token) || (squares ??= walked()).some(hitsFrom);
  };
}
