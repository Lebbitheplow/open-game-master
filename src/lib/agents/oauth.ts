// OAuth sign-in for the MCP endpoint: the registered apps, the sign-ins
// waiting for a player's approval, and the tokens. The rules are in
// oauth-logic.ts; this file keeps the state.
//
// Every approval makes an ordinary connection grant (grants.ts), named for
// the app, with the scopes and campaign the player picked. Settings >
// Connected agents lists and revokes it like any other, and every token
// lookup goes through the grant, so revoking it, its expiry, a password
// change or an account deletion ends the app's access at once.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { getDatabase } from "@/lib/db/core";
import type { User } from "@/lib/db/users";
import { getCampaignForUser } from "@/lib/db/campaigns";
import {
  createConnectionGrant,
  hashGrantToken,
  liveConnectionGrant,
  revokeConnectionGrant,
  type AgentScope,
  type ConnectionGrant,
} from "@/lib/agents/grants";
import {
  ACCESS_TOKEN_TTL_MS,
  AUTHORIZATION_CODE_TTL_MS,
  AUTHORIZE_REQUEST_TTL_MS,
  OAUTH_ACCESS_PREFIX,
  OAUTH_CLIENT_PREFIX,
  OAUTH_CODE_PREFIX,
  OAUTH_REFRESH_PREFIX,
  approvedScopes,
  initialTickedScopes,
  parseScopeParam,
  redirectWith,
  resourceMatches,
  scopeString,
  verifyPkce,
  type AuthorizeParams,
  type ClientRegistration,
  type OAuthError,
} from "@/lib/agents/oauth-logic";

// Registration is open, as the MCP spec expects, so anyone can add a row.
// The table is held to this many: past it the oldest app that never signed
// anyone in goes first, and apps unused for a month with no connection are
// dropped whenever another registers.
const MAX_CLIENTS = 500;
const IDLE_CLIENT_MS = 30 * 86_400_000;
// Registrations one address may make in an hour. The cap above alone let
// one caller register 500 apps in a burst and push out every app still
// waiting on a player's approval, so a sign-in in progress failed with
// "no longer registered". Generous, since a cloud assistant registers from
// a few shared addresses for all of its users.
const REGISTRATIONS_PER_ADDRESS_HOUR = 60;
const REGISTRATION_WINDOW_MS = 60 * 60_000;
const MAX_REGISTRATION_ADDRESSES = 10_000;
// Sign-ins waiting in memory, and codes not yet traded. A restart forgets
// them, which costs a player one more click on Connect.
const MAX_PENDING = 1000;

export type OAuthClient = {
  id: string;
  name: string;
  redirectUris: string[];
  confidential: boolean;
};

type ClientRow = {
  id: string;
  name: string;
  redirect_uris_json: string;
  secret_hash: string | null;
  created_at: string;
  last_used_at: string | null;
};

function mapClient(row: ClientRow): OAuthClient {
  let uris: string[] = [];
  try {
    const parsed = JSON.parse(row.redirect_uris_json);
    uris = Array.isArray(parsed) ? parsed.filter((uri): uri is string => typeof uri === "string") : [];
  } catch {
    uris = [];
  }
  return { id: row.id, name: row.name, redirectUris: uris, confidential: row.secret_hash !== null };
}

function clientRow(clientId: string | null | undefined): ClientRow | null {
  if (typeof clientId !== "string" || !clientId.startsWith(OAUTH_CLIENT_PREFIX) || clientId.length > 100) return null;
  return (getDatabase().prepare(`SELECT * FROM agent_oauth_clients WHERE id = ?`).get(clientId) as ClientRow | undefined) ?? null;
}

export function getOAuthClient(clientId: string | null | undefined): OAuthClient | null {
  const row = clientRow(clientId);
  return row ? mapClient(row) : null;
}

