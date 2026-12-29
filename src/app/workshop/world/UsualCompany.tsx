"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { ContentPick } from "@/components/ui/ContentPick";
import { Select } from "@/components/ui/Select";
import { COMPANY_JOBS, COMPANY_LABEL, COMPANY_MAX, COMPANY_SIZES, JOB_LABELS, SIZE_LABELS, companyOf, keepsCompany, type CompanyJob, type CompanyRow, type CompanySize } from "@/lib/worldforge/company";
import type { WorldEntity } from "@/lib/db/world-forge";
import type { WorldApi } from "./useWorld";
import { useT } from "@/lib/locale";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// "Usual company" on a faction's or a culture's page (issue #1500, part 2):
// whom it brings to a fight. Each row is a creature, its job and how many;
// a prepared fight's "Fill from faction" turns the list into a roster
// (src/app/workshop/encounters/FillFromFaction.tsx). The entry keeps refs,
// never copies (src/lib/worldforge/company.ts).

type Own = { ref: string; name: string };
// The job picker's first choice: the stat block's reading, kept as no job
// at all so it follows the creature when its block changes.
const AS_PRINTED = "__block";

export function UsualCompany({ campaignId, entity, api }: { campaignId: string; entity: WorldEntity; api: WorldApi }) {
  const [adding, setAdding] = useState(false);
  const [own, setOwn] = useState<Own[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = useT();
  const offered = hostOffers(useCapabilities(), "usualCompany");
  const rows = companyOf(entity.entry);
  const keeps = keepsCompany(entity.shelf, { deity: entity.table.god === true, category: typeof entity.table.category === "string" ? entity.table.category : undefined });

  // The author's own creatures: there with or without the rulebook's pack.
  useEffect(() => {
    if (!adding) return;
    let cancelled = false;
    fetch(`/api/campaigns/${campaignId}/dm/bestiary`)
      .then((response) => (response.ok ? response.json() : {}))
      .then((data: { monsters?: Array<{ id: string; draft: { name: string } }> }) => {
        if (!cancelled) setOwn((data.monsters ?? []).map((monster) => ({ ref: `homebrew:${monster.id}`, name: monster.draft.name })));
      })
      .catch(() => setOwn([]));
    return () => {
      cancelled = true;
    };
  }, [adding, campaignId]);

  if (!offered || !keeps) return null;

  // The list changes as one field of the entry, with what the page opened
  // with, so a row someone else added meanwhile is not lost.
  async function save(next: CompanyRow[]) {
    setBusy(true);
    setError("");
    const outcome = await api.update(entity.ref, { company: next }, { company: rows });
    setBusy(false);
    if (!outcome) setError(api.error || t("The usual company did not save."));
    else if ("conflicts" in outcome) setError(t("Someone else changed this usual company meanwhile. Here it is as it is now; try again."));
    return Boolean(outcome && !("conflicts" in outcome));
  }

  async function add(ref: string) {
    if (rows.some((row) => row.ref === ref)) {
      setAdding(false);
      return;
    }
    if (await save([...rows, { ref, size: "few" }])) setAdding(false);
  }

  const change = (ref: string, patch: { job?: CompanyJob | null; size?: CompanySize }) =>
    save(
      rows.map((row) => {
        if (row.ref !== ref) return row;
        const job = patch.job === undefined ? row.job : patch.job ?? undefined;
        return { ref: row.ref, ...(job ? { job } : {}), size: patch.size ?? row.size };
      }),
    );

  return (
    <section className="flex flex-col gap-2" data-testid="world-company" aria-label={t(COMPANY_LABEL)}>
      <span className="eyebrow text-[10px] text-stone-500">{t(COMPANY_LABEL)}</span>
      <p className="text-xs text-stone-400">{t("Whom they bring to a fight. A prepared fight can be filled from this list, sized to the party.")}</p>

      {entity.company.map((row) => (
        <div key={row.ref} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-stone-700/60 px-2 py-1.5 text-sm" data-testid="world-company-row">
          {row.found ? (
            <span className="min-w-0 text-stone-100">
              {row.name}
              {row.cr ? <span className="text-stone-500"> · {t("CR {cr}", { cr: row.cr })}</span> : null}
            </span>
          ) : (
            <span className="text-amber-300">{t("Not found at this table any more")}</span>
          )}
          <span className="ml-auto flex flex-wrap items-center gap-1.5 sm:flex-nowrap">
            <Select
              size="sm"
              className="sm:w-56"
              label={t("Job of {name}", { name: row.name || t("this creature") })}
              value={row.authored ? row.job : AS_PRINTED}
              disabled={busy}
              onChange={(value) => void change(row.ref, { job: value === AS_PRINTED ? null : (value as CompanyJob) })}
              options={[
                { value: AS_PRINTED, label: t("{job} (from its stat block)", { job: t(JOB_LABELS[row.guess]) }) },
                ...COMPANY_JOBS.map((job) => ({ value: job as string, label: t(JOB_LABELS[job]) })),
              ]}
            />
            <Select
              size="sm"
              className="sm:w-28"
              label={t("How many of {name}", { name: row.name || t("this creature") })}
              value={row.size}
              disabled={busy}
              onChange={(value) => void change(row.ref, { size: value })}
              options={COMPANY_SIZES.map((size) => ({ value: size, label: t(SIZE_LABELS[size]) }))}
            />
            <KitButton tone="small" busy={busy} disabled={busy} onClick={() => void save(rows.filter((kept) => kept.ref !== row.ref))} aria-label={t("Take {name} out of the usual company", { name: row.name || t("this creature") })} title={t("Take it out of the list; the creature itself stays")}>
              <Trash2 className="size-3.5" />
            </KitButton>
          </span>
        </div>
      ))}

      {rows.length >= COMPANY_MAX ? (
        <p className="text-xs text-stone-500">{t("A usual company lists up to {max} creatures.", { max: COMPANY_MAX })}</p>
      ) : adding ? (
        <div className="flex flex-col gap-1.5 rounded-lg border border-stone-700/60 p-2" data-testid="world-company-adding">
          {own.length ? (
            <Select
              label={t("Your creatures")}
              value="__none"
              placeholder={t("Your creatures")}
              onChange={(ref) => ref !== "__none" && void add(ref)}
              options={[{ value: "__none", label: t("One of yours") }, ...own.filter((row) => !rows.some((kept) => kept.ref === row.ref)).map((row) => ({ value: row.ref, label: row.name }))]}
            />
          ) : null}
          <ContentPick kind="monsters" label={t("Pick a creature from the rulebook")} placeholder={t("Goblin, Owlbear...")} onPick={(entry) => entry.slug && void add(entry.slug)} />
          <span className="flex flex-wrap gap-1.5">
            <KitButton tone="small" onClick={() => setAdding(false)}>
              {t("Cancel")}
            </KitButton>
          </span>
        </div>
      ) : (
        <span className="flex flex-wrap gap-1.5">
          <KitButton tone="small" onClick={() => setAdding(true)}>
            <Plus className="size-3.5" /> {t("Add a creature")}
          </KitButton>
        </span>
      )}
      {error ? <PanelError>{error}</PanelError> : null}
    </section>
  );
}
