// OAuth sign-in for the MCP endpoint (src/lib/agents/oauth.ts): an app such
// as a Claude custom connector, given only the server's MCP address, finds
// where to sign in from the 401, registers, sends the player to approve it,
// and gets tokens that act as an ordinary connection grant: the scopes and
// campaign the player picked, revoked from Settings like any other, and
// ended by a password change. These tests drive the real routes in order,
// the way a client does, and hold the rules that keep the doors shut:
// PKCE, exact redirect addresses, one-use codes, rotating refresh tokens,
// and a fixed connection token that still works unchanged.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { register } from "node:module";
import { removeTempDir } from "./lib/remove-temp-dir.mjs";

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "odm-agent-oauth-"));
process.env.SQLITE_DB_PATH = path.join(dir, "test.sqlite");
process.env.DB_ENCRYPTION_KEY = randomBytes(32).toString("hex");
process.env.APP_PUBLIC_URL = "https://ogm.example";
process.chdir(dir);
register("./lib/register-routes.mjs", import.meta.url);

const { getDatabase } = await import("../src/lib/db/core.ts");
const { createUser } = await import("../src/lib/db/users.ts");
const { createCampaign } = await import("../src/lib/db/campaigns.ts");
const { mintSession } = await import("../src/lib/auth.ts");
const grants = await import("../src/lib/agents/grants.ts");
const logic = await import("../src/lib/agents/oauth-logic.ts");
const { handleMcpRequest } = await import("../src/lib/agents/mcp-server.ts");
const resourceRoute = await import("../src/app/.well-known/oauth-protected-resource/api/mcp/route.ts");
const bareResourceRoute = await import("../src/app/.well-known/oauth-protected-resource/route.ts");
const serverRoute = await import("../src/app/.well-known/oauth-authorization-server/route.ts");
const registerRoute = await import("../src/app/api/oauth/register/route.ts");
const authorizeRoute = await import("../src/app/api/oauth/authorize/route.ts");
const requestRoute = await import("../src/app/api/oauth/requests/[requestId]/route.ts");
const tokenRoute = await import("../src/app/api/oauth/token/route.ts");
const revokeRoute = await import("../src/app/api/oauth/revoke/route.ts");
const oauth = await import("../src/lib/agents/oauth.ts");

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

const ORIGIN = "https://ogm.example";
const CALLBACK = "https://claude.ai/api/mcp/auth_callback";
const player = createUser("oauth-player", "not-a-password");
const campaign = createCampaign(player.id, {
  title: "The Salt Road",
  description: "",
  theme: "",
  maxPlayers: 4,
  startingLevel: 1,
  difficulty: "normal",
});

function signIn(user) {
  globalThis.__odmTestToken = mintSession(user.id).token;
}

function pkce() {
  const verifier = randomBytes(48).toString("base64url");
  return { verifier, challenge: createHash("sha256").update(verifier).digest("base64url") };
}

async function registerClient(body = {}) {
  const response = await registerRoute.POST(
    new Request(`${ORIGIN}/api/oauth/register`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none", ...body }),
    }),
  );
  return { status: response.status, body: await response.json() };
}

function authorize(query) {
  const url = new URL(`${ORIGIN}/api/oauth/authorize`);
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  return authorizeRoute.GET(new Request(url));
}

async function startSignIn(clientId, extra = {}) {
  const { verifier, challenge } = pkce();
  const response = authorize({
    response_type: "code",
    client_id: clientId,
    redirect_uri: CALLBACK,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "s-123",
    scope: "read play",
    resource: `${ORIGIN}/api/mcp`,
    ...extra,
  });
  assert.equal(response.status, 302);
  const location = response.headers.get("location");
  assert.match(location, /^\/connect-agent\/[A-Za-z0-9_-]+$/);
  return { requestId: location.split("/").pop(), verifier };
}

async function decide(requestId, body, headers = {}) {
  const response = await requestRoute.POST(
    new Request(`${ORIGIN}/api/oauth/requests/${requestId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ requestId }) },
  );
  return { status: response.status, body: await response.json() };
}

async function token(form, headers = {}) {
  const response = await tokenRoute.POST(
    new Request(`${ORIGIN}/api/oauth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
      body: new URLSearchParams(form).toString(),
    }),
  );
  return { status: response.status, body: await response.json(), headers: response.headers };
}

