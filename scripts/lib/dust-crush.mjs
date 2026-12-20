// The ambient dust tile, crushed to its bright cores ahead of time.
//
// The page used to do this in CSS on every frame: the painted tile is gold
// motes on near-black, and laid over the page as it is it hazed the whole
// background, so the layer wore
//   filter: contrast(9) brightness(0.42) grayscale(1) sepia(1) saturate(2.2)
// under mix-blend-mode: screen. A filter chain and a blend on a layer larger
// than the window, moving every frame, is the most expensive thing a browser
// can be asked to composite; Safari's engine repainted the whole window for
// it sixty times a second on every page.
//
// The same arithmetic, done once: each pixel goes through the five filters
// as the CSS spec defines them (on sRGB values, clamped after each), and what
// comes out is written as colour over transparency. `screen` over a backdrop
// b is b * (1 - s) + s per channel, which is plain source-over of a pixel
// whose alpha is s: the brightest channel becomes the alpha and the colour
// is divided by it, so the tile now paints the same gold pinpricks with no
// filter and no blend. (The other two channels differ from the blend by
// b * (alpha - s), under one 8-bit step on this app's dark pages.)

const clamp = (v) => Math.min(1, Math.max(0, v));

/**
 * One sRGB pixel (0..1 each) through the layer's old filter chain. The Noir
 * theme wore the chain without its last two filters, for grey motes
 * (themes/noir.css): `tone` "grey" stops there.
 */
export function crushPixel(r, g, b, tone = "gold") {
  // contrast(9)
  r = clamp((r - 0.5) * 9 + 0.5); g = clamp((g - 0.5) * 9 + 0.5); b = clamp((b - 0.5) * 9 + 0.5);
  // brightness(0.42)
  r *= 0.42; g *= 0.42; b *= 0.42;
  // grayscale(1)
  const grey = clamp(0.2126 * r + 0.7152 * g + 0.0722 * b);
  if (tone === "grey") return [grey, grey, grey];
  // sepia(1)
  r = clamp(grey * (0.393 + 0.769 + 0.189)); g = clamp(grey * (0.349 + 0.686 + 0.168)); b = clamp(grey * (0.272 + 0.534 + 0.131));
  // saturate(2.2)
  const s = 2.2;
  const r2 = clamp((0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b);
  const g2 = clamp((0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b);
  const b2 = clamp((0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b);
  return [r2, g2, b2];
}

/** Raw RGB or RGBA bytes in, straight-alpha RGBA bytes out, same size. */
export function crushDust(pixels, channels, tone = "gold") {
  const count = pixels.length / channels;
  const out = Buffer.alloc(count * 4);
  for (let i = 0; i < count; i += 1) {
    const [r, g, b] = crushPixel(pixels[i * channels] / 255, pixels[i * channels + 1] / 255, pixels[i * channels + 2] / 255, tone);
    const alpha = Math.max(r, g, b);
    if (alpha <= 0) continue;
    out[i * 4] = Math.round((r / alpha) * 255);
    out[i * 4 + 1] = Math.round((g / alpha) * 255);
    out[i * 4 + 2] = Math.round((b / alpha) * 255);
    out[i * 4 + 3] = Math.round(alpha * 255);
  }
  return out;
}
