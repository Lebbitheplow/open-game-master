"use client";

import { AiDraftChip } from "@/components/AiDraftChip";
import { EmptyState } from "@/components/EmptyState";
import { cn } from "@/lib/cn";
import { MonsterTile, ui } from "@/lib/ui";
import { crLabel } from "@/lib/bestiary/derive-cr";
import { RatingLine } from "@/app/campaigns/[campaignId]/MonsterFields";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { RowMenu } from "@/app/workshop/kit";
import { ListHead, useListHead } from "@/app/workshop/ListHead";
import { useT, useTp } from "@/lib/locale";
import { VariantTag, VariantTitle } from "@/app/workshop/VariantTitle";
import { groupVariants } from "@/lib/workshop/variants-logic";
import type { Monster } from "@/app/workshop/bestiary/types";
import { useShare } from "@/components/share/useShare";
import { monsterCard } from "@/lib/share/specs-logic";

// The workshop's bestiary list: one full-width row per built monster with
// the numbers a DM scans a stat block for (rating, armour, hit points, how
// many swings, how quick) and whether the rating the block claims is the
// rating the numbers support. Tapping a row hands it to the caller, which
// opens the editor. A variant and delete stay on the row so a roster of
// thirty can be pruned without opening any of them, and in the workshop so
// does Test fight, which plays the creature against a party.
//
// The rating marker is the panel's own RatingLine, fed the readout the
// server derived; nothing here recomputes a challenge rating.

function signed(value: number): string {
  return value >= 0 ? `+${value}` : String(value);
}

const readMonster = (monster: Monster) => ({ name: monster.draft.name, tags: monster.draft.stats.type ? [monster.draft.stats.type] : [] });

