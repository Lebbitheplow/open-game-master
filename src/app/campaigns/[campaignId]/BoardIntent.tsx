"use client";

import { Crosshair, Footprints, Sparkles, Swords, Zap } from "lucide-react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { TILE } from "@/app/campaigns/[campaignId]/battleMapCells";
import { TokenFace } from "@/app/campaigns/[campaignId]/BoardChrome";
import type { StageToken } from "@/app/campaigns/[campaignId]/BoardStage";
import {
  INTENT_TOAST_MARGIN,
  intentArc,
  intentSentence,
  intentToastTop,
  visibleIntents,
  type FrameBox,
  type TokenIntent,
} from "@/lib/battlemap/intent";

// Enemy intent on the board (docs/visual-overhaul-plan.md 5.6): a breathing
// badge over each enemy that means to do something, the diamond-scale arc to
// its mark, and the sentence spelled out, on hover, focus or a press.
//
// Display only. The board draws exactly the intents its projection was sent
// and nothing else: it never derives one, and it drops any that names a
// token the viewer cannot see (src/lib/battlemap/intent.ts). The engine does
// not send intents yet, so on today's server this renders nothing.

const GLYPH = {
  melee: Swords,
  ranged: Crosshair,
  spell: Sparkles,
  move: Footprints,
  other: Zap,
} as const;

// The board frame's own chrome (BoardChrome.tsx, and BattleMapPanel.tsx for
// the GM's timer and the corner): the order, the turn's pips and plate, the
// timer, End turn and the camera's buttons. The sentence stands clear of it.
const FRAME_CHROME = '.board-turn-hud > :not(.board-eyebrow), [data-tour="battle-initiative"], .board-timer, .board-corner > *';
// The turn's heading gives way when no band is free: the order says whose
// turn it is too.
const FRAME_YIELDING = ".board-turn-hud > .board-eyebrow";

