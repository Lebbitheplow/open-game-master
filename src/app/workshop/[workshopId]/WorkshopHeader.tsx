"use client";

import { ArrowLeft, CircleHelp, Copy, Loader2, Pencil, Trash2, Users } from "lucide-react";
import { cn } from "@/lib/cn";
import { headIcon } from "@/app/workshop/kit";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Suspense, lazy, useState } from "react";
import { ui } from "@/lib/ui";
import { ImportBundleButton } from "@/app/workshop/ImportBundleButton";
import { PdfImportButton } from "@/app/workshop/pdf-import/PdfImportButton";
import { AddonImportButton } from "@/app/workshop/AddonImportButton";
import { QuickBookButton } from "@/app/workshop/book/QuickBook";
import type { WorkshopSummary } from "@/app/workshop/types";
import { CreateButton } from "@/app/workshop/[workshopId]/CreateChooser";
import { SafetyCopies } from "@/app/workshop/[workshopId]/SafetyCopies";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The co-authors dialog loads the first time it is opened, and stays
// mounted after so it animates closed; most workshops are never shared.
const CoauthorsDialog = lazy(() => import("@/app/workshop/coauthors/CoauthorsDialog").then((module) => ({ default: module.CoauthorsDialog })));

// The hub's masthead: the way back to the shelf, the workshop's name
// (editable in place), and the four things that act on the workshop as a
// whole. Duplicate, Delete and Import a bundle speak to the same routes the
// shelf does, so a DM never has to leave the workshop to copy or retire it.

