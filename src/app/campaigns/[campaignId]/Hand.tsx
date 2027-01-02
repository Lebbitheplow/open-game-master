"use client";

import { borrowerReactors, companionReactors, gmTurnCompanion, gmTurnDominated, initiativeCharacter, offTurnReactors, selectedCharacter } from "@/lib/player-characters";

import { ChevronDown, CircleHelp, SlidersHorizontal } from "lucide-react";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties, Dispatch, RefObject, SetStateAction } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { useLocale, useT, useTp } from "@/lib/locale";
import { castRefusalLine } from "@/lib/i18n/line-readers";
import { Tooltip } from "@/components/ui/Tooltip";
import { askConcentrationSwap, isConcentrationQuestion } from "@/components/concentration-prompt";
import type { ConcentrationSwap } from "@/lib/dm/concentration-confirm-logic";
import { HandAimBar, HandReadPanel, type HandTargetChip } from "@/app/campaigns/[campaignId]/HandAimBar";
import { costShort, HandCardFace, HandPlayedCard, WIELD_LABEL } from "@/app/campaigns/[campaignId]/HandCardFace";
import { HandArrange } from "@/app/campaigns/[campaignId]/HandArrange";
import { HandMoreSheet } from "@/app/campaigns/[campaignId]/HandMoreSheet";
import { HandGroupFace, HandGroupView, fanStep } from "@/app/campaigns/[campaignId]/HandGroups";
import { useHandLayout } from "@/app/campaigns/[campaignId]/useHandLayout";
import { HAND_TUTORIAL_ID, HandTutorial } from "@/app/campaigns/[campaignId]/HandTutorial";
import { useHandSpells, useHandSummons } from "@/app/campaigns/[campaignId]/HandSpells";
import { HandReactPrompt } from "@/app/campaigns/[campaignId]/HandReactPrompt";
import { HandPips } from "@/app/campaigns/[campaignId]/HandPips";
import { HandSuggestButton, readFightPicks } from "@/app/campaigns/[campaignId]/HandSuggest";
import { HandSuggestContext } from "@/app/campaigns/[campaignId]/HandSuggestMarks";
import { useHints } from "@/lib/hints-pref";
import { useSuggest } from "@/app/campaigns/[campaignId]/useSuggest";
import { deadAllyTargets, handTargets, statBlockTargets } from "@/app/campaigns/[campaignId]/handTargets";
import { useHandCoversBoard, usePhone } from "@/app/campaigns/[campaignId]/useDocked";
import { holdPendingCards, useHandChoices, useHandPending } from "@/app/campaigns/[campaignId]/useHandChoices";
import { deriveHand, waitingHand, type HandCard, type HandGearContext } from "@/lib/battlemap/hand";
import { cardDisplayName } from "@/lib/battlemap/hand-display";
import { contentName } from "@/lib/content/names";
import { hostOffers, offersStoryModel, useCapabilities } from "@/lib/use-capabilities";
import { boardFactsForHost } from "@/lib/battlemap/mt-mr-hand";
import { wakeableSpells } from "@/lib/dm/shake-awake-logic";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import { feetForHost } from "@/lib/battlemap/zone-feet";
import type { PlayerMapView } from "@/lib/battlemap/view-types";
import { END_TURN_ID, HAND_FAN_CAP, arrangeHand, isUrgentCard, seatPicked, startingLayout } from "@/lib/battlemap/hand-layout";
import { groupHand, handBoardChoices, isGroup, type HandGroup } from "@/lib/battlemap/hand-groups";
import {
  HAND_TARGET_EVENT,
  HAND_BOARD_ACTION_EVENT,
  HAND_BOARD_STATUS_EVENT,
  HAND_BOARD_CONTROL_EVENT,
  HAND_BOARD_SURFACE_EVENT,
  handReady,
  type HandBoardActionDetail,
  type HandBoardControlDetail,
  composeDisplaySentence,
  composeSentence,
  intentBody,
  previewRows,
  shareList,
  targetFromComposedText,
  type HandAim,
  type HandTargetDetail,
} from "@/lib/battlemap/hand-play";
import type { HandShare } from "@/lib/battlemap/hand-intent";
import { offeredBoardControl, type BoardControl, type BoardPanel } from "@/lib/addons/board-bridge";
import { areaForHost, describePick, hasPick, pickHint } from "@/lib/battlemap/hand-area";
import { holdSentReactions, reactionAim, reactionCards, reactionStrips, withReactions, offTurnReactionCards } from "@/lib/battlemap/hand-react";
import { cardTargets, resolvePicks, suggestMoves, suggestionMarks, type AimPools, type SuggestedCard, type SuggestionMark } from "@/lib/battlemap/hand-suggest";
import { mountableSteeds } from "@/lib/battlemap/hand-mount-logic";
import { readSummonControl, summonBoardControls } from "@/lib/battlemap/hand-summon";
import { aimedCard } from "@/lib/battlemap/hand-odds";
import { liveNotice, turnCharacterId, turnFromEncounter, turnPips, turnSignature, type HandNotice } from "@/lib/battlemap/hand-table";

import type { TargetEdge } from "@/lib/battlemap/view-tactics";
import { replayAnimation } from "@/lib/motion/replay";
import { finishTour, useTourFinished } from "@/lib/tours/tour-store";
import type { InputKind } from "@/lib/campaign-types";
import type { Floor } from "@/lib/db/campaigns";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { turnHeldLine, useTurnHeld } from "@/app/campaigns/[campaignId]/TurnHoldNote";
import { turnAnsweringLine, useTurnAnswering } from "@/app/campaigns/[campaignId]/TurnAnswering";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { prefersReducedMotion } from "@/lib/effects-mode";
import { turnWords } from "@/lib/battlemap/turn-words";

// The Hand: on your turn in a fight, your options as cards above the message
// box (docs/visual-overhaul-plan.md 5.2, 5.3, 5.7). It adds to the composer
// and replaces nothing: every card ends as the same POST the box makes, and
// the box is always there to type in instead.

const COLLAPSED_KEY = "odm:hand-collapsed";
// The phone desk's drawer keeps its own fold: a card played there puts the
// Hand away for the story above it, which says nothing of the cards on the
// board's dock (Hand.tsx drawer).
const TABLE_COLLAPSED_KEY = "odm:hand-collapsed-table";
const STORE_EVENT = "odm-hand-store";
// The committed card's beats, in step with hand.css and hand-motion.css: the
// card has left the fan by LEFT_MS, and its face-up copy has played, waited
// out the die and spent itself by PLAYED_MS. FOLD_MS is the fan folding away.
const LEFT_MS = 420;
const PLAYED_MS = 1240;
const FOLD_MS = 420;

// Like composerGate, the Hand's words live in the dictionaries (table.hand.*)
// and the pure helpers this file drives (shareControl, handTargets,
// holdPendingCards, reactionCards) take the translator as their first
// argument, so a language switch rewords the whole hand at once.
type Translator = (key: string, vars?: Record<string, string | number>) => string;

// What a shared casting is counted in (HandCard.shares.unit), for the share
// row's words. English and French both pluralize these with a plain "s".
const SHARE_UNIT_KEY: Record<NonNullable<HandCard["shares"]>["unit"], string> = {
  dart: "dart",
  ray: "ray",
  beam: "beam",
  strike: "strike",
  creature: "creature",
};

