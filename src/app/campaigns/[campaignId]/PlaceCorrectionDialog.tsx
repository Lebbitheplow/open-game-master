"use client";

import { useState } from "react";
import { Dialog } from "@/components/ui/Dialog";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { KitButton, PanelError } from "./PanelKit";

// Where the party really is, for whoever steers the story (issue 1630): the
// storyteller told an arrival and the record stayed behind. Opened from the
// Map tab for a charted area ("The party is here") or to name any other
// place. It says before anything changes that this is no move in the story:
// no turn, no time, no narration (POST party/place). The table hears it
// through location_updated and one line in the transcript.
type Props = {
  campaignId: string;
  // The charted area the party is at, or null to ask for a name.
  place: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // The place is put right: the panel shows where the party is again.
  onCorrected: () => void;
};

export function PlaceCorrectionDialog(props: Props) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange} title={props.place ? t("Is the party at {name}?", { name: props.place.name }) : t("Where is the party?")}>
      {/* Its own component: the dialog drops it on closing, and a name half
          typed or an old refusal with it. */}
      <CorrectionForm {...props} />
    </Dialog>
  );
}

function CorrectionForm({ campaignId, place, onOpenChange, onCorrected }: Props) {
  const t = useT();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function correct() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/party/place`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(place ? { locationId: place.id } : { name: name.trim() }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error ?? t("The party's place could not be corrected."));
        return;
      }
      onCorrected();
      onOpenChange(false);
    } catch {
      setError(t("Could not reach the server.", { context: "table.ask.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3"
      data-testid="place-correction"
      onSubmit={(event) => {
        event.preventDefault();
        void correct();
      }}
    >
      {place ? null : (
        <label className="block space-y-1">
          <span className="text-xs text-stone-300">{t("Name of the place")}</span>
          <input
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the dialog opens because the lead asked to name a place
            autoFocus
            className={cn(ui.input, "h-10 text-sm")}
          />
          <span className="block text-xs leading-5 text-stone-400">{t("A place that is not on the map yet is added to it.")}</span>
        </label>
      )}
      <p className="text-xs leading-5 text-stone-400">
        {t("This corrects the record, for when the story has the party in one place and the map in another. It takes no turn, no time passes and nothing is narrated. The GM reads the new place on its next turn.")}
      </p>
      {error ? <PanelError className="reveal">{error}</PanelError> : null}
      <div className="flex justify-end gap-1.5">
        <KitButton className="min-h-10" onClick={() => onOpenChange(false)}>
          {t("Cancel")}
        </KitButton>
        <KitButton tone="primary" type="submit" className="min-h-10" disabled={busy || (!place && !name.trim())} busy={busy}>
          {t("Correct the place")}
        </KitButton>
      </div>
    </form>
  );
}
