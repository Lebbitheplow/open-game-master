"use client";

import { Users, X } from "lucide-react";
import { useEffect, useState } from "react";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { Select } from "@/components/ui/Select";
import { formatRoster, type TemplateEnemy, type TemplateJob } from "@/lib/dm/encounter-template-logic";
import type { EncounterDraft } from "@/app/workshop/encounters/types";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// "Fill from faction" under a prepared fight's roster (issue #1500, part 2):
// the roster a faction's or a culture's usual company fields against this
// table's party (src/lib/dm/company-fill.ts). Shown only at a table where
// some faction or culture lists a company, so a form nobody can fill from
// has no button for it.
//
// A fight filled from one is theirs (issue #1500, "which faction is in a
// fight"): the plan keeps whose it is, and the storyteller plays it by that
// page's "How they fight" when the fight's notes and its creatures say
// nothing (src/lib/dm/fight-prep-logic.ts). The line under the button says
// so for as long as it holds, with the one way to take it back.

type Source = { ref: string; name: string; kind: "faction" | "culture" };
type Roster = { name: string; enemies: TemplateEnemy[]; leaderSlot: number | null; jobs: TemplateJob[]; left: string[]; missing: number; fits: boolean; party: number };

export function FillFromFaction({ campaignId, value, onChange }: { campaignId: string; value: EncounterDraft; onChange: (next: EncounterDraft) => void }) {
  const t = useT();
  const capabilities = useCapabilities();
  const offered = hostOffers(capabilities, "usualCompany");
  const names = hostOffers(capabilities, "factionFights");
  const [sources, setSources] = useState<Source[]>([]);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filled, setFilled] = useState<Roster | null>(null);

  useEffect(() => {
    if (!offered) return;
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/dm/encounter-templates/company`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((data: { sources?: Source[] }) => {
        if (!cancelled) setSources(data.sources ?? []);
      })
      .catch(() => setSources([]));
    return () => {
      cancelled = true;
    };
  }, [campaignId, offered]);

  if (!offered || !sources.length) return null;
  const ref = picked || sources[0].ref;
  const theirs = names ? sources.find((source) => source.ref === value.extras.source) : undefined;

  async function fill() {
    setBusy(true);
    setError("");
    const response = await fetch(`/api/campaigns/${campaignId}/dm/encounter-templates/company`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref }),
    });
    const data = (await response.json().catch(() => ({}))) as { roster?: Roster; error?: string };
    setBusy(false);
    if (!response.ok || !data.roster) {
      setError(data.error ?? t("The fight could not be filled from that company."));
      return;
    }
    // What was written for a creature by its place in the old roster (where
    // it stands, its own name and hit points, whether it starts hidden) is
    // about another creature now, so it goes with the old roster. The rest
    // of the plan (rewards, phases, events) is the fight's own and stays.
    // The jobs are the new company's: the engine plays each creature by its
    // own (src/lib/dm/intent.ts standoffAttack).
    onChange({
      ...value,
      enemies: formatRoster(data.roster.enemies),
      extras: {
        ...value.extras,
        placements: [],
        hidden: [],
        overrides: [],
        leader: data.roster.leaderSlot === null ? null : { slot: data.roster.leaderSlot },
        jobs: data.roster.jobs ?? [],
        ...(names ? { source: ref } : {}),
      },
    });
    setFilled(data.roster);
    setOpen(false);
  }

  return (
    <div className="flex flex-col gap-1.5" data-testid="fill-from-faction">
      {open ? (
        <div className="flex flex-wrap items-end gap-1.5 rounded-lg border border-stone-700/60 p-2">
          <Select
            label={t("Whose usual company")}
            value={ref}
            onChange={setPicked}
            options={sources.map((source) => ({ value: source.ref, label: source.name, hint: source.kind === "culture" ? t("Culture") : t("Faction") }))}
          />
          <KitButton tone="primary" busy={busy} disabled={busy} onClick={() => void fill()}>
            {value.enemies.trim() ? t("Replace the roster") : t("Fill the roster")}
          </KitButton>
          <KitButton tone="small" onClick={() => setOpen(false)}>
            {t("Cancel")}
          </KitButton>
        </div>
      ) : (
        <span className="flex flex-wrap gap-1.5">
          <KitButton tone="small" onClick={() => setOpen(true)} title={t("Fill the roster with a faction's or a culture's usual company, sized to the party")}>
            <Users className="size-3.5" /> {t("Fill from faction")}
          </KitButton>
        </span>
      )}
      {filled ? (
        <p className="text-[11px] text-stone-400" role="status" data-testid="fill-from-faction-note">
          {filled.fits
            ? t("Filled from {name}: a medium fight for this party of {count}.", { name: filled.name, count: filled.party })
            : t("Filled from {name}. No mix of this company makes a medium fight for this party of {count}; this is the nearest.", { name: filled.name, count: filled.party })}
          {filled.left.length ? ` ${t("Left at home so it fits: {who}.", { who: filled.left.join(", ") })}` : ""}
          {filled.missing ? ` ${t("Some of its creatures are not at this table any more and were left out.")}` : ""}
        </p>
      ) : null}
      {theirs ? (
        <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-400" data-testid="fight-source">
          <span>{t("This is {name}'s fight. While it has no notes and none of its creatures says how it fights, the storyteller plays it by how {name} fights.", { name: theirs.name })}</span>
          <KitButton
            tone="small"
            onClick={() => {
              const rest = { ...value.extras };
              delete rest.source;
              onChange({ ...value, extras: rest });
            }}
            title={t("The roster stays; the fight is no longer played by how they fight")}
          >
            <X className="size-3.5" /> {t("Not theirs")}
          </KitButton>
        </p>
      ) : null}
      {error ? <PanelError>{error}</PanelError> : null}
    </div>
  );
}
