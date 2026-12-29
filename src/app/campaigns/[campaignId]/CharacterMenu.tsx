"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  ArrowLeftRight,
  BookUser,
  Crown,
  Flag,
  LogOut,
  MessageSquare,
  MoreVertical,
  PawPrint,
  ShieldBan,
  StickyNote,
  UserMinus,
  UserX,
  Users,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { useRef, useState } from "react";
import { useT } from "@/lib/locale";
import { Tooltip } from "@/components/ui/Tooltip";
import { ReportDialog, type ReportTarget } from "@/app/campaigns/[campaignId]/ReportDialog";
import type { NamedCreature } from "@/app/campaigns/[campaignId]/CreatureNameDialog";
import type { CharacterSheet } from "@/lib/schemas/sheet";

// Per-character options menu on each party card: sheet, notes, private
// message, and the lead-only corrections and lead transfer.
export function CharacterMenu({
  sheet,
  steersStory,
  leadUserId,
  canTransferLead,
  onViewSheet,
  onNotes,
  onAdjust,
  onMessage,
  onTrade,
  onLend,
  creatures = [],
  onNameCreature,
  onLeave,
  onRemove,
  canModerate = false,
  canMute = false,
  muted = false,
}: {
  sheet: CharacterSheet;
  steersStory: boolean;
  leadUserId: string;
  canTransferLead: boolean;
  onViewSheet: () => void;
  onNotes: () => void;
  onAdjust: () => void;
  onMessage?: () => void;
  // Another player's character, when I have one of my own: offer a trade.
  onTrade?: () => void;
  // Whoever decides who plays a player's character (issue 997), at a table
  // with somebody to hand it to: opens the picker on the card. It lives here
  // so a card carries no picker until somebody asks for one.
  onLend?: () => void;
  // The creatures bound to this character that the viewer may name: a pet, a
  // steed (CreatureNameDialog). None: no line in the menu.
  creatures?: NamedCreature[];
  onNameCreature?: (creature: NamedCreature) => void;
  // Leaving a running table for good (issue 997, LeaveTableDialog): on my
  // own character, "Leave this table"; on another player's, for whoever
  // decides there, "Remove from the table". Both ask first.
  onLeave?: () => void;
  onRemove?: () => void;
  // Another player's character: report and block are offered.
  canModerate?: boolean;
  // The lead or owner looking at another player: mute and unmute.
  canMute?: boolean;
  muted?: boolean;
}) {
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);
  const lendPicked = useRef(false);

  const item =
    "flex w-full cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-xs text-stone-300 outline-none data-[highlighted]:bg-stone-800";

  // Opening a modal Dialog straight from a DropdownMenu item races the two
  // Radix components' body cleanup and can strand pointer-events:none on
  // <body> (page looks frozen until refresh). Let the menu finish closing
  // before the dialog mounts.
  const defer = (action: () => void) => (event: Event) => {
    event.preventDefault();
    setTimeout(action, 0);
  };

  async function makeLead() {
    await fetch(`/api/campaigns/${sheet.campaignId}/lead`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: sheet.userId }),
    });
  }

  async function setMuted(next: boolean) {
    await fetch(`/api/campaigns/${sheet.campaignId}/mute`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId: sheet.userId, muted: next }),
    });
  }

  async function dismissCompanion() {
    await fetch(`/api/campaigns/${sheet.campaignId}/companions/${sheet.id}`, {
      method: "DELETE",
    });
  }

  return (
    <DropdownMenu.Root>
      <Tooltip content={t("Options for {name}: sheet, notes, message and more", { name: sheet.name })}>
        <DropdownMenu.Trigger asChild>
          <button
            ref={trigger}
            type="button"
            aria-label={t("Options for {name}", { name: sheet.name })}
            className="tap-reach rounded p-1 text-stone-500 hover:bg-stone-900 hover:text-stone-300"
          >
            <MoreVertical className="size-3.5" />
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="panel z-50 min-w-40 rounded-lg p-1"
          // The picker the menu just opened on this card takes the keyboard,
          // so the next key chooses a player instead of reopening the menu.
          onCloseAutoFocus={(event) => {
            if (!lendPicked.current) {
              return;
            }
            lendPicked.current = false;
            const choice = trigger.current
              ?.closest("[data-party-card]")
              ?.querySelector<HTMLElement>('[data-played-by] [aria-checked="true"]');
            if (choice) {
              event.preventDefault();
              choice.focus();
            }
          }}
        >
          <DropdownMenu.Item className={item} onSelect={defer(onViewSheet)}>
            <BookUser className="size-3.5 text-stone-500" /> {t("View sheet")}
          </DropdownMenu.Item>
          <DropdownMenu.Item className={item} onSelect={defer(onNotes)}>
            <StickyNote className="size-3.5 text-stone-500" /> {t("Notes")}
          </DropdownMenu.Item>
          {onMessage ? (
            <DropdownMenu.Item className={item} onSelect={defer(onMessage)}>
              <MessageSquare className="size-3.5 text-stone-500" /> {t("Message")}
            </DropdownMenu.Item>
          ) : null}
          {onTrade ? (
            <DropdownMenu.Item className={item} onSelect={defer(onTrade)}>
              <ArrowLeftRight className="size-3.5 text-stone-500" /> {t("Trade")}
            </DropdownMenu.Item>
          ) : null}
          {onLend ? (
            <DropdownMenu.Item className={item} onSelect={() => {
                lendPicked.current = true;
                onLend();
              }}
            >
              <Users className="size-3.5 text-stone-500" /> {t("Let another player play them")}
            </DropdownMenu.Item>
          ) : null}
          {onNameCreature
            ? creatures.map((creature) => (
                <DropdownMenu.Item key={creature.ref} className={item} data-name-creature={creature.name} onSelect={defer(() => onNameCreature(creature))}>
                  <PawPrint className="size-3.5 text-stone-500" /> {t("Rename {name}", { name: creature.name })}
                </DropdownMenu.Item>
              ))
            : null}
          {steersStory ? (
            <DropdownMenu.Item className={item} onSelect={defer(onAdjust)}>
              <Wrench className="size-3.5 text-stone-500" /> {t("Adjust stats")}
            </DropdownMenu.Item>
          ) : null}
          {canTransferLead && sheet.userId !== leadUserId && !sheet.isCompanion ? (
            <DropdownMenu.Item className={item} onSelect={makeLead}>
              <Crown className="size-3.5 text-amber-400" /> {t("Make party lead")}
            </DropdownMenu.Item>
          ) : null}
          {steersStory && sheet.isCompanion ? (
            <DropdownMenu.Item className={item} onSelect={dismissCompanion}>
              <UserMinus className="size-3.5 text-red-400" /> {t("Dismiss companion")}
            </DropdownMenu.Item>
          ) : null}
          {onLeave ? (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-stone-800" />
              <DropdownMenu.Item className={item} data-leave-table-item="" onSelect={defer(onLeave)}>
                <LogOut className="size-3.5 text-red-400" /> {t("Leave this table")}
              </DropdownMenu.Item>
            </>
          ) : null}
          {canMute ? (
            <DropdownMenu.Item className={item} onSelect={() => setMuted(!muted)}>
              {muted ? (
                <>
                  <Volume2 className="size-3.5 text-stone-500" /> {t("Unmute player")}
                </>
              ) : (
                <>
                  <VolumeX className="size-3.5 text-orange-400" /> {t("Mute player")}
                </>
              )}
            </DropdownMenu.Item>
          ) : null}
          {onRemove ? (
            <DropdownMenu.Item className={item} data-remove-player-item="" onSelect={defer(onRemove)}>
              <UserX className="size-3.5 text-red-400" /> {t("Remove from the table")}
            </DropdownMenu.Item>
          ) : null}
          {canModerate ? (
            <>
              <DropdownMenu.Separator className="my-1 h-px bg-stone-800" />
              <DropdownMenu.Item
                className={item}
                onSelect={defer(() =>
                  setReportTarget({ userId: sheet.userId, authorType: "player", label: sheet.name }),
                )}
              >
                <Flag className="size-3.5 text-amber-400" /> {t("Report player")}
              </DropdownMenu.Item>
              <DropdownMenu.Item
                className={item}
                onSelect={defer(() =>
                  setReportTarget({
                    userId: sheet.userId,
                    authorType: "player",
                    label: sheet.name,
                    mode: "block",
                  }),
                )}
              >
                <ShieldBan className="size-3.5 text-red-400" /> {t("Block player")}
              </DropdownMenu.Item>
            </>
          ) : null}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
      {canModerate ? (
        <ReportDialog
          campaignId={sheet.campaignId}
          target={reportTarget}
          onClose={() => setReportTarget(null)}
        />
      ) : null}
    </DropdownMenu.Root>
  );
}
