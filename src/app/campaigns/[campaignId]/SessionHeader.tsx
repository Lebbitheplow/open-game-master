"use client";

import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { ArrowLeft, Check, Coffee, Lightbulb, LightbulbOff } from "lucide-react";
import { memo, useRef, useState, type ReactNode } from "react";
import { HeaderGlyph } from "@/app/campaigns/[campaignId]/SessionGlyph";
import { GameIcon } from "@/components/ui/GameIcon";
import { Slider } from "@/components/ui/Slider";
import { AccountMenu, AppHomeButton, type AccountMenuUser } from "@/components/AccountMenu";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { useT } from "@/lib/locale";
import type { CampaignClock } from "@/lib/dm/calendar";
import { shortClockWords } from "@/lib/dm/calendar-words";
import { headerButtonClass } from "@/app/campaigns/[campaignId]/headerButton";
import { VoiceDock } from "@/app/campaigns/[campaignId]/VoiceDock";
import { hostOffers, offersStoryModel, useCapabilities } from "@/lib/use-capabilities";
import { useHints, writeHints } from "@/lib/hints-pref";
import { RulebookDialog } from "@/components/rulebook/RulebookDialog";
import type { NarrationAudio } from "@/app/campaigns/[campaignId]/useNarrationAudio";
import type { AmbienceAudio } from "@/app/campaigns/[campaignId]/useAmbienceAudio";
import { SoundControl, type SoundSteering } from "@/app/campaigns/[campaignId]/SoundPanel";
import { LayoutMenu } from "@/app/campaigns/[campaignId]/TableLayoutParts";
import { HeaderPhoneMenu } from "@/app/campaigns/[campaignId]/HeaderPhoneMenu";
import type { LayoutSeat } from "@/app/campaigns/[campaignId]/table-layout-store";
import type { TableBreakControl } from "@/app/campaigns/[campaignId]/TableBreakBanner";
import type { SessionControl } from "@/app/campaigns/[campaignId]/SessionHoldBanner";

// The narration group in the header from sm up: the familiar icon button
// with an inline slider. Below sm the header has no spare width, and the same
// mute toggle and slider live in the phone's table menu (HeaderPhoneMenu.tsx).
function HeaderAudioControl({
  onLabel,
  offLabel,
  enableLabel,
  volumeLabel,
  unlocked,
  muted,
  volume,
  onToggle,
  onVolume,
  glyph,
  held = 0,
}: {
  onLabel: string;
  offLabel: string;
  enableLabel: string;
  volumeLabel: string;
  unlocked: boolean;
  muted: boolean;
  volume: number;
  // `enabling` is true when the press began on the "enable" state: by the
  // time the click lands, the page's pointerdown has already unlocked audio
  // and re-rendered, so the state at the press is captured here.
  onToggle: (enabling: boolean) => void;
  onVolume: (value: number) => void;
  // The painting for this audio group; muted strikes it through.
  glyph: string;
  // Clips the browser is holding until a gesture on this page, counted on
  // the icon as well as said above the composer (AudioWaitingBanner.tsx).
  held?: number;
}) {
  const t = useT();
  const quiet = muted || !unlocked;
  const waiting = !muted && held > 0;
  const toggleLabel = waiting
    ? t("{label} ({count} waiting)", { label: enableLabel, count: held })
    : !unlocked
      ? enableLabel
      : muted
        ? offLabel
        : onLabel;
  const buttonClass = headerButtonClass(!quiet);
  const enablingRef = useRef(false);
  const notePress = () => {
    enablingRef.current = !unlocked && !muted;
  };
  const icon = <HeaderGlyph glyph={glyph} off={quiet} />;
  // Beside the button, not in it: the button's press effect clips what it
  // holds (.motion-press is overflow: hidden), and the table's are round.
  // Placed from the row's left edge, where the button starts.
  const badge = waiting ? (
    <span
      key={held}
      aria-hidden
      className="count-pop pointer-events-none absolute -top-1 left-6 z-10 min-w-4 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 px-1 text-center text-[10px] font-semibold leading-4 text-amber-950 shadow-glow-gold"
    >
      {held}
    </span>
  ) : null;
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  return (
    <div className="session-sound relative hidden items-center sm:flex">
      {/* To the side: the slider opens under the button (world.css). */}
      <Tooltip content={toggleLabel} side="left">
        <button
          type="button"
          onPointerDown={notePress}
          onKeyDown={notePress}
          onClick={() => {
            onToggle(enablingRef.current);
            enablingRef.current = false;
          }}
          aria-label={toggleLabel}
          className={buttonClass}
        >
          {icon}
        </button>
      </Tooltip>
      {badge}
      {unlocked && !muted ? (
        <Tooltip content={volumeLabel} side="bottom">
          <Slider
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={onVolume}
            label={volumeLabel}
            bubble={percent}
            className="session-volume"
          />
        </Tooltip>
      ) : null}
    </div>
  );
}

