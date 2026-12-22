"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { refText, ROLL_REF_KINDS, type RollRefKind } from "@/lib/dm/roll-table-logic";
import { Switch } from "@/components/ui/Switch";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { RollTable } from "@/lib/db/roll-tables";
import { AddFromList } from "@/components/ui/AddFromList";
import { ContentPick } from "@/components/ui/ContentPick";
import { GameIcon } from "@/components/ui/GameIcon";
import { Select } from "@/components/ui/Select";
import { LoadFailed } from "@/app/campaigns/[campaignId]/PanelKit";
import { readLoad } from "@/lib/load-state";
import { useT } from "@/lib/locale";

// A row that IS a thing: "@monster: wolf", "@table: Gems". The table body
// takes them typed, which means knowing the exact name of everything in the
// workshop. This picks instead: choose what kind of thing, then the thing
// itself from what this world actually holds (its tables, the DM's own
// monsters and the catalogue's, the content pack's items, the cast, the
// lore), and the row lands in the body.

const KIND_LABELS: Record<RollRefKind, string> = {
  table: "Another table",
  monster: "A monster",
  item: "An item",
  npc: "Someone from the cast",
  lore: "A lore entry",
};

const KIND_GLYPHS: Record<RollRefKind, string> = {
  table: "system-tables",
  monster: "system-bestiary",
  item: "tab-loot",
  npc: "system-cast",
  lore: "system-lore",
};
const KIND_OPTIONS = ROLL_REF_KINDS.map((option) => ({
  value: option,
  label: KIND_LABELS[option],
  icon: { kind: "glyph" as const, key: KIND_GLYPHS[option] },
}));

type Named = { name: string };

// How many times a row rolls the table it names: picked, never typed, from
// the counts the books use. "Once" writes the plain row it always did.
const TIMES = ["1", "2", "3", "1d4", "1d6", "2d4", "1d4+1", "2d6"] as const;
type Times = (typeof TIMES)[number];

