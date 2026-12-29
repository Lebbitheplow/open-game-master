"use client";

import { useState } from "react";
import { PromptDialog } from "@/components/ui/PromptDialog";
import { useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// A creature a card can name: a pet by the name it has, or one a spell made
// by its own sheet's id, with the hero it is bound to.
export type NamedCreature = { ownerId: string; ref: string; name: string };

// The creatures the menu on this card names: the hero's pets on the hero's
// card, a steed or a summoned creature on its own.
export function creaturesToName(sheet: CharacterSheet): NamedCreature[] {
  if (sheet.summon) {
    return sheet.summon.unbound ? [] : [{ ownerId: sheet.summon.casterId, ref: sheet.id, name: sheet.name }];
  }
  return (sheet.pets ?? []).map((pet) => ({ ownerId: sheet.id, ref: pet.name, name: pet.name }));
}

// "Rename Imp" on a party card's menu: the name goes on the sheet, the board
// and to the GM's tools (src/lib/dm/pet-name.ts). Before this an imp the
// whole table called Ledger stayed Imp, and every call for Ledger was refused.
export function CreatureNameDialog({ campaignId, creature, onClose }: { campaignId: string; creature: NamedCreature | null; onClose: () => void }) {
  const t = useT();
  const [refused, setRefused] = useState<{ creature: NamedCreature; tried: string; error: string } | null>(null);
  const shown = refused?.creature ?? creature;

  async function rename(target: NamedCreature, name: string) {
    let error = "";
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/sheet/pet`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: target.ownerId, creature: target.ref, name }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        error = data.error ?? t("The name could not be saved. Try again.");
      }
    } catch {
      error = t("Could not reach the server.", { context: "table.unreachable" });
    }
    // Refused, the question comes back with the reason and what was typed.
    setRefused(error ? { creature: target, tried: name, error } : null);
  }

  return (
    <PromptDialog
      open={Boolean(shown)}
      title={t("Rename {name}", { name: shown?.name ?? "" })}
      label={t("Its name")}
      defaultValue={refused?.tried ?? shown?.name ?? ""}
      maxLength={60}
      submitLabel={t("Save")}
      extra={refused ? <p role="alert" className="text-xs text-red-300">{refused.error}</p> : undefined}
      onSubmit={(name) => {
        if (shown) void rename(shown, name);
      }}
      onOpenChange={(open) => {
        if (!open) {
          setRefused(null);
          onClose();
        }
      }}
    />
  );
}
