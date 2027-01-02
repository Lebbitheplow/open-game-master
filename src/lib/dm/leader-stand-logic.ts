// Where a side's leader stands as a fight opens (issue 1501, step 5: "Where
// does it stand?", and the ruling on it: "Whether a leader is plain, and
// where it stands, start from the creature's kind; where it stands only
// affects placement when the fight starts"). Pure: no database, no dice.
//
// Two answers, as the issue asks: in front (a pack's strongest beast, first
// at the prey) or behind (a captain, a chieftain, a cult's priest, kept out
// of reach by the ones it leads). The board has already picked the side's
// squares; the leader only trades squares with one of its own, so the side
// stands on the same ground, the nearest enemy is as near as the story said,
// and the map's own random draws are untouched.

export type LeaderStand = "front" | "behind";

// From the creature's kind (the issue's defaults: "beasts in a pack: plain,
// in front"; soldiers, goblins and kobolds: behind). Everything that is not
// a beast leads from behind unless its author says otherwise (issue 1500,
// lead-ways-logic.ts: the callers read that first).
export function leaderStands(creature: { kind: string | null }): LeaderStand {
  return creature.kind === "beast" ? "front" : "behind";
}

type XY = { x: number; y: number };

// How far a body is from the party: tiles from its nearest square to the
// nearest hero, a diagonal counting as one, as the board measures. `size`:
// the squares along its side, its token kept at the corner `spot`. A big
// creature is measured by the square of it that is nearest: a dire wolf
// whose corner is twelve squares off reaches a square nearer on the side its
// body lies.
export function tilesToParty(spot: XY, party: readonly XY[], size = 1): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (const hero of party) {
    const across = hero.x < spot.x ? spot.x - hero.x : Math.max(0, hero.x - (spot.x + size - 1));
    const down = hero.y < spot.y ? spot.y - hero.y : Math.max(0, hero.y - (spot.y + size - 1));
    nearest = Math.min(nearest, Math.max(across, down));
  }
  return nearest;
}

// The side's squares with the leader stood where it leads from: it trades
// squares with the one of its own that holds the nearest square to the party
// (in front) or the farthest (behind). `spots[i]` is creature i's square;
// `trades[i]` says creature i may trade with the leader: one of its own
// side, and of its own size where the squares were picked to fit each body. A leader already there, a side with nobody
// to trade with and a board with no party on it are left as they were, and a
// tie keeps the leader where it is, so nothing moves without a reason.
// `sizes[i]`: creature i's body on a board where each holds its whole space
// (tilesToParty); left out where the squares are one a creature.
export function standLeader<Spot extends XY>(
  spots: readonly Spot[],
  leaderIndex: number,
  stand: LeaderStand,
  party: readonly XY[],
  trades: readonly boolean[],
  sizes: readonly number[] = [],
): Spot[] {
  const placed = [...spots];
  const own = placed[leaderIndex];
  if (!own || !party.length) {
    return placed;
  }
  const better = (a: number, b: number) => (stand === "front" ? a < b : a > b);
  let pick = leaderIndex;
  let best = tilesToParty(own, party, sizes[leaderIndex]);
  placed.forEach((spot, index) => {
    if (index === leaderIndex || !trades[index]) {
      return;
    }
    const tiles = tilesToParty(spot, party, sizes[index]);
    if (better(tiles, best)) {
      best = tiles;
      pick = index;
    }
  });
  if (pick !== leaderIndex) {
    placed[leaderIndex] = placed[pick];
    placed[pick] = own;
  }
  return placed;
}
