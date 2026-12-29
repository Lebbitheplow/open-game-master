"use client";

import { GameTerm } from "@/components/ui/GameTerm";
import { InfoButton } from "@/components/ui/InfoDialog";
import { cn } from "@/lib/cn";
import { describeSkill } from "@/lib/help";
import { skillLabel, SRD_SKILLS } from "@/lib/srd";
import { expertiseAllowed, expertiseSlotsFor, THIEVES_TOOLS } from "@/lib/srd/features";
import type { ClassOption } from "../useBuilderOptions";
import type { BuilderActions, BuilderDerived } from "../useBuilderDerived";
import type { BuilderState } from "../useBuilderState";
import { PickPill, StepPanel } from "./shared";
import { textKey } from "@/lib/language/text-logic";
import { countedTools } from "../tool-count-logic";
import { splitToolGrants, toolLabel } from "@/lib/srd/tool-choices";
import { contentName } from "@/lib/content/names";
import { isPoolKind } from "@/lib/srd/workshop-pools";
import { builderSpeaks, translateContext } from "@/lib/i18n/translate";
import { optionFeatureName, optionKindRule, optionPicksSpells, optionReqWords } from "@/lib/srd/options";
import { contentSlug } from "@/lib/help";
import { useLocale, useT, useTp } from "@/lib/locale";
import { subclassChoiceSummary } from "@/lib/content/subclass-choices";
import { featChoice } from "@/lib/schemas/sheet";
import FeatChoicesFields, { knownTraining } from "../FeatChoicesFields";

const optionCard = (selected: boolean) =>
  cn(
    "rounded-lg border px-3 py-2 text-left transition-colors duration-150",
    selected
      ? "border-amber-500/60 bg-amber-400/10 text-amber-100"
      : "border-stone-600/60 text-stone-300 hover:border-amber-500/40 hover:bg-stone-900/70",
  );

// A card that holds its pick and an info button side by side: the ring a
// key press brings goes round the whole card, as on a card that is one
// button (the fighting styles), rather than the browser's square tight
// round the words inside it.
const splitCard =
  "has-[>button:first-child:focus-visible]:outline-2 has-[>button:first-child:focus-visible]:outline-offset-2 has-[>button:first-child:focus-visible]:outline-amber-400 [&>button:first-child]:focus-visible:outline-none";

