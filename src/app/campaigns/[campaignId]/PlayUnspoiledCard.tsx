"use client";

import { useState } from "react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { SectionHead } from "@/components/ui/SectionHead";
import { Switch } from "@/components/ui/Switch";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { PanelError } from "./PanelKit";

// "Play unspoiled" (issue 1688): the one switch by which the lead of a table
// the AI runs stops being sent the GM's side and goes on steering. It lives
// on the lead's desk and in the lobby, the two places that lead already
// looks for what is theirs alone, and nowhere a person runs or steers the
// table: that person reads everything (src/lib/dm/viewer.ts capsForRole).
//
// Turning it off is the peek, and asks first: what it shows cannot be unseen.
// Turning it on asks nothing. The switch has no state of its own; the
// setting rides campaign_updated back, and the lead's screen reads its
// snapshot again on it (useCampaignStream.ts reloadsSnapshot), so nothing of
// the GM's side is left on a screen that was just told to hide it.
export function PlayUnspoiledCard({
  campaignId,
  on,
  withFriends,
  className,
}: {
  campaignId: string;
  on: boolean;
  // More than one seat at the table: a friend can hold the secrets instead.
  withFriends: boolean;
  className?: string;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function set(next: boolean) {
    if (busy) {
      return;
    }
    if (
      !next &&
      !(await appConfirm(
        t("You will see the story's secrets: news the party has not heard, people not yet met, hidden rolls and the plan for what comes next. What you read cannot be unseen."),
        { title: t("Show the Game Master's side?"), actionLabel: t("Show it"), tone: "danger" },
      ))
    ) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playUnspoiled: next }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? t("That change was not saved."));
      }
    } catch {
      setError(t("Could not reach the table."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("panel mb-3 rounded-lg p-3", className)} data-play-unspoiled={on ? "on" : "off"}>
      <SectionHead title={t("Play unspoiled")} glyph="ui-lock" />
      <div className="flex items-center gap-2 text-xs text-stone-300">
        <Switch on={on} onChange={(next) => void set(next)} label={t("Play unspoiled")} disabled={busy} />
        <span aria-live="polite">{on ? t("On: you see what a player sees") : t("Off: you see the Game Master's side")}</span>
      </div>
      <p className="mt-2 text-xs text-stone-400">
        {on
          ? t("News the party has not heard, people not yet met, hidden rolls, the story's plan, the World tab and the prep stay a surprise. You keep every control that keeps the table running.")
          : t("You are shown the story's secrets as the Game Master is. Turn this on to meet your own campaign as a player does.")}
      </p>
      {on ? (
        <p className="mt-1.5 text-xs text-stone-500">
          {t("Some Game Master work waits while this is on: names to merge, world changes from finished sessions, and writing lore.")}
        </p>
      ) : null}
      {on && withFriends ? (
        <p className="mt-1.5 text-xs text-stone-500">{t("Playing with friends? One of them can take the Game Master seat and hold the secrets for the table.")}</p>
      ) : null}
      {error ? <PanelError className="mt-1.5">{error}</PanelError> : null}
    </div>
  );
}
