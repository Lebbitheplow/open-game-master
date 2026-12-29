// Issue 1657: on an iPhone a page cannot set an element's volume, so the
// sound and narration sliders, the mutes and every fade did nothing there.
// media-level.ts takes the level through a Web Audio gain on such a device
// and sets the plain volume anywhere else. The devices here are stand-ins
// built to WebKit's own behaviour (HTMLMediaElement::setVolume): a locked
// element answers with the volume just written until the task ends.
import assert from "node:assert/strict";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

class Stream {}

let load = 0;
// A page on a device of the given kind, with a fresh copy of the module.
async function device({ kind, webAudio = true }) {
  const log = { contexts: 0, resumed: 0, sources: [], window: {}, document: {} };
  class Element {
    constructor() {
      this.level = 1;
      this.muted = false;
      this.srcObject = null;
      this.staged = false;
    }
    get volume() {
      return this.level;
    }
    set volume(value) {
      if (kind === "free") this.level = value;
      if (kind === "locked") {
        this.level = value;
        queueMicrotask(() => (this.level = 1));
      }
    }
    matches(selector) {
      assert.equal(selector, ":volume-locked");
      if (kind === "old") throw new SyntaxError("unknown selector");
      return kind === "locked";
    }
  }
  const node = (extra) => ({
    to: [],
    connect(target) {
      this.to.push(target);
      return target;
    },
    disconnect() {
      this.to = [];
    },
    ...extra,
  });
  class Context {
    constructor() {
      if (!webAudio) throw new Error("no Web Audio");
      log.contexts += 1;
      this.state = "suspended";
      this.destination = node({ name: "speakers" });
      log.context = this;
    }
    resume() {
      log.resumed += 1;
      this.state = "running";
      return Promise.resolve();
    }
    createGain() {
      return node({ gain: { value: 1 } });
    }
    createMediaElementSource(element) {
      // The browser allows one source for the life of an element.
      assert.ok(!element.staged, "an element is given one source only");
      element.staged = true;
      const source = node({ kind: "element", element });
      log.sources.push(source);
      return source;
    }
    createMediaStreamSource(stream) {
      const source = node({ kind: "stream", stream });
      log.sources.push(source);
      return source;
    }
  }
  const session = { type: "auto" };
  const stub = {
    window: { addEventListener: (type, listener) => (log.window[type] = listener) },
    document: {
      visibilityState: "visible",
      createElement: () => new Element(),
      addEventListener: (type, listener) => (log.document[type] = listener),
    },
    navigator: { audioSession: session },
    AudioContext: Context,
    MediaStream: Stream,
  };
  for (const [name, value] of Object.entries(stub)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  load += 1;
  // A whole address, not a template of a path: Vitest reads a template as a
  // list of files, and one with a query names none of them.
  const levels = await import(new URL(`../src/lib/media-level.ts?device=${load}`, import.meta.url).href);
  return { ...levels, log, session, element: () => new Element() };
}

const heard = (source) => {
  const [gain] = source.to;
  return gain?.to[0]?.name === "speakers" ? gain.gain.value : null;
};

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
  passed += 1;
}

await test("a device that takes a volume gets a volume, and no Web Audio", async () => {
  const d = await device({ kind: "free" });
  assert.equal(d.volumeLocked(), false);
  const audio = d.element();
  d.armLevels();
  d.setMediaLevel(audio, 0.35);
  assert.equal(audio.volume, 0.35);
  d.setVoiceLevel(audio, 0.5, true);
  assert.deepEqual([audio.volume, audio.muted], [0.5, true]);
  d.setVoiceLevel(audio, 0.5, false);
  assert.equal(audio.muted, false);
  d.dropMediaLevel(audio);
  assert.equal(d.log.contexts, 0);
  assert.deepEqual(d.log.window, {});
  assert.equal(d.session.type, "auto");
});

await test("a locked volume is known although it reads back as written", async () => {
  const d = await device({ kind: "locked" });
  const audio = d.element();
  audio.volume = 0.5;
  assert.equal(audio.volume, 0.5, "the stand-in answers as WebKit does");
  assert.equal(d.volumeLocked(), true);
});

await test("a browser without the selector is told by the read-back", async () => {
  assert.equal((await device({ kind: "old" })).volumeLocked(), true);
});

