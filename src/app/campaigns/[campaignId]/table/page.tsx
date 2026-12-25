"use client";

import Link from "next/link";
import { X } from "lucide-react";
import { PageSkeleton } from "@/components/PageSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { ui } from "@/lib/ui";
import { use, useMemo } from "react";
import { useT } from "@/lib/locale";
import { BattleMapPanel } from "@/app/campaigns/[campaignId]/BattleMapPanel";
import { MapPanel } from "@/app/campaigns/[campaignId]/MapPanel";
import { useCampaignStream } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { HandoutStage } from "@/components/HandoutStage";
import { SceneTitle } from "@/components/SceneTitle";
import { ScareFlash } from "@/components/ScareFlash";
import { readingKey } from "@/lib/language/understands-logic";
import { useCoversBackdrop } from "@/lib/backdrop-cover";
import { tableEncounter, tableFx, tableTokens } from "@/lib/battlemap/tv-projection";
import { TvInitiative } from "@/app/campaigns/[campaignId]/TvInitiative";
import { TableTimerTv } from "@/app/campaigns/[campaignId]/TableTimerFace";
import { TableStandby } from "@/app/campaigns/[campaignId]/TableStandby";

// The table view (docs/vtt-parity-implementation-plan.md 13.2): the player
// projection of the board, the scene art, the sky and the current title
// card with no chrome at all, for a television at an in-person table. It
// reads the same stream as any member's browser, so it can never show a
// thing the server withheld from a player. The one piece of chrome is a
// faint corner X back to the table, because a screen opened full-screen or
// as an installed app has no other way out.
export default function TablePage({ params }: { params: Promise<{ campaignId: string }> }) {
  const t = useT();
  const { campaignId } = use(params);
  const { state, refreshBattleMap, markFxPlayed, markCameraDone, markTitleCardShown, markScareDone, playSting } = useCampaignStream(campaignId, { tableView: true });
  // The view fills the window once it is up, and the layout's backdrop rests
  // behind it (src/lib/backdrop-cover.ts); its loading and error states do not.
  useCoversBackdrop(!state.loading && !state.error && Boolean(state.campaign) && Boolean(state.me));
  // The table's view, whoever's seat opened the TV (tv-projection.ts).
  const encounter = useMemo(() => tableEncounter(state.encounter), [state.encounter]);
  // The ribbon shows while a fight's order is rolled; the board's own small
  // order rail and the strip under it say the same thing, so the TV hides
  // them then (gm-table.css, data-tv-ribbon).
  const ribbon = Boolean(encounter?.orderReady && encounter.status === "active" && encounter.order.some((entry) => !entry.hidden));
  const battleMap = useMemo(
    () => (state.battleMap ? { ...state.battleMap, tokens: tableTokens(state.battleMap.tokens) } : null),
    [state.battleMap],
  );
  const fx = useMemo(() => tableFx(state.fx), [state.fx]);

  const timer = state.campaign ? (
    <TableTimerTv timer={state.tableTimer} encounter={state.encounter ?? null} genre={state.campaign.gameSettings?.genre ?? null} />
  ) : null;

  if (state.loading) {
    return (
      <PageSkeleton kind="table" />
    );
  }
  if (state.error || !state.campaign || !state.me) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-stone-950">
        <EmptyState
          art="map"
          title={state.error || t("Sign in as a member of this table to show it.")}
          action={
            <Link href="/" className={ui.btnSecondary}>
              {t("Back to campaigns")}
            </Link>
          }
        />
      </main>
    );
  }
  return (
    <main className="fixed inset-0 flex flex-col overflow-hidden bg-stone-950" data-tv-ribbon={ribbon ? "" : undefined}>
      <div className="relative flex min-h-0 flex-1 items-center justify-center p-2">
        {battleMap ? (
          <div className="board-fill h-full w-full [&_*]:!cursor-default">
            <BattleMapPanel
              campaignId={campaignId}
              view={battleMap}
              intents={battleMap.intents}
              genre={state.campaign.gameSettings?.genre ?? null}
              encounter={encounter}
              sheets={state.sheets}
              refreshBattleMap={refreshBattleMap}
              canDirect={false}
              canFocusPing={false}
              ping={state.mapPing ?? null}
              fx={fx}
              onFxPlayed={markFxPlayed}
              camera={state.camera ?? null}
              onCameraDone={markCameraDone}
              sky={state.scene ?? null}
              canDraw={false}
            />
          </div>
        ) : (
          <div className="w-full max-w-5xl">
            <MapPanel campaignId={campaignId} locations={state.locations} steersStory={false} mediaStatus={state.mediaStatus} genre={state.campaign.gameSettings?.genre} scene={state.scene ?? null} />
          </div>
        )}
      </div>
      {/* The turn order across the foot of the screen, the turn under way
          in the middle (TvInitiative.tsx), and the GM's timer drawn as the
          setting's own clock in the corner. */}
      <TvInitiative encounter={encounter} sheets={state.sheets} genre={state.campaign.gameSettings?.genre ?? null} aside={ribbon ? timer : null} />
      {/* Out of a fight (a countdown for a scene) the timer has the corner. */}
      {!ribbon ? (
        <div className="pointer-events-none absolute right-[max(1rem,env(safe-area-inset-right))] top-[max(1rem,env(safe-area-inset-top))] z-[40]">
          {timer}
        </div>
      ) : null}
      {/* The GM's standby screen covers the board, its chrome and the scene,
          under a title card or a handout the GM puts up on purpose. */}
      {state.curtain ? <TableStandby full title={state.campaign.title} /> : null}
      <Link
        href={`/campaigns/${campaignId}`}
        aria-label={t("Back to the table")}
        className="absolute left-[max(0.75rem,env(safe-area-inset-left))] top-[max(0.75rem,env(safe-area-inset-top))] z-[45] rounded-md border border-stone-700 bg-stone-950/80 p-2 text-stone-300 opacity-30 transition-opacity hover:opacity-100 focus-visible:opacity-100"
      >
        <X className="size-4" />
      </Link>
      <SceneTitle card={state.titleCard} onShown={markTitleCardShown} />
      <ScareFlash scare={state.scare} onDone={markScareDone} onSting={playSting} blocked={state.safetyPause !== null} />
      <HandoutStage campaignId={campaignId} handout={state.handout} userId={state.me.id} steersStory={false} canTakeDown={false} reading={readingKey(state.sheets, state.me.id)} onDismiss={async () => {}} />
    </main>
  );
}
