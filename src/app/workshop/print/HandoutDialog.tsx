"use client";

import { Presentation, ScrollText } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Markdown } from "@/components/ui/Markdown";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { HandoutVerdict } from "@/lib/book/card-logic";
import { PrintCardControls } from "@/app/workshop/print/PrintCardControls";

// "Handout" for a lore or World entry: what the players would be handed,
// shown first exactly as it prints (only the words they may read, its
// picture and the fields everyone sees), then printed, saved as a picture,
// or, at a table, shown to the players now through the table's own handout
// (show_handout, the Lore panel's "Show this now"). An entry for the GM's
// eyes alone says why it makes no handout and how to change that.

export function HandoutDialog({
  open,
  onOpenChange,
  verdict,
  onShow,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  verdict: HandoutVerdict;
  // At a table, the GM's way to put it in front of the players.
  onShow?: () => void;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("Handout")} icon={<ScrollText className="size-4" aria-hidden="true" />}>
      <div className="flex flex-col gap-3" data-testid="handout-dialog">
        {"refused" in verdict ? (
          <p role="alert" className="motion-shake text-sm text-amber-300">
            {t(verdict.refused)}
          </p>
        ) : (
          <>
            <div className={cn("reveal max-h-[45vh] overflow-y-auto", verdict.card.kind === "handout" && verdict.card.style === "notice" ? "notice" : "parchment")} data-testid="handout-preview">
              {verdict.card.kind === "handout" ? (
                <>
                  {verdict.card.eyebrow ? <p className="text-center font-display text-[10px] uppercase tracking-[0.2em] opacity-70">{verdict.card.eyebrow}</p> : null}
                  <p className="text-center font-display text-xl tracking-wide">{verdict.card.title}</p>
                  {verdict.card.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- an uploaded picture the host serves as it is
                    <img src={verdict.card.image} alt="" className="mx-auto my-2 max-h-40 rounded border border-amber-700/50 object-contain" />
                  ) : null}
                  {verdict.card.facts.length ? (
                    <dl className="my-2 space-y-0.5 text-sm">
                      {verdict.card.facts.map((fact) => (
                        <div key={fact.label} className="flex gap-1.5">
                          <dt className="font-semibold">{fact.label}</dt>
                          <dd>{fact.text}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  {/* The paper is the box around it; its words take the paper's ink. */}
                  <Markdown source={verdict.card.body || t("Nothing written yet.")} className="text-inherit text-[13px] leading-6" />
                </>
              ) : null}
            </div>
            <p className="text-xs text-stone-400">{t("Only what the players may read: secret passages, the hidden truth, notes and fields kept for you are left out.")}</p>
            <PrintCardControls card={() => verdict.card} testId="handout-print" printLabel={t("Print handout")} />
            {onShow ? (
              <button type="button" onClick={onShow} className={cn(ui.btnSecondary, "motion-press min-h-[40px] w-fit gap-1.5")} data-testid="handout-show">
                <Presentation className="size-3.5" aria-hidden="true" /> {t("Show this now")}
              </button>
            ) : null}
          </>
        )}
      </div>
    </Dialog>
  );
}
