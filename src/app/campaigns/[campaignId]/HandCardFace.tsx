"use client";

import * as RadixTooltip from "@radix-ui/react-tooltip";
import { TooltipRoot } from "@/components/ui/Tooltip";
import { HandSuggestBadge, useSuggestionMark } from "@/app/campaigns/[campaignId]/HandSuggestMarks";
import { memo, useId, useMemo } from "react";
import type { CSSProperties } from "react";
import { TooltipRoot } from "@/components/ui/Tooltip";
import { GameIcon } from "@/components/ui/GameIcon";
import { cardArtwork } from "@/lib/battlemap/card-art";
import type { HandCard, HandCardType, HandCost } from "@/lib/battlemap/hand";
import { previewRows, type HandAim, type PreviewRow } from "@/lib/battlemap/hand-play";
import { cardDisplayName, conditionWord } from "@/lib/battlemap/hand-display";
import { castRefusalLine } from "@/lib/i18n/line-readers";
import { useLocale, useT } from "@/lib/locale";
import { spellGlyphLabel, spellGlyphSrc, targetLines, type CardGlyph } from "@/lib/battlemap/spell-glyph-logic";
import { WIELD_LABEL as SHEET_WIELD_LABEL } from "@/components/sheet/sheet-state";

// One card of the Hand and the outcome preview that floats over it. Styles
// are in src/app/styles/hand.css; the tilt, the sheen and the art parallax
// come from the shared pointer module through the motion-card class, so
// nothing here listens to the pointer.

export type Translator = (key: string, vars?: Record<string, string | number>) => string;

// The card's words are dictionary keys (table.hand.type.*, table.hand.cost.*),
// read with the translator of the component that draws the card, like
// home/types.ts's agoLabel. The tone stays a plain style map.
const TYPE_KEY: Record<HandCardType, string> = {
  attack: "Attack",
  rider: "Rider",
  spell: "Spell",
  control: "Control",
  mend: "Mend",
  ward: "Ward",
  feature: "Feature",
  basic: "Basic",
};

const TYPE_TONE: Record<HandCardType, string> = {
  attack: "#ff9d5c",
  rider: "#f4d47a",
  spell: "#b8a6f5",
  control: "#b8a6f5",
  mend: "#7ed6a4",
  ward: "#9fe3f5",
  feature: "#f4d47a",
  basic: "#d6cfc2",
};

const COST_KEY: Record<HandCost, string> = {
  action: "Action",
  bonus: "Bonus",
  reaction: "Reaction",
  rider: "Rider",
  free: "Free",
  legendary: "Legendary",
  lair: "Lair",
};

export const WIELD_LABEL: Record<NonNullable<HandCard["wield"]>, string> = SHEET_WIELD_LABEL;
const WIELD_SPOKEN: Record<NonNullable<HandCard["wield"]>, string> = {
  "in-hand": "in hand",
  stowed: "packed away",
};
function spellAside(card: HandCard): string {
  const parts = [card.glyph ? spellGlyphLabel(card.glyph) : "", card.targetWords ?? ""].filter(Boolean);
  return parts.length ? `, ${parts.join(", ")}` : "";
}

export function typeLabel(t: Translator, type: HandCardType): string {
  return t(TYPE_KEY[type]);
}

export function typeTone(type: HandCardType): string {
  return TYPE_TONE[type];
}

function SpellGlyphArt({ glyph, words }: { glyph: CardGlyph; words?: string }) {
  const lines = targetLines(words ?? "");
  // A wide capital such as the W in Weapon needs two average letter widths.
  const longest = Math.max(0, ...lines.map((line) => line.replace(/[WM]/g, "ww").length));
  return (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="hand-glyph hand-art-icon" src={spellGlyphSrc(glyph)} alt="" draggable={false} />
      {lines.length ? (
        <span className="hand-glyph-words" style={{ "--target-chars": longest, "--target-lines": lines.length } as CSSProperties}>
          {lines.map((line) => (
            <span key={line}>{line}</span>
          ))}
        </span>
      ) : null}
    </>
  );
}

export function costShort(t: Translator, cost: HandCost): string {
  return t(COST_KEY[cost]);
}

export function HandPreviewRows({ rows }: { rows: PreviewRow[] }) {
  return (
    <span className="hand-rows">
      {rows.map((row, index) => (
        // A row an earlier one already says (the type, after "1d8+3
        // piercing") is left out where the rows are laid in one line.
        <span key={row.key} className="hand-row" data-said={rows.slice(0, index).some((earlier) => earlier.value.includes(row.value)) ? "" : undefined} style={{ "--i": index } as CSSProperties}>
          <span className="hand-row-key">{row.key}</span>
          {/* Keyed by what it says, so a number that changes with the target
              arrives as a new one (hand-motion.css) instead of cutting. */}
          <span key={row.value} className="hand-row-value" data-tone={row.tone} data-cost={row.cost}>
            {row.value}
          </span>
        </span>
      ))}
    </span>
  );
}

