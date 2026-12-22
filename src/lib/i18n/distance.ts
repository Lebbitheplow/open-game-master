// Distances in the reader's own unit (issue 1493). The rules count in feet
// on the 5-foot grid, and so do the engine, the tools and the model; only
// the number a reader sees changes. French, German and Spanish readers see
// metres, as their translated rulebooks give them (src/lib/rulebook/
// srd-5.1-fr.json: "Votre vitesse de base au sol est de 9 m"); every other
// language keeps feet, as its rulebook does.
//
// The convention is the translated SRDs': one 5-foot square is 1.5 m, so
// 30 ft is 9 m and 60 ft is 18 m, not the 1.524 of a tape measure. Every
// distance on the grid then converts exactly, and two readers of the same
// board never disagree about a square. Pure and dependency-free: the
// translator and the input fields both import it.

// The interface languages whose rulebooks count in metres, each with the
// table language of the same name (a table's narration is shared, so the
// narrator speaks the table's unit: src/lib/dm/table-language-logic.ts).
const METRIC: Record<string, string> = { fr: "french", es: "spanish", de: "german" };

export function readsMetres(locale: string | undefined): boolean {
  return Boolean(locale && Object.hasOwn(METRIC, locale));
}

export function tableReadsMetres(language: string | undefined): boolean {
  return Boolean(language && Object.values(METRIC).includes(language));
}

// 1.5 m to each 5 ft, rounded to the tenth: integer feet give it exactly.
export function metresFromFeet(feet: number): number {
  return Math.round(feet * 3) / 10;
}

// A distance typed in metres, back in the feet the rules keep. On the grid
// (step 5) it lands on the nearest square, so 9 m is 30 ft and 10 m is 35 ft
// (shown again as 10,5 m); off it, on the nearest foot.
export function feetFromMetres(metres: number, step = 5): number {
  const feet = metres / 0.3;
  return step >= 5 ? Math.round(feet / 5) * 5 : Math.round(feet);
}

// A number in the reader's own way of writing one: "1,5" in French.
export function formatNumber(locale: string, value: number): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);
}

// The placeholders of an English line that stand for a distance in feet:
// one followed by its unit ("{feet} ft", "{speed} feet", "{feet}-foot",
// "{feet}-ft"), or a run of them sharing one ("{range}/{long} ft",
// "{reach} / {range} ft").
// Read from the English, which every catalog is keyed by, so a translator
// never marks anything: their line only says "m" where the English says ft.
const RUN = /\{(\w+)\}((?:\s?\/\s?\{\w+\})*)(?:\s?(?:ft\b\.?|feet\b|foot\b)|-(?:foot|ft)\b)/g;
const SLOT = /\{(\w+)\}/g;
const slotsByLine = new Map<string, readonly string[]>();

export function distanceSlots(english: string): readonly string[] {
  const cached = slotsByLine.get(english);
  if (cached) return cached;
  const names = new Set<string>();
  for (const match of english.matchAll(RUN)) {
    names.add(match[1]);
    for (const more of match[2].matchAll(SLOT)) names.add(more[1]);
  }
  const slots = [...names];
  slotsByLine.set(english, slots);
  return slots;
}

const NUMERIC = /^\d+(?:\.\d+)?$/;

// The values of a translated line with each distance in metres. Only a
// number is converted: a slot handed words ("touch") is left as it came.
export function inMetres<V extends Record<string, unknown>>(locale: string, english: string, vars: V): V {
  const slots = distanceSlots(english);
  if (!slots.length) return vars;
  let out: Record<string, unknown> | null = null;
  for (const name of slots) {
    const raw = vars[name];
    const feet = typeof raw === "number" ? raw : typeof raw === "string" && NUMERIC.test(raw.trim()) ? Number(raw) : NaN;
    if (!Number.isFinite(feet)) continue;
    out ??= { ...vars };
    out[name] = formatNumber(locale, metresFromFeet(feet));
  }
  return (out ?? vars) as V;
}