export function MonsterRows({
  monsters,
  busy,
  genre,
  onOpen,
  onDuplicate,
  onDelete,
  onTest,
  onExport,
}: {
  monsters: Monster[];
  busy: boolean;
  // The table's setting, so a high-rating monster draws the boss plate.
  genre?: string | null;
  onOpen: (monster: Monster) => void;
  onDuplicate: (monster: Monster) => void;
  onDelete: (monster: Monster) => void;
  // In the workshop, on a host with the fight simulator: test this creature
  // against a party with no prepared fight written for it
  // (src/app/workshop/encounters/TestFightSheet.tsx).
  onTest?: (monster: Monster) => void;
  // "Export for another tool" with this creature ticked.
  onExport?: (monster: Monster) => void;
}) {
  const head = useListHead(monsters, readMonster);
  const groups = groupVariants(head.shown, (monster) => ({ slug: monster.slug, base: monster.origin && !monster.origin.own ? { slug: monster.origin.slug, name: monster.origin.name } : null }));
  const t = useT();
  const tp = useTp();
  const { share, dialog: shareDialog } = useShare();
  // A homebrew creature as a stat block on parchment: what it is, its
  // numbers, and its first traits and attacks.
  const shareMonster = (monster: Monster) => {
    const { stats } = monster.draft;
    share({
      kind: "card",
      label: monster.draft.name,
      spec: monsterCard({
        t,
        monster: {
          name: monster.draft.name,
          size: stats.size,
          type: stats.type,
          alignment: stats.alignment,
          ac: stats.ac,
          maxHp: stats.maxHp,
          speed: stats.speed,
          cr: crLabel(stats.cr),
          abilities: stats.abilities,
          traits: stats.traits,
          attacks: stats.attacks.map((attack) => `${attack.name}. ${signed(attack.toHit)} to hit, ${attack.damage} ${attack.type.split("/").join(" and ")} damage.`),
        },
      }),
      sources: {},
    });
  };
  if (!monsters.length) {
    return (
      <EmptyState
        size="md"
        art="chest"
        title={t("Nothing built yet. A monster made here answers to its name wherever a fight starts.")}
        hint={t("Start from a challenge rating or a rulebook monster. Then add it to a fight in Encounters, or give it a World entry to tie it to your setting; a campaign that brings that prep in gets its own copy.")}
      />
    );
  }
  return (
    <>
    {shareDialog}
    <ListHead head={head} noun={[t("monster"), t("monsters")]} placeholder={t("Find a monster")} />
    <ul className="stagger space-y-2">
      {groups.flatMap((group) => [
        ...(group.title ? [<li key={`of:${group.key}`} className="pt-1"><VariantTitle name={group.title} glyph="system-bestiary" className="mb-0" /></li>] : []),
        ...group.rows.map(({ row: monster, under }) => {
        const { stats } = monster.draft;
        const swings = stats.attacksPerTurn ?? 1;
        // One list for both doors: the kebab on the row and the right-click
        // or long-press menu. Opening stays the row itself.
        const items: ContextMenuItem[] = [
          { id: "open", label: t("Open", { context: "action.open" }), glyph: "system-bestiary", onSelect: () => onOpen(monster) },
          ...(onTest ? [{ id: "test", label: t("Test fight"), glyph: "tab-battle", onSelect: () => onTest(monster) } satisfies ContextMenuItem] : []),
          { id: "share", label: t("Share"), glyph: "system-share", onSelect: () => shareMonster(monster) },
          ...(onExport ? [{ id: "export", label: t("Export for another tool"), glyph: "system-share", onSelect: () => onExport(monster) } satisfies ContextMenuItem] : []),
          { id: "duplicate", label: t("Make a variant"), glyph: "ui-duplicate", disabled: busy, onSelect: () => onDuplicate(monster) },
          { id: "delete", label: t("Delete"), glyph: "ui-delete", tone: "danger", separated: true, onSelect: () => onDelete(monster) },
        ];
        return (
          <ContextMenu
            as="li"
            key={monster.id}
            className={cn(ui.cardHover, "flex items-start gap-3 p-3", (under || group.title) && "ml-4 sm:ml-8")}
            label={monster.draft.name}
            items={items}
          >
            <MonsterTile
              type={stats.type}
              cr={stats.cr}
              genre={genre}
              seed={monster.draft.name}
              slug={monster.slug}
              name={monster.draft.name}
              size="size-12"
            />
            <button
              type="button"
              onClick={() => onOpen(monster)}
              className="min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
            >
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-display tracking-wide text-amber-50">
                  {monster.draft.name}
                </span>
                <span className="rounded-sm border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 font-display text-[10px] tracking-wider text-amber-300">
                  {t("CR {cr}", { cr: crLabel(stats.cr) })}
                </span>
                {monster.aiDrafted ? <AiDraftChip /> : null}
                {under && !group.title ? <VariantTag of={under} /> : null}
                {monster.aiDrafted ? (
                  <span className="rounded-sm border border-sky-400/30 bg-sky-400/10 px-1.5 py-0.5 font-display text-[10px] tracking-wider text-sky-200" data-testid="monster-ai-drafted">
                    {t("AI-drafted")}
                  </span>
                ) : null}
              </div>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-stone-300">
                <span className="inline-flex items-center gap-1">
                  <GameIcon icon={{ kind: "glyph", key: "rest-ac" }} size="size-5" /> {t("AC {ac}", { ac: stats.ac })}
                </span>
                <span className="inline-flex items-center gap-1">
                  <GameIcon icon={{ kind: "glyph", key: "rest-hp" }} size="size-5" /> {t("{hp} hp", { hp: stats.maxHp })}
                </span>
              </p>
              <p className="text-xs text-stone-500">
                {tp("{count} swing a turn · Dex {mod}", "{count} swings a turn · Dex {mod}", { count: swings, mod: signed(stats.dexMod) })}
              </p>
              <div className="mt-1">
                <RatingLine readout={monster.readout} />
              </div>
            </button>
            <RowMenu items={items} label={monster.draft.name} />
          </ContextMenu>
        );
      }),
      ])}
    </ul>
    </>
  );
}
