"use client";

import { readLoad, useLoadStatus } from "@/lib/load-state";
import { EmptyState } from "@/components/EmptyState";
import { Pin, Save } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";
import { SectionHead } from "@/components/ui/SectionHead";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import { Tooltip } from "@/components/ui/Tooltip";
import { KitButton, LoadFailed, panelField, PanelLoading } from "./PanelKit";
import { CalendarSection } from "@/app/campaigns/[campaignId]/CalendarSection";
import type { GameSettings } from "@/lib/schemas/game-settings";
import { LevelUpSwitch } from "./LevelUpSwitch";

type RuleChunkView = {
  id: string;
  heading: string;
  text: string;
  enabled: boolean;
  pinned: boolean;
};

export const VARIANT_TOGGLES: Array<{
  key: keyof GameSettings["variantRules"] & string;
  label: string;
  tip: string;
}> = [
  {
    key: "flanking",
    label: "Flanking",
    tip: "Two allies on opposite sides of a creature give each other advantage on melee attacks against it.",
  },
  {
    key: "criticalFumbles",
    label: "Critical fumbles (narrated)",
    tip: "A natural 1 on an attack roll comes with a minor mishap the GM describes. Narration only: the server changes no numbers.",
  },
  {
    key: "encumbrance",
    label: "Encumbrance",
    tip: "Carrying more than 5 times Strength in pounds slows a character by 10 feet.",
  },
  {
    key: "lingeringInjuries",
    label: "Lingering injuries (narrated)",
    tip: "A critical hit or dropping to 0 HP can leave a lasting injury the GM describes. Narration only: the server tracks no injury and changes no numbers.",
  },
  {
    key: "powerfulCritical",
    label: "Powerful critical",
    tip: "On a critical hit the extra weapon dice are dealt as their maximum instead of being rolled.",
  },
  {
    key: "criticalDamageMods",
    label: "Crit damage mods",
    tip: "On a critical hit the flat damage modifiers double along with the dice.",
  },
  {
    key: "ammunition",
    label: "Ammunition",
    tip: "Arrows, bolts and bullets are spent when they are fired and half are recovered after the fight.",
  },
  {
    key: "supplies",
    label: "Food and water",
    tip: "Each dawn every character eats a ration from their pack and drinks, unless a lifestyle or a meal in the story covers it; going without costs exhaustion on the SRD's schedule, and that exhaustion stays until they eat. Off: the party is assumed supplied.",
  },
];

export const REST_LABELS: Record<GameSettings["variantRules"]["restVariant"], string> = {
  standard: "Standard rests (1h short, 8h long)",
  gritty: "Gritty realism (8h short, 7-day long)",
  heroic: "Heroic (5min short, 1h long)",
};

// The variant-rule controls on their own, so the campaign-creation dialog can
// offer the same choices this panel does without the lead having to open the
// lobby afterwards to find them. The const above and the tips in
// VARIANT_TOGGLES stay the English source the creator's read-back builds its
// list from; the controls read the keyed words (table.rules.*) so both
// surfaces answer in the interface's language.
type RestVariant = GameSettings["variantRules"]["restVariant"];
const REST_OPTIONS = (Object.keys(REST_LABELS) as RestVariant[]).map((variant) => ({
  value: variant,
  labelKey: REST_LABELS[variant],
  icon: { kind: "glyph" as const, key: variant === "standard" ? "rest-short" : "rest-long" },
}));

// One variant rule: the kit switch, its name, and the word that says which
// way it is set (a player reads "on" or "off", not the knob's position).
function VariantSwitch({ label, tip, on, onChange }: { label: string; tip: string; on: boolean; onChange: (next: boolean) => void }) {
  const t = useT();
  return (
    <Tooltip content={tip}>
      <span className="flex min-h-9 items-center gap-2 text-xs text-stone-300">
        <Switch on={on} onChange={onChange} label={label} />
        <span className="min-w-0 flex-1">{label}</span>
        <span className={on ? "text-amber-200" : "text-stone-500"}>{on ? t("on", { context: "table.settings.word.on" }) : t("off", { context: "table.settings.word.off" })}</span>
      </span>
    </Tooltip>
  );
}

