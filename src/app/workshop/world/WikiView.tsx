"use client";

import { FolderOpen, FolderPlus, Plus, Search, Trash2, Wand2, X } from "lucide-react";
import { useDeferredValue, useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { useTourPrepare } from "@/lib/tours/prepare";
import { KitButton, PanelError } from "@/app/campaigns/[campaignId]/PanelKit";
import { LORE_CATEGORY_LABELS, SHELF_LABELS, newId } from "@/lib/worldforge/model";
import { folderAndBelow, folderTree, removeFolder } from "@/lib/worldforge/tree";
import type { WorldApi, WorldState } from "./useWorld";
import { EntityPage } from "./EntityPage";
import type { CodexAsk } from "./table-place";
import { tint, typeName, typeOf } from "./world-ui";
import { EntryList } from "./EntryList";
import { searchEntries, searchIndex } from "@/lib/worldforge/search";
import type { OpenSystem } from "./WorldForgePanel";
import type { OpenPrep } from "./PlaceBattleMaps";
import { CreateButton } from "@/app/workshop/[workshopId]/CreateChooser";
import { textKey } from "@/lib/language/text-logic";
import { useT } from "@/lib/locale";

// The wiki: every entry of the world, which is every Cast member, place,
// faction and lore entry of the workshop, filtered by type and folder and
// found by name, alias or tag, or by a word in its texts or a value in its
// fields (src/lib/worldforge/search.ts, audit WF-24), beside the one that is
// open. The list draws only the rows in view in a big world (EntryList.tsx).

export function WikiView({
  api,
  world,
  focus,
  onFocus,
  onOpenSystem,
  onOpenPrep,
  onCreate,
  onDraftWorld,
  atTable = false,
  canWrite,
  canPaint,
  campaignId,
  canShowHandouts = false,
  livingKey = 0,
  onOpenCodex,
}: {
  api: WorldApi;
  world: WorldState;
  focus: string | null;
  onFocus: (ref: string | null) => void;
  // The workshop's way to a record's own tool; absent at the play table,
  // which has no workshop tools to open.
  onOpenSystem?: OpenSystem;
  onOpenPrep?: OpenPrep;
  onCreate?: () => void;
  // "Draft a world from this idea" (OutlineView.tsx), offered in the empty
  // world when there is a text model to draft with.
  onDraftWorld?: () => void;
  // The play table's World tab: the campaign's world, with no files to open.
  atTable?: boolean;
  // Whoever may put a handout in front of the players at this table.
  canShowHandouts?: boolean;
  // At a table: see WorldForgePanel.
  livingKey?: number;
  onOpenCodex?: (ask: CodexAsk) => void;
  // Whether there is a text model to draft with and an image backend to
  // paint with (src/lib/use-capabilities.ts).
  canWrite: boolean;
  canPaint: boolean;
  campaignId: string;
}) {
  const { doc, entities } = world;
  const t = useT();
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [folder, setFolder] = useState("");
  const [making, setMaking] = useState(false);
  const [newType, setNewType] = useState(doc.types[0]?.id ?? "");
  const [newName, setNewName] = useState("");
  const [folderName, setFolderName] = useState<string | null>(null);
  // The search box's Down arrow, asking the list to take the focus.
  const [toList, setToList] = useState(0);

  // The tour's "new entry" step. The Create chooser names a shelf
  // ("open-world-entry:location"), and the form starts on its first type.
  useTourPrepare((name) => {
    const [asked, shelf] = name.split(":");
    if (asked !== "open-world-entry") return;
    const type = shelf ? doc.types.find((entry) => entry.shelf === shelf) : undefined;
    if (type) setNewType(type.id);
    setMaking(true);
    return true;
  });

  // The search reads keys built once per world, and only once someone
  // searches; typing stays ahead of the list (useDeferredValue).
  const asked = useDeferredValue(query);
  const searching = Boolean(textKey(asked));
  const index = useMemo(() => (searching ? searchIndex(doc, entities) : null), [doc, entities, searching]);
  const hits = useMemo(() => (index ? searchEntries(index, asked) : null), [index, asked]);
  const excerpts = useMemo(() => new Map((hits ?? []).map((hit) => [hit.ref, hit.excerpt])), [hits]);
  const byRef = useMemo(() => new Map(entities.map((entity) => [entity.ref, entity])), [entities]);
  const shown = useMemo(() => {
    const inFolder = folder === "" ? null : folder === "__none" ? new Set([""]) : folderAndBelow(doc.folders, folder);
    const pool = hits ? hits.map((hit) => byRef.get(hit.ref)).filter((entity): entity is (typeof entities)[number] => entity !== undefined) : entities;
    return pool.filter((entity) => (!typeFilter || typeOf(doc, entity).id === typeFilter) && (!inFolder || inFolder.has(entity.entry.folderId)));
  }, [byRef, doc, entities, folder, hits, typeFilter]);
  const typeCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entity of entities) counts.set(typeOf(doc, entity).id, (counts.get(typeOf(doc, entity).id) ?? 0) + 1);
    return counts;
  }, [doc, entities]);
  const open = entities.find((entity) => entity.ref === focus) ?? null;
  const chosenType = doc.types.find((type) => type.id === newType) ?? doc.types[0];

  async function make() {
    const made = await api.create({ typeId: chosenType.id, name: newName.trim(), folderId: folder && folder !== "__none" ? folder : "" });
    if (made) {
      setMaking(false);
      setNewName("");
      onFocus(made.ref);
    }
  }

  async function addFolder() {
    const name = (folderName ?? "").trim();
    if (!name) return;
    await api.patch({ folders: [...doc.folders, { id: newId("cat"), name, parentId: folder && folder !== "__none" ? folder : "" }] });
    setFolderName(null);
  }

  async function dropFolder(id: string) {
    const target = doc.folders.find((entry) => entry.id === id);
    if (!target || !(await appConfirm(t("Its entries and folders move up a level; nothing in it is deleted."), { title: t("Remove the folder {name}?", { name: target.name }), actionLabel: t("Remove", { context: "action.remove" }) }))) return;
    const { folders, heir } = removeFolder(doc.folders, id);
    await api.patch({ folders, moveFolder: { from: id, to: heir } });
    if (folder === id) setFolder("");
  }

  return (
    <div className="grid gap-4 @2xl:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className={cn("flex min-w-0 flex-col gap-2", open && "hidden @2xl:flex")} aria-label={t("Entries")}>
        <KitButton tone="primary" onClick={() => setMaking((value) => !value)} data-tour="world-new-entry">
          <Plus className="size-3.5" /> {t("New entry", { context: "workshop.lore.newEntry" })}
        </KitButton>
        {making ? (
          <form
            className="panel motion-pop flex flex-col gap-2 rounded-lg p-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              if (newName.trim()) void make();
            }}
          >
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={t("Type name")}>
              {doc.types.map((type) => (
                <button key={type.id} type="button" role="radio" aria-checked={newType === type.id} onClick={() => setNewType(type.id)} className={cn("rounded-md border px-1.5 py-0.5 text-[11px] motion-press pointer-coarse:min-h-10 pointer-coarse:min-w-10", newType === type.id ? "text-stone-950" : "text-stone-300")} style={newType === type.id ? { background: type.color, borderColor: type.color } : { borderColor: tint(type.color, 0.4) }}>
                  {typeName(t, type)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-stone-500">{t("Lands in {shelf}{category}.", { shelf: t(SHELF_LABELS[chosenType.shelf]), category: chosenType.shelf === "lore" ? ` (${t(LORE_CATEGORY_LABELS[chosenType.loreCategory])})` : "" })}</p>
            {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the form opens because the author just pressed New entry */}
            <input className={cn(ui.input, "pk-tap text-sm")} placeholder={t("A {type}'s name", { type: typeName(t, chosenType).toLowerCase() })} aria-label={t("Name")} maxLength={80} value={newName} onChange={(event) => setNewName(event.target.value)} autoFocus />
            {api.error ? <PanelError>{api.error}</PanelError> : null}
            <div className="flex justify-end gap-1.5">
              <KitButton tone="small" onClick={() => setMaking(false)}>
                <X className="size-3.5" /> {t("Cancel")}
              </KitButton>
              <KitButton tone="primary" type="submit" busy={api.saving} disabled={!newName.trim() || api.saving}>
                {t("Make it")}
              </KitButton>
            </div>
          </form>
        ) : null}

        <label className="relative block">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-stone-500" />
          <input
            className={cn(ui.input, "pk-tap pl-8 text-xs")}
            placeholder={t("Find by name, a word or a field")}
            aria-label={t("Find an entry")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowDown") return;
              event.preventDefault();
              setToList((count) => count + 1);
            }}
          />
        </label>

        <div className="flex flex-wrap gap-1" role="group" aria-label={t("Types")}>
          <button type="button" onClick={() => setTypeFilter("")} className={cn("rounded-md border border-stone-700 px-1.5 py-0.5 text-[11px] motion-press pointer-coarse:min-h-10 pointer-coarse:min-w-10", !typeFilter ? "bg-amber-400/10 text-amber-100" : "text-stone-400")}>
            {t("All {count}", { count: entities.length })}
          </button>
          {doc.types.map((type) => {
            const count = typeCounts.get(type.id) ?? 0;
            return count ? (
              <button key={type.id} type="button" onClick={() => setTypeFilter(typeFilter === type.id ? "" : type.id)} className="rounded-md border px-1.5 py-0.5 text-[11px] motion-press pointer-coarse:min-h-10 pointer-coarse:min-w-10" style={typeFilter === type.id ? { background: tint(type.color, 0.25), borderColor: type.color, color: "#f5f0e6" } : { borderColor: tint(type.color, 0.35), color: type.color }}>
                {typeName(t, type)} {count}
              </button>
            ) : null;
          })}
        </div>

        <div className="flex flex-col gap-0.5" role="group" aria-label={t("Folders")}>
          <div className="flex items-center justify-between">
            <span className="eyebrow text-[10px] text-stone-500">{t("Folders")}</span>
            <KitButton tone="icon" always aria-label={t("New folder")} onClick={() => setFolderName(folderName === null ? "" : null)}>
              <FolderPlus className="size-3.5" />
            </KitButton>
          </div>
          {folderName !== null ? (
            <form className="motion-pop flex gap-1" onSubmit={(event) => { event.preventDefault(); void addFolder(); }}>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- the box opens because the author just pressed New folder */}
              <input className={cn(ui.input, "pk-tap py-1 text-xs")} placeholder={t("Townsfolk")} aria-label={t("Folder name")} maxLength={60} value={folderName} onChange={(event) => setFolderName(event.target.value)} autoFocus />
              <KitButton tone="small" type="submit" disabled={!folderName.trim()}>{t("Add")}</KitButton>
            </form>
          ) : null}
          {/* A big world's folders scroll on their own, so the entry list
              below them stays in sight (audit WF-24). */}
          <div className="flex max-h-48 flex-col gap-0.5 overflow-y-auto pr-1" data-testid="world-folders">
            {[{ id: "", name: t("Everything"), depth: 0 }, ...folderTree(doc.folders).map(({ folder: entry, depth }) => ({ id: entry.id, name: entry.name, depth })), ...(doc.folders.length ? [{ id: "__none", name: t("In no folder"), depth: 0 }] : [])].map((entry) => (
              <div key={entry.id || "all"} className="group flex shrink-0 items-center">
                <button type="button" onClick={() => setFolder(entry.id)} className={cn("flex flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-xs motion-press pointer-coarse:min-h-10", folder === entry.id ? "bg-amber-400/10 text-amber-100" : "text-stone-400 hover:text-stone-200")} style={{ paddingLeft: `${0.375 + entry.depth * 0.75}rem` }}>
                  <FolderOpen className="size-3.5 shrink-0" /> {entry.name}
                </button>
                {entry.id && entry.id !== "__none" ? (
                  <KitButton tone="iconDanger" aria-label={t("Remove the folder {name}", { name: entry.name })} onClick={() => dropFolder(entry.id)}>
                    <Trash2 className="size-3" />
                  </KitButton>
                ) : null}
              </div>
            ))}
          </div>
        </div>

        <EntryList
          doc={doc}
          shown={shown}
          focus={focus}
          onFocus={onFocus}
          excerptOf={hits ? (ref) => excerpts.get(ref) ?? "" : undefined}
          toList={toList}
          empty={
            <>
              {shown.length === 0 ? <p className="px-1 py-2 text-xs text-stone-500">{entities.length ? t("Nothing matches.") : atTable ? t("No entries yet. Make one, or bring a workshop's world in from Settings.") : t("No entries yet. Make one, or open a WorldForge file.")}</p> : null}
              {!entities.length && onCreate ? (
                // An empty world is where an author most expects WorldForge to
                // make anything; Create says where each thing is made instead.
                <div className="flex flex-col items-start gap-2 px-1 py-1" data-testid="world-empty-create">
                  <p className="text-xs text-stone-400">{t("WorldForge keeps the story: its people, places, factions and lore. A monster to fight, an item to hold or a map to stand on is made in its own tool, and Create takes you there; an entry here can then link to it.")}</p>
                  <div className="flex flex-wrap gap-2">
                    {onDraftWorld ? (
                      <button type="button" onClick={onDraftWorld} className={cn(ui.btnSmall, "pointer-coarse:min-h-10")} data-testid="world-empty-outline">
                        <Wand2 className="size-4" /> {t("Draft a world from an idea")}
                      </button>
                    ) : null}
                    <CreateButton onClick={onCreate} />
                  </div>
                  {!onDraftWorld && !atTable ? <p className="text-[11px] text-stone-500">{t("Drafting a world from an idea needs a text model. An admin adds one under Admin > Text model defaults; until then, entries are written by hand or opened from a WorldForge file.")}</p> : null}
                </div>
              ) : null}
            </>
          }
        />
      </aside>

      <div className={cn("min-w-0", !open && "hidden @2xl:block")}>
        {open ? (
          <EntityPage key={open.ref} campaignId={campaignId} api={api} world={world} entity={open} onFocus={onFocus} onBack={() => onFocus(null)} onOpenSystem={onOpenSystem} onOpenPrep={onOpenPrep} canWrite={canWrite} canPaint={canPaint} canShowHandouts={atTable && canShowHandouts} atTable={atTable} livingKey={livingKey} onOpenCodex={onOpenCodex} />
        ) : (
          <div className="panel flex min-h-48 flex-col items-center justify-center gap-2 rounded-xl p-6 text-center animate-fade-up">
            <p className="font-display text-lg text-amber-100">{t("The world, entry by entry")}</p>
            <p className="max-w-md text-sm text-stone-400">
              {t("Every Cast member, place, faction and lore entry of this {what} is an entry here. Open one to write its article, link it to the rest, give it the fields its type keeps and the truth only you know.", { what: atTable ? t("campaign") : t("workshop") })}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