// The table's header: the campaign title in the display face with the scene
// line under it, and every table-wide control right-aligned after it. Voice
// lives here rather than in a panel tab because the call must survive tab
// switches (see VoiceDock). The account menu is the same one every other
// page carries, so settings, characters, log out and the app's home screen
// are one tap away from the table too.
//
// Memoized: the table re-renders on every stream event, and the header
// changes on almost none of them. SessionView hands it stable callbacks and
// memoized myDice, narration and ambience objects so the memo holds; the
// voice dock draws the campaign page's call (VoiceCall.tsx) by itself.
export const SessionHeader = memo(function SessionHeader({
  title,
  scene,
  clock,
  user,
  dice3d,
  onToggleDice3d,
  onCustomizeDice,
  onRollDice,
  myDice,
  ttsEnabled,
  narration,
  ambienceEnabled,
  ambience,
  sound,
  onHelp,
  ribbon,
  stage,
  layoutSeat,
  tableBreak,
  prep,
  session,
  exit,
}: {
  title: string;
  scene: string;
  // The in-game date and time, at the head of the scene line (issue 1607).
  clock: CampaignClock;
  user: AccountMenuUser;
  dice3d: boolean;
  onToggleDice3d: () => void;
  // Opens the editor for the player's own dice colours.
  onCustomizeDice: () => void;
  // Opens the dice tray: loose dice, rolled for the table or in secret.
  onRollDice: () => void;
  // Who rolls this player's dice (server, digital or physical dice): the
  // choice as it stands and the way to its picker. Null for a member with no
  // character of their own at the table, who has no dice to choose.
  myDice: { label: string; onOpen: () => void } | null;
  // Narration audio only exists on a table with TTS on; the control is
  // withheld, not disabled, when it is off.
  ttsEnabled: boolean;
  narration: NarrationAudio;
  // Likewise ambience: on in settings. The library may still be empty; the
  // sound panel says so rather than hiding, because "where is the sound"
  // had no answer when the button simply was not there.
  ambienceEnabled: boolean;
  ambience: AmbienceAudio;
  // Who may change what plays, and where to send it (SoundPanel.tsx).
  sound: SoundSteering;
  onHelp: () => void;
  // The initiative ribbon during a fight (CinematicParts.tsx), laid along
  // the middle of the bar from md up; the phone keeps the banner above the
  // composer instead.
  ribbon?: ReactNode;
  // The fight stage switch, shown while a board is on the table: the board
  // in the main column or the story there, with the board in its tab.
  stage?: { on: boolean; onToggle: () => void };
  // Whose arrangement the layout menu edits (TableLayoutParts.tsx): the
  // DM seat keeps one, every player seat another.
  layoutSeat?: LayoutSeat;
  // Pause the table for a break (TableBreakBanner.tsx): any person in a
  // seat, from sm up here and in the phone's table menu below it.
  tableBreak?: TableBreakControl;
  // The campaign's prep while play runs (issue 530): whoever steers the
  // story steps out to it and back. Absent for everyone else.
  prep?: PrepControl;
  // End the session, or start the next (issue 586): whoever steers the
  // story or the party lead. Absent for everyone else.
  session?: SessionControl;
  // Where the way out leads. All campaigns, except at a test fight (issue
  // 553), which no campaign list shows: its way out is its workshop.
  exit?: HeaderExit;
}) {
  const t = useT();
  const now = shortClockWords(t, clock);
  const out = exit ?? ALL_CAMPAIGNS;
  // The way out's label: the caller's own, or the shared "All campaigns" for
  // the default door (ALL_CAMPAIGNS, whose English label lives in the menu).
  const exitLabel = out === ALL_CAMPAIGNS ? t("All campaigns") : out.label;
  // Narration switched off server-wide: no passage is read aloud, so the
  // narration volume would steer nothing (issue 275; the lobby's own row
  // reads Off for the same reason).
  const capabilities = useCapabilities();
  const narrates = ttsEnabled && capabilities?.tts?.provider !== "off";
  // Hints (issue 1410) can matter only where the host has the Suggest route
  // and a model to ask, and only to a member with a character to be coached:
  // the switch is withheld from everyone else.
  const hintsOffered = hostOffers(capabilities, "playerSuggest") && offersStoryModel(capabilities) && myDice !== null;
  const diceItem = "session-menu-row";
  return (
    <header className="glass session-header cine-header z-10 flex items-center gap-2 border-b border-stone-700/40 px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))] sm:gap-3 sm:px-4">
      {/* The way out on a phone. From sm up the All campaigns button below
          is it; under sm that button has no room, and a door behind the
          avatar menu is not one a newcomer, or an installed app with no
          browser back button, finds. The title gives up the width. */}
      <Link
        href={out.href}
        aria-label={out.label}
        className="session-back -ml-1.5 flex size-10 shrink-0 items-center justify-center rounded-md text-stone-400 transition-colors hover:text-amber-200 sm:hidden"
      >
        <ArrowLeft className="size-5" />
      </Link>
      <div className="session-heading min-w-0 flex-1">
        <h1 className="gold-title session-title font-display">{title}</h1>
        <p key={scene} className="live-in truncate font-serif text-xs italic text-stone-400">
          {/* The time leads, so a long scene's name is what the line cuts
              short. A phone has room for the part of the day alone. */}
          <span data-clock="date" className="not-italic tabular-nums max-sm:hidden">{now.date}</span>
          <span data-clock="part" className="inline-block not-italic first-letter:uppercase sm:hidden">{now.part}</span>
          {" · "}
          {scene || t("The adventure unfolds")}
        </p>
      </div>
      {ribbon ? <div className="cine-ribbon-slot hidden lg:flex">{ribbon}</div> : null}
      <div className="session-controls flex shrink-0 items-center gap-1.5 sm:gap-2.5">
        {/* Every table-wide control on one brass plate; the way out and the
            account menu stay beside it as the app's own furniture. */}
        <div className="session-cluster">
        <VoiceDock />
        {/* The dice menu: the dice tray (open or secret rolls) first, then
            who rolls the player's dice, the 3D animation switch, and the
            look of their dice. */}
        <DropdownMenu.Root>
          <Tooltip content={t("Dice")} side="bottom">
            <DropdownMenu.Trigger asChild>
              <button
                type="button"
                aria-label={t("Dice")}
                data-tour="header-dice"
                className={headerButtonClass(dice3d)}
              >
                <HeaderGlyph glyph="tab-dice" />
              </button>
            </DropdownMenu.Trigger>
          </Tooltip>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={4} className="panel z-50 min-w-52 rounded-lg p-1">
              <DropdownMenu.Item className={diceItem} onSelect={onRollDice}>
                <GameIcon icon={{ kind: "glyph", key: "die-d20" }} size="size-6" />
                <span>
                  {t("Roll dice", { context: "table.header.rollDice" })}
                  <span className="session-menu-hint">{t("For the table, or in secret")}</span>
                </span>
              </DropdownMenu.Item>
              {myDice ? (
                <DropdownMenu.Item className={diceItem} onSelect={myDice.onOpen} data-my-dice-menu="">
                  <GameIcon icon={{ kind: "glyph", key: "die-d6" }} size="size-6" />
                  <span>
                    {t("Who rolls my dice")}
                    <span className="session-menu-hint">{myDice.label}</span>
                  </span>
                </DropdownMenu.Item>
              ) : null}
              <DropdownMenu.Separator className="my-1 h-px bg-stone-700/60" />
              <DropdownMenu.CheckboxItem
                checked={dice3d}
                onCheckedChange={onToggleDice3d}
                className={diceItem}
              >
                <span className="flex size-4 items-center justify-center">
                  <DropdownMenu.ItemIndicator>
                    <Check className="size-3.5 text-amber-300" />
                  </DropdownMenu.ItemIndicator>
                </span>
                {t("3D dice animation")}
              </DropdownMenu.CheckboxItem>
              <DropdownMenu.Separator className="my-1 h-px bg-stone-700/60" />
              <DropdownMenu.Item className={diceItem} onSelect={onCustomizeDice}>
                <GameIcon icon={{ kind: "glyph", key: "die-d20" }} size="size-6" />
                {t("Customise my dice")}
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
        {narrates ? (
          <HeaderAudioControl
            onLabel={t("Mute narration")}
            offLabel={t("Unmute narration")}
            enableLabel={t("Enable narration audio")}
            volumeLabel={t("Narration volume")}
            unlocked={narration.unlocked}
            muted={narration.muted}
            volume={narration.volume}
            held={narration.held}
            onToggle={(enabling) => {
              // "Enable narration audio" must not also mute: toggling here
              // used to switch narration off on that first press and drop
              // every passage that had been waiting for it.
              narration.unlock();
              if (!enabling) {
                narration.setMuted(!narration.muted);
              }
            }}
            onVolume={(value) => narration.setVolume(value)}
            glyph="ui-speech"
          />
        ) : null}
        {ambienceEnabled ? (
          <div className="hidden sm:flex">
            <SoundControl ambience={ambience} steering={sound} />
          </div>
        ) : null}
        {stage ? (
          <Tooltip content={stage.on ? t("Show the story here, with the board in its tab") : t("Show the board here, with the story beside it")} side="bottom">
            <button
              type="button"
              onClick={stage.onToggle}
              aria-label={stage.on ? t("Show the story") : t("Show the board")}
              aria-pressed={stage.on}
              data-tour="header-stage"
              className={headerButtonClass(stage.on)}
            >
              <HeaderGlyph glyph={stage.on ? "tab-story" : "tab-battle"} />
            </button>
          </Tooltip>
        ) : null}
        {layoutSeat ? <LayoutMenu seat={layoutSeat} /> : null}
        {hintsOffered ? (
          <div className="hidden sm:flex">
            <HintsButton />
          </div>
        ) : null}
        {tableBreak ? (
          <div className="hidden sm:flex">
            <TableBreakButton control={tableBreak} />
          </div>
        ) : null}
        <div className="hidden sm:flex">
          <RulebookButton />
        </div>
        <div className="hidden sm:flex">
          <Tooltip content={t("How everything works, the guided tours and Report a problem")} side="bottom">
            <button
              type="button"
              onClick={onHelp}
              aria-label={t("Help", { context: "menu.help" })}
              data-tour="header-help"
              className={headerButtonClass(false)}
            >
              <HeaderGlyph glyph="tab-reference" />
            </button>
          </Tooltip>
        </div>
        <HeaderPhoneMenu
          narrates={narrates}
          narration={narration}
          ambienceEnabled={ambienceEnabled}
          ambience={ambience}
          sound={sound}
          onHelp={onHelp}
          tableBreak={tableBreak}
          prep={prep}
          session={session}
          hints={hintsOffered}
        />
        </div>
        {session?.onAdd ? <AddSessionButton onAdd={session.onAdd} /> : null}
        {session ? <SessionButton control={session} /> : null}
        {prep ? <PrepButton control={prep} /> : null}
        <Tooltip content={exitLabel} side="bottom">
          <Link
            href={out.href}
            aria-label={exitLabel}
            className={cn(ui.btnSmall, "session-hplace hidden h-9 gap-1.5 py-0 sm:inline-flex")}
          >
            <HeaderGlyph glyph={out.glyph} />
            <span className="session-hlabel">{exitLabel}</span>
          </Link>
        </Tooltip>
        <AppHomeButton className="hidden sm:block" />
        <AccountMenu user={user} onHelp={onHelp} />
      </div>
    </header>
  );
});

