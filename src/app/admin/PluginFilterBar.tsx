"use client";

import { Search } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { genreName, type PluginFilter, type PluginKind, type PluginOrigin } from "@/lib/worlds/plugin-filter";
import { useT } from "@/lib/locale";

// The genre picker's "no genre" row; Radix wants a real value for it.
const EVERY_GENRE = "any";

const ORIGINS: Array<{ value: PluginOrigin }> = [
  { value: "all" },
  { value: "original" },
  { value: "fan" },
];

// The plugin browser's filter row: a search, the kind of thing (when the
// registry lists prepared worlds too), the genres the lists use, original
// worlds against fan works, and the tags the registry gave its entries. It
// filters the download lists and the installed one, so a server with a long
// shelf can find its own packs too.
export function PluginFilterBar({
  filter,
  onChange,
  genres,
  tags = [],
  kinds = false,
}: {
  filter: PluginFilter;
  onChange: (next: PluginFilter) => void;
  genres: string[];
  // The tags to offer as chips, most used first.
  tags?: string[];
  // Whether there are both world packs and prepared worlds to choose between.
  kinds?: boolean;
}) {
  const t = useT();
  const kindLabel: Record<PluginKind, string> = {
    all: t("Everything"),
    pack: t("World packs"),
    world: t("Prepared worlds"),
  };
  const originLabel: Record<PluginOrigin, string> = {
    all: t("All"),
    original: t("Original"),
    fan: t("Fan-made"),
  };
  return (
    <div className="flex flex-wrap items-center gap-2" role="search" aria-label={t("Filter campaign plugins")}>
      <label className="relative min-w-[12rem] flex-1">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-stone-500"
          aria-hidden="true"
        />
        <input
          type="search"
          value={filter.query}
          onChange={(event) => onChange({ ...filter, query: event.target.value })}
          placeholder={t("Search by name, tag, setting or author")}
          aria-label={t("Search campaign plugins")}
          className={cn(ui.input, "pl-8 text-xs")}
        />
      </label>
      {genres.length > 1 ? (
        <Select
          size="sm"
          label={t("Genre")}
          value={filter.genre || EVERY_GENRE}
          onChange={(value) => onChange({ ...filter, genre: value === EVERY_GENRE ? "" : value })}
          options={[
            { value: EVERY_GENRE, label: t("Every genre") },
            ...genres.map((genre) => ({ value: genre, label: genreName(genre) })),
          ]}
          className="w-40"
        />
      ) : null}
      {kinds ? (
        <SegmentedControl
          size="sm"
          label={t("World packs or prepared worlds")}
          options={(["all", "pack", "world"] as const).map((value) => ({ value, label: kindLabel[value] }))}
          value={filter.kind}
          onChange={(kind) => onChange({ ...filter, kind })}
        />
      ) : null}
      <SegmentedControl
        size="sm"
        label={t("Original or fan-made")}
        options={ORIGINS.map((origin) => ({ ...origin, label: originLabel[origin.value] }))}
        value={filter.origin}
        onChange={(origin) => onChange({ ...filter, origin })}
      />
      {tags.length ? (
        <div className="reveal flex basis-full flex-wrap items-center gap-1" role="group" aria-label={t("Tags")} data-testid="plugin-tags">
          {tags.map((tag) => {
            const on = filter.tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={on}
                onClick={() => onChange({ ...filter, tags: on ? filter.tags.filter((other) => other !== tag) : [...filter.tags, tag] })}
                className={cn(
                  "motion-press min-h-10 rounded-full border px-3 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-400 sm:min-h-8",
                  on ? "border-amber-400/70 bg-amber-500/20 text-amber-100" : "border-stone-700 bg-stone-900/40 text-stone-400 hover:border-amber-500/40",
                )}
              >
                {tag}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
