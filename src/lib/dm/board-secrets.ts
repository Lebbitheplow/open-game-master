// What the players may see of the board, kept by the GM: a creature lurking
// unseen, a marker only the GM reads, a secret door. Each is kept from the
// players' projection (src/lib/battlemap/view.ts) until it is shown.
//
// How a GM shows one:
// - A person: the token HUD, the fight tracker and the map studio, and from
//   the console hide_or_reveal, which does all three by name.
// - The AI GM, on every window, through calls it already makes, so the
//   feature costs its prompt nothing (a tool of its own left a 48K window
//   under the room the trimmed set keeps, scripts/test-enforce-sweep-modelio-
//   schema.mjs budget:lean-48k):
//   - a creature is hidden while it holds the hidden condition (the Hide
//     action, set_condition, a foe that came in hidden), and shown when it
//     loses it: clear_condition, a check_notice that spots it, or its own
//     attack giving it away (enemy-attack.ts);
//   - a check_notice that turns something up shows the secret door nearest
//     whoever noticed, and each GM-only marker its reason names.
// - A small window is offered hide_or_reveal itself, in a group that opens
//   while the board keeps something (tool-profiles.ts "secrets"), where the
//   compact set has the room.
import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { getActiveBoard, getEnemy } from "@/lib/db/encounters";
import { getBattleMapForEncounter, getTokenByRef, listTokens, setBattleMapScene, setTokenHidden } from "@/lib/db/battle-maps";
import { onHiding } from "@/lib/db/hide-watch";
import { SCENE_LIMITS } from "@/lib/battlemap/scene";
import { setTokenVisibility } from "@/lib/dm/board";
import { boardHoldsSecrets, doorsAfter, findSecretTarget, noticedSecrets, secretChoices, type SecretBoard } from "@/lib/dm/board-secrets-logic";
import { publishBattleMapUpdate } from "@/lib/dm/map-tools";
import { findParts } from "@/lib/dm/moving-parts";
import { describeParts } from "@/lib/battlemap/parts-describe";
import { publishEncounter } from "@/lib/dm/enemy-damage";
import { publishPersisted } from "@/lib/events";
import { invalidArguments, type ToolResult } from "@/lib/dm/tool-errors";

export const BOARD_SECRET_TOOL_NAMES = ["hide_or_reveal"] as const;

export const hideOrRevealTool = {
  type: "function" as const,
  function: {
    name: "hide_or_reveal",
    description:
      "Show the players a hidden creature, GM-only marker or secret door on the map when they find it, or hide one.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        target: { type: "string", description: "A creature's name or enemyId, a marker's words, or door." },
        hidden: { type: "boolean", description: "true hides it. Default: false, shows it." },
        x: { type: "integer", description: "A door's square, or where a new marker goes." },
        y: { type: "integer" },
      },
      required: ["target"],
    },
  },
};

// The hidden condition moves the creature's figure on and off the players'
// board, whichever route wrote it (src/lib/db/hide-watch.ts). Registered as
// this module loads: the turn loop and the console's dispatch both import
// it, so a condition written by either is followed.
onHiding((enemyId, hidden) => {
  const enemy = getEnemy(enemyId);
  const map = enemy ? getBattleMapForEncounter(enemy.encounterId) : null;
  const token = map && enemy ? getTokenByRef(map.id, enemy.id) : null;
  if (!enemy || !token || token.hidden === hidden) {
    return;
  }
  setTokenHidden(token.id, hidden);
  publishBattleMapUpdate(enemy.campaignId);
  publishEncounter(enemy.campaignId);
});

// A weak caller's "true", "3" and null read as what they say.
const flag = z.preprocess((value) => value === true || value === "true", z.boolean());
const square = z.preprocess(
  (value) => (value === null || value === "" || value === undefined ? undefined : Number(value)),
  z.number().int().min(0).max(200).optional(),
);
const argsSchema = z.object({ target: z.string().trim().min(1).max(80), hidden: flag.optional(), x: square, y: square });

function boardOf(campaignId: string) {
  const board = getActiveBoard(campaignId);
  return board ? getBattleMapForEncounter(board.id) : null;
}

function secretBoard(map: NonNullable<ReturnType<typeof boardOf>>): SecretBoard {
  return {
    width: map.width,
    height: map.height,
    drawnTerrain: map.drawnTerrain,
    doors: map.doors ?? {},
    labels: map.labels ?? [],
    tokens: listTokens(map.id),
  };
}

