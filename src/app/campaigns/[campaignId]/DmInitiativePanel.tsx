"use client";

import { extraTurnTagT } from "@/lib/battlemap/initiative-rows";
import { ChevronDown, ChevronUp, Clock, ListRestart, Plus, SkipBack, SkipForward, Trash2, Zap } from "lucide-react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { Suspense, useMemo, useState } from "react";
import { useGmDesk } from "@/app/campaigns/[campaignId]/GmDesk";
import { preloadable } from "@/lib/preloadable";
import { conditionCall, trackerRows } from "@/lib/dm/gm-tracker-logic";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { cn } from "@/lib/cn";
import { offerCorrectionReason } from "@/lib/correction-offer";
import { ENTRY_NAME_MAX, MAX_INITIATIVE, MIN_INITIATIVE } from "@/lib/dm/initiative-edit";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { TokenFace, type FaceLookup } from "@/app/campaigns/[campaignId]/BoardChrome";
import { offSide, SideBadge } from "@/app/campaigns/[campaignId]/SideBadge";
import { TakenOutStrip, useTakeOut } from "@/app/campaigns/[campaignId]/TakeOutOfFight";
import { useLeaving } from "@/app/campaigns/[campaignId]/useLeaving";
import { useT } from "@/lib/locale";

// The quick buttons open the console's own forms, which carry the Hand's
// card builders; loaded when a row opens, so the board (and the TV view,
// which draws this panel's dialog) keeps them out of its first load.
const GmQuickActions = preloadable(() => import("@/app/campaigns/[campaignId]/GmQuickActions").then((module) => module.GmQuickActions));
// The tracker's own pieces: only the seat that runs the fight draws them, and
// this panel rides in every board's order dialog, the TV view's included.
const GmTableBar = preloadable(() => import("@/app/campaigns/[campaignId]/GmTableBar").then((module) => module.GmTableBar));
const TrackerStats = preloadable(() => import("@/app/campaigns/[campaignId]/GmTrackerRow").then((module) => module.TrackerStats));

// The kinds' words by entry kind; the keys live with the board group.
const KIND_LABEL_KEYS: Record<string, string> = {
  pc: "Player",
  enemy: "Enemy",
  npc: "Yours",
};

// The DM's hands on the turn order: reorder it, insert a slot for somebody
// the engine has no stat block for, delay, remove, hand the turn to a
// player, and step back when somebody clicked too fast.
//
// Stepping back moves the pointer and the round counter and nothing else. It
// does not give hit points back or un-tick a condition, because undoing what
// happened is what the audit trail is for, and a rewind that pretended
// otherwise would be worse than no rewind at all.

// Tap targets a thumb can hit on a phone (U:UD10): the icons stay small, the
// buttons around them do not.
const ROW_ICON =
  "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-stone-500 hover:text-stone-200 disabled:opacity-40 motion-nudge";
const HEAD_ICON =
  "inline-flex size-9 items-center justify-center rounded-md border border-stone-700 text-stone-400 hover:text-stone-200 disabled:opacity-40 motion-press";

// How long a row that left the order takes to fold away (--dur-quick).
const ROW_LEAVES_MS = 200;

// A row by who stands in it: somebody with a second turn has a second row.
const rowKey = (entry: { id: string; reflex?: unknown }) => `${entry.id}${entry.reflex ? ":again" : ""}`;

