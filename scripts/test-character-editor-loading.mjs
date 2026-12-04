import assert from "node:assert/strict";
import { register } from "node:module";
register("./lib/register-alias.mjs", import.meta.url);
const { loadCharacter } = await import("../src/app/characters/[characterId]/edit/load-character.ts");
const original = globalThis.fetch;
try {
  for (const [status, error] of [[401, "signed-out"], [403, "signed-out"], [404, "not-found"], [429, "server"], [500, "server"]]) {
    globalThis.fetch = async () => new Response("{}", { status });
    assert.deepEqual(await loadCharacter("one"), { error });
  }
  globalThis.fetch = async () => { throw new Error("offline"); };
  assert.deepEqual(await loadCharacter("one"), { error: "network" });
  globalThis.fetch = async () => new Response("bad json");
  assert.deepEqual(await loadCharacter("one"), { error: "server" });
  globalThis.fetch = async (url) => {
    assert.equal(url, "/api/characters/one%2Ftwo");
    return Response.json({ character: { name: "Hero" } });
  };
  assert.deepEqual(await loadCharacter("one/two"), { character: { name: "Hero" } });
} finally { globalThis.fetch = original; }