export function WorkshopHeader({
  workshop,
  onRenamed,
  onHelp,
  onCreate,
  onRestored,
  onCoauthors,
}: {
  workshop: WorkshopSummary;
  // A safety copy was restored (SafetyCopies.tsx).
  onRestored?: () => void;
  // How many write in it beside the owner, after the co-author list changed.
  onCoauthors: (count: number) => void;
  onRenamed: (title: string) => void;
  onHelp: () => void;
  // The Create chooser (CreateChooser.tsx).
  onCreate: () => void;
}) {
  const t = useT();
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState("");
  const [cloning, setCloning] = useState(false);
  const [coauthorsOpen, setCoauthorsOpen] = useState(false);
  const [coauthorsMounted, setCoauthorsMounted] = useState(false);
  if (coauthorsOpen && !coauthorsMounted) setCoauthorsMounted(true);
  const coauthorsOffered = hostOffers(useCapabilities(), "workshopCoauthors");
  // A co-author edits it; deleting or copying it out stays the owner's
  // (src/lib/workshop/coauthors-logic.ts).
  const owner = (workshop.access ?? "owner") === "owner";

  // Inline rename over the PATCH that has existed since the shelf shipped;
  // the title is merged locally rather than replaced with the response so
  // the contents counts already on screen are not clobbered.
  async function saveTitle() {
    const title = titleDraft.trim();
    setRenaming(false);
    if (!title || title === workshop.title) {
      return;
    }
    const response = await fetch(`/api/workshops/${workshop.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    });
    if (response.ok) {
      onRenamed(title);
    }
  }

  // A copy of the workshop and everything in it, board included
  // (src/lib/db/campaign-clone.ts). From inside a workshop the natural next
  // step is to work on the copy, so that is where this lands.
  async function clone() {
    setCloning(true);
    try {
      const response = await fetch(`/api/campaigns/${workshop.id}/clone`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.campaign?.id) {
        router.push(`/workshop/${data.campaign.id}`);
      }
    } finally {
      setCloning(false);
    }
  }

  async function remove() {
    if (
      !await appConfirm(
        t("Delete \"{name}\"? Every map, NPC, table and note in it is lost. Anything already imported into a campaign stays there.", { name: workshop.title }),
      )
    ) {
      return;
    }
    const response = await fetch(`/api/workshops/${workshop.id}`, { method: "DELETE" });
    if (response.ok) {
      router.push("/workshop");
    }
  }

  return (
    <header className="mb-4 space-y-3">
      <Link
        href="/workshop"
        className="inline-flex items-center gap-1.5 text-sm text-stone-500 hover:text-amber-200"
      >
        <ArrowLeft className="size-4" /> {t("All workshops")}
      </Link>
      <div className="flex flex-wrap items-center gap-2">
        {renaming ? (
          <input
            value={titleDraft}
            maxLength={80}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the title box opens because the author just asked to rename the workshop
            autoFocus
            onChange={(event) => setTitleDraft(event.target.value)}
            onBlur={() => void saveTitle()}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                void saveTitle();
              }
              if (event.key === "Escape") {
                setRenaming(false);
              }
            }}
            aria-label={t("Workshop name")}
            className={cn(ui.input, "max-w-md font-display text-xl tracking-wide text-amber-50")}
          />
        ) : (
          <>
            <h1 className="gold-title font-display text-xl tracking-wide">{workshop.title}</h1>
            {!owner && workshop.ownerName ? (
              <span className="motion-pop rounded-md border border-sky-700/50 bg-sky-950/30 px-2 py-0.5 text-xs text-sky-200" data-testid="shared-by">
                {t("Shared with you by {name}", { name: workshop.ownerName })}
              </span>
            ) : null}
            <button
              type="button"
              aria-label={t("Rename this workshop")}
              onClick={() => {
                setTitleDraft(workshop.title);
                setRenaming(true);
              }}
              className={cn(ui.iconAction, "grid size-9 place-items-center opacity-100 text-stone-500")}
            >
              <Pencil className="size-3.5" />
            </button>
          </>
        )}
        <div className="ml-auto flex items-center gap-1" data-tour="hub-actions">
          <button
            type="button"
            aria-label={t("How workshops work")}
            title={t("Guides and tours")}
            onClick={onHelp}
            data-tour="hub-help"
            className={cn(ui.iconAction, headIcon)}
          >
            <CircleHelp className="size-4" />
          </button>
          {coauthorsOffered ? (
            <button
              type="button"
              onClick={() => setCoauthorsOpen(true)}
              aria-label={owner ? t("Co-authors: invite someone to edit this workshop") : t("Co-authors: who writes in this workshop")}
              title={t("Co-authors")}
              data-testid="open-coauthors"
              className={cn(ui.iconAction, headIcon, "relative")}
            >
              <Users className="size-4" />
              {workshop.coauthors ? (
                <span key={workshop.coauthors} className="motion-pop absolute -right-0.5 -top-0.5 grid min-w-4 place-items-center rounded-full bg-sky-600 px-1 text-[10px] text-white" aria-hidden="true">
                  {workshop.coauthors}
                </span>
              ) : null}
            </button>
          ) : null}
          {owner ? (
          <>
          <button
            type="button"
            disabled={cloning}
            onClick={() => void clone()}
            aria-label={t("Duplicate {name}", { name: workshop.title })}
            title={t("Duplicate this workshop and everything in it")}
            className={cn(ui.iconAction, headIcon, "disabled:opacity-50")}
          >
            {cloning ? <Loader2 className="size-4 animate-spin" /> : <Copy className="size-4" />}
          </button>
          <SafetyCopies workshopId={workshop.id} onRestored={onRestored} />
          <button
            type="button"
            onClick={() => void remove()}
            aria-label={t("Delete {name}", { name: workshop.title })}
            title={t("Delete this workshop")}
            className={cn(ui.iconAction, headIcon, "hover:text-red-300")}
          >
            <Trash2 className="size-4" />
          </button>
          </>
          ) : null}
        </div>
      </div>
      {coauthorsOffered && coauthorsMounted ? (
        <Suspense fallback={null}>
          <CoauthorsDialog workshopId={workshop.id} title={workshop.title} open={coauthorsOpen} onOpenChange={setCoauthorsOpen} onChanged={onCoauthors} />
        </Suspense>
      ) : null}
      {/* A PDF being read puts its progress under its button, and a row that
          stretches its items drew every other button as tall as that. */}
      <div className="flex flex-wrap items-start gap-2">
        <CreateButton onClick={onCreate} />
        <div data-tour="hub-import" className="flex w-fit flex-wrap items-start gap-2">
          <ImportBundleButton label={t("Import a bundle")} className={ui.btnSmall} />
          <PdfImportButton className={ui.btnSmall} />
          <AddonImportButton className={ui.btnSmall} />
        </div>
        <QuickBookButton workshopId={workshop.id} className="min-h-10 sm:min-h-0" />
      </div>
    </header>
  );
}
