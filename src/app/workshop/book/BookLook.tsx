"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import type { ListedTheme } from "@/app/api/themes/route";
import { Select, type SelectOption } from "@/components/ui/Select";
import { APPEARANCE_THEMES, isAppearanceTheme, themeName } from "@/lib/appearance-themes";
import type { WornTheme } from "@/lib/book/book-dress";
import { firstLook, lookInks, lookSources, PAPER } from "@/lib/book/book-look-logic";
import { cn } from "@/lib/cn";
import { customThemeChoice } from "@/lib/custom-themes/client";
import { readMadeThemes } from "@/lib/custom-themes/made";
import { useT } from "@/lib/locale";
import { tableLook } from "@/lib/theme-mode";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// Which visual theme a PDF wears: its binding, frames, scenery and inks
// (src/lib/book/book-dress.ts). A workshop may hold several campaigns and a
// homebrew collection belongs to none, so neither has one theme to follow;
// the choice opens on the likeliest and offers the author's own themes first.

export type BookLookChoice = {
  worn: WornTheme;
  // The author's own themes are known, or there are none to ask for.
  ready: boolean;
  value: string;
  options: SelectOption<string>[];
  pick: (value: string) => void;
};

const NONE: ListedTheme[] = [];

// `from`: the workshop the book is made of and the theme its genre or its
// settings name. Without one, the look opens on the theme on screen.
export function useBookLook(from: { workshopId: string; theme: string } | null, active = true): BookLookChoice {
  const t = useT();
  const offersMade = hostOffers(useCapabilities(), "customThemes");
  const [listed, setMade] = useState<ListedTheme[] | null>(null);
  const made = listed ?? NONE;
  const [picked, setPicked] = useState("");
  useEffect(() => {
    if (!active || !offersMade) return;
    let live = true;
    void readMadeThemes().then((themes) => {
      if (live) setMade(themes ?? NONE);
    });
    return () => {
      live = false;
    };
  }, [active, offersMade]);

  const options = useMemo<SelectOption<string>[]>(
    () => [
      ...made.map((entry) => ({ value: customThemeChoice(entry.look.id), label: entry.look.name, hint: entry.workshop ? t("From your workshop {title}", { title: entry.workshop.title }) : undefined, group: t("Your own themes") })),
      ...APPEARANCE_THEMES.map((entry) => ({ value: entry.id as string, label: themeName(t, entry), group: made.length ? t("Built-in themes") : undefined })),
    ],
    [made, t],
  );

  const screen = tableLook();
  const first = from
    ? firstLook(made.map((entry) => ({ choice: customThemeChoice(entry.look.id), workshopId: entry.workshop?.id ?? "" })), from)
    : screen.made
      ? customThemeChoice(screen.made.id)
      : screen.theme;
  const wanted = picked || first;
  const own = made.find((entry) => customThemeChoice(entry.look.id) === wanted)?.look ?? null;
  // A theme on screen that is not in the list (yet) is worn as it stands.
  const worn = useMemo<WornTheme>(() => (own ? { theme: own.base, made: own } : isAppearanceTheme(wanted) ? { theme: wanted, made: null } : tableLook()), [own, wanted]);
  return { worn, ready: listed !== null || !offersMade, value: options.some((option) => option.value === wanted) ? wanted : worn.theme, options, pick: setPicked };
}

// The words on the sample page.
const INK_LINES = [0.62, 0.56, 0.48];
const inkOf = (color: readonly number[]) => `rgb(${color.map((part) => Math.round(part * 255)).join(" ")})`;

// The cover in small, its corners and the window on the scenery, over the
// edge of a page in the theme's inks.
function CoverSample({ worn }: { worn: WornTheme }) {
  const { texture, panel, frame, slice, coverCorner, coverCornerLower } = lookSources(worn.theme, worn.made);
  const { title, rule } = lookInks(worn.theme, worn.made);
  const url = (path: string) => (path ? `url(${JSON.stringify(path)})` : "none");
  const style: CSSProperties = {
    backgroundImage: `linear-gradient(#0008, #0008), ${url(texture)}`,
    backgroundSize: "cover",
    borderImage: frame ? `${url(frame)} ${slice * 100}% / 6px / 0 stretch` : undefined,
  };
  const corner = (path: string, place: string) =>
    // eslint-disable-next-line @next/next/no-img-element
    path ? <img src={path} alt="" className={cn("absolute size-5 object-contain", place)} /> : null;
  return (
    <span aria-hidden="true" key={`${frame}${texture}${coverCorner}${inkOf(title)}`} className="live-in relative flex h-24 w-24 shrink-0">
      <span className="absolute inset-y-1 right-0 w-1/2 rounded-sm shadow-md" style={{ backgroundColor: inkOf(PAPER) }}>
        <span className="absolute right-1.5 top-3 h-1 w-3" style={{ backgroundColor: inkOf(title) }} />
        {[0, 1, 2, 3, 4].map((line) => (
          <span key={line} className="absolute right-1.5 h-px w-3" style={{ top: `${1.5 + line * 0.7}rem`, backgroundColor: inkOf(line ? INK_LINES : rule) }} />
        ))}
      </span>
      <span className="relative flex h-full w-[4.6rem] flex-col items-center justify-center gap-2 border-[6px] border-transparent bg-stone-900 shadow-md" style={style}>
        <span className="h-0.5 w-8 rounded" style={{ backgroundColor: "#faf2dbcc" }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {panel ? <img src={panel} alt="" className="h-6 w-full border object-cover" style={{ borderColor: "#d9b366" }} /> : null}
        {corner(coverCorner, "-left-1 -top-1")}
        {corner(coverCorner, "-right-1 -top-1 -scale-x-100")}
        {corner(coverCornerLower || coverCorner, coverCornerLower ? "-bottom-1 -left-1" : "-bottom-1 -left-1 -scale-y-100")}
        {corner(coverCornerLower || coverCorner, coverCornerLower ? "-bottom-1 -right-1 -scale-x-100" : "-bottom-1 -right-1 -scale-100")}
      </span>
    </span>
  );
}

export function BookLookField({ choice }: { choice: BookLookChoice }) {
  const t = useT();
  return (
    <section className="flex items-center gap-3" data-testid="book-look">
      <CoverSample worn={choice.worn} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <h3 className="text-xs uppercase tracking-wider text-stone-400">{t("Theme")}</h3>
        <Select value={choice.value} onChange={choice.pick} options={choice.options} label={t("Theme")} className="min-h-10 w-full sm:max-w-72" />
        <p className="text-xs text-stone-400">{t("The cover, frames, scenery and colours of the pages.")}</p>
      </div>
    </section>
  );
}
