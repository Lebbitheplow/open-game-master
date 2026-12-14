"use client";

import { displayRulesText } from "@/lib/i18n/rules-display-logic";

import { useMemo, useState, type ReactNode } from "react";
import { GameTerm } from "@/components/ui/GameTerm";
import { textKey } from "@/lib/language/text-logic";
import { InfoButton, InfoDialog } from "@/components/ui/InfoDialog";
import { describeFeature, describeSkill } from "@/lib/help";
import { classFeatureName, subclassName, contentName } from "@/lib/content/names";
import { builderSpeaks } from "@/lib/i18n/translate";
import { useClassFeatureText } from "@/lib/classes/use-feature-text";
import { firstSentence } from "@/lib/help/rules-text";
import { CLASS_ROLES, classRoles, type ClassRole } from "@/lib/srd/class-roles";
import { subclassBlurb } from "@/lib/srd/features";
import { skillLabel } from "@/lib/srd";
import { displayName, type Reskinned } from "@/lib/worlds/reskin-logic";
import type { WorldPack } from "@/lib/worlds/types";
import { classCard } from "../cardFaces";
import { CardText } from "../CardText";
import { abilityName, hitDieChip } from "../lineage";
import { useShowNumbers } from "../numbersPref";
import { OptionCardGrid, type CardFacet, type OptionCardGroup } from "../OptionCardGrid";
import OptionPicker, { type PickerGroup } from "../OptionPicker";
import { classInfoText } from "../usePickerGroups";
import { grantedSkillSources, grantingTrait } from "../reconcile";
import type { ArchetypeOption, BackgroundOption, ClassOption, RaceOption } from "../useBuilderOptions";
import type { BuilderActions, BuilderDerived } from "../useBuilderDerived";
import type { BuilderState } from "../useBuilderState";
import { ClassChoices } from "./ClassChoices";
import { MulticlassSection } from "./MulticlassSection";
import { PlaystylePicker } from "../PlaystylePicker";
import { fillClassSkills, type PlaystyleId } from "../playstyles";
import FeatChoicesFields, { knownTraining } from "../FeatChoicesFields";
import { Field, PickForMe, PickPill, StepPanel, inputClass } from "./shared";
import { featChoice } from "@/lib/schemas/sheet";
import { useLocale, useT } from "@/lib/locale";
import { classDisplayNameFor } from "@/lib/characters/class-words";
import type { Locale } from "@/lib/messages-logic";

