"use client";

import { PageSkeleton } from "@/components/PageSkeleton";
import { ArrowLeft, Loader2 } from "lucide-react";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import { AvatarCropDialog } from "@/app/settings/AvatarCropDialog";
import { AppHeader } from "@/components/AppHeader";
import { KebabMenu, type KebabItem } from "@/components/KebabMenu";
import { ContextMenu } from "@/components/ui/ContextMenu";
import { GameIcon } from "@/components/ui/GameIcon";
import { ImageLightbox } from "@/components/ui/ImageLightbox";
import { cn } from "@/lib/cn";
import { downloadBlob } from "@/lib/download";
import { characterSheetPdfBlob, downloadCharacterSheetPdf } from "@/lib/pdf/download";
import { useShare } from "@/components/share/useShare";
import { characterCard } from "@/lib/share/specs-logic";
import { characterPlaceholder } from "@/lib/placeholders";
import { useLocale, useT } from "@/lib/locale";
import { contentName, subclassName } from "@/lib/content/names";
import type { CreateSheetInput } from "@/lib/schemas/sheet";
import { CharacterPortrait, ui } from "@/lib/ui";
import { hostOffers, offersImages, useCapabilities } from "@/lib/use-capabilities";
import { OfferCopies } from "@/components/MakeItYours";
import { SheetSections, StorySoFar, type CharacterEvent } from "./SheetSections";
import { currentQuery, navigateTo, workshopReturnPath } from "@/lib/navigation";
import { ExtraFeatsDialog } from "./ExtraFeatsDialog";
import { UseInCampaignDialog } from "./UseInCampaignDialog";
import { slugOf } from "@/lib/language/text-logic";
import { registerWorkshopClasses, workshopClassName } from "@/lib/classes/workshop-registry";
import { registerPackClasses, type PackClassTable } from "@/lib/classes/pack-class-registry";
import { registerBrowserSpecies } from "@/lib/srd/race-id";
import { CharacterLoadProblem } from "./CharacterLoadProblem";
import { loadCharacterAnswer, type CharacterLoadFailure } from "./edit/load-character";
import { classAndSubclassWords, isSplit } from "@/lib/characters/class-words";
import type { WorkshopClass } from "@/lib/homebrew/class-data";

// Where this character is playing; see src/lib/db/characters.ts.
type CharacterAssignment = {
  campaignId: string;
  title: string;
  kind: "campaign" | "workshop";
  status: string;
};

type LibraryCharacter = {
  id: string;
  name: string;
  // A character somebody plays, or an ally the DM plays.
  role?: "pc" | "companion";
  race: string;
  // A homebrew race's and background's names (the fields hold their ids).
  raceLabel?: string;
  class: string;
  subclass: string;
  background: string;
  backgroundLabel?: string;
  level: number;
  xp: number;
  portraitStatus?: "queued" | "generating" | "failed" | null;
  campaigns?: CharacterAssignment[];
  sheet: CreateSheetInput;
  updatedAt: string;
};

// Matches the ComfyUI generation timeout; polling stops even if the server
// never resolves the job.
const PORTRAIT_POLL_LIMIT = 240;

