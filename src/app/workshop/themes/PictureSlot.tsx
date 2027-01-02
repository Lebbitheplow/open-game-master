"use client";

import { ClipboardCopy, Loader2, RotateCcw, Upload, X } from "lucide-react";
import { useRef, useState } from "react";
import { THEME_PROMPTS } from "@/app/workshop/themes/prompts";
import { keepThemePicture, type KeptPicture, type SlotProblem } from "@/app/workshop/themes/upload-picture";
import { FieldLabel } from "@/app/workshop/kit";
import { copyText } from "@/lib/clipboard";
import { cn } from "@/lib/cn";
import { NO_PICTURE, type CustomThemeSlot } from "@/lib/custom-themes/definition";
import { variantUrl } from "@/lib/image-variant-url";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";

// One picture of a theme: what it shows now, an upload, a prompt to make one
// elsewhere, no picture at all, and the way back to the original's.
export function PictureSlot({
  slot,
  name,
  hint,
  shown,
  changed,
  onChange,
  onUploading,
}: {
  slot: CustomThemeSlot;
  name: string;
  hint: string;
  // The picture on screen: the player's own, the original's, or none.
  shown: string | undefined;
  changed: boolean;
  // A kept upload, NO_PICTURE, or null for the original's.
  onChange: (picture: KeptPicture | typeof NO_PICTURE | null) => void;
  // An upload started, or ended either way.
  onUploading: (on: boolean) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState("");

  const said: Record<SlotProblem, string> = {
    unreadable: t("That file could not be read as a picture. Use a PNG, JPEG or WebP."),
    clear: t("This picture has see-through parts. A surface or scene has to fill its whole square or banner."),
    background: t("The background could not be removed. Ask for one flat, pure green or magenta background with no shadow, or upload a see-through PNG."),
    empty: t("There is not enough painted here to use. Check that the art is not the same colour as its background."),
    shape: t("The frame has to be close to square. Ask for a square picture with the frame nearly filling it."),
    sides: t("The frame is missing a side. All four sides have to be painted, around an empty middle."),
    middle: t("The frame reaches too far into the middle, which has to stay empty. Ask for narrower rails and smaller corners."),
    corner: slot === "cornerLower"
      ? t("Leave the top right empty. Paint only the bottom and left arms of the corner.")
      : t("The corner piece covers the lower right, which has to stay empty. Ask for only the top left corner, as an L."),
  };

  async function upload(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    onUploading(true);
    setError("");
    const outcome = await keepThemePicture(slot, file, t("Could not reach the server. The picture was not kept; try again."));
    setBusy(false);
    onUploading(false);
    if ("kept" in outcome) onChange(outcome.kept);
    else setError("problem" in outcome ? said[outcome.problem] : outcome.error);
  }
  function choose(picture: typeof NO_PICTURE | null) {
    setError("");
    onChange(picture);
  }

  const button = cn(ui.btnSmall, "px-2 py-1.5 text-xs pointer-coarse:min-h-10");
  return (
    <div role="group" aria-label={name} className="flex gap-3 rounded-lg border border-stone-700/60 bg-stone-950/40 p-3">
      <span className={cn("theme-slot-picture", (slot === "frame" || slot === "corner" || slot === "cornerLower") && "bg-contain")} style={shown ? { backgroundImage: `url("${variantUrl(shown, 256)}")` } : undefined} aria-hidden="true">
        {shown ? null : t("None", { context: "workshop.themes.picture" })}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <FieldLabel>{name}</FieldLabel>
        <p className="text-xs leading-5 text-stone-400">{hint}</p>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={button} disabled={busy} aria-busy={busy} aria-label={t("Upload a picture: {name}", { name })} onClick={() => input.current?.click()}>
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Upload className="size-3.5" aria-hidden="true" />} {t("Upload")}
          </button>
          <button
            type="button"
            className={button}
            aria-label={t("Copy a prompt: {name}", { name })}
            onClick={() => void copyText(THEME_PROMPTS[slot]).then((ok) => setCopied(ok ? t("Copied. Paste it into any image generator and fill in the [brackets].") : t("The clipboard refused the copy.")))}
          >
            <ClipboardCopy className="size-3.5" aria-hidden="true" /> {t("Copy a prompt")}
          </button>
          {shown ? (
            <button type="button" className={button} disabled={busy} aria-label={slot === "cornerLower" ? t("Mirror the top for {name}", { name }) : t("No picture: {name}", { name })} onClick={() => choose(NO_PICTURE)}>
              <X className="size-3.5" aria-hidden="true" /> {slot === "cornerLower" ? t("Mirror the top") : t("No picture")}
            </button>
          ) : null}
          {changed ? (
            <button type="button" className={button} disabled={busy} aria-label={t("Back to the original: {name}", { name })} onClick={() => choose(null)}>
              <RotateCcw className="size-3.5" aria-hidden="true" /> {t("Back to the original")}
            </button>
          ) : null}
        </div>
        <p className="text-xs leading-5 text-stone-400 empty:hidden" role="status">{copied}</p>
        {error ? <p className="text-xs leading-5 text-red-300" role="alert">{error}</p> : null}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          tabIndex={-1}
          aria-label={t("Picture file: {name}", { name })}
          onChange={(event) => {
            void upload(event.target.files?.[0]);
            // The same file again, after a fix, still counts as a change.
            event.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
