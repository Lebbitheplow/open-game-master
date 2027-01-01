"use client";

import {
  BookMarked,
  ChevronLeft,
  ChevronRight,
  FastForward,
  ImagePlus,
  Pencil,
  Pin,
  RefreshCw,
  ShieldQuestion,
  Volume2,
  VolumeX,
} from "lucide-react";
import { memo, useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import { appNotice } from "@/components/ui/ConfirmDialog";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { ImageLightbox } from "@/components/ui/ImageLightbox";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import { encodeImageForUpload } from "@/lib/image-encode";
import { ui } from "@/lib/ui";
import { haltedTurnPrefix, type CampaignMember } from "@/lib/campaign-types";
import { isOocAnswer, isPrologue } from "@/lib/dm/ooc-question";
import type { CastMember } from "@/lib/dm/cast";
import type { CampaignMessage } from "@/lib/db/messages";
import type { StoredRoll } from "@/lib/db/rolls";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import type { TranscriptSheet } from "@/app/campaigns/[campaignId]/departing";
import { RitualOutcomeCard } from "@/app/campaigns/[campaignId]/RitualOutcomeCard";
import { HaltedTurnBanner } from "@/app/campaigns/[campaignId]/HaltedTurnBanner";
import { InlineMessageEditor } from "@/app/campaigns/[campaignId]/InlineMessageEditor";
import { DmContent, MediaPlaceholder, RolledNote } from "@/app/campaigns/[campaignId]/MessageContent";
import {
  MessageActions,
  toContextItems,
  type MessageAction,
} from "@/app/campaigns/[campaignId]/MessageActions";
import {
  BlockedMessage,
  PlayerMessage,
  ShopOpenLine,
  SystemMessage,
  copyAction,
  reportAction, disputeAction } from "@/app/campaigns/[campaignId]/MessageParts";
import type { CampaignLocation, MediaStatus } from "@/app/campaigns/[campaignId]/useCampaignStream";
import { locationMapSlot, scenePictureSlot } from "@/app/campaigns/[campaignId]/mediaSlot";
import { useT } from "@/lib/locale";
import { companionSpeechWords } from "@/lib/i18n/line-readers";
import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { selectedTextIn, shareAction } from "@/components/share/share-action";
import { passageCard } from "@/lib/share/specs-logic";
import { wasStreamed } from "@/app/campaigns/[campaignId]/liveStore";
import { TranslationNote, dropSelection, useShownWords } from "@/app/campaigns/[campaignId]/translated-words";

// A right-click on the prose opens the passage's menu, but a long press must
// stay the phone's way to select text: pinning and lore checks act on the
// selection. So the prose sits outside the ContextMenu host and only a mouse
// (or a desktop browser that does not say) is forwarded to it.
function isMouseContextMenu(event: ReactMouseEvent): boolean {
  const pointerType = (event.nativeEvent as PointerEvent).pointerType;
  if (pointerType) {
    return pointerType === "mouse";
  }
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

// One chat entry. Memoized so the per-token dm_delta re-renders of the list
// (dmDraft grows on every streamed token) skip the whole back-catalog; only
// props that actually changed re-render their row.
export const MessageItem = memo(function MessageItem({
  message,
  campaignId,
  canRetryTurn,
  canIllustrate,
  rollsById,
  sheetsById,
  membersById,
  locationsById,
  sheets,
  mediaStatus,
  narrationFailure,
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
  mine,
  blocked,
  onReport,
  onDispute,
  cast,
}: {
  message: CampaignMessage;
  campaignId: string;
  cast: CastMember[];
  canRetryTurn: boolean;
  // This row is the viewer's own message: nothing to report.
  mine: boolean;
  // The viewer blocked this message's author: the row folds away.
  blocked: boolean;
  // Flag a DM passage or another player's message to this server's admins.
  onReport?: (message: CampaignMessage) => void;
  // Object to a narrated ruling; whoever steers the story settles it.
  onDispute?: (message: CampaignMessage) => void;
  // Whoever runs the story may put a picture of their own under a passage.
  canIllustrate: boolean;
  rollsById: Map<string, StoredRoll>;
  sheetsById: ReadonlyMap<string, TranscriptSheet>;
  membersById: Map<string, CampaignMember>;
  locationsById: Map<string, CampaignLocation>;
  sheets: CharacterSheet[];
  mediaStatus: Record<string, MediaStatus>;
  // Why this passage was not read aloud, when its narration failed.
  narrationFailure?: string;
  // Plays the stored narration, rendering it first when this passage has
  // never been voiced. Resolves to an error string on failure, null on success.
  onReplayAudio?: (messageId: string) => Promise<string | null>;
  onPinCanon?: (message: CampaignMessage) => void;
  // Pin the current selection (or the whole message) into every future prompt.
  onPinMemory?: (message: CampaignMessage) => void;
  // Lead-only correction of this narration's text. Resolves to an error
  // string when the server refuses (a dropped roll marker), or null on save.
  onEditSave?: (message: CampaignMessage, content: string) => Promise<string | null>;
  onLoreCheck?: (message: CampaignMessage) => void;
  // Reroll this narration's prose (lead only, latest DM message only).
  onRenarrate?: (message: CampaignMessage) => void;
  onContinueScene?: (message: CampaignMessage) => void;
  onTakeBack?: (message: CampaignMessage) => void;
  // Browse the rerolled takes; the picked one is what the table reads.
  onSelectVariant?: (message: CampaignMessage, index: number) => void;
  // A shop's "is open" line opens the Market on that shop.
  onBrowseShop?: (shopId: string) => void;
}) {
  const t = useT();
  // The passage in this seat's language, or the table's own words.
  const shown = companionSpeechWords(t, useShownWords(message));
  // What the GM remembers and the record holds is the table's words: these
  // actions take the reader's selection only out of those.
  const fromTable = (action: () => void) => () => {
    if (!shown.isTable) {
      dropSelection();
    }
    action();
  };
  // Local to the row: only one narration is ever being corrected at a time,
  // and the draft should not survive the row unmounting.
  const [editing, setEditing] = useState(false);
  // Its words were on screen as they streamed: the row stands in the draft's
  // place, with no entrance of its own over words being read.
  const [streamed] = useState(() => wasStreamed(message.id));
  // Stays true until the audio lands, at which point the replay button takes
  // this one's place; cleared early only when the render actually failed.
  const [narrating, setNarrating] = useState(false);
  // An uploaded picture on its way to this passage. The image itself arrives
  // through image_ready like a rendered one, so this only drives the spinner.
  const [attaching, setAttaching] = useState(false);
  const pictureRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const { share, dialog: shareDialog } = useShare();
  const where = useShareCampaign();
  // Pinning and lore checks act on the reader's selected text, and the press
  // that picks a menu row is what clears it. So the selection is noted on the
  // press that opens a menu and put back just before a row's action runs.
  const heldSelection = useRef<Range | null>(null);
  const holdSelection = () => {
    const selection = window.getSelection();
    heldSelection.current =
      selection && selection.rangeCount && !selection.isCollapsed ? selection.getRangeAt(0).cloneRange() : null;
  };
  const restoreSelection = () => {
    const held = heldSelection.current;
    heldSelection.current = null;
    const selection = window.getSelection();
    if (held && selection && selection.isCollapsed) {
      selection.removeAllRanges();
      selection.addRange(held);
    }
  };

  async function attachPicture(file: File) {
    setAttaching(true);
    try {
      const { dataUrl, type } = await encodeImageForUpload(file);
      const upload = await fetch("/api/upload", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dataUrl, name: file.name, type }),
      });
      const uploaded = await upload.json().catch(() => ({}));
      if (!upload.ok) {
        void appNotice(uploaded.error || t("That image would not upload.", { context: "table.passage.uploadFailed" }));
        return;
      }
      const response = await fetch(
        `/api/campaigns/${campaignId}/dm/messages/${message.id}/image`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: uploaded.url }),
        },
      );
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        void appNotice(data.error || t("Could not put that picture under the passage."));
      }
    } catch {
      void appNotice(t("That image would not upload.", { context: "table.passage.uploadFailed" }));
    } finally {
      setAttaching(false);
    }
  }

  if (message.authorType === "system") {
    // A halted turn whose dm_turns row is still retryable. Both halves of the
    // test matter: the link is cleared once a retry is claimed, and the
    // prefix keeps any other turn-linked message out of this branch.
    if (message.dmTurnId && haltedTurnPrefix(message.content)) {
      return (
        <HaltedTurnBanner
          campaignId={campaignId}
          turnId={message.dmTurnId}
          content={message.content}
          canRetry={canRetryTurn}
        />
      );
    }
    // A shop opened where the party stands: its line, and the way to its
    // shelf in the Market.
    if (message.shopId) {
      const shopId = message.shopId;
      return <ShopOpenLine content={message.content} onBrowse={onBrowseShop ? () => onBrowseShop(shopId) : undefined} />;
    }
    // A person's adjudication: its rolls as cards, then its line (issue 713).
    if (message.rollIds?.length) {
      return <RolledNote content={message.content} rollIds={message.rollIds} glyph={message.glyph} rollsById={rollsById} sheetsById={sheetsById} />;
    }
    return <SystemMessage content={message.content} glyph={message.glyph} />;
  }
  if (message.authorType === "dm" && isOocAnswer(message.content)) {
    // The DM's out-of-character answer to table talk put to it
    // (src/lib/dm/ooc-question.ts): an aside, not a passage, so none of a
    // passage's actions and none of its type.
    const asideActions: MessageAction[] = [copyAction(t, message, shown.text)];
    if (onReport) {
      asideActions.push(reportAction(t, message, onReport, true));
    }
    return (
      <ContextMenu items={toContextItems(asideActions)} label={t("Game Master")} className="session-dm-aside group max-w-[92%] animate-fade-up sm:max-w-2xl">
        <p className="mb-1 flex items-center gap-1.5">
          <span className="session-speaker truncate">{t("Game Master, out of character")}</span>
          <MessageActions actions={asideActions} menuLabel={t("Game Master: message actions")} quiet />
        </p>
        <div className="session-bubble session-bubble-ooc session-bubble-dm">
          <p className="whitespace-pre-wrap text-pretty">{shown.text}</p>
        </div>
        <TranslationNote message={message} shown={shown} />
      </ContextMenu>
    );
  }
  if (message.authorType === "dm") {
    const actions: MessageAction[] = [];
    if (onRenarrate) {
      actions.push({
        id: "reroll",
        name: t("Reroll"),
        label: t("Reroll this narration"),
        hint: t("Reroll: have the GM write this moment again, with the same dice and outcome"),
        glyph: "die-d20",
        icon: <RefreshCw className="size-3.5" />,
        onSelect: () => onRenarrate(message),
      });
    }
    if (onContinueScene) {
      actions.push({
        id: "continue",
        name: t("Continue the scene"),
        label: t("Continue this scene"),
        hint: t("Continue: have the GM keep writing from where this stopped, without moving the story on"),
        glyph: "ui-skip",
        icon: <FastForward className="size-3.5" />,
        onSelect: () => onContinueScene(message),
      });
    }
    if (onEditSave) {
      actions.push({
        id: "edit",
        name: t("Edit"),
        label: t("Edit this narration"),
        hint: t("Edit: fix what the GM said. Mechanics are untouched, and every dice marker must survive"),
        glyph: "tab-log",
        icon: <Pencil className="size-3.5" />,
        onSelect: () => setEditing(true),
      });
    }
    if (onPinMemory) {
      actions.push({
        // The one pin on the toolbar (issue 668): Pinned memories, shown as
        // pins in its own panel and as a pin in the menus. It used to be a
        // bookmark here while the lead's canon control wore the pin, so the
        // panel's "press the pin icon" pointed at the wrong one.
        id: "remember",
        name: t("Pin to memory"),
        label: t("Pin this to the GM's memory"),
        hint: t("Pin to memory: keep your selected text (or this whole message) in front of the GM every turn"),
        glyph: "ui-pin",
        icon: <Pin className="size-3.5" />,
        onSelect: fromTable(() => onPinMemory(message)),
      });
    }
    if (onLoreCheck) {
      actions.push({
        id: "lore",
        name: t("Lore check", { context: "table.passage.lore" }),
        label: t("Lore check this passage"),
        hint: t("Lore check: flag this passage (or your selected text) against the campaign record"),
        glyph: "system-lore",
        icon: <ShieldQuestion className="size-3.5" />,
        onSelect: fromTable(() => onLoreCheck(message)),
      });
    }
    if (onPinCanon) {
      actions.push({
        // It writes a lore entry to Facts, so it wears the Facts tab's own
        // icon, here and in the menus (issue 668).
        id: "canon",
        name: t("Add to Facts"),
        label: t("Add this passage to Facts as canon"),
        hint: t("Add to Facts (lead only): save this passage, or your selected text, as established fact"),
        glyph: "tab-facts",
        icon: <BookMarked className="size-3.5" />,
        onSelect: fromTable(() => onPinCanon(message)),
      });
    }
    if (canIllustrate) {
      actions.push({
        id: "picture",
        name: message.generatedImage ? t("Replace the picture", { context: "table.passage.pictureReplace" }) : t("Add a picture"),
        label: message.generatedImage ? t("Replace the picture", { context: "table.passage.pictureReplace" }) : t("Add a picture"),
        hint: message.generatedImage ? t("Replace picture: put an image of your own under this passage") : t("Add a picture: put an image of your own under this passage"),
        glyph: "tab-handout",
        icon: <ImagePlus className="size-3.5" />,
        busy: attaching,
        onSelect: () => pictureRef.current?.click(),
      });
    }
    if (onReplayAudio) {
      actions.push({
        id: "read",
        name: t("Read aloud"),
        label: t("Read this passage aloud"),
        hint: t("Read aloud"),
        glyph: "cue-horn",
        icon: <Volume2 className="size-3.5" />,
        busy: narrating,
        primary: true,
        onSelect: async () => {
          setNarrating(true);
          const error = await onReplayAudio(message.id);
          setNarrating(false);
          if (error) {
            void appNotice(error);
          }
        },
      });
    }
    actions.push(
      shareAction(t, () => {
        // A speaker's portrait when one is talking through the GM; the
        // scene's picture behind the words when the passage has one.
        const speakerName = message.speaker?.name ?? t("Game Master");
        const portraitUrl = message.speaker ? cast.find((member) => member.id === message.speaker?.id)?.portraitUrl : undefined;
        const pictureUrl = message.generatedImage?.url ?? null;
        share({
          kind: "card",
          label: speakerName,
          spec: passageCard({
            t,
            // A card holds what the whole table may read.
            text: (shown.open === shown.text && selectedTextIn(bodyRef.current)) || shown.open,
            speaker: speakerName,
            portraitUrl,
            pictureUrl,
            campaignName: where?.campaignName,
          }),
          sources: { ...(portraitUrl ? { portrait: portraitUrl } : {}), ...(pictureUrl ? { picture: pictureUrl } : {}) },
          campaignId: where?.campaignId,
        });
      }),
    );
    actions.push(copyAction(t, message, shown.text));
    if (onDispute) {
      actions.push(disputeAction(t, message, onDispute));
    }
    if (onReport) {
      actions.push(reportAction(t, message, onReport, true));
    }
    const menuActions = actions.map((action) => ({
      ...action,
      onSelect: () => {
        restoreSelection();
        action.onSelect();
      },
    }));
    // The picture on its way, or the reason it never came.
    const pictureSlot = scenePictureSlot(message, mediaStatus[message.id]);
    // Reroll takes: the counter only appears once a second one exists.
    const variants = message.variants ?? [];
    const variantIndex = message.variantIndex ?? 0;
    const title = message.speaker ? t("{name}, through the GM", { name: message.speaker.name }) : isPrologue(message) ? t("Prologue") : t("Game Master");
    return (
      <div
        className={cn("session-dm group", !streamed && "animate-fade-up")}
        onPointerDownCapture={(event) => {
          // React events cross portals: a press on a row of the open menu
          // arrives here too, after the selection is already gone.
          if (event.currentTarget.contains(event.target as Node)) {
            holdSelection();
          }
        }}
        onContextMenuCapture={(event) => {
          // The menu key has no press before it; a right-click was noted on
          // its press, before the browser cleared the selection.
          if (event.nativeEvent.button !== 2) {
            holdSelection();
          }
        }}
      >
        {shareDialog}
        <ContextMenu items={toContextItems(menuActions)} label={title} className="session-dm-head">
          <SectionHead
            title={title}
            glyph="tab-dm"
            level="h4"
            aside={
              <>
                {variants.length >= 2 && onSelectVariant ? (
                  <span className="flex items-center gap-0.5 font-mono text-[10px] text-stone-500">
                    <button
                      type="button"
                      onClick={() => onSelectVariant(message, variantIndex - 1)}
                      disabled={variantIndex <= 0}
                      aria-label={t("Previous take")}
                      className={cn(ui.iconAction, "-my-1.5 p-1 opacity-100 disabled:opacity-30")}
                    >
                      <ChevronLeft className="size-3.5" />
                    </button>
                    {variantIndex + 1} / {variants.length}
                    <button
                      type="button"
                      onClick={() => onSelectVariant(message, variantIndex + 1)}
                      disabled={variantIndex >= variants.length - 1}
                      aria-label={t("Next take")}
                      className={cn(ui.iconAction, "-my-1.5 p-1 opacity-100 disabled:opacity-30")}
                    >
                      <ChevronRight className="size-3.5" />
                    </button>
                  </span>
                ) : null}
                <MessageActions actions={actions} menuActions={menuActions} menuLabel={t("Passage actions")} />
              </>
            }
          />
        </ContextMenu>
        {canIllustrate ? (
          <input
            ref={pictureRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                void attachPicture(file);
              }
              event.target.value = "";
            }}
          />
        ) : null}
        <div
          ref={bodyRef}
          className="session-dm-body"
          onContextMenu={(event) => {
            // Shift keeps the browser's own menu, as it does on the host.
            if (editing || event.shiftKey || !isMouseContextMenu(event)) {
              return;
            }
            // The menu lives on the heading's host; hand it the same event
            // at the same point, from inside the host so it counts as its own.
            const target = bodyRef.current?.parentElement?.querySelector(".session-dm-head > *");
            if (!target) {
              return;
            }
            event.preventDefault();
            target.dispatchEvent(
              new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
                button: 2,
                clientX: event.clientX,
                clientY: event.clientY,
              }),
            );
          }}
        >
          {editing && onEditSave ? (
            <InlineMessageEditor
              initial={message.content}
              onCancel={() => setEditing(false)}
              onSave={async (content) => {
                const failure = await onEditSave(message, content);
                if (!failure) {
                  setEditing(false);
                }
                return failure;
              }}
            />
          ) : (
            <>
              <DmContent content={shown.text} rollsById={rollsById} sheetsById={sheetsById} cast={cast} lines={shown.lines} speaker={message.speaker} />
              <TranslationNote message={message} shown={shown} />
            </>
          )}
          {message.ritualOutcomes?.map((outcome, index) => (
            <RitualOutcomeCard key={index} outcome={outcome} />
          ))}
          {message.generatedImage ? (
            <ImageLightbox
              src={message.generatedImage.url}
              alt={message.imageRequest?.prompt || t("Scene")}
              className="ken-burns max-h-96 rounded-xl border border-stone-800"
              frameClassName="mt-3 overflow-hidden rounded-xl"
            />
          ) : pictureSlot ? (
            <MediaPlaceholder
              label={t("Illustrating the scene...")}
              status={pictureSlot.status}
              fallbackStartedAt={message.createdAt}
            />
          ) : null}
          {narrationFailure ? (
            // The story carries on without the voice, but not silently
            // (issue 88): what went wrong, and a way to ask again.
            <p role="status" className="live-in mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-amber-400/90">
              <VolumeX className="size-3.5 shrink-0" />
              <span className="min-w-0">{t("This passage was not read aloud. {reason}", { reason: narrationFailure })}</span>
              {onReplayAudio ? (
                <button
                  type="button"
                  disabled={narrating}
                  aria-busy={narrating}
                  onClick={async () => {
                    setNarrating(true);
                    const error = await onReplayAudio(message.id);
                    setNarrating(false);
                    if (error) {
                      void appNotice(error);
                    }
                  }}
                  className="motion-press rounded-md border border-amber-800/60 px-1.5 py-0.5 text-amber-200 hover:border-amber-600 disabled:opacity-60"
                >
                  {narrating ? t("Trying…") : t("Try again", { context: "table.passage.tryAgain" })}
                </button>
              ) : null}
            </p>
          ) : null}
          {(() => {
            // The message that introduced an area shows its map inline.
            // The map lives on the location row, so lead redraws and
            // layout revisions refresh here automatically.
            const location = message.locationId
              ? locationsById.get(message.locationId)
              : undefined;
            if (!location) {
              return null;
            }
              if (location.mapImage) {
                return (
                  <figure className="mt-3 max-w-md">
                    <ImageLightbox
                      src={location.mapImage.url}
                      alt={t("Map of {name}", { name: location.name })}
                      caption={location.name}
                      className="max-h-96 rounded-xl border border-stone-800"
                    />
                    <figcaption className="mt-1 text-xs text-stone-500">
                      {location.name}
                    </figcaption>
                  </figure>
                );
              }
              // Still charting, or why it could not be (kept on the place, so
              // a reload does not wait for a map that is not coming).
              const slot = locationMapSlot(location, message.createdAt, mediaStatus[location.id]);
              return slot ? (
                <MediaPlaceholder
                  label={t("Charting the area...")}
                  status={slot.status}
                  fallbackStartedAt={message.createdAt}
                />
              ) : null;
          })()}
        </div>
      </div>
    );
  }
  if (blocked) {
    return <BlockedMessage />;
  }
  return (
    <PlayerMessage
      message={message}
      mine={mine}
      sheets={sheets}
      sheetsById={sheetsById}
      membersById={membersById}
      onReport={onReport}
      onTakeBack={onTakeBack}
    />
  );
});
