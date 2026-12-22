"use client";

import { Undo2, UserMinus } from "lucide-react";
import { useCallback, useState } from "react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { cn } from "@/lib/cn";
import { offerCorrectionReason } from "@/lib/correction-offer";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// "Take out of the fight" on the screens (src/lib/dm/fight-removal.ts): one
// press picks a creature that should not be in this fight up off the table,
// and "Put back" sets it down where it stood. It is asked about first only
// when the creature has dealt or taken damage, which the server knows. The
// same entry sits in the GM's quick actions, on a token's dial and plate, and
// on the roster of whoever steers a table the AI runs.

export type Combatant = { id: string; name: string };

type Answer = { error?: string; confirm?: boolean; lastFoe?: boolean };

export type TakeOut = {
  // The table's host can do it: an older one leaves the entries out.
  offered: boolean;
  busy: boolean;
  error: string;
  takeOut: (creature: Combatant) => Promise<boolean>;
  putBack: (creature: Combatant) => Promise<boolean>;
};

export function useTakeOut(campaignId: string): TakeOut {
  const t = useT();
  const offered = hostOffers(useCapabilities(), "takeOutOfFight");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // One press's requests, with the controls held meanwhile.
  const run = useCallback(
    async (work: () => Promise<boolean>) => {
      setBusy(true);
      setError("");
      try {
        return await work();
      } catch {
        setError(t("Could not reach the table."));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [t],
  );

  const send = useCallback(
    async (body: { op: "take_out" | "put_back"; enemyId: string; confirm?: boolean }) => {
      const response = await fetch(`/api/campaigns/${campaignId}/encounter/take-out`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as Answer;
      if (response.ok) {
        offerCorrectionReason(campaignId, data);
      } else if (!data.confirm) {
        setError(data.error ?? t("The fight would not take that."));
      }
      return { ok: response.ok, data };
    },
    [campaignId, t],
  );

  const takeOut = useCallback(
    ({ id, name }: Combatant) =>
      run(async () => {
        let answer = await send({ op: "take_out", enemyId: id });
        if (answer.data.confirm) {
          const sure = await appConfirm(
            t("{name} has dealt or taken damage in this fight. Damage already done to the others stays. No XP is awarded for {name}, and you can put them back while the fight runs.", { name }),
            { title: t("Take {name} out of the fight?", { name }), actionLabel: t("Take out") },
          );
          if (!sure) {
            return false;
          }
          answer = await send({ op: "take_out", enemyId: id, confirm: true });
        }
        if (!answer.ok) {
          return false;
        }
        // No victory: the fight stays open, and calling it off is a choice.
        if (
          answer.data.lastFoe &&
          (await appConfirm(
            t("No foe is left standing. Call the fight off with no XP awarded? If you leave it open, you can put {name} back or bring in somebody else.", { name }),
            { title: t("Call the fight off?"), actionLabel: t("Call it off"), tone: "plain" },
          ))
        ) {
          const ended = await fetch(`/api/campaigns/${campaignId}/encounter`, { method: "DELETE" });
          if (!ended.ok) {
            const data = (await ended.json().catch(() => ({}))) as Answer;
            setError(data.error ?? t("The fight would not take that."));
          }
        }
        return true;
      }),
    [campaignId, run, send, t],
  );

  const putBack = useCallback(({ id }: Combatant) => run(async () => (await send({ op: "put_back", enemyId: id })).ok), [run, send]);

  return { offered, busy, error, takeOut, putBack };
}

// The entry itself, for a row or a plate that has no menu of its own.
export function TakeOutButton({
  creature,
  takeOut,
  words = false,
  onTaken,
  className,
}: {
  creature: Combatant;
  takeOut: TakeOut;
  // Said in full beside its picture, where there is room for it.
  words?: boolean;
  onTaken?: () => void;
  className?: string;
}) {
  const t = useT();
  const label = t("Take {name} out of the fight", { name: creature.name });
  return (
    <button
      type="button"
      data-take-out={creature.id}
      disabled={takeOut.busy}
      onClick={() => void takeOut.takeOut(creature).then((out) => out && onTaken?.())}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex min-h-10 min-w-10 shrink-0 items-center justify-center gap-1.5 rounded-md text-xs motion-press disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60",
        className,
      )}
    >
      <UserMinus aria-hidden="true" className="size-3.5 shrink-0" />
      {words ? <span className="min-w-0 break-words text-left">{label}</span> : null}
    </button>
  );
}

// Whoever was taken out of this fight, each with the way back.
export function TakenOutStrip({
  creatures,
  takeOut,
  className,
}: {
  creatures: PublicEncounter["takenOut"];
  takeOut: TakeOut;
  className?: string;
}) {
  const t = useT();
  if (!takeOut.offered || (!creatures?.length && !takeOut.error)) {
    return null;
  }
  return (
    <div className={cn("space-y-1", className)} data-taken-out="">
      {creatures?.length ? (
        <ul className="space-y-1" aria-label={t("Taken out of the fight")}>
          {creatures.map((creature) => (
            <li key={creature.id} className="reveal flex items-center gap-2 rounded-md border border-dashed border-stone-700 bg-stone-950/40 py-0.5 pl-2.5 pr-1 text-xs text-stone-400">
              <span className="min-w-0 flex-1 break-words">{t("{name} is out of the fight.", { name: creature.name })}</span>
              <button
                type="button"
                disabled={takeOut.busy}
                onClick={() => void takeOut.putBack(creature)}
                aria-label={t("Put {name} back in the fight", { name: creature.name })}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-amber-200 hover:text-amber-100 disabled:opacity-40 motion-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60"
              >
                <Undo2 aria-hidden="true" className="size-3.5" />
                {t("Put back")}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {takeOut.error ? <p role="alert" className="motion-shake text-[11px] text-red-400">{takeOut.error}</p> : null}
    </div>
  );
}
