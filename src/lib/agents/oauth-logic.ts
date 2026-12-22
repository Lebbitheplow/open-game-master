// OAuth sign-in for the MCP endpoint: the rules, with no database or
// network, so a test reads them directly (src/lib/agents/oauth.ts keeps the
// state).
//
// A cloud assistant (a Claude custom connector, ChatGPT's connectors) adds
// an MCP server by its address alone and signs in with OAuth 2.1 as the MCP
// authorization spec describes: it reads where to sign in from the
// endpoint's 401, registers itself, sends the player to approve it here, and
// gets tokens it refreshes on its own. Before this the only way in was the
// fixed token from Settings > Connected agents, pasted into a config file
// or a chat. What the player approves is an ordinary connection grant
// (src/lib/agents/grants.ts): the same scopes, the same one-campaign limit,
// the same row in Settings to revoke.

import { createHash, timingSafeEqual } from "node:crypto";
import type { AgentScope } from "@/lib/agents/grants";

// The connection scopes (AGENT_SCOPES in grants.ts), repeated so this module
// reads no database; scripts/test-agent-oauth.mjs holds the two lists equal.
export const OAUTH_SCOPES = ["read", "play", "characters", "campaigns", "dm"] as const satisfies readonly AgentScope[];
const AGENT_SCOPES: readonly AgentScope[] = OAUTH_SCOPES;

// An access token lives an hour, so a revoked connection or a changed
// password stops it within the hour even where the grant check were missed;
// the refresh token lives as long as the grant behind it.
export const ACCESS_TOKEN_TTL_MS = 60 * 60_000;
// The player has ten minutes to approve once the assistant sends them here,
// and the assistant a few minutes to trade the code it got back.
export const AUTHORIZE_REQUEST_TTL_MS = 10 * 60_000;
export const AUTHORIZATION_CODE_TTL_MS = 5 * 60_000;

// Tokens say what they are by their start, like a connection's "odm_".
export const OAUTH_ACCESS_PREFIX = "odmo_";
export const OAUTH_REFRESH_PREFIX = "odmr_";
export const OAUTH_CODE_PREFIX = "odmc_";
export const OAUTH_CLIENT_PREFIX = "odmclient_";

// Asked for nothing in particular, an assistant gets what a player agent
// needs at a table: read it and play at it. The player can tick more.
export const DEFAULT_OAUTH_SCOPES: AgentScope[] = ["read", "play"];

export const MCP_PATH = "/api/mcp";
const RESOURCE_METADATA_PATH = "/.well-known/oauth-protected-resource";

export function mcpResourceUrl(origin: string): string {
  return `${origin}${MCP_PATH}`;
}

// Where the endpoint's 401 points (RFC 9728, the path form the MCP spec
// asks an assistant to try first).
export function resourceMetadataUrl(origin: string): string {
  return `${origin}${RESOURCE_METADATA_PATH}${MCP_PATH}`;
}

export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResourceUrl(origin),
    authorization_servers: [origin],
    scopes_supported: [...AGENT_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Open Game Master",
  };
}

export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    registration_endpoint: `${origin}/api/oauth/register`,
    revocation_endpoint: `${origin}/api/oauth/revoke`,
    scopes_supported: [...AGENT_SCOPES],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    code_challenge_methods_supported: ["S256"],
    // Every answer to the app's redirect address carries iss (RFC 9207),
    // so an app that talks to several servers can tell which one replied
    // and is not fooled by a code from another; this says so.
    authorization_response_iss_parameter_supported: true,
  };
}

// The header on every 401 from the MCP endpoint: an assistant that knows
// nothing else about this server finds the sign-in from it.
export function bearerChallenge(origin: string, error?: "invalid_token"): string {
  const parts = ['Bearer realm="open-game-master"'];
  if (error) parts.push(`error="${error}"`);
  parts.push(`resource_metadata="${resourceMetadataUrl(origin)}"`);
  return parts.join(", ");
}

export type OAuthError = { error: string; error_description: string };

function oauthError(error: string, description: string): OAuthError {
  return { error, error_description: description };
}

// A redirect address an assistant may register: https anywhere, or plain
// http to this machine only (a desktop client listening on a loopback port,
// RFC 8252 7.3). Never a fragment or a user and password, which would ride
// along to a place the player did not see.
export function validRedirectUri(raw: string): boolean {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2000) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.hash || raw.includes("#") || url.username || url.password) return false;
  if (url.protocol === "https:") return true;
  if (url.protocol !== "http:") return false;
  return url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
}

