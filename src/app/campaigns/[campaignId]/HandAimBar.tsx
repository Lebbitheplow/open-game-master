"use client";

import { ArrowLeft, Lightbulb, Loader2, Minus, PencilLine, Plus, X } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";
import { cn } from "@/lib/cn";
import { replayAnimation } from "@/lib/motion/replay";
import { ui } from "@/lib/ui";
import { useLocale, useT } from "@/lib/locale";
import { Tooltip } from "@/components/ui/Tooltip";
import type { HandAttackOption, HandAttackOptionId, HandCard } from "@/lib/battlemap/hand";
import { cardDisplayName } from "@/lib/battlemap/hand-display";
import { handReady, paidMoveOff, shareList, type HandAim, type PreviewRow } from "@/lib/battlemap/hand-play";
import type { HandShare } from "@/lib/battlemap/hand-intent";
import { hasPick, pickHint, pickWords, type AreaPick } from "@/lib/battlemap/hand-area";
import { cardFullText } from "@/lib/battlemap/hand-full-text-logic";
import { HandPreviewRows, typeLabel, typeTone } from "@/app/campaigns/[campaignId]/HandCardFace";
import { HandSummonPick } from "@/app/campaigns/[campaignId]/HandSummonPick";

// What a target chip shows beside the name: a health word for an enemy, hit
// points for one of the party (players already see each other's).
export type HandTargetChip = HandAim & { note: string };

// The share row's own unit word (table.hand.unit.*), pluralized the way both
// dictionaries spell it, with a plain "s".
const SHARE_UNIT_KEY: Record<NonNullable<HandCard["shares"]>["unit"], string> = {
  dart: "dart",
  ray: "ray",
  beam: "beam",
  strike: "strike",
  creature: "creature",
};

// How a casting is shared out among the creatures beside the one aimed at
// (issue 570): Magic Missile's darts, Scorching Ray's rays and Eldritch
// Blast's beams with a stepper each, the extra creatures a Bless or an
// upcast Hold Person takes as toggles. The aimed creature takes what the
// others leave, so a card played with one tap still sends a whole casting.
function HandShares({
  card,
  aim,
  targets,
  shares,
  onShare,
}: {
  card: HandCard;
  aim: HandAim;
  targets: HandTargetChip[];
  shares: HandShare[];
  onShare: (target: HandTargetChip, delta: 1 | -1) => void;
}) {
  const t = useT();
  const rule = card.shares!;
  const list = shareList(card, aim, { shares });
  const count = (id: string) => list.find((share) => share.id === id)?.count ?? 0;
  const others = targets.filter((target) => target.id !== aim.id);
  const left = rule.stack ? count(aim.id) - 1 : rule.count - list.length;
  const unit = (n: number) => `${t(SHARE_UNIT_KEY[rule.unit])}${n === 1 ? "" : "s"}`;
  // Infectious Fury's attack: the second pick is whom the aimed creature
  // attacks. Worded as "1 more may join", it read as a second target of the
  // curse, and the card would not go until it was picked.
  const struck = rule.attacks ? others.find((target) => count(target.id) > 0) : undefined;
  const summary = rule.attacks
    ? struck
      ? t("{name} attacks {target}.", { name: aim.name, target: struck.name })
      : t("Pick the creature {name} attacks.", { name: aim.name })
    : rule.stack
      ? aim.kind === "self"
        ? t("You take {count} {unit}.", { count: count(aim.id), unit: unit(count(aim.id)) })
        : t("{name} takes {count} {unit}.", { name: aim.name, count: count(aim.id), unit: unit(count(aim.id)) })
      : left
        ? aim.kind === "self"
          ? t("{count} more may join you.", { count: left })
          : t("{count} more may join {name}.", { count: left, name: aim.name })
        : t("Every place is taken.");
  const label = rule.attacks
    ? t("The creature {name} attacks", { name: aim.name })
    : rule.stack
      ? t("Share out the {unit}s", { unit: unit(1) })
      : t("Who else it takes");
  return (
    <div className="hand-choice mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-[11px] uppercase tracking-wider text-stone-500">
        {rule.attacks ? t("It attacks") : rule.stack ? `${rule.count} ${unit(rule.count)}` : t("Up to {count}", { count: rule.count })}
      </span>
      <span key={summary} className="motion-pop text-xs text-stone-400">
        {summary}
      </span>
      {others.map((target, index) => {
        const mine = count(target.id);
        if (!rule.stack) {
          const taken = mine > 0;
          return (
            <button
              key={target.id}
              type="button"
              aria-pressed={taken}
              data-on={taken ? "" : undefined}
              style={{ "--i": index } as CSSProperties}
              disabled={!taken && left <= 0}
              onClick={() => onShare(target, taken ? -1 : 1)}
              className={cn(
                "hand-option motion-press inline-flex min-h-10 items-center rounded-full border px-3 text-xs disabled:opacity-50 sm:min-h-8",
                taken ? "border-amber-400/70 bg-amber-500/20 text-amber-100" : "border-stone-600 text-stone-300 hover:border-amber-500/60",
              )}
            >
              {target.kind === "self" ? t("{name} (you)", { name: target.name }) : target.name}
            </button>
          );
        }
        return (
          <span
            key={target.id}
            style={{ "--i": index } as CSSProperties}
            className={cn(
              "hand-share inline-flex min-h-10 items-center gap-1 rounded-full border px-1 text-xs sm:min-h-8",
              mine ? "border-amber-400/70 bg-amber-500/15 text-amber-100" : "border-stone-600 text-stone-300",
            )}
          >
            <button
              type="button"
              aria-label={t("One fewer {unit} on {name}", { unit: unit(1), name: target.name })}
              disabled={!mine}
              onClick={() => onShare(target, -1)}
              className="hand-option motion-press inline-flex size-10 items-center justify-center rounded-full hover:bg-stone-800 disabled:opacity-40 sm:size-7"
            >
              <Minus className="size-3.5" />
            </button>
            <span className="px-0.5">{target.name}</span>
            <span key={mine} className="motion-pop min-w-4 text-center font-mono">
              <span className="sr-only">{`${mine} ${unit(mine)}`}</span>
              <span aria-hidden="true">{mine}</span>
            </span>
            <button
              type="button"
              aria-label={t("One more {unit} on {name} ({count})", { unit: unit(1), name: target.name, count: mine })}
              disabled={left <= 0}
              onClick={() => onShare(target, 1)}
              className="hand-option motion-press inline-flex size-10 items-center justify-center rounded-full hover:bg-stone-800 disabled:opacity-40 sm:size-7"
            >
              <Plus className="size-3.5" />
            </button>
          </span>
        );
      })}
    </div>
  );
}