function pruneClients(now: number) {
  const db = getDatabase();
  const idle = new Date(now - IDLE_CLIENT_MS).toISOString();
  const stamp = new Date(now).toISOString();
  // A client is held by a connection only while that connection is live: a
  // revoked or expired one keeps its row in Settings' history but should
  // not keep the app registered for good.
  const held = `SELECT o.client_id FROM agent_oauth_grants o JOIN agent_grants g ON g.id = o.grant_id
                WHERE g.revoked_at IS NULL AND g.expires_at > ?`;
  db.prepare(
    `DELETE FROM agent_oauth_clients
     WHERE COALESCE(last_used_at, created_at) < ?
       AND id NOT IN (${held})`,
  ).run(idle, stamp);
  const count = (db.prepare(`SELECT COUNT(*) AS n FROM agent_oauth_clients`).get() as { n: number }).n;
  if (count >= MAX_CLIENTS) {
    db.prepare(
      `DELETE FROM agent_oauth_clients WHERE id IN (
         SELECT id FROM agent_oauth_clients
         WHERE id NOT IN (${held})
         ORDER BY COALESCE(last_used_at, created_at) LIMIT ?
       )`,
    ).run(stamp, count - MAX_CLIENTS + 1);
  }
  db.prepare(`DELETE FROM agent_oauth_tokens WHERE expires_at < ?`).run(stamp);
}

// RFC 7591: an app registers itself and gets its id (and a secret, if it
// asked to prove itself with one). The secret is shown once, like a token.
export function registerOAuthClient(
  registration: ClientRegistration,
  now = Date.now(),
): { client: OAuthClient; secret: string | null; issuedAt: number } | OAuthError {
  pruneClients(now);
  const count = (getDatabase().prepare(`SELECT COUNT(*) AS n FROM agent_oauth_clients`).get() as { n: number }).n;
  if (count >= MAX_CLIENTS) {
    return { error: "temporarily_unavailable", error_description: "This server has too many apps registered. Try again later." };
  }
  const id = `${OAUTH_CLIENT_PREFIX}${randomBytes(16).toString("base64url")}`;
  const secret = registration.confidential ? randomBytes(32).toString("base64url") : null;
  getDatabase()
    .prepare(
      `INSERT INTO agent_oauth_clients (id, name, redirect_uris_json, secret_hash, created_at) VALUES (?, ?, ?, ?, ?)`,
    )
    .run(id, registration.name, JSON.stringify(registration.redirectUris), secret ? hashGrantToken(secret) : null, new Date(now).toISOString());
  return {
    client: { id, name: registration.name, redirectUris: registration.redirectUris, confidential: secret !== null },
    secret,
    issuedAt: Math.floor(now / 1000),
  };
}

// Whether the caller at the token or revocation endpoint is the app it
// names: a confidential app shows its secret, a public one shows none.
export function authenticateOAuthClient(clientId: string | null, secret: string | null): OAuthClient | null {
  const row = clientRow(clientId);
  if (!row) return null;
  if (row.secret_hash === null) {
    return secret ? null : mapClient(row);
  }
  if (!secret) return null;
  const given = Buffer.from(hashGrantToken(secret));
  const kept = Buffer.from(row.secret_hash);
  return given.length === kept.length && timingSafeEqual(given, kept) ? mapClient(row) : null;
}

type PendingRequest = AuthorizeParams & { clientName: string; expiresAt: number };
type PendingCode = {
  grantId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  resource: string | null;
  expiresAt: number;
  used: boolean;
};

declare global {
  var __odmOAuthRequests: Map<string, PendingRequest> | undefined;
  var __odmOAuthCodes: Map<string, PendingCode> | undefined;
  var __odmOAuthRegistrations: Map<string, number[]> | undefined;
}

// Whether this address may register another app now, counting it if so.
// "local" is every caller on a server that trusts no proxy header
// (login-throttle.ts clientIp): one bucket for everyone there would let one
// caller lock all others out, so it is not counted, as the login throttle
// does; the cap on registered apps still holds.
export function registrationAllowed(address: string, now = Date.now()): boolean {
  if (address === "local") return true;
  globalThis.__odmOAuthRegistrations ??= new Map();
  const seen = globalThis.__odmOAuthRegistrations;
  const recent = (seen.get(address) ?? []).filter((at) => now - at < REGISTRATION_WINDOW_MS);
  if (recent.length >= REGISTRATIONS_PER_ADDRESS_HOUR) {
    seen.set(address, recent);
    return false;
  }
  recent.push(now);
  seen.delete(address);
  seen.set(address, recent);
  // Oldest address first, so a spray of made-up addresses cannot grow this.
  while (seen.size > MAX_REGISTRATION_ADDRESSES) {
    const first = seen.keys().next().value;
    if (first === undefined) break;
    seen.delete(first);
  }
  return true;
}

