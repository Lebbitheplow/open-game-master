"use client";

import { useState } from "react";
import ExtraFeatEditor from "@/app/characters/builder/ExtraFeatEditor";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { giftChangeOf, NO_GIFTS, type GiftDraft } from "@/lib/characters/gift-draft-logic";
import { useT } from "@/lib/locale";
import type { CreateSheetInput } from "@/lib/schemas/sheet";
import { ui } from "@/lib/ui";

// An owner gives their own hero a feat beyond what its level earned, or takes
// one back (issue 1542). A copy already at a table is that table's.
export function ExtraFeatsDialog<Character>({
  characterId,
  sheet,
  level,
  onSaved,
  onClose,
}: {
  characterId: string;
  sheet: CreateSheetInput;
  level: number;
  // The character as the route answers it, for the page to show.
  onSaved: (character: Character) => void;
  onClose: () => void;
}) {
  const t = useT();
  const [draft, setDraft] = useState<GiftDraft>(NO_GIFTS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const change = giftChangeOf(draft);

  async function save() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/characters/${characterId}/feats`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      const data = (await response.json().catch(() => ({}))) as { character?: Character; error?: string };
      if (!response.ok || !data.character) {
        setError(data.error || t("Could not save the feats."));
        return;
      }
      onSaved(data.character);
      onClose();
    } catch {
      setError(t("Could not reach the server.", { context: "creator.error.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={t("Extra feats for {name}", { name: sheet.name })} icon={<GameIcon icon={{ kind: "glyph", key: "rest-level-up" }} size="size-7" />}>
      <p className="mb-3 text-xs text-stone-400">
        {t("A feat beyond what their level earned. It spends no improvement. At a table you do not run, whoever runs the story is asked before it counts.")}
      </p>
      <ExtraFeatEditor sheet={sheet} level={level} draft={draft} onChange={setDraft} />
      {error ? <p role="alert" className="motion-shake mt-3 text-sm text-red-400">{error}</p> : null}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" onClick={onClose} className={ui.btnSecondary}>
          {t("Cancel")}
        </button>
        <button type="button" onClick={() => void save()} disabled={busy || !change} aria-busy={busy || undefined} className={ui.btnPrimary}>
          {t("Save", { context: "action.save" })}
        </button>
      </div>
    </Dialog>
  );
}
