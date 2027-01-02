// What every browser scenario leans on: a built server on a throwaway
// database, a Chromium the scenarios drive, a signed-in session, and the
// same scenario run either against the server's own pages or against the
// app's native screens (the client's mobile shell, which compiles those
// pages with Preact). See run.mjs for how a run is put together.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { createRequire } from "node:module";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function waitFor(url, { timeoutMs, label }) {
  const started = Date.now();
  let last = "";
  while (Date.now() - started < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
      last = `status ${response.status}`;
    } catch (error) {
      last = error.message;
    }
    await sleep(500);
  }
  throw new Error(`${label} did not answer within ${timeoutMs / 1000}s (${last})`);
}

// The production server (`next start`) on the built tree, against the seeded
// database. The build must exist already: CI builds before it runs this.
// A settings file that is not there, beside the run's database, for
// ODM_ENV_FILE (src/lib/server-env.ts): the seed and the server read none.
export function noEnvFile(dbPath) {
  return path.join(path.dirname(dbPath), "no-env-server");
}

export async function startServer({ tree, dbPath, key, port, log }) {
  const nextBin = path.join(tree, "node_modules", "next", "dist", "bin", "next");
  const env = {
    ...process.env,
    NODE_ENV: "production",
    SQLITE_DB_PATH: dbPath,
    DB_ENCRYPTION_KEY: key,
    APP_PUBLIC_URL: `http://127.0.0.1:${port}`,
    VOICE_ENABLED: "false",
    // No model, no pictures, no speech: the scenarios look at the pages, not
    // at a storyteller. An empty provider fell back to the shipped default,
    // the llama-server address 127.0.0.1:8001, so on a machine running one
    // the admin pages probed it and a posted action queued a real turn there
    // (issue 414). The storyteller is set up but on a closed port, as on CI
    // where nothing listens: an action that would call it fails the same way.
    // No model is named, which admin-speed reads as "Name the model first".
    DEFAULT_TEXT_PROVIDER: "custom",
    OPENAI_COMPAT_BASE_URL: "http://127.0.0.1:9/v1",
    OPENAI_API_KEY: "",
    // Nor Ollama, which is asked at its own address whatever the provider is:
    // on a machine running one, reading a pasted stat block loaded its default
    // model, tens of gigabytes, and had it answer.
    OLLAMA_BASE_URL: "http://127.0.0.1:9",
    // No speech-to-text either, whatever this machine runs on :8870: a
    // scenario that dictates stands in the device's own recognizer, the same
    // here as on CI.
    STT_URL: "off",
    // Enemies at their block's own hit points, not a roll of its hit dice
    // (src/lib/dm/encounter-spawn.ts fieldedStats): a scenario reads the
    // numbers a fight shows.
    ENEMY_HIT_POINTS: "average",
    // And of steady nerve (src/lib/dm/morale.ts): a scenario scripts what each
    // enemy does next, which a creature that broke and ran would not do.
    ENEMY_MORALE: "steady",
    // And carrying only what a scenario placed on them
    // (src/lib/dm/rolled-items.ts): a scenario reads the attacks a fight shows.
    ENEMY_ITEMS: "none",
    // And nights nothing breaks into (src/lib/dm/world-tick.ts).
    TIMESKIP_ENCOUNTERS: process.env.TIMESKIP_ENCOUNTERS ?? "none",
    // Nor this machine's .env.server (its models, utility models and keys):
    // an empty value above falls back to that file, so OPENAI_API_KEY ""
    // could not keep a key out. The server reads no file at all.
    ODM_ENV_FILE: noEnvFile(dbPath),
  };
  const out = fs.openSync(log, "a");
  // Node closes an idle connection after 5 s by default, and a request the
  // test's client sent on one just as it closed failed with ECONNRESET
  // (test-fight on CI, subclass-training under load). Idle connections stay
  // open long past any pause a scenario makes.
  const child = spawn(process.execPath, [nextBin, "start", "-H", "127.0.0.1", "-p", String(port), "--keepAliveTimeout", "120000"], {
    cwd: tree,
    env,
    stdio: ["ignore", out, out],
  });
  const base = `http://127.0.0.1:${port}`;
  try {
    await waitFor(`${base}/api/auth/providers`, { timeoutMs: 90_000, label: "the server" });
  } catch (error) {
    child.kill("SIGKILL");
    throw error;
  }
  return {
    base,
    stop: () =>
      new Promise((resolve) => {
        child.once("exit", () => resolve());
        child.kill("SIGTERM");
        setTimeout(() => child.kill("SIGKILL"), 5_000).unref();
      }),
  };
}

