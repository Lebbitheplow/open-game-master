"use client";

import { Loader2, RotateCcw, Undo2 } from "lucide-react";
import { useState } from "react";
import { askConcentrationSwap, isConcentrationQuestion } from "@/components/concentration-prompt";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { returnedLine } from "@/lib/i18n/line-readers";
import { useT } from "@/lib/locale";
import type { CampaignMessage } from "@/lib/db/messages";
import type { ConcentrationSwap } from "@/lib/dm/concentration-confirm-logic";

// A card the GM never carried out went back to its player (issue 570,
// src/lib/dm/turn-cards.ts giveCardsBack): its line says so, with why, instead of
// the story telling it as done. Nothing was spent, so the Hand deals the
// card again; its player can also play it again from here in one press,
// with the same sentence and the same choices.
type T = ReturnType<typeof useT>;

export function translateCardReturnedReason(t: T, raw: string): string {
  let m = /^(.+?) is (\d+) ft from (.+?), out of melee reach \((\d+) ft\)\.(.*)$/.exec(raw);
  if (m) {
    return t("{attacker} is {distance} ft from {target}, out of melee reach ({reach} ft).", {
      attacker: m[1],
      distance: m[2],
      target: m[3],
      reach: m[4],
    });
  }
  m = /^(.+?) is (\d+) ft from (.+?), beyond this attack's (\d+) ft maximum range\.(.*)$/.exec(raw);
  if (m) {
    return t("{attacker} is {distance} ft from {target}, beyond this attack's {range} ft maximum range.", {
      attacker: m[1],
      distance: m[2],
      target: m[3],
      range: m[4],
    });
  }
  return returnedLine(t, raw) ?? raw;
}

export function CardReturnedNote({ message, mine, name }: { message: CampaignMessage; mine: boolean; name: string }) {
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const t = useT();

  const playAgain = async () => {
    if (state !== "idle" || !message.intent) return;
    setState("sending");
    setError("");
    const post = (concentrationAck?: ConcentrationSwap) =>
      fetch(`/api/campaigns/${message.campaignId}/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // A card that went beside typed words is played again on its
          // own, under its own sentence: the words were answered already.
          content: message.intent?.attached ?? message.content,
          kind: "do",
          characterId: message.characterId ?? undefined,
          intent: { ...message.intent, attached: undefined },
          ...(concentrationAck ? { concentrationAck } : {}),
        }),
      });
    try {
      let response = await post();
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        // A cast that ends the spell held now is asked about, as in the Hand.
        const ack = isConcentrationQuestion(response.status, data) ? await askConcentrationSwap(data) : null;
        if (!ack) {
          setError(isConcentrationQuestion(response.status, data) ? t("Kept your spell; nothing was spent.") : data.error || t("Could not play it again."));
          setState("idle");
          return;
        }
        response = await post(ack);
        if (!response.ok) {
          const again = (await response.json().catch(() => ({}))) as { error?: string };
          setError(again.error || t("Could not play it again."));
          setState("idle");
          return;
        }
      }
      setState("sent");
    } catch {
      setError(t("Could not reach the table."));
      setState("idle");
    }
  };

  return (
    <div className="card-returned motion-pop mt-1 flex flex-col items-end gap-1 text-right text-xs" role="status">
      <p className="inline-flex items-start gap-1.5 text-amber-200/90">
        <Undo2 className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          {message.intent?.attached
            ? mine
              ? t("The card did not happen and is back in your hand. Your words still stand.")
              : t("The card did not happen and went back to {name}'s hand. The words still stand.", { name })
            : mine
              ? t("This did not happen. It is back in your hand.")
              : t("This did not happen. It went back to {name}'s hand.", { name })}
          {message.cardReturned ? <span className="block text-stone-400">{translateCardReturnedReason(t, message.cardReturned)}</span> : null}
        </span>
      </p>
      {mine && message.intent ? (
        state === "sent" ? (
          <span className="motion-pop text-stone-400">{t("Played again.")}</span>
        ) : (
          <button
            type="button"
            onClick={() => void playAgain()}
            disabled={state === "sending"}
            className={cn(ui.btnSmall, "motion-press min-h-10 sm:min-h-8")}
          >
            {state === "sending" ? <Loader2 className="size-3.5 animate-spin" /> : <RotateCcw className="size-3.5" />} {t("Play it again")}
          </button>
        )
      ) : null}
      {error ? <span className="text-red-300">{error}</span> : null}
    </div>
  );
}
