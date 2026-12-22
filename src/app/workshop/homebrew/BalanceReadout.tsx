"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Lightbulb, Scale } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { adviseHomebrew, type AdvisedKind } from "@/lib/workshop/balance-advice";
import type { BalanceAdvice, BalanceFactor, BalanceTone } from "@/lib/workshop/balance-stats-logic";

// The balance advisor beside "What the table resolves": what a spell, an
// item or a feat reads as against the published ones, every part shown, and
// one change for each part far out of line (src/lib/workshop/balance-*-logic.ts).
// Advice only: it never refuses and never holds up a save. The read sits in
// one line that follows every keystroke; the working opens under it, the
// way the bestiary shows a creature's challenge rating.

const TONE: Record<BalanceTone, { pill: string; word: (t: ReturnType<typeof useT>) => string }> = {
  typical: { pill: "border-emerald-500/40 bg-emerald-500/10 text-emerald-200", word: (t) => t("Balanced", { context: "workshop.balance.tone" }) },
  strong: { pill: "border-amber-500/40 bg-amber-500/10 text-amber-200", word: (t) => t("Strong", { context: "workshop.balance.tone" }) },
  over: { pill: "border-red-500/40 bg-red-500/10 text-red-200", word: (t) => t("Too strong", { context: "workshop.balance.tone" }) },
  under: { pill: "border-sky-500/40 bg-sky-500/10 text-sky-200", word: (t) => t("Weak", { context: "workshop.balance.tone" }) },
  unread: { pill: "border-stone-600/60 bg-stone-800/60 text-stone-300", word: (t) => t("Not weighed", { context: "workshop.balance.tone" }) },
};

const VERDICT_TONE: Record<BalanceFactor["verdict"], string> = {
  high: "text-red-200",
  low: "text-sky-200",
  typical: "text-stone-200",
  none: "text-stone-300",
};

function Push({ push }: { push: number }) {
  const t = useT();
  if (!push || Math.abs(push) < 0.05) return null;
  const up = push > 0;
  return (
    <span className={cn("rounded-sm px-1 text-[10px] tabular-nums", up ? "bg-amber-500/10 text-amber-200" : "bg-sky-500/10 text-sky-200")} title={t("How far this part moves the read")}>
      {up ? "+" : ""}
      {push.toFixed(1)}
    </span>
  );
}

function FactorRow({ factor, index }: { factor: BalanceFactor; index: number }) {
  const t = useT();
  return (
    <li className="animate-fade-up space-y-1 border-t border-stone-800/80 py-1.5 first:border-t-0" style={{ animationDelay: `${index * 35}ms` }} data-balance-factor={factor.id} data-verdict={factor.verdict}>
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-xs text-stone-300">{factor.label}</span>
        <span className={cn("text-xs font-medium tabular-nums", VERDICT_TONE[factor.verdict])}>{factor.value}</span>
        {factor.push !== undefined ? <Push push={factor.push} /> : null}
        {factor.median ? (
          <span className="ml-auto text-[11px] text-stone-500">
            {factor.range ? t("usual {median}, most {range}", { median: factor.median, range: factor.range }) : t("usual {median}", { median: factor.median })}
          </span>
        ) : null}
      </div>
      {factor.bar ? (
        <div className="relative h-1.5 rounded-full bg-stone-800" role="img" aria-label={t("{value} against a usual range of {range}", { value: factor.value, range: factor.range })}>
          <div className="bar-ease absolute inset-y-0 rounded-full bg-stone-600/70" style={{ left: `${factor.bar.low}%`, width: `${Math.max(1, factor.bar.high - factor.bar.low)}%` }} />
          <span className="absolute -top-0.5 h-2.5 w-px bg-stone-300/70" style={{ left: `${factor.bar.median}%` }} aria-hidden="true" />
          <span
            className={cn("bar-ease absolute -top-1 size-3.5 -translate-x-1/2 rounded-full border-2 border-stone-950 transition-[left] duration-500", factor.verdict === "high" ? "bg-red-300" : factor.verdict === "low" ? "bg-sky-300" : "bg-amber-200")}
            style={{ left: `${factor.bar.value}%` }}
            aria-hidden="true"
          />
        </div>
      ) : null}
    </li>
  );
}

export function BalanceReadout({ kind, name, data }: { kind: AdvisedKind; name: string; data: Record<string, unknown> }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const advice: BalanceAdvice = useMemo(() => adviseHomebrew(kind, name, data, t), [kind, name, data, t]);
  const tone = TONE[advice.tone];
  const working = `balance-working-${kind}`;
  return (
    <section className="panel space-y-2 rounded-lg px-3 py-2" aria-label={t("Balance")} data-testid="balance-readout" data-balance-tone={advice.tone}>
      <div className="flex flex-wrap items-center gap-2">
        <Scale className="size-4 shrink-0 text-amber-200/70" aria-hidden="true" />
        <span className="font-display text-xs tracking-wide text-amber-200/70">{t("Balance: ")}</span>
        <span key={advice.tone} className={cn("count-pop rounded-sm border px-1.5 py-0.5 font-display text-[10px] uppercase tracking-wider", tone.pill)}>
          {tone.word(t)}
        </span>
        <p key={advice.read} className="live-in min-w-0 flex-1 basis-full text-xs text-stone-200 sm:basis-auto" data-testid="balance-read">
          {advice.read}
        </p>
      </div>
      {advice.suggestions.length ? (
        <ul className="space-y-1" data-testid="balance-suggestions">
          {advice.suggestions.map((line) => (
            <li key={line} className="reveal flex items-start gap-1.5 text-xs text-amber-100">
              <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      ) : null}
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-controls={working}
        className="motion-press flex min-h-11 w-full items-center gap-1.5 rounded-md text-left text-xs text-stone-400 hover:text-amber-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 sm:min-h-8"
        data-testid="balance-toggle"
      >
        <ChevronDown className={cn("size-4 transition-transform duration-300", open && "rotate-180")} aria-hidden="true" />
        {open ? t("Hide the working") : t("Show the working: each part against the published ones")}
      </button>
      {open ? (
        <div id={working} className="reveal space-y-1.5">
          <ul className="space-y-0">
            {advice.factors.map((factor, index) => (
              <FactorRow key={factor.id} factor={factor} index={index} />
            ))}
          </ul>
          <p className="text-[11px] text-stone-500">
            {t("Compared with: {basis} The small numbers say how far each part moves the read. Advice only: nothing here stops a save.", { basis: advice.basis })}
          </p>
        </div>
      ) : null}
    </section>
  );
}
