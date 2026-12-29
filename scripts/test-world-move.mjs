// A device world moved straight to another device with a code
// (src/lib/ops/world-move.ts). The old device is a second process running
// this file, serving its real routes over HTTP; the new one is this process.
// Only the addresses are pretended: a private one stands for the old
// device's place on the Wi-Fi, a tunnel's name for its public one.
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { register } from "node:module";
import { fileURLToPath } from "node:url";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const SENDER = process.env.TEST_MOVE_ROLE === "sender";
const LAN = "http://192.168.7.7:3005";
const TUNNEL = "https://play-test.example.com";
const DESK = { id: "desk-0123456789abcdef", name: "Study PC", key: "k".repeat(32) };
const PHONE = { id: "phone-0123456789abcdef", name: "Pocket\n phone" };
const TABLE_SECRET = "table-secret-0123456789abcdef";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-world-move-"));
process.env.SQLITE_DB_PATH = path.join(dir, "data", "odm.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.ODM_DEVICE_WORLD = "1";
fs.mkdirSync(path.join(dir, "data"), { recursive: true });
fs.mkdirSync(path.join(dir, "public"));
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { getInstanceId } = await import("../src/lib/db/app-settings.ts");
const { hashPassword, mintSession, verifyPassword } = await import("../src/lib/auth.ts");
const { getDatabase } = await import("../src/lib/db/core.ts");
const { heldForMove, leaveMaintenance } = await import("../src/lib/maintenance.ts");
const archive = await import("../src/lib/ops/world-archive.ts");
const logic = await import("../src/lib/ops/world-move-logic.ts");
const admin = await import("../src/app/api/admin/world/route.ts");

const settings = { description: "", theme: "", maxPlayers: 4, startingLevel: 1, difficulty: "normal" };
const media = (...parts) => path.join(dir, "public", ...parts);
const post = async (body) => {
  const response = await admin.POST(new Request("http://x/api/admin/world", { method: "POST", body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
};
// A line said at a table, as play leaves it.
const say = (campaignId, seq, content, at, author = "dm", id = randomUUID()) => {
  getDatabase()
    .prepare(`INSERT INTO campaign_messages (id, campaign_id, seq, author_type, content, created_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(id, campaignId, seq, author, content, at);
  return id;
};
const view = async () => (await admin.GET()).json();
const hashOf = (token) => createHash("sha256").update(token).digest("hex");

if (SENDER) await runSender();
else await runReceiver();

// ---------- the old device ----------

async function runSender() {
  const owner = createUser("kaleb", await hashPassword("first-password"), { isAdmin: true });
  const friend = createUser("friend", await hashPassword("friend-password"));
  const table = createCampaign(owner.id, { title: "The Hollow Crown", ...settings });
  const said = say(table.id, 1, "The secret door creaks open.", "2026-12-20T20:00:00.000Z");
  say(table.id, 2, "The world was restarted.", "2026-12-24T09:00:00.000Z", "system");
  getDatabase()
    .prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES ('global_config', ?, ?)`)
    .run(JSON.stringify({ text: { customApiKey: "sk-live-123" } }), new Date().toISOString());
  const portrait = randomBytes(3_500_000);
  fs.mkdirSync(media("uploads"), { recursive: true });
  fs.writeFileSync(media("uploads", "portrait.png"), portrait);
  const friendToken = mintSession(friend.id).token;
  const ownerToken = (globalThis.__odmTestToken = mintSession(owner.id).token);

  const move = await import("../src/app/api/world-move/route.ts");
  const file = await import("../src/app/api/world-move/file/route.ts");
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const url = `http://x${req.url}`;
    const request = new Request(url, { method: req.method, headers: req.headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
    const route = new URL(url).pathname === "/api/world-move/file" ? file : move;
    const response = await route[req.method](request);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).on("error", () => res.destroy()).pipe(res);
    else res.end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  process.on("message", async ({ id, ask, body }) => {
    let answer;
    if (ask === "post") answer = await post(body);
    else if (ask === "view") answer = (await view()).move;
    else if (ask === "held") answer = heldForMove("POST", "/api/campaigns/x/actions");
    else if (ask === "age") answer = (globalThis.__odmMoveOffer.heardAt -= 11 * 60_000);
    else if (ask === "staged") answer = fs.readdirSync(archive.worldTransferDir());
    else if (ask === "race") {
      const asks = ["one", "two"].map((receiver) =>
        file.GET(new Request("http://x/api/world-move/file", { headers: { "x-move-proof": body, "x-move-receiver": receiver } })),
      );
      answer = (await Promise.all(asks)).map((response) => {
        void response.body?.cancel();
        return response.status;
      });
    }
    process.send({ id, answer });
  });
  process.send({
    ready: {
      port: server.address().port,
      code: table.inviteCode,
      tableId: table.id,
      said,
      instanceId: getInstanceId(),
      friendToken,
      ownerToken,
      portrait: createHash("sha256").update(portrait).digest("hex"),
    },
  });
  process.on("disconnect", () => {
    removeTempDir(dir);
    process.exit(0);
  });
}

// ---------- the new device ----------

async function runReceiver() {
  const child = fork(fileURLToPath(import.meta.url), { env: { ...process.env, TEST_MOVE_ROLE: "sender" }, cwd: path.dirname(fileURLToPath(import.meta.url)) });
  const waiting = new Map();
  let nextId = 0;
  const old = await new Promise((resolve, reject) => {
    child.once("exit", (code) => reject(new Error(`the old device stopped (${code})`)));
    child.on("message", (message) => {
      if (message.ready) resolve(message.ready);
      else waiting.get(message.id)?.(message.answer);
    });
  });
  const ask = (what, body) =>
    new Promise((resolve) => {
      const id = (nextId += 1);
      waiting.set(id, resolve);
      child.send({ id, ask: what, body });
    });
  const offered = async (more = {}) => {
    const started = await ask("post", { action: "move-offer", ...more, tableSecrets: { [old.code]: TABLE_SECRET, bad: "x" }, lanOrigins: [LAN, "http://8.8.8.8:80"] });
    assert.equal(started.status, 202);
    for (;;) {
      const move = await ask("view");
      if (move.state !== "packing") return move;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  // The network: which addresses answer, and one cut to make mid-download.
  const network = { lan: true, tunnel: true, cutAfter: 0, asked: [], files: [] };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    network.asked.push(url.origin);
    if (url.origin === LAN ? !network.lan : url.origin !== TUNNEL || !network.tunnel) throw new TypeError("fetch failed");
    const response = await realFetch(`http://127.0.0.1:${old.port}${url.pathname}${url.search}`, init);
    if (url.pathname !== "/api/world-move/file") return response;
    network.files.push(url.searchParams.get("from"));
    if (!network.cutAfter) return response;
    let left = network.cutAfter;
    network.cutAfter = 0;
    const cut = new TransformStream({
      transform(chunk, controller) {
        controller.enqueue(chunk.subarray(0, left));
        left -= chunk.length;
        if (left <= 0) controller.error(new Error("connection reset"));
      },
    });
    return new Response(response.body.pipeThrough(cut), { status: response.status });
  };

  let passed = 0;
  const test = async (name, fn) => {
    await fn();
    passed += 1;
    console.log(`ok - ${name}`);
  };
  const settled = async () => {
    for (;;) {
      const { job } = await view();
      if (job?.done) return job;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };

  const me = createUser("player", await hashPassword("phone-password"), { isAdmin: true });
  createCampaign(me.id, { title: "Played on the phone", ...settings });
  globalThis.__odmTestToken = mintSession(me.id).token;
  let move;

  await test("a code is read however it is typed, and gives nothing away through the registry", async () => {
    const code = logic.mintMoveCode();
    assert.equal(logic.parseMoveCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4, 8)} ${code.slice(8)} `), code);
    assert.equal(logic.parseMoveCode("ABCD2345"), null, "a room code is not a move code");
    assert.equal(logic.parseMoveCode("ABCDEFGHJKM0"), null);
    const keys = await logic.deriveMoveKeys(code);
    assert.match(keys.lookup, /^[A-HJ-NP-Z2-9]{12}$/, "the registry takes it as a table code");
    assert.notEqual(keys.lookup, code);
    assert.equal(logic.isMoveOrigin(LAN), true);
    for (const origin of ["http://example.com:80", "http://127.0.0.1:3005", "https://x.example/path", "file:///etc"]) {
      assert.equal(logic.isMoveOrigin(origin), false, origin);
    }
  });

  await test("a sealed part cannot be changed, moved about or cut off", () => {
    const key = randomBytes(32);
    const sealed = logic.sealFrame(key, 1, 3, Buffer.from("goblins"));
    assert.equal(logic.openFrame(key, 1, 3, sealed).toString(), "goblins");
    assert.throws(() => logic.openFrame(key, 2, 3, sealed));
    assert.throws(() => logic.openFrame(key, 1, 2, sealed));
    assert.throws(() => logic.openFrame(randomBytes(32), 1, 3, sealed));
    sealed[0] ^= 1;
    assert.throws(() => logic.openFrame(key, 1, 3, sealed));
  });

  await test("one code never seals two packed worlds with the same key", async () => {
    // An ask answered again after a restart gives the code it gave before,
    // for a world packed anew.
    const code = logic.mintMoveCode();
    const [first, again] = [(await logic.deriveMoveKeys(code)).fileKey, (await logic.deriveMoveKeys(code)).fileKey];
    assert.deepEqual(first, again);
    const [one, other] = ["a", "b"].map((byte) => logic.frameKey(first, byte.repeat(64)));
    assert.notDeepEqual(one, other);
    assert.deepEqual(logic.frameKey(again, "a".repeat(64)), one, "both devices work out the same one");
    const zeros = Buffer.alloc(64);
    assert.notDeepEqual(logic.sealFrame(one, 0, 1, zeros), logic.sealFrame(other, 0, 1, zeros));
  });

  await test("the old device holds play while its code waits, and takes the world back when nobody comes", async () => {
    assert.equal(await ask("held"), false);
    move = await offered();
    assert.equal(move.state, "ready");
    assert.equal(await ask("held"), true, "a turn taken now would stay behind");
    assert.equal((await ask("post", { action: "move-offer" })).status, 409);
    await ask("age");
    assert.equal((await ask("view")).state, "expired");
    assert.equal(await ask("held"), false);
    assert.deepEqual(await ask("staged"), [], "nothing stays packed");
    const late = await post({ action: "move-find", code: move.code, origins: [LAN] });
    assert.equal(late.status, 404);
    assert.match(late.body.error, /not good any more/);
  });

  await test("a wrong code finds nothing, and a device that cannot be reached says so", async () => {
    move = await offered({ device: DESK });
    assert.equal((await post({ action: "move-find", code: "nope", origins: [LAN] })).status, 400);
    assert.equal((await post({ action: "move-find", code: logic.mintMoveCode(), origins: [LAN] })).status, 404);
    network.lan = network.tunnel = false;
    const gone = await post({ action: "move-find", code: move.code, origins: [TUNNEL] });
    assert.equal(gone.status, 502);
    assert.match(gone.body.error, /Could not reach/);
    network.lan = network.tunnel = true;
  });

  await test("the new device sees what is coming and what it replaces, and finds the Wi-Fi by itself", async () => {
    assert.equal((await post({ action: "move-lookup", code: move.code })).body.lookup, move.lookup);
    network.asked = [];
    const { status, body } = await post({ action: "move-find", code: move.code, origins: [TUNNEL] });
    assert.equal(status, 200);
    assert.deepEqual(network.asked, [TUNNEL, LAN, LAN], "and compares the two worlds over it");
    assert.equal(body.found.nearby, true);
    assert.equal(body.found.owner, "kaleb");
    assert.equal(body.found.counts.users, 2);
    assert.equal(body.found.lastPlayed, "2026-12-20T20:00:00.000Z", "housekeeping is not play");
    assert.deepEqual(body.found.replaces, { campaigns: 1, onlyHere: 1, ahead: [] });
    assert.equal(body.found.tableSecrets, undefined, "the page is never shown them");
    network.found = body.found;
  });

  await test("play on this device that the coming world lacks is named before it is replaced", async () => {
    const db = getDatabase();
    // A copy of the campaign an earlier move left here.
    const mine = createCampaign(me.id, { title: "The Hollow Crown", ...settings });
    db.pragma("foreign_keys = OFF");
    db.prepare(`UPDATE campaigns SET id = ? WHERE id = ?`).run(old.tableId, mine.id);
    db.prepare(`UPDATE campaign_members SET campaign_id = ? WHERE campaign_id = ?`).run(old.tableId, mine.id);
    db.pragma("foreign_keys = ON");
    const replaces = async () => (await post({ action: "move-find", code: move.code, origins: [LAN] })).body.found.replaces;
    assert.deepEqual(await replaces(), { campaigns: 2, onlyHere: 1, ahead: [] }, "never played here");

    say(old.tableId, 1, "The secret door creaks open.", "2026-12-20T20:00:00.000Z", "dm", old.said);
    say(old.tableId, 2, "The world was restarted.", "2026-12-27T09:00:00.000Z", "system");
    assert.deepEqual((await replaces()).ahead, [], "an older copy, only opened since");

    // Played on both: here before the other device's last evening, so its
    // date alone would hide it.
    say(old.tableId, 3, "I search the crypt.", "2026-12-19T20:00:00.000Z", "player");
    assert.deepEqual((await replaces()).ahead, [{ title: "The Hollow Crown", lastPlayed: "2026-12-19T20:00:00.000Z" }]);

    // An answer that cannot be read is not "nothing is lost".
    assert.equal(logic.readStandings(["held"], [{ id: "a", last: null }, { id: "b", last: null }]), null);
    assert.equal(logic.readStandings(["fine"], [{ id: "a", last: null }]), null);
    network.found = (await post({ action: "move-find", code: move.code, origins: [LAN] })).body.found;
  });

  await test("a download picks up where a dropped connection left it", async () => {
    network.cutAfter = 2.5 * 1024 * 1024;
    network.files = [];
    assert.equal((await post({ action: "move-take", name: network.found.name })).status, 202);
    const job = await settled();
    assert.equal(job.error, "");
    assert.deepEqual(network.files, ["0", "2"]);
    assert.equal(job.preview.owner, "kaleb");
    assert.equal((await ask("view")).state, "sent");
    assert.equal(getDatabase().prepare(`SELECT title FROM campaigns`).get().title, "Played on the phone", "nothing is replaced yet");
  });

  await test("a second device cannot use the same code", async () => {
    const keys = await logic.deriveMoveKeys(move.code);
    const response = await fetch(`${LAN}/api/world-move`, { headers: { "x-move-proof": keys.proof, "x-move-receiver": "somebody-else" } });
    assert.equal(response.status, 409);
  });

  await test("the world opens on the new device with its friends still signed in and its codes in hand", async () => {
    const secret = randomBytes(24).toString("base64url");
    const { status, body } = await post({ action: "move-commit", name: network.found.name, ownerPassword: secret, device: PHONE });
    assert.equal(status, 200, JSON.stringify(body));
    assert.deepEqual(body, { owner: "kaleb", tableSecrets: { [old.code]: TABLE_SECRET }, device: DESK, told: true, restart: true });
    const left = await ask("view");
    assert.equal(left.state, "moved");
    assert.deepEqual(left.device, { id: PHONE.id, name: "Pocket phone" }, "each side can name the other");
    assert.equal(await ask("held"), true, "the copy left behind stays closed");
    assert.deepEqual(await ask("staged"), []);

    // What the restarted server opens.
    leaveMaintenance();
    const db = getDatabase();
    assert.deepEqual(db.prepare(`SELECT title FROM campaigns`).all().map((row) => row.title), ["The Hollow Crown"]);
    assert.equal(getInstanceId(), old.instanceId, "the friends' apps know it for the same world");
    const signedIn = (token) =>
      db.prepare(`SELECT u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`).get(hashOf(token))?.username;
    assert.equal(signedIn(old.friendToken), "friend", "a friend's kept sign-in still opens it");
    assert.equal(signedIn(old.ownerToken), undefined, "the old device's own does not");
    const row = (name) => db.prepare(`SELECT password_hash FROM users WHERE username = ?`).get(name).password_hash;
    assert.equal(await verifyPassword(secret, row("kaleb")), true);
    assert.equal(await verifyPassword("friend-password", row("friend")), true);
    assert.equal(JSON.parse(db.prepare(`SELECT value_json FROM app_settings WHERE key = 'global_config'`).get().value_json).text.customApiKey, "");
    assert.equal(createHash("sha256").update(fs.readFileSync(media("uploads", "portrait.png"))).digest("hex"), old.portrait);
  });

  await test("the old device can take its world up again", async () => {
    assert.equal((await ask("post", { action: "move-withdraw" })).status, 200);
    assert.equal(await ask("held"), false);
    assert.equal(await ask("view"), null);
  });

  await test("a world sent but never confirmed waits for the person's word", async () => {
    globalThis.__odmTestToken = mintSession(getDatabase().prepare(`SELECT id FROM users WHERE username = 'kaleb'`).get().id).token;
    move = await offered();
    const { found } = (await post({ action: "move-find", code: move.code, origins: [LAN] })).body;
    await post({ action: "move-take", name: found.name });
    assert.equal((await settled()).error, "");
    await ask("age");
    assert.equal((await ask("view")).state, "unsure");
    assert.equal(await ask("held"), true);
    assert.equal((await ask("post", { action: "move-arrived" })).body.move.state, "moved");
    await ask("post", { action: "move-withdraw" });
  });

  await test("deciding against it frees the code and leaves nothing behind", async () => {
    move = await offered();
    const { found } = (await post({ action: "move-find", code: move.code, origins: [LAN] })).body;
    await post({ action: "move-take", name: found.name });
    await settled();
    assert.equal((await post({ action: "move-leave" })).status, 200);
    assert.equal((await ask("view")).state, "ready");
    assert.deepEqual(fs.readdirSync(archive.worldTransferDir()), ["previous"]);
    assert.equal((await post({ action: "move-commit", name: found.name, ownerPassword: "x".repeat(32) })).status, 409);
    await ask("post", { action: "move-withdraw" });
  });

  await test("two devices that agreed on a code between themselves need nobody to read one", async () => {
    const code = logic.mintMoveCode();
    move = await offered({ code, device: { ...DESK, key: "short" } });
    assert.equal(move.code, code);
    assert.equal((await post({ action: "move-find", code, origins: [LAN] })).status, 200);
    assert.equal(globalThis.__odmMoveReceive.details.device, null, "a device with no proper key is not remembered");
    await post({ action: "move-leave" });
    await ask("post", { action: "move-withdraw" });
    assert.equal((await ask("post", { action: "move-offer", code: "ABC" })).status, 400);
    assert.equal(await ask("held"), false);
    const key = randomBytes(32);
    assert.deepEqual(logic.openDevice(key, logic.sealDevice(key, { id: PHONE.id, name: "Phone" })), { id: PHONE.id, name: "Phone" });
    assert.equal(logic.openDevice(key, logic.sealDetails(key, { id: PHONE.id, name: "Phone" })), null, "what one side seals is not taken for the other's");
  });

  await test("two devices that ask for the world in the same moment do not both get it", async () => {
    move = await offered();
    const keys = await logic.deriveMoveKeys(move.code);
    const answers = await ask("race", keys.proof);
    assert.deepEqual(answers.sort(), [200, 409]);
    await ask("post", { action: "move-withdraw" });
  });

  await test("a disk with no room left says so at once, and the code can be used again", async () => {
    if (!fs.existsSync("/dev/full")) return;
    move = await offered();
    const { found } = (await post({ action: "move-find", code: move.code, origins: [LAN] })).body;
    fs.symlinkSync("/dev/full", path.join(archive.worldTransferDir(), found.name));
    network.files = [];
    await post({ action: "move-take", name: found.name });
    assert.match((await settled()).error, /ran out of space/);
    assert.deepEqual(network.files, ["0"], "asked for once");
    await post({ action: "move-leave" });
    assert.equal((await ask("view")).state, "ready");
    await ask("post", { action: "move-withdraw" });
  });

  await test("guessing is slowed down, and never locks the right code out", async () => {
    move = await offered();
    const guess = () => fetch(`${LAN}/api/world-move`, { headers: { "x-move-proof": "guess", "x-move-receiver": "me" } }).then((r) => r.status);
    const answers = [];
    for (let i = 0; i < 40; i += 1) answers.push(await guess());
    assert.equal(answers.at(-1), 429);
    assert.equal((await post({ action: "move-find", code: move.code, origins: [LAN] })).status, 200);
  });

  await test("what a restart cut short is cleared, and the replaced world is not", async () => {
    const transfer = archive.worldTransferDir();
    for (const name of ["move-a.tar.gz", "import-b.tar.gz", "export-c.sqlite"]) fs.writeFileSync(path.join(transfer, name), "x");
    await archive.clearTransferLeftovers();
    assert.deepEqual(fs.readdirSync(transfer), ["previous"]);
  });

  await test("only what would change the world is held", () => {
    globalThis.__odmMovePause = true;
    assert.equal(heldForMove("POST", "/api/campaigns/x/actions"), true);
    assert.equal(heldForMove("GET", "/api/campaigns"), false);
    assert.equal(heldForMove("POST", "/api/auth/token"), false);
    assert.equal(heldForMove("POST", "/api/admin/world"), false);
    assert.equal(heldForMove("POST", "/api/admin/worldly"), true);
    globalThis.__odmMovePause = undefined;
  });

  child.removeAllListeners("exit");
  child.disconnect();
  removeTempDir(dir);
  console.log(`\n${passed} world move checks passed.`);
}
