"use client";

import { useState } from "react";
import { spellPoolKeyFor } from "@/lib/classes";
import { spellSlotsFor } from "@/lib/srd";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { spellLevelOf } from "@/lib/srd/spell-lists";
import {
  casterViewsOf,
  grantedSpellsOf,
  heldSpells,
  maxSpellLevelOf,
  preparedCount,
  spellCapWithGrantsOf,
  countingScores,
  spellbookOf,
  widerListOf,
  type CasterView,
} from "@/lib/srd/spell-prep";
import { SpellBook, type SpellTile } from "./SpellBook";
import { MaterialNote } from "./MaterialNote";
import { useLocale, useT } from "@/lib/locale";
import { useSpellLookups, useWiderSpellPool, type PoolSpell } from "./useSpellPool";
import { textKey } from "@/lib/language/text-logic";
import { revisedOnlySpellProblem } from "@/lib/content/edition";
import { contentName } from "@/lib/content/names";
import { ritualBookShown } from "@/lib/srd/ritual-book";
import { speciesSpellsShown, type SpeciesSpellSheet } from "@/lib/srd/species-spell-view";

// A character's spells as a spell book, one per caster class. The owner of a
// prepared caster can change what is prepared right here: unpreparing takes
// effect at once, a new pick waits for the next long rest
// (src/lib/srd/spell-prep.ts, POST /sheet/spells). Everyone else reads it.

const titleCase = (value: string) =>
  value.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

export function SheetSpells({
  sheet,
  editable = false,
}: {
  sheet: Pick<CharacterSheet, "class" | "level" | "subclass" | "classes" | "abilities" | "spellcasting"> & {
    id?: string;
    campaignId?: string;
    // The species and what it gave (issue #833): its spells get a book of
    // their own, a character with no Spellcasting included.
    race?: string;
    // Who they are and what they carry, for what a spell's material takes.
    name?: string;
    equipment?: CharacterSheet["equipment"];
    features?: CharacterSheet["features"];
    resources?: CharacterSheet["resources"];
    racialChoices?: { variant?: string } | null;
    feats?: string[];
    featChoices?: CharacterSheet["featChoices"];
  };
  // The owner, in a campaign: may change prepared spells.
  editable?: boolean;
}) {
  const t = useT();
  // A character whose class casts nothing may still hold a feat's spells
  // (Fey Touched's misty step, Ritual Caster's book, src/lib/srd/feat-spells.ts):
  // one book, read as spells known, with no slots to prepare from.
  const classCasts = (view: CasterView) => Object.keys(spellSlotsFor(view.classId, 20, view.subclass, view.progression)).length > 0;
  let views = casterViewsOf(sheet).map((view) =>
    classCasts(view)
      ? view
      : { ...view, classId: "feats", style: "known" as const, known: [...view.known, ...view.prepared], prepared: [], pending: [] },
  );
  const casting = sheet.spellcasting;
  // A ritual book (issue #1769) is drawn as its own, below: a fighter with
  // Ritual Caster alone has no other.
  const book = ritualBookShown(sheet);
  if (!views.length && casting && (casting.known.length || casting.cantrips.length || casting.prepared.length)) {
    views = [
      {
        classId: "feats",
        ability: casting.ability,
        level: sheet.level,
        subclass: "",
        style: "known",
        known: [...casting.known, ...casting.prepared],
        prepared: [],
        cantrips: casting.cantrips,
        pending: [],
        spellbook: [],
      },
    ];
  }
  views = views.filter((view) => view.classId !== "feats" || view.known.length || view.cantrips.length);
  const species = sheet.race ? speciesSpellsShown(sheet as SpeciesSpellSheet, t) : [];
  if (!views.length && !species.length && !book) {
    return null;
  }
  return (
    <div className="space-y-4">
      {views.map((view) => (
        <CasterBook
          key={view.classId}
          view={view}
          sheet={sheet}
          editable={editable && Boolean(sheet.campaignId)}
          showClass={views.length > 1 || species.length > 0 || Boolean(book)}
        />
      ))}
      {book ? <RitualBook book={book} /> : null}
      {species.length ? <SpeciesBook entries={species} titled={views.length > 0} /> : null}
    </div>
  );
}