// The sentence on a narrow board (a phone, the side panel): in the board's
// frame, not on the map. The map's own layer moves and grows with the
// camera, so a sentence drawn on it ran under the turn's pips and off the
// frame's edge. Here it wraps to the frame's width and takes a band the
// chrome leaves free (intent.ts intentToastTop), measured as it is lit and
// again whenever the frame, the chrome or its own words change size or settle. It
// carries no faces: the lit badge and its arc show who and whom, and two
// faces cost a phone a line of the sentence.
function FramedSentence({ frame, children }: { frame: HTMLElement; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number | null>(null);
  useLayoutEffect(() => {
    const toast = ref.current;
    if (!toast) {
      return;
    }
    const chrome = [...frame.querySelectorAll<HTMLElement>(FRAME_CHROME)];
    const yielding = [...frame.querySelectorAll<HTMLElement>(FRAME_YIELDING)];
    const place = () => {
      const edge = frame.getBoundingClientRect();
      // The enlarged board grows open, and what is measured meanwhile is
      // that much smaller than what it is laid out as: read in the frame's
      // own pixels, the sentence lands clear of the plate and not on it.
      const scale = edge.width / frame.offsetWidth || 1;
      const within = (node: HTMLElement): FrameBox => {
        const box = node.getBoundingClientRect();
        return { left: (box.left - edge.left) / scale, top: (box.top - edge.top) / scale, right: (box.right - edge.left) / scale, bottom: (box.bottom - edge.top) / scale };
      };
      const drawn = (box: FrameBox) => box.right > box.left && box.bottom > box.top;
      const own = within(toast);
      setTop(
        intentToastTop(
          { left: own.left, right: own.right, height: own.bottom - own.top },
          chrome.map(within).filter(drawn),
          edge.height / scale,
          yielding.map(within).filter(drawn),
        ),
      );
    };
    place();
    const watch = new ResizeObserver(place);
    for (const node of [frame, toast, ...chrome, ...yielding]) {
      watch.observe(node);
    }
    // A plate still sliding in changes place and not size, so its arrival is
    // heard of here.
    frame.addEventListener("animationend", place);
    frame.addEventListener("transitionend", place);
    return () => {
      watch.disconnect();
      frame.removeEventListener("animationend", place);
      frame.removeEventListener("transitionend", place);
    };
  }, [frame]);
  return createPortal(
    <div
      ref={ref}
      role="status"
      // Laid out before it is placed, so the first frame drawn is already
      // clear of the chrome.
      style={{ top: top ?? INTENT_TOAST_MARGIN, visibility: top === null ? "hidden" : undefined }}
      className="intent-toast intent-toast-framed pointer-events-none absolute inset-x-0 z-10 mx-auto w-max max-w-[calc(100%-1rem)] rounded-[14px] border border-[rgba(220,38,38,0.5)] bg-[rgba(8,6,18,0.94)] px-3 py-1.5 text-center font-serif text-[12.5px] leading-snug text-[#e9e6f4] shadow-[0_8px_24px_rgba(4,2,12,0.6)] @md:hidden"
    >
      {children}
    </div>,
    frame,
  );
}

export function IntentLayer({
  intents,
  tokens,
  footprints,
  boardWidth,
  boardHeight,
  round,
  picking = false,
  faceOf,
}: {
  intents: TokenIntent[] | null | undefined;
  tokens: StageToken[];
  footprints: Record<string, number>;
  boardWidth: number;
  boardHeight: number;
  round?: number;
  // A square is being picked: the badges let the taps through to the squares
  // they stand over, a handful of them on a phone's wide board.
  picking?: boolean;
  faceOf: (token: StageToken) => Array<string | null | undefined>;
}) {
  const [litId, setLitId] = useState<string | null>(null);
  // The board's frame this layer is drawn in: the panel's or the enlarged
  // board's. A layer drawn in no frame keeps its sentence on the map.
  const [frame, setFrame] = useState<HTMLElement | null>(null);
  const findFrame = useCallback((node: HTMLDivElement | null) => setFrame(node?.closest<HTMLElement>(".board-view") ?? null), []);
  const t = useT();
  const byId = useMemo(() => new Map(tokens.map((token) => [token.id, token])), [tokens]);
  const shown = useMemo(
    () => visibleIntents(intents, tokens.map((token) => token.id), round),
    [intents, tokens, round],
  );
  if (!shown.length) {
    return null;
  }
  const centre = (token: StageToken) => {
    const footprint = footprints[token.id] ?? 1;
    return { x: (token.x + footprint / 2) * TILE, y: (token.y + footprint / 2) * TILE };
  };
  const lit = shown.find((intent) => intent.actorTokenId === litId) ?? null;
  const litActor = lit ? byId.get(lit.actorTokenId) : undefined;
  const litTarget = lit?.targetTokenId ? byId.get(lit.targetTokenId) : undefined;
  const arc = litActor && litTarget ? intentArc(centre(litActor), centre(litTarget)) : null;

  return (
    <div ref={findFrame} className="pointer-events-none absolute inset-0 z-10" data-layer="intent">
      {arc ? (
        <svg
          viewBox={`0 0 ${boardWidth * TILE} ${boardHeight * TILE}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          className="absolute inset-0 size-full"
        >
          {arc.scales.map((scale, index) => (
            <polygon
              key={index}
              points={`${scale.x.toFixed(1)},${(scale.y - scale.size).toFixed(1)} ${(scale.x + scale.size).toFixed(1)},${scale.y.toFixed(1)} ${scale.x.toFixed(1)},${(scale.y + scale.size).toFixed(1)} ${(scale.x - scale.size).toFixed(1)},${scale.y.toFixed(1)}`}
              fill={scale.tone}
              className="intent-scale"
              style={{ animationDelay: `${scale.delay}ms` }}
            />
          ))}
          <polygon points={arc.head} fill="#dc2626" className="intent-scale" style={{ animationDelay: `${arc.headDelay}ms` }} />
        </svg>
      ) : null}
      {shown.map((intent) => {
        const actor = byId.get(intent.actorTokenId);
        if (!actor) {
          return null;
        }
        const target = intent.targetTokenId ? byId.get(intent.targetTokenId) : undefined;
        const footprint = footprints[actor.id] ?? 1;
        const isLit = litId === actor.id;
        const Icon = GLYPH[intent.verbKind ?? "melee"] ?? Swords;
        const likely = intent.source === "likely";
        return (
          <button
            key={actor.id}
            type="button"
            aria-label={intentSentence(intent, actor.name, target?.name, t)}
            aria-pressed={isLit}
            data-lit={isLit}
            onPointerEnter={(event) => {
              if (event.pointerType === "mouse") setLitId(actor.id);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType === "mouse") setLitId(null);
            }}
            onFocus={() => setLitId(actor.id)}
            onBlur={() => setLitId(null)}
            // A press is the phone's hover: it holds the arc until pressed again.
            onClick={(event) => {
              event.stopPropagation();
              setLitId((current) => (current === actor.id ? null : actor.id));
            }}
            className={cn(
              picking ? "pointer-events-none opacity-60" : "pointer-events-auto",
              "intent-badge absolute flex cursor-help items-center gap-1 rounded-full border bg-[rgba(8,6,18,0.9)] py-0.5 pl-0.5 pr-1.5",
              isLit ? "border-[#f87171]" : "border-[rgba(220,38,38,0.5)]",
              likely && !isLit && "border-dashed",
            )}
            style={{
              left: `${((actor.x + footprint / 2) / boardWidth) * 100}%`,
              // Above the figure, except along the top rows, where the initiative
              // rail would cover it: there it hangs below instead.
              // Clear of it by its own half height at least: on a long board at
              // rest a square is smaller than the badge.
              top:
                actor.y < 2
                  ? `calc(${((actor.y + footprint) / boardHeight) * 100}% + max(${(0.34 / boardHeight) * 100}%, 12px))`
                  : `calc(${(actor.y / boardHeight) * 100}% - max(${(0.34 / boardHeight) * 100}%, 12px))`,
            }}
          >
            <span
              className="flex size-[15px] flex-none items-center justify-center rounded-full"
              style={{ background: isLit ? "#dc2626" : "rgba(220,38,38,.35)" }}
            >
              <Icon className="size-2.5" strokeWidth={2.4} style={{ color: isLit ? "#fff" : "#fca5a5" }} />
            </span>
            <span className="font-mono text-(length:--text-mark) leading-none" style={{ color: isLit ? "#fecaca" : "#f87171" }}>
              {typeof intent.expected === "number" ? intent.expected : likely ? "?" : "!"}
            </span>
          </button>
        );
      })}
      {lit && litActor ? (
        <>
          <div
            role="status"
            // Where the board is wide the sentence stays on the map, between
            // the order and the turn's heading. Narrower, the frame has it.
            className={cn(
              "intent-toast absolute left-1/2 top-3 z-10 max-w-[92%] items-center gap-2 rounded-full border border-[rgba(220,38,38,0.5)] bg-[rgba(8,6,18,0.94)] py-[5px] pl-[5px] pr-[11px] shadow-[0_8px_24px_rgba(4,2,12,0.6)]",
              frame ? "hidden @md:flex" : "flex",
            )}
          >
            <TokenFace
              candidates={faceOf(litActor)}
              name={litActor.name}
              enemy
              className="size-6 rounded-full border border-[rgba(220,38,38,0.7)]"
            />
            <span className="intent-words min-w-0 truncate font-serif text-[12.5px] text-[#e9e6f4]">
              {intentSentence(lit, litActor.name, litTarget?.name, t)}
            </span>
            {litTarget ? (
              <TokenFace
                candidates={faceOf(litTarget)}
                name={litTarget.name}
                className="size-6 rounded-full border border-[rgba(227,193,92,0.6)]"
              />
            ) : null}
          </div>
          {frame ? (
            <FramedSentence frame={frame}>
              <span className="intent-words">{intentSentence(lit, litActor.name, litTarget?.name, t)}</span>
            </FramedSentence>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
