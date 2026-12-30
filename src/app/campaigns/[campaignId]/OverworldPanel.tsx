"use client";

import { Loader2, Minus, Plus, Share2 } from "lucide-react";
import { useShare } from "@/components/share/useShare";
import { useShareCampaign } from "@/components/share/share-context";
import { mapCard } from "@/lib/share/specs-logic";
import { OPEN_REALM_MAP_EVENT } from "@/lib/worldforge/party-atlas";
import { useUndoRing } from "@/lib/use-undo-ring";
import { terrainDiffStrokes } from "@/lib/overworld/undo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT, useTp } from "@/lib/locale";
import { PlaceHiddenSwitch, RegionLensToggle } from "@/app/campaigns/[campaignId]/RegionLens";
import { SectionHead } from "@/components/ui/SectionHead";
import { KitButton, PanelError } from "./PanelKit";
import { skinForGenre, type XY } from "@/lib/overworld/logic";
import { MAX_STROKES, type OverworldBrush } from "@/lib/overworld/paint";
import {
  featureAt,
  type LabelSize,
  type OverworldSize,
  type PathKind,
} from "@/lib/overworld/features";
import { kingdomAt, NO_KINGDOM, type Kingdom } from "@/lib/overworld/kingdoms";
import { KingdomKey, KingdomTools } from "@/app/campaigns/[campaignId]/KingdomTools";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { PromptDialog } from "@/components/ui/PromptDialog";
import { Switch } from "@/components/ui/Switch";
import { OverworldAuthoring } from "@/app/campaigns/[campaignId]/OverworldAuthoring";
import {
  askCopy,
  FileTools,
  importAzgaarFiles,
  LabelTools,
  LineTools,
  ModeBar,
  PaintTools,
  TileLegend,
  type OverworldAsk,
  type OverworldMode,
} from "@/app/campaigns/[campaignId]/OverworldTools";
import {
  drawOverworld,
  saveOverworldPng,
  OVERWORLD_TILE as TILE,
  type DrawnExit,
  type OverworldData,
} from "@/app/campaigns/[campaignId]/overworldDraw";
import { regionPlaceAt, regionPlaces } from "@/app/campaigns/[campaignId]/regionPlaces";
import { PlacePartOfDialog } from "@/app/campaigns/[campaignId]/PlacePartOfDialog";
import { PlaceRealmDialog } from "@/app/campaigns/[campaignId]/PlaceRealmDialog";
import { nameWithin, placeRows, placeTree, SHOW_PLACE_EVENT, type ShowPlaceDetail } from "@/lib/overworld/places";
import { GameIcon } from "@/components/ui/GameIcon";
import { useOverworldView } from "@/app/campaigns/[campaignId]/useOverworldView";
import { RealmBar, RealmExits } from "@/app/campaigns/[campaignId]/RealmBar";
import { RealmSettings } from "@/app/campaigns/[campaignId]/RealmSettings";
import { exitLabel, realmLabel } from "@/app/campaigns/[campaignId]/realmWords";
import { exitAt, exitMarks, spansRealms } from "@/lib/realms/realm-screen-logic";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { SharedMapNotices, useSharedRecord } from "@/app/workshop/coauthors/SharedRecord";
import { factionColour, PLACE_STATE_ICONS, placeStateLabel } from "@/app/campaigns/[campaignId]/PlaceStateChip";
import { usePlaceStates } from "@/app/campaigns/[campaignId]/usePlaceStates";
import type { DrawnPlaceState } from "@/app/campaigns/[campaignId]/placeStateDraw";

// The overworld region map: seeded terrain canvas (or a picture in its
// place), known locations as anchors with routes from the connections
// graph, roads, rivers and borders, labels, a pulsing party marker, and
// lead-placed pins. Pan with drag, zoom with the wheel or a pinch.
//
// Whoever steers the story also authors it: pins, the party marker, dragging
// a place to where it belongs, renaming it, painting the ground, drawing
// lines and words over it, and the dials the terrain is rolled under
// (OverworldAuthoring). Everything else is read-only.
//
// Pointing at a dot, or tapping it, names it whatever else is in the way and
// says what is inside it (issue 548): a name with no room beside its dot
// waits for that, or for a zoom that spreads the dots apart.
//
// Whoever steers the story files a tapped place under a bigger one, or
// lifts one of its parts back out, from the row under the map: the same
// "Where is it?" picker as the area list's menu, here because the region is
// where a GM looks for it, and the workshop's region has no area list. At a
// table everyone can also open a tapped place's own map in the area panel
// below (SHOW_PLACE_EVENT).
//
// A table that spans several realms (issue 1352) shows one realm's map at a
// time: where the party is unless someone picks another (RealmBar), with the
// ways to other realms marked at their places' edges. A single-realm table
// sees none of that.

type Stranded = Array<{ id: string; name: string }>;
// A place dragged here that took its bound Atlas pin along (WorldForge's
// Atlas, src/lib/db/atlas-region.ts followAnchor): the pins that moved, and
// where the place stood, so the move can be undone.
type PinsFollowed = { locationId: string; name: string; pins: string[]; before: XY | null };

// OPEN_REALM_MAP_EVENT asks the region map to show one realm (issue 1352):
// the party's Atlas and the GM's pin card send it with { campaignId,
// realmId } ("" is the home realm).

// How close to a dot a pointer has to be to mean it, in CSS pixels: a mouse
// is precise, a finger is not.
const REACH = { mouse: 12, touch: 22 };

type OverworldPanelProps = Parameters<typeof RegionMap>[0];

// The story's seat may look at the map as a player receives it ("View as a
// player", RegionLens.tsx): the same map, read through the players'
// projection, with no authoring tools.
export function OverworldPanel(props: OverworldPanelProps) {
  const offers = hostOffers(useCapabilities(), "playerView");
  const [asPlayer, setAsPlayer] = useState(false);
  if (!props.steersStory || !offers || props.viewAs) {
    return <RegionMap {...props} />;
  }
  return (
    <div className="space-y-2">
      <RegionLensToggle on={asPlayer} onChange={setAsPlayer} />
      {asPlayer ? <RegionMap key="player" {...props} steersStory={false} viewAs="player" /> : <RegionMap key="story" {...props} />}
    </div>
  );
}

