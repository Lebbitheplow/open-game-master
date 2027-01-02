// Racial traits that let a character hide where others cannot, read by the
// Hide action (src/lib/dm/action-tools.ts) before it refuses someone a
// watcher sees clearly.
//
// SRD 5.1:
//   - Naturally Stealthy (lightfoot halfling): can attempt to hide even when
//     obscured only by a creature at least one size larger.
//   - Mask of the Wild (wood elf): can attempt to hide even when only lightly
//     obscured by foliage, heavy rain, falling snow, mist and other natural
//     phenomena.
// A trait answers only for the watchers it covers; any other clear view
// still stops the hide.
import { hasSkulker } from "@/lib/srd/feat-combat";
import { zoneHidesFrom } from "@/lib/dm/zone-rules";
import { attackSight, characterSenses, enemySenses } from "@/lib/dm/attack-light";
import type { Campaign } from "@/lib/db/campaigns";
import { getBattleMapForEncounter, getTokenByRef, listStandings } from "@/lib/db/battle-maps";
import { listEnemies, type EncounterEnemy } from "@/lib/db/encounters";
import { getSheetById } from "@/lib/db/sheets";
import { coverBetween, hasLineOfSight } from "@/lib/battlemap/los";
import { blockedLines } from "@/lib/battlemap/sight-lines";
import { chebyshev, TERRAIN, tileIndex } from "@/lib/battlemap/types";
import { conditionSeesInvisible } from "@/lib/srd/condition-effect-queries";
import { normalizeClock } from "@/lib/dm/calendar";
import { sheetSize } from "@/lib/srd";
import { holdsFeature } from "@/lib/srd/trait-rules";
import { isConditionNamed } from "@/lib/srd/feature-names";
import { weatherPerceptionRider } from "@/lib/srd/weather";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { ToolError } from "@/lib/dm/tool-errors";
import { vanishesInPlainSight } from "@/lib/srd/genre-b-mystery";

const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"];
const rank = (size: string | undefined) => {
  const at = SIZES.indexOf((size ?? "medium").toLowerCase());
  return at < 0 ? 2 : at;
};

// Mask of the Wild's cover: the sky's weather that lightly obscures (fog,
// heavy rain, driving snow), or dim light on an outdoor board.
function lightlyObscuredByNature(campaign: Campaign, map: { outdoors?: boolean; ambient?: string }): boolean {
  if (map.outdoors === false) {
    return false;
  }
  if (map.ambient === "dim") {
    return true;
  }
  return weatherPerceptionRider(normalizeClock(campaign.clock).weather).disadvantage;
}

// take_action's refusal of a Hide (SRD 5.1, Hiding: "You can't hide from a
// creature that can see you clearly"), or null. The board view sends it for
// the viewer's own token, so the Hand shuts its Hide cards in these words;
// before it the cards were open on a lit, open field and the engine refused.
// `plain`: the verdict with no Vanish, for the Hide that must pay for it.
// `spots`: the refusal names the nearest squares out of sight, for the GM's
// call (the Hand's card has no coordinates to show a player).
export function hideRefusal(campaign: Campaign, encounterId: string, sheet: CharacterSheet, options: { plain?: boolean; spots?: boolean } = {}): ToolError | null {
  const watcher = seenClearlyDespiteTraits(campaign, encounterId, sheet);
  // Vanish: "Hide ... even in plain sight" while a use is left (src/lib/srd/genre-b-mystery.ts).
  if (watcher && !options.plain && vanishesInPlainSight(sheet)) {
    return null;
  }
  // Hidden already, from where they hid: the verdict is on hiding anew, and
  // told bare it read as if they were seen (arc run 2027-01-01).
  if (watcher && sheet.conditions.some((entry) => isConditionNamed(entry, "hidden"))) {
    return { error: `${sheet.name} is already hidden. Hiding anew from this square would fail: ${watcher} has a clear line to it.`, refused: "rules" };
  }
  return watcher
    ? { error: `${sheet.name} cannot hide: ${watcher} sees them clearly. They move out of its sight, behind cover or into darkness first, then hide.${options.spots ? hidingSpotWords(encounterId, sheet) : ""}`, refused: "rules" }
    : null;
}

// How far around the hider a spot is looked for: a turn's walk.
const SPOT_TILES = 6;
const SPOTS_NAMED = 3;

// The nearest open squares where no watcher has a clear line to the hider:
// behind a wall or with cover between. By the board's walls and cover alone,
// which is what a move can change; darkness and a larger creature's screen
// are read when the Hide is tried there.
export function hidingSpotsNear(encounterId: string, sheetId: string): Array<{ x: number; y: number; tiles: number }> {
  const map = getBattleMapForEncounter(encounterId);
  const hider = map ? getTokenByRef(map.id, sheetId) : null;
  if (!map || !hider) {
    return [];
  }
  const taken = new Set(listStandings(map.id).filter((token) => token.id !== hider.id).map((token) => `${token.x},${token.y}`));
  const watchers = listEnemies(encounterId)
    .filter((enemy) => enemy.status === "alive" && !enemy.conditions.some((name) => name.toLowerCase() === "blinded"))
    .flatMap((enemy) => {
      const token = getTokenByRef(map.id, enemy.id);
      return token ? [token] : [];
    });
  const spots: Array<{ x: number; y: number; tiles: number }> = [];
  for (let y = Math.max(0, hider.y - SPOT_TILES); y <= Math.min(map.height - 1, hider.y + SPOT_TILES); y += 1) {
    for (let x = Math.max(0, hider.x - SPOT_TILES); x <= Math.min(map.width - 1, hider.x + SPOT_TILES); x += 1) {
      if ((x === hider.x && y === hider.y) || taken.has(`${x},${y}`) || map.terrain[tileIndex(map.width, x, y)] === TERRAIN.wall) {
        continue;
      }
      const unseen = watchers.every(
        (token) => !hasLineOfSight(map.terrain, map.width, token.x, token.y, x, y) || coverBetween(map.terrain, map.width, map.height, token.x, token.y, x, y) > 0,
      );
      // A square nobody can walk to is no hiding place: it must be in the
      // hider's own sight, round a corner at most.
      if (unseen && hasLineOfSight(map.terrain, map.width, hider.x, hider.y, x, y)) {
        spots.push({ x, y, tiles: chebyshev(hider.x, hider.y, x, y) });
      }
    }
  }
  return spots.sort((a, b) => a.tiles - b.tiles || a.y - b.y || a.x - b.x).slice(0, SPOTS_NAMED);
}

