import { deleteCustomTheme, picturesOfTheme, updateCustomTheme } from "@/lib/db/custom-themes";
import { ownWorkshopTheme, themeForEditor, themeWriteSchema, unreadablePicture } from "@/lib/custom-themes/request";
import { removeUnreferencedFiles } from "@/lib/image-files";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ workshopId: string; themeId: string }> };

export async function PATCH(request: Request, { params }: Params) {
  const { workshopId, themeId } = await params;
  const own = await ownWorkshopTheme(workshopId, themeId);
  if ("response" in own) return own.response;
  const t = requestT(request);
  const parsed = themeWriteSchema.partial().safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("That change was not saved.") }, { status: 400 });
  }
  const { name, definition } = parsed.data;
  if (definition && unreadablePicture(own.user, definition, own.theme.definition)) {
    return Response.json({ error: t("That picture was not uploaded here. Upload it again.") }, { status: 400 });
  }
  const updated = updateCustomTheme(themeId, { name, definition });
  if (!updated) {
    return Response.json({ error: "Theme not found." }, { status: 404 });
  }
  // A picture just replaced goes, unless a campaign wearing an earlier
  // version of this theme (or any other row) still names it.
  const kept = new Set(picturesOfTheme(updated));
  removeUnreferencedFiles(picturesOfTheme(own.theme).filter((path) => !kept.has(path)));
  return Response.json({ theme: themeForEditor(updated) });
}

// A table already wearing the theme keeps its own copy, pictures and all.
export async function DELETE(_request: Request, { params }: Params) {
  const { workshopId, themeId } = await params;
  const own = await ownWorkshopTheme(workshopId, themeId);
  if ("response" in own) return own.response;
  deleteCustomTheme(themeId);
  removeUnreferencedFiles(picturesOfTheme(own.theme));
  return Response.json({ ok: true });
}
