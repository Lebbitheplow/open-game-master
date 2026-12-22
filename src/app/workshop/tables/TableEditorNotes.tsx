"use client";

import { Markdown } from "@/components/ui/Markdown";
import { rollExpression } from "@/lib/dice";
import { hasInlineDice } from "@/lib/dm/inline-dice-logic";
import { dieForTable, parseRollTable, tableGaps } from "@/lib/dm/roll-table-logic";
import { useT } from "@/lib/locale";

// Under the table's rows box: what the rows come to (the die, the faces no
// row covers or two rows share), the rows whose dice can be tried with a tap,
// and the shorthand the box reads. Split from DmTablesPanel, which draws the
// rest of the editor.

export function TableEditorNotes({ text }: { text: string }) {
  const t = useT();
  const entries = parseRollTable(text);
  const gaps = entries.length ? tableGaps(entries) : null;
  const rolling = entries.filter((entry) => !entry.ref && hasInlineDice(entry.text)).slice(0, 6);
  return (
    <>
      {entries.length ? (
        <p className="reveal mt-1 text-[11px] text-stone-500">
          {t("{count} rows, rolled on a d{sides}.", { count: entries.length, sides: dieForTable(entries) })}
          {gaps?.uncovered.length ? t(" Nothing on {gaps}.", { gaps: gaps.uncovered.join(", ") }) : ""}
          {gaps?.overlapping.length ? t(" Two rows both cover {gaps}.", { gaps: gaps.overlapping.join(", ") }) : ""}
        </p>
      ) : null}
      {rolling.length ? (
        <div className="reveal mt-1 space-y-0.5 text-xs text-stone-300" data-testid="table-inline-dice">
          <p className="text-[11px] text-stone-500">{t("Dice in a row are rolled each time it comes up. Tap one to try it.")}</p>
          <ul className="stagger space-y-0.5">
            {rolling.map((entry, index) => (
              <li key={`${entry.min}-${index}`} className="flex gap-1.5">
                <span className="font-display text-amber-300/80">{entry.min === entry.max ? entry.min : `${entry.min}-${entry.max}`}</span>
                {/* A try in the page during prep; the table's roll is the server's. */}
                <Markdown source={entry.text} onRoll={async (expression) => rollExpression(expression).total} className="min-w-0" />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <p className="mt-1 text-[10px] leading-snug text-stone-500">
        {t("Bare rows can carry a weight (x3 A goblin patrol). A row can be a thing: @table: Gems rolls that table too, @table: Gems (1d4 times, no repeats) rolls it that many times; @monster: wolf, @item: Potion of Healing, @npc: Marla name what they are. Dice in a row, [[1d6]] goblins, are rolled when it comes up. The pickers above write those rows for you.")}
      </p>
    </>
  );
}
