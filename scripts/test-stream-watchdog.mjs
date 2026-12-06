// The table stream's watchdog (issue 73): a stream that stays open but stops
// carrying anything is reopened, and nothing else is
// (src/app/campaigns/[campaignId]/streamWatchdog.ts).
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { createStreamNotice, createStreamWatchdog, STREAM_NOTICE_MS, STREAM_PING_MS, STREAM_SILENCE_MS } = await import(
  "../src/app/campaigns/[campaignId]/streamWatchdog.ts"
);

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

function rig() {
  let clock = 1_000;
  let silent = 0;
  const watchdog = createStreamWatchdog(() => {
    silent += 1;
  }, () => clock);
  return {
    watchdog,
    advance: (ms) => {
      clock += ms;
    },
    silent: () => silent,
  };
}

test("several beats may go missing before a stream is given up on", () => {
  assert.ok(STREAM_SILENCE_MS >= STREAM_PING_MS * 2);
});

test("a quiet stream from a server that beats is reopened", () => {
  const { watchdog, advance, silent } = rig();
  watchdog.pinged();
  advance(STREAM_SILENCE_MS);
  watchdog.check(true);
  assert.equal(silent(), 0, "exactly the limit is still alive");
  advance(1);
  watchdog.check(true);
  assert.equal(silent(), 1);
});

test("pings and events keep the stream alive", () => {
  const { watchdog, advance, silent } = rig();
  watchdog.pinged();
  for (let beat = 0; beat < 10; beat += 1) {
    advance(STREAM_PING_MS);
    if (beat % 2) {
      watchdog.pinged();
    } else {
      watchdog.heard();
    }
    watchdog.check(true);
  }
  assert.equal(silent(), 0);
});

test("a server that never pings is never taken for dead", () => {
  // An app built on this page, talking to an older server whose beat is an
  // invisible SSE comment, would otherwise reconnect every few seconds.
  const { watchdog, advance, silent } = rig();
  watchdog.heard();
  advance(STREAM_SILENCE_MS * 10);
  watchdog.check(true);
  assert.equal(silent(), 0);
});

test("a stream closed for good is left to the snapshot probe", () => {
  const { watchdog, advance, silent } = rig();
  watchdog.pinged();
  advance(STREAM_SILENCE_MS * 2);
  watchdog.check(false);
  assert.equal(silent(), 0);
});

test("one silence is one reopen, and the new stream gets its own window", () => {
  const { watchdog, advance, silent } = rig();
  watchdog.pinged();
  advance(STREAM_SILENCE_MS + 1);
  watchdog.check(true);
  watchdog.check(true);
  assert.equal(silent(), 1, "checked twice at once, reopened once");
  advance(STREAM_SILENCE_MS);
  watchdog.check(true);
  assert.equal(silent(), 1, "the reopened stream is not given up on early");
  advance(1);
  watchdog.check(true);
  assert.equal(silent(), 2, "but a reopened stream that stays silent is reopened again");
});

// The notice that the live connection is interrupted, on timers a test holds.
function noticeRig() {
  const told = [];
  let pending = null;
  const notice = createStreamNotice((interrupted) => told.push(interrupted), STREAM_NOTICE_MS, {
    set: (run, ms) => {
      pending = { run, ms };
      return pending;
    },
    clear: (timer) => {
      if (pending === timer) {
        pending = null;
      }
    },
  });
  return {
    notice,
    told,
    waiting: () => pending !== null,
    elapse: () => {
      const due = pending;
      pending = null;
      due?.run();
    },
  };
}

test("a stream reopened on waking that opens at once never shows the notice", () => {
  const { notice, told, waiting } = noticeRig();
  notice.suspect();
  assert.deepEqual(told, [], "nothing is told while the reopen may still land");
  assert.ok(waiting());
  notice.restored();
  assert.equal(waiting(), false);
  assert.deepEqual(told, [false], "the table is never told it was interrupted");
});

test("a reopened stream that stays down is told after the wait, and cleared when it opens", () => {
  const { notice, told, waiting, elapse } = noticeRig();
  notice.suspect();
  notice.suspect();
  elapse();
  assert.deepEqual(told, [true], "told once, however often the watchdog fired");
  notice.restored();
  assert.deepEqual(told, [true, false]);
  assert.equal(waiting(), false);
});

test("the snapshot probe tells at once, and a table that is left tells nothing more", () => {
  const { notice, told, waiting } = noticeRig();
  notice.suspect();
  notice.confirm();
  assert.deepEqual(told, [true]);
  assert.equal(waiting(), false, "the wait is over once the probe has spoken");
  notice.suspect();
  notice.cancel();
  assert.equal(waiting(), false);
  assert.deepEqual(told, [true]);
  assert.ok(STREAM_NOTICE_MS >= 1_000 && STREAM_NOTICE_MS < STREAM_SILENCE_MS);
});

console.log(`stream watchdog: ${passed} passed`);
