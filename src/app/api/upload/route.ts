import { z } from "zod";
import { pixelBudget } from "@/lib/image-format";
import { currentUser, unauthorized } from "@/lib/auth";
import { requestT } from "@/lib/request-locale";
import { isUploadMimeType, MAX_PDF_BYTES, MAX_UPLOAD_BYTES, writeUploadedImage, writeUploadedPdf } from "@/lib/uploads-store";
import { isEncryptedPdf, isPdf, PDF_TEXT_MAX } from "@/lib/pdf/text";
import { admitUpload, uploadRefusalResponse } from "@/lib/upload-budget";

export const runtime = "nodejs";

const requestSchema = z.object({
  dataUrl: z.string().regex(/^data:(image\/|application\/pdf)/),
  // The file's own name, echoed back for the sheet or handout that stores
  // the upload: clipped to what a sheet's portrait holds.
  name: z
    .string()
    .min(1)
    .transform((value) => value.slice(0, 120)),
  type: z.string().min(1),
  // A PDF's words as the page read them (src/lib/pdf-import/book-text.ts).
  text: z.string().max(PDF_TEXT_MAX).optional(),
});

// The file a data URL carries: what follows its first comma, read as base64.
const fileIn = (dataUrl: string) => Buffer.from(dataUrl.split(",", 2)[1] || "", "base64");

export async function POST(request: Request) {
  const user = await currentUser();
  if (!user) {
    return unauthorized();
  }
  const t = requestT(request);
  const parsed = requestSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json({ error: t("Invalid upload.") }, { status: 400 });
  }
  const body = parsed.data;
  if (body.type === "application/pdf") {
    // A PDF for the binder (docs/vtt-parity-implementation-plan.md 5.3).
    const buffer = fileIn(body.dataUrl);
    if (!buffer.length || buffer.length > MAX_PDF_BYTES) {
      return Response.json({ error: t("PDF is empty or larger than 25MB.") }, { status: 413 });
    }
    if (!isPdf(buffer)) {
      return Response.json({ error: t("That is not a PDF.") }, { status: 415 });
    }
    if (isEncryptedPdf(buffer)) {
      return Response.json({ error: t("That PDF is password protected.") }, { status: 415 });
    }
    // The page's reading of it is kept beside it, so it counts too.
    const refusal = admitUpload(user, buffer.length + Buffer.byteLength(body.text ?? ""), 1);
    if (refusal) {
      return uploadRefusalResponse(refusal);
    }
    const written = await writeUploadedPdf(buffer, body.text ?? "");
    return Response.json({ id: written.id, name: body.name, type: body.type, url: written.url });
  }
  if (!isUploadMimeType(body.type)) {
    return Response.json({ error: t("Only PNG, JPEG, and WebP images are supported.") }, { status: 415 });
  }
  const buffer = fileIn(body.dataUrl);
  if (!buffer.length || buffer.length > MAX_UPLOAD_BYTES) {
    return Response.json({ error: t("Image is empty or larger than 8MB.") }, { status: 413 });
  }
  // Small files can still open enormous (src/lib/image-format.ts).
  if (pixelBudget(buffer) === "over") {
    return Response.json(
      { error: t("That picture is too large. Keep it under 64 megapixels (8,000 by 8,000).") },
      { status: 413 },
    );
  }
  const refusal = admitUpload(user, buffer.length, 1);
  if (refusal) {
    return uploadRefusalResponse(refusal);
  }
  const { id, url } = await writeUploadedImage(buffer, body.type);
  return Response.json({ id, name: body.name, type: body.type, url });
}
