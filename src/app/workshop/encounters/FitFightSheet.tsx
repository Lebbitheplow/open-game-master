"use client";

import { ArrowRight, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Field } from "@/app/workshop/kit";
import type { PreparedEncounter } from "@/app/workshop/encounters/types";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import type { FitWant } from "@/lib/workshop/fit-fight-logic";

// "Fit to a party": a copy of a prepared fight made right for another number
// of heroes, another level or another difficulty. The server works out the
// roster (src/lib/dm/fit-encounter.ts); it shows here before and after, and
// the fight it came from stays as it is.

type Proposal = { plan: { fits: boolean; adjustedXp: number; verdict: string }; rows: Array<{ name: string; count: number; was: number; cr: string; wasCr: string }> };
type Asked = { size: number; level: number; want: FitWant };

export function FitFightSheet({ campaignId, encounter, party, onClose, onKept }: { campaignId: string; encounter: PreparedEncounter | null; party: { size: number; level: number }; onClose: () => void; onKept: (name: string) => void }) {
  const t = useT();
  return (
    <Sheet open={encounter !== null} onOpenChange={(open) => !open && onClose()} title={encounter ? t("Fit {name} to a party", { name: encounter.name }) : t("Fit to a party")} className="lg:w-[min(92vw,36rem)]">
      {encounter ? <FitForm key={encounter.id} campaignId={campaignId} encounter={encounter} party={party} onClose={onClose} onKept={onKept} /> : null}
    </Sheet>
  );
}

function FitForm({ campaignId, encounter, party, onClose, onKept }: { campaignId: string; encounter: PreparedEncounter; party: { size: number; level: number }; onClose: () => void; onKept: (name: string) => void }) {
  const t = useT();
  const [asked, setAsked] = useState<Asked>({ ...party, want: "medium" });
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const url = `/api/campaigns/${campaignId}/dm/encounter-templates/${encounter.id}/fit`;
  const put = (patch: Partial<Asked>) => setAsked((current) => ({ ...current, ...patch }));

  // Asked again a beat after the last press, so holding a stepper is one
  // question and not ten.
  useEffect(() => {
    let live = true;
    const timer = window.setTimeout(() => {
      void readWrite<{ proposal: Proposal }>(t, fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(asked) }), t("That fight could not be fitted.")).then((sent) => {
        if (!live) return;
        setError(sent.error ?? "");
        setProposal(sent.error === null ? sent.payload.proposal : null);
      });
    }, 200);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [asked, url, t]);

  const name = t("{name}, level {level}", { name: encounter.name, level: asked.level }).slice(0, 80);
  const same = proposal !== null && proposal.rows.every((row) => row.count === row.was && row.cr === row.wasCr);

  async function keep() {
    setBusy(true);
    setError("");
    try {
      const sent = await readWrite(t, fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...asked, keepAs: name }) }), t("That copy could not be made."));
      if (sent.error !== null) {
        setError(sent.error);
        return;
      }
      onKept(name);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4" data-testid="fit-fight">
      <div className="flex flex-wrap gap-4">
        <Field label={t("Heroes")}>
          <NumberStepper label={t("Heroes")} value={asked.size} min={1} max={8} onChange={(size) => put({ size })} />
        </Field>
        <Field label={t("Their level")}>
          <NumberStepper label={t("Their level")} value={asked.level} min={1} max={20} onChange={(level) => put({ level })} />
        </Field>
        <Field label={t("How hard")}>
          <SegmentedControl<FitWant>
            label={t("How hard")}
            value={asked.want}
            onChange={(want) => put({ want })}
            options={[
              { value: "easy", label: t("Easy") },
              { value: "medium", label: t("Medium") },
              { value: "hard", label: t("Hard") },
              { value: "deadly", label: t("Deadly") },
            ]}
            size="sm"
            className="w-fit max-w-full"
            optionClassName="pointer-coarse:min-h-10"
          />
        </Field>
      </div>

      {proposal ? (
        <div className="reveal flex flex-col gap-2">
          <ul className="stagger panel divide-y divide-stone-800/70 rounded-lg px-3 py-1 text-sm" aria-live="polite" data-testid="fit-rows">
            {proposal.rows.map((row, index) => (
              <li key={index} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-2">
                <span className="min-w-0 flex-1 text-stone-100">{row.name}</span>
                <Moved label={t("How many")} from={`x${row.was}`} to={`x${row.count}`} />
                <Moved label={t("Challenge")} from={t("CR {cr}", { cr: row.wasCr })} to={t("CR {cr}", { cr: row.cr })} />
              </li>
            ))}
          </ul>
          <p className={cn("text-xs", proposal.plan.fits ? "text-stone-400" : "text-amber-300")}>
            {proposal.plan.fits
              ? t("{xp} adjusted XP for {size} heroes at level {level}.", { xp: proposal.plan.adjustedXp.toLocaleString(), size: asked.size, level: asked.level })
              : t("This is the closest these creatures come: {xp} adjusted XP.", { xp: proposal.plan.adjustedXp.toLocaleString() })}
          </p>
          {proposal.rows.some((row) => row.cr !== row.wasCr) ? <p className="text-xs text-stone-500">{t("Creatures whose rating changes are added to your bestiary. The originals stay as they are.")}</p> : null}
        </div>
      ) : error ? null : (
        <p className="flex items-center gap-2 text-xs text-stone-500" aria-busy="true">
          <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> {t("Working out the roster...")}
        </p>
      )}
      {error ? <p role="alert" className="motion-shake text-xs text-red-400">{error}</p> : null}
      {same ? <p className="text-xs text-stone-400">{t("It already fits that party as it is.")}</p> : null}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy || !proposal || same} aria-busy={busy} onClick={() => void keep()} className={ui.btnPrimary} data-testid="fit-keep">
          {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : null} {t("Keep as a copy")}
        </button>
        <button type="button" onClick={onClose} className={ui.btnSecondary}>
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

function Moved({ label, from, to }: { label: string; from: string; to: string }) {
  const moved = from !== to;
  return (
    <span className="flex items-center gap-1 text-xs tabular-nums" title={label}>
      {moved ? (
        <>
          <span className="text-stone-500">{from}</span>
          <ArrowRight className="size-3 text-stone-600" aria-hidden="true" />
        </>
      ) : null}
      <span key={to} className={cn("count-pop", moved ? "text-amber-100" : "text-stone-400")}>{to}</span>
    </span>
  );
}
