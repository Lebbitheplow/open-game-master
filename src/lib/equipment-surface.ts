// Static, deterministic surface treatments. Work in the coordinates of
// the transparent painting, before the icon's crop, tilt or genre scaling.
// Allow room for the tips of flames and ice crystals outside the silhouette.
const SIDE = 256;
const PAD = 32;
const cache = new Map<string, HTMLCanvasElement>();
type Point = { x: number; y: number };
const clamp = (x: number) => Math.min(1, Math.max(0, x));

// Where the blade or head starts, in fractions of its visible bounds.
// Nonstandard paintings default to their own full silhouette.
const cuttingEdge: Record<string, [axis: "x" | "y", start: number]> = {
  longsword: ["y", .33], greatsword: ["x", .36], shortsword: ["x", .29],
  dagger: ["x", .4], scimitar: ["x", .26], rapier: ["x", .31], sickle: ["x", .43],
  mace: ["y", .62], battleaxe: ["y", .56], greataxe: ["y", .55], warhammer: ["y", .61],
  morningstar: ["x", .78], handaxe: ["x", .74], maul: ["x", .66], flail: ["x", .77],
  "light-hammer": ["x", .7], "war-pick": ["x", .67], spear: ["y", .64], pike: ["y", .65],
  trident: ["y", .65], halberd: ["y", .6], glaive: ["y", .68], lance: ["x", .33],
  javelin: ["x", .62], dart: ["x", .68], club: ["x", .49], greatclub: ["x", .49],
};

