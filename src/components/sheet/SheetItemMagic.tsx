"use client";

import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { Select } from "@/components/ui/Select";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A character's items that grow and the enhancements laid on them (the
// living world build-out; src/lib/homebrew/item-growth.ts,
// enhancement-data.ts). Everyone at the table sees how far a growing item
// has come and what runes an item bears; whoever runs the story may add to a
// counter and lay or lift an enhancement here, at no cost (downtime is where
// a character pays for one). The block shows only when there is something to
// show or, for the GM, something the table's workshop could lay.
//
// The bar eases to its new length and a reached stage's name rises in, so a
// stage the engine announces is seen arriving.

type Offered = { id: string; name: string; noun: string; body: boolean; describe: string; fits: number[] };

export function SheetItemMagic({ sheet, steersStory, className }: { sheet: CharacterSheet; steersStory: boolean; className?: string }) {
  const t = useT();
  const [offered, setOffered] = useState<Offered[]>([]);
  const [body, setBody] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const [picked, setPicked] = useState("");
  const [target, setTarget] = useState("");
  const stamp = `${sheet.updatedAt}|${sheet.equipment.length}|${sheet.features.length}`;

  useEffect(() => {
    if (!steersStory) return;
    let live = true;
    fetch(`/api/campaigns/${sheet.campaignId}/sheet/item-magic?characterId=${encodeURIComponent(sheet.id)}`)
      .then((response) => (response.ok ? response.json() : { enhancements: [], body: [] }))
      .then((data: { enhancements?: Offered[]; body?: string[] }) => {
        if (!live) return;
        setOffered(Array.isArray(data.enhancements) ? data.enhancements : []);
        setBody(Array.isArray(data.body) ? data.body : []);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [sheet.campaignId, sheet.id, steersStory, stamp]);

  const growing = sheet.equipment.map((row, index) => ({ row, index })).filter(({ row }) => row.gear?.growth && row.identified !== false);
  const enhanced = sheet.equipment.map((row, index) => ({ row, index })).filter(({ row }) => row.enhancements?.length);
  if (!growing.length && !enhanced.length && !body.length && !(steersStory && offered.length)) return null;

  async function send(body: Record<string, unknown>) {
    setBusy(true);
    setNote(null);
    try {
      const response = await fetch(`/api/campaigns/${sheet.campaignId}/sheet/item-magic`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ characterId: sheet.id, ...body }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; line?: string; grown?: { item: string; count: number } };
      setNote(response.ok ? { text: data.line ?? (data.grown ? t("{item} now counts {count}.", { item: data.grown.item, count: data.grown.count }) : t("Done.")), error: false } : { text: data.error ?? t("That did not work."), error: true });
      if (response.ok && body.action === "lay") setPicked("");
    } finally {
      setBusy(false);
    }
  }

  const choice = offered.find((entry) => entry.id === picked) ?? null;
  const targets = choice ? (choice.body ? [] : choice.fits.filter((index) => sheet.equipment[index])) : [];

  return (
    <div className={cn("reveal space-y-2 rounded-lg border border-stone-800 bg-stone-950/40 px-3 py-2", className)} data-item-magic>
      <p className="text-[10px] uppercase tracking-[0.14em] text-stone-500">{t("Items that grow and change")}</p>
      {growing.length ? (
        <ul className="stagger-up space-y-2">
          {growing.map(({ row, index }) => {
            const growth = row.gear!.growth!;
            const span = growth.next ?? growth.count;
            const share = span > 0 ? Math.min(100, Math.round((growth.count / span) * 100)) : 100;
            return (
              <li key={`${row.name}-${index}`} className="space-y-1" data-growing-item={row.name}>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
                  <span className="font-display tracking-wide text-amber-200">{row.name}</span>
                  <span key={growth.stage} className="animate-fade-up text-[11px] text-stone-400">
                    {growth.stage
                      ? t("stage {stage} of {stages}", { stage: growth.stage, stages: growth.stages })
                      : t("not yet awake")}
                  </span>
                </div>
                <div
                  role="meter"
                  aria-label={t("{counter} toward the next stage", { counter: growth.counter })}
                  aria-valuemin={0}
                  aria-valuemax={span}
                  aria-valuenow={growth.count}
                  className="h-1.5 overflow-hidden rounded-full bg-stone-800"
                >
                  <div className="h-full rounded-full bg-amber-400/80 transition-[width] duration-700 ease-out" style={{ width: `${share}%` }} data-growth-bar />
                </div>
                <p className="text-[11px] text-stone-400">
                  {growth.next
                    ? t("{count} of {next} {counter}{name}", { count: growth.count, next: growth.next, counter: growth.counter, name: growth.nextName ? t(": then {name}", { name: growth.nextName }) : "" })
                    : t("{count} {counter}: fully grown", { count: growth.count, counter: growth.counter })}
                </p>
                {steersStory ? (
                  <div className="flex flex-wrap gap-1.5">
                    {[1, 5].map((amount) => (
                      <button
                        key={amount}
                        type="button"
                        disabled={busy}
                        onClick={() => void send({ action: "award", itemIndex: index, amount })}
                        className={cn(ui.btnSmall, "pointer-coarse:min-h-10")}
                        aria-label={t("Add {amount} {counter} to {item}", { amount, counter: growth.counter, item: row.name })}
                      >
                        <Plus className="size-3" aria-hidden="true" /> {amount}
                      </button>
                    ))}
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {enhanced.length || body.length ? (
        <ul className="stagger-pop flex flex-wrap gap-1.5">
          {enhanced.flatMap(({ row, index }) =>
            (row.enhancements ?? []).map((held) => (
              <li key={`${index}-${held.id}`} className="inline-flex items-center gap-1 rounded-full border border-violet-800/60 bg-violet-950/40 py-0.5 pl-2.5 pr-1 text-[11px] text-violet-100">
                <span>{t("{enhancement} on {item}", { enhancement: held.name, item: row.name })}</span>
                {steersStory ? (
                  <button type="button" disabled={busy} onClick={() => void send({ action: "lift", enhancement: held.name, itemIndex: index })} className="grid size-6 place-items-center rounded-full hover:bg-violet-800/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 pointer-coarse:size-10" aria-label={t("Take {enhancement} off {item}", { enhancement: held.name, item: row.name })}>
                    <X className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            )),
          )}
          {body.map((mark) => (
            <li key={`body-${mark}`} className="inline-flex items-center gap-1 rounded-full border border-violet-800/60 bg-violet-950/40 py-0.5 pl-2.5 pr-1 text-[11px] text-violet-100">
              <span>{t("{enhancement} on the body", { enhancement: mark })}</span>
              <button type="button" disabled={busy} onClick={() => void send({ action: "lift", enhancement: mark })} className="grid size-6 place-items-center rounded-full hover:bg-violet-800/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 pointer-coarse:size-10" aria-label={t("Take {enhancement} off", { enhancement: mark })}>
                <X className="size-3" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {steersStory && offered.length ? (
        <div className="space-y-1">
        {/* The picker's own name is for screen readers (Select.tsx): without
            these words the GM read a bare dropdown and a button "Lay it". */}
        <p className="text-[11px] text-stone-400">{t("Lay an enhancement")}</p>
        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Select
            value={picked}
            label={t("Lay an enhancement")}
            placeholder={t("Pick one from the workshop...")}
            options={offered.map((entry) => ({ value: entry.id, label: entry.name, hint: entry.describe }))}
            onChange={(id) => {
              setPicked(id);
              const next = offered.find((entry) => entry.id === id);
              setTarget(next && !next.body && next.fits.length ? String(next.fits[0]) : "");
            }}
          />
          {choice && !choice.body ? (
            targets.length ? (
              <Select
                value={target}
                label={t("On")}
                options={targets.map((index) => ({ value: String(index), label: sheet.equipment[index].name }))}
                onChange={setTarget}
              />
            ) : (
              <p role="status" className="live-in text-[11px] text-amber-300/90">{t("{name} fits nothing {who} carries.", { name: choice.name, who: sheet.name })}</p>
            )
          ) : choice ? (
            <p className="text-[11px] text-stone-400">{t("On the body: no slot, no item.")}</p>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={busy || !choice || (!choice.body && !targets.length)}
            onClick={() => void send({ action: "lay", enhancementId: picked, ...(choice && !choice.body ? { itemIndex: Number(target) } : {}) })}
            className={cn(ui.btnSmall, "pointer-coarse:min-h-10")}
          >
            {t("Lay it")}
          </button>
        </div>
        </div>
      ) : null}
      {note ? (
        <p key={note.text} role={note.error ? "alert" : "status"} className={cn("animate-fade-up text-[11px]", note.error ? "text-amber-300" : "text-sky-200/90")}>
          {note.text}
        </p>
      ) : null}
    </div>
  );
}
