import { cn } from "@/lib/cn";

// The app's mark at the size of a header: line for line the gold d20 of the
// app icon (src/app/icon.svg) and of the sign-in page
// (public/assets/ui/d20-mark.svg), so the logo is one drawing everywhere.
// Drawn inline, so it takes the theme's gold from its text color (world.css
// .d20-mark). The 20 is outlines, not type: a device without the font would
// draw it at another size. The client's top row has the same paths
// (src/renderer/dom.ts brandMark).
export function D20Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="8.5 5 47 54" className={cn("d20-mark", className)} aria-hidden="true" focusable="false">
      <path
        d="M32 7 L53 19.5 L53 44.5 L32 57 L11 44.5 L11 19.5 Z M14.5 22 L49.5 22 L32 52.5 Z M32 7 L14.5 22 M32 7 L49.5 22 M11 44.5 L32 52.5 M53 44.5 L32 52.5"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinejoin="round"
      />
      <path
        d="M31.36 36.5H25.13V35.12Q25.76 34.44 26.29 33.91Q27.47 32.75 28.01 32.09Q28.55 31.42 28.8 30.71Q29.06 30 29.06 29.1Q29.06 28.3 28.67 27.81Q28.28 27.32 27.63 27.32Q27.18 27.32 26.91 27.41Q26.64 27.51 26.41 27.7L26.1 29.12H25.46V26.88Q26.05 26.75 26.61 26.66Q27.17 26.57 27.83 26.57Q29.44 26.57 30.3 27.23Q31.17 27.9 31.17 29.13Q31.17 29.9 30.91 30.53Q30.65 31.15 30.1 31.75Q29.55 32.34 27.9 33.68Q27.27 34.19 26.54 34.84H31.36ZM38.93 31.55Q38.93 36.65 35.71 36.65Q34.15 36.65 33.36 35.34Q32.57 34.04 32.57 31.55Q32.57 29.11 33.36 27.82Q34.15 26.52 35.76 26.52Q37.32 26.52 38.12 27.8Q38.93 29.08 38.93 31.55ZM36.78 31.55Q36.78 29.26 36.53 28.26Q36.27 27.26 35.72 27.26Q35.18 27.26 34.95 28.23Q34.72 29.2 34.72 31.55Q34.72 33.94 34.95 34.93Q35.19 35.91 35.72 35.91Q36.26 35.91 36.52 34.9Q36.78 33.89 36.78 31.55Z"
        fill="currentColor"
      />
    </svg>
  );
}
