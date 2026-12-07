// downloadToFile: a disk that fails mid-download is reported, not thrown at the process.
//
// The target is a directory, so opening it for writing fails with EISDIR. Without an
// "error" listener on the write stream that is an uncaught exception.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);
const { downloadToFile } = await import("../src/lib/addons/download.ts");

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-addon-download-"));
const realFetch = globalThis.fetch;
let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok: ${name}`);
}

const bytes = Buffer.alloc(256 * 1024, 7);
const sha256 = createHash("sha256").update(bytes).digest("hex");
globalThis.fetch = async () => new Response(bytes, { status: 200 });

try {
  await test("a download to a path that cannot be written is reported as a failure", async () => {
    const target = path.join(dir, "blocked");
    fs.mkdirSync(target);
    const result = await downloadToFile("https://example.test/file.bin", target, { bytes: bytes.length, sha256 });
    assert.equal(result.ok, false);
    assert.match(result.error, /Could not download it: .*EISDIR/);
  });

  await test("a download to a writable path still succeeds", async () => {
    const target = path.join(dir, "ok", "file.bin");
    const result = await downloadToFile("https://example.test/file.bin", target, { bytes: bytes.length, sha256 });
    assert.deepEqual(result, { ok: true, sha256, bytes: bytes.length });
    assert.equal(fs.readFileSync(target).length, bytes.length);
  });
} finally {
  globalThis.fetch = realFetch;
  fs.rmSync(dir, { recursive: true, force: true });
}

console.log(`${passed} addon download checks passed`);
