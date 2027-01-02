"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { SectionHead } from "@/components/ui/SectionHead";
import { D20Spinner } from "@/components/ui/D20Spinner";
import type { CampaignMember } from "@/lib/campaign-types";
import type { CastMember } from "@/lib/dm/cast";
import type { CampaignMessage } from "@/lib/db/messages";
import type { StoredRoll } from "@/lib/db/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { transcriptSheets, type DepartingSheet, type TranscriptSheet } from "@/app/campaigns/[campaignId]/departing";
import { useGoneCompanions } from "@/app/campaigns/[campaignId]/useGoneCompanions";
import { MessageItem } from "@/app/campaigns/[campaignId]/MessageItem";
import { DmContent } from "@/app/campaigns/[campaignId]/MessageContent";
import { useReadingPlace } from "@/app/campaigns/[campaignId]/useReadingPlace";
import { dmStatusPhrase } from "@/app/campaigns/[campaignId]/dmStatusPhrases";
import { useDmDraftContent, useDmDraftLines, useDmDraftSeq } from "@/app/campaigns/[campaignId]/liveStore";
import { useLocale, useT } from "@/lib/locale";
import { isNarration, isOocAnswer, voicedByServer } from "@/lib/dm/ooc-question";
import { anchorFor, centeredTop } from "@/lib/chronicle-jump-logic";
import { prefersReducedMotion } from "@/lib/effects-mode";
import { flashArrival, onArrival } from "@/lib/motion/replay";
import type { ChronicleJumpRequest } from "@/app/campaigns/[campaignId]/chronicle-jump";
import type {
  CampaignLocation,
  DmStatus,
  MediaStatus, NarrationStatus,
} from "@/app/campaigns/[campaignId]/useCampaignStream";

const NO_NARRATION_STATUS: Record<string, NarrationStatus> = {};
const NO_DEPARTING: readonly DepartingSheet[] = [];

// The DM's passage as it streams in, or the flavour line while the DM
// works. The only part of the transcript that subscribes to the draft
// store, so a narration flush repaints this and nothing above it. The
// follow-scroll used to key on the draft from MessageList; it moved here
// with the draft, through the parent's follow() so the two share one
// coalesced scroll.
const DmDraftBubble = memo(function DmDraftBubble({
  dmStatus,
  statusPhrase,
  cast,
  rollsById,
  sheetsById,
  follow,
}: {
  dmStatus: DmStatus;
  statusPhrase: string;
  cast: CastMember[];
  rollsById: Map<string, StoredRoll>;
  sheetsById: ReadonlyMap<string, TranscriptSheet>;
  follow: (behavior: ScrollBehavior) => void;
}) {
  const t = useT();
  const dmDraft = useDmDraftContent();
  const lines = useDmDraftLines();
  useEffect(() => {
    follow(dmDraft ? "auto" : "smooth");
  }, [dmDraft, dmStatus, follow]);

  if (isOocAnswer(dmDraft)) {
    // The GM's answer to table talk, as the aside it becomes (MessageItem).
    return (
      <div data-draft="" className="session-dm-aside max-w-[92%] animate-fade-up sm:max-w-2xl">
        <p className="mb-1 flex items-center gap-1.5">
          <span className="session-speaker truncate">{t("Game Master, out of character")}</span>
        </p>
        <div className="session-bubble session-bubble-ooc session-bubble-dm">
          <p className="whitespace-pre-wrap text-pretty">{dmDraft}</p>
        </div>
      </div>
    );
  }
  if (dmDraft) {
    // Built as the passage it becomes (MessageItem): same heading, same body.
    return (
      <div data-draft="" className="session-dm animate-fade-up">
        <SectionHead title={t("Game Master")} glyph="tab-dm" level="h4" />
        <div className="session-dm-body">
          <DmContent content={dmDraft} lines={lines} cast={cast} rollsById={rollsById} sheetsById={sheetsById} caret />
        </div>
      </div>
    );
  }
  if (dmStatus !== "idle") {
    return (
      <p className="live-in flex items-center gap-2.5 font-serif text-base italic text-stone-400">
        <D20Spinner className="size-6 shrink-0 text-amber-500" />
        <span className="breathe">{statusPhrase}</span>
      </p>
    );
  }
  return null;
});

