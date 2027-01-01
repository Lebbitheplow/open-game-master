// The board's resting view (issue 87). The board is laid out as wide as the
// frame around it. Where the frame is as tall as the board (a phone held
// upright, a side panel with room) that is the whole board and the resting
// view is the plain one. Where the frame is a fixed window (the fight stage,
// the enlarged tabletop, the shared screen, the side panel or a phone on a
// short screen) a tall board would run out of the bottom, so the resting
// view shrinks it until all of it shows and centres it; a wide board in a
// window taller than it sits in the middle of the window rather than along
// its top edge with the table bare beneath (issue 189, the enlarged board).
// Chrome in the frame's top left corner is kept clear (fitCamera's `clear`).


export type FitCamera = { zoom: number; x: number; y: number };

export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 3;
// The widest board MAX_ZOOM has to serve. An older server draws none wider and
// takes no pulled view closer than it, so the ceiling starts to rise here.
const PLAIN_WIDTH = 24;

// `clear` is the frame's top left corner the chrome stands in (the docked
// initiative strip, BoardChrome.tsx), measured from the frame's own corner.
// A board that fills the frame's width or height put its first tiles under
// the strip, where a figure was hidden and a tap opened the order (PR 770
// moved the strip off the board below the docked layout; this is the
// docked one). The resting view then sits below the corner or beside it,
// whichever leaves the board larger.
export function fitCamera(
  frame: { width: number; height: number },
  board: { width: number; height: number },
  clear?: { width: number; height: number } | null,
): FitCamera {
  if (frame.width <= 0 || frame.height <= 0 || board.width <= 0 || board.height <= 0) {
    return { zoom: 1, x: 0, y: 0 };
  }
  // The board's height in frame pixels at zoom 1.
  const tall = (frame.width * board.height) / board.width;
  let fit: FitCamera;
  // A pixel of slack: a frame sized by its own board rounds either way.
  if (tall <= frame.height + 1) {
    fit = { zoom: 1, x: 0, y: Math.max(0, (frame.height - tall) / 2) };
  } else {
    const zoom = frame.height / tall;
    fit = { zoom, x: (frame.width - frame.width * zoom) / 2, y: 0 };
  }
  if (!clear || clear.width <= 0 || clear.height <= 0 || fit.x >= clear.width || fit.y >= clear.height) {
    return fit;
  }
  // Below the corner: the height under it, centred in the whole frame when
  // that already clears it.
  const belowZoom = Math.min(1, Math.max(0, frame.height - clear.height) / tall);
  const below = {
    zoom: belowZoom,
    x: (frame.width - frame.width * belowZoom) / 2,
    y: Math.max(clear.height, (frame.height - tall * belowZoom) / 2),
  };
  // Beside it: the width right of it.
  const besideZoom = Math.min(Math.max(0, frame.width - clear.width) / frame.width, frame.height / tall);
  const beside = {
    zoom: besideZoom,
    x: Math.max(clear.width, (frame.width - frame.width * besideZoom) / 2),
    y: Math.max(0, (frame.height - tall * besideZoom) / 2),
  };
  const best = below.zoom >= beside.zoom ? below : beside;
  // A frame too small for both keeps the plain fit: a board shrunk to
  // nothing helps no one.
  return best.zoom > 0 ? best : fit;
}

// Under this share of the fit a board moved clear of the buttons is smaller
// than what that is worth.
const CLEAR_WORTH = 0.85;

// A board opened for a long shot is a low strip across a phone's window, with
// a side of the fight at either end: the one at the right edge stood behind
// the camera's buttons, its own hero among them. Such a board rests above the
// buttons where the window has the room, and else a little smaller, above or
// beside them. `controls` is where the buttons begin, from the frame's top
// left corner; they run from there to its bottom right. An ordinary board
// keeps its fit: its figures start well inside it.
export function clearOfControls(
  fit: FitCamera,
  frame: { width: number; height: number },
  board: { width: number; height: number },
  controls: { left: number; top: number } | null,
): FitCamera {
  if (!controls || board.width <= PLAIN_WIDTH || frame.width <= 0) return fit;
  const tall = (frame.width * board.height) / board.width;
  const bottom = fit.y + tall * fit.zoom;
  if (fit.x + frame.width * fit.zoom <= controls.left || bottom <= controls.top) return fit;
  const aboveZoom = Math.min(fit.zoom, controls.top / tall);
  const besideZoom = Math.min(fit.zoom, (controls.left - fit.x) / frame.width);
  if (Math.max(aboveZoom, besideZoom) < fit.zoom * CLEAR_WORTH) return fit;
  return aboveZoom >= besideZoom
    ? { zoom: aboveZoom, x: (frame.width - frame.width * aboveZoom) / 2, y: controls.top - tall * aboveZoom }
    : { zoom: besideZoom, x: fit.x, y: fit.y + (tall * (fit.zoom - besideZoom)) / 2 };
}

// The furthest out a view may go: the usual floor, or the fit when a tall
// board in a short window needs to go further to show whole.
export function minZoomFor(fit: FitCamera): number {
  return Math.min(MIN_ZOOM, fit.zoom);
}

// The furthest in. Zoom 1 is the board as wide as its frame, so a square of
// a board opened for a long shot starts smaller than one of an ordinary
// board: a fixed ceiling left it too small on a phone for a finger however
// far the view was pulled in. It rises with the width, so a square can be
// brought up to the same size on any board.
export function maxZoomFor(boardWidth: number): number {
  return MAX_ZOOM * Math.max(1, boardWidth / PLAIN_WIDTH);
}

export function clampZoomTo(zoom: number, floor: number, ceiling = MAX_ZOOM): number {
  return Math.min(ceiling, Math.max(floor, zoom));
}

export function nearestTile<T extends { x: number; y: number }>(tiles: readonly T[], to: { x: number; y: number }): T | null {
  const away = (tile: T) => (tile.x - to.x) ** 2 + (tile.y - to.y) ** 2;
  return tiles.reduce<T | null>((best, tile) => (!best || away(tile) < away(best) ? tile : best), null);
}