function pendingRequests(): Map<string, PendingRequest> {
  globalThis.__odmOAuthRequests ??= new Map();
  return globalThis.__odmOAuthRequests;
}

function pendingCodes(): Map<string, PendingCode> {
  globalThis.__odmOAuthCodes ??= new Map();
  return globalThis.__odmOAuthCodes;
}

function trim<T extends { expiresAt: number }>(map: Map<string, T>, now: number) {
  for (const [key, value] of map) {
    if (value.expiresAt <= now) map.delete(key);
  }
  // Oldest first: a flood of sign-ins pushes out the earliest, never fills
  // memory.
  while (map.size >= MAX_PENDING) {
    const first = map.keys().next().value;
    if (first === undefined) break;
    map.delete(first);
  }
}

// A checked authorize request, held while the player signs in and decides.
// The approval page is reached by this id alone, so its address stays short
// enough to survive a Discord sign-in on the way.
export function startAuthorization(params: AuthorizeParams, client: OAuthClient, now = Date.now()): string {
  const requests = pendingRequests();
  trim(requests, now);
  const id = randomBytes(18).toString("base64url");
  requests.set(id, { ...params, clientName: client.name, expiresAt: now + AUTHORIZE_REQUEST_TTL_MS });
  return id;
}

export type AuthorizationView = {
  clientName: string;
  redirectHost: string;
  scopes: AgentScope[];
  // The ones the page ticks to start with (initialTickedScopes).
  ticked: AgentScope[];
  expiresAt: number;
};

// What the approval page shows: the app's own name, and the host it returns
// to, which it cannot dress up.
export function authorizationView(requestId: string, now = Date.now()): AuthorizationView | null {
  const request = pendingRequests().get(requestId);
  if (!request || request.expiresAt <= now) return null;
  return {
    clientName: request.clientName,
    redirectHost: new URL(request.redirectUri).host,
    scopes: request.scopes,
    ticked: initialTickedScopes(request.scopes),
    expiresAt: request.expiresAt,
  };
}

export type Decision = { approve: false } | { approve: true; scopes: string[]; campaignId: string | null };

// The player's answer. Approving makes the connection grant, retiring any
// earlier one the same app holds for this player (connecting an app again
// replaces it rather than filling Settings), and sends the app a code.
export function decideAuthorization(
  user: User,
  requestId: string,
  decision: Decision,
  issuer: string,
  now = Date.now(),
): { redirect: string } | { error: string; status: number } {
  const requests = pendingRequests();
  const request = requests.get(requestId);
  if (!request || request.expiresAt <= now) {
    return { error: "This sign-in has expired. Start it again from the app.", status: 404 };
  }
  const client = getOAuthClient(request.clientId);
  if (!client) {
    requests.delete(requestId);
    return { error: "This app is no longer registered here. Add the server to it again.", status: 404 };
  }
  if (!decision.approve) {
    requests.delete(requestId);
    return {
      redirect: redirectWith(request.redirectUri, {
        error: "access_denied",
        error_description: "The player declined.",
        state: request.state,
        iss: issuer,
      }),
    };
  }
  if (user.mustChangePassword) {
    return { error: "Set a new password to continue.", status: 403 };
  }
  const scopes = approvedScopes(request.scopes, decision.scopes);
  if (!scopes) {
    return { error: "Tick at least one thing the app may do.", status: 400 };
  }
  if (decision.campaignId && !getCampaignForUser(decision.campaignId, user.id)) {
    return { error: "Campaign not found.", status: 404 };
  }
  const db = getDatabase();
  const earlier = db
    .prepare(`SELECT grant_id AS grantId FROM agent_oauth_grants WHERE client_id = ? AND user_id = ?`)
    .all(client.id, user.id) as Array<{ grantId: string }>;
  for (const row of earlier) {
    revokeConnectionGrant(user.id, row.grantId);
    db.prepare(`DELETE FROM agent_oauth_grants WHERE grant_id = ?`).run(row.grantId);
  }
  const created = createConnectionGrant({
    userId: user.id,
    name: client.name,
    scopes,
    campaignId: decision.campaignId,
    oauth: true,
  });
  if ("error" in created) {
    return { error: created.error, status: 409 };
  }
  db.prepare(`INSERT INTO agent_oauth_grants (grant_id, client_id, user_id) VALUES (?, ?, ?)`).run(created.grant.id, client.id, user.id);
  db.prepare(`UPDATE agent_oauth_clients SET last_used_at = ? WHERE id = ?`).run(new Date(now).toISOString(), client.id);
  requests.delete(requestId);
  const codes = pendingCodes();
  trim(codes, now);
  const code = `${OAUTH_CODE_PREFIX}${randomBytes(32).toString("base64url")}`;
  codes.set(hashGrantToken(code), {
    grantId: created.grant.id,
    clientId: client.id,
    redirectUri: request.redirectUri,
    codeChallenge: request.codeChallenge,
    resource: request.resource,
    expiresAt: now + AUTHORIZATION_CODE_TTL_MS,
    used: false,
  });
  return { redirect: redirectWith(request.redirectUri, { code, state: request.state, iss: issuer }) };
}

