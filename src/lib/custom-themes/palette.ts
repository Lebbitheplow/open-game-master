// A whole theme's colours from the two a player picks (docs/custom-themes.md):
// one for surfaces, one for the accent. Each shade keeps the lightness the
// built-in themes agree on, which is what makes text legible, and takes its
// hue and strength from the pick. Pure: no imports and no I/O, so the server,
// the editor's live sample and the tests all work from the same numbers.

export type ThemeColors = { surface: string; accent: string };
type Mode = "dark" | "light";
type Lch = { l: number; c: number; h: number };
type Ladder = Record<string, readonly [lightness: number, chroma: number]>;

const HEX = /^#[0-9a-f]{6}$/;
export const isThemeColor = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

// The middle lightness and strength of every shade across the 21 built-in
// themes, in OKLCH (lightness 0 to 1, then chroma).
const STONE: Record<Mode, Ladder> = {
  dark: {
    950: [0.185, 0.018], 900: [0.22, 0.025], 800: [0.274, 0.031], 700: [0.359, 0.038], 600: [0.531, 0.038], 500: [0.736, 0.027],
    400: [0.785, 0.023], 300: [0.849, 0.02], 200: [0.904, 0.017], 100: [0.945, 0.012], 50: [0.974, 0.007],
  },
  light: {
    950: [0.973, 0.01], 900: [0.934, 0.014], 800: [0.889, 0.02], 700: [0.79, 0.031], 600: [0.604, 0.036], 500: [0.434, 0.031],
    400: [0.397, 0.029], 300: [0.334, 0.025], 200: [0.28, 0.024], 100: [0.226, 0.019], 50: [0.183, 0.014],
  },
};
const ACCENT: Record<Mode, Ladder> = {
  dark: {
    950: [0.23, 0.042], 900: [0.303, 0.062], 800: [0.399, 0.083], 700: [0.492, 0.102], 600: [0.59, 0.108], 500: [0.7, 0.119],
    400: [0.796, 0.107], 300: [0.864, 0.084], 200: [0.909, 0.052], 100: [0.947, 0.03], 50: [0.977, 0.014],
  },
  light: {
    950: [0.955, 0.019], 900: [0.908, 0.034], 800: [0.832, 0.063], 700: [0.711, 0.088], 600: [0.547, 0.101], 500: [0.466, 0.092],
    400: [0.405, 0.086], 300: [0.35, 0.073], 200: [0.298, 0.061], 100: [0.246, 0.05], 50: [0.2, 0.04],
  },
};
const PAGE: Record<Mode, { background: readonly [number, number]; foreground: readonly [number, number] }> = {
  dark: { background: [0.166, 0.013], foreground: [0.931, 0.017] },
  light: { background: [0.931, 0.015], foreground: [0.245, 0.022] },
};

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const linearOf = (hex: string) => [1, 3, 5].map((at) => toLinear(parseInt(hex.slice(at, at + 2), 16) / 255));

export function lchOf(hex: string): Lch {
  const [r, g, b] = linearOf(hex);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, c: Math.hypot(a, bb), h: Math.atan2(bb, a) };
}

function channels({ l, c, h }: Lch): number[] {
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ];
}

// The colour as a screen can show it: a shade too strong for its lightness
// gives up strength, never lightness, so legibility is not traded away.
export function hexOf(color: Lch): string {
  let c = color.c;
  let rgb = channels(color);
  while (c > 0 && rgb.some((v) => v < -1e-4 || v > 1.0001)) {
    c = Math.max(0, c - 0.004);
    rgb = channels({ ...color, c });
  }
  return `#${rgb.map((v) => Math.round(255 * toGamma(Math.min(1, Math.max(0, v)))).toString(16).padStart(2, "0")).join("")}`;
}