// The same as the refusal says it (arc run F185: refused twice, the GM walked
// the rogue beside a pillar still in view, having no way to know which square
// the pillar hid).
function hidingSpotWords(encounterId: string, sheet: CharacterSheet): string {
  const spots = hidingSpotsNear(encounterId, sheet.id);
  if (!getBattleMapForEncounter(encounterId)) {
    return "";
  }
  return spots.length
    ? ` Nearest squares out of every foe's sight: ${spots.map((spot) => `(${spot.x},${spot.y}), ${spot.tiles * 5} ft away`).join("; ")}.`
    : ` No square within ${SPOT_TILES * 5} feet is out of every foe's sight.`;
}

// The name of a watcher who sees this character clearly and whom no trait
// of theirs answers, or null when nobody does.
// `watching`: only these enemies' views count (one side's, for whether that
// side has found a hidden hero: src/lib/dm/enemy-found.ts).
export function seenClearlyDespiteTraits(
  campaign: Campaign,
  encounterId: string,
  sheet: CharacterSheet,
  watching: (enemy: EncounterEnemy) => boolean = () => true,
): string | null {
  const map = getBattleMapForEncounter(encounterId);
  const hider = map ? getTokenByRef(map.id, sheet.id) : null;
  if (!map || !hider) {
    return null;
  }
  const masked = holdsFeature(sheet, "mask of the wild") && lightlyObscuredByNature(campaign, map);
  if (masked) {
    return null;
  }
  // Skulker: lightly obscured is enough to hide, indoors or out (feat-combat.ts).
  if (hasSkulker(sheet) && (map.ambient === "dim" || lightlyObscuredByNature(campaign, map))) {
    return null;
  }
  const stealthy = holdsFeature(sheet, "naturally stealthy");
  const mySize = rank(sheetSize(sheet));
  const tokens = listStandings(map.id);
  // A creature one size larger than the hider standing in the sight lines.
  // A mount under a rider is one, read by its own size; the hider's own
  // mount, on the token they share, is not.
  const screened = (fromX: number, fromY: number) =>
    tokens.some((token) => {
      if (token.refId === sheet.id || token.id === hider.id || (token.x === fromX && token.y === fromY)) {
        return false;
      }
      const other = getSheetById(token.refId);
      const enemy = other ? null : listEnemies(encounterId).find((entry) => entry.id === token.refId);
      const size = other ? sheetSize(other) : (enemy?.stats.size as string | undefined);
      return (
        rank(size) > mySize &&
        blockedLines([{ x: fromX, y: fromY }], [{ x: hider.x, y: hider.y }], (x, y) => x === token.x && y === token.y) > 0
      );
    });
  // "For the purpose of hiding, the creature is heavily obscured" (SRD 5.1,
  // Conditions, Invisible): only a watcher that sees the invisible (See
  // Invisibility, truesight) or needs no sight (blindsight) in range sees it.
  const invisible = sheet.conditions.some((name) => isConditionNamed(name, "invisible"));
  for (const enemy of listEnemies(encounterId)) {
    if (enemy.status !== "alive" || !watching(enemy) || enemy.conditions.some((name) => name.toLowerCase() === "blinded")) {
      continue;
    }
    const token = getTokenByRef(map.id, enemy.id);
    if (!token) {
      continue;
    }
    if (invisible && !conditionSeesInvisible(enemy.conditions)) {
      const senses = enemySenses(enemy);
      const apart = chebyshev(token.x, token.y, hider.x, hider.y);
      if (apart > senses.truesight && apart > senses.blindsight) {
        continue;
      }
    }
    const sighted = hasLineOfSight(map.terrain, map.width, token.x, token.y, hider.x, hider.y);
    const cover = coverBetween(map.terrain, map.width, map.height, token.x, token.y, hider.x, hider.y);
    // Darkness hides only from a watcher who cannot see into it: the board's
    // whole light (its lamps, every carried light, magical darkness) and the
    // watcher's darkvision, blindsight and the rest, read as an attack reads
    // them (attack-light.ts). Darkvision sees darkness as dim light, which
    // only lightly obscures (SRD 5.1, Vision and Light): before, any dark
    // board hid a rogue from a goblin with darkvision, and a rogue standing
    // in an ally's torchlight hid because the torch was not their own.
    const sight = attackSight({ campaignId: campaign.id, encounterId, attacker: { refId: enemy.id, senses: enemySenses(enemy) }, target: { refId: sheet.id, senses: characterSenses(sheet) } });
    const dark = sight ? !sight.attackerSees : map.ambient === "dark" && hider.lightRadius <= 0;
    // A fog cloud or magical darkness between them hides as darkness does (zone-rules.ts).
    if (!sighted || cover > 0 || dark || zoneHidesFrom(map, token, hider, enemySenses(enemy))) {
      continue;
    }
    if (stealthy && screened(token.x, token.y)) {
      continue;
    }
    return enemy.displayName;
  }
  return null;
}
