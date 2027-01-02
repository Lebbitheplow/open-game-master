"use client";

import { lazy, Suspense, useState } from "react";
import { BookOpen } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

const QuickBookDialog = lazy(() => import("./QuickBookDialog").then((module) => ({ default: module.QuickBookDialog })));

// The whole workshop as a PDF in one press, with nothing to fill in or
// choose first. "Download a PDF book" in Share is the one with credits and a
// choice of what goes in.
export function QuickBookButton({ workshopId, className }: { workshopId: string; className?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!hostOffers(useCapabilities(), "quickBook")) return null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} title={t("The whole workshop as a PDF book, in its theme")} className={cn(ui.btnSmall, className)} data-testid="quick-book">
        <BookOpen className="size-3.5" aria-hidden="true" /> {t("Quick PDF export")}
      </button>
      {open ? (
        <Suspense fallback={null}>
          <QuickBookDialog workshopId={workshopId} onOpenChange={setOpen} />
        </Suspense>
      ) : null}
    </>
  );
}
