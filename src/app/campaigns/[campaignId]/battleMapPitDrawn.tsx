import { useId } from "react";
import { PIT_FADES, pitShapes, type PitFadeName } from "@/app/campaigns/[campaignId]/pitLook";

// A pit on a play board without the painted sets, in SVG (the shapes:
// pitLook.ts), loaded by a board that has one; a painted board has a picture
// of its pits (battleMapPit.tsx). The defs carry a prefix, so one board's pits
// never lean on a hidden one's.

const ENDS = {
  down: { x1: 0, y1: 0, x2: 0, y2: 1 },
  up: { x1: 0, y1: 1, x2: 0, y2: 0 },
  right: { x1: 0, y1: 0, x2: 1, y2: 0 },
  left: { x1: 1, y1: 0, x2: 0, y2: 0 },
} as const;

export function PitDefs({ prefix }: { prefix: string }) {
  return (
    <defs>
      {(Object.keys(PIT_FADES) as PitFadeName[]).map((name) => (
        <linearGradient key={name} id={`${prefix}-${name}`} {...ENDS[PIT_FADES[name].way]}>
          {PIT_FADES[name].stops.map(([at, colour, opacity]) => (
            <stop key={at} offset={at} stopColor={colour} stopOpacity={opacity} />
          ))}
        </linearGradient>
      ))}
    </defs>
  );
}

export function PitTile({ x, y, px, py, near, prefix }: { x: number; y: number; px: number; py: number; near: (dx: number, dy: number) => string; prefix: string }) {
  return (
    <g transform={`translate(${px} ${py})`} pointerEvents="none" data-pit="">
      {pitShapes(x, y, near).map((shape, index) => {
        switch (shape.kind) {
          case "box":
            return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill={shape.fill} />;
          case "fade":
            return <rect key={index} x={shape.x} y={shape.y} width={shape.w} height={shape.h} fill={`url(#${prefix}-${shape.fade})`} />;
          case "dot":
            return <ellipse key={index} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} fill={shape.fill} opacity={shape.opacity} />;
          case "line":
            return <line key={index} x1={shape.x1} y1={shape.y1} x2={shape.x2} y2={shape.y2} stroke={shape.stroke} strokeOpacity={shape.opacity} strokeWidth={shape.width} />;
        }
      })}
    </g>
  );
}

// Every pit of a board, each square knowing its neighbours.
export function DrawnPits({ pits, terrain, width, side }: { pits: readonly number[]; terrain: string; width: number; side: number }) {
  const prefix = useId();
  const charAt = (x: number, y: number) => (x < 0 || x >= width || y < 0 ? " " : (terrain[y * width + x] ?? " "));
  return (
    <>
      <PitDefs prefix={prefix} />
      {pits.map((index) => {
        const x = index % width;
        const y = Math.floor(index / width);
        return <PitTile key={index} x={x} y={y} px={x * side} py={y * side} near={(dx, dy) => charAt(x + dx, y + dy)} prefix={prefix} />;
      })}
    </>
  );
}