export function contrastOf(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = linearOf(hex);
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [high, low] = [light(a), light(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
}

// How strong the pick is against what the built-in themes use at the same
// lightness. A near-black navy and a mid blue then give the same navy theme,
// though the first holds far less colour as a number.
function strengthOf({ l, c }: Lch, ladders: Record<Mode, Ladder>, most: number): number {
  const steps = [...Object.values(ladders.dark), ...Object.values(ladders.light)];
  const nearest = steps.reduce((best, step) => (Math.abs(step[0] - l) < Math.abs(best[0] - l) ? step : best));
  return Math.min(most, c / nearest[1]);
}

export type Palette = Record<string, string>;

// The pairs a reader meets most, and the only ones nudged: text on the page,
// quiet text on a raised panel and on an inset, and the label on an accent.
const READ_PAIRS = [
  ["--foreground", "--background"],
  ["--color-stone-400", "--color-stone-800"],
  ["--color-stone-500", "--color-stone-950"],
  ["--color-amber-950", "--color-amber-300"],
] as const;
export const READABLE = 4.5;

export function themePalette(colors: ThemeColors, mode: Mode): Palette {
  const surface = lchOf(colors.surface);
  const accent = lchOf(colors.accent);
  const surfaceStrength = strengthOf(surface, STONE, 2.2);
  const accentStrength = strengthOf(accent, ACCENT, 2.2);
  const shades: Record<string, Lch> = {
    "--background": { l: PAGE[mode].background[0], c: PAGE[mode].background[1] * surfaceStrength, h: surface.h },
    "--foreground": { l: PAGE[mode].foreground[0], c: PAGE[mode].foreground[1] * surfaceStrength, h: surface.h },
  };
  for (const [step, [l, c]] of Object.entries(STONE[mode])) shades[`--color-stone-${step}`] = { l, c: c * surfaceStrength, h: surface.h };
  for (const [step, [l, c]] of Object.entries(ACCENT[mode])) shades[`--color-amber-${step}`] = { l, c: c * accentStrength, h: accent.h };
  for (const [front, back] of READ_PAIRS) {
    const text = shades[front];
    const step = text.l > shades[back].l ? 0.01 : -0.01;
    while (contrastOf(hexOf(text), hexOf(shades[back])) < READABLE && text.l > 0 && text.l < 1) text.l = Math.min(1, Math.max(0, text.l + step));
  }
  return Object.fromEntries(Object.entries(shades).map(([name, shade]) => [name, hexOf(shade)]));
}

// The label every painted key carries (theme-materials.css, theme-session.css).
export const KEY_LABEL = "#f4f4da";

// The painted surfaces that have a fixed colour in the shared stylesheets or
// in a built-in theme's own: the send key's green, the main key's brown, the
// gold fittings. A recoloured theme sets every one from its own two colours.
// The health bar is left at the app's green, because it carries a meaning.
export function themeMaterials(colors: ThemeColors): Palette {
  const accent = lchOf(colors.accent);
  const strength = strengthOf(accent, ACCENT, 2.2);
  const metal = (l: number, c: number) => hexOf({ l, c: c * Math.min(1.2, strength), h: accent.h });
  const key = (l: number) => hexOf({ l, c: 0.085 * strength, h: accent.h });
  const mix = (token: string, share: number) => `color-mix(in srgb, var(${token}) ${share}%, transparent)`;
  const wash = (top: string, bottom: string) => `linear-gradient(${top}, ${bottom})`;
  const send = wash(key(0.42), key(0.3));
  return {
    "--material-inset": "var(--color-stone-950)",
    "--material-paper": "var(--color-stone-900)",
    "--material-metal": "var(--color-amber-200)",
    "--material-edge": "var(--color-amber-600)",
    "--material-panel-wash": wash(mix("--color-stone-900", 85), mix("--color-stone-950", 90)),
    "--material-control-wash": wash(mix("--color-stone-800", 72), mix("--color-stone-900", 85)),
    "--material-body-wash": wash(mix("--background", 94), mix("--background", 94)),
    "--material-rail-wash": wash(mix("--color-stone-900", 44), mix("--color-stone-900", 44)),
    "--material-primary-wash": wash(`${key(0.42)}eb`, `${key(0.3)}f2`),
    "--material-send-wash": send,
    "--material-send-edge": "var(--color-amber-400)",
    "--material-chosen-wash": send,
    "--material-vital-fill": "linear-gradient(90deg, #668449, #b9d88e)",
    "--material-metal-finish": `linear-gradient(135deg, ${metal(0.9, 0.07)}, ${metal(0.6, 0.09)} 48%, ${metal(0.84, 0.08)} 51%, ${metal(0.46, 0.08)})`,
    "--material-metal-ink": metal(0.22, 0.03),
    "--material-scrim": `linear-gradient(${mix("--background", 65)}, ${mix("--background", 40)} 45%, ${mix("--background", 80)})`,
    "--appearance-motif": "radial-gradient(circle at 25% 25%, var(--color-amber-400) 1px, transparent 1.5px)",
    "--appearance-motif-size": "40px 40px",
    // One small light a built-in theme keeps for its focus ring.
    "--depths-wrong": "var(--color-amber-400)",
    "--gaslight-flame": "var(--color-amber-400)",
    "--meltdown-glow": "var(--color-amber-400)",
    "--ossuary-wisp": "var(--color-amber-400)",
  };
}

// Colours the app keeps for a meaning, as hues in degrees. An accent that
// sits on one makes a main button look like a warning or a full health bar.
const MEANINGS = [
  { id: "danger", from: 12, to: 40 },
  { id: "success", from: 132, to: 162 },
] as const;
export type AccentClash = (typeof MEANINGS)[number]["id"];

export function accentClash(accent: string): AccentClash | null {
  const { c, h } = lchOf(accent);
  if (c < 0.08) return null;
  const degrees = ((h * 180) / Math.PI + 360) % 360;
  return MEANINGS.find((entry) => degrees >= entry.from && degrees <= entry.to)?.id ?? null;
}