function titleCase(value: string) {
  return value.replace(/[-_]/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

// What the character route answers, as this page reads it.
type SheetAnswer = {
  character: LibraryCharacter;
  events?: CharacterEvent[];
  workshopClasses?: unknown[];
  packClasses?: unknown[];
  species?: Parameters<typeof registerBrowserSpecies>[0];
};

export default function CharacterDetailPage({
  params,
}: {
  params: Promise<{ characterId: string }>;
}) {
  const { characterId } = use(params);
  const t = useT();
  const locale = useLocale();
  const [character, setCharacter] = useState<LibraryCharacter | null>(null);
  const [events, setEvents] = useState<CharacterEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<CharacterLoadFailure | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [cloning, setCloning] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  // What the downloaded file carries besides the sheet (its Homebrew).
  const [exportNote, setExportNote] = useState("");
  const [cropping, setCropping] = useState(false);
  const [seating, setSeating] = useState(false);
  const [gifting, setGifting] = useState(false);
  const [painting, setPainting] = useState(false);
  const [portraitError, setPortraitError] = useState("");
  // "Paint one" only where the server has an image model to paint with.
  const capabilities = useCapabilities();
  const canPaint = offersImages(capabilities);
  const givesFeats = hostOffers(capabilities, "extraFeats");
  const pollCount = useRef(0);
  const { share, dialog: shareDialog } = useShare();

  async function handleDownloadPdf() {
    if (!character) {
      return;
    }
    setPdfBusy(true);
    try {
      // The PDF builder (pdf-lib) loads on demand; see lib/pdf/download.
      const { libraryToPdfCharacter } = await import("@/lib/pdf/character-sheet-pdf");
      await downloadCharacterSheetPdf(libraryToPdfCharacter(character));
    } finally {
      setPdfBusy(false);
    }
  }

  // The whole character as one JSON file, portrait inlined, for carrying to
  // another device or server (see src/lib/character-bundle.ts).
  async function handleExport() {
    if (!character) {
      return;
    }
    setExporting(true);
    setExportError("");
    setExportNote("");
    try {
      const response = await fetch(`/api/characters/${characterId}/export`);
      if (!response.ok) {
        setExportError(t("Export failed."));
        return;
      }
      const blob = await response.blob();
      downloadBlob(`${slugOf(character.name) || "character"}.odm-character.json`, blob);
      // The Homebrew the sheet stands on rides in the file (src/lib/db/
      // character-file.ts): said, so the person knows the file is whole.
      const carried = ((JSON.parse(await blob.text()) as { homebrew?: Array<{ name?: string }> }).homebrew ?? []).map((entry) => String(entry.name ?? "")).filter(Boolean);
      if (carried.length) {
        setExportNote(t("The file carries the Homebrew {name} uses: {list}. Importing it on another account or server puts those on that shelf too.", { name: character.name, list: carried.join(", ") }));
      }
    } catch {
      setExportError(t("Export failed."));
    } finally {
      setExporting(false);
    }
  }

  // Same portrait-only PATCH the library list uses; a manual upload is
  // authoritative and replaces whatever was painted.
  async function handlePortraitUploaded(portrait: {
    id: string;
    name: string;
    type: string;
    url: string;
  }) {
    setCropping(false);
    const response = await fetch(`/api/characters/${characterId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ portrait }),
    });
    if (response.ok) {
      setCharacter((current) =>
        current
          ? { ...current, portraitStatus: null, sheet: { ...current.sheet, portrait } }
          : current,
      );
    }
  }

  // The third choice beside upload and paint: no picture at all, which shows
  // the stand-in plate for the class or race (src/lib/placeholders.ts).
  async function clearToPlaceholder() {
    setPortraitError("");
    const response = await fetch(`/api/characters/${characterId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ portrait: null }),
    });
    if (response.ok) {
      setCharacter((current) =>
        current
          ? { ...current, portraitStatus: null, sheet: { ...current.sheet, portrait: null } }
          : current,
      );
    }
  }

  // Queues a fresh render; the poll that watches creation renders picks up
  // the result the same way.
  async function paintPortrait() {
    setPortraitError("");
    setPainting(true);
    try {
      const response = await fetch(`/api/characters/${characterId}/portrait`, { method: "POST" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        setPortraitError(data.error ?? t("Could not queue the portrait."));
        return;
      }
      setCharacter((current) =>
        current
          ? { ...current, portraitStatus: "queued", sheet: { ...current.sheet, portrait: null } }
          : current,
      );
    } finally {
      setPainting(false);
    }
  }

  // A second copy under a numbered name, sheet and portrait verbatim. The
  // roster is where copies live, so that is where this lands; "Duplicate
  // and edit" opens the copy in the build editor instead (issue 229).
  async function handleDuplicate(edit = false) {
    setCloning(true);
    try {
      const response = await fetch(`/api/characters/${characterId}/clone`, { method: "POST" });
      if (!response.ok) {
        return;
      }
      const data = (await response.json().catch(() => ({}))) as { character?: { id: string } };
      navigateTo(edit && data.character ? `/characters/${data.character.id}/edit?copyOf=${characterId}` : "/characters");
    } finally {
      setCloning(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    loadCharacterAnswer<SheetAnswer>(characterId, controller.signal).then((answer) => {
      if (controller.signal.aborted) {
        return;
      }
      if ("error" in answer) {
        setLoadError(answer.error);
      } else {
        const data = answer.data;
        setLoadError(null);
        // The workshop classes it holds, before anything reads its class.
        registerWorkshopClasses((data.workshopClasses ?? []) as WorkshopClass[]);
        registerPackClasses((data.packClasses ?? []) as PackClassTable[]);
        // And its species' rules: a workshop species' spells (issue #833).
        registerBrowserSpecies(data.species);
        setCharacter(data.character);
        setEvents(data.events ?? []);
      }
      setLoading(false);
    });
    return () => controller.abort();
  }, [characterId, loadAttempt]);

  // While the portrait renders in the background, re-fetch until it lands.
  const portraitPending =
    character?.portraitStatus === "queued" || character?.portraitStatus === "generating";
  useEffect(() => {
    if (!portraitPending || pollCount.current >= PORTRAIT_POLL_LIMIT) {
      return;
    }
    const id = setTimeout(() => {
      pollCount.current += 1;
      fetch(`/api/characters/${characterId}`)
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => {
          if (data?.character) {
            setCharacter(data.character);
          }
        });
    }, 2500);
    return () => clearTimeout(id);
  }, [portraitPending, character, characterId]);

  if (loading) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
        <AppHeader />
        <PageSkeleton kind="sheet" className="px-0 py-2" />
      </main>
    );
  }

  if (!character) {
    return (
      <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
        <AppHeader />
        <CharacterLoadProblem
          error={loadError}
          onRetry={() => {
            setLoading(true);
            setLoadAttempt((attempt) => attempt + 1);
          }}
          backLabel={t("Back to your characters")}
        />
      </main>
    );
  }

  const sheet = character.sheet;
  // Each class with its own subclass, and on a split its own levels.
  const calling = classAndSubclassWords(
    { ...character, classes: sheet?.classes },
    (id) => workshopClassName(id) ?? contentName("classes", titleCase(id), locale),
    (classId, subclass) => subclassName(classId, subclass, locale),
  );
  // The level-up sheet asks a character of several classes which one takes
  // the level (issue 1589). A host older than a split made in the library
  // is not asked to save one.
  const levelsUp = character.level < 20 && (!isSplit({ classes: sheet?.classes }) || hostOffers(capabilities, "builderMulticlass"));

  // Everything but the primary action, once, for the kebab and for the
  // right-click or long press on the header. Each hint is the sentence the
  // old button carried as its tooltip.
  const shareCard = () => {
    // A character with no portrait shows the plate the page shows for them.
    const portraitUrl = sheet.portrait?.url || characterPlaceholder({ race: character.race, class: character.class, gender: sheet.gender });
    share({
      kind: "card",
      label: character.name,
      spec: characterCard({
        t,
        character: {
          name: character.name,
          level: character.level,
          species: contentName("species", character.raceLabel ?? titleCase(character.race), locale),
          className: calling,
          background: character.background ? contentName("backgrounds", character.backgroundLabel ?? titleCase(character.background), locale) : undefined,
          portraitUrl,
          hook: sheet.persona?.trait || sheet.backstory || "",
          ac: sheet.ac,
          maxHp: sheet.maxHp,
          abilities: sheet.abilities,
        },
      }),
      sources: portraitUrl ? { portrait: portraitUrl } : {},
    });
  };
  const actions: KebabItem[] = [
    {
      id: "share",
      label: t("Share"),
      hint: t("Make a picture of this character to post or send"),
      glyph: "system-share",
      onSelect: shareCard,
    },
    {
      id: "share-pdf",
      label: t("Share PDF"),
      hint: t("Send this character sheet's PDF to another app"),
      glyph: "system-share",
      onSelect: () => {
        share({
          kind: "file",
          label: character.name,
          extension: "pdf",
          make: async () => {
            const { libraryToPdfCharacter } = await import("@/lib/pdf/character-sheet-pdf");
            return characterSheetPdfBlob(libraryToPdfCharacter(character));
          },
        });
      },
    },
    {
      id: "pdf",
      label: pdfBusy ? t("Preparing...") : t("Download PDF", { context: "characters.action.pdf" }),
      hint: t("Download this character sheet as a fillable PDF"),
      glyph: "ui-export",
      disabled: pdfBusy,
      onSelect: () => void handleDownloadPdf(),
    },
    {
      id: "export",
      label: exporting ? t("Exporting...") : t("Export"),
      hint: t("Save this character as a file you can import on another device or server"),
      glyph: "system-share",
      disabled: exporting,
      onSelect: () => void handleExport(),
    },
    {
      id: "edit",
      label: t("Edit build"),
      hint: t("Change this character's build choices in the library"),
      glyph: "ui-edit",
      onSelect: () => navigateTo(`/characters/${characterId}/edit`),
    },
    {
      id: "duplicate",
      label: cloning ? t("Copying...") : t("Duplicate"),
      hint: t("Save a second copy of this character to your library"),
      glyph: "ui-duplicate",
      disabled: cloning,
      onSelect: () => void handleDuplicate(),
    },
    {
      id: "duplicate-edit",
      label: t("Duplicate and edit"),
      hint: t("Save a second copy and open it in the build editor; this one stays as it is"),
      glyph: "ui-duplicate",
      disabled: cloning,
      onSelect: () => void handleDuplicate(true),
    },
    {
      id: "portrait",
      label: sheet.portrait ? t("Replace portrait") : t("Upload portrait"),
      hint: sheet.portrait ? t("Replace the portrait with a photo") : t("Upload a portrait"),
      glyph: "ui-upload",
      separated: true,
      onSelect: () => setCropping(true),
    },
    ...(canPaint
      ? [
          {
            id: "paint",
            label: portraitPending ? t("Painting...") : t("Paint one"),
            hint: t("Paint a new portrait on this server's image model"),
            glyph: "ui-paint",
            disabled: painting || portraitPending,
            onSelect: () => void paintPortrait(),
          },
        ]
      : []),
    ...(sheet.portrait
      ? [
          {
            id: "placeholder",
            label: t("Use placeholder"),
            hint: t("Take the picture away and show the stand-in for this class or race"),
            glyph: "ui-placeholder",
            onSelect: () => void clearToPlaceholder(),
          },
        ]
      : []),
  ];
  const working = pdfBusy || exporting || cloning || painting;
  // Opened from a workshop's Party tool, back leads there (workshopReturnPath).
  const backTo = workshopReturnPath(currentQuery().get("from"));

  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
      <AppHeader />
      {shareDialog}
      <ContextMenu items={actions} label={character.name} className={cn(ui.card, "ornate texture-noise mb-4 p-4 sm:p-5")}>
        <Link href={backTo ?? "/characters"} className="-my-1 inline-flex min-h-10 items-center gap-1.5 text-sm text-stone-400 hover:text-amber-200">
          <ArrowLeft className="size-4" /> {backTo ? t("Back to the workshop") : t("Back to your characters")}
        </Link>
        <div className="mt-2 flex items-start gap-4">
          <span className="relative shrink-0">
            {sheet.portrait?.url ? (
              <ImageLightbox
                src={sheet.portrait.url}
                alt={character.name}
                caption={character.name}
                className="size-20 shrink-0 rounded-xl border border-amber-500/30 object-cover shadow-glow-gold sm:size-24"
              />
            ) : portraitPending ? (
              <span
                title={t("Painting portrait...")}
                className="flex size-20 shrink-0 items-center justify-center rounded-xl border border-amber-500/30 bg-stone-900 sm:size-24"
              >
                <Loader2 className="size-5 animate-spin text-amber-200" />
              </span>
            ) : (
              <CharacterPortrait
                look={{ race: character.race, class: character.class, gender: sheet.gender }}
                alt={character.name}
                size="size-20 sm:size-24"
                rounded="rounded-xl"
                className="border-amber-500/30 shadow-glow-gold"
              />
            )}
            <GameIcon
              icon={{ kind: "family", key: `class-${character.class}` }}
              size="size-8"
              className="pointer-events-none absolute -bottom-2 -right-2"
            />
          </span>
          <div className="min-w-0 flex-1">
            <h1 className="gold-title font-display text-2xl tracking-wide sm:text-3xl">
              {character.name}
            </h1>
            <p className="mt-1 text-sm text-stone-400">
              <span className="mr-1.5 inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-400/10 py-0.5 pl-0.5 pr-2 text-[11px] text-amber-200">
                <GameIcon icon={{ kind: "glyph", key: "rest-level-up" }} size="size-5" />
                {t("Level {level}", { level: character.level })}
              </span>
              {contentName("species", character.raceLabel ?? titleCase(character.race), locale)}{" "}
              {calling}
              {character.background
                ? ` · ${contentName("backgrounds", character.backgroundLabel ?? titleCase(character.background), locale)}`
                : ""}
            </p>
            {!sheet.portrait && character.portraitStatus === "failed" ? (
              <p className="reveal mt-1 text-xs text-stone-500">{t("Portrait couldn't be generated.")}</p>
            ) : null}
            {/* Each campaign holds its own copy of this sheet, so one library
                entry can be at several tables at once. Naming them is what
                makes "which game is this one in?" answerable. */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {character.campaigns?.length ? (
                character.campaigns.map((assignment) => (
                  <Link
                    key={assignment.campaignId}
                    href={
                      assignment.kind === "workshop"
                        ? `/workshop/${assignment.campaignId}`
                        : `/campaigns/${assignment.campaignId}`
                    }
                    className="motion-press inline-flex min-h-8 max-w-full items-center gap-1 rounded-full border border-stone-600/60 bg-stone-900/60 py-0.5 pl-1 pr-2.5 text-xs text-stone-300 transition-colors hover:border-amber-500/40 hover:text-amber-100"
                  >
                    <GameIcon
                      icon={{ kind: "glyph", key: assignment.kind === "workshop" ? "system-storyboard" : "tab-campaigns" }}
                      size="size-6"
                    />
                    <span className="truncate">{assignment.title}</span>
                  </Link>
                ))
              ) : (
                <span className="text-xs text-stone-500">{t("Not in a campaign yet.")}</span>
              )}
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-amber-500/15 pt-3">
          {/* A phone's row is too narrow for three lettered buttons side by
              side: they shrank until their words were cut ("E IN A CAM").
              There the first takes a row with the menu, and the other two
              share the next without their glyphs. */}
          <button type="button" onClick={() => setSeating(true)} className={cn(ui.btnPrimary, "order-1 min-w-0 flex-1 basis-[calc(100%-3rem)] sm:order-none sm:flex-none sm:basis-auto")}>
            <GameIcon icon={{ kind: "glyph", key: "tab-campaigns" }} size="size-6" />{" "}
            {character.role === "companion" ? t("Bring to a campaign") : t("Use in a campaign")}
          </button>
          {/* Levelling is the change made most often; it opens the level-up
              sheet (backlog F7), only what the next level brings, instead of
              making the player find the level field. */}
          {levelsUp ? (
            <Link
              href={`/characters/${characterId}/edit?levelUp=1`}
              className={cn(ui.btnSecondary, "order-3 min-w-0 flex-1 basis-[calc(50%-0.25rem)] sm:order-none sm:flex-none sm:basis-auto")}
            >
              <GameIcon icon={{ kind: "glyph", key: "rest-level-up" }} size="size-6" className="hidden sm:inline-flex" /> {t("Level up to {level}", { level: character.level + 1 })}
            </Link>
          ) : null}
          <Link href={`/characters/${characterId}/edit`} className={cn(ui.btnSecondary, "order-3 min-w-0 flex-1 basis-[calc(50%-0.25rem)] sm:order-none sm:flex-none sm:basis-auto")}>
            <GameIcon icon={{ kind: "glyph", key: "ui-edit" }} size="size-6" className="hidden sm:inline-flex" /> {t("Edit build")}
          </Link>
          <span className="order-2 inline-flex sm:order-none">
            <KebabMenu
              items={actions}
              label={t("More actions for {name}", { name: character.name, context: "characters.moreActionsAria" })}
              heading={character.name}
              busy={working}
            />
          </span>
          {working || portraitPending ? (
            <span role="status" className="live-in text-xs text-stone-400">
              {pdfBusy
                ? t("Preparing the PDF...")
                : exporting
                  ? t("Exporting...")
                  : cloning
                    ? t("Copying...")
                    : t("Painting the portrait...")}
            </span>
          ) : null}
        </div>
        {exportError ? <p role="alert" className="motion-shake mt-2 text-sm text-red-400">{exportError}</p> : null}
        {exportNote ? <p role="status" className="live-in mt-2 text-sm text-stone-400">{exportNote}</p> : null}
        {portraitError ? <p role="alert" className="motion-shake mt-2 text-sm text-red-400">{portraitError}</p> : null}
      </ContextMenu>

      <OfferCopies>
        <SheetSections sheet={sheet} level={character.level} onExtraFeats={givesFeats ? () => setGifting(true) : undefined} />
      </OfferCopies>
      <div className="mt-4">
        <StorySoFar events={events} />
      </div>

      {seating ? (
        <UseInCampaignDialog
          characterId={characterId}
          characterName={character.name}
          characterLevel={character.level}
          role={character.role}
          seatedIn={(character.campaigns ?? []).map((assignment) => assignment.campaignId)}
          onClose={() => setSeating(false)}
        />
      ) : null}

      {gifting ? (
        <ExtraFeatsDialog<LibraryCharacter>
          characterId={characterId}
          sheet={sheet}
          level={character.level}
          onSaved={setCharacter}
          onClose={() => setGifting(false)}
        />
      ) : null}

      {cropping ? (
        <AvatarCropDialog
          title={t("Portrait for {name}", { name: character.name })}
          onUploaded={(image) => void handlePortraitUploaded(image)}
          onClose={() => setCropping(false)}
        />
      ) : null}
    </main>
  );
}
