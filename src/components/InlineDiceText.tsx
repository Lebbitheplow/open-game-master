"use client";

import { Fragment, useState } from "react";
import { cn } from "@/lib/cn";
import { rollExpression } from "@/lib/dice";
import { inlinePieces, type InlineDie } from "@/lib/dm/inline-dice-logic";
import { useT } from "@/lib/locale";

// Prose with its [[1d6]] dice drawn as rolls you can tap (inline-dice-logic.ts).
// During prep a tap rolls in the page, to see what the sentence comes to;
// at a table the caller passes `onRoll`, which rolls on the server's dice and
// keeps the number with the entry, and `totals`, the numbers already kept,
// which are the ones the storyteller read.

export function InlineDiceText({
  text,
  totals,
  onRoll,
  className,
}: {
  text: string;
  totals?: Record<number, number>;
  // Rolls one die for real and answers its total, or null when it failed.
  onRoll?: (die: InlineDie) => Promise<number | null>;
  className?: string;
}) {
  const t = useT();
  const [local, setLocal] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const shown = { ...(totals ?? {}), ...local };

  async function roll(die: InlineDie) {
    if (busy !== null) return;
    if (!onRoll) {
      setLocal((current) => ({ ...current, [die.index]: rollExpression(die.expression).total }));
      return;
    }
    setBusy(die.index);
    try {
      const total = await onRoll(die);
      if (total !== null) setLocal((current) => ({ ...current, [die.index]: total }));
    } finally {
      setBusy(null);
    }
  }

  return (
    <span className={className}>
      {inlinePieces(text).map((piece, index) =>
        piece.kind === "text" ? (
          <Fragment key={index}>{piece.text}</Fragment>
        ) : (
          <button
            key={index}
            type="button"
            onClick={() => void roll(piece)}
            aria-busy={busy === piece.index}
            aria-label={
              shown[piece.index] !== undefined
                ? t("{expression} came to {total}. Roll it again", { expression: piece.expression, total: shown[piece.index] })
                : t("Roll {expression}", { expression: piece.expression })
            }
            data-testid="inline-die"
            className={cn(
              "motion-press mx-0.5 inline-flex min-h-7 items-baseline gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 align-baseline font-code text-[0.9em] text-amber-200",
              "hover:border-amber-400/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400",
            )}
          >
            <span aria-hidden="true">{piece.expression}</span>
            {shown[piece.index] !== undefined ? (
              <span key={shown[piece.index]} aria-hidden="true" className="count-pop inline-block font-display text-amber-50">
                = {shown[piece.index]}
              </span>
            ) : null}
          </button>
        ),
      )}
    </span>
  );
}
