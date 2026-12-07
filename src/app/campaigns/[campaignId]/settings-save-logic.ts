// How the table settings panel saves a press (audit F2). The panel draws the
// server's copy of the settings, and each control builds its whole group
// from that copy: { dmAssist: { ...settings.dmAssist, narration: false } }.
// A second press made before the first answer was on screen was built from
// the old copy, so it undid the first: a toggle flipped back, a tone chip
// vanished, a typed safety line was wiped by the next chip.
//
// Two rules fix it, both decided here so a suite can replay the presses:
//   1. A press sends only the members it changed. The settings route lays
//      a body over the stored value at every depth, so the members a press
//      left alone keep whatever the server holds, another press's change
//      included.
//   2. A list (tones, lines, veils) replaces whole on the server, so the
//      saves go one at a time and a list is rebuilt on the answer of the
//      save before: what the press added is added to it, what the press
//      took off is taken off it.

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function same(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((entry, index) => same(entry, right[index]));
  }
  if (isRecord(left) && isRecord(right)) {
    const keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => key in right && same(left[key], right[key]));
  }
  return left === right;
}

const holds = (list: readonly unknown[], entry: unknown) => list.some((other) => same(other, entry));

// A list as the press left it, carried onto the latest copy. With nothing
// saved in between the list goes as it was typed, order and all.
function rebuiltList(base: readonly unknown[], next: readonly unknown[], latest: unknown): readonly unknown[] {
  if (!Array.isArray(latest) || same(latest, base)) {
    return next;
  }
  const kept = latest.filter((entry) => holds(next, entry) || !holds(base, entry));
  return [...kept, ...next.filter((entry) => !holds(base, entry) && !holds(kept, entry))];
}

function memberEdit(base: unknown, next: unknown, latest: unknown): unknown {
  if (isRecord(base) && isRecord(next)) {
    const edit: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(next)) {
      if (!same(base[key], value)) {
        edit[key] = memberEdit(base[key], value, isRecord(latest) ? latest[key] : undefined);
      }
    }
    return edit;
  }
  if (Array.isArray(base) && Array.isArray(next)) {
    return rebuiltList(base, next, latest);
  }
  return next;
}

// The body one press sends. `base` is the copy the control built `update`
// from (the one on screen at the press) and `latest` the newest copy known
// when the save leaves. A setting of its own goes as given, changed or not:
// the route reads which settings a body names. Inside a group only what the
// press changed goes.
export function settingsEdit<S extends object>(base: S, update: Partial<S>, latest: S = base): Record<string, unknown> {
  const from = base as Record<string, unknown>;
  const newest = latest as Record<string, unknown>;
  const edit: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(update)) {
    edit[key] = isRecord(from[key]) && isRecord(value) ? memberEdit(from[key], value, newest[key]) : value;
  }
  return edit;
}

export type SaveAnswer<S> = { ok: boolean; settings: S | null };
export type SaveOutcome = {
  // No save is waiting behind this one: the panel may say "saved" (or not).
  drained: boolean;
  // A save of this run was refused or did not arrive.
  failed: boolean;
};

// The panel's saves, one at a time, each built when its turn comes from the
// answer of the one before. `send` posts a body and answers with the
// settings the server then holds; it reports its own refusal to the screen.
export function createSaveQueue<S extends object>() {
  let chain: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  let failed = false;
  let answer: S | null = null;
  return {
    push(base: S, update: Partial<S>, send: (edit: Record<string, unknown>) => Promise<SaveAnswer<S>>): Promise<SaveOutcome> {
      if (waiting === 0) {
        failed = false;
      }
      waiting += 1;
      const run = chain.then(async () => {
        const outcome = await send(settingsEdit(base, update, answer ?? base)).catch((): SaveAnswer<S> => ({ ok: false, settings: null }));
        if (outcome.ok && outcome.settings) {
          answer = outcome.settings;
        }
        failed = failed || !outcome.ok;
        waiting -= 1;
        return { drained: waiting === 0, failed };
      });
      chain = run;
      return run;
    },
    // The copy on screen changed (the stream brought a newer one). With no
    // save under way that copy is the newest there is, so the next press is
    // built on it rather than on an answer that may have been overtaken.
    screenChanged() {
      if (waiting === 0) {
        answer = null;
      }
    },
  };
}