export type TokenResponse = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
  scope: string;
};

export type TokenFailure = OAuthError & { status: number };

function failure(status: number, error: string, description: string): TokenFailure {
  return { status, error, error_description: description };
}

function issueTokens(grant: ConnectionGrant, now: number): TokenResponse {
  const access = `${OAUTH_ACCESS_PREFIX}${randomBytes(32).toString("base64url")}`;
  const refresh = `${OAUTH_REFRESH_PREFIX}${randomBytes(32).toString("base64url")}`;
  const insert = getDatabase().prepare(
    `INSERT INTO agent_oauth_tokens (token_hash, kind, grant_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)`,
  );
  const created = new Date(now).toISOString();
  const accessExpiry = Math.min(now + ACCESS_TOKEN_TTL_MS, Date.parse(grant.expiresAt));
  insert.run(hashGrantToken(access), "access", grant.id, new Date(accessExpiry).toISOString(), created);
  // A refresh token lasts as long as the grant: when the grant ends, the
  // app signs in again and the player approves it again.
  insert.run(hashGrantToken(refresh), "refresh", grant.id, grant.expiresAt, created);
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: Math.max(1, Math.floor((accessExpiry - now) / 1000)),
    refresh_token: refresh,
    scope: scopeString(grant.scopes),
  };
}

function grantClient(grantId: string): string | null {
  const row = getDatabase().prepare(`SELECT client_id AS clientId FROM agent_oauth_grants WHERE grant_id = ?`).get(grantId) as
    | { clientId: string }
    | undefined;
  return row?.clientId ?? null;
}

// grant_type=authorization_code: the code the approval sent, proven with
// the PKCE verifier only the app that started the sign-in holds.
export function exchangeAuthorizationCode(
  client: OAuthClient,
  form: URLSearchParams,
  origin: string,
  now = Date.now(),
): TokenResponse | TokenFailure {
  const code = form.get("code") ?? "";
  const codes = pendingCodes();
  const key = hashGrantToken(code);
  const pending = code.startsWith(OAUTH_CODE_PREFIX) ? codes.get(key) : undefined;
  if (!pending || pending.expiresAt <= now) {
    return failure(400, "invalid_grant", "The code is unknown or has expired.");
  }
  if (pending.used) {
    // A code traded twice was seen by someone else: the connection it made
    // ends (RFC 6749 4.1.2).
    codes.delete(key);
    const grant = liveConnectionGrant(pending.grantId);
    if (grant) revokeConnectionGrant(grant.userId, grant.id);
    return failure(400, "invalid_grant", "The code was already used.");
  }
  if (pending.clientId !== client.id) {
    return failure(400, "invalid_grant", "The code was issued to another app.");
  }
  if ((form.get("redirect_uri") ?? pending.redirectUri) !== pending.redirectUri) {
    return failure(400, "invalid_grant", "redirect_uri does not match the sign-in.");
  }
  if (!verifyPkce(form.get("code_verifier"), pending.codeChallenge)) {
    return failure(400, "invalid_grant", "The code_verifier does not match the code_challenge.");
  }
  const resource = form.get("resource");
  if (!resourceMatches(resource, origin) || (resource && pending.resource && resource.replace(/\/+$/, "") !== pending.resource.replace(/\/+$/, ""))) {
    return failure(400, "invalid_target", "Tokens here are only for this server's MCP endpoint.");
  }
  pending.used = true;
  const grant = liveConnectionGrant(pending.grantId);
  if (!grant) {
    return failure(400, "invalid_grant", "The connection was revoked.");
  }
  return issueTokens(grant, now);
}

