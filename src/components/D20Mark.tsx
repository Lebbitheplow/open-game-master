import { cn } from "@/lib/cn";

// The app's mark at the size of a header: the same gold d20 as the large one
// (public/assets/ui/d20-mark.svg, on the sign-in page) with fewer, heavier
// lines and its 20 drawn as shapes. At 30 pixels the large one's figures were
// type 7 pixels tall, and blurred. Drawn inline, so it takes the theme's gold
// from its text color (world.css .d20-mark).
export function D20Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={cn("d20-mark", className)} aria-hidden="true" focusable="false" fill="none" stroke="currentColor" strokeLinejoin="round" strokeLinecap="round">
      <path d="M24 3 L42.5 13.5 V34.5 L24 45 L5.5 34.5 V13.5 Z" strokeWidth="3.2" fill="currentColor" fillOpacity="0.12" />
      <path d="M24 3 V9 M42.5 13.5 L39.5 15 M5.5 13.5 L8.5 15 M5.5 34.5 L15 34 M42.5 34.5 L33 34 M24 45 V39.5" strokeWidth="2.2" />
      {/* 2 and 0, eighteen units tall: twelve pixels in a 32 pixel mark. */}
      <path d="M13.6 19.4 C13.6 15.4 21.6 15 21.6 20 C21.6 23.4 13.6 27.6 13.6 32 H22" strokeWidth="3.4" />
      <path d="M30.6 16.4 C27.4 16.4 26.4 20 26.4 24.3 C26.4 28.6 27.4 32.2 30.6 32.2 C33.8 32.2 34.8 28.6 34.8 24.3 C34.8 20 33.8 16.4 30.6 16.4 Z" strokeWidth="3.4" />
    </svg>
  );
}
