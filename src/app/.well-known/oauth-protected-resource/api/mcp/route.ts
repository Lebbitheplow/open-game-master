import { GET as metadata, OPTIONS as preflight } from "@/app/.well-known/oauth-protected-resource/route";

// The path form of the resource metadata for /api/mcp (RFC 9728 3.1), the
// address the endpoint's 401 names.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = metadata;
export const OPTIONS = preflight;
