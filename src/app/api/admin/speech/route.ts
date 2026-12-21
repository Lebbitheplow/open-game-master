import { z } from "zod";
import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { sttStatus } from "@/lib/stt-backend";
import { builtinSpeechStatus, installBuiltinSpeech } from "@/lib/stt-builtin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The built-in speech engine, for admins: GET reports whether its models
// are installed (and which engine dictation uses right now), POST starts a
// download. The admin panel's Speech section and the desktop app's Local AI
// screen both drive it, polling GET while a model comes down. A POST with
// no body installs the dictation model, as every app before the larger
// session model sends; { model: "sessions" } installs the larger one.
const bodySchema = z.object({ model: z.enum(["dictation", "sessions"]).optional() });

function status() {
  return { builtin: builtinSpeechStatus("dictation"), sessions: builtinSpeechStatus("sessions") };
}

export async function GET() {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  return Response.json({ ...status(), ...(await sttStatus()) });
}

export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  const raw = await request.text().catch(() => "");
  let body: unknown = {};
  try {
    body = raw.trim() ? JSON.parse(raw) : {};
  } catch {
    body = null;
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Say which model to install: dictation or sessions." }, { status: 400 });
  }
  installBuiltinSpeech(parsed.data.model ?? "dictation");
  return Response.json({ ...status(), ...(await sttStatus()) });
}
