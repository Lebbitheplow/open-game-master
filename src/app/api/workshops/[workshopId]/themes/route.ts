import { insertCustomTheme, listCustomThemes } from "@/lib/db/custom-themes";
import { MAX_THEMES_PER_WORKSHOP } from "@/lib/custom-themes/definition";
import { ownWorkshop, themeForEditor, themeWriteSchema, unreadablePicture } from "@/lib/custom-themes/request";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The visual themes a workshop holds (docs/custom-themes.md).

export async function GET(_request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const own = await ownWorkshop((await params).workshopId);
  if ("response" in own) return own.response;
  return Response.json({ themes: listCustomThemes(own.workshop.id).map(themeForEditor) });
}

export async function POST(request: Request, { params }: { params: Promise<{ workshopId: string }> }) {
  const own = await ownWorkshop((await params).workshopId);
  if ("response" in own) return own.response;
  const t = requestT(request);
  const parsed = themeWriteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: t("Give the theme a name and a built-in theme to start from.") }, { status: 400 });
  }
  if (listCustomThemes(own.workshop.id).length >= MAX_THEMES_PER_WORKSHOP) {
    return Response.json({ error: t("A workshop holds {count} themes at most. Delete one first.", { count: MAX_THEMES_PER_WORKSHOP }) }, { status: 409 });
  }
  if (unreadablePicture(own.user, parsed.data.definition)) {
    return Response.json({ error: t("That picture was not uploaded here. Upload it again.") }, { status: 400 });
  }
  return Response.json({ theme: themeForEditor(insertCustomTheme(own.workshop.id, parsed.data.name, parsed.data.definition)) }, { status: 201 });
}
