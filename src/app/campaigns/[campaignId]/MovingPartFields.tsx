"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ContentPick } from "@/components/ui/ContentPick";
import { NumberStepper } from "@/components/ui/NumberStepper";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { StampPicker } from "@/app/campaigns/[campaignId]/StampPicker";
import type { PartsPanelLists } from "@/app/campaigns/[campaignId]/MovingPartsPanel";
import { BRUSHES, brushLabel, type Brush } from "@/lib/battlemap/paint";
import {
  EFFECT_KINDS,
  PART_LIMITS,
  PART_SKILLS,
  PART_STYLES,
  PART_WHO,
  TRIGGER_KINDS,
  afterChoices,
  styleFor,
  type MovingPart,
  type PartAfter,
  type PartEffect,
  type PartEffectKind,
  type PartSkill,
  type PartStyle,
  type PartTrigger,
  type PartTriggerKind,
  type PartWho,
} from "@/lib/battlemap/moving-parts";
import { SAMPLE_TRAPS } from "@/lib/srd/trap-specs";
import { useT } from "@/lib/locale";

// The fields of one moving part (moving-parts.ts), the ones a preset fills.
// `MovingPartEssentials` are the answers only the GM has (which monster,
// which map, how far a platform goes); `MovingPartFields` is everything else.
// A field shows only where it can matter.
//
// The words in these tables are the dictionaries' keys, passed through t().

const EFFECT_LABELS: Record<PartEffectKind, string> = {
  ground: "Its squares become something else",
  grow: "Something spreads from it",
  close: "Something closes in from its edges",
  move: "It travels, carrying whoever is on it",
  turn: "It makes a quarter turn",
  prop: "An object becomes another object",
  creature: "An object turns out to be a monster",
  trap: "A trap goes off",
  map: "It leads to another map",
};

const TRIGGER_LABELS: Record<PartTriggerKind, string> = {
  step: "Someone steps on it",
  leave: "Someone steps off it",
  use: "Someone beside it works it",
  round: "A round begins",
  found: "Someone finds it",
  broken: "The object it is named after is smashed",
  hand: "Only when I say so",
};

const WHO_LABELS: Record<PartWho, string> = {
  any: "Anyone",
  party: "Only the party",
  enemy: "Only enemies",
  large: "Only something Large or bigger",
};

const AFTER_LABELS: Record<PartAfter, string> = {
  once: "It stays that way",
  again: "It goes again, and further each time",
  toggles: "The next time puts it back",
  returns: "It goes back by itself",
  held: "It lasts while the plates are covered",
};

const STYLE_LABELS: Record<PartStyle, string> = {
  flip: "Flips over",
  crumble: "Crumbles",
  slide: "Slides",
  flood: "Wells up",
  fade: "Fades",
  rise: "Rises",
};

const SKILL_LABELS: Record<PartSkill, string> = {
  athletics: "Athletics",
  sleight_of_hand: "Sleight of Hand",
  investigation: "Investigation",
  arcana: "Arcana",
  perception: "Perception",
};

const FRESH_EFFECT: Record<PartEffectKind, PartEffect> = {
  ground: { kind: "ground", to: "pit", each: false },
  grow: { kind: "grow", to: "water" },
  close: { kind: "close", to: "wall" },
  move: { kind: "move", dx: 3, dy: 0, leaves: "chasm" },
  turn: { kind: "turn" },
  prop: { kind: "prop", name: "Rubble", stamp: "rubble" },
  creature: { kind: "creature", monster: "Mimic" },
  trap: { kind: "trap", trap: "Poison Darts" },
  map: { kind: "map", mapId: "", name: "" },
};

const FRESH_TRIGGER: Record<PartTriggerKind, PartTrigger> = {
  step: { kind: "step", who: "any", all: false },
  leave: { kind: "leave", who: "any" },
  use: { kind: "use", check: null },
  round: { kind: "round", round: 2, every: 0 },
  found: { kind: "found" },
  broken: { kind: "broken" },
  hand: { kind: "hand" },
};

