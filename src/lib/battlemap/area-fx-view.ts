// Pure projection of resolved spell events. No terrain/rules/HP changes.
// Only previously authorized visible cells and token anchors survive.
import { redactFx, type FxEvent } from "@/lib/battlemap/fx-plan";
import type { PlayerMapView } from "@/lib/battlemap/view-types";
import type { XY } from "@/lib/battlemap/types";

// What one seat saw of the board.
export type AreaSight = Pick<PlayerMapView, "mapId" | "width" | "height" | "visible"> & {
  tokens: Array<{ id: string; x: number; y: number }>;
};

// A resolved area as it is published inside the server. The two extra fields
// are the projection's own and never leave it.
export type ResolvedAreaFx = FxEvent & {
  // What each member's seat saw as the area was cast, by user id. The live
  // board is too late to ask: a creature the blast killed has left it, and
  // the blast that ends the fight takes the whole board away.
  seen?: Record<string, AreaSight>;
  // The area starts at its caster (a cone, a line, a self area), so `from`
  // is the caster's own square and is as secret as the caster is.
  fromCaster?: boolean;
};

// Direct spells have a single source and target. Unlike an area, there is
// no safe partial beam: a missing endpoint would give away its position.
export type ResolvedDirectFx = FxEvent & { seen: Record<string, AreaSight> };

function visibleSquares(view: AreaSight) {
  const visible = new Set(view.visible);
  return (point: XY | undefined) => Boolean(point &&
    Number.isInteger(point.x) && Number.isInteger(point.y) &&
    point.x >= 0 && point.x < view.width && point.y >= 0 && point.y < view.height &&
    visible.has(point.y * view.width + point.x));
}

export function projectDirectFx(resolved: ResolvedDirectFx, view: AreaSight | null | undefined, enemyNumbers: boolean): FxEvent | null {
  const fx: Partial<ResolvedDirectFx> & FxEvent = { ...resolved };
  delete fx.seen;
  if (!view || !fx.mapId || view.mapId !== fx.mapId || !fx.spell || (fx.kind !== "spell" && fx.kind !== "attack")) return null;
  const canSee = visibleSquares(view);
  const hasAnchor = (point: XY | undefined, id: string | undefined) =>
    point && id && canSee(point) && view.tokens.some((token) => token.id === id && token.x === point.x && token.y === point.y);
  if (!hasAnchor(fx.from, fx.fromTokenId) || Array.isArray(fx.to) || Array.isArray(fx.toTokenId) || !hasAnchor(fx.to, fx.toTokenId)) return null;
  return fx.numbers === "dm" && !enemyNumbers ? redactFx(fx) : fx;
}

export function projectAreaFx(resolved: ResolvedAreaFx, view: AreaSight | null | undefined, enemyNumbers: boolean): FxEvent | null {
  const fx: ResolvedAreaFx = { ...resolved };
  delete fx.seen;
  delete fx.fromCaster;
  if (fx.kind !== "template" || !fx.mapId || !view || fx.mapId !== view.mapId || !fx.shape) return null;
  const canSee = visibleSquares(view);
  const tokens = new Map(view.tokens.filter((token) => canSee(token)).map((token) => [token.id, token]));
  const tiles = fx.shape.tiles.filter(canSee);
  if (!tiles.length) return null;
  const originVisible = canSee(fx.from);
  const casterVisible = originVisible && Boolean(fx.fromTokenId && tokens.has(fx.fromTokenId));
  const originKnown = originVisible && (casterVisible || !resolved.fromCaster);
  const targets = Array.isArray(fx.to) ? fx.to : [];
  const ids = Array.isArray(fx.toTokenId) ? fx.toTokenId : [];
  const outcomes = fx.outcomes ?? [];
  const indices = targets.map((_, index) => index).filter((index) =>
    Boolean(ids[index] && tokens.has(ids[index]) && canSee(targets[index]) && outcomes[index]));
  // Construct aligned arrays from the original result, never infer victims
  // from footprints or merge separate calls. A partial view gets no origin.
  const projected: FxEvent = {
    ...fx,
    shape: { ...fx.shape, tiles },
    to: indices.map((index) => targets[index]),
    toTokenId: indices.map((index) => ids[index]),
    outcomes: indices.map((index) => outcomes[index]),
    ...(fx.amounts ? { amounts: indices.map((index) => fx.amounts![index] ?? null) } : {}),
    ...(fx.landings ? { landings: indices.map((index) => fx.landings![index] ?? false) } : {}),
  };
  if (!originKnown) delete projected.from;
  if (!casterVisible) {
    delete projected.fromTokenId;
    delete projected.spell;
  }
  // Named only to a seat already sent the token itself.
  delete projected.tableHides;
  const hides = (fx.tableHides ?? []).filter((id) => projected.fromTokenId === id || projected.toTokenId?.includes(id));
  if (hides.length) projected.tableHides = hides;
  return fx.numbers === "dm" && !enemyNumbers ? redactFx(projected) : projected;
}
