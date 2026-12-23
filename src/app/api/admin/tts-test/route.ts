import { z } from "zod";
import { isErrorResponse, requireAdmin } from "@/lib/admin-api";
import { requestT } from "@/lib/request-locale";
import { PREVIEW_LINE } from "@/lib/tts";
import { describeSpeechFailure, serverVoices, speechEndpoint, speechVoice, synthesizeSpeech, ttsBackend, withNarrationModel } from "@/lib/tts-backend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bodySchema = z.object({
  provider: z.enum(["", "kokoro", "builtin", "openai", "s2pro", "off"]).default(""),
  kokoroUrl: z.string().trim().max(500).default(""),
  s2proUrl: z.string().trim().max(500).default(""),
  baseUrl: z.string().trim().max(500).default(""),
  model: z.string().trim().max(200).default(""),
  // Only a freshly typed key; blank falls back to the saved one.
  apiKey: z.string().trim().max(400).default(""),
  voice: z.string().trim().max(120).default(""),
});

// The narration counterpart of the text model's "Test backend": speak one
// line on the server as typed in the admin form (blanks fall back to the
// saved settings and env, the way a real passage resolves them), and hand
// the clip back so the admin hears it. A failure answers with the same
// sentence a table would be shown.
export async function POST(request: Request) {
  const admin = await requireAdmin();
  if (isErrorResponse(admin)) {
    return admin;
  }
  const t = requestT(request);
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ ok: false, error: t("Invalid test request.") }, { status: 400 });
  }
  const form = parsed.data;
  // With the model settled, so a blank field that runs the server's only
  // model says which one spoke. A blank provider is the saved one, like
  // every other blank: the apps' "Hear a sample" posts {} to hear what is
  // saved, and a blank here used to read as Kokoro whatever was saved.
  const backend = await withNarrationModel(
    ttsBackend({
      provider: form.provider || undefined,
      kokoroUrl: form.kokoroUrl,
      s2proUrl: form.s2proUrl,
      openaiUrl: form.baseUrl,
      model: form.model,
      apiKey: form.apiKey,
      voice: form.voice,
    }),
  );
  const endpoint = backend.builtin ? "" : speechEndpoint(backend);
  if (backend.provider === "off") {
    return Response.json({ ok: false, endpoint: "", error: t("Narration is switched off, so there is nothing to test.") });
  }
  const { ids, listed } = await serverVoices(backend, true);
  // The effective voice: a Realtime model maps a voice it lacks to the default.
  // The native S2-Pro server generates with no voice at all, so a registry
  // with nothing in it is not a refusal there.
  const voice = backend.builtin ? backend.defaultVoice : speechVoice(form.voice || backend.defaultVoice || ids[0] || "", backend);
  if (!voice && backend.provider !== "s2pro") {
    return Response.json({
      ok: false,
      endpoint,
      voices: 0,
      error: t("This server did not list any voices. Type a default voice it knows, then test again."),
    });
  }
  try {
    const audio = await synthesizeSpeech(t(PREVIEW_LINE), voice, 1, backend);
    return Response.json({
      ok: true,
      endpoint,
      // The native server serves the one model it runs; the line names it.
      model: backend.model || (backend.provider === "s2pro" ? "S2-Pro" : ""),
      voice,
      voices: listed ? ids.length : 0,
      audio: `data:audio/mpeg;base64,${audio.toString("base64")}`,
    });
  } catch (error) {
    return Response.json({
      ok: false,
      endpoint,
      model: backend.model,
      voice,
      voices: listed ? ids.length : 0,
      error: describeSpeechFailure(error, backend),
    });
  }
}