// Step 1 (backlog F4: how you want to play comes first): the setting's
// notices, then the class (the playstyle question and "Help me build" over
// painted cards in the picker's groups and order, the setting's callings
// first and badged, each with its emblem and a ? that opens its write-up),
// the level, its subclass once the level allows one, what the pair grants at
// this level, and the class skill picks. Expertise, fighting styles and
// option lists (invocations and the like) follow in ClassChoices.
export function CallingStep({
  state,
  derived,
  actions,
  klass,
  race,
  background,
  pack,
  classes,
  classGroups,
  subclassGroups,
  offersSubclass,
  subclassLockedAt,
  chosenArchetype,
  playstyle,
  onPickForMe,
  classNote = null,
  subclassNote = null,
  notices = null,
  genderField = null,
  levelField = null,
  multiclassAllowed = true,
}: {
  state: BuilderState;
  derived: BuilderDerived;
  actions: BuilderActions;
  klass: ClassOption | undefined;
  race: RaceOption | undefined;
  background: BackgroundOption | undefined;
  pack: WorldPack | null;
  classes: Array<Reskinned<ClassOption>>;
  classGroups: PickerGroup[];
  subclassGroups: PickerGroup[];
  offersSubclass: boolean;
  // The level the class picks a subclass at, while this level is below it.
  subclassLockedAt: number | null;
  chosenArchetype: ArchetypeOption | null;
  // A new character's answer to "how do you want to play", held by the
  // builder so the background's hints and the quiz follow it. The question
  // is in its door's words (a player's job, or what the party needs), and
  // "Help me build" (QuickBuildQuiz.tsx) carries the job picked so far.
  playstyle?: {
    value: PlaystyleId | null;
    onChange: (style: PlaystyleId | null) => void;
    question?: string;
    intro?: string;
    onHelpMeBuild?: (style: PlaystyleId | null) => void;
  };
  // The setting's notices (ContentNotices), the gender (GenderField), which
  // the class cards' art follows, so it is asked above them, and the level
  // (LevelField): the level decides what this step and every later one
  // offers, so it is set here, under the class.
  notices?: ReactNode;
  genderField?: ReactNode;
  levelField?: ReactNode;
  // "Pick for me" on the subclass (quickBuild.ts), offered once the level
  // asks for one.
  onPickForMe?: (target: "subclass") => void;
  // Why the class or subclass list may be short (TableScopeNote): the
  // asker's own Homebrew the table leaves out, or a list that did not load.
  classNote?: ReactNode;
  subclassNote?: ReactNode;
  // Whether a second class may be added here (backlog F9): the table's
  // multiclassing setting, always true in the library.
  multiclassAllowed?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const { subclass } = state;
  const { effectiveLevel } = derived;
  // The first class's own levels and features: a class taken after it
  // shows its own in its card (MulticlassSection).
  const primaryLevel = derived.primaryLevel ?? effectiveLevel;
  const grantedFeatures = derived.multiclass ? (derived.featuresByClass[0]?.features ?? []) : derived.grantedFeatures;
  const { gender } = state;
  // A genre class's feature text arrives on demand (issue 411).
  useClassFeatureText([klass?.id]);
  const [detailsFor, setDetailsFor] = useState<string | null>(null);
  // "Show rules and numbers" (backlog F11): the cards add the hit die.
  const numbers = useShowNumbers();
  // What "Suggest the rest" picked, said until the player changes a pick.
  const [suggested, setSuggested] = useState<string[] | null>(null);
  // The skills already the character's from race or background, and the
  // source each came from: the same map the toggle refuses by, so every
  // greyed pill says why (issue #109).
  const skillSources = useMemo(
    () =>
      grantedSkillSources({
        race,
        background,
        racialSkills: state.racialSkills,
        backgroundSkills: state.backgroundSkills,
      }),
    [race, background, state.racialSkills, state.backgroundSkills],
  );

  // Each class's job in a fight and which of the core four it plays like
  // (src/lib/srd/class-roles.ts).
  const readings = useMemo(
    () =>
      new Map(
        classGroups.flatMap((group) =>
          group.options.map((option) => [
            option.id,
            classRoles(classes.find((candidate) => candidate.id === option.id) ?? { id: option.id }),
          ]),
        ),
      ),
    [classGroups, classes],
  );
  // Each card's face: its play line, its job, its HP in words, its caster
  // (cardFaces.ts, backlog F11).
  const cardGroups = useMemo<OptionCardGroup[]>(
    () =>
      classGroups.map((group) => ({
        label: group.label,
        recommended: group.recommended,
        options: group.options.map((option) =>
          classCard({
            option,
            entry: classes.find((candidate) => candidate.id === option.id),
            reading: readings.get(option.id),
            gender,
            numbers,
            locale,
          }),
        ),
      })),
    [classGroups, classes, gender, readings, numbers, locale],
  );
  // The class grid's filters (OptionCardGrid): its job in a fight, how much
  // magic it has, which of the core four it plays like, and its book or
  // setting. Each offers only the values some class has, so a veteran can
  // ask for the tanks among the setting's classes.
  const classFacets = useMemo<CardFacet[]>(() => {
    const entryOf = (id: string) => classes.find((candidate) => candidate.id === id);
    const magicOf = (id: string) => {
      const type = entryOf(id)?.casterType ?? "none";
      return type === "none" ? t("None", { context: "builder.calling.magicNone" }) : type === "half" || type === "artificer" ? t("Half caster") : t("Full caster");
    };
    const bookOf = (id: string) => {
      const entry = entryOf(id);
      return entry?.genres?.length ? entry.genres.map(genreWords).join(", ") : entry?.source || t("Core rules");
    };
    const ids = [...readings.keys()];
    const present = (values: string[]) => [...new Set(values)].sort().map((value) => ({ value, label: value }));
    const roleLabels: Record<string, string> = {
      Tank: t("Tank"),
      DPS: t("DPS", { context: "character.class-role" }),
      Healer: t("Healer"),
      Support: t("Support"),
      Control: t("Control"),
      Utility: t("Utility", { context: "character.class-role" }),
    };
    return [
      {
        key: "role",
        label: t("Role"),
        options: CLASS_ROLES.filter((role) => ids.some((id) => readings.get(id)?.roles.includes(role))).map((role) => ({ value: role, label: roleLabels[role] ?? role })),
        test: (id, role) => Boolean(readings.get(id)?.roles.includes(role as ClassRole)),
      },
      {
        key: "magic",
        label: t("Magic", { context: "builder.calling.facetMagic" }),
        options: ([t("None", { context: "builder.calling.magicNone" }), t("Half caster"), t("Full caster")] as string[]).filter((kind) => ids.some((id) => magicOf(id) === kind)).map((kind) => ({ value: kind, label: kind })),
        test: (id, kind) => magicOf(id) === kind,
      },
      {
        key: "plays",
        label: t("Plays like"),
        options: ["Fighter", "Wizard", "Cleric", "Rogue"].map((core) => ({ value: core, label: contentName("classes", core, locale) })),
        test: (id, core) => Boolean(readings.get(id)?.playsLike.includes(core)),
      },
      {
        key: "book",
        label: t("Book"),
        options: present(ids.map(bookOf)),
        test: (id, book) => bookOf(id) === book,
      },
    ];
  }, [classes, readings, t, locale]);
  const details = detailsFor
    ? classGroups.flatMap((group) => group.options).find((option) => option.id === detailsFor)
    : undefined;

  return (
    <div className="space-y-4">
      {notices}
      <StepPanel title={t("Choose a class")} ornate anchor="class">
        {/* A plain-language way in, above the full catalog it points into.
            "Easy to learn" there and the setting's star in the grid mean
            different things: one is about play, the other about the world. */}
        <PlaystylePicker
          offered={classGroups.flatMap((group) =>
            group.options.map((option) => {
              const reading = readings.get(option.id);
              return { id: option.id, name: option.name, roles: reading?.roles ?? [], playsLike: reading?.playsLike ?? "" };
            }),
          )}
          chosen={klass?.id ?? ""}
          onChoose={state.changeClass}
          style={playstyle?.value}
          onStyle={playstyle?.onChange}
          question={playstyle?.question}
          intro={playstyle?.intro}
          onHelpMeBuild={playstyle?.onHelpMeBuild}
        />
        {genderField}
        <Field label={t("Class")} className="mt-4">
          {klass ? (
            <span className="mb-3 flex flex-wrap items-center gap-x-1 text-xs text-stone-500">
              <span className="text-amber-200">{classDisplayNameFor(klass.id, locale)}:</span>{" "}
              {/* In words first (backlog F11); the die joins them with "Show rules and numbers" on. */}
              <GameTerm id="hit_dice"><CardText text={hitDieChip(klass.hitDie, numbers)} /></GameTerm> ·{" "}
              <GameTerm id="saving_throw">{t("saves")}</GameTerm>{" "}
              {klass.saves.map((ability) => t(abilityName(ability))).join(", ")}
              {klass.spellAbility ? (
                <>
                  {" · "}
                  <GameTerm id={klass.spellAbility}>{t(abilityName(klass.spellAbility))}</GameTerm>{" "}
                  {t(" caster")}
                  {klass.castingLabel ? t(" (spells flavored as {label})", { label: klass.castingLabel }) : ""}
                </>
              ) : null}
              <InfoButton
                label={classDisplayNameFor(klass.id, locale)}
                text={classInfoText(klass, t)}
                reference={{ kind: "classes", slug: klass.id }}
              />
            </span>
          ) : null}
          <OptionCardGrid
            groups={cardGroups}
            value={klass?.id ?? ""}
            onChoose={state.changeClass}
            onDetails={setDetailsFor}
            noun="class"
            facets={classFacets}
            compact
            numbersSwitch
          />
          {classNote}
          {/* The same write-up the dropdown's info button opened: the pack's
              blurb, the catalog blurb or the content pack's entry. */}
          <InfoDialog
            open={Boolean(details)}
            onOpenChange={(open) => (open ? undefined : setDetailsFor(null))}
            title={details?.name ?? ""}
            // The card's role and "plays like", said again where the class
            // is read about at length.
            meta={
              details
                ? classDetailsMeta(t, {
                    id: details.id,
                    meta: details.meta,
                    saves: classes.find((candidate) => candidate.id === details.id)?.saves,
                    reading: readings.get(details.id),
                    locale,
                  }).join(" · ")
                : undefined
            }
            text={details?.infoText}
            reference={details?.reference}
          />
        </Field>
        {levelField}
        {offersSubclass ? (
          <Field label={t("Subclass")} className="mt-3" anchor="subclass">
            <OptionPicker
              value={subclass}
              groups={subclassGroups}
              placeholder={t("None yet")}
              className={inputClass}
              onChange={state.changeSubclass}
            />
            <span className="mt-1 flex items-start gap-1 text-xs text-stone-500">
              {subclass ? (
                <>
                  <span className="grow">
                    {firstSentence(displayRulesText(chosenArchetype?.workshop ? "en" : locale, chosenArchetype?.desc || subclassBlurb(klass?.id ?? "", subclass) || "")) ??
                      t("A specialization within your class.")}
                  </span>
                  <InfoButton
                    label={subclassName(klass?.id ?? "", subclass, locale)}
                    text={chosenArchetype?.desc || subclassBlurb(klass?.id ?? "", subclass) || undefined}
                    preserveText={chosenArchetype?.workshop}
                    reference={
                      chosenArchetype ? { kind: "archetypes", slug: chosenArchetype.id } : undefined
                    }
                  />
                </>
              ) : (
                <>
                  <span className="grow">
                    <span className="text-amber-300">{t("Still to choose. ")}</span>
                    {t("Your subclass is the biggest choice about how this character plays. Tap the info icon next to any option to read what it does before choosing.")}
                  </span>
                  {onPickForMe ? <PickForMe what={t("a subclass")} onPick={() => onPickForMe("subclass")} /> : null}
                </>
              )}
            </span>
            {subclassNote}
            {/* What the subclass trains the character in (issue 251): its
                armor and weapons said outright, and its picks asked for here,
                as a feat's are. */}
            {derived.subclassTraining.filter((grant) => !grant.optional).map((grant) => (
              <FeatChoicesFields
                key={grant.name}
                feat={grant.name}
                spec={grant.spec}
                picks={featChoice(state.featChoices, grant.name)}
                known={knownTraining(derived)}
                onChange={(picks) => state.setFeatPicks(grant.name, picks)}
                source="subclass"
              />
            ))}
          </Field>
        ) : subclassLockedAt !== null && klass ? (
          // Below the class's subclass level the menu stays shut and says
          // when the choice comes, instead of listing picks that vanished.
          <Field label={t("Subclass")} className="mt-3">
            <p className="rounded-lg border border-dashed border-stone-700/70 bg-stone-950/40 px-3 py-2 text-xs text-stone-400">
              {t("A {class} chooses a subclass at level {level}; there is nothing to pick at {at} {then}. The choice comes with that level-up, and subclasses made in the Workshop wait for that level too.", {
                class: classDisplayNameFor(klass.id, locale).toLowerCase(),
                level: subclassLockedAt,
                at: derived.multiclass ? t("{class} level", { class: classDisplayNameFor(klass.id, locale).toLowerCase() }) : t("level", { context: "builder.calling.levelWord" }),
                then: primaryLevel,
              })}
            </p>
            {subclassNote}
          </Field>
        ) : null}
      </StepPanel>

      {klass ? (
        <MulticlassSection
          state={state}
          derived={derived}
          klass={klass}
          classes={classes}
          classGroups={classGroups}
          allowed={multiclassAllowed}
          numbers={numbers}
        />
      ) : null}

      {grantedFeatures.length ? (
        <StepPanel
          title={
            derived.multiclass
              ? t("What your {class} gains by its level {level}", { class: klass ? classDisplayNameFor(klass.id, locale) : "", level: primaryLevel })
              : t("What you gain at level {level}", { level: effectiveLevel })
          }
          help={t("Tap any name to read what it does. Racial traits and background perks are added on top when the character is saved.")}
        >
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {grantedFeatures.map((feature) => (
              <span
                key={`${feature.name}-${feature.level ?? 0}`}
                className="flex items-center gap-1 text-xs text-stone-300"
              >
                {locale === "ru"
                  ? displayName(pack, "features", feature.name) === feature.name ? classFeatureName(klass?.id ?? "", feature.name, locale) : displayName(pack, "features", feature.name)
                  : builderSpeaks(locale) ? t(classFeatureName(klass?.id ?? "", displayName(pack, "features", feature.name), locale)) : displayName(pack, "features", feature.name)}
                <InfoButton
                  label={builderSpeaks(locale) ? t(classFeatureName(klass?.id ?? "", feature.name, locale)) : feature.name}
                  meta={feature.level ? t("Level {level}", { level: feature.level }) : undefined}
                  text={klass ? describeFeature(klass.id, subclass, feature.name, locale) : null}
                />
              </span>
            ))}
          </div>
        </StepPanel>
      ) : null}

      {klass ? (
        <StepPanel
          anchor="classSkills"
          title={t("Class skills (pick {count})", { count: klass.skillChoices.count })}
          help={
            <>
              {klass.skillChoices.count - state.chosenSkills.length > 0 ? (
                <span className="text-amber-300">
                  {t("{count} still to choose. ", { count: klass.skillChoices.count - state.chosenSkills.length })}
                  <button
                    type="button"
                    onClick={() => {
                      const filled = fillClassSkills({
                        classId: klass.id,
                        from: klass.skillChoices.from,
                        count: klass.skillChoices.count,
                        chosen: state.chosenSkills,
                        granted: new Set(skillSources.keys()),
                      });
                      setSuggested(filled.filter((id) => !state.chosenSkills.includes(id)));
                      state.setChosenSkills(filled);
                    }}
                    className="underline-offset-2 hover:underline"
                    data-suggest-skills
                  >
                    {t("Suggest the rest")}
                  </button>
                  {" · "}
                </span>
              ) : suggested?.length && suggested.every((id) => state.chosenSkills.includes(id)) ? (
                <span key={suggested.join()} className="reveal block text-amber-200/90">
                  {t("Suggested for a {class}: {list}. Tap any to change it. ", {
                    class: classDisplayNameFor(klass.id, locale).toLowerCase(),
                    list: suggested.map((id) => skillLabel(id, locale)).join(", "),
                  })}
                </span>
              ) : null}
              {t("A")}{" "}
              <GameTerm id="skill">{t("skill")}</GameTerm>
              {t(" you are proficient in adds your ")}
              <GameTerm id="proficiency_bonus">{t("proficiency bonus")}</GameTerm>
              {t(" to rolls that use it. Tap any ⓘ to see which ability a skill leans on. A greyed skill is already yours from your race or background, so a class pick on it would be wasted.")}
            </>
          }
        >
          <div className="flex flex-wrap gap-2">
            {klass.skillChoices.from.map((skillId) => {
              const name = skillLabel(skillId, locale);
              const source = skillSources.get(skillId.trim().toLowerCase());
              const sourceWord = source === "race" ? t("race") : source === "background" ? t("background", { context: "builder.calling.sourceBackground" }) : "";
              const grantedBy = source === "race" && race ? contentName("species", race, locale) : source === "background" && background ? contentName("backgrounds", background, locale) : "";
              const trait = source === "race" && race ? grantingTrait(race.id, name) : null;
              const info = source
                ? t("{name} is already yours: your {source} grants it{via}, so it is not offered as a class pick here.", {
                    name,
                    source: sourceWord,
                    via: trait ? t(" through {trait}", { trait }) : "",
                  }).concat(
                    grantedBy ? ` (${grantedBy})` : "",
                    "\n\n",
                    describeSkill(t, skillId, locale) ?? "",
                  ).trim()
                : describeSkill(t, skillId, locale);
              return (
                <PickPill
                  key={skillId}
                  label={name}
                  selected={state.chosenSkills.includes(skillId)}
                  disabled={Boolean(source)}
                  onClick={() => actions.toggleSkill(skillId)}
                  info={{ text: info }}
                >
                  {name}
                  {source ? t(" ({source})", { source: sourceWord }) : ""}
                </PickPill>
              );
            })}
          </div>
        </StepPanel>
      ) : null}

      <ClassChoices state={state} derived={derived} actions={actions} klass={klass} />
    </div>
  );
}

// A genre id as the filter reads it ("dark-fantasy" is "Dark fantasy").
function genreWords(genre: string): string {
  const words = genre.replace(/[-_]/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// The parts of the line over a class's write-up, joined with " · ": its
// book, its saves, its job in a fight and which of the core four it plays
// like. The card's details dialog and the build math panel's picks both
// read it.
export function classDetailsMeta(
  t: (key: string, vars?: Record<string, string | number>) => string,
  {
    id,
    meta,
    saves,
    reading,
    locale = "en",
  }: {
    id: string;
    meta?: string;
    saves?: string[];
    reading?: ReturnType<typeof classRoles>;
    // The reader's language, for the class names in a play line.
    locale?: Locale;
  },
): string[] {
  const likeWords = (names: string) =>
    names
      .split(/\s*\+\s*/)
      .map((name) => contentName("classes", name.trim(), locale))
      .join(" + ");
  return [
    meta,
    saves?.length ? t("Saves {list}", { list: saves.map((ability) => t(abilityName(ability))).join(", ") }) : "",
    reading ? t("Role: {roles}", { roles: reading.roles.map((role) => ({ "tank": t("Tank"), "dps": t("DPS", { context: "character.class-role" }), "healer": t("Healer"), "support": t("Support"), "control": t("Control"), "utility": t("Utility", { context: "character.class-role" }) } as Record<string, string>)[textKey(role)] ?? role).join(" / ") }) : "",
    reading
      ? reading.playsLike.toLowerCase() === id.toLowerCase()
        ? t("One of the core four")
        : t("Plays like {like}", { like: likeWords(reading.playsLike) }).concat(reading.suggested ? t(" (suggested)") : "")
      : "",
  ].filter((part): part is string => Boolean(part));
}