function finishSurface(ctx: CanvasRenderingContext2D, key: string, material: string, element: string, glow: string, compact: boolean) {
  const image = ctx.getImageData(0, 0, SIDE, SIDE);
  const p = image.data;
  const alpha = (x: number, y: number) => p[(y * SIDE + x) * 4 + 3] > 96;
  let left = SIDE, right = 0, top = SIDE, bottom = 0;
  for (let y = PAD; y < SIDE - PAD; y++) for (let x = PAD; x < SIDE - PAD; x++) {
    if (!alpha(x, y)) continue;
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  if (right <= left || bottom <= top) return;
  const edge = cuttingEdge[key.replace(/^weapon-/, "")];
  const blade = /^weapon-(?:longsword|greatsword|shortsword|scimitar|rapier|dagger)$/.test(key);
  const light = Number.parseInt(glow.slice(1), 16);
  const tint = [light >> 16, (light >> 8) & 255, light & 255];
  const ice = element === "cold", fire = element === "fire";
  const bolt = element === "lightning" || element === "thunder";
  const poison = element === "poison" || element === "acid";
  const armor = key.startsWith("armor-");
  const mail = key === "armor-chain-mail" || key === "armor-chain-shirt";
  const rim: Point[] = [], crest: Point[] = [], underside: Point[] = [];
  const span = Math.max(right - left, bottom - top);
  const scale = span / 180;
  let seed = 427;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const radius = Math.max(1, Math.round(2 * scale));
  for (let x = left; x <= right; x++) {
    let first = true;
    for (let y = top; y <= bottom; y++) {
      const i = (y * SIDE + x) * 4;
      if (!p[i + 3]) continue;
      const u = (x - left) / (right - left), v = (y - top) / (bottom - top);
      const focus = edge ? clamp(((edge[0] === "x" ? u : 1 - v) - edge[1]) * 18 + .5) : 1;
      if (!focus) continue;
      const boundary = !alpha(x - radius, y) || !alpha(x + radius, y) || !alpha(x, y - radius) || !alpha(x, y + radius);
      if (focus > .65 && alpha(x, y)) {
        if (first) crest.push({ x, y });
        if (boundary) rim.push({ x, y });
        if (poison && !alpha(x, y + 1)) underside.push({ x, y });
        first = false;
      }
      const luminance = (p[i] * .3 + p[i + 1] * .6 + p[i + 2] * .1) / 255;
      // Keep the underlying brushwork, rivets and shadows. A narrow
      // specular band moves across the steel, leaving leather trim warm.
      if (material) {
        const silver = material === "mithral";
        const trim = clamp((p[i] - p[i + 2] - 38) / 58);
        const shine = Math.pow(Math.max(0, Math.cos((u + v * .58) * 15)), 9);
        // Mithral is cool silver. Adamantine reflects green at grazing
        // angles, while the body of the metal stays almost black.
        const value = silver ? Math.pow(luminance, .8) * 1.2 : .035 + luminance ** (compact && mail ? 1.65 : 2.45) * .7;
        const rimLight = silver ? .1 : compact ? .52 : .35;
        const spec = (shine * (compact && !silver ? .29 : .18) + (boundary ? rimLight : 0)) * (.4 + luminance);
        // Push the blue midtones slightly at inventory size. Keep highlights white.
        const cool = compact ? .11 : .06;
        const metal = silver ? [value * (1 - cool) + spec, value + spec, value * (1 + cool) + spec]
          : [value + spec * .6, value + spec * 1.2, value + spec * .76];
        for (let c = 0; c < 3; c++) p[i + c] += (metal[c] * 255 - p[i + c]) * focus * (1 - trim * .73);
      }
      if (!element) continue;
      // Resolve features that would otherwise shrink below a pixel in
      // the inventory. Keep a continuous blade and a bright cutting edge.
      if (compact && (fire || ice || poison || bolt)) {
        const boost = blade ? (poison ? 60 : ice ? 49 : 24) + luminance * 22 : 0;
        const opacity = ice && armor ? .04 : fire ? .08 : boundary ? .48 : .16;
        for (let c = 0; c < 3; c++) {
          const lit = tint[c] * (.66 + luminance * .66);
          p[i + c] += focus * (boost + (lit - p[i + c]) * opacity);
        }
        continue;
      }
      const grain = random();
      const streak = Math.pow(Math.max(0, Math.sin(22 * u + 33 * v + Math.sin(17 * v))), 8);
      // Flame, electricity and rime have their own silhouettes. Keep the
      // metal visible beneath them, especially on a suit with many edges.
      const accent = fire || bolt || (ice && armor);
      const strength = accent ? 0 : poison ? .09 + streak * .1 : .2 + streak * .21;
      const edgeLight = accent ? (ice ? .42 : .3) : .7;
      const weight = focus * (boundary ? edgeLight : (strength + grain * .06) * (material ? .6 : 1));
      for (let c = 0; c < 3; c++) {
        const color = tint[c] * (.46 + luminance * .9) + (boundary ? 32 : 0);
        p[i + c] += weight * (color - p[i + c]);
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  if (!element || !rim.length) return;
  // Crystalline veins, embers and arcs are clipped to actual painted
  // pixels. The separate silhouettes below can extend beyond the edge.
  ctx.globalCompositeOperation = "source-atop";
  const veins = compact && (ice || fire || bolt || poison) ? 0 : ice ? (armor ? 6 : 14) : bolt ? 9 : 6;
  for (let n = 0; n < veins; n++) {
    const start = rim[Math.floor(random() * rim.length)];
    let { x, y } = start;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const angle = Math.atan2(128 - y, 128 - x) + random() * 1.8 - .9;
    for (let k = 0; k < 5; k++) {
      const a = angle + (random() - .5) * 2.3;
      x += Math.cos(a) * scale * (bolt ? 10 : 5);
      y += Math.sin(a) * scale * (bolt ? 10 : 5);
      if (edge && (edge[0] === "x" ? (x - left) / (right - left) : (bottom - y) / (bottom - top)) < edge[1]) break;
      ctx.lineTo(x, y);
    }
    ctx.strokeStyle = glow;
    ctx.lineWidth = (bolt ? 6 : 2) * scale;
    ctx.globalAlpha = .55;
    ctx.stroke();
    ctx.globalAlpha = bolt || ice ? .85 : .52;
    ctx.lineWidth = (bolt ? 2.1 : .85) * scale;
    ctx.strokeStyle = fire ? "#fff18c" : "#f4fdff";
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  if (fire) {
    // Flames rise from the upper contour. Offset their roots a little
    // onto the steel so even a very narrow blade catches the light.
    ctx.globalCompositeOperation = "destination-over";
    for (let n = 0; n < crest.length; n += Math.max(2, Math.round(scale * (compact ? 14 : 4 + random() * 5)))) {
      const { x, y } = crest[n];
      const h = scale * (compact ? 16 + random() * 16 : 9 + random() * 24) * (key === "weapon-scimitar" ? .73 : 1);
      const w = scale * (compact ? 9 : 3 + random() * 6);
      const lean = (random() - .65) * h * .7;
      ctx.beginPath();
      ctx.moveTo(x - w, y + 3);
      ctx.bezierCurveTo(x - w, y - h * .52, x + lean + w, y - h * .53, x + lean, y - h);
      ctx.bezierCurveTo(x + lean + 2 * w, y - h * .53, x, y - h * .45, x + w, y + 3);
      const fill = ctx.createLinearGradient(x, y + 2, x, y - h);
      fill.addColorStop(0, "#fff5ac");
      fill.addColorStop(.23, "#ffc133");
      fill.addColorStop(.56, "#ff5b09e6");
      fill.addColorStop(1, "#ef32083d");
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.fillStyle = "#ffbd56";
      ctx.beginPath();
      ctx.arc(x + lean, y - h - 3 * scale, random() * 1.55 * scale, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (bolt) {
    // Short forks bridge adjacent points on the head or blade.
    for (let n = 0; n < 3; n++) {
      const start = rim[Math.floor(rim.length * (n + .25) / 3)];
      const end = rim[Math.floor(rim.length * (n + .87) / 3)];
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      for (let k = 1; k < 6; k++) {
        ctx.lineTo(start.x + (end.x - start.x) * k / 6 + (random() - .5) * scale * 14,
          start.y + (end.y - start.y) * k / 6 + (random() - .7) * scale * 28);
      }
      ctx.lineTo(end.x, end.y);
      ctx.lineWidth = (compact ? 10 : 5) * scale;
      ctx.strokeStyle = glow + "b0";
      ctx.stroke();
      ctx.lineWidth = (compact ? 4 : 1.8) * scale;
      ctx.strokeStyle = "#fafaff";
      ctx.stroke();
    }
  } else if (ice) {
    // Frost settles along the top of the pauldrons or shield lip.
    if (compact && armor) {
      // One readable cap of frost with spaced icicles instead of tiny
      // crystals all around the armor. Keep the underlying metal visible.
      const depth = (key === "armor-plate" ? 8 : 16) * scale;
      for (const { x, y } of crest) {
        ctx.fillStyle = "#28ccff";
        ctx.fillRect(x, y - 2, 1, depth);
        ctx.fillStyle = "#e2fcff";
        ctx.fillRect(x, y - 3, 1, depth * .45);
      }
      for (let k = 0; k < 5; k++) {
        const { x, y } = crest[Math.floor((k + .5) * crest.length / 5)];
        ctx.fillStyle = "#89f3ff";
        ctx.beginPath();
        ctx.moveTo(x - depth * .53, y + 1);
        ctx.lineTo(x + depth * .53, y + 1);
        ctx.lineTo(x, y + depth * (k % 2 ? 2.7 : 1.8));
        ctx.fill();
      }
    } else if (armor) for (const { x, y } of crest) {
      ctx.fillStyle = "#c2f6ffbf";
      ctx.fillRect(x, y - 1, 1, scale * (2 + random() * 5));
      if (random() < .09) {
        ctx.beginPath();
        ctx.moveTo(x - 2, y);
        ctx.lineTo(x + 2, y);
        ctx.lineTo(x, y + (8 + random() * 12) * scale);
        ctx.fill();
      }
    }
    for (let n = 0; !compact && n < 22; n++) {
      const { x, y } = rim[Math.floor(random() * rim.length)];
      const a = Math.atan2(y - 128, x - 128) + (random() - .5) * 1.9;
      const len = (3 + random() * (armor ? 5 : 8)) * scale;
      const dx = Math.cos(a) * len, dy = Math.sin(a) * len;
      for (const side of [-1, 1]) {
        ctx.fillStyle = side === 1 ? "#83dfffce" : "#e8fcfff2";
        ctx.beginPath();
        ctx.moveTo(x - dx * .28, y - dy * .28);
        ctx.lineTo(x + dx, y + dy);
        ctx.lineTo(x - side * dy * .23, y + side * dx * .23);
        ctx.fill();
      }
    }
  } else if (poison && underside.length) {
    // Beads hang from the lower edge of the blade.
    const drops = compact ? 2 : 4;
    for (let n = 0; n < drops; n++) {
      const { x, y } = underside[Math.floor(underside.length * (n + .5) / drops)];
      const h = scale * (compact ? 25 : 9 + random() * 17), w = scale * (compact ? 8 : 4);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.moveTo(x - w, y - 1);
      ctx.bezierCurveTo(x + w, y + h / 4, x - w * 2, y + h, x, y + h);
      ctx.bezierCurveTo(x + w * 2, y + h, x - w, y + h / 4, x + w, y - 1);
      ctx.fill();
      ctx.fillStyle = "#efffd4";
      ctx.fillRect(x - scale, y + h - 4 * scale, 2 * scale, 3 * scale);
    }
  }
  ctx.globalCompositeOperation = "source-over";
  if (compact && (ice || fire || bolt || poison)) return;
  for (let n = 0; n < (ice ? 10 : 5); n++) {
    const { x, y } = rim[Math.floor(random() * rim.length)];
    const r = (1 + random() * 4) * scale;
    ctx.fillStyle = fire ? "#ffea80" : "#fcffff";
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const d = k % 2 ? r * .26 : r;
      ctx.lineTo(x + d * Math.cos(k * Math.PI / 4), y + d * Math.sin(k * Math.PI / 4));
    }
    ctx.fill();
  }
}

// One small, bounded cache across shop and sheet. No new assets, timers
// or saved item state. Leave the original image visible on any failure.
export function paintEquipment(img: HTMLImageElement, canvas: HTMLCanvasElement) {
  const { base = "", material = "", element = "", glow = "" } = canvas.dataset;
  const compact = canvas.dataset.compact === "true";
  const id = [img.src, img.style.filter, base, material, element, glow, compact].join("|");
  const ctx = canvas.getContext("2d");
  if (!ctx || !img.naturalWidth) return;
  try {
    let layer = cache.get(id);
    if (!layer) {
      layer = document.createElement("canvas");
      layer.width = layer.height = SIDE;
      const brush = layer.getContext("2d", { willReadFrequently: true });
      if (!brush) return;
      const ratio = (SIDE - 2 * PAD) / Math.max(img.naturalWidth, img.naturalHeight);
      const w = img.naturalWidth * ratio, h = img.naturalHeight * ratio;
      if (img.style.filter) brush.filter = img.style.filter;
      brush.drawImage(img, (SIDE - w) / 2, (SIDE - h) / 2, w, h);
      brush.filter = "none";
      finishSurface(brush, base, material, element, glow, compact);
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(id, layer);
    }
    ctx.clearRect(0, 0, SIDE, SIDE);
    ctx.drawImage(layer, 0, 0);
    img.style.opacity = "0";
    canvas.style.visibility = "visible";
  } catch {
    // Canvas readback may be unavailable for a cross-origin asset.
    img.style.opacity = "";
    canvas.style.visibility = "hidden";
  }
}
