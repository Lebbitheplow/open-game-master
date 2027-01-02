"use client";

import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { mapCard } from "@/lib/share/specs-logic";
import { canShareMap, exploredPercent, mapShareCanvas } from "@/app/campaigns/[campaignId]/mapShare";
import { TableTimerBadge } from "@/app/campaigns/[campaignId]/TableTimerFace";
import { TableStandby } from "@/app/campaigns/[campaignId]/TableStandby";
import type { TableTimer } from "@/lib/dm/table-timer-logic";
import * as Dialog from "@radix-ui/react-dialog";
import { returnFocus } from "@/components/ui/return-focus";
import { ThemeOrnaments } from "@/components/ThemeOrnaments";
import {
  Eraser,
  Footprints,
  Info,
  Loader2,
  Lock,
  Maximize2,
  MapPin,
  Pencil,
  Share2,
  Swords,
  Undo2,
  X,
} from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BattleMapGrid, type MapOverlay } from "@/app/campaigns/[campaignId]/BattleMapGrid";
import {
  BoardToolRail,
  MeasureControls,
  PlaceTokenForm,
  type BoardTool,
  type CaughtToken,
} from "@/app/campaigns/[campaignId]/DmBoardControls";
import {
  dmActions,
  playerActions,
  TokenHud,
  type HudAction,
} from "@/app/campaigns/[campaignId]/TokenHud";
import { useBoardCamera } from "@/app/campaigns/[campaignId]/useBoardCamera";
import { DRAWING_TONE } from "@/app/campaigns/[campaignId]/BoardStage";
import { TILE } from "@/app/campaigns/[campaignId]/battleMapCells";
import { useT } from "@/lib/locale";
import {
  DRAWING_KINDS,
  DRAWING_TONES,
  type DrawingKind,
  type DrawingTone,
  type MapLabel,
} from "@/lib/battlemap/scene";
import { PromptDialog } from "@/components/ui/PromptDialog";
import { cn } from "@/lib/cn";
import { jumpRulerFor, moveNotesFrom, rulerFor } from "@/lib/battlemap/board-move";
import { BoardMoveHints, JumpArc, useBoardMoveModes, moveModeHint } from "@/app/campaigns/[campaignId]/BoardMoveModes";
import { TERRAIN, TILE_FEET } from "@/lib/battlemap/types";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { footprintDistance } from "@/lib/battlemap/footprint";

import { PetMoverPicker, usePetMoves } from "@/app/campaigns/[campaignId]/PetMoves";
import { useAreaAim } from "@/app/campaigns/[campaignId]/BoardAreaAim";
import { BoardMoveNotes, useMoveNotes } from "@/app/campaigns/[campaignId]/BoardMoveNotes";
import type { FxEvent } from "@/lib/battlemap/fx-plan";
import { TEMPLATE_SHAPES, shapeLabel, type TemplateShape } from "@/lib/battlemap/template";
import type { AdhocTokenKind } from "@/lib/battlemap/types";
import { ADHOC_LABEL_KEYS, ADHOC_NAME_MAX, type MapPing } from "@/lib/dm/board-logic";
import { ENTRY_NAME_MAX, MIN_INITIATIVE, MAX_INITIATIVE } from "@/lib/dm/initiative-edit";
import { extraTurnTagT } from "@/lib/battlemap/initiative-rows";
import { offSide, sideWords } from "@/app/campaigns/[campaignId]/SideBadge";
import { playingSheet } from "@/lib/battlemap/hand-table";
import type { PlayerMapView } from "@/lib/battlemap/view";
import { boardHudGates } from "@/lib/battlemap/hand-hud";
import { effectiveMaxHp } from "@/lib/dm/condition-logic";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { TurnHoldNote, turnHeldLine, useTurnHeld } from "@/app/campaigns/[campaignId]/TurnHoldNote";
import { TurnAnsweringNote, turnAnsweringLine, useTurnAnswering } from "@/app/campaigns/[campaignId]/TurnAnswering";
import { TURN_END_RULE } from "@/lib/dm/turn-end-reason-logic";
import type { CameraEvent, SceneState } from "@/lib/scene/state";
import { SkyLayer } from "@/components/SkyLayer";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { characterPlaceholder, monsterPlaceholder, npcPlaceholder } from "@/lib/placeholders";
import { enemyFace } from "@/lib/enemy-face-logic";
import { sheetFormFace } from "@/lib/form-face-logic";
import { usePaintedMap } from "@/app/campaigns/[campaignId]/usePaintedMap";
import { usePitPicture } from "@/app/campaigns/[campaignId]/usePitPicture";
import { useDocked, useShortWindow } from "@/app/campaigns/[campaignId]/useDocked";
import {
  FieldDie,
  InitiativeRail,
  TargetChips,
  TokenFace,
  TokenPlate,
  TurnBanner,
  TurnHud,
  type TurnHudBudget,
} from "@/app/campaigns/[campaignId]/BoardChrome";
import { IntentLayer } from "@/app/campaigns/[campaignId]/BoardIntent";
import { BoardMapKey } from "@/app/campaigns/[campaignId]/BoardMapKey";
import { BoardCameraControls, BoardKeyStrip, BoardOrderDialog, BoardOrderStrip, boardHintText, PlayAsStrip } from "@/app/campaigns/[campaignId]/BoardPanelParts";
import type { StageToken } from "@/app/campaigns/[campaignId]/BoardStage";
import { TakenOutStrip, TakeOutButton, useTakeOut, type Combatant } from "@/app/campaigns/[campaignId]/TakeOutOfFight";
import type { TokenIntent } from "@/lib/battlemap/intent";
import { familyIconPath } from "@/lib/icon-files";
import { TabletopOrder } from "@/app/campaigns/[campaignId]/CinematicParts";
import { AddonBoardView, postTo, useAnchor } from "@/app/campaigns/[campaignId]/AddonBoardView";
import { AddonViewSwitch, boardViewKey, useBoardView, useBoardViewOptions } from "@/app/campaigns/[campaignId]/AddonViewSwitch";
import { createAnchorStore, type AnchorStore, type Anchor, type BoardActionMenu, type BoardHud, type BoardControl, type BoardPanel, type BoardControlId, type BoardLook, type CameraControl, type ViewCameraState } from "@/lib/addons/board-bridge";
import { healthLabel } from "@/lib/battlemap/health-words";
import { stageRowLabel, stageRowNote } from "@/lib/battlemap/zone-words";
import { copyText } from "@/lib/clipboard";
import { arrowSquare } from "@/lib/battlemap/hand-area";
import { HAND_AIM_EVENT, HAND_TARGET_EVENT, HAND_BOARD_ACTION_EVENT, HAND_BOARD_STATUS_EVENT, HAND_BOARD_CONTROL_EVENT, HAND_BOARD_SURFACE_EVENT, type HandAimDetail, type HandBoardAction, type HandBoardStatus } from "@/lib/battlemap/hand-play";
import { turnAndRoundWords, turnWords } from "@/lib/battlemap/turn-words";
import { ENEMY_TURN_NAME } from "@/lib/dm/turn-owner";

// The buttons of a map's moving parts, fetched by a board that has some.
const BoardPartsBar = lazy(() => import("@/app/campaigns/[campaignId]/BoardPartsBar").then((module) => ({ default: module.BoardPartsBar })));

// The tactical battle map tab.
//
// For a player it is their fogged grid with click-to-move on their own turn,
// plus a ruler that measures the walk before they commit to it, a way to
// point at a tile, and a radial HUD on their own token that pre-fills the
// composer with an action. For a DM it is the same board with the fog off
// and hands on it: pick any piece up, put people and furniture down, hide a
// combatant the party has not met, drop a measured area to see who is
// caught, damage, heal, condition or teleport a token from its HUD, and
// steer everyone's camera.
//
// Every rule is still enforced on the server. The ruler below runs the same
// pathfinder the move route runs, so what it promises and what the server
// allows cannot drift, and the DM's tools all POST to routes that check the
// board themselves (src/lib/dm/board.ts, /dm/invoke).

// A ping is a moment, not a state: it fades on its own.
const PING_MS = 2600;

const NO_FX: FxEvent[] = [];
const NOOP = () => {};
// The turn's own buttons in the board's corner: End turn, and Undo move beside
// it. After a walk on a phone they ran from one edge of the map to the other,
// over the squares a finger needs: there Undo is its arrow alone, a finger's
// square, and the old size returns where the board is wide (@md).
const TURN_BUTTON =
  "motion-press size-10 shrink-0 justify-center rounded-lg border border-[rgba(107,99,148,0.5)] bg-[rgba(13,11,28,0.9)] p-0 text-[#e9e6f4] shadow-elev-1 hover:border-[rgba(212,171,58,0.6)] hover:text-[#f9ecc8] disabled:opacity-50 @md:size-auto @md:min-h-0 @md:px-3 @md:py-1.5";
// End turn is the one gold button on a board: it is what a turn comes to, and
// no card or banner beside the board repeats it (SessionView.tsx boardEndsTurn).
// On a phone it breaks into two lines so the map stays in view.
const END_TURN_BUTTON =
  "board-endturn-key motion-press theme-key theme-key-primary min-h-10 shrink-0 rounded-lg border px-2 py-0.5 shadow-elev-2 disabled:opacity-50 @md:px-4 @md:py-1.5";

// `refId` and `name` only when the token is a mounted pair's and the one
// the dial is working on is the mount under its rider.
type Prompt = {
  kind: "damage" | "heal" | "condition";
  tokenId: string;
  refId?: string;
  name?: string;
};
// What the dial asks of a token: the three above open a field, and the last
// is done as it stands (TakeOutOfFight.tsx).
type DialAsk = Omit<Prompt, "kind"> & { kind: Prompt["kind"] | "take-out" };

// The plate and the action ring sit on the figure an addon's view drew. The
// anchor is read here, not in the panel, so a camera sweep in the view
// re-renders these and nothing else.
function Anchored({ store, tokenId, children }: { store: AnchorStore | null; tokenId: string; children: (anchor: Anchor | undefined) => ReactNode }) {
  const anchor = useAnchor(store, tokenId);
  return <>{children(anchor)}</>;
}

