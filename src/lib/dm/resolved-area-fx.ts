// Capture placement and stable token IDs before saves or damage can remove
// or move them. Emit only after the engine has resolved the effect.
import { getBattleMapForEncounter, getTokenByRef, listTokens } from "@/lib/db/battle-maps";
import { blastCells, blastTemplate } from "@/lib/battlemap/area-shape";
import { spellAreaShape } from "@/lib/dm/aoe-shape";
import { footprintTiles } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { planAreaFx, planSpellFx, type AreaTarget, type FxEvent, type FxShape } from "@/lib/battlemap/fx-plan";
import type { AreaSight, ResolvedAreaFx } from "@/lib/battlemap/area-fx-view";
import { buildPlayerMapView, getActiveBattleMap } from "@/lib/battlemap/view";
import { capsFor, listMembers, type Campaign } from "@/lib/db/campaigns";
import { publishFx, soundOffBoard } from "@/lib/dm/fx";
import type { XY } from "@/lib/battlemap/types";

type CapturedArea = {
  mapId: string;
  origin: XY;
  casterTokenId: string;
  spell: string;
  shape: FxShape;
  targets: Array<{ index: number; at: XY; tokenId: string }>;
  fromCaster: boolean;
  tableHides: string[];
  seen: Record<string, AreaSight>;
};

// What each seat sees of the board now. Read only: looking on behalf of an
// effect is not a visit to the board, and adds to nobody's fog memory.
function sightBySeat(campaign: Campaign, direct = false, step?: XY & { id: string }): Record<string, AreaSight> {
  const seen: Record<string, AreaSight> = {};
  for (const { userId } of listMembers(campaign.id)) {
    const caps = capsFor(campaign, userId);
    const view = buildPlayerMapView(campaign.id, userId, { fullVision: caps.fullMap, enemyNumbers: caps.enemyNumbers, readOnly: true, step });
    if (view) {
      // Allies can appear on the board by position alone. A direct effect also
      // needs actual sight of both parties, including through invisibility.
      const unseen = direct && !caps.fullMap ? new Set(view.unseen) : null;
      seen[userId] = {
        mapId: view.mapId,
        width: view.width,
        height: view.height,
        visible: view.visible,
        tokens: view.tokens.filter((token) => !unseen?.has(token.refId)).map(({ id, x, y }) => ({ id, x, y })),
      };
    }
  }
  return seen;
}

// The walk can already be committed. Take sight at the step that drew the
// attack, before any damage, without moving the token or adding to fog.
export function captureOpportunityFx(campaign: Campaign, attackerId: string, walkerId: string, at: XY) {
  return capturePair(campaign, attackerId, walkerId, at);
}

export function captureDirectFx(campaign: Campaign, spell: string | undefined, casterId: string, targetId: string) {
  if (!spell) return;
  const pair = capturePair(campaign, casterId, targetId);
  if (pair) return { ...pair, spell };
}

// Capture before a killing blow can remove the target.
function capturePair(campaign: Campaign, casterId: string, targetId: string, at?: XY) {
  const map = getActiveBattleMap(campaign.id);
  if (!map) return;
  const caster = getTokenByRef(map.id, casterId);
  const target = getTokenByRef(map.id, targetId);
  if (!caster || !target) return;
  const tableHides = [caster, target].filter((token) => token.hidden).map((token) => token.id);
  const to = at ?? target;
  return {
    mapId: map.id,
    from: { x: caster.x, y: caster.y },
    to: { x: to.x, y: to.y },
    fromTokenId: caster.id,
    toTokenId: target.id,
    seen: sightBySeat(campaign, true, at && { id: target.id, x: at.x, y: at.y }),
    ...(tableHides.length ? { tableHides } : {}),
  };
}

export function publishDirectFx(campaignId: string, fx: FxEvent | null, capture: ReturnType<typeof captureDirectFx>) {
  if (!fx) return;
  // A redirected strike cannot borrow a different victim's captured sight.
  if (capture && (fx.fromTokenId !== capture.fromTokenId || fx.toTokenId !== capture.toTokenId)) return;
  publishFx(campaignId, fx.spell && capture ? { ...fx, ...capture } : fx);
}

