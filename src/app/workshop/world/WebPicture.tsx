"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { webLayout, type Edge } from "@/lib/worldforge/web";
import { startWebLayout } from "@/lib/worldforge/force-layout";
import type { XY } from "@/lib/worldforge/model";
import { tint } from "./world-ui";

// The picture of a web: its lines, its entries, the blank rings of a party's
// web and the rows of loose entries under it. Two views draw with it, the
// GM's Web view (WebView.tsx) and the players' web of what their party knows
// (src/app/campaigns/[campaignId]/PartyWebPanel.tsx), so a link, an entry and
// a ring look the same at every seat. It decides nothing: each view hands it
// what to draw and how each entry is named and coloured.

const W = 1000;
const H = 620;
// The loose entries of a party's web (party-web.ts partyDrawing): so many to
// a row.
const LOOSE_COLS = 6;
const LOOSE_ROW = 66;

export type GraphEdge = Edge & { kind: string; label: string; veracity?: string };
export type Graph = { nodes: string[]; edges: GraphEdge[]; at: Map<string, XY> };
// How an entry is drawn: its name under a ring of its colour, around its
// picture when it has one.
export type WebFace = { name: string; color: string; portrait?: string };

// The whole world's web shows at most this many entries, the most linked
// (audit WF-24): 3,900 linked entries took 14 s to settle into a tangle no
// one could read. Centring on an entry shows its neighbourhood, whatever
// the world's size.
export const WEB_MAX = 300;

// The most linked entries, up to WEB_MAX, in their first order.
export function mostLinked(nodes: string[], links: Array<{ from: string; to: string }>): string[] {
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

// Where each entry of a web stands, or null for one too big to lay out in
// the render (useSettledGraph then settles it).
export function webPlaces(nodes: string[], edges: Edge[]): Map<string, XY> | null {
  return nodes.length <= SYNC_LIMIT ? webLayout(nodes, edges) : null;
}

export function useSettledGraph(target: Omit<Graph, "at"> & { at: Map<string, XY> | null }): { graph: Graph | null; settling: boolean } {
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

export function WebPicture({
  graph,
  loose = [],
  blank,
  tree = false,
  arrows = false,
  face,
  standing,
  picked,
  onPick,
  label,
}: {
  graph: Graph;
  // The entries standing in rows under the web, not in it.
  loose?: string[];
  // The ids in `graph.nodes` that are blank rings, not entries.
  blank?: ReadonlySet<string>;
  // A family tree or a chain of command: lines fall from row to row and
  // carry no words.
  tree?: boolean;
  // Every line points from its first end to its second.
  arrows?: boolean;
  face: (ref: string) => WebFace | undefined;
  // What a line's hover text adds after its words, if anything.
  standing?: (edge: GraphEdge) => string;
  picked: string;
  onPick: (ref: string) => void;
  label: string;
}) {
  // The rows of loose entries take the foot of the picture, and the web the
  // rest; with no web they start at the top.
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
  const labels = shown.length <= 24;
  // Only loose entries: the picture is as tall as their rows, not a whole
  // web's height of nothing under them.
  const height = graph.nodes.length ? H : Math.min(H, 14 + Math.ceil(loose.length / LOOSE_COLS) * LOOSE_ROW + 10);
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="block h-auto w-full min-w-[720px]" role="group" aria-label={label}>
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
        const path = tree
          ? `M${a.x},${a.y} C${a.x},${(a.y + b.y) / 2} ${b.x},${(a.y + b.y) / 2} ${b.x},${b.y}`
          : `M${a.x},${a.y} Q${control.x},${control.y} ${b.x},${b.y}`;
        const hidden = edge.veracity === "hidden";
        const believed = edge.veracity === "believed";
        // The line to a blank ring: something lies beyond, and no more.
        if (edge.kind === "beyond") {
          return <path key={`${edge.from}-${edge.to}-${index}`} d={path} fill="none" stroke="#78716c" strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="2 6" strokeLinecap="round" aria-hidden="true" />;
        }
        const more = standing?.(edge) ?? "";
        return (
          <g key={`${edge.from}-${edge.to}-${index}`} style={{ "--i": index } as React.CSSProperties}>
            <path
              d={path}
              pathLength={1}
              fill="none"
              stroke={hidden ? "#f87171" : believed ? "#c4b5fd" : edge.kind === "spouse" ? "#d6b25e" : "#78716c"}
              strokeWidth={edge.kind === "spouse" ? 2.5 : 1.5}
              className={cn(hidden || believed || edge.kind === "sibling" ? "wf-edge-dashed" : "wf-edge")}
              markerEnd={edge.kind === "oneway" || arrows ? "url(#wf-arrow)" : undefined}
            >
              <title>{`${face(edge.from)?.name} ${edge.label} ${face(edge.to)?.name}${more ? ` (${more})` : ""}`}</title>
            </path>
            {labels && !tree ? (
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
        if (blank?.has(ref)) {
          return (
            <g key={ref} className="wf-node" style={{ transform: `translate(${x}px, ${y}px)`, "--i": index } as React.CSSProperties} aria-hidden="true" data-testid="web-party-outline">
              <circle r={10} fill="none" stroke="#78716c" strokeOpacity={0.8} strokeWidth={1.5} strokeDasharray="3 4" />
            </g>
          );
        }
        const entry = face(ref);
        if (!entry) return null;
        const active = ref === picked;
        return (
          <g key={ref} className="wf-node" style={{ transform: `translate(${x}px, ${y}px)`, "--i": index } as React.CSSProperties}>
            <g className="wf-node-body cursor-pointer outline-none" onClick={() => onPick(ref)} role="button" aria-label={entry.name} tabIndex={0} onKeyDown={(event) => event.key === "Enter" && onPick(ref)}>
              <circle r={active ? 22 : 18} fill={tint(entry.color, 0.22)} stroke={entry.color} strokeWidth={active ? 3 : 1.5} className="wf-node-ring" />
              {entry.portrait ? (
                <>
                  <clipPath id={`wf-clip-${index}`}>
                    <circle r={active ? 19 : 15} />
                  </clipPath>
                  <image href={entry.portrait} x={-20} y={-20} width={40} height={40} clipPath={`url(#wf-clip-${index})`} preserveAspectRatio="xMidYMid slice" />
                </>
              ) : null}
              <text y={active ? 38 : 34} textAnchor="middle" className={cn("text-[12px]", active ? "fill-amber-100" : "fill-stone-300")}>
                {entry.name.length > 22 ? `${entry.name.slice(0, 21)}...` : entry.name}
              </text>
            </g>
          </g>
        );
      })}
    </svg>
  );
}