export function BattleMapPanel({
  campaignId,
  view,
  encounter,
  sheets,
  refreshBattleMap,
  chronicle,
  canDirect = false,
  canFocusPing = false,
  ping = null,
  fx = NO_FX,
  onFxPlayed = NOOP,
  camera = null,
  onCameraDone = NOOP,
  onCompose,
  sky = null,
  canDraw = true,
  onOpenLabel,
  genre = null,
  intents = null,
  turnBudget = null,
  fieldRoll = null,
  visible = true,
  handDock,
  meUserId = "",
  activeSheetId = "",
  multiCharacter = "off",
  tableTimer = null,
  curtain = false,
}: {
  campaignId: string;
  // The GM's table timer, shown on the board for the table, and the GM's
  // standby screen, laid over the board for everyone but the GM
  // (src/lib/dm/table-timer-logic.ts, table-curtain.ts).
  tableTimer?: TableTimer | null;
  curtain?: boolean;
  // Who is looking, which of their characters they play, and whether the
  // table lets a player field several: the enlarged tabletop offers the
  // switch, since it covers the Party panel that usually does.
  meUserId?: string;
  activeSheetId?: string;
  multiCharacter?: string;

  // The campaign's setting: it picks the skin the board is painted in and the
  // plates the monsters wear.
  genre?: string | null;
  view: PlayerMapView;
  encounter: PublicEncounter | null;
  sheets: CharacterSheet[];
  refreshBattleMap: () => Promise<void>;
  // The chronicle scroll beside the enlarged board (CinematicParts.tsx),
  // handed down from the session because the transcript lives there.
  chronicle?: ReactNode;
  // The DM seat. Deliberately not derived from view.fullVision: that flag
  // says what the projection withheld, not what this person may do.
  canDirect?: boolean;
  // Story authority, which is what the ping route accepts the focus flag
  // for; the DM seat alone is not what makes a ping open everyone's board.
  canFocusPing?: boolean;
  ping?: MapPing | null;
  // Effects the server planned for this board, and how to report them played.
  fx?: FxEvent[];
  onFxPlayed?: (ids: string[]) => void;
  // The DM steering the camera, and how to say it was obeyed.
  camera?: CameraEvent | null;
  onCameraDone?: () => void;
  // Puts words in the composer: the HUD's shortcut to an action.
  onCompose?: (text: string) => void;
  // The sky, for a board under it (src/components/SkyLayer.tsx).
  sky?: SceneState | null;
  // Whether this seat may draw on the board (the DM always may).
  canDraw?: boolean;
  // A pinned label was tapped: open what it points at.
  onOpenLabel?: (label: MapLabel) => void;
  // What the enemies mean to do, as the projection sends it for this seat
  // (src/lib/battlemap/intent.ts). The engine does not send any yet.
  intents?: TokenIntent[] | null;
  // The viewer's action economy this turn, when the projection carries it.
  turnBudget?: TurnHudBudget | null;
  // A roll in the air for a commit made from the board: the die on the field.
  fieldRoll?: { label: string } | null;
  // Whether the panel is on screen; the sky's weather rests while it is not.
  visible?: boolean;
  // Takes the element the Hand is dealt into, right under the board: a
  // phone's Battle tab, where the desk is on another screen (SessionView.tsx).
  handDock?: (element: HTMLDivElement | null) => void;
}) {
  const t = useT();
  // A face for every token: the character's plate by lineage and class (an
  // uploaded portrait overrides it in the grid), a monster's plate by creature
  // type and setting. The DM's ad hoc NPCs and props keep their initial.
  // A character in another form (Wild Shape, Polymorph) is the form's plate.
  const faces = useMemo(() => {
    const byRef = new Map<string, string>();
    for (const sheet of sheets) {
      byRef.set(sheet.id, sheetFormFace(sheet, genre) ?? characterPlaceholder({ race: sheet.race, class: sheet.class, gender: sheet.gender }));
    }
    for (const enemy of encounter?.enemies ?? []) {
      byRef.set(enemy.id, enemyFace(enemy, genre));
    }
    // Somebody the DM put down by hand has no sheet and no stat block: the
    // face the Cast gives them when it knows them, else one of the neutral
    // faces by their name, kept.
    for (const token of view.tokens) {
      if (token.kind === "npc" && !byRef.has(token.refId)) {
        byRef.set(token.refId, token.face || npcPlaceholder(null, token.name));
      }
    }
    return byRef;
  }, [sheets, encounter?.enemies, genre, view.tokens]);
  const sheetsById = useMemo(() => new Map(sheets.map((sheet) => [sheet.id, sheet])), [sheets]);
  // The pictures to try for one combatant, best first: their own portrait,
  // their plate, then the class emblem; the initial is what is left. A
  // portrait is the character's own body, so it waits while they are in
  // another form, whose plate `faces` holds.
  const faceOfRef = useCallback(
    (refId: string): Array<string | null | undefined> => {
      const sheet = sheetsById.get(refId);
      return [sheet && sheetFormFace(sheet, genre) ? null : sheet?.portrait?.url, faces.get(refId), sheet ? familyIconPath(`class-${sheet.class}`) : null];
    },
    [sheetsById, faces, genre],
  );
  const faceOfToken = useCallback((token: StageToken) => faceOfRef(token.refId), [faceOfRef]);
  // The mount under a figure, for its plate: an enemy's or a steed's face by
  // its id, a mount on record's by the creature it is.
  const plateMount = (token: StageToken) => {
    const under = view.tokenMounts?.[token.id];
    return under ? { ...under, face: under.refId ? faceOfRef(under.refId) : [under.slug ? monsterPlaceholder("beast", { genre, slug: under.slug, name: under.name }) : null] } : undefined;
  };
  // The mount under each mounted enemy, by its rider's id (issue 1055). The
  // two stand on one token, the rider's, so wherever a tap on a token picks
  // a creature the board asks which of the two (ruling 5: no default).
  const mountOfRider = useMemo(() => {
    const enemies = encounter?.enemies ?? [];
    const pairs = new Map<string, { id: string; name: string }>();
    for (const enemy of enemies) {
      const mount = enemy.ridesEnemyId ? enemies.find((entry) => entry.id === enemy.ridesEnemyId && entry.status === "alive") : undefined;
      if (mount) {
        pairs.set(enemy.id, { id: mount.id, name: mount.name });
      }
    }
    return pairs;
  }, [encounter?.enemies]);
  // The pair's token a tap asked about, until one of the two is chosen.
  const [pairAskId, setPairAskId] = useState<string | null>(null);
  // The GM's dial on a pair's token, its Damage or Condition waiting on the
  // same choice: the dial used to reach the rider alone.
  const [dialAsk, setDialAsk] = useState<DialAsk | null>(null);
  // Take out of the fight, for whoever steers the story: on the GM's dial, or
  // on a figure's plate for the lead of a table the AI runs, who has no dial
  // on anybody else's figure. Whoever was taken out last stays under the
  // board with the way back, read off the fight so it outlives this panel (a
  // phone's tab, a resync), until another figure is tapped.
  const takeOut = useTakeOut(campaignId);
  const offersTakeOut = takeOut.offered && Boolean(encounter) && (canDirect || canFocusPing);
  const lastTaken = encounter?.takenOut?.at(-1);
  const [passedId, setPassedId] = useState<string | null>(null);
  // An addon's way of drawing the board (AddonBoardView.tsx), when this
  // device chose one: offered for every board, or only on the maps that
  // addon's generator made when it needs their data.
  const { views: offeredViews, active: addonView, choose: setViewChoice } = useBoardView(view.addonView?.addonId, encounter?.status === "active");
  const [viewOptions, setViewOption] = useBoardViewOptions();
  // Who each token is, for a view that draws creatures by kind; and where
  // the view drew each figure, so the plate and the action ring sit on it.
  const looks = useMemo(() => {
    const byRef = new Map<string, BoardLook>();
    for (const sheet of sheets) byRef.set(sheet.id, { character: { race: sheet.race, class: sheet.class, gender: sheet.gender } });
    for (const enemy of encounter?.enemies ?? []) byRef.set(enemy.id, { creature: { type: enemy.type, slug: enemy.slug ?? "", cr: enemy.cr } });
    return byRef;
  }, [sheets, encounter?.enemies]);
  const [nativeActionsSupported, setNativeActionsSupported] = useState(false);
  const [nativeHudSupported, setNativeHudSupported] = useState(false);
  const [nativeBattlefieldSupported, setNativeBattlefieldSupported] = useState(false);
  const capabilityOwner = useRef<object | null>(null);
  const [nativeSelection, setNativeSelection] = useState<{ mapId: string; tokenId: string } | null>(null);
  const [handAim, setHandAim] = useState<HandAimDetail | null>(null);
  const [handStatus, setHandStatus] = useState<HandBoardStatus | null>(null);
  useEffect(() => {
    const aim = (event: Event) => {
      const detail = (event as CustomEvent<HandAimDetail>).detail;
      // A pair asked about under an aim that has ended (the card played or
      // put back) is not asked again the moment the next aim begins.
      if (!detail?.active) setPairAskId(null);
      setHandAim(detail);
    };
    const status = (event: Event) => { const detail = (event as CustomEvent<HandBoardStatus>).detail; if (detail?.campaignId === campaignId) setHandStatus(detail); };
    window.addEventListener(HAND_AIM_EVENT, aim);
    window.addEventListener(HAND_BOARD_STATUS_EVENT, status);
    return () => { window.removeEventListener(HAND_AIM_EVENT, aim); window.removeEventListener(HAND_BOARD_STATUS_EVENT, status); };
  }, [campaignId]);
  const [anchorStores] = useState(() => ({ inline: createAnchorStore(), enlarged: createAnchorStore() }));
  const addonCameras = useRef(new WeakMap<HTMLIFrameElement, ViewCameraState>());
  const anchorsOf = (expanded: boolean) => (addonView && (!drawActive || nativeBattlefieldActive) ? (expanded ? anchorStores.enlarged : anchorStores.inline) : null);
  // A slot the DM added to the order has no token to borrow a face from.
  const faceOfEntry = useCallback(
    (entry: { id: string; kind: string; name: string; face?: string }) => [
      ...faceOfRef(entry.id),
      entry.kind === "npc" ? entry.face || npcPlaceholder(null, entry.name) : null,
    ],
    [faceOfRef],
  );
  const [enlarged, setEnlarged] = useState(false);
  const docked = useDocked();
  const shortWindow = useShortWindow();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pointing, setPointing] = useState(false);
  const [hover, setHover] = useState<{ x: number; y: number; tapped?: boolean } | null>(null);
  const [handledPing, setHandledPing] = useState<number | null>(null);
  const [expiredPing, setExpiredPing] = useState<number | null>(null);
  // A spell's area being aimed from the Hand or a console form, and the
  // notes a walk brought back.
  const areaAim = useAreaAim(view, canDirect, hover);
  // The square the arrow keys last stepped to (onKeyDown below), said aloud:
  // a pointer's squares are seen and would flood a screen reader.
  const [keySquare, setKeySquare] = useState<{ x: number; y: number } | null>(null);
  const aimKeysHint = areaAim.active ? t("Arrow keys on the board pick a square, Enter takes it.") : "";
  const moveNotes = useMoveNotes();
  // A walk, a long jump, or a walk dragging the creature held, the squares
  // the move still reaches, and the arc of a jump just made (BoardMoveModes.tsx).
  // Whoever the board walks: the player's character, or the pet they picked.
  const { pets, pet: movingPet, moveView, pickPet, moveBody: petBody } = usePetMoves(view);
  const { moveMode, setMoveMode, gridView, leap, moveBody, landed } = useBoardMoveModes(moveView);
  // A tap on a square only aims the walk: the ruler holds the path and its
  // cost, and a second tap on the same square makes it. A stray click while
  // the camera is being moved is then not a step taken. The aim belongs to
  // the board, the square the figure stands on and the move mode, so a
  // change to any of them simply makes it stale.
  const [pendingMove, setPendingMove] = useState<{ key: string; x: number; y: number } | null>(null);
  const mover = view.tokens.find((token) => token.id === moveView.myTokenId);
  const pendingKey = `${view.mapId}:${mover?.id}:${mover?.x},${mover?.y}:${moveMode}`;
  const livePending = moveView.reachable.length > 0 && pendingMove?.key === pendingKey ? pendingMove : null;
  // The aim as an addon's board view is told it, so it can mark the square.
  const moveAim = useMemo(() => (livePending ? { x: livePending.x, y: livePending.y } : null), [livePending]);

  // DM tools.
  const [tool, setTool] = useState<BoardTool>("handle");
  const [held, setHeld] = useState<string | null>(null);
  const [placeKind, setPlaceKind] = useState<AdhocTokenKind>("npc");
  const [placeName, setPlaceName] = useState("");
  const [placeHidden, setPlaceHidden] = useState(false);
  const [shape, setShape] = useState<TemplateShape>("sphere");
  const [sizeFeet, setSizeFeet] = useState(20);
  // A measure belongs to the board it was taken on. Both carry the map id so
  // a new board simply makes them stale, rather than an effect having to
  // remember to clear them.
  const [measure, setMeasure] = useState<
    { mapId: string; tiles: number[]; caught: CaughtToken[] } | null
  >(null);
  const [measureOrigin, setMeasureOrigin] = useState<
    { mapId: string; x: number; y: number } | null
  >(null);
  const liveMeasure = measure?.mapId === view.mapId ? measure : null;
  const liveOrigin = measureOrigin?.mapId === view.mapId ? measureOrigin : null;

  // The HUD: which token it is open on, and what the next tap means.
  const [hudTokenId, setHudTokenId] = useState<string | null>(null);
  const [targeting, setTargeting] = useState<"attack" | "cast" | null>(null);
  const [teleporting, setTeleporting] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [followTurn, setFollowTurn] = useState(true);

  // The stage: the figure the pointer rests on (the hover plate), the target
  // the aim is on, the order dialog, and the banner for a new turn.
  const [plateTokenId, setPlateTokenId] = useState<string | null>(null);
  // A click or Details holds the plate open (it pages and takes the
  // keyboard) until it is closed; while held, hovering leaves it be.
  const [platePinned, setPlatePinned] = useState(false);
  const closePlate = useCallback(() => {
    setPlateTokenId(null);
    setPlatePinned(false);
  }, []);
  const [aimHoverId, setAimHoverId] = useState<string | null>(null);
  const [orderOpen, setOrderOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [orderEntry, setOrderEntry] = useState("");
  const [orderName, setOrderName] = useState("");
  const [orderScore, setOrderScore] = useState(12);
  const [orderConfirm, setOrderConfirm] = useState<{ key: string; title: string; line: string; body: Record<string, unknown> } | null>(null);
  const [endingTurn, setEndingTurn] = useState(false);
  // The End Turn is in and the move waits on a watcher's stop (turn-hold.ts).
  const turnHeld = useTurnHeld(encounter);
  // The acting hero's own move is still with the GM (TurnAnswering.tsx).
  const turnAnswering = useTurnAnswering(encounter?.acting?.id);
  const turnKey = view.turn ? `${view.turn.tokenId}:${view.turn.round}` : "";
  const [seenTurn, setSeenTurn] = useState(turnKey);
  const [bannerKey, setBannerKey] = useState<string | null>(null);
  // Adjusted while rendering because the prop changed: the banner plays for a
  // turn that arrives while the board is up, never for the one already on it
  // when the tab opens.
  if (turnKey !== seenTurn) {
    setSeenTurn(turnKey);
    setBannerKey(turnKey || null);
  }

  // Drawing on the board: a player's pencil toggle (the DM has the tool),
  // the shape and tone in hand, and the stroke being laid down.
  const [drawing, setDrawing] = useState(false);
  const [drawKind, setDrawKind] = useState<DrawingKind>("stroke");
  const [drawTone, setDrawTone] = useState<DrawingTone>("gold");
  const [drawTtl, setDrawTtl] = useState(false);
  // Whether the view in charge last offered the native battlefield's tools.
  const nativeToolsOffered = useRef(false);
  const handleCapabilities = useCallback((capabilities: { hud: boolean; tools: boolean; actions: boolean } | null, owner: object) => {
    // A closing enlarged view must not revoke its replacement's capabilities.
    if (!capabilities && capabilityOwner.current !== owner) return;
    capabilityOwner.current = capabilities ? owner : null;
    const hadTools = nativeToolsOffered.current;
    nativeToolsOffered.current = capabilities?.tools ?? false;
    setNativeBattlefieldSupported(capabilities?.tools ?? false);
    setNativeHudSupported(capabilities?.hud ?? false);
    setNativeActionsSupported(capabilities?.actions ?? false);
    // Drawing on the native battlefield ends with its tools. Drawing on the
    // flat board does not: under a view that never offered tools, the pencil
    // hides the view to bring the grid back, and the view's own unmount
    // reports no capabilities, which turned the drawing it had just started
    // off again, so the pencil did nothing.
    if (hadTools && !capabilities?.tools) { setDrawing(false); setTool(current => current === "draw" ? "handle" : current); }
  }, []);
  const [sketch, setSketch] = useState<Array<{ x: number; y: number }> | null>(null);
  const sketchRef = useRef<Array<{ x: number; y: number }> | null>(null);
  const drawActive = canDirect ? tool === "draw" : drawing;
  const nativeBattlefieldActive = Boolean(addonView?.sessionLayout && nativeBattlefieldSupported);
  const addonViewport = Boolean(addonView?.sessionLayout && (!drawActive || nativeBattlefieldActive));
  const nativeHudActive = addonViewport && nativeHudSupported;
  useEffect(() => {
    window.dispatchEvent(new CustomEvent(HAND_BOARD_SURFACE_EVENT, { detail: { campaignId, active: nativeBattlefieldActive } }));
    return () => { window.dispatchEvent(new CustomEvent(HAND_BOARD_SURFACE_EVENT, { detail: { campaignId, active: false } })); };
  }, [campaignId, nativeBattlefieldActive]);
  // An addon's view covers the board: what lies under it is not drawn. The
  // grid rests hidden (still playing the effects it reports as played) and
  // no picture is painted for it.
  const covered = Boolean(addonView) && (!drawActive || nativeBattlefieldActive);
  // The board's picture, painted on this device from the terrain it was sent.
  const painted = usePaintedMap(view, genre, covered);
  const pits = usePitPicture(view, genre, covered);
  // Share the map as a picture: painted afresh from what this player has
  // explored (mapShare.ts); a map on an imported backdrop is not offered.
  const { share, dialog: shareDialog } = useShare();
  const shareWhere = useShareCampaign();
  const [mapShareBusy, setMapShareBusy] = useState(false);
  const shareMap = useCallback(async () => {
    setMapShareBusy(true);
    try {
      const canvas = await mapShareCanvas(view, genre);
      if (!canvas) {
        setError(t("This map has no painted picture to share."));
        return;
      }
      share({
        kind: "card",
        label: shareWhere?.campaignName ?? t("The battle map"),
        spec: mapCard({ t, name: shareWhere?.campaignName ?? t("The battle map"), explored: view.fullVision ? undefined : exploredPercent(view) }),
        sources: { map: canvas },
        campaignId: shareWhere?.campaignId,
      });
    } finally {
      setMapShareBusy(false);
    }
  }, [view, genre, share, shareWhere, t]);

  const scene = view.board === "scene";
  const canMove = moveView.reachable.length > 0;

  const tokensById = useMemo(
    () => new Map(view.tokens.map((token) => [token.id, token])),
    [view.tokens],
  );
  const turnToken = view.turn ? tokensById.get(view.turn.tokenId) : undefined;
  const turnTile = useMemo(
    () => (turnToken ? { x: turnToken.x, y: turnToken.y } : null),
    [turnToken],
  );
  const { frameRef, attachFrame, ...cam } = useBoardCamera(view.width, view.height, {
    enabled: !addonViewport,
    followTurn: followTurn && !canDirect,
    turnTile,
    figures: view.tokens,
    own: (view.myTokenId && tokensById.get(view.myTokenId)) || null,
    remote: camera,
    onRemoteHandled: onCameraDone,
    isDirector: canDirect,
  });
  const addonFrame = () => frameRef.current?.querySelector<HTMLIFrameElement>("iframe") ?? null;
  const cameraX = cam.camera.x, cameraY = cam.camera.y, cameraZoom = cam.camera.zoom;
  const cameraLocked = cam.locked, cameraCanRelease = cam.canRelease;
  const controlAddonCamera = (action: CameraControl) => postTo(addonFrame(), { type: "camera-control", action });
  function directCamera(mode: "pull" | "lock" | "free") {
    if (!canDirect) return;
    if (mode === "free") { void post("/dm/board", { do: "camera", mode }); return; }
    const frame = addonFrame();
    const here = addonViewport ? (frame ? addonCameras.current.get(frame) : null) : cam.describe();
    if (here) void post("/dm/board", { do: "camera", mode, ...here, ...(addonViewport ? { x: Math.min(view.width - 1, Math.round(here.x)), y: Math.min(view.height - 1, Math.round(here.y)), zoom: Math.max(0.5, Math.min(3, here.zoom)) } : {}) });
  }
  function releaseCamera() {
    cam.release();
    if (addonViewport) postTo(addonFrame(), { type: "camera", mode: "free", x: null, y: null, zoom: null });
  }
  const followX = turnTile?.x;
  const followY = turnTile?.y;
  useEffect(() => {
    if (addonViewport && followTurn && !canDirect && !cam.locked && followX !== undefined && followY !== undefined) {
      postTo(frameRef.current?.querySelector<HTMLIFrameElement>("iframe") ?? null, { type: "camera", mode: "pull", x: followX, y: followY, zoom: null });
    }
  }, [addonViewport, followTurn, canDirect, cam.locked, followX, followY, frameRef]);

  // A focusing ping opens the board on every client. That is an adjustment
  // made while rendering because the prop changed, not an effect: an effect
  // would render the closed dialog first and then flip it.
  if (ping && ping.at !== handledPing) {
    setHandledPing(ping.at);
    if (ping.focus) {
      setEnlarged(true);
    }
  }
  // The ring animates itself, so a ping needs no state beyond "has this one
  // been up long enough": it is the prop until the timer says otherwise.
  const pings = useMemo(
    () => (ping && ping.at !== expiredPing ? [ping] : []),
    [ping, expiredPing],
  );
  useEffect(() => {
    if (!ping) {
      return;
    }
    const timer = setTimeout(() => setExpiredPing(ping.at), PING_MS);
    return () => clearTimeout(timer);
  }, [ping]);

  // The route's answer on success (truthy), null when it refused.
  async function post(path: string, body: unknown): Promise<Record<string, unknown> | null> {
    if (busy) {
      return null;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string } & Record<string, unknown>;
      if (!response.ok) {
        setError(data.error ?? t("That was not allowed."));
        return null;
      }
      return data;
    } catch {
      setError(t("Could not reach the table."));
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function moveTo(x: number, y: number) {
    const start = view.tokens.find((token) => token.id === moveView.myTokenId);
    // A walker's step onto what looks like the drop is one off the edge: an
    // unseen platform the party has not found may hold them, or they fall
    // the map's depth (src/lib/dm/drops.ts). The board lights the square in
    // red (battleMapCanyon.tsx BrinkStep); this asks before it is taken. A
    // flyer hovers over the drop, so nothing is asked of one.
    const flying = moveView.myTokenId ? view.tokenElevation[moveView.myTokenId] === "flying" : false;
    if (
      !flying &&
      view.terrain[y * view.width + x] === TERRAIN.chasm &&
      !(await appConfirm(t("Step off the edge? If nothing unseen holds you, you fall."), {
        title: t("Step off the edge"),
        actionLabel: t("Step off"),
      }))
    ) {
      return;
    }
    const moved = await post("/battle-map/move", { x, y, ...moveBody, ...petBody });
    if (moved) {
      setHover(null);
      landed(start ? { x: start.x, y: start.y } : null, { x, y });
      // What the walk met: opportunity attacks, a spell area's spikes or hold.
      moveNotes.push(moveNotesFrom(moved));
    }
    await refreshBattleMap();
  }

  // Takes back the last walk (src/lib/battlemap/move-undo.ts): the figure
  // goes back and the movement returns, while nothing else has happened.
  async function undoMove() {
    const done = await post("/battle-map/undo", {});
    if (done) {
      setHover(null);
      const feet = (done.undone as { feet?: unknown } | undefined)?.feet;
      moveNotes.push([{ text: typeof feet === "number" ? t("Back where you stood: {feet} feet of movement returned.", { feet }) : t("Back where you stood."), tone: "move" }]);
    }
    await refreshBattleMap();
  }

  // A lever or a way beside the character, worked by its player; or any part
  // of the map, worked by the GM (src/lib/dm/moving-parts.ts).
  async function workPart(partId: string, deed: "go" | "back" | null) {
    const done = await (deed ? post("/dm/map-studio", { do: "part", partId, deed }) : post("/battle-map/part", { partId }));
    if (done && typeof done.note === "string" && done.note) {
      moveNotes.push([{ text: done.note, tone: "move" }]);
    }
    await refreshBattleMap();
  }

  async function sendPing(x: number, y: number) {
    setPointing(false);
    await post("/battle-map/ping", { x, y, focus: canFocusPing });
  }

  async function board(body: unknown) {
    if (await post("/dm/board", body)) {
      await refreshBattleMap();
      return true;
    }
    return false;
  }

  // The DM's HUD reaches the same engine the console does, by name.
  async function invoke(name: string, args: Record<string, unknown>) {
    if (busy) {
      return false;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/invoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, args }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        result?: { error?: string };
      };
      const failure = !response.ok ? data.error : data.result?.error;
      if (failure) {
        setError(failure);
        return false;
      }
      await refreshBattleMap();
      return true;
    } catch {
      setError(t("Could not reach the table."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  // The drag ruler. It runs the server's own pathfinder over the projection
  // the viewer holds, so it can only ever promise a route the move route
  // would also allow; over budget it turns red rather than disappearing,
  // because "how far past my speed is this" is the question being asked.
  //
  // It routes around the tokens this viewer can see, which for a player does
  // not include one the DM has hidden. That is the right trade: the server's
  // reachable set does count the hidden token, so the tile still refuses the
  // click, and a ruler that bent around an invisible ambusher would give it
  // away.
  //
  // The cost is the server's: the view carries what the move route would
  // charge for every lit square (spell areas, prone, passing allies), and
  // the ruler reads it (src/lib/battlemap/board-move.ts).
  const aimingArea = areaAim.active;
  const ruler = useMemo(() => {
    // Whoever is being measured: the piece the DM picked up, or the player's
    // own character. Not while a spell's area is being aimed.
    const fromId = held ?? moveView.myTokenId;
    // An aimed walk holds the ruler where it was aimed, whatever the pointer
    // does next; on a phone, with no hover, it is the only ruler there is.
    const to = livePending ?? hover;
    if (!to || !fromId || aimingArea) {
      return null;
    }
    // The DM spends no budget, so nothing they measure is ever too far.
    if (held === null && moveMode === "jump" && view.moves) {
      // A jump die may carry the jump as far as its best face (Mirthful Leaps).
      return jumpRulerFor(view, fromId, to, view.moves.jumpFeet + (view.moves.jumpDie ?? 0), t);
    }
    return rulerFor(held === null ? moveView : view, fromId, to, held === null, held === null && moveMode === "drag" ? view.moves?.drag?.factor ?? 1 : 1, t);
  }, [hover, livePending, held, view, moveView, aimingArea, moveMode, t]);

  // Who may be aimed at while a target is being chosen, nearest first, with
  // the distance the table would count (a diagonal is one square).
  const myToken = view.myTokenId ? tokensById.get(view.myTokenId) : undefined;
  const aimTargets = useMemo(() => {
    if (!targeting || !myToken) {
      return [];
    }
    return view.tokens
      .filter((token) => (token.kind === "enemy" || token.kind === "npc") && token.id !== myToken.id)
      .flatMap((token) => {
        // To the nearest square of a Large creature, as the engine measures it.
        const feet = footprintDistance(token, view.tokenFootprint[token.id] ?? 1, myToken, view.tokenFootprint[myToken.id] ?? 1) * TILE_FEET;
        // A mounted pair is two chips on one token: the rider and its mount.
        const mount = token.kind === "enemy" ? mountOfRider.get(token.refId) : undefined;
        return [{ token, feet }, ...(mount ? [{ token, feet, refId: mount.id, name: mount.name }] : [])];
      })
      .sort((a, b) => a.feet - b.feet);
  }, [targeting, myToken, view.tokens, view.tokenFootprint, mountOfRider]);

  const aim = useMemo(() => {
    if (!targeting || !myToken) {
      return null;
    }
    return {
      fromTokenId: myToken.id,
      targetIds: aimTargets.map((entry) => entry.token.id),
      hoverId: aimHoverId,
      labels: Object.fromEntries(aimTargets.map((entry) => [entry.token.id, t("{feet} ft", { feet: entry.feet })])),
    };
  }, [targeting, myToken, aimTargets, aimHoverId, t]);

  // The step off the edge the pointer rests on, or a tap has aimed: the one
  // drop square marked as a step off (battleMapCanyon.tsx BrinkStep). The
  // cells keep the rest quiet, so the rim is not one long red column. The
  // same squares the cells give a step-off target: a walker's lit drop.
  const brinkAt = livePending ?? hover;
  const brink = useMemo(() => {
    if (!brinkAt || held || aimingArea) {
      return null;
    }
    const index = brinkAt.y * gridView.width + brinkAt.x;
    const flying = gridView.myTokenId ? gridView.tokenElevation[gridView.myTokenId] === "flying" : false;
    if (flying || gridView.terrain[index] !== TERRAIN.chasm || !gridView.reachable.includes(index)) {
      return null;
    }
    return { x: brinkAt.x, y: brinkAt.y };
  }, [brinkAt, held, aimingArea, gridView]);

  const overlay = useMemo<MapOverlay>(
    () => ({
      template: liveMeasure?.tiles,
      ruler,
      pings,
      selectedTokenId: held ?? teleporting,
      sketch: sketch ? { kind: drawKind, points: sketch, tone: drawTone } : null,
      aim,
      area: areaAim.overlay,
      brink,
    }),
    [liveMeasure, ruler, pings, held, teleporting, sketch, drawKind, drawTone, aim, areaAim.overlay, brink],
  );

  async function endTurn() {
    if (endingTurn) {
      return;
    }
    setEndingTurn(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/encounter/end-turn`, { method: "POST" });
      // A refusal (the pointer moved, the turn is not theirs) is the
      // engine's sentence, shown on the board's own error line.
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? t("The turn could not be ended."));
      }
    } catch {
      setError(t("Could not reach the table."));
    } finally {
      setEndingTurn(false);
    }
  }

  // Pointer to tile: through the frame's box and the camera's transform.
  const tileAtPointer = useCallback(
    (event: React.PointerEvent) => {
      const frame = frameRef.current;
      if (!frame) {
        return null;
      }
      const rect = frame.getBoundingClientRect();
      const px = (event.clientX - rect.left - cameraX) / cameraZoom;
      const py = (event.clientY - rect.top - cameraY) / cameraZoom;
      const unit = rect.width / (view.width * TILE);
      return { x: px / unit / TILE, y: py / unit / TILE };
    },
    [frameRef, cameraX, cameraY, cameraZoom, view.width],
  );

  async function finishSketch() {
    const points = sketchRef.current;
    sketchRef.current = null;
    setSketch(null);
    if (!points || points.length < 2) {
      return;
    }
    await saveDrawing(points);
  }

  async function saveDrawing(points: Array<{ x: number; y: number }>) {
    if (!canDraw || !drawActive || busy) return;
    await post("/battle-map/draw", {
      kind: drawKind,
      points,
      tone: drawTone,
      ...(drawTtl ? { ttlRounds: 1 } : {}),
    });
    await refreshBattleMap();
  }

  async function eraseDrawings() {
    if (busy) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/battle-map/draw`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? t("Nothing to erase."));
      }
    } finally {
      setBusy(false);
    }
    await refreshBattleMap();
  }

  // Dragging a figure (docs/vtt-parity-implementation-plan.md section 10.2):
  // the press must travel 8 px before it is a drag, a ghost follows the
  // pointer at 70 percent, and the drop lands where the pick-up-then-tap
  // would have, through the same routes. The tap model stays.
  const tokenDragRef = useRef<{ tokenId: string; x: number; y: number; active: boolean } | null>(null);
  const [tokenGhost, setTokenGhost] = useState<{ tokenId: string; x: number; y: number } | null>(null);
  function onFramePointerDownCapture(event: React.PointerEvent) {
    if (drawActive || targeting || teleporting) {
      return;
    }
    const target = event.target as HTMLElement;
    const figure = target.closest?.("[data-token-id]") as HTMLElement | null;
    const tokenId = figure?.dataset.tokenId;
    if (!tokenId) {
      return;
    }
    const token = tokensById.get(tokenId);
    if (!token) {
      return;
    }
    const mayDrag = canDirect || (token.id === moveView.myTokenId && canMove);
    if (!mayDrag) {
      return;
    }
    tokenDragRef.current = { tokenId, x: event.clientX, y: event.clientY, active: false };
  }
  function onFramePointerMove(event: React.PointerEvent) {
    const drag = tokenDragRef.current;
    if (!drag) {
      return;
    }
    if (!drag.active) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) {
        return;
      }
      drag.active = true;
      (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    }
    const at = tileAtPointer(event);
    if (at) {
      setTokenGhost({ tokenId: drag.tokenId, x: Math.floor(at.x), y: Math.floor(at.y) });
      if (!canDirect) {
        setHover({ x: Math.floor(at.x), y: Math.floor(at.y) });
      }
    }
  }
  function onFramePointerUp(event: React.PointerEvent) {
    const drag = tokenDragRef.current;
    tokenDragRef.current = null;
    if (!drag || !drag.active) {
      return;
    }
    setTokenGhost(null);
    const at = tileAtPointer(event);
    if (!at) {
      return;
    }
    const x = Math.floor(at.x);
    const y = Math.floor(at.y);
    if (x < 0 || y < 0 || x >= view.width || y >= view.height) {
      return;
    }
    // A drop that did not leave the tile is a tap, and the tap already happened.
    const token = tokensById.get(drag.tokenId);
    if (token && token.x === x && token.y === y) {
      return;
    }
    // The DM's own character on its turn walks, as a player's does (a test
    // fight a person runs, issue 553); every other figure the DM places.
    if (canDirect && !(canMove && drag.tokenId === moveView.myTokenId)) {
      void board({ do: "place", tokenId: drag.tokenId, x, y });
    } else {
      // Carrying the figure there is deliberate: the drop is the move.
      setPendingMove(null);
      void moveTo(x, y);
    }
  }
  function onFramePointerCancel() {
    tokenDragRef.current = null;
    setTokenGhost(null);
  }
  const cancelInteraction = useCallback(() => {
    tokenDragRef.current = null;
    setTokenGhost(null);
    setTargeting(null);
    setAimHoverId(null);
    setPendingMove(null);
    pickPet(null);
    setPlateTokenId(null);
    setPlatePinned(false);
    setHudTokenId(null);
    setTeleporting(null);
    setHeld(null);
    setNativeSelection(null);
  }, [pickPet]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancelInteraction();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelInteraction]);

  function onDrawDown(event: React.PointerEvent) {
    if (event.button !== 0 && event.pointerType === "mouse") {
      return;
    }
    const at = tileAtPointer(event);
    if (!at) {
      return;
    }
    (event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
    sketchRef.current = [at];
    setSketch([at]);
  }
  function onDrawMove(event: React.PointerEvent) {
    if (!sketchRef.current) {
      return;
    }
    const at = tileAtPointer(event);
    if (!at) {
      return;
    }
    const next = drawKind === "stroke" ? [...sketchRef.current, at] : [sketchRef.current[0], at];
    sketchRef.current = next;
    setSketch(next);
  }
  function onDrawUp() {
    void finishSketch();
  }
  function onDrawCancel() {
    sketchRef.current = null;
    setSketch(null);
  }

  // What a tap on a tile means right now. One place, because "which mode am
  // I in" is the only thing that changes between them.
  // Not memoized on purpose: the grid reads its handlers through refs and
  // its memo only checks whether one was passed, so a fresh identity every
  // render costs nothing and a dependency list here would be a trap.
  function handleTile(x: number, y: number) {
    setNativeSelection(null);
    setPlateTokenId(null);
    setPlatePinned(false);
    if (!targeting) setHudTokenId(null);
    if (pointing) {
      void sendPing(x, y);
      return;
    }
    // A spell's area being aimed takes the square (BoardAreaAim.tsx).
    if (areaAim.tap(x, y)) {
      return;
    }
    if (nativeBattlefieldActive && handStatus?.panel) return;
    if (targeting) {
      // A tile is not a target; the hint says so.
      return;
    }
    if (canDirect) {
      if (teleporting) {
        const token = tokensById.get(teleporting);
        setTeleporting(null);
        setHudTokenId(null);
        if (token) {
          void invoke("move_token", { token: token.name, x, y, teleport: true });
        }
        return;
      }
      if (tool === "point") {
        void sendPing(x, y);
        return;
      }
      if (tool === "place") {
        if (!placeName.trim()) {
          setError(t("Name it first.", { context: "board.error.nameFirst" }));
          return;
        }
        void board({ do: "add", kind: placeKind, name: placeName.trim(), x, y, ...(placeHidden ? { hidden: true } : {}) }).then((ok) => {
          if (ok) {
            setPlaceName("");
          }
        });
        return;
      }
      if (tool === "measure") {
        if (!liveOrigin) {
          setMeasureOrigin({ mapId: view.mapId, x, y });
          setMeasure(null);
          return;
        }
        void (async () => {
          setBusy(true);
          setError("");
          try {
            const response = await fetch(`/api/campaigns/${campaignId}/dm/board`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                do: "template",
                shape,
                origin: { x: liveOrigin.x, y: liveOrigin.y },
                target: { x, y },
                sizeFeet,
              }),
            });
            const data = (await response.json().catch(() => ({}))) as {
              tiles?: number[];
              caught?: CaughtToken[];
              error?: string;
            };
            if (!response.ok) {
              setError(data.error ?? t("That area could not be measured."));
              return;
            }
            setMeasure({
              mapId: view.mapId,
              tiles: data.tiles ?? [],
              caught: data.caught ?? [],
            });
            setMeasureOrigin(null);
          } finally {
            setBusy(false);
          }
        })();
        return;
      }
      if (held) {
        void board({ do: "place", tokenId: held, x, y }).then((ok) => {
          if (ok) {
            setHeld(null);
            setHudTokenId(null);
          }
        });
        return;
      }
      // With no tool in hand, a DM who plays a character walks it on its
      // turn, below; any other DM taps nothing here.
      if (!canMove) {
        return;
      }
    }
    if (canMove) {
      // The first tap aims, the second on the same square walks.
      if (livePending && livePending.x === x && livePending.y === y) {
        setPendingMove(null);
        void moveTo(x, y);
      } else {
        setPendingMove({ key: pendingKey, x, y });
      }
    }
  }

  // The pair a tap asked about, while a target is still being picked.
  const pairAskToken = dialAsk ? tokensById.get(dialAsk.tokenId) : pairAskId && (targeting || handAim?.active) ? tokensById.get(pairAskId) : undefined;
  const pairAskMount = pairAskToken ? mountOfRider.get(pairAskToken.refId) : undefined;
  const pairAsk = pairAskToken && pairAskMount ? { token: pairAskToken, mount: pairAskMount } : null;

  // A tap on a figure: pick a target while targeting, otherwise open the
  // HUD (the DM's on any piece, a player's on their own).
  // `refId` is the creature already named on a token two stand on: a chip
  // of the pair's own choice, or of the target list.
  function handleToken(tokenId: string, openMenu = true, refId?: string) {
    const token = tokensById.get(tokenId);
    if (!token) {
      return;
    }
    setNativeSelection({ mapId: view.mapId, tokenId });
    setPassedId(lastTaken?.id ?? null);
    // Aiming an area: a figure is the square it stands on.
    if (areaAim.tap(token.x, token.y)) {
      return;
    }
    // A mounted pair's token is two creatures. A tap that picks one asks
    // which, by both names; a chip that already named one does not.
    const mount = token.kind === "enemy" ? mountOfRider.get(token.refId) : undefined;
    const meant = mount && refId === mount.id ? mount : { id: token.refId, name: token.name };
    const asks = Boolean(mount) && refId === undefined;
    setPairAskId(null);
    setDialAsk(null);
    if (nativeHudSupported && !canDirect && handAim?.active && !handAim.area && (handAim.target === "enemy" || handAim.target === "ally")) {
      if (asks) {
        setPairAskId(tokenId);
        return;
      }
      window.dispatchEvent(new CustomEvent(HAND_TARGET_EVENT, { detail: { id: meant.id } }));
      return;
    }
    if (targeting && onCompose) {
      if (token.kind !== "enemy" && token.kind !== "npc") {
        setError(t("Pick an enemy."));
        return;
      }
      if (asks) {
        setPairAskId(tokenId);
        return;
      }
      onCompose(
        targeting === "attack"
          ? t("I attack {name}.", { name: meant.name })
          : t("I cast at {name}.", { name: meant.name }),
      );
      setTargeting(null);
      setAimHoverId(null);
      setHudTokenId(null);
      return;
    }
    if (!openMenu) {
      setHudTokenId(null);
      setPlateTokenId(tokenId === view.myTokenId ? null : tokenId);
      return;
    }
    if (canDirect) {
      setHudTokenId((current) => (current === tokenId ? null : tokenId));
      return;
    }
    if (tokenId === view.myTokenId && movingPet) {
      pickPet(null);
    }
    if (tokenId === view.myTokenId && onCompose) {
      setHudTokenId((current) => (current === tokenId ? null : tokenId));
      return;
    }
    // Their own familiar or companion: it walks next, until it is tapped again.
    if (pets.some((pet) => pet.tokenId === tokenId)) {
      pickPet(movingPet?.tokenId === tokenId ? null : tokenId);
    }
    // Anybody else's figure: a click or tap holds its plate open, and a
    // second one on the same figure lets it go. (On a desktop the hover has
    // already opened it, so a toggle closed it on the first click.)
    if (platePinned && plateTokenId === tokenId) {
      closePlate();
      return;
    }
    setPlateTokenId(tokenId);
    setPlatePinned(true);
  }

  // Every tile takes a tap when the DM is placing something, when anyone is
  // pointing, when a teleport is waiting for its tile, or when an area is
  // being measured. Otherwise the reachable overlay is the whole clickable
  // surface, exactly as before.
  const everyTileClickable =
    pointing || areaAim.active || (!canDirect && canMove && moveMode === "jump") || (canDirect && (tool !== "handle" || held !== null || teleporting !== null));

  const hudToken = hudTokenId ? tokensById.get(hudTokenId) : undefined;
  const plateToken = plateTokenId ? tokensById.get(plateTokenId) : undefined;
  // Held only while its figure is on the board: once that figure is taken
  // away or hidden from this viewer nothing is held, or hovering, which
  // leaves a held plate be, stayed switched off for every other figure.
  const plateHeld = platePinned && plateToken !== undefined;
  // The grid keeps the hover handler it was first given until it draws again
  // (it reads its handlers through refs), so the handler reads this through
  // a ref too: a plate a player's click held open used to close as the
  // pointer left the figure for the plate. A layout effect, so the ref is
  // set before the next pointer event: the apps run these pages on Preact,
  // which runs a plain effect a frame later, and a phone's tap there let the
  // mouse-leave that follows it close the plate the tap had just held open.
  const plateHeldRef = useRef(false);
  useLayoutEffect(() => {
    plateHeldRef.current = plateHeld;
  });
  const myTurn = Boolean(view.turn && view.myTokenId && view.turn.tokenId === view.myTokenId);
  // A walk this turn that can still be taken back (the move route keeps it).
  const undoFeet = myTurn && !canDirect && view.board === "fight" ? view.undoMove?.feet ?? null : null;
  const mySheet = myToken ? sheetsById.get(myToken.refId) : undefined;
  // The turn is a companion's this player commands (src/lib/dm/companion-command.ts).
  const commanding = myTurn && Boolean(mySheet?.isCompanion);
  // The dial's Damage or Condition: on a mounted pair's token it asks which
  // of the two first, in the words a player's tap is asked in.
  const dialOn = (asked: DialAsk) => {
    const token = tokensById.get(asked.tokenId);
    if (token?.kind === "enemy" && mountOfRider.has(token.refId)) {
      setDialAsk(asked);
      setHudTokenId(null);
      return;
    }
    answerDial(asked, token);
  };
  const answerDial = ({ kind, ...asked }: DialAsk, token: Combatant | StageToken | undefined) => {
    if (kind !== "take-out") {
      setPrompt({ kind, ...asked });
      return;
    }
    setHudTokenId(null);
    if (token) {
      void takeOut.takeOut({ id: "refId" in token ? token.refId : token.id, name: token.name });
    }
  };
  const hudActions: HudAction[] = useMemo(() => {
    if (!hudToken) {
      return [];
    }
    // The figure's plate held open: its painting, and every condition with
    // what it does, a page at a time. The dial is how the DM, and a player
    // on their own figure, reach it, since their click opens the dial.
    // A native board view draws no plate, so it is not offered there.
    const details: HudAction[] = nativeHudActive ? [] : [{
      id: "details",
      label: t("Details"),
      icon: Info,
      onPick: () => {
        setHudTokenId(null);
        setPlateTokenId(hudToken.id);
        setPlatePinned(true);
      },
    }];
    if (canDirect) {
      return [...dmActions(t, hudToken, {
        hold: () => {
          setHeld((current) => (current === hudToken.id ? null : hudToken.id));
          setTool("handle");
          setHudTokenId(null);
        },
        teleport: () => {
          setTeleporting(hudToken.id);
          setHeld(null);
          setTool("handle");
        },
        visibility: (hidden) => {
          void board({ do: "visibility", tokenId: hudToken.id, hidden });
          setHudTokenId(null);
        },
        damage: () => dialOn({ kind: "damage", tokenId: hudToken.id }),
        heal: () => setPrompt({ kind: "heal", tokenId: hudToken.id }),
        condition: () => dialOn({ kind: "condition", tokenId: hudToken.id }),
        remove: () => {
          void board({ do: "remove", tokenId: hudToken.id });
          setHudTokenId(null);
        },
        ...(offersTakeOut ? { takeOut: () => dialOn({ kind: "take-out", tokenId: hudToken.id }) } : {}),
      }), ...details];
    }
    // The same engine questions the Hand asks (src/lib/battlemap/hand-hud.ts),
    // so a sigil the engine would refuse says so instead of composing.
    const actions = playerActions(
      t,
      (text) => {
        onCompose?.(text);
        setHudTokenId(null);
      },
      // A new aim starts with no pair asked about: one tapped under an aim
      // that was cancelled would stand in for the target list.
      (mode) => {
        setPairAskId(null);
        setTargeting(mode);
      },
      mySheet && !scene ? boardHudGates(mySheet, encounter ?? null, { myTurn, currentName: view.currentTurnName }, t) : undefined,
      (reason) => setError(reason),
    );
    return [...(nativeHudSupported ? actions.map(action => action.disabled ? action : { ...action, onPick: () => {
      window.dispatchEvent(new CustomEvent(HAND_BOARD_ACTION_EVENT, { detail: { campaignId, action: action.id as HandBoardAction, nativeChoices: nativeBattlefieldActive } }));
      setHudTokenId(null);
    } }) : actions), ...details];
    // `board` is a closure over state; the actions are rebuilt per token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hudToken, canDirect, onCompose, mySheet, encounter, myTurn, view.currentTurnName, scene, nativeHudSupported, nativeHudActive, nativeBattlefieldActive, campaignId, offersTakeOut, t]);

  const closeHud = useCallback(() => {
    setNativeSelection(null); setPlateTokenId(null); setPlatePinned(false);
    setHudTokenId(null); setTargeting(null); setAimHoverId(null); setTeleporting(null); setDialAsk(null);
  }, []);
  const hudHint = targeting ? (targeting === "attack" ? t("Tap the enemy you attack") : t("Tap the enemy you cast at"))
    : teleporting === hudToken?.id ? t("Tap the tile it appears on") : undefined;
  const nativeActionMenu = useMemo<BoardActionMenu | null>(() => hudToken && !prompt ? {
    tokenId: hudToken.id,
    hint: hudHint,
    actions: [...(targeting ? [] : hudActions).map(action => ({ id: action.id, label: action.name ?? action.label, disabled: busy || takeOut.busy || endingTurn || handStatus?.sending ? t("Please wait for the current request.") : action.disabled ?? null })), { id: "close", label: t("Close", { context: "board.close" }), disabled: null }],
  } : null, [hudToken, hudActions, targeting, hudHint, prompt, busy, takeOut.busy, endingTurn, handStatus?.sending, t]);

  const closePanel: BoardControl = { id: "panel-close", label: t("Close", { context: "board.close" }), disabled: null };
  const choose = (id: BoardControlId, label: string, value: string, options: Array<{ value: string; label: string; disabled: string | null }>): BoardControl => ({ id, label, value, disabled: null, options });
  const option = (value: string, label = value) => ({ value, label, disabled: null });
  const toolsPanel: BoardPanel = { title: t("Battlefield tools"), lines: [t("Choose a tool, then close this panel to use it on the battlefield."), t("Left drag orbits; middle drag pans; wheel zooms. WASD/arrows pan, 0 fits, Esc cancels. While drawing, left drag makes a mark."), ...(liveMeasure?.caught.length ? [t("Caught: {names}", { names: liveMeasure.caught.map(entry => entry.name).join(", ") })] : []), ...(error ? [error] : [])], controls: [
    ...(!canDirect && !scene ? [{ id: "follow-turn" as const, label: t("Keep current turn in view: {state}", { state: followTurn ? t("on", { context: "board.state.on" }) : t("off", { context: "board.state.off" }) }), disabled: null }] : []),
    choose("view", t("Board view"), addonView ? boardViewKey(addonView) : "", [option("", t("The built-in board")), ...offeredViews.map(entry => option(boardViewKey(entry), entry.title))]),
    ...(meUserId && multiCharacter !== "off" && sheets.filter(sheet => sheet.userId === meUserId && !sheet.isCompanion).length > 1 ? [choose("play-as", t("Playing as"), playingSheet(sheets, meUserId, activeSheetId)?.id ?? "", sheets.filter(sheet => sheet.userId === meUserId && !sheet.isCompanion).map(sheet => option(sheet.id, sheet.name)))] : []),
    ...(canDirect ? [choose("tool", t("Tool"), tool, [option("handle", t("Move pieces")), option("place", t("Put something down")), option("measure", t("Measure an area")), option("point", t("Point at a tile")), ...(canDraw ? [option("draw", t("Draw on the board"))] : [])])] : [{ id: "point" as const, label: t("Point at a tile: {state}", { state: pointing ? t("on", { context: "board.state.on" }) : t("off", { context: "board.state.off" }) }), disabled: null }, ...(canDraw ? [{ id: "draw" as const, label: t("Drawing: {state}", { state: drawing ? t("on", { context: "board.state.on" }) : t("off", { context: "board.state.off" }) }), disabled: null }] : [])]),
    ...(canDirect && tool === "place" ? [choose("place-kind", t("Place", { context: "board.tools.placeTitle" }), placeKind, (Object.keys(ADHOC_LABEL_KEYS) as AdhocTokenKind[]).map(value => option(value, value === "npc" ? t("Person") : t("Object")))), { id: "place-name" as const, label: t("Name"), disabled: null, input: { value: placeName } }, { id: "place-hidden" as const, label: t("Hidden from players: {state}", { state: placeHidden ? t("yes") : t("no", { context: "board.state.no" }) }), disabled: null }] : []),
    ...(canDirect && tool === "measure" ? [choose("measure-shape", t("Shape"), shape, TEMPLATE_SHAPES.map(value => option(value, shapeLabel(t, value)))), choose("measure-size", t("Size in feet"), String(sizeFeet), Array.from({ length: 12 }, (_, index) => option(String((index + 1) * 5), t("{feet} ft", { feet: (index + 1) * 5 })))), { id: "measure-clear" as const, label: t("Clear measure"), disabled: null }, ...(liveMeasure?.caught.some(entry => entry.enemyId) ? [{ id: "measure-copy" as const, label: t("Copy enemy ids"), disabled: null }] : [])] : []),
    ...(drawActive && canDraw ? [choose("draw-kind", t("Mark"), drawKind, DRAWING_KINDS.map(value => option(value, ({ "stroke": t("Freehand"), "arrow": t("Arrow"), "rect": t("Rectangle"), "ellipse": t("Ellipse") } as Record<string, string>)[value] ?? String(value)))), choose("draw-tone", t("Ink"), drawTone, DRAWING_TONES.map(value => option(value, ({ "gold": t("gold"), "ember": t("ember"), "sky": t("sky"), "moss": t("moss"), "bone": t("bone") } as Record<string, string>)[value] ?? String(value)))), { id: "draw-ttl" as const, label: t("Fades next round: {state}", { state: drawTtl ? t("yes") : t("no", { context: "board.state.no" }) }), disabled: null }, { id: "draw-erase" as const, label: canDirect ? t("Clear all marks") : t("Erase my marks"), disabled: null }] : []), closePanel,
  ] };
  const orderKey = JSON.stringify([campaignId, view.mapId, encounter?.order, encounter?.turnIndex, view.round]);
  const confirmation = orderConfirm?.key === orderKey ? orderConfirm : null;
  const selectedEntry = encounter?.order.find(entry => entry.id === orderEntry) ?? encounter?.order[encounter.turnIndex];
  const selectedIndex = selectedEntry ? encounter?.order.indexOf(selectedEntry) ?? -1 : -1;
  const orderPanel: BoardPanel | null = encounter && orderOpen ? {
    title: t("Initiative, round {n}", { n: view.round }),
    lines: [...(encounter.orderReady ? encounter.order.map((entry, index) => `${index === encounter.turnIndex ? "▶ " : ""}${entry.name}${entry.initiative !== undefined ? ` · ${entry.initiative}` : ""}${entry.hidden ? ` · ${t("hidden")}` : ""}${extraTurnTagT(t, entry) ? ` · ${extraTurnTagT(t, entry)!.title}` : ""}${offSide(encounter, entry.id, entry.kind) ? ` · ${sideWords(t, offSide(encounter, entry.id, entry.kind)!)}` : ""}`) : [t("Waiting for everyone's initiative roll."), ...(encounter.staged ?? []).map(entry => t("{name}: {score}", { name: entry.name, score: entry.initiative }))]), ...(canDirect ? [t("Stepping back changes the turn and round only; hit points and conditions stay as they are."), ...(encounter.enemiesDue?.length ? [t("Enemy turns due: {names}", { names: encounter.enemiesDue.map(entry => `${entry.name}${entry.acted ? ` ${t("(acted)")}` : ""}`).join(", ") })] : [])] : []), ...(error ? [error] : [])],
    controls: [...(canDirect && encounter.orderReady ? [
      choose("order-entry", t("Combatant"), selectedEntry?.id ?? "", encounter.order.map(entry => option(entry.id, entry.name))),
      { id: "order-up" as const, label: t("Up the order"), disabled: selectedIndex > 0 ? null : t("Already first.") }, { id: "order-down" as const, label: t("Down the order"), disabled: selectedIndex >= 0 && selectedIndex < encounter.order.length - 1 ? null : t("Already last.") },
      { id: "order-delay" as const, label: t("Delay to end"), disabled: selectedEntry ? null : t("Choose a combatant.") }, { id: "order-remove" as const, label: t("Take out of order…"), disabled: selectedEntry ? null : t("Choose a combatant.") }, { id: "order-take" as const, label: t("Give them the turn"), disabled: selectedEntry?.kind === "pc" && selectedIndex !== encounter.turnIndex ? null : t("Choose another player's slot.") },
      { id: "order-back" as const, label: t("Back a turn"), disabled: null }, { id: "order-forward" as const, label: t("On a turn"), disabled: null }, { id: "order-reset" as const, label: t("Reset initiative…"), disabled: null },
      { id: "order-name" as const, label: t("New slot name"), disabled: null, input: { value: orderName } }, { id: "order-score" as const, label: t("Initiative ({min} to {max})", { min: MIN_INITIATIVE, max: MAX_INITIATIVE }), disabled: null, input: { value: String(orderScore), numeric: true } }, { id: "order-insert" as const, label: t("Add slot"), disabled: orderName.trim() ? null : t("Name the slot first.") },
      ...(encounter.enemiesDue?.length ? [{ id: "order-enemies-play" as const, label: t("Play remaining enemies"), disabled: null }, { id: "order-enemies-pass" as const, label: t("Done, hand on turn"), disabled: null }] : encounter.companionTurn ? [{ id: "order-companion" as const, label: t("Play {name}'s turn", { name: encounter.companionTurn.name }), disabled: null }] : []),
    ] : []), closePanel],
  } : null;
  const nativePanel = nativeBattlefieldActive && !prompt ? handStatus?.panel ?? (confirmation ? { title: confirmation.title, lines: [confirmation.line], controls: [{ id: "confirm" as const, label: t("Confirm"), disabled: null }, closePanel] } : orderPanel ?? (toolsOpen ? toolsPanel : null)) : null;

  const selectedFigure = nativeSelection?.mapId === view.mapId ? tokensById.get(nativeSelection.tokenId) : undefined;
  const selectedMount = selectedFigure ? view.tokenMounts?.[selectedFigure.id] : undefined;
  const battlefieldHud: BoardHud = {
    selection: selectedFigure && !selectedFigure.hidden ? {
      tokenId: selectedFigure.id, name: selectedFigure.name,
      lines: [view.tokenHealth[selectedFigure.id] ? healthLabel(t, view.tokenHealth[selectedFigure.id]) : "", ...(selectedMount ? [[t("Riding {mount}", { mount: selectedMount.name }), ...(selectedMount.health ? [healthLabel(t, selectedMount.health)] : [])].join(" · ")] : []), ...(view.tokenConditions[selectedFigure.id] ?? []).map(entry => [stageRowLabel(entry.label, t), entry.rounds ? t("{rounds} rd", { rounds: entry.rounds }) : "", entry.note ? stageRowNote(entry.note, t) : ""].filter(Boolean).join(" · ")),
        ...(selectedFigure.kind === "enemy" && view.edges?.[selectedFigure.refId] ? (() => {
          const edge = view.edges[selectedFigure.refId];
          return [edge.blocked ? t("No line of sight") : edge.cover ? t("Cover: +{ac} AC", { ac: edge.cover }) : "", edge.flanking ? t("Flanked: advantage in melee") : "", edge.hostileBeside && !edge.adjacent ? t("Ranged at disadvantage: enemy beside you") : ""];
        })() : [])].filter(Boolean),
    } : null,
    turn: view.currentTurnName ? turnAndRoundWords(t, view.currentTurnName, view.round) : "",
    stats: [myTurn ? t("{feet} ft left", { feet: view.budgetLeft * TILE_FEET }) : "", mySheet ? t("HP {hp}/{max} · AC {ac}", { hp: mySheet.currentHp, max: effectiveMaxHp(mySheet), ac: mySheet.ac }) : "",
      myTurn && turnBudget ? t("Action {action} · Bonus {bonus} · Reaction {reaction}", { action: turnBudget.action ? t("ready", { context: "board.hud.budget.actionReady" }) : t("spent", { context: "board.hud.budget.actionSpent" }), bonus: turnBudget.bonus ? t("ready", { context: "board.hud.budget.bonusReady" }) : t("spent", { context: "board.hud.budget.bonusSpent" }), reaction: turnBudget.reaction ? t("ready", { context: "board.hud.budget.reactionReady" }) : t("spent", { context: "board.hud.budget.reactionSpent" }) }) : "",
      encounter?.orderReady ? t("Order: {names}", { names: encounter.order.map(entry => entry.name).join(" → ") }) : ""].filter(Boolean),
    hint: [hudHint ?? (handAim?.active ? t("Choose the card's target on the board or in your hand, then play the card.") : cameraLocked ? t("The GM is steering the view") : boardHintText(t, { canDirect, tool, teleporting: Boolean(teleporting), held: Boolean(held), liveOrigin: Boolean(liveOrigin), pointing, drawing, targeting: Boolean(targeting), canMove, moveAimed: Boolean(livePending), scene, budgetLeft: moveView.budgetLeft, hasToken: Boolean(view.myTokenId) })), moveModeHint(t, moveMode, view.moves), areaAim.hint].filter(Boolean).join("\n"),
    notices: [...moveNotes.notes.map(note => note.text), ...(fieldRoll ? [fieldRoll.label] : []), ...(handStatus?.notice ? [handStatus.notice] : []), ...(areaAim.caught.length ? [t("Area catches: {names}", { names: areaAim.caught.join(", ") })] : []), ...(liveMeasure?.caught.length ? [t("Measured: {names}", { names: liveMeasure.caught.map(entry => entry.name).join(", ") })] : [])], error, pending: busy || endingTurn || Boolean(handStatus?.sending),
    controls: prompt && tokensById.has(prompt.tokenId) ? [{ id: "prompt-submit", label: t("Apply"), disabled: null }, { id: "prompt-cancel", label: t("Cancel input"), disabled: null }] : [
      ...(myTurn && !scene && !targeting ? [{ id: "end-turn" as const, label: t("End turn"), disabled: endingTurn ? t("Ending turn…") : turnHeld ? turnHeldLine(turnHeld, true, t) : turnAnswering ? turnAnsweringLine(t) : null }] : []),
      ...(undoFeet !== null && !targeting ? [{ id: "undo-move" as const, label: t("Undo {feet} ft", { feet: undoFeet }), disabled: null }] : []),
      ...(!cameraLocked ? [{ id: "fit" as const, label: t("Fit board"), disabled: null }] : []),
      ...(canDirect ? [{ id: "camera-pull" as const, label: t("Bring everyone here"), disabled: null }, { id: "camera-lock" as const, label: t("Lock view"), disabled: null }, { id: "camera-free" as const, label: t("Free view"), disabled: null }] : []),
      ...(cameraLocked && cameraCanRelease ? [{ id: "camera-release" as const, label: t("Look around"), disabled: null }] : []),
      ...(targeting || nativeSelection || held || teleporting ? [{ id: "cancel" as const, label: t("Cancel"), disabled: null }] : []),
      ...(encounter ? [{ id: "order" as const, label: t("Initiative"), disabled: null }] : []),
      ...(nativeBattlefieldActive ? [
        ...(!canDirect && canMove && !areaAim.active && view.moves ? [choose("move-mode", t("Move", { context: "board.moveMode.title" }), moveMode, [option("walk", t("Walk")), option("jump", t("Jump")), ...(view.moves.drag ? [option("drag", t("Drag {names}", { names: view.moves.drag.names.join(" and ") }))] : [])])] : []),
        { id: "tools" as const, label: t("Tools"), disabled: null }, { id: "enlarge" as const, label: enlarged ? t("Back to campaign") : t("Enlarge"), disabled: null },
      ] : []),
    ],
    panel: nativePanel,
    drawing: nativeBattlefieldActive && drawActive && canDraw ? { kind: drawKind, tone: drawTone } : null,
    tiles: nativeBattlefieldActive ? (areaAim.overlay?.ghost ?? areaAim.overlay?.set)?.cells ?? liveMeasure?.tiles ?? [] : [],
    prompt: prompt && tokensById.has(prompt.tokenId) ? { title: prompt.kind === "damage" ? t("Damage {name}", { name: prompt.name ?? tokensById.get(prompt.tokenId)!.name }) : prompt.kind === "heal" ? t("Heal {name}", { name: tokensById.get(prompt.tokenId)!.name }) : t("Condition on {name}", { name: prompt.name ?? tokensById.get(prompt.tokenId)!.name }), label: prompt.kind === "condition" ? t("Condition") : t("Hit points"), numeric: prompt.kind !== "condition" } : null,
  };

  const promptToken = prompt ? tokensById.get(prompt.tokenId) : undefined;
  const submitPrompt = useCallback(
    async (value: string) => {
      if (!prompt || !promptToken) {
        return;
      }
      const isEnemy = promptToken.kind === "enemy";
      // The mount of a pair the dial was asked about, else whoever the token is.
      const ref = isEnemy ? { enemyId: prompt.refId ?? promptToken.refId } : { characterId: promptToken.refId };
      // One action for a character or an enemy alike (issue #471): the ref
      // says which.
      let applied: boolean;
      if (prompt.kind === "condition") {
        applied = await invoke("set_condition", { ...ref, condition: value });
      } else {
        const amount = Number.parseInt(value, 10);
        if (!Number.isFinite(amount) || amount < 1) {
          setError(t("Give a number of hit points."));
          return;
        }
        if (prompt.kind === "damage") {
          applied = await invoke("apply_damage", { ...ref, amount });
        } else {
          applied = await invoke("heal", { ...ref, amount });
        }
      }
      if (applied) { setHudTokenId(null); setPrompt(null); }
    },
    // invoke closes over busy state; rebuilding per prompt is intended.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [prompt, promptToken, busy],
  );

  function handleBoardControl(action: BoardControlId, value?: string) {
    if (nativePanel && nativePanel === handStatus?.panel) {
      window.dispatchEvent(new CustomEvent(HAND_BOARD_CONTROL_EVENT, { detail: { campaignId, signature: handStatus.signature, actionId: action, value } }));
      return;
    }
    const editOrder = (body: Record<string, unknown>) => { if (canDirect) void post("/dm/initiative", body).then(result => { if (result && body.op === "insert") setOrderName(""); return refreshBattleMap(); }); };
    switch (action) {
      case "end-turn": void endTurn(); break;
      case "undo-move": void undoMove(); break;
      case "zoom-in": case "zoom-out": case "fit": controlAddonCamera(action); break;
      case "follow-turn": setFollowTurn(current => !current); break;
      case "camera-pull": directCamera("pull"); break;
      case "camera-lock": directCamera("lock"); break;
      case "camera-free": directCamera("free"); break;
      case "camera-release": releaseCamera(); break;
      case "cancel": cancelInteraction(); closeHud(); break;
      case "prompt-submit": void submitPrompt(value ?? ""); break;
      case "prompt-cancel": setPrompt(null); break;
      case "order": setOrderOpen(true); break;
      case "panel-close": if (confirmation) setOrderConfirm(null); else { setToolsOpen(false); setOrderOpen(false); } break;
      case "tools": setToolsOpen(true); break;
      case "enlarge": setEnlarged(current => !current); break;
      case "move-mode": setMoveMode(value as "walk" | "jump" | "drag"); setPendingMove(null); break;
      case "view": setViewChoice(value ?? ""); setToolsOpen(false); break;
      case "play-as": void post("/sheet/switch", { characterId: value }).then(() => refreshBattleMap()); break;
      case "point": setPointing(current => !current); break;
      case "draw": if (canDraw) { setDrawing(current => !current); setToolsOpen(false); } break;
      case "tool": if (canDirect) { setTool(value as BoardTool); setHeld(null); setTeleporting(null); setMeasureOrigin(null); } break;
      case "place-kind": setPlaceKind(value as AdhocTokenKind); break;
      case "place-name": if ((value?.length ?? 0) <= ADHOC_NAME_MAX) setPlaceName(value ?? ""); else setError(t("Use at most {max} characters.", { max: ADHOC_NAME_MAX })); break;
      case "measure-shape": setShape(value as TemplateShape); setMeasure(null); setMeasureOrigin(null); break;
      case "measure-size": setSizeFeet(Number(value)); setMeasure(null); setMeasureOrigin(null); break;
      case "measure-clear": setMeasure(null); setMeasureOrigin(null); break;
      case "measure-copy": void copyText((liveMeasure?.caught ?? []).map(entry => entry.enemyId).filter(Boolean).join(", ")); break;
      case "draw-kind": setDrawKind(value as DrawingKind); break;
      case "draw-tone": setDrawTone(value as DrawingTone); break;
      case "draw-ttl": setDrawTtl(current => !current); break;
      case "place-hidden": setPlaceHidden(current => !current); break;
      case "draw-erase": void eraseDrawings(); break;
      case "order-entry": setOrderEntry(value ?? ""); break;
      case "order-name": if ((value?.length ?? 0) <= ENTRY_NAME_MAX) setOrderName(value ?? ""); else setError(t("Use at most {max} characters.", { max: ENTRY_NAME_MAX })); break;
      case "order-score": { const score = Number(value); if (/^-?\d+$/.test(value ?? "") && Number.isInteger(score) && score >= MIN_INITIATIVE && score <= MAX_INITIATIVE) setOrderScore(score); else setError(t("Initiative must be {min} to {max}.", { min: MIN_INITIATIVE, max: MAX_INITIATIVE })); break; }
      case "order-up": case "order-down": if (selectedEntry) editOrder({ op: "move", id: selectedEntry.id, direction: action === "order-up" ? "up" : "down" }); break;
      case "order-delay": if (selectedEntry) editOrder({ op: "delay", id: selectedEntry.id }); break;
      case "order-take": if (selectedEntry?.kind === "pc") editOrder({ op: "goto", id: selectedEntry.id }); break;
      case "order-back": case "order-forward": editOrder({ op: "step", direction: action === "order-back" ? "back" : "forward" }); break;
      case "order-enemies-play": case "order-enemies-pass": editOrder({ op: "enemies", play: action === "order-enemies-play" }); break;
      case "order-companion": editOrder({ op: "companion" }); break;
      case "order-insert": if (orderName.trim()) editOrder({ op: "insert", name: orderName.trim(), initiative: orderScore }); break;
      case "order-remove": if (canDirect && selectedEntry) setOrderConfirm({ key: orderKey, title: t("Take {name} out?", { name: selectedEntry.name }), line: t("They get no more turns in this fight. The creature stays on the board."), body: { op: "remove", id: selectedEntry.id } }); break;
      case "order-reset": if (canDirect) setOrderConfirm({ key: orderKey, title: t("Reset initiative?"), line: t("Clear the order and have everyone roll again?"), body: { op: "reset" } }); break;
      case "confirm": if (canDirect && confirmation) { editOrder(confirmation.body); setOrderConfirm(null); } break;
    }
  }

  // Below the docked layout the board has no margin for the order to stand in,
  // so it takes a row above the board. An addon's own view keeps its list on
  // the frame: that view lays out its own board.
  const orderAbove = !docked && !addonViewport;
  const orderAboveBoard = orderAbove && !scene && encounter ? (
    <InitiativeRail above encounter={encounter} round={view.round} faceOf={faceOfEntry} onOpen={() => setOrderOpen(true)} />
  ) : null;
  // On a phone on its side that row would come off a board already short, so
  // the order shares a row that is there anyway: the tools, or for a player
  // the heading. The native battlefield draws neither, so it keeps its own.
  const orderInRow = shortWindow && !nativeBattlefieldActive;

  // The painted picture is one canvas, and a DOM node sits in one place: the
  // board on screen carries it (the open tabletop covers the panel). Both
  // boards drawing it let the tabletop take it and close with it, leaving
  // the panel's board bare.
  const gridWith = (picture: HTMLCanvasElement | null, expanded = false) => (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the board is a named group, the role its label needs to be read, and a pan and zoom surface whose keys (arrows, plus, minus, 0, Ctrl+Z) act on the board itself, so it is one Tab stop named for those keys
    <div
      ref={attachFrame}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the board takes Tab so its pan and zoom keys can reach it
      tabIndex={0}
      role="group"
      aria-label={aimKeysHint ? `${t("Board view")}. ${aimKeysHint}` : t("Board view. Scroll or pinch to zoom, drag or use the arrow keys to pan, plus and minus to zoom, 0 to fit.")}
      // A container, so the stage chrome sizes to the board it sits on (the
      // side panel, a phone, the enlarged dialog) and not to the window.
      // board-view (board.css) draws the ring that says the board has the
      // keyboard, for a click as much as for Tab (issue 90).
      className={cn("board-view @container relative overflow-hidden rounded-lg outline-none", addonViewport && "min-h-36")}
      data-addon-viewport={addonViewport ? "" : undefined}
      {...(addonViewport ? {} : cam.frameProps)}
      onKeyDown={(event) => {
        if (undoFeet !== null && (event.ctrlKey || event.metaKey) && !event.shiftKey && (event.key === "z" || event.key === "Z")) {
          event.preventDefault();
          void undoMove();
          return;
        }
        // While a square is asked for, the arrows walk it instead of the
        // view and Enter takes it: a card that moves someone does not go
        // without its square, so a keyboard has to reach one.
        if (areaAim.active && event.target === event.currentTarget && !event.ctrlKey && !event.metaKey && !event.altKey) {
          const next = arrowSquare(event.key, hover ?? myToken ?? { x: Math.floor(view.width / 2), y: Math.floor(view.height / 2) }, view);
          if (next) {
            event.preventDefault();
            setHover(next);
            setKeySquare(next);
            // Zoomed in, the view follows the square rather than losing it.
            if (!addonViewport && !cam.locked && cam.camera.zoom > 1) cam.centreOn(next);
            return;
          }
          if ((event.key === "Enter" || event.key === " ") && hover) {
            event.preventDefault();
            handleTile(hover.x, hover.y);
            return;
          }
        }
        if (!addonViewport) { cam.frameProps.onKeyDown(event); return; }
        if (event.target !== event.currentTarget || cam.locked || event.ctrlKey || event.metaKey || event.altKey) return;
        const action = ({ "+": "zoom-in", "=": "zoom-in", "-": "zoom-out", "0": "fit", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as Record<string, CameraControl>)[event.key];
        if (action) { event.preventDefault(); controlAddonCamera(action); }
      }}
      onPointerDownCapture={onFramePointerDownCapture}
      // The camera places everything in the frame, so the frame itself never
      // scrolls: focus on a control the frame cuts off (a dial sigil at the
      // edge, by Tab or a dialog handing focus back) scrolled it, and with
      // overflow hidden nothing scrolled it back, leaving every square off
      // from where the board drew it.
      onScroll={(event) => {
        const frame = event.currentTarget;
        if (frame.scrollTop || frame.scrollLeft) frame.scrollTo(0, 0);
      }}
      onPointerMove={(event) => {
        if (!addonViewport) { cam.frameProps.onPointerMove(event); onFramePointerMove(event); }
      }}
      onPointerUp={(event) => {
        if (!addonViewport) { cam.frameProps.onPointerUp(event); onFramePointerUp(event); }
      }}
      onPointerCancel={(event) => {
        if (!addonViewport) { cam.frameProps.onPointerCancel(event); onFramePointerCancel(); }
      }}
    >
      {/* The weather rests under a view that fills the frame; around a view
          the size of the board it still falls in the margins. */}
      {view.outdoors && !nativeBattlefieldActive ? <SkyLayer scene={sky} mode="board" className="rounded-lg" visible={visible && !addonViewport} /> : null}
      <div
        className={cn(!addonViewport && cam.eased && "sky-wash", addonViewport ? "absolute inset-0 isolate" : "relative", drawActive && "touch-none")}
        style={{
          transform: addonViewport ? undefined : `translate(${cam.camera.x}px, ${cam.camera.y}px) scale(${cam.camera.zoom})`,
          transformOrigin: "0 0",
          transition: !addonViewport && cam.eased ? "transform var(--dur-scene) var(--ease-drift)" : "none",
        }}
      >
        <div style={{ display: covered ? "none" : "contents" }}>
        <BattleMapGrid
          view={gridView}
          sheets={sheets}
          painted={picture}
          pits={pits}
          genre={genre}
          faces={faces}
          onTileClick={canDirect || canMove || pointing || areaAim.active ? handleTile : undefined}
          onTileHover={
            canMove || held || areaAim.active
              ? (x, y, tapped) => setHover(y === null ? null : { x, y, tapped })
              : undefined
          }
          onTokenClick={handleToken}
          onTokenHover={(tokenId) => {
            if (!plateHeldRef.current) {
              setPlateTokenId(tokenId);
              setPlatePinned(false);
            }
            if (targeting) {
              setAimHoverId(tokenId && aimTargets.some((entry) => entry.token.id === tokenId) ? tokenId : null);
            }
          }}
          everyTileClickable={everyTileClickable}
          // A player's walk asks its own second tap (handleTile); the DM's
          // pieces and an aimed area keep the grid's touch preview.
          tapPreview={canDirect || areaAim.active}
          overlay={overlay}
          fx={fx}
          onFxPlayed={onFxPlayed}
          onLabelClick={onOpenLabel}
        />
        <JumpArc leap={leap} width={view.width} height={view.height} />
        </div>
        {/* With the grid hidden, an empty board of the same shape keeps the
            size it gave the frame. */}
        {covered && !addonViewport ? (
          <svg viewBox={`0 0 ${view.width * TILE} ${view.height * TILE}`} className="h-auto w-full rounded-lg border border-stone-800" aria-hidden="true" />
        ) : null}
        {/* Session renderers own the visible viewport and camera; ordinary
            board views keep the grid's sizing and camera. Drawing uses the grid.
            While the enlarged tabletop is open the panel's own view is hidden:
            a frame that is only covered keeps drawing every frame. */}
        {addonView && (!drawActive || nativeBattlefieldActive) ? (
          <div className={cn("absolute inset-0 z-[15] rounded-lg bg-[#0d0b1c]", enlarged && !expanded && "hidden")}>
            <AddonBoardView
              key={boardViewKey(addonView)}
              campaignId={campaignId}
              genre={genre}
              view={gridView}
              boardView={addonView}
              nativeActive={!enlarged || expanded}
              canDirect={canDirect}
              onTile={handleTile}
              actionMenu={nativeActionMenu}
              battlefieldHud={battlefieldHud}
              onBoardControl={handleBoardControl}
              onCapabilities={!enlarged || expanded ? handleCapabilities : undefined}
              onDraw={points => { void saveDrawing(points); }}
              onAction={id => {
                if (id === "close") closeHud();
                else { const action = hudActions.find(entry => entry.id === id); if (action && !action.disabled) action.onPick(); }
              }}
              onToken={handleToken}
              onCancel={cancelInteraction}
              onHover={(x, y) => {
                if (canMove || held || areaAim.active) setHover(x === null || y === null ? null : { x, y });
              }}
              faceFor={(tokenId) => {
                const token = tokensById.get(tokenId);
                return token ? faceOfToken(token) : [];
              }}
              looks={looks}
              intents={intents}
              moveAim={moveAim}
              ruler={ruler}
              fx={fx}
              ping={ping}
              camera={addonViewport && canDirect ? null : camera}
              onAnchors={nativeHudActive ? undefined : (expanded ? anchorStores.enlarged : anchorStores.inline).set}
              onCameraState={(state, frame) => addonCameras.current.set(frame, state)}
              viewOptions={viewOptions[boardViewKey(addonView)]}
              onFailure={() => setViewChoice("")}
            />
          </div>
        ) : null}
        {tokenGhost ? (
          <div
            className="pointer-events-none absolute z-20 overflow-hidden rounded-full border-2 border-amber-300 bg-stone-950/70 shadow-glow-gold"
            style={{
              left: `${(tokenGhost.x / view.width) * 100}%`,
              top: `${(tokenGhost.y / view.height) * 100}%`,
              width: `${100 / view.width}%`,
              aspectRatio: "1 / 1",
              opacity: 0.7,
            }}
          >
            {/* The ghost wears the figure's face, like the figure does. */}
            <TokenFace
              candidates={faceOfRef(tokensById.get(tokenGhost.tokenId)?.refId ?? "")}
              name={tokensById.get(tokenGhost.tokenId)?.name ?? ""}
              className="size-full text-[10px]"
            />
          </div>
        ) : null}
        {drawActive && !nativeBattlefieldActive ? (
          <div
            className="absolute inset-0 z-10 cursor-crosshair"
            role="img"
            aria-label={t("Drawing surface")}
            data-no-pan=""
            onPointerDown={onDrawDown}
            onPointerMove={onDrawMove}
            onPointerUp={onDrawUp}
            onPointerCancel={onDrawCancel}
          />
        ) : null}
        {hudToken && !(addonView && nativeActionsSupported) ? (
          <Anchored store={anchorsOf(expanded)} tokenId={hudToken.id}>
            {(anchor) => (
              <TokenHud
                token={hudToken}
                boardWidth={view.width}
                boardHeight={view.height}
                footprint={view.tokenFootprint[hudToken.id] ?? 1}
                anchor={anchor}
                camera={addonViewport ? undefined : cam.camera}
                // Choosing a target or a teleport's tile, the dial keeps only
                // its hint and Close: its sigils hold their size at any zoom,
                // so zoomed out they lay over the very squares around the
                // figure that are being picked.
                actions={targeting || teleporting === hudToken.id ? [] : hudActions}
                hint={
                  targeting
                    ? targeting === "attack"
                      ? t("Tap the enemy you attack")
                      : t("Tap the enemy you cast at")
                    : teleporting === hudToken.id
                      ? t("Tap the tile it appears on")
                      : undefined
                }
                onClose={() => {
                  setHudTokenId(null);
                  setTargeting(null);
                  setAimHoverId(null);
                  setTeleporting(null);
                }}
              />
            )}
          </Anchored>
        ) : null}
        {/* What the enemies mean to do. Only while the board is quiet: an aim
            or an effect in flight already owns the same space. */}
        {!scene && !targeting && !hudToken && fx.length === 0 && !addonView ? (
          <IntentLayer
            intents={intents}
            tokens={view.tokens}
            footprints={view.tokenFootprint}
            boardWidth={view.width}
            boardHeight={view.height}
            round={view.round}
            picking={areaAim.active}
            faceOf={faceOfToken}
          />
        ) : null}
        {plateToken && !hudToken && !tokenGhost && !drawActive && !nativeHudActive ? (
          <Anchored store={anchorsOf(expanded)} tokenId={plateToken.id}>
            {(anchor) => (
              <TokenPlate
                key={plateToken.id}
                token={plateToken}
                boardWidth={view.width}
                boardHeight={view.height}
                footprint={view.tokenFootprint[plateToken.id] ?? 1}
                anchor={anchor}
                face={faceOfToken(plateToken)}
                health={view.tokenHealth[plateToken.id]}
                conditions={view.tokenConditions[plateToken.id]}
                mount={plateMount(plateToken)}
                edge={plateToken.kind === "enemy" ? view.edges?.[plateToken.refId] : undefined}
                pinned={platePinned}
                onClose={closePlate}
                foot={
                  offersTakeOut && !canDirect && plateToken.kind === "enemy"
                    ? [{ id: plateToken.refId, name: plateToken.name }, mountOfRider.get(plateToken.refId)].flatMap((creature) =>
                        creature ? (
                          <TakeOutButton
                            key={creature.id}
                            words
                            creature={creature}
                            takeOut={takeOut}
                            onTaken={closePlate}
                            className="w-full justify-start px-1.5 text-[11px] text-[#d8d3ea] hover:text-[#ffbe8f]"
                          />
                        ) : [],
                      )
                    : undefined
                }
              />
            )}
          </Anchored>
        ) : null}
      </div>
      {/* The chrome of the stage (BoardChrome.tsx), fixed to the frame so it
          stays put while the camera moves under it. */}
      {!nativeHudActive ? <>
      {!scene && encounter && tableTimer ? (
        // The GM's timer, top centre of the board: the turn's time left,
        // where every seat is already looking. The GM's own tracker rings
        // its bell, so the GM's board stays quiet.
        <div className="board-timer pointer-events-none absolute left-1/2 top-2 z-10 -translate-x-1/2 @md:top-3.5">
          <TableTimerBadge timer={tableTimer} encounter={encounter} quiet={canDirect} />
        </div>
      ) : null}
      {!scene && encounter && !orderAbove ? (
        <InitiativeRail
          namesOnly={addonViewport}
          encounter={encounter}
          round={view.round}
          faceOf={faceOfEntry}
          onOpen={() => setOrderOpen(true)}
        />
      ) : null}
      {!scene ? (
        <TurnHud
          actorName={view.currentTurnName}
          mine={myTurn}
          commanded={commanding}
          budget={turnBudget}
          speedLeftFeet={myTurn ? view.budgetLeft * TILE_FEET : null}
          ac={mySheet?.ac ?? null}
          // The maximum the engine heals to: exhaustion 4 halves it, an
          // Amulet of Health raises it (condition-logic.ts effectiveMaxHp).
          hp={mySheet ? { current: mySheet.currentHp, max: effectiveMaxHp(mySheet) } : null}
          // The order above the board names the turn already, and the enlarged
          // tabletop's title does not (its heading says the round), so it keeps
          // the heading.
          headed={!orderAbove || expanded}
          // Above the board the order is not in the margin the pips and the
          // plate step under, and only there does the GM's timer at the top
          // centre push the HUD down.
          crowded={!orderAbove}
          timed={orderAbove && Boolean(tableTimer)}
        />
      ) : null}
      {!scene && bannerKey ? (
        <TurnBanner key={bannerKey} text={commanding ? t("{name}: your orders", { name: view.currentTurnName }) : myTurn ? t("Your turn") : view.currentTurnName === ENEMY_TURN_NAME ? t("The enemy's turn") : view.currentTurnName} mine={myTurn} />
      ) : null}
      {fieldRoll ? <FieldDie label={fieldRoll.label} /> : null}
      <BoardMoveNotes notes={moveNotes.notes} />
      {targeting ? (
        <div className="board-foot-note absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2.5 rounded-[10px] border border-[rgba(224,112,58,0.5)] bg-[rgba(13,11,28,0.94)] px-3 py-1.5 shadow-elev-2">
          <span className="whitespace-nowrap font-display text-[10px] font-semibold uppercase tracking-[0.14em] text-[#ffbe8f]">
            {targeting === "attack" ? t("Attack") : t("Cast", { context: "board.targeting.cast" })} · {t("pick a target")}
          </span>
          <button
            type="button"
            onClick={() => {
              setTargeting(null);
              setAimHoverId(null);
            }}
            aria-label={t("Cancel aiming")}
            className="motion-press rounded-md border border-[rgba(107,99,148,0.5)] bg-[rgba(21,18,41,0.8)] px-2 py-0.5 text-[#aeaac6] hover:text-[#e9e6f4]"
          >
            {/* The size sits on a span: globals.css resets a button's own font. */}
            <span className="font-code text-[11px]">{t("esc")}</span>
          </button>
        </div>
      ) : null}
      {/* The corner: End turn and the camera buttons. One layer the size of
          the frame, so the buttons can ask how tall the board is and lie in
          a row along the bottom when a column would not fit (board.css). */}
      <div className="board-corner">
      {myTurn && !scene && !targeting ? (
        <div data-native-board-occluder className="board-endturn absolute bottom-2 right-11 z-10 flex items-center gap-2 @md:gap-1.5">
          {/* Beside End turn, as a tactics game offers the step back before
              the unit acts: only while the last walk can be taken back. */}
          {undoFeet !== null ? (
            <button
              type="button"
              onClick={() => void undoMove()}
              disabled={busy}
              aria-label={t("Undo move, {feet} feet", { feet: undoFeet })}
              title={t("Take back your last move and its {feet} feet (Ctrl+Z)", { feet: undoFeet })}
              className={cn(TURN_BUTTON, "motion-pop inline-flex items-center gap-1.5")}
            >
              <Undo2 className="size-3.5" aria-hidden="true" />
              <span className="board-undo-word hidden font-display text-[10px] font-semibold uppercase tracking-[0.16em] @md:block">{t("Undo move")}</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => void endTurn()}
            disabled={endingTurn || Boolean(turnHeld) || turnAnswering}
            aria-busy={turnHeld || turnAnswering ? true : undefined}
            title={t(TURN_END_RULE)}
            className={END_TURN_BUTTON}
          >
            {/* Its longest word and no less than 6.2em: "Terminar turno" breaks
                between its words, and the Chinese is not broken letter by letter. */}
            <span className="block w-min min-w-[6.2em] text-center font-display text-(length:--text-caps) font-semibold uppercase leading-[1.2] tracking-[0.04em] @md:w-auto @md:min-w-0 @md:text-xs @md:leading-4 @md:tracking-[0.12em]">{turnHeld ? t("Ending turn…") : t("End turn")}</span>
          </button>
          {turnHeld ? <TurnHoldNote held={turnHeld} mine className="board-endturn-note min-w-0 max-w-56 rounded px-2 py-1" /> : null}
          {turnAnswering && !turnHeld ? <TurnAnsweringNote className="board-endturn-note min-w-0 max-w-56 rounded px-2 py-1" /> : null}
        </div>
      ) : null}
      {/* Camera controls: corner buttons for everyone, the DM's pull and
          lock, and the escape hatch when a lock has held too long. */}
      <BoardCameraControls
        onZoomIn={addonViewport ? () => controlAddonCamera("zoom-in") : cam.zoomIn}
        onZoomOut={addonViewport ? () => controlAddonCamera("zoom-out") : cam.zoomOut}
        onFit={addonViewport ? () => controlAddonCamera("fit") : cam.reset}
        followTurn={!canDirect && !scene ? followTurn : null}
        onFollowTurn={() => setFollowTurn((current) => !current)}
        onDirect={canDirect ? directCamera : undefined}
      />
      </div>
      {cam.locked ? null : <BoardKeyStrip />}
      {/* What the canyon's ground means, on a board that has any (BoardMapKey.tsx).
          An addon's own view draws its board its own way, so it has no key here. */}
      {addonView ? null : <BoardMapKey terrain={gridView.terrain} gm={view.fullVision} theme={view.theme} genre={genre} skin={view.skin} raised={cam.locked} />}
      {cam.locked ? (
        <div className="board-foot-note absolute bottom-2 left-2 z-10 flex items-center gap-2 rounded-md border border-amber-800/60 bg-stone-950/90 px-2 py-1 text-[11px] text-amber-200 shadow-elev-1">
          <Lock className="size-3" />
          {t("The GM is steering the view")}
          {cam.canRelease ? (
            <button type="button" onClick={releaseCamera} className="ml-1 text-stone-300 underline">
              {t("look around anyway")}
            </button>
          ) : null}
        </div>
      ) : null}
      </> : null}
      <span className="sr-only" aria-live="polite">
        {areaAim.active && keySquare && hover === keySquare ? `(${keySquare.x}, ${keySquare.y})${areaAim.caught.length ? `: ${areaAim.caught.join(", ")}` : ""}` : ""}
      </span>
      <span className="sr-only" aria-live="polite">
        {!scene && view.currentTurnName ? (commanding ? t("{name}'s turn: your orders.", { name: view.currentTurnName }) : myTurn ? t("Your turn.") : view.currentTurnName === ENEMY_TURN_NAME ? t("The enemy's turn.") : t("{name}'s turn.", { name: view.currentTurnName })) : ""}
      </span>
    </div>
  );

  // What sits under the board wherever the board is drawn: the move modes,
  // what the board is waiting for (or why a move is refused), and the aim's
  // target chips. The enlarged tabletop drew the grid alone, so a player who
  // enlarged it lost the move picker and every hint (issue #189).
  const underBoard = nativeBattlefieldActive ? null : (
    <>
      {/* One row on the fight stage, the View switch and the hint beside
          the move modes (world.css); stacked everywhere else, as they were.
          The switch sits inside the row: as a row of its own it cost the
          board 40px of height on a laptop screen (browser 132 and 140). */}
      <div className="board-under-row space-y-2">
        <AddonViewSwitch
          views={offeredViews}
          value={addonView ? boardViewKey(addonView) : ""}
          onChange={setViewChoice}
          stored={viewOptions}
          onOption={setViewOption}
          pointer
        />
        {!canDirect && !areaAim.active && myToken ? <PetMoverPicker me={myToken.name} pets={pets} picked={movingPet?.tokenId ?? null} onPick={pickPet} /> : null}
        <BoardMoveHints
          moveMode={moveMode}
          moves={!canDirect && canMove && !areaAim.active ? moveView.moves : undefined}
          onMode={setMoveMode}
          areaHint={areaAim.hint}
          keysHint={aimKeysHint}
          caught={areaAim.caught}
        />
        <p className="board-hint text-[11px] leading-4 text-stone-500">
          {boardHintText(t, {
            canDirect,
            tool,
            teleporting: Boolean(teleporting),
            held: Boolean(held),
            liveOrigin: Boolean(liveOrigin),
            pointing,
            drawing,
            targeting: Boolean(targeting),
            canMove,
            moveAimed: Boolean(livePending),
            scene,
            budgetLeft: moveView.budgetLeft,
            hasToken: Boolean(view.myTokenId),
          })}
        </p>
      </div>
      {(canDirect ? view.movingParts : view.moving?.parts)?.length ? (
        <Suspense fallback={null}>
          <BoardPartsBar
            inReach={canDirect ? [] : (view.moving?.parts.filter((part) => part.use && part.reach) ?? [])}
            all={canDirect ? (view.movingParts ?? null) : null}
            busy={busy}
            onUse={(partId) => void workPart(partId, null)}
            onDeed={(partId, deed) => void workPart(partId, deed)}
          />
        </Suspense>
      ) : null}
      {error ? <p className="text-[11px] text-red-400">{error}</p> : null}
      {offersTakeOut ? <TakenOutStrip creatures={lastTaken && lastTaken.id !== passedId ? [lastTaken] : undefined} takeOut={takeOut} /> : null}
      {pairAsk ? (
        <TargetChips
          label={t("{rider} or {mount}?", { rider: pairAsk.token.name, mount: pairAsk.mount.name })}
          targets={[
            { token: pairAsk.token, face: faceOfToken(pairAsk.token), health: view.tokenHealth[pairAsk.token.id], feet: null, refId: pairAsk.token.refId },
            { token: pairAsk.token, face: faceOfRef(pairAsk.mount.id), health: view.tokenMounts?.[pairAsk.token.id]?.health, feet: null, refId: pairAsk.mount.id, name: pairAsk.mount.name },
          ]}
          onPick={(tokenId, refId) => {
            if (!dialAsk) {
              handleToken(tokenId, true, refId);
              return;
            }
            const mount = refId === pairAsk.mount.id ? pairAsk.mount : null;
            answerDial({ ...dialAsk, ...(mount ? { refId: mount.id, name: mount.name } : {}) }, mount ?? pairAsk.token);
            setDialAsk(null);
          }}
        />
      ) : targeting ? (
        <TargetChips
          targets={aimTargets.map((entry) => ({
            token: entry.token,
            face: entry.refId ? faceOfRef(entry.refId) : faceOfToken(entry.token),
            // The token's health word is its rider's; the mount has its own.
            health: entry.refId ? view.tokenMounts?.[entry.token.id]?.health : view.tokenHealth[entry.token.id],
            feet: entry.feet,
            ...(entry.refId ? { refId: entry.refId, name: entry.name } : {}),
          }))}
          onPick={(tokenId, refId) => handleToken(tokenId, true, refId)}
          onHover={setAimHoverId}
        />
      ) : null}
    </>
  );

  // A player's own tools, in the inline header and the enlarged tabletop's
  // head alike: pointing at a tile and drawing on the board. The DM has the
  // tool rail instead.
  const playerTools = canDirect ? null : (
    <>
      <button
        type="button"
        onClick={() => setPointing((current) => !current)}
        title={t("Point at a tile")}
        aria-pressed={pointing}
        className={`tap-reach rounded p-1 ${
          pointing ? "bg-amber-950/60 text-amber-300" : "text-stone-400 hover:bg-stone-900"
        }`}
      >
        <MapPin className="size-4" />
      </button>
      {canDraw ? (
        <button
          type="button"
          onClick={() => setDrawing((current) => !current)}
          title={t("Draw on the board")}
          aria-pressed={drawing}
          className={`tap-reach rounded p-1 ${
            drawing ? "bg-amber-950/60 text-amber-300" : "text-stone-400 hover:bg-stone-900"
          }`}
        >
          <Pencil className="size-4" />
        </button>
      ) : null}
    </>
  );

  return (


    // board-panel: where the panel is given a fixed window (the fight stage,
    // the shared screen, the side panel and the phone) its header and footer
    // stay put and the board takes what is left (world.css, issue 87).
    <div className={cn("board-panel space-y-2", curtain && !canDirect && "relative")}>
      {shareDialog}
      {/* board-head: on the fight stage the heading is read off the frame
          (the order rail names the round, the turn HUD names whose turn) and
          the tools ride on the board, so the row is the board's (world.css). */}
      {!nativeBattlefieldActive ? <div className="board-head flex items-center justify-between">
        <h3 className="board-head-title flex items-center gap-1.5 text-sm font-medium text-stone-200">
          {scene ? (
            <>
              <Footprints className="size-4 text-amber-400" />
              {t("Exploring")}
            </>
          ) : (
            <>
              <Swords className="size-4 text-red-400" />
              {t("Round {round}", { round: view.round })}
              {view.currentTurnName ? (
                <span className="text-xs font-normal text-stone-400">
                  {turnWords(t, view.currentTurnName)}
                </span>
              ) : null}
            </>
          )}
        </h3>
        {orderInRow && !canDirect ? orderAboveBoard : null}
        <div className="board-head-tools tap-row flex items-center gap-1">
          {playerTools}
          {canShareMap(view) ? (
            <button
              type="button"
              onClick={() => void shareMap()}
              disabled={mapShareBusy}
              className="tap-reach rounded p-1 text-stone-400 hover:bg-stone-900 hover:text-stone-200 disabled:opacity-50"
              aria-label={t("Share the map as a picture")}
              title={t("Share the map as a picture")}
            >
              {mapShareBusy ? <Loader2 className="size-4 animate-spin" /> : <Share2 className="size-4" />}
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setEnlarged(true)}

            className="tap-reach rounded p-1 text-stone-400 hover:bg-stone-900 hover:text-stone-200"
            aria-label={t("Enlarge battle map")}
          >
            <Maximize2 className="size-4" />
          </button>
        </div>
      </div> : null}
      {canDirect && !nativeBattlefieldActive ? (
        <div className="flex items-center gap-2">
          {orderInRow ? orderAboveBoard : null}
          <div className="min-w-0 flex-1">
            <BoardToolRail
              tool={tool}
              onTool={(next) => {
                setTool(next);
                setHeld(null);
                setTeleporting(null);
                setMeasureOrigin(null);
              }}
              disabled={busy}
            />
          </div>
        </div>
      ) : null}
      {orderInRow ? null : orderAboveBoard}
      {gridWith(enlarged ? null : painted)}
      {handDock ? <div ref={handDock} className="board-hand-dock" /> : null}
      {canDirect && tool === "place" && !nativeBattlefieldActive ? (
        <PlaceTokenForm
          kind={placeKind}
          name={placeName}
          hidden={placeHidden}
          onKind={setPlaceKind}
          onName={setPlaceName}
          onHidden={setPlaceHidden}
        />
      ) : null}
      {drawActive && !nativeBattlefieldActive ? (
        <div data-pill-group="" className="flex flex-wrap items-center gap-1">
          {DRAWING_KINDS.map((kind) => (
            <button data-on={drawKind === kind ? "" : undefined}
              key={kind}
              type="button"
              aria-pressed={drawKind === kind}
              onClick={() => setDrawKind(kind)}
              className={cn(
                "rounded-md border px-2 py-0.5 text-[11px] capitalize",
                drawKind === kind ? "border-amber-700 bg-amber-950/50 text-amber-100" : "border-stone-700 text-stone-400",
              )}
            >
              {({ "stroke": t("Freehand"), "arrow": t("Arrow"), "rect": t("Rectangle"), "ellipse": t("Ellipse") } as Record<string, string>)[kind] ?? String(kind)}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-stone-800" />
          {DRAWING_TONES.map((tone) => (
            <button
              key={tone}
              type="button"
              aria-label={t("{tone} ink", { tone: ({ "gold": t("gold"), "ember": t("ember"), "sky": t("sky"), "moss": t("moss"), "bone": t("bone") } as Record<string, string>)[tone] ?? String(tone) })}
              aria-pressed={drawTone === tone}
              onClick={() => setDrawTone(tone)}
              className={cn(
                "size-5 rounded-full border-2",
                drawTone === tone ? "border-stone-100" : "border-transparent",
              )}
              style={{ background: DRAWING_TONE[tone] }}
            />
          ))}
          <label className="ml-1 flex items-center gap-1 text-[11px] text-stone-500">
            <input type="checkbox" checked={drawTtl} onChange={(event) => setDrawTtl(event.target.checked)} />
            {t("fades next round")}
          </label>
          <button
            type="button"
            onClick={() => void eraseDrawings()}
            className="ml-auto flex items-center gap-1 rounded-md border border-stone-700 px-2 py-0.5 text-[11px] text-stone-400 hover:text-red-300"
            title={canDirect ? t("Clear all marks") : t("Erase my marks")}
          >
            <Eraser className="size-3" />
            {canDirect ? t("Clear", { context: "board.clearShort" }) : t("Erase mine")}
          </button>
        </div>
      ) : null}
      {canDirect && tool === "measure" && !nativeBattlefieldActive ? (
        <MeasureControls
          shape={shape}
          sizeFeet={sizeFeet}
          caught={liveMeasure?.caught ?? []}
          onShape={setShape}
          onSize={setSizeFeet}
          onClear={() => {
            setMeasure(null);
            setMeasureOrigin(null);
          }}
        />
      ) : null}
      {underBoard}
      {!nativeBattlefieldActive ? <BoardOrderStrip encounter={encounter} faceOf={faceOfEntry} /> : null}

      <PromptDialog
        open={Boolean(prompt && promptToken) && !nativeHudActive}
        title={
          prompt?.kind === "damage"
            ? t("Damage {name}", { name: prompt.name ?? promptToken?.name ?? "" })
            : prompt?.kind === "heal"
              ? t("Heal {name}", { name: promptToken?.name ?? "" })
              : t("Condition on {name}", { name: prompt?.name ?? promptToken?.name ?? "" })
        }
        label={prompt?.kind === "condition" ? t("Condition") : t("Hit points")}
        placeholder={prompt?.kind === "condition" ? t("prone") : "8"}
        submitLabel={prompt?.kind === "damage" ? t("Deal it") : prompt?.kind === "heal" ? t("Heal") : t("Apply")}
        onSubmit={submitPrompt}
        onOpenChange={(open) => {
          if (!open) {
            setPrompt(null);
          }
        }}
      />
      <BoardOrderDialog
        open={orderOpen && !nativeBattlefieldActive}
        onOpenChange={setOrderOpen}
        campaignId={campaignId}
        encounter={encounter}
        round={view.round}
        canDirect={canDirect}
        faceOf={faceOfEntry}
      />
      <Dialog.Root open={enlarged} onOpenChange={setEnlarged}>
        <Dialog.Portal>
          <Dialog.Overlay className="cine-tabletop-veil fixed inset-0 z-40" />
          {/* The tabletop ("ODM World Concepts" 3c): the board framed in gold
              on a starfield table, the turn order down the right. */}
          <Dialog.Content {...returnFocus} className="cine-tabletop theme-overlay fixed inset-0 z-50 flex flex-col outline-none">
            <ThemeOrnaments surface="overlay" />
            <div className={nativeBattlefieldActive ? "sr-only" : "cine-tabletop-head"}>
              <Dialog.Title className="cine-tabletop-title">
                {scene ? t("The ground here") : t("Battle map, round {round}", { round: view.round })}
              </Dialog.Title>
              {!nativeBattlefieldActive ? <div className="flex min-w-0 items-center gap-2">
                {/* The dialog covers the Party panel, so a player fielding
                    several characters picks who they play here (issue #189).
                    On a narrow phone the strip scrolls rather than pushing
                    the close off the edge: it is the only way back. */}
                <div className="tap-row flex min-w-0 items-center gap-2 overflow-x-auto">
                  {orderInRow ? orderAboveBoard : null}
                  <PlayAsStrip
                    campaignId={campaignId}
                    sheets={sheets}
                    meUserId={meUserId}
                    activeSheetId={activeSheetId}
                    multiCharacter={multiCharacter}
                  />
                  {playerTools}
                </div>
                <Dialog.Close className="cine-tabletop-close shrink-0" aria-label={t("Close the board")}>
                  <X className="size-4" />
                </Dialog.Close>
              </div> : null}
            </div>

            <div className="cine-tabletop-body">
              {chronicle}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {orderInRow ? null : orderAboveBoard}
                <div className="cine-board-frame">{gridWith(enlarged ? painted : null, true)}</div>
                {underBoard}
              </div>
              {!scene && !nativeBattlefieldActive ? <TabletopOrder encounter={encounter} faceOf={faceOfEntry} /> : null}
            </div>

            {/* The enlarged board is the same board: the standby covers it too. */}
            {curtain && !canDirect ? <TableStandby /> : null}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {curtain && !canDirect ? <TableStandby /> : null}
    </div>
  );
}
