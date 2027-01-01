"use client";

import { AttachedClocks, useStoryClocks } from "./AttachedClocks";
import { EmptyState } from "@/components/EmptyState";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import type { TieView } from "@/lib/worldforge/group-ties";
import type { LawView, StandView } from "@/lib/world/law";
import { compareNames } from "@/lib/language/text-logic";
import { InfoButton } from "@/components/ui/InfoDialog";
import { Switch } from "@/components/ui/Switch";
import { appConfirm } from "@/components/ui/ConfirmDialog";
import { ContextMenu, type ContextMenuItem } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { LoreImageField } from "@/app/workshop/lore/LoreFields";
import { GlyphChip, KitButton, LoadFailed, PanelError, PanelLoading, panelField, panelRow } from "./PanelKit";
import { WorldEntryLink, useOpenOnArrival } from "@/app/workshop/world/WorldEntryLink";
import { useUnsavedDraft } from "@/app/workshop/unsaved";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import type { FactionKind, FactionRank, FactionValues } from "@/lib/dm/faction-ranks-logic";
import { FactionRanksEditor, FactionValuesField } from "./FactionRanksEditor";
import { FactionRankLadder, StandingSteps, WorshipperFavour, type RankView, type Worshipper } from "./FactionRankLadder";

// A faction as the editor's draft.
function draftOf(faction: FactionView): Draft {
  return {
    name: faction.name,
    blurb: faction.blurb,
    goal: faction.goal ?? "",
    attitude: faction.attitude,
    power: faction.power ?? 1,
    tags: faction.tags.join(", "),
    portraitPath: faction.portraitPath,
    kind: faction.kind ?? "faction",
    ranks: (faction.ranks ?? []).map((rank) => ({ ...rank, hook: rank.hook ?? "" })),
    values: faction.values ?? { honours: [], abhors: [] },
    hidden: faction.hidden === true,
    reach: faction.reach ?? "",
  };
}
import { findLostCreate, readLoad, readWrite, useLoadStatus } from "@/lib/load-state";
import { FACTION_ATTITUDES, FACTION_REACHES, REPUTATION_MAX, REPUTATION_MIN, attitudeLabel, reachLabel, reputationLabel, type FactionAttitude, type FactionReach } from "@/lib/dm/faction-logic";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { SayLine } from "@/components/SayLine";
import { useT } from "@/lib/locale";
import { SharedRecordNotices, useSharedRecord } from "@/app/workshop/coauthors/SharedRecord";
import { refOf } from "@/lib/worldforge/model";

// Factions (docs/vtt-parity-implementation-plan.md section 6): a card per
// faction with its crest, its stance, the party's standing on a ladder
// and the members drawn from the cast. Whoever steers the story edits;
// goal and power are theirs alone.

export type FactionView = {
  id: string;
  name: string;
  // How the name is said, where its WorldForge entry says.
  say?: string;
  blurb: string;
  attitude: FactionAttitude;
  tags: string[];
  portraitPath: string;
  standing: number;
  members: Array<{ id: string; name: string; portraitUrl: string }>;
  goal?: string;
  power?: number;
  // A host with faction ranks (capabilities factionRanks): a god or a
  // faction, its ranks, where the party stands among them, and a god's
  // worshippers. The values are the GM's.
  kind?: FactionKind;
  ranks?: RankView[];
  rankId?: string | null;
  nextRankId?: string | null;
  worshippers?: Worshipper[];
  // Who names this god as patron, by name (capabilities privateFavour).
  faithful?: Array<{ id: string; name: string }>;
  values?: FactionValues;
  // The party has not heard of it yet (capabilities hiddenFactions): sent to
  // whoever steers the story alone.
  hidden?: boolean;
  // A host that reads the ties between groups (capabilities groupTies): the
  // groups this one serves, the first leading, and those it is a member of,
  // as far as this reader may know them. The type its WorldForge entry is
  // filed under goes to whoever steers the story.
  ties?: TieView[];
  // A host that reads how groups stand (the factions design, step 3): this
  // one's allies and enemies, and whether it is outlawed where the party
  // stands, as far as this reader may know either.
  stands?: StandView[];
  law?: LawView;
  type?: string;
  // How far it reaches (capabilities factionReach), where someone has said:
  // sent with power, to whoever steers the story alone.
  reach?: FactionReach;
};

