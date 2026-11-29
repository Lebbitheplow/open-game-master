"use client";

// Who rolls a player's dice at this table, in the three kinds of dice the
// game has (src/lib/dice/held-rolls.ts):
//
// - server dice: the server rolls for them the moment a roll is called;
// - digital dice: the roll waits on a card and they roll it on screen (the
//   Roll button, a throw of the die, a shake of the phone);
// - physical dice: they roll real dice and type the faces, or a Bluetooth
//   die reports them, where the table allows physical dice.
//
// One question with one answer for most players, and "By roll type" for the
// player who wants their own initiative and the server's everything else.
// The same panel serves the table's Dice menu, the party card and the lobby.

import { useMemo, useState } from "react";
import { DiceSourcesPanel } from "@/app/campaigns/[campaignId]/DiceSourcesDialog";
import { Dialog } from "@/components/ui/Dialog";
import { GameIcon } from "@/components/ui/GameIcon";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import type { CampaignMember } from "@/lib/campaign-types";
import { cn } from "@/lib/cn";
import { DICE_HAND_HINTS, DICE_HAND_SHORT, DICE_HAND_WORDS, ROLL_GROUP_HINTS, ROLL_GROUP_WORDS, diceChoiceLabel, dicePatchBody } from "@/lib/dice/dice-choice-words";
import { REAL_DICE_SCOPE, ROLL_GROUPS, diceChoicesOf, sameDiceForAll, uniformDiceHand, type DiceChoices, type DiceHand } from "@/lib/dice/held-rolls";
import { requestMotionAccess, shakeToRollUnset, supportsShake, useShakeToRoll, writeShakeToRoll } from "@/lib/dice/shake-to-roll";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";

type Mode = DiceHand | "custom";

function ChoiceCard({
  on,
  title,
  hint,
  glyph,
  onPick,
  disabled,
}: {
  on: boolean;
  title: string;
  hint: string;
  glyph: string;
  onPick: () => void;
  disabled: boolean;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      aria-disabled={disabled}
      data-on={on ? "" : undefined}
      onClick={() => {
        if (!on && !disabled) onPick();
      }}
      className={cn(
        "dice-choice motion-press flex min-h-14 w-full items-center gap-3 rounded-lg border px-3 py-2 text-left transition-colors duration-[var(--dur-quick,180ms)]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/70",
        on ? "border-amber-400/70 bg-amber-400/10" : "border-stone-700/70 bg-stone-900/40 hover:border-amber-500/50",
        disabled && "opacity-60",
      )}
    >
      <GameIcon icon={{ kind: "glyph", key: glyph }} size="size-8" className="shrink-0" />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-medium", on ? "text-amber-100" : "text-stone-200")}>{title}</span>
        <span className="block text-xs text-stone-400">{hint}</span>
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-[var(--dur-quick,180ms)]",
          on ? "border-amber-300" : "border-stone-600",
        )}
      >
        <span className={cn("size-2 rounded-full bg-amber-300 transition-transform duration-[var(--dur-quick,180ms)] ease-snap", on ? "scale-100" : "scale-0")} />
      </span>
    </button>
  );
}

