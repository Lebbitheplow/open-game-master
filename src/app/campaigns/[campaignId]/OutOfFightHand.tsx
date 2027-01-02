"use client";

import { X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import { costShort } from "@/app/campaigns/[campaignId]/HandCardFace";
import { useHandSpells } from "@/app/campaigns/[campaignId]/HandSpells";
import { GameIcon } from "@/components/ui/GameIcon";
import { deriveHand, type HandCard } from "@/lib/battlemap/hand";
import { cardDisplayName } from "@/lib/battlemap/hand-display";
import { asksNumber, attachAims, attachWait, hasOutOfFightHand, numberLeft, outOfFightCards, type AttachWait, type AttachedCard } from "@/lib/battlemap/hand-out-of-fight-logic";
import { chosenValue } from "@/lib/battlemap/hand-play";
import { turnFromEncounter } from "@/lib/battlemap/hand-table";
import { cn } from "@/lib/cn";
import type { ConditionMetaMap } from "@/lib/dm/condition-logic";
import { wakeableSpells } from "@/lib/dm/shake-awake-logic";
import { useLocale, useT } from "@/lib/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

// The hand outside a fight (discussion 1762): one folded button by the
// message box, shown only when the character holds something that helps
// them or a party member (hand-out-of-fight-logic.ts). A picked card sits
// by the box with who it is for and, for a pool spent by amount, how much;
// the player types what they do and sends once, and the card rides with the
// words (SessionView.tsx submit). It is not the fight Hand with its fight
// taken away: no fan, no turn, no pips, and nothing here posts by itself.
type T = ReturnType<typeof useT>;

export function waitLine(t: T, wait: AttachWait | null, left: number | null): string {
  switch (wait) {
    case "aim":
      return t("Pick who the card is for.");
    case "number":
      return t("Say how much the card spends.");
    case "over":
      return t("That is more than the {left} left.", { left: left ?? 0 });
    case "shut":
      return t("This card cannot be played now. Take it off to send your words.");
    default:
      return t("Type what you do and send, or send the card on its own.");
  }
}

export function OutOfFightHand({
  sheet,
  sheets,
  attached,
  onAttach,
  blocked,
  composerRef,
}: {
  // The character the message box speaks for.
  sheet: CharacterSheet;
  sheets: CharacterSheet[];
  attached: AttachedCard | null;
  onAttach: (attached: AttachedCard | null) => void;
  // The message box is shut (a held floor, a turn being answered).
  blocked: boolean;
  composerRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const t = useT();
  const locale = useLocale();
  const capabilities = useCapabilities();
  const spells = useHandSpells(sheet);
  const items = hostOffers(capabilities, "handItemCasts");
  const wakes = hostOffers(capabilities, "shakeAwake");
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const hintId = useId();
  const numberId = useId();
  const buttonRef = useRef<HTMLButtonElement | null>(null);

  const cards = useMemo(() => {
    const others = sheets.filter((entry) => entry.id !== sheet.id);
    const gear = {
      allies: others.length,
      dying: sheets.filter((entry) => entry.currentHp <= 0 && !entry.deathSaves?.dead && !entry.deathSaves?.stable).map((entry) => ({ id: entry.id, name: entry.name })),
      ...(wakes
        ? { sleepers: others.filter((entry) => wakeableSpells(entry.conditions, entry.conditionMeta as ConditionMetaMap).length).map((entry) => ({ id: entry.id, name: entry.name })) }
        : {}),
    };
    return outOfFightCards(deriveHand(sheet, turnFromEncounter(null, sheet, { myTurn: true }), { spells, items, gear }, t, locale));
  }, [sheet, sheets, spells, items, wakes, t, locale]);

  const party = useMemo(() => sheets.map((entry) => ({ id: entry.id, name: entry.name, dead: Boolean(entry.deathSaves?.dead) })), [sheets]);

  // Escape folds the cards away and gives the focus back to their button.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!attached && !hasOutOfFightHand(cards)) {
    return null;
  }

  const pick = (card: HandCard) => {
    const aims = attachAims(card, sheet.id, party);
    // One party member it can be for is the one it is for.
    // With one creature it can be for, the card is theirs; with more, the
    // player says who.
    const [only, ...others] = aims;
    onAttach({ card, aim: only && !others.length ? only : null, choices: {}, amount: null });
    setOpen(false);
    composerRef.current?.focus();
  };

  const left = attached ? numberLeft(attached.card, sheet) : null;
  const wait = attached ? attachWait(attached, left) : null;
  const aims = attached ? attachAims(attached.card, sheet.id, party) : [];
  const choice = attached?.card.choice ?? null;
  const chosen = attached ? chosenValue(attached.card, attached.choices) : null;

  return (
    <div className="out-of-fight-hand mb-2" data-hand="out-of-fight">
      {attached ? (
        <div role="group" aria-label={t("Card going with your message")} className={cn(ui.card, "motion-pop mb-2 flex flex-col gap-2 p-2")} data-attached-card={attached.card.id}>
          <div className="flex items-center gap-2">
            <GameIcon icon={attached.card.icon} size="size-8" />
            <p className="min-w-0 flex-1 text-sm text-stone-100">
              <span className="block truncate font-semibold">{cardDisplayName(attached.card, locale)}</span>
              <span className="block truncate text-xs text-stone-400">{[costShort(t, attached.card.cost), attached.card.dice, attached.card.resource].filter(Boolean).join(" · ")}</span>
            </p>
            <button
              type="button"
              onClick={() => {
                onAttach(null);
                buttonRef.current?.focus();
              }}
              aria-label={t("Take the card off")}
              title={t("Take the card off")}
              className={cn(ui.btnSmall, "motion-press size-10 shrink-0 justify-center p-0")}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
          {aims.length > 1 ? (
            <div role="group" aria-label={t("Who the card is for")} className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-stone-400">{t("For")}</span>
              {aims.map((aim) => (
                <button
                  key={aim.id}
                  type="button"
                  aria-pressed={attached.aim?.id === aim.id}
                  data-on={attached.aim?.id === aim.id ? "" : undefined}
                  onClick={() => onAttach({ ...attached, aim })}
                  className={cn(ui.btnSmall, "motion-press min-h-10 px-3 text-xs", attached.aim?.id === aim.id && "border-amber-400/70 bg-amber-400/15 text-amber-100")}
                >
                  {aim.kind === "self" ? t("{name} (yourself)", { name: aim.name }) : aim.name}
                </button>
              ))}
            </div>
          ) : null}
          {choice && choice.options.length > 1 ? (
            <div role="group" aria-label={choice.label} className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-stone-400">{choice.label}</span>
              {choice.options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={chosen === option.value}
                  title={option.note}
                  onClick={() => onAttach({ ...attached, choices: { ...attached.choices, choice: option.value } })}
                  className={cn(ui.btnSmall, "motion-press min-h-10 px-3 text-xs", chosen === option.value && "border-amber-400/70 bg-amber-400/15 text-amber-100")}
                >
                  {option.label}
                  {option.detail ? <span className="ml-1 text-stone-400">{option.detail}</span> : null}
                </button>
              ))}
            </div>
          ) : null}
          {asksNumber(attached.card) ? (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={numberId} className="text-xs text-stone-300">
                {left === null ? t("How much to spend") : t("How much to spend, up to {left}", { left })}
              </label>
              <input
                id={numberId}
                type="number"
                inputMode="numeric"
                min={1}
                max={left ?? undefined}
                step={1}
                value={attached.amount ?? ""}
                onChange={(event) => {
                  const value = Number.parseInt(event.target.value, 10);
                  // Held to what is left as it is typed: the field never shows a number the pool cannot pay.
                  onAttach({ ...attached, amount: Number.isFinite(value) && value > 0 ? (left !== null ? Math.min(value, left) : value) : null });
                }}
                className="min-h-10 w-24 rounded-md border border-stone-600 bg-stone-900/70 px-2 text-sm text-stone-100"
              />
            </div>
          ) : null}
          <p role="status" className={cn("text-xs", wait ? "text-amber-300" : "text-stone-400")}>
            {waitLine(t, wait, left)}
          </p>
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <button
          ref={buttonRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-describedby={hintId}
          disabled={blocked}
          onClick={() => setOpen((now) => !now)}
          title={t("Cast or use something that helps you or a party member. It goes with your message, and the GM resolves it first.")}
          className={cn(ui.btnSmall, "motion-press min-h-10 px-3 text-xs disabled:opacity-50")}
          data-hand-fold=""
        >
          <GameIcon icon={{ kind: "glyph", key: "tab-party" }} size="size-5" />
          {attached ? t("Change the card") : t("Helpful cards")}
        </button>
        <span id={hintId} className="sr-only">
          {t("Cast or use something that helps you or a party member. It goes with your message, and the GM resolves it first.")}
        </span>
      </div>
      {open ? (
        <ul id={panelId} aria-label={t("Helpful cards for {name}", { name: sheet.name })} className={cn(ui.card, "reveal mt-2 grid max-h-64 gap-1 overflow-y-auto p-1.5 sm:grid-cols-2")}>
          {cards.map((card) => (
            <li key={card.id}>
              <button
                type="button"
                // A shut card stays in reach of the keyboard so its reason can be read.
                aria-disabled={card.disabled ? true : undefined}
                onClick={() => (card.disabled ? undefined : pick(card))}
                className={cn(
                  "motion-press flex min-h-10 w-full items-center gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-sm text-stone-100 hover:border-stone-600 hover:bg-stone-800/60 focus-visible:border-amber-400/70",
                  card.disabled && "cursor-not-allowed opacity-60",
                )}
                data-card={card.id}
              >
                <GameIcon icon={card.icon} size="size-7" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{cardDisplayName(card, locale)}</span>
                  <span className="block truncate text-xs text-stone-400">{card.disabled ?? [costShort(t, card.cost), card.dice, card.resource].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
