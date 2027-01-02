"use client";

import { hasContext } from "@/lib/i18n/translate";
import { attractionWords, openToMore } from "@/lib/attraction";
import { TravelFormation } from "@/app/campaigns/[campaignId]/TravelFormation";
import { PartyStory } from "@/app/campaigns/[campaignId]/PartyStory";
import { PartyTallies } from "@/app/campaigns/[campaignId]/Tallies";
import type { PartyState } from "@/lib/dm/party-logic";
import { ElsewhereBadge, elsewherePlace } from "@/app/campaigns/[campaignId]/ElsewhereBadge";
import { fieldedOf } from "@/lib/player-characters";
import { Bot, Check, Crown, Heart, ImagePlus, PawPrint, Save, Sparkles, UserPlus } from "lucide-react";
import { describeExhaustion } from "@/lib/dm/condition-logic";
import { namesLookup } from "@/lib/battlemap/condition-notes";
import { conditionIconKey } from "@/lib/battlemap/condition-glyphs";
import { acView, conditionDetail, maxHpView, petAwayNote, petConditionDetail } from "@/components/sheet/sheet-state";
import type { PublicEncounter } from "@/lib/db/encounter-view";
import { GameIcon } from "@/components/ui/GameIcon";
import { spellGlyphIcon } from "@/lib/battlemap/spell-glyph-table";
import { SectionHead } from "@/components/ui/SectionHead";
import { PartyStash } from "@/app/campaigns/[campaignId]/PartyStash";
import { PartyGone } from "@/app/campaigns/[campaignId]/PartyGone";
import type { DepartingSheet } from "@/app/campaigns/[campaignId]/departing";
import { KitButton } from "./PanelKit";
import { revealSettingsRow } from "@/app/campaigns/[campaignId]/reveal-settings-row";
import { PartyOrderBar, PartyOrderHandle, usePartyOrder } from "./PartyOrder";
import { useEffect, useId, useState, Suspense, lazy, type ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { useLocale, useT, useTp } from "@/lib/locale";
import { CountPop } from "@/components/ui/Reveal";
import { CharacterPortrait } from "@/lib/ui";
import { CharacterMenu } from "@/app/campaigns/[campaignId]/CharacterMenu";
import { CharacterNotesDialog } from "@/app/campaigns/[campaignId]/CharacterNotesDialog";
import { OfferCopies } from "@/components/MakeItYours";
import { CharacterSheetDialog } from "@/app/campaigns/[campaignId]/CharacterSheetDialog";
import { TradeDialog } from "@/app/campaigns/[campaignId]/TradeDialog";
import { CompanionBuilderDialog } from "@/app/campaigns/[campaignId]/CompanionBuilderDialog";
import { CompanionCommand } from "@/app/campaigns/[campaignId]/CompanionCommand";
import { canLend, PlayedBy } from "@/app/campaigns/[campaignId]/PlayedBy";
import { borrowerOf } from "@/lib/lent-character-logic";
import { decidesRemoval, leaveRefusal } from "@/lib/leave-table-logic";
import { LeaveTableDialog, type LeaveSeats, type LeaveTarget } from "@/app/campaigns/[campaignId]/LeaveTableDialog";
import { CompanionPaintButton } from "@/app/campaigns/[campaignId]/CompanionPaintButton";
import { CompanionKeepButton } from "@/app/campaigns/[campaignId]/CompanionKeepButton";
import { CompanionBondLine, useRomanceBonds } from "@/app/campaigns/[campaignId]/CompanionBondLine";
import { hostOffers, offersImages, useCapabilities } from "@/lib/use-capabilities";
import { offSide, SideBadge } from "@/app/campaigns/[campaignId]/SideBadge";
import { MyDiceButton } from "@/app/campaigns/[campaignId]/MyDiceDialog";
import { DiceLookButton } from "@/components/DiceLookEditor";
import { ExtraFeatAsk } from "@/app/campaigns/[campaignId]/ExtraFeatAsk";
import { CreatureNameDialog, creaturesToName, type NamedCreature } from "@/app/campaigns/[campaignId]/CreatureNameDialog";
import { LeadEditDialog } from "@/app/campaigns/[campaignId]/LeadEditDialog";
import type { CampaignMember } from "@/lib/campaign-types";
import type { Note } from "@/lib/db/notes";
import type { Genre, LastingCompanionBlock } from "@/lib/schemas/game-settings";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { formatModifier } from "@/lib/srd";
import { derivedAsRolled } from "@/lib/srd/derived-as-rolled";
import { resourceDisplayName } from "@/lib/srd/class-resources-fr";
import { sheetResourceName } from "@/lib/srd/class-resources";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { contentName } from "@/lib/content/names";
import { usePackArt } from "@/lib/worlds/use-pack-art";
import { textKey } from "@/lib/language/text-logic";
import { sheetFormFace } from "@/lib/form-face-logic";
import { heroFell, livingHero, switchesHeroes } from "@/lib/characters/fallen-logic";
import { speciesAndClassWords } from "@/lib/characters/class-words";

// The portrait cropper (and its cropping library) loads when a portrait is
// being cropped, not with the table.
const AvatarCropDialog = lazy(() =>
  import("@/app/settings/AvatarCropDialog").then((module) => ({ default: module.AvatarCropDialog })),
);

// Inspiration held (resources.inspiration, used below its one use).
function inspired(sheet: CharacterSheet): boolean {
  const pool = sheet.resources?.inspiration;
  return Boolean(pool && pool.used < pool.max);
}

// Nudges the DM to write an AI companion into the story (the DM decides who
// arrives and how); shown while the table is below its companion cap.
function RequestCompanionButton({ campaignId }: { campaignId: string }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  async function request() {
    setState("sending");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/companions/request`, {
        method: "POST",
      });
      setState(response.ok ? "sent" : "idle");
      if (response.ok) {
        setTimeout(() => setState("idle"), 4_000);
      }
    } catch {
      setState("idle");
    }
  }
  return (
    <KitButton
      tone="secondary"
      onClick={request}
      disabled={state !== "idle"}
      busy={state === "sending"}
      title={t("Ask the GM to write an ally with a real character sheet into the story")}
      className="w-full disabled:opacity-60"
    >
      {state === "sending" ? null : <GameIcon icon={{ kind: "glyph", key: "system-party" }} size="size-5" />}
      {state === "sent" ? t("The GM has been asked") : t("Request a companion")}
    </KitButton>
  );
}

// A player sheet whose library entry is an ally the DM plays came in through
// the wrong door before the doors checked (issue 192). Whoever runs the
// story hands it to the DM: same sheet, same progress, a bot owner and the
// DM's turns from here. The server holds the companion setting and cap;
// when either shuts the door the button says so before it is pressed, with
// the setting to change (issue 209), and the server refuses in the same
// words for a stale page.
function HandToDmButton({
  campaignId,
  sheet,
  blocked,
  onOpenSettings,
}: {
  campaignId: string;
  sheet: CharacterSheet;
  blocked: LastingCompanionBlock | null;
  onOpenSettings?: () => void;
}) {
  const t = useT();
  const [state, setState] = useState<"idle" | "sending">("idle");
  const [error, setError] = useState("");
  const whyId = useId();
  async function adopt() {
    setState("sending");
    setError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/companions/adopt`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sheetId: sheet.id }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.error || t("Could not hand the character to the GM."));
      }
    } catch {
      setError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setState("idle");
    }
  }
  return (
    <div className="reveal mt-2 space-y-1">
      <p className="text-[11px] leading-4 text-amber-200">
        {t("{name} is filed in the library as an ally the GM plays, but sits here as a player's character, so the GM takes no turns for them.", { name: sheet.name })}
      </p>
      {blocked ? (
        <div
          id={whyId}
          key={blocked.code}
          className="reveal space-y-1 rounded-md border border-amber-700/40 bg-amber-950/20 p-2 text-[11px] leading-4 text-stone-300"
        >
          <p>{blocked.reason}</p>
          <p className="text-stone-400">{blocked.remedy}</p>
          {onOpenSettings ? (
            <button
              type="button"
              onClick={() => {
                onOpenSettings();
                revealSettingsRow("allies");
              }}
              className="font-medium text-amber-300 underline decoration-amber-500/40 underline-offset-2 transition-colors hover:text-amber-100"
            >
              {t("Open Table settings")}
            </button>
          ) : null}
        </div>
      ) : null}
      <KitButton
        tone="secondary"
        onClick={adopt}
        disabled={state === "sending" || Boolean(blocked)}
        busy={state === "sending"}
        aria-describedby={blocked ? whyId : undefined}
        title={
          blocked
            ? blocked.reason
            : t("Make this character a party companion: the sheet and its progress stay, the GM plays it from here")
        }
        className="w-full justify-center"
      >
        {state === "sending" ? null : <Bot className="size-3.5" />} {t("Hand to the GM")}
      </KitButton>
      {error ? (
        <p role="alert" className="motion-shake text-[11px] text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// A table below the library character's level saves gear, gold and notes
// only; the library keeps its own level (issue #36), and the button says so
// for a moment instead of a bare "Saved".
function SaveToLibraryButton({ campaignId, sheetId }: { campaignId: string; sheetId: string }) {
  const t = useT();
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [keptLevel, setKeptLevel] = useState<number | null>(null);
  async function save() {
    setState("saving");
    try {
      // The card's own sheet: a player fielding several has a button on each.
      const response = await fetch(`/api/campaigns/${campaignId}/sheet/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: sheetId }),
      });
      const data = response.ok ? await response.json().catch(() => ({})) : {};
      const kept = typeof data.keptLevel === "number" ? data.keptLevel : null;
      setKeptLevel(kept);
      setState(response.ok ? "saved" : "idle");
      if (response.ok) {
        setTimeout(() => {
          setState("idle");
          setKeptLevel(null);
        }, kept === null ? 2_000 : 5_000);
      }
    } catch {
      setState("idle");
    }
  }
  return (
    <div className="space-y-1">
      <KitButton onClick={save} disabled={state === "saving"} busy={state === "saving"} title={t("Save level, gear, and spells back to your character library. A character above this table's level keeps its own level; gear, gold and notes still save.")} className="w-full justify-center">
        {state === "saved" ? (
          <>
            <Check className="motion-pop size-3.5 text-emerald-400" /> {keptLevel === null ? t("Saved", { context: "table.party.saved" }) : t("Gear and notes saved")}
          </>
        ) : state === "saving" ? (
          t("Save to library")
        ) : (
          <>
            <Save className="size-3.5" /> {t("Save to library")}
          </>
        )}
      </KitButton>
      {state === "saved" && keptLevel !== null ? (
        <p className="reveal text-center text-[11px] text-amber-200">
          {t("Level {level} kept in your library; this table is below it.", { level: keptLevel })}
        </p>
      ) : null}
    </div>
  );
}

export function PartyPanel({
  sheets,
  meUserId,
  departing = [],
  goneRefreshKey = 0,
  spotlightUserIds = [],
  onlineUserIds = [],
  embedded = false,
  steersStory = false,
  lendSeats,
  leaveSeats,
  leadUserId = "",
  canTransferLead = false,
  notes = [],
  members = [],
  refreshNotes,
  onMessageUser,
  realDiceAllowed = false,
  encumbranceRule = false,
  inCombat = false,
  encounter = null,
  campaignId = "",
  companionsAvailable = false,
  companionBuildAvailable = false,
  companionBlock = null,
  onOpenSettings,
  humanDmTable = false,
  companionGenre,
  companionWorldPack,
  companionLevel = 1,
  worldPack = "",
  lights = {},
  activeSheetId = "",
  multiCharacter = "off",
  levelUpLevel = null,
  onLevelUp,
  party,
  arrangesFormation = false,
  runsTable = false,
  partyStory,
  romanceNotes = false,
}: {
  sheets: CharacterSheet[];
  meUserId: string;
  // Lasting companions whose sheet just went (issue 503), and the key the
  // Gone list reads itself again on (PartyGone.tsx), as a companion's
  // romance line does (issue 640): both move with relationships_updated.
  departing?: readonly DepartingSheet[];
  goneRefreshKey?: number;
  // A person runs this table and it plays romance (issue 501): the DM's
  // cards say who each character is drawn to and who is open to advances
  // from NPCs, since no AI turn rolls for one here and the console is
  // where the DM makes the move.
  romanceNotes?: boolean;
  // The party record, for the travel formation, and whether this seat
  // arranges it (the party lead, or the DM seat where a person runs it).
  party?: PartyState;
  arrangesFormation?: boolean;
  // This seat runs the game (the GM seat), so it moves things in and out of
  // the party stash for any character.
  runsTable?: boolean;
  // Why this party is together (PartyStory.tsx), at a table that plays: who
  // may write it. Left out (a workshop), no card.
  partyStory?: { canWrite: boolean };
  // A level-up the experience has earned and nobody has taken yet: the
  // owner's card offers it.
  levelUpLevel?: number | null;
  onLevelUp?: () => void;
  // The table's optional encumbrance rule; the sheet only warns about a
  // heavy pack when the rule that penalizes it is actually on.
  encumbranceRule?: boolean;
  spotlightUserIds?: string[];
  // Who has the campaign open in a live tab (presence). Shown to every seat:
  // who is at the table is not a secret from anyone.
  onlineUserIds?: string[];
  embedded?: boolean;
  steersStory?: boolean;
  // The seats that say who may hand a player's character to another player
  // for a while (issue 997, PlayedBy), on a host that offers it. Absent:
  // the picker is not drawn.
  lendSeats?: ComponentProps<typeof PlayedBy>["seats"];
  // The seats that say who may leave this table and who removes a player
  // from it (issue 997, LeaveTableDialog), on a host that offers it. Absent:
  // neither is offered and the Gone list shows no controls.
  leaveSeats?: LeaveSeats;
  leadUserId?: string;
  canTransferLead?: boolean;
  notes?: Note[];
  members?: CampaignMember[];
  refreshNotes?: () => Promise<void>;
  onMessageUser?: (userId: string) => void;
  realDiceAllowed?: boolean;
  // Active encounter: the owner's counter steppers lock the recover side.
  inCombat?: boolean;
  // The fight as the engine projects it: whose turn it is, and the names a
  // condition's "until X's turn" or "from X" may show.
  encounter?: PublicEncounter | null;
  // AI companions: when a party or guest slot is free, show the request button.
  campaignId?: string;
  companionsAvailable?: boolean;
  // Manual build (lasting party companion) is offered only when the table
  // allows party companions and a party slot is free.
  companionBuildAvailable?: boolean;
  // Why a lasting party companion cannot join now, and how to allow one
  // (game-settings.ts lastingCompanionBlock): said beside Hand to the DM.
  companionBlock?: LastingCompanionBlock | null;
  // Opens the Settings tab, where that setting lives.
  onOpenSettings?: () => void;
  // A person runs this table. There is no AI to ask for an ally, so the
  // request button goes and the build button is the only door left; it is
  // also the door that lets a human DM hold a character sheet of their own.
  humanDmTable?: boolean;
  companionGenre?: Genre;
  // The table's world pack, handed to the companion builder.
  companionWorldPack?: string;
  companionLevel?: number;
  // The campaign's world pack, whose art stands in for an unpainted portrait.
  worldPack?: string;
  // A carried light burning down, by character id
  // (docs/vtt-parity-implementation-plan.md 7.3).
  lights?: Record<string, { remaining: number; total: number }>;
  // Several characters per player (11.3): which of mine is in play.
  activeSheetId?: string;
  multiCharacter?: "off" | "one_active" | "all_active";
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const packArt = usePackArt(worldPack);
  // A companion's "Paint a portrait" only where the server can paint, and
  // where the host has the route (an app's screens may be newer than it).
  const capabilities = useCapabilities();
  const canPaint = offersImages(capabilities) && hostOffers(capabilities, "companionPortrait");
  const canKeep = hostOffers(capabilities, "keepCompanion");
  // Where each companion's romances stand, for its card (issue 640).
  const bonds = useRomanceBonds(campaignId, goneRefreshKey, sheets.some((sheet) => sheet.isCompanion));
  const [editingSheetId, setEditingSheetId] = useState("");
  const [viewingSheetId, setViewingSheetId] = useState("");
  const [croppingSheetId, setCroppingSheetId] = useState("");
  const [notesSheetId, setNotesSheetId] = useState("");
  const [buildingCompanion, setBuildingCompanion] = useState(false);
  const [tradingWithId, setTradingWithId] = useState("");
  // The card whose "Played by" picker the menu opened (issue 997).
  const [lendingSheetId, setLendingSheetId] = useState("");
  const [switching, setSwitching] = useState("");
  const [switchError, setSwitchError] = useState("");
  const tradingWith = sheets.find((sheet) => sheet.id === tradingWithId);
  const myOwn = sheets.filter((sheet) => sheet.userId === meUserId && !sheet.isCompanion);
  const mySheet = myOwn.find((sheet) => sheet.id === activeSheetId) ?? myOwn[0];
  const myMember = members.find((member) => member.userId === meUserId);
  // Each viewer's own order for the cards (issue 240): display only, kept
  // on their membership so it follows their account.
  const order = usePartyOrder({ campaignId, member: myMember, cards: sheets });

  async function playAs(sheetId: string) {
    setSwitching(sheetId);
    try {
      setSwitchError("");
      const response = await fetch(`/api/campaigns/${campaignId}/sheet/switch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ characterId: sheetId }) });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        setSwitchError(result.error || t("Could not select the character."));
      }
    } catch {
      setSwitchError(t("Could not reach the server.", { context: "table.unreachable" }));
    } finally {
      setSwitching("");
    }
  }
  // The pet or steed being named, and whether this host can (pet-name.ts).
  const [naming, setNaming] = useState<NamedCreature | null>(null);
  const namesPets = hostOffers(capabilities, "petNames");
  // Who is being asked about on their way out, and a departed player's
  // character open in Adjust from the Gone list.
  const [leaving, setLeaving] = useState<LeaveTarget | null>(null);
  const [goneSheet, setGoneSheet] = useState<CharacterSheet | null>(null);
  const [goneEdits, setGoneEdits] = useState(0);
  const decidesGone = Boolean(leaveSeats && decidesRemoval(leaveSeats, meUserId));
  const leaveTargetFor = (userId: string): LeaveTarget => ({
    userId,
    username: members.find((member) => member.userId === userId)?.username ?? "",
    heroes: sheets.filter((entry) => entry.userId === userId && !entry.isCompanion).map((entry) => entry.name),
  });
  const editingSheet = sheets.find((sheet) => sheet.id === editingSheetId);
  const viewingSheet = sheets.find((sheet) => sheet.id === viewingSheetId);
  const croppingSheet = sheets.find((sheet) => sheet.id === croppingSheetId);
  const notesSheet = sheets.find((sheet) => sheet.id === notesSheetId);
  // Who a condition's metadata may name: the party, and the fight's order as
  // this viewer sees it.
  const conditionNames = [
    ...sheets.map((entry) => ({ id: entry.id, name: entry.name })),
    ...(encounter?.order ?? []).map((entry) => ({ id: entry.id, name: entry.name })),
  ];
  const nameOf = namesLookup(conditionNames);
  const Wrapper = embedded ? "div" : "aside";

  // Safety net for the Radix dropdown-opens-dialog race: whenever every
  // dialog owned by this panel is closed, body pointer-events must be back;
  // a stranded pointer-events:none makes the whole page unclickable.
  const anyDialogOpen = Boolean(
    editingSheetId || viewingSheetId || croppingSheetId || notesSheetId || buildingCompanion || leaving || goneSheet || naming,
  );
  useEffect(() => {
    if (!anyDialogOpen && document.body.style.pointerEvents === "none") {
      document.body.style.pointerEvents = "";
    }
  }, [anyDialogOpen]);

  // A companion's sheet is owned by its bot, so the route needs to be told
  // which sheet is meant; a player's own sheet is found from the session.
  async function setPortrait(sheet: CharacterSheet, url: string) {
    await fetch(`/api/campaigns/${sheet.campaignId}/sheet`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        sheet.userId === meUserId
          ? { characterId: sheet.id, portrait: { url } }
          : { sheetId: sheet.id, portrait: { url } },
      ),
    });
  }
  return (
    <Wrapper
      className={cn(
        embedded
          ? "stagger-up space-y-3"
          : "stagger-up hidden w-64 shrink-0 space-y-3 overflow-y-auto border-l border-stone-800 p-3 lg:block",
      )}
    >
      {embedded ? null : (
        <SectionHead title={t("Party")} glyph="tab-party" level="h2" aside={sheets.length} />
      )}
      {switchError ? <p role="alert" className="text-sm text-red-300">{switchError}</p> : null}
      <PartyOrderBar
        count={campaignId && myMember ? sheets.length : 0}
        arranging={order.arranging}
        custom={order.custom}
        error={order.error}
        onToggle={() => order.setArranging(!order.arranging)}
        onReset={order.reset}
      />
      {order.ordered.map((sheet, cardIndex) => {
        const derived = derivedAsRolled(sheet);
        const mine = sheet.userId === meUserId;
        // Companions belong to nobody at the table, so their portrait is
        // whoever runs the story's to set (uploaded, since the render that
        // would have painted one needs an image backend the server may lack).
        const setsPortrait = mine || (sheet.isCompanion && steersStory);
        // Wild Shape: the beast's pool is what damage actually hits, so the
        // bar tracks it and the druid's own hit points wait in the label.
        const shape = sheet.wildShape;
        // The maximum the engine heals to (exhaustion 4 halves it).
        const hp = maxHpView(t, sheet);
        const hpFraction = shape
          ? shape.beastMaxHp > 0
            ? shape.beastHp / shape.beastMaxHp
            : 0
          : hp.max > 0
            ? sheet.currentHp / hp.max
            : 0;
        const publicNoteCount = notes.filter(
          (note) => note.characterId === sheet.id && note.visibility === "public",
        ).length;
        // A companion that turned on the party, or came back against it,
        // fights on the foes' side of this fight (issue 503): its card says
        // so in the foes' colour, from the server's sides.
        const against = encounter?.sides?.[sheet.id] === "foe";
        return (
          <div
            key={sheet.id}
            data-party-card={sheet.id}
            data-against={against ? "" : undefined}
            data-dragging={order.drag?.id === sheet.id ? "" : undefined}
            data-drop={order.drag?.over?.id === sheet.id ? order.drag.over.side : undefined}
            data-moved={order.moved === sheet.id ? "" : undefined}
            className={cn(
              "party-card panel rounded-xl p-3 transition-[box-shadow,border-color] duration-300",
              mine && "ornate border-amber-600/40",
              against && "border-rose-500/60 ring-1 ring-rose-500/50",
              spotlightUserIds.includes(sheet.userId) &&
                "border-amber-500/70 ring-1 ring-amber-500/60 shadow-glow-gold-strong",
            )}
          >
            <div className="tap-row flex items-start gap-1">
              {order.arranging ? (
                <PartyOrderHandle
                  id={sheet.id}
                  name={sheet.name}
                  index={cardIndex}
                  count={order.ordered.length}
                  drag={order.drag}
                  onMove={order.move}
                  onPlace={order.place}
                  onDrag={order.setDrag}
                />
              ) : null}
              <button
                type="button"
                onClick={() => setViewingSheetId(sheet.id)}
                title={t("View full character sheet")}
                className="party-card-heading flex min-w-0 flex-1 items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40 motion-press"
              >
              <CharacterPortrait
                // In another form the card draws the form, as the board and
                // the tracker do, beside the line that names it below.
                url={sheetFormFace(sheet, companionGenre) ?? sheet.portrait?.url}
                fallback={packArt.characterUrl({ race: sheet.race, class: sheet.class })}
                look={{ race: sheet.race, class: sheet.class, gender: sheet.gender }}
                alt={sheet.name}
                size="size-12"
                className="party-card-portrait border-amber-500/30 shadow-glow-gold"
              />
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 font-medium">
                  <span className="truncate">{sheet.name}</span>
                  <SideBadge side={offSide(encounter, sheet.id, "pc")} />
                  {lights[sheet.id] ? <LightBar light={lights[sheet.id]} /> : null}
                  {mine && myOwn.length > 1 && switchesHeroes(myOwn, multiCharacter) && (multiCharacter !== "off" || !heroFell(sheet)) ? (
                    mySheet?.id === sheet.id ? (
                      <span className="eyebrow rounded-sm border border-amber-500/50 bg-amber-400/10 px-1 text-(length:--text-caps) text-amber-300">{t("playing")}</span>
                    ) : (
                      <span
                        role="button"
                        tabIndex={0}
                        aria-disabled={switching === sheet.id}
                        // The chip sits inside the card's own button; its press is
                        // its own, or taking a seat would also open the sheet.
                        onClick={(event) => {
                          event.stopPropagation();
                          if (switching !== sheet.id) void playAs(sheet.id);
                        }}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter" && event.key !== " ") return;
                          event.preventDefault();
                          event.stopPropagation();
                          if (switching !== sheet.id) void playAs(sheet.id);
                        }}
                        className="eyebrow inline-flex cursor-pointer items-center rounded-sm border border-stone-600 px-1 text-(length:--text-caps) text-stone-300 transition-colors duration-[var(--dur-quick,150ms)] hover:border-amber-500/60 hover:text-amber-200 aria-disabled:opacity-50 motion-press"
                      >
                        {t("Play as")}
                      </span>
                    )
                  ) : null}
                  {!sheet.isCompanion && onlineUserIds.includes(sheet.userId) ? (
                    <span
                      title={t("Online now")}
                      className="size-2 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_4px_rgba(52,211,153,0.7)]"
                    />
                  ) : null}
                  {sheet.userId === leadUserId ? (
                    <Crown className="size-3.5 shrink-0 text-amber-300" aria-label={t("Party lead")} />
                  ) : null}
                  {sheet.isCompanion && !offSide(encounter, sheet.id, "pc") ? (
                    <Bot
                      className="size-3.5 shrink-0 text-sky-300"
                      aria-label={t("AI companion", { context: "table.party.companion" })}
                    />
                  ) : null}
                </span>
                <span className="block text-xs text-stone-400">
                  {speciesAndClassWords(sheet, locale)}
                </span>
                {/* A party that split up: who is not where the story is. */}
                {elsewherePlace(party?.away, sheet.id, sheets) !== null ? (
                  <span className="mt-0.5 flex min-w-0">
                    <ElsewhereBadge place={elsewherePlace(party?.away, sheet.id, sheets)} />
                  </span>
                ) : null}
              </span>
              </button>
              {publicNoteCount ? (
                <KitButton
                  onClick={() => setNotesSheetId(sheet.id)}
                  title={tp("{count} party note on {name}", "{count} party notes on {name}", { count: publicNoteCount, name: sheet.name })}
                  className="shrink-0 gap-0.5 rounded-full px-1.5 py-0.5 text-[11px]"
                >
                  <GameIcon icon={{ kind: "glyph", key: "tab-notes" }} size="size-4" /> {publicNoteCount}
                </KitButton>
              ) : null}
              <CharacterMenu
                sheet={sheet}
                steersStory={steersStory}
                leadUserId={leadUserId}
                canTransferLead={canTransferLead}
                onViewSheet={() => setViewingSheetId(sheet.id)}
                onNotes={() => setNotesSheetId(sheet.id)}
                onAdjust={() => setEditingSheetId(sheet.id)}
                onMessage={
                  onMessageUser && !mine && !sheet.isCompanion
                    ? () => onMessageUser(sheet.userId)
                    : undefined
                }
                onTrade={mySheet && sheet.id !== mySheet.id ? () => setTradingWithId(sheet.id) : undefined}
                onLend={
                  campaignId && lendSeats && !sheet.isCompanion && !borrowerOf(sheet) && canLend(sheet, sheets, members, lendSeats, meUserId)
                    ? () => setLendingSheetId((open) => (open === sheet.id ? "" : sheet.id))
                    : undefined
                }
                creatures={creaturesToName(sheet)}
                onNameCreature={
                  campaignId && namesPets && (steersStory || mine || myOwn.some((own) => own.id === sheet.summon?.casterId)) ? setNaming : undefined
                }
                onLeave={campaignId && leaveSeats && mine && !sheet.isCompanion && meUserId !== leaveSeats.ownerUserId ? () => setLeaving(leaveTargetFor(meUserId)) : undefined}
                onRemove={
                  campaignId &&
                  leaveSeats &&
                  decidesGone &&
                  !mine &&
                  !sheet.isCompanion &&
                  // Only where it can be done: not the player who started
                  // the table, nor the seat that has to be handed on first.
                  !leaveRefusal({
                    seats: leaveSeats,
                    askedBy: meUserId,
                    target: sheet.userId,
                    targetIsMember: members.some((member) => member.userId === sheet.userId),
                  })
                    ? () => setLeaving(leaveTargetFor(sheet.userId))
                    : undefined
                }
                canModerate={!mine && !sheet.isCompanion}
                canMute={canTransferLead && !mine && !sheet.isCompanion}
                muted={Boolean(
                  members.find((member) => member.userId === sheet.userId)?.muted,
                )}
              />
            </div>

            {campaignId ? <ExtraFeatAsk campaignId={campaignId} sheet={sheet} steersStory={steersStory} className="mt-2" /> : null}
            {romanceNotes ? <RomanceNote sheet={sheet} /> : null}
            {sheet.isCompanion ? <CompanionBondLine name={sheet.name} bonds={bonds} /> : null}

            {shape ? (
              <div
                className="mt-2 flex items-center gap-1.5 rounded-md border border-lime-800/60 bg-lime-950/40 px-2 py-1 text-xs text-lime-300"
                title={t("Wild Shaped: damage hits the beast's hit points first. {name}'s own {current}/{max} waits for them when the form breaks.", { name: sheet.name, current: sheet.currentHp, max: hp.max })}
              >
                <PawPrint className="size-3.5 shrink-0" />
                <span className="truncate capitalize">{shape.form}</span>
              </div>
            ) : null}

            <div className="mt-2 flex items-center gap-2 text-sm">
              <Heart className={cn("size-4", shape ? "text-lime-400" : "text-red-400")} />
              <div className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-stone-800/80 shadow-[0_1px_2px_rgba(4,2,12,0.6)_inset]">
                {/* The shine is its own keyed layer, so it replays on a change
                    while the fill below stays mounted and eases to its width. */}
                <span
                  key={`hp-${sheet.currentHp}`}
                  data-changed=""
                  aria-hidden="true"
                  className="motion-bar pointer-events-none absolute inset-0 z-[1] rounded-full"
                />
                <div
                  className={cn(
                    "h-full rounded-full transition-[width] duration-500 ease-snap",
                    shape
                      ? "bg-gradient-to-r from-lime-700 to-lime-400"
                      : hpFraction > 0.5
                        ? "bg-gradient-to-r from-emerald-600 to-emerald-400"
                        : hpFraction > 0.25
                          ? "bg-gradient-to-r from-amber-600 to-amber-400"
                          : "bg-gradient-to-r from-red-700 to-ember-500",
                  )}
                  style={{ width: `${Math.max(0, Math.min(1, hpFraction)) * 100}%` }}
                />
              </div>
              {shape ? (
                <span
                  className="font-mono text-xs text-lime-300"
                  title={t("Beast form hit points. {name}'s own: {current}/{max}", { name: sheet.name, current: sheet.currentHp, max: hp.max })}
                >
                  {shape.beastHp}
                  {sheet.tempHp ? `+${sheet.tempHp}` : ""}/{shape.beastMaxHp}
                </span>
              ) : (
                <CountPop value={`${sheet.currentHp}+${sheet.tempHp}/${hp.max}`} className={cn("font-mono text-xs", hp.note && "text-orange-300")}>
                  <span title={hp.note ?? undefined}>
                    {sheet.currentHp}
                    {sheet.tempHp ? `+${sheet.tempHp}` : ""}/{hp.max}
                  </span>
                </CountPop>
              )}
            </div>

            {shape ? (
              <div className="reveal mt-1 text-right font-mono text-[10px] text-stone-500">
                {t("own {hp}", { hp: `${sheet.currentHp}/${hp.max}` })}
              </div>
            ) : null}

            {(sheet.pets ?? []).map((pet) => {
              const away = petAwayNote(pet);
              return (
                <div key={pet.name} className={cn("mt-1", away && "opacity-60")}>
                  <div className="flex items-center justify-between text-[10px] text-stone-400" title={away ?? (pet.notes || pet.form)}>
                    <span className="flex min-w-0 items-center gap-1 truncate">
                      <PawPrint className="size-3 shrink-0 text-stone-500" />
                      {pet.name}
                      {textKey(pet.name) !== textKey(pet.form) ? ` (${pet.form}${pet.creatureType ? `, ${pet.creatureType}` : ""})` : pet.creatureType ? ` (${pet.creatureType})` : ""}
                    </span>
                    {away ? (
                      <span className="shrink-0 italic">{away}</span>
                    ) : (
                      <span className={cn("font-mono", pet.hp <= 0 && "text-red-400")}>
                        {pet.hp}/{pet.maxHp}
                      </span>
                    )}
                  </div>
                  {/* What holds the pet (Hold Monster's paralysis, a net), with
                      what is left of it, as the character's own chips read. */}
                  {pet.conditions?.length ? (
                    <div className="mt-0.5 flex flex-wrap gap-1 pl-4">
                      {pet.conditions.map((condition) => {
                        const detail = petConditionDetail(sheet, pet, condition, nameOf, hasContext(locale, "ability.option") ? t : undefined);
                        return (
                          <span
                            key={condition}
                            className="motion-pop inline-flex max-w-full items-center gap-1 rounded-full bg-red-950 px-1.5 py-0.5 text-[10px] text-red-300"
                            title={detail ? `${pet.name}: ${conditionWord(condition, t, locale)} (${detail})` : `${pet.name}: ${conditionWord(condition, t, locale)}`}
                          >
                            <GameIcon icon={{ kind: "condition", key: conditionIconKey(condition) }} size="size-3" className="border-red-800/60" />
                            {conditionWord(condition, t, locale)}
                            {detail ? <span className="truncate text-red-300/70">({detail})</span> : null}
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {/* A track beside hit points is no dying (death-logic.ts isDying):
                a revert that gave the hit points back read "Dying" at full
                health (issue 968). Death shows whatever the hit points. */}
            {sheet.deathSaves && (sheet.deathSaves.dead || sheet.currentHp <= 0) ? (
              <div
                className={cn(
                  "mt-1.5 flex items-center gap-2 rounded-lg border px-2 py-1.5",
                  sheet.deathSaves.dead
                    ? "border-stone-700/60 bg-stone-950/60"
                    : sheet.deathSaves.stable
                      ? "border-amber-700/50 bg-amber-950/20"
                      : "death-beat border-red-700/60 bg-red-950/30",
                )}
              >
                <GameIcon icon={{ kind: "glyph", key: "rest-death-save" }} size="size-6" className="border-red-800/60" />
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide",
                    sheet.deathSaves.dead
                      ? "border-stone-600 bg-stone-900 text-stone-400"
                      : sheet.deathSaves.stable
                        ? "border-amber-700 bg-amber-950/40 text-amber-300"
                        : "border-red-700 bg-red-950/50 text-red-300",
                  )}
                >
                  {sheet.deathSaves.dead ? t("Dead") : sheet.deathSaves.stable ? t("Stable", { context: "table.party.stable" }) : t("Dying")}
                </span>
                {!sheet.deathSaves.dead && !sheet.deathSaves.stable ? (
                  <span className="flex items-center gap-1.5" title={t("Death saves: successes and failures")}>
                    <span className="flex gap-1.5">
                      {[0, 1, 2].map((pip) => (
                        <span
                          key={`s${pip}`}
                          className={cn(
                            "size-3 rotate-45 rounded-[3px] border transition-colors duration-300",
                            pip < sheet.deathSaves!.successes
                              ? "motion-pop border-amber-300 bg-gradient-to-br from-amber-100 to-amber-500 shadow-[0_0_8px_rgba(212,171,58,0.6)]"
                              : "border-stone-600 bg-transparent",
                          )}
                        />
                      ))}
                    </span>
                    <span className="flex gap-1.5">
                      {[0, 1, 2].map((pip) => (
                        <span
                          key={`f${pip}`}
                          className={cn(
                            "size-3 rotate-45 rounded-[3px] border transition-colors duration-300",
                            pip < sheet.deathSaves!.failures
                              ? "motion-pop border-red-400 bg-gradient-to-br from-red-500 to-stone-950 shadow-[0_0_8px_rgba(220,38,38,0.55)]"
                              : "border-stone-600 bg-transparent",
                          )}
                        />
                      ))}
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}

            {/* One line of figures, not three boxes: a party of five was
                fifteen bordered wells down the panel, each with a glyph too
                small to read. The label is small caps, the figure is the
                thing read. */}
            <div className="party-card-stats mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
              {(
                [
                  ["AC", String(acView(sheet).ac)],
                  ["PP", String(derived.passivePerception)],
                  ["Init", formatModifier(derived.initiative)],
                ] as const
              ).map(([statLabel, statValue]) => (
                <span
                  key={statLabel}
                  className={cn("inline-flex items-baseline gap-1.5", shape && statLabel === "AC" && "text-lime-300")}
                  title={
                    statLabel === "AC" ? (acView(sheet, t).note ?? undefined) : undefined
                  }
                >
                  <span className="eyebrow text-(length:--text-caps) text-stone-500">{({ "AC": t("AC"), "PP": t("PP"), "Init": t("Init") } as Record<string, string>)[statLabel] ?? String(statLabel)}</span>
                  <span className={cn("font-mono text-[13px]", shape && statLabel === "AC" ? "text-lime-300" : "text-stone-100")}>{statValue}</span>
                </span>
              ))}
            </div>

            {Object.keys(sheet.resources ?? {}).length ? (
              <div className="stagger-pop mt-1.5 flex flex-wrap gap-1">
                {Object.entries(sheet.resources).map(([id, state]) => (
                  <span
                    key={id}
                    className="rounded-full border border-stone-700/50 bg-stone-950/60 px-2 py-0.5 text-[10px] text-stone-300"
                    title={t("Limited-use resource: remaining/max")}
                  >
                    {resourceDisplayName(id, locale) ?? t(sheetResourceName(id, sheet))} {state.max - state.used}/{state.max}
                  </span>
                ))}
              </div>
            ) : null}

            {sheet.conditions.length || sheet.concentratingOn || (sheet.exhaustion ?? 0) > 0 || inspired(sheet) ? (
              <div className="stagger-pop mt-1.5 flex flex-wrap gap-1">
                {(sheet.exhaustion ?? 0) > 0 ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-orange-950 px-2 py-0.5 text-xs text-orange-300"
                    title={t("{why}. A long rest lowers it by one.", { why: describeExhaustion(sheet.exhaustion ?? 0) })}
                  >
                    <GameIcon icon={{ kind: "glyph", key: "rest-exhaustion" }} size="size-4" />
                    {t("exhaustion {level}", { level: sheet.exhaustion })}
                  </span>
                ) : null}
                {sheet.conditions.map((condition) => {
                  // Rounds, "until Kael's turn", "save ends (WIS 13)", "from
                  // Goblin 2": what the engine stored with the condition.
                  const detail = conditionDetail(sheet, condition, nameOf, t);
                  return (
                    <span
                      key={condition}
                      className="motion-pop inline-flex max-w-full items-center gap-1 rounded-full bg-red-950 px-2 py-0.5 text-xs text-red-300"
                      title={detail || undefined}
                    >
                      <GameIcon icon={{ kind: "condition", key: conditionIconKey(condition) }} size="size-4" className="border-red-800/60" />
                      {/* The name keeps its width and the detail gives way: "fatigue 2" broke over two lines. */}
                      <span className="max-w-full shrink-0">{conditionWord(condition, t, locale)}</span>
                      {detail ? <span className="truncate text-red-300/70">({detail})</span> : null}
                    </span>
                  );
                })}
                {inspired(sheet) ? (
                  <span
                    className="motion-pop inline-flex items-center gap-1 rounded-full bg-amber-950 px-2 py-0.5 text-xs text-amber-200"
                    title={t("Inspiration: spent for advantage on one attack, save or check.")}
                  >
                    <GameIcon icon={{ kind: "glyph", key: "rest-inspiration" }} size="size-4" />
                    {t("Inspiration")}
                  </span>
                ) : null}
                {sheet.concentratingOn ? (
                  <span
                    className="inline-flex items-center gap-1 rounded-full bg-sky-950 px-2 py-0.5 text-xs text-sky-300"
                    title={t("Concentrating on this spell")}
                  >
                    <GameIcon icon={spellGlyphIcon(sheet.concentratingOn)} size="size-4" />
                    {contentName("spells", sheet.concentratingOn, locale)}
                  </span>
                ) : null}
              </div>
            ) : null}

            {mine && !sheet.isCompanion && levelUpLevel && onLevelUp && levelUpLevel > sheet.level ? (
              <KitButton
                tone="primary"
                onClick={onLevelUp}
                title={t("You have the experience for a new level")}
                className="reveal mt-2 w-full justify-center"
              >
                <Sparkles className="size-3.5" /> {t("Level up to {level}", { level: levelUpLevel })}
              </KitButton>
            ) : null}

            {campaignId && lendSeats && !sheet.isCompanion ? (
              <PlayedBy campaignId={campaignId} sheet={sheet} sheets={sheets} members={members} meUserId={meUserId} seats={lendSeats} open={lendingSheetId === sheet.id} />
            ) : null}

            {campaignId && sheet.isCompanion && !sheet.summon && !offSide(encounter, sheet.id, "pc") ? (
              <CompanionCommand
                campaignId={campaignId}
                sheet={sheet}
                sheets={sheets}
                members={members}
                meUserId={meUserId}
                canChoose={steersStory}
              />
            ) : null}

            {campaignId && steersStory && !sheet.isCompanion && sheet.libraryRole === "companion" ? (
              <HandToDmButton campaignId={campaignId} sheet={sheet} blocked={companionBlock} onOpenSettings={onOpenSettings} />
            ) : null}

            {setsPortrait ? (
              <div className="party-card-actions reveal mt-2 space-y-1.5">
                {/* Hit points are driven by the server rules engines now, so
                    there is no manual HP stepper here; the lead's Adjust
                    dialog remains for corrections. */}
                <KitButton onClick={() => setCroppingSheetId(sheet.id)} className="w-full justify-center">
                  <ImagePlus className="size-3.5" />
                  {sheet.portrait ? t("Change portrait") : t("Add portrait")}
                </KitButton>
                {campaignId && sheet.isCompanion && steersStory && canPaint ? (
                  <CompanionPaintButton campaignId={campaignId} sheet={sheet} />
                ) : null}
                {campaignId && sheet.isCompanion && steersStory && canKeep && sheet.companionKind === "party" && !sheet.summon ? (
                  <CompanionKeepButton campaignId={campaignId} sheet={sheet} />
                ) : null}
                {mine ? <DiceLookButton /> : null}
                {/* Who rolls this player's dice: server, digital or physical
                    (the dice picker). On their own character's card only. */}
                {mine && myMember && !sheet.isCompanion ? (
                  <MyDiceButton campaignId={sheet.campaignId} member={myMember} realDiceAllowed={realDiceAllowed} />
                ) : null}
                {mine && sheet.libraryCharacterId ? (
                  <SaveToLibraryButton campaignId={sheet.campaignId} sheetId={sheet.id} />
                ) : null}
              </div>
            ) : null}

          </div>
        );
      })}

      {/* What the party carries together (issue #1593), at a table that plays. */}
      {partyStory && campaignId && party && hostOffers(capabilities, "partyStash") ? (
        <PartyStash campaignId={campaignId} party={party} sheets={sheets} meUserId={meUserId} activeSheetId={mySheet?.id ?? ""} runsTable={runsTable} inCombat={inCombat} />
      ) : null}

      {/* Who left the party (issue 503): a departing card dims and files
          under Gone. */}
      {campaignId ? (
        <PartyGone
          campaignId={campaignId}
          departing={departing}
          refreshKey={goneRefreshKey + goneEdits}
          worldPack={worldPack}
          decides={decidesGone}
          onAdjust={setGoneSheet}
        />
      ) : null}

      {campaignId && companionsAvailable && steersStory ? (
        <div className="reveal space-y-1.5">
          {humanDmTable ? null : <RequestCompanionButton campaignId={campaignId} />}
          {companionBuildAvailable ? (
            <KitButton tone="secondary" onClick={() => setBuildingCompanion(true)} title={t("Build a companion yourself with the character creator")} className="w-full">
              <UserPlus className="size-3.5" />
              {t("Build a companion")}
            </KitButton>
          ) : null}
        </div>
      ) : null}

      {/* Who walks first (issue 230): every seat sees it; the lead arranges. */}
      {campaignId ? (
        <TravelFormation
          campaignId={campaignId}
          sheets={fieldedOf(sheets, multiCharacter, (userId) => members.find((member) => member.userId === userId)?.activeCharacterId).filter((sheet) => !heroFell(sheet))}
          party={party}
          meUserId={meUserId}
          arranges={arrangesFormation}
        />
      ) : null}

      {partyStory && campaignId && (party?.backstory || partyStory.canWrite) ? (
        <section className="mt-4 space-y-2">
          <SectionHead title={t("Party story")} glyph="tab-party" level="h3" />
          <PartyStory
            campaignId={campaignId}
            party={party}
            canWrite={partyStory.canWrite}
            hasCharacters={sheets.some((sheet) => !(sheet.isCompanion && sheet.companionKind === "guest"))}
            inPlay
          />
        </section>
      ) : null}

      {/* Who hit hardest, who healed most (Tallies.tsx): at a table that
          plays, never in the workshop. */}
      {partyStory && campaignId ? <PartyTallies campaignId={campaignId} sheets={sheets} onOpen={setViewingSheetId} /> : null}

      {buildingCompanion && campaignId ? (
        <CompanionBuilderDialog
          campaignId={campaignId}
          genre={companionGenre}
          worldPackId={companionWorldPack}
          level={companionLevel}
          humanDm={humanDmTable}
          onClose={() => setBuildingCompanion(false)}
        />
      ) : null}

      {editingSheet ? (
        <LeadEditDialog
          campaignId={editingSheet.campaignId}
          sheet={editingSheet}
          onClose={() => setEditingSheetId("")}
        />
      ) : null}

      {goneSheet ? (
        <LeadEditDialog
          campaignId={goneSheet.campaignId}
          sheet={goneSheet}
          onClose={() => {
            // The row carries the sheet as it was read: read it again.
            setGoneSheet(null);
            setGoneEdits((count) => count + 1);
          }}
        />
      ) : null}

      {leaving && leaveSeats ? (
        <LeaveTableDialog campaignId={campaignId} seats={leaveSeats} meUserId={meUserId} target={leaving} onClose={() => setLeaving(null)} />
      ) : null}

      {viewingSheet ? (
        // A copy counts at the tables its author runs, so only they are
        // offered one from a sheet here.
        <OfferCopies when={Boolean(steersStory)}>
        <CharacterSheetDialog
          sheet={viewingSheet}
          mine={viewingSheet.userId === meUserId}
          steersStory={steersStory}
          // Who corrects a counter: whoever runs the story (the DM, or the
          // lead of an AI table) and the party lead at any table.
          corrects={Boolean(steersStory) || meUserId === leadUserId}
          encumbranceRule={encumbranceRule}
          inCombat={inCombat}
          myTurn={encounter?.acting?.id === viewingSheet.id}
          names={conditionNames}
          portraitFallback={packArt.characterUrl({ race: viewingSheet.race, class: viewingSheet.class })}
          onAdjust={() => {
            // Close the sheet dialog fully before mounting the edit dialog;
            // swapping two modals in one commit can strand the body scroll
            // lock (same family of bug as the dropdown race above).
            const sheetId = viewingSheet.id;
            setViewingSheetId("");
            setTimeout(() => setEditingSheetId(sheetId), 0);
          }}
          onClose={() => setViewingSheetId("")}
        />
        </OfferCopies>
      ) : null}

      {croppingSheet ? (
        <Suspense fallback={null}>
          <AvatarCropDialog
            title={t("{name}'s portrait", { name: croppingSheet.name })}
            onUploaded={(image) => setPortrait(croppingSheet, image.url)}
            onClose={() => setCroppingSheetId("")}
          />
        </Suspense>
      ) : null}

      {campaignId ? <CreatureNameDialog campaignId={campaignId} creature={naming} onClose={() => setNaming(null)} /> : null}
      {tradingWith && mySheet ? (
        <TradeDialog campaignId={campaignId} me={mySheet} them={tradingWith} onClose={() => setTradingWithId("")} />
      ) : null}
      {notesSheet && refreshNotes ? (
        <CharacterNotesDialog
          campaignId={notesSheet.campaignId}
          sheet={notesSheet}
          notes={notes}
          members={members}
          meUserId={meUserId}
          steersStory={steersStory}
          refreshNotes={refreshNotes}
          onClose={() => setNotesSheetId("")}
        />
      ) : null}
    </Wrapper>
  );
}

// A torch burning down: a sliver of ember that shortens as the clock moves,
// and reddens when the last quarter hour is on it.
// The DM's line for one card: who they are drawn to, and whether their
// player opened them to advances. The opt-in reaches only the owner and a
// DM seat (src/lib/dm/sheet-view.ts), so nothing here shows it to anyone else.
function RomanceNote({ sheet }: { sheet: CharacterSheet }) {
  const t = useT();
  const drawn = attractionWords(sheet.attraction);
  // A hero who fell is courted by nobody (issue 657), so the chip goes.
  const open = livingHero(sheet) && Boolean(sheet.openToAdvances);
  // Romance is exclusive unless they are open to more (issue 642).
  const more = openToMore(sheet.attraction);
  if (!drawn && !open && !more) {
    return null;
  }
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-400" data-romance-note={sheet.id}>
      {drawn ? <span>{t("Drawn to {who}", { who: drawn })}</span> : null}
      {more ? <span data-open-relationship-note>{t("Open to more than one partner", { context: "table.party.openToMore" })}</span> : null}
      {open ? (
        <span className="rounded-full border border-rose-500/40 bg-rose-500/10 px-1.5 text-rose-200">{t("Open to advances")}</span>
      ) : null}
    </p>
  );
}

function LightBar({ light }: { light: { remaining: number; total: number } }) {
  const tp = useTp();
  const fraction = light.total > 0 ? Math.max(0, Math.min(1, light.remaining / light.total)) : 0;
  const low = light.remaining <= 15;
  return (
    <span
      role="img"
      title={tp("Light: {count} minute left", "Light: {count} minutes left", { count: light.remaining })}
      aria-label={tp("Light: {count} minute left", "Light: {count} minutes left", { count: light.remaining })}
      className="flex h-1.5 w-8 shrink-0 items-center overflow-hidden rounded-full border border-amber-900/60 bg-stone-900"
    >
      <span
        className={cn("h-full rounded-full transition-[width] duration-700 ease-out", low ? "bg-red-400 animate-pulse" : "bg-amber-400")}
        style={{ width: `${Math.round(fraction * 100)}%` }}
      />
    </span>
  );
}