function RegionMap({
  campaignId,
  genre,
  steersStory,
  visible = true,
  placesKey = "",
  workshop = false,
  realmsKey = 0,
  regionVersions,
  viewAs,
  livingVersion = 0,
}: {
  campaignId: string;
  // "View as a player" (RegionLens.tsx): the map as a player receives it,
  // read through the same projection (the overworld route's ?as=player).
  viewAs?: "player";
  genre: string;
  steersStory: boolean;
  // A workshop's region map has no party on it (issue 553): where the party
  // stands is play, which an import leaves behind.
  workshop?: boolean;
  // On a phone the side panel stays mounted behind the chat; the pulse loop
  // rests while it is off screen and picks up again when it is shown.
  visible?: boolean;
  // Changes when the table's places do (an arrival, a rename, a part filed
  // under its place), so a map left open during play follows the story.
  placesKey?: string;
  // Bumped when the realms or crossings change, and per realm when someone
  // changes that realm's map (issue 1352), so this seat reads it again.
  realmsKey?: number;
  regionVersions?: Record<string, number>;
  // Bumped on places_updated (the living world): what has happened to the
  // places on this map is read again.
  livingVersion?: number;
}) {
  const t = useT();
  const tp = useTp();
  const { share, dialog: shareDialog } = useShare();
  const shareWhere = useShareCampaign();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<OverworldData | null>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<OverworldMode>("look");
  const [brush, setBrush] = useState<OverworldBrush>("plains");
  const [brushRadius, setBrushRadius] = useState(1);
  // The kingdom the brush claims land for (KingdomTools.tsx); its own brush
  // size, since a border is drawn wider than a coast is mended.
  const [chosenKingdom, setChosenKingdom] = useState(NO_KINGDOM);
  const [kingdomRadius, setKingdomRadius] = useState(3);
  // Named after the paint, not after the failure: these are places the DM
  // just put under water or under a peak. The server reports them and moves
  // nothing, because a lighthouse on a reef is a decision.
  const [stranded, setStranded] = useState<Stranded>([]);
  const [held, setHeld] = useState<string | null>(null);
  const [asking, setAsking] = useState<OverworldAsk | null>(null);
  // The pin dialog's "Only I see it" (overworld.ts OverworldPin hidden).
  const [pinHidden, setPinHidden] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  // A line being drawn: its kind, its points so far, and the name it will
  // carry when finished.
  const [pathKind, setPathKind] = useState<PathKind>("road");
  const [pending, setPending] = useState<XY[]>([]);
  const [pathLabel, setPathLabel] = useState("");
  const [labelSize, setLabelSize] = useState<LabelSize>("small");
  // The backdrop image, keyed by the path it was loaded from, so a picture
  // taken away or replaced never draws for a frame under the wrong path.
  const [backdrop, setBackdrop] = useState<{ path: string; image: HTMLImageElement } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState("");
  const [error, setError] = useState("");
  const [followed, setFollowed] = useState<PinsFollowed | null>(null);
  // The realm on screen when someone picked one, or null to follow the party
  // (issue 1352); and the way to another realm last chosen on the map.
  const [realmView, setRealmView] = useState<string | null>(null);
  const [chosenExit, setChosenExit] = useState<string | null>(null);
  const offersRealms = hostOffers(useCapabilities(), "realms");
  // An older host drops a pin's hidden flag unread, so it is not offered.
  const capabilities = useCapabilities();
  const offersHiddenPins = hostOffers(capabilities, "mapSecrets");
  const offersPlayerView = hostOffers(capabilities, "playerView");
  const offersPlaceMove = hostOffers(capabilities, "placeRealmMove");
  const offersKingdoms = hostOffers(capabilities, "kingdoms");
  const offersRulers = hostOffers(capabilities, "kingdomRulers");
  // The place "Move to another realm" was opened for (issue 1536), held whole:
  // once it has moved it is no longer among this map's places, and the dialog
  // stays open on what it did, with its Undo.
  const [movingPlace, setMovingPlace] = useState<{ id: string; name: string; realmId: string } | null>(null);
  // The dot under a mouse, and the one last tapped or clicked.
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  // A press in look mode, to tell a tap from the start of a pan.
  const pressRef = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const pulseRef = useRef(0);
  const sizeRef = useRef("");
  // Device pixels per CSS pixel: the canvas is drawn at the screen's own
  // density so names stay crisp on a phone.
  const densityRef = useRef(1);
  const { view, fit, down, move, up, zoomBy } = useOverworldView(canvasRef, !loading);
  // A paint drag in flight: the tiles it has touched, sent as one request
  // on release (docs/vtt-parity-implementation-plan.md section 10.5).
  const strokeRef = useRef<{ tiles: Map<string, XY>; sea: boolean } | null>(null);
  const [strokeCount, setStrokeCount] = useState(0);
  // Painted terrain before each paint, so undo can put it back as strokes.
  // Each realm's map keeps its own ring: an undo after switching realms must
  // never paint one land's old ground over another's.
  const shownRealm = data?.realm?.id;
  const paintUndo = useUndoRing<string>(`${campaignId}:overworld:${shownRealm ?? ""}`, {
    hotkeys: mode === "paint",
    replace: async (previous) => {
      if (!data) {
        return null;
      }
      const strokes = terrainDiffStrokes(data.map.terrain, previous, data.map.width);
      // A wide brush covers more tiles than one request may carry, and an
      // undo names each tile: sent whole, a big stroke's undo was refused.
      let terrain = previous;
      for (let from = 0; from < strokes.length; from += MAX_STROKES) {
        const payload = await patch({ strokes: strokes.slice(from, from + MAX_STROKES) });
        if (!payload) {
          return null;
        }
        terrain = payload.map.terrain;
      }
      return terrain;
    },
  });
  // The kingdoms' land has a ring of its own, put back whole.
  const kingdomUndo = useUndoRing<string>(`${campaignId}:kingdoms:${shownRealm ?? ""}`, {
    hotkeys: mode === "kingdom",
    replace: async (previous) => (await patch({ kingdomGrid: previous }))?.map.kingdoms?.grid ?? null,
  });

  // Loaded on open, and again whenever the table's places change under it;
  // a reload after the first keeps the map on screen rather than flashing
  // the skeleton. Every load and every save takes a number, and only the
  // newest one's answer is shown: a reload still in flight when a paint is
  // saved must not land after it with the ground as it was.
  const answerRef = useRef(0);
  const regionVersion = regionVersions?.[realmView ?? shownRealm ?? ""] ?? 0;
  // In a shared workshop the realm's map is held whole while its author tools
  // are on screen: whose turn it is, and an edit over another author's newer
  // save refused, after which the map is read again (SharedRecord.tsx).
  // Nothing at a play table.
  const shared = useSharedRecord("region", data ? (shownRealm ?? "home") : null, workshop && steersStory && Boolean(data));
  const [reread, setReread] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const asked = ++answerRef.current;
    const params = new URLSearchParams();
    if (realmView !== null) params.set("realm", realmView);
    if (viewAs) params.set("as", viewAs);
    const query = params.toString() ? `?${params.toString()}` : "";
    fetch(`/api/campaigns/${campaignId}/overworld${query}`)
      .then((response) => {
        // A realm taken away, or hidden from players again, while it was on
        // screen: back to wherever the party is.
        if (!response.ok && realmView !== null && !cancelled) {
          setRealmView(null);
        }
        return response.ok ? response.json() : null;
      })
      .then((payload) => {
        if (!cancelled && payload && asked === answerRef.current) {
          setData(payload);
        }
      })
      .catch(() => {
        // transient; the next open retries
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [campaignId, placesKey, realmView, realmsKey, regionVersion, viewAs, reread]);

  // A pin on the Atlas that stands for a realm opens that realm's map here,
  // and brings the map into view.
  useEffect(() => {
    const open = (event: Event) => {
      const detail = (event as CustomEvent<{ campaignId?: string; realmId?: string }>).detail;
      if (!detail || detail.campaignId !== campaignId || typeof detail.realmId !== "string") {
        return;
      }
      setRealmView(detail.realmId);
      setChosenExit(null);
      containerRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    };
    window.addEventListener(OPEN_REALM_MAP_EVENT, open);
    return () => window.removeEventListener(OPEN_REALM_MAP_EVENT, open);
  }, [campaignId]);

  const places = useMemo(() => (data ? regionPlaces(data.locations) : []), [data]);
  // What has happened to the places of this map, as this seat may know it:
  // drawn round their dots, and listed in words under the map. A workshop's
  // map is prep, with nothing happening to it yet.
  const placeStates = usePlaceStates(campaignId, livingVersion);
  const drawnStates = useMemo(() => {
    const out: Record<string, DrawnPlaceState> = {};
    for (const place of workshop ? [] : (placeStates?.places ?? [])) {
      if (place.state) {
        out[place.locationId] = { kind: place.state.kind, colour: factionColour(place.state), secret: !place.state.heard };
      }
    }
    return out;
  }, [placeStates, workshop]);
  const placeKey = useMemo(() => {
    const here = new Set((data?.locations ?? []).map((location) => location.id));
    return (workshop ? [] : (placeStates?.places ?? [])).flatMap((place) => (place.state && here.has(place.locationId) ? [{ place, state: place.state }] : []));
  }, [data, placeStates, workshop]);
  // The places nested as the area list shows them, for the "Where is it?"
  // picker, and the place it was opened for (held by id, so a reload under
  // it does not change which place it files).
  const tree = useMemo(() => placeTree(data?.locations ?? []), [data]);
  const rows = useMemo(() => placeRows(data?.locations ?? [], tree), [data, tree]);
  const [filingId, setFilingId] = useState<string | null>(null);
  const filingPlace = data?.locations.find((location) => location.id === filingId) ?? null;
  const multiRealm = offersRealms && spansRealms(data?.realms);
  // The ways off this map, each a marker by its place (issue 1352).
  const exits = useMemo<DrawnExit[]>(() => {
    if (!offersRealms || !data?.exits?.length) {
      return [];
    }
    const byId = new Map(data.exits.map((exit) => [exit.id, exit]));
    return exitMarks(data.exits, places, { width: data.map.width, height: data.map.height }).map((mark) => {
      const exit = byId.get(mark.id)!;
      return { ...mark, kind: exit.kind, label: exitLabel(t, exit) };
    });
  }, [data, offersRealms, places, t]);

  const backdropPath = data?.map.backdropPath ?? "";
  useEffect(() => {
    if (!backdropPath) {
      return;
    }
    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (!cancelled) {
        setBackdrop({ path: backdropPath, image });
      }
    };
    image.src = backdropPath;
    return () => {
      cancelled = true;
    };
  }, [backdropPath]);
  const backdropImage = backdrop && backdrop.path === backdropPath ? backdrop.image : null;

  // Draw loop: static except the party-marker pulse, so a lightweight
  // interval redraw keeps it alive without a full animation frame chain.
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || !data) {
      return;
    }
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    const density = densityRef.current;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.scale(density, density);
    context.translate(view.x, view.y);
    context.scale(view.zoom, view.zoom);
    const names = drawOverworld(context, data, {
      genre,
      pulse: pulseRef.current,
      selectedLocationId: held,
      backdrop: backdropImage,
      pending: pending.length ? { kind: pathKind, points: pending } : null,
      zoom: view.zoom,
      hoveredLocationId: hovered,
      focusedLocationId: focused,
      exits,
      chosenExitId: chosenExit,
      placeStates: drawnStates,
      visible: {
        x: -view.x / view.zoom,
        y: -view.y / view.zoom,
        width: canvas.clientWidth / view.zoom,
        height: canvas.clientHeight / view.zoom,
      },
    });
    context.restore();
    // For the browser checks: how many places have their name on the map,
    // and the view, so a check can find a dot on screen.
    canvas.dataset.namesShown = String(names.shown.length);
    canvas.dataset.namesHidden = String(names.hidden.length);
    canvas.dataset.places = String(places.length);
    canvas.dataset.view = `${view.x},${view.y},${view.zoom}`;
  }, [backdropImage, chosenExit, data, drawnStates, exits, focused, genre, held, hovered, pathKind, pending, places.length, view]);

  useEffect(() => {
    draw();
    if (!visible) {
      return;
    }
    // The pulse is a real animation, so it needs a loop while the map is on
    // screen; it pauses (rather than redrawing on change) while the panel is
    // hidden or the tab is in the background.
    let interval = 0;
    const start = () => {
      if (interval || document.hidden) {
        return;
      }
      interval = window.setInterval(() => {
        pulseRef.current += 1;
        draw();
      }, 90);
    };
    const stop = () => {
      window.clearInterval(interval);
      interval = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [draw, visible]);

  // The latest draw, for the resize below, which must not re-run (and
  // reallocate the canvas) every time a pan or a pointer changes the frame.
  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
  }, [draw]);

  // Size the canvas to its container; fit the map on first data and again
  // whenever the map changed size underneath the view.
  const mapWidth = data?.map.width ?? 0;
  const mapHeight = data?.map.height ?? 0;
  // Where the first view looks: the ground the places stand on, with room
  // round it (issue 548), since a new region's places sit in a corner of a
  // map that is mostly still unexplored. The whole map when there are none.
  const focus = useMemo(() => {
    if (!places.length || !mapWidth || !mapHeight) {
      return null;
    }
    const xs = places.map((place) => place.anchor.x);
    const ys = places.map((place) => place.anchor.y);
    const margin = 6;
    const width = Math.max(28, Math.max(...xs) - Math.min(...xs) + margin * 2);
    const height = Math.max(21, Math.max(...ys) - Math.min(...ys) + margin * 2);
    const centreX = (Math.max(...xs) + Math.min(...xs) + 1) / 2;
    const centreY = (Math.max(...ys) + Math.min(...ys) + 1) / 2;
    return {
      x: (centreX - width / 2) * TILE,
      y: (centreY - height / 2) * TILE,
      width: Math.min(width, mapWidth) * TILE,
      height: Math.min(height, mapHeight) * TILE,
    };
  }, [mapHeight, mapWidth, places]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || !mapWidth || !mapHeight) {
      return;
    }
    const resize = () => {
      const width = container.clientWidth;
      const height = Math.max(320, Math.round(width * 0.72));
      const density = Math.min(3, Math.max(1, window.devicePixelRatio || 1));
      densityRef.current = density;
      canvas.style.height = `${height}px`;
      const deviceWidth = Math.round(width * density);
      const deviceHeight = Math.round(height * density);
      if (canvas.width !== deviceWidth || canvas.height !== deviceHeight) {
        canvas.width = deviceWidth;
        canvas.height = deviceHeight;
      }
      // Another realm is another map: it is framed afresh, as a resize is.
      const key = `${shownRealm ?? ""}:${mapWidth}x${mapHeight}`;
      const changed = sizeRef.current !== "" && sizeRef.current !== key;
      sizeRef.current = key;
      fit(canvas, mapWidth * TILE, mapHeight * TILE, changed, focus);
      drawRef.current();
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    return () => observer.disconnect();
    // `loading` because the canvas only exists once it is over.
  }, [fit, focus, loading, mapHeight, mapWidth, shownRealm]);

  // Returns the payload as well as storing it, because a paint answers with
  // more than the new map: it names the places it left in the sea.
  async function patch(body: Record<string, unknown>) {
    // Read-only while another author holds this map.
    if (shared.locked) return null;
    setError("");
    const asked = ++answerRef.current;
    const response = await fetch(`/api/campaigns/${campaignId}/overworld`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      // The realm on screen, so a paint never lands on the map of a realm the
      // party moved to while it was being made. A host from before realms
      // named none and is sent none.
      body: JSON.stringify({ ...(shownRealm === undefined ? body : { realmId: shownRealm, ...body }), ...shared.baseFields() }),
    });
    if (await shared.clashed(response, true)) {
      setReread((current) => current + 1);
      return null;
    }
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      setError((payload as { error?: string }).error ?? t("That did not work.", { context: "overworld.error.fallback" }));
      return null;
    }
    if (asked === answerRef.current) {
      setData(payload);
    }
    return payload as OverworldData & { stranded?: Stranded; atlas?: Array<{ pin: string; name: string }> };
  }

  // Canvas pixels to map tiles, or null outside the grid.
  function tileAt(clientX: number, clientY: number): XY | null {
    const canvas = canvasRef.current;
    if (!canvas || !data) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const x = Math.floor((clientX - rect.left - view.x) / view.zoom / TILE);
    const y = Math.floor((clientY - rect.top - view.y) / view.zoom / TILE);
    return x >= 0 && y >= 0 && x < data.map.width && y < data.map.height ? { x, y } : null;
  }

  // The place whose dot is under the pointer, if any. Only places of their
  // own have dots: a part is reached through its place.
  function placeAt(clientX: number, clientY: number, pointerType = "mouse") {
    const canvas = canvasRef.current;
    if (!canvas) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const reach = pointerType === "mouse" ? REACH.mouse : REACH.touch;
    return regionPlaceAt(
      places,
      { x: (clientX - rect.left - view.x) / view.zoom, y: (clientY - rect.top - view.y) / view.zoom },
      reach / view.zoom,
    );
  }

  // The way to another realm whose marker is under the pointer, if any.
  function exitUnder(clientX: number, clientY: number, pointerType = "mouse") {
    const canvas = canvasRef.current;
    if (!canvas || !exits.length) {
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    const reach = pointerType === "mouse" ? REACH.mouse : REACH.touch;
    return exitAt(
      exits,
      { x: (clientX - rect.left - view.x) / view.zoom / TILE, y: (clientY - rect.top - view.y) / view.zoom / TILE },
      reach / view.zoom / TILE,
    );
  }

  // Another realm's map, or (null) wherever the party is.
  function viewRealm(next: string | null) {
    setRealmView(next);
    setChosenExit(null);
    setFollowed(null);
    changeMode("look");
  }

  async function erase(at: XY) {
    if (!data) {
      return;
    }
    const hit = featureAt(data.map.paths, data.map.labels, at);
    if (hit && "label" in hit) {
      await patch({ labels: data.map.labels.filter((label) => label.id !== hit.label.id) });
      return;
    }
    if (hit && "path" in hit) {
      await patch({ paths: data.map.paths.filter((path) => path.id !== hit.path.id) });
      return;
    }
    const pin = data.map.pins.find(
      (entry) => Math.abs(entry.x - at.x) <= 1 && Math.abs(entry.y - at.y) <= 1,
    );
    if (pin) {
      await patch({ pins: data.map.pins.filter((entry) => entry.id !== pin.id) });
    }
  }

  async function handleClick(clientX: number, clientY: number, pointerType = "mouse") {
    const at = tileAt(clientX, clientY);
    if (!at || !data) {
      return;
    }
    switch (mode) {
      case "pin": {
        // A pin already there opens to be relabelled, or shown to the
        // players or kept from them: how a hidden pin is revealed.
        const there = data.map.pins.find((entry) => Math.abs(entry.x - at.x) <= 1 && Math.abs(entry.y - at.y) <= 1);
        setPinHidden(there?.hidden === true);
        setAsking(there ? { kind: "pin", at: { x: there.x, y: there.y }, pinId: there.id, label: there.label } : { kind: "pin", at });
        return;
      }
      case "label":
        // The words are asked for in the app's own dialog; the answer lands
        // in the PromptDialog below.
        setAsking({ kind: mode, at });
        return;
      case "party":
        await patch({ partyXy: at });
        setMode("look");
        return;
      case "kingdom":
        // Nothing to paint with until a kingdom is named.
        if (!data.map.kingdoms?.list.length) {
          setAsking({ kind: "kingdom" });
          return;
        }
      // falls through: claiming land is a paint stroke like any other
      case "paint":
        // A paint press starts a stroke; the tiles land on release. Over a
        // picture the tiles underneath are no coast anyone sees.
        strokeRef.current = {
          tiles: new Map([[`${at.x},${at.y}`, at]]),
          sea: Boolean(data.map.backdropPath) || data.map.terrain[at.y * data.map.width + at.x] === "w",
        };
        setStrokeCount(1);
        return;
      case "place":
        // First tap picks a marker up, second puts it down.
        if (held) {
          const place = data.locations.find((entry) => entry.id === held);
          const answer = await patch({ anchor: { locationId: held, x: at.x, y: at.y } });
          const pins = (answer?.atlas ?? []).map((move) => move.pin || move.name);
          setFollowed(pins.length ? { locationId: held, name: place?.name ?? "", pins, before: place?.anchor ?? null } : null);
          setHeld(null);
          return;
        }
        setHeld(placeAt(clientX, clientY, pointerType)?.id ?? null);
        return;
      case "line":
        setPending((current) => [...current, at]);
        return;
      case "erase":
        await erase(at);
        return;
      default:
        return;
    }
  }

  // The drag adds tiles under the pointer; nothing is sent until release.
  function paintMove(clientX: number, clientY: number) {
    const stroke = strokeRef.current;
    if (!stroke) {
      return;
    }
    const at = tileAt(clientX, clientY);
    if (!at) {
      return;
    }
    const key = `${at.x},${at.y}`;
    if (!stroke.tiles.has(key) && stroke.tiles.size < MAX_STROKES) {
      stroke.tiles.set(key, at);
      setStrokeCount(stroke.tiles.size);
    }
  }

  async function paintEnd() {
    const stroke = strokeRef.current;
    strokeRef.current = null;
    setStrokeCount(0);
    if (!stroke || !data) {
      return;
    }
    if (mode === "kingdom") {
      const land = data.map.kingdoms?.grid ?? "";
      const claimed = await patch({
        kingdomStrokes: [...stroke.tiles.values()].map((at) => ({ x: at.x, y: at.y, kingdom: chosenKingdom, radius: kingdomRadius })),
        kingdomSea: stroke.sea,
      });
      if (claimed) {
        kingdomUndo.remember(land);
      }
      return;
    }
    const before = data.map.terrain;
    const payload = await patch({
      strokes: [...stroke.tiles.values()].map((at) => ({ x: at.x, y: at.y, brush, radius: brushRadius })),
    });
    if (payload) {
      paintUndo.remember(before);
      setStranded(payload.stranded ?? []);
    }
  }

  async function finishPath() {
    if (!data || pending.length < 2) {
      return;
    }
    const saved = await patch({
      paths: [...data.map.paths, { kind: pathKind, points: pending, label: pathLabel.trim() }],
    });
    if (saved) {
      setPending([]);
      setPathLabel("");
    }
  }

  // Off the map with its land, after a word: an undo puts land back, not a
  // kingdom.
  async function dropKingdom(kingdom: Kingdom) {
    if (!(await appConfirm(t("Take {name} off the map? Its land becomes unclaimed.", { name: kingdom.name }), { actionLabel: t("Take it off") }))) {
      return;
    }
    if (await patch({ dropKingdom: kingdom.id })) {
      setChosenKingdom(NO_KINGDOM);
    }
  }

  function changeMode(next: OverworldMode) {
    if (next === "kingdom" && !data?.map.kingdoms?.list.some((kingdom) => kingdom.id === chosenKingdom)) {
      setChosenKingdom(data?.map.kingdoms?.list[0]?.id ?? NO_KINGDOM);
    }
    setMode(next);
    setHeld(null);
    setFocused(null);
    setStranded([]);
    setPending([]);
  }

  async function answer(value: string) {
    const ask = asking;
    setAsking(null);
    if (!ask || !data) {
      return;
    }
    if (ask.kind === "pin") {
      // Sent only by a host that keeps it; an older one would drop it.
      const hidden = offersHiddenPins ? { hidden: pinHidden } : {};
      await patch({
        pins: ask.pinId
          ? data.map.pins.map((pin) => (pin.id === ask.pinId ? { ...pin, label: value.slice(0, 60), ...hidden } : pin))
          : [...data.map.pins, { id: "", x: ask.at.x, y: ask.at.y, label: value.slice(0, 60), ...hidden }],
      });
      setMode("look");
      return;
    }
    if (ask.kind === "kingdom") {
      const saved = await patch({ kingdom: { ...(ask.id ? { id: ask.id } : {}), name: value.trim() } });
      const made = saved?.map.kingdoms?.list.at(-1);
      // The new one is ready to paint.
      if (made && !ask.id) {
        setChosenKingdom(made.id);
      }
      return;
    }
    if (ask.kind === "label") {
      if (value.trim()) {
        await patch({
          labels: [...data.map.labels, { x: ask.at.x, y: ask.at.y, text: value.trim(), size: labelSize }],
        });
      }
      return;
    }
    if (value.trim()) {
      await patch({ rename: { locationId: ask.locationId, name: value.trim() } });
      setHeld(null);
    }
  }

  async function regenerate() {
    setRegenBusy(true);
    try {
      await patch({ regenerate: true });
    } finally {
      setRegenBusy(false);
    }
  }

  async function exportPng() {
    if (!data) {
      return;
    }
    setExporting(true);
    try {
      const failure = await saveOverworldPng(data, { genre, backdrop: backdropImage });
      if (failure) {
        setError(failure);
      }
    } finally {
      setExporting(false);
    }
  }

  async function importAzgaar(files: string[], size: OverworldSize) {
    setImporting(true);
    setImportNote("");
    setError("");
    try {
      const result = await importAzgaarFiles<OverworldData>(t, tp, campaignId, files, size, shownRealm);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setData(result.data);
      setImportNote(result.note);
    } finally {
      setImporting(false);
    }
  }

  paintUndo.track(data?.map.terrain ?? "");
  kingdomUndo.track(data?.map.kingdoms?.grid ?? "");
  const kingdoms = data?.map.kingdoms;
  const kingdomOf = (at: XY | null | undefined) => (data ? kingdomAt(kingdoms, data.map.width, at ?? null) : null);
  // Where the party stands: the marker the GM put down, else its place.
  const partyKingdom = kingdomOf(data?.map.partyXy ?? places.find((place) => place.isCurrent)?.anchor);
  const focusedPlace = places.find((place) => place.id === focused) ?? null;
  const focusedParts = focusedPlace
    ? tree.descendantsOf(focusedPlace.id).flatMap((id) => {
        const part = data?.locations.find((location) => location.id === id);
        return part ? [{ id: part.id, name: part.name, label: nameWithin(part.name, focusedPlace.name) }] : [];
      })
    : [];
  // The place's own row (a dot may stand for a place and its parts): the
  // GM's mark that keeps it off the players' map until the party gets there.
  const focusedLocation = focusedPlace ? (data?.locations.find((location) => location.id === focusedPlace.id) ?? null) : null;
  const focusedHidden = Boolean(focusedLocation?.hidden);
  const skin = data ? skinForGenre(genre) : null;
  const heldName = data?.locations.find((entry) => entry.id === held)?.name ?? "";
  const ask = askCopy(t, asking, labelSize, heldName);

  return (
    <div className="space-y-2">
      <SectionHead title={multiRealm ? realmLabel(t, data?.realm) : t("The region")} glyph={multiRealm ? "system-world" : "system-region"} />
      {multiRealm && data?.realm && data.realms ? (
        <RealmBar realms={data.realms} shownId={data.realm.id} partyRealm={data.partyRealm ?? null} workshop={workshop} onView={viewRealm} />
      ) : null}
      <div
        ref={containerRef}
        className="panel relative overflow-hidden rounded-lg"
        data-tour="region-canvas"
      >
        {loading ? (
          <p role="status" className="skeleton-block reveal flex aspect-[4/3] items-center justify-center gap-1.5 text-xs text-stone-400">
            <Loader2 className="size-3.5 animate-spin" /> {t("Charting the region…")}
          </p>
        ) : (
          <canvas
            ref={canvasRef}
            className={cn("block w-full touch-none", mode === "look" ? "cursor-grab" : "cursor-crosshair")}
            onPointerDown={(event) => {
              if (mode !== "look") {
                if (mode === "paint" || mode === "kingdom") {
                  (event.target as HTMLElement).setPointerCapture(event.pointerId);
                }
                void handleClick(event.clientX, event.clientY, event.pointerType);
                return;
              }
              pressRef.current = event.isPrimary ? { x: event.clientX, y: event.clientY, moved: false } : null;
              down(event);
            }}
            onPointerMove={(event) => {
              if (strokeRef.current) {
                paintMove(event.clientX, event.clientY);
                return;
              }
              const press = pressRef.current;
              if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) {
                press.moved = true;
              }
              // A mouse names the dot it rests on; a finger has no hover.
              if (event.pointerType === "mouse" && event.buttons === 0) {
                const id = placeAt(event.clientX, event.clientY)?.id ?? null;
                if (id !== hovered) {
                  setHovered(id);
                }
              }
              move(event);
            }}
            onPointerLeave={() => setHovered(null)}
            onPointerUp={(event) => {
              if (strokeRef.current) {
                void paintEnd();
                return;
              }
              // A press that did not pan is a tap: it names the dot under it,
              // or puts the name away on a tap at nothing.
              const press = pressRef.current;
              pressRef.current = null;
              if (mode === "look" && press && !press.moved) {
                const exit = exitUnder(event.clientX, event.clientY, event.pointerType);
                setChosenExit(exit?.id ?? null);
                setFocused(exit ? null : (placeAt(event.clientX, event.clientY, event.pointerType)?.id ?? null));
              }
              up(event);
            }}
            onPointerCancel={(event) => {
              strokeRef.current = null;
              pressRef.current = null;
              setStrokeCount(0);
              up(event);
            }}
          />
        )}
        {focusedPlace && mode === "look" ? (
          <p
            key={focusedPlace.id}
            role="status"
            data-testid="region-place-caption"
            className="reveal pointer-events-none absolute left-2 top-2 max-w-[78%] rounded-md border border-amber-500/30 bg-stone-950/85 px-2 py-1 text-xs leading-5 text-stone-300"
          >
            <span className="font-semibold text-amber-200">{focusedPlace.name}</span>
            {" · "}
            {focusedPlace.isCurrent
              ? t("the party is here")
              : focusedPlace.visited
                ? t("visited")
                : t("not reached yet")}
            {kingdomOf(focusedPlace.anchor) ? ` · ${kingdomOf(focusedPlace.anchor)!.name}` : ""}
            {steersStory && focusedHidden ? ` · ${t("hidden from the players")}` : ""}
            {focusedPlace.parts.length ? (
              <span className="block text-stone-400">{t("Inside: {names}", { names: focusedPlace.parts.join(", ") })}</span>
            ) : null}
          </p>
        ) : null}
        {!loading ? (
          <div className="absolute bottom-2 right-2 flex flex-col gap-1">
            <KitButton tone="secondary" onClick={() => zoomBy(1.25)} aria-label={t("Zoom in")} className="size-10 bg-stone-950/85 px-0">
              <Plus className="size-4" />
            </KitButton>
            <KitButton tone="secondary" onClick={() => zoomBy(0.8)} aria-label={t("Zoom out")} className="size-10 bg-stone-950/85 px-0">
              <Minus className="size-4" />
            </KitButton>
            {/* The region as this seat sees it, a still of the canvas. Not
                offered over an imported picture (backdropPath): that art may
                be someone else's (docs/sharing.md). */}
            {!backdropPath && !workshop ? (
              <KitButton
                tone="secondary"
                onClick={() => {
                  const live = canvasRef.current;
                  if (!live) return;
                  const still = document.createElement("canvas");
                  still.width = live.width;
                  still.height = live.height;
                  still.getContext("2d")?.drawImage(live, 0, 0);
                  share({
                    kind: "card",
                    label: shareWhere?.campaignName ?? t("Our world so far"),
                    spec: mapCard({ t, name: shareWhere?.campaignName ?? t("Our world so far"), overworld: true }),
                    sources: { map: still },
                    campaignId: shareWhere?.campaignId,
                  });
                }}
                aria-label={t("Share the map as a picture")}
                title={t("Share the map as a picture")}
                className="size-10 bg-stone-950/85 px-0"
              >
                <Share2 className="size-4" />
              </KitButton>
            ) : null}
          </div>
        ) : null}
        {strokeCount ? (
          <span key={strokeCount} className="count-pop pointer-events-none absolute left-2 top-2 rounded-md border border-amber-500/30 bg-stone-950/85 px-1.5 py-0.5 text-[11px] text-amber-200">
            {tp("{n} tile", "{n} tiles", { count: strokeCount, n: strokeCount })}
          </span>
        ) : null}
      </div>
      {/* What has happened to the places on this map (the living world):
          the canvas rings each one, and this key says it in words, for a
          screen reader and for a phone too small to read a ring on. */}
      {placeKey.length ? (
        <section className="reveal space-y-1" aria-label={t("What has changed on this map")} data-testid="region-place-states">
          <h4 className="text-[11px] font-semibold uppercase tracking-wide text-stone-500">{t("What has changed on this map")}</h4>
          <ul className="flex flex-wrap gap-1.5">
            {placeKey.map(({ place, state }) => {
              const Icon = PLACE_STATE_ICONS[state.kind];
              const colour = factionColour(state);
              return (
                <li
                  key={`${place.locationId}:${state.kind}:${state.at}`}
                  className="live-in flex min-h-8 items-center gap-1.5 rounded-full border border-stone-700/70 bg-stone-950/50 px-2 py-1 text-xs text-stone-300"
                  style={colour ? { borderColor: colour } : undefined}
                >
                  <Icon className="size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
                  <span className="font-semibold text-stone-100">{place.name}</span>
                  <span>{placeStateLabel(t, state)}</span>
                  {!state.heard ? <span className="text-violet-300">{t("(only you know)")}</span> : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
      {focusedPlace && mode === "look" && (steersStory || !workshop) ? (
        <div key={focusedPlace.id} className="reveal flex flex-wrap items-center gap-1.5 text-xs" data-testid="region-place-actions">
          {!workshop ? (
            <KitButton
              onClick={() =>
                window.dispatchEvent(new CustomEvent<ShowPlaceDetail>(SHOW_PLACE_EVENT, { detail: { campaignId, locationId: focusedPlace.id } }))
              }
              aria-label={t("Show the map of {name}", { name: focusedPlace.name })}
            >
              <GameIcon icon={{ kind: "glyph", key: "tab-map" }} size="size-4" className="shrink-0" /> {t("Show its map")}
            </KitButton>
          ) : null}
          {steersStory ? (
            <KitButton onClick={() => setFilingId(focusedPlace.id)} aria-label={t("Where is {name}?", { name: focusedPlace.name })}>
              <GameIcon icon={{ kind: "glyph", key: "system-region" }} size="size-4" className="shrink-0" /> {t("Part of a bigger place")}
            </KitButton>
          ) : null}
          {/* Only where there is another realm to move it to (issue 1536). */}
          {steersStory && multiRealm && offersPlaceMove && data?.realm ? (
            <KitButton
              onClick={() => setMovingPlace({ id: focusedPlace.id, name: focusedPlace.name, realmId: data.realm!.id })}
              aria-label={t("Move {name} to another realm", { name: focusedPlace.name })}
              data-testid="region-place-realm"
            >
              <GameIcon icon={{ kind: "glyph", key: "system-world" }} size="size-4" className="shrink-0" /> {t("Move to another realm")}
            </KitButton>
          ) : null}
          {steersStory && offersPlayerView && focusedLocation ? (
            <PlaceHiddenSwitch
              name={focusedPlace.name}
              hidden={focusedHidden}
              reached={focusedPlace.visited || focusedPlace.isCurrent}
              onChange={(hidden) => void patch({ placeHidden: { locationId: focusedLocation.id, hidden } })}
            />
          ) : null}
          {steersStory && focusedParts.length ? (
            <span className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("The parts of {name}", { name: focusedPlace.name })}>
              <span className="text-stone-500">{t("Inside:", { context: "region.parts" })}</span>
              {focusedParts.map((part) => (
                <KitButton key={part.id} onClick={() => setFilingId(part.id)} aria-label={t("Where is {name}?", { name: part.name })} title={t("Where is {name}?", { name: part.name })}>
                  {part.label}
                </KitButton>
              ))}
            </span>
          ) : null}
        </div>
      ) : null}
      {shareDialog}
      {skin && !backdropImage ? <TileLegend skin={skin} /> : null}
      {kingdoms ? <KingdomKey kingdoms={kingdoms} partyIn={workshop ? null : (partyKingdom?.id ?? null)} /> : null}
      {exits.length && data?.exits ? (
        <RealmExits exits={data.exits} realms={data.realms ?? []} chosen={chosenExit} onChoose={setChosenExit} onView={(id) => viewRealm(id === data.partyRealm && !workshop ? null : id)} />
      ) : null}
      {steersStory && data ? (
        <>
          {shared.hold.state !== "solo" ? <SharedMapNotices shared={shared} /> : null}
          <fieldset disabled={shared.locked} className="min-w-0 space-y-2">
          <ModeBar
            mode={mode}
            onMode={changeMode}
            partyTool={!workshop}
            kingdomTool={offersKingdoms}
            partyPlaced={!workshop && Boolean(data.map.partyXy)}
            onPartyTransit={() => void patch({ partyXy: null })}
            pinsCount={data.map.pins.length}
            onClearPins={() => void patch({ pins: [] })}
            regenBusy={regenBusy}
            onRegenerate={() => void regenerate()}
          />
          {held ? (
            <p className="reveal flex flex-wrap items-center gap-2 text-xs text-amber-200">
              {t("Holding {name}. Tap where it belongs.", { name: heldName })}
              <KitButton onClick={() => setAsking({ kind: "rename", locationId: held })}>{t("Rename it")}</KitButton>
            </p>
          ) : null}
          {followed ? (
            <p role="status" className="reveal flex flex-wrap items-center gap-2 text-xs text-emerald-200" data-testid="region-pin-followed">
              {followed.pins.length === 1
                ? t("{name}'s pin on the Atlas moved with it.", { name: followed.name })
                : t("{n} Atlas pins moved with {name}.", { n: followed.pins.length, name: followed.name })}
              {followed.before ? (
                <KitButton
                  onClick={() => {
                    // Back where it stood; the pin follows it back.
                    const back = followed;
                    setFollowed(null);
                    void patch({ anchor: { locationId: back.locationId, x: back.before!.x, y: back.before!.y } });
                  }}
                >
                  {t("Undo")}
                </KitButton>
              ) : null}
              <KitButton onClick={() => setFollowed(null)}>{t("Dismiss")}</KitButton>
            </p>
          ) : null}
          {mode === "paint" && skin ? (
            <PaintTools
              skin={skin}
              brush={brush}
              onBrush={setBrush}
              radius={brushRadius}
              onRadius={setBrushRadius}
              stranded={stranded}
              undo={{
                canUndo: paintUndo.canUndo,
                canRedo: paintUndo.canRedo,
                onUndo: () => void paintUndo.undo(data.map.terrain),
                onRedo: () => void paintUndo.redo(data.map.terrain),
              }}
            />
          ) : null}
          {mode === "kingdom" && kingdoms ? (
            <KingdomTools
              kingdoms={kingdoms}
              chosen={chosenKingdom}
              onChoose={setChosenKingdom}
              onNew={() => setAsking({ kind: "kingdom" })}
              onRename={(kingdom) => setAsking({ kind: "kingdom", id: kingdom.id, name: kingdom.name })}
              onDrop={(kingdom) => void dropKingdom(kingdom)}
              rulers={offersRulers ? data.rulerChoices : undefined}
              onRuler={(kingdom, ruler) => void patch({ kingdomRuler: { id: kingdom.id, ruler } })}
              radius={kingdomRadius}
              onRadius={setKingdomRadius}
              overPicture={Boolean(backdropPath)}
              undo={{
                canUndo: kingdomUndo.canUndo,
                canRedo: kingdomUndo.canRedo,
                onUndo: () => void kingdomUndo.undo(kingdoms.grid),
                onRedo: () => void kingdomUndo.redo(kingdoms.grid),
              }}
            />
          ) : null}
          {mode === "line" ? (
            <LineTools
              kind={pathKind}
              onKind={setPathKind}
              pendingCount={pending.length}
              label={pathLabel}
              onLabel={setPathLabel}
              onFinish={() => void finishPath()}
              onUndo={() => setPending((current) => current.slice(0, -1))}
              onCancel={() => setPending([])}
            />
          ) : null}
          {mode === "label" ? <LabelTools size={labelSize} onSize={setLabelSize} /> : null}
          {mode === "erase" ? (
            <p className="reveal text-xs text-stone-500">{t("Tap a line, a label or a pin to take it off the map.")}</p>
          ) : null}
          <FileTools
            backdropPath={data.map.backdropPath}
            onBackdrop={(path) => void patch({ backdropPath: path })}
            onExport={() => void exportPng()}
            exporting={exporting}
            onImport={(files, size) => void importAzgaar(files, size)}
            importing={importing}
            importNote={importNote}
            mapSize={{ width: data.map.width, height: data.map.height }}
          />
          {error ? <PanelError>{error}</PanelError> : null}
          <OverworldAuthoring key={`shape:${shownRealm ?? ""}`} campaignId={campaignId} data={data} onData={setData} realmId={shownRealm} onRealmMade={viewRealm} turn={shared} onReread={() => setReread((current) => current + 1)} />
          {multiRealm && data.realm ? (
            <RealmSettings key={`realm:${data.realm.id}`} campaignId={campaignId} realmId={data.realm.id} realmsKey={realmsKey} placeNames={data.locations.map((location) => location.name)} />
          ) : null}
          </fieldset>
        </>
      ) : null}
      <p className="text-[11px] text-stone-500">
        {workshop ? t("Drag to pan, scroll or pinch to zoom, tap a place to name it. At a table made from this workshop, a place appears to the players as the party discovers it.") : t("Drag to pan, scroll or pinch to zoom, tap a place to name it. Locations appear as the party discovers them.")}
      </p>
      {filingPlace && steersStory ? (
        <PlacePartOfDialog
          campaignId={campaignId}
          place={filingPlace}
          parentId={tree.parentOf.get(filingPlace.id) ?? null}
          rows={rows}
          tree={tree}
          realmId={shownRealm}
          onFiled={(answer) => {
            // The map this seat is looking at, so the dots fold at once.
            if ("map" in answer) {
              setData(answer as OverworldData);
            }
          }}
          open
          onOpenChange={(open) => {
            if (!open) {
              setFilingId(null);
            }
          }}
        />
      ) : null}
      {movingPlace && steersStory && data?.realms ? (
        <PlaceRealmDialog
          campaignId={campaignId}
          place={movingPlace}
          realms={data.realms}
          open
          onMoved={() => {
            // The dot leaves this map, or comes back to it on an Undo: the
            // map is read again, and the caption of a place no longer here
            // is put away.
            setFocused(null);
            setReread((current) => current + 1);
          }}
          onShowRealm={viewRealm}
          onOpenChange={(open) => {
            if (!open) {
              setMovingPlace(null);
            }
          }}
        />
      ) : null}
      <PromptDialog
        open={asking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setAsking(null);
          }
        }}
        title={ask.title}
        label={ask.label}
        defaultValue={ask.defaultValue}
        maxLength={ask.maxLength}
        allowEmpty={ask.allowEmpty}
        submitLabel={ask.submitLabel}
        extra={
          asking?.kind === "pin" && offersHiddenPins ? (
            <div className="space-y-1">
              <label className="flex min-h-10 items-center gap-2 text-xs text-stone-300">
                <Switch on={pinHidden} onChange={setPinHidden} label={t("Only I see it")} />
                {t("Only I see it")}
              </label>
              <p className="text-[11px] text-stone-500">
                {pinHidden
                  ? t("The players do not see this pin. Tap it again with Add pin to show it to them.")
                  : t("Everyone at the table sees this pin.")}
              </p>
            </div>
          ) : null
        }
        onSubmit={(value) => void answer(value)}
      />
    </div>
  );
}
