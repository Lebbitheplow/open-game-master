"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ChevronDown, FileCode, FileDown, FileText, FileType, type LucideIcon } from "lucide-react";
import { Suspense, forwardRef, useState, type ButtonHTMLAttributes } from "react";
import { useT } from "@/lib/locale";
import { GameIcon } from "@/components/ui/GameIcon";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { preloadable } from "@/lib/preloadable";

// The dialog is its own download: the home page shows this button on every
// campaign tile, and the dialog (formats, sections, sessions, the job's
// progress) would otherwise ride on the home page's first load. Pointing at
// or focusing the button fetches it, so it is here by the click.
export const ExportDialog = preloadable(() => import("./ExportDialog").then((module) => module.ExportDialog));

// The story export, shared by the campaign Story tab and the homepage
// campaign tile. On a host with the export dialog it opens that dialog
// (formats, sections, one session or the whole campaign); an older host
// only knows the three-format download, so the menu stays there.

type LegacyFormat = "html" | "odt" | "docx";

const OPTIONS: { format: LegacyFormat; labelKey: string; hintKey: string; icon: LucideIcon }[] = [
  { format: "html", labelKey: "HTML page", hintKey: "Opens in any browser", icon: FileCode },
  { format: "odt", labelKey: "OpenDocument (.odt)", hintKey: "LibreOffice Writer", icon: FileType },
  { format: "docx", labelKey: "Word (.docx)", hintKey: "Microsoft Word", icon: FileText },
];

function triggerDownload(campaignId: string, format: LegacyFormat) {
  const anchor = document.createElement("a");
  anchor.href = `/api/campaigns/${campaignId}/export?format=${format}`;
  anchor.download = "";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

// The door, as a button the Radix menu (an older host) can also wear: it
// forwards the menu's own props and ref.
const Trigger = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant: "button" | "tile-icon"; chevron: boolean }>(function Trigger(
  { variant, chevron, onClick, onPointerDown, ...rest },
  ref,
) {
  const t = useT();
  return variant === "tile-icon" ? (
    <button
      ref={ref}
      type="button"
      aria-label={t("Export this campaign's story")}
      {...rest}
      // The tile is a link; keep the press from navigating the card.
      onPointerDown={(event) => {
        event.stopPropagation();
        onPointerDown?.(event);
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onClick?.(event);
      }}
      className={cn(ui.iconAction, "hover:text-amber-300")}
    >
      <FileDown className="size-4" />
    </button>
  ) : (
    <button ref={ref} type="button" {...rest} onPointerDown={onPointerDown} onClick={onClick} className={cn(ui.btnSmall, "w-full justify-center")}>
      <GameIcon icon={{ kind: "glyph", key: "tab-story" }} size="size-5" /> {t("Export story")} {chevron ? <ChevronDown className="size-3" /> : null}
    </button>
  );
});

export function ExportMenu({
  campaignId,
  variant = "button",
  steersStory = false,
}: {
  campaignId: string;
  variant?: "button" | "tile-icon";
  // Whoever steers the story may also take the GM's copy.
  steersStory?: boolean;
}) {
  const t = useT();
  const dialog = hostOffers(useCapabilities(), "transcriptView");
  const [open, setOpen] = useState(false);
  // Mounted from the first open on, so closing still plays its way out.
  const [opened, setOpened] = useState(false);
  if (dialog) {
    const preload = () => void ExportDialog.preload().catch(() => undefined);
    return (
      <>
        <Trigger
          variant={variant}
          chevron={false}
          onPointerEnter={preload}
          onFocus={preload}
          onClick={() => {
            setOpened(true);
            setOpen(true);
          }}
        />
        {opened ? (
          <Suspense fallback={null}>
            <ExportDialog open={open} onOpenChange={setOpen} campaignId={campaignId} steersStory={steersStory} />
          </Suspense>
        ) : null}
      </>
    );
  }
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Trigger variant={variant} chevron />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" sideOffset={6} className="panel z-50 min-w-56 rounded-lg p-1.5">
          <DropdownMenu.Label className="ctx-menu-label gold-title">{t("Export story as")}</DropdownMenu.Label>
          {OPTIONS.map((option) => (
            <DropdownMenu.Item key={option.format} onSelect={() => triggerDownload(campaignId, option.format)} className="session-menu-row">
              <option.icon className="size-4 shrink-0 text-amber-300/80" />
              <span className="min-w-0">
                {t(option.labelKey)}
                <span className="session-menu-hint">{t(option.hintKey)}</span>
              </span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
