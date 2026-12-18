"use client";

import { useId, type ReactNode } from "react";
import { X } from "lucide-react";
import { ContentPick } from "@/components/ui/ContentPick";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { GameIcon } from "@/components/ui/GameIcon";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { VoicePicker } from "@/components/VoicePicker";
import { VoicePreviewButton } from "@/components/VoicePreviewButton";
import type { Genre, TableLanguage } from "@/lib/schemas/game-settings-options";
import {
  ATTITUDES,
  type GeneratableField,
  type NpcDraft,
  type RelationGraph,
} from "@/lib/npcs/forge";
import { npcRoleOptions } from "@/lib/placeholders";
import { GENDERS, genderLabel, type Gender } from "@/lib/gender";
import { NPC_RACE_OPTIONS } from "@/lib/npc-race";
import { hostOffers, useCapabilities } from "@/lib/use-capabilities";
import { AttractionPicker, NPC_ATTRACTION_HINT } from "@/components/AttractionPicker";
import {
  GOAL_FIELDS,
  PersonalitySliders,
  RelationEditor,
  goalText,
  setGoal,
} from "@/app/campaigns/[campaignId]/NpcFields";
import { DictateField } from "@/components/DictateField";
import { appendDictation } from "@/lib/dictation";
import { useLocale, useT } from "@/lib/locale";
import { KNOWN_BEFORE_HOW_CHARS, type KnownBeforeGrade } from "@/lib/dm/known-before-logic";

// "Before the story" (issue 731): whether the whole party already knows this
// person when the story begins, and how. Each grade says in plain words the
// standing every hero's bond opens at.
const KNOWN_BEFORE_OPTIONS: Array<{ value: KnownBeforeGrade | "none"; label: string; hint: string }> = [
  { value: "none", label: "No, they meet in the story", hint: "The party meets them in play, as strangers" },
  { value: "acquainted", label: "Acquainted", hint: "They know each other; bonds open at Neutral" },
  { value: "friend", label: "Friends", hint: "On good terms, a patron or an old contact; bonds open at Cordial" },
  { value: "close", label: "Close", hint: "A mentor or old friend to them all; bonds open at Friendly" },
];

// The goal boxes' placeholders, as keys read in the reader's language; a
// field the map does not know keeps the English NpcFields carries.
const GOAL_PLACEHOLDER_KEYS: Record<string, string> = {
  scene: "Right now, in the next scene",
  session: "Working toward over a few sessions",
  ambition: "What they would give up everything for",
};

// The four sections of the NPC form: who they are on the surface, who they
// are underneath, what they want, and how they feel about everyone else.
// Moved here unchanged from DmNpcForgePanel, which keeps the requests and
// the buttons; the panel renders these inline in the console and inside a
// sheet in the workshop.
//
// `suggest` renders the per-field Suggest button, or nothing on a server
// with no text model. The panel owns it because it owns the request.
//
// `genre` orders the role picker: the setting's own roles (a fixer, a street
// doc) come before the twelve every table gets. The picker is a datalist, so
// a role the catalog does not know can still be typed and kept.