export type PrepControl = { open: boolean; onToggle: () => void };

export type HeaderExit = { href: string; label: string; glyph: string };

const ALL_CAMPAIGNS: HeaderExit = { href: "/", label: "All campaigns", glyph: "tab-campaigns" };

// Campaign prep, or the way back from it. Beside All campaigns from sm up,
// because both are places to go; a phone has it in its table menu.
function PrepButton({ control }: { control: PrepControl }) {
  const t = useT();
  const label = control.open ? t("Back to the table") : t("Campaign prep", { context: "table.header.prep" });
  return (
    <Tooltip
      content={control.open ? t("Back to the table, as you left it") : t("The party, rules, lore and Bring in prep, without ending play. The table waits as it is.")}
      side="bottom"
    >
      <button
        type="button"
        onClick={control.onToggle}
        aria-label={label}
        aria-pressed={control.open}
        data-campaign-prep=""
        data-tour="header-prep"
        className={cn(ui.btnSmall, "session-hplace hidden h-9 gap-1.5 py-0 sm:inline-flex", control.open && "border-amber-400/70 text-amber-100")}
      >
        <HeaderGlyph glyph={control.open ? "tab-session" : "tab-journal"} />
        <span key={label} className="session-hlabel live-in">{label}</span>
      </button>
    </Tooltip>
  );
}