// One class option on the raised card. A refused one stays in view, dimmed,
// with the engine's sentence as its tooltip; pressing it shakes the chip and
// says the sentence on the Hand's notice line.
function HandOptionChip({
  option,
  index,
  on,
  onToggle,
  onRefused,
}: {
  option: HandAttackOption;
  index: number;
  on: boolean;
  onToggle?: (id: HandAttackOptionId) => void;
  onRefused?: (reason: string) => void;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <Tooltip content={option.disabled ?? option.note}>
      <button
        ref={ref}
        type="button"
        style={{ "--i": index } as CSSProperties}
        aria-pressed={on}
        aria-disabled={option.disabled ? "true" : undefined}
        data-on={on && option.group ? "" : undefined}
        onClick={() => {
          if (option.disabled) {
            replayAnimation(ref.current, "shake-x var(--dur-beat) var(--ease-snap) both");
            onRefused?.(option.disabled);
            return;
          }
          onToggle?.(option.id);
        }}
        className={cn(
          "hand-option inline-flex min-h-9 items-center rounded-full border px-3 text-xs sm:min-h-8",
          option.disabled
            ? "border-stone-800 text-stone-600"
            : on
              ? "border-ember-400/70 bg-ember-500/20 text-orange-100"
              : "border-stone-600 text-stone-300 hover:border-amber-500/60",
        )}
      >
        {option.label}
      </button>
    </Tooltip>
  );
}