// The rituals of the Ritual Caster feat's book or a warlock's Book of Shadows
// (src/lib/srd/ritual-book.ts): apart from the cantrips and the spells known,
// which they never count against.
function RitualBook({ book }: { book: NonNullable<ReturnType<typeof ritualBookShown>> }) {
  const t = useT();
  const locale = useLocale();
  const lookups = useSpellLookups(book.rituals);
  const tiles: SpellTile[] = book.rituals.map((name) => {
    const row = lookups.get(textKey(name));
    return { name, level: row?.level ?? spellLevelOf(name), state: "inBook", data: row?.data, slug: row?.slug, homebrew: row?.source === "homebrew" };
  });
  return (
    <div data-ritual-book={book.rituals.length} className="reveal">
      <p className="eyebrow mb-1.5 text-[10px] text-amber-400/80">{t("Ritual book")}</p>
      <SpellBook
        tiles={tiles}
        maxLevel={Math.max(1, ...tiles.map((tile) => tile.level ?? 1))}
        counters={[{ label: book.sources.map((source) => contentName("feats", source, locale)).join(", ") || t("Ritual book"), value: book.rituals.length }]}
        canToggle={() => false}
        stateWords={{ inBook: t("Ritual only") }}
        searchLabel={t("Find a ritual")}
        emptyText={t("No ritual written yet.")}
        footer={
          <p className="mt-2 text-[11px] text-stone-500">
            {book.sources.length ? t("Cast these as rituals only: ten minutes longer, with no spell slot. They do not count against the spells you know, and a ritual found on the road can be copied in for 50 gp and 2 hours a level.") : t("Nothing on this sheet lets you cast from this book now.")}
          </p>
        }
      />
    </div>
  );
}

// The spells the species gives (src/lib/srd/species-spell-view.ts): known
// for good, never prepared or swapped, each tile saying what it costs.
function SpeciesBook({ entries, titled }: { entries: ReturnType<typeof speciesSpellsShown>; titled: boolean }) {
  const t = useT();
  const tiles: SpellTile[] = entries.map((entry) => ({ name: entry.name, level: entry.level, state: "granted", note: entry.note }));
  return (
    <div data-species-spell-book>
      {titled ? <p className="eyebrow mb-1.5 text-[10px] text-amber-400/80">{t("From the species")}</p> : null}
      <SpellBook
        tiles={tiles}
        maxLevel={Math.max(0, ...entries.map((entry) => entry.level))}
        counters={[{ label: t("From the species"), value: entries.length }]}
        canToggle={() => false}
        footer={
          <p className="mt-2 text-[11px] text-stone-500">
            {t("Known by nature, with no spell slot unless the tile says one casts it too. Cast them like any spell.")}
          </p>
        }
      />
    </div>
  );
}