// Whether the board up now keeps anything from the players: what opens the
// tool for a small window (tool-profiles.ts ProfileSignals.boardSecrets).
export function boardSecretsNow(campaignId: string): boolean {
  const map = boardOf(campaignId);
  return map ? map.movingParts.length > 0 || boardHoldsSecrets(secretBoard(map)) : false;
}

// One line for the GM's state while an exploring board (a scene a person
// opened, a workshop map deployed) keeps something from the players. A
// fight's board is in the state whole (turn.ts buildMapText); a scene's is
// not, so a deployed map's secret door was never known to be there to
// find. Empty when nothing is kept, so a table pays nothing for it.
export function sceneSecretsLine(campaignId: string): string {
  const board = getActiveBoard(campaignId);
  const map = board && board.kind === "scene" ? getBattleMapForEncounter(board.id) : null;
  if (!map) {
    return "";
  }
  const secrets = secretBoard(map);
  const kept = boardHoldsSecrets(secrets)
    ? `The map board keeps these from the players until they find them: a check_notice that turns one up shows a secret door near whoever noticed, or a marker its reason names. ${secretChoices(secrets)}`
    : "";
  // What the ground of the board will do (moving-parts.ts), which a scene's
  // state said nothing of either.
  return [kept, ...describeParts(map.movingParts)].filter(Boolean).join("\n");
}

// The GM's own record, as the board's other hands keep it (board.ts): seen
// by a seat that sees the whole map, never by the players.
function record(campaign: Campaign, note: string) {
  publishPersisted(campaign.id, "dm_board_action", { note });
}

function showLabels(campaign: Campaign, map: NonNullable<ReturnType<typeof boardOf>>, indexes: number[]): string[] {
  const labels = map.labels ?? [];
  if (!indexes.length) {
    return [];
  }
  setBattleMapScene(map.id, { labels: labels.map((label, index) => (indexes.includes(index) ? { ...label, dmOnly: false } : label)) });
  const words = indexes.map((index) => `"${labels[index].text}"`);
  record(campaign, `The ${words.length === 1 ? "marker" : "markers"} ${words.join(", ")} revealed.`);
  return words.map((text) => `The marker ${text} is on the players' board now.`);
}

function showDoor(campaign: Campaign, map: NonNullable<ReturnType<typeof boardOf>>, x: number, y: number): string[] {
  const doors = doorsAfter(map.doors ?? {}, x, y, false);
  if (!doors) {
    return [];
  }
  setBattleMapScene(map.id, { doors });
  record(campaign, `The secret door at ${x + 1}, ${y + 1} is found.`);
  return [`The secret door at (${x},${y}) is found and open: the party can pass it.`];
}

// What a check_notice that turned something up shows on the board: the
// creature it was against, the secret door nearest whoever noticed when it
// was for traps and secret doors, and each GM-only marker its reason names.
// The lines go back to the GM in the check's result.
export function revealNoticed(
  campaign: Campaign,
  input: { againstEnemyId?: string; aboutDoors: boolean; reason: string; noticerIds: readonly string[] },
): string[] {
  const map = boardOf(campaign.id);
  if (!map) {
    return [];
  }
  const lines: string[] = [];
  const tokens = listTokens(map.id);
  const spotted = input.againstEnemyId ? tokens.find((token) => token.refId === input.againstEnemyId) : null;
  if (spotted?.hidden) {
    const outcome = setTokenVisibility(campaign, spotted.id, false);
    if (!("error" in outcome)) {
      lines.push(`${spotted.name} is spotted: on the players' board now.`);
    }
  }
  const near = tokens.filter((token) => input.noticerIds.includes(token.refId)).map((token) => ({ x: token.x, y: token.y }));
  const found = noticedSecrets({ doors: map.doors ?? {}, labels: map.labels ?? [] }, { aboutDoors: input.aboutDoors, reason: input.reason, near });
  lines.push(...(found.door ? showDoor(campaign, map, found.door.x, found.door.y) : []));
  lines.push(...showLabels(campaign, boardOf(campaign.id) ?? map, found.labels));
  if (lines.length) {
    publishBattleMapUpdate(campaign.id);
  }
  // Nearest them, a trapdoor or a loose floor nobody had seen (moving-parts.ts).
  return [...lines, ...(input.aboutDoors && !found.door ? findParts(campaign, input.noticerIds, null) : [])];
}

