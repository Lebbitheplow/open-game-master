"use client";

import { ChevronLeft } from "lucide-react";
import { GameIcon } from "@/components/ui/GameIcon";
import { PageSkeleton } from "@/components/PageSkeleton";
import { useT } from "@/lib/locale";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import CharacterBuilder, {
  type BuilderResult,
} from "@/app/characters/builder/CharacterBuilder";
import type { Genre } from "@/lib/schemas/game-settings";
import { refusalText } from "@/app/characters/builder/refusal";
import { builderDraftKey, clearBuilderDraft } from "@/app/characters/builder/builderDraft";
import { PregenPicker } from "@/app/campaigns/[campaignId]/PregenPicker";
import { HeroChooser, type ChooserCharacter } from "@/app/campaigns/[campaignId]/HeroChooser";
import { JoinConfirmDialog, type JoinHero } from "@/app/campaigns/[campaignId]/JoinConfirmDialog";
import { VoiceDock } from "@/app/campaigns/[campaignId]/VoiceDock";
import { useVoiceCall } from "@/app/campaigns/[campaignId]/VoiceCall";
import type { CharacterFlow } from "@/app/campaigns/[campaignId]/character-view-logic";

// A hero in the player's library, as the chooser lists it.
type LibraryCharacter = ChooserCharacter;