export function NpcEditorFields({
  draft,
  onChange,
  graph,
  others,
  suggest,
  genre,
  language,
  places = [],
  factions = [],
  knownBeforeOpen = false,
}: {
  draft: NpcDraft;
  onChange: (draft: NpcDraft) => void;
  graph: RelationGraph;
  others: string[];
  suggest: (field: GeneratableField) => ReactNode;
  genre?: Genre;
  language?: TableLanguage;
  // The named places this world already has (the overworld's locations and
  // the geography lore), offered under the location field.
  places?: readonly string[];
  // The world's factions, for the membership picker.
  factions?: ReadonlyArray<{ id: string; name: string }>;
  // Whether "Before the story" can still matter: in a workshop, and at a
  // table whose GM has not yet narrated (the people route says; an older
  // host never does, and the section stays out).
  knownBeforeOpen?: boolean;
}) {
  const roleListId = useId();
  const placeListId = useId();
  const knownLabelId = useId();
  const howId = useId();
  const howHintId = useId();
  const known = draft.knownBefore ?? null;
  const keepsRace = hostOffers(useCapabilities(), "npcRace");
  const roles = npcRoleOptions(genre);
  const t = useT();
  const locale = useLocale();
  return (
    <>
      <section
        className="panel space-y-2 rounded-xl p-3"
        data-tour="cast-fields"
      >
        <SectionHead title={t("On the surface")} glyph="system-cast" className="mb-0" />
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            value={draft.name}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
            placeholder={t("Their name")}
            className={cn(ui.input, "min-w-32 flex-1")}
          />
          <input
            list={roleListId}
            value={draft.role}
            onChange={(event) => onChange({ ...draft, role: event.target.value })}
            placeholder={t("What they do")}
            aria-label={t("Role: pick one or type your own")}
            title={t("Pick a role or type your own. It chooses their stand-in face until a portrait exists.")}
            className={cn(ui.input, "w-full sm:w-40")}
          />
          <datalist id={roleListId}>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.label}
              </option>
            ))}
          </datalist>
          <span className="w-full sm:w-60">
          <Select<NpcDraft["attitude"]>
            label={t("Attitude to the party")}
            value={draft.attitude}
            onChange={(attitude) => onChange({ ...draft, attitude })}
            options={ATTITUDES.map((attitude) => ({
              value: attitude,
              label:
                attitude === "hostile"
                  ? t("Hostile to the party")
                  : attitude === "friendly"
                    ? t("Friendly to the party")
                    : t("Indifferent"),
              icon: {
                kind: "glyph" as const,
                key: attitude === "hostile" ? "attitude-hostile" : attitude === "friendly" ? "attitude-friendly" : "attitude-neutral",
              },
            }))}
          />
          </span>
          <span className="w-full sm:w-40">
          <Select<Gender>
            label={t("Gender")}
            value={draft.gender}
            onChange={(gender) => onChange({ ...draft, gender })}
            options={[{ value: "", label: t("Unspecified") }, ...GENDERS.map((gender) => ({ value: gender, label: genderLabel(gender, locale) }))]}
          />
          </span>
          {/* Beside the gender because the two pick the stand-in face
              together: an elf bandit draws the elf bandit, not a human one.
              An older host drops the race unsaved, so it waits for one that
              keeps it (the apps can open an older server). */}
          {keepsRace ? (
            <span className="w-full sm:w-48">
            <Select<string>
              label={t("Race")}
              value={draft.race ?? ""}
              onChange={(race) => onChange({ ...draft, race })}
              options={[{ value: "", label: t("Unspecified") }, ...NPC_RACE_OPTIONS]}
            />
            </span>
          ) : null}
        </div>

        {/* Who they are drawn to, beside the gender (issue 501): identity,
            so the DM never writes it by guesswork. */}
        <AttractionPicker
          value={draft.attraction ?? { genders: [], note: "" }}
          onChange={(attraction) => onChange({ ...draft, attraction })}
          hintKey={NPC_ATTRACTION_HINT}
          className="sm:max-w-md"
        />

        <input
          value={draft.location}
          list={places.length ? placeListId : undefined}
          onChange={(event) => onChange({ ...draft, location: event.target.value })}
          placeholder={t("Where they are usually found")}
          aria-label={t("Location: pick a place on the map or type your own")}
          className={ui.input}
        />
        {places.length ? (
          <datalist id={placeListId}>
            {places.map((place) => (
              <option key={place} value={place} />
            ))}
          </datalist>
        ) : null}

        <input
          value={draft.aliases.join(", ")}
          onChange={(event) =>
            onChange({
              ...draft,
              aliases: event.target.value.split(",").map((alias) => alias.trim()).filter(Boolean),
            })
          }
          placeholder={t("Other names they answer to, separated by commas")}
          className={ui.input}
        />

        <div className="flex items-start gap-1.5">
          <DictateField
            label={t("What a player notices first")}
            className="min-w-0 flex-1"
            onTranscript={(text) => onChange({ ...draft, trait: appendDictation(draft.trait, text) })}
          >
            <textarea
              value={draft.trait}
              onChange={(event) => onChange({ ...draft, trait: event.target.value })}
              rows={2}
              placeholder={t("What a player notices about them first")}
              className={ui.input}
            />
          </DictateField>
          {suggest("trait")}
        </div>

        {factions.length ? (
          <Select
            label={t("Faction")}
            value={draft.factionId}
            onChange={(factionId) => onChange({ ...draft, factionId })}
            options={[
              { value: "", label: t("No faction") },
              ...factions.map((faction) => ({ value: faction.id, label: faction.name, icon: { kind: "glyph" as const, key: "system-factions" } })),
            ]}
          />
        ) : null}

        {/* The stat block they fight with: start_encounter with their name
            brings them in as it, under their own name. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <GameIcon icon={{ kind: "glyph", key: "system-bestiary" }} size="size-7" />
          <span className="text-xs text-stone-400">{t("Fights as")}</span>
          {draft.statBlock ? (
            <span className="pop-in inline-flex items-center gap-1 rounded-full border border-amber-500/25 bg-stone-900/60 py-0.5 pl-2.5 pr-1 text-xs text-stone-200">
              {draft.statBlock.startsWith("homebrew:") ? t("your own stat block") : draft.statBlock.replace(/-/g, " ")}
              <button
                type="button"
                aria-label={t("Clear the stat block")}
                onClick={() => onChange({ ...draft, statBlock: "" })}
                className={cn(ui.iconAction, "rounded-full p-1 opacity-100 hover:text-red-300")}
              >
                <X className="size-3" />
              </button>
            </span>
          ) : null}
          <ContentPick
            kind="monsters"
            label={t("Pick the stat block they fight with")}
            placeholder={draft.statBlock ? t("Another stat block...") : t("Veteran, Bandit Captain, Priest...")}
            className="min-w-48 flex-1"
            onPick={(entry) => onChange({ ...draft, statBlock: entry.slug ?? entry.name })}
          />
        </div>

        {/* Their own read-aloud voice (docs/vtt-parity-implementation-plan.md
            8.2): a voice from the server's speech backend and a pace, previewed here, heard on every
            line attributed to them. */}
        <div className="flex flex-wrap items-center gap-1.5">
          <GameIcon icon={{ kind: "glyph", key: "tab-ambience" }} size="size-7" />
          <span className="min-w-0 flex-1 sm:max-w-72">
          <VoicePicker
            genre={genre}
            language={language}
            label={t("Voice", { context: "voice.voice" })}
            value={draft.voice?.voiceId ?? ""}
            onChange={(voiceId) =>
              onChange({
                ...draft,
                voice: voiceId ? { voiceId, speed: draft.voice?.speed ?? 1 } : null,
              })
            }
            noneLabel={t("The narrator's voice")}
            className="w-full"
          />
          </span>
          {draft.voice ? (
            <>
              <VoicePreviewButton voice={draft.voice.voiceId} />
              <span className="flex items-center gap-2 text-xs text-stone-400">
                {t("Pace", { context: "voice.voices.pace" })}
                <span className="w-28">
                <Slider
                  label={t("Pace", { context: "voice.voices.pace" })}
                  min={0.7}
                  max={1.4}
                  step={0.05}
                  value={draft.voice.speed}
                  onChange={(speed) => onChange({ ...draft, voice: { voiceId: draft.voice!.voiceId, speed } })}
                  bubble={(speed) => speed.toFixed(2)}
                />
                </span>
                <span className="w-8 text-stone-500">{draft.voice.speed.toFixed(2)}</span>
              </span>
            </>
          ) : null}
        </div>
      </section>

      {/* Only an author's word, with its reason, gives the party a history
          with someone (issue 731); a person hostile to the party has none. */}
      {knownBeforeOpen && draft.attitude !== "hostile" ? (
        <section className="panel space-y-2 rounded-xl p-3" data-tour="cast-known-before">
          <SectionHead title={t("Before the story")} glyph="tab-bonds" className="mb-0" />
          <p id={knownLabelId} className="text-xs text-stone-300">
            {t("Does the whole party already know them when the story begins?")}
          </p>
          <span className="block sm:max-w-md" aria-describedby={knownLabelId}>
            <Select<KnownBeforeGrade | "none">
              label={t("Does the whole party already know them when the story begins?")}
              value={known?.grade ?? "none"}
              onChange={(grade) =>
                onChange({ ...draft, knownBefore: grade === "none" ? null : { grade, how: known?.how ?? "" } })
              }
              options={KNOWN_BEFORE_OPTIONS.map((option) => ({ value: option.value, label: t(option.label), hint: t(option.hint), icon: { kind: "glyph" as const, key: option.value === "none" ? "attitude-neutral" : "tab-bonds" } }))}
            />
          </span>
          {known ? (
            <div className="pop-in space-y-1">
              <label htmlFor={howId} className="block text-xs text-stone-300">
                {t("How the party knows them")}
              </label>
              <input
                id={howId}
                value={known.how}
                maxLength={KNOWN_BEFORE_HOW_CHARS}
                onChange={(event) => onChange({ ...draft, knownBefore: { grade: known.grade, how: event.target.value } })}
                placeholder={t("She hired you twice to guard her caravans")}
                aria-describedby={howHintId}
                aria-invalid={!known.how.trim()}
                className={ui.input}
              />
              <p id={howHintId} className="text-[11px] text-stone-500">
                {known.how.trim() ? "" : t("Needed. ")}
                {t("Use only what the adventure's opening says the whole party shares. Every hero in the party as the story begins starts with this bond, and this line is its first memory on the Bonds tab and for the GM. A hero who joins later meets them fresh.")}
              </p>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="panel space-y-2 rounded-xl p-3">
        <SectionHead title={t("Who they are")} glyph="tab-bonds" className="mb-0" aside={suggest("personality")} />
        <PersonalitySliders draft={draft} onChange={onChange} />
      </section>

      <section className="panel space-y-2 rounded-xl p-3">
        <SectionHead title={t("What they want", { context: "workshop.cast.whatTheyWant" })} glyph="quest-active" className="mb-0" />
        {GOAL_FIELDS.map(([field, placeholder]) => (
          <div key={field} className="flex items-center gap-1.5">
            <input
              value={goalText(draft, field)}
              onChange={(event) => onChange(setGoal(draft, field, event.target.value))}
              placeholder={GOAL_PLACEHOLDER_KEYS[field] ? t(GOAL_PLACEHOLDER_KEYS[field]) : placeholder}
              className={cn(ui.input, "min-w-0 flex-1")}
            />
            {field === "session" && draft.goals.session ? (
              <span className="shrink-0 text-[11px] text-stone-500">
                {draft.goals.session.progress}/{draft.goals.session.target}
              </span>
            ) : null}
            {suggest(field)}
          </div>
        ))}
        <p className="text-[11px] text-stone-500">
          {t("The middle one advances on background dice at the end of a chapter, so its progress is the engine's to move, not yours.")}
        </p>
      </section>

      <section className="panel space-y-2 rounded-xl p-3">
        <SectionHead title={t("How they feel about other people")} glyph="attitude-wary" className="mb-0" />
        <RelationEditor draft={draft} graph={graph} others={others} onChange={onChange} />
      </section>
    </>
  );
}