// The class-specific pick lists that only appear when the class and level
// earn them: expertise, fighting styles, and the option slots (invocations,
// maneuvers, metamagic, pact boons, infusions, runes, disciplines).
export function ClassChoices({
  state,
  derived,
  actions,
  klass,
}: {
  state: BuilderState;
  derived: BuilderDerived;
  actions: BuilderActions;
  klass: ClassOption | undefined;
}) {
  const t = useT();
  const locale = useLocale();
  const { effectiveLevel, proficientSkills, styleSlots, styleChoices, optionSlots } = derived;
  // Each class's own at its own level: a rogue taken second brings two.
  const expertiseSlots = klass ? (derived.expertiseSlots ?? expertiseSlotsFor(klass.id, effectiveLevel)) : 0;
  const classIds = derived.classList?.length ? derived.classList.map((entry) => entry.id) : klass ? [klass.id] : [];
  // Only picks in a skill the character still has count: dropping a class
  // skill takes its expertise with it, here and in the step's gate.
  // Any skill the character holds, its subclass's and feats' too.
  const expertiseSkills = derived.expertiseSkills ?? proficientSkills;
  const expertiseChosen = state.expertisePicks.filter((skillId) => expertiseAllowed(skillId, expertiseSkills, classIds));
  // A rogue may take thieves' tools in place of a skill.
  const expertiseOptions = classIds.includes("rogue") ? [...expertiseSkills, THIEVES_TOOLS] : expertiseSkills;
  return (
    <>
      {/* Drawn from the skills alone, never from the sheet preview: that waits
          on ability scores, which are a later step, and this step cannot be
          left until its expertise is picked. */}
      {klass && expertiseSlots > 0 ? (
        <StepPanel
          anchor="expertise"
          title={t("Expertise (pick {count})", { count: expertiseSlots })}
          help={
            <>
              {expertiseSlots - expertiseChosen.length > 0 ? (
                <span className="text-amber-300">
                  {t("{count} still to choose. ", { count: expertiseSlots - expertiseChosen.length })}
                </span>
              ) : null}
              <GameTerm id="expertise">{t("Expertise")}</GameTerm>
              {t(" doubles your ")}
              <GameTerm id="proficiency_bonus">{t("proficiency bonus")}</GameTerm>
              {t(" on the chosen skills.")}
            </>
          }
        >
          <div className="flex flex-wrap gap-2">
            {proficientSkills.length === 0 ? (
              <span className="text-xs text-stone-500">{t("Pick your class skills above first.")}</span>
            ) : null}
            {expertiseOptions.map((skillId) => {
              const skill = SRD_SKILLS.find((entry) => entry.id === skillId);
              const selected = expertiseChosen.includes(skillId);
              const label = skill ? (builderSpeaks(locale) ? skillLabel(skill.id, locale) : skill.name) : skillId === THIEVES_TOOLS ? t("Thieves' tools") : skillId;
              return (
                <PickPill
                  key={skillId}
                  label={label}
                  selected={selected}
                  info={{ text: skill ? describeSkill(t, skillId, locale) : t("Your proficiency bonus is doubled for ability checks you make with thieves' tools.") }}
                  onClick={() =>
                    state.setExpertisePicks((current) => {
                      // Picks whose skill has since been dropped are swept
                      // out here, so they never hold a slot they cannot use.
                      const live = current.filter((entry) => expertiseOptions.includes(entry));
                      return selected
                        ? live.filter((entry) => entry !== skillId)
                        : live.length < expertiseSlots
                          ? [...live, skillId]
                          : live;
                    })
                  }
                >
                  {label}
                </PickPill>
              );
            })}
          </div>
        </StepPanel>
      ) : null}

      {styleSlots > 0 ? (
        <StepPanel
          anchor="styles"
          title={t("Fighting style (pick {count})", { count: styleSlots })}
          help={
            styleSlots - state.stylePicks.length > 0 ? (
              <span className="text-amber-300">
                {t("{count} still to choose. A fighting style is a permanent edge with one kind of weapon or armour; read each card before picking.", { count: styleSlots - state.stylePicks.length })}
              </span>
            ) : undefined
          }
        >
          <div className="grid gap-1.5 sm:grid-cols-2">
            {styleChoices.map((style) => {
              const selected = state.stylePicks.includes(style.id);
              return (
                <button
                  key={style.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() =>
                    state.setStylePicks((current) =>
                      selected
                        ? current.filter((entry) => entry !== style.id)
                        : current.length < styleSlots
                          ? [...current, style.id]
                          : current,
                    )
                  }
                  className={optionCard(selected)}
                >
                  <span className="block text-xs">{t(style.name, { context: "builder.fightingStyle.name" })}</span>
                  <span className="block text-sm text-stone-500">{t(style.description, { context: "builder.fightingStyle.description" })}</span>
                </button>
              );
            })}
          </div>
        </StepPanel>
      ) : null}

      {optionSlots.map((slot) => {
        // A pick of spells (a Smuggler's Legerdemain cantrips) says its rule
        // once, here, and each spell's info opens the spell itself: the same
        // line on every card told a player nothing about Gust or Mold Earth.
        const spells = optionPicksSpells(slot.kind);
        const rule = optionKindRule(slot.kind);
        const localize = locale === "zh" && !isPoolKind(slot.kind);
        const optionWord = (name: string) => localize ? translateContext(locale, name, "builder.class.option") : name;
        return (
        <StepPanel
          key={slot.kind}
          anchor="options"
          title={t("{label} (pick {total})", { label: optionWord(slot.label), total: slot.total })}
          help={
            <>
              {slot.remaining > 0 ? (
                <span className="text-amber-300">
                  {[
                    Math.floor(slot.remaining) ? t("{count} still to choose", { count: Math.floor(slot.remaining) }) : "",
                    slot.remaining - Math.floor(slot.remaining) >= 0.5 ? t("and one more humanoid race to pair") : "",
                  ]
                    .filter(Boolean)
                    .join(" ")}
                  .{" "}
                </span>
              ) : null}
              {rule ? `${localize ? t(rule) : rule} ` : null}
              {spells
                ? t("Tap the info button on any one to read the spell.")
                : t(" These are real abilities your character gets. Tap the info button on any one to read what it does.")}
            </>
          }
        >
          <div className="grid gap-1.5 sm:grid-cols-2">
            {slot.options.map((option) => {
              const selected = slot.chosen.some(
                (chosenName) => textKey(chosenName) === textKey(option.n),
              );
              // Not open yet (a level the class has not reached): shown, and
              // closed, as the level-up shows it. One already chosen can
              // still be let go.
              const label = spells && localize ? contentName("spells", option.n, locale) : optionWord(option.n);
              const description = localize ? t(option.d) : option.d;
              const needs = optionReqWords(option);
              const requirement = needs ? optionWord(needs) : "";
              const notYet = selected ? undefined : derived.optionUnmet?.[optionFeatureName(slot.kind, option.n)];
              return (
                <div key={option.n} className={cn(optionCard(selected), "flex items-start gap-1", splitCard, notYet && "opacity-60")}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    disabled={Boolean(notYet)}
                    onClick={() => actions.toggleOption(slot, option.n)}
                    // A finger's height even when the card holds only a
                    // spell's name (a Legerdemain cantrip).
                    className="min-h-10 grow text-left disabled:cursor-not-allowed"
                  >
                    <span className="block text-xs">{label}</span>
                    {notYet || requirement || !spells ? (
                      <span className="block text-sm text-stone-500">
                        {notYet ? t("Not yet: {reason}", { reason: notYet }) + " " : requirement ? t("Requires {req}. ", { req: requirement }) : ""}
                        {spells ? "" : description}
                      </span>
                    ) : null}
                  </button>
                  {spells ? (
                    <InfoButton label={label} note={description} reference={{ kind: "spells", slug: contentSlug(option.n), name: option.n }} />
                  ) : (
                    <InfoButton
                      label={label}
                      meta={requirement ? t("Requires {req}", { req: requirement }) : undefined}
                      text={description}
                    />
                  )}
                </div>
              );
            })}
          </div>
        </StepPanel>
        );
      })}

      {/* A workshop subclass's own choice (issue #833): a bloodline, an
          element. One option, picked like the lists above; what it gives is
          said on its card. */}
      {(derived.subclassChoiceSlots ?? []).map((slot) => (
        <StepPanel
          key={`${slot.classId}|${slot.label}`}
          anchor="options"
          title={t("{label} (pick 1)", { label: slot.label })}
          help={
            <>
              {slot.chosen ? null : <span className="text-amber-300">{t("1 still to choose. ")}</span>}
              {t("{subclass} asks for this. Each option gives your character what its card says.", { subclass: slot.subclass })}
            </>
          }
        >
          <div className="grid gap-1.5 sm:grid-cols-2" role="group" aria-label={slot.label}>
            {slot.options.map((option) => {
              const selected = slot.chosen?.name === option.name;
              const gives = subclassChoiceSummary(option);
              return (
                <div key={option.id} className={cn(optionCard(selected), "flex items-start gap-1", splitCard)}>
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => actions.pickSubclassChoice(slot.label, option.name)}
                    className="min-h-[40px] grow text-left"
                  >
                    <span className="block text-xs">{option.name}</span>
                    <span className="block text-sm text-stone-500">
                      {option.description ? `${option.description} ` : ""}
                      {gives}
                    </span>
                  </button>
                  <InfoButton label={option.name} meta={slot.subclass} text={[option.description, gives].filter(Boolean).join(" ")} />
                </div>
              );
            })}
          </div>
        </StepPanel>
      ))}

      {/* What the class itself teaches beside its picks: a ranger's Favored
          Enemy language (src/lib/srd/subclass-training.ts CLASS_TABLE). It
          may wait, but asked here it is made with the character. */}
      {derived.subclassTraining
        .filter((grant) => grant.optional)
        .map((grant) => (
          <StepPanel key={grant.name} anchor="options" title={grant.name}>
            <FeatChoicesFields
              feat={grant.name}
              spec={grant.spec}
              picks={featChoice(state.featChoices, grant.name)}
              known={knownTraining(derived)}
              onChange={(picks) => state.setFeatPicks(grant.name, picks)}
              source="subclass"
            />
          </StepPanel>
        ))}
    </>
  );
}

