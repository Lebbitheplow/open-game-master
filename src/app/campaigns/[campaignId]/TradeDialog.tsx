"use client";

import { ArrowLeftRight, Loader2 } from "lucide-react";
import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { CoinField, coinsCopper, ItemPicker, NO_COINS, pickedLines, type Coins, type Picked } from "@/app/campaigns/[campaignId]/PackPickers";
import { useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { purseCopper } from "@/lib/srd/currency";

// Player-to-player trade (docs/vtt-parity-implementation-plan.md 11.2): two
// columns, what I hand over and what I ask for, coins under each. The
// server checks both sides now and again when the other player accepts.

export function TradeDialog({ campaignId, me, them, onClose }: { campaignId: string; me: CharacterSheet; them: CharacterSheet; onClose: () => void }) {
  const t = useT();
  const [give, setGive] = useState<Picked>({});
  const [want, setWant] = useState<Picked>({});
  const [giveCoins, setGiveCoins] = useState<Coins>(NO_COINS);
  const [wantCoins, setWantCoins] = useState<Coins>(NO_COINS);
  const giveCp = coinsCopper(giveCoins);
  const wantCp = coinsCopper(wantCoins);
  const short = giveCp > purseCopper(me) || wantCp > purseCopper(them);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const giving = pickedLines(me.equipment, give).map(({ name, qty }) => ({ name, qty }));
  const wanting = pickedLines(them.equipment, want).map(({ name, qty }) => ({ name, qty }));
  const empty = !giving.length && !wanting.length && !giveCp && !wantCp;

  async function offer() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/item-proposals`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toCharacterId: them.id, give: giving, giveCp, want: wanting, wantCp }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(String(data.error ?? t("The offer could not be made.")));
        return;
      }
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? null : onClose())} title={t("Trade with {name}", { name: them.name })} icon={<ArrowLeftRight className="size-4 text-amber-400" />} width="w-[min(94vw,40rem)]">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/50 p-2.5">
          <p className="font-display text-sm text-amber-100">{t("{name} gives", { name: me.name })}</p>
          <ItemPicker items={me.equipment} picked={give} onChange={setGive} title={t("From my pack")} empty={t("Nothing carried.")} />
          <CoinField who={me.name} purse={purseCopper(me)} value={giveCoins} onChange={setGiveCoins} />
        </div>
        <div className="space-y-2 rounded-lg border border-stone-800 bg-stone-950/50 p-2.5">
          <p className="font-display text-sm text-amber-100">{t("{name} gives", { name: them.name })}</p>
          <ItemPicker items={them.equipment} picked={want} onChange={setWant} title={t("From their pack")} empty={t("Nothing carried.")} />
          <CoinField who={them.name} purse={purseCopper(them)} value={wantCoins} onChange={setWantCoins} />
        </div>
      </div>
      {error ? <p className="motion-shake mt-2 text-[11px] text-red-400">{error}</p> : null}
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded border border-stone-700 px-3 py-1 text-xs text-stone-400 hover:bg-stone-900">
          {t("Never mind")}
        </button>
        <button type="button" disabled={busy || empty || short} onClick={() => void offer()} className="flex items-center gap-1 rounded border border-amber-700 bg-amber-950/50 px-3 py-1 text-xs text-amber-100 disabled:opacity-50">
          {busy ? <Loader2 className="size-3 animate-spin" /> : <ArrowLeftRight className="size-3" />} {t("Offer the trade")}
        </button>
      </div>
    </Dialog>
  );
}
