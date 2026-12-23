"use client";

import { useState } from "react";
import { extraFeatLabel } from "@/components/sheet/extra-feat-words";
import { GameIcon } from "@/components/ui/GameIcon";
import { InfoButton } from "@/components/ui/InfoDialog";
import { Reveal } from "@/components/ui/Reveal";
import { giftRef } from "@/lib/characters/gift-draft-logic";
import { cn } from "@/lib/cn";
import { contentSlug } from "@/lib/help";
import { useLocale, useT } from "@/lib/locale";
import type { CharacterSheet, ExtraFeat } from "@/lib/schemas/sheet";
import { waitingExtras } from "@/lib/srd/extra-feats";
import { ui } from "@/lib/ui";

// A hero sat down with a feat its player gave it in their library (issue
// 1542). It is not on the sheet until whoever runs the story answers, here on
// the hero's own row in the lobby and in the party panel; everyone else at
// the table reads that it waits. The answer reaches every screen as the
// sheet itself (sheet_updated), which is what takes the row away.
export function ExtraFeatAsk({ campaignId, sheet, steersStory, className }: { campaignId: string; sheet: CharacterSheet; steersStory: boolean; className?: string }) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const waiting = waitingExtras(sheet);

  async function answer(entry: ExtraFeat, word: "allow" | "leaveOut") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/sheets/${sheet.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ gifts: { [word]: [giftRef(entry)] } }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error || t("Could not save the answer."));
      }
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Reveal open={waiting.length > 0} className={className}>
      <ul className="space-y-1.5">
        {waiting.map((entry) => {
          const feat = extraFeatLabel(entry, locale);
          return (
            <li key={feat} className="live-in rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-2" data-extra-feat-ask={entry.feat}>
              <p className="flex items-center gap-2 text-xs text-stone-200">
                <GameIcon icon={{ kind: "feat", key: entry.feat }} size="size-7" className="shrink-0" />
                <span className="min-w-0 grow">
                  {steersStory
                    ? t("{name} brings an extra feat: {feat}", { name: sheet.name, feat })
                    : t("{name}'s extra feat {feat} waits for whoever runs the story.", { name: sheet.name, feat })}
                </span>
                <InfoButton label={feat} reference={{ kind: "feats", slug: contentSlug(entry.feat), name: entry.feat }} />
              </p>
              {steersStory ? (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <button type="button" disabled={busy} onClick={() => void answer(entry, "allow")} aria-label={t("Allow {feat} for {name}", { feat, name: sheet.name })} className={cn(ui.btnSmall, "min-h-10 border-amber-500/40 text-xs text-amber-100")}>
                    {t("Allow")}
                  </button>
                  <button type="button" disabled={busy} onClick={() => void answer(entry, "leaveOut")} aria-label={t("Leave {feat} out for {name}", { feat, name: sheet.name })} className={cn(ui.btnSmall, "min-h-10 text-xs")}>
                    {t("Leave out")}
                  </button>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      {error ? <p role="alert" className="motion-shake mt-1 text-xs text-red-400">{error}</p> : null}
    </Reveal>
  );
}