await test("a locked device hears the level through a gain, one source for all of it", async () => {
  const d = await device({ kind: "locked" });
  const audio = d.element();
  for (const level of [0, 0.4, 0.1]) {
    d.setMediaLevel(audio, level);
    assert.equal(d.log.sources.length, 1);
    assert.equal(heard(d.log.sources[0]), level);
  }
  assert.equal(audio.volume, 1, "the element's own volume is left alone");
  assert.equal(audio.muted, false);
  d.dropMediaLevel(audio);
  assert.equal(heard(d.log.sources[0]), null, "a released element is off the speakers");
});

await test("a gesture wakes the sound before anything plays, and again after a phone call", async () => {
  const d = await device({ kind: "locked" });
  d.armLevels();
  d.armLevels();
  assert.equal(d.log.contexts, 0, "nothing starts before the gesture");
  d.log.window.click();
  assert.equal(d.log.context.state, "running");
  d.log.context.state = "interrupted";
  d.log.document.visibilitychange();
  assert.equal(d.log.context.state, "running");
  d.log.context.state = "interrupted";
  d.log.window.touchend();
  assert.equal(d.log.context.state, "running");
  assert.equal(d.log.contexts, 1);
});

await test("the page says it plays media only while something is heard", async () => {
  const d = await device({ kind: "locked" });
  const audio = d.element();
  d.setMediaLevel(audio, 0);
  assert.equal(d.session.type, "auto", "a muted table leaves the listener's own music alone");
  d.setMediaLevel(audio, 0.6);
  assert.equal(d.session.type, "playback");
  d.yieldToMicrophone();
  assert.equal(d.session.type, "auto", "a microphone is silent under playback");
  d.setMediaLevel(audio, 0.8);
  assert.equal(d.session.type, "auto", "and the claim does not come back under it");
});

await test("a voice on the call is heard from its stream, never twice", async () => {
  const d = await device({ kind: "locked" });
  const audio = d.element();
  audio.srcObject = new Stream();
  d.setVoiceLevel(audio, 0.25, false);
  assert.equal(d.log.sources[0].kind, "stream");
  assert.equal(heard(d.log.sources[0]), 0.25);
  assert.equal(audio.muted, true, "the element is silent: the gain is what is heard");
  d.setVoiceLevel(audio, 0.25, true);
  assert.equal(heard(d.log.sources[0]), 0, "a mute");
  d.setVoiceLevel(audio, 0.7, false);
  assert.equal(heard(d.log.sources[0]), 0.7);
  assert.equal(audio.muted, true);
});

await test("a locked device without Web Audio still mutes", async () => {
  const d = await device({ kind: "locked", webAudio: false });
  const audio = d.element();
  d.setMediaLevel(audio, 0);
  assert.equal(audio.muted, true);
  d.setMediaLevel(audio, 0.4);
  assert.equal(audio.muted, false);
});

await test("the table's player sends every level through the hook's setter", async () => {
  const { AmbiencePlayer, CROSSFADE_MS } = await import("../src/lib/ambience/player.ts");
  let now = 0;
  const made = [];
  const levels = new Map();
  const player = new AmbiencePlayer({
    create: (src) => {
      const audio = {
        src, loop: false, currentTime: 0, duration: 100, paused: true, ended: false, preload: "",
        get volume() { return 1; },
        set volume(_) { assert.fail("the element's own volume was set"); },
        play() { this.paused = false; return Promise.resolve(); },
        pause() { this.paused = true; },
        addEventListener() {},
        removeEventListener() {},
      };
      made.push(audio);
      return audio;
    },
    release: () => {},
    now: () => now,
    setLevel: (audio, level) => levels.set(audio, level),
  });
  player.setTracks({ calm: ["calm.opus"], bell: ["bell.opus"] });
  player.setUnlocked(true);
  player.setScene(null, "calm");
  assert.equal(levels.get(made[0]), 0, "a song fades in from silence");
  now = CROSSFADE_MS;
  player.tick();
  const full = levels.get(made[0]);
  assert.ok(full > 0);
  player.setLevels({ ducked: true });
  assert.ok(levels.get(made[0]) < full, "the room drops behind the narrator");
  player.sting("bell");
  assert.ok(levels.get(made[1]) > 0);
  player.setLevels({ muted: true });
  assert.deepEqual([levels.get(made[0]), levels.get(made[1])], [0, 0], "muted is silent");
  player.dispose();
});

console.log(`test-media-level: ${passed} passed`);
