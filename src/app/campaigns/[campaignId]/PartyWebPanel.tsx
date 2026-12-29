"use client";

import { ExternalLink } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { readLoad, useLoadStatus } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { parseRef, type Shelf } from "@/lib/worldforge/model";
import { partyDrawing, type PartyWebAnswer } from "@/lib/worldforge/party-web";
import { mostLinked, useSettledGraph, webPlaces, WebPicture, type Graph, type GraphEdge } from "@/app/workshop/world/WebPicture";
import { SHELF_ICONS } from "@/app/workshop/world/world-ui";
import { KitButton, LoadFailed, PanelLoading } from "./PanelKit";

// The web of what the party knows, in the Story tab beside the Codex: the
// people, places, factions and lore the party has received, the ties between
// them the GM has marked as learned, and a blank ring for whatever lies one
// tie beyond. Every seat reads the same answer (/world/party-web), cut on the
// server by src/lib/worldforge/party-web.ts; nothing of the world's document
// comes here. It is read-only: the GM marks a tie from the World tab.
//
// The picture is the one the GM's switch draws (WebPicture.tsx), with what
// only the GM may know left out: a line has no colour for whether it is
// true, and an entry wears its shelf's colour, not its type's.

// Where an entry's own page is, for the seat reading: the Codex for a person
// or a place it lists, the lore shelf, the factions, the map.
export type PartyWebOpen = { to: "codex"; kind: "person" | "place"; id: string } | { to: "lore"; id: string } | { to: "factions" } | { to: "map" };

const SHELF_COLORS: Record<Shelf, string> = { npc: "#c44444", location: "#3d9e9e", faction: "#c9a84c", lore: "#8a9bb8" };