export function VariantRulesFields({
  value,
  onChange,
}: {
  value: GameSettings["variantRules"];
  onChange: (next: GameSettings["variantRules"]) => void;
}) {
  const t = useT();
  return (
    <div>
      <SectionHead title={t("Variant rules")} glyph="system-rules" level="h4" />
      <div className="stagger-pop grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {VARIANT_TOGGLES.map((toggle) => (
          <VariantSwitch
            key={toggle.key}
            label={({ "flanking": t("Flanking", { context: "table.rules.variant.flanking.label" }), "criticalFumbles": t("Critical fumbles (narrated)"), "encumbrance": t("Encumbrance"), "lingeringInjuries": t("Lingering injuries (narrated)"), "powerfulCritical": t("Powerful critical"), "criticalDamageMods": t("Crit damage mods"), "ammunition": t("Ammunition"), "supplies": t("Food and water") } as Record<string, string>)[toggle.key] ?? String(toggle.key)}
            tip={({ "flanking": t("Two allies on opposite sides of a creature give each other advantage on melee attacks against it."), "criticalFumbles": t("A natural 1 on an attack roll comes with a minor mishap the GM describes. Narration only: the server changes no numbers."), "encumbrance": t("Carrying more than 5 times Strength in pounds slows a character by 10 feet."), "lingeringInjuries": t("A critical hit or dropping to 0 HP can leave a lasting injury the GM describes. Narration only: the server tracks no injury and changes no numbers."), "powerfulCritical": t("On a critical hit the extra weapon dice are dealt as their maximum instead of being rolled."), "criticalDamageMods": t("On a critical hit the flat damage modifiers double along with the dice."), "ammunition": t("Arrows, bolts and bullets are spent when they are fired and half are recovered after the fight."), "supplies": t("Each dawn every character eats a ration from their pack and drinks; going without costs exhaustion on the SRD's schedule, and that exhaustion stays until they eat. Off: the party is assumed supplied.") } as Record<string, string>)[toggle.key] ?? String(toggle.key)}
            on={Boolean(value[toggle.key])}
            onChange={(next) => onChange({ ...value, [toggle.key]: next })}
          />
        ))}
      </div>
      <Select<RestVariant>
        value={value.restVariant}
        onChange={(restVariant) => onChange({ ...value, restVariant })}
        options={REST_OPTIONS.map((option) => ({ ...option, label: t(option.labelKey) }))}
        label={t("Rest lengths")}
        className="mt-2 w-full"
      />
    </div>
  );
}

