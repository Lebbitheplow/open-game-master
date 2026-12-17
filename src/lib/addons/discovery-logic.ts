// How an admin learns that addons exist without being pushed to install one
// (client-safe, no I/O): the Addons tab's "new" dot, and the guided setup's
// Addons row. Both read the admin panel's own picture of the catalog
// (GET /api/admin/addons, src/lib/addons/admin-view.ts).

export const ADDONS_TAB_HREF = "/admin?tab=addons";

type CatalogGlance = { id: string; installed: boolean; fit: { ok: boolean } };
type StateGlance = {
  support: { supported: boolean };
  installed: Array<{ id: string }>;
  catalog: { addons: CatalogGlance[] };
};

// The catalog's addons this server can run and does not have yet.
export function installableIds(state: StateGlance): string[] {
  if (!state.support.supported) return [];
  return state.catalog.addons.filter((entry) => entry.fit.ok && !entry.installed).map((entry) => entry.id);
}

// Those the admin has not looked at yet. The dot is about news, so an addon
// they saw on the list and left alone never brings it back; one added to the
// list later does.
export function unseenIds(state: StateGlance, seen: readonly string[]): string[] {
  const known = new Set(seen);
  return installableIds(state).filter((id) => !known.has(id));
}

// What looking at the tab marks as seen: everything on the list now, kept
// with what was seen before (an addon dropped from the list and listed again
// is not news twice). Capped, so the stored list cannot grow without end.
export function markSeen(state: StateGlance, seen: readonly string[], cap = 200): string[] {
  const merged = [...new Set([...state.catalog.addons.map((entry) => entry.id), ...seen])];
  return merged.slice(0, cap);
}

// The guided setup's line: how many are on and how many more could be.
// Null when there is nothing to say (addons off here, nothing installed and
// an empty or unreachable list), so the row is left out.
export function addonsGlance(state: StateGlance): { installed: number; available: number } | null {
  if (!state.support.supported) return null;
  const installed = state.installed.length;
  const available = installableIds(state).length;
  return installed || available ? { installed, available } : null;
}

// The seen list as it was stored, kept to plain ids whatever was there.
export function readSeenList(raw: string | null): string[] {
  try {
    const parsed = JSON.parse(raw ?? "[]") as unknown;
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string" && id.length <= 60) : [];
  } catch {
    return [];
  }
}
