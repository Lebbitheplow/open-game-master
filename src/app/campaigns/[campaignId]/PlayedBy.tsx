"use client";

import { useState, type CSSProperties } from "react";
import type { CampaignMember } from "@/lib/campaign-types";
import { cn } from "@/lib/cn";
import type { CampaignSeats } from "@/lib/dm/viewer";
import { borrowerCandidates, borrowerOf, decidesLending } from "@/lib/lent-character-logic";
import { useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { KitButton } from "./PanelKit";

// Who plays a player's character for a while (issue 997,
// src/lib/lent-character-logic.ts), on the character's own card: its own
// player, or another player at the table while that one is away. The person
// running the game picks where a person holds the GM seat, the party lead
// otherwise; everyone else reads who it is, and the character's own player
// may take them back. Drawn only where it can matter: on a character
// already in other hands, or once whoever decides opens it from the card's
// menu ("Let another player play them"), so a party of four does not carry
// four pickers nobody asked for.
// It follows the ally's "In fights" picker on the card below it
// (CompanionCommand).
type Seats = Pick<CampaignSeats, "leadUserId" | "dmMode" | "humanDmUserId" | "assistantDmUserId">;

function candidatesFor(sheet: CharacterSheet, sheets: CharacterSheet[], members: CampaignMember[], seats: Seats): string[] {
  return borrowerCandidates(sheet, sheets, seats).filter((userId) => members.some((member) => member.userId === userId));
}

// Whether this viewer may hand this character to somebody: the menu offers
// the picker only then.
export function canLend(sheet: CharacterSheet, sheets: CharacterSheet[], members: CampaignMember[], seats: Seats, meUserId: string): boolean {
  return decidesLending(seats, meUserId) && candidatesFor(sheet, sheets, members, seats).length > 0;
}

export function PlayedBy({
  campaignId,
  sheet,
  sheets,
  members,
  meUserId,
  seats,
  open = false,
}: {
  campaignId: string;
  sheet: CharacterSheet;
  sheets: CharacterSheet[];
  members: CampaignMember[];
  meUserId: string;
  seats: Seats;
  // Opened from the card's menu, for a character still with its own player.
  open?: boolean;
}) {
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState("");
  const t = useT();
  const candidates = candidatesFor(sheet, sheets, members, seats);
  const holder = borrowerOf(sheet);
  const canChoose = decidesLending(seats, meUserId) && (candidates.length > 0 || holder !== null);
  const mine = sheet.userId === meUserId;
  const shown = holder !== null || (open && canChoose);
  if (!shown) {
    return null;
  }
  const nameOf = (userId: string) =>
    userId === meUserId ? t("You") : members.find((member) => member.userId === userId)?.username ?? t("A player");
  const owner = nameOf(sheet.userId);
  const options: Array<{ id: string | null; label: string }> = [
    { id: null, label: owner },
    ...candidates.map((userId) => ({ id: userId, label: nameOf(userId) })),
  ];
  const hint = holder
    ? holder === meUserId
      ? t("You play {name} for now. The sheet stays with {owner}, and {name} goes back to them when the session ends.", { name: sheet.name, owner })
      : mine
        ? t("{who} plays {name} for now. The sheet stays yours, and {name} comes back to you when the session ends.", { who: nameOf(holder), name: sheet.name })
        : t("{who} plays {name} for now. The sheet stays with {owner}, and {name} goes back to them when the session ends.", { who: nameOf(holder), name: sheet.name, owner })
    : t("Pick another player to play {name} while their own player is away.", { name: sheet.name });

  async function choose(next: string | null) {
    if (next === holder || sending !== null) {
      return;
    }
    setSending(next ?? "");
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/sheets/${sheet.id}/played-by`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ playedBy: next }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setError(data.error || t("Could not change who plays them."));
      }
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setSending(null);
    }
  }

  return (
    <div className="reveal mt-2 space-y-1" data-played-by={sheet.id}>
      {canChoose ? (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="radiogroup"
          aria-label={t("Who plays {name}", { name: sheet.name })}
          data-pill-group=""
        >
          <span className="text-[10px] uppercase tracking-[0.14em] text-stone-500">{t("Played by")}</span>
          {options.map((option, index) => {
            const on = option.id === holder;
            return (
              <button
                key={option.id ?? "owner"}
                type="button"
                role="radio"
                aria-checked={on}
                data-on={on ? "" : undefined}
                disabled={sending !== null}
                style={{ "--i": index } as CSSProperties}
                onClick={() => void choose(option.id)}
                className={cn(
                  "hand-option motion-press motion-pop inline-flex min-h-10 items-center rounded-full border px-2.5 text-[11px] disabled:opacity-60 sm:min-h-8",
                  on ? "border-amber-400/70 bg-amber-500/20 text-amber-100" : "border-stone-700 text-stone-400 hover:border-amber-500/60",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      ) : null}
      <p key={holder ?? "owner"} className="animate-fade-up text-[11px] leading-4 text-stone-400">
        {hint}
      </p>
      {/* The character's own player needs nobody's leave to take them back. */}
      {mine && holder && !canChoose ? (
        <KitButton onClick={() => void choose(null)} disabled={sending !== null} className="min-h-10 sm:min-h-8">
          {t("Take {name} back", { name: sheet.name })}
        </KitButton>
      ) : null}
      {error ? (
        <p role="alert" className="motion-shake text-[11px] text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}
