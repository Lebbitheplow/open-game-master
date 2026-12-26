"use client";

import Link from "next/link";
import { PageSkeleton } from "@/components/PageSkeleton";
import { EmptyState } from "@/components/EmptyState";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";

import { useSearchParams } from "next/navigation";
import { Suspense, lazy, use, useCallback, useEffect, type ComponentProps } from "react";
import { useCampaignStream, type CampaignState } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { ContentScopeProvider } from "@/lib/content-scope";
import { StoryLanguageProvider } from "@/app/campaigns/[campaignId]/story-language";
import { LanguageBooksProvider } from "@/components/language-books";
import { readingKey } from "@/lib/language/understands-logic";
import { CalendarReadingProvider } from "@/lib/dm/calendar-reading";
import { useCoversBackdrop } from "@/lib/backdrop-cover";
import { pushView, replaceView } from "@/lib/navigation";
import { installPageErrorRecorder } from "@/lib/page-errors";
import { noteTableLanguage } from "@/lib/dictation-language";
import { VoiceCallProvider } from "@/app/campaigns/[campaignId]/VoiceCall";
import { characterViewFrom } from "@/app/campaigns/[campaignId]/character-view-logic";

// The lobby and the table are separate downloads: a table in play never
// needs the lobby's character builder, and a lobby never needs the board,
// the composer or the side panels. The table, where nearly every visit
// lands, starts loading the moment this page mounts, alongside the
// snapshot; a lobby loads once the snapshot says that is where the campaign
// is. Either shows behind the same table skeleton as the snapshot.
const loadLobby = () => import("@/app/campaigns/[campaignId]/Lobby");
const loadSessionView = () => import("@/app/campaigns/[campaignId]/SessionView");
const Lobby = lazy(() => loadLobby().then((module) => ({ default: module.Lobby })));
const SessionView = lazy(() => loadSessionView().then((module) => ({ default: module.SessionView })));
// A filled clock's notice reaches only a GM seat, and only when a clock
// fills: it loads then, not with every visit to the page.
const ClockNotices = lazy(() =>
  import("@/app/campaigns/[campaignId]/ClockNotices").then((module) => ({ default: module.ClockNotices })),
);
// The character builder, a view of this page (?view=character): its own
// download too, fetched when it is opened.
const CharacterScreen = lazy(() =>
  import("@/app/campaigns/[campaignId]/CharacterScreen").then((module) => ({ default: module.CharacterScreen })),
);

export default function CampaignPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const t = useT();
  const { campaignId } = use(params);
  const {
    state,
    refresh,
    refreshNotes,
    refreshSideChat,
    refreshWhispers,
    refreshAsks,
    refreshFacts,
    refreshBattleMap,
    markFxPlayed,
    markCameraDone,
    markTitleCardShown,
    markScareDone,
    addOlderMessages,
    playSting,
    dismissClockNotice,
  } = useCampaignStream(campaignId);

  useEffect(() => {
    void loadSessionView();
  }, []);
  // A running campaign whose prep this viewer may open (issue 530) has the
  // lobby's panels ready before they are asked for: once the table is drawn
  // and the browser has a moment, not beside the table's own download. The
  // lobby brings the character builder with it, and fetched at once it made
  // whoever steers the story wait on it before their table could be used.
  const mayPrep = state.campaign?.status === "active" && Boolean(state.caps?.steersStory);
  useEffect(() => {
    if (!mayPrep) return;
    const preload = () => void loadLobby();
    const idle = typeof window.requestIdleCallback === "function"
      ? window.requestIdleCallback(preload, { timeout: 5000 })
      : window.setTimeout(preload, 2500);
    return () => {
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle as number);
      window.clearTimeout(idle as number);
    };
  }, [mayPrep]);

  // The admin's browser keeps the game page's own errors for "Report a
  // problem" (issue #459, src/lib/page-errors.ts); nobody else can save a
  // report, so nobody else's browser keeps them.
  const recordErrors = Boolean(state.me?.isAdmin);
  useEffect(() => (recordErrors ? installPageErrorRecorder() : undefined), [recordErrors]);

  // The phone's own recognizer hears a take in the table's language.
  const tableLanguage = state.campaign?.gameSettings.tableLanguage;
  useEffect(() => {
    if (tableLanguage) noteTableLanguage(campaignId, tableLanguage);
  }, [campaignId, tableLanguage]);

  if (state.loading) {
    return (
      <PageSkeleton kind="table" />
    );
  }

  if (state.error || !state.campaign || !state.me) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
        <EmptyState
          art="map"
          title={state.error || t("Campaign not found.")}
          hint={state.answeredBy ? t("Answered by {name}", { name: state.answeredBy }) : undefined}
          action={
            <Link href="/" className={ui.btnSecondary}>
              {t("Back to campaigns")}
            </Link>
          }
        />
      </main>
    );
  }

  // Every content request made at this table is its own (src/lib/content-scope.tsx).
  return (
    <ContentScopeProvider campaignId={campaignId}>
      <CalendarReadingProvider calendar={state.campaign?.clock.calendar}><StoryLanguageProvider state={state}><LanguageBooksProvider campaignId={campaignId} reading={readingKey(state.sheets, state.me.id)}>
      {state.clockNotices.length ? (
        <Suspense fallback={null}>
          <ClockNotices campaignId={campaignId} notices={state.clockNotices} onDismiss={dismissClockNotice} />
        </Suspense>
      ) : null}
      <Suspense fallback={<PageSkeleton kind="table" />}>
        <CampaignScreen
          state={state}
          refresh={refresh}
          table={{
            refreshNotes,
            refreshFacts,
            refreshSideChat,
            refreshWhispers,
            refreshAsks,
            refreshBattleMap,
            markFxPlayed,
            markCameraDone,
            markTitleCardShown,
            markScareDone,
            addOlderMessages,
            playSting,
          }}
        />
      </Suspense>
      </LanguageBooksProvider></StoryLanguageProvider></CalendarReadingProvider></ContentScopeProvider>
  );
}

