"use client";

import { useState } from "react";
import { Dices } from "lucide-react";
import { cn } from "@/lib/cn";
import { rollExpression, type RollResult } from "@/lib/dice";
import { useT } from "@/lib/locale";
import { rollParts } from "@/lib/workshop/roll-text-logic";

// A printed line with its rolls live, for prep: a tap on "+4 to hit" or on
// "9 (2d6 + 2)" rolls it with the table's own dice engine and the result
// pops in beside it, kept until the next roll. Nothing is sent anywhere:
// at the table the engine rolls these itself, so this is the workshop's
// and the GM's bestiary's alone (PrintedBlockView, EntryPrintedView).

// "[4, 3] + 2": each die's face, then the flat part.
function faces(result: RollResult): string {
  return result.terms
    .map((term, index) => {
      const sign = term.sign < 0 ? "− " : index ? "+ " : "";
      return term.kind === "dice" ? `${sign}[${term.dice.filter((die) => die.kept).map((die) => die.value).join(", ")}]` : `${sign}${term.value}`;
    })
    .join(" ");
}

function Roll({ text, expression, kind }: { text: string; expression: string; kind: "attack" | "damage" }) {
  const t = useT();
  const [result, setResult] = useState<{ total: number; crit?: string; detail: string; n: number } | null>(null);
  const roll = () => {
    const rolled = rollExpression(expression);
    setResult((before) => ({ total: rolled.total, crit: rolled.crit, detail: faces(rolled), n: (before?.n ?? 0) + 1 }));
  };
  return (
    <>
      <button
        type="button"
        onClick={roll}
        className="motion-press inline-flex items-baseline gap-0.5 rounded px-0.5 text-amber-200 underline decoration-amber-400/50 decoration-dotted underline-offset-2 hover:bg-amber-400/10 hover:text-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60"
        aria-label={kind === "attack" ? t("Roll {expression} to hit", { expression }) : t("Roll {expression} damage", { expression })}
        data-roll={expression}
      >
        <Dices className="size-3 self-center opacity-70" aria-hidden="true" />
        {text}
      </button>
      {result ? (
        <span
          key={result.n}
          role="status"
          title={result.detail}
          data-testid="roll-result"
          className={cn(
            "motion-pop ml-1 inline-flex items-baseline rounded-full border px-1.5 font-display text-[11px] tabular-nums",
            result.crit === "nat20" ? "border-emerald-400/60 bg-emerald-950/60 text-emerald-200" : result.crit === "nat1" ? "border-red-400/60 bg-red-950/60 text-red-200" : "border-amber-400/40 bg-amber-950/50 text-amber-100",
          )}
        >
          {result.crit === "nat20" ? t("{total}, a natural 20", { total: result.total }) : result.crit === "nat1" ? t("{total}, a natural 1", { total: result.total }) : `= ${result.total}`}
        </span>
      ) : null}
    </>
  );
}

export function RollableText({ text, className }: { text: string; className?: string }) {
  const parts = rollParts(text);
  return (
    <span className={className}>
      {parts.map((part, index) => ("roll" in part ? <Roll key={index} text={part.text} expression={part.roll.expression} kind={part.roll.kind} /> : <span key={index}>{part.text}</span>))}
    </span>
  );
}
