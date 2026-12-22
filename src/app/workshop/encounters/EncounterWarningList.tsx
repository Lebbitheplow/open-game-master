"use client";

import Link from "next/link";
import { AlertTriangle, Info } from "lucide-react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { workshopHref } from "@/lib/workshop/links";
import type { EncounterWarning, WarningAbout } from "@/lib/workshop/encounter-warnings-logic";

// What makes a fight dangerous, one plain sentence each, under the numbers
// that say how dangerous it is (src/lib/workshop/encounter-warnings-logic.ts).
// Each names who it is about, and a name with a page opens it: a creature
// built in this workshop opens in the Bestiary, a book creature at its
// rulebook page, a library character at their sheet. A stand-in party
// member has no page, so their name is only said.

// A typical character of the party the budget assumes opens the Party
// tool, where the workshop's party size and level are set.
function aboutHref(about: WarningAbout, workshopId: string | null): string | null {
  if (about.kind === "creature" && about.ref.startsWith("homebrew:")) {
    return workshopId ? workshopHref(`/workshop/${workshopId}`, { system: "bestiary", open: about.ref.slice("homebrew:".length) }) : null;
  }
  if (about.kind === "hero" && about.typical) {
    return workshopId ? workshopHref(`/workshop/${workshopId}`, { system: "party" }) : null;
  }
  return about.href ?? null;
}

// A finger's height on a phone, a line's on a desk.
const chip = "inline-flex min-h-11 items-center rounded-full border px-3 text-[11px] leading-none sm:min-h-7 sm:px-2";

function AboutChip({ about, workshopId }: { about: WarningAbout; workshopId: string | null }) {
  const t = useT();
  const href = aboutHref(about, workshopId);
  const tone = about.kind === "creature" ? "border-red-500/30 text-red-200" : "border-sky-500/30 text-sky-200";
  const label = about.kind === "hero" && about.ally ? t("{name} (ally)", { name: about.name }) : about.name;
  if (!href) {
    return <span className={cn(chip, tone, "opacity-80")}>{label}</span>;
  }
  return (
    <Link
      href={href}
      className={cn(chip, tone, "underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300 motion-press")}
      aria-label={about.kind === "creature" ? t("Open {name}", { name: about.name }) : about.typical ? t("Open the party this workshop is built for") : t("Open {name}'s sheet", { name: about.name })}
      data-warning-about={about.kind === "creature" ? about.ref : about.id}
    >
      {label}
    </Link>
  );
}

export function EncounterWarningList({
  warnings,
  workshopId = null,
  compact = false,
}: {
  warnings: EncounterWarning[] | undefined;
  workshopId?: string | null;
  // In a list of fights: the sentences smaller, with no heading.
  compact?: boolean;
}) {
  const t = useT();
  if (!warnings?.length) return null;
  return (
    <section className="space-y-1" aria-label={t("Why this fight is dangerous")} data-testid="encounter-warnings">
      {compact ? null : <h5 className="text-[11px] uppercase tracking-[0.12em] text-stone-500">{t("Why it is dangerous")}</h5>}
      <ul className="stagger-up space-y-1">
        {warnings.map((warning, index) => (
          <li
            key={`${warning.cause}-${index}`}
            className={cn(
              "animate-fade-up rounded-md border px-2 py-1.5",
              warning.severity === "danger" ? "border-red-500/30 bg-red-500/5" : "border-amber-500/25 bg-amber-500/5",
            )}
            style={{ animationDelay: `${index * 50}ms` }}
            data-warning={warning.cause}
          >
            <p className={cn("flex items-start gap-1.5", compact ? "text-[11px]" : "text-xs", warning.severity === "danger" ? "text-red-100" : "text-amber-100")}>
              {warning.severity === "danger" ? (
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-red-300" aria-label={t("Danger")} />
              ) : (
                <Info className="mt-0.5 size-3.5 shrink-0 text-amber-300" aria-label={t("Worth knowing")} />
              )}
              <span>{warning.text}</span>
            </p>
            {warning.about.length ? (
              <p className="mt-1 flex flex-wrap gap-1 pl-5">
                {warning.about.map((about) => (
                  <AboutChip key={about.kind === "creature" ? `c:${about.ref}` : `h:${about.id}`} about={about} workshopId={workshopId} />
                ))}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
