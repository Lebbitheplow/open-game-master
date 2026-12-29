import { isErrorResponse, requireStoryAuthority } from "@/lib/campaign-api";
import { deleteLoreEntry, getLoreEntry, updateLoreEntry } from "@/lib/db/lore";
import { dropLoreAttachment, ingestLoreAttachment } from "@/lib/dm/lore-attachments";
import {
  LORE_BODY_MAX,
  LORE_TAGS_MAX,
  LORE_TITLE_MAX,
  LORE_VISIBILITIES,
  WORLD_LORE_CATEGORIES,
  LORE_STYLES,
  loreBodyOverflow,
  normalizeLoreAudience,
  type LoreStyle,
  type LoreVisibility,
  type WorldLoreCategory,
} from "@/lib/dm/world-lore-logic";
import { loreEntryBodySchema } from "@/lib/schemas/lore-entry";
import { isUploadedImagePath, isUploadedPdfPath } from "@/lib/uploads";
import { publishEphemeral } from "@/lib/events";
import { recordsChanged } from "@/lib/workshop/record-events";
import { LORE_PRIORITIES, normalizeLoreAliases, type LorePriority } from "@/lib/dm/lore-keys-logic";
import { setLoreAliases } from "@/lib/db/world-forge";
import { recordClash, recordSaved, takeBase } from "@/lib/workshop/record-guard";
import { refOf } from "@/lib/worldforge/model";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function requireEntry(campaignId: string, entryId: string, t: ReturnType<typeof requestT>) {
  const context = await requireStoryAuthority(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const entry = getLoreEntry(entryId);
  if (!entry || entry.campaignId !== campaignId) {
    return Response.json({ error: t("Lore entry not found.") }, { status: 404 });
  }
  return { entry, user: context.user };
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; entryId: string }> },
) {
  const { campaignId, entryId } = await params;
  const t = requestT(request);
  const found = await requireEntry(campaignId, entryId, t);
  if (found instanceof Response) {
    return found;
  }
  // In a shared workshop the entry is one WorldForge entry, held and judged
  // under the same key its World tab page uses (src/lib/workshop/record-guard.ts).
  const { base, rest } = takeBase(await request.json().catch(() => ({})));
  const parsed = loreEntryBodySchema.safeParse(rest);
  if (!parsed.success) {
    return Response.json({ error: t("Invalid lore entry.") }, { status: 400 });
  }
  const { user } = found;
  const clash = recordClash(campaignId, "world", refOf("lore", entryId), base, user.id, () => getLoreEntry(entryId));
  if (clash) return clash;
  const raw = parsed.data;
  const patch: Parameters<typeof updateLoreEntry>[1] = {};
  if (WORLD_LORE_CATEGORIES.includes(raw.category as WorldLoreCategory)) {
    patch.category = raw.category as WorldLoreCategory;
  }
  if (typeof raw.title === "string" && raw.title.trim()) {
    patch.title = raw.title.trim().slice(0, LORE_TITLE_MAX);
  }
  if (typeof raw.body === "string" && raw.body.trim()) {
    // Refused with what would be lost, never cut (issue #302).
    const overflow = loreBodyOverflow(raw.body);
    if (overflow) {
      return Response.json({ error: engineLine(overflow, t) }, { status: 400 });
    }
    patch.body = raw.body.trim().slice(0, LORE_BODY_MAX);
  }
  if (Array.isArray(raw.tags)) {
    patch.tags = raw.tags
      .filter((tag): tag is string => typeof tag === "string")
      .map((tag) => tag.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, LORE_TAGS_MAX);
  }
  if (typeof raw.pinned === "boolean") {
    patch.pinned = raw.pinned;
  }
  if (LORE_VISIBILITIES.includes(raw.visibility as LoreVisibility)) {
    patch.visibility = raw.visibility as LoreVisibility;
  }
  if (raw.imagePath !== undefined) {
    if (raw.imagePath !== "" && !isUploadedImagePath(raw.imagePath)) {
      return Response.json({ error: t("Not an uploaded file.") }, { status: 400 });
    }
    patch.imagePath = typeof raw.imagePath === "string" ? raw.imagePath : "";
  }
  if (raw.audience !== undefined) {
    patch.audience = normalizeLoreAudience(raw.audience);
  }
  if (LORE_STYLES.includes(raw.style as LoreStyle)) {
    patch.style = raw.style as LoreStyle;
  }
  if (raw.attachmentPath !== undefined) {
    if (raw.attachmentPath !== "" && !isUploadedPdfPath(raw.attachmentPath)) {
      return Response.json({ error: t("Not an uploaded PDF.") }, { status: 400 });
    }
    patch.attachmentPath = typeof raw.attachmentPath === "string" ? raw.attachmentPath : "";
  }
  if (LORE_PRIORITIES.includes(raw.priority as LorePriority)) {
    patch.priority = raw.priority as LorePriority;
  }
  const updated = updateLoreEntry(entryId, patch);
  if (raw.aliases !== undefined) {
    setLoreAliases(campaignId, entryId, normalizeLoreAliases(raw.aliases));
  }
  if (updated) recordSaved(campaignId, "world", refOf("lore", entryId), user.id);
  if (updated && (patch.attachmentPath !== undefined || patch.tags !== undefined || patch.title !== undefined)) {
    void ingestLoreAttachment(updated).catch((error) => console.error("[lore] pdf ingest failed", error));
  }
  recordsChanged(campaignId, "lore", "world");
  // The Lore panel at every seat reads lore_updated; records_changed reaches
  // only the story's seats, so an entry shown to the party showed to nobody.
  publishEphemeral(campaignId, "lore_updated", {});
  return Response.json({ entry: updated });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ campaignId: string; entryId: string }> },
) {
  const { campaignId, entryId } = await params;
  const t = requestT(request);
  const entry = await requireEntry(campaignId, entryId, t);
  if (entry instanceof Response) {
    return entry;
  }
  dropLoreAttachment(campaignId, entryId);
  deleteLoreEntry(entryId);
  recordsChanged(campaignId, "lore", "world");
  // The Lore panel at every seat reads lore_updated; records_changed reaches
  // only the story's seats, so an entry shown to the party showed to nobody.
  publishEphemeral(campaignId, "lore_updated", {});
  return Response.json({ ok: true });
}