// A stand-in storyteller for a table's AI GM: an OpenAI-compatible server on
// a free port that answers every call with one short passage and no tool
// call, streamed when the caller asks for a stream. Point a table at `url`
// through its story settings (customBaseUrl). While `hold()` is on, a call
// waits unanswered until `release()`, which is how a scenario looks at a
// table in the middle of the GM's reply; `asked` counts the calls, so a
// scenario can also say that no turn began. `opens`: one tool call it makes
// first, { name, arguments }, the first time a turn offers it that tool.
export async function standInNarrator({ passage = "The goblin shifts its grip on the knife and watches for an opening.", opens = null } = {}) {
  const port = await freePort();
  const state = { asked: 0 };
  const waiting = new Set();
  let holding = false;
  let toOpen = opens;
  const answer = (res, stream, call = null) => {
    if (res.destroyed) return;
    if (call) {
      const toolCall = { id: "call_stand_in", type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } };
      if (stream) {
        res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { tool_calls: [{ index: 0, ...toolCall }] }, finish_reason: null }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }] })}\n\n`);
        res.end("data: [DONE]\n\n");
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: "", tool_calls: [toolCall] }, finish_reason: "tool_calls" }] }));
      return;
    }
    if (stream) {
      res.writeHead(200, { "Content-Type": "text/event-stream" });
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: passage }, finish_reason: null }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`);
      res.end("data: [DONE]\n\n");
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ choices: [{ index: 0, message: { role: "assistant", content: passage }, finish_reason: "stop" }] }));
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      if (!req.url?.endsWith("/chat/completions")) {
        res.writeHead(404).end();
        return;
      }
      let stream = false;
      let call = null;
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        stream = Boolean(body.stream);
        if (toOpen && body.tools?.some((tool) => tool.function?.name === toOpen.name)) {
          call = toOpen;
          toOpen = null;
        }
      } catch {
        // A body that is no JSON gets the plain answer.
      }
      state.asked += 1;
      if (!holding || call) {
        answer(res, stream, call);
        return;
      }
      const held = { res, stream };
      waiting.add(held);
      res.on("close", () => waiting.delete(held));
    });
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return {
    url: `http://127.0.0.1:${port}/v1`,
    state,
    // Calls now waiting on release().
    waiting: () => waiting.size,
    hold: () => {
      holding = true;
    },
    release: () => {
      holding = false;
      for (const call of [...waiting]) {
        waiting.delete(call);
        answer(call.res, call.stream);
      }
    },
    close: () => {
      for (const call of waiting) call.res.destroy();
      waiting.clear();
      server.close();
      server.closeAllConnections?.();
    },
  };
}

// The app's shell as plain web files (client mobile/www), served the way
// the rigs in look-at-the-client-apps serve it. A path outside the folder
// is refused; everything is served as-is with a guessed content type.
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".wasm": "application/wasm", ".ogg": "audio/ogg", ".mp3": "audio/mpeg" };
export async function serveFolder(folder, port) {
  const root = path.resolve(folder);
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    let file = path.resolve(root, `.${decodeURIComponent(url.pathname)}`);
    if (!file.startsWith(root)) {
      response.writeHead(403).end();
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, "index.html");
    if (!fs.existsSync(file)) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { base: `http://127.0.0.1:${port}`, stop: () => new Promise((resolve) => server.close(() => resolve())) };
}

export async function launchBrowser({ app }) {
  const { chromium } = await import("playwright-core");
  const executablePath = process.env.ODM_BROWSER || chromium.executablePath();
  if (!fs.existsSync(executablePath)) {
    throw new Error(
      `No Chromium at ${executablePath}. Run \`npx playwright-core install chromium\` once (or point ODM_BROWSER at a Chrome).`,
    );
  }
  return chromium.launch({
    executablePath,
    args: [
      "--no-sandbox",
      // The app's screens call the host from another origin, as the real
      // apps do from their own origin; the shell's own CORS story is the
      // apps' to prove, not this harness's.
      ...(app ? ["--disable-web-security", "--disable-features=BlockInsecurePrivateNetworkRequests"] : []),
    ],
  });
}