function CasterBook({
  view,
  sheet,
  editable,
  showClass,
}: {
  view: CasterView;
  sheet: Parameters<typeof SheetSpells>[0]["sheet"];
  editable: boolean;
  showClass: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "note" | "error"; text: string } | null>(null);
  // The spell just prepared, for what its material takes (MaterialNote).
  const [chosen, setChosen] = useState<SpellTile | null>(null);
  const maxLevel = maxSpellLevelOf(view);
  const canPrepare = editable && view.style !== "known";
  // The whole class list is only needed while a prepared caster edits.
  // The list the server's prepare route checks (spell-prep.ts
  // spellOnCasterList, issue #833): a workshop class's own list and the
  // homebrew tagged with it, and what the subclass adds (a patron's or a
  // workshop subclass's expanded spells), which the book used to leave out.
  const { pool, loading } = useWiderSpellPool(
    spellPoolKeyFor(view.classId),
    maxLevel,
    editing && view.style === "prepared",
    widerListOf(view),
  );

  // Pack and homebrew spells the checklist does not know get their level
  // from the pack, so none lands under a blank tab.
  const lookups = useSpellLookups([
    ...view.cantrips,
    ...view.known,
    ...view.prepared,
    ...view.pending,
    ...view.spellbook,
  ]);
  // The spells a feature teaches count on top (spell-prep.ts spellCapWithGrantsOf).
  // Counted from the scores worn items set (spell-prep.ts countingScores).
  const cap = spellCapWithGrantsOf(view, countingScores(sheet));
  // With every slot taken (the ones waiting for a long rest count), the
  // server refuses another; the tiles say so before a tap does (issue 66).
  const full = editing && view.style !== "known" && cap !== null && preparedCount(view) >= cap.count;
  const tiles = buildTiles(view, [...lookups.values(), ...(editing ? pool : [])], editing).map((tile) =>
    full && (tile.state === "available" || tile.state === "inBook") && tile.level !== 0
      ? { ...tile, blocked: t("Prepared list full") }
      : tile,
  );
  // A 2024-only spell an older sheet still lists: it is not cast here, and
  // the character's next edit asks for a 2014 one in its place.
  const revised = [
    ...new Set(
      [
        ...view.cantrips.map((name) => revisedOnlySpellProblem(name, "cantrip")),
        ...[...heldSpells(view), ...view.pending, ...spellbookOf(view)].map((name) => revisedOnlySpellProblem(name)),
      ].filter((problem): problem is string => problem !== null),
    ),
  ];
  const counters = [
    ...(view.cantrips.length ? [{ label: t("Cantrips", { context: "sheet.spells.cantrips" }), value: view.cantrips.length }] : []),
    view.style === "known"
      ? { label: t("Known", { context: "sheet.spells.known" }), value: heldSpells(view).filter((name) => !isGranted(view, name)).length, max: cap?.count }
      : {
          label: t("Prepared"),
          value: preparedCount(view),
          max: cap?.count,
          extra: view.pending.length ? t("({count} at long rest)", { count: view.pending.length }) : undefined,
        },
    ...(view.style === "spellbook" ? [{ label: t("Spellbook"), value: spellbookOf(view).length }] : []),
  ];

  async function toggle(tile: SpellTile) {
    const action =
      tile.state === "pending" ? "cancel" : tile.state === "ready" ? "unprepare" : "prepare";
    setBusy(true);
    setMessage(null);
    setChosen(null);
    try {
      const response = await fetch(`/api/campaigns/${sheet.campaignId}/sheet/spells`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, spell: tile.name, classId: view.classId, sheetId: sheet.id }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; note?: string };
      setChosen(response.ok && action === "prepare" ? tile : null);
      setMessage(
        response.ok
          ? { tone: "note", text: data.note ?? t("Done.", { context: "sheet.spells.done" }) }
          : {
              tone: "error",
              // A 404 means the server answering does not have this action
              // (an older build, or a portal host not yet updated).
              text:
                data.error ??
                (response.status === 404
                  ? t("The server does not know how to change prepared spells yet (HTTP 404). Restart or update the server this table runs on.")
                  : t("Could not change that spell (HTTP {status}).", { status: response.status })),
            },
      );
    } catch {
      setMessage({ tone: "error", text: t("Could not reach the server.", { context: "sheet.unreachable" }) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      {showClass ? (
        <p className="eyebrow mb-1.5 text-[10px] text-amber-400/80">{contentName("classes", titleCase(view.classId), locale)}</p>
      ) : null}
      <SpellBook
        tiles={tiles}
        maxLevel={maxLevel}
        counters={counters}
        busy={busy}
        onTile={editing ? toggle : undefined}
        canToggle={(tile) => tile.state !== "granted" && tile.level !== 0}
        emptyText={editing ? (loading ? t("Loading the class list...") : t("Nothing to prepare at this level.")) : t("Nothing prepared at this level.")}
        header={
          canPrepare ? (
            <button
              type="button"
              onClick={() => {
                setEditing((current) => !current);
                setMessage(null);
              }}
              className={
                editing
                  ? "ml-auto rounded-full bg-amber-300 px-3 py-0.5 text-xs font-medium text-stone-950 hover:bg-amber-200"
                  : "ml-auto rounded-full border border-amber-500/50 px-3 py-0.5 text-xs text-amber-200 hover:bg-amber-400/10"
              }
            >
              {editing ? t("Done", { context: "sheet.spells.doneButton" }) : view.style === "spellbook" ? t("Prepare from spellbook") : t("Change prepared spells")}
            </button>
          ) : null
        }
        footer={
          <>
            {editing ? (
              <p className="mt-2 text-[11px] text-stone-500">{t("Tap a spell to prepare it: it becomes ready after your next long rest. Tapping a ready spell unprepares it at once. Cantrips and subclass spells never change.")}</p>
            ) : view.style === "known" && editable ? (
              <p className="mt-2 text-[11px] text-stone-500">{t("You know these spells and always have them ready. You can swap one when you level up.")}</p>
            ) : null}
            {revised.length ? (
              <p role="note" className="mt-2 text-[11px] text-amber-200/90">
                {t("{problems} The character's next edit asks for it.", { problems: revised.join(" ") })}
              </p>
            ) : null}
            {message ? (
              <p
                role={message.tone === "error" ? "alert" : "status"}
                className={message.tone === "error" ? "mt-2 text-xs text-red-300" : "mt-2 text-xs text-sky-300"}
              >
                {message.text}
              </p>
            ) : null}
            {editing && chosen && sheet.name && sheet.equipment ? <MaterialNote hero={{ ...sheet, name: sheet.name, equipment: sheet.equipment }} spells={[chosen]} /> : null}
          </>
        }
      />
    </div>
  );
}

function isGranted(view: CasterView, name: string) {
  return grantedSpellsOf(view).some((entry) => textKey(entry) === textKey(name));
}

// Tiles for one caster: what is ready, what waits, and while editing what
// could be prepared (the class list, or a wizard's book).
// `pool` is every pack row at hand: the class list while editing, plus the
// looked-up rows for this caster's own pack spells (already taken, so they
// never turn into "available" tiles).
function buildTiles(view: CasterView, pool: PoolSpell[], editing: boolean): SpellTile[] {
  const levels = new Map(pool.map((spell) => [textKey(spell.name), spell]));
  const tile = (name: string, state: SpellTile["state"]): SpellTile => {
    const row = levels.get(textKey(name));
    return {
      name,
      level: row?.level ?? spellLevelOf(name),
      state,
      data: row?.data,
      slug: row?.slug,
      homebrew: row?.source === "homebrew",
    };
  };
  const granted = grantedSpellsOf(view);
  const taken = new Set<string>();
  // First state wins: a name an older sheet wrote in two lists is one tile.
  const tiles: SpellTile[] = [
    ...view.cantrips.map((name) => ({ ...tile(name, "ready"), level: 0 })),
    ...granted.map((name) => tile(name, "granted")),
    ...heldSpells(view).map((name) => tile(name, "ready")),
    ...view.pending.map((name) => tile(name, "pending")),
  ].filter((entry) => {
    const key = textKey(entry.name);
    if (taken.has(key)) {
      return false;
    }
    taken.add(key);
    return true;
  });
  if (view.style === "spellbook") {
    // The book is always worth seeing: it is what the wizard owns.
    tiles.push(
      ...spellbookOf(view)
        .filter((name) => !taken.has(textKey(name)))
        .map((name) => tile(name, "inBook")),
    );
  } else if (editing && view.style === "prepared") {
    tiles.push(
      ...pool
        .filter((spell) => spell.level > 0 && !taken.has(textKey(spell.name)))
        .map((spell) => tile(spell.name, "available")),
    );
  }
  return tiles;
}
