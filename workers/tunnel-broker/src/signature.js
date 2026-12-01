// Which build is calling.
//
// The broker spends one Cloudflare account's free plan on every caller, and
// anything built from this repository calls it by default: a fork that
// renames the app and changes nothing else shares, relays voice and names
// its tunnels on the project's account. So a build made by the project's
// own release pipeline signs its requests with a key that pipeline alone
// holds (a repository secret, never in the source), and the broker can tell
// those builds from everything else.
//
// A key shipped inside an app can be dug out of it, so this is not a lock
// on a determined copier. It is the difference between a fork that uses the
// project's account because it never looked, and one that had to go and
// take a key to do it; and a taken key is one line to retire here.
//
// The header is `x-build-signature: v1:<key id>:<unix seconds>:<hex>`, the
// hex an HMAC-SHA256 over the version, the time, the method and the path.
// The time keeps a header copied off the wire from being pasted into
// another app for good; a day either way forgives a clock set to the wrong
// timezone, which a host's machine sometimes is.
//
// CLIENT_KEYS (a Worker secret) lists the keys taken, separated by spaces
// or commas, each `<id>.<secret>` with an optional `@<route>` that limits
// it to one route: `apps1.<64 hex>` signs anything, `docker1.<64 hex>@turn`
// only GET /turn (all a self-hosted server ever asks for, and its key is
// the one printed by `docker inspect`). A release keeps working for as long
// as its key stays in the list.

export const SIGNATURE_HEADER = "x-build-signature";
const MAX_SKEW_S = 24 * 60 * 60;
const KEY_SHAPE = /^([a-z0-9-]{1,24})\.([A-Za-z0-9_-]{32,128})(?:@([a-z]{1,16}))?$/;
const HEADER_SHAPE = /^v1:([a-z0-9-]{1,24}):(\d{1,12}):([a-f0-9]{64})$/;

export function parseBuildKeys(raw) {
  const keys = new Map();
  for (const entry of String(raw || "").split(/[\s,]+/)) {
    const match = KEY_SHAPE.exec(entry);
    if (match) keys.set(match[1], { secret: match[2], scope: match[3] || "" });
  }
  return keys;
}

function message(seconds, method, pathname) {
  return new TextEncoder().encode(`v1\n${seconds}\n${String(method).toUpperCase()}\n${pathname}`);
}

function hmacKey(secret, usage) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    usage,
  ]);
}

// What a build sends. Here for the checks and for lanes.mjs; the apps and
// the server carry their own copy of these few lines.
export async function signatureFor(key, method, url, now = Date.now()) {
  const match = KEY_SHAPE.exec(String(key || ""));
  if (!match) return "";
  const seconds = Math.floor(now / 1000);
  const digest = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(match[2], "sign"),
    message(seconds, method, new URL(url).pathname),
  );
  const hex = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `v1:${match[1]}:${seconds}:${hex}`;
}

// The build a request is signed by, as { id, scope }, or null: no header,
// a key this broker does not list, a time too far off, or a signature that
// does not match.
export async function buildOf(request, env, now = Date.now()) {
  const header = HEADER_SHAPE.exec(request.headers.get(SIGNATURE_HEADER) || "");
  if (!header) return null;
  const key = parseBuildKeys(env.CLIENT_KEYS).get(header[1]);
  if (!key) return null;
  const seconds = Number(header[2]);
  if (Math.abs(now / 1000 - seconds) > MAX_SKEW_S) return null;
  const signature = Uint8Array.from(header[3].match(/../g), (pair) => Number.parseInt(pair, 16));
  const valid = await crypto.subtle.verify(
    "HMAC",
    await hmacKey(key.secret, "verify"),
    signature,
    message(seconds, request.method, new URL(request.url).pathname),
  );
  return valid ? { id: header[1], scope: key.scope } : null;
}

// Whether callers without a signature are turned away. Only when the
// UNSIGNED variable says so AND there is a key to sign with: a broker
// somebody deploys for their own fork, with no keys, serves everyone as it
// always has.
export function refusesUnsigned(env) {
  return String(env.UNSIGNED || "").trim().toLowerCase() === "refuse" && parseBuildKeys(env.CLIENT_KEYS).size > 0;
}