// grant_type=refresh_token: a new pair for the old refresh token, which is
// spent (OAuth 2.1 rotation for public clients). The grant may only narrow.
export function refreshOAuthTokens(client: OAuthClient, form: URLSearchParams, now = Date.now()): TokenResponse | TokenFailure {
  const token = form.get("refresh_token") ?? "";
  if (!token.startsWith(OAUTH_REFRESH_PREFIX) || token.length > 200) {
    return failure(400, "invalid_grant", "The refresh token is unknown or has expired.");
  }
  const db = getDatabase();
  const row = db
    .prepare(
      `SELECT grant_id AS grantId, spent_at AS spentAt FROM agent_oauth_tokens WHERE token_hash = ? AND kind = 'refresh' AND expires_at > ?`,
    )
    .get(hashGrantToken(token), new Date(now).toISOString()) as { grantId: string; spentAt: string | null } | undefined;
  if (!row || grantClient(row.grantId) !== client.id) {
    return failure(400, "invalid_grant", "The refresh token is unknown or has expired.");
  }
  if (row.spentAt) {
    // Rotation is how a stolen refresh token shows itself: the app and the
    // thief each hold a copy, and whichever spends it second shows one
    // already traded. The connection ends for both, and the player approves
    // the app again (OAuth 2.1 4.3.1). Without this the thief who refreshed
    // first kept the connection and the app was only told to sign in again.
    const spentGrant = liveConnectionGrant(row.grantId);
    if (spentGrant) revokeConnectionGrant(spentGrant.userId, spentGrant.id);
    return failure(400, "invalid_grant", "The refresh token was already used. Sign in again.");
  }
  const grant = liveConnectionGrant(row.grantId);
  if (!grant) {
    return failure(400, "invalid_grant", "The connection was revoked or has expired. Sign in again.");
  }
  const asked = form.get("scope");
  if (asked) {
    const scopes = parseScopeParam(asked);
    if ("error" in scopes || !scopes.every((scope) => grant.scopes.includes(scope))) {
      return failure(400, "invalid_scope", "A refresh cannot add to what the player approved.");
    }
  }
  db.prepare(`UPDATE agent_oauth_tokens SET spent_at = ? WHERE token_hash = ?`).run(new Date(now).toISOString(), hashGrantToken(token));
  db.prepare(`UPDATE agent_oauth_clients SET last_used_at = ? WHERE id = ?`).run(new Date(now).toISOString(), client.id);
  return issueTokens(grant, now);
}

// RFC 7009: an app signing out revokes the whole connection, as the
// player's own Revoke in Settings does. A token that is not this app's is
// left alone, and the answer is the same either way.
export function revokeOAuthToken(client: OAuthClient, token: string) {
  if (token.length > 200 || !(token.startsWith(OAUTH_ACCESS_PREFIX) || token.startsWith(OAUTH_REFRESH_PREFIX))) return;
  const row = getDatabase().prepare(`SELECT grant_id AS grantId FROM agent_oauth_tokens WHERE token_hash = ?`).get(hashGrantToken(token)) as
    | { grantId: string }
    | undefined;
  if (!row || grantClient(row.grantId) !== client.id) return;
  const grant = liveConnectionGrant(row.grantId);
  if (grant) revokeConnectionGrant(grant.userId, grant.id);
  getDatabase().prepare(`DELETE FROM agent_oauth_tokens WHERE grant_id = ?`).run(row.grantId);
}