// Join a campaign with a character: pick one on the hero chooser (your
// library adapted to the campaign's starting level, an adventure's pregens,
// the ready-made heroes), confirmed before it seats, or build a new one
// (also saved to your library). "Help me build" opens the builder on its
// quiz, and the hero it makes is confirmed on the same sheet before it
// seats. ?mode=edit reopens the builder prefilled with the current
// character; ?mode=replace swaps it for another (both lobby-only, both
// clearing the ready flag; an edit keeps the existing portrait unless the
// builder's regenerate control cleared it).
//
// A view of the campaign page (?view=character, character-view-logic.ts),
// drawn in the lobby's or the table's place while the page and its voice
// call stay up (issue 1186): the header carries the call's button, and
// leaving goes back to the lobby or the table without a page load.
export function CharacterScreen({
  campaignId,
  flow,
  startNew,
  onClose,
  onSeated,
}: {
  campaignId: string;
  flow: CharacterFlow;
  // "Build your own" comes straight to the builder.
  startNew: boolean;
  // Back to the lobby or the table, nothing seated.
  onClose: () => void;
  // A hero has taken the seat.
  onSeated: () => void;
}) {
  const t = useT();
  // The table's call, so a player can mute, listen or leave while building.
  const { table } = useVoiceCall();
  // Opened from partway down the lobby: the builder starts at its top.
  const topRef = useRef<HTMLElement>(null);
  useEffect(() => {
    topRef.current?.scrollIntoView({ block: "start" });
  }, []);
  const [level, setLevel] = useState<number | null>(null);
  // The level the campaign began at: a hero who joins a party that has
  // passed it joins at the party's level, and the header says which it is.
  const [startLevel, setStartLevel] = useState<number | null>(null);
  const [genre, setGenre] = useState<Genre | undefined>(undefined);
  const [worldPackId, setWorldPackId] = useState("");
  const [library, setLibrary] = useState<LibraryCharacter[]>([]);
  // How many of the library's entries are allies the DM plays: they are not
  // offered here, and the page says where they go instead.
  const [companionCount, setCompanionCount] = useState(0);
  const [mode, setMode] = useState<"choose" | "create">(
    flow === "edit" || startNew ? "create" : "choose",
  );
  const [currentLibraryId, setCurrentLibraryId] = useState<string | null>(null);
  // The linked library character's level, from a host that keeps an edit at
  // a table of another level to that table; null from one that does not.
  const [libraryLevel, setLibraryLevel] = useState<number | null>(null);
  // The hero this one replaces when all of the player's have fallen
  // (src/lib/characters/hero-door.ts): the build is at the level they
  // reached, and the header says so.
  const [fallen, setFallen] = useState<{ name: string; level: number } | null>(null);
  // Where Back goes: the table once the adventure is under way.
  const [inPlay, setInPlay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The ready-made heroes, opened from above the builder.
  const [quick, setQuick] = useState(false);
  // The builder was opened by "Help me build": what it makes goes through
  // the confirm sheet (backlog F1 and F6), held here until it seats.
  const [helped, setHelped] = useState(false);
  const [built, setBuilt] = useState<JoinHero | null>(null);
  const builtSeq = useRef(0);
  const nextBuiltId = () => `built-${(builtSeq.current += 1)}`;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch(`/api/campaigns/${campaignId}`).then((response) =>
        response.ok ? response.json() : null,
      ),
      fetch("/api/characters").then((response) => (response.ok ? response.json() : null)),
      fetch(`/api/campaigns/${campaignId}/sheet`).then((response) =>
        response.ok ? response.json() : null,
      ),
    ])
      .then(([campaignData, charactersData, sheetData]) => {
        if (cancelled) {
          return;
        }
        // The server's join level (GET /sheet): the table's start, a fallen
        // hero's level for their replacement, or the level of a party
        // already in play. An older host sends none.
        const joinLevel = flow === "join" && typeof sheetData?.joinLevel === "number" ? sheetData.joinLevel : null;
        setLevel(joinLevel ?? campaignData?.campaign?.startingLevel ?? 1);
        setStartLevel(typeof campaignData?.campaign?.startingLevel === "number" ? campaignData.campaign.startingLevel : null);
        setFallen(flow === "join" && sheetData?.fallen?.name ? { name: String(sheetData.fallen.name), level: Number(sheetData.fallen.level) || 1 } : null);
        setInPlay(campaignData?.campaign?.status === "active");
        setGenre(campaignData?.campaign?.gameSettings?.genre ?? undefined);
        setWorldPackId(campaignData?.campaign?.gameSettings?.worldPack ?? "");
        const all: LibraryCharacter[] = charactersData?.characters ?? [];
        // An ally the DM plays is brought in by whoever runs the story,
        // through the party panel, never as a player's own character; the
        // server refuses the id either way (issue 192).
        const characters = all.filter((character) => character.role !== "companion");
        setLibrary(characters);
        setCompanionCount(all.length - characters.length);
        // A fallen hero is nobody's current character: the chooser does not
        // mark them, and picking them again is refused.
        setCurrentLibraryId(flow === "join" && sheetData?.fallen ? null : (sheetData?.sheet?.libraryCharacterId ?? null));
        setLibraryLevel(typeof sheetData?.libraryLevel === "number" ? sheetData.libraryLevel : null);
        // An empty library still opens on the chooser when joining: the
        // ready-made heroes are there (backlog F5). A switch has nothing to
        // switch to but a new build.
        if (!characters.length && flow === "replace") {
          setMode("create");
        }
      })
      .catch(() => setLevel(1));
    return () => {
      cancelled = true;
    };
  }, [campaignId, flow]);

  const editCharacter =
    flow === "edit" && currentLibraryId
      ? (library.find((character) => character.id === currentLibraryId) ?? null)
      : null;

  async function send(body: unknown, method: "POST" | "PUT") {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/sheet`, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(refusalText(data, "Could not save the character."));
        return;
      }
      // Seated: an unfinished character kept for this table is done with.
      clearBuilderDraft(builderDraftKey("table", campaignId));
      onSeated();
    } catch {
      setError(t("Could not reach the server.", { context: "chooser.errorUnreachable" }));
    } finally {
      setBusy(false);
    }
  }

  // A hero from the chooser has taken its seat (JoinConfirmDialog.tsx).
  function seated() {
    clearBuilderDraft(builderDraftKey("table", campaignId));
    onSeated();
  }

  // A built hero's id is a count kept in a ref, set from the event: the
  // React Compiler refuses a clock read it cannot prove stays out of render.
  function submitNew(result: BuilderResult) {
    if (helped && flow !== "edit") {
      setBuilt({ kind: "built", id: nextBuiltId(), name: result.sheet.name, sheet: result.sheet });
      return;
    }
    if (flow === "edit" && editCharacter) {
      send({ editLibraryCharacterId: editCharacter.id, sheet: result.sheet }, "PUT");
      return;
    }
    send(result.sheet, flow === "join" ? "POST" : "PUT");
  }

  if (level === null) {
    return (
      <main ref={topRef} className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
        <PageSkeleton kind="flat" className="px-0 py-2" />
      </main>
    );
  }

  return (
    <main ref={topRef} className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
      <header className="mb-5">
        <div className="flex items-center justify-between gap-3">
          <button type="button" onClick={onClose} className={cn(ui.btnSmall, "text-xs")}>
            <ChevronLeft className="size-3.5" /> {inPlay ? t("Back to the table") : t("Back to the lobby")}
          </button>
          {/* The table header's own voice button, on the same brass plate. */}
          {table.solo ? null : (
            <div className="session-cluster">
              <VoiceDock />
            </div>
          )}
        </div>
        <div className="mt-2 flex items-center gap-3">
          <GameIcon icon={{ kind: "glyph", key: "tab-characters" }} size="size-12" className="page-glyph" />
          <div>
            <h1 className="gold-title font-display text-2xl">
              {flow === "edit"
                ? t("Edit your character")
                : flow === "replace"
                  ? t("Switch your character")
                  : mode === "choose"
                    ? t("Choose your character")
                    : t("Create your character")}
            </h1>
            <p className="text-sm text-stone-400">
              {fallen
                ? level > fallen.level
                  ? t("{name} has fallen. Your new hero joins at level {level}, the level the party has reached.", { name: fallen.name, level })
                  : t("{name} has fallen. Your new hero joins at level {level}, the level {name} reached.", { name: fallen.name, level })
                : flow === "join" && startLevel !== null && level > startLevel
                  ? t("The party has reached level {level}, so your hero joins at level {level}.", { level })
                  : t("This campaign starts at level {level}.", { level })}
              {flow !== "join" ? t(" Changing your character clears your ready status.") : ""}
            </p>
            {flow === "edit" && editCharacter && libraryLevel !== null && libraryLevel !== level ? (
              <p className="reveal mt-1 text-xs text-amber-200">
                {t("{name} stays level {level} in your library; these changes are for this table.", { name: editCharacter.name, level: libraryLevel })}
              </p>
            ) : null}
          </div>
        </div>
      </header>

      {mode === "choose" ? (
        <>
          {companionCount > 0 ? (
            <p className="reveal mb-4 text-xs text-stone-400">
              {t(companionCount === 1 ? "One ally the GM plays is not listed here: whoever runs the story brings them in from the party panel, under Build a companion." : "{count} allies the GM plays are not listed here: whoever runs the story brings them in from the party panel, under Build a companion.", { count: companionCount })}
            </p>
          ) : null}
          {/* Every hero this seat can take, on one screen, each through the
              confirm sheet before it seats (backlog F5 and F6). */}
          <HeroChooser
            campaignId={campaignId}
            flow={flow === "replace" ? "replace" : "join"}
            level={level}
            characters={library}
            genre={genre}
            worldPackId={worldPackId}
            currentLibraryId={currentLibraryId}
            onBuildNew={() => {
              setHelped(false);
              setMode("create");
            }}
            onHelpMeBuild={() => {
              setHelped(true);
              setMode("create");
            }}
            onSeated={seated}
          />
        </>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {flow !== "edit" ? (
              <button type="button" onClick={() => setMode("choose")} className={ui.btnSmall}>
                <ChevronLeft className="size-3.5" /> {t("Back to every hero")}
              </button>
            ) : null}
            {/* Building is the long way to a seat: the short one stays a tap
                away for someone who came here by default. */}
            {flow === "join" ? (
              <button
                type="button"
                onClick={() => setQuick(!quick)}
                aria-expanded={quick}
                className={ui.btnSmall}
              >
                <GameIcon icon={{ kind: "glyph", key: "ui-quickstart" }} size="size-5" /> {t("In a hurry? Take a ready-made hero")}
              </button>
            ) : null}
          </div>
          {flow === "join" && quick ? (
            <div key="quick" className="reveal-height mb-4">
              <PregenPicker campaignId={campaignId} heading={null} onSeated={onSeated} />
            </div>
          ) : null}
          <CharacterBuilder
            campaignId={campaignId}
            fixedLevel={level}
            genre={genre}
            worldPackId={worldPackId}
            initial={flow === "edit" ? editCharacter?.sheet : undefined}
            initialLevel={flow === "edit" ? editCharacter?.level : undefined}
            submitLabel={
              flow === "edit"
                ? t("Save changes", { context: "chooser.saveChanges" })
                : flow === "replace"
                  ? t("Replace your character")
                  : t("Join the party", { context: "chooser.join" })
            }
            onSubmit={submitNew}
            busy={busy}
            error={error}
            draftKey={flow === "edit" ? undefined : builderDraftKey("table", campaignId)}
            onCancel={onClose}
            openQuiz={helped}
          />
          <JoinConfirmDialog
            campaignId={campaignId}
            hero={built}
            flow={flow === "replace" ? "replace" : "join"}
            onClose={() => setBuilt(null)}
            onSeated={seated}
          />
        </>
      )}
    </main>
  );
}