// End the session, or between sessions start the next. Beside Campaign
// prep from sm up, because the two are where a table's evening ends and the
// next one is readied; a phone has it in its table menu. Lit between
// sessions, when starting is the thing to do.
function SessionButton({ control }: { control: SessionControl }) {
  const t = useT();
  const label = control.held ? t("Start session {n}", { n: control.next }) : t("End the session", { context: "table.header.endSession" });
  return (
    <Tooltip
      content={control.held ? t("Pick the story up where it stopped. Everyone at the table is back in play.") : t("Stop for tonight: play waits where it stands until you start the next session. Nothing is lost.")}
      side="bottom"
    >
      <button
        type="button"
        onClick={control.held ? control.onStart : control.onEnd}
        aria-label={label}
        data-session-control={control.held ? "start" : "end"}
        className={cn(ui.btnSmall, "session-hplace hidden h-9 gap-1.5 py-0 sm:inline-flex", control.held && "border-amber-400/70 text-amber-100")}
      >
        <HeaderGlyph glyph={control.held ? "tab-session" : "rest-long"} />
        <span key={label} className="session-hlabel live-in">{label}</span>
      </button>
    </Tooltip>
  );
}

// Add a session played elsewhere (src/lib/session-upload), beside End
// session from sm up: the two are how a table's evening reaches the story.
// A phone has it in its table menu.
function AddSessionButton({ onAdd }: { onAdd: () => void }) {
  const t = useT();
  const label = t("Add a session");
  return (
    <Tooltip content={t("Bring in a session played somewhere else: record it here, upload a recording, or paste a transcript or notes.")} side="bottom">
      <button
        type="button"
        onClick={onAdd}
        aria-label={label}
        data-session-add=""
        className={cn(ui.btnSmall, "session-hplace hidden h-9 gap-1.5 py-0 sm:inline-flex")}
      >
        <HeaderGlyph glyph="ui-upload" />
        <span className="session-hlabel">{label}</span>
      </button>
    </Tooltip>
  );
}