export function captureAreaFx(input: {
  campaign: Campaign;
  encounterId: string;
  casterId: string;
  spell: string;
  authors: string[];
  placement: { at?: XY; toward?: XY };
  refs: string[];
  boardPlaced?: boolean;
}): CapturedArea | null {
  const map = getBattleMapForEncounter(input.encounterId);
  const area = spellAreaShape(input.spell, input.authors);
  if (!map || !area) return null;
  const caster = getTokenByRef(map.id, input.casterId);
  if (!caster) return null;
  // Named self areas from larger creatures can be validated from any edge
  // of their footprint. Only the board-driven path fixes the exact template.
  if (!input.boardPlaced && area.self && tokenFootprint(caster) > 1) return null;
  // Named-only casts can be valid without specifying *which* placement fits.
  // Do not invent an impact point; only animate the actual chosen template.
  const spec = blastTemplate(area, { caster: { x: caster.x, y: caster.y }, ...input.placement });
  if (!spec) return null;
  const cells = new Set(blastCells(map, area, { caster: { x: caster.x, y: caster.y }, ...input.placement }));
  if (!cells.size) return null;
  // Named casts may resolve at another legal placement or include a creature
  // outside this candidate. Suppress the presentation instead of drawing a
  // template that contradicts the engine. A large target can overlap via
  // any square of its footprint, not just its top-left anchor.
  for (const ref of input.refs) {
    const token = getTokenByRef(map.id, ref);
    if (token && !footprintTiles({ x: token.x, y: token.y }, tokenFootprint(token))
      .some((cell) => cells.has(cell.y * map.width + cell.x))) return null;
  }
  const tiles = [...cells].map((index) => ({ x: index % map.width, y: Math.floor(index / map.width) }));
  const used = new Set<string>();
  const targets = input.refs.flatMap((ref, index) => {
    const token = getTokenByRef(map.id, ref);
    if (!token || used.has(token.id)) return [];
    used.add(token.id);
    return [{ index, tokenId: token.id, at: { x: token.x, y: token.y } }];
  });
  const placed = Boolean(input.placement.at && !area.self);
  return {
    mapId: map.id,
    fromCaster: !placed,
    tableHides: listTokens(map.id).filter((token) => token.hidden && (token.id === caster.id || used.has(token.id))).map((token) => token.id),
    seen: sightBySeat(input.campaign),
    origin: placed && input.placement.at ? { x: input.placement.at.x, y: input.placement.at.y } : { x: spec.origin.x, y: spec.origin.y },
    casterTokenId: caster.id,
    spell: input.spell,
    shape: { kind: spec.shape, sizeFeet: spec.sizeFeet, tiles },
    targets,
  };
}

export function publishResolvedAreaFx(
  campaignId: string,
  captured: CapturedArea | null,
  results: Array<Record<string, unknown>>,
  halfOnSave: boolean,
  damageType?: string,
) {
  if (!captured) {
    if (results.length) soundOffBoard(campaignId, (nowhere) => planSpellFx({ to: nowhere, resolution: "save", saved: false, halfOnSave, ...(damageType ? { damageType } : {}) }));
    return;
  }
  const targets: AreaTarget[] = captured.targets.flatMap(({ index, at, tokenId }) => {
    const row = results[index];
    if (!row || typeof row.success !== "boolean") return [];
    const raw = row.damageApplied ?? row.damage;
    const damage = typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
    const landed = (damage ?? 0) > 0 || Boolean(row.conditionApplied) || (Array.isArray(row.effects) && row.effects.length > 0);
    return [{ at, tokenId, saved: row.success, damage, landed }];
  });
  const planned = planAreaFx({
    mapId: captured.mapId,
    origin: captured.origin,
    casterTokenId: captured.casterTokenId,
    spell: captured.spell,
    shape: captured.shape,
    targets,
    halfOnSave,
    damageType,
    // Even a mixed PC/enemy area is conservatively redacted as a whole on
    // seats without permission to see actual enemy damage.
    secretNumbers: true,
  });
  if (!planned) return;
  const resolved: ResolvedAreaFx = { ...planned, seen: captured.seen, fromCaster: captured.fromCaster, tableHides: captured.tableHides };
  publishFx(campaignId, resolved);
}