// "Three musical instruments of your choice", "one gaming set": the sheet
// names the tools, so each open grant is a row of pills the player picks
// from. Nothing is picked for them; the step waits. Asked beside the
// background (backlog F4), the first step where both the class's grants and
// the background's are known, and each says which one it comes from.
export function ToolGrantPanels({
  state,
  derived,
  classTools = [],
  className,
  backgroundName,
}: {
  state: BuilderState;
  derived: BuilderDerived;
  // The class's own tool lines: its open grants come first in
  // derived.toolGrants, the background's after (useBuilderDerived.ts).
  classTools?: string[];
  className?: string;
  backgroundName?: string;
}) {
  const t = useT();
  const tp = useTp();
  const locale = useLocale();
  const { toolGrants } = derived;
  const fromClass = splitToolGrants(classTools).choices.length;
  return (
    <>
      {toolGrants.choices.map((choice, index) => {
        // The picks this choice holds: a replacement tool's list is every
        // tool, so a pick is this panel's only where it was placed.
        const mine = toolGrants.chosen.filter((_, at) => toolGrants.placedIn[at] === index);
        const left = toolGrants.left[index] ?? 0;
        const tools = countedTools(t, choice.label, choice.count);
        // Whose grant it is; a class taken second names its own levels
        // (derived.toolSources, backlog F9).
        const rawSource = derived.toolSources?.[index];
        const source = rawSource
          ? (() => {
              let m = /^your class, background and species, which give you (.+) twice$/.exec(rawSource);
              if (m) {
                const tools = m[1].split(" and ").map((entry) => toolLabel(entry.trim(), t)).join(` ${t("and")} `);
                return t("your class, background and species, which give you {tools} twice", { tools });
              }
              m = /^your (.+) class$/.exec(rawSource);
              if (m) return t("your {name} class", { name: contentName("classes", m[1], locale) });
              m = /^your (.+) background$/.exec(rawSource);
              if (m) return t("your {name} background", { name: contentName("backgrounds", m[1], locale) });
              m = /^your (.+) levels$/.exec(rawSource);
              if (m) return t("your {name} levels", { name: contentName("classes", m[1], locale) });
              return t(rawSource);
            })()
          : (index < fromClass
            ? className
              ? t("your {name} class", { name: className })
              : ""
            : backgroundName
              ? t("your {name} background", { name: backgroundName })
              : "");
        return (
          <StepPanel
            key={`${choice.label}-${index}`}
            anchor="tools"
            title={tools ? t("Tool proficiency: {tools}", { tools }) : tp("Tool proficiency: {count} {label}", "Tool proficiency: {count} {label}s", { count: choice.count, label: t(choice.label) })}
            help={
              left > 0 || source ? (
                <>
                  {left > 0 ? <span className="text-amber-300">{t("{count} still to choose. ", { count: left })}</span> : null}
                  {source ? t("From {source}.", { source }) : null}
                </>
              ) : undefined
            }
          >
            <div className="flex flex-wrap gap-2">
              {choice.from.map((tool) => {
                const selected = mine.includes(tool);
                return (
                  <PickPill
                    key={tool}
                    label={toolLabel(tool, t)}
                    selected={selected}
                    onClick={() => {
                      if (selected) {
                        state.setToolPicks(() => toolGrants.chosen.filter((entry) => entry !== tool));
                        return;
                      }
                      if (left > 0) {
                        state.setToolPicks(() => [...toolGrants.chosen, tool]);
                        return;
                      }
                      // A single pick swaps; a full set of several waits for
                      // one to be let go, as expertise does.
                      if (choice.count === 1 && mine[0]) {
                        state.setToolPicks(() => [
                          ...toolGrants.chosen.filter((entry) => entry !== mine[0]),
                          tool,
                        ]);
                      }
                    }}
                  >
                    {toolLabel(tool, t)}
                  </PickPill>
                );
              })}
            </div>
          </StepPanel>
        );
      })}
    </>
  );
}