export const VIEWPORTS = {
  desktop: { width: 1920, height: 1080, touch: false },
  laptop: { width: 1366, height: 768, touch: false },
  phone: { width: 412, height: 892, touch: true },
};

export async function newContext(browser, viewport, { app, toursSeen = true }) {
  const size = VIEWPORTS[viewport];
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    colorScheme: "dark",
    hasTouch: size.touch,
    isMobile: size.touch && app,
    reducedMotion: "no-preference",
  });
  // The first-visit tours open a moment after their page does, over
  // whatever a scenario is about to press. On a slow load (the app's screens
  // on a busy machine) the tour came after settle()'s Escapes and took the
  // click: offer-settled's Accept and board-enlarged's figure failed that
  // way. Every tour counts as seen before any page loads: the browser's old
  // per-tour flag (legacyKey in src/lib/tours/account-logic.ts), which the
  // first account to load carries to its record. Only tours-account is about
  // the tour itself, and it asks for contexts without the flags. The app
  // shell's own tour of its home (client src/renderer/tour.ts
  // maybeStartAppTour, 600 ms after it paints, over the Add a server button)
  // is not the server's, so it counts as seen in every context.
  // Every tour the registry knows, not a hand list: a second player's
  // context (fight-bench-2's player on the workshop's encounters) met the
  // Encounters tour, which the list left out, over its first click.
  const keys = ["odm.tour.app"];
  if (toursSeen) {
    const { TOUR_IDS } = await import("../../src/lib/tours/registry.ts");
    keys.push(...TOUR_IDS.map((id) => `odm:tour:${id}`));
  }
  await context.addInitScript((keys) => {
    try {
      for (const key of keys) localStorage.setItem(key, "done");
    } catch {
      // A page with no storage shows its tour, and settle() closes it.
    }
  }, keys);
  // Playwright starts catching file choosers when a page.waitForEvent
  // ("filechooser") begins, without waiting for the browser to agree: a key
  // pressed straight after it (Enter on "Add a picture") could open the
  // chooser first, and it was never seen. Every page catches them from the
  // start, so a waiting scenario finds them on.
  context.on("page", (page) => page.on("filechooser", () => {}));
  return context;
}

// Signs the server's own session in: a cookie the pages then carry.
export async function signIn(context, base, username, password) {
  const response = await context.request.post(`${base}/api/auth/login`, { data: { username, password } });
  if (!response.ok()) {
    throw new Error(`sign-in as ${username} answered ${response.status()}`);
  }
}

// Records every tour as finished on the signed-in account, at the version
// the registry holds now (src/lib/tours/registry.ts). The browser's old
// per-tour flags (newContext) only ever carry version 1, so a tour revised
// to a higher version opened again over every scenario's first click. A
// scenario that marks a tour finished at version 1 changes nothing: the
// account keeps the higher version (mergeLedgers).
export async function seeAllTours(request, base) {
  const { TOUR_IDS, tourVersion } = await import("../../src/lib/tours/registry.ts");
  const finished = TOUR_IDS.map((id) => ({ id, version: tourVersion(id), how: "ended" }));
  const response = await request.post(`${base}/api/profile/tours`, { data: { finished } });
  if (!response.ok()) {
    throw new Error(`marking the tours seen answered ${response.status()}`);
  }
}

// A page is ready for a click once React has hydrated it: before that a
// click lands on server HTML with no handler and is lost. The root layout's
// <body> carries React's fiber key from its hydration on, and an idle
// callback runs only after that long task and the first effects. There is
// no public signal for this, so the key is React's own (react-dom
// precacheFiberNode); a React that renamed it fails here at once, loudly.
export async function hydrated(page) {
  await page.waitForFunction(() => Object.keys(document.body).some((key) => key.startsWith("__reactFiber$")), null, { timeout: 60_000 });
  await page.evaluate(() => new Promise((resolve) => requestIdleCallback(() => resolve(), { timeout: 2_000 })));
}

