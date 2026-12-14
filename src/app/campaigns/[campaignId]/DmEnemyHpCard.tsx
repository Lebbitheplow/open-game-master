"use client";

import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { cn } from "@/lib/cn";
import { offerCorrectionReason } from "@/lib/correction-offer";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { Select } from "@/components/ui/Select";
import { FieldLabel } from "@/app/campaigns/[campaignId]/DmConsoleParts";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { LocalizedText, useDisplayT } from "@/components/ui/LocalizedText";


// The DM's hand on an enemy's hit points (U:UD9): the troll regenerates, a
// cult healer patched up the lieutenant, a number was mistyped. Only the DM
// seat reaches the route (src/app/api/campaigns/[campaignId]/dm/enemy-hp),
// and the engine's rules still hold: a dead or fled creature is not brought
// back this way, and a drop to 0 goes through Damage an enemy.
export function DmEnemyHpCard({
  campaignId,
  encounter,
}: {
  campaignId: string;
  encounter: PublicEncounter;
}) {
  const _displayRu = useDisplayT();
  const t = useT();
  const standing = (encounter.enemies ?? []).filter((enemy) => enemy.status === "alive");
  const [enemyId, setEnemyId] = useState("");
  const picked = standing.find((enemy) => enemy.id === enemyId) ?? null;
  const [hp, setHp] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<{ name: string; hp: string | number; woke: boolean } | null>(null);

  if (!standing.length) {
    return null;
  }
  const value = hp ?? picked?.currentHp ?? 1;

  async function save() {
    if (!picked) {
      return;
    }
    setBusy(true);
    setError("");
    setDone(null);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/enemy-hp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enemyId: picked.id, currentHp: value }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; name?: string; hp?: string; woke?: boolean };
      if (!response.ok) {
        setError(data.error ?? "The engine refused that.");
        return;
      }
      setDone({ name: data.name ?? picked.name, hp: data.hp ?? value, woke: Boolean(data.woke) });
      offerCorrectionReason(campaignId, data);
      setHp(null);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={cn(ui.card, "reveal mt-3 space-y-2.5 p-3")} aria-label={_displayRu("Correct an enemy's hit points")}>
      <div>
        <p className="gold-title font-display text-sm tracking-wide"><LocalizedText>{"Correct an enemy&apos;s hit points"}</LocalizedText></p>
        <p className="text-xs leading-snug text-stone-400"><LocalizedText>{"A regeneration, a healer, a slip on the tray. A drop to 0 goes through Damage an enemy."}</LocalizedText></p>
      </div>
      <div>
        <FieldLabel><LocalizedText>Enemy</LocalizedText></FieldLabel>
        <Select
          value={enemyId}
          onChange={(next) => {
            setEnemyId(next);
            setHp(null);
            setDone(null);
            setError("");
          }}
          options={[
            { value: "", label: t("Pick an enemy") },
            ...standing.map((enemy) => ({
              value: enemy.id,
              label: `${enemy.name}${enemy.currentHp !== undefined ? ` (${enemy.currentHp}/${enemy.maxHp})` : ""}`,
              icon: { kind: "glyph" as const, key: "system-bestiary" },
            })),
          ]}
          label={_displayRu("Enemy")}
          placeholder={_displayRu("Pick an enemy")}
        />
      </div>
      {picked ? (
        <div className="reveal flex flex-wrap items-center gap-2">
          <NumberStepper
            value={value}
            min={1}
            max={picked.maxHp ?? 10000}
            onChange={(next) => setHp(next)}
            label={t("Hit points for {name}", { name: picked.name })}
            suffix={picked.maxHp !== undefined ? `/ ${picked.maxHp}` : undefined}
          />
          <button type="button" onClick={save} disabled={busy} aria-busy={busy} className={ui.btnPrimary}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}<LocalizedText>{"Set"}</LocalizedText></button>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="motion-shake text-xs text-red-300">
          {_displayRu(error)}
        </p>
      ) : null}
      {done ? <p role="status" className="live-in text-xs text-emerald-300">{t(done.woke ? "{name} now has {hp} hit points and wakes." : "{name} now has {hp} hit points.", { name: done.name, hp: done.hp })}</p> : null}
    </section>
  );
}
