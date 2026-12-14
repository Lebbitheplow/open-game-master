import { LANGUAGE_FLAGS } from "@/lib/language/server-language";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import { cn } from "@/lib/cn";

// Small flags drawn here rather than emoji: Windows shows a flag emoji as two
// letters, and the apps draw the same screens on every system. Each is the
// flag at 3:2, simplified where a full coat of arms would not read at 20px.
const FLAGS: Record<string, React.ReactNode> = {
  gb: (
    <>
      <rect width="30" height="20" fill="#012169" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#fff" strokeWidth="4" />
      <path d="M0 0L30 20M30 0L0 20" stroke="#C8102E" strokeWidth="1.6" />
      <path d="M15 0V20M0 10H30" stroke="#fff" strokeWidth="6" />
      <path d="M15 0V20M0 10H30" stroke="#C8102E" strokeWidth="3.4" />
    </>
  ),
  dk: (
    <>
      <rect width="30" height="20" fill="#C8102E" />
      <path d="M11 0V20M0 10H30" stroke="#fff" strokeWidth="3" />
    </>
  ),
  fi: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <path d="M11 0V20M0 10H30" stroke="#002F6C" strokeWidth="4.5" />
    </>
  ),
  no: (
    <>
      <rect width="30" height="20" fill="#BA0C2F" />
      <path d="M11 0V20M0 10H30" stroke="#fff" strokeWidth="5" />
      <path d="M11 0V20M0 10H30" stroke="#00205B" strokeWidth="2.5" />
    </>
  ),
  se: (
    <>
      <rect width="30" height="20" fill="#006AA7" />
      <path d="M11 0V20M0 10H30" stroke="#FECC00" strokeWidth="3.5" />
    </>
  ),
  fr: vertical("#0055A4", "#fff", "#EF4135"),
  tr: (
    <>
      <rect width="30" height="20" fill="#E30A17" />
      <circle cx="10" cy="10" r="5" fill="#fff" />
      <circle cx="11.25" cy="10" r="4" fill="#E30A17" />
      <path fill="#fff" d="m17.7 7.5.6 1.9h2l-1.6 1.2.6 1.9-1.6-1.2-1.6 1.2.6-1.9-1.6-1.2h2z" />
    </>
  ),
  cn: (
    <>
      <rect width="30" height="20" fill="#EE1C25" />
      <polygon points={star(5, 5, 3)} fill="#FFFF00" />
      <polygon points={star(10, 2, 1)} fill="#FFFF00" />
      <polygon points={star(12, 4, 1)} fill="#FFFF00" />
      <polygon points={star(12, 7, 1)} fill="#FFFF00" />
      <polygon points={star(10, 9, 1)} fill="#FFFF00" />
    </>
  ),
  ie: vertical("#169B62", "#fff", "#FF883E"),
  it: vertical("#009246", "#fff", "#CE2B37"),
  de: horizontal("#000", "#DD0000", "#FFCE00"),
  hu: horizontal("#CE2939", "#fff", "#477050"),
  nl: horizontal("#AE1C28", "#fff", "#21468B"),
  ru: horizontal("#fff", "#0039A6", "#D52B1E"),
  id: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <rect width="30" height="10" fill="#CE1126" />
    </>
  ),
  es: (
    <>
      <rect width="30" height="20" fill="#AA151B" />
      <rect y="5" width="30" height="10" fill="#F1BF00" />
    </>
  ),
  pt: (
    <>
      <rect width="30" height="20" fill="#FF0000" />
      <rect width="12" height="20" fill="#006600" />
      <circle cx="12" cy="10" r="4" fill="#FFE000" stroke="#7a5c00" strokeWidth="0.6" />
      <circle cx="12" cy="10" r="2" fill="#fff" stroke="#C8102E" strokeWidth="0.8" />
    </>
  ),
};

// A five-pointed star's corners, point up, for an SVG polygon.
function star(cx: number, cy: number, r: number): string {
  return Array.from({ length: 10 }, (_, i) => {
    const radius = i % 2 ? r * 0.382 : r;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(" ");
}

function vertical(a: string, b: string, c: string) {
  return (
    <>
      <rect width="10" height="20" fill={a} />
      <rect x="10" width="10" height="20" fill={b} />
      <rect x="20" width="10" height="20" fill={c} />
    </>
  );
}

function horizontal(a: string, b: string, c: string) {
  return (
    <>
      <rect width="30" height="7" fill={a} />
      <rect y="6.67" width="30" height="6.67" fill={b} />
      <rect y="13.33" width="30" height="6.67" fill={c} />
    </>
  );
}

// The flag beside each language of the menus (Settings > Language): its own
// code where a flag shares it (fr, es, de, tr), else the one named here.
// English takes the same flag as the English table language.
const LOCALE_FLAGS: Record<string, string> = { en: "gb", zh: "cn" };

// Decorative: the language's name always stands beside it.
function Flag({ code, className }: { code: string; className?: string }) {
  return (
    <svg
      viewBox="0 0 30 20"
      aria-hidden="true"
      focusable="false"
      className={cn("h-3.5 w-[1.3125rem] shrink-0 rounded-[2px] shadow-[0_0_0_1px_rgba(0,0,0,0.35)]", className)}
    >
      {FLAGS[code]}
    </svg>
  );
}

export function LanguageFlag({ language, className }: { language: TableLanguage; className?: string }) {
  return <Flag code={LANGUAGE_FLAGS[language]} className={className} />;
}

// A menus language's flag, or nothing for a language with none drawn yet.
export function LocaleFlag({ locale, className }: { locale: string; className?: string }) {
  const code = Object.hasOwn(LOCALE_FLAGS, locale) ? LOCALE_FLAGS[locale] : Object.hasOwn(FLAGS, locale) ? locale : null;
  return code ? <Flag code={code} className={className} /> : null;
}
