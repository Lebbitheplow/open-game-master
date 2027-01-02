"use client";

import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { rollExpression } from "@/lib/dice";
import { useRef, useState } from "react";
import { EyeOff, Image as ImageIcon, Loader2, Trash2, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { encodeImageForUpload } from "@/lib/image-encode";
import { ui } from "@/lib/ui";
import type { LoreLinkTarget, LoreVisibility } from "@/lib/dm/world-lore-logic";
import { Markdown } from "@/components/ui/Markdown";
import type { LoreEntryView } from "@/app/workshop/lore/types";
import { useT } from "@/lib/locale";

// The binder's extra fields (docs/workshop-parity-audit.md phase 14): who
// may read an entry, the picture that makes it a handout, and the body
// rendered with headings, lists and [[links]] instead of as a block of
// text.

const chip = cn(ui.btnSmall, "px-2.5 py-1.5 pointer-coarse:min-h-10");

export function VisibilitySelect({
  value,
  onChange,
}: {
  value: LoreVisibility;
  onChange: (next: LoreVisibility) => void;
}) {
  const t = useT();
  return (
    <div data-pill-group="" className="flex flex-wrap items-center gap-1.5 text-xs">
      <button data-on={value === "party" ? "" : undefined}
        type="button"
        aria-pressed={value === "party"}
        onClick={() => onChange("party")}
        className={cn(
          chip,
          value === "party" ? "border-emerald-700 bg-emerald-950/40 text-emerald-200" : "",
        )}
      >
        <Users className="size-3" /> {t("The table reads it")}
      </button>
      <button data-on={value === "dm" ? "" : undefined}
        type="button"
        aria-pressed={value === "dm"}
        onClick={() => onChange("dm")}
        className={cn(
          chip,
          value === "dm" ? "border-violet-700 bg-violet-950/40 text-violet-200" : "",
        )}
      >
        <EyeOff className="size-3" /> {t("Only I read it")}
      </button>
      <span className="text-[11px] text-stone-500">
        {value === "dm"
          ? t("A secret: the GM prompt knows it, the players never see it.")
          : t("Part of the world bible players can open, unless WorldForge marks it as not canon yet. With a picture, a handout.")}
      </span>
    </div>
  );
}

export function LoreImageField({
  imagePath,
  onChange,
}: {
  imagePath: string;
  onChange: (path: string) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const t = useT();

  async function upload(file: File) {
    setUploading(true);
    setError("");
    try {
      const { dataUrl, type } = await encodeImageForUpload(file);
      const response = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, name: file.name, type }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(payload.error || t("That image would not upload.", { context: "workshop.lore.imageFailed" }));
        return;
      }
      onChange(payload.url);
    } catch {
      setError(t("That image would not upload.", { context: "workshop.lore.imageFailed" }));
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) {
            void upload(file);
          }
          event.target.value = "";
        }}
      />
      {imagePath ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={imagePath} alt="" className="h-12 w-12 rounded-md border border-stone-700 object-cover" />
      ) : null}
      <button
        type="button"
        disabled={uploading}
        onClick={() => fileRef.current?.click()}
        className={chip}
      >
        {uploading ? <Loader2 className="size-3 animate-spin" /> : <ImageIcon className="size-3" />}
        {imagePath ? t("Replace the picture", { context: "workshop.lore.replacePicture" }) : t("Add a picture")}
      </button>
      {imagePath ? (
        <button type="button" onClick={() => onChange("")} className={chip}>
          <Trash2 className="size-3" /> {t("Take it away", { context: "workshop.lore.takeAway" })}
        </button>
      ) : null}
      {error ? <span className="motion-shake inline-block text-[11px] text-red-400">{error}</span> : null}
    </div>
  );
}

// The entry as read: its picture, then its body with the formatting and
// the links resolved against the rest of the binder.
export function LoreBody({
  entry,
  targets,
  onLink,
  dmView = false,
  campaignId,
}: {
  entry: Pick<LoreEntryView, "body" | "imagePath" | "title" | "style" | "attachmentPath"> & Partial<Pick<LoreEntryView, "id" | "rolled" | "writtenBody">>;
  targets: LoreLinkTarget[];
  onLink?: (target: LoreLinkTarget) => void;
  dmView?: boolean;
  // Where a GM at a table rolls a [[die]] for real and keeps it.
  campaignId?: string;
}) {
  const t = useT();
  // At a table the GM's tap rolls on the server's dice, goes on record and
  // is the number the storyteller reads from then on; during prep it only
  // tries the roll in the page.
  const kept = hostOffers(useCapabilities(), "loreDice");
  const atTable = kept && dmView && campaignId && entry.id && entry.rolled !== undefined;
  const roll = atTable
    ? async (_expression: string, index: number) => {
        const response = await fetch(`/api/campaigns/${campaignId}/lore/${entry.id}/roll`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ index }),
        }).catch(() => null);
        const data = (await response?.json().catch(() => ({}))) as { total?: unknown } | undefined;
        return response?.ok && typeof data?.total === "number" ? data.total : null;
      }
    : async (expression: string) => rollExpression(expression).total;
  return (
    <div className="space-y-2">
      {entry.imagePath ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={entry.imagePath}
          alt={entry.title}
          className="max-h-80 w-full rounded-lg border border-stone-800 object-contain"
        />
      ) : null}
      <Markdown source={entry.writtenBody ?? entry.body} targets={targets} onLink={onLink} style={entry.style ?? "plain"} dmView={dmView} onRoll={roll} totals={entry.rolled} />
      {entry.attachmentPath ? (
        // The PDF's pages in the browser's own viewer (section 5.3). The apps
        // have none to frame it in (the Android WebView draws no PDFs, and
        // the desktop shell's page allows no frames), so their bridge fetches
        // the file with the session and opens it in the system's
        // (docs/vtt-parity-implementation-plan.md 18.2).
        typeof window !== "undefined" && window.odm?.openDocument ? (
          <button
            type="button"
            onClick={() => void window.odm?.openDocument?.(entry.attachmentPath ?? "")}
            className={cn(ui.btnSmall, "mb-2 text-sm")}
          >
            {t("Open the pages in your reader")}
          </button>
        ) : (
          <iframe
            src={entry.attachmentPath}
            title={t("{title} pages", { title: entry.title })}
            className="h-[70vh] w-full rounded-lg border border-stone-800 bg-stone-100"
          />
        )
      ) : null}
    </div>
  );
}
