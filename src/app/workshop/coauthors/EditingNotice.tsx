"use client";

import { BookOpen, PenLine, UserRound } from "lucide-react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { useLocale, useT } from "@/lib/locale";
import { localeTag } from "@/lib/messages-logic";
import type { HoldState } from "@/app/workshop/coauthors/useEditingHold";

// What an editor says about whose turn it is in a shared workshop
// (useEditingHold.ts): someone else has this entry open, so read it or take
// it over; or you are reading it while they edit. Says nothing while the
// editor is the author's own, or the workshop is not shared.
export function EditingNotice({
  state,
  holder,
  onRead,
  onTake,
}: {
  state: HoldState;
  holder: { name: string; since: number } | null;
  onRead: () => void;
  onTake: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  if (state === "solo" || state === "mine") return null;
  if (state === "asking") {
    return (
      <p className="live-in text-xs text-stone-500" role="status" data-testid="editing-asking">
        {t("Checking whether someone else is editing this…")}
      </p>
    );
  }
  const since = holder ? new Intl.DateTimeFormat(localeTag(locale), { timeStyle: "short" }).format(new Date(holder.since)) : "";
  const who = holder?.name ?? "";
  return (
    <div
      role={state === "held" ? "alertdialog" : "status"}
      aria-live="polite"
      aria-label={t("Someone else is editing this entry")}
      data-testid="editing-notice"
      data-state={state}
      className="reveal flex flex-col gap-2 rounded-lg border border-sky-700/50 bg-sky-950/30 p-3 text-sm text-sky-100"
    >
      <p className="flex items-start gap-2">
        <UserRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span>
          {holder
            ? state === "held"
              ? t("{name} has had this entry open since {time}. Two people saving the same entry would write over each other, so one edits at a time.", { name: who, time: since })
              : t("You are reading this entry. {name} is editing it, and their saves will show here.", { name: who })
            : t("You are reading this entry. Nobody is editing it now.")}
        </span>
      </p>
      <div className="flex flex-wrap gap-2">
        {state === "held" ? (
          <KitButton tone="secondary" onClick={onRead} className="min-h-10" data-testid="editing-read">
            <BookOpen className="size-4" aria-hidden="true" /> {t("Open read-only")}
          </KitButton>
        ) : null}
        <KitButton tone="primary" onClick={onTake} className="min-h-10" data-testid="editing-take">
          <PenLine className="size-4" aria-hidden="true" /> {holder ? t("Take over from {name}", { name: who }) : t("Edit it")}
        </KitButton>
      </div>
      {state === "held" && holder ? (
        <p className="text-xs text-sky-200/80">{t("Taking over turns {name}'s editor read-only. Anything they have not saved stays on their screen for them to copy.", { name: who })}</p>
      ) : null}
    </div>
  );
}

// "Last edited by", for an entry of a shared workshop.
export function LastEdited({ name, at, className }: { name: string; at: string; className?: string }) {
  const t = useT();
  const locale = useLocale();
  if (!name || !at) return null;
  const when = new Intl.DateTimeFormat(localeTag(locale), { dateStyle: "medium", timeStyle: "short" }).format(new Date(at));
  return (
    <p className={className ?? "text-[11px] text-stone-500"} data-testid="last-edited">
      {t("Last edited by {name}, {when}", { name, when })}
    </p>
  );
}