type Draft = { name: string; blurb: string; goal: string; attitude: FactionAttitude; power: number; tags: string; portraitPath: string; kind: FactionKind; ranks: FactionRank[]; values: FactionValues; hidden: boolean; reach: FactionReach };

// A tie in words: "Serves the River Crown", and for the ones after the
// first of their kind only the name.
function tieWords(t: (key: string, vars?: Record<string, string | number>) => string, tie: TieView, again: boolean): string {
  const name = tie.rank ? t("{name} ({rank})", { name: tie.name, rank: tie.rank }) : tie.name;
  if (again) return name;
  return tie.kind === "serves" ? t("Serves {name}", { name }) : t("Member of {name}", { name });
}

// Why a group is outlawed where the party stands, or welcome though it
// would be outlawed: the ruler that counts it an enemy, or the place a link
// names.
function lawWords(t: (key: string, vars?: Record<string, string | number>) => string, law: LawView): string {
  if (law.status === "welcome") return law.place ? t("Welcome in {place}, where they would otherwise be outlawed.", { place: law.place }) : t("Welcome here, where they would otherwise be outlawed.");
  if (law.ruler) return t("Outlawed here: {ruler} rules here and counts them an enemy.", { ruler: law.ruler });
  return law.place ? t("Outlawed in {place}.", { place: law.place }) : t("Outlawed here.");
}

// How far a group is set in under the one it serves first. Past the fourth
// step a phone has no width left to give, and the card says whom it serves.
const DEPTH_INDENT = ["", "ms-3.5", "ms-7", "ms-10", "ms-14"];

const blank = (): Draft => ({ name: "", blurb: "", goal: "", attitude: "neutral", power: 1, tags: "", portraitPath: "", kind: "faction", ranks: [], values: { honours: [], abhors: [] }, hidden: false, reach: "" });

// The attitude ladder has five painted faces; anything a pack adds beyond
// them reads as neutral rather than as a broken image.
const ATTITUDE_GLYPHS = new Set(["allied", "friendly", "neutral", "wary", "hostile"]);
const attitudeGlyph = (attitude: string) => `attitude-${ATTITUDE_GLYPHS.has(attitude) ? attitude : "neutral"}`;

