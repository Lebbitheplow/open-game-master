// The signature one of the project's own builds puts on its calls to the
// tunnel broker (src/lib/broker-signature.ts), checked against the broker's
// own reader (workers/tunnel-broker/src/signature.js) so the two halves can
// never drift apart, and the voice relay request that carries it.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-broker-signature-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.ODM_ICE_BROKER_URL = "https://broker.test";
delete process.env.ODM_BROKER_KEY;

register("./lib/register-alias.mjs", import.meta.url);

const { brokerSignature, brokerSignatureHeaders } = await import("../src/lib/broker-signature.ts");
const { meshIceServers } = await import("../src/lib/voice/mesh.ts");
const { buildOf, signatureFor } = await import("../workers/tunnel-broker/src/signature.js");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const KEY = `apps1.${"a1".repeat(32)}`;
const TURN = "https://broker.test/turn";

function asRequest(method, url, signature) {
  return new Request(url, { method, headers: signature ? { "x-build-signature": signature } : {} });
}

await test("the broker reads this server's signature as the key that made it", async () => {
  const signature = brokerSignature(KEY, "get", TURN);
  assert.match(signature, /^v1:apps1:\d+:[a-f0-9]{64}$/);
  assert.deepEqual(await buildOf(asRequest("GET", TURN, signature), { CLIENT_KEYS: KEY }), { id: "apps1", scope: "" });
  // The same words the broker's own signer writes, so either side can be
  // the reference for the other.
  const now = 1_800_000_000_000;
  assert.equal(brokerSignature(KEY, "PUT", "https://broker.test/world/abc?x=1", now), await signatureFor(KEY, "PUT", "https://broker.test/world/abc", now));
});

await test("a signature is good for its own method and path only", async () => {
  const signature = brokerSignature(KEY, "GET", TURN);
  const env = { CLIENT_KEYS: KEY };
  assert.equal(await buildOf(asRequest("POST", "https://broker.test/session", signature), env), null);
  assert.equal(await buildOf(asRequest("PUT", TURN, signature), env), null);
  assert.equal(await buildOf(asRequest("GET", TURN, signature), { CLIENT_KEYS: `apps1.${"c3".repeat(32)}` }), null);
});

await test("no key, or a value that is not one, signs nothing", () => {
  for (const key of ["", "apps1", "apps1.short", `${"a1".repeat(32)}`, `Apps 1.${"a1".repeat(32)}`]) {
    assert.equal(brokerSignature(key, "GET", TURN), "", JSON.stringify(key));
  }
  assert.deepEqual(brokerSignatureHeaders("GET", TURN), {});
});

await test("the voice relay request is signed by a build that has a key, and bare without one", async () => {
  const realFetch = globalThis.fetch;
  const seen = [];
  // The broker "fails" each time, so nothing is cached between the two asks.
  globalThis.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), headers: init.headers ?? {} });
    return new Response("{}", { status: 503 });
  };
  try {
    await meshIceServers();
    assert.equal(seen[0].url, TURN);
    assert.equal("x-build-signature" in seen[0].headers, false);
    process.env.ODM_BROKER_KEY = KEY;
    const servers = await meshIceServers();
    assert.ok(Array.isArray(servers) && servers.length > 0, "voice still has STUN when the broker says no");
    const signed = asRequest("GET", seen[1].url, seen[1].headers["x-build-signature"]);
    assert.deepEqual(await buildOf(signed, { CLIENT_KEYS: KEY }), { id: "apps1", scope: "" });
    // The image's key is listed at the broker for the relay alone.
    assert.deepEqual(await buildOf(signed, { CLIENT_KEYS: `${KEY}@turn` }), { id: "apps1", scope: "turn" });
  } finally {
    globalThis.fetch = realFetch;
    delete process.env.ODM_BROKER_KEY;
  }
});

removeTempDir(dir);
console.log(`\ntest-broker-signature: ${passed} passed`);