export function PartyWebPanel({
  campaignId,
  refreshKey = 0,
  codex,
  tabs,
  onOpen,
}: {
  campaignId: string;
  refreshKey?: number | string;
  // The host keeps a Codex, so a person or place may have a page there.
  codex: boolean;
  // This layout can turn to another tab (the Party tab's factions, the map).
  tabs: boolean;
  // Turns the table to an entry's own page.
  onOpen: (target: PartyWebOpen) => void;
}) {
  const t = useT();
  const { loaded, loadError, settle } = useLoadStatus();
  const [reload, setReload] = useState(0);
  const [web, setWeb] = useState<PartyWebAnswer | null>(null);
  // The people and places this seat's Codex lists, as "person:id".
  const [pages, setPages] = useState<ReadonlySet<string>>(new Set());
  const [picked, setPicked] = useState("");

  useEffect(() => {
    let cancelled = false;
    readLoad<PartyWebAnswer>(t, fetch(`/api/campaigns/${campaignId}/world/party-web`), t("The web")).then((outcome) => {
      if (cancelled) return;
      settle(outcome);
      if (outcome.payload && Array.isArray(outcome.payload.entries)) setWeb(outcome.payload);
    });
    if (codex) {
      fetch(`/api/campaigns/${campaignId}/codex`)
        .then((response) => (response.ok ? (response.json() as Promise<{ entries?: Array<{ kind: string; id: string }> }>) : null))
        .catch(() => null)
        .then((answer) => {
          if (!cancelled && answer?.entries) setPages(new Set(answer.entries.map((entry) => `${entry.kind}:${entry.id}`)));
        });
    }
    return () => {
      cancelled = true;
    };
  }, [campaignId, codex, reload, refreshKey, settle, t]);

  const names = useMemo(() => new Map((web?.entries ?? []).map((entry) => [entry.ref, entry.name])), [web]);
  const blank = useMemo(() => new Set((web?.outlines ?? []).map((ring) => ring.id)), [web]);
  const target = useMemo(() => {
    const links = web?.links ?? [];
    const all = (web?.entries ?? []).map((entry) => entry.ref);
    const entries = mostLinked(all, links);
    const drawing = partyDrawing({ entries, links, ties: web?.ties ?? [], whole: true });
    const set = new Set(entries);
    // Every line is drawn as a plain one: whether a tie is true is not sent
    // here, so there is nothing to colour it by.
    const plain = "known" as const;
    const edges: GraphEdge[] = [
      ...links.filter((link) => set.has(link.from) && set.has(link.to)).map((link) => ({ from: link.from, to: link.to, veracity: plain, kind: link.oneway ? "oneway" : "link", label: link.label })),
      ...drawing.ties.map((tie) => ({ from: tie.from, to: tie.to, veracity: plain, kind: "beyond", label: "" })),
    ];
    return { nodes: drawing.nodes, edges, at: webPlaces(drawing.nodes, edges), loose: drawing.loose, more: drawing.more + (all.length - entries.length) };
  }, [web]);
  const { graph: settled, settling } = useSettledGraph(target);
  const graph: Graph = settled ?? { nodes: [], edges: [], at: new Map() };
  const arranging = settling && !settled;

  // Where the web is wider than its column it scrolls sideways, and opens on
  // its middle, where the layout gathers what is tied.
  const centred = useCallback((frame: HTMLDivElement | null) => {
    if (frame) frame.scrollLeft = (frame.scrollWidth - frame.clientWidth) / 2;
  }, []);

  if (loadError) {
    return <LoadFailed error={loadError} onRetry={() => setReload((current) => current + 1)} />;
  }
  if (!loaded || !web || arranging) {
    return <PanelLoading label={t("Opening the web...")} />;
  }
  if (!web.entries.length) {
    return (
      <EmptyState
        art="scrolls"
        title={t("Your party knows nothing of this world yet.")}
        hint={t("The people it meets, the places it hears of and the lore it is shown gather here, and a line joins two of them when the party learns how they are tied.")}
        size="sm"
      />
    );
  }

  const shelfOf = (ref: string) => parseRef(ref)?.shelf ?? "lore";
  const chosen = names.has(picked) ? { ref: picked, name: names.get(picked) ?? "", shelf: shelfOf(picked), id: parseRef(picked)?.id ?? "" } : null;
  const door = ((): PartyWebOpen | null => {
    if (!chosen) return null;
    if (chosen.shelf === "lore") return { to: "lore", id: chosen.id };
    if (chosen.shelf === "faction") return tabs ? { to: "factions" } : null;
    const kind = chosen.shelf === "npc" ? "person" : "place";
    if (pages.has(`${kind}:${chosen.id}`)) return { to: "codex", kind, id: chosen.id };
    // A place the party has only heard of has no page yet; it is on the map.
    return kind === "place" && tabs ? { to: "map" } : null;
  })();
  const Icon = chosen ? SHELF_ICONS[chosen.shelf] : null;

  return (
    <section className="flex flex-col gap-2" aria-label={t("What the party knows")} data-testid="party-web">
      {!web.links.length && !web.ties.length ? (
        <p className="text-xs text-stone-400" data-testid="party-web-no-ties">
          {t("No ties are known yet. A line is drawn here when the party learns how two of these are tied.")}
        </p>
      ) : null}
      {/* On a phone the web keeps a readable size and scrolls sideways; the
          card for the chosen entry sits under it. */}
      <div
        ref={centred}
        role="group"
        aria-label={t("What the party knows")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the web scrolls sideways on its own, so keyboard users need a Tab stop to scroll it
        tabIndex={0}
        className="panel relative overflow-x-auto overflow-y-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
      >
        <WebPicture
          graph={graph}
          loose={target.loose}
          blank={blank}
          face={(ref) => (names.has(ref) ? { name: names.get(ref) ?? "", color: SHELF_COLORS[shelfOf(ref)] } : undefined)}
          picked={picked}
          onPick={setPicked}
          label={t("What the party knows")}
        />
      </div>
      {chosen && Icon ? (
        <div key={chosen.ref} className="panel flex flex-wrap items-center gap-2 rounded-lg p-2 motion-pop" data-testid="party-web-chosen">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg border" style={{ borderColor: SHELF_COLORS[chosen.shelf], color: SHELF_COLORS[chosen.shelf] }}>
            <Icon className="size-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1 text-sm text-amber-100">{chosen.name}</span>
          <span className="text-[10px] uppercase tracking-[0.12em] text-stone-400">{chosen.shelf === "npc" ? t("Person") : chosen.shelf === "location" ? t("Place") : chosen.shelf === "faction" ? t("Faction") : t("Lore")}</span>
          {door ? (
            <KitButton tone="small" onClick={() => onOpen(door)} data-testid="party-web-open">
              <ExternalLink className="size-3.5" aria-hidden="true" /> {t("Open")}
            </KitButton>
          ) : null}
        </div>
      ) : null}
      {web.outlines.length ? <p className="text-[11px] text-stone-500">{t("A blank ring is something the party does not know yet.")}</p> : null}
      {target.more ? <p className="text-[11px] text-stone-500">{t("{count} more are not drawn: nothing the party knows ties them to the rest.", { count: target.more })}</p> : null}
    </section>
  );
}
