// Who is signed in, told apart from "the server did not say" (audit F1).
// /api/auth/me always answers 200 with the account or `user: null`, so a
// dropped connection or a proxy's 502 is not a visitor: read as one, a reload
// while the server restarted drew the sign-in door, "Admins only." or "Log in
// to manage your account" to somebody who was signed in all along.
import assert from "node:assert/strict";
import fs from "node:fs";
import { register } from "node:module";

register("./lib/register-alias.mjs", import.meta.url);

const { loadMe } = await import("../src/lib/load-me.ts");

const original = globalThis.fetch;
try {
  // The route's two real answers.
  globalThis.fetch = async (url) => {
    assert.equal(url, "/api/auth/me");
    return Response.json({ user: { id: "u1", username: "aria", isAdmin: true } });
  };
  assert.deepEqual(await loadMe(), { user: { id: "u1", username: "aria", isAdmin: true } }, "a signed-in account");
  globalThis.fetch = async () => Response.json({ user: null });
  assert.deepEqual(await loadMe(), { user: null }, "a visitor: the route said so");

  // Everything else is unknown, never "signed out".
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  assert.deepEqual(await loadMe(), { error: "network" }, "no answer at all");
  for (const status of [500, 502, 503, 504, 429]) {
    globalThis.fetch = async () => new Response("<html>Bad gateway</html>", { status });
    assert.deepEqual(await loadMe(), { error: "server" }, `a ${status} is not a visitor`);
  }
  globalThis.fetch = async () => new Response("<html>Sign in to the proxy</html>");
  assert.deepEqual(await loadMe(), { error: "server" }, "a 200 that is not the route's JSON");
  globalThis.fetch = async () => Response.json({ error: "starting" });
  assert.deepEqual(await loadMe(), { error: "server" }, "a 200 that names no user either way");
} finally {
  globalThis.fetch = original;
}

// The four pages that gate on the account ask through loadMe, so none of them
// can read a failure as "nobody is signed in" again.
for (const page of ["src/app/page.tsx", "src/app/admin/page.tsx", "src/app/setup/page.tsx", "src/app/settings/page.tsx"]) {
  const source = fs.readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
  assert.match(source, /\b(?:loadMe|useMe)\b/, `${page} asks who is signed in through loadMe`);
  assert.ok(!source.includes('fetch("/api/auth/me")'), `${page} reads /api/auth/me itself`);
  assert.ok(source.includes("MeLoadProblem"), `${page} says the server did not answer, with Try again`);
}

console.log("load-me: ok");