// A picture or a measurement waits for the page to stop moving: the
// transitions and entrances started by the last press (two frames, so the
// style change that starts them has landed) have all finished. An endless
// animation, a spinner or a pulse, never finishes, so it is not waited on;
// one that runs on past ten seconds is named in the failure.
export async function untilStill(page) {
  await page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const moving = document
      .getAnimations()
      .filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().endTime !== Infinity);
    // A cancelled animation (its element unmounted) rejects `finished`; it has stopped all the same.
    const stopped = Promise.all(moving.map((animation) => animation.finished.catch(() => {})));
    // The timer is cleared once everything stops: left running, it would
    // reject 10 s later with no one listening, and the page's own error
    // log (src/lib/page-errors.ts, read by the report kit) would record it.
    let timer;
    const late = new Promise((resolve, reject) => {
      timer = setTimeout(() => {
        const names = moving.filter((animation) => animation.playState === "running").map((animation) => animation.animationName ?? animation.transitionProperty ?? "an animation");
        reject(new Error(`still moving after 10 s: ${names.join(", ")}`));
      }, 10_000);
    });
    try {
      await Promise.race([stopped, late]);
    } finally {
      clearTimeout(timer);
    }
  });
}

// The step a builder is on, as its diamond stepper names it (src/components/
// ui/DiamondStepper.tsx): a step change is a change of this name.
export const currentStep = async (page, root) =>
  (await page.locator(`${root}button[aria-current="step"]`).locator("visible=true").first().getAttribute("aria-label")) ?? "";

// Closes whatever greets a page: the welcome tour, a "got it", a dialog.
// Escape goes only to what is open, until nothing is: a blind press could
// close a dialog a scenario opened on purpose a moment later.
const GREETERS = '[role="dialog"]:visible, [role="alertdialog"]:visible, [data-tour-step]:visible';
export async function settle(page) {
  // A key press is also the page's first gesture (the browser's autoplay
  // rule), which narration's controls wait for; Shift closes nothing.
  await page.keyboard.press("Shift");
  for (let index = 0; index < 3 && (await page.locator(GREETERS).count()); index += 1) {
    await page.keyboard.press("Escape");
    await page.locator(GREETERS).first().waitFor({ state: "hidden", timeout: 2_000 }).catch(() => {});
  }
  const gotIt = page.getByRole("button", { name: /got it/i });
  if (await gotIt.count()) await gotIt.first().click({ timeout: 2_000 }).catch(() => {});
}

