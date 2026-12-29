"use client";

import { ChevronDown, ChevronRight, Crown, Flag, Shield, Skull, Swords, Wind } from "lucide-react";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { MonsterTile } from "@/lib/ui";
import { HEALTH_COLORS, healthStateLabel } from "@/lib/bestiary/health";
import { useT } from "@/lib/locale";
import { DmInitiativePanel } from "@/app/campaigns/[campaignId]/DmInitiativePanel";
import { offSide, SideBadge } from "@/app/campaigns/[campaignId]/SideBadge";
import { ConditionChip, type FaceLookup } from "@/app/campaigns/[campaignId]/BoardChrome";
import { enemyFace } from "@/lib/enemy-face-logic";
import { enemyStanding } from "@/lib/dm/gm-tracker-logic";
import { TakenOutStrip, TakeOutButton, useTakeOut } from "@/app/campaigns/[campaignId]/TakeOutOfFight";
import { useLeaving } from "@/app/campaigns/[campaignId]/useLeaving";
import { orderFaceLookup } from "@/app/campaigns/[campaignId]/order-faces";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { regeneratingNote } from "@/lib/battlemap/regeneration-notes";

function crLabel(cr: number): string {
  if (cr === 0.125) return "1/8";
  if (cr === 0.25) return "1/4";
  if (cr === 0.5) return "1/2";
  return String(cr);
}

// How long a creature that left the roster takes to fold away (--dur-quick).
const ROW_LEAVES_MS = 200;

const rowKey = (enemy: PublicEncounter["enemies"][number]) => enemy.id;