export function DmInitiativePanel({
  campaignId,
  encounter,
  faceOf,
}: {
  campaignId: string;
  encounter: PublicEncounter;
  // The pictures to try for an entry, best first. A row shows a face, not a
  // letter, wherever the caller knows one (docs/visual-overhaul-plan.md 5.1).
  faceOf?: FaceLookup;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [initiative, setInitiative] = useState(12);
  const takeOut = useTakeOut(campaignId);
  const order = useLeaving(encounter.order, rowKey, ROW_LEAVES_MS, encounter.id);
  // The fight tracker (GmDesk.tsx): every row's hit points, conditions and
  // quick buttons, where the table handed this panel the party's sheets.
  const desk = useGmDesk();
  const rows = useMemo(() => (desk ? trackerRows(encounter, desk.sheets) : null), [desk, encounter]);
  // Whose quick buttons are open: the turn's own by default, and again each
  // time the turn passes; the GM opens any other row by hand.
  // A choice is kept with the turn it was made in, so the turn passing falls
  // back to the new turn's own row.
  // The turn's own stamp (saveEncounter keeps it), or for an older host the
  // round and who is up, never the slot number (turnKey in encounters.ts).
  const turnKey = encounter.turnSince !== undefined
    ? String(encounter.turnSince)
    : `${encounter.round}:${encounter.order[encounter.turnIndex]?.id ?? ""}`;
  const [choice, setChoice] = useState<{ turn: string; key: string | null } | null>(null);
  const opened = choice && choice.turn === turnKey ? choice.key : undefined;
  const setOpened = (key: string | null) => setChoice({ turn: turnKey, key });

  async function send(body: unknown) {
    if (busy) {
      return false;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/initiative`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error ?? t("The order would not take that.", { context: "dminit.error.refused" }));
        return false;
      }
      offerCorrectionReason(campaignId, data);
      return true;
    } catch {
      setError(t("Could not reach the table."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  // One of the GM's quick rulings on a row, sent to the route that applies it.
  async function rule(path: "invoke" | "steady", body: object | null) {
    if (!body || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) setError(data.error ?? t("The engine refused that."));
    } catch {
      setError(t("Could not reach the table."));
    } finally {
      setBusy(false);
    }
  }

  if (!encounter.orderReady) {
    return (
      <div className="mt-2 space-y-1 text-[11px] text-stone-500">
        {desk ? <Suspense fallback={null}><GmTableBar campaignId={campaignId} encounter={encounter} /></Suspense> : null}
        <p>
          {t("Every player has been asked for initiative; the order locks once the last roll is in. The monsters have already rolled.")}
        </p>
        {encounter.staged?.length ? (
          <p className="reveal text-stone-400">
            {t("In so far: {list}", { list: encounter.staged.map((entry) => `${entry.name} ${entry.initiative}`).join(", ") })}
          </p>
        ) : null}
        <TakenOutStrip creatures={encounter.takenOut} takeOut={takeOut} />
        {error ? <p className="text-red-300">{error}</p> : null}
      </div>
    );
  }

  const current = encounter.order[encounter.turnIndex];
  const due = encounter.enemiesDue ?? [];

  return (
    <section className="mt-2 space-y-1.5 rounded-lg border border-stone-800 bg-stone-950/60 px-2.5 py-2" data-gm-tracker={desk ? "" : undefined}>
      {desk ? <Suspense fallback={null}><GmTableBar campaignId={campaignId} encounter={encounter} /></Suspense> : null}
      <div className="flex flex-wrap items-center gap-1">
        <p className="mr-auto text-xs font-medium uppercase tracking-wide text-stone-500">
          {t("The order")}
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send({ op: "step", direction: "back" })}
          aria-label={t("Back a turn")}
          title={t("Back a turn")}
          className={HEAD_ICON}
        >
          <SkipBack className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void send({ op: "step", direction: "forward" })}
          aria-label={t("On a turn")}
          title={t("On a turn")}
          className={HEAD_ICON}
        >
          <SkipForward className="size-3.5" />
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            if (
              await appConfirm(t("Clear the order and have everyone roll again?"), {
                title: t("Reset initiative"),
                actionLabel: t("Roll again"),
                tone: "plain",
              })
            ) {
              void send({ op: "reset" });
            }
          }}
          aria-label={t("Reset initiative")}
          title={t("Reset initiative")}
          className={HEAD_ICON}
        >
          <ListRestart className="size-3.5" />
        </button>
      </div>
      {due.length ? (
        // The enemies the pointer walked past, held for the DM to play before
        // the next player's turn (src/lib/dm/enemies-due.ts).
        <div className="reveal space-y-1.5 rounded-md border border-red-900/60 bg-red-950/30 px-2 py-1.5">
          <p className="text-xs text-red-100">
            {t("Enemy turns before {name}: ", { name: current?.name ?? t("the next player") })}
            {due.map((enemy, index) => (
              <span key={enemy.id} className={cn("transition-colors duration-[260ms]", enemy.acted && "text-stone-500 line-through")}>
                {index ? ", " : ""}
                {enemy.name}
              </span>
            ))}
          </p>
          <p className="text-[11px] text-stone-400">
            {t("Play them with the cards above the message box (or from the console), then hand on the turn. The players wait until you do.")}
          </p>
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void send({ op: "enemies", play: true })}
              className="min-h-9 rounded-md border border-red-800 bg-red-950/50 px-3 py-1 text-xs text-red-100 disabled:opacity-40 motion-press"
            >
              {t("Play the rest for me")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void send({ op: "enemies", play: false })}
              className="min-h-9 rounded-md border border-amber-700 bg-amber-950/50 px-3 py-1 text-xs text-amber-100 disabled:opacity-40 motion-press"
            >
              {t("Done, hand on the turn")}
            </button>
          </div>
        </div>
      ) : encounter.companionTurn && offSide(encounter, encounter.companionTurn.id, "pc") === "foe" ? (
        // A character fighting against the party (a turned summon or
        // companion, a dominated player's character): the DM plays it as a
        // foe, and the server's backstop strikes the party for it.
        <div data-side="foe" className="reveal side-badge flex flex-wrap items-center gap-1.5 rounded-md border border-red-800 bg-red-950/40 px-2 py-1.5">
          <p className="mr-auto text-xs text-red-100">
            {t("{name} fights against the party: play their turn from the console, or", { name: encounter.companionTurn.name })}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void send({ op: "companion" })}
            className="min-h-9 rounded-md border border-red-800 bg-red-950/50 px-3 py-1 text-xs text-red-100 disabled:opacity-40 motion-press"
          >
            {t("Play their turn for me")}
          </button>
        </div>
      ) : encounter.companionTurn ? (
        <div className="reveal flex flex-wrap items-center gap-1.5 rounded-md border border-sky-900/60 bg-sky-950/30 px-2 py-1.5">
          <p className="mr-auto text-xs text-sky-100">
            {t("{name} is an AI companion: run their turn from the console, or", { name: encounter.companionTurn.name })}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void send({ op: "companion" })}
            className="min-h-9 rounded-md border border-sky-800 bg-sky-950/50 px-3 py-1 text-xs text-sky-100 disabled:opacity-40 motion-press"
          >
            {t("Play their turn")}
          </button>
        </div>
      ) : null}
      <ol className="space-y-1">
        {order.map(({ row: entry, key, index, leaving }) => {
          if (leaving) {
            return (
              <li key={`gone-${key}`} aria-hidden="true" data-leaving="" className="reveal-height">
                <div>
                  <p className="truncate rounded-md border border-stone-800 px-2 py-3 text-xs text-stone-500">{entry.name}</p>
                </div>
              </li>
            );
          }
          // A combatant on the side its kind does not fight on wears that
          // side's colour down the row's edge and says it (SideBadge.tsx).
          const side = offSide(encounter, entry.id, entry.kind);
          const row = rows?.[index] ?? null;
          const open = row ? (opened === undefined ? index === encounter.turnIndex : opened === row.key) : false;
          return (
            <li
              key={`${entry.id}-${index}`}
              data-side={side ?? undefined}
              className={cn(
                // The turn passes as a glow that moves, not one that blinks.
                "flex flex-wrap items-center gap-1 rounded-md border px-2 py-1 transition-[color,background-color,border-color,box-shadow] duration-[260ms] ease-settle",
                index === encounter.turnIndex
                  ? "border-amber-700 bg-amber-950/40 shadow-glow-gold"
                  : "border-stone-800",
                side === "foe" && "border-l-4 border-l-red-500",
                side === "party" && "border-l-4 border-l-stone-400",
                row?.out && "opacity-60",
              )}
            >
              <span className="w-6 shrink-0 text-right font-mono text-[10px] text-stone-500">
                {entry.initiative ?? ""}
              </span>
              <TokenFace
                candidates={faceOf?.(entry) ?? []}
                name={entry.name}
                enemy={entry.kind === "enemy"}
                className={cn(
                  "size-6 rounded-full border",
                  index === encounter.turnIndex ? "border-amber-500" : "border-stone-700",
                  entry.hidden && "opacity-60",
                )}
              />
              <button
                type="button"
                disabled={busy || entry.kind !== "pc" || index === encounter.turnIndex}
                onClick={() => void send({ op: "goto", id: entry.id })}
                title={entry.kind === "pc" ? t("Give them the turn") : t("The turn rests on players only")}
                // Room for a name before the row's buttons: with no floor the
                // four of them squeezed it to its first letter in the side
                // panel; now they wrap under it instead.
                className={cn(
                  "min-h-9 min-w-[8rem] flex-1 truncate text-left text-xs disabled:cursor-default",
                  index === encounter.turnIndex ? "text-amber-100" : "text-stone-300",
                  entry.kind === "pc" && index !== encounter.turnIndex && "hover:text-amber-200",
                )}
              >
                {entry.name}
                <span className="ml-1.5 text-[10px] text-stone-600">
                  {KIND_LABEL_KEYS[entry.kind] ? t(KIND_LABEL_KEYS[entry.kind]) : entry.kind}
                  {entry.hidden ? ` · ${t("hidden")}` : ""}
                  {entry.reflex ? (
                    <span className="motion-pop ml-1 text-amber-300" title={extraTurnTagT(t, entry)?.title}>
                      · {entry.extra ? t("extra turn") : t("2nd turn")}
                    </span>
                  ) : null}
                </span>
              </button>
              {/* The row's four buttons travel together: on the name's line when
                  they fit, all on the next when they do not, never one left behind. */}
              <span role="group" aria-label={t("Order controls for {name}", { name: entry.name })} className="ml-auto flex shrink-0 items-center">
                {row ? (
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpened(open ? null : row.key)}
                    aria-label={t("Quick actions for {name}", { name: entry.name })}
                    title={t("Quick actions: damage, healing, conditions")}
                    className={cn(ROW_ICON, open && "text-amber-300")}
                  >
                    <Zap className="size-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send({ op: "move", id: entry.id, direction: "up" })}
                  aria-label={t("Move {name} up the order", { name: entry.name })}
                  title={t("Up the order")}
                  className={ROW_ICON}
                >
                  <ChevronUp className="size-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send({ op: "move", id: entry.id, direction: "down" })}
                  aria-label={t("Move {name} down the order", { name: entry.name })}
                  title={t("Down the order")}
                  className={ROW_ICON}
                >
                  <ChevronDown className="size-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void send({ op: "delay", id: entry.id })}
                  aria-label={t("Delay {name} to the bottom of the round", { name: entry.name })}
                  title={t("Delay to the bottom of the round")}
                  className={ROW_ICON}
                >
                  <Clock className="size-3.5" />
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={async () => {
                    // A foe out of the order is still in the fight, which is not
                    // what somebody wants who fielded one too many.
                    const stays = entry.kind === "enemy" && takeOut.offered;
                    const question = stays
                      ? t("Take {name} out of the order? They get no more turns, but stay on the board and in the fight. For a creature that should not be here at all, use Take out of the fight in its quick actions.", { name: entry.name })
                      : t("Take {name} out of the order? They get no more turns in this fight.", { name: entry.name });
                    if (await appConfirm(question, { actionLabel: stays ? t("Out of the order") : t("Take out") })) {
                      void send({ op: "remove", id: entry.id });
                    }
                  }}
                  aria-label={t("Take {name} out of the order", { name: entry.name })}
                  title={t("Out of the order")}
                  className={cn(ROW_ICON, "hover:text-red-300")}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </span>
              {/* A line of its own under the name, so a narrow panel never
                  cuts the words off. */}
              {side ? (
                <span className="basis-full pl-14">
                  <SideBadge side={side} />
                </span>
              ) : null}
              {row ? <Suspense fallback={null}><TrackerStats row={row} busy={busy} onClear={(condition) => void rule("invoke", conditionCall(row, condition, false))} onSteady={() => void rule("steady", { enemyId: row.enemyId })} /></Suspense> : null}
              {row && open && desk ? (
                <Suspense fallback={null}>
                <GmQuickActions
                  campaignId={campaignId}
                  row={row}
                  current={index === encounter.turnIndex && !encounter.enemyTurns}
                  encounter={encounter}
                  sheets={desk.sheets}
                  variantRules={desk.variantRules}
                  onBoard={desk.onBoard.has(entry.id)}
                  takeOut={takeOut}
                />
                </Suspense>
              ) : null}
            </li>
          );
        })}
      </ol>
      <TakenOutStrip creatures={encounter.takenOut} takeOut={takeOut} />
      {adding ? (
        <div className="reveal flex flex-wrap items-center gap-1">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={ENTRY_NAME_MAX}
            placeholder={t("Captain Vell")}
            className="min-h-9 min-w-0 flex-1 rounded-md border border-stone-700 bg-stone-950 px-2 py-1 text-xs text-stone-200 placeholder:text-stone-600 motion-input"
          />
          <NumberStepper
            value={initiative}
            min={MIN_INITIATIVE}
            max={MAX_INITIATIVE}
            onChange={setInitiative}
            label={t("Initiative")}
            size="sm"
          />
          <button
            type="button"
            disabled={busy || !name.trim()}
            onClick={() => {
              void send({ op: "insert", name: name.trim(), initiative }).then((ok) => {
                if (ok) {
                  setName("");
                  setAdding(false);
                }
              });
            }}
            className="min-h-9 rounded-md border border-amber-700 bg-amber-950/50 px-3 py-1 text-xs text-amber-100 disabled:opacity-40 motion-press"
          >
            {t("Add")}
          </button>
          <button
            type="button"
            onClick={() => setAdding(false)}
            className="min-h-9 rounded-md border border-stone-700 px-3 py-1 text-xs text-stone-400 hover:text-stone-200 motion-press"
          >
            {t("Cancel")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex min-h-9 items-center gap-1 rounded-md border border-stone-700 px-3 py-1 text-xs text-stone-400 hover:text-stone-200 motion-press"
        >
          <Plus className="size-3.5" />
          {t("A slot of your own")}
        </button>
      )}
      <p className="text-[11px] leading-4 text-stone-600">
        {t("Stepping back moves the turn, not the world: hit points and conditions stay where the fight left them.")}
      </p>
      {error ? <p role="alert" className="motion-shake text-[11px] text-red-400">{error}</p> : null}
    </section>
  );
}