type Edit = (patch: Partial<MovingPart>) => void;

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <span className="block text-[11px] text-stone-400">{label}</span>
      {children}
    </div>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex min-h-8 items-center gap-2 text-[11px] text-stone-300 pointer-coarse:min-h-10">
      <Switch on={on} onChange={onChange} label={label} />
      {label}
    </label>
  );
}

// A DC that may not be there at all.
function OptionalDc({ label, value, fresh, onChange }: { label: string; value: number | null; fresh: number; onChange: (dc: number | null) => void }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <Toggle label={label} on={value !== null} onChange={(on) => onChange(on ? fresh : null)} />
      {value !== null ? <NumberStepper value={value} min={1} max={PART_LIMITS.dc} size="sm" label={t("{what}: DC", { what: label })} suffix={t("DC")} onChange={onChange} className="w-full" /> : null}
    </div>
  );
}

// The workshop's own traps beside the rules' samples, asked for once.
let ownTraps: Promise<string[]> | null = null;
function useTrapNames(): string[] {
  const [own, setOwn] = useState<string[]>([]);
  useEffect(() => {
    let left = false;
    ownTraps ??= fetch("/api/homebrew?kind=hazard")
      .then((response) => (response.ok ? response.json() : { entries: [] }))
      .then((body: { entries?: Array<{ name?: unknown; data?: { hazardKind?: unknown } }> }) =>
        (body.entries ?? []).flatMap((entry) => (typeof entry.name === "string" && (entry.data?.hazardKind ?? "trap") === "trap" ? [entry.name] : [])),
      )
      .catch(() => {
        ownTraps = null;
        return [];
      });
    void ownTraps.then((names) => (left ? undefined : setOwn(names)));
    return () => {
      left = true;
    };
  }, []);
  return own;
}

function TrapSelect({ value, onChange }: { value: string; onChange: (trap: string) => void }) {
  const t = useT();
  const own = useTrapNames();
  const names = [...new Set([...SAMPLE_TRAPS.map((trap) => trap.name), ...own, value])];
  return (
    <Select<string>
      value={value}
      onChange={onChange}
      label={t("Which trap")}
      size="sm"
      className="w-full"
      options={names.map((name) => ({ value: name, label: own.includes(name) ? name : t(name) }))}
    />
  );
}

export function MovingPartEssentials({ part, lists, onEdit }: { part: MovingPart; lists: PartsPanelLists; onEdit: Edit }) {
  const t = useT();
  const { does } = part;
  switch (does.kind) {
    case "move": {
      const set = (patch: { dx?: number; dy?: number }) => {
        const next = { ...does, ...patch };
        // Nowhere to go is no part at all (moving-parts.ts effectOf).
        if (next.dx || next.dy) {
          onEdit({ does: next });
        }
      };
      return (
        <div className="grid grid-cols-2 gap-1.5">
          <Row label={t("Squares right")}>
            <NumberStepper value={does.dx} min={-PART_LIMITS.travel} max={PART_LIMITS.travel} size="sm" label={t("Squares right, or left below zero")} onChange={(dx) => set({ dx })} className="w-full" />
          </Row>
          <Row label={t("Squares down")}>
            <NumberStepper value={does.dy} min={-PART_LIMITS.travel} max={PART_LIMITS.travel} size="sm" label={t("Squares down, or up below zero")} onChange={(dy) => set({ dy })} className="w-full" />
          </Row>
        </div>
      );
    }
    case "creature":
      return (
        <Row label={t("The monster: {name}", { name: does.monster })}>
          <ContentPick kind="monsters" placeholder={t("Choose another monster")} label={t("The monster")} onPick={(entry) => onEdit({ does: { kind: "creature", monster: entry.name } })} />
        </Row>
      );
    case "trap":
      return (
        <Row label={t("Which trap")}>
          <TrapSelect value={does.trap} onChange={(trap) => onEdit({ does: { kind: "trap", trap } })} />
        </Row>
      );
    case "map": {
      const known = lists.maps.some((map) => map.id === does.mapId);
      return (
        <Row label={t("It leads to")}>
          <Select<string>
            value={does.mapId}
            label={t("It leads to")}
            placeholder={t("Choose a map")}
            size="sm"
            className="w-full"
            onChange={(id) => onEdit({ does: { kind: "map", mapId: id, name: lists.maps.find((map) => map.id === id)?.name ?? "" } })}
            options={[...(known || !does.name ? [] : [{ value: does.mapId, label: does.name }]), ...lists.maps.map((map) => ({ value: map.id, label: map.name }))]}
          />
        </Row>
      );
    }
    case "prop":
      return lists.objects?.length ? (
        <Row label={t("It becomes: {name}", { name: does.name })}>
          <StampPicker objects={lists.objects} ownSets={lists.ownSets} value={does.stamp || undefined} onPick={(object) => (object ? onEdit({ does: { kind: "prop", stamp: object.id, name: (object.label ?? object.id).slice(0, PART_LIMITS.name) } }) : undefined)} />
        </Row>
      ) : null;
    default:
      return null;
  }
}

