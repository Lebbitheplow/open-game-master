import { lazy, Suspense, useId } from "react";
import { HostSvgImage } from "@/components/ui/HostSvgImage";
import type { PitImage, PitLook } from "@/app/campaigns/[campaignId]/usePitPicture";

// The pits of a play board: one painted picture of them, or, without the
// painted sets, drawn ones, whose shapes are fetched when a board needs them.
const DrawnPits = lazy(() => import("@/app/campaigns/[campaignId]/battleMapPitDrawn").then((module) => ({ default: module.DrawnPits })));

export function BoardPits({ look, pits, terrain, width, side }: { look: PitLook; pits: readonly number[]; terrain: string; width: number; side: number }) {
  return look ? (
    <PitPainting look={look} pits={pits} width={width} side={side} />
  ) : (
    <Suspense fallback={<PitPainting look="soon" pits={pits} width={width} side={side} />}>
      <DrawnPits pits={pits} terrain={terrain} width={width} side={side} />
    </Suspense>
  );
}

// The painted pits over the board's picture, shown only where the ground is
// still a pit: the board may be a change ahead of the painting. A pit it has
// not painted yet is plain dark for that moment.
function PitPainting({ look, pits, width, side }: { look: Exclude<PitLook, null>; pits: readonly number[]; width: number; side: number }) {
  const clip = useId();
  const painted = look === "soon" ? null : look;
  const at = (index: number) => ({ x: (index % width) * side, y: Math.floor(index / width) * side });
  return (
    <g pointerEvents="none" data-pit={painted ? "painted" : "soon"}>
      {pits.filter((index) => !painted?.squares.has(index)).map((index) => <rect key={index} {...at(index)} width={side} height={side} fill="#120e0a" />)}
      {painted ? (
        <>
          <clipPath id={clip}>
            {pits.filter((index) => painted.squares.has(index)).map((index) => <rect key={index} {...at(index)} width={side} height={side} />)}
          </clipPath>
          <g clipPath={`url(#${clip})`}>
            <HostSvgImage {...place(painted, side)} />
          </g>
        </>
      ) : null}
    </g>
  );
}

const place = (look: PitImage, side: number) => ({ href: look.href, x: look.x * side, y: look.y * side, width: look.width * side, height: look.height * side, preserveAspectRatio: "none" });

// One square's own part of the painting, at the origin.
export function PitCrop({ look, index, width, side }: { look: PitImage; index: number; width: number; side: number }) {
  const from = `${(index % width) * side} ${Math.floor(index / width) * side} ${side} ${side}`;
  return (
    <svg width={side} height={side} viewBox={from}>
      <HostSvgImage {...place(look, side)} />
    </svg>
  );
}
