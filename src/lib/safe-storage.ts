// The one guarded door to localStorage (audit F12). A browser may refuse
// storage outright: Safari with every cookie blocked, a page embedded in
// another site's frame, some in-app webviews. There the read itself throws
// (even naming window.localStorage does), and a preference read while a page
// first draws threw from render: the locale read alone left every page
// blank. A refused read is "nothing stored", so the default applies; a
// refused write is kept for this visit, so a switch still switches.
//
// Storage that works is always the one read: the kept copy answers only
// while the browser refuses.

const kept = new Map<string, string | null>();

export function readStored(key: string): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    return window.localStorage.getItem(key);
  } catch {
    return kept.get(key) ?? null;
  }
}

// null removes the key.
export function writeStored(key: string, value: string | null): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, value);
    }
    kept.delete(key);
  } catch {
    kept.set(key, value);
  }
}
