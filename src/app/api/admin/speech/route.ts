import { z } from "zod";
import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { sttStatus } from "@/lib/stt-backend";
import { builtinSpeechStatus, installBuiltinSpeech } from "@/lib/stt-builtin";
import { installSeparation, separationStatus } from "@/lib/speaker-separation/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The built-in speech engine, for admins: GET reports whether its models
// are installed (and which engine dictation uses right now), POST starts a
// download. The admin panel's Speech section and the desktop app's Local AI
// screen both drive it, polling GET while a model comes down. A POST with
// no body installs the dictation model, as every app before the larger
// session model sends; { model: "sessions" } installs the larger one, and
// { model: "voices" } the two small models that tell voices apart in a
// one-microphone session (servers with speakerSeparation).
const bodySchema = z.object({ model: z.enum(["dictation", "sessions", "voices"]).optional() });

function status() {
  return { builtin: builtinSpeechStatus("dictation"), sessions: builtinSpeechStatus("sessions"), voices: separationStatus() };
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
    return Response.json({ error: "Say which model to install: dictation, sessions or voices." }, { status: 400 });
  }
  if (parsed.data.model === "voices") installSeparation();
  else installBuiltinSpeech(parsed.data.model ?? "dictation");
  return Response.json({ ...status(), ...(await sttStatus()) });
}