type TableHandlers = Omit<ComponentProps<typeof SessionView>, "state" | "prep">;

// The lobby before the adventure opens; the table once it has. A running
// campaign also has its prep (issue 530): whoever steers the story steps out
// of play to the lobby's panels (the party, rules, lore, Bring in prep, the
// schedule) and back, the campaign staying active the whole time. The view
// lives in the address (?view=prep), one viewer's alone, so a reload or the
// browser's back keeps it; status changes reach every seat at once and so
// cannot carry it. The table stays mounted underneath: the call, the board
// and the chat carry on, and Back to the table is instant.
//
// The character builder is a view in the address the same way
// (?view=character), drawn in the lobby's or the table's place. The voice
// call is held here, above all three (VoiceCall.tsx, issue 1186): opening
// the builder, or the adventure starting, used to hang up on the table.
function CampaignScreen({ state, refresh, table }: { state: CampaignState; refresh: () => void; table: TableHandlers }) {
  // Under the page's Suspense: Next renders a reader of the address there.
  const query = useSearchParams();
  const character = characterViewFrom(query);
  // The lobby and the table both paint over the whole window: the layout's
  // backdrop rests while either is up (src/lib/backdrop-cover.ts). The
  // builder sits on the backdrop, as it did as a page of its own.
  useCoversBackdrop(!character);
  const campaignId = state.campaign?.id ?? "";
  const mayPrep = state.campaign?.status === "active" && Boolean(state.caps?.steersStory);
  const prepOpen = mayPrep && query.get("view") === "prep";
  const openPrep = useCallback(() => pushView(`/campaigns/${campaignId}?view=prep`), [campaignId]);
  // Back to the lobby or the table, from the prep view or the builder.
  const closeView = useCallback(() => replaceView(`/campaigns/${campaignId}`), [campaignId]);
  // A seat taken from the builder: the stream carries it too, and the
  // snapshot makes sure the lobby or the table shows the new hero at once.
  const seated = useCallback(() => {
    replaceView(`/campaigns/${campaignId}`);
    refresh();
  }, [campaignId, refresh]);
  let screen;
  if (character) {
    screen = (
      <CharacterScreen
        // A new door (Edit after Switch) is a new builder, not the old one's state.
        key={`${character.flow}:${character.startNew}`}
        campaignId={campaignId}
        flow={character.flow}
        startNew={character.startNew}
        onClose={closeView}
        onSeated={seated}
      />
    );
  } else if (state.campaign?.status === "lobby") {
    screen = <Lobby state={state} refresh={refresh} />;
  } else {
    screen = (
      <SessionView
        state={state}
        {...table}
        prep={
          mayPrep
            ? {
                open: prepOpen,
                onToggle: prepOpen ? closeView : openPrep,
                // Mounted only while shown (and through its exit), SessionView's call.
                screen: <Lobby state={state} refresh={refresh} mode="prep" onResume={closeView} />,
              }
            : undefined
        }
      />
    );
  }
  // The screen's own boundary, inside the call: a screen still downloading
  // shows the skeleton without the call ever sitting under a fallback.
  return (
    <VoiceCallProvider state={state}>
      <Suspense
        fallback={
          character ? (
            <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
              <PageSkeleton kind="flat" className="px-0 py-2" />
            </main>
          ) : (
            <PageSkeleton kind="table" />
          )
        }
      >
        {screen}
      </Suspense>
    </VoiceCallProvider>
  );
}
