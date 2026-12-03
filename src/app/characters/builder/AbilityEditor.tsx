"use client";

import { Dices } from "lucide-react";
import { useEffect, useId, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from "react";
import { GameTerm } from "@/components/ui/GameTerm";
import { CountPop } from "@/components/ui/Reveal";
import { cn } from "@/lib/cn";
import { useT, useTp } from "@/lib/locale";
import { abilityMod, formatModifier } from "@/lib/srd";
import { POINT_BUY_MAX, POINT_BUY_MIN, pointBuyCost, pointBuyRemaining } from "@/lib/srd/point-buy";
import type { Ability } from "@/lib/schemas/sheet";
import { ui } from "@/lib/ui";
import {
  REROLL_BELOW,
  ROW_SETTLE_MS,
  ROW_STAGGER_MS,
  TOTAL_POP_MS,
  assignStandard,
  canRerollPool,
  placeFromPool,
  poolHighlight,
  poolSum,
  rollTier,
  rollWord,
  scoresFromSlots,
  throwName,
  type PoolEntry,
  type PoolSlots,
} from "./abilityDice";
import { gainLabel, type AbilityGain } from "./abilityGains";
import { HelpDot, MethodInfoDialog, type HpExplainerInput } from "./AbilityExplainers";
import { AbilitySummary } from "./AbilitySummary";
import { DiceDefs, DiceRow } from "./Dice";
import { fetchOpenAbilityPool, requestAbilityPool, type AbilityPoolAnswer } from "./useTableRules";
import { useRovingGroup } from "./roving";
import { useContentCampaign } from "@/lib/content-scope";
import { prefersStillMotion } from "@/lib/effects-mode";
import { rerollWords } from "@/lib/srd/ability-rerolls";
import { abilityRequestGuard } from "./ability-request-guard";

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
export type AbilityMethod = "standard" | "pointbuy" | "roll";

export const ABILITY_LABELS: Record<Ability, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

const ABILITY_KEYS = Object.keys(ABILITY_LABELS) as Ability[];

// The three ways, keyed: the label and the explanation read in the reader's
// language (builder.dice.methods.*), the roll's rule in the table's own
// words (rerollWords) seated in through {rule}.
const METHODS: Array<{ id: AbilityMethod; labelKey: string; infoKey: string }> = [
  { id: "standard", labelKey: "Standard array", infoKey: "Everyone starts with the same six numbers: {array}. You decide which ability gets which. Nothing is left to luck, and no character is accidentally weaker than the rest of the party. This is the safe choice if you are new." },
  { id: "pointbuy", labelKey: "Point buy", infoKey: "You spend 27 points raising each score from 8. The higher a score climbs the more each step costs, so a character with one towering ability pays for it with weak ones. Fair like the standard array, but you choose the shape." },
  { id: "roll", labelKey: "Roll 4d6", infoKey: "Roll four six-sided dice six times, dropping the lowest each time, then place the six totals on the abilities you choose. It can hand you a hero far above the standard array, or well below it. {rule} Some tables love the swing; ask yours before choosing it." },
];

export type AbilityState = Record<Ability, number | null>;

const EMPTY_SLOTS: PoolSlots<Ability> = { str: null, dex: null, con: null, int: null, wis: null, cha: null };

const DRAG_TYPE = "application/x-odm-pool";

// Method-aware ability score editor: standard array slots, 27-point buy
// steppers, or 4d6-drop-lowest, where all six throws land in a tray at once
// and are then placed on the abilities by tap or drag. There is no rolling a
// single ability and no typing a score in. Racial bonuses and the later
// gains (improvements, half-feats, Primal Champion) are displayed but applied
// by the parent.
export default function AbilityEditor({
  active,
  method,
  onMethodChange,
  scores,
  onScoresChange,
  pool,
  onPoolChange,
  slots,
  onSlotsChange,
  racialBonus,
  gains = {},
  asiCount = 0,
  who = "",
  hp = null,
}: {
  active: boolean;
  method: AbilityMethod;
  onMethodChange: (method: AbilityMethod) => void;
  scores: AbilityState;
  onScoresChange: (scores: AbilityState) => void;
  // The six 4d6 totals (null until thrown) and which ability holds each.
  pool: PoolEntry[] | null;
  onPoolChange: (pool: PoolEntry[] | null) => void;
  slots: PoolSlots<Ability>;
  onSlotsChange: (slots: PoolSlots<Ability>) => void;
  racialBonus: Partial<Record<Ability, number>>;
  // What each score gains after the race's bonus, in the server's order and
  // already capped (abilityGains.ts): "+1 Linguist", "+2 at level 4".
  gains?: Partial<Record<Ability, AbilityGain[]>>;
  // Ability score improvements the chosen level has earned; > 0 adds a hint
  // that base scores are level-1 rules and the bonuses are picked below.
  asiCount?: number;
  // "half-orc paladin", for the summary's sentence.
  who?: string;
  // What the health explainer under the summary works from.
  hp?: HpExplainerInput | null;
}) {
  // The toss in the air. Display only: the pool itself is committed the
  // moment the dice leave the hand, so nothing is lost if the player moves
  // on mid-toss.
  const t = useT();
  const tp = useTp();
  const [phases, setPhases] = useState<Array<"rolling" | "settled">>([]);
  const [tossId, setTossId] = useState(0);
  // The throw in hand, waiting for an ability to land on.
  const [held, setHeld] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<Ability | "tray" | null>(null);
  const [methodInfoOpen, setMethodInfoOpen] = useState(false);
  // The three ways are one tab stop, with the arrows between them (F16).
  const methodKeys = useRovingGroup({ keys: METHODS.map((entry) => entry.id), chosen: method });
  // The dice are the server's: while it answers the throw button waits, and
  // a refusal is shown in its words beside the tray.
  const [asking, setAsking] = useState(false);
  const [rollError, setRollError] = useState("");
  const timers = useRef<number[]>([]);
  const requests = useRef(abilityRequestGuard());
  const throwPending = useRef(false);
  // Built at a table, the dice are rolled under that table's rule (its own,
  // or the server's when it set none), and the words say so.
  const campaignId = useContentCampaign();
  // The reroll rule where the character is made; the bundled default until
  // the server has answered.
  const [rerollBelow, setRerollBelow] = useState(REROLL_BELOW);
  const words = rerollWords(rerollBelow, Boolean(campaignId));
  // The three ways as the method switch and its dialog read them.
  const methodRows = METHODS.map((entry) => ({
    id: entry.id,
    label: t(entry.labelKey),
    info:
      entry.id === "roll"
        ? t(entry.infoKey, { rule: words.rule })
        : entry.id === "standard"
          ? t(entry.infoKey, { array: STANDARD_ARRAY.join(", ") })
          : t(entry.infoKey),
  }));
  // A six already on record for this player (issue #128): shown as kept,
  // with when it was thrown, never as dice in the air. `openPool` is what
  // the server had when the builder opened; `keptAt` says the tray's six
  // are that kept roll (null when thrown before the server kept dates).
  const [openPool, setOpenPool] = useState<AbilityPoolAnswer | null>(null);
  const [keptAt, setKeptAt] = useState<string | null | undefined>(undefined);
  const poolNoteId = useId();
  function learnRule(answer: { rerollBelow: number }) {
    setRerollBelow(answer.rerollBelow);
  }
  function adoptOpen(answer: { open: AbilityPoolAnswer | null; rerollBelow: number }) {
    learnRule(answer);
    setOpenPool(answer.open);
  }
  // The kept six into the tray, settled, no toss.
  function showKept(answer: AbilityPoolAnswer) {
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
    setHeld(null);
    setTossId((id) => id + 1);
    setPhases(answer.pool.map(() => "settled" as const));
    setKeptAt(answer.createdAt);
    onPoolChange(answer.pool);
    onSlotsChange(EMPTY_SLOTS);
    onScoresChange(scoresFromSlots(EMPTY_SLOTS, answer.pool));
  }

  // Once, when the builder opens. A new character with a kept roll on
  // record and the 4d6 method already chosen sees it at once, as kept,
  // instead of a Roll button that would "throw" the same six again;
  // switching to the method later does the same (switchMethod).
  const openedWith = useRef({ method, pool });
  useEffect(() => {
    const guard = requests.current;
    const request = guard.begin();
    if (request === null) return;
    fetchOpenAbilityPool(campaignId).then((answer) => {
      if (!guard.finish(request) || !answer) {
        return;
      }
      adoptOpen(answer);
      if (answer.open && openedWith.current.method === "roll" && openedWith.current.pool === null) {
        showKept(answer.open);
      }
    });
    return () => {
      guard.invalidate();
      throwPending.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  // The parent can also restore a method (for example via Undo), without
  // going through this component's switchMethod handler.
  useEffect(() => {
    const guard = requests.current;
    return () => {
      guard.invalidate();
      throwPending.current = false;
      setAsking(false);
    };
  }, [method]);

  // Wizard steps stay mounted while hidden; leaving this step must still
  // retire a throw, just as unmounting the page does.
  useEffect(() => {
    if (!active) return;
    const guard = requests.current;
    return () => {
      guard.invalidate();
      throwPending.current = false;
      setAsking(false);
    };
  }, [active]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const id of pending) window.clearTimeout(id);
    };
  }, []);

  const pointBuyScores = ABILITY_KEYS.map((key) => scores[key] ?? POINT_BUY_MIN);
  const remaining = method === "pointbuy" ? pointBuyRemaining(pointBuyScores) : 0;
  const anyRolling = method === "roll" && phases.some((phase) => phase === "rolling");
  const placedCount = ABILITY_KEYS.filter((key) => slots[key] !== null).length;
  const complete = ABILITY_KEYS.every((key) => scores[key] !== null);
  const total = pool ? poolSum(pool) : 0;
  const highlight = pool ? poolHighlight(pool, t) : null;
  const rerollOpen = canRerollPool(pool, rerollBelow);
  const keptDate =
    keptAt ? new Date(keptAt).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
  const ownerOf = (index: number) => ABILITY_KEYS.find((key) => slots[key] === index) ?? null;
  // An ability key as its name in the reader's language, for the tray's
  // screen-reader lines and the summary's rows (sheet.ability.*).
  const abilityWord = (ability: Ability) =>
    t(
      ({
        str: "Strength",
        dex: "Dexterity",
        con: "Constitution",
        int: "Intelligence",
        wis: "Wisdom",
        cha: "Charisma",
      } as Record<Ability, string>)[ability] ?? ability,
    );

  function switchMethod(next: AbilityMethod) {
    requests.current.invalidate();
    throwPending.current = false;
    setAsking(false);
    setRollError("");
    setHeld(null);
    onMethodChange(next);
    if (next === "roll" && pool === null && openPool) {
      showKept(openPool);
      return;
    }
    onScoresChange(
      next === "pointbuy"
        ? { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 }
        : next === "roll" && pool
          ? scoresFromSlots(slots, pool)
          : { str: null, dex: null, con: null, int: null, wis: null, cha: null },
    );
  }

  async function throwPool() {
    if (!rerollOpen || anyRolling || asking || throwPending.current) {
      return;
    }
    // A pending initial read can never overwrite this explicit throw. The
    // synchronous guard also closes the double-click window before render.
    requests.current.invalidate();
    const request = requests.current.begin();
    if (request === null) return;
    throwPending.current = true;
    setAsking(true);
    setRollError("");
    const answer = await requestAbilityPool(campaignId);
    if (!requests.current.finish(request)) return;
    throwPending.current = false;
    setAsking(false);
    if ("error" in answer) {
      setRollError(answer.error);
      return;
    }
    learnRule(answer);
    setOpenPool(answer);
    if (answer.kept) {
      // Already on record: shown as kept, not thrown again (issue #128).
      showKept(answer);
      return;
    }
    setKeptAt(undefined);
    // The toss is decoration: under reduced motion or low effects the six
    // land at once.
    const still = prefersStillMotion();
    const thrown = answer.pool;
    for (const id of timers.current) window.clearTimeout(id);
    timers.current = [];
    setHeld(null);
    setTossId((id) => id + 1);
    setPhases(thrown.map(() => (still ? "settled" : "rolling")));
    if (!still) {
      thrown.forEach((_, index) => {
        timers.current.push(
          window.setTimeout(() => {
            setPhases((current) => current.map((phase, at) => (at === index ? "settled" : phase)));
          }, ROW_SETTLE_MS + index * ROW_STAGGER_MS),
        );
      });
    }
    onPoolChange(thrown);
    onSlotsChange(EMPTY_SLOTS);
    onScoresChange(scoresFromSlots(EMPTY_SLOTS, thrown));
  }

  function commitSlots(next: PoolSlots<Ability>) {
    if (!pool) return;
    onSlotsChange(next);
    onScoresChange(scoresFromSlots(next, pool));
  }

  function place(ability: Ability, index: number) {
    commitSlots(placeFromPool(slots, ability, index));
    setHeld(null);
  }

  function returnToTray(index: number) {
    const owner = ownerOf(index);
    if (owner) commitSlots({ ...slots, [owner]: null });
    setHeld(null);
  }

  // A tap on a socket: with a throw in hand it lands there (its own throw
  // goes back to the tray); with an empty hand it picks up what the socket
  // holds, so it can be moved on to another ability.
  function tapSocket(ability: Ability) {
    const mine = slots[ability];
    if (held !== null) {
      place(ability, held);
    } else if (mine !== null) {
      setHeld(mine);
    }
  }

  function nudgeBuy(ability: Ability, delta: number) {
    const value = Math.max(POINT_BUY_MIN, Math.min(POINT_BUY_MAX, (scores[ability] ?? POINT_BUY_MIN) + delta));
    onScoresChange({ ...scores, [ability]: value });
  }

  function startDrag(event: DragEvent, index: number) {
    event.dataTransfer.setData(DRAG_TYPE, String(index));
    event.dataTransfer.effectAllowed = "move";
    setHeld(index);
  }

  function dragInto(event: DragEvent, target: Ability | "tray") {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (dropTarget !== target) setDropTarget(target);
  }

  function dropInto(event: DragEvent, target: Ability | "tray") {
    const raw = event.dataTransfer.getData(DRAG_TYPE);
    setDropTarget(null);
    if (raw === "") return;
    event.preventDefault();
    const index = Number(raw);
    if (target === "tray") returnToTray(index);
    else place(target, index);
  }

  return (
    <section className="panel rounded-xl p-3 sm:p-4">
      <DiceDefs />
      <div className="mb-3 flex flex-wrap items-center gap-x-2.5 gap-y-2">
        <h2 className="eyebrow w-full text-xs text-amber-200/90 sm:w-auto">
          <GameTerm id="ability_score">{t("Ability scores", { context: "builder.dice.abilityScores" })}</GameTerm>
        </h2>
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions -- the arrow keys from the method buttons inside walk between them (useRovingGroup); the row itself takes no focus */}
        <div className="method-switch" onKeyDown={methodKeys.onKeyDown} onFocus={methodKeys.onFocus}>
          {methodRows.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => (entry.id === method ? undefined : switchMethod(entry.id))}
              aria-pressed={method === entry.id}
              tabIndex={methodKeys.tabIndex(entry.id)}
              data-roving-item={entry.id}
              className="method-option"
            >
              <span>{entry.label}</span>
            </button>
          ))}
          {/* Which of the three to use is the question a first character
              actually gets stuck on, so the answer sits on the control. */}
          <HelpDot
            label={t("About {what}", {
              what:
                methodRows.find((entry) => entry.id === method)?.label ??
                t("the three ways"),
            })}
            onClick={() => setMethodInfoOpen(true)}
            className="-my-px size-[30px]"
          />
        </div>
        {method === "pointbuy" ? (
          <span className={cn("font-mono text-[0.875rem]", remaining < 0 ? "text-red-400" : "text-stone-400")} aria-live="polite">
            {tp("{count} point left", "{count} points left", { count: remaining })}
          </span>
        ) : null}
        {method === "roll" ? (
          <>
            <span className="inline-flex items-center gap-2">
              <span className="eyebrow text-[0.875rem] tracking-[0.14em] text-amber-500/80">{t("4d6 drop lowest")}</span>
              {pool ? (
                <span className="font-mono text-[0.875rem] text-stone-500" aria-live="polite">
                  {t("{placed} / 6 placed", { placed: placedCount })}
                </span>
              ) : null}
            </span>
            {pool ? (
              <button
                type="button"
                onClick={throwPool}
                // A closed reroll stays in the tab order (aria-disabled) and
                // points at the note under the tray that says why it is shut.
                disabled={anyRolling || asking}
                aria-disabled={!rerollOpen || undefined}
                aria-describedby={poolNoteId}
                aria-busy={asking}
                title={rerollOpen ? words.openTitle : words.closedTitle}
                className={cn(
                  ui.btnSmall,
                  "ml-auto px-2.5 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40 aria-disabled:cursor-not-allowed aria-disabled:opacity-40",
                )}
              >
                <Dices className="size-3.5" /> {t("Reroll")}
              </button>
            ) : null}
          </>
        ) : null}
      </div>
      {method !== "roll" && openPool ? (
        // The roll on record is not lost by choosing another method; it
        // waits for a character that uses it (issue #128).
        <p className="mb-3 text-xs text-stone-500" aria-live="polite">
          {t("Your rolled six ({list}) stay on record until a character uses them. Choose Roll 4d6 to see them.", { list: openPool.pool.map((entry) => entry.total).join(", ") })}
        </p>
      ) : null}
      {asiCount > 0 ? (
        <p className="mb-3 text-xs text-stone-500">
          {tp("These are your base scores, the same at every level. Your level has earned {count} ability score improvement on top of them; pick those in the section below, and each Final here counts them.", "These are your base scores, the same at every level. Your level has earned {count} ability score improvements on top of them; pick those in the section below, and each Final here counts them.", { count: asiCount })}
        </p>
      ) : null}

      {method === "roll" ? (
        <div
          className="pool-tray mb-3"
          data-empty={!pool || undefined}
          data-drop={dropTarget === "tray" || undefined}
          onDragOver={(event) => dragInto(event, "tray")}
          onDragLeave={() => setDropTarget(null)}
          onDrop={(event) => dropInto(event, "tray")}
        >
          {pool ? (
            <>
              <div className="pool-grid" role="group" aria-label={t("Your six throws")}>
                {pool.map((entry, index) => {
                  const phase = phases[index] ?? "settled";
                  const rolling = anyRolling && phase === "rolling";
                  const owner = ownerOf(index);
                  const inHand = held === index;
                  return (
                    <button
                      key={`${tossId}-${index}`}
                      type="button"
                      className="pool-token"
                      data-phase={anyRolling ? phase : undefined}
                      data-held={inHand || undefined}
                      data-placed={owner ? true : undefined}
                      // Each throw wakes as soon as its own dice land, not
                      // when the last of the six does.
                      draggable={!rolling}
                      disabled={rolling}
                      aria-pressed={inHand}
                      aria-label={throwName(entry, owner ? abilityWord(owner) : null, t)}
                      onClick={() => setHeld(inHand ? null : index)}
                      onDragStart={(event) => startDrag(event, index)}
                      onDragEnd={() => {
                        setDropTarget(null);
                        setHeld(null);
                      }}
                      style={
                        {
                          "--delay": `${anyRolling ? index * ROW_STAGGER_MS : 0}ms`,
                          "--pop": `${TOTAL_POP_MS}ms`,
                        } as CSSProperties
                      }
                    >
                      {entry.roll ? (
                        <span className="pool-dice">
                          <DiceRow roll={{ ...entry.roll, phase: anyRolling ? phase : "settled" }} />
                        </span>
                      ) : (
                        <span className="pool-saved">{t("from your sheet")}</span>
                      )}
                      <span className={cn("dice-total", `roll-tier-${rollTier(entry.total)}`)} data-phase={rolling ? "rolling" : undefined}>
                        {entry.total}
                      </span>
                      {rolling ? null : (
                        <span className={cn("pool-tier", `roll-tier-${rollTier(entry.total)}`)} aria-hidden="true">
                          {rollWord(entry.total, t)}
                        </span>
                      )}
                      <span className="pool-tag">{owner ? owner.toUpperCase() : inHand ? t("in hand") : t("free", { context: "builder.dice.free" })}</span>
                    </button>
                  );
                })}
              </div>
              <p id={poolNoteId} className="pool-note" aria-live="polite">
                {anyRolling ? (
                  t("The dice are in the air…")
                ) : (
                  <>
                    {keptAt !== undefined ? (
                      <>
                        <span className="text-amber-200">{t("Your kept roll{date}.", { date: keptDate ? t(" from {date}", { date: keptDate }) : "" })}</span>
                        <span className="text-stone-600"> · </span>
                      </>
                    ) : null}
                    {highlight ? (
                      <span className="pool-highlight block">{highlight}</span>
                    ) : null}
                    <span className="font-mono text-amber-200">{t("Total {total}", { total })}</span>
                    <span className="text-stone-600"> · </span>
                    {rerollOpen ? words.open : keptAt !== undefined ? words.keptClosed : words.closed}
                    <span className="block text-stone-500">
                      {held !== null
                        ? t("Now tap the ability that should get it.")
                        : placedCount < 6
                          ? t("Tap a throw, then an ability, or drag it into place.")
                          : t("Tap or drag a placed score to swap it with another.")}
                    </span>
                  </>
                )}
              </p>
            </>
          ) : (
            <div className="pool-empty">
              <p className="font-display text-lg font-semibold text-stone-100">{t("Six throws of four dice")}</p>
              <p className="max-w-sm text-xs text-stone-400">
                {t("Each throw keeps its best three. All six land at once, then you decide which ability gets which.")}
              </p>
              <button
                type="button"
                onClick={throwPool}
                disabled={asking}
                aria-busy={asking}
                className="pool-throw motion-press disabled:opacity-60"
              >
                <Dices className={cn("size-4", asking && "animate-spin")} /> {asking ? t("Rolling...") : t("Roll the dice")}
              </button>
              <p className="max-w-sm text-sm text-stone-500">
                {t("The server throws the dice and keeps them, so a rolled hero is one the table can trust.")}
              </p>
            </div>
          )}
        </div>
      ) : null}
      {method === "roll" && rollError ? (
        <p role="alert" className="reveal motion-shake mb-3 text-xs text-red-400">
          {rollError}
        </p>
      ) : null}

      <div className="flex flex-col gap-1.5">
        {ABILITY_KEYS.map((ability) => {
          const bonus = racialBonus[ability] ?? 0;
          const extra = gains[ability] ?? [];
          const assigned = scores[ability];
          const finalScore =
            assigned !== null ? assigned + bonus + extra.reduce((sum, gain) => sum + gain.amount, 0) : null;
          // Racial bonus, then every later gain by name, then the final. A
          // gain the player just made or changed lands (reveal-pop, keyed by
          // its words so the others stay put) and the final pops when it
          // moves.
          const notes: Array<{ key: string; tone: string; motion?: string; body: ReactNode }> = [
            ...(bonus ? [{ key: "racial", tone: "text-amber-300", body: t("+{bonus} racial", { bonus }) }] : []),
            ...extra.map((gain) => ({
              key: `gain-${gainLabel(gain)}`,
              tone: "text-amber-200",
              motion: "reveal-pop",
              body: gainLabel(gain, t),
            })),
            ...(finalScore !== null
              ? [
                  {
                    key: "final",
                    tone: "",
                    body: (
                      <>
                        {t("Final")}{" "}
                        <CountPop value={finalScore}>{finalScore}</CountPop> ({formatModifier(abilityMod(finalScore))})
                      </>
                    ),
                  },
                ]
              : []),
          ];
          const label = abilityWord(ability);
          const slot = method === "roll" ? slots[ability] : null;
          const armed = method === "roll" && held !== null;
          return (
            <div
              key={ability}
              className="dice-row"
              data-armed={armed || undefined}
              data-drop={dropTarget === ability || undefined}
              onDragOver={method === "roll" && pool ? (event) => dragInto(event, ability) : undefined}
              onDragLeave={method === "roll" ? () => setDropTarget(null) : undefined}
              onDrop={method === "roll" && pool ? (event) => dropInto(event, ability) : undefined}
            >
              <span className="dice-abbr" aria-hidden="true">
                {ability.toUpperCase()}
              </span>
              {/* The bonuses and the final score ride under the name, so the
                  controls keep one line in the builder's column; with feats
                  and improvements the notes wrap between whole pieces. */}
              <span className="flex min-w-0 flex-[1_1_104px] flex-col gap-px">
                <span className="truncate font-display text-base font-semibold text-stone-100">
                  <GameTerm id={ability}>{label}</GameTerm>
                </span>
                {notes.length ? (
                  <span className="flex flex-wrap gap-x-1 font-mono text-[0.875rem] leading-snug text-stone-400" data-ability-notes={ability}>
                    {notes.map((note, index) => (
                      <span key={note.key} className={cn("whitespace-nowrap", note.motion)}>
                        {index ? <span className="text-stone-600">· </span> : null}
                        <span className={note.tone || undefined}>{note.body}</span>
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>

              {method === "roll" ? (
                <button
                  type="button"
                  className="pool-socket"
                  data-filled={slot !== null || undefined}
                  data-held={slot !== null && held === slot ? true : undefined}
                  // An empty socket with nothing in hand stays reachable
                  // (aria-disabled) and its name says what to do first.
                  // Open while later throws are still landing: only a landed
                  // throw can be in hand.
                  disabled={!pool}
                  aria-disabled={(slot === null && held === null) || undefined}
                  aria-describedby={pool ? poolNoteId : undefined}
                  draggable={slot !== null}
                  onClick={() => tapSocket(ability)}
                  onDragStart={slot !== null ? (event) => startDrag(event, slot) : undefined}
                  onDragEnd={() => {
                    setDropTarget(null);
                    setHeld(null);
                  }}
                  aria-label={
                    slot !== null
                      ? `${t("{label} holds {value}.", { label, value: assigned ?? "" })} ${
                          held === slot
                            ? t("Tap again to send it back to the tray")
                            : held !== null
                              ? t("Tap to swap")
                              : t("Tap to pick it up")
                        }`
                      : held !== null
                        ? t("Place the held throw on {label}", { label })
                        : t("{label} is empty. Pick up a throw from the tray first, then place it here", { label })
                  }
                >
                  {slot !== null && assigned !== null ? (
                    <span key={`${tossId}-${slot}`} className={cn("pool-socket-value", `roll-tier-${rollTier(assigned)}`)}>
                      {assigned}
                    </span>
                  ) : (
                    <span className="pool-socket-hint">{armed ? t("Place", { context: "builder.dice.socketPlace" }) : "—"}</span>
                  )}
                </button>
              ) : null}

              {method === "standard" ? (
                <StandardArrayRow
                  label={label}
                  assigned={assigned}
                  isTaken={(value) => ABILITY_KEYS.some((key) => key !== ability && scores[key] === value)}
                  onAssign={(value) => onScoresChange(assignStandard(scores, ability, value))}
                />
              ) : null}

              {method === "pointbuy" ? (
                <span className="flex min-w-[150px] flex-[1_1_192px] items-center gap-[7px]">
                  <button
                    type="button"
                    onClick={() => nudgeBuy(ability, -1)}
                    disabled={(assigned ?? POINT_BUY_MIN) <= POINT_BUY_MIN}
                    aria-label={t("Lower {label}", { label })}
                    className="step-button"
                  >
                    −
                  </button>
                  <span className="flex flex-1 flex-col items-center leading-none" aria-live="polite">
                    <span className="font-display text-[1.1875rem] font-bold text-amber-100">{assigned ?? POINT_BUY_MIN}</span>
                    <span className="mt-0.5 font-mono text-[0.875rem] text-stone-500">
                      {t("costs {cost}", { cost: pointBuyCost(assigned ?? POINT_BUY_MIN) })}
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => nudgeBuy(ability, 1)}
                    disabled={(assigned ?? POINT_BUY_MIN) >= POINT_BUY_MAX}
                    aria-label={t("Raise {label}", { label })}
                    className="step-button"
                  >
                    +
                  </button>
                </span>
              ) : null}

            </div>
          );
        })}
      </div>

      {complete && !anyRolling ? (
        <AbilitySummary
          key={method}
          method={method}
          who={who}
          hp={hp}
          rows={ABILITY_KEYS.map((ability) => ({
            ability,
            label: abilityWord(ability),
            base: scores[ability] ?? 0,
            bonus: racialBonus[ability] ?? 0,
            added: (gains[ability] ?? []).reduce((sum, gain) => sum + gain.amount, 0),
          }))}
        />
      ) : null}

      <MethodInfoDialog
        open={methodInfoOpen}
        onOpenChange={setMethodInfoOpen}
        methods={methodRows}
        current={method}
      />
    </section>
  );
}

// One ability's row of the standard array: a labelled group of six toggle
// buttons that is one tab stop, the arrows and Home and End moving along it
// and Enter or Space assigning (F16). Six abilities were thirty-six stops.
export function StandardArrayRow({
  label,
  assigned,
  isTaken,
  onAssign,
}: {
  label: string;
  assigned: number | null | undefined;
  isTaken: (value: number) => boolean;
  onAssign: (value: number) => void;
}) {
  const t = useT();
  const roving = useRovingGroup({ keys: STANDARD_ARRAY.map(String), chosen: assigned == null ? null : String(assigned) });
  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- the arrow keys from the score buttons inside walk between them (useRovingGroup); the group itself takes no focus
    <span
      className="flex min-w-[192px] flex-[1_1_192px] items-center gap-[5px]"
      role="group"
      aria-label={t("{label} score", { label })}
      onKeyDown={roving.onKeyDown}
      onFocus={roving.onFocus}
    >
      {STANDARD_ARRAY.map((value) => {
        const mine = assigned === value;
        const taken = !mine && isTaken(value);
        return (
          <button
            key={value}
            type="button"
            onClick={() => onAssign(value)}
            aria-pressed={mine}
            aria-label={`${label} ${value}${taken ? `, ${t("held by another ability", { label, value })}` : ""}`}
            data-taken={taken || undefined}
            tabIndex={roving.tabIndex(String(value))}
            data-roving-item={value}
            className="slot-button"
          >
            {value}
          </button>
        );
      })}
    </span>
  );
}
