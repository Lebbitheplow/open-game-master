// The one rule for an OpenAI-compatible address somebody typed: a base that
// names its API version is used as it is, anything else gains /v1. A version
// is usually the last step ("/api/v1"), but some serve the OpenAI protocol
// further under theirs (DeepInfra "/v1/openai", Google "/v1beta/openai",
// Cloudflare's AI Gateway "/v1/<account>/<gateway>/openai"), and a /v1 added
// there is an address that does not exist. Every caller asks
// here, so an address that lists its models also runs them. Pure.

const VERSIONED = /\/v\d+(?:(?:alpha|beta)\d*)?(?:\/|$)/;

export function hasApiVersion(base: string): boolean {
  return VERSIONED.test(base);
}

// The base without slashes at its end, versioned. "" stays "".
export function versionedRoot(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return !base || hasApiVersion(base) ? base : `${base}/v1`;
}
