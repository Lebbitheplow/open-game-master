import { z } from "zod";
import { currentUser, unauthorized } from "@/lib/auth";
import { getPdfImportForUser, importRuns, pendingImportRefusal, saveTextParts } from "@/lib/db/pdf-imports";
import { DOCUMENT_LIMITS, documentFormatOf } from "@/lib/doc-import/document-logic";
import { MAX_IMPORT_RUNS } from "@/lib/pdf-import/reading";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// A batch of a document's parts as the page read them
// (src/lib/doc-import/read-document.ts): a Word document's, a Markdown
// file's or a text file's whole text, or one note each of a notes archive.
// The pages route's counterpart for what is not a PDF; a part sent again
// replaces itself, so a batch a weak connection lost is simply sent again.

const partSchema = z.object({
  n: z.number().int().min(1).max(DOCUMENT_LIMITS.parts),
  name: z.string().trim().min(1).max(300),
  format: z.enum(["markdown", "text"]),
  text: z.string().max(DOCUMENT_LIMITS.partChars),
});

const batchSchema = z.object({
  parts: z.array(partSchema).min(1).max(DOCUMENT_LIMITS.batch),
});

export async function POST(request: Request, { params }: { params: Promise<{ importId: string }> }) {
  const user = await currentUser();
  if (!user) return unauthorized();
  const t = requestT(request);
  const { importId } = await params;
  const item = getPdfImportForUser(importId, user.id);
  if (!item) return Response.json({ error: t("That import is gone. Pick the file again.") }, { status: 404 });
  if (item.state !== "reading" && item.state !== "failed") {
    return Response.json({ error: t("This import has all its pages already.") }, { status: 409 });
  }
  const format = documentFormatOf(item.fileName);
  if (!format || format === "pdf") return Response.json({ error: t("This import is a PDF's: send its pages instead.") }, { status: 400 });
  const parsed = batchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: t("Those parts could not be read. Try the file again.") }, { status: 400 });
  if (parsed.data.parts.some((part) => part.n > item.pageCount)) {
    return Response.json({ error: t("A part past the end of the file arrived.") }, { status: 400 });
  }
  // Held to the same text total as a book (a part's hundreds of characters
  // count as a page's runs), and to the account's room for unfinished
  // imports.
  const runs = parsed.data.parts.reduce((sum, part) => sum + Math.ceil(part.text.length / 100), 0);
  if (importRuns(item.id, parsed.data.parts.map((part) => part.n)) + runs > MAX_IMPORT_RUNS) {
    return Response.json({ error: t("This file has more text than an import can read. Split it and import it in parts.") }, { status: 413 });
  }
  const refusal = pendingImportRefusal(user.id, Buffer.byteLength(JSON.stringify(parsed.data.parts)));
  if (refusal) return Response.json({ error: refusal.error }, { status: refusal.status });
  saveTextParts(item.id, parsed.data.parts);
  return Response.json({ received: item.pagesReceived + parsed.data.parts.length });
}
