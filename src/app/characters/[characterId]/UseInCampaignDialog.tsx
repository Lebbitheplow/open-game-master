"use client";

import { LoadFailed } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { navigateTo } from "@/lib/navigation";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { LoadingBlock } from "@/components/PageSkeleton";
import { characterViewHref } from "@/app/campaigns/[campaignId]/character-view-logic";

// The detail page's one primary action (docs/visual-overhaul-plan.md 8c.2):
// take this library character to a table. It lists the campaigns the player
// belongs to and sends the same request the campaign's own "pick from your
// library" page sends, so the campaign's multi-character setting and the
// server's lobby/gameplay rules are the ones that answer.
// An ally the DM plays goes through the companion door instead (POST
// /companions/create, the request the party panel's "Build a companion,
// From your library" sends), so it arrives bot-owned with the DM's turns,
// and the table's companion setting, cap and story authority answer
// (issue 192).

type CampaignRow = {
  id: string;
  title: string;
  status?: string;
  kind?: string;
  isWorkshop?: boolean;
  // The level the table began at, and every seat's level in its lobby. A
  // table in play seats a hero at the level its door says (joinLevels below).
  startingLevel?: number;
};

export function UseInCampaignDialog({
  characterId,
  characterName,
  characterLevel,
  role = "pc",
  seatedIn,
  onClose,
}: {
  characterId: string;
  characterName: string;
  characterLevel?: number;
  // A character somebody plays, or an ally the DM plays.
  role?: "pc" | "companion";
  // Campaign ids that already hold a copy of this character.
  seatedIn: string[];
  onClose: () => void;
}) {
  const companion = role === "companion";
  const t = useT();
  const [campaigns, setCampaigns] = useState<CampaignRow[] | null>(null);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loadError, settle } = useLoadStatus();
  const [reloads, setReloads] = useState(0);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState<{ campaignId: string; text: string; taken: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    readLoad<{ campaigns?: CampaignRow[] }>(t, fetch("/api/campaigns"), t("Your campaigns")).then((outcome) => {
      if (cancelled) return;
      settle(outcome);
      if (outcome.payload) {
        const rows: CampaignRow[] = outcome.payload.campaigns ?? [];
        setCampaigns(
          rows.filter((row) => row.status !== "ended" && row.kind !== "workshop" && !row.isWorkshop),
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reloads, settle, t]);

  // The level a hero joins a table in play at is its door's to say (GET
  // /sheet joinLevel, src/lib/characters/hero-door.ts): the party's once it
  // has passed the start, or the level a fallen hero of theirs reached. The
  // list only carries the start, so each table in play is asked; until it
  // answers, and from a host that does not say, the row reads the start.
  const [joinLevels, setJoinLevels] = useState<Record<string, number>>({});
  useEffect(() => {
    if (companion || !campaigns) return;
    let cancelled = false;
    for (const row of campaigns.filter((entry) => entry.status === "active")) {
      fetch(`/api/campaigns/${row.id}/sheet`, { cache: "no-store" })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (!cancelled && typeof data?.joinLevel === "number") {
            setJoinLevels((current) => ({ ...current, [row.id]: data.joinLevel }));
          }
        })
        .catch(() => {});
    }
    return () => {
      cancelled = true;
    };
  }, [campaigns, companion]);

  async function seat(campaign: CampaignRow) {
    setBusyId(campaign.id);
    setError(null);
    try {
      const door = companion ? "companions/create" : "sheet";
      const response = await fetch(`/api/campaigns/${campaign.id}/${door}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ libraryCharacterId: characterId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError({
          campaignId: campaign.id,
          text: data.error || t("Could not bring the character to that table."),
          // A seat already taken has a lobby to swap in; a companion refusal
          // (authority, the table's setting, its cap) has not.
          taken: !companion && response.status === 409,
        });
        return;
      }
      navigateTo(`/campaigns/${campaign.id}`);
    } catch {
      setError({ campaignId: campaign.id, text: t("Could not reach the server.", { context: "characters.use.unreachable" }), taken: false });
    } finally {
      setBusyId("");
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={companion ? t("Bring {name} to a campaign as an ally", { name: characterName }) : t("Use {name} in a campaign", { name: characterName })}
      icon={<GameIcon icon={{ kind: "glyph", key: "tab-campaigns" }} size="size-7" />}
      width="w-[min(92vw,30rem)]"
    >
      <p className="mb-3 text-xs leading-5 text-stone-400">
        {companion ? t("The table gets its own copy of the sheet as a party companion the GM plays, at the party's level. Only whoever runs the story can bring one in, and only where the table allows companions. Your library keeps this one as it is.") : t("The table gets its own copy of the sheet, adapted to the level it plays at. Your library keeps this one as it is.")}
      </p>
      {campaigns === null && loadError ? (
        <LoadFailed error={loadError} onRetry={() => setReloads((current) => current + 1)} />
      ) : campaigns === null ? (
        <LoadingBlock className="h-24 rounded-xl" label={t("Loading your campaigns")} />
      ) : campaigns.length === 0 ? (
        <EmptyState
          art="map"
          size="sm"
          title={t("No tables to bring them to yet.")}
          hint={t("Start a campaign or join one with a room code, then come back.")}
          action={
            <Link href="/" className={ui.btnSecondary}>
              {t("To your campaigns")}
            </Link>
          }
        />
      ) : (
        <ul className="stagger space-y-2">
          {campaigns.map((campaign) => {
            const seated = seatedIn.includes(campaign.id);
            const playsAt = campaign.id in joinLevels ? joinLevels[campaign.id] : campaign.startingLevel;
            return (
              <li key={campaign.id} className="plate-row">
                <GameIcon icon={{ kind: "glyph", key: "tab-campaigns" }} size="size-8" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-display text-sm tracking-wide text-amber-100">{campaign.title}</span>
                  <span className="block text-[11px] text-stone-500">
                    {seated ? t("Already at this table") : campaign.status === "lobby" ? t("In the lobby") : t("In play", { context: "characters.use.inPlay" })}
                    {playsAt ? t(" · plays at level {level}", { level: playsAt }) : ""}
                  </span>
                  {!seated &&
                  characterLevel !== undefined &&
                  playsAt &&
                  playsAt !== characterLevel ? (
                    <span className="block text-[11px] text-amber-300">
                      {t("{name} joins as level {level}, not {own}:", { name: characterName, level: playsAt, own: characterLevel })}
                      {playsAt < characterLevel
                        ? t(" hit points, slots, improvements and spells above that level are left behind.")
                        : t(" the sheet is raised to that level; choose the extra spells from the sheet.")}
                    </span>
                  ) : null}
                </span>
                {seated ? (
                  <Link href={`/campaigns/${campaign.id}`} className={ui.btnSmall}>
                    {t("Open", { context: "characters.use.open" })}
                  </Link>
                ) : (
                  <button type="button" disabled={Boolean(busyId)} onClick={() => void seat(campaign)} className={ui.btnSmall}>
                    {busyId === campaign.id ? <Loader2 className="size-3.5 animate-spin" /> : null} {companion ? t("Join the party", { context: "characters.use.joinParty" }) : t("Take a seat")}
                  </button>
                )}
                {error?.campaignId === campaign.id ? (
                  <p role="alert" className="motion-shake w-full text-xs text-red-400">
                    {error.text}{" "}
                    {error.taken ? (
                      <Link href={characterViewHref(campaign.id, { mode: "replace" })} className="text-amber-200 underline underline-offset-2">
                        {t("Swap characters in its lobby")}
                      </Link>
                    ) : null}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