// A card's whole text (a spell's description and what changes at higher
// levels, a feature's notes), which no card showed outside the board panel.
// Closed until asked for: Wish's runs to pages, and it would push the Play
// button off a phone.
export function HandFullText({ card }: { card: HandCard }) {
  const t = useT();
  // Less the rules line written just above (hand-full-text-logic.ts).
  const text = cardFullText(card);
  if (!text) return null;
  return (
    <details
      className="hand-full-text mt-1.5"
      // On a short phone the Hand scrolls (hand.css), and the text opened
      // below its fold: the Hand is scrolled to bring the opener to its top.
      // Only the Hand, so a desktop page never jumps.
      onToggle={(event) => {
        const details = event.currentTarget;
        if (!details.open) return;
        window.requestAnimationFrame(() => {
          // On a short board the read panel is the box that scrolls
          // (world.css, data-hand-share), and the Hand is not.
          const hand = [details.closest<HTMLElement>(".hand-read"), details.closest<HTMLElement>(".hand")].find(
            (box) => box && box.scrollHeight > box.clientHeight + 1,
          );
          if (!hand) return;
          const below = details.getBoundingClientRect().bottom - hand.getBoundingClientRect().bottom;
          if (below > 0) hand.scrollTop += Math.min(below, details.getBoundingClientRect().top - hand.getBoundingClientRect().top - 8);
        });
      }}
    >
      <summary className="hand-full-text-toggle inline-flex min-h-10 cursor-pointer items-center rounded-md px-1 text-xs uppercase tracking-wider text-amber-200/80 hover:text-amber-100 sm:min-h-8">
        {t("Full text")}
      </summary>
      <p className="hand-full-text-body mt-1 max-h-60 overflow-y-auto whitespace-pre-line font-serif text-sm leading-snug text-stone-300">{text}</p>
    </details>
  );
}

// A card that cannot be played now (another's turn, nothing left to spend)
// opened nothing: the press only said why, so a phone, which has no hover,
// could not read what the card does. It opens this instead, under the rail,
// which stays: the reason is still said on the Hand's notice line below it.
export function HandReadPanel({ card, onClose }: { card: HandCard; onClose: () => void }) {
  const t = useT();
  const locale = useLocale();
  const displayName = cardDisplayName(card, locale);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest" });
  }, [card.id]);
  return (
    <div ref={ref} className="hand-aim hand-read mt-1 rounded-xl border border-stone-600/60 bg-stone-950/80 p-2.5 shadow-elev-1" role="region" aria-label={t("{name}, cannot be played now", { name: displayName })}>
      <div className="hand-read-head flex min-w-0 items-center gap-2">
        <span className="hand-type-chip" style={{ "--chip-tone": typeTone(card.type) } as CSSProperties}>
          {typeLabel(t, card.type)}
        </span>
        <span className="min-w-0 truncate font-display text-sm font-semibold text-amber-100">{displayName}</span>
        <button type="button" onClick={onClose} className={cn(ui.btnSmall, "ml-auto min-h-10 shrink-0")}>
          <X className="size-4" /> {t("Close", { context: "action.close" })}
        </button>
      </div>
      {card.rules ? <p className="hand-aim-rules mt-1.5 font-serif text-sm leading-snug text-stone-300">{card.rules}</p> : null}
      <HandFullText card={card} />
    </div>
  );
}