// The committed card, face up over the hand while the table takes it in: the
// mockup's card-play and card-spend, both in hand-motion.css. Decoration only,
// the fan's own card is the one a screen reader hears about.
export function HandPlayedCard({ card, t }: { card: HandCard; t: Translator }) {
  const locale = useLocale();
  const name = cardDisplayName(card, locale);
  return (
    <div className="hand-played" aria-hidden="true">
      <span className="hand-played-top">
        <span className="hand-cost" data-cost={card.cost}>
          {costShort(t, card.cost)}
        </span>
        <span className="hand-range">{card.range}</span>
      </span>
      <span className="hand-played-name">{name}</span>
      {card.dice ? (
        <span className="hand-dice" data-heals={card.heals ? "true" : undefined} data-two-types={card.secondType ? "true" : undefined}>
          {card.dice}
        </span>
      ) : null}
    </div>
  );
}

function HandCardFaceInner({
  card,
  index,
  offset,
  step,
  picked,
  attached,
  played,
  aim,
  conditions,
  genre,
  waiting = false,
  fresh = false,
  onPick,
}: {
  card: HandCard;
  index: number;
  // Seats from the middle of the fan, and the degrees between neighbours.
  offset: number;
  step: number;
  picked: boolean;
  // A rider that will ride the next attack.
  attached: boolean;
  played: boolean;
  // Who the preview's odds are worked against, and the conditions on the
  // character holding the hand.
  aim: HandAim | null;
  conditions: string[];
  genre?: string | null;
  // The only thing holding this card is that it is somebody else's turn.
  // Such a card is still read like a playable one: its preview opens, and
  // the hand's header, not a tooltip on every card, says whose turn it is.
  waiting?: boolean;
  // Gained since the player arranged the hand (issue 231), shown inside a
  // group the same way the More sheet marks it.
  fresh?: boolean;
  onPick: (card: HandCard) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const name = cardDisplayName(card, locale);
  const rows = useMemo(() => previewRows(card, aim, conditions, {}, t, locale), [card, aim, conditions, t, locale]);
  const artwork = cardArtwork(card.icon, genre);
  const aimName = aim && card.target === "enemy" && aim.kind === "enemy" ? aim.name : "";
  const slotStyle = {
    "--i": index,
    "--rot": `${(offset * step).toFixed(2)}deg`,
    "--ty": `${(offset * offset * 3.6 * Math.min(1, step / 4.4)).toFixed(1)}px`,
  } as CSSProperties;
  const type = typeLabel(t, card.type);
  const cost = costShort(t, card.cost);
  // One of the moves Suggest picked for this turn (issue 1410): the card
  // wears a gold rim and its place among the picks, wherever it is drawn.
  const mark = useSuggestionMark(card.disabled ? null : card.id);
  const markId = useId();
  const button = (
    <button
      type="button"
      className="hand-card motion-card"
      data-card-id={card.id}
      data-type={card.type}
      // The cost wears its own colour and shape on the card's corner and
      // left edge, the pip's (issue 529): one colour means one thing.
      data-cost={card.cost}
      data-tilt="16"
      data-picked={picked ? "true" : undefined}
      data-suggested={mark ? String(mark.rank) : undefined}
      aria-describedby={mark ? markId : undefined}
      data-spent={card.spent ? "true" : undefined}
      data-played={played ? "true" : undefined}
      // aria-disabled, not disabled: a spent card still takes a press and a
      // hover, which is how it says why it cannot be played.
      aria-disabled={card.disabled ? "true" : undefined}
      aria-pressed={card.type === "rider" ? attached : undefined}
      aria-label={
        card.disabled
          ? t("{name}, {cost}. {reason}", { name: `${name}${card.wield ? `, ${t(WIELD_SPOKEN[card.wield], { context: "table.hand.wield.spoken" })}` : ""}${spellAside(card)}`, cost, reason: castRefusalLine(card.disabled, t, locale) })
          : t("{name}, {cost}", { name: `${name}${card.wield ? `, ${t(WIELD_SPOKEN[card.wield], { context: "table.hand.wield.spoken" })}` : ""}${spellAside(card)}`, cost })
      }
      onClick={() => onPick(card)}
    >
      <span className="hand-card-frame" />
      <span className="hand-card-foil" />
      <span className="hand-card-sheen" />
      <span className="hand-card-ribbon">{type}</span>
      <span className="hand-card-notch" aria-hidden="true" />
      <span className="hand-card-edge" aria-hidden="true" />
      <span className="hand-card-corner" data-at="tl" />
      <span className="hand-card-corner" data-at="br" />
      {mark ? (
        <>
          <HandSuggestBadge rank={mark.rank} />
          <span id={markId} hidden>
            {mark.why ? t("Suggested move {rank}: {why}", { rank: mark.rank, why: mark.why }) : t("Suggested move {rank}", { rank: mark.rank })}
          </span>
        </>
      ) : null}
      <span className="hand-card-body">
        <span className="hand-card-top">
          <span className="hand-cost" data-cost={card.cost}>
            {cost}
          </span>
          {fresh ? <span className="hand-group-new">{t("New", { context: "table.hand.card.new" })}</span> : <span className="hand-range">{card.range}</span>}
        </span>
        {/* Over the art: on the board the cards rest with their feet under the
            frame's edge (useBoardCamera.ts), and what shows is the top. */}
        <span className="hand-name">{name}</span>
        <span className="hand-art" data-glyph={card.glyph ? (card.targetWords ? "words" : "alone") : undefined}>
          {card.glyph ? (
            <SpellGlyphArt glyph={card.glyph} words={card.targetWords} />
          ) : (
            <GameIcon
              icon={artwork}
              size={artwork.kind === "action" ? "h-full w-full p-0.5" : "size-[52px] max-sm:size-9"}
              className="hand-art-icon"
            />
          )}
          {/* Which weapon is out (held-default.ts): at the well's left, the
              part of a card a fan still shows. */}
          {card.wield ? (
            <span key={card.wield} className="hand-wield" data-wield={card.wield} aria-hidden="true">
              {t(WIELD_LABEL[card.wield])}
            </span>
          ) : null}
        </span>
        <span className="hand-numbers">
          {card.dice ? (
            <span className="hand-dice" data-heals={card.heals ? "true" : undefined} data-two-types={card.secondType ? "true" : undefined}>
              {card.dice}
            </span>
          ) : null}
          <span className="hand-roll">{card.roll}</span>
        </span>
        <span className="hand-rules">{card.rules}</span>
        <span className="hand-foot">
          {/* A legendary card's cost and what is left, a line each at the
              card's left edge: in a fan the next card covers the right of
              this one's foot. */}
          {card.cost === "legendary" ? (
            <span className="hand-resource" data-lines="">
              {card.resource.split(" · ").map((part) => (
                <span key={part}>{part}</span>
              ))}
            </span>
          ) : (
            <span className="hand-resource">{card.resource}</span>
          )}
          <span className="hand-cond">{conditionWord(card.condition, t, locale)}</span>
        </span>
      </span>
    </button>
  );
  return (
    <div className="hand-slot" data-side={offset > 0 ? "end" : "start"} style={slotStyle}>
      {/* The shared Tooltip's markup, with nothing to show while the card is
          playable. Wrapping only a disabled card would swap the button for a
          new node the moment it is spent, and a new node cannot ease into
          its dim. Leaving the card is what closes it: with no content mounted
          there is nothing else to notice the pointer has gone. */}
      <RadixTooltip.Provider delayDuration={300}>
        <TooltipRoot disableHoverableContent>
          <RadixTooltip.Trigger asChild>{button}</RadixTooltip.Trigger>
          {card.disabled && !waiting ? (
            <RadixTooltip.Portal>
              <RadixTooltip.Content
                side="top"
                sideOffset={6}
                collisionPadding={8}
                className="z-[70] max-w-60 rounded-md border border-stone-600/60 bg-stone-950 px-2.5 py-1.5 text-xs leading-snug text-stone-300 shadow-elev-2"
              >
                {castRefusalLine(card.disabled, t, locale)}
              </RadixTooltip.Content>
            </RadixTooltip.Portal>
          ) : null}
        </TooltipRoot>
      </RadixTooltip.Provider>
      {card.disabled && !waiting ? null : (
        <span className="hand-preview" aria-hidden="true">
          <span className="hand-preview-head">
            <span className="hand-type-chip" style={{ "--chip-tone": TYPE_TONE[card.type] } as CSSProperties}>
              {type}
            </span>
            <span className="hand-preview-name">{aimName ? `${name} · ${aimName}` : name}</span>
          </span>
          <HandPreviewRows rows={rows} />
          {/* The card's own rules line runs out of room on every card size
              but the largest (a laptop's card has one line for it), so the
              whole line is written here, at a size that reads. */}
          {card.rules ? <span className="hand-preview-rules">{card.rules}</span> : null}
        </span>
      )}
    </div>
  );
}

export const HandCardFace = memo(HandCardFaceInner);
