// A hero down in water.
//
// A barbarian fell to 0 hit points face down in chest-deep water, and for
// two rounds nothing in GAME STATE said the water mattered: the narration
// had "the black water closing over her shoulder" and nobody was told she
// could drown (arc run 2026-12-26, F89). The engine has the rule
// (apply_hazard type drowning lays "suffocating": no healing and no
// stabilising until they can breathe) and never said when it applies.
//
// SRD 5.1, Suffocating: a creature that runs out of breath "can survive for
// a number of rounds equal to its Constitution modifier (minimum of 1
// round)", then drops to 0 and "can't regain hit points or be stabilized
// until it can breathe again". The SRD does not speak of a creature that is
// already unconscious; ruled as an ordinary table rules it, it cannot hold
// its breath, so the rounds count from when it went under.
//
// The board's water square does not know how deep it is (a ford and a
// flooded hall are the same character), so the server says what the rules
// make of it and the GM, who knows this water, applies it.
//
// Pure, no "@/" imports.

type XY = { x: number; y: number };

export type DownInWater = {
  name: string;
  characterId: string;
  at: XY;
  // Rounds they last without air (Constitution modifier, minimum 1).
  rounds: number;
  // The nearest square that is not water and holds nobody, when there is one.
  dry: XY | null;
};

// The nearest open dry square to `at`, ring by ring. `water` and `blocked`
// answer for a square; off the board is blocked.
export function nearestDrySquare(at: XY, width: number, height: number, water: (x: number, y: number) => boolean, blocked: (x: number, y: number) => boolean): XY | null {
  const reach = Math.max(width, height);
  for (let ring = 1; ring <= reach; ring += 1) {
    let best: XY | null = null;
    for (let y = at.y - ring; y <= at.y + ring; y += 1) {
      for (let x = at.x - ring; x <= at.x + ring; x += 1) {
        const onRing = Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) === ring;
        if (!onRing || x < 0 || y < 0 || x >= width || y >= height || water(x, y) || blocked(x, y)) {
          continue;
        }
        // Straight before diagonal, so the square named is the plain way out.
        if (!best || Math.abs(x - at.x) + Math.abs(y - at.y) < Math.abs(best.x - at.x) + Math.abs(best.y - at.y)) {
          best = { x, y };
        }
      }
    }
    if (best) {
      return best;
    }
  }
  return null;
}

// What GAME STATE says of each: the fact, the rule with its number, the way
// out and the call. Only ever written while a hero lies in water.
export function downInWaterLine(down: DownInWater): string {
  const rounds = `${down.rounds} round${down.rounds === 1 ? "" : "s"}`;
  const out = down.dry ? ` (the nearest is (${down.dry.x},${down.dry.y}))` : "";
  return `${down.name} is down at 0 HP on a water square at (${down.at.x},${down.at.y}). If this water is deep enough to cover someone lying in it, ${down.name} cannot breathe: by the rules they last ${rounds} from going under, and after that cannot be healed or stabilised until their head is above water. An ally beside them lifts their head or drags them to a dry square${out}; healing that brings them above 0 HP gets them up too, while it still can. If nobody does in time, call apply_hazard type drowning for characterId=${down.characterId} with roundsWithoutAir counted from the round they fell. Say the danger in the story now, so the players can act on it.`;
}
