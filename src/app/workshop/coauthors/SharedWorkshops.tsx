"use client";

import { Check, Users, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { KitButton } from "@/app/campaigns/[campaignId]/PanelKit";
import { SectionHead } from "@/components/ui/SectionHead";
import { workshopPlate } from "@/app/workshop/plates";
import type { WorkshopInviteSummary, WorkshopSummary } from "@/app/workshop/types";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";

// The shelf's part for other people's workshops: invites to co-author one,
// waiting on an answer, and the workshops already shared with the reader,
// each marked with whose it is. Neither shows until there is one.

export function WorkshopInvites({ invites, onAnswered }: { invites: WorkshopInviteSummary[]; onAnswered: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  if (!invites.length) return null;

  async function answer(invite: WorkshopInviteSummary, accept: boolean) {
    setBusy(invite.workshopId);
    setError("");
    const response = await fetch(`/api/workshops/invites/${invite.workshopId}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accept }),
    }).catch(() => null);
    setBusy("");
    if (!response?.ok) {
      const payload = (await response?.json().catch(() => null)) as { error?: string } | null;
      setError(payload?.error ?? t("Could not reach the server. Nothing was answered; try again."));
      return;
    }
    onAnswered();
  }

  return (
    <section className="reveal mb-6" aria-label={t("Invites to co-author")} data-testid="workshop-invites">
      <SectionHead title={t("Invites to co-author")} glyph="tab-friends" />
      {error ? <p role="alert" className="motion-shake mb-2 text-sm text-red-400">{error}</p> : null}
      <ul className="stagger flex flex-col gap-2">
        {invites.map((invite) => (
          <li key={invite.workshopId} className={cn(ui.card, "motion-pop flex flex-wrap items-center gap-3 p-3")} data-testid="workshop-invite">
            <Users className="size-5 shrink-0 text-sky-300" aria-hidden="true" />
            <p className="min-w-0 flex-1 text-sm text-stone-200">
              {t("{name} invited you to co-author \"{title}\". You would edit every tool in it; it stays theirs.", { name: invite.ownerName, title: invite.title })}
            </p>
            <div className="flex gap-2">
              <KitButton tone="secondary" disabled={busy === invite.workshopId} onClick={() => void answer(invite, false)} className="min-h-10" aria-label={t("Decline the invite to {title}", { title: invite.title })}>
                <X className="size-4" aria-hidden="true" /> {t("Decline")}
              </KitButton>
              <KitButton tone="primary" busy={busy === invite.workshopId} disabled={busy === invite.workshopId} onClick={() => void answer(invite, true)} className="min-h-10" data-testid="accept-invite" aria-label={t("Accept the invite to {title}", { title: invite.title })}>
                <Check className="size-4" aria-hidden="true" /> {t("Accept")}
              </KitButton>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SharedWorkshopList({ workshops }: { workshops: WorkshopSummary[] }) {
  const t = useT();
  if (!workshops.length) return null;
  return (
    <section className="reveal mt-8" aria-label={t("Shared with you")} data-testid="shared-workshops">
      <SectionHead title={t("Shared with you")} glyph="tab-friends" />
      <ul className="stagger-up grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {workshops.map((workshop) => (
          <li key={workshop.id} className="relative">
            <Link
              href={`/workshop/${workshop.id}`}
              className={cn(ui.tile, ui.tileHover, "aspect-[5/4] w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40")}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={workshopPlate(workshop.id)} alt="" loading="lazy" className="aspect-video w-full rounded-lg border border-amber-400/20 object-cover" />
              <span className="line-clamp-2 font-display text-[13px] font-semibold tracking-[0.12em] text-amber-50">{workshop.title}</span>
              <span className="inline-flex items-center gap-1 text-xs text-sky-300" data-testid="shared-tile-owner">
                <Users className="size-3" aria-hidden="true" /> {t("Shared by {name}", { name: workshop.ownerName ?? "" })}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