export function RefPicker({
  campaignId,
  tables,
  editingId,
  onInsert,
}: {
  campaignId: string;
  // The world's tables when the caller already holds them (the tables tool
  // does); otherwise read here the first time that kind is chosen.
  tables?: RollTable[];
  // The table being edited, kept out of its own list.
  editingId: string;
  onInsert: (line: string) => void;
}) {
  const t = useT();
  const [kind, setKind] = useState<RollRefKind>("table");
  const [times, setTimes] = useState<Times>("1");
  const [unique, setUnique] = useState(false);
  // An older host would keep "(1d4 times)" as part of the table's name.
  const counts = hostOffers(useCapabilities(), "tableRepeats");
  const [npcs, setNpcs] = useState<Named[] | null>(null);
  const [lore, setLore] = useState<Named[] | null>(null);
  const [monsters, setMonsters] = useState<Named[] | null>(null);
  const [fetchedTables, setFetchedTables] = useState<RollTable[] | null>(null);
  // A list that did not load is said so, by kind, with a way to ask again
  // (issue 140); it is never shown as "nothing of that kind yet".
  const [loadErrors, setLoadErrors] = useState<Partial<Record<RollRefKind, string>>>({});
  const [retries, setRetries] = useState(0);

  // Each list is fetched once, the first time its kind is chosen; the
  // state lands in .then so the effect reads as a subscription.
  useEffect(() => {
    const failed = (which: RollRefKind, error: string) => setLoadErrors((current) => ({ ...current, [which]: error }));
    if (kind === "table" && !tables && fetchedTables === null && !loadErrors.table) {
      readLoad<{ tables?: RollTable[] }>(t, fetch(`/api/campaigns/${campaignId}/dm/roll-tables`), t("The tables")).then((outcome) =>
        outcome.payload ? setFetchedTables(outcome.payload.tables ?? []) : failed("table", outcome.error),
      );
    }
    if (kind === "npc" && npcs === null && !loadErrors.npc) {
      readLoad<{ npcs?: Named[] }>(t, fetch(`/api/campaigns/${campaignId}/dm/npcs`), t("The cast", { context: "load.label.cast" })).then((outcome) =>
        outcome.payload ? setNpcs(outcome.payload.npcs ?? []) : failed("npc", outcome.error),
      );
    }
    if (kind === "lore" && lore === null && !loadErrors.lore) {
      readLoad<{ entries?: Array<{ title: string }> }>(t, fetch(`/api/campaigns/${campaignId}/lore`), t("The lore")).then((outcome) =>
        outcome.payload ? setLore((outcome.payload.entries ?? []).map((entry) => ({ name: entry.title }))) : failed("lore", outcome.error),
      );
    }
    if (kind === "monster" && monsters === null && !loadErrors.monster) {
      readLoad<{ monsters?: Array<{ draft: { name: string } }> }>(t, fetch(`/api/campaigns/${campaignId}/dm/bestiary`), t("The bestiary")).then((outcome) =>
        outcome.payload ? setMonsters((outcome.payload.monsters ?? []).map((monster) => ({ name: monster.draft.name }))) : failed("monster", outcome.error),
      );
    }
  }, [ kind, campaignId, npcs, lore, monsters, tables, fetchedTables, loadErrors, retries, t ]);
  const retry = () => {
    setLoadErrors((current) => ({ ...current, [kind]: undefined }));
    setRetries((current) => current + 1);
  };

  const insert = (name: string) =>
    onInsert(kind === "table" && times !== "1" ? refText({ kind, name, times, unique }) : `@${kind}: ${name}`);

  const listFor = (): Named[] | null => {
    switch (kind) {
      case "table":
        return (tables ?? fetchedTables)?.filter((table) => table.id !== editingId) ?? null;
      case "npc":
        return npcs;
      case "lore":
        return lore;
      case "monster":
        return monsters;
      default:
        return null;
    }
  };
  const list = listFor();

  return (
    <div className="flex flex-wrap items-center gap-1.5" data-tour="tables-ref">
      <GameIcon icon={{ kind: "glyph", key: "tab-reference" }} size="size-6" />
      <span className="w-56">
        <Select<RollRefKind> value={kind} label={t("What kind of thing the row is")} onChange={setKind} options={KIND_OPTIONS.map((option) => ({ ...option, label: t(option.label) }))} size="sm" />
      </span>
      {kind === "item" ? (
        <ContentPick
          kind="items"
          label={t("Find an item to add as a row")}
          placeholder="Potion of Healing"
          onPick={(entry) => insert(entry.name)}
          className="min-w-44 flex-1"
        />
      ) : kind === "monster" ? (
        <>
          <AddFromList
            prompt={t("One of yours")}
            options={(list ?? []).map((entry) => entry.name)}
            onPick={insert}
          />
          <ContentPick
            kind="monsters"
            label={t("Find a monster in the catalogue to add as a row")}
            placeholder="wolf"
            onPick={(entry) => insert(entry.name)}
            className="min-w-44 flex-1"
          />
        </>
      ) : list && list.length ? (
        <>
        {kind === "table" && counts ? (
          <span className="reveal flex flex-wrap items-center gap-1.5">
            <span className="w-36">
              <Select<Times>
                value={times}
                label={t("How many times the row rolls that table")}
                onChange={setTimes}
                size="sm"
                options={TIMES.map((value) => ({ value, label: value === "1" ? t("Once") : t("{count} times", { count: value }) }))}
              />
            </span>
            {times !== "1" ? (
              <span className="reveal flex min-h-10 items-center gap-2 text-xs text-stone-300">
                <Switch on={unique} onChange={setUnique} label={t("No repeats")} />
                {t("No repeats")}
              </span>
            ) : null}
          </span>
        ) : null}
        <AddFromList
          prompt={t("Add a row for")}
          options={list.map((entry) => entry.name)}
          onPick={insert}
          className={cn("min-w-44")}
        />
        </>
      ) : list === null && loadErrors[kind] ? (
        <LoadFailed error={loadErrors[kind] ?? ""} onRetry={retry} className="min-w-44" />
      ) : (
        <span className="text-xs text-stone-500">
          {list === null ? t("Loading…") : t("Nothing of that kind in this workshop yet.")}
        </span>
      )}
    </div>
  );
}
