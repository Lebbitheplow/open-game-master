"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { Switch } from "@/components/ui/Switch";
import type { CampaignDefaults } from "@/lib/campaign-defaults";
import type { GameSettings } from "@/lib/schemas/game-settings";

// The Level Up add-on's switch (issue #1586), beside flanking and
// encumbrance. RulesPanel shows it only where the server says there is
// something for it to bring (the rules route's levelUpOffered). Switching off
// asks first, and names who holds what, because levels a player has been
// playing around vanish from every sheet at once; they are kept, and the
// question says so.

type Answer = { error?: string; gameSettings?: GameSettings };

function Row({ label, on, onChange, disabled }: { label: string; on: boolean; onChange: (next: boolean) => void; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="flex min-h-10 items-center gap-2 text-xs text-stone-300">
      <Switch on={on} onChange={onChange} label={label} disabled={disabled} />
      <span className="min-w-0 flex-1">{label}</span>
      <span className={on ? "text-amber-200" : "text-stone-500"}>{on ? t("on", { context: "table.settings.word.on" }) : t("off", { context: "table.settings.word.off" })}</span>
    </div>
  );
}

export function LevelUpSwitch({
  campaignId,
  on: given,
  onSettingsChanged,
}: {
  campaignId: string;
  on: boolean;
  onSettingsChanged?: (gameSettings: GameSettings) => void;
}) {
  const t = useT();
  // Shown at once and settled on the server's answer, as the variant rules
  // beside it are; a newer copy from the page wins.
  const [on, setOn] = useState(given);
  const [seen, setSeen] = useState(given);
  if (seen !== given) {
    setSeen(given);
    setOn(given);
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function change(next: boolean) {
    setBusy(true);
    setError("");
    try {
      if (!next) {
        // Asked for now, not when the panel opened: the party has played since.
        const read = await fetch(`/api/campaigns/${campaignId}/rules`);
        const { levelUpHeld } = (await read.json().catch(() => ({}))) as { levelUpHeld?: string[] };
        const held = Array.isArray(levelUpHeld) && levelUpHeld.length ? `${t("These stop applying now: {list}.", { list: levelUpHeld.join("; ") })}\n\n` : "";
        const sure = await appConfirm(
          `${held}${t("Fatigue, strife, rattled and doomed stop applying and no longer show on any sheet. Level Up's own creatures and items are not offered any more. Nothing is deleted: switch it on again and every level is back as it was.")}`,
          { title: t("Switch the Level Up add-on off?"), actionLabel: t("Switch it off"), tone: "plain" },
        );
        if (!sure) {
          return;
        }
      }
      setOn(next);
      const response = await fetch(`/api/campaigns/${campaignId}/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ levelUp: next }),
      });
      const data = (await response.json().catch(() => ({}))) as Answer;
      if (!response.ok) {
        setOn(!next);
        setError(data.error ?? t("That rule could not be changed."));
      } else if (data.gameSettings) {
        setOn(data.gameSettings.levelUp);
        onSettingsChanged?.(data.gameSettings);
      }
    } catch {
      setOn(on);
      setError(t("Could not reach the server.", { context: "table.errors.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={cn("mt-1 border-t border-stone-700/40 pt-1", busy && "opacity-70")} data-testid="level-up-switch">
      <Row label={t("Level Up add-on")} on={on} disabled={busy} onChange={(next) => void change(next)} />
      <p className="pb-1 text-[11px] leading-4 text-stone-500">
        {t("Adds Level Up's fatigue and strife, two tracks of seven levels beside exhaustion, with rattled and doomed, and the creatures and items that use them.")}
      </p>
      {on ? <InNewCampaigns /> : null}
      {error ? (
        <p role="alert" className="motion-shake pt-1 text-[11px] text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// The same choice for the campaigns this person makes next, kept with their
// own defaults: the creator has no control for the add-on, so a table that
// always plays it says so here. Shown only while the add-on is on.
function InNewCampaigns() {
  const t = useT();
  const [kept, setKept] = useState<CampaignDefaults["settings"] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let gone = false;
    fetch("/api/profile/campaign-defaults")
      .then(async (response) => (response.ok ? ((await response.json()) as { defaults: CampaignDefaults | null }) : null))
      .then((data) => {
        if (!gone && data) {
          setKept(data.defaults?.settings ?? {});
        }
      })
      // Not read, not offered: a save over defaults this never saw would
      // replace them.
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, []);

  if (!kept) {
    return null;
  }

  async function change(next: boolean) {
    setBusy(true);
    setError("");
    try {
      // The whole saved setup is what a write replaces, so it is read afresh
      // and sent back with this one answer changed.
      const read = await fetch("/api/profile/campaign-defaults");
      const now = read.ok ? ((await read.json()) as { defaults: CampaignDefaults | null }) : null;
      if (!now) {
        throw new Error("unread");
      }
      const settings = { ...(now.defaults?.settings ?? {}), levelUp: next };
      const response = await fetch("/api/profile/campaign-defaults", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: 1, settings }),
      });
      if (!response.ok) {
        throw new Error("refused");
      }
      setKept(settings);
    } catch {
      setError(t("Your defaults could not be saved."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pl-3">
      <Row label={t("Also in the campaigns I make next")} on={kept.levelUp === true} disabled={busy} onChange={(next) => void change(next)} />
      {error ? (
        <p role="alert" className="motion-shake pt-1 text-[11px] text-red-300">
          {error}
        </p>
      ) : null}
    </div>
  );
}
