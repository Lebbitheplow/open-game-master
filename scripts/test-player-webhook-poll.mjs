import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PlayerInbox, stillCurrent } from "./lib/player-webhook-receiver.mjs";
import { pollPlayerEvents, selectPollSubscription } from "./lib/player-webhook-poll.mjs";

const dir = mkdtempSync(path.join(os.tmpdir(), "ogm-player-poll-"));
const seat = { delivery: "poll", id: "seat-a", campaignId: "table-a", characterId: "hero-a" };
const config = { ...seat, mcpUrl: "https://odm.example.test/api/mcp" };
const turn = { opportunityId: "turn:act", type: "turn_started", phase: "act" };
const roll = { opportunityId: "roll:a", type: "roll_requested", pendingRollId: "roll-a" };
const active = { campaignId: "table-a", characterId: "hero-a", seq: 7, lifecycle: "active", busy: false, opportunities: [roll, turn] };

try {
  assert.deepEqual(selectPollSubscription([seat], config), seat);
  assert.equal(selectPollSubscription([{ ...seat, delivery: "push" }, { ...seat, characterId: "hero-b" }], config), null);
  assert.equal(selectPollSubscription([seat, { ...seat, id: "seat-b" }], config), null);
  const events = pollPlayerEvents(active, seat);
  assert.deepEqual(events.map((event) => event.opportunityId), ["roll:a", "turn:act"]);
  assert.equal(events[0].pendingRollId, "roll-a");
  assert.equal(events[1].phase, "act");
  assert.ok(events.every((event) => event.subscriptionId === seat.id));
  assert.deepEqual(pollPlayerEvents({ ...active, characterId: "hero-b" }, seat), []);
  assert.deepEqual(pollPlayerEvents({ ...active, lifecycle: "paused" }, seat), []);
  assert.deepEqual(pollPlayerEvents({ ...active, lifecycle: "ended" }, seat), []);
  assert.throws(() => pollPlayerEvents({ ...active, campaignId: "table-b" }, seat), /Invalid player opportunity status/);
  assert.deepEqual(pollPlayerEvents({ ...active, opportunities: [{ ...roll, pendingRollId: undefined }] }, seat), []);

  // Successive snapshots and restart share the same turn ledger. An old
  // roll that disappeared after polling never starts an agent turn.
  const inboxPath = path.join(dir, "inbox");
  const read = (snapshot) => (event) => stillCurrent(snapshot, event);
  const onlyTurn = { ...active, opportunities: [turn] };
  let inbox = new PlayerInbox(inboxPath);
  let wakes = [];
  const wake = (event) => { wakes.push(event.opportunityId); };
  for (const event of events) inbox.accept(event);
  await inbox.processOne(read(onlyTurn), wake);
  await inbox.processOne(read(onlyTurn), wake);
  inbox = new PlayerInbox(inboxPath);
  for (const event of pollPlayerEvents(onlyTurn, seat)) inbox.accept(event);
  await inbox.processOne(read(onlyTurn), wake);
  assert.deepEqual(wakes, ["turn:act"]);

  const ambiguous = new PlayerInbox(path.join(dir, "ambiguous"));
  ambiguous.accept(events[1]);
  await ambiguous.processOne(read(onlyTurn), () => { throw Error("synthetic lost reply"); });
  const correction = { ...turn, opportunityId: "turn:act:again" };
  const corrected = { ...active, opportunities: [correction] };
  ambiguous.accept(pollPlayerEvents(corrected, seat)[0], { skipUncertainCorrection: true });
  await ambiguous.processOne(read(corrected), wake);
  assert.deepEqual(wakes, ["turn:act"]);

  // Drive the public CLI against a stub MCP transport. If the CLI tries to
  // create or replace a subscription, the mock rejects the call.
  const mockPath = path.join(dir, "fake-mcp.mjs");
  const helperPath = path.join(dir, "fake-token.mjs");
  const configPath = path.join(dir, "receiver.json");
  const authLog = path.join(dir, "auth-reads.log");
  // Each run of the credential helper leaves a mark: on Windows a token read
  // starts PowerShell, so a companion must not read it on every check.
  writeFileSync(helperPath, `import { appendFileSync } from "node:fs";
    if (process.env.OGM_TEST_AUTH_LOG) appendFileSync(process.env.OGM_TEST_AUTH_LOG, "x");
    process.stdout.write(JSON.stringify({Authorization:"Bearer fixture-token"}));`);
  const authReads = () => (existsSync(authLog) ? readFileSync(authLog, "utf8").length : 0);
  writeFileSync(mockPath, `
    import assert from "node:assert/strict";
    import { registerHooks, syncBuiltinESMExports } from "node:module";
    import http from "node:http";
    if (process.env.OGM_TEST_LISTEN) {
      http.createServer = () => assert.fail("Outbound mode opened a listener");
      syncBuiltinESMExports();
      const codex = \`
        import assert from "node:assert/strict";
        export function startJsonRpc(_binary, _args, _options, handlers) {
          return {
            notify() {}, kill() {},
            async request(method, params) {
              if (method === "thread/start") return { thread: { id: "fixture-thread" } };
              if (method === "turn/start") {
                assert.match(params.input[0].text, /turn:act/);
                assert.match(params.input[0].text, /hero-a/);
                handlers.onNotification("turn/completed", { turn: { status: "completed" } });
              }
              return {};
            }
          };
        }
      \`;
      registerHooks({resolve(specifier, context, next) {
        if (specifier.endsWith("/jsonrpc-stdio.ts")) return { url: "data:text/javascript," + encodeURIComponent(codex), shortCircuit: true };
        if (specifier.endsWith("/adapters/codex.ts")) return { url: "data:text/javascript,export function codexArgs(){return []}", shortCircuit: true };
        return next(specifier, context);
      }});
    }
    let reads = 0;
    let denied = 0;
    globalThis.fetch = async (url, request) => {
      assert.equal(url, "https://odm.example.test/api/mcp");
      assert.equal(request.headers.Authorization, "Bearer fixture-token");
      const body = JSON.parse(request.body);
      let result = {};
      if (body.method !== "initialize") {
        assert.equal(body.method, "tools/call");
        // "once" refuses the first check, as a server does a helper's
        // short-lived token that ran out; "always" a revoked connection.
        if (process.env.OGM_TEST_DENY === "always" || (process.env.OGM_TEST_DENY === "once" && !denied++)) {
          return new Response("", { status: 401 });
        }
        if (process.env.OGM_TEST_LISTEN) {
          assert.equal(body.params.name, "odm_get_player_webhook_opportunities");
          assert.equal(body.params.arguments.subscriptionId, "seat-a");
          const snapshot = ++reads <= 2 ? ${JSON.stringify({...JSON.parse(JSON.stringify({campaignId:"table-a",characterId:"hero-a",seq:7,lifecycle:"active",busy:false,opportunities:[{opportunityId:"turn:act",type:"turn_started",phase:"act"}]}))})}
            : { campaignId: "table-a", characterId: "hero-a", seq: 8, lifecycle: "ended", busy: false, opportunities: [] };
          result = { content: [{ type: "text", text: JSON.stringify(snapshot) }] };
        } else if (body.params.name === "odm_unsubscribe_player_webhook") {
          assert.equal(body.params.arguments.subscriptionId, "seat-a");
          result = { content: [{ type: "text", text: JSON.stringify({ removed: true }) }] };
        } else {
          assert.equal(body.params.name, "odm_list_player_webhooks");
          const subscriptions = process.env.OGM_TEST_WRONG_SEAT ? [] : [${JSON.stringify(seat)}];
          result = { content: [{ type: "text", text: JSON.stringify({ subscriptions }) }] };
        }
      }
      return Response.json({ jsonrpc: "2.0", id: body.id, result });
    };
  `);
  const cli = fileURLToPath(new URL("./player-webhook-receiver.mjs", import.meta.url));
  const run = (stateDirectory, wrongSeat) => {
    writeFileSync(configPath, JSON.stringify({ ...config, stateDirectory, authCommand: [process.execPath, helperPath] }));
    return spawnSync(process.execPath, ["--import", pathToFileURL(mockPath).href, cli, "--subscribe", configPath], {
      encoding: "utf8", timeout: 15000, env: { ...process.env, OGM_TEST_WRONG_SEAT: wrongSeat ? "1" : "" },
    });
  };
  const picked = run("correct-seat", false);
  assert.equal(picked.status, 0, picked.stderr);
  assert.match(picked.stdout, /Polling seat attached/);
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "correct-seat", "subscription.json"), "utf8")), config);
  assert.doesNotMatch(picked.stdout + picked.stderr, /fixture-token/);
  const rejected = run("wrong-seat", true);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /No polling seat for this campaign and character/);
  assert.doesNotMatch(rejected.stdout + rejected.stderr, /fixture-token/);
  writeFileSync(configPath, JSON.stringify({ ...config, stateDirectory: "correct-seat", codexBinary: process.execPath, authCommand: [process.execPath, helperPath] }));
  const listenWith = (deny) => spawnSync(process.execPath, ["--import", pathToFileURL(mockPath).href, cli, "--listen", configPath], {
    encoding: "utf8", timeout: 15000, env: { ...process.env, OGM_TEST_LISTEN: "1", OGM_TEST_DENY: deny, OGM_TEST_AUTH_LOG: authLog },
  });
  const listen = listenWith("once");
  assert.equal(listen.status, 0, listen.error?.message ?? listen.stderr);
  assert.match(listen.stdout, /campaign ended/);
  // Read for the first call and once more after the refusal, never per check.
  assert.equal(authReads(), 2);
  const ledger = JSON.parse(readFileSync(path.join(dir, "correct-seat", "inbox.json"), "utf8"));
  assert.equal(ledger.threadId, "fixture-thread");
  assert.deepEqual(Object.values(ledger.jobs).map((job) => [job.event.opportunityId, job.state]), [["turn:act", "complete"]]);
  // A revoked connection stops the companion with a plain reason, and its
  // lock goes with it so a new pairing can start.
  const revoked = listenWith("always");
  assert.equal(revoked.status, 1, revoked.error?.message ?? revoked.stdout);
  assert.match(revoked.stderr, /no longer accepts this polling seat/);
  assert.equal(existsSync(path.join(dir, "correct-seat", "receiver.lock")), false);
  assert.doesNotMatch(revoked.stdout + revoked.stderr, /fixture-token/);
  // The seat followed the player to a new hero and the config was edited to
  // match: the saved seat is still the one to remove.
  writeFileSync(configPath, JSON.stringify({ ...config, characterId: "hero-b", stateDirectory: "correct-seat", authCommand: [process.execPath, helperPath] }));
  const removed = spawnSync(process.execPath, ["--import", pathToFileURL(mockPath).href, cli, "--unsubscribe", configPath], { encoding: "utf8", timeout: 15000 });
  assert.equal(removed.status, 0, removed.stderr);
  assert.match(removed.stdout, /Player subscription removed/);
  assert.equal(existsSync(path.join(dir, "correct-seat", "subscription.json")), false);
  console.log("Player polling passed: CLI seat selection, outbound-only turn, wake guards and restart.");
} finally {
  rmSync(dir, { recursive: true, force: true });
}
