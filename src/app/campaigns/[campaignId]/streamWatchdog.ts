// Notices a table stream that has gone quiet without closing (issue 73).
//
// An EventSource only reports trouble when its connection ends. A connection
// that stays open but stops carrying bytes (a laptop lid, a Wi-Fi handoff, a
// wedged proxy, a half-open socket behind Docker's port mapping) never ends,
// so the browser never retries and the tab sits on its last event until the
// page is reloaded: the DM's console stopped hearing the players while the
// players, on a newer connection, still heard the DM.
//
// The events route sends a named "ping" as a stream opens and every few
// seconds after, so silence past a few missed beats means the stream is dead.
// The watchdog arms on the first ping it hears: an older server sends its
// beat as an SSE comment, which no page can see, and an app talking to one
// must not take a quiet table for a dead one and reconnect forever.

// The events route's beat, and how many may go missing before the stream is
// given up on. Three, so one slow beat on a busy server is not a reconnect.
export const STREAM_PING_MS = 10_000;
export const STREAM_SILENCE_MS = STREAM_PING_MS * 3;

export type StreamWatchdog = {
  // Anything arrived: an event, a ping, or the stream opening.
  heard(): void;
  // A ping arrived; the server is one that beats.
  pinged(): void;
  // Called on a timer and whenever the page comes back to the front. `live`
  // is whether the stream is still meant to be running, open or connecting:
  // a reconnect can hang on a dead socket as surely as an open stream can,
  // while a stream closed for good is the snapshot probe's to explain.
  check(live: boolean): void;
};

export function createStreamWatchdog(
  onSilent: () => void,
  now: () => number = Date.now,
  silenceMs: number = STREAM_SILENCE_MS,
): StreamWatchdog {
  let armed = false;
  let lastHeard = now();
  return {
    heard() {
      lastHeard = now();
    },
    pinged() {
      armed = true;
      lastHeard = now();
    },
    check(live) {
      if (!armed || !live || now() - lastHeard <= silenceMs) {
        return;
      }
      // Counted from here, so a reconnect that takes a while to open is not
      // given up on again before it has had its own chance.
      lastHeard = now();
      onSilent();
    },
  };
}

// How long a stream the watchdog reopened may take to open before the table
// is told its live connection is interrupted. A laptop or a phone waking is
// the commonest dead stream, and its reopen lands in a moment: told at once,
// the notice flashed above the table, and pushed it down, on every wake.
export const STREAM_NOTICE_MS = 3_000;

export type StreamNotice = {
  // The stream was reopened and may be back in a moment: told only if it is
  // not.
  suspect(): void;
  // The stream has stayed down long enough for the snapshot probe: told now.
  confirm(): void;
  // The stream opened again.
  restored(): void;
  // The table is leaving: nothing more is told.
  cancel(): void;
};

type NoticeTimers = { set(run: () => void, ms: number): unknown; clear(timer: unknown): void };

const PAGE_TIMERS: NoticeTimers = {
  set: (run, ms) => setTimeout(run, ms),
  clear: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};

export function createStreamNotice(
  tell: (interrupted: boolean) => void,
  delayMs: number = STREAM_NOTICE_MS,
  timers: NoticeTimers = PAGE_TIMERS,
): StreamNotice {
  let waiting: unknown = null;
  const stopWaiting = () => {
    if (waiting !== null) {
      timers.clear(waiting);
      waiting = null;
    }
  };
  return {
    suspect() {
      if (waiting === null) {
        waiting = timers.set(() => {
          waiting = null;
          tell(true);
        }, delayMs);
      }
    },
    confirm() {
      stopWaiting();
      tell(true);
    },
    restored() {
      stopWaiting();
      tell(false);
    },
    cancel: stopWaiting,
  };
}
