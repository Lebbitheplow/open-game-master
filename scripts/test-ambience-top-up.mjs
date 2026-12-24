// The sounds a release adds reach a server that installed an older sound pack
// (src/lib/ambience/top-up.ts), from a pack read in place: the list at its end
// and the files missing here, never the whole zip.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import { register } from "node:module";
import os from "node:os";
import path from "node:path";

register("./lib/register-alias.mjs", import.meta.url);

const { buildPack } = await import("../src/lib/ambience/pack.ts");
const { newSinceThePack, topUpFrom } = await import("../src/lib/ambience/top-up.ts");
const { shippedPins, installedTracks, readLockFile, libraryRoot, lockPath } = await import("../src/lib/ambience/library.ts");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-top-up-"));
const home = process.cwd();
process.chdir(dir);

// Two shipped recordings stand for the new ones: their pins are pointed at
// the bytes this suite serves.
const pins = shippedPins();
const files = Object.keys(pins);
const [older, deleted, fresh, fresher] = files;
const bytes = Object.fromEntries([older, deleted, fresh, fresher].map((file, index) => [file, Buffer.alloc(5_000 + index, index + 1)]));
for (const file of [fresh, fresher]) pins[file].sha256 = createHash("sha256").update(bytes[file]).digest("hex");
// A bulky neighbour, so asking for the whole pack would show.
const bulk = files.at(-1);
const zip = await buildPack([
  { file: older, data: bytes[older], credit: pins[older] },
  { file: bulk, data: Buffer.alloc(3_000_000, 7), credit: pins[bulk] },
  { file: fresh, data: bytes[fresh], credit: pins[fresh] },
  { file: deleted, data: bytes[deleted], credit: pins[deleted] },
  { file: fresher, data: bytes[fresher], credit: pins[fresher] },
]);

let served = 0;
let ranges = true;
let requests = 0;
const server = http.createServer((request, response) => {
  requests += 1;
  if (request.url === "/moved") return void response.writeHead(302, { Location: "/pack.zip" }).end();
  const asked = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  if (!ranges || !asked) return void response.writeHead(200, { "Content-Length": zip.length }).end(zip);
  // As the storage behind GitHub's releases answers a request for the last bytes.
  if (asked[1] === "") return void response.writeHead(501).end();
  const start = Number(asked[1]);
  const end = asked[2] === "" ? zip.length - 1 : Math.min(zip.length - 1, Number(asked[2]));
  const part = zip.subarray(start, end + 1);
  served += part.length;
  response.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${zip.length}`, "Content-Length": part.length }).end(part);
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const url = `http://127.0.0.1:${server.address().port}/moved`;

let passed = 0;
async function test(name, run) {
  try {
    await run();
    passed += 1;
  } catch (error) {
    console.error(`FAIL: ${name}`);
    server.close();
    throw error;
  }
}

const everyOther = Object.fromEntries(files.filter((file) => file !== fresh && file !== fresher).map((file) => [file, { title: file, origin: file === older ? "pack" : "fetched" }]));
const writeLock = (lock) => {
  fs.mkdirSync(path.dirname(lockPath()), { recursive: true });
  fs.writeFileSync(lockPath(), JSON.stringify(lock));
};

await test("a server that never had a pack is left alone", () => {
  assert.deepEqual(newSinceThePack(), [], "no lock");
  fs.mkdirSync(libraryRoot(), { recursive: true });
  writeLock({ [older]: { title: older, origin: "fetched" } });
  assert.deepEqual(newSinceThePack(), [], "a library the project's own script fetched");
});

await test("what is new since the pack is what neither the folder nor the lock knows", () => {
  writeLock(everyOther);
  fs.writeFileSync(path.join(libraryRoot(), older), bytes[older]);
  // `deleted` is in the lock and not on disk: the admin took it out.
  assert.deepEqual(newSinceThePack().sort(), [fresh, fresher].sort());
});

await test("a server that will not give part of the file is asked for no more", async () => {
  ranges = false;
  await assert.rejects(topUpFrom(url, newSinceThePack()), /answered 200 to a request for part/);
  ranges = true;
  assert.ok(!fs.existsSync(path.join(libraryRoot(), fresh)));
});

await test("only the new sounds come down, credited, playable and once", async () => {
  served = 0;
  assert.deepEqual(await topUpFrom(url, newSinceThePack()), [fresh, fresher].sort());
  assert.ok(served < 100_000, `${served} bytes of a ${zip.length} byte pack`);
  for (const file of [fresh, fresher]) assert.deepEqual(fs.readFileSync(path.join(libraryRoot(), file)), bytes[file]);
  const lock = readLockFile();
  assert.equal(lock[fresh].origin, "pack");
  assert.equal(lock[fresh].author, pins[fresh].author);
  assert.ok(installedTracks().some((track) => track.file === fresh));
  assert.ok(!fs.existsSync(path.join(libraryRoot(), deleted)), "the one the admin deleted stays gone");
  assert.deepEqual(fs.readdirSync(libraryRoot()).filter((name) => name.endsWith(".part")), []);
  assert.deepEqual(newSinceThePack(), []);
  requests = 0;
  assert.deepEqual(await topUpFrom(url, newSinceThePack()), []);
  assert.equal(requests, 0, "nothing missing, nothing asked");
});

await test("bytes that are not the pinned recording are left out", async () => {
  fs.rmSync(path.join(libraryRoot(), fresh));
  const good = pins[fresh].sha256;
  pins[fresh].sha256 = "0".repeat(64);
  const quiet = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await topUpFrom(url, [fresh]), []);
  } finally {
    console.error = quiet;
    pins[fresh].sha256 = good;
  }
  assert.ok(!fs.existsSync(path.join(libraryRoot(), fresh)));
});

await test("an operator's file of the same name is never written over", async () => {
  fs.writeFileSync(path.join(libraryRoot(), fresh), "mine");
  assert.deepEqual(await topUpFrom(url, [fresh]), []);
  assert.equal(fs.readFileSync(path.join(libraryRoot(), fresh), "utf8"), "mine");
});

server.close();
process.chdir(home);
fs.rmSync(dir, { recursive: true, force: true });
console.log(`ambience-top-up: ${passed} passed`);
