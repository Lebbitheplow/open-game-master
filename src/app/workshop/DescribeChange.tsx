"use client";

import { Check, Loader2, Sparkles } from "lucide-react";
import { useState } from "react";
import { Field, addChip } from "@/app/workshop/kit";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { hostOffers, offersStoryModel, useCapabilities } from "@/lib/use-capabilities";
import { DESCRIBE_MAX, type Suggestion } from "@/lib/workshop/describe-change-logic";

// "Or say it in your own words": a change asked for in a sentence, answered
// with suggestions the author ticks one by one (src/lib/workshop/
// describe-change-logic.ts). The ticked ones join the picks of the panel it
// sits in, so the same figures show what they do before anything is applied.
// Not drawn where the server has no text model to ask.

export function DescribeChange({
  campaignId,
  body,
  placeholder,
  labelOf,
  ticked,
  onTicked,
}: {
  campaignId?: string;
  // What the change is to, as the route takes it, without the request.
  body: () => Record<string, unknown>;
  placeholder: string;
  // A pick of the panel's in the panel's own words.
  labelOf: (entry: Extract<Suggestion, { kind: "pick" }>) => string;
  ticked: readonly Suggestion[];
  onTicked: (next: Suggestion[]) => void;
}) {
  const t = useT();
  const capabilities = useCapabilities();
  const [asked, setAsked] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offered, setOffered] = useState<Suggestion[]>([]);
  if (!campaignId || !offersStoryModel(capabilities) || !hostOffers(capabilities, "describeChange")) {
    return null;
  }

  async function ask() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/describe-change`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body(), asked: asked.trim() }),
      });
      const payload = (await response.json().catch(() => ({}))) as { suggestions?: Suggestion[]; error?: string };
      if (!response.ok || !payload.suggestions) {
        setError(payload.error ?? t("That could not be suggested. Try again."));
        return;
      }
      setOffered(payload.suggestions);
      // Ticked to begin with: the figures show what was asked for, and one
      // that does not fit is a press away from gone. A new trait is not: it
      // is a rule the model made up, for the author to read first.
      onTicked(payload.suggestions.filter((entry) => entry.kind !== "trait"));
    } catch {
      setError(t("Could not reach the server. Try again."));
    } finally {
      setBusy(false);
    }
  }

  const words = (entry: Suggestion): { label: string; text: string } => {
    switch (entry.kind) {
      case "name":
        return { label: t("Name"), text: entry.to };
      case "desc":
        return { label: t("Look"), text: entry.to };
      case "rename":
        return { label: t("Rename"), text: t("{from} to {to}", { from: entry.from, to: entry.to }) };
      case "trait":
        return { label: t("New trait"), text: entry.line };
      default:
        return { label: t("Adjust"), text: labelOf(entry) };
    }
  };

  return (
    <div className="flex flex-col gap-2" data-testid="describe-change">
      <Field as="label" label={t("Or say it in your own words")}>
        <span className="flex gap-1.5">
          <input
            value={asked}
            maxLength={DESCRIBE_MAX}
            onChange={(event) => setAsked(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && asked.trim() && !busy) {
                event.preventDefault();
                void ask();
              }
            }}
            placeholder={placeholder}
            className={cn(ui.input, "min-w-0 flex-1")}
          />
          <button type="button" disabled={busy || !asked.trim()} aria-busy={busy} onClick={() => void ask()} className={cn(ui.btnSmall, addChip, "shrink-0 gap-1")}>
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden="true" /> : <Sparkles className="size-3.5" aria-hidden="true" />} {t("Suggest")}
          </button>
        </span>
      </Field>
      {error ? <p role="alert" className="motion-shake text-xs text-red-400">{error}</p> : null}
      {offered.length ? (
        <ul className="reveal stagger flex flex-col gap-1" aria-label={t("Suggested changes")}>
          {offered.map((entry) => {
            const on = ticked.some((row) => row.id === entry.id);
            const { label, text } = words(entry);
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => onTicked(on ? ticked.filter((row) => row.id !== entry.id) : [...ticked, entry])}
                  className={cn("motion-press flex min-h-10 w-full items-start gap-2 rounded-md border px-2.5 py-2 text-left text-xs", on ? "border-amber-500/50 bg-amber-400/10 text-stone-100" : "border-stone-800 text-stone-500")}
                >
                  <span className={cn("mt-px grid size-4 shrink-0 place-items-center rounded-sm border", on ? "border-amber-400 bg-amber-400 text-stone-950" : "border-stone-600")} aria-hidden="true">
                    {on ? <Check className="size-3" /> : null}
                  </span>
                  <span className="min-w-0 leading-relaxed">
                    <span className="font-display tracking-wide text-amber-100">{label}</span> {text}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
