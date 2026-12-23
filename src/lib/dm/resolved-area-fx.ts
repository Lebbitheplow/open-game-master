// Capture the exact cast placement and stable token IDs before saves/damage
// can remove or move them. Emit only after the engine has resolved the cast.
import { getBattleMapForEncounter, getTokenByRef } from "@/lib/db/battle-maps";
import { blastTemplate } from "@/lib/battlemap/area-shape";
import { spellAreaShape } from "@/lib/dm/aoe-shape";
import { templateTiles } from "@/lib/battlemap/template";
import { footprintTiles } from "@/lib/battlemap/footprint";
import { tokenFootprint } from "@/lib/dm/board-reach";
import { planAreaFx, type AreaTarget, type FxShape } from "@/lib/battlemap/fx-plan";
import { publishFx } from "@/lib/dm/fx";
import type { XY } from "@/lib/battlemap/types";

type CapturedArea = {
  mapId: string;
  origin: XY;
  casterTokenId: string;
  spell: string;
  shape: FxShape;
  targets: Array<{ index: number; at: XY; tokenId: string }>;
};

export function captureAreaFx(input: {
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
  const cells = new Set(templateTiles(map, spec));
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
  return {
    mapId: map.id,
    origin: input.placement.at && !area.self ? { x: input.placement.at.x, y: input.placement.at.y } : { x: spec.origin.x, y: spec.origin.y },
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
  if (!captured) return;
  const targets: AreaTarget[] = captured.targets.flatMap(({ index, at, tokenId }) => {
    const row = results[index];
    if (!row || typeof row.success !== "boolean") return [];
    const raw = row.damageApplied ?? row.damage;
    const damage = typeof raw === "number" && Number.isFinite(raw) && raw >= 0 ? raw : undefined;
    const landed = (damage ?? 0) > 0 || Boolean(row.conditionApplied) || (Array.isArray(row.effects) && row.effects.length > 0);
    return [{ at, tokenId, saved: row.success, damage, landed }];
  });
  publishFx(campaignId, planAreaFx({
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
  }));
}