export function FactionsPanel({
  campaignId,
  steersStory,
  refreshKey = 0,
  openId,
  onWorldEntry,
  workshop = false,
  storyVersion = 0,
}: {
  campaignId: string;
  steersStory: boolean;
  refreshKey?: number;
  // Bumped when the GM's clocks change, so each faction's clocks read again.
  storyVersion?: number;
  // In the workshop only (src/app/workshop/world/WorldEntryLink.tsx): the
  // record to open on arrival, and the way to its WorldForge entry.
  openId?: string | null;
  onWorldEntry?: (id: string) => void;
  // A workshop has no party to stand with a faction (issue 553): standing is
  // the table's play and no import carries it. The faction's attitude is
  // how prep says where it starts, and that travels.
  workshop?: boolean;
}) {
  const t = useT();
  const showsStanding = !workshop;
  const ranksOffered = hostOffers(useCapabilities(), "factionRanks");
  const favourPrivate = hostOffers(useCapabilities(), "privateFavour");
  const creditOffered = hostOffers(useCapabilities(), "placeCredit");
  const hidingOffered = hostOffers(useCapabilities(), "hiddenFactions");
  // Asked only as a faction's power is spent to nothing: who brought it down.
  const [fellBy, setFellBy] = useState<"world" | "party">("world");
  const [factions, setFactions] = useState<FactionView[] | null>(null);
  // The shelf as a tree by who serves whom first (the host works it out for
  // this reader), or A to Z; and one type at a time.
  const [tree, setTree] = useState<Array<{ id: string; depth: number }>>([]);
  const [view, setView] = useState<"tree" | "az">("tree");
  const [typeFilter, setTypeFilter] = useState("");
  const [reachFilter, setReachFilter] = useState<FactionReach>("");
  const reachOffered = hostOffers(useCapabilities(), "factionReach");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [draft, setDraft] = useState<Draft>(blank());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  // A refused list is shown in the server's words, never as "no factions
  // yet" (issue 140); the rows stay up when a later read fails.
  const { loaded, loadError, settle } = useLoadStatus();
  // Each faction's progress clocks, for whoever steers the story.
  const [clockReads, setClockReads] = useState(0);
  const clocks = useStoryClocks(campaignId, storyVersion + clockReads, steersStory);
  // In a shared workshop: a turn on the faction open, one hold with its World
  // tab page, and a save over another author's newer one refused to compare
  // (SharedRecord.tsx). Nothing at a play table.
  const editingId = editing && editing !== "new" ? editing : null;
  const shared = useSharedRecord("world", editingId ? refOf("faction", editingId) : null, editingId !== null);
  const locked = editingId !== null && shared.locked;

  useEffect(() => {
    let cancelled = false;
    readLoad<{ factions?: FactionView[]; tree?: Array<{ id: string; depth: number }> }>(t, fetch(`/api/campaigns/${campaignId}/factions`), t("The factions")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      if (outcome.payload) {
        setFactions(outcome.payload.factions ?? []);
        setTree(outcome.payload.tree ?? []);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [ campaignId, refreshKey, reload, settle, t ]);
  // What the list shows: the host's tree while it is asked for and no type
  // is picked out (a filter can take a group's overlord from the list, and
  // an indent under nothing says nothing), else by name.
  const typeLabel = (faction: FactionView) => faction.type ?? (faction.kind === "deity" ? t("God") : t("Faction"));
  const all = factions ?? [];
  const typeNames = [...new Set(all.map(typeLabel))].sort(compareNames);
  const nested = tree.some((row) => row.depth > 0);
  const byId = new Map(all.map((faction) => [faction.id, faction]));
  const picked = typeNames.includes(typeFilter) ? typeFilter : "";
  const reaches = FACTION_REACHES.filter((reach) => all.some((faction) => faction.reach === reach));
  const sized = reaches.includes(reachFilter as (typeof reaches)[number]) ? reachFilter : "";
  // The host's order is by reach before the name, so it is a layout of its
  // own even on a shelf where nobody serves anybody.
  const laidOut = nested || (tree.length > 0 && reaches.length > 0);
  const kept = (faction: FactionView) => (!picked || typeLabel(faction) === picked) && (!sized || faction.reach === sized);
  const rows: Array<{ faction: FactionView; depth: number }> =
    laidOut && view === "tree" && !picked && !sized
      ? [...tree.flatMap((row) => (byId.has(row.id) ? [{ faction: byId.get(row.id) as FactionView, depth: row.depth }] : [])), ...all.filter((faction) => !tree.some((row) => row.id === faction.id)).map((faction) => ({ faction, depth: 0 }))]
      : all.filter(kept).map((faction) => ({ faction, depth: 0 }));

  function startEdit(faction: FactionView) {
    setError("");
    setFellBy("world");
    setDraft(draftOf(faction));
    setEditing(faction.id);
  }

  // In the workshop, an editor with changes is asked about before leaving.
  const openFaction = editing && editing !== "new" ? factions?.find((faction) => faction.id === editing) ?? null : null;
  useUnsavedDraft(
    Boolean(onWorldEntry) && editing !== null &&
      JSON.stringify(draft) !== JSON.stringify(openFaction ? draftOf(openFaction) : blank()),
  );

  useOpenOnArrival(openId, steersStory ? factions : null, startEdit);

  // This save spends the faction's power to nothing: it falls, and the GM
  // says who brought it down (src/lib/world/place-credit.ts). A god does not
  // fall, and a workshop has no party to credit.
  const falls = creditOffered && showsStanding && draft.kind !== "deity" && draft.power === 0 && (openFaction?.power ?? 0) > 0;

  // Every write says what the server refused, or that it was not reached
  // (WA-05); a refused save used to close nothing and say nothing. With no
  // answer a change may have landed, so the list is read again, and the
  // editor keeps the draft.
  // `over`: the other author's save that "Keep mine" knowingly replaces.
  async function save(over?: string) {
    if (!draft.name.trim() || locked) {
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { kind, ranks, values, hidden, reach, ...rest } = draft;
      const creating = editing === "new";
      // An older host stores no ranks; a rank left unnamed is not kept.
      const body = {
        ...rest,
        tags: draft.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
        ...(ranksOffered ? { kind, ranks: ranks.filter((rank) => rank.name.trim()).map((rank) => ({ ...rank, blessing: rank.blessing?.name.trim() ? rank.blessing : null })), values } : {}),
        ...(creating ? {} : shared.baseFields(over)),
        ...(falls ? { fellBy: { kind: fellBy } } : {}),
        ...(hidingOffered && hidden !== (openFaction?.hidden === true) ? { hidden } : {}),
        // A god has no size, and an older host keeps none.
        ...(reachOffered && kind !== "deity" && reach !== (openFaction?.reach ?? "") ? { reach } : {}),
      };
      const request = fetch(creating ? `/api/campaigns/${campaignId}/factions` : `/api/campaigns/${campaignId}/factions/${editing}`, {
        method: creating ? "POST" : "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (await shared.clashed(await request.catch(() => null))) return;
      const sent = await readWrite(t, request, t("That faction could not be saved."));
      if (sent.error !== null) {
        // A new faction whose answer was lost is looked for first: the
        // server takes a second one of the same name, so a blind second
        // press would make two.
        if (sent.unanswered && creating) {
          const name = draft.name.trim();
          const reread = async () =>
            (await readLoad<{ factions?: FactionView[] }>(t, fetch(`/api/campaigns/${campaignId}/factions`), t("The factions"))).payload?.factions ?? null;
          const found = await findLostCreate(loaded ? factions : null, reread, (faction) => faction.name === name);
          setReload((current) => current + 1);
          if (found === "made") {
            setEditing(null);
            return;
          }
          setError(
            found === "missing"
              ? t("The server did not answer and the faction is not in the list, so it was not added. Your words are kept; press Add again.")
              : t("The server could not be reached, so it is not known yet whether the faction was added. Your words are kept. Check the list before adding it again."),
          );
          return;
        }
        setError(sent.unanswered ? t("{error} The list was read again; check it before saving again.", { error: sent.error }) : sent.error);
        if (sent.unanswered) setReload((current) => current + 1);
        return;
      }
      setEditing(null);
      setReload((current) => current + 1);
    } finally {
      setBusy(false);
    }
  }

  async function remove(faction: FactionView) {
    if (!(await appConfirm(t("Take {name} out of the world?", { name: faction.name }), { actionLabel: t("Take them out"), tone: "danger" }))) {
      return;
    }
    setError("");
    const sent = await readWrite(t, fetch(`/api/campaigns/${campaignId}/factions/${faction.id}`, { method: "DELETE" }), t("That faction could not be taken out."));
    setError(sent.error ?? "");
    setReload((current) => current + 1);
  }

  async function setStanding(faction: FactionView, standing: number, characterId?: string) {
    setError("");
    const sent = await readWrite(t,
      fetch(`/api/campaigns/${campaignId}/factions/${faction.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ standing, ...(characterId ? { characterId } : {}) }),
      }),
      t("The standing could not be changed."),
    );
    setError(sent.error ?? "");
    setReload((current) => current + 1);
  }

  async function setHidden(faction: FactionView, hidden: boolean) {
    setError("");
    const sent = await readWrite(t,
      fetch(`/api/campaigns/${campaignId}/factions/${faction.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hidden }),
      }),
      t("That faction could not be saved."),
    );
    setError(sent.error ?? "");
    setReload((current) => current + 1);
  }

  const ownRank = (faction: FactionView) => (!steersStory && faction.worshippers?.length === 1 ? faction.worshippers[0] : null);
  if (factions === null) {
    return loadError ? <LoadFailed error={loadError} onRetry={() => setReload((current) => current + 1)} /> : <PanelLoading label={t("Reading the banners...")} />;
  }
  return (
    <div className="space-y-2">
      {loaded && loadError ? <LoadFailed error={loadError} onRetry={() => setReload((current) => current + 1)} /> : null}
      <SectionHead
        title={t("Factions")}
        glyph="tab-factions"
        aside={
          steersStory && editing === null ? (
            <KitButton
              onClick={() => {
                setError("");
                setDraft(blank());
                setEditing("new");
              }}
              data-tour="factions-add"
            >
              <Plus className="size-3.5" /> {t("Add one")}
            </KitButton>
          ) : factions.length ? (
            factions.length
          ) : null
        }
      />
      {error ? <PanelError>{error}</PanelError> : null}
      {editing !== null ? (
        <div className="panel reveal space-y-1.5 rounded-lg p-2.5">
          {editingId ? (
            <SharedRecordNotices
              shared={shared}
              mine={draft}
              project={(theirs) => draftOf(theirs as FactionView)}
              busy={busy}
              onKeepTheirs={(theirs) => setDraft(draftOf(theirs as FactionView))}
              onKeepMine={(base) => void save(base)}
            />
          ) : null}
          <fieldset disabled={locked} className="contents">
          {ranksOffered ? (
            <div data-pill-group="" role="group" aria-label={t("What it is")} className="flex flex-wrap items-center gap-1">
              {(["faction", "deity"] as const).map((kind) => (
                <button data-on={draft.kind === kind ? "" : undefined} key={kind} type="button" aria-pressed={draft.kind === kind} onClick={() => setDraft({ ...draft, kind })} className="pk-pill pk-tap motion-press">
                  <GameIcon icon={{ kind: "glyph", key: kind === "deity" ? "cue-heal" : "system-factions" }} size="size-4" />
                  {kind === "deity" ? t("A god") : t("A power of the world")}
                </button>
              ))}
            </div>
          ) : null}
          <input value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} maxLength={80} placeholder={draft.kind === "deity" ? t("The Morning Lord") : t("The Reed Court")} aria-label={draft.kind === "deity" ? t("God's name") : t("Faction name")} className={panelField} />
          <DictateField label={t("What the table knows of them")} onTranscript={(text) => setDraft((current) => ({ ...current, blurb: appendDictation(current.blurb, text, 400) }))}>
            <textarea value={draft.blurb} onChange={(event) => setDraft({ ...draft, blurb: event.target.value })} rows={2} maxLength={400} placeholder={t("What the table knows of them")} aria-label={t("What the table knows of them")} className={panelField} />
          </DictateField>
          <DictateField label={t("What they want", { context: "faction.wantLabel" })} onTranscript={(text) => setDraft((current) => ({ ...current, goal: appendDictation(current.goal, text, 400) }))}>
            <textarea value={draft.goal} onChange={(event) => setDraft({ ...draft, goal: event.target.value })} rows={2} maxLength={400} placeholder={t("What they want (only you read this)")} aria-label={t("What they want (only you read this)")} className={cn(panelField, "border-violet-900/60 focus:border-violet-500/70")} />
          </DictateField>
          <div data-pill-group="" role="group" aria-label={t("Attitude")} className="flex flex-wrap items-center gap-1">
            {FACTION_ATTITUDES.map((attitude) => (
              <button data-on={draft.attitude === attitude ? "" : undefined} key={attitude} type="button" aria-pressed={draft.attitude === attitude} onClick={() => setDraft({ ...draft, attitude })} className="pk-pill pk-tap motion-press capitalize">
                <GameIcon icon={{ kind: "glyph", key: attitudeGlyph(attitude) }} size="size-4" />
                {attitudeLabel(t, attitude)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 text-xs text-stone-400">
            <span>{t("Power", { context: "faction.powerLabel" })}</span>
            <Slider min={0} max={5} value={draft.power} onChange={(power) => setDraft({ ...draft, power })} label={t("Power", { context: "faction.powerLabel" })} className="min-w-0 flex-1" />
            <span key={draft.power} className="count-pop w-4 text-right tabular-nums text-stone-200">{draft.power}</span>
          </div>
          {reachOffered && draft.kind !== "deity" ? (
            <label className="flex flex-col gap-0.5 text-xs text-stone-400" data-testid="faction-reach">
              {t("Reach", { context: "faction.reach" })}
              <Select
                value={draft.reach}
                label={t("Reach", { context: "faction.reach" })}
                onChange={(value) => setDraft({ ...draft, reach: value as FactionReach })}
                options={[{ value: "", label: t("Not said") }, ...FACTION_REACHES.map((reach) => ({ value: reach as string, label: reachLabel(t, reach) }))]}
              />
              <span className="text-[11px] text-stone-500">{t("How far it reaches. Power is read within it: a gang at 5 rules its streets, and an empire at 2 is a shaky empire that still dwarfs the gang.")}</span>
            </label>
          ) : null}
          {falls ? (
            <div className="reveal flex flex-col gap-0.5 text-[11px] text-stone-400" data-testid="faction-fell-by">
              <label className="flex flex-col gap-0.5">
                {t("With no power left it has fallen. Who brought it down?")}
                <Select
                  value={fellBy}
                  label={t("Who brought it down")}
                  onChange={(value) => setFellBy(value === "party" ? "party" : "world")}
                  options={[
                    { value: "world", label: t("The world on its own") },
                    { value: "party", label: t("The party") },
                  ]}
                />
              </label>
              <p key={fellBy} className="reveal text-stone-500">
                {fellBy === "party"
                  ? t("The party's standing moves by itself: down with what is left of them and their allies, up with their enemies.")
                  : t("Pick the party when it was their doing: their standing with its enemies and allies then moves by itself.")}
              </p>
            </div>
          ) : null}
          <input value={draft.tags} onChange={(event) => setDraft({ ...draft, tags: event.target.value })} placeholder={t("Tags, comma separated")} aria-label={t("Tags, comma separated")} className={panelField} />
          {hidingOffered ? (
            <span className="flex min-h-10 items-center gap-1.5 text-xs" data-testid="faction-hidden">
              <Switch on={draft.hidden} onChange={(hidden) => setDraft({ ...draft, hidden })} label={t("The party has not heard of it yet")} />
              <span className="text-stone-300">{t("The party has not heard of it yet")}</span>
              <InfoButton
                label={t("The party has not heard of it yet")}
                text={t("The players see it nowhere: not in their factions, not among the gods a character can worship. It becomes known by itself when the story tells the table its name, or when you turn this off.")}
              />
            </span>
          ) : null}
          <LoreImageField imagePath={draft.portraitPath} onChange={(portraitPath) => setDraft({ ...draft, portraitPath })} />
          {ranksOffered ? (
            <>
              <FactionRanksEditor campaignId={campaignId} ranks={draft.ranks} deity={draft.kind === "deity"} onChange={(ranks) => setDraft((current) => ({ ...current, ranks }))} />
              <FactionValuesField values={draft.values} deity={draft.kind === "deity"} onChange={(values) => setDraft((current) => ({ ...current, values }))} />
            </>
          ) : null}
          </fieldset>
          <div className="flex gap-1.5">
            <KitButton tone="primary" disabled={busy || !draft.name.trim() || locked} busy={busy} onClick={() => void save()}>
              {editing === "new" ? t("Add") : t("Save", { context: "faction.save" })}
            </KitButton>
            <KitButton
              onClick={() => {
                setEditing(null);
                setError("");
              }}
            >
              <X className="size-3.5" /> {t("Cancel")}
            </KitButton>
            {onWorldEntry && editing !== "new" ? <WorldEntryLink onOpen={() => onWorldEntry(editing)} /> : null}
          </div>
        </div>
      ) : null}
      {!factions.length && editing === null ? <EmptyState
          size="sm"
          art="board"
          title={t("No factions yet. The powers of this world are unnamed.")}
          hint={
            steersStory
              ? workshop
                ? t("Name each power, what the table knows of it, what it wants and how it starts out toward the party.")
                : t("Name each power, what the table knows of it and what it wants, and set where the party stands with it.")
              : undefined
          }
        /> : null}
      {laidOut || typeNames.length > 1 || reaches.length > 1 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" data-testid="factions-shelf-controls">
          {laidOut ? (
            <div data-pill-group="" role="group" aria-label={t("How the list is laid out")} className="flex flex-wrap items-center gap-1">
              {(["tree", "az"] as const).map((way) => (
                <button data-on={view === way ? "" : undefined} key={way} type="button" aria-pressed={view === way} onClick={() => setView(way)} className="pk-pill pk-tap motion-press" data-testid={`factions-view-${way}`}>
                  {way === "tree" ? t("By who serves whom") : t("A to Z")}
                </button>
              ))}
            </div>
          ) : null}
          {typeNames.length > 1 ? (
            <div className="min-w-36" data-testid="factions-type-filter">
              <Select
                value={typeFilter}
                label={t("Show one type")}
                onChange={(value) => setTypeFilter(value)}
                options={[{ value: "", label: t("Every type") }, ...typeNames.map((name) => ({ value: name, label: name }))]}
              />
            </div>
          ) : null}
          {reaches.length > 1 ? (
            <div className="min-w-36" data-testid="factions-reach-filter">
              <Select
                value={sized}
                label={t("Show one reach")}
                onChange={(value) => setReachFilter(value as FactionReach)}
                options={[{ value: "", label: t("Every reach") }, ...reaches.map((reach) => ({ value: reach as string, label: reachLabel(t, reach) }))]}
              />
            </div>
          ) : null}
        </div>
      ) : null}
      <ul className="stagger space-y-1.5" data-tour="factions-list">
        {rows.map(({ faction, depth }) => {
          const items: ContextMenuItem[] = steersStory
            ? [
                { id: "edit", label: t("Edit"), glyph: "ui-edit", onSelect: () => startEdit(faction) },
                ...(hidingOffered ? [{ id: "hidden", label: faction.hidden ? t("Show it to the party") : t("Keep it from the party"), glyph: faction.hidden ? "sense-truesight" : "quest-hidden", onSelect: () => void setHidden(faction, !faction.hidden) }] : []),
                ...(showsStanding && faction.kind !== "deity" ? Array.from({ length: REPUTATION_MAX - REPUTATION_MIN + 1 }, (_, index) => REPUTATION_MIN + index) : []).map((step, index) => ({
                  id: `standing-${step}`,
                  label: t("Standing {step}: {word}", { step: `${step > 0 ? "+" : ""}${step}`, word: reputationLabel(t, step) }),
                  glyph: step < 0 ? "attitude-hostile" : step === 0 ? "attitude-neutral" : "attitude-friendly",
                  separated: index === 0,
                  disabled: step === faction.standing,
                  onSelect: () => void setStanding(faction, step),
                })),
                { id: "remove", label: t("Remove {name}", { name: faction.name }), glyph: "ui-delete", tone: "danger" as const, separated: true, onSelect: () => void remove(faction) },
              ]
            : [];
          return (
            <ContextMenu as="li" key={faction.id} items={items} label={faction.name} className={cn(panelRow, DEPTH_INDENT[Math.min(depth, DEPTH_INDENT.length - 1)])}>
              <div className="flex items-start gap-2" data-testid="faction-row" data-depth={depth}>
                {faction.portraitPath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={faction.portraitPath} alt="" className="size-11 shrink-0 rounded-md border border-amber-500/40 object-cover shadow-[0_2px_8px_rgba(4,2,12,0.5)]" />
                ) : (
                  <span className="flex size-11 shrink-0 items-center justify-center rounded-md border border-amber-500/25 bg-stone-900/70">
                    <GameIcon icon={{ kind: "glyph", key: "system-factions" }} size="size-8" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm font-medium text-stone-100">
                    <span className="min-w-0 truncate">{faction.name}</span>
                    {faction.kind === "deity" ? <GlyphChip glyph="cue-heal">{t("God")}</GlyphChip> : null}
                    <GlyphChip glyph={attitudeGlyph(faction.attitude)} className="capitalize">{attitudeLabel(t, faction.attitude)}</GlyphChip>
                    {faction.hidden ? <GlyphChip glyph="quest-hidden" className="live-in">{t("The party has not heard of it")}</GlyphChip> : null}
                    {faction.power !== undefined ? <span className="text-[11px] font-normal text-violet-300">{t("power {power}", { power: faction.power })}</span> : null}
                    {faction.reach ? <span className="text-[11px] font-normal text-stone-400" data-testid="faction-reach-word">{reachLabel(t, faction.reach)}</span> : null}
                  </p>
                  <SayLine say={faction.say} />
                  {faction.blurb ? <p className="reveal text-xs leading-5 text-stone-400">{faction.blurb}</p> : null}
                  {faction.goal ? <p className="reveal text-xs italic leading-5 text-violet-300/80">{t("Goal: {goal}", { goal: faction.goal })}</p> : null}
                  {faction.ties?.length ? (
                    <p className="reveal flex flex-wrap items-center gap-x-1 text-xs leading-5 text-stone-400" data-testid="faction-ties">
                      {faction.ties.map((tie, index) => (
                        <span key={`${tie.kind}-${tie.id}`} className="inline-flex items-center gap-1">
                          {tieWords(t, tie, index > 0 && faction.ties?.[index - 1]?.kind === tie.kind)}
                          {tie.hidden ? <GlyphChip glyph="quest-hidden">{t("Hidden truth")}</GlyphChip> : null}
                          {index < (faction.ties?.length ?? 0) - 1 ? <span aria-hidden="true">·</span> : null}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  {faction.stands?.length ? (
                    <p className="reveal flex flex-wrap items-center gap-x-1 text-xs leading-5 text-stone-400" data-testid="faction-stands">
                      {faction.stands.map((stand, index) => (
                        <span key={`${stand.stance}-${stand.id}-${stand.secret ? "s" : "o"}`} className="inline-flex items-center gap-1">
                          {stand.stance === "ally" ? t("Allied with {name}", { name: stand.name }) : t("Enemy of {name}", { name: stand.name })}
                          {stand.secret ? <GlyphChip glyph="quest-hidden">{t("Hidden truth")}</GlyphChip> : null}
                          {index < (faction.stands?.length ?? 0) - 1 ? <span aria-hidden="true">·</span> : null}
                        </span>
                      ))}
                    </p>
                  ) : null}
                  {faction.law ? (
                    <p className="reveal flex flex-wrap items-center gap-x-1 text-xs leading-5 text-amber-200/90" data-testid="faction-law" data-status={faction.law.status}>
                      {lawWords(t, faction.law)}
                      {faction.law.secret ? <GlyphChip glyph="quest-hidden">{t("Hidden truth")}</GlyphChip> : null}
                    </p>
                  ) : null}
                  {showsStanding && faction.kind === "deity" ? (
                    <WorshipperFavour
                      worshippers={faction.worshippers ?? []}
                      faithful={faction.faithful}
                      keptPrivate={favourPrivate}
                      ranks={faction.ranks ?? []}
                      steersStory={steersStory}
                      onSet={(characterId, step) => void setStanding(faction, step, characterId)}
                    />
                  ) : showsStanding ? (
                    <StandingSteps
                      standing={faction.standing}
                      ranks={faction.ranks ?? []}
                      enabled={steersStory}
                      label={t("The party's standing with {name}", { name: faction.name })}
                      onSet={(step) => void setStanding(faction, step)}
                    />
                  ) : null}
                  {/* A god's rank is each worshipper's: marked here for a player
                      with one character of their own under it, and on each
                      row for whoever reads them all. */}
                  <FactionRankLadder
                    ranks={faction.ranks ?? []}
                    rankId={showsStanding ? (faction.kind === "deity" ? ownRank(faction)?.rankId : faction.rankId) ?? null : null}
                    nextRankId={showsStanding ? (faction.kind === "deity" ? ownRank(faction)?.nextRankId : faction.nextRankId) ?? null : null}
                  />
                  {faction.members.length ? (
                    <p className="reveal mt-1 text-[11px] text-stone-500">{t("Members: {list}", { list: faction.members.map((member) => member.name).join(", ") })}</p>
                  ) : null}
                  {clocks ? (
                    <AttachedClocks
                      campaignId={campaignId}
                      clocks={clocks}
                      filter={{ kind: "faction", id: faction.id }}
                      name={faction.name}
                      workshop={workshop}
                      refreshKey={storyVersion}
                      onChanged={() => setClockReads((current) => current + 1)}
                    />
                  ) : null}
                </div>
                {steersStory ? (
                  <span className="flex shrink-0 flex-col items-center gap-0.5">
                    <KitButton onClick={() => startEdit(faction)}>
                      <Pencil className="size-3" /> {t("Edit")}
                    </KitButton>
                    <KitButton tone="iconDanger" always onClick={() => void remove(faction)} aria-label={t("Remove {name}", { name: faction.name })}>
                      <Trash2 className="size-3.5" />
                    </KitButton>
                  </span>
                ) : null}
              </div>
            </ContextMenu>
          );
        })}
      </ul>
    </div>
  );
}
