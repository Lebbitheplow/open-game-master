// What the lobby reads out of the app's share status: a room code the table
// registry refused (another device claimed it first) is flagged only while
// the world is actually shared, and apps that do not report it flag nothing;
// and an invite shows only what leads to the table right now, so a world
// that is not online never holds out a code nobody can use.
import assert from "node:assert/strict";
import { inviteReach, roomCodeRefused } from "../src/lib/shell-host.ts";

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
}

const running = { supported: true, state: "running", url: "https://x.example", mode: "named", error: "", lanUrl: "" };

test("a refused code is flagged while the world is shared", () => {
  assert.equal(roomCodeRefused({ ...running, refusedCodes: ["ABCD2345"] }, "abcd2345 "), true);
  assert.equal(roomCodeRefused({ ...running, refusedCodes: ["ABCD2345"] }, "EFGH6789"), false);
});

test("an app that reports nothing, or a plain browser, flags nothing", () => {
  assert.equal(roomCodeRefused(running, "ABCD2345"), false);
  assert.equal(roomCodeRefused(null, "ABCD2345"), false);
  assert.equal(roomCodeRefused({ ...running, refusedCodes: "ABCD2345" }, "ABCD2345"), false);
});

test("a stopped share or a remote server's pages flag nothing", () => {
  assert.equal(roomCodeRefused({ ...running, state: "stopped", refusedCodes: ["ABCD2345"] }, "ABCD2345"), false);
  assert.equal(roomCodeRefused({ ...running, supported: false, refusedCodes: ["ABCD2345"] }, "ABCD2345"), false);
});

test("the app's own world reaches nowhere until it is shared", () => {
  assert.equal(inviteReach({ ...running, state: "stopped", url: "" }), "nowhere");
  assert.equal(inviteReach({ ...running, state: "starting", url: "" }), "nowhere");
  assert.equal(inviteReach({ ...running, state: "error", url: "", error: "The share tunnel closed unexpectedly." }), "nowhere");
});

test("shared online it reaches anywhere, on its Wi-Fi alone only the same room", () => {
  assert.equal(inviteReach(running), "anywhere");
  assert.equal(inviteReach({ ...running, lanUrl: "http://192.168.1.20:3210" }), "anywhere");
  assert.equal(inviteReach({ ...running, state: "stopped", url: "", lanUrl: "http://192.168.1.20:3210" }), "wifi");
});

test("a server someone runs, a remote table's pages and a plain browser keep their own address", () => {
  assert.equal(inviteReach(null), "server");
  assert.equal(inviteReach({ ...running, supported: false, state: "stopped", url: "" }), "server");
});

console.log(`shell share: ${passed} tests passed`);