export function handleHideOrReveal(campaign: Campaign, rawArguments: string): ToolResult {
  let raw: unknown;
  try {
    raw = JSON.parse(rawArguments || "{}");
  } catch {
    raw = null;
  }
  const parsed = argsSchema.safeParse(raw);
  if (!parsed.success) {
    return invalidArguments('hide_or_reveal needs a target: {"target":"Goblin 2","hidden":false}', parsed.error, raw);
  }
  const map = boardOf(campaign.id);
  if (!map) {
    return { error: "There is no battle map up, so nothing on one can be hidden or shown. Narrate it instead.", retry: true };
  }
  const args = parsed.data;
  const hidden = args.hidden === true;
  const board = secretBoard(map);
  const found = findSecretTarget(board, { target: args.target, x: args.x, y: args.y, hidden });
  if ("error" in found) {
    return { error: found.error, retry: true };
  }
  switch (found.kind) {
    case "token": {
      if (found.token.kind === "pc") {
        return { error: "A player's own character cannot be hidden from them.", refused: "rules" };
      }
      if (found.token.hidden === hidden) {
        return { ok: true, note: `${found.token.name} is already ${hidden ? "hidden" : "shown"}. ${secretChoices(board)}` };
      }
      const outcome = setTokenVisibility(campaign, found.token.id, hidden);
      if ("error" in outcome) {
        return { error: outcome.error, retry: true };
      }
      return {
        ok: true,
        note: hidden
          ? `${found.token.name} is hidden: off the players' board and initiative order. Do not name them in narration until you show them.`
          : `${found.token.name} is shown: on the players' board now. Narrate how the party notices them.`,
      };
    }
    case "label": {
      if (found.label.dmOnly === hidden) {
        return { ok: true, note: `The marker "${found.label.text}" is already ${hidden ? "for the GM only" : "shown"}.` };
      }
      if (!hidden) {
        showLabels(campaign, map, [found.index]);
        publishBattleMapUpdate(campaign.id);
        return { ok: true, note: `The marker "${found.label.text}" is on the players' board now, where they have explored.` };
      }
      setBattleMapScene(map.id, { labels: board.labels.map((label, index) => (index === found.index ? { ...label, dmOnly: true } : label)) });
      publishBattleMapUpdate(campaign.id);
      record(campaign, `The GM hid the marker "${found.label.text}".`);
      return { ok: true, note: `The marker "${found.label.text}" is for the GM only now.` };
    }
    case "door": {
      if (!hidden) {
        const shown = showDoor(campaign, map, found.x, found.y);
        if (!shown.length) {
          return { ok: true, note: `The door at (${found.x},${found.y}) is already known to the party.` };
        }
        publishBattleMapUpdate(campaign.id);
        return { ok: true, note: shown[0] };
      }
      const doors = doorsAfter(board.doors, found.x, found.y, true);
      if (!doors) {
        return { ok: true, note: `The door at (${found.x},${found.y}) is already a secret door.` };
      }
      setBattleMapScene(map.id, { doors });
      publishBattleMapUpdate(campaign.id);
      record(campaign, `The GM hid the door at ${found.x + 1}, ${found.y + 1}.`);
      return { ok: true, note: `The door at (${found.x},${found.y}) is a secret door now: a wall to the party until shown.` };
    }
    case "newLabel": {
      if (board.labels.length >= SCENE_LIMITS.labels) {
        return { error: `The board holds ${SCENE_LIMITS.labels} markers already. Show or reuse one of them.`, retry: true };
      }
      setBattleMapScene(map.id, { labels: [...board.labels, found.label] });
      publishBattleMapUpdate(campaign.id);
      record(campaign, `The GM marked "${found.label.text}" at ${found.label.x + 1}, ${found.label.y + 1}${hidden ? ", for the GM only" : ""}.`);
      return {
        ok: true,
        note: hidden
          ? `Marked "${found.label.text}" at (${found.label.x},${found.label.y}) for the GM only. Show it when the party finds it.`
          : `Marked "${found.label.text}" at (${found.label.x},${found.label.y}) on the players' board.`,
      };
    }
  }
}