// Live enemy roster during combat. Deliberately vague: players see health
// states, never numbers; exact HP stays on the server.
export function EncounterPanel({
  campaignId,
  encounter,
  steersStory,
  canEditOrder = false,
  embedded = false,
  genre,
  sheets,
}: {
  campaignId: string;
  encounter: PublicEncounter;
  steersStory: boolean;
  // The DM seat, which is who /dm/initiative answers. A party lead steers the
  // story but does not rearrange the turn order.
  canEditOrder?: boolean;
  embedded?: boolean;
  // The table's setting, so a high-rating enemy draws the genre's boss plate.
  genre?: string | null;
  // The party's sheets, so the order shows the adventurers' faces as well as
  // the monsters'. Without them a player's row falls back to an initial.
  sheets?: CharacterSheet[];
}) {
  const t = useT();
  const [ending, setEnding] = useState(false);
  const [openGroups, setOpenGroups] = useState<string[]>([]);

  // A mob is every enemy from the same stat block. Initiative never rested
  // on enemies one at a time (advanceOrder walks past all of them to the
  // next player), so collapsing four goblins into one line loses nothing and
  // stops a swarm burying the roster. A group of one is just a row.
  const groups = useMemo(() => {
    const byKey = new Map<string, PublicEncounter["enemies"]>();
    for (const enemy of encounter.enemies) {
      const key = enemy.groupKey || enemy.id;
      byKey.set(key, [...(byKey.get(key) ?? []), enemy]);
    }
    return [...byKey.entries()].map(([key, members]) => ({ key, members }));
  }, [encounter.enemies]);
  // Only a removal takes a row off the roster: the dead and the fled stay.
  const leaving = useLeaving(encounter.enemies, rowKey, ROW_LEAVES_MS, encounter.id).filter((entry) => entry.leaving);

  // Whoever steers the story can take out a creature that should not be here.
  // The GM's tracker below has it in each row's quick actions, so the roster
  // offers it there only for one with no row in the order: a mount its rider
  // steers, or anybody before initiative is in.
  const takeOut = useTakeOut(campaignId);
  const inOrder = useMemo(() => new Set(encounter.orderReady ? encounter.order.map((entry) => entry.id) : []), [encounter.orderReady, encounter.order]);
  const offersTakeOut = (enemyId: string) => steersStory && takeOut.offered && !(canEditOrder && inOrder.has(enemyId));

  // Faces for the order (order-faces.ts), shared with the TV's ribbon.
  const faceOf = useMemo<FaceLookup>(() => orderFaceLookup(sheets, encounter.enemies, genre), [sheets, encounter.enemies, genre]);

  async function forceEnd() {
    if (!await appConfirm(t("End this encounter without a resolution? No XP is awarded."))) {
      return;
    }
    setEnding(true);
    try {
      await fetch(`/api/campaigns/${campaignId}/encounter`, { method: "DELETE" });
    } finally {
      setEnding(false);
    }
  }

  // The DM's seat ends a fight the way the engine does (end_encounter): XP,
  // the after-the-fight card, the music, the ammunition back. The abort
  // above is a party lead's way out of a wedged fight; a person running the
  // table reached for this button and got no XP and the combat music still
  // playing. The abort stays offered when the engine will not end it.
  async function endFight() {
    if (!await appConfirm(t("End the fight now? XP is awarded and the board clears; it cannot be reopened."), { title: t("End the fight"), actionLabel: t("End it") })) {
      return;
    }
    setEnding(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/dm/invoke`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "end_encounter", args: {} }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { error?: string };
        if (await appConfirm(`${body.error ?? t("The engine would not end the fight.")} ${t("Force-end it without XP instead?")}`, { actionLabel: t("Force-end") })) {
          await fetch(`/api/campaigns/${campaignId}/encounter`, { method: "DELETE" });
        }
      }
    } finally {
      setEnding(false);
    }
  }

  return (
    <section
      className={cn(
        "rounded-lg border border-red-900/50 bg-red-950/10",
        embedded ? "p-3" : "p-4",
      )}
    >
      <header className="mb-2 flex flex-wrap items-center justify-between gap-x-2">
        <h2 className="flex items-center gap-1.5 text-sm font-semibold text-red-300">
          <Swords className="size-4" />
          {t("Combat")}
          {encounter.orderReady ? ` · ${t("Round {n}", { n: encounter.round })}` : ` · ${t("Rolling initiative")}`}
          {encounter.lair ? (
            <span className={cn("ml-1.5 text-[10px] uppercase tracking-wide", encounter.lair.usedThisRound ? "text-stone-600" : "text-violet-300")}>
              {encounter.lair.usedThisRound ? t("lair acted") : t("lair awake")}
            </span>
          ) : null}
        </h2>
        {steersStory ? (
          <button
            type="button"
            onClick={canEditOrder ? endFight : forceEnd}
            disabled={ending}
            className="whitespace-nowrap text-xs text-stone-500 hover:text-red-300 disabled:opacity-50 motion-press"
            title={canEditOrder ? t("End the fight: XP and the after-the-fight card") : t("Force-end the encounter (lead only)")}
          >
            {t("End encounter")}
          </button>
        ) : null}
      </header>
      <ul className="space-y-1.5">
        {groups.flatMap((group) => {
          // On their feet, not merely alive: one knocked out is neither.
          const standing = group.members.filter(enemyStanding);
          // One of a kind, or a mob the DM has opened up: show the members.
          if (group.members.length === 1 || openGroups.includes(group.key)) {
            const header =
              group.members.length === 1
                ? []
                : [
                    <li key={`${group.key}-header`}>
                      <button
                        type="button"
                        onClick={() =>
                          setOpenGroups((current) =>
                            current.filter((key) => key !== group.key),
                          )
                        }
                        className="flex w-full items-center gap-1 text-xs text-stone-500 hover:text-stone-300"
                      >
                        <ChevronDown className="size-3.5" />
                        {group.members[0].name.replace(/\s+\d+$/, "")} ·{" "}
                        {t("{standing} of {total} standing", { standing: standing.length, total: group.members.length })}
                      </button>
                    </li>,
                  ];
            return [...header, ...group.members.map((enemy) => renderEnemy(enemy))];
          }
          return [
            <li key={group.key}>
              <button
                type="button"
                onClick={() => setOpenGroups((current) => [...current, group.key])}
                className={cn(
                  "flex w-full items-center justify-between rounded-md border border-stone-800 bg-stone-950/60 px-2.5 py-1.5 text-left",
                  !standing.length && "opacity-60",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5 text-sm text-stone-200">
                  <ChevronRight className="size-3.5 shrink-0 text-stone-500" />
                  <MonsterTile
                    type={group.members[0].type}
                    cr={group.members[0].cr}
                    genre={genre}
                    seed={group.members[0].name}
                    slug={group.members[0].slug}
                    name={group.members[0].name}
                    art={enemyFace(group.members[0], genre)}
                    size="size-6"
                    className={cn("rounded-full", !standing.length && "grayscale")}
                  />
                  <span className="truncate">
                    {group.members[0].name.replace(/\s+\d+$/, "")} x{group.members.length}
                  </span>
                  <span className="shrink-0 rounded border border-stone-700 px-1 text-[10px] text-stone-500">
                    {t("CR {cr}", { cr: crLabel(group.members[0].cr) })}
                  </span>
                  {/* A folded mob whose leader the viewer may see keeps the mark. */}
                  {standing.some((member) => member.leader) ? (
                    <Flag className="size-3 shrink-0 text-amber-300" aria-label={t("Leader")} data-enemy-leader="group" />
                  ) : null}
                </span>
                <span className="ml-2 shrink-0 text-[10px] text-stone-500">
                  {t("{standing} standing", { standing: standing.length })}
                </span>
              </button>
            </li>,
          ];
        })}
        {leaving.map(({ row: enemy, key }) => (
          <li key={`gone-${key}`} aria-hidden="true" data-leaving="" className="reveal-height">
            <div>
              <p className="truncate rounded-md border border-stone-800 px-2.5 py-3 text-sm text-stone-500">{enemy.name}</p>
            </div>
          </li>
        ))}
      </ul>
      {/* The GM's tracker keeps its own list of them, with its own way back. */}
      {steersStory ? <TakenOutStrip className="mt-2" creatures={canEditOrder ? undefined : encounter.takenOut} takeOut={takeOut} /> : null}
      {canEditOrder ? (
        <DmInitiativePanel campaignId={campaignId} encounter={encounter} faceOf={faceOf} />
      ) : null}
    </section>
  );

  function renderEnemy(enemy: PublicEncounter["enemies"][number]) {
          const out = enemy.status !== "alive";
          return (
            <li
              key={enemy.id}
              data-enemy-row={enemy.id}
              className={cn(
                "animate-fade-up rounded-md border border-stone-800 bg-stone-950/60 px-2 py-1.5 transition-[color,background-color,border-color,opacity] duration-[260ms] ease-settle hover:border-stone-700",
                out && "opacity-60",
              )}
            >
              {/* The name keeps room for itself, and the chips wrap under it
                  in a narrow panel: they used to squeeze it to one letter. */}
              <div className="flex flex-wrap items-center justify-between gap-y-1">
                <span
                  className={cn(
                    "flex min-w-[9rem] flex-1 items-center gap-1.5 text-sm text-stone-200",
                    out && "line-through decoration-stone-500",
                  )}
                >
                  <MonsterTile
                    type={enemy.type}
                    cr={enemy.cr}
                    genre={genre}
                    seed={enemy.name}
                    slug={enemy.slug}
                    name={enemy.name}
                    // The face every other screen draws of this enemy: this
                    // row drew its stat block's plate whatever its race, its
                    // Cast portrait or a reveal said (enemy-face-logic.ts).
                    art={enemyFace(enemy, genre)}
                    size="size-8"
                    className={cn("rounded-full", out && "grayscale")}
                  />
                  {enemy.status === "dead" ? (
                    <Skull className="size-3.5 shrink-0 text-stone-500" />
                  ) : enemy.status === "fled" ? (
                    <Wind className="size-3.5 shrink-0 text-stone-500" />
                  ) : null}
                  <span className="truncate">{enemy.name}</span>
                  <span className="shrink-0 rounded border border-stone-700 px-1 text-[10px] text-stone-500">
                    {t("CR {cr}", { cr: crLabel(enemy.cr) })}
                  </span>
                </span>
                <span
                  className={cn(
                    // The health word changes tone the way the ring on the board does.
                    "ml-2 shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium capitalize transition-colors duration-[420ms] ease-snap",
                    HEALTH_COLORS[enemy.status === "fled" || enemy.knockedOut ? "dead" : enemy.health],
                  )}
                  title={
                    enemy.knockedOut
                      ? t("Alive at 0 hit points after a blow meant to knock it out: out of the fight, not dying.")
                      : enemy.regenerating
                        ? regeneratingNote(t, enemy.regenerating.stopped)
                        : undefined
                  }
                >
                  {/* A nonlethal blow leaves it alive at 0 (src/lib/dm/knockout.ts);
                      a troll lies at 0 until its turn (src/lib/dm/regeneration.ts). */}
                  {enemy.status === "fled"
                    ? t("fled")
                    : enemy.knockedOut
                      ? t("knocked out", { context: "table.hand.target.knockedOut" })
                      : enemy.regenerating
                        ? enemy.regenerating.stopped
                          ? t("down, burning")
                          : t("down, regenerating")
                        : healthStateLabel(t, enemy.health)}
                </span>
                {enemy.regenerating ? (
                  <span
                    key={enemy.regenerating.stopped ? "stopped" : "rising"}
                    title={regeneratingNote(t, enemy.regenerating.stopped)}
                    className={cn(
                      "motion-pop ml-1.5 shrink-0 rounded-full border px-2 py-0.5 text-[10px]",
                      enemy.regenerating.stopped
                        ? "border-ember-500/50 bg-ember-500/10 text-ember-300"
                        : "border-emerald-700/50 bg-emerald-950/30 text-emerald-200",
                    )}
                  >
                    {enemy.regenerating.stopped ? t("dies at its turn") : t("regenerates at its turn")}
                  </span>
                ) : null}
                {/* The block switched (src/lib/bestiary/phase-logic.ts): keyed by
                    the phase so each change pops in afresh. */}
                {enemy.phase && enemy.status === "alive" ? (
                  <span
                    key={`phase-${enemy.phase}`}
                    data-enemy-phase={enemy.phase}
                    title={t("Its stat block has changed: {phase}", { phase: enemy.phase })}
                    className="motion-pop ml-1.5 max-w-[9rem] shrink truncate rounded-full border border-violet-500/50 bg-violet-950/30 px-2 py-0.5 text-[10px] text-violet-200"
                  >
                    {enemy.phase}
                  </span>
                ) : null}
                {/* It leads this side (encounter-view.ts): for the party once they know,
                    for the seat running the fight always, dashed while they do not. */}
                {enemy.leader && enemy.status === "alive" ? (
                  <span
                    data-enemy-leader={enemy.leaderUnfound ? "unfound" : "known"}
                    title={enemy.leaderUnfound ? t("It leads this side. The party has not found that out: no player's screen marks it.") : t("It leads this side.")}
                    className={cn(
                      "motion-pop ml-1.5 inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px]",
                      enemy.leaderUnfound ? "border-dashed border-stone-600 text-stone-400" : "border-amber-500/50 bg-amber-950/30 text-amber-200",
                    )}
                  >
                    <Flag className="size-3" aria-hidden="true" />
                    {enemy.leaderUnfound ? t("Leader, unfound") : t("Leader")}
                  </span>
                ) : null}
                {/* DM only: publicEncounter attaches these for the seat that
                    is allowed them, so their presence is the permission. */}
                {enemy.currentHp !== undefined && enemy.status === "alive" ? (
                  <span className="ml-1.5 shrink-0 rounded-full border border-amber-900/60 bg-amber-950/30 px-2 py-0.5 font-mono text-[10px] text-amber-200/90">
                    {enemy.currentHp}/{enemy.maxHp}{enemy.ac !== undefined ? ` ${t("AC {ac}", { ac: enemy.ac })}` : ""}
                  </span>
                ) : null}
                {offersTakeOut(enemy.id) ? (
                  <TakeOutButton creature={enemy} takeOut={takeOut} className="-my-1 ml-1 text-stone-500 hover:text-ember-300" />
                ) : null}
              </div>
              {/* A creature the party dominates (issue 503, SideBadge.tsx). */}
              <SideBadge side={offSide(encounter, enemy.id, "enemy")} className="mt-1" />
              {enemy.legendary ? (
                <div className="mt-1 flex items-center gap-1" title={t("Legendary actions this round and resistances this fight")}>
                  {Array.from({ length: enemy.legendary.actionsMax }, (_, index) => (
                    <Crown
                      key={`a${index}`}
                      className={cn("size-3", index < enemy.legendary!.actions ? "text-violet-300" : "text-stone-700")}
                    />
                  ))}
                  {Array.from({ length: enemy.legendary.resistancesMax }, (_, index) => (
                    <Shield
                      key={`r${index}`}
                      className={cn("size-3", index < enemy.legendary!.resistances ? "text-amber-300" : "text-stone-700")}
                    />
                  ))}
                </div>
              ) : null}
              {enemy.conditions?.length ? (
                <div className="mt-1 flex flex-wrap gap-1">
                  {enemy.conditions.map((condition) => (
                    <ConditionChip
                      key={condition}
                      label={condition}
                      rounds={enemy.conditionRounds?.[condition]}
                      note={enemy.conditionNotes?.[condition]}
                    />
                  ))}
                </div>
              ) : null}
            </li>
          );
  }
}
