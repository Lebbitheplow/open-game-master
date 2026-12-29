// The server's "stop taking play" switch. A live restore replaces the
// database file under a handle that is still open: anything written after
// that went to the old file and was lost at the restart, silently. Now the
// restore turns this on first, and until the process restarts every API and
// media request is answered 503 (src/proxy.ts), every live stream is closed
// and the database refuses to open (src/lib/db/core.ts).
//
// No "@/" imports: the proxy and the database core both read it.

export type MaintenanceState = { reason: string; since: string };

declare global {
  var __odmMaintenance: MaintenanceState | undefined;
}

export function enterMaintenance(reason: string): MaintenanceState {
  globalThis.__odmMaintenance ??= { reason, since: new Date().toISOString() };
  return globalThis.__odmMaintenance;
}

export function maintenanceState(): MaintenanceState | null {
  return globalThis.__odmMaintenance ?? null;
}

// Tests and a restore that failed before touching any file.
export function leaveMaintenance(): void {
  globalThis.__odmMaintenance = undefined;
}

// Play on hold while the world is moved to another device
// (src/lib/ops/world-move.ts). Unlike maintenance the world stays open and
// readable; only what would change it is refused, because a turn taken after
// the world was packed would be on the old device alone. It ends when the
// move is called off, and otherwise with the process.
declare global {
  var __odmMovePause: true | undefined;
}

export function setMovePause(on: boolean): void {
  globalThis.__odmMovePause = on ? true : undefined;
}

// What still gets through: reading, signing in, and the move itself.
const MOVE_PATHS = ["/api/admin/world", "/api/world-move", "/api/auth"];

export function heldForMove(method: string, pathname: string): boolean {
  if (!globalThis.__odmMovePause) return false;
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  return !MOVE_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}
