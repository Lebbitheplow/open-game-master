// What hide_or_reveal (board-secrets.ts) is pointed at, worked out from the
// board alone: a creature by its name or id, a marker by its words, a door
// by its square, or a new marker where none of these answers. The GM keeps
// a lurker, a marker or a door from the players and shows it when the party
// finds it; the AI GM does it with the tool, a person from the token HUD,
// the map studio and the fight tracker.
//
// Pure, so scripts/test-board-secrets.mjs drives it without a database.
import { SCENE_LIMITS, doorKey, type DoorStates, type MapLabel } from "../battlemap/scene.ts";
import { TERRAIN, inBounds, tileIndex } from "../battlemap/types.ts";
import { textKey } from "../language/text-logic.ts";

export type SecretToken = { id: string; kind: string; refId: string; name: string; hidden: boolean };

export type SecretBoard = {
  width: number;
  height: number;
  // The GM's drawing, door glyphs and all.
  drawnTerrain: string;
  doors: DoorStates;
  labels: MapLabel[];
  tokens: SecretToken[];
};

export type SecretTarget =
  | { kind: "token"; token: SecretToken }
  | { kind: "label"; index: number; label: MapLabel }
  | { kind: "door"; x: number; y: number }
  | { kind: "newLabel"; label: MapLabel };

export type SecretAim = { target: string; x?: number; y?: number; hidden: boolean };

const DOOR_WORDS = new Set(["door", "secret door", "the door", "the secret door", "doors"]);

// Everything on the board the call could have meant, for a retry that names
// the choices instead of leaving the model to guess them again.
export function secretChoices(board: SecretBoard): string {
  const hidden = board.tokens.filter((token) => token.hidden).map((token) => token.name);
  const markers = board.labels.filter((label) => label.dmOnly).map((label) => `"${label.text}"`);
  const doors = Object.entries(board.doors).filter(([, state]) => state === "secret").map(([key]) => `(${key})`);
  const parts = [
    hidden.length ? `hidden creatures: ${hidden.join(", ")}` : "",
    markers.length ? `GM-only markers: ${markers.join(", ")}` : "",
    doors.length ? `secret doors at ${doors.join(", ")}` : "",
  ].filter(Boolean);
  return parts.length ? `On this board: ${parts.join("; ")}.` : "Nothing on this board is hidden now.";
}

export function findSecretTarget(board: SecretBoard, aim: SecretAim): SecretTarget | { error: string } {
  const wanted = textKey(aim.target);
  if (!wanted) {
    return { error: "Name what to hide or reveal: a creature's name or enemyId, a marker's words, or door with x and y." };
  }
  const token =
    board.tokens.find((entry) => entry.refId === aim.target.trim() || entry.id === aim.target.trim()) ??
    board.tokens.find((entry) => textKey(entry.name) === wanted);
  if (token) {
    return { kind: "token", token };
  }
  const at = board.labels.findIndex((label) => textKey(label.text) === wanted);
  if (at >= 0) {
    return { kind: "label", index: at, label: board.labels[at] };
  }
  const placed = aim.x !== undefined && aim.y !== undefined;
  if (DOOR_WORDS.has(wanted)) {
    if (!placed) {
      return { error: `Give the door's square as x and y. ${secretChoices(board)}` };
    }
    if (!inBounds(board.width, board.height, aim.x!, aim.y!) || board.drawnTerrain[tileIndex(board.width, aim.x!, aim.y!)] !== TERRAIN.door) {
      return { error: `There is no door at (${aim.x},${aim.y}). ${secretChoices(board)}` };
    }
    return { kind: "door", x: aim.x!, y: aim.y! };
  }
  if (placed) {
    if (!inBounds(board.width, board.height, aim.x!, aim.y!)) {
      return { error: `(${aim.x},${aim.y}) is off the board, which is ${board.width} by ${board.height}.` };
    }
    return {
      kind: "newLabel",
      label: { x: aim.x!, y: aim.y!, text: aim.target.trim().slice(0, SCENE_LIMITS.labelText), dmOnly: aim.hidden },
    };
  }
  return {
    error: `Nothing on the board is called "${aim.target.trim()}". ${secretChoices(board)} To put a new marker down, give x and y.`,
  };
}

// The door states after hiding or showing one: a hidden door is a secret
// one, a found one is open (a door with no state is an open door, scene.ts),
// and a locked door stays locked either way, since being found is not being
// unlocked. Null when nothing changes.
export function doorsAfter(doors: DoorStates, x: number, y: number, hidden: boolean): DoorStates | null {
  const key = doorKey(x, y);
  const state = doors[key];
  if (hidden) {
    return state === "secret" ? null : { ...doors, [key]: "secret" };
  }
  if (state !== "secret") {
    return null;
  }
  const out = { ...doors };
  delete out[key];
  return out;
}

// Whether the board holds anything kept from the players now, the signal
// that opens the tool's group for a small window (tool-profiles.ts).
export function boardHoldsSecrets(board: Pick<SecretBoard, "doors" | "labels" | "tokens">): boolean {
  return (
    board.tokens.some((token) => token.hidden) ||
    board.labels.some((label) => label.dmOnly) ||
    Object.values(board.doors).some((state) => state === "secret")
  );
}

// How far a character who notices something finds a secret door: six
// squares, 30 feet, the reach of a careful look round a room. Farther than
// that the notice was about another door, or none on this board.
export const NOTICE_REACH_TILES = 6;

// What a successful notice turns up on the board (check_notice, src/lib/dm/
// check-tools.ts): the secret door nearest whoever noticed, when the notice
// was for traps and secret doors, and each GM-only marker its reason names.
// The AI GM shows a found thing this way on every window: a tool of its own
// for it left a 48K window under the room the trimmed set keeps
// (scripts/test-enforce-sweep-modelio-schema.mjs budget:lean-48k).
export function noticedSecrets(
  board: Pick<SecretBoard, "doors" | "labels">,
  input: { aboutDoors: boolean; reason: string; near: ReadonlyArray<{ x: number; y: number }> },
): { door: { x: number; y: number } | null; labels: number[] } {
  let door: { x: number; y: number; apart: number } | null = null;
  if (input.aboutDoors && input.near.length) {
    for (const [key, state] of Object.entries(board.doors)) {
      const [x, y] = key.split(",").map(Number);
      if (state !== "secret" || !Number.isInteger(x) || !Number.isInteger(y)) {
        continue;
      }
      const apart = Math.min(...input.near.map((at) => Math.max(Math.abs(at.x - x), Math.abs(at.y - y))));
      if (apart <= NOTICE_REACH_TILES && (!door || apart < door.apart)) {
        door = { x, y, apart };
      }
    }
  }
  const said = textKey(input.reason);
  const labels = said
    ? board.labels.flatMap((label, index) => {
        const words = textKey(label.text);
        return label.dmOnly && words.length >= 3 && said.includes(words) ? [index] : [];
      })
    : [];
  return { door: door ? { x: door.x, y: door.y } : null, labels };
}

// Whether a creature's conditions hold the hidden condition (the Hide
// action's, src/lib/dm/combat-actions.ts HIDDEN).
export function holdsHidden(conditions: readonly string[]): boolean {
  return conditions.some((entry) => textKey(entry) === "hidden");
}
