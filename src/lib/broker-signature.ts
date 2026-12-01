// Signs this server's calls to the tunnel broker when it is one of the
// project's own builds.
//
// The broker (workers/tunnel-broker) runs on the project's Cloudflare
// account and anything built from this repository calls it by default, a
// renamed fork included. So the release pipelines hand their builds a key
// the source never holds: the apps start their bundled server with it in
// ODM_BROKER_KEY and the published Docker image carries its own, and the
// broker can keep its relay and its registries for the builds that sign
// (workers/tunnel-broker/src/signature.js has the scheme and the reasons).
//
// A server built from a clone has no key and sends no header. It is served
// for as long as the broker lets unsigned callers in; after that it gets
// STUN alone for voice, and points ODM_ICE_BROKER_URL at a broker of its
// own for a relay.

import { createHmac } from "node:crypto";
import { serverEnv } from "@/lib/server-env";

const BROKER_SIGNATURE_HEADER = "x-build-signature";
const KEY_SHAPE = /^([a-z0-9-]{1,24})\.([A-Za-z0-9_-]{32,128})$/;

// `v1:<key id>:<unix seconds>:<hex>`, or "" for no key or one that is not
// `<id>.<secret>`: a mistyped value sends nothing rather than a signature
// the broker would count as a bad one.
export function brokerSignature(key: string, method: string, url: string, now = Date.now()): string {
  const match = KEY_SHAPE.exec(key.trim());
  if (!match) return "";
  const seconds = Math.floor(now / 1000);
  const digest = createHmac("sha256", match[2])
    .update(`v1\n${seconds}\n${method.toUpperCase()}\n${new URL(url).pathname}`)
    .digest("hex");
  return `v1:${match[1]}:${seconds}:${digest}`;
}

export function brokerSignatureHeaders(method: string, url: string): Record<string, string> {
  const signature = brokerSignature(serverEnv("ODM_BROKER_KEY"), method, url);
  return signature ? { [BROKER_SIGNATURE_HEADER]: signature } : {};
}