export function MovingPartFields({ part, lists, onEdit }: { part: MovingPart; lists: PartsPanelLists; onEdit: Edit }) {
  const t = useT();
  const { does, on } = part;
  const steps = on.kind === "step" || on.kind === "leave";
  const effects = EFFECT_KINDS.filter((kind) => kind !== "map" || lists.maps.length > 0 || does.kind === "map");
  const grounds = (does.kind === "move" ? (["chasm", "pit", "water", "floor"] as const) : BRUSHES).map((brush) => ({ value: brush as Brush, label: brushLabel(t, brush) }));
  const opens = does.kind === "ground" && ["pit", "chasm", "water"].includes(does.to);
  const lives = afterChoices(does, on.kind);
  const setDoes = (next: PartEffect) => onEdit({ does: next, style: styleFor(next) });
  const setTo = (to: Brush) => (does.kind === "move" ? onEdit({ does: { ...does, leaves: to } }) : does.kind === "ground" || does.kind === "grow" || does.kind === "close" ? setDoes({ ...does, to }) : undefined);
  return (
    <div className="reveal space-y-2.5 border-l border-stone-800 pl-2.5">
      <Row label={t("What happens")}>
        <Select<PartEffectKind>
          value={does.kind}
          label={t("What happens")}
          size="sm"
          className="w-full"
          onChange={(kind) => setDoes(kind === "map" && lists.maps[0] ? { kind, mapId: lists.maps[0].id, name: lists.maps[0].name } : FRESH_EFFECT[kind])}
          options={effects.map((kind) => ({ value: kind, label: t(EFFECT_LABELS[kind]) }))}
        />
      </Row>
      {does.kind === "ground" || does.kind === "grow" || does.kind === "close" || does.kind === "move" ? (
        <Row label={does.kind === "move" ? t("What it leaves behind") : t("The ground becomes")}>
          <Select<Brush> value={does.kind === "move" ? does.leaves : does.to} label={does.kind === "move" ? t("What it leaves behind") : t("The ground becomes")} size="sm" className="w-full" onChange={setTo} options={grounds} />
        </Row>
      ) : null}
      {does.kind === "ground" && steps ? <Toggle label={t("Only the square stepped on")} on={does.each} onChange={(each) => onEdit({ does: { ...does, each } })} /> : null}

      <Row label={t("What sets it off")}>
        <Select<PartTriggerKind> value={on.kind} label={t("What sets it off")} size="sm" className="w-full" onChange={(kind) => onEdit({ on: FRESH_TRIGGER[kind] })} options={TRIGGER_KINDS.map((kind) => ({ value: kind, label: t(TRIGGER_LABELS[kind]) }))} />
      </Row>
      {steps ? (
        <Row label={t("Who it answers to")}>
          <Select<PartWho> value={on.who} label={t("Who it answers to")} size="sm" className="w-full" onChange={(who) => onEdit({ on: { ...on, who } })} options={PART_WHO.map((who) => ({ value: who, label: t(WHO_LABELS[who]) }))} />
        </Row>
      ) : null}
      {on.kind === "step" ? <Toggle label={t("Every plate at once")} on={on.all} onChange={(all) => onEdit({ on: { ...on, all } })} /> : null}
      {on.kind === "use" ? (
        <>
          <Toggle label={t("It takes a check")} on={on.check !== null} onChange={(check) => onEdit({ on: { kind: "use", check: check ? { skill: "athletics", dc: 15, fails: false } : null } })} />
          {on.check ? (
            <>
              <div className="grid grid-cols-2 gap-1.5">
                <Select<PartSkill> value={on.check.skill} label={t("Which skill")} size="sm" className="w-full" onChange={(skill) => onEdit({ on: { kind: "use", check: { ...on.check!, skill } } })} options={PART_SKILLS.map((skill) => ({ value: skill, label: t(SKILL_LABELS[skill]) }))} />
                <NumberStepper value={on.check.dc} min={1} max={PART_LIMITS.dc} size="sm" suffix={t("DC")} label={t("The check's DC")} onChange={(dc) => onEdit({ on: { kind: "use", check: { ...on.check!, dc } } })} className="w-full" />
              </div>
              <Toggle label={t("A failed check sets it off")} on={on.check.fails} onChange={(fails) => onEdit({ on: { kind: "use", check: { ...on.check!, fails } } })} />
            </>
          ) : null}
        </>
      ) : null}
      {on.kind === "round" ? (
        <div className="grid grid-cols-2 gap-1.5">
          <Row label={t("From round")}>
            <NumberStepper value={on.round} min={1} max={99} size="sm" label={t("From round")} onChange={(round) => onEdit({ on: { ...on, round } })} className="w-full" />
          </Row>
          <Row label={t("Then every")}>
            <NumberStepper value={on.every} min={0} max={PART_LIMITS.rounds} size="sm" label={t("Then every so many rounds, 0 for never again")} onChange={(every) => onEdit({ on: { ...on, every } })} className="w-full" />
          </Row>
        </div>
      ) : null}
      {on.kind === "hand" ? null : (
        <Row label={t("Rounds before it goes")}>
          <NumberStepper value={part.delay} min={0} max={PART_LIMITS.rounds} size="sm" label={t("Rounds before it goes")} onChange={(delay) => onEdit({ delay })} className="w-full" />
        </Row>
      )}

      {lives.length > 1 ? (
        <Row label={t("And after")}>
          <Select<PartAfter> value={part.after} label={t("And after")} size="sm" className="w-full" onChange={(after) => onEdit({ after })} options={lives.map((after) => ({ value: after, label: t(AFTER_LABELS[after]) }))} />
        </Row>
      ) : null}
      {part.after === "returns" ? (
        <Row label={t("Rounds until it goes back")}>
          <NumberStepper value={part.rounds} min={1} max={PART_LIMITS.rounds} size="sm" label={t("Rounds until it goes back")} onChange={(rounds) => onEdit({ rounds })} className="w-full" />
        </Row>
      ) : null}

      <Toggle label={t("Players see it from the start")} on={part.shown} onChange={(shown) => onEdit({ shown })} />
      {part.shown ? null : <OptionalDc label={t("It can be spotted")} value={part.spot} fresh={15} onChange={(spot) => onEdit({ spot })} />}
      {opens ? <OptionalDc label={t("A Dexterity save to leap clear")} value={part.leap} fresh={13} onChange={(leap) => onEdit({ leap })} /> : null}
      <Row label={t("How it looks")}>
        <Select<PartStyle> value={part.style} label={t("How it looks")} size="sm" className="w-full" onChange={(style) => onEdit({ style })} options={PART_STYLES.map((style) => ({ value: style, label: t(STYLE_LABELS[style]) }))} />
      </Row>
    </div>
  );
}
