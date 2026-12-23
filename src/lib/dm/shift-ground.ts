import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import type { DmTurn } from "@/lib/db/dm-turns";
import { getBattleMapForEncounter, setBattleMapMovingParts } from "@/lib/db/battle-maps";
import { getActiveBoard } from "@/lib/db/encounters";
import { PART_LIMITS, normalizeMovingParts } from "@/lib/battlemap/moving-parts";
import { freshName } from "@/lib/battlemap/part-edit-logic";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { partNamed, workPartAsGm } from "@/lib/dm/moving-parts-worked";
import { invalidArguments, type ToolResult } from "@/lib/dm/tool-errors";

// The AI GM's hand on the ground itself: a floor that opens, a hall that
// floods, a wall that drops, there and then or under the next foot. Each is a
// moving part of the board like one a person drew (moving-parts.ts), so the
// leap clear, the fall, the look of it and putting it back are the ones every
// part has, and the GM's own panel lists it.

export const SHIFT_GROUND_TOOL_NAMES = ["shift_ground"] as const;

const KINDS = ["pit", "chasm", "water", "wall", "difficult", "floor"] as const;

// The save to leap clear of a floor that opens with no warning drawn for it:
// a hard trap's DC would be the GM's to draw, this is a sudden one's.
const LEAP_DC = 13;
const SPOT_DC = 15;

export const shiftGroundTool = {
  type: "function" as const,
  function: {
    name: "shift_ground",
    description:
      "Change the map's ground now (a pit opens, a room floods, a wall drops), or work a moving part GAME STATE lists. The server rolls the leaps and falls.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        part: { type: "string", description: "A moving part's name. Without it, the squares below change." },
        undo: { type: "boolean", description: "true puts that part back." },
        to: { type: "string", enum: [...KINDS], description: "What the squares become; difficult is rough ground." },
        x: { type: "integer", description: "A corner square." },
        y: { type: "integer" },
        x2: { type: "integer", description: "The opposite corner. Default: one square." },
        y2: { type: "integer" },
        hidden: { type: "boolean", description: "true: looks sound until someone steps there. Default: false, now." },
        name: { type: "string", description: "What the players read it called." },
      },
      required: [],
    },
  },
};

// A weak caller's "true", "3" and null read as what they say.
const flag = z.preprocess((value) => value === true || value === "true", z.boolean());
const square = z.preprocess(
  (value) => (value === null || value === "" || value === undefined ? undefined : Number(value)),
  z.number().int().min(0).max(200).optional(),
);
const words = (max: number) => z.preprocess((value) => (typeof value === "string" && value.trim() ? value.trim().slice(0, max) : undefined), z.string().optional());
const argsSchema = z.object({
  part: words(80),
  undo: flag.optional(),
  to: z.preprocess((value) => value || undefined, z.enum(KINDS).optional()),
  x: square,
  y: square,
  x2: square,
  y2: square,
  hidden: flag.optional(),
  name: words(PART_LIMITS.name),
});

const EXAMPLE = '{"to":"pit","x":4,"y":5,"x2":5,"y2":6,"name":"Rotten floor"}';

export function handleShiftGround(campaign: Campaign, turn: DmTurn, rawArguments: string): ToolResult {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch {
    raw = null;
  }
  const parsed = argsSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidArguments(`shift_ground takes a part's name, or squares and what they become: ${EXAMPLE}`, parsed.error, raw);
  }
  const args = parsed.data;
  const board = getActiveBoard(campaign.id);
  const map = board ? getBattleMapForEncounter(board.id) : null;
  if (!map) {
    return { error: "There is no battle map up, so there is no ground on one to change. Narrate it instead.", retry: true };
  }
  if (args.part) {
    const part = partNamed(campaign, args.part, { back: args.undo });
    if (!part) {
      const names = map.movingParts.map((entry) => `"${entry.name}"`).join(", ");
      return { error: `No moving part of this map is called "${args.part}". ${names ? `It has: ${names}.` : "It has none."} To change squares instead, leave part out: ${EXAMPLE}`, retry: true };
    }
    return worked(campaign, part.id, args.undo ? "back" : "go", turn);
  }
  if (!args.to || args.x === undefined || args.y === undefined) {
    return { error: `Say what the squares become and where: ${EXAMPLE}`, retry: true };
  }
  if (map.movingParts.length >= PART_LIMITS.parts) {
    return { error: `This map holds ${PART_LIMITS.parts} moving parts already. Work one of them by name.`, refused: "limit" };
  }
  const [left, right] = [args.x, args.x2 ?? args.x].sort((a, b) => a - b);
  const [top, bottom] = [args.y, args.y2 ?? args.y].sort((a, b) => a - b);
  const tiles = Array.from({ length: (right - left + 1) * (bottom - top + 1) }, (_, at) => ({ x: left + (at % (right - left + 1)), y: top + Math.floor(at / (right - left + 1)) }));
  if (tiles.length > PART_LIMITS.tiles) {
    return { error: `That is ${tiles.length} squares; one change takes at most ${PART_LIMITS.tiles}.`, retry: true };
  }
  const opens = args.to === "pit" || args.to === "chasm";
  // Its own name, so putting one back never puts back another.
  const name = freshName(args.name ?? "The ground", map.movingParts);
  const id = `gm-${crypto.randomUUID().slice(0, 8)}`;
  const next = normalizeMovingParts(
    [
      ...map.movingParts,
      {
        id,
        name,
        tiles,
        does: { kind: "ground", to: args.to, each: false },
        on: args.hidden ? { kind: "step", who: "any", all: false } : { kind: "hand" },
        spot: args.hidden ? SPOT_DC : null,
        leap: opens ? LEAP_DC : null,
      },
    ],
    map.width,
    map.height,
    { live: true },
  );
  if (!next.some((part) => part.id === id)) {
    return { error: `Those squares are off the map or on its edge, which stays rock. It is ${map.width} by ${map.height}.`, retry: true };
  }
  setBattleMapMovingParts(map.id, next);
  if (args.hidden) {
    publishBattleMapUpdate(campaign.id);
    return { ok: true, note: `${name} is set, hidden from the players: the server springs it under the first to step there and tells you. Do not hint at it.` };
  }
  const done = worked(campaign, id, "go", turn);
  if ("error" in done) {
    // Nothing happened, so nothing is left behind to go off later.
    const now = getBattleMapForEncounter(map.encounterId);
    if (now) {
      setBattleMapMovingParts(now.id, now.movingParts.filter((part) => part.id !== id));
    }
  }
  return done;
}

function worked(campaign: Campaign, partId: string, deed: "go" | "back", turn: DmTurn): ToolResult {
  const outcome = workPartAsGm(campaign, partId, deed, turn);
  return "error" in outcome
    ? { error: outcome.error, refused: "rules" }
    : { ok: true, note: `${outcome.full} The board shows it: narrate it, and do not roll its harm again.` };
}
