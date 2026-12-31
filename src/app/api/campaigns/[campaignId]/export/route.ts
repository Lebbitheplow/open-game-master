import { z } from "zod";
import { isErrorResponse, requireMember } from "@/lib/campaign-api";
import { collectCampaignData, renderCampaignData } from "@/lib/export/campaign-data";
import { collectExport } from "@/lib/export/export-collect";
import { CONTENT_TYPES, EXPORT_FORMATS, pickSections } from "@/lib/export/export-model";
import { exportReaderFor, exportScopeFor } from "@/lib/export/export-request";
import { campaignDataFilename, exportFilename } from "@/lib/export/story-document";
import { renderStoryHtml } from "@/lib/export/html";
import { renderStoryMarkdown } from "@/lib/export/markdown";
import { renderStoryOdt } from "@/lib/export/odt";
import { renderStoryDocx } from "@/lib/export/docx";
import { renderStoryPdf, storyPdfText } from "@/lib/export/pdf";
import { storyLook } from "@/lib/export/pdf-look";
import { fallbackFontsFor, loadBookFonts } from "@/lib/export/pdf-fonts";
import { requestT } from "@/lib/request-locale";
import { attachmentDisposition } from "@/lib/serve-file";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const formatSchema = z.enum(EXPORT_FORMATS).catch("html");

// The story export in one request: what an older app and a plain link ask
// for. The table's own export dialog starts a job instead (./jobs), which
// says how far it got and never runs into a timeout on a long campaign.
// Any member may export; their copy holds only what they may see, and the
// GM's copy (copy=gm) only reaches whoever steers the story.
export async function GET(request: Request, { params }: { params: Promise<{ campaignId: string }> }) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId, request);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);
  const search = new URL(request.url).searchParams;
  const format = formatSchema.parse(search.get("format") ?? "html");
  const sections = pickSections((search.get("sections") ?? "").split(",").filter(Boolean));
  const rawSession = Number(search.get("session") ?? "");
  const scope = exportScopeFor(campaignId, Number.isInteger(rawSession) && rawSession > 0 ? rawSession : null);
  if (!scope) {
    return Response.json({ error: t("This table has not had that session.") }, { status: 404 });
  }
  const reader = exportReaderFor(context, search.get("copy") === "gm");
  if (format === "json") {
    if (scope.kind === "session") {
      return Response.json({ error: t("Campaign data is always the whole campaign.") }, { status: 400 });
    }
    const data = collectCampaignData(campaignId, reader);
    if (!data) {
      return Response.json({ error: t("Campaign not found.") }, { status: 404 });
    }
    return new Response(renderCampaignData(data), {
      headers: { "Content-Type": CONTENT_TYPES.json, "Content-Disposition": attachmentDisposition(campaignDataFilename(data)) },
    });
  }
  const doc = await collectExport({ campaignId, reader, scope, sections });
  if (!doc) {
    return Response.json({ error: t("Campaign not found.") }, { status: 404 });
  }

  const body: string | Uint8Array | null =
    format === "html"
      ? renderStoryHtml(doc)
      : format === "md"
        ? renderStoryMarkdown(doc)
        : format === "odt"
          ? await renderStoryOdt(doc)
          : format === "docx"
            ? await renderStoryDocx(doc)
            : ((await renderStoryPdf(doc, { look: storyLook(campaignId), fonts: await loadBookFonts(), fallbacks: (await fallbackFontsFor(storyPdfText(doc))).fonts }))?.bytes ?? null);
  if (body === null) {
    return Response.json({ error: t("The export could not be written.") }, { status: 500 });
  }

  return new Response(body as BodyInit, {
    headers: {
      "Content-Type": CONTENT_TYPES[format],
      "Content-Disposition": attachmentDisposition(exportFilename(doc, format)),
    },
  });
}