function subscribeStore(callback: () => void) {
  window.addEventListener(STORE_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(STORE_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function readFlag(key: string, unset = false): boolean {
  try {
    const stored = window.localStorage.getItem(key);
    return stored === null ? unset : stored === "1";
  } catch {
    return unset;
  }
}

function writeFlag(key: string, on: boolean) {
  try {
    window.localStorage.setItem(key, on ? "1" : "0");
  } catch {
    // Storage can be denied; the choice then lasts as long as the page.
  }
  window.dispatchEvent(new Event(STORE_EVENT));
}

// The board-native panel's mirror of the aim bar's share row (HandShares):
// one more or one fewer dart, ray or beam on a creature, or a creature taken
// or let go, as "id:+" and "id:-".
function shareControl(t: Translator, card: HandCard, aim: HandAim, offered: HandTargetChip[], shares: HandShare[]): BoardControl {
  const rule = card.shares!;
  const list = shareList(card, aim, { shares });
  const count = (id: string) => list.find((share) => share.id === id)?.count ?? 0;
  const left = rule.stack ? count(aim.id) - 1 : rule.count - list.length;
  const unit = (n: number) => `${t(SHARE_UNIT_KEY[rule.unit])}${n === 1 ? "" : "s"}`;
  const others = offered.filter((target) => target.id !== aim.id);
  const options = rule.stack
    ? others.flatMap((target) => [
        {
          value: `${target.id}:+`,
          label: t("One more {unit} on {name} ({count})", { unit: unit(1), name: target.name, count: count(target.id) }),
          disabled: left > 0 ? null : t("Every {unit} is placed.", { unit: unit(1) }),
        },
        {
          value: `${target.id}:-`,
          label: t("One fewer {unit} on {name}", { unit: unit(1), name: target.name }),
          disabled: count(target.id) ? null : t("{name} has none.", { name: target.name }),
        },
      ])
    : others.map((target) => {
        const taken = count(target.id) > 0;
        return { value: `${target.id}:${taken ? "-" : "+"}`, label: `${taken ? "✓ " : ""}${target.name}`, disabled: taken || left > 0 ? null : t("Every place is taken.") };
      });
  return {
    id: "hand-share",
    label: rule.stack ? t("Share out the {unit}s", { unit: unit(1) }) : t("Who else it takes (up to {count})", { count: rule.count }),
    disabled: null,
    options,
  };
}

// No reaction waits on the GM: the same empty list each render, so the memos
// that read it keep their cards.
const NO_REACTIONS_SENT: readonly string[] = [];

function HandInner({
  campaignId,
  sheets,
  meUserId,
  activeSheetId,
  encounter,
  floor,
  inputBlocked,
  blockedReason,
  input,
  setInput,
  onKindChange,
  composerRef,
  trackAmmo,
  leaving,
  inDesk = false,
  edges,
  feet,
  unseen,
  reactors,
  drops,
  mounts,
  board,
  sight,
  genre,
  multiCharacter,
  runsTable = false,
  runsDominated = false,
  reactionsOnly = false,
  boardEndsTurn = false,
  onComposeAs,
  reactionsSent = NO_REACTIONS_SENT,
  onReactionSent,
}: {
  campaignId: string;
  sheets: CharacterSheet[];
  meUserId: string;
  activeSheetId?: string;
  encounter: PublicEncounter;
  floor: Floor;
  inputBlocked: boolean;
  blockedReason: string;
  input: string;
  setInput: Dispatch<SetStateAction<string>>;
  onKindChange: (kind: InputKind) => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  // The table's ammunition variant rule: on, an empty quiver stops the card.
  trackAmmo?: boolean;
  // The fight is over and the mount is about to go: the fan folds away (FOLD_MS).
  leaving?: boolean;
  // The Hand is drawn in the desk's row, not in a slot on the staged board or
  // the board's dock (Composer.tsx): on a phone that is the Table tab's drawer.
  inDesk?: boolean;
  // The board's verdict from this character to each enemy (cover, flanking),
  // keyed by enemy id; absent off the map.
  edges?: Record<string, TargetEdge>;
  // How far each creature on the board stands from this character, in feet
  // (PlayerMapView.feet): a reaction whose reach a hit lies beyond is not dealt.
  feet?: Record<string, number>;
  // Who on the board this character has no line of sight to
  // (PlayerMapView.unseen): a reaction that needs its creature seen is not dealt.
  unseen?: string[];
  // The same two for the person's other characters who may react
  // (PlayerMapView.reactors), each from where they stand.
  reactors?: PlayerMapView["reactors"];
  // What lies on the board, and who rides what (issue #424): the gear cards'
  // Pick up and Dismount.
  drops?: PlayerMapView["drops"];
  mounts?: PlayerMapView["mounts"];
  // The engine's verdicts on this character's own square (PlayerMapView.self):
  // a Hide refused there, the Silence it stands in.
  board?: PlayerMapView["self"];
  // Sight as this character's attack roll reads it (PlayerMapView.sight).
  sight?: PlayerMapView["sight"];
  genre?: string | null;
  // The table's fielding rule: with all of a player's characters fielded,
  // any of them may answer a hit with a reaction, not only the one acting.
  multiCharacter?: "off" | "one_active" | "all_active";
  // A person running the table: on the turn of a companion nobody commands,
  // the Hand is that companion's (player-characters.ts gmTurnCompanion).
  runsTable?: boolean;
  // And on the turn of a hero the other side dominates, that hero's
  // (player-characters.ts gmTurnDominated), on a host that takes its cards.
  runsDominated?: boolean;
  // Only the reactions the person's characters may take now: the GM seat
  // on a turn that is not one of theirs, under the monsters' hand. Nothing
  // shows while none is offered.
  reactionsOnly?: boolean;
  // The board beside the Hand has the End turn button (SessionView.tsx).
  boardEndsTurn?: boolean;
  // A card's sentence handed to the message box ("Edit in chat"), with the
  // hero it speaks for: another hero's reaction card hands that hero, so the
  // words are sent as theirs (the composer's Speaking as), not as the hero
  // whose turn it is (issue 685).
  onComposeAs?: (characterId: string | null) => void;
  // The heroes a reaction was sent for that the GM has not resolved yet, and
  // the call that adds one (SessionView.tsx): their reaction cards wait.
  reactionsSent?: readonly string[];
  onReactionSent?: (characterId: string) => void;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const turnId = turnCharacterId(encounter);
  const capabilities = useCapabilities();
  // A companion's reactions, for its commander or the GM seat that plays it
  // (issue 685), on a host that takes their cards.
  const companionsReact = hostOffers(capabilities, "companionReactions");
  const sheet = useMemo(
    () =>
      initiativeCharacter(sheets, meUserId, turnId) ??
      (runsTable && !reactionsOnly ? gmTurnCompanion(sheets, turnId) : null) ??
      (runsDominated && !reactionsOnly ? gmTurnDominated(sheets, turnId, encounter.sides) : null) ??
      selectedCharacter(sheets, meUserId, activeSheetId) ??
      // The GM seat holding no hero of its own answers for the companions it
      // plays: the first of them heads its reactions.
      (reactionsOnly && companionsReact ? (companionReactors(sheets, meUserId, undefined, runsTable)[0] ?? null) : null),
    [sheets, meUserId, activeSheetId, turnId, runsTable, runsDominated, reactionsOnly, encounter.sides, companionsReact],
  );
  const floorTurn = floor.mode === "initiative" ? floor.userIds.includes(meUserId) : !inputBlocked;
  const floorName = floor.mode === "initiative" ? floor.currentName : undefined;

  // The engine's count, and nothing else: the Hand keeps no ledger of its own
  // (src/lib/battlemap/hand-table.ts).
  const turn = useMemo(
    () => (sheet ? turnFromEncounter(encounter, sheet, { myTurn: floorTurn, currentName: floorName }) : null),
    [encounter, sheet, floorTurn, floorName],
  );
  const myTurn = turn?.myTurn ?? floorTurn;
  const currentName = turn?.currentName ?? floorName;
  const signature = turn ? turnSignature(turn) : "";

  const spells = useHandSpells(sheet);
  // A card sent and not yet resolved holds the cards of its cost (useHandChoices.ts).
  const { waiting, setPending } = useHandPending(signature);

  // Each open hit's id rides on its cards as the hit they answer (issue 685);
  // a host that does not take one is sent none.
  const aimsHits = hostOffers(capabilities, "reactionHits");
  const hits = useMemo(
    () => (aimsHits ? encounter.lastHits : encounter.lastHits?.map((hit) => ({ ...hit, id: undefined }))),
    [encounter.lastHits, aimsHits],
  );
  // The board measures from the viewer's own acting character, so its distances
  // say nothing of a companion or dominated hero the GM seat plays.
  // The feet from an area the character keeps are read only from a host that
  // says it sends them (src/lib/capabilities.ts ownZoneFeet).
  const zoneFeet = hostOffers(capabilities, "ownZoneFeet");
  // One the Hand shows in the viewer's own character's place (a companion, a
  // second hero) is measured from where they stand.
  const standsElsewhere = sheet ? reactors?.[sheet.id] : undefined;
  const hostFeet = useMemo(() => feetForHost(standsElsewhere?.feet ?? feet, zoneFeet), [standsElsewhere, feet, zoneFeet]);
  const ownFeet = standsElsewhere || sheet?.userId === meUserId ? hostFeet : undefined;
  const ownUnseen = standsElsewhere?.unseen ?? unseen;
  // Everyone a redirect may turn a blow onto, friend or foe (Misdirection).
  const creatures = useMemo(
    () => handTargets(t, encounter.enemies, sheets, sheet?.id, undefined, encounter.sides),
    [encounter.enemies, sheets, sheet?.id, encounter.sides, t],
  );
  const reactions = useMemo(
    // Under the monsters' hand the hero hit is named, as the others are.
    () =>
      sheet && turn
        ? holdSentReactions(
            reactionCards(t, sheet, turn, hits ?? [], sheets, reactionsOnly ? sheet.name : t("you"), hostFeet, encounter.lastSaves, ownFeet ? creatures : undefined, ownFeet && ownUnseen ? new Set(ownUnseen) : undefined, spells),
            reactionsSent,
            sheet.id,
            t,
          )
        : [],
    [sheet, turn, hits, sheets, reactionsOnly, reactionsSent, hostFeet, encounter.lastSaves, ownFeet, creatures, ownUnseen, spells, t],
  );
  // A player's other characters hit while this one acts (a person playing
  // several heroes), and the companions they play: their reactions too, each
  // card naming its hero.
  const othersReactions = useMemo(
    () =>
      sheet && (hits?.length || encounter.lastSaves?.length)
        ? holdSentReactions(
            offTurnReactionCards(
              t,
              [
                ...offTurnReactors(sheets, meUserId, sheet.id, multiCharacter),
                // A character held for another player reacts beside the
                // person's own hero, and their own beside it (issue 997).
                ...borrowerReactors(sheets, meUserId, sheet.id, activeSheetId),
                ...(companionsReact ? companionReactors(sheets, meUserId, sheet.id, runsTable) : []),
              ].map((other) => ({
                sheet: other,
                turn: turnFromEncounter(encounter, other, { myTurn: false, currentName: floorName }),
                // Absent from an older host: every card is dealt, as before.
                ...(reactors?.[other.id]
                  ? {
                      feet: feetForHost(reactors[other.id].feet, zoneFeet),
                      unseen: new Set(reactors[other.id].unseen),
                      foes: handTargets(t, encounter.enemies, sheets, other.id, undefined, encounter.sides),
                    }
                  : {}),
              })),
              hits ?? [],
              sheets,
              encounter.lastSaves,
            ),
            reactionsSent,
            sheet.id,
            t,
          )
        : [],
    [sheet, hits, sheets, meUserId, multiCharacter, encounter, floorName, companionsReact, runsTable, reactionsSent, reactors, zoneFeet, t],
  );
  // The allies Sleep or Hypnotic Pattern holds, for the Wake card: only from
  // a host that resolves it (src/lib/capabilities.ts shakeAwake), with the
  // board's feet to each where it measures this character.
  const wakes = hostOffers(capabilities, "shakeAwake");
  // The creatures the Mount card offers: only from a host whose actions
  // route knows the card (src/lib/capabilities.ts mountCard).
  const mounting = hostOffers(capabilities, "mountCard");
  const gear = useMemo<HandGearContext | undefined>(
    () =>
      sheet
        ? {
            drops,
            mount: mounts?.[sheet.id] ?? null,
            ...(mounting ? { steeds: mountableSteeds(sheet, sheets, ownFeet) } : {}),
            allies: sheets.filter((entry) => entry.id !== sheet.id).length,
            dying: sheets
              .filter((entry) => entry.currentHp <= 0 && !entry.deathSaves?.dead && !entry.deathSaves?.stable)
              .map((entry) => ({ id: entry.id, name: entry.name })),
            ...(wakes
              ? {
                  sleepers: sheets
                    .filter((entry) => entry.id !== sheet.id && wakeableSpells(entry.conditions, entry.conditionMeta as ConditionMetaMap).length)
                    .map((entry) => ({ id: entry.id, name: entry.name, ...(ownFeet?.[entry.id] !== undefined ? { feet: ownFeet[entry.id] } : {}) })),
                }
              : {}),
            // The Study card (issue 1501, step 5): the server's word that
            // the enemy in sight is a group nobody has read for a leader.
            ...(encounter.leaderUnread ? { unreadFoes: true } : {}),
          }
        : undefined,
    [sheet, sheets, drops, mounts, wakes, mounting, ownFeet, encounter.leaderUnread],
  );
  // A host too old to catch the creatures in a laid blast keeps its blasts
  // aimed at one enemy (src/lib/capabilities.ts handBlasts).
  const blasts = hostOffers(capabilities, "handBlasts");
  // Sharing a casting out among creatures (issue 570): a host that does not
  // read the shares takes the aimed creature alone, so the split stays shut.
  const splits = hostOffers(capabilities, "handShares");
  // The creature a summoning spell calls (issue 685): a host without the
  // picker leaves its summon cards to the GM, as before.
  const summons = useHandSummons(sheet, hostOffers(capabilities, "summonPicker"));
  // A wand's, a staff's or a scroll's spell as a card: a host that cannot
  // resolve one leaves them typed.
  const items = hostOffers(capabilities, "handItemCasts");
  // Magic ammunition on a weapon's card: a host that does not read the pick
  // would fire ordinary arrows, so the card does not offer it there.
  const magicAmmo = hostOffers(capabilities, "magicAmmo");
  const flurryAims = hostOffers(capabilities, "flurryAims");
  const cubeStorms = hostOffers(capabilities, "cubeStorms");
  // A host whose Flame Tongue always burns has no word to light it by.
  const kindles = hostOffers(capabilities, "kindledWeapons");
  const steadyAim = hostOffers(capabilities, "steadyAim");
  const turnHeld = useTurnHeld(encounter);
  // Their own move is still with the GM: only the End turn card waits
  // (TurnAnswering.tsx); the rest of the hand plays on.
  const turnAnswering = useTurnAnswering(sheet?.id);
  const squareLight = hostOffers(capabilities, "handSquareLight");
  const cards = useMemo(() => {
    if (!sheet || !turn) return [];
    if (reactionsOnly) return [...reactions, ...othersReactions];
    // The board reads the viewer's own token, so it says nothing of a
    // companion or a dominated hero the GM seat plays.
    // The light on the square is read only from a host that says it sends it
    // (src/lib/capabilities.ts handSquareLight).
    const ownBoard = sheet.userId === meUserId ? boardFactsForHost(board, squareLight) : undefined;
    const dealt = [...othersReactions, ...holdPendingCards(t, withReactions(reactions, deriveHand(sheet, turn, { spells, trackAmmo, gear, blasts, summons, items, magicAmmo, kindles, steadyAim, board: ownBoard }, t, locale)), waiting)].map((card) => (card.area ? { ...card, area: areaForHost(card.area, cubeStorms) } : card));
    // Their End Turn is in and the move waits on a watcher's stop
    // (turn-hold.ts): the turn takes nothing more but a reaction, and every
    // other card says why, End turn's own included.
    const ending = turnHeld?.characterId === sheet.id ? turnHeldLine(turnHeld, true, t) : null;
    if (ending) {
      return dealt.map((card) => (card.cost === "reaction" ? card : { ...card, disabled: ending }));
    }
    const answering = turnAnswering ? turnAnsweringLine(t) : null;
    return answering ? dealt.map((card) => (card.intent.card === "basic" && card.intent.action === "end-turn" ? { ...card, disabled: answering } : card)) : dealt;
  }, [sheet, turn, reactions, othersReactions, reactionsOnly, spells, trackAmmo, gear, blasts, summons, items, magicAmmo, flurryAims, cubeStorms, kindles, steadyAim, waiting, board, meUserId, turnHeld, turnAnswering, squareLight, t, locale]);

  // Cards that spend one thing (spell slots, ki, superiority dice, gear, the
  // basic actions) gather under one card each (issue 528, hand-groups.ts).
  const { units, groups } = useMemo(() => groupHand(cards, sheet, t), [cards, sheet, t]);
  // Where each card or group sits, the fan or "more": the player's own
  // arrangement for this character when they have made one (issue 231). A
  // card inside a group may still be seated on its own as a favourite.
  const { layout, save: saveLayout } = useHandLayout(campaignId, sheet);
  const arrangement = useMemo(() => arrangeHand(units, layout, HAND_FAN_CAP, cards), [units, layout, cards]);
  const freshIds = useMemo(() => new Set(arrangement.freshIds), [arrangement.freshIds]);
  const [arranging, setArranging] = useState(false);
  // The group opened as a hand of its own; it closes itself if the group
  // no longer folds (a spell unprepared below the fold).
  const [openGroupId, setOpenGroupId] = useState<string | null>(null);
  const openGroup = groups.find((group) => group.id === openGroupId) ?? null;
  const sectionRef = useRef<HTMLElement>(null);

  const [pickedId, setPickedId] = useState<string | null>(null);
  // A card that cannot be played now, opened to be read (HandReadPanel).
  const [readId, setReadId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [riderIds, setRiderIds] = useState<string[]>([]);
  const [played, setPlayed] = useState<{ card: HandCard; seq: number } | null>(null);
  const playedTimer = useRef<number | undefined>(undefined);
  const [folding, setFolding] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const commitBusy = useRef(false);
  const [boardChoices, setBoardChoices] = useState<"attack" | "cast" | null>(null);
  const [boardNative, setBoardNative] = useState(false);
  const [boardSwap, setBoardSwap] = useState<ConcentrationSwap | null>(null);
  const swapReply = useRef<((value: ConcentrationSwap | null) => void) | null>(null);
  const swapTurn = useRef("");
  const boardTarget = useRef<string | null>(null);
  const boardRequest = useRef(false);
  const [boardCommit, setBoardCommit] = useState<{ id: string; signature: string; campaignId: string; characterId: string } | null>(null);
  // A notice holds only for the turn it was raised on (liveNotice, issue 668).
  const [noticeEntry, setNoticeEntry] = useState<HandNotice | null>(null);
  const noticeKey = `${sheet?.id ?? ""}|${signature}`;
  const notice = liveNotice(noticeEntry, noticeKey);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // A card's beat belongs to the page it played on: unmounting takes its timer.
  useEffect(() => () => window.clearTimeout(playedTimer.current), []);

  // The phone's Table tab is the drawer: the desk's Hand folds itself into one
  // strip after a card, so the answer it drew can be read, and waits there
  // until the reader opens it. The board's dock keeps its cards (inDesk is the
  // desk).
  const drawer = usePhone() && inDesk;
  const foldKey = drawer ? TABLE_COLLAPSED_KEY : COLLAPSED_KEY;
  // Put away until the reader says otherwise where the open cards would leave
  // them no board; once they have shown or hidden the Hand, that choice holds.
  const covers = useHandCoversBoard();
  const collapsed = useSyncExternalStore(subscribeStore, () => readFlag(foldKey, covers), () => false);
  // Once per account, like the tours (issue #306): only a definite "not
  // finished" from the account shows it unasked.
  const tutorialFinished = useTourFinished(HAND_TUTORIAL_ID);
  const [tutorialAsked, setTutorialAsked] = useState(false);
  // What a card's beat reads when it ends, not the render that started it:
  // whether the reader is at the Hand again by then (a card raised or read, a
  // group or the other cards open, the Hand being customized, its help asked
  // for), which keeps it out, and whether it is still the drawer's.
  const beatEnd = useRef({ busy: false, drawer: false });
  // In the layout phase, so the flush that clears a played card writes it too: a
  // passive effect came after the beat's end when both timers were due at once.
  useLayoutEffect(() => {
    beatEnd.current = { busy: Boolean(pickedId || readId || openGroupId || moreOpen || arranging || tutorialAsked), drawer };
  }, [pickedId, readId, openGroupId, moreOpen, arranging, tutorialAsked, drawer]);
  const showTutorial = !boardNative && !collapsed && (tutorialAsked || (tutorialFinished === false && myTurn));

  // A card that stopped being playable (the turn moved on) drops out of aim.
  const picked = cards.find((card) => card.id === pickedId && !card.disabled) ?? null;
  // Read only while it stays unplayable: once the turn comes, a press aims it.
  const reading = picked ? null : cards.find((card) => card.id === readId && card.disabled) ?? null;
  const riders = useMemo(
    () => cards.filter((card) => riderIds.includes(card.id) && !card.disabled),
    [cards, riderIds],
  );

  const targets = useMemo<HandTargetChip[]>(
    () => handTargets(t, encounter.enemies, sheets, sheet?.id, edges, encounter.sides, { round: encounter.round, orderReady: encounter.orderReady, order: encounter.order }, sheet?.userId === meUserId ? sight : undefined),
    [t, encounter.enemies, sheets, sheet?.id, edges, encounter.sides, encounter.round, encounter.orderReady, encounter.order, sight, sheet?.userId, meUserId],
  );
  const enemyTargets = useMemo(() => targets.filter((target) => target.kind === "enemy"), [targets]);
  const partyTargets = useMemo(() => targets.filter((target) => target.kind !== "enemy"), [targets]);
  // A card that takes the dead (Revivify, Hand of Ultimate Mercy) is aimed at
  // them alone (src/lib/srd/dead-targets.ts).
  const deadTargets = useMemo(() => deadAllyTargets(sheets, sheet?.id, encounter.sides), [sheets, sheet?.id, encounter.sides]);
  const rowTargets = useMemo(() => statBlockTargets(encounter.enemies), [encounter.enemies]);
  // A redirect's creature may be friend or foe, the acting hero too when the
  // card is another hero's (reactionPicks leaves out the holder and the attacker).
  const redirects = picked?.pickWithin !== undefined || picked?.pickOf !== undefined;
  const pickable = useMemo(() => (redirects ? [...enemyTargets, ...partyTargets] : enemyTargets), [redirects, enemyTargets, partyTargets]);

  // A tap on the board while a card is raised arrives as the HUD's own
  // sentence in the message box; it is read here rather than stored, so the
  // board needs to know nothing about the Hand.
  const boardName = !boardNative && picked?.target === "enemy" ? targetFromComposedText(input, pickable.map((target) => target.name)) : null;
  // A reaction answers one recorded attack: its target is fixed by it (the
  // attacker for Hellish Rebuke, the ally for Cutting Words), not picked.
  const fixed = picked?.intent.card === "reaction" && sheet ? reactionAim(picked, hits ?? [], picked.actor?.id ?? sheet.id, sheets) : null;
  const fixedChip = useMemo(() => fixed ? targets.find((target) => target.id === fixed.id) ?? { ...fixed, note: "" } : null, [fixed, targets]);
  // Everyone a card could be aimed at; which of them a given card is offered
  // is cardTargets' to say (hand-suggest.ts), for the aim bar and for Suggest.
  const pools = useMemo<AimPools<HandTargetChip>>(
    () => ({ enemies: enemyTargets, party: partyTargets, dead: deadTargets, rows: rowTargets, feet: ownFeet }),
    [enemyTargets, partyTargets, deadTargets, rowTargets, ownFeet],
  );
  const offered = useMemo(() => (fixedChip ? [fixedChip] : picked ? cardTargets(picked, pools) : []), [fixedChip, picked, pools]);
  const self = partyTargets.find((target) => target.kind === "self") ?? null;
  const aim =
    picked?.target === "self"
      ? self
      : fixedChip ??
        (boardName ? offered.find((target) => target.name === boardName) : null) ??
        offered.find((target) => target.id === targetId) ??
        null;
  // What the hover previews are worked against until something is aimed at.
  const defaultAim = aim?.kind === "enemy" ? aim : enemyTargets[0] ?? null;
  const conditions = sheet?.conditions ?? EMPTY;
  // The card as aimed: an option that hangs on the aim (Rapid Strike needs
  // advantage to trade) is judged against it (hand-odds.ts aimedCard).
  const raised = useMemo(
    () => (picked ? aimedCard(picked, aim ?? (picked.target === "enemy" ? defaultAim : null), conditions, t) : null),
    [picked, aim, defaultAim, conditions, t],
  );

  // A workshop action's strike takes Divine Smite as a swing does (hand-actions.ts).
  const attachedRiders = (picked?.intent.card === "attack" && !picked.intent.offHand) || picked?.ridden ? (picked?.ridden ? riders.filter((rider) => rider.id === "rider:divine smite") : riders) : EMPTY_CARDS;
  // The options, trigger, choice and area the card carries; the board hears
  // of the raised card from here too (useHandChoices.ts).
  const { choices, resetChoices, barProps } = useHandChoices(raised, aim);
  const sentence = raised ? composeSentence(raised, aim, attachedRiders, choices) : "";
  const displaySentence = raised ? composeDisplaySentence(raised, aim, attachedRiders, choices, t, locale) : "";
  const rows = useMemo(
    () => (raised ? previewRows(raised, aim ?? (raised.target === "enemy" ? defaultAim : null), conditions, choices, t, locale) : []),
    [raised, aim, defaultAim, conditions, choices, t, locale],
  );

  // Where there is no room for both (a phone, a fight on the stage) the aim
  // bar takes the fan's place, and the card that was pressed goes with it:
  // the keyboard follows into the aim bar rather than falling out of the
  // hand, so its targets are a Tab away and Escape still lets the card go.
  useEffect(() => {
    if (!pickedId) return;
    const frame = window.requestAnimationFrame(() => {
      const section = sectionRef.current;
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (!section || (active && section.contains(active) && active.offsetParent !== null)) return;
      if (active && active !== document.body && !section.contains(active)) return;
      section.querySelector<HTMLElement>(".hand-aim button:not([disabled])")?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pickedId]);

  const clearAim = useCallback(() => {
    setPickedId(null);
    setTargetId(null);
    resetChoices();
  }, [resetChoices]);

  // A card let go (Escape, or the aim bar's Back) hands the keyboard back to
  // the card itself, which the fan shows again where the aim bar stood.
  const releaseAim = useCallback(() => {
    const id = pickedId;
    clearAim();
    if (!id) return;
    window.requestAnimationFrame(() => {
      const card = [...(sectionRef.current?.querySelectorAll<HTMLElement>("[data-card-id]") ?? [])].find(
        (element) => element.dataset.cardId === id,
      );
      card?.focus({ preventScroll: true });
    });
  }, [pickedId, clearAim]);

  // The fan folds away once: the hand-fold button and the drawer after a card
  // both play it, and the flag follows the animation so the cards leave before
  // the strip takes their place. A reader who asked for less motion gets the
  // fold at once, as the button always gave it.
  const foldFan = useCallback(() => {
    if (prefersReducedMotion()) {
      writeFlag(foldKey, true);
      return;
    }
    if (folding) return;
    setFolding(true);
    window.setTimeout(() => {
      writeFlag(foldKey, true);
      setFolding(false);
    }, FOLD_MS);
  }, [foldKey, folding]);

  // Escape lets an aimed card go even when the keyboard is in no element: the
  // pressed card can be redrawn under the pointer (a search's fan) after the
  // effect above has run, leaving the focus on the page, where the hand's own
  // Escape never hears it. Only then: a dialog or a field keeps its Escape.
  useEffect(() => {
    if (!pickedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const active = document.activeElement;
      if (active && active !== document.body && active !== document.documentElement) return;
      releaseAim();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pickedId, releaseAim]);

  useEffect(() => {
    const onTarget = (event: Event) => {
      const detail = (event as CustomEvent<HandTargetDetail>).detail ?? {};
      const found = targets.find((target) => target.id === detail.id || target.name === detail.name);
      if (found) setTargetId(found.id);
    };
    window.addEventListener(HAND_TARGET_EVENT, onTarget);
    return () => window.removeEventListener(HAND_TARGET_EVENT, onTarget);
  }, [targets]);

  // The key is the one of the moment the card was pressed: a refusal that
  // comes back after the turn has moved on belongs to the turn it answered.
  const say = useCallback((text: string) => {
    setNoticeEntry({ text, key: noticeKey });
    replayAnimation(noticeRef.current, "shake-x var(--dur-beat) var(--ease-snap) both");
  }, [noticeKey]);
  // The notice line sits at the Hand's foot. On a short phone the Hand
  // scrolls in what the message box leaves it (hand.css), and a refusal
  // (out of reach, nothing left to spend) landed below the fold, so the
  // press seemed to do nothing. A new notice is brought into view.
  useEffect(() => {
    if (notice) noticeRef.current?.scrollIntoView({ block: "nearest" });
  }, [notice]);

  // Suggest (issue 1410): on the player's own turn, up to three of the cards
  // in this hand with a creature each reaches, chosen by the table's helper
  // model. Only where the host has the route and a model to ask, only while
  // this device has hints on (the table header's switch), and only for the
  // character whose turn the player holds: a GM seat playing a companion's
  // turn is not coached.
  const hints = useHints();
  const moreMarkId = useId();
  const coachesTurn =
    hints &&
    hostOffers(capabilities, "playerSuggest") &&
    offersStoryModel(capabilities) &&
    !reactionsOnly &&
    myTurn &&
    Boolean(sheet && initiativeCharacter(sheets, meUserId, turnId)?.id === sheet.id);
  const suggestRefused = useCallback((error: string | null) => say(error ?? t("Could not reach the server.", { context: "table.unreachable" })), [say, t]);
  // Kept for the turn they were asked on, not for one card: the picks can be
  // a turn's worth (a bonus action that goes with the action), so a card
  // played does not take the others' marks with it. resolvePicks drops what
  // the play made untrue (a card since spent, a creature since fallen).
  const suggestKey = `${sheet?.id ?? ""}|${turn?.myTurn ? 1 : 0}|${turn?.table?.round ?? 0}|${turn?.table?.acting?.name ?? ""}`;
  const { asking: suggestAsking, value: suggestPicks, ask: askCoach, clear: clearSuggest } = useSuggest(campaignId, suggestKey, readFightPicks, suggestRefused);
  // What the player has played since the engine's count last moved: the
  // cards, and the part of the turn each costs. The engine's count is the
  // truth once it arrives, but at a table a person runs a card waits for the
  // GM, and until then the Hand would mark, and ask about, a second action
  // beside the one already declared. A played pick loses its mark, the picks
  // of the same cost go with it (they were the other ways to spend it), and
  // a new ask leaves that cost out.
  const [declared, setDeclared] = useState<Declared>(NONE_DECLARED);
  const declaredNow = declared.key === noticeKey ? declared : NONE_DECLARED;
  const undeclared = useCallback(
    (card: HandCard) => !declaredNow.ids.includes(card.id) && (card.cost === "free" || !declaredNow.costs.includes(card.cost)),
    [declaredNow],
  );
  const suggested = useMemo(
    () => (suggestPicks ? resolvePicks(suggestPicks, cards, pools).filter((entry) => undeclared(entry.card)) : []),
    [suggestPicks, cards, pools, undeclared],
  );
  // The picks are worn by the cards themselves (HandSuggestMarks.tsx): a rim
  // and the pick's place, wherever the card is drawn.
  const marks = useMemo(() => (coachesTurn ? suggestionMarks(suggested) : NO_MARKS), [coachesTurn, suggested]);
  // On a phone the fan is a rail that scrolls sideways, and the first pick
  // may sit past its edge: it is brought into view as the marks go up, and
  // again when a card played hands the first place to the next pick.
  const firstMarkId = suggested[0]?.card.id ?? null;
  useEffect(() => {
    if (!suggestPicks || !firstMarkId) return;
    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.querySelector<HTMLElement>('[data-suggested="1"]')?.scrollIntoView({ block: "nearest", inline: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [suggestPicks, firstMarkId]);
  const askSuggest = useCallback(() => {
    if (!sheet) return;
    const moves = suggestMoves(cards.filter(undeclared), pools, conditions);
    if (!moves.length) {
      say(t("Nothing in your hand can be played right now."));
      return;
    }
    if (collapsed) writeFlag(foldKey, false);
    setNoticeEntry(null);
    void askCoach({ mode: "fight", characterId: sheet.id, moves });
  }, [sheet, cards, pools, conditions, collapsed, foldKey, askCoach, say, t, undeclared]);

  const pick = useCallback(
    (card: HandCard, native = false) => {
      if (card.disabled) {
        say(castRefusalLine(card.disabled, t, locale));
        // Not while another card is aimed: its bar keeps the place, and the
        // panel would only open unasked once that card is let go.
        if (!native && !picked) setReadId(card.id);
        return;
      }
      setReadId(null);
      setNoticeEntry(null);
      setBoardNative(native);
      setMoreOpen(false);
      // The player chose for themselves: an ask still out is let go.
      if (suggestAsking) clearSuggest();
      if (card.type === "rider") {
        setRiderIds((current) => (current.includes(card.id) ? current.filter((id) => id !== card.id) : [...current, card.id]));
        // A maneuver rides the next attack card, which is in the main hand.
        setOpenGroupId(null);
        return;
      }
      // A suggested card comes up already aimed at the creature it was
      // picked for; a tap on the board made before it still wins.
      setTargetId(boardTarget.current ?? marks.get(card.id)?.targetId ?? null);
      boardTarget.current = null;
      setBoardChoices(null);
      resetChoices();
      setPickedId((current) => (!native && current === card.id ? null : card.id));
    },
    [say, resetChoices, picked, suggestAsking, clearSuggest, marks, t, locale],
  );

  // The read panel closed (its Close, or Escape): the keyboard goes back to
  // the card that opened it, as letting an aimed card go does.
  const closeRead = useCallback(() => {
    const id = readId;
    setReadId(null);
    if (!id) return;
    window.requestAnimationFrame(() => {
      const card = [...(sectionRef.current?.querySelectorAll<HTMLElement>("[data-card-id]") ?? [])].find(
        (element) => element.dataset.cardId === id,
      );
      card?.focus({ preventScroll: true });
    });
  }, [readId]);

  const toComposer = useCallback(
    (text: string) => {
      onKindChange("do");
      setInput(text);
      onComposeAs?.(picked?.actor?.id ?? null);
      clearAim();
      // After the box has the text, put the caret where the blank is.
      window.setTimeout(() => {
        const area = composerRef.current;
        if (!area) return;
        area.focus();
        const gap = text.indexOf("  ");
        const at = gap >= 0 ? gap + 1 : text.length;
        area.setSelectionRange(at, at);
      }, 50);
    },
    [onKindChange, setInput, clearAim, composerRef, onComposeAs, picked?.actor?.id],
  );

  const commit = useCallback(async () => {
    if (!picked || !sheet || sending || commitBusy.current) return;
    if (picked.intent.card === "basic" && picked.intent.action === "end-turn" && turnHeld?.characterId === sheet.id) { say(turnHeldLine(turnHeld, true, t)); return; }
    if (picked.intent.card === "basic" && picked.intent.action === "end-turn" && turnAnswering) { say(turnAnsweringLine(t)); return; }
    if (inputBlocked && picked.cost !== "reaction" && picked.intent.card !== "reaction") { say(blockedReason); return; }
    if (!handReady(picked, aim, choices)) { say(picked.asks === "trigger" && !choices.trigger?.trim() ? t("Name the trigger first.") : picked.summon && !choices.choice ? t("Choose the creature first.") : t("Pick a target or an area first.")); return; }
    if (picked.compose) {
      toComposer(sentence);
      return;
    }
    commitBusy.current = true;
    setSending(true);
    setNoticeEntry(null);
    // A suggestion still being thought of ends here, before the card is
    // posted, so the turn it starts never waits behind it.
    if (suggestAsking) clearSuggest();
    try {
      const ending = picked.intent.card === "basic" && picked.intent.action === "end-turn";
      // End turn is the floor banner's own route; everything else is the
      // composer's POST with the card riding along as an optional field.
      const post = (concentrationAck?: ConcentrationSwap) =>
        ending
          ? fetch(`/api/campaigns/${campaignId}/encounter/end-turn`, { method: "POST" })
          : fetch(`/api/campaigns/${campaignId}/actions`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                content: sentence,
                kind: "do",
                characterId: picked.actor?.id ?? sheet?.id,
                intent: intentBody(raised ?? picked, aim, attachedRiders, choices),
                ...(concentrationAck ? { concentrationAck } : {}),
              }),
            });
      let response = await post();
      if (!response.ok) {
        // The engine's own reason (the actions route asks canAct and the
        // cast guard before anything is posted); the card stays playable.
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        // A cast that ends the spell held now is asked about first (issue
        // 252); a no keeps it, spending nothing.
        if (isConcentrationQuestion(response.status, data)) {
          const swap = (data as { confirmConcentration?: ConcentrationSwap }).confirmConcentration;
          const ack = boardNative && swap?.characterId && swap.current && swap.next
            ? await new Promise<ConcentrationSwap | null>(resolve => { swapReply.current = resolve; swapTurn.current = `${campaignId}:${sheet.id}:${signature}`; setBoardSwap(swap); })
            : await askConcentrationSwap(data);
          if (!ack) {
            say(t("Kept {name}; nothing was spent.", { name: (data as { confirmConcentration?: { current?: string } }).confirmConcentration?.current ?? t("your spell") }));
            return;
          }
          response = await post(ack);
          if (!response.ok) {
            const again = (await response.json().catch(() => ({}))) as { error?: string };
            say(again.error || t("Could not send your action."));
            return;
          }
        } else {
          say(data.error || t("Could not send your action."));
          return;
        }
      }
      // A share of the card the engine refused for one creature while the
      // rest landed (the actions route at a table the GM runs): said, as a
      // refusal is, and the card is spent, since the others are done.
      const answered = (await response.json().catch(() => ({}))) as { refused?: string; held?: boolean };
      if (typeof answered.refused === "string" && answered.refused) {
        say(answered.refused);
      }
      // The End Turn is in and the move waits on a watcher's stop
      // (turn-hold.ts): said here as the banner and the board say it.
      if (ending && answered.held) {
        say(turnHeldLine(turnHeld ?? { characterId: sheet.id, watcher: "" }, true, t));
      }
      // A reaction waits by its hero until the GM resolves it, whoever's it is.
      if (picked.cost === "reaction") onReactionSent?.(picked.actor?.id ?? sheet.id);
      // Nothing is marked spent: the engine's count arrives with the
      // encounter. Until it moves, the same cost waits on this card. Another
      // hero's reaction spends nothing of this one's.
      if (!ending && !picked.actor) {
        setPending({
          cost: picked.cost,
          attack: picked.intent.card === "attack" || picked.intent.card === "rider",
          name: picked.name,
          signature,
          interaction: picked.interaction === true,
        });
      }
      setPlayed((current) => ({ card: picked, seq: (current?.seq ?? 0) + 1 }));
      // Noted for Suggest until the engine's count moves (above).
      if (!ending && !picked.actor) {
        setDeclared((current) => {
          const now = current.key === noticeKey ? current : NONE_DECLARED;
          return { key: noticeKey, costs: [...now.costs, picked.cost], ids: [...now.ids, picked.id] };
        });
      }
      setRiderIds([]);
      // The board's sentence has done its work as the pick; it is not sent twice.
      if (boardName) setInput("");
      // At once, not at React's next chance: on a device busy past the whole
      // beat both timers are due together, and the end of it would still read
      // this card's group as open and leave the drawer out.
      window.setTimeout(() => {
        flushSync(() => {
          clearAim();
          // A card played from a group goes home with it: End turn and the
          // attacks are in the main hand.
          setOpenGroupId(null);
        });
      }, LEFT_MS);
      // A second card played inside the first one's beat takes the stage over.
      window.clearTimeout(playedTimer.current);
      playedTimer.current = window.setTimeout(() => {
        setPlayed(null);
        // The drawer waits again once the card just played has left, so the
        // reply it drew has the story to itself.
        if (!drawer || beatEnd.current.busy) return;
        // The board was opened meanwhile: its cards stay out, and the fold is
        // only noted for the desk.
        if (beatEnd.current.drawer) foldFan();
        else writeFlag(foldKey, true);
      }, PLAYED_MS);
    } catch {
      say(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      commitBusy.current = false;
      setSending(false);
    }
  }, [picked, raised, sheet, sending, sentence, campaignId, aim, attachedRiders, choices, signature, setPending, onReactionSent, boardName, setInput, clearAim, say, toComposer, inputBlocked, blockedReason, boardNative, turnHeld, turnAnswering, t, suggestAsking, clearSuggest, noticeKey, drawer, foldKey, foldFan]);

  const nativePanel = useMemo<BoardPanel | null>(() => {
    if (!boardNative) return null;
    const close = { id: "panel-close" as const, label: t("Close", { context: "table.hand.panel.close" }), disabled: null };
    if (boardSwap) {
      const heldSpell = contentName("spells", boardSwap.current, locale);
      const nextSpell = contentName("spells", boardSwap.next, locale);
      return { title: t("Replace {name}?", { name: heldSpell }), lines: [t("Casting {next} ends concentration on {current} and its effects. Keep it to spend nothing.", { next: nextSpell, current: heldSpell })], controls: [{ id: "hand-confirm", label: t("Cast {name}", { name: nextSpell, context: "table.hand.panel.cast" }), disabled: null }, { id: "hand-keep", label: t("Keep {name}", { name: heldSpell }), disabled: null }, close] };
    }
    if (boardChoices) {
      const attack = boardChoices === "attack";
      const choices = handBoardChoices(cards, boardChoices, t);
      return {
        title: attack ? t("Choose an attack") : t("Choose a spell"),
        lines: [...(choices.length ? [] : [attack ? t("No attacks are available right now.") : t("No spells are available right now.")]), ...(notice ? [notice] : [])],
        controls: [...choices.map(({ label, cards }): BoardControl => ({
          id: "hand-card", label, disabled: null,
          options: cards.map(card => ({
            value: card.id,
            label: `${cardDisplayName(card, locale)}${card.wield ? ` · ${t(WIELD_LABEL[card.wield])}` : ""} · ${costShort(t, card.cost)}${card.resource ? ` · ${card.resource}` : ""}${card.dice ? ` · ${card.dice}` : ""}`,
            disabled: null,
          })),
        })), close],
      };
    }
    if (!picked) return null;
    const option = (value: string, label: string, disabled: string | null = null) => ({ value, label, disabled });
    const pickedName = cardDisplayName(picked, locale);
    return { title: pickedName, boardInput: true, lines: [picked.description ?? picked.rules, ...rows.map(row => `${row.key}: ${row.value}`), ...(picked.area ? [pickHint(t, picked.area, barProps.areaPick), ...(hasPick(picked.area, barProps.areaPick) ? [describePick(picked.area, barProps.areaPick)] : [])] : []), t("Sends: {sentence}", { sentence: displaySentence }), ...(notice ? [notice] : [])], controls: [
      ...(offered.length ? [{ id: "hand-target" as const, label: t("Target"), value: aim?.id, disabled: null, options: offered.map(target => option(target.id, `${target.name}${target.note ? ` · ${target.note}` : ""}`)) }] : []),
      ...(barProps.options.length ? [{ id: "hand-option" as const, label: t("Attack options (choose to toggle)"), disabled: null, options: barProps.options.map(entry => option(entry.id, `${barProps.chosen.includes(entry.id) ? "✓ " : ""}${entry.label}`, entry.disabled ?? null)) }] : []),
      ...((picked.intent.card === "attack" || picked.ridden) && cards.some(card => card.type === "rider" && (!picked.ridden || card.id === "rider:divine smite")) ? [{ id: "hand-rider" as const, label: t("Riders (choose to toggle)"), disabled: null, options: cards.filter(card => card.type === "rider" && (!picked.ridden || card.id === "rider:divine smite")).map(card => option(card.id, `${attachedRiders.some(rider => rider.id === card.id) ? "✓ " : ""}${cardDisplayName(card, locale)}`, card.disabled)) }] : []),
      ...(picked.choice && !picked.summon?.mix ? [{ id: "hand-choice" as const, label: picked.choice.label, value: barProps.choice ?? raised?.choice?.fallback ?? picked.choice.options[0]?.value, disabled: null, options: picked.choice.options.map(entry => option(entry.value, entry.label)) }] : []),
      // A summoning card's number and each target's form (issue 685).
      ...summonBoardControls(picked, { form: barProps.choice, ...(barProps.count !== null ? { count: barProps.count } : {}), mix: barProps.mix }, t),
      ...(splits && picked.shares && aim && offered.some(target => target.id !== aim.id) ? [shareControl(t, picked, aim, offered, barProps.shares)] : []),
      ...(barProps.trigger !== null ? [{ id: "hand-trigger" as const, label: t("Trigger"), disabled: null, input: { value: barProps.trigger } }] : []),
      ...(picked.area && hasPick(picked.area, barProps.areaPick) ? [{ id: "hand-area-clear" as const, label: t("Clear area"), disabled: null }] : []),
      { id: "hand-play", label: picked.compose ? t("Write in chat") : t("Play {name}", { name: pickedName }), disabled: inputBlocked && picked.cost !== "reaction" && picked.intent.card !== "reaction" ? blockedReason : handReady(picked, aim, { trigger: barProps.trigger ?? "", area: barProps.areaPick, ...(barProps.choice !== null ? { choice: barProps.choice } : {}), mix: barProps.mix, shares: barProps.shares }) ? null : picked.summon ? t("Choose the creature first.") : t("Choose a target, area or trigger first.") },
      { id: "hand-edit", label: t("Edit in chat"), disabled: null }, { id: "hand-back", label: t("Back"), disabled: null }, close,
    ] };
  // `t` is bound to the locale (locale.tsx useT), so it stands for both:
  // listing the two left the React Compiler unable to keep this memo.
  }, [t, boardNative, boardSwap, boardChoices, cards, picked, raised, rows, displaySentence, offered, aim, attachedRiders, barProps.options, barProps.chosen, barProps.choice, barProps.count, barProps.mix, barProps.trigger, barProps.areaPick, barProps.shares, splits, notice, inputBlocked, blockedReason]);
  const nativeSignature = JSON.stringify([campaignId, sheet?.id, signature, nativePanel, sending && !boardSwap]);
  useEffect(() => {
    if (swapReply.current && swapTurn.current !== `${campaignId}:${sheet?.id}:${signature}`) {
      swapReply.current(null); swapReply.current = null; setBoardSwap(null);
    }
  }, [campaignId, sheet?.id, signature]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent(HAND_BOARD_STATUS_EVENT, { detail: { campaignId, sending: sending && !boardSwap, notice: notice || (waiting ? t("Waiting for the GM to resolve {name}.", { name: waiting.name }) : ""), panel: nativePanel, signature: nativeSignature } }));
  }, [campaignId, sending, boardSwap, notice, waiting, nativePanel, nativeSignature, t]);

  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<HandBoardControlDetail>).detail;
      if (!detail || detail.campaignId !== campaignId || detail.signature !== nativeSignature || !nativePanel || !offeredBoardControl({ panel: nativePanel, controls: [], pending: sending && !boardSwap }, detail.actionId, detail.value)) return;
      const value = detail.value ?? "";
      if (detail.actionId === "hand-confirm" || detail.actionId === "hand-keep" || (boardSwap && detail.actionId === "panel-close")) {
        const resolve = swapReply.current; swapReply.current = null; setBoardSwap(null);
        resolve?.(detail.actionId === "hand-confirm" ? boardSwap : null); return;
      }
      switch (detail.actionId) {
        case "hand-card": { const card = cards.find(entry => entry.id === value); if (card) pick(card, true); break; }
        case "hand-target": setTargetId(value); break;
        case "hand-option": { const option = barProps.options.find(entry => entry.id === value); if (option && !option.disabled) barProps.onToggleOption(option.id); break; }
        case "hand-rider": { const card = cards.find(entry => entry.id === value && entry.type === "rider"); if (card) pick(card, true); break; }
        case "hand-choice": barProps.onChoice(value); break;
        case "hand-count":
        case "hand-mix": {
          const step = readSummonControl(detail.actionId, value);
          if (step && "count" in step) barProps.onCount(step.count);
          else if (step) barProps.onStepMix(step.form, step.delta);
          break;
        }
        case "hand-trigger": barProps.onTrigger(value); break;
        case "hand-share": {
          const [id, step] = value.split(":");
          const target = offered.find(entry => entry.id === id);
          if (target) barProps.onShare(target, step === "-" ? -1 : 1);
          break;
        }
        case "hand-area-clear": barProps.onClearArea(); break;
        case "hand-play": void commit(); break;
        case "hand-edit": toComposer(sentence); setBoardNative(false); break;
        case "hand-back": {
          boardTarget.current = aim?.id ?? null;
          setBoardChoices(picked?.intent.card === "attack" ? "attack" : picked?.intent.card === "spell" ? "cast" : null);
          clearAim(); break;
        }
        case "panel-close": setMoreOpen(false); setBoardChoices(null); if (!boardChoices) clearAim(); setBoardNative(false); break;
      }
    };
    window.addEventListener(HAND_BOARD_CONTROL_EVENT, receive);
    return () => window.removeEventListener(HAND_BOARD_CONTROL_EVENT, receive);
  }, [campaignId, nativeSignature, nativePanel, sending, boardSwap, cards, pick, barProps, commit, toComposer, sentence, aim, picked, clearAim, boardChoices, offered]);

  useEffect(() => {
    const leave = (event: Event) => {
      const detail = (event as CustomEvent<{ campaignId: string; active: boolean }>).detail;
      if (detail?.campaignId === campaignId && !detail.active) { setBoardNative(false); swapReply.current?.(null); swapReply.current = null; setBoardSwap(null); }
    };
    window.addEventListener(HAND_BOARD_SURFACE_EVENT, leave);
    return () => { window.removeEventListener(HAND_BOARD_SURFACE_EVENT, leave); swapReply.current?.(null); swapReply.current = null; };
  }, [campaignId]);

  useEffect(() => {
    const receive = (event: Event) => {
      const detail = (event as CustomEvent<HandBoardActionDetail>).detail;
      if (!detail || detail.campaignId !== campaignId) return;
      if (sending || commitBusy.current || boardRequest.current) { say(t("Please wait for the current action.")); return; }
      if (inputBlocked) { say(blockedReason); return; }
      setBoardNative(detail.nativeChoices === true);
      boardTarget.current = targets.some(target => target.id === detail.targetId) ? detail.targetId! : null;
      writeFlag(foldKey, false);
      setArranging(false);
      setNoticeEntry(null);
      if (detail.action === "attack" || detail.action === "cast") {
        if (!detail.nativeChoices && !cards.some(card => card.intent.card === (detail.action === "attack" ? "attack" : "spell"))) { say(t("No matching cards are available in your hand.")); return; }
        setBoardChoices(detail.action);
        setMoreOpen(true);
        return;
      }
      const card = cards.find(card => card.intent.card === "basic" && card.intent.action === detail.action && card.cost === "action");
      if (!card) { say(t("That action is not available in your hand.")); return; }
      if (card.disabled) { say(castRefusalLine(card.disabled, t, locale)); return; }
      setRiderIds([]);
      resetChoices();
      setPickedId(card.id);
      setTargetId(boardTarget.current);
      boardTarget.current = null;
      if (detail.action !== "help") {
        boardRequest.current = true;
        setBoardCommit({ id: card.id, signature, campaignId, characterId: sheet?.id ?? "" });
      }
    };
    window.addEventListener(HAND_BOARD_ACTION_EVENT, receive);
    return () => window.removeEventListener(HAND_BOARD_ACTION_EVENT, receive);
  }, [campaignId, sending, inputBlocked, blockedReason, targets, cards, signature, resetChoices, say, sheet?.id, t, locale, foldKey]);

  useEffect(() => {
    if (!boardCommit) return;
    // Submit through the existing handler after the card and choices have rendered.
    const timer = window.setTimeout(() => {
      setBoardCommit(null);
      if (boardCommit.campaignId !== campaignId || boardCommit.characterId !== sheet?.id || boardCommit.signature !== signature || picked?.id !== boardCommit.id) { boardRequest.current = false; return; }
      void commit().finally(() => { boardRequest.current = false; });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [boardCommit, picked, signature, commit, campaignId, sheet?.id]);

  // The first pick, from Suggest's own button once the marks are up: its card
  // is raised and aimed as if the player had tapped both, the hand shown and
  // whatever else was open put away. "Do it for me" then sends it through
  // the same handler a board action does (above).
  const chooseSuggested = (entry: SuggestedCard<HandTargetChip>, play: boolean) => {
    if (sending || commitBusy.current || boardRequest.current) { say(t("Please wait for the current action.")); return; }
    if (collapsed) writeFlag(foldKey, false);
    setReadId(null);
    setNoticeEntry(null);
    setBoardNative(false);
    setMoreOpen(false);
    setArranging(false);
    setBoardChoices(null);
    setOpenGroupId(null);
    setRiderIds([]);
    resetChoices();
    boardTarget.current = null;
    setPickedId(entry.card.id);
    setTargetId(entry.target?.id ?? null);
    if (play && entry.ready) {
      boardRequest.current = true;
      setBoardCommit({ id: entry.card.id, signature, campaignId, characterId: sheet?.id ?? "" });
    }
  };

  if (!sheet || !turn) return null;
  if (reactionsOnly && !cards.length) return null;
  // A strip for each hit answered, this hero's first (hand-react.ts); a card
  // sent and waiting holds the strip's chips as it holds the fan's.
  const strips = reactionStrips(holdPendingCards(t, reactions, waiting), othersReactions);

  // Off this character's turn (or while initiative is rolled) the whole
  // hand is held for one reason, the engine's own. The header already says
  // to look the cards over, so a card held only by that stays readable
  // (issue 96): its preview still opens, and the reason is said once.
  const waitingOn = waitingHand(sheet, turn, t);
  const isWaiting = (card: HandCard) => card.disabled !== null && Boolean(waitingOn?.sentences.has(card.disabled));

  const { fan, more, displaced, fresh } = arrangement;
  const urgent = fan.filter((unit): unit is HandCard => !isGroup(unit) && isUrgentCard(unit));
  // A card chosen from behind the spine, or raised inside a group, takes a
  // seat for the moment: a free one, else the last before End turn. The
  // arrangement is not changed by it.
  // The board's End turn is the one End turn where the two are side by side:
  // the card is dealt only while Suggest points at it, to say why.
  // Open over a low board the cards lie on the board's own End turn too, so
  // there the Hand keeps its card.
  const seated = boardEndsTurn && !covers ? fan.filter((unit) => unit.id !== END_TURN_ID || marks.has(unit.id) || unit === picked) : fan;
  const shown = seatPicked(seated, picked && !seated.includes(picked) ? picked : null);
  const middle = (shown.length - 1) / 2;
  // The mockup's 4.4 degrees between neighbours, eased off as the hand fills
  // so nine cards lean no further than five did.
  const step = fanStep(shown.length);
  // A group held only by the turn reads like a waiting card: at full strength.
  const groupWaiting = (group: HandGroup) => Boolean(group.disabled) && group.cards.every((card) => !card.disabled || isWaiting(card));
  const openGroupCard = (group: HandGroup) => {
    if (collapsed) writeFlag(foldKey, false);
    clearAim();
    setNoticeEntry(null);
    setOpenGroupId(group.id);
  };
  // Back to the main hand, the keyboard landing on the group's own card.
  const backToHand = () => {
    const id = openGroupId;
    setOpenGroupId(null);
    window.requestAnimationFrame(() => {
      sectionRef.current?.querySelector<HTMLElement>(`[data-group-id="${id}"]`)?.focus({ preventScroll: true });
    });
  };
  // The engine's count, the same one the cards read.
  const pips = turnPips(turn);
  // The raised card's own mark, while it is still aimed where it was picked
  // for: its reason is read in the aim bar, which is open anyway.
  const pickedMark = picked ? marks.get(picked.id) : undefined;
  const pickedWhy =
    pickedMark && (pickedMark.targetId === null || pickedMark.targetId === aim?.id)
      ? pickedMark.why || (picked?.id === END_TURN_ID ? t("Nothing else in your hand is worth playing now.") : t("One of the moves suggested for this turn."))
      : null;
  // A marked card waiting behind "more" is said on the spine.
  const moreRank = more.reduce((best, unit) => {
    for (const card of isGroup(unit) ? unit.cards : [unit]) {
      const rank = card.disabled ? 0 : (marks.get(card.id)?.rank ?? 0);
      if (rank && (!best || rank < best)) best = rank;
    }
    return best;
  }, 0);

  return (
    <HandSuggestContext.Provider value={marks}>
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Escape from a card or a field inside the Hand backs out one step (the aim, the read panel, a group); the section is not a control of its own */}
    <section
      ref={sectionRef}
      className="hand"
      data-tour="battle-hand"
      data-tutorial={showTutorial ? "true" : undefined}
      // The strip a phone folds the Hand to, and whether it is this hero's
      // turn on it (hand.css).
      data-folded={collapsed ? "true" : undefined}
      data-mine={myTurn ? "true" : undefined}
      data-group-open={openGroup ? "true" : undefined}
      // The aim panel is up: on the board the Hand holds it to its share
      // and scrolls (world.css).
      data-aim={picked && !boardNative ? "true" : undefined}
      // A held card's read panel is up: on a short board it lies over the
      // cards' feet with the reason under it (world.css).
      data-read={reading && !boardNative && !collapsed ? "true" : undefined}
      aria-label={t("Your hand")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // Escape in a group's search box clears the words first.
        const typed = event.target instanceof HTMLInputElement && event.target.value !== "";
        if (typed) return;
        if (picked) {
          event.stopPropagation();
          releaseAim();
        } else if (reading && !boardNative) {
          event.stopPropagation();
          closeRead();
        } else if (openGroup) {
          event.stopPropagation();
          backToHand();
        }
      }}
    >
      {/* The label keeps its whole words: on a phone the pips have the line
          under it, and the hand's own buttons stand beside it (hand.css). */}
      <div className="hand-head flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          key={myTurn ? "mine" : (currentName ?? "other")}
          className="hand-label min-w-0 break-words font-display text-[11px] uppercase tracking-[0.14em] text-amber-200/90"
        >
          {reactionsOnly ? (sheet.isCompanion ? t("Companions' reactions") : t("Your heroes' reactions")) : myTurn ? t("Your hand") : turnWords(t, currentName ?? t("Another hero"))}
        </span>
        <span className="hand-hint hidden text-[11px] text-stone-500 sm:inline">
          {reactionsOnly ? (sheet.isCompanion ? t("A companion you play was hit: answer it now or let it pass.") : t("A hero of yours was hit: answer it now or let it pass.")) : myTurn ? (marks.size ? t("Gold marks the suggestions.") : t("Play a card, or type your move below.")) : t("Look your cards over while you wait.")}
        </span>
        {/* Suggest stands beside the words it answers ("Play a card, or type
            your move"), not among the hand's own controls: on a phone the
            pips and those three buttons already fill their line, and one
            more pushed the last two off the screen's edge. */}
        {coachesTurn && !leaving ? (
          <HandSuggestButton
            asking={suggestAsking}
            first={suggested[0] ?? null}
            blocked={inputBlocked ? blockedReason : null}
            sending={sending}
            onAsk={askSuggest}
            onFirst={chooseSuggested}
          />
        ) : null}
        {/* For a screen reader, which cannot see a rim: what was picked. */}
        <span role="status" className="sr-only">
          {marks.size ? t("Suggested for this turn: {moves}.", { moves: suggested.map((entry) => (entry.target && entry.target.kind !== "self" ? t("{card} on {target}", { card: entry.card.name, target: entry.target.name }) : entry.card.name)).join("; ") }) : ""}
        </span>
        <span className="hand-head-side ml-auto flex flex-wrap items-center justify-end gap-1">
          {reactionsOnly ? null : <HandPips pips={pips} flurryStrikes={turn.flurryStrikes} />}
          <Tooltip content={t("How the hand works")}>
            <button
              type="button"
              onClick={() => {
                if (collapsed) writeFlag(foldKey, false);
                setTutorialAsked(true);
              }}
              aria-label={t("How the hand works")}
              className="tap-reach flex size-9 items-center justify-center rounded-lg text-stone-500 hover:text-amber-200 sm:size-7"
            >
              <CircleHelp className="size-4" />
            </button>
          </Tooltip>
          <Tooltip content={t("Customize your hand: choose which cards stay in it")}>
            <button
              type="button"
              onClick={() => {
                if (collapsed) writeFlag(foldKey, false);
                clearAim();
                setArranging(true);
                setMoreOpen(true);
              }}
              aria-label={t("Customize your hand")}
              className="tap-reach flex size-9 items-center justify-center rounded-lg text-stone-500 hover:text-amber-200 sm:size-7"
            >
              <SlidersHorizontal className="size-4" />
            </button>
          </Tooltip>
          <Tooltip content={collapsed ? t("Show your hand") : t("Put your hand away. The message box stays.")}>
            <button
              type="button"
              onClick={() => {
                clearAim();
                if (collapsed) {
                  writeFlag(foldKey, false);
                  return;
                }
                foldFan();
              }}
              aria-expanded={!collapsed}
              aria-label={collapsed ? t("Show your hand") : t("Hide your hand")}
              // hand-fold: lying on the board the Hand covers part of the map,
              // so there this is a lettered tab and not one glyph among three
              // (world.css); in the desk it is the chevron it was.
              className="hand-fold flex size-9 items-center justify-center rounded-lg text-stone-500 hover:text-amber-200 sm:size-7"
            >
              <span className="hand-fold-word" aria-hidden="true">{collapsed ? t("Show hand") : t("Hide", { context: "table.hand.hide.foldHide" })}</span>
              <ChevronDown className={cn("chevron-turn size-4", collapsed && "rotate-180")} />
            </button>
          </Tooltip>
        </span>
      </div>

      {showTutorial ? (
        <HandTutorial
          onDismiss={(how) => {
            finishTour(HAND_TUTORIAL_ID, how);
            setTutorialAsked(false);
          }}
        />
      ) : null}

      {/* A reaction the moment offers (an attack just hit you or an ally):
          above the fan, even while the hand is put away, because it is gone
          once the turn moves on. */}
      {/* One strip per hit answered: this hero's, then each other of theirs. */}
      {strips.map((group) => (
        <HandReactPrompt
          key={group[0].id}
          cards={group}
          pickedId={picked?.id ?? null}
          onPick={(card) => {
            // The aim bar that sends it lives in the fan's space: a put-away
            // hand comes back out for it.
            if (collapsed) writeFlag(foldKey, false);
            pick(card);
          }}
        />
      ))}

      {collapsed ? null : (
        <>
          {openGroup ? (
            <HandGroupView
              genre={genre}
              key={openGroup.id}
              group={openGroup}
              pickedId={picked?.id ?? null}
              riderIds={riderIds}
              playedId={played?.card.id ?? null}
              aim={defaultAim}
              conditions={conditions}
              isWaiting={isWaiting}
              freshIds={freshIds}
              aiming={Boolean(picked)}
              folding={folding || Boolean(leaving)}
              onPick={pick}
              onBack={backToHand}
            />
          ) : (
          <div
            className="hand-fan"
            data-aiming={picked ? "true" : undefined}
            data-more={more.length ? "true" : undefined}
            data-folding={folding || leaving ? "true" : undefined}
            role="group"
            aria-label={t("Cards")}
          >
            {shown.map((unit, index) =>
              isGroup(unit) ? (
                <HandGroupFace
                  genre={genre}
                  key={unit.id}
                  group={unit}
                  index={index}
                  offset={index - middle}
                  step={step}
                  waiting={groupWaiting(unit)}
                  fresh={unit.cards.some((card) => freshIds.has(card.id))}
                  onOpen={openGroupCard}
                />
              ) : (
                <HandCardFace
                  genre={genre}
                  key={unit.id}
                  card={unit}
                  index={index}
                  offset={index - middle}
                  step={step}
                  picked={picked?.id === unit.id}
                  attached={riderIds.includes(unit.id)}
                  played={played?.card.id === unit.id}
                  aim={unit.intent.card === "reaction" ? null : defaultAim}
                  conditions={conditions}
                  waiting={isWaiting(unit)}
                  onPick={pick}
                />
              ),
            )}
            {more.length ? (
              <button
                type="button"
                className="hand-more"
                style={{ "--i": shown.length } as CSSProperties}
                data-suggested={moreRank ? String(moreRank) : undefined}
                aria-describedby={moreRank ? moreMarkId : undefined}
                onClick={() => setMoreOpen(true)}
                aria-label={tp("{count} more card", "{count} more cards", { count: more.length })}
              >
                {t("+{count} more", { count: more.length })}
                {moreRank ? (
                  <span id={moreMarkId} hidden>
                    {t("Holds suggested move {rank}", { rank: moreRank })}
                  </span>
                ) : null}
              </button>
            ) : null}
          </div>
          )}
          {played ? <HandPlayedCard key={played.seq} card={played.card} t={t} /> : null}
          {picked && !boardNative ? (
            <HandAimBar
              card={raised ?? picked}
              targets={offered}
              aim={aim}
              onAim={(target) => {
                setTargetId(target.id);
                // A chip outranks a tap made on the board earlier, whose
                // sentence is still in the box; it goes so the chip can win.
                if (boardName) setInput("");
              }}
              riders={attachedRiders}
              onDropRider={(rider) => setRiderIds((current) => current.filter((id) => id !== rider.id))}
              rows={rows}
              sentence={displaySentence}
              sending={sending}
              {...barProps}
              onShare={splits ? barProps.onShare : undefined}
              onRefused={say}
              // A reaction is taken on anyone's turn: the initiative floor
              // does not hold it (the engine's canAct judges it instead).
              blocked={inputBlocked && picked.cost !== "reaction" && picked.intent.card !== "reaction" ? blockedReason : null}
              onBack={releaseAim}
              onEdit={() => toComposer(sentence)}
              onCommit={() => void commit()}
              suggestion={pickedWhy}
            />
          ) : reading && !boardNative ? null : riders.length ? (
            <p className="mt-1 animate-fade-up text-xs text-amber-200/80">
              {t("{names} will ride your next attack card. Press it again to take it off.", { names: riders.map((rider) => rider.name).join(", ") })}
            </p>
          ) : null}
        </>
      )}
      {/* The read panel and the reason said under it share a seat: on a short
          board the two lie over the cards' feet as one, so a held card can be
          read without the Hand growing over the map (world.css,
          data-hand-share). Elsewhere the seat is only where they stand. */}
      <div className="hand-read-seat">
        {reading && !boardNative && !collapsed ? <HandReadPanel card={reading} onClose={closeRead} /> : null}
        {/* Inset past the shake (5px each way, say() above): on a phone the hand
            scrolls, so it clips sideways, and the shake carried the first
            letters off its edge ("Dren Vale has...", issue 668). */}
        <p ref={noticeRef} role="status" className={cn("mt-1 px-1.5 text-xs text-amber-300", notice ? "" : "hidden")}>
          {notice}
        </p>
      </div>
      <HandMoreSheet
        genre={genre}
        open={moreOpen && !boardNative}
        onOpenChange={(open) => {
          setMoreOpen(open);
          if (!open) { setArranging(false); setBoardChoices(null); boardTarget.current = null; }
        }}
        arranging={arranging}
        onArrange={setArranging}
        displaced={displaced}
        urgent={urgent}
        fresh={fresh}
        freshIds={freshIds}
        arrange={
          arranging ? (
            <HandArrange
              genre={genre}
              units={units}
              cards={cards}
              working={startingLayout(units, layout, cards)}
              arranged={arrangement.arranged}
              urgent={urgent}
              displaced={displaced}
              freshIds={freshIds}
              onChange={saveLayout}
              onReset={() => saveLayout(null)}
              onDone={() => {
                setArranging(false);
                if (!more.length) setMoreOpen(false);
              }}
            />
          ) : null
        }
        units={boardChoices ? cards.filter(card => card.intent.card === (boardChoices === "attack" ? "attack" : "spell")) : more}
        onPick={pick}
        waitingNote={waitingOn?.note ?? null}
        isWaiting={isWaiting}
        aim={defaultAim}
        conditions={conditions}
      />
    </section>
    </HandSuggestContext.Provider>
  );
}

const NO_MARKS: ReadonlyMap<string, SuggestionMark> = new Map();
type Declared = { key: string; costs: HandCard["cost"][]; ids: string[] };
const NONE_DECLARED: Declared = { key: "", costs: [], ids: [] };
const EMPTY: string[] = [];
const EMPTY_CARDS: HandCard[] = [];

// Memoized like the composer it sits in: unchanged props while the DM streams.
export const Hand = memo(HandInner);
