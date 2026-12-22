"use client";

import { Info, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { toneFor } from "@/app/workshop/encounters/EncounterRows";
import { EncounterWarningList } from "@/app/workshop/encounters/EncounterWarningList";
import { classDisplayNameFor } from "@/lib/characters/class-words";
import { cn } from "@/lib/cn";
import { readLoad } from "@/lib/load-state";
import { useT, useTp } from "@/lib/locale";
import type { FightSimResult, SimRow } from "@/lib/workshop/fight-sim";

// What the Test fight sheet shows before anyone sits down: the fight played
// out a few hundred times by the rules against the party the sheet has
// picked, from the moment it has picked (src/lib/workshop/fight-sim.ts).
// It reads as the answer to the questions an author brings to a test: does
// the party win, does anybody drop or die, how long does it take, and what
// if one fewer or one more hero turns up. The XP budget's own word sits
// beside the played-out one, so a fight the budget misjudges shows it.
//
// The numbers follow the sheet: a changed party, ally or moment plays the
// fights again, after a short pause so ticking three boxes asks once.

export type SimRequest = {
  templateId?: string;
  creature?: { monster: string; count: number };
  party: { kind: "stand-ins"; allyIds?: string[] } | { kind: "characters"; characterIds: string[]; allyIds?: string[] };
  condition: "fresh" | "rested" | "worn";
};

const percent = (count: number, runs: number) => `${runs ? Math.round((count / runs) * 100) : 0}%`;

function Tile({ label, value, detail, index, bar }: { label: string; value: string; detail?: string; index: number; bar?: { share: number; tone: string } }) {
  return (
    <div className="animate-fade-up rounded-md border border-stone-800 bg-stone-950/60 px-2 py-1.5" style={{ animationDelay: `${index * 60}ms` }}>
      <p className="font-display text-lg leading-tight text-amber-100">{value}</p>
      <p className="text-[11px] text-stone-400">{label}</p>
      {detail ? <p className="text-[10px] text-stone-500">{detail}</p> : null}
      {bar ? (
        <div className="mt-1 h-1 overflow-hidden rounded-full bg-stone-800" aria-hidden="true">
          <div className={cn("h-full rounded-full transition-[width] duration-700 ease-out", bar.tone)} style={{ width: `${Math.round(bar.share * 100)}%` }} />
        </div>
      ) : null}
    </div>
  );
}

export function FightSimReadout({ workshopId, request }: { workshopId: string; request: SimRequest | null }) {
  const t = useT();
  const tp = useTp();
  const [result, setResult] = useState<FightSimResult | null>(null);
  const [error, setError] = useState("");
  const key = request ? JSON.stringify(request) : "";
  // The question the numbers on show answer; until the sheet's current one
  // is answered, they are the last answer, dimmed.
  const [answered, setAnswered] = useState("");
  const busy = Boolean(key) && answered !== key;

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void readLoad<FightSimResult>(
        t,
        fetch(`/api/workshops/${workshopId}/fight-sim`, { method: "POST", headers: { "Content-Type": "application/json" }, body: key }),
        t("The fight's numbers"),
      ).then((read) => {
        if (cancelled) return;
        setAnswered(key);
        setError(read.error ?? "");
        if (read.payload) setResult(read.payload);
      });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [key, workshopId, t]);

  if (!request) return null;
  const main = result?.rows.find((row) => row.picked) ?? result?.rows[0] ?? null;
  const summary = main?.summary ?? null;
  const tone = summary ? toneFor(summary.verdict.replace(/_/g, " ")) : null;
  const atRisk = summary ? [...summary.heroes].filter((hero) => hero.downed > 0).sort((a, b) => b.downed - a.downed).slice(0, 2) : [];
  const heading = t("Played out {count} times", { count: result?.runs ?? 200 });
  // The played-out band in the XP budget's own words, so the two compare.
  const words: Record<SimRow["budget"], string> = {
    trivial: t("Trivial", { context: "fight.difficulty" }),
    easy: t("Easy", { context: "fight.difficulty" }),
    medium: t("Medium", { context: "fight.difficulty" }),
    hard: t("Hard", { context: "fight.difficulty" }),
    deadly: t("Deadly", { context: "fight.difficulty" }),
    beyond_deadly: t("The party loses"),
  };

  return (
    <section className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/40 p-3" aria-label={heading} aria-busy={busy} data-testid="fight-sim">
      <div className="flex items-center gap-2">
        <h4 className="font-display text-xs uppercase tracking-[0.14em] text-amber-200/90">{heading}</h4>
        {busy ? <Loader2 className="size-3.5 animate-spin text-stone-400" aria-label={t("Playing it out...")} /> : null}
      </div>
      {error ? <PanelError>{error}</PanelError> : null}
      {!summary ? (
        busy ? <p className="text-xs text-stone-400">{t("Playing it out...")}</p> : null
      ) : (
        <div className={cn("space-y-2 transition-opacity duration-300", busy && "opacity-60")} data-sim-verdict={summary.verdict}>
          <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm text-stone-200">
            <span className={cn("rounded-sm border px-1.5 py-0.5 font-display text-xs tracking-wider", tone?.pill)}>{words[summary.verdict]}</span>
            <span className="text-xs text-stone-400">
              {t("as played. By the XP budget: {word}.", { word: words[main?.budget ?? "medium"] })}
            </span>
          </p>
          {main?.refused ? (
            <p className="reveal rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1.5 text-xs text-red-200" data-testid="fight-sim-refused">
              {t("A table would refuse to start this fight for this party: it is past what this workshop's difficulty allows. Use fewer or weaker foes, or test a larger party.")}
            </p>
          ) : null}
          <div className="stagger-up grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Tile index={0} label={t("the party wins")} value={percent(summary.won, summary.runs)} bar={{ share: summary.runs ? summary.won / summary.runs : 0, tone: tone?.bar ?? "bg-amber-300" }} />
            <Tile index={1} label={t("someone drops")} value={percent(summary.someoneDowned, summary.runs)} />
            <Tile index={2} label={t("a hero dies")} value={percent(summary.someoneDied, summary.runs)} />
            <Tile
              index={3}
              label={t("rounds")}
              value={String(summary.rounds.median)}
              detail={summary.rounds.high > summary.rounds.low ? t("most {low} to {high}", { low: summary.rounds.low, high: summary.rounds.high }) : undefined}
            />
          </div>
          {summary.won ? (
            <p className="reveal text-xs text-stone-400">
              {summary.slotsSpent === null
                ? t("A won fight leaves them {hp} of the hit points they came in with.", { hp: `${Math.round(summary.hpLeft * 100)}%` })
                : t("A won fight leaves them {hp} of the hit points they came in with, and spends {slots} of their spell slots.", {
                    hp: `${Math.round(summary.hpLeft * 100)}%`,
                    slots: `${Math.round(summary.slotsSpent * 100)}%`,
                  })}
            </p>
          ) : null}
          <EncounterWarningList warnings={result?.warnings} workshopId={workshopId} />
          {atRisk.length ? (
            <p className="reveal text-xs text-stone-400" data-testid="fight-sim-risk">
              {t("Most at risk: {list}.", {
                list: atRisk.map((hero) => t("{name} ({role}) drops in {share}", { name: hero.name, role: classDisplayNameFor(hero.className, t.locale) || hero.className, share: percent(hero.downed, summary.runs) })).join("; "),
              })}
            </p>
          ) : null}
          {result && result.rows.length > 1 ? (
            <table className="reveal w-full text-left text-xs" data-testid="fight-sim-sizes">
              <caption className="pb-1 text-left text-[11px] text-stone-500">{t("If fewer or more heroes turn up")}</caption>
              <thead>
                {/* Each column keeps a gap to the next: at phone width the
                    spaced capitals ran together as "WINSDROPSDEATHS". */}
                <tr className="text-[10px] uppercase tracking-[0.12em] text-stone-500">
                  <th scope="col" className="py-0.5 pr-2 font-normal">{t("Party")}</th>
                  <th scope="col" className="py-0.5 pr-2 font-normal">{t("Wins")}</th>
                  <th scope="col" className="py-0.5 pr-2 font-normal">{t("Drops")}</th>
                  <th scope="col" className="py-0.5 pr-2 font-normal">{t("Deaths")}</th>
                  <th scope="col" className="py-0.5 font-normal">{t("Plays as")}</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.size} className={cn("border-t border-stone-800/80", row.picked ? "text-amber-100" : "text-stone-300")} data-sim-size={row.size}>
                    <th scope="row" className="py-1 pr-2 font-normal">
                      {tp("{count} hero", "{count} heroes", { count: row.size })}
                      {row.picked ? <span className="text-stone-500"> {t("(this workshop's)")}</span> : null}
                    </th>
                    <td className="py-1 pr-2">{percent(row.summary.won, row.summary.runs)}</td>
                    <td className="py-1 pr-2">{percent(row.summary.someoneDowned, row.summary.runs)}</td>
                    <td className="py-1 pr-2">{percent(row.summary.someoneDied, row.summary.runs)}</td>
                    <td className="py-1">
                      <span className={cn("rounded-sm border px-1 font-display text-[10px] tracking-wider", toneFor(row.summary.verdict.replace(/_/g, " ")).pill)}>
                        {words[row.summary.verdict]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
          <p className="flex items-start gap-1.5 text-[11px] text-stone-500">
            <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
            {t("Played by plain tactics: focus the weakest foe, pick up the fallen, spend spells when they matter. No movement, cover, reactions, conditions or spells that do not deal damage or heal, so a real party usually does a little better.")}
          </p>
        </div>
      )}
    </section>
  );
}