// Everything a scenario sees of its page, in one object, so a scenario reads
// the same whether it is on the server's page or the app's screen:
// `root` prefixes every selector (the app confines the game to .game-root),
// `open(path)` lands on a page, `fails` collects what went wrong behind the
// scenes (a page error, a refused API call) for the health checks.
export function pageHarness({ page, base, ids, app, viewport, outDir, tag, api }) {
  const fails = [];
  page.on("pageerror", (error) => fails.push(`pageerror: ${String(error).slice(0, 300)}`));
  page.on("response", (response) => {
    const url = response.url();
    if (url.startsWith(base) && url.includes("/api/") && response.status() >= 500) {
      fails.push(`status ${response.status()} ${url.slice(base.length)}`);
    }
    // The app's own origin holds only the files the app carries, so a 404
    // there is a picture, a sound or a font a screen asked the app for that
    // only the host has. On the website the same address is the server's own
    // and answers, which is how the theme previews in the apps' Settings
    // stood without their frames (scenario 148) with every suite green. A
    // screen's root-relative address has to reach the app's copy or the host
    // before the browser asks for it. A call (/api/) is left out: a panel the
    // shell draws with no host connected asks what the host can do, finds
    // nobody, and reads that as no answer.
    if (app && response.status() === 404 && !url.startsWith(base) && url.startsWith(`${new URL(page.url()).origin}/`)) {
      const asked = new URL(url).pathname;
      const missing = `the app was asked for ${asked}, which it does not carry`;
      if (!asked.startsWith("/api/") && !fails.includes(missing)) fails.push(missing);
    }
  });
  const root = app ? ".game-root " : "";
  const touch = VIEWPORTS[viewport].touch;
  return {
    page,
    base,
    ids,
    app,
    viewport,
    root,
    fails,
    touch,
    // The lead's own API session (a cookie), apart from the page's: the
    // app's screens carry a bearer token the page's request client lacks.
    api,
    // A card in the Hand on a staged board lies with its middle under the
    // frame's edge, and rises when it is pointed at: it is pressed where it
    // shows, at its top. One already raised is held by the place it rose
    // from, so the pointer comes to it afresh.
    tap: async (locator) => {
      const card = await locator.evaluate((node) => Boolean(node.matches(".cine-fight-hand .hand-card"))).catch(() => false);
      if (card && !touch) await page.mouse.move(8, 8);
      const at = card ? { position: { x: 24, y: 24 } } : {};
      return touch && app ? locator.tap(at) : locator.click(at);
    },
    shot: (name, { animations = "allow" } = {}) =>
      page.screenshot({ path: path.join(outDir, `${tag}-${name}.png`), fullPage: false, animations }).catch(() => {}),
    // Where a shot of that name goes, for a clipped screenshot of one part.
    shotPath: (name) => path.join(outDir, `${tag}-${name}.png`),
    // Where the page is: the address bar on the server; in the app, whose
    // window stays on index.html, the shell's own navigation.
    url: async () => {
      if (!app) return new URL(page.url());
      const where = await page.evaluate(() => window.odmShell?.navigation?.location?.() ?? null);
      return new URL(`${where?.pathname ?? "/"}${where?.search ?? ""}`, base);
    },
    // A refresh: the browser's on the server; in the app, the shell's own
    // (reloading index.html would restart the app at its home).
    reload: async () => {
      if (!app) {
        await page.reload({ waitUntil: "networkidle" });
        await hydrated(page);
        return;
      }
      await page.evaluate(() => window.odmShell?.navigation?.reload?.());
      await requestsIdle(page);
    },
    // On the server, a URL; in the app, the shell's own navigation (the
    // runner has already signed in and entered the host).
    open: async (route) => {
      if (!app) {
        await page.goto(`${base}${route}`, { waitUntil: "networkidle", timeout: 120_000 });
        await hydrated(page);
        await settle(page);
        return;
      }
      await appNavigate(page, route, ids, touch);
    },
  };
}

// The app's screens have no load of their own: the shell swaps them in
// place, so what goto's "networkidle" gives the server's pages (no request
// for half a second) is counted here by hand, over what a screen waits on:
// its calls to the host. An event stream never ends and is not a call (the
// app opens the table's with fetch, to carry its token, so it is told by
// what it asks for); the shell's own files are not the screen's data (and
// Chromium reports no end for the script chunks it already holds).
const requestsByPage = new WeakMap();
function trackRequests(page, host) {
  const state = { open: new Set(), changed: Date.now() };
  const done = (request) => {
    if (state.open.delete(request)) state.changed = Date.now();
  };
  page.on("request", (request) => {
    if (!["fetch", "xhr"].includes(request.resourceType()) || !request.url().startsWith(host)) return;
    if ((request.headers().accept ?? "").includes("text/event-stream")) return;
    state.open.add(request);
    state.changed = Date.now();
  });
  page.on("requestfinished", done);
  page.on("requestfailed", done);
  requestsByPage.set(page, state);
}
// The half second counts from the call too, so a screen just pushed has had
// the time to start asking.
async function requestsIdle(page) {
  const state = requestsByPage.get(page);
  const since = Date.now();
  await eventually(
    () => {
      if (state.open.size) throw new Error(`open: ${[...state.open].map((request) => `${request.method()} ${new URL(request.url()).pathname}`).join(" | ")}`);
      return Date.now() - Math.max(state.changed, since) >= 500;
    },
    { timeoutMs: 60_000, every: 100, label: "the app's requests settling" },
  );
}

// Where the app's shell is, by its own navigation.
const shellPath = (page) => page.evaluate(() => window.odmShell?.navigation?.location?.()?.pathname ?? null);

