"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { Select } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { readWrite } from "@/lib/load-state";
import { useT } from "@/lib/locale";
import type { ClueTargets, RevelationView } from "@/lib/db/story-views";
import { CLUE_TEXT_MAX, type Clue, type ClueTargetKind } from "@/lib/story/clues-logic";
import { KitButton, PanelError, panelField } from "./PanelKit";
import { EarlierVersions } from "@/app/workshop/EarlierVersions";

// Writing a clue: its words, the secret it reveals (picked from the board's
// hidden cards), and, if the author wants one, who or what it is found with
// (picked from the people, places, items and factions the workshop holds).
// Never a scene: where it turns up is decided at the table.

export function ClueForm({
  campaignId,
  revelations,
  targets,
  clue,
  revelationId,
  onDone,
}: {
  campaignId: string;
  revelations: RevelationView[];
  targets: ClueTargets;
  clue?: Clue;
  // The secret a new clue is for, when it was added under one.
  revelationId?: string;
  onDone: (saved: boolean) => void;
}) {
  const t = useT();
  const [text, setText] = useState(clue?.text ?? "");
  const [reveals, setReveals] = useState(clue?.revelationId || revelationId || revelations[0]?.id || "");
  const [kind, setKind] = useState<ClueTargetKind | "">(clue?.target?.kind ?? "");
  const [targetId, setTargetId] = useState(clue?.target?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const kindOptions: Array<{ value: ClueTargetKind | ""; label: string; disabled?: boolean }> = [
    { value: "", label: t("Nothing in particular") },
    { value: "npc", label: t("A person"), disabled: !targets.npc.length },
    { value: "location", label: t("A place"), disabled: !targets.location.length },
    { value: "item", label: t("An item"), disabled: !targets.item.length },
    { value: "faction", label: t("A faction"), disabled: !targets.faction.length },
  ];
  const choices = kind ? targets[kind] : [];
  // A pick that no longer resolves (another GM's item, a deleted person) is
  // shown as what it was, not as nothing.
  const lost = Boolean(kind && targetId && clue?.target && !choices.some((entry) => entry.id === targetId));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const sent = await readWrite(t,
        fetch(clue ? `/api/campaigns/${campaignId}/dm/clues/${clue.id}` : `/api/campaigns/${campaignId}/dm/clues`, {
          method: clue ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, revelationId: reveals, target: kind && targetId && !lost ? { kind, id: targetId } : lost ? undefined : null }),
        }),
        t("That clue could not be saved."),
      );
      if (sent.error !== null) {
        setError(sent.unanswered ? `${sent.error} ${t("Your changes are kept here.", { context: "sb.keptHere" })}` : sent.error);
        return;
      }
      onDone(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel reveal space-y-2 rounded-lg p-2.5" data-clue-form="">
      <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
        {t("The clue")}
        <input
          value={text}
          onChange={(event) => setText(event.target.value.slice(0, CLUE_TEXT_MAX))}
          placeholder={t("The ferryman's ledger has a page torn out")}
          className={`${panelField} pk-tap`}
        />
      </label>
      <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
        {t("It reveals")}
        <Select
          value={reveals}
          label={t("It reveals")}
          onChange={setReveals}
          options={[
            ...(reveals && !revelations.some((entry) => entry.id === reveals) ? [{ value: reveals, label: t("A hidden card no longer on the board"), disabled: true }] : []),
            ...revelations.map((entry) => ({ value: entry.id, label: entry.title, icon: { kind: "glyph" as const, key: "quest-hidden" } })),
          ]}
        />
      </label>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="flex flex-col gap-0.5 text-[11px] text-stone-400">
          {t("Found with")}
          <Select<ClueTargetKind | "">
            value={kind}
            label={t("Found with")}
            onChange={(next) => {
              setKind(next);
              setTargetId(next ? targets[next][0]?.id ?? "" : "");
            }}
            options={kindOptions}
          />
        </label>
        {kind ? (
          <label className="reveal flex flex-col gap-0.5 text-[11px] text-stone-400">
            {t("Which one")}
            <Select
              value={targetId}
              label={t("Which one")}
              onChange={setTargetId}
              options={[
                ...(lost ? [{ value: targetId, label: clue?.target?.name || t("No longer here"), disabled: true }] : []),
                ...choices.map((entry) => ({ value: entry.id, label: entry.name, ...(entry.from ? { group: t("From {from}", { from: entry.from }) } : {}) })),
              ]}
            />
          </label>
        ) : null}
      </div>
      <p className="text-[11px] leading-snug text-stone-500">
        {t("Leave where it turns up to the table: the storyteller gives a clue from wherever the party is.")}
      </p>
      {/* What the clue said before each save, and who wrote it
          (src/lib/db/record-versions.ts): opening one fills the form. */}
      {clue ? (
        <EarlierVersions
          record={{ campaignId, kind: "clue", id: clue.id }}
          onOpen={(version) => {
            const data = version.data ?? {};
            const target = data.target as { kind?: ClueTargetKind; id?: string } | null | undefined;
            setText(typeof data.text === "string" ? data.text : "");
            if (typeof data.revelationId === "string" && data.revelationId) setReveals(data.revelationId);
            setKind(target?.kind ?? "");
            setTargetId(target?.id ?? "");
          }}
        />
      ) : null}
      {error ? <PanelError className="text-[11px]">{error}</PanelError> : null}
      <div className="flex gap-1.5">
        <KitButton tone="primary" disabled={busy || !text.trim()} busy={busy} onClick={() => void save()} className={cn("min-h-10")}>
          {busy ? null : <Check className="size-3.5" />} {clue ? t("Save the clue") : t("Add the clue")}
        </KitButton>
        <KitButton onClick={() => onDone(false)} className="min-h-10">
          <X className="size-3.5" /> {t("Cancel")}
        </KitButton>
      </div>
    </div>
  );
}