export function MessageList({
  messages,
  cast = [],
  campaignId,
  canRetryTurn = false,
  canIllustrate = false,
  rolls,
  sheets,
  members = [],
  locations = [],
  dmStatus,
  mediaStatus = {},
  narrationStatus = NO_NARRATION_STATUS,
  onReplayAudio,
  onPinCanon,
  onPinMemory,
  onEditSave,
  onLoreCheck,
  onRenarrate,
  onContinueScene,
  onTakeBack,
  onSelectVariant,
  onBrowseShop,
  meUserId = "",
  blockedUserIds = [],
  onReport,
  onDispute,
  hidden = false,
  departing = NO_DEPARTING,
  goneRefreshKey = 0,
  empty,
  jumpTo = null,
  onJumpMissed,
}: {
  messages: CampaignMessage[];
  hidden?: boolean;
  campaignId: string;
  meUserId?: string;
  // Players the viewer has blocked; their rows fold away.
  blockedUserIds?: string[];
  onReport?: (message: CampaignMessage) => void;
  // A player objects to a narrated ruling (DisputeDialog.tsx).
  onDispute?: (message: CampaignMessage) => void;
  // The party lead may send a halted DM turn back in. Plain booleans and
  // strings rather than a callback: the memoized rows stay cheap without the
  // stable-identity dance the callback props above need.
  canRetryTurn?: boolean;
  // Same shape and same reason: whoever runs the story may upload a picture
  // under any DM passage.
  canIllustrate?: boolean;
  rolls: StoredRoll[];
  sheets: CharacterSheet[];
  // Companions who left the party: their lines keep their names and faces.
  departing?: readonly DepartingSheet[];
  goneRefreshKey?: number;
  members?: CampaignMember[];
  locations?: CampaignLocation[];
  // Names and faces of the cast, for speech lines.
  cast?: CastMember[];
  dmStatus: DmStatus;
  mediaStatus?: Record<string, MediaStatus>;
  // Only failures are read here; a muted seat is handed none.
  narrationStatus?: Record<string, NarrationStatus>;
  onReplayAudio?: (messageId: string) => Promise<string | null>;
  onPinCanon?: (message: CampaignMessage) => void;
  // Pin the current selection (or the whole message) into every future prompt.
  onPinMemory?: (message: CampaignMessage) => void;
  onEditSave?: (message: CampaignMessage, content: string) => Promise<string | null>;
  onLoreCheck?: (message: CampaignMessage) => void;
  onRenarrate?: (message: CampaignMessage) => void;
  onContinueScene?: (message: CampaignMessage) => void;
  // Take back and rewrite: offered on the newest player move only.
  onTakeBack?: (message: CampaignMessage) => void;
  onSelectVariant?: (message: CampaignMessage, index: number) => void;
  // A shop's "is open" line opens the Market on that shop.
  onBrowseShop?: (shopId: string) => void;
  // What the chronicle says before anything is in it (a campaign whose
  // sessions are played elsewhere and brought in, FirstSessionCard).
  empty?: ReactNode;
  // A line to scroll to and flash: a pin's message or a transcript moment
  // (chronicle-jump.tsx). A new key is a new jump.
  jumpTo?: ChronicleJumpRequest | null;
  onJumpMissed?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const lastTopRef = useRef(0);
  const lastHeightRef = useRef(0);
  const lastPaneRef = useRef(0);
  const scrollPendingRef = useRef(false);
  // The flavor line follows the interface's language, pool and all.
  const locale = useLocale();
  const statusPhrase = dmStatusPhrase(locale, dmStatus, messages[messages.length - 1]?.id ?? "");
  const rollsById = useMemo(() => new Map(rolls.map((roll) => [roll.id, roll])), [rolls]);
  const gone = useGoneCompanions(campaignId, `${goneRefreshKey}:${departing.length}`);
  const sheetsById = useMemo(() => transcriptSheets(sheets, departing, gone), [sheets, departing, gone]);
  const membersById = useMemo(
    () => new Map(members.map((member) => [member.userId, member])),
    [members],
  );
  const locationsById = useMemo(
    () => new Map(locations.map((location) => [location.id, location])),
    [locations],
  );
  const blockedSet = useMemo(() => new Set(blockedUserIds), [blockedUserIds]);

  // The parent passes an inline closure; route it through a ref so the
  // memoized rows keep a stable identity and skip re-renders per token.
  const replayRef = useRef(onReplayAudio);
  useEffect(() => {
    replayRef.current = onReplayAudio;
  });
  const hasReplay = Boolean(onReplayAudio);
  const stableReplay = useMemo(
    () =>
      hasReplay
        ? (messageId: string) =>
            replayRef.current?.(messageId) ?? Promise.resolve<string | null>(null)
        : undefined,
    [hasReplay],
  );
  const pinRef = useRef(onPinCanon);
  useEffect(() => {
    pinRef.current = onPinCanon;
  });
  const hasPin = Boolean(onPinCanon);
  const stablePin = useMemo(
    () => (hasPin ? (message: CampaignMessage) => pinRef.current?.(message) : undefined),
    [hasPin],
  );
  const loreRef = useRef(onLoreCheck);
  useEffect(() => {
    loreRef.current = onLoreCheck;
  });
  const hasLore = Boolean(onLoreCheck);
  const stableLore = useMemo(
    () => (hasLore ? (message: CampaignMessage) => loreRef.current?.(message) : undefined),
    [hasLore],
  );
  const renarrateRef = useRef(onRenarrate);
  useEffect(() => {
    renarrateRef.current = onRenarrate;
  });
  const continueRef = useRef(onContinueScene);
  useEffect(() => {
    continueRef.current = onContinueScene;
  });
  const hasContinue = Boolean(onContinueScene);
  const stableContinue = useMemo(
    () =>
      hasContinue ? (message: CampaignMessage) => continueRef.current?.(message) : undefined,
    [hasContinue],
  );
  const pinMemoryRef = useRef(onPinMemory);
  useEffect(() => {
    pinMemoryRef.current = onPinMemory;
  });
  const hasPinMemory = Boolean(onPinMemory);
  const stablePinMemory = useMemo(
    () =>
      hasPinMemory ? (message: CampaignMessage) => pinMemoryRef.current?.(message) : undefined,
    [hasPinMemory],
  );
  const hasRenarrate = Boolean(onRenarrate);
  const stableRenarrate = useMemo(
    () =>
      hasRenarrate ? (message: CampaignMessage) => renarrateRef.current?.(message) : undefined,
    [hasRenarrate],
  );
  const selectVariantRef = useRef(onSelectVariant);
  useEffect(() => {
    selectVariantRef.current = onSelectVariant;
  });
  const hasSelectVariant = Boolean(onSelectVariant);
  const stableSelectVariant = useMemo(
    () =>
      hasSelectVariant
        ? (message: CampaignMessage, index: number) =>
            selectVariantRef.current?.(message, index)
        : undefined,
    [hasSelectVariant],
  );
  const browseShopRef = useRef(onBrowseShop);
  useEffect(() => {
    browseShopRef.current = onBrowseShop;
  });
  const hasBrowseShop = Boolean(onBrowseShop);
  const stableBrowseShop = useMemo(
    () => (hasBrowseShop ? (shopId: string) => browseShopRef.current?.(shopId) : undefined),
    [hasBrowseShop],
  );
  const takeBackRef = useRef(onTakeBack);
  useEffect(() => {
    takeBackRef.current = onTakeBack;
  });
  const hasTakeBack = Boolean(onTakeBack);
  const stableTakeBack = useMemo(
    () => (hasTakeBack ? (message: CampaignMessage) => takeBackRef.current?.(message) : undefined),
    [hasTakeBack],
  );
  const newestMoveId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].authorType === "player") {
        return messages[index].id;
      }
    }
    return null;
  }, [messages]);
  const reportRef = useRef(onReport);
  useEffect(() => {
    reportRef.current = onReport;
  });
  const hasReport = Boolean(onReport);
  const stableReport = useMemo(
    () => (hasReport ? (message: CampaignMessage) => reportRef.current?.(message) : undefined),
    [hasReport],
  );
  const disputeRef = useRef(onDispute);
  useEffect(() => {
    disputeRef.current = onDispute;
  });
  const hasDispute = Boolean(onDispute);
  const stableDispute = useMemo(
    () => (hasDispute ? (message: CampaignMessage) => disputeRef.current?.(message) : undefined),
    [hasDispute],
  );
  const editSaveRef = useRef(onEditSave);
  useEffect(() => {
    editSaveRef.current = onEditSave;
  });
  const hasEditSave = Boolean(onEditSave);
  const stableEditSave = useMemo(
    () =>
      hasEditSave
        ? (message: CampaignMessage, content: string) =>
            editSaveRef.current?.(message, content) ?? Promise.resolve<string | null>(null)
        : undefined,
    [hasEditSave],
  );
  // Only the newest DM message can be rerolled; the server enforces the same
  // rule, this just keeps the button off every older passage. An
  // out-of-character answer is not a passage, so it leaves the last one
  // rerollable, and so does a companion's line the server posted after it
  // (issue 615).
  const latestDmMessageId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (isNarration(messages[index]) && !voicedByServer(messages[index])) {
        return messages[index].id;
      }
    }
    return "";
  }, [messages]);

  // The line being read stays put while its passage is drawn anew, and the
  // pane's new measures are noted so the move is not taken for the reader's.
  const placeHeld = useReadingPlace(containerRef, messages, () => {
    const el = containerRef.current;
    if (el) {
      lastTopRef.current = el.scrollTop;
      lastHeightRef.current = el.scrollHeight;
    }
  });
  // Follow the conversation only while the reader is already at the bottom;
  // scrolling up to reread must not be yanked back. During narration
  // streaming the draft bubble calls this per token, so scrolling is
  // instant and coalesced through rAF instead of stacking smooth-scroll
  // animations (a real jank source in Firefox). It moves this pane alone:
  // scrollIntoView also moves every scroller up to the window (issue 760).
  const follow = useCallback((behavior: ScrollBehavior) => {
    if (!nearBottomRef.current || scrollPendingRef.current || placeHeld()) {
      return;
    }
    scrollPendingRef.current = true;
    requestAnimationFrame(() => {
      scrollPendingRef.current = false;
      const el = containerRef.current;
      if (!el || !nearBottomRef.current || placeHeld()) return;
      el.scrollTo({ top: el.scrollHeight, behavior });
      lastTopRef.current = el.scrollTop;
      lastHeightRef.current = el.scrollHeight;
    });
  }, [placeHeld]);
  // Keyed on the newest message and its length as well as the count: the
  // list is capped at 200 (useCampaignStream), so past that a new line
  // leaves the count where it was, and an edit or a continued scene never
  // changes it (the Chronicle's issue 212, here too).
  const newest = messages.length ? messages[messages.length - 1] : null;
  const newestKey = newest ? `${newest.id}:${newest.content.length}` : "";
  useEffect(() => {
    follow("smooth");
  }, [messages.length, newestKey, dmStatus, follow]);
  // A jump from a pin or the transcript. The reader is leaving the end, so
  // the follow and the resize snap stand down before anything paints (the
  // pane may have just been shown, which reads as a resize). Then, once the
  // line is drawn and the pane has a size, this pane alone scrolls to it,
  // never scrollIntoView (issue 760, as follow() above), and it flashes.
  const jumpMissedRef = useRef(onJumpMissed);
  useEffect(() => {
    jumpMissedRef.current = onJumpMissed;
  });
  useLayoutEffect(() => {
    if (!jumpTo) return;
    nearBottomRef.current = false;
    let frames = 0;
    let frame = 0;
    let stopWaiting = () => {};
    const land = () => {
      const el = containerRef.current;
      const anchors = el ? Array.from(el.querySelectorAll<HTMLElement>("[data-message-id]")) : [];
      const id = anchorFor(
        anchors.map((anchor) => ({ id: anchor.dataset.messageId ?? "", seq: Number(anchor.dataset.seq) })),
        jumpTo,
      );
      const line = id ? anchors.find((anchor) => anchor.dataset.messageId === id) : undefined;
      if (!el || !line || el.clientHeight === 0) {
        // A view switch or a page of older lines may be a frame or two from
        // drawn; past a second it is not coming.
        if (frames++ < 60) {
          frame = requestAnimationFrame(land);
        } else {
          jumpMissedRef.current?.();
        }
        return;
      }
      const pane = el.getBoundingClientRect();
      const box = line.getBoundingClientRect();
      const top = centeredTop({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        paneTop: pane.top,
        paneHeight: el.clientHeight,
        lineTop: box.top,
        lineHeight: box.height,
      });
      nearBottomRef.current = false;
      el.scrollTo({ top, behavior: prefersReducedMotion() ? "auto" : "smooth" });
      lastTopRef.current = top;
      // Once the scroll is there: from the far end of a long story it takes
      // most of the glow's time, which was spent before the line was in view.
      stopWaiting = onArrival(el, top, () => flashArrival(line));
    };
    frame = requestAnimationFrame(land);
    return () => {
      cancelAnimationFrame(frame);
      stopWaiting();
    };
  }, [jumpTo]);
  // The pane changed size (a phone's keyboard, the Hand dealt under it, the
  // Table tab shown again): a reader at the end stays there.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (nearBottomRef.current) el.scrollTop = el.scrollHeight;
      lastPaneRef.current = el.clientHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // The streaming passage sits at the bottom, unless a player answered it
  // mid-stream: then it already holds a seq before that reply (issue 68) and
  // is drawn there, so the reply reads after what it answers. One keyed list,
  // so no message remounts when the bubble moves.
  const draftSeq = useDmDraftSeq();
  const draftAt = draftSeq === null ? -1 : messages.findIndex((message) => message.seq > draftSeq);
  const draftBubble = (
    <DmDraftBubble key="dm-draft" dmStatus={dmStatus} statusPhrase={statusPhrase} cast={cast} rollsById={rollsById} sheetsById={sheetsById} follow={follow} />
  );

  // Only the reader scrolling up leaves the end. A pane that shrinks also
  // opens a gap below, and reading that as the reader leaving stranded every
  // new line under the fold: on a phone in a fight a sent line seemed to
  // vanish (issue 713; the scroll beside the board learned it in issue 212).
  // Scrolling up leaves at any distance: tokens came faster than a scroll could
  // clear the 120px band, so the reader was pulled back to the input (issue
  // 760). follow() records where it put the pane, so a move up from there is
  // the reader's, and a pane that grew and clamped the scroll is still at the
  // end. The pane's own height is read too: as a phone's keyboard closes, the
  // pane grows with the window and shrinks again when the bars come back, all
  // in one frame, and the scroll that leaves behind is not the reader's.
  function handleScroll() {
    const el = containerRef.current;
    if (el) {
      const gap = el.scrollHeight - el.scrollTop - el.clientHeight;
      const paneMoved = el.clientHeight !== lastPaneRef.current;
      // What is in the pane got shorter (the empty chronicle's card gave way
      // to the first line): the browser pulled the scroll up, the reader did
      // not. Read as leaving the end, it stopped the follow for good while
      // the new line was still growing in, and the next line sent on a phone
      // in a fight landed under the fold.
      const shrank = el.scrollHeight < lastHeightRef.current - 1;
      if (!paneMoved && !shrank && el.scrollTop < lastTopRef.current - 1 && gap > 1) {
        nearBottomRef.current = false;
      } else if (gap < 120) {
        nearBottomRef.current = true;
      }
      lastTopRef.current = el.scrollTop;
      lastHeightRef.current = el.scrollHeight;
      lastPaneRef.current = el.clientHeight;
    }
  }

  return (
    <div ref={containerRef} hidden={hidden} onScroll={handleScroll} className="session-transcript flex-1 overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-8 px-4 py-6 sm:px-6">
      {empty && dmStatus === "idle" && !messages.some((message) => message.authorType !== "system") ? empty : null}
      {messages.flatMap((message, index) => [
        ...(index === draftAt ? [draftBubble] : []),
        // Each line's anchor: a pin or a transcript moment jumps to it by
        // id or by seq, and it is what flashes when one lands.
        <div key={message.id} data-message-id={message.id} data-seq={message.seq} className="chronicle-line rounded-xl">
        <MessageItem
          mine={Boolean(message.userId) && message.userId === meUserId}
          blocked={Boolean(message.userId && blockedSet.has(message.userId))}
          onReport={stableReport}
          onTakeBack={message.id === newestMoveId ? stableTakeBack : undefined}
          onDispute={stableDispute}
          message={message}
          campaignId={campaignId}
          canRetryTurn={canRetryTurn}
          canIllustrate={canIllustrate}
          rollsById={rollsById}
          sheetsById={sheetsById}
          membersById={membersById}
          locationsById={locationsById}
          cast={cast}
          sheets={sheets}
          mediaStatus={mediaStatus}
          narrationFailure={
            narrationStatus[message.id]?.state === "failed"
              ? narrationStatus[message.id].reason || "The speech server did not return any audio."
              : undefined
          }
          onReplayAudio={stableReplay}
          onPinCanon={stablePin}
          onLoreCheck={stableLore}
          onPinMemory={stablePinMemory}
          onEditSave={stableEditSave}
          onRenarrate={
            // No turn link, no reroll: messages narrated before this feature
            // shipped have no stored conversation to replay.
            message.id === latestDmMessageId && message.dmTurnId
              ? stableRenarrate
              : undefined
          }
          onContinueScene={
            // Same gate as a reroll: only the newest narration, and only when
            // a stored turn conversation exists to continue from.
            message.id === latestDmMessageId && message.dmTurnId
              ? stableContinue
              : undefined
          }
          onSelectVariant={stableSelectVariant}
          onBrowseShop={stableBrowseShop}
        />
        </div>,
      ])}
      {draftAt === -1 ? draftBubble : null}

      {/* The list's foot: its gap keeps the last line off the box, and
          hand.css counts back from it. useReadingPlace gives it height. */}
      <div data-foot="" />
      </div>
    </div>
  );
}