// The app's native screens: add the host, sign in, press Enter, then walk
// to a route by the shell's own links (the previous rigs did this by hand).
export async function enterApp(page, shellBase, host, ids, touch) {
  const tap = (locator) => (touch ? locator.tap() : locator.click());
  trackRequests(page, host);
  await page.goto(`${shellBase}/index.html`, { waitUntil: "networkidle", timeout: 120_000 });
  const add = page.getByRole("button", { name: /add a server/i }).first();
  await add.waitFor({ state: "visible", timeout: 30_000 });
  await settle(page);
  const close = page.locator('[aria-label*="lose" i]').first();
  if (await close.count()) await close.click({ timeout: 2_000 }).catch(() => {});
  await tap(add);
  await page.getByRole("button", { name: /^continue$/i }).waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('input[type="text"]').first().fill(host);
  await tap(page.getByRole("button", { name: /^continue$/i }));
  const password = page.locator('input[type="password"]').first();
  await password.waitFor({ state: "visible", timeout: 30_000 });
  await page.locator('input[type="text"]').last().fill(ids.lead);
  await password.fill(ids.password);
  await tap(page.getByRole("button", { name: /^sign in$/i }).last());
  await password.waitFor({ state: "hidden", timeout: 30_000 });
  // A fresh sign-in reads the host's tables at once, so the home's hero is
  // the latest table ("Enter the world") rather than the host ("Enter").
  await requestsIdle(page);
  await tap(page.getByRole("button", { name: /^enter(?: the world)?$/i }).first());
  await page.waitForSelector(".game-root", { timeout: 60_000 });
  await requestsIdle(page);
  await settle(page);
}

