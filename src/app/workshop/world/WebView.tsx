"use client";

import { Crosshair, ExternalLink, Eye, Loader2, Network, Users, Crown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { chain, family, linkInView, neighbourhood, treeRows, webLayout, type Edge, type WebView as View } from "@/lib/worldforge/web";
import { startWebLayout } from "@/lib/worldforge/force-layout";
import type { WorldLink, XY } from "@/lib/worldforge/model";
import { partyKnownRefs, partyLinksAt, partyWeb, partyWebCount } from "@/lib/worldforge/party-web";
import { usePlayerWorld } from "./usePlayerWorld";
import type { WorldState } from "./useWorld";
import { EntityAvatar, TypeChip, tint, typeOf } from "./world-ui";
import { useT } from "@/lib/locale";

// The world's web, after WorldForge's graph tab: the web of every link (or
// the entries within a few links of one), the family tree read off the
// family words, and the chain of command read off the chain words. The DM
// sees everything, the truth leaves out false beliefs, and "what people
// believe" leaves out hidden truths: the world as the players will hear it.
//
// At a table, "What the party knows" cuts the same web down to what the
// players have received (src/lib/worldforge/party-web.ts): the entries of
// their own projection, the links marked as learned, and a blank ring for
// each entry one link beyond. This view draws what that module answers and
// decides nothing itself; only a link's colour (its truth) and the ticks on
// the chosen entry's card are the GM's own, read from the document.

type Mode = "web" | "family" | "chain";
const W = 1000;
const H = 620;
const MODES: Array<{ id: Mode; label: string; icon: typeof Network }> = [
  { id: "web", label: "Web", icon: Network },
  { id: "family", label: "Family", icon: Users },
  { id: "chain", label: "Chain of command", icon: Crown },
];
const VIEWS: Array<{ id: View; label: string }> = [
  { id: "all", label: "Everything" },
  { id: "truth", label: "The truth" },
  { id: "believed", label: "What people believe" },
];

type GraphEdge = Edge & { kind: string; label: string; veracity?: string };
// The most blank rings one web draws.
const RINGS_MAX = 60;
// The entries the party knows that no link they know touches stand in rows
// under the web, not in it: with nothing pulling them together the layout
// throws them to its walls. So many to a row, and so many in all.
const LOOSE_COLS = 6;
const LOOSE_ROW = 66;
const LOOSE_MAX = 24;
type Graph = { nodes: string[]; edges: GraphEdge[]; at: Map<string, XY> };

// The most linked entries, up to WEB_MAX, in their first order.
function mostLinked(nodes: string[], links: Array<{ from: string; to: string }>): string[] {
  if (nodes.length <= WEB_MAX) return nodes;
  const degree = new Map<string, number>();
  for (const link of links) {
    degree.set(link.from, (degree.get(link.from) ?? 0) + 1);
    degree.set(link.to, (degree.get(link.to) ?? 0) + 1);
  }
  const kept = new Set([...nodes].sort((a, b) => (degree.get(b) ?? 0) - (degree.get(a) ?? 0) || (a < b ? -1 : a > b ? 1 : 0)).slice(0, WEB_MAX));
  return nodes.filter((ref) => kept.has(ref));
}

// Up to this many entries the web is laid out in the render, as it always
// was (a few milliseconds). A bigger world is laid out a slice at a time
// between frames (src/lib/worldforge/force-layout.ts), so the page answers
// while it settles: the last settled web stays on screen, and the new one
// replaces it when it is done, the entries that stay gliding to their new
// places as on any recentre.
const SYNC_LIMIT = 60;
const SLICE_MS = 8;
// The whole world's web shows at most this many entries, the most linked
// (audit WF-24): 3,900 linked entries took 14 s to settle into a tangle no
// one could read. Centring on an entry shows its neighbourhood, whatever
// the world's size.
export const WEB_MAX = 300;

function useSettledGraph(target: Omit<Graph, "at"> & { at: Map<string, XY> | null }): { graph: Graph | null; settling: boolean } {
  const [settled, setSettled] = useState<Graph | null>(null);
  const pending = target.at === null;
  useEffect(() => {
    if (!pending) return;
    const run = startWebLayout(target.nodes, target.edges);
    let frame = 0;
    const slice = () => {
      const until = performance.now() + SLICE_MS;
      while (!run.done() && performance.now() < until) run.step(1);
      if (run.done()) {
        setSettled({ nodes: target.nodes, edges: target.edges, at: run.positions() });
        return;
      }
      frame = requestAnimationFrame(slice);
    };
    frame = requestAnimationFrame(slice);
    // A world that changed (a recentre, another view) drops the run it
    // replaced.
    return () => cancelAnimationFrame(frame);
  }, [pending, target.nodes, target.edges]);
  if (!pending) return { graph: target as Graph, settling: false };
  return { graph: settled, settling: true };
}

function rowsLayout(rows: string[][]): Map<string, XY> {
  const at = new Map<string, XY>();
  rows.forEach((row, depth) => {
    row.forEach((ref, index) => at.set(ref, { x: (index + 1) / (row.length + 1), y: (depth + 0.6) / (rows.length + 0.2) }));
  });
  return at;
}

export function WebView({
  world,
  focus,
  onOpen,
  partyOf,
  refreshKey = 0,
  onMark,
}: {
  world: WorldState;
  focus: string | null;
  onOpen: (ref: string) => void;
  // The table whose party the switch asks about; a workshop has no party,
  // so it passes none and has no switch.
  partyOf?: string;
  refreshKey?: number;
  onMark?: (link: WorldLink, on: boolean) => void;
}) {
  const t = useT();
  const { doc, entities } = world;
  const [mode, setMode] = useState<Mode>("web");
  const [view, setView] = useState<View>("all");
  const [center, setCenter] = useState<string>(focus ?? "");
  const [hops, setHops] = useState(2);
  const [picked, setPicked] = useState<string>(focus ?? "");
  const byRef = useMemo(() => new Map(entities.map((entity) => [entity.ref, entity])), [entities]);
  const live = useMemo(() => new Set(entities.map((entity) => entity.ref)), [entities]);
  const [party, setParty] = useState(false);
  const seen = usePlayerWorld(party && partyOf ? partyOf : null, refreshKey);
  const known = useMemo(() => (party && seen.world ? partyKnownRefs(seen.world) : null), [party, seen.world]);
  const refs = useMemo(() => entities.map((entity) => entity.ref), [entities]);
  const cut = useMemo(() => (known ? partyWeb({ entries: refs, links: doc.links, known }) : null), [doc.links, known, refs]);
  const partyEntries = useMemo(() => (cut ? new Set(cut.entries) : null), [cut]);
  const blank = useMemo(() => new Set(cut?.outlines.map((ring) => ring.id)), [cut]);
  // An entry the party does not know cannot be the web's middle.
  const around = partyEntries && !partyEntries.has(center) ? "" : center;

  const target = useMemo((): Omit<Graph, "at"> & { at: Map<string, XY> | null; of: number; loose: string[]; more: number } => {
    const drawn = cut ? new Set(cut.links.map((link) => link.id)) : null;
    const links = doc.links.filter((link) => live.has(link.from) && live.has(link.to) && linkInView(link, view) && (!drawn || drawn.has(link.id)));
    if (mode === "family") {
      const tree = family(links, live, view);
      const nodes = [...new Set([...tree.descent, ...tree.spouses, ...tree.siblings].flatMap((edge) => [edge.from, edge.to]))];
      const edges: GraphEdge[] = [
        ...tree.descent.map((edge) => ({ ...edge, kind: "descent", label: "parent of" })),
        ...tree.spouses.map((edge) => ({ ...edge, kind: "spouse", label: "spouse of" })),
        ...tree.siblings.map((edge) => ({ ...edge, kind: "sibling", label: "sibling of" })),
      ];
      return { nodes, edges, at: rowsLayout(treeRows(nodes, tree.parents)), of: nodes.length, loose: [], more: 0 };
    }
    if (mode === "chain") {
      const tree = chain(links, live, view);
      const nodes = [...new Set(tree.edges.flatMap((edge) => [edge.from, edge.to]))];
      return { nodes, edges: tree.edges.map((edge) => ({ ...edge, kind: "chain", label: "above" })), at: rowsLayout(treeRows(nodes, tree.above)), of: nodes.length, loose: [], more: 0 };
    }
    // The party's web also shows the entries they know that no link they
    // know touches: it starts as loose entries and fills in as links are
    // marked.
    const reached = around ? [...neighbourhood(around, links, hops, view)].filter((ref) => live.has(ref)) : cut ? cut.entries : [...new Set(links.flatMap((link) => [link.from, link.to]))];
    const entries = around ? reached : mostLinked(reached, links);
    const set = new Set(entries);
    const ties = cut ? cut.ties.filter((tie) => set.has(tie.from)) : [];
    const rings = [...new Set(ties.map((tie) => tie.to))].slice(0, RINGS_MAX);
    const edges: GraphEdge[] = [
      ...links
        .filter((link) => set.has(link.from) && set.has(link.to))
        .map((link) => ({ from: link.from, to: link.to, veracity: link.veracity, kind: link.oneway ? "oneway" : "link", label: link.rank ? `${link.label} (${link.rank})` : link.label })),
      ...ties.filter((tie) => rings.includes(tie.to)).map((tie) => ({ from: tie.from, to: tie.to, veracity: "known" as const, kind: "beyond", label: "" })),
    ];
    const tied = new Set(edges.flatMap((edge) => [edge.from, edge.to]));
    const untied = cut && !around ? entries.filter((ref) => !tied.has(ref)) : [];
    const apart = new Set(untied);
    const nodes = [...entries.filter((ref) => !apart.has(ref)), ...rings];
    return { nodes, edges, at: nodes.length <= SYNC_LIMIT ? webLayout(nodes, edges) : null, of: reached.length, loose: untied.slice(0, LOOSE_MAX), more: Math.max(0, untied.length - LOOSE_MAX) };
  }, [around, cut, doc.links, hops, live, mode, view]);
  const { graph: settled, settling } = useSettledGraph(target);
  const graph: Graph = settled ?? { nodes: [], edges: [], at: new Map() };
  const arranging = settling && !settled;

  // The rows of loose entries take the foot of the picture, and the web the
  // rest; with no web they start at the top.
  const loose = arranging ? [] : target.loose;
  const looseAt = new Map(loose.map((ref, index) => [ref, index]));
  const band = graph.nodes.length ? Math.ceil(loose.length / LOOSE_COLS) * LOOSE_ROW : 0;
  const point = (ref: string) => {
    const index = looseAt.get(ref);
    if (index !== undefined) {
      return { x: (W * ((index % LOOSE_COLS) + 0.5)) / LOOSE_COLS, y: (band ? H - band : 14) + Math.floor(index / LOOSE_COLS) * LOOSE_ROW + 24 };
    }
    const at = graph.at.get(ref) ?? { x: 0.5, y: 0.5 };
    return { x: 40 + at.x * (W - 80), y: 30 + at.y * (H - 70 - band) };
  };
  const shown = [...graph.nodes, ...loose];
  const chosen = partyEntries && !partyEntries.has(picked) ? undefined : byRef.get(picked);
  const labels = shown.length <= 24;
  const count = cut ? partyWebCount({ entries: refs, links: doc.links }, cut) : null;
  // The links a tick would draw: between the chosen entry and another the
  // party knows.
  const tickable = chosen && known && onMark ? partyLinksAt(chosen.ref, doc.links, known).filter((link) => live.has(link.from) && live.has(link.to)) : [];
  const waiting = party && !cut;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={t("Kind of chart")}>
          {MODES.map((entry) => (
            <button key={entry.id} type="button" role="tab" aria-selected={mode === entry.id} onClick={() => setMode(entry.id)} className={cn(ui.btnSmall, "px-2.5 py-1 text-xs", mode === entry.id && "border-amber-500/60 bg-amber-400/10 text-amber-100")}>
              <entry.icon className="size-3.5" /> {t(entry.label)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("Which links")}>
          {VIEWS.map((entry) => (
            <button key={entry.id} type="button" role="radio" aria-checked={view === entry.id} onClick={() => setView(entry.id)} className={cn("rounded-md border border-stone-700 px-2 py-1 text-[11px] motion-press", view === entry.id ? "bg-stone-800 text-amber-100" : "text-stone-400")}>
              {t(entry.label)}
            </button>
          ))}
        </div>
        {partyOf ? (
          <button type="button" aria-pressed={party} onClick={() => setParty(!party)} className={cn(ui.btnSmall, "px-2.5 py-1 text-xs", party && "border-sky-600 bg-sky-950/50 text-sky-100")} data-testid="web-party-switch">
            <Eye className="size-3.5" aria-hidden="true" /> {t("What the party knows")}
          </button>
        ) : null}
        {mode === "web" && around ? (
          <div className="motion-pop flex items-center gap-1.5 text-xs text-stone-400">
            Around {byRef.get(around)?.name}, within
            {[1, 2, 3].map((count) => (
              <button key={count} type="button" onClick={() => setHops(count)} className={cn("rounded px-1.5 motion-press", hops === count ? "bg-amber-400/15 text-amber-100" : "hover:text-stone-200")}>
                {count}
              </button>
            ))}
            links
            <button type="button" onClick={() => setCenter("")} className="ml-1 underline decoration-stone-600 underline-offset-2 hover:text-stone-200">
              whole world
            </button>
          </div>
        ) : null}
      </div>
      {count ? (
        <p className="reveal text-xs text-sky-200" data-testid="web-party-count">
          {t("The party knows {entries} of {ofEntries} entries and {links} of {ofLinks} links.", { entries: count.entries, ofEntries: count.ofEntries, links: count.links, ofLinks: count.ofLinks })}
          {target.more ? ` ${t("{count} more entries they know are not drawn: no link they know touches them.", { count: target.more })}` : ""}
        </p>
      ) : null}
      {mode === "web" && !around && !cut && target.of > target.nodes.length ? (
        <p className="text-xs text-stone-400" data-testid="web-most-linked">
          The {target.nodes.length} most linked of {target.of.toLocaleString()} linked entries. Choose one to see the web around it.
        </p>
      ) : null}

      {/* On a phone the web keeps a readable size and scrolls sideways; the
          card for the chosen entry sits under it instead of over it. */}
      <div className="panel relative overflow-x-auto overflow-y-hidden rounded-xl" data-tour="world-web">
        {waiting ? (
          seen.error ? (
            <p role="alert" className="p-8 text-center text-sm text-red-400">{seen.error}</p>
          ) : (
            <p role="status" className="live-in flex items-center justify-center gap-2 p-8 text-sm text-stone-500">
              <Loader2 className="size-4 animate-spin" /> {t("Reading the world as a player...")}
            </p>
          )
        ) : arranging ? (
          <p role="status" className="live-in flex items-center justify-center gap-2 p-8 text-sm text-stone-500">
            <Loader2 className="size-4 animate-spin" /> Arranging {target.nodes.length} entries…
          </p>
        ) : shown.length === 0 ? (
          <p className="p-8 text-center text-sm text-stone-500">
            {cut
              ? t("Nothing the party knows shows here yet.")
              : mode === "family"
              ? t("No family yet: link people with parent of, child of, spouse of or sibling of.")
              : mode === "chain"
                ? t("No chain of command yet: link with superior of, reports to, liege of or vassal of.")
                : t("No links yet. Open an entry in the wiki and add one.")}
          </p>
        ) : (
          // Kept across a recentre, so the entries that stay glide to their
          // new places while the new ones pop in.
          <svg key={`${mode}-${view}-${cut ? "party" : "all"}`} viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full min-w-[720px]" role="group" aria-label={`${MODES.find((entry) => entry.id === mode)?.label} of the world`}>
            <defs>
              <marker id="wf-arrow" viewBox="0 0 10 10" refX="22" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" fill="#a8a29e" />
              </marker>
            </defs>
            {graph.edges.map((edge, index) => {
              const a = point(edge.from);
              const b = point(edge.to);
              // Links between the same two entries bow apart so each line
              // and its words can be read.
              const pair = [edge.from, edge.to].sort().join("|");
              const siblings = graph.edges.filter((other) => [other.from, other.to].sort().join("|") === pair);
              const bow = (siblings.indexOf(edge) - (siblings.length - 1) / 2) * 44 * (edge.from < edge.to ? 1 : -1);
              const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
              const control = { x: (a.x + b.x) / 2 - ((b.y - a.y) / length) * bow, y: (a.y + b.y) / 2 + ((b.x - a.x) / length) * bow };
              const middle = { x: (a.x + 2 * control.x + b.x) / 4, y: (a.y + 2 * control.y + b.y) / 4 };
              const path =
                mode === "web"
                  ? `M${a.x},${a.y} Q${control.x},${control.y} ${b.x},${b.y}`
                  : `M${a.x},${a.y} C${a.x},${(a.y + b.y) / 2} ${b.x},${(a.y + b.y) / 2} ${b.x},${b.y}`;
              const hidden = edge.veracity === "hidden";
              const believed = edge.veracity === "believed";
              // The line to a blank ring: something lies beyond, and no more.
              if (edge.kind === "beyond") {
                return <path key={`${edge.from}-${edge.to}-${index}`} d={path} fill="none" stroke="#78716c" strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="2 6" strokeLinecap="round" aria-hidden="true" />;
              }
              const standing = hidden ? (cut ? t("hidden truth the party found out") : t("Hidden truth")) : believed ? (cut ? t("false belief the party holds") : t("False belief")) : "";
              return (
                <g key={`${edge.from}-${edge.to}-${index}`} style={{ "--i": index } as React.CSSProperties}>
                  <path
                    d={path}
                    pathLength={1}
                    fill="none"
                    stroke={hidden ? "#f87171" : believed ? "#c4b5fd" : edge.kind === "spouse" ? "#d6b25e" : "#78716c"}
                    strokeWidth={edge.kind === "spouse" ? 2.5 : 1.5}
                    className={cn(hidden || believed || edge.kind === "sibling" ? "wf-edge-dashed" : "wf-edge")}
                    markerEnd={edge.kind === "oneway" || mode === "chain" ? "url(#wf-arrow)" : undefined}
                  >
                    <title>{`${byRef.get(edge.from)?.name} ${edge.label} ${byRef.get(edge.to)?.name}${standing ? ` (${standing})` : ""}`}</title>
                  </path>
                  {labels && mode === "web" ? (
                    <text x={middle.x} y={middle.y - 4} textAnchor="middle" className="wf-edge-label fill-stone-500 text-[11px]">
                      {edge.label}
                    </text>
                  ) : null}
                </g>
              );
            })}
            {shown.map((ref, index) => {
              const { x, y } = point(ref);
              // An entry the party does not know: a ring with nothing in it
              // or under it, smaller than an entry and not to be chosen.
              if (blank.has(ref)) {
                return (
                  <g key={ref} className="wf-node" style={{ transform: `translate(${x}px, ${y}px)`, "--i": index } as React.CSSProperties} aria-hidden="true" data-testid="web-party-outline">
                    <circle r={10} fill="none" stroke="#78716c" strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="3 4" />
                  </g>
                );
              }
              const entity = byRef.get(ref);
              if (!entity) return null;
              const type = typeOf(doc, entity);
              const active = ref === picked;
              return (
                <g key={ref} className="wf-node" style={{ transform: `translate(${x}px, ${y}px)`, "--i": index } as React.CSSProperties}>
                  <g className="wf-node-body cursor-pointer outline-none" onClick={() => setPicked(ref)} role="button" aria-label={entity.name} tabIndex={0} onKeyDown={(event) => event.key === "Enter" && setPicked(ref)}>
                    <circle r={active ? 22 : 18} fill={tint(type.color, 0.22)} stroke={type.color} strokeWidth={active ? 3 : 1.5} className="wf-node-ring" />
                    {entity.portrait ? (
                      <>
                        <clipPath id={`wf-clip-${index}`}>
                          <circle r={active ? 19 : 15} />
                        </clipPath>
                        <image href={entity.portrait} x={-20} y={-20} width={40} height={40} clipPath={`url(#wf-clip-${index})`} preserveAspectRatio="xMidYMid slice" />
                      </>
                    ) : null}
                    <text y={active ? 38 : 34} textAnchor="middle" className={cn("text-[12px]", active ? "fill-amber-100" : "fill-stone-300")}>
                      {entity.name.length > 22 ? `${entity.name.slice(0, 21)}...` : entity.name}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        )}
        {chosen ? (
          <div key={chosen.ref} className="sticky left-0 m-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/25 bg-stone-950/90 p-2 shadow-lg motion-pop @lg:absolute @lg:bottom-3 @lg:left-3 @lg:m-0">
            <EntityAvatar entity={chosen} type={typeOf(doc, chosen)} size="size-8" />
            <span className="text-sm text-amber-100">{chosen.name}</span>
            <TypeChip type={typeOf(doc, chosen)} />
            {mode === "web" ? (
              <KitButton tone="small" onClick={() => setCenter(chosen.ref)}>
                <Crosshair className="size-3.5" /> Center here
              </KitButton>
            ) : null}
            <KitButton tone="small" onClick={() => onOpen(chosen.ref)}>
              <ExternalLink className="size-3.5" /> Open in the wiki
            </KitButton>
            {tickable.length ? (
              <ul className="flex max-h-32 w-full flex-col gap-1 overflow-y-auto border-t border-stone-800/80 pt-2" aria-label={t("The party knows this link")} data-testid="web-party-links">
                {tickable.map((link) => (
                  <li key={link.id}>
                    <label className="flex items-center gap-2 text-xs text-stone-300">
                      <input type="checkbox" checked={link.partyKnows === true} onChange={(event) => onMark?.(link, event.target.checked)} className="accent-sky-400" />
                      <span>
                        {byRef.get(link.from)?.name} <span className="text-stone-500">{link.rank ? `${link.label} (${link.rank})` : link.label}</span> {byRef.get(link.to)?.name}
                      </span>
                      {link.veracity === "hidden" ? <span className="text-[10px] text-red-300">{t("Hidden truth")}</span> : null}
                      {link.veracity === "believed" ? <span className="text-[10px] text-violet-300">{t("False belief")}</span> : null}
                    </label>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className="text-[11px] text-stone-500">
        {cut
          ? t("A link shows here once it is marked as known to the party: choose an entry to tick its links. Blank rings are entries the party does not know yet. Red dashes are hidden truths the party found out, violet dashes false beliefs the party holds.")
          : t("Red dashes are hidden truths, violet dashes false beliefs, arrows one-way links. Gold lines join spouses.")}
      </p>
    </div>
  );
}
