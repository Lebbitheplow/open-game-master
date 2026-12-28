// A move the GM makes for a player's hero that would draw an opportunity
// attack is asked about before it is made.
//
// A player wrote a Dodge with a flourish, "gives ground a step, axe across
// her body". The GM made the step a real move of five feet, it left the
// foe's reach, and the opportunity attack took 6 of her 17 hit points (arc
// run 2026-12-26, F192). The board knew it would; a table asks first. So the
// AI's move_token for a player's hero is refused once in a turn when the walk
// would draw a swing, naming who strikes and the ways out, and the same move
// sent again is made. A hero who disengaged draws nothing and is never
// asked; a companion the GM plays and a person at the console move freely.
//
// Pure, no "@/" imports.

type Threat = { name: string; attack: string };

const listed = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The refusal's words. `to`: the square asked for.
export function provokingMoveRefusal(name: string, threats: readonly Threat[], to: { x: number; y: number }): string {
  const who = listed(threats.map((threat) => `${threat.name} (${threat.attack})`));
  const one = threats.length === 1;
  return `Moving ${name} to (${to.x},${to.y}) leaves the reach of ${who}: ${one ? "it gets" : "each gets"} an opportunity attack on ${name}. Nothing was moved. If their player only described a stance or a flourish, keep ${name} where they stand and narrate it; to leave safely they Disengage first (take_action disengage, their action); if they mean to go anyway, send the same move_token again and it is made.`;
}

// The moves asked about once already, by GM turn: the same one sent again in
// that turn is the confirmation. A restart forgets them, and the move is
// asked about once more.
const asked = new Map<string, Set<string>>();
const TURNS_KEPT = 50;

// True the first time this move is asked in this turn (refuse it), false
// when it was asked before (make it).
export function firstAsk(turnId: string, characterId: string, to: { x: number; y: number }): boolean {
  const key = `${characterId}:${to.x},${to.y}`;
  const moves = asked.get(turnId) ?? new Set<string>();
  if (moves.has(key)) {
    return false;
  }
  moves.add(key);
  asked.delete(turnId);
  asked.set(turnId, moves);
  if (asked.size > TURNS_KEPT) {
    asked.delete([...asked.keys()][0]);
  }
  return true;
}
