"use client";

import { useEffect, useState } from "react";
import { Select } from "@/components/ui/Select";
import { SheetBlock } from "@/components/sheet/SheetParts";
import { reputationLabel } from "@/lib/dm/faction-logic";
import { readLoad, readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A character's patron god (issue 429's faith field), picked from the gods
// this campaign has (a faction of kind deity, src/lib/dm/faction-ranks-
// logic.ts), never typed: favour, ranks, blessings and the deeds the god
// watches all hang on which one it is. Shown only where the campaign has a
// god, so a table without one sees nothing new.

type God = {
  id: string;
  name: string;
  kind?: string;
  // The party has not heard of it yet: only whoever steers the story is sent
  // one, and it is shown in Factions before anyone can worship it.
  hidden?: boolean;
  ranks?: Array<{ id: string; name: string }>;
  // Everyone who names it as patron, by name; the favour is in worshippers,
  // sent for the reader's own characters alone (capabilities privateFavour).
  faithful?: Array<{ id: string }>;
  worshippers?: Array<{ id: string; favour: number; patron: boolean; rankId: string | null }>;
};

const NONE = "none";

export function SheetFaith({ sheet, mine, steersStory }: { sheet: CharacterSheet; mine: boolean; steersStory: boolean }) {
  const t = useT();
  const capabilities = useCapabilities();
  const offered = hostOffers(capabilities, "factionRanks");
  const keptPrivate = hostOffers(capabilities, "privateFavour");
  const [gods, setGods] = useState<God[] | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!offered || sheet.isCompanion) return;
    let cancelled = false;
    readLoad<{ factions?: God[] }>(t, fetch(`/api/campaigns/${sheet.campaignId}/factions`), t("The gods")).then((outcome) => {
      if (!cancelled && outcome.payload) setGods((outcome.payload.factions ?? []).filter((faction) => faction.kind === "deity" && !faction.hidden));
    });
    return () => {
      cancelled = true;
    };
  }, [offered, sheet.campaignId, sheet.isCompanion, reload, t]);

  if (!offered || sheet.isCompanion || !gods?.length) {
    return null;
  }
  const own = (god: God) => god.worshippers?.find((entry) => entry.id === sheet.id);
  const patron = gods.find((god) => own(god)?.patron || god.faithful?.some((entry) => entry.id === sheet.id)) ?? null;
  const standing = patron ? own(patron) : null;
  const rank = patron && standing?.rankId ? patron.ranks?.find((entry) => entry.id === standing.rankId) : null;
  const editable = mine || steersStory;

  async function choose(value: string) {
    setBusy(true);
    setError("");
    const sent = await readWrite(t,
      fetch(`/api/campaigns/${sheet.campaignId}/factions/patron`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: sheet.id, deityId: value === NONE ? "" : value }),
      }),
      t("The patron could not be changed."),
    );
    setBusy(false);
    setError(sent.error ?? "");
    setReload((current) => current + 1);
  }

  return (
    <SheetBlock className="mt-4" title={t("Faith")}>
      <div className="flex flex-wrap items-center gap-2" data-sheet-faith="">
        {editable ? (
          <Select
            label={t("Patron god")}
            value={patron?.id ?? NONE}
            disabled={busy}
            options={[{ value: NONE, label: t("No patron god") }, ...gods.map((god) => ({ value: god.id, label: god.name }))]}
            onChange={(value) => void choose(value)}
          />
        ) : (
          <span className="text-sm text-stone-200">{patron ? patron.name : t("No patron god")}</span>
        )}
        {patron && standing ? (
          <span key={`${standing.favour}:${rank?.id ?? ""}`} className="count-pop text-xs text-stone-400">
            {t("Favour {value}: {word}", { value: `${standing.favour > 0 ? "+" : ""}${standing.favour}`, word: reputationLabel(t, standing.favour) })}
            {rank ? <span className="ml-1 text-amber-200">{rank.name}</span> : null}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-[11px] text-stone-500">
        {t("The god watches what its worshipper does: deeds it holds dear raise their favour, deeds it abhors lower it.")}
        {patron && standing && keptPrivate ? <span data-favour-private=""> {mine ? t("Only you and whoever runs the story see this favour.") : t("Only their player and whoever runs the story see this favour.")}</span> : null}
      </p>
      {error ? <p role="alert" className="live-in motion-shake text-xs text-red-300">{error}</p> : null}
    </SheetBlock>
  );
}
