"use client";

import { readLoad, useLoadStatus } from "@/lib/load-state";
import { EmptyState } from "@/components/EmptyState";
import { Pin, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { SectionHead } from "@/components/ui/SectionHead";
import { cn } from "@/lib/cn";
import { KitButton, LoadFailed, panelRow, RowMenu } from "./PanelKit";
import { PIN_TOKEN_CAP, pinTokens, totalPinTokens } from "@/lib/dm/pin-logic";
import { useT } from "@/lib/locale";
import { useChronicleJump } from "./chronicle-jump";

// Pinned memories: excerpts that ride in every prompt, unconditionally.
//
// The gauge is the point of the panel, following NE-P's PinnedMemoriesPanel:
// pins are the one memory mechanism with no eviction, so the table needs to
// see how much of the budget they have spent before the next pin is refused.
// NE-P colours it amber at 70 percent and red at 90; same thresholds here.

type PinRow = {
  id: string;
  messageId: string;
  text: string;
  isFullMessage: boolean;
  createdAt: string;
  // Where its message sits in the story; null once that message is gone. An
  // older host sends none.
  messageSeq?: number | null;
};

const COLLAPSE_AT = 160;

function PinItem({ pin, onUnpin }: { pin: PinRow; onUnpin: (id: string) => void }) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const long = pin.text.length > COLLAPSE_AT;
  const shown = !expanded && long ? `${pin.text.slice(0, COLLAPSE_AT)}...` : pin.text;

  // The table's jump (chronicle-jump.tsx): it brings in older lines, shows
  // the chronicle and lands on the message, or says why it cannot.
  const chronicle = useChronicleJump();
  const jump = () => {
    if (!chronicle) return;
    if (pin.messageSeq === null) {
      chronicle.say(t("That message is no longer in the story. It was taken back or removed."));
      return;
    }
    void chronicle.jump({ messageId: pin.messageId, seq: pin.messageSeq });
  };
  const label = pin.isFullMessage ? t("Full message") : t("Excerpt");
  const items: ContextMenuItem[] = [
    ...(chronicle ? [{ id: "jump", label: t("Jump to message"), glyph: "tab-log", onSelect: jump }] : []),
    ...(long ? [{ id: "expand", label: expanded ? t("Show less") : t("Show more"), glyph: "ui-zoom", onSelect: () => setExpanded((value) => !value) }] : []),
    { id: "unpin", label: t("Unpin"), glyph: "ui-pin", tone: "danger", separated: true, onSelect: () => onUnpin(pin.id) },
  ];

  return (
    <ContextMenu as="li" items={items} label={label} className={panelRow}>
      <div className="mb-1 flex items-center gap-1.5">
        <Pin className="size-3.5 shrink-0 text-amber-400" />
        <span className="eyebrow text-[10px] text-amber-300/80">
          {label}
        </span>
        <span className="ml-auto shrink-0 font-mono text-[11px] text-stone-500">
          {pinTokens(pin.text)}t
        </span>
        <KitButton tone="iconDanger" onClick={() => onUnpin(pin.id)} aria-label={t("Unpin")} className="-my-1 shrink-0">
          <Trash2 className="size-3.5" />
        </KitButton>
        <RowMenu items={items} label={label} className="-my-1" />
      </div>
      <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-stone-300">
        {shown}
      </p>
      <div className="mt-1 flex gap-3">
        {long ? (
          <KitButton tone="link" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
            {expanded ? t("Show less") : t("Show more")}
          </KitButton>
        ) : null}
        {chronicle ? (
          <KitButton tone="link" onClick={jump}>
            {t("Jump to message")}
          </KitButton>
        ) : null}
      </div>
    </ContextMenu>
  );
}

export function PinsPanel({ campaignId, version }: { campaignId: string; version: number }) {
  const t = useT();
  const [pins, setPins] = useState<PinRow[]>([]);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();

  const [reload, setReload] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void readLoad<{ pins?: PinRow[] }>(t, fetch(`/api/campaigns/${campaignId}/pins`), t("The pins")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      if (outcome.payload) {
        setPins(outcome.payload.pins ?? []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ campaignId, reload, version, settle, t ]);
  const unpin = useCallback(
    async (pinId: string) => {
      await fetch(`/api/campaigns/${campaignId}/pins`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pinId }),
      });
      setReload((count) => count + 1);
    },
    [campaignId],
  );

  const used = totalPinTokens(pins);
  const pct = Math.min(100, Math.round((used / PIN_TOKEN_CAP) * 100));

  return (
    <div className="space-y-2">
      <SectionHead
        title={t("Pinned memories")}
        glyph="tab-facts"
        aside={
          <span
            className={cn(
              "font-mono text-[11px]",
              used >= PIN_TOKEN_CAP * 0.9 ? "text-red-400" : used >= PIN_TOKEN_CAP * 0.7 ? "text-amber-400" : "text-stone-500",
            )}
          >
            {used.toLocaleString()} / {PIN_TOKEN_CAP.toLocaleString()}
          </span>
        }
      />
      <div className="h-1.5 overflow-hidden rounded-full bg-stone-800" role="meter" aria-label={t("Pin budget used")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <div
          className={cn(
            "bar-ease h-full rounded-full",
            used >= PIN_TOKEN_CAP * 0.9
              ? "bg-red-500"
              : used >= PIN_TOKEN_CAP * 0.7
                ? "bg-amber-400"
                : "bg-amber-500/60",
          )}
          style={{ width: `${Math.max(1, pct)}%` }}
        />
      </div>

      {pins.length ? (
        <ul className="stagger space-y-1.5">
          {pins.map((pin) => (
            <PinItem key={pin.id} pin={pin} onUnpin={unpin} />
          ))}
        </ul>
      ) : (
        (loadError ? (
          <LoadFailed
            error={loadError}
            onRetry={() => setReload((current) => current + 1)}
          />
        ) : loaded ? (
          <EmptyState
            size="sm"
            art="board"
            title={t("Nothing pinned. Select text in one of the GM's messages and press Pin to memory, the pin icon on the message or in its ⋯ menu on a phone, to keep it in front of the GM every turn, whether or not it looks relevant.")}
          />
        ) : null)
      )}
    </div>
  );
}
