"use client";

import { Crosshair, ExternalLink, Eye, Loader2, Network, Users, Crown } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { chain, family, linkInView, neighbourhood, treeRows, type WebView as View } from "@/lib/worldforge/web";
import type { WorldLink, XY } from "@/lib/worldforge/model";
import { partyDrawing, partyKnownRefs, partyLinksAt, partyWeb, partyWebCount } from "@/lib/worldforge/party-web";
import { usePlayerWorld } from "./usePlayerWorld";
import type { WorldState } from "./useWorld";
import { EntityAvatar, TypeChip, typeOf } from "./world-ui";
import { mostLinked, useSettledGraph, webPlaces, WebPicture, type Graph, type GraphEdge } from "./WebPicture";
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
    const drawing = cut ? partyDrawing({ entries, links, ties: cut.ties, whole: !around }) : null;
    const edges: GraphEdge[] = [
      ...links
        .filter((link) => set.has(link.from) && set.has(link.to))
        .map((link) => ({ from: link.from, to: link.to, veracity: link.veracity, kind: link.oneway ? "oneway" : "link", label: link.rank ? `${link.label} (${link.rank})` : link.label })),
      ...(drawing?.ties ?? []).map((tie) => ({ from: tie.from, to: tie.to, veracity: "known" as const, kind: "beyond", label: "" })),
    ];
    const nodes = drawing?.nodes ?? entries;
    return { nodes, edges, at: webPlaces(nodes, edges), of: reached.length, loose: drawing?.loose ?? [], more: drawing?.more ?? 0 };
  }, [around, cut, doc.links, hops, live, mode, view]);
  const { graph: settled, settling } = useSettledGraph(target);
  const graph: Graph = settled ?? { nodes: [], edges: [], at: new Map() };
  const arranging = settling && !settled;

  const loose = arranging ? [] : target.loose;
  const chosen = partyEntries && !partyEntries.has(picked) ? undefined : byRef.get(picked);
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
            <button key={entry.id} type="button" role="tab" aria-selected={mode === entry.id} onClick={() => setMode(entry.id)} className={cn(ui.btnSmall, "px-2.5 py-1 text-xs pointer-coarse:min-h-10", mode === entry.id && "border-amber-500/60 bg-amber-400/10 text-amber-100")}>
              <entry.icon className="size-3.5" /> {t(entry.label)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("Which links")}>
          {VIEWS.map((entry) => (
            <button key={entry.id} type="button" role="radio" aria-checked={view === entry.id} onClick={() => setView(entry.id)} className={cn("rounded-md border border-stone-700 px-2 py-1 text-[11px] motion-press pointer-coarse:min-h-10", view === entry.id ? "bg-stone-800 text-amber-100" : "text-stone-400")}>
              {t(entry.label)}
            </button>
          ))}
        </div>
        {partyOf ? (
          <button type="button" aria-pressed={party} onClick={() => setParty(!party)} className={cn(ui.btnSmall, "px-2.5 py-1 text-xs pointer-coarse:min-h-10", party && "border-sky-600 bg-sky-950/50 text-sky-100")} data-testid="web-party-switch">
            <Eye className="size-3.5" aria-hidden="true" /> {t("What the party knows")}
          </button>
        ) : null}
        {mode === "web" && around ? (
          <div className="motion-pop flex items-center gap-1.5 text-xs text-stone-400">
            Around {byRef.get(around)?.name}, within
            {[1, 2, 3].map((count) => (
              <button key={count} type="button" onClick={() => setHops(count)} className={cn("rounded px-1.5 motion-press pointer-coarse:min-h-10 pointer-coarse:min-w-10", hops === count ? "bg-amber-400/15 text-amber-100" : "hover:text-stone-200")}>
                {count}
              </button>
            ))}
            links
            <button type="button" onClick={() => setCenter("")} className="ml-1 pointer-coarse:min-h-10 underline decoration-stone-600 underline-offset-2 hover:text-stone-200">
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
      <div
        role="group"
        aria-label={t("Web")}
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the web scrolls sideways on its own, so keyboard users need a Tab stop to scroll it
        tabIndex={0}
        className="panel relative overflow-x-auto overflow-y-hidden rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
        data-tour="world-web"
      >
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
        ) : graph.nodes.length + loose.length === 0 ? (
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
          <WebPicture
            key={`${mode}-${view}-${cut ? "party" : "all"}`}
            graph={graph}
            loose={loose}
            blank={blank}
            tree={mode !== "web"}
            arrows={mode === "chain"}
            face={(ref) => {
              const entity = byRef.get(ref);
              return entity ? { name: entity.name, color: typeOf(doc, entity).color, portrait: entity.portrait } : undefined;
            }}
            standing={(edge) => (edge.veracity === "hidden" ? (cut ? t("hidden truth the party found out") : t("Hidden truth")) : edge.veracity === "believed" ? (cut ? t("false belief the party holds") : t("False belief")) : "")}
            picked={picked}
            onPick={setPicked}
            label={`${MODES.find((entry) => entry.id === mode)?.label} of the world`}
          />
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
                    <label className="flex items-center gap-2 text-xs text-stone-300 pointer-coarse:min-h-10">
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