export function MyDicePanel({
  campaignId,
  member,
  realDiceAllowed,
}: {
  campaignId: string;
  member: CampaignMember;
  realDiceAllowed: boolean;
}) {
  const t = useT();
  const capabilities = useCapabilities();
  const byType = hostOffers(capabilities, "diceByRollType");
  // The table's word for the player's dice, new with each word of the member
  // that arrives.
  const stored = useMemo(() => diceChoicesOf(member), [member]);
  // What the picker shows: the player's pick at once, over what the table
  // held when they made it. The table's word replaces it as it arrives (the
  // same, unless the pick was refused).
  const [pick, setPick] = useState<{ over: DiceChoices; choices: DiceChoices } | null>(null);
  const choices = pick && pick.over === stored ? pick.choices : stored;
  const uniform = uniformDiceHand(choices);
  // "By roll type" stays open on a choice that happens to be the same for
  // every kind, until a preset is picked.
  const [custom, setCustom] = useState(uniform === null);
  const mode: Mode = custom || uniform === null ? "custom" : uniform;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const shakeOn = useShakeToRoll();
  const [canShake] = useState(() => supportsShake());

  // A kind of dice the table no longer allows is still shown while it is the
  // player's choice, so they can see what they are leaving.
  const hands: DiceHand[] = ["server", "digital", ...(realDiceAllowed || ROLL_GROUPS.some((group) => choices[group] === "physical") ? (["physical"] as const) : [])];
  const anyDigital = ROLL_GROUPS.some((group) => choices[group] === "digital");
  const anyPhysical = ROLL_GROUPS.some((group) => choices[group] === "physical");

  async function save(next: DiceChoices) {
    setPick({ over: stored, choices: next });
    setBusy(true);
    setError("");
    // Digital dice on a phone that was never asked about shaking: on, since
    // that is how a die in the hand is rolled. A player who switched it off
    // keeps it off. Asked here because the phone wants a tap behind it.
    if (ROLL_GROUPS.some((group) => next[group] === "digital") && canShake && shakeToRollUnset()) {
      void requestMotionAccess().then((granted) => writeShakeToRoll(granted));
    }
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/members/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dicePatchBody(next)),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setPick(null);
        setError(typeof data.error === "string" && data.error ? data.error : t("Could not change your dice."));
      }
    } catch {
      setPick(null);
      setError(t("Could not reach the server.", { context: "creator.error.unreachable" }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4 text-sm" data-my-dice={mode}>
      <div role="radiogroup" aria-label={t("Who rolls your dice")} className="space-y-2">
        {hands.map((hand) => (
          <ChoiceCard
            key={hand}
            on={mode === hand}
            title={t(DICE_HAND_WORDS[hand])}
            hint={t(DICE_HAND_HINTS[hand])}
            glyph={hand === "server" ? "tab-dice" : hand === "digital" ? "die-d20" : "die-d6"}
            disabled={busy}
            onPick={() => {
              setCustom(false);
              void save(sameDiceForAll(hand));
            }}
          />
        ))}
        {byType || mode === "custom" ? (
          <ChoiceCard
            on={mode === "custom"}
            title={t("By roll type")}
            hint={t("Choose for each kind of roll: your own initiative, say, and the server's everything else.")}
            glyph="tab-settings"
            disabled={busy}
            onPick={() => setCustom(true)}
          />
        ) : null}
      </div>

      {mode === "custom" ? (
        <div className="reveal space-y-2.5" role="group" aria-label={t("Dice by roll type")}>
          {ROLL_GROUPS.map((group) => (
            <div key={group} className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <span className="min-w-0">
                <span className="block text-sm text-stone-200">{t(ROLL_GROUP_WORDS[group])}</span>
                {ROLL_GROUP_HINTS[group] ? <span className="block text-[11px] text-stone-500">{t(ROLL_GROUP_HINTS[group] as string)}</span> : null}
              </span>
              <SegmentedControl<DiceHand>
                size="sm"
                label={t("Who rolls: {kind}", { kind: t(ROLL_GROUP_WORDS[group]) })}
                value={choices[group]}
                onChange={(hand) => void save({ ...choices, [group]: hand })}
                options={hands.map((hand) => ({ value: hand, label: t(DICE_HAND_SHORT[hand]) }))}
                optionClassName="min-h-10 sm:min-h-8"
              />
            </div>
          ))}
        </div>
      ) : null}

      {error ? (
        <p role="alert" className="motion-shake text-xs text-red-400">
          {error}
        </p>
      ) : null}

      {anyDigital && canShake ? (
        <div className="reveal">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-stone-200">{t("Shake to roll")}</span>
            <Switch
              on={shakeOn}
              label={t("Shake to roll")}
              onChange={(on) => {
                if (on) {
                  void requestMotionAccess().then((granted) => writeShakeToRoll(granted));
                } else {
                  writeShakeToRoll(false);
                }
              }}
            />
          </div>
          <p className="mt-1 text-xs text-stone-500">{t("Shake this device to roll your digital dice. Only on this device.")}</p>
        </div>
      ) : null}

      {anyPhysical ? (
        <div className="reveal space-y-2 border-t border-stone-700/60 pt-3">
          <p className="text-xs text-stone-400">
            {realDiceAllowed
              ? t("The game tells you what to roll and waits for your result. {scope}", { scope: REAL_DICE_SCOPE })
              : t("This table no longer allows physical dice. Pick another kind for these rolls.")}
          </p>
          {realDiceAllowed ? <DiceSourcesPanel /> : null}
        </div>
      ) : null}
    </div>
  );
}

export function MyDiceDialog({
  open,
  onOpenChange,
  campaignId,
  member,
  realDiceAllowed,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  campaignId: string;
  member: CampaignMember;
  realDiceAllowed: boolean;
}) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("Who rolls your dice")} icon={<GameIcon icon={{ kind: "glyph", key: "die-d20" }} size="size-6" />}>
      <MyDicePanel campaignId={campaignId} member={member} realDiceAllowed={realDiceAllowed} />
    </Dialog>
  );
}

// The party card's and the lobby's way in: the choice as it stands, and the
// picker behind it.
export function MyDiceButton({
  campaignId,
  member,
  realDiceAllowed,
  className,
}: {
  campaignId: string;
  member: CampaignMember;
  realDiceAllowed: boolean;
  className?: string;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-my-dice-open=""
        onClick={() => setOpen(true)}
        title={t("Choose who rolls your dice: the server, you on screen, or you with physical dice.")}
        className={cn(ui.btnSmall, "w-full justify-center py-1 text-xs", className)}
      >
        <GameIcon icon={{ kind: "glyph", key: "die-d20" }} size="size-4" />
        {t("My dice: {choice}", { choice: diceChoiceLabel(t, member) })}
      </button>
      <MyDiceDialog open={open} onOpenChange={setOpen} campaignId={campaignId} member={member} realDiceAllowed={realDiceAllowed} />
    </>
  );
}