function mcp(bearer, body = { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "MCP-Protocol-Version": "2025-06-18" };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  return handleMcpRequest(new Request(`${ORIGIN}/api/mcp`, { method: "POST", headers, body: JSON.stringify(body) }));
}

async function signedInGrant(clientId, approve = { approve: true, scopes: ["read", "play"], campaignId: campaign.id }) {
  const { requestId, verifier } = await startSignIn(clientId);
  signIn(player);
  const answer = await decide(requestId, approve);
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  const back = new URL(answer.body.redirect);
  const code = back.searchParams.get("code");
  return { code, verifier, back };
}

try {
  await test("the scopes OAuth offers are the connection scopes", () => {
    assert.deepEqual([...logic.OAUTH_SCOPES], [...grants.AGENT_SCOPES]);
  });

  await test("redirect addresses are https, or http to this machine, with no fragment or password", () => {
    for (const ok of [CALLBACK, "http://127.0.0.1:33418/callback", "http://localhost:6274/cb"]) assert.ok(logic.validRedirectUri(ok), ok);
    for (const bad of ["http://evil.example/cb", "https://claude.ai/cb#x", "https://u:p@claude.ai/cb", "javascript:alert(1)", "claude://cb", ""]) {
      assert.ok(!logic.validRedirectUri(bad), bad);
    }
  });

  await test("scopes default to read and play, and an unknown scope is refused rather than dropped", () => {
    assert.deepEqual(logic.parseScopeParam(""), ["read", "play"]);
    assert.deepEqual(logic.parseScopeParam("read  dm read"), ["read", "dm"]);
    assert.equal(logic.parseScopeParam("read admin").error, "invalid_scope");
  });

  await test("PKCE takes only the verifier whose S256 hash is the challenge", () => {
    const { verifier, challenge } = pkce();
    assert.ok(logic.verifyPkce(verifier, challenge));
    assert.ok(!logic.verifyPkce(`${verifier}x`, challenge));
    assert.ok(!logic.verifyPkce("short", logic.pkceChallenge("short")));
  });

  await test("an app finds where to sign in from the endpoint's 401 alone", async () => {
    const missing = await mcp(null);
    assert.equal(missing.status, 401);
    const challenge = missing.headers.get("www-authenticate");
    assert.match(challenge, /resource_metadata="https:\/\/ogm\.example\/\.well-known\/oauth-protected-resource\/api\/mcp"/);
    const wrong = await mcp("odmo_not-a-token");
    assert.match(wrong.headers.get("www-authenticate"), /error="invalid_token".*resource_metadata=/);

    const resource = await resourceRoute.GET(new Request(`${ORIGIN}/.well-known/oauth-protected-resource/api/mcp`)).json();
    assert.equal(resource.resource, `${ORIGIN}/api/mcp`);
    assert.deepEqual(resource.authorization_servers, [ORIGIN]);
    assert.deepEqual(await bareResourceRoute.GET(new Request(`${ORIGIN}/.well-known/oauth-protected-resource`)).json(), resource);

    const server = await serverRoute.GET(new Request(`${ORIGIN}/.well-known/oauth-authorization-server`)).json();
    assert.equal(server.issuer, ORIGIN);
    assert.equal(server.registration_endpoint, `${ORIGIN}/api/oauth/register`);
    assert.deepEqual(server.code_challenge_methods_supported, ["S256"]);
    // Every redirect carries iss (RFC 9207), and the metadata says so.
    assert.equal(server.authorization_response_iss_parameter_supported, true);
  });

  await test("registration takes https callbacks and refuses anything else", async () => {
    const good = await registerClient();
    assert.equal(good.status, 201);
    assert.match(good.body.client_id, /^odmclient_/);
    assert.equal(good.body.token_endpoint_auth_method, "none");
    assert.equal(good.body.client_secret, undefined);
    const bad = await registerClient({ redirect_uris: ["http://evil.example/cb"] });
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error, "invalid_redirect_uri");
  });

  await test("a bad client or redirect address is shown in words, never redirected", async () => {
    const { body } = await registerClient();
    const unknown = authorize({ response_type: "code", client_id: "odmclient_nope", redirect_uri: CALLBACK });
    assert.equal(unknown.status, 400);
    assert.equal(unknown.headers.get("location"), null);
    const elsewhere = authorize({ response_type: "code", client_id: body.client_id, redirect_uri: "https://evil.example/cb" });
    assert.equal(elsewhere.status, 400);
    assert.equal(elsewhere.headers.get("location"), null);
  });

  await test("a sign-in without PKCE, or for another server, goes back to the app as an error", async () => {
    const { body } = await registerClient();
    const noPkce = authorize({ response_type: "code", client_id: body.client_id, redirect_uri: CALLBACK, state: "abc" });
    const back = new URL(noPkce.headers.get("location"));
    assert.equal(back.origin + back.pathname, CALLBACK);
    assert.equal(back.searchParams.get("error"), "invalid_request");
    assert.equal(back.searchParams.get("state"), "abc");
    const { challenge } = pkce();
    const other = authorize({
      response_type: "code",
      client_id: body.client_id,
      redirect_uri: CALLBACK,
      code_challenge: challenge,
      code_challenge_method: "S256",
      resource: "https://other.example/api/mcp",
    });
    assert.equal(new URL(other.headers.get("location")).searchParams.get("error"), "invalid_target");
  });

  await test("the approval page shows the app, where it returns, and what it asked for, to a signed-in player", async () => {
    const { body } = await registerClient();
    const { requestId } = await startSignIn(body.client_id);
    globalThis.__odmTestToken = undefined;
    const anonymous = await requestRoute.GET(new Request(`${ORIGIN}/x`), { params: Promise.resolve({ requestId }) });
    assert.equal(anonymous.status, 401);
    signIn(player);
    const view = await (await requestRoute.GET(new Request(`${ORIGIN}/x`), { params: Promise.resolve({ requestId }) })).json();
    assert.equal(view.request.clientName, "Claude");
    assert.equal(view.request.redirectHost, "claude.ai");
    assert.deepEqual(view.request.scopes, ["read", "play"]);
    assert.deepEqual(view.request.ticked, ["read", "play"]);
  });

  await test("an app that asks for every scope starts with only read and play ticked", async () => {
    // An MCP client with no scope in the 401 asks for all of scopes_supported;
    // Game Master powers must not ride along on one click of Approve.
    const { body } = await registerClient();
    const { requestId } = await startSignIn(body.client_id, { scope: "read play characters campaigns dm" });
    signIn(player);
    const view = await (await requestRoute.GET(new Request(`${ORIGIN}/x`), { params: Promise.resolve({ requestId }) })).json();
    assert.deepEqual(view.request.scopes, ["read", "play", "characters", "campaigns", "dm"]);
    assert.deepEqual(view.request.ticked, ["read", "play"]);
    assert.deepEqual(logic.initialTickedScopes(["dm", "campaigns"]), ["dm", "campaigns"]);
    assert.deepEqual(logic.initialTickedScopes(["play", "dm"]), ["play"]);
  });

  await test("an answer from another site's page is refused", async () => {
    const { body } = await registerClient();
    const { requestId } = await startSignIn(body.client_id);
    signIn(player);
    const forged = await decide(requestId, { approve: true, scopes: ["read"] }, { Origin: "https://evil.example" });
    assert.equal(forged.status, 403);
    const asForm = await requestRoute.POST(
      new Request(`${ORIGIN}/x`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "approve=true" }),
      { params: Promise.resolve({ requestId }) },
    );
    assert.equal(asForm.status, 403);
  });

  await test("declining sends the app access_denied and makes no connection", async () => {
    const { body } = await registerClient();
    const { requestId } = await startSignIn(body.client_id);
    signIn(player);
    const before = grants.listConnectionGrants(player.id).length;
    const answer = await decide(requestId, { approve: false });
    const back = new URL(answer.body.redirect);
    assert.equal(back.searchParams.get("error"), "access_denied");
    assert.equal(back.searchParams.get("state"), "s-123");
    assert.equal(grants.listConnectionGrants(player.id).length, before);
  });

  let live;
  await test("approving makes a connection with the ticked scopes and campaign, and the code buys tokens that play", async () => {
    const { body } = await registerClient();
    const { code, verifier, back } = await signedInGrant(body.client_id, { approve: true, scopes: ["read", "dm"], campaignId: campaign.id });
    assert.equal(back.searchParams.get("state"), "s-123");
    assert.equal(back.searchParams.get("iss"), ORIGIN);
    const made = grants.listConnectionGrants(player.id).find((grant) => grant.name === "Claude");
    // dm was not asked for, so it cannot be approved.
    assert.deepEqual(made.scopes, ["read"]);
    assert.equal(made.campaignId, campaign.id);

    const wrongVerifier = await token({ grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: pkce().verifier, client_id: body.client_id });
    assert.equal(wrongVerifier.status, 400);
    assert.equal(wrongVerifier.body.error, "invalid_grant");

    const traded = await token({ grant_type: "authorization_code", code, redirect_uri: CALLBACK, code_verifier: verifier, client_id: body.client_id, resource: `${ORIGIN}/api/mcp` });
    assert.equal(traded.status, 200, JSON.stringify(traded.body));
    assert.equal(traded.headers.get("cache-control"), "no-store");
    assert.equal(traded.body.token_type, "Bearer");
    assert.equal(traded.body.scope, "read");
    assert.match(traded.body.access_token, /^odmo_/);
    assert.match(traded.body.refresh_token, /^odmr_/);
    assert.equal(grants.resolveConnectionGrant(traded.body.access_token)?.id, made.id);

    const listed = await mcp(traded.body.access_token);
    assert.equal(listed.status, 200);
    const text = await listed.text();
    assert.match(text, /odm_get_campaign/);
    live = { client: body.client_id, grant: made, tokens: traded.body, code, verifier };
  });

  await test("a code traded twice ends the connection it made", async () => {
    const again = await token({ grant_type: "authorization_code", code: live.code, redirect_uri: CALLBACK, code_verifier: live.verifier, client_id: live.client });
    assert.equal(again.body.error, "invalid_grant");
    assert.equal(grants.resolveConnectionGrant(live.tokens.access_token), null);
  });

  await test("a refresh token is spent once and may only narrow the scopes", async () => {
    const { code, verifier } = await signedInGrant(live.client, { approve: true, scopes: ["read", "play"], campaignId: null });
    const first = (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: live.client })).body;
    const wider = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: live.client, scope: "read play dm" });
    assert.equal(wider.body.error, "invalid_scope");
    const refreshed = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: live.client });
    assert.equal(refreshed.status, 200);
    assert.notEqual(refreshed.body.refresh_token, first.refresh_token);
    assert.ok(grants.resolveConnectionGrant(refreshed.body.access_token));
    live.tokens = refreshed.body;
  });

  await test("a spent refresh token shown again ends the connection, for the app and a thief alike", async () => {
    const { code, verifier } = await signedInGrant(live.client);
    const first = (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: live.client })).body;
    // The thief refreshes first; the app's copy is then a spent token.
    const thief = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: live.client });
    assert.equal(thief.status, 200);
    const reused = await token({ grant_type: "refresh_token", refresh_token: first.refresh_token, client_id: live.client });
    assert.equal(reused.body.error, "invalid_grant");
    assert.equal(grants.resolveConnectionGrant(thief.body.access_token), null);
    assert.equal((await token({ grant_type: "refresh_token", refresh_token: thief.body.refresh_token, client_id: live.client })).body.error, "invalid_grant");
    // The connections below start from a live one again.
    const again = await signedInGrant(live.client);
    live.tokens = (await token({ grant_type: "authorization_code", code: again.code, code_verifier: again.verifier, client_id: live.client })).body;
  });

  await test("another app cannot spend this app's refresh token", async () => {
    const stranger = (await registerClient({ client_name: "Stranger" })).body.client_id;
    const stolen = await token({ grant_type: "refresh_token", refresh_token: live.tokens.refresh_token, client_id: stranger });
    assert.equal(stolen.body.error, "invalid_grant");
  });

  await test("connecting the same app again replaces its old connection", async () => {
    const before = grants.listConnectionGrants(player.id).filter((grant) => grant.name === "Claude");
    assert.equal(before.length, 1);
    await signedInGrant(live.client);
    const after = grants.listConnectionGrants(player.id).filter((grant) => grant.name === "Claude");
    assert.equal(after.length, 1);
    assert.notEqual(after[0].id, before[0].id);
    assert.equal(grants.resolveConnectionGrant(live.tokens.access_token), null);
  });

  await test("revoking in Settings ends the access and refresh tokens at once", async () => {
    const { code, verifier } = await signedInGrant(live.client);
    const pair = (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: live.client })).body;
    const grant = grants.resolveConnectionGrant(pair.access_token);
    assert.ok(grant);
    assert.ok(grants.revokeConnectionGrant(player.id, grant.id));
    assert.equal(grants.resolveConnectionGrant(pair.access_token), null);
    assert.equal((await mcp(pair.access_token)).status, 401);
    assert.equal((await token({ grant_type: "refresh_token", refresh_token: pair.refresh_token, client_id: live.client })).body.error, "invalid_grant");
  });

  await test("an expired access token is refused while its refresh token still works", async () => {
    const { code, verifier } = await signedInGrant(live.client);
    const pair = (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: live.client })).body;
    getDatabase()
      .prepare(`UPDATE agent_oauth_tokens SET expires_at = '2000-01-01T00:00:00.000Z' WHERE kind = 'access'`)
      .run();
    assert.equal(grants.resolveConnectionGrant(pair.access_token), null);
    const refreshed = await token({ grant_type: "refresh_token", refresh_token: pair.refresh_token, client_id: live.client });
    assert.equal(refreshed.status, 200);
  });

  await test("an app that signs out through revocation ends its connection", async () => {
    const { code, verifier } = await signedInGrant(live.client);
    const pair = (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: live.client })).body;
    const response = await revokeRoute.POST(
      new Request(`${ORIGIN}/api/oauth/revoke`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: pair.refresh_token, client_id: live.client }).toString(),
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(grants.resolveConnectionGrant(pair.access_token), null);
  });

  await test("a confidential app must show its secret", async () => {
    const registered = await registerClient({ token_endpoint_auth_method: "client_secret_basic" });
    assert.ok(registered.body.client_secret);
    const { code, verifier } = await signedInGrant(registered.body.client_id);
    const bare = await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: registered.body.client_id });
    assert.equal(bare.status, 401);
    assert.equal(bare.body.error, "invalid_client");
    const basic = Buffer.from(`${registered.body.client_id}:${registered.body.client_secret}`).toString("base64");
    const shown = await token({ grant_type: "authorization_code", code, code_verifier: verifier }, { Authorization: `Basic ${basic}` });
    assert.equal(shown.status, 200, JSON.stringify(shown.body));
  });

  await test("a fixed connection token works unchanged, and an OAuth connection has none", async () => {
    const fixed = grants.createConnectionGrant({ userId: player.id, name: "Codex", scopes: ["read"], campaignId: null });
    assert.match(fixed.token, /^odm_/);
    assert.equal((await mcp(fixed.token)).status, 200);
    const viaOAuth = grants.createConnectionGrant({ userId: player.id, name: "App", scopes: ["read"], campaignId: null, oauth: true });
    assert.equal(viaOAuth.token, "");
  });

  await test("a password change ends OAuth connections like any other", async () => {
    const { code, verifier } = await signedInGrant(live.client);
    const pair = (await token({ grant_type: "authorization_code", code, code_verifier: verifier, client_id: live.client })).body;
    grants.revokeConnectionGrantsForUser(player.id);
    assert.equal(grants.resolveConnectionGrant(pair.access_token), null);
    assert.equal((await token({ grant_type: "refresh_token", refresh_token: pair.refresh_token, client_id: live.client })).body.error, "invalid_grant");
  });

  await test("one address cannot register apps in a flood", async () => {
    const from = { "X-Forwarded-For": "203.0.113.9" };
    let last;
    for (let i = 0; i < 61; i += 1) {
      last = await registerRoute.POST(
        new Request(`${ORIGIN}/api/oauth/register`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...from },
          body: JSON.stringify({ client_name: `Flood ${i}`, redirect_uris: [CALLBACK] }),
        }),
      );
    }
    assert.equal(last.status, 429);
    assert.equal((await last.json()).error, "temporarily_unavailable");
    assert.equal((await registerClient()).status, 201);
  });

  await test("an app whose connections all ended is dropped once idle", async () => {
    // Every connection live.client made was revoked by the password change.
    assert.ok(oauth.getOAuthClient(live.client));
    oauth.registerOAuthClient({ name: "Later", redirectUris: [CALLBACK], confidential: false }, Date.now() + 31 * 86_400_000);
    assert.equal(oauth.getOAuthClient(live.client), null);
  });

  console.log(`\n${passed} passed`);
} finally {
  getDatabase().close();
  removeTempDir(dir);
}
