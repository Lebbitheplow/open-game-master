// Pure projection of a resolved area event. No terrain/rules/HP changes.
// Only previously authorized visible cells and token anchors survive.
import { redactFx, type FxEvent } from "@/lib/battlemap/fx-plan";
import type { PlayerMapView } from "@/lib/battlemap/view-types";
import type { XY } from "@/lib/battlemap/types";

export function projectAreaFx(fx: FxEvent, view: PlayerMapView | null, enemyNumbers: boolean): FxEvent | null {
  if (fx.kind !== "template" || !fx.mapId || !view || fx.mapId !== view.mapId || !fx.shape) return null;
  const visible = new Set(view.visible);
  const canSee = (point: XY | undefined) => Boolean(point &&
    Number.isInteger(point.x) && Number.isInteger(point.y) &&
    point.x >= 0 && point.x < view.width && point.y >= 0 && point.y < view.height &&
    visible.has(point.y * view.width + point.x));
  const tokens = new Map(view.tokens.filter((token) => canSee(token)).map((token) => [token.id, token]));
  const tiles = fx.shape.tiles.filter(canSee);
  if (!tiles.length) return null;
  const originVisible = canSee(fx.from);
  const casterVisible = originVisible && Boolean(fx.fromTokenId && tokens.has(fx.fromTokenId));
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
  if (!originVisible) delete projected.from;
  if (!casterVisible) {
    delete projected.fromTokenId;
    delete projected.spell;
  }
  return fx.numbers === "dm" && !enemyNumbers ? redactFx(projected) : projected;
}
