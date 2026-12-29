"use client";

import { useId } from "react";
import { cn } from "@/lib/cn";
import { classDisplayNameFor } from "@/lib/characters/class-words";
import { subclassName } from "@/lib/content/names";
import { useLocale, useT } from "@/lib/locale";
import type { ClassEntry } from "@/lib/schemas/sheet";
import { StepPanel } from "./steps/shared";

// "Which class takes this level?", over the library's level-up sheet for a
// character with levels in more than one class (issue 1589): the classes it
// holds, each with the level it has and the one it would reach, the first
// class chosen to begin with, as the table's level-up dialog lists them
// (LevelUpDialog.tsx). A new class is taken in the whole build, which checks
// its scores and asks for its training. Native radios, so the arrows move
// between them and one Tab stop reaches the group.
export function LevelUpClassPicker({
  classes,
  nextLevel,
  chosen,
  onChoose,
  disabled = false,
}: {
  classes: readonly ClassEntry[];
  nextLevel: number;
  chosen: string;
  onChoose: (classId: string) => void;
  disabled?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const group = useId();
  return (
    <StepPanel title={t("Which class takes level {level}?", { level: nextLevel })}>
      <fieldset disabled={disabled} data-level-up-class="">
        <legend className="sr-only">{t("Which class takes level {level}?", { level: nextLevel })}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {classes.map((entry) => {
            const picked = entry.id === chosen;
            return (
              <label
                key={entry.id}
                data-level-up-class-option={entry.id}
                className={cn(
                  "flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors duration-150 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-amber-400",
                  picked
                    ? "border-amber-500/60 bg-amber-400/10 text-amber-100"
                    : "border-stone-600/60 text-stone-300 hover:border-amber-500/40 hover:bg-stone-900/70",
                )}
              >
                <input
                  type="radio"
                  name={group}
                  value={entry.id}
                  checked={picked}
                  onChange={() => onChoose(entry.id)}
                  className="size-4 shrink-0 accent-amber-500"
                />
                <span className="min-w-0 flex-1">
                  {classDisplayNameFor(entry.id, locale)}
                  {entry.subclass ? (
                    <span className="block text-xs text-stone-400">{subclassName(entry.id, entry.subclass, locale)}</span>
                  ) : null}
                </span>
                <span className="shrink-0 font-mono text-xs text-amber-200">
                  <span aria-hidden="true">
                    {entry.level} → {entry.level + 1}
                  </span>
                  <span className="sr-only">{t("Level {level}", { level: entry.level + 1 })}</span>
                </span>
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-stone-400">{t("To start a new class instead, use Edit the whole build below.")}</p>
      </fieldset>
    </StepPanel>
  );
}
