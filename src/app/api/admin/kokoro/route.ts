import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { installKokoro, kokoroStatus } from "@/lib/kokoro-install";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The server chooses the source, files and destination. Reading status,
// selecting the provider and testing a voice never start a download.
export async function GET() {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) return admin;
  return Response.json(kokoroStatus());
}

export async function POST() {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) return admin;
  return Response.json(installKokoro());
}