// Pause for a break, or, while one is on, Resume for those who may lift it.
// Lit while the table is paused; for anyone else it only says so.
function TableBreakButton({ control }: { control: TableBreakControl }) {
  const t = useT();
  const label = !control.paused
    ? t("Pause the table for a break")
    : control.mayResume
      ? t("Resume the table", { context: "table.header.resume" })
      : t("The table is paused");
  return (
    <Tooltip content={label} side="bottom">
      <button
        type="button"
        onClick={control.paused ? control.onResume : control.onPause}
        disabled={control.paused && !control.mayResume}
        aria-label={label}
        aria-pressed={control.paused}
        data-tour="header-pause"
        className={headerButtonClass(control.paused)}
      >
        <Coffee aria-hidden="true" className="size-5 text-amber-200" />
      </button>
    </Tooltip>
  );
}

// Hints on or off for this device (issue 1410, src/lib/hints-pref.ts): the
// Suggest button in the Hand on a player's turn and the one by the message
// box. On the table's own plate, lit while they are on, so the switch is one
// press from where a hint shows; a phone has it in its table menu. Its own
// store, read here, so the header's memo holds.
function HintsButton() {
  const t = useT();
  const hints = useHints();
  const Icon = hints ? Lightbulb : LightbulbOff;
  return (
    <Tooltip content={hints ? t("Hints are on: a Suggest button on your turn and by the message box. Press to turn them off.") : t("Hints are off. Press to bring back the Suggest buttons.")} side="bottom">
      <button
        type="button"
        onClick={() => writeHints(!hints)}
        aria-label={t("Hints")}
        aria-pressed={hints}
        data-hints-switch=""
        className={headerButtonClass(hints)}
      >
        <Icon aria-hidden="true" className="size-5" />
      </button>
    </Tooltip>
  );
}

// The rulebook, laid open over the table so a rule can be checked without
// leaving the session.
function RulebookButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Tooltip content={t("The rulebook: every rule, spell and monster")} side="bottom">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("Rulebook")}
          data-tour="header-rulebook"
          className={headerButtonClass(open)}
        >
          <HeaderGlyph glyph="system-rules" />
        </button>
      </Tooltip>
      <RulebookDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