// Rules manager: 5e variant toggles plus lead-authored house rules. The
// house-rules text is chunked server-side; each chunk can be silenced or
// pinned into every DM prompt, and the rest are retrieved per turn by
// relevance.
export function RulesPanel({
  campaignId,
  settings,
  steersStory,
  isDm,
  refreshKey = 0,
  onSettingsChanged,
}: {
  campaignId: string;
  settings: GameSettings;
  // Moved when prep was brought in (the stream's prepVersion): the house
  // rules are read again, since a bring-in may have replaced them.
  refreshKey?: number;
  // What the server kept after a variant rule changed. A table hears it on
  // its stream; a workshop has none, so its page takes it from here.
  onSettingsChanged?: (gameSettings: GameSettings) => void;
  steersStory: boolean;
  // Holds the DM seat. The calendar's routes are DM-only, so the AI
  // campaign's lead steers the story but does not get the almanac.
  isDm: boolean;
}) {
  const t = useT();
  const [loading, setLoading] = useState(true);
  // A refused or failed read is shown in the server's words with a way to
  // ask again, never as "nothing here yet" (issue 140).
  const { loaded, loadError, settle } = useLoadStatus();
  const [reloads, setReloads] = useState(0);
  const [text, setText] = useState("");
  const [savedText, setSavedText] = useState("");
  const [chunks, setChunks] = useState<RuleChunkView[]>([]);
  const [saving, setSaving] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  // The server says whether the Level Up add-on has anything to bring here.
  const [levelUpOffered, setLevelUpOffered] = useState(false);
  // A refused change says why, instead of the switch quietly snapping back.
  const [settingsError, setSettingsError] = useState("");
  // The switches show the change at once and settle on the server's answer.
  // They used to read the page's copy alone, which a workshop never renews:
  // a switch stayed as it was until the tool was left, and each change was
  // sent over that old copy, so only the last one pressed was kept (issue
  // 1543). A newer copy from the page (the table's stream, a ruleset
  // applied) still wins.
  const [variant, setVariant] = useState(settings.variantRules);
  const sentRules = JSON.stringify(settings.variantRules);
  const [seenRules, setSeenRules] = useState(sentRules);
  if (seenRules !== sentRules) {
    setSeenRules(sentRules);
    setVariant(settings.variantRules);
  }
  // Only the newest change's answer settles the switches: an older answer
  // arriving late would blink a later press off.
  const variantAsk = useRef(0);
  // The text as the server last gave it, for the read after a bring-in.
  const savedRef = useRef("");
  const loadedOnce = useRef(false);

  useEffect(() => {
    let cancelled = false;
    readLoad<{ text?: unknown; chunks?: unknown; levelUpOffered?: unknown }>(t, fetch(`/api/campaigns/${campaignId}/rules`), t("The house rules")).then((outcome) => {
      if (cancelled) {
        return;
      }
      settle(outcome);
      const data = outcome.payload;
      if (data) {
        setLevelUpOffered(data.levelUpOffered === true);
        const kept = String(data.text ?? "");
        // Read again after a bring-in: text the server did not change leaves
        // a draft being typed alone.
        if (loadedOnce.current && kept === savedRef.current) {
          setChunks(Array.isArray(data.chunks) ? (data.chunks as RuleChunkView[]) : []);
        } else {
          setText(kept);
          setSavedText(kept);
          savedRef.current = kept;
          setChunks(Array.isArray(data.chunks) ? (data.chunks as RuleChunkView[]) : []);
        }
        loadedOnce.current = true;
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [ campaignId, reloads, refreshKey, settle, t ]);
  async function saveText() {
    setSaving(true);
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/rules`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (response.ok) {
        const data = await response.json();
        setSavedText(String(data.text ?? text));
        savedRef.current = String(data.text ?? text);
        setChunks(Array.isArray(data.chunks) ? data.chunks : []);
      }
    } finally {
      setSaving(false);
    }
  }

  async function patchChunk(chunkId: string, flags: { enabled?: boolean; pinned?: boolean }) {
    const response = await fetch(`/api/campaigns/${campaignId}/rules`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chunkId, ...flags }),
    });
    if (response.ok) {
      const data = await response.json();
      setChunks((current) =>
        current.map((chunk) => (chunk.id === chunkId ? { ...chunk, ...data.chunk } : chunk)),
      );
    }
  }

  async function patchVariant(update: Partial<GameSettings["variantRules"]>) {
    const ask = ++variantAsk.current;
    const next = { ...variant, ...update };
    // What the changed rules were, to put back alone if this is refused: a
    // later change that went through keeps its place.
    const before = Object.fromEntries(Object.entries(variant).filter(([key]) => key in update)) as Partial<GameSettings["variantRules"]>;
    const undo = () => setVariant((current) => ({ ...current, ...before }));
    setVariant(next);
    setSettingsBusy(true);
    setSettingsError("");
    try {
      const response = await fetch(`/api/campaigns/${campaignId}/settings`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantRules: next }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string; gameSettings?: GameSettings };
      if (!response.ok) {
        undo();
        setSettingsError(data.error ?? t("That rule could not be changed."));
      } else if (data.gameSettings?.variantRules) {
        if (ask === variantAsk.current) setVariant(data.gameSettings.variantRules);
        onSettingsChanged?.(data.gameSettings);
      }
    } catch {
      undo();
      setSettingsError(t("Could not reach the server.", { context: "table.errors.unreachable" }));
    } finally {
      if (ask === variantAsk.current) setSettingsBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="panel rounded-lg p-3" data-tour="rules-variants">
        <SectionHead title={t("Variant rules")} glyph="system-rules" />
        {steersStory ? (
          <div className={cn("reveal space-y-0.5", settingsBusy && "opacity-70")}>
            {VARIANT_TOGGLES.map((toggle) => (
              <VariantSwitch
                key={toggle.key}
                label={({ "flanking": t("Flanking", { context: "table.rules.variant.flanking.label" }), "criticalFumbles": t("Critical fumbles (narrated)"), "encumbrance": t("Encumbrance"), "lingeringInjuries": t("Lingering injuries (narrated)"), "powerfulCritical": t("Powerful critical"), "criticalDamageMods": t("Crit damage mods"), "ammunition": t("Ammunition"), "supplies": t("Food and water") } as Record<string, string>)[toggle.key] ?? String(toggle.key)}
                tip={({ "flanking": t("Two allies on opposite sides of a creature give each other advantage on melee attacks against it."), "criticalFumbles": t("A natural 1 on an attack roll comes with a minor mishap the GM describes. Narration only: the server changes no numbers."), "encumbrance": t("Carrying more than 5 times Strength in pounds slows a character by 10 feet."), "lingeringInjuries": t("A critical hit or dropping to 0 HP can leave a lasting injury the GM describes. Narration only: the server tracks no injury and changes no numbers."), "powerfulCritical": t("On a critical hit the extra weapon dice are dealt as their maximum instead of being rolled."), "criticalDamageMods": t("On a critical hit the flat damage modifiers double along with the dice."), "ammunition": t("Arrows, bolts and bullets are spent when they are fired and half are recovered after the fight."), "supplies": t("Each dawn every character eats a ration from their pack and drinks; going without costs exhaustion on the SRD's schedule, and that exhaustion stays until they eat. Off: the party is assumed supplied.") } as Record<string, string>)[toggle.key] ?? String(toggle.key)}
                on={Boolean(variant[toggle.key])}
                onChange={(next) => patchVariant({ [toggle.key]: next })}
              />
            ))}
            <Tooltip content={t("How long short and long rests take at this table. The GM's rest tool follows it.")}>
              <span className="block pt-1.5">
                <Select<RestVariant>
                  size="sm"
                  value={variant.restVariant}
                  onChange={(restVariant) => patchVariant({ restVariant })}
                  options={REST_OPTIONS.map((option) => ({ ...option, label: t(option.labelKey) }))}
                  label={t("Rest lengths")}
                  className="w-full"
                />
              </span>
            </Tooltip>
            {settingsError ? (
              <p role="alert" className="motion-shake pt-1 text-[11px] text-red-300">
                {settingsError}
              </p>
            ) : null}
            {levelUpOffered || settings.levelUp ? <LevelUpSwitch campaignId={campaignId} on={settings.levelUp ?? false} onSettingsChanged={onSettingsChanged} /> : null}
          </div>
        ) : (
          <p className="text-xs leading-5 text-stone-400">
            {[
              ...VARIANT_TOGGLES.filter((toggle) => variant[toggle.key]).map(
                (toggle) => ({ "flanking": t("Flanking", { context: "table.rules.variant.flanking.label" }), "criticalFumbles": t("Critical fumbles (narrated)"), "encumbrance": t("Encumbrance"), "lingeringInjuries": t("Lingering injuries (narrated)"), "powerfulCritical": t("Powerful critical"), "criticalDamageMods": t("Crit damage mods"), "ammunition": t("Ammunition"), "supplies": t("Food and water") } as Record<string, string>)[toggle.key] ?? String(toggle.key),
              ),
              ...(variant.restVariant !== "standard" ? [({ "standard": t("Standard rests (1h short, 8h long)"), "gritty": t("Gritty realism (8h short, 7-day long)"), "heroic": t("Heroic (5min short, 1h long)"), "tip": t("How long short and long rests take at this table. The GM's rest tool follows it.") } as Record<string, string>)[variant.restVariant] ?? String(variant.restVariant)] : []),
              ...(settings.levelUp ? [t("Level Up add-on")] : []),
            ].join(" · ") || t("No variant rules in effect.")}
          </p>
        )}
      </div>

      <div className="panel rounded-lg p-3" data-tour="rules-house">
        <SectionHead title={t("House rules", { context: "table.rules.house" })} glyph="system-homebrew" />
        {loading ? (
          <PanelLoading label={t("Loading...")} rows={2} />
        ) : steersStory ? (
          <>
            <textarea
              value={text}
              onChange={(event) => setText(event.target.value)}
              rows={8}
              maxLength={20_000}
              placeholder={t("Write your table's house rules. Use headings to group them, e.g.\n\nDrinking potions:\nDrinking a potion is a bonus action at this table.\n\nThe GM retrieves only the relevant rules each turn.")}
              aria-label={t("House rules", { context: "table.rules.house" })}
              className={cn(panelField, "leading-5")}
            />
            <div className="mt-1.5 flex items-center gap-2">
              <KitButton tone="primary" onClick={saveText} disabled={saving || text === savedText} busy={saving}>
                {saving ? null : <Save className="size-3.5" />}
                {t("Save rules")}
              </KitButton>
              {text !== savedText ? (
                <span className="live-in text-xs text-amber-300/80">{t("Unsaved changes")}</span>
              ) : null}
            </div>
          </>
        ) : savedText ? (
          <p className="reveal whitespace-pre-wrap text-xs leading-5 text-stone-400">{savedText}</p>
        ) : (
          (loadError ? (
            <LoadFailed
              error={loadError}
              onRetry={() => { setLoading(true); setReloads((current) => current + 1); }}
            />
          ) : loaded ? (
            <EmptyState
              size="sm"
              art="board"
              title={t("No house rules set.")}
            />
          ) : null)
        )}
      </div>

      {steersStory && chunks.length ? (
        <div className="panel reveal rounded-lg p-3">
          <SectionHead title={t("Rule sections")} glyph="system-rulesets" aside={chunks.length} />
          <p className="mb-2 text-xs leading-5 text-stone-500">{t("The GM sees only the sections relevant to each turn. Pin one to include it every turn; switch one off to silence it without deleting the text.")}</p>
          <ul className="stagger space-y-1.5">
            {chunks.map((chunk) => (
              <li
                key={chunk.id}
                className={cn("flex items-start gap-2 rounded-md border border-stone-700/50 bg-stone-950/40 p-2", !chunk.enabled && "opacity-60")}
              >
                <span className="mt-0.5 shrink-0" title={chunk.enabled ? t("Switch this section off") : t("Switch this section on")}>
                  <Switch on={chunk.enabled} onChange={(enabled) => patchChunk(chunk.id, { enabled })} label={chunk.enabled ? t("Switch this section off") : t("Switch this section on")} />
                </span>
                <KitButton
                  tone="icon"
                  always
                  onClick={() => patchChunk(chunk.id, { pinned: !chunk.pinned })}
                  aria-pressed={chunk.pinned}
                  aria-label={chunk.pinned ? t("Unpin: retrieved only when relevant") : t("Pin: included in every GM turn")}
                  title={chunk.pinned ? t("Unpin: retrieved only when relevant") : t("Pin: included in every GM turn")}
                  className={cn("shrink-0", chunk.pinned && "text-amber-300")}
                >
                  <Pin className={cn("size-3.5", chunk.pinned && "fill-current")} />
                </KitButton>
                <span className="min-w-0 text-xs leading-5 text-stone-400">
                  {chunk.heading ? (
                    <span className="font-medium text-stone-300">{chunk.heading}: </span>
                  ) : null}
                  {chunk.text.length > 160 ? `${chunk.text.slice(0, 160)}...` : chunk.text}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {isDm ? <CalendarSection campaignId={campaignId} /> : null}
    </div>
  );
}
