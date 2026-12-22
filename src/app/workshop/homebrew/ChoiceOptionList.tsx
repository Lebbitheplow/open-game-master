"use client";

import { ArrowDown, ArrowUp, GripVertical, Plus, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { cn } from "@/lib/cn";
import { ui } from "@/lib/ui";
import { TextField } from "@/app/workshop/homebrew/fields";
import { MechGroup } from "@/app/workshop/homebrew/MechGroup";
import { addChip, rowIcon } from "@/app/workshop/kit";
import { useT } from "@/lib/locale";
import type { Data } from "@/app/workshop/homebrew/draft";
import { uniqueVariantId } from "@/lib/content/species-variants";
import { useReducedMotion } from "@/lib/effects-mode";

// The options of a "Let the player choose" section, one row each: its name
// and grants folded under a header that says what it gives, moved up and
// down, removed, and a new one added by name. A species' choice (issue #538)
// and a subclass's (issue #833) hold the same rows, so an author meets one
// control for one idea; each passes the fields its options carry.
//
// `attr` names the rows for the browser checks: data-<attr>-choice on the
// list, data-<attr>-option="<id>" on each row.
//
// A row moves by its grip, dragged with a mouse or moved with the arrow
// keys, or by its up and down buttons (a phone's finger), and slides to its
// new place rather than jumping there. `minOptions` of 0 says nothing about
// a least number (a pool needs one option, not two).
export function ChoiceOptionList({
  options,
  putOptions,
  renderFields,
  summary,
  attr,
  limits,
  placeholder,
  labels,
}: {
  options: Data[];
  putOptions: (next: Data[]) => void;
  renderFields: (option: Data, put: (next: Data) => void) => ReactNode;
  summary: (option: Data) => string;
  attr: string;
  limits: { options: number; minOptions: number; name: number };
  placeholder: string;
  // What one row is called where it is not an option (a feature's actions).
  labels?: { list: string; newName: string; add: string; first: string };
}) {
  const t = useT();
  const [newName, setNewName] = useState("");
  // The option just added opens, ready for its grants.
  const [fresh, setFresh] = useState<string | null>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  // Each row's top before a move, so it slides from where it was.
  const before = useRef<Map<string, number> | null>(null);
  const [dragging, setDragging] = useState<number | null>(null);
  // The player's Motion choice (and the system's), as every animation reads it.
  const still = useReducedMotion();
  const [over, setOver] = useState<number | null>(null);
  const keyOf = (option: Data, index: number) => String(option.id ?? "") || `at-${index}`;
  const moveTo = (from: number, to: number) => {
    if (to < 0 || to >= options.length || to === from) return;
    before.current = new Map([...rows.current].map(([key, row]) => [key, row.getBoundingClientRect().top]));
    const next = [...options];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    putOptions(next);
  };
  const move = (index: number, by: number) => moveTo(index, index + by);
  useLayoutEffect(() => {
    const tops = before.current;
    before.current = null;
    if (!tops || still) return;
    for (const [key, row] of rows.current) {
      const was = tops.get(key);
      const delta = was === undefined ? 0 : was - row.getBoundingClientRect().top;
      if (delta) row.animate([{ transform: `translateY(${delta}px)` }, { transform: "translateY(0)" }], { duration: 220, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
    }
  }, [options, still]);
  const name = newName.trim();
  const full = options.length >= limits.options;
  const add = () => {
    if (!name || full) return;
    // The id is made once, here, and a rename keeps it.
    const id = uniqueVariantId(name, options.map((option) => String(option.id ?? "")).filter(Boolean));
    putOptions([...options, { id, name }]);
    setFresh(id);
    setNewName("");
    return id;
  };
  const rowAttr = (id: string) => ({ [`data-${attr}-option`]: id });
  return (
    <div className="space-y-2" {...{ [`data-${attr}-list`]: "" }}>
      <ul className="space-y-1.5" aria-label={labels?.list ?? t("Options")}>
        {options.map((option, index) => {
          const optionName = String(option.name ?? "").trim() || t("Option {index}", { index: index + 1 });
          const key = keyOf(option, index);
          return (
            <li
              key={key}
              ref={(row) => {
                if (row) rows.current.set(key, row);
                else rows.current.delete(key);
              }}
              draggable={dragging === index}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", optionName);
              }}
              onDragOver={(event) => {
                if (dragging === null) return;
                event.preventDefault();
                setOver(index);
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (dragging !== null) moveTo(dragging, index);
                setDragging(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
              // At phone width an open row's fields take the whole line and
              // its move and delete buttons drop under them: beside it they
              // took a third of the screen for the row's whole height, and an
              // action's builder was left 186px to work in.
              className={cn("group/row live-in flex items-start gap-1 rounded-lg transition-shadow max-sm:has-[[aria-expanded=true]]:flex-wrap max-sm:has-[[aria-expanded=true]]:justify-end", dragging === index && "opacity-60", over === index && dragging !== index && "ring-1 ring-amber-400/60")}
              {...rowAttr(String(option.id ?? ""))}
            >
              <div className="min-w-0 grow max-sm:group-has-[[aria-expanded=true]]/row:basis-full">
                <MechGroup title={optionName} summary={summary(option)} open={fresh === option.id}>
                  {renderFields(option, (next) => putOptions(options.map((entry, at) => (at === index ? next : entry))))}
                </MechGroup>
              </div>
              <button
                type="button"
                aria-label={t("Move {name}: drag it, or press the up and down arrows", { name: optionName })}
                title={t("Drag to reorder")}
                onPointerDown={() => setDragging(index)}
                onPointerUp={() => setDragging(null)}
                onKeyDown={(event) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
                  event.preventDefault();
                  const to = index + (event.key === "ArrowUp" ? -1 : 1);
                  moveTo(index, to);
                  // The grip keeps the keyboard's focus at the row's new place.
                  const moved = keyOf(option, index);
                  requestAnimationFrame(() => rows.current.get(moved)?.querySelector<HTMLElement>("[data-option-grip]")?.focus());
                }}
                data-option-grip=""
                className={cn(ui.iconAction, rowIcon, "cursor-grab touch-none active:cursor-grabbing pointer-coarse:hidden")}
              >
                <GripVertical className="size-4" />
              </button>
              <button
                type="button"
                aria-label={t("Move {name} up", { name: optionName })}
                disabled={index === 0}
                onClick={() => move(index, -1)}
                className={cn(ui.iconAction, rowIcon, "disabled:opacity-40")}
              >
                <ArrowUp className="size-4" />
              </button>
              <button
                type="button"
                aria-label={t("Move {name} down", { name: optionName })}
                disabled={index === options.length - 1}
                onClick={() => move(index, 1)}
                className={cn(ui.iconAction, rowIcon, "disabled:opacity-40")}
              >
                <ArrowDown className="size-4" />
              </button>
              <button
                type="button"
                aria-label={t("Remove {name}", { name: optionName })}
                onClick={() => putOptions(options.filter((_, at) => at !== index))}
                className={cn(ui.iconAction, rowIcon, "hover:text-red-300")}
              >
                <X className="size-4" />
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-end gap-2">
        <TextField label={labels?.newName ?? t("New option's name")} value={newName} onChange={setNewName} placeholder={placeholder} maxLength={limits.name} className="min-w-48 grow sm:grow-0" />
        <button
          type="button"
          onClick={(event) => {
            if (event.detail !== 0) return void add();
            // Add turns itself off as the name clears, which drops the focus to
            // the page. A keyboard goes on to the option it just opened; a tap
            // stays put, as nothing there needs a phone's keyboard.
            const list = event.currentTarget.closest(`[data-${attr}-list]`);
            const id = flushSync(add);
            list?.querySelector<HTMLElement>(`[data-${attr}-option="${CSS.escape(id ?? "")}"] button`)?.focus();
          }}
          disabled={!name || full}
          className={cn(ui.btnSmall, addChip)}
        >
          <Plus className="size-3" /> {labels?.add ?? t("Add option")}
        </button>
        <span className="pb-2 text-[11px] text-stone-400" {...{ [`data-${attr}-option-count`]: "" }}>
          {options.length < limits.minOptions
            ? limits.minOptions === 1
              ? labels?.first ?? t("{count} of {total}: add the first option", { count: options.length, total: limits.options })
              : t("{count} of {total}: a choice needs {min}", { count: options.length, total: limits.options, min: limits.minOptions })
            : t("{count} of {total}", { count: options.length, total: limits.options })}
        </span>
      </div>
    </div>
  );
}
