"use client";

import { contentName } from "@/lib/content/names";
import { missingMaterials, type FocusHolder, type MissingMaterial } from "@/lib/dm/cast-materials";
import { useLocale, useT } from "@/lib/locale";
import { bundledSpellFacts, factsFromRow } from "@/lib/srd/spell-facts";

// A spell a hero is picking: with its row where a picker has one (a pack's or
// the table's own), and the bundled facts where it does not.
export type PickedSpell = { name: string; level?: number | null; data?: Record<string, unknown> };

const factsOf = (spell: PickedSpell) =>
  spell.data ? factsFromRow({ name: spell.name, level: spell.level ?? 0, data: spell.data }) : bundledSpellFacts(spell.name);

// Under the spells picked (the level-up, the builder, the sheet): what they
// need that the hero does not have, and what it costs. A ranger learned
// Goodberry, whose material takes a component pouch no ranger starts with,
// and first heard of it when the cast was refused (arc run acts I to III,
// finding 24). It says so and holds nothing back: a pouch is 25 gp away.
export function MaterialNote({ hero, spells }: { hero: FocusHolder; spells: PickedSpell[] }) {
  const t = useT();
  const locale = useLocale();
  const pouch: string[] = [];
  let focus: Extract<MissingMaterial, { kind: "focus" }> | null = null;
  const priced: Array<Extract<MissingMaterial, { kind: "priced" }> & { spell: string }> = [];
  for (const spell of spells) {
    const said = contentName("spells", spell.name, locale);
    for (const missing of missingMaterials(hero, factsOf(spell))) {
      if (missing.kind === "focus") {
        pouch.push(said);
        focus = missing;
      } else {
        priced.push({ ...missing, spell: said });
      }
    }
  }
  if (!focus && !priced.length) {
    return null;
  }
  return (
    <div role="note" className="reveal space-y-1 text-xs text-amber-200/90" data-material-note>
      {focus ? (
        <p>
          {focus.other
            ? t("{name} has neither a component pouch nor {focus}, and cannot cast {spells} without one. A pouch costs {gp} gp where adventuring gear is sold.", {
                name: hero.name,
                focus: t(focus.other),
                spells: pouch.join(", "),
                gp: focus.gp,
              })
            : t("{name} has no component pouch, and cannot cast {spells} without one. A pouch costs {gp} gp where adventuring gear is sold.", {
                name: hero.name,
                spells: pouch.join(", "),
                gp: focus.gp,
              })}
        </p>
      ) : null}
      {priced.map((missing) => {
        const what = missing.what.replace(/\.$/, "");
        const vars = { spell: missing.spell, name: hero.name, gp: missing.gp * missing.count, what };
        return (
          <p key={`${missing.spell}-${what}`}>
            {what
              ? t("{spell} needs {what} ({gp} gp), and {name} carries none. Out of a fight it is bought where there is a shop.", vars)
              : t("{spell} needs a component worth {gp} gp, and {name} carries none. Out of a fight it is bought where there is a shop.", vars)}
            {missing.consumed ? ` ${t("Each casting uses it up.")}` : ""}
          </p>
        );
      })}
    </div>
  );
}
