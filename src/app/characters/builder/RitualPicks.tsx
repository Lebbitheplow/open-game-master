"use client";

import { tileRitual } from "@/components/sheet/SpellBook";
import { ANY_SPELL_LIST, useSpellPool } from "@/components/sheet/useSpellPool";
import { contentName } from "@/lib/content/names";
import { contentSlug, spellSummary } from "@/lib/help";
import { textKey } from "@/lib/language/text-logic";
import { useLocale, useT } from "@/lib/locale";
import type { FeatSpellSpec } from "@/lib/srd/feat-spells";
import { PickPill } from "./steps/shared";

// The rituals a ritual book opens with (the Ritual Caster feat, a warlock's
// Book of Ancient Secrets), every one the table offers as a pill. A search
// box asked for a name here and offered spells with no ritual tag, which the
// save then refused (issue #1769). The list is the bundled one where no
// content pack is installed (useSpellPool).
export function RitualPicks({
  feat,
  spec,
  list,
  picked,
  onChange,
}: {
  // The feat or feature the book comes from, as the reader reads it.
  feat: string;
  spec: Pick<FeatSpellSpec, "spells" | "spellLevel">;
  // The one class list they come from; "" for any.
  list: string;
  picked: string[];
  onChange: (names: string[]) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const { pool, loading } = useSpellPool(list || ANY_SPELL_LIST, spec.spellLevel);
  const chosen = picked.filter(Boolean);
  const isPicked = (name: string) => chosen.some((entry) => textKey(entry) === textKey(name));
  const offered = pool.filter((spell) => spell.level === spec.spellLevel && tileRitual(spell));
  // One picked that this table does not list stays shown, so it can be let go.
  const rows = [...chosen.filter((name) => !offered.some((spell) => textKey(spell.name) === textKey(name))).map((name) => ({ name, slug: undefined, source: undefined, data: undefined })), ...offered];
  const left = spec.spells - chosen.length;
  return (
    <div role="group" aria-label={t("{feat} rituals", { feat })} data-ritual-picks={spec.spells}>
      <span className="mb-1 block text-sm text-stone-400">
        {t("Level {level} rituals ({count} of your choice)", { level: spec.spellLevel, count: spec.spells })}
        {left > 0 ? <span className="text-amber-300">{t(" · {count} still to choose", { count: left })}</span> : null}
      </span>
      {loading ? (
        <p className="text-sm text-stone-500">{t("Loading the rituals...")}</p>
      ) : (
        <div className="reveal flex max-h-[17rem] flex-wrap gap-1.5 overflow-y-auto">
          {rows.map((spell) => {
            const shown = spell.source === "homebrew" ? spell.name : contentName("spells", spell.name, locale);
            return (
              <PickPill
                key={spell.name}
                label={shown}
                selected={isPicked(spell.name)}
                disabled={left <= 0 && !isPicked(spell.name)}
                onClick={() => onChange(isPicked(spell.name) ? chosen.filter((name) => textKey(name) !== textKey(spell.name)) : [...chosen, spell.name])}
                info={{
                  ...(spell.data ? { meta: spellSummary(spell.data, t) } : {}),
                  ...(spell.source === "homebrew" ? {} : { reference: { kind: "spells" as const, slug: spell.slug ?? contentSlug(spell.name), name: spell.name } }),
                }}
              >
                {shown}
              </PickPill>
            );
          })}
        </div>
      )}
      <p className="mt-1 text-sm text-stone-500">
        {t("Written in the ritual book: cast as rituals only, ten minutes longer and with no spell slot, and never counted among the spells known.")}
      </p>
    </div>
  );
}