// The scope parameter, split on spaces. Nothing asked means the default;
// a scope this server does not know is refused rather than dropped, so an
// assistant never believes it holds a power it lacks.
export function parseScopeParam(raw: string | null | undefined): AgentScope[] | OAuthError {
  const words = (raw ?? "").split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...DEFAULT_OAUTH_SCOPES];
  const unknown = words.filter((word) => !(AGENT_SCOPES as readonly string[]).includes(word));
  if (unknown.length > 0) {
    return oauthError("invalid_scope", `Unknown scope: ${unknown.join(" ").slice(0, 80)}. This server offers ${AGENT_SCOPES.join(", ")}.`);
  }
  return [...new Set(words)] as AgentScope[];
}

export function scopeString(scopes: readonly string[]): string {
  return scopes.join(" ");
}

// PKCE with S256 only (OAuth 2.1): the verifier is 43 to 128 unreserved
// characters and its SHA-256, base64url, is the challenge the request sent.
const VERIFIER = /^[A-Za-z0-9\-._~]{43,128}$/;
const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;

export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier, "ascii").digest("base64url");
}

export function verifyPkce(verifier: string | null | undefined, challenge: string): boolean {
  if (typeof verifier !== "string" || !VERIFIER.test(verifier)) return false;
  const actual = Buffer.from(pkceChallenge(verifier));
  const expected = Buffer.from(challenge);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// RFC 8707: an assistant names the server it wants a token for. A token
// here is only good at this server's MCP endpoint, so any other resource
// is refused. The bare origin is taken too, since some clients send that.
export function resourceMatches(resource: string | null | undefined, origin: string): boolean {
  if (resource === null || resource === undefined || resource === "") return true;
  const trimmed = resource.replace(/\/+$/, "");
  return trimmed === mcpResourceUrl(origin) || trimmed === origin;
}

export type ClientRegistration = {
  name: string;
  redirectUris: string[];
  // Whether the client asked to prove itself with a secret at the token
  // endpoint; a public client (an assistant's own backend that keeps no
  // secret, a desktop app) relies on PKCE alone.
  confidential: boolean;
};

const MAX_REDIRECT_URIS = 10;

// RFC 7591's registration body, read for what this server uses. Anything
// else in it is ignored, as the RFC allows.
export function parseClientRegistration(body: unknown): ClientRegistration | OAuthError {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return oauthError("invalid_client_metadata", "Send the client's metadata as a JSON object.");
  }
  const input = body as Record<string, unknown>;
  const uris = input.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS) {
    return oauthError("invalid_redirect_uri", `Register between 1 and ${MAX_REDIRECT_URIS} redirect_uris.`);
  }
  if (!uris.every((uri) => typeof uri === "string" && validRedirectUri(uri))) {
    return oauthError("invalid_redirect_uri", "Every redirect URI must be https, or http to this machine, with no fragment.");
  }
  const grantTypes = input.grant_types ?? ["authorization_code"];
  if (
    !Array.isArray(grantTypes) ||
    !grantTypes.includes("authorization_code") ||
    !grantTypes.every((type) => type === "authorization_code" || type === "refresh_token")
  ) {
    return oauthError("invalid_client_metadata", "Only the authorization_code and refresh_token grants are offered.");
  }
  const responseTypes = input.response_types ?? ["code"];
  if (!Array.isArray(responseTypes) || !responseTypes.every((type) => type === "code")) {
    return oauthError("invalid_client_metadata", "Only the code response type is offered.");
  }
  const method = input.token_endpoint_auth_method ?? "none";
  if (method !== "none" && method !== "client_secret_post" && method !== "client_secret_basic") {
    return oauthError("invalid_client_metadata", "token_endpoint_auth_method must be none, client_secret_post or client_secret_basic.");
  }
  return {
    name: clientDisplayName(input.client_name),
    redirectUris: [...new Set(uris as string[])],
    confidential: method !== "none",
  };
}

// The name the player reads on the approval page and in Settings. The
// client chose it, so it is cut to a line of plain text; the page shows the
// redirect's host beside it, which the client cannot dress up.
export function clientDisplayName(raw: unknown): string {
  const text = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  return text ? text.slice(0, 60) : "MCP client";
}

export type AuthorizeParams = {
  clientId: string;
  redirectUri: string;
  state: string | null;
  scopes: AgentScope[];
  codeChallenge: string;
  resource: string | null;
};