// The raised card's bar: who it lands on, what it will do, the exact sentence
// that will be sent, and the gold button named after the card. This is the
// phone's two-tap confirm and the desktop's aim step in one, because a sent
// action costs the table a DM turn and cannot be taken back.
export function HandAimBar({
  card,
  targets,
  aim,
  onAim,
  riders,
  onDropRider,
  rows,
  sentence,
  sending,
  options = [],
  chosen = [],
  onToggleOption,
  trigger = null,
  onTrigger,
  choice = null,
  onChoice,
  count = null, onCount, kind = null, onKind, mix = {}, onStepMix,
  areaPick = {},
  onClearArea,
  shares = [],
  onShare,
  onRefused,
  blocked,
  onBack,
  onEdit,
  onCommit,
  suggestion = null,
}: {
  card: HandCard;
  targets: HandTargetChip[];
  aim: HandAim | null;
  onAim: (target: HandTargetChip) => void;
  riders: HandCard[];
  onDropRider: (rider: HandCard) => void;
  rows: PreviewRow[];
  sentence: string;
  sending: boolean;
  // The class options this swing may carry, each judged by the engine.
  options?: HandAttackOption[];
  chosen?: HandAttackOptionId[];
  onToggleOption?: (id: HandAttackOptionId) => void;
  // Ready's trigger, when the card asks for one; null when it does not.
  trigger?: string | null;
  onTrigger?: (text: string) => void;
  // The card's one pick (a spell's form, a readied spell); null for the default.
  choice?: string | null;
  onChoice?: (value: string) => void;
  // How many a summoning card brings of the creature picked (null for the
  // most), its kind, and a per-target spell's forms.
  count?: number | null; onCount?: (value: number) => void;
  kind?: string | null; onKind?: (value: string) => void;
  mix?: Record<string, number>; onStepMix?: (form: string, delta: 1 | -1) => void;
  // Where an area spell is laid, picked on the board; the Clear takes it back.
  areaPick?: AreaPick;
  onClearArea?: () => void;
  // The darts, rays or creatures given beside the aimed creature
  // (HandCard.shares); absent where the host cannot take them.
  shares?: HandShare[];
  onShare?: (target: HandTargetChip, delta: 1 | -1) => void;
  // A refused option was pressed: the Hand says the engine's sentence.
  onRefused?: (reason: string) => void;
  // Why the send is held (muted, the floor is locked); null when it is open.
  blocked: string | null;
  onBack: () => void;
  onEdit: () => void;
  onCommit: () => void;
  // Why Suggest picked this card for the creature it is aimed at (issue
  // 1410); null for a card nobody suggested, or one aimed elsewhere since.
  suggestion?: string | null;
}) {
  const t = useT();
  const locale = useLocale();
  const displayName = cardDisplayName(card, locale);
  const toggles = options.filter((option) => !option.group);
  const grouped = options.filter((option) => option.group);
  // A move that belongs to another option of the card's pick asks for nobody.
  const needsTarget = (card.target === "enemy" || card.target === "ally") && !paidMoveOff(card, choice !== null ? { choice } : {});
  const needsTrigger = trigger !== null && !trigger.trim();
  // An area spell laid on a square picked on the board needs no creature
  // named: the area catches whoever stands in it.
  const areaPicked = hasPick(card.area, areaPick);
  // The shares go in too: Infectious Fury's attack waits for the creature it
  // attacks (HandShares.min), and read without them its button never lit.
  const ready = handReady(card, aim, { trigger: trigger ?? "", area: areaPick, ...(choice !== null ? { choice } : {}), mix, shares });
  // Once the card can go, its button is brought into view. On a short phone
  // the Hand scrolls in what the message box leaves it (hand.css), and the
  // button sat below the fold after the target was picked.
  const commitRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ready) {
      commitRef.current?.scrollIntoView({ block: "nearest" });
    }
  }, [ready, aim]);
  const hint = needsTrigger
    ? t("Say what you wait for.")
    // A feature that moves another creature (hand-paid-move.ts) says which
    // pick it still waits for.
    : card.moves && !ready
      ? card.moves.needs === "either"
        ? t("Pick a target here, or tap the board where it goes.")
        : card.moves.needs === "both" && !aim
          ? t("Pick who it is for.")
          : t("Tap the square to move to.")
    : areaPicked && !aim
      // A move (Mantle of Inspiration's stride) goes to its square; an area is laid.
      ? card.area?.move
        ? t("Moving {pick}.", { pick: pickWords(t, card.area!, areaPick) })
        : t("Laid {pick}.", { pick: pickWords(t, card.area!, areaPick) })
    : !needsTarget
    ? card.compose
      ? t("Finish the line in the box below.")
      : t("Ready when you are.")
    : aim
      ? aim.kind === "self" ? t("Lined up on yourself.") : t("Lined up on {name}.", { name: aim.name })
      : card.area && card.area.pick !== "none"
        ? t("Pick a target here, or tap the board where it goes.")
      : card.target === "enemy"
        ? t("Pick a target, here or on the board.")
        : t("Pick who it is for.");
  return (
    <div className="hand-aim mt-1 rounded-xl border border-amber-500/30 bg-stone-950/80 p-2.5 shadow-elev-1">
      <div className="flex min-w-0 items-center gap-2">
        <span className="hand-type-chip" style={{ "--chip-tone": typeTone(card.type) } as CSSProperties}>
          {typeLabel(t, card.type)}
        </span>
        <span className="min-w-0 truncate font-display text-sm font-semibold text-amber-100">{displayName}</span>
        <span className="ml-auto min-w-0 truncate text-xs text-stone-400">{hint}</span>
      </div>

      {/* A phone has no hover, so the card's rules line, cut off on the
          card, was nowhere to be read in full: picking a card is where it
          is read, as nothing is sent until it is played. */}
      {card.rules ? <p className="hand-aim-rules mt-1.5 font-serif text-sm leading-snug text-stone-300">{card.rules}</p> : null}
      <HandFullText card={card} />

      {needsTarget ? (
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("Targets")}>
          {targets.length ? (
            targets.map((target, index) => (
              <button
                key={target.id}
                type="button"
                style={{ "--i": index } as CSSProperties}
                aria-pressed={aim?.id === target.id}
                onClick={() => onAim(target)}
                className={cn(
                  ui.btnSmall,
                  "hand-target min-h-11 flex-col items-start gap-0 px-3 py-1 text-left sm:min-h-9",
                )}
              >
                <span className="text-[13px] leading-tight text-stone-200">
                  {target.kind === "self" ? t("{name} (you)", { name: target.name }) : target.name}
                </span>
                {target.note ? (
                  <span className="font-mono text-[10px] leading-tight text-stone-500">{target.note}</span>
                ) : null}
              </button>
            ))
          ) : (
            <span className="text-xs text-stone-500">{t("Nobody to aim at. Type your move instead.")}</span>
          )}
        </div>
      ) : null}

      {card.shares && aim && onShare && targets.some((target) => target.id !== aim.id) ? (
        <HandShares card={card} aim={aim} targets={targets} shares={shares} onShare={onShare} />
      ) : null}

      {/* An area spell: where it is laid, picked on the board, which draws
          the squares as the pointer moves (BoardAreaAim.tsx). */}
      {card.area ? (
        <div className="hand-choice mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Where the area is laid")}>
          <span className="text-[11px] uppercase tracking-wider text-stone-500">{t("Area")}</span>
          {areaPicked ? (
            <span
              key={pickWords(t, card.area, areaPick)}
              className="motion-pop inline-flex min-h-8 items-center rounded-full border border-amber-400/70 bg-amber-500/15 px-3 text-xs text-amber-100"
            >
              {pickWords(t, card.area, areaPick)}
            </span>
          ) : null}
          <span className="text-xs text-stone-400">{pickHint(t, card.area, areaPick)}</span>
          {areaPicked && onClearArea ? (
            <button
              type="button"
              onClick={onClearArea}
              aria-label={t("Clear the square picked for the area")}
              className="hand-option motion-press inline-flex min-h-8 items-center gap-1 rounded-full border border-stone-600 px-2.5 text-xs text-stone-300 hover:border-amber-500/60"
            >
              <X className="size-3" /> {t("Clear", { context: "action.clear" })}
            </button>
          ) : null}
        </div>
      ) : null}

      {toggles.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Attack options")}>
          <span className="text-[11px] uppercase tracking-wider text-stone-500">{t("With it")}</span>
          {toggles.map((option, index) => (
            <HandOptionChip
              key={option.id}
              option={option}
              index={index}
              on={chosen.includes(option.id)}
              onToggle={onToggleOption}
              onRefused={onRefused}
            />
          ))}
        </div>
      ) : null}

      {/* A choice of one (Open Hand Technique's rider): a pill slides to the
          pick (src/lib/motion/pill.ts), and a second press takes it back. */}
      {grouped.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wider text-stone-500">{t("Open Hand")}</span>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Open Hand Technique")} data-pill-group>
            {grouped.map((option, index) => (
              <HandOptionChip
                key={option.id}
                option={option}
                index={index}
                on={chosen.includes(option.id)}
                onToggle={onToggleOption}
                onRefused={onRefused}
              />
            ))}
          </div>
        </div>
      ) : null}

      {card.summon ? (
        <HandSummonPick card={card} choices={{ form: choice, ...(count !== null ? { count } : {}), ...(kind !== null ? { kind } : {}), mix }} onForm={onChoice} onCount={onCount} onKind={onKind} onStep={onStepMix} />
      ) : card.choice ? (
        <div className="hand-choice mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wider text-stone-500">{card.choice.label}</span>
          {/* A long list (a pact weapon's forms, a stored spell) scrolls in
              its own few rows: on a phone it pushed the card's button a
              screen below the picks. The padding keeps a focus ring inside. */}
          <div className="flex max-h-44 flex-wrap items-center gap-1.5 overflow-y-auto overscroll-contain p-0.5" role="radiogroup" aria-label={card.choice.label} data-pill-group>
            {card.choice.options.map((option, index) => {
              const on = option.value === (choice ?? card.choice?.fallback ?? card.choice?.options[0]?.value);
              return (
                <Tooltip key={option.value || "none"} content={option.note || option.label}>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={on}
                    data-on={on ? "" : undefined}
                    style={{ "--i": index } as CSSProperties}
                    onClick={() => onChoice?.(option.value)}
                    className={cn(
                      "hand-option motion-press inline-flex min-h-10 items-center rounded-full border px-3 text-xs sm:min-h-8",
                      on ? "border-amber-400/70 bg-amber-500/20 text-amber-100" : "border-stone-600 text-stone-300 hover:border-amber-500/60",
                    )}
                  >
                    {option.label}
                    {option.detail ? <span className="ml-1.5 text-[10px] opacity-75">{option.detail}</span> : null}
                  </button>
                </Tooltip>
              );
            })}
          </div>
        </div>
      ) : null}

      {trigger !== null ? (
        <label className="hand-trigger mt-2 flex flex-col gap-1 text-[11px] uppercase tracking-wider text-stone-500">
          {t("Trigger")}
          <input
            type="text"
            value={trigger}
            maxLength={200}
            // eslint-disable-next-line jsx-a11y/no-autofocus -- the trigger box appears because the player just chose to ready an action, and it is what they fill in next
            autoFocus
            onChange={(event) => onTrigger?.(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && ready && !sending && blocked === null) {
                event.preventDefault();
                onCommit();
              }
            }}
            placeholder={t("the ogre steps through the door")}
            className={cn(ui.input, "normal-case tracking-normal")}
          />
        </label>
      ) : null}

      {riders.length ? (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] uppercase tracking-wider text-stone-500">{t("Riding it")}</span>
          {riders.map((rider) => (
            <button
              key={rider.id}
              type="button"
              onClick={() => onDropRider(rider)}
              aria-label={t("Take {name} off this attack", { name: rider.name })}
              className="hand-rider inline-flex min-h-8 items-center gap-1 rounded-full border border-amber-500/50 bg-amber-500/10 px-2.5 text-xs text-amber-100"
            >
              {rider.name} {rider.dice}
              <X className="size-3" />
            </button>
          ))}
        </div>
      ) : null}

      {/* On a short board (world.css, data-hand-share) the numbers are one
          line beside the sentence and this row of buttons stays at the
          Hand's foot while the rest scrolls: the three are named for it. */}
      {/* Why Suggest picked this card (issue 1410), said here and not beside
          the fan: the bar is open already, and a fight has no room for rows.
          Above the sentence and its button, which a phone keeps in view. */}
      {suggestion ? (
        <p className="hand-suggest-why mt-2 flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[13px] leading-snug text-amber-100" data-suggest-why="">
          <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-amber-300" aria-hidden="true" />
          <span>{t("Suggested: {why}", { why: suggestion })}</span>
        </p>
      ) : null}
      <div className="hand-aim-foot mt-2 grid gap-2 sm:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
        <div className="hand-rows-box">
          <HandPreviewRows rows={rows} />
        </div>
        <div className="hand-aim-say flex min-w-0 flex-col justify-between gap-2">
          <p className="font-serif text-sm italic leading-snug text-stone-300">
            <span className="not-italic text-stone-500">{t("Sends: ")}</span>
            {sentence}
          </p>
          <div className="hand-aim-send flex flex-wrap items-center justify-end gap-2">
            <button type="button" onClick={onBack} className={cn(ui.btnSmall, "min-h-10")}>
              <ArrowLeft className="size-4" /> {t("Back")}
            </button>
            <Tooltip content={t("Put this sentence in the message box so you can change it before sending.")}>
              <button type="button" onClick={onEdit} className={cn(ui.btnSmall, "min-h-10")}>
                <PencilLine className="size-4" /> {t("Edit")}
              </button>
            </Tooltip>
            <Tooltip
              content={
                blocked ??
                (ready
                  ? t("Send this to the Game Master.")
                  : needsTrigger
                    ? t("Name the trigger first.")
                    : card.summon
                      ? t("Choose the creature first.")
                    : card.area
                      ? t("Pick a target, or a square on the board.")
                      : t("Pick a target first."))
              }
            >
              <button
                ref={commitRef}
                type="button"
                onClick={onCommit}
                disabled={!ready || sending || blocked !== null}
                className={cn(ui.btnPrimary, "max-w-full")}
              >
                {sending ? <Loader2 className="size-4 animate-spin" /> : null}
                <span className="truncate">{card.compose ? t("Write it") : displayName}</span>
              </button>
            </Tooltip>
          </div>
        </div>
      </div>
    </div>
  );
}
