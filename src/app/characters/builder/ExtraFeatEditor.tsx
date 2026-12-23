"use client";

import { Plus, X } from "lucide-react";
import { useRef, useState } from "react";
import { GameIcon } from "@/components/ui/GameIcon";
import { InfoButton } from "@/components/ui/InfoDialog";
import { Reveal } from "@/components/ui/Reveal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Select } from "@/components/ui/Select";
import { extraFeatLabel, giftWords } from "@/components/sheet/extra-feat-words";
import { cn } from "@/lib/cn";
import { useContentCampaign } from "@/lib/content-scope";
import { contentName } from "@/lib/content/names";
import { contentSlug } from "@/lib/help";
import { textKey } from "@/lib/language/text-logic";
import { useLocale, useT } from "@/lib/locale";
import {
  giftPrerequisite,
  giveDraftOf,
  isMarked,
  markExtra,
  sheetsMet,
  type GiftDraft,
  type GiveDraft,
} from "@/lib/characters/gift-draft-logic";
import { ABILITIES, EXTRA_FEATS_MAX, type Ability, type ExtraFeat } from "@/lib/schemas/sheet";
import { ABILITY_SCORE_CAP } from "@/lib/srd/asi";
import { appliedExtras, leftOutExtras, waitingExtras, type ExtraFeatContext, type FeatHolder } from "@/lib/srd/extra-feats";
import { authoredFeatDesc, authoredFeatPrerequisite, featAbilityIncrease, tableFeat } from "@/lib/srd/feat-effects";
import { featGrantSpec, featOwed } from "@/lib/srd/feat-grants";
import { repeatableFeat } from "@/lib/srd/feat-repeat";
import { ui } from "@/lib/ui";
import CatalogBrowser from "./CatalogBrowser";
import ContentPicker, { type PickerEntry } from "./ContentPicker";
import FeatChoicesFields from "./FeatChoicesFields";
import { entryPrerequisite, prerequisiteNote } from "./featPrereqs";
import { useFeatTexts } from "./useFeatDescs";

// Giving a hero a feat beyond what its level earned (issue 1542), and taking
// one back: the lead's Adjust dialog and the owner's library page. A feat
// given here is whole, so each new one asks for what its text leaves open,
// with the pieces the builder and the level-up use, and says what it changes.
// Nothing is sent from here: the draft goes with the caller's Save, and the
// server makes the change (src/lib/srd/extra-feats.ts).

const ABILITY_WORDS: Record<Ability, string> = {
  str: "Strength",
  dex: "Dexterity",
  con: "Constitution",
  int: "Intelligence",
  wis: "Wisdom",
  cha: "Charisma",
};

