import zlib from "node:zlib";

// The region a pop scare's picture changes in (issue 1343), as the greyscale
// PNG ComfyUI's LoadImageMask reads: white where the new thing is painted,
// black where the scene's picture stays, and a soft band between them.
//
// One region for every model and every scene, the large lower-middle ellipse
// measured on fourteen catalog models: where something rises from the water
// below a rail or lunges down a corridor at the viewer. A smaller region
// often came back with nothing in it, or a figure too small to frighten. A
// narrator is never asked where the scare goes: that would cost a local
// model's prompt, which #1349 removed the scare fields to save.
//
// The party is often standing in it. Picking an emptier spot from the
// picture's pixels was tried and does not hold: a rogue in black beside a
// moonlit pool reads as the darkest, plainest part of the frame. What keeps
// them whole is the repaint being told what the scene holds
// (scare-logic.ts repaintPrompt), so a hero inside the region is painted
// again beside the scare, not painted over.
export const TURN_REGION = { centerX: 0.5, centerY: 0.6, radiusX: 0.34, radiusY: 0.38, soften: 0.08 } as const;

// Smooth 0 to 1 between edge0 and edge1.
function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(zlib.crc32(body) >>> 0, body.length + 4);
  return out;
}

export function turnMaskPng(width: number, height: number): Buffer {
  const { centerX, centerY, radiusX, radiusY, soften } = TURN_REGION;
  const rx = radiusX * width;
  const ry = radiusY * height;
  // How far past the edge, in pixels, the softness reaches each way.
  const band = soften * width;
  const scale = Math.min(rx, ry);
  const rows: Buffer[] = [];
  for (let y = 0; y < height; y += 1) {
    const row = Buffer.alloc(width + 1);
    const ny = (y + 0.5 - centerY * height) / ry;
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5 - centerX * width) / rx;
      const outside = (Math.hypot(nx, ny) - 1) * scale;
      row[x + 1] = Math.round(255 * (1 - smoothstep(-band, band, outside)));
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  // 8-bit greyscale.
  header.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