// What /api/oauth/authorize does with a request. Errors about the client or
// its redirect address are shown here and never sent on, since sending them
// would make this server a redirector for any address (RFC 6749 4.1.2.1);
// every other error goes back to the client's registered address.
export type AuthorizeVerdict =
  | { kind: "ok"; params: AuthorizeParams }
  | { kind: "show"; message: string }
  | { kind: "redirect"; redirectUri: string; state: string | null; error: OAuthError };

export function judgeAuthorizeRequest(
  query: URLSearchParams,
  client: { redirectUris: string[] } | null,
  origin: string,
): AuthorizeVerdict {
  const clientId = query.get("client_id") ?? "";
  if (!client) {
    return { kind: "show", message: "This app is not registered with this server. Add the server to it again." };
  }
  const requested = query.get("redirect_uri");
  let redirectUri: string;
  if (requested) {
    if (!client.redirectUris.includes(requested)) {
      return { kind: "show", message: "This app asked to return to an address it did not register." };
    }
    redirectUri = requested;
  } else if (client.redirectUris.length === 1) {
    redirectUri = client.redirectUris[0];
  } else {
    return { kind: "show", message: "This app did not say where to return to." };
  }
  const state = query.get("state");
  const fail = (error: string, description: string): AuthorizeVerdict => ({
    kind: "redirect",
    redirectUri,
    state,
    error: oauthError(error, description),
  });
  if (query.get("response_type") !== "code") {
    return fail("unsupported_response_type", "Only response_type=code is offered.");
  }
  const challenge = query.get("code_challenge") ?? "";
  if (!challenge) {
    return fail("invalid_request", "PKCE is required: send code_challenge with code_challenge_method=S256.");
  }
  if ((query.get("code_challenge_method") ?? "") !== "S256" || !CHALLENGE.test(challenge)) {
    return fail("invalid_request", "Only the S256 code_challenge_method is offered.");
  }
  const scopes = parseScopeParam(query.get("scope"));
  if ("error" in scopes) {
    return fail(scopes.error, scopes.error_description);
  }
  const resource = query.get("resource");
  if (!resourceMatches(resource, origin)) {
    return fail("invalid_target", "Tokens here are only for this server's MCP endpoint.");
  }
  if (state !== null && state.length > 1000) {
    return fail("invalid_request", "The state parameter is too long.");
  }
  return {
    kind: "ok",
    params: { clientId, redirectUri, state, scopes, codeChallenge: challenge, resource: resource || null },
  };
}

// The client's address with the answer added to its query, keeping any
// query it registered with.
export function redirectWith(redirectUri: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

// The scopes the player approved: only ones the app asked for, so a player
// cannot hand an app more than it said it wanted, and at least one.
export function approvedScopes(requested: readonly AgentScope[], ticked: readonly string[]): AgentScope[] | null {
  const chosen = requested.filter((scope) => ticked.includes(scope));
  return chosen.length > 0 ? chosen : null;
}

// What the approval page ticks before the player touches it. An MCP client
// that reads scopes_supported asks for every scope (the MCP authorization
// spec has it do so when the 401 names none), Game Master powers included,
// so ticking all it asked for would hand those over on one click. The
// page starts from what a player agent needs (read and play) and the player
// ticks the rest; an app that asked for neither starts with what it asked.
export function initialTickedScopes(requested: readonly AgentScope[]): AgentScope[] {
  const modest = requested.filter((scope) => DEFAULT_OAUTH_SCOPES.includes(scope));
  return modest.length > 0 ? modest : [...requested];
}

// Client credentials at the token endpoint, from a Basic header or the
// form (RFC 6749 2.3.1). A client named both ways must name itself once.
export function clientCredentials(
  authorization: string | null,
  form: URLSearchParams,
): { clientId: string | null; secret: string | null } | OAuthError {
  let basic: { clientId: string; secret: string } | null = null;
  if (authorization && /^Basic\s+/i.test(authorization)) {
    try {
      const decoded = Buffer.from(authorization.replace(/^Basic\s+/i, "").trim(), "base64").toString("utf8");
      const colon = decoded.indexOf(":");
      if (colon < 0) return oauthError("invalid_client", "The Basic credentials are malformed.");
      basic = {
        clientId: decodeURIComponent(decoded.slice(0, colon)),
        secret: decodeURIComponent(decoded.slice(colon + 1)),
      };
    } catch {
      return oauthError("invalid_client", "The Basic credentials are malformed.");
    }
  }
  const formId = form.get("client_id");
  if (basic) {
    if (formId && formId !== basic.clientId) {
      return oauthError("invalid_request", "The client is named twice, differently.");
    }
    return { clientId: basic.clientId, secret: basic.secret };
  }
  return { clientId: formId, secret: form.get("client_secret") };
}