async function appNavigate(page, route, ids, touch) {
  const tap = (locator) => (touch ? locator.tap() : locator.click());
  // The shell's own navigation, the contract the host's pages use inside the
  // apps (window.odmShell, the server's src/lib/shell-host.ts).
  const push = (target) =>
    page.evaluate((to) => {
      const navigation = window.odmShell?.navigation;
      if (!navigation) throw new Error("the app's shell navigation is not there");
      navigation.push(to);
    }, target);
  // A campaign opens from its tile on the app's home, the way a player opens
  // it (from inside a campaign, by going home first); anything else is pushed
  // on the shell's router (client src/renderer/game/index.tsx ROUTES).
  const campaign = route.match(/^\/campaigns\/([^/?]+)/)?.[1];
  if (campaign) {
    // A campaign a scenario made itself is not in the seed's list: its title
    // comes from the host, so the app opens that table and not the lobby.
    const made = async () =>
      page.evaluate(
        (id) =>
          fetch(`/api/campaigns/${id}`)
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => data?.campaign?.title ?? null)
            .catch(() => null),
        campaign,
      );
    const title =
      ids.titles?.[campaign] ??
      (campaign === ids.campaignId ? ids.title : campaign === ids.lobbyId ? ids.lobbyTitle : ((await made()) ?? ids.lobbyTitle));
    // A title is matched as written: "Closing Table (desktop)" has
    // parentheses a pattern would read as a group.
    const tile = page
      .locator(".game-root a, .game-root button")
      .filter({ hasText: new RegExp(title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i") })
      .first();
    if (!(await tile.isVisible().catch(() => false))) {
      await push("/");
    }
    await tile.waitFor({ state: "visible", timeout: 30_000 });
    await tap(tile);
    await eventually(async () => (await shellPath(page))?.startsWith(`/campaigns/${campaign}`), { timeoutMs: 30_000, label: `the app in campaign ${campaign}` });
    // A page under the campaign (its character chooser, its table), or the
    // table opened on a panel (?panel=story&section=clocks, the Next session
    // page's links): once the campaign is open, push the full route on the
    // shell's router, the way the lobby's and the sheet's own links do.
    const rest = route.slice(`/campaigns/${campaign}`.length);
    if (rest) {
      await push(route);
    }
  } else {
    await push(route);
  }
  await requestsIdle(page);
  await settle(page);
}

// A plain assertion that names what it looked at, for a readable report.
export function check(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

export async function eventually(fn, { timeoutMs = 15_000, every = 250, label = "condition" } = {}) {
  const started = Date.now();
  let last;
  while (Date.now() - started < timeoutMs) {
    try {
      last = await fn();
      if (last) return last;
    } catch (error) {
      last = error;
    }
    await sleep(every);
  }
  throw new Error(`${label} did not hold within ${timeoutMs / 1000}s${last instanceof Error ? `: ${last.message}` : ""}`);
}

// A wait no longer than the pause it replaced: it ends once fn holds, or
// after ms either way, with fn's value or false. What follows checks the
// outcome or tries again, as it did after the pause.
export const upTo = (fn, ms) => eventually(fn, { timeoutMs: ms }).catch(() => false);

// Opens a side-panel tab the way a person would on this viewport: its rail
// or bottom-bar cell when it has one, otherwise More and the tab's row in
// the sheet More opens (the phone bar keeps five tabs, src/lib/dm/
// table-tabs.ts phoneBarSplit). The sheet is portalled, so its row is
// looked for on the whole page.
export async function openPanelTab(t, tab, { timeoutMs = 30_000 } = {}) {
  const { page, root } = t;
  const direct = page.locator(`${root}[data-tour="tab-${tab}"]`).locator("visible=true").first();
  const more = page.locator(`${root}[data-tour="tab-more"]`).locator("visible=true").first();
  await eventually(async () => (await direct.count()) > 0 || (await more.count()) > 0, {
    timeoutMs,
    label: `the ${tab} tab or More`,
  });
  if (await direct.count()) {
    await t.tap(direct);
    return "direct";
  }
  await t.tap(more);
  const row = page.locator(`[data-more-tab="${tab}"]`).locator("visible=true").first();
  await eventually(() => row.count(), { label: `${tab} under More` });
  await t.tap(row);
  return "more";
}

// The phone desk's Hand waits in a strip after a card; the name over its
// left end takes no touch, so a tap there opens it. A desktop hand is open.
export async function openHand(t) {
  const { page, root } = t;
  const hand = page
    .locator(`${root}.session-compose-hand .hand[data-folded]`)
    .locator("visible=true")
    .first();
  if (!(await hand.count())) return;
  const box = await hand.locator(".hand-head").first().boundingBox();
  if (!box) return;
  const at = { x: box.x + 16, y: box.y + box.height / 2 };
  if (t.touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await eventually(
    async () => (await page.locator(`${root}.session-compose-hand .hand[data-folded]`).count()) === 0,
    { label: "the Hand open" },
  );
}

// Opens one of the table settings' named groups (src/app/campaigns/
// [campaignId]/table-settings-groups.ts) if it is closed. A closed group's
// rows are mounted but hidden, so a check that reads or presses them opens
// the group first, as a person would.
export async function openSettingsGroup(t, id, { timeoutMs = 30_000 } = {}) {
  const { page, root } = t;
  const group = page.locator(`${root}[data-table-settings] [data-group="${id}"]`).locator("visible=true").first();
  await eventually(() => group.count(), { timeoutMs, label: `the ${id} settings group` });
  if ((await group.getAttribute("data-open")) === null) {
    await t.tap(group.locator(".cc-group-toggle").first());
  }
  await eventually(async () => (await group.getAttribute("data-open")) !== null, { label: `the ${id} group open` });
  // The group's body opens from scale 0.97 (cc-row-reveal), and a bounding
  // box counts that scale: measured mid-reveal, the Fights row's 40px picker
  // read 39.1px on a phone. Every caller reads the group as it settles.
  await untilStill(page);
  return group;
}

const axeSource = fs.readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

// axe-core (WCAG 2.1 A and AA rules) over one part of the page: its serious
// and critical violations, or one saying nothing was checked.
export async function axeViolations(page, selector) {
  if (!(await page.evaluate(() => Boolean(window.axe)))) {
    await page.addScriptTag({ content: axeSource });
  }
  return page.evaluate(async (scope) => {
    const root = document.querySelector(scope);
    if (!root) return [{ id: "missing-root", impact: "critical", help: `no ${scope}`, nodes: [] }];
    // axe blends text with what is behind it at the opacity of the moment, so
    // a list measured while it fades in reads as low contrast though it
    // settles well above the threshold. Wait for the finite animations on the
    // part, inside it and on what holds it; ones that loop are left running,
    // and two seconds is several times the longest entrance here.
    const entering = document.getAnimations().filter((animation) => {
      const target = animation.effect?.target;
      const ends = animation.effect?.getComputedTiming().endTime;
      return target && Number.isFinite(ends) && animation.playState === "running"
        && (root.contains(target) || target.contains(root));
    });
    await Promise.race([
      Promise.allSettled(entering.map((animation) => animation.finished)),
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ]);
    const result = await window.axe.run(root, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    // A run that checked nothing passes nothing either: say so, rather than
    // pass in silence.
    if (!result.passes.length) {
      return [{ id: "nothing-checked", impact: "critical", help: "axe checked no rule here", nodes: [scope] }];
    }
    // Under forced colors Chromium draws text in the forced colour but reports
    // its -webkit-text-fill-color as the author's, which axe reads: a gold
    // button's dark text, measured against the black behind it, though the
    // page shows the forced white. A contrast failure stands only if the
    // colour actually drawn fails as well.
    const forced = window.matchMedia("(forced-colors: active)").matches;
    const channels = (value) => (String(value).match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    const hexChannels = (hex) => [1, 3, 5].map((at) => parseInt(String(hex).slice(at, at + 2), 16));
    const luminance = ([r, g, b]) =>
      [r, g, b].map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, at) => sum + v * [0.2126, 0.7152, 0.0722][at], 0);
    const drawnPasses = (node) => {
      const data = node.any?.[0]?.data;
      const el = document.querySelector(node.target.join(" "));
      if (!forced || !el || !data?.bgColor) return false;
      const fg = luminance(channels(getComputedStyle(el).color));
      const bg = luminance(hexChannels(data.bgColor));
      const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
      return ratio >= Number.parseFloat(data.expectedContrastRatio ?? "4.5");
    };
    for (const violation of result.violations.filter((entry) => entry.id === "color-contrast")) {
      violation.nodes = violation.nodes.filter((node) => !drawnPasses(node));
    }
    return result.violations
      .filter((violation) => violation.nodes.length)
      .filter((violation) => violation.impact === "serious" || violation.impact === "critical")
      .map((violation) => ({
        id: violation.id,
        impact: violation.impact,
        help: violation.help,
        nodes: violation.nodes.slice(0, 3).map((node) => node.target.join(" ")),
      }));
  }, selector);
}

// A control's laid-out size, for the finger-size checks. Its rectangle read
// while it, or the dialog it sits in, is still moving in is scaled by the
// entrance (38px of 40 on a CI runner), and can fall a fraction of a pixel
// short by rounding (27.99993 of 28); the layout's own numbers do neither.
export async function laidOutBox(locator) {
  return locator
    .evaluate((node) => {
      const rect = node.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: node.offsetWidth ?? rect.width, height: node.offsetHeight ?? rect.height };
    })
    .catch(() => null);
}

// The header's volume sliders open just under their buttons (world.css),
// where the "Session N is over" and "On a break" banners float. On a window
// narrowed until the two share a place, every slider must be the one on top
// and in reach. `shot` names the picture of the first slider over the banner.
export async function slidersOverBanner(t, banner, shot) {
  const { page, root } = t;
  const size = page.viewportSize();
  await page.setViewportSize({ width: 1100, height: size.height });
  try {
    const sounds = page.locator(`${root}.cine-header .session-sound`).locator("visible=true");
    const tried = [];
    for (let index = 0; index < (await sounds.count()); index += 1) {
      const sound = sounds.nth(index);
      const slider = sound.locator(".session-volume");
      if ((await slider.count()) === 0) {
        continue;
      }
      await sound.locator("button").first().hover();
      await eventually(() => slider.evaluate((element) => getComputedStyle(element).opacity === "1"), { label: "a volume slider opening under its button" });
      const box = await slider.boundingBox();
      const under = await banner.boundingBox();
      const covered = box.x < under.x + under.width && box.x + box.width > under.x && box.y + box.height > under.y;
      const onTop = await slider.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.bottom - 4);
        return Boolean(hit && element.contains(hit));
      });
      tried.push({ covered, onTop });
      if (covered && tried.filter((one) => one.covered).length === 1) {
        await untilStill(page);
        await t.shot(shot);
      }
      await page.mouse.move(600, 700, { steps: 4 });
    }
    check(tried.some((one) => one.covered), `a volume slider opens where the banner floats (${JSON.stringify(tried)})`);
    check(tried.every((one) => one.onTop), `every volume slider is on top of the banner (${JSON.stringify(tried)})`);
  } finally {
    await page.setViewportSize(size);
  }
}