export default function ExtraFeatEditor({
  sheet,
  level,
  draft,
  onChange,
}: {
  // The character as the caller's other edits would leave it.
  sheet: FeatHolder;
  level: number;
  draft: GiftDraft;
  onChange: (draft: GiftDraft) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const campaignId = useContentCampaign();
  const count = useRef(0);
  const [picking, setPicking] = useState(false);
  const extras = sheet.extraFeats ?? [];
  const { descs, prerequisites } = useFeatTexts([...draft.give.map((entry) => entry.feat), ...extras.map((entry) => entry.feat)]);
  const descOf = (feat: string) => authoredFeatDesc(feat) ?? descs[textKey(feat)] ?? "";
  const prerequisiteOf = (feat: string) => authoredFeatPrerequisite(feat) ?? prerequisites[textKey(feat)] ?? "";
  // What the browser can say of a feat before the server does: its text and
  // what it runs as. A class's hit die and a spell's level only the server
  // reads, and neither changes what these fields show.
  const context: ExtraFeatContext = {
    classOf: () => null,
    featOf: (name) => ({ name, desc: descOf(name), prerequisite: prerequisiteOf(name), runsAs: tableFeat(name, campaignId)?.runsAs }),
    spellOf: () => null,
  };
  const { steps, last } = sheetsMet(sheet, level, draft, context);
  // A feat already held is not offered again, but for the one whose text
  // allows it.
  const held = last.feats.filter((feat) => !repeatableFeat(feat));
  const heldKeys = new Set(held.map(textKey));
  const judge = (entry: PickerEntry) => {
    const check = giftPrerequisite(last, level, entryPrerequisite(entry));
    return check.state === "none" ? null : { blocked: false, note: prerequisiteNote(check) };
  };
  const full = appliedExtras(last).length >= EXTRA_FEATS_MAX;
  const open = picking && !full;

  function give(entry: PickerEntry) {
    if (heldKeys.has(textKey(entry.name))) {
      return;
    }
    count.current += 1;
    const text = descOf(entry.name) || String((entry.data as { desc?: unknown } | undefined)?.desc ?? "");
    onChange({ ...draft, give: [...draft.give, giveDraftOf(`${textKey(entry.name)}-${count.current}`, entry.name, last.abilities, text)] });
    setPicking(false);
  }
  const edit = (id: string, change: Partial<GiveDraft>) =>
    onChange({ ...draft, give: draft.give.map((entry) => (entry.id === id ? { ...entry, ...change } : entry)) });

  return (
    <div className="space-y-2" data-extra-feats>
      {waitingExtras(sheet).map((entry) => (
        <BroughtFeat key={`waits-${extraFeatLabel(entry, locale)}`} name={sheet.name} entry={entry} draft={draft} onChange={onChange} />
      ))}
      {appliedExtras(sheet).length ? (
        <ul className="stagger space-y-1.5">
          {appliedExtras(sheet).map((entry) => (
            <GivenFeat key={extraFeatLabel(entry, locale)} entry={entry} going={isMarked(draft, "take", entry)} onMark={(on) => onChange(markExtra(draft, "take", entry, on))} />
          ))}
        </ul>
      ) : null}
      {leftOutExtras(sheet).map((entry) => (
        <BroughtFeat key={`out-${extraFeatLabel(entry, locale)}`} name={sheet.name} entry={entry} draft={draft} onChange={onChange} />
      ))}

      {draft.give.map((entry, index) => (
        <NewFeat
          key={entry.id}
          entry={entry}
          desc={descOf(entry.feat)}
          prerequisite={prerequisiteOf(entry.feat)}
          met={steps[index].met}
          after={steps[index].after}
          level={level}
          onEdit={(change) => edit(entry.id, change)}
          onRemove={() => onChange({ ...draft, give: draft.give.filter((other) => other.id !== entry.id) })}
        />
      ))}

      <button
        type="button"
        aria-expanded={open}
        disabled={full}
        onClick={() => setPicking(!picking)}
        className={cn(ui.btnSmall, "min-h-10")}
      >
        {open ? <X className="size-3.5" aria-hidden="true" /> : <Plus className="size-3.5" aria-hidden="true" />}
        {open ? t("Close the feat list") : draft.give.length || extras.length ? t("Give another feat") : t("Give an extra feat")}
      </button>
      {full ? <p className="live-in text-xs text-stone-500">{t("A sheet holds {count} extra feats at most.", { count: EXTRA_FEATS_MAX })}</p> : null}
      <Reveal open={open}>
        <div className="space-y-1.5 pb-1">
          <ContentPicker
            kind="feats"
            placeholder={t("Search feats (e.g. alert, tough)")}
            hide={(entry) => heldKeys.has(textKey(entry.name))}
            judge={judge}
            onPick={give}
          />
          <CatalogBrowser
            kind="feats"
            buttonLabel={t("Browse every feat")}
            selectedNames={held}
            judge={judge}
            onPick={give}
            sections={[{ key: "feats:all", label: t("All feats") }]}
          />
        </div>
      </Reveal>
    </div>
  );
}

// An extra feat the hero has: who gave it, and the way to take it back. One
// marked to go stays in sight, struck through, until Save.
function GivenFeat({ entry, going, onMark }: { entry: ExtraFeat; going: boolean; onMark: (on: boolean) => void }) {
  const t = useT();
  const locale = useLocale();
  const name = extraFeatLabel(entry, locale);
  return (
    <li className="live-in flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-stone-700/60 bg-stone-950/40 px-2 py-1" data-extra-feat={entry.feat}>
      <GameIcon icon={{ kind: "feat", key: entry.feat }} size="size-7" className="shrink-0" />
      <span className="min-w-0 grow">
        <span className={cn("block text-sm transition-colors duration-200", going ? "text-stone-400 line-through" : "text-stone-100")}>{name}</span>
        <span key={String(going)} className="live-in block text-xs text-stone-400">
          {going ? t("Goes when you save, with everything it gave.") : giftWords(entry, t)}
        </span>
      </span>
      <InfoButton label={name} reference={{ kind: "feats", slug: contentSlug(entry.feat), name: entry.feat }} />
      <button
        type="button"
        onClick={() => onMark(!going)}
        aria-label={going ? t("Keep {name}", { name }) : t("Take back {name}", { name })}
        className={cn(ui.btnSmall, "min-h-10 px-2.5 py-1 text-xs")}
      >
        {going ? t("Keep") : t("Take back", { context: "feat.takeBack" })}
      </button>
    </li>
  );
}

// A feat the hero brought from its library: whoever runs the story answers.
function BroughtFeat({ name, entry, draft, onChange }: { name: string; entry: ExtraFeat; draft: GiftDraft; onChange: (draft: GiftDraft) => void }) {
  const t = useT();
  const locale = useLocale();
  const feat = extraFeatLabel(entry, locale);
  const value = isMarked(draft, "allow", entry) ? "allow" : isMarked(draft, "leaveOut", entry) || entry.state === "out" ? "leaveOut" : "";
  const says = entry.state === "out" ? t("{name}'s extra feat {feat} is left out of this table.", { name, feat }) : t("{name} brings an extra feat: {feat}", { name, feat });
  return (
    <div className="live-in flex flex-wrap items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-950/20 px-2.5 py-2" data-brought-feat={entry.feat}>
      <p className="min-w-0 grow basis-40 text-xs text-stone-200">
        {says} <InfoButton label={feat} reference={{ kind: "feats", slug: contentSlug(entry.feat), name: entry.feat }} className="align-middle" />
      </p>
      <SegmentedControl<"" | "allow" | "leaveOut">
        options={[
          { value: "allow", label: t("Allow") },
          { value: "leaveOut", label: t("Leave out") },
        ]}
        value={value}
        onChange={(answer) => answer && onChange(answer === "leaveOut" && entry.state === "out" ? markExtra(draft, "allow", entry, false) : markExtra(draft, answer, entry, true))}
        size="sm"
        label={says}
        className="shrink-0"
        optionClassName="pointer-coarse:min-h-10"
      />
    </div>
  );
}

function NewFeat({
  entry,
  desc,
  prerequisite,
  met,
  after,
  level,
  onEdit,
  onRemove,
}: {
  entry: GiveDraft;
  desc: string;
  prerequisite: string;
  met: FeatHolder;
  after: FeatHolder;
  level: number;
  onEdit: (change: Partial<GiveDraft>) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const name = contentName("feats", entry.feat, locale);
  const abilityWord = (ability: Ability) => t(ABILITY_WORDS[ability]);
  const check = giftPrerequisite(met, level, prerequisite);
  const from = featAbilityIncrease(entry.feat, desc)?.from ?? [];
  const spec = featGrantSpec(desc);
  const owed = featOwed(name, spec, entry.picks);
  const raised = ABILITIES.find((ability) => after.abilities[ability] !== met.abilities[ability]);
  const gains = [
    ...(raised ? [`${abilityWord(raised)} ${met.abilities[raised]} → ${after.abilities[raised]}`] : []),
    ...(after.maxHp !== met.maxHp ? [t("Max HP {from} → {to}", { from: met.maxHp, to: after.maxHp })] : []),
  ];
  const { languages, skills, expertise, weapons, tools, armor } = met.proficiencies;
  return (
    <section aria-label={name} className="reveal-pop rounded-lg border border-amber-500/40 bg-stone-950/60 p-2.5" data-new-feat={entry.feat}>
      <div className="flex min-h-10 items-center gap-2">
        <GameIcon icon={{ kind: "feat", key: entry.feat }} size="size-8" className="shrink-0" />
        <span className="min-w-0 grow text-sm text-amber-100">{name}</span>
        <InfoButton label={name} reference={{ kind: "feats", slug: contentSlug(entry.feat), name: entry.feat }} />
        <button type="button" onClick={onRemove} aria-label={t("Remove {feat}", { feat: name })} className={cn(ui.iconAction, "opacity-100")}>
          <X className="size-4" />
        </button>
      </div>
      {check.state === "none" ? null : (
        <p className={cn("mt-1 text-xs", check.state === "unmet" ? "text-amber-300" : "text-stone-500")} data-gift-prerequisite={check.state}>
          {check.state === "unmet"
            ? t("Requirement not met: {note}. You can still give it.", { note: prerequisiteNote(check) })
            : t("Requires: {note}", { note: prerequisiteNote(check) })}
        </p>
      )}
      {from.length > 1 ? (
        <label className="mt-2 block sm:w-64">
          <span className="mb-1 block text-xs text-stone-500">{t("{feat} raises by 1", { feat: name })}</span>
          <Select<Ability>
            value={entry.ability ?? from[0]}
            onChange={(ability) => onEdit({ ability })}
            label={t("{feat} raises", { feat: name })}
            className="w-full"
            options={from.map((ability) => ({
              value: ability,
              label: `${abilityWord(ability)} (${met.abilities[ability]})`,
              disabled: met.abilities[ability] >= ABILITY_SCORE_CAP && ability !== entry.ability,
            }))}
          />
        </label>
      ) : null}
      <FeatChoicesFields
        feat={entry.feat}
        desc={desc}
        spec={spec}
        picks={entry.picks}
        known={{ languages, skills, expertise: expertise ?? [], weapons, tools, armor }}
        onChange={(picks) => onEdit({ picks })}
      />
      {owed ? (
        <p key={owed} className="live-in mt-1.5 text-xs text-amber-300">{owed}</p>
      ) : gains.length ? (
        <p key={gains.join()} className="live-in mt-1.5 text-xs text-emerald-300">{gains.join(" · ")}</p>
      ) : null}
    </section>
  );
}
