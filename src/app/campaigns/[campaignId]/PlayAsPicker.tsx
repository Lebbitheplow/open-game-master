"use client";

import { GameIcon } from "@/components/ui/GameIcon";
import { Select, type SelectOption } from "@/components/ui/Select";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/locale";

// Playing as, for a player who holds another player's character for a while
// (issue 997, src/lib/lent-character-logic.ts). In a fight the turn says who
// acts; outside one the box would only ever speak for the person's own hero,
// and the borrowed one could say and do nothing. The composer shows this
// only to somebody holding one, in Do and Say, while no turn decides. It
// follows the speaking-as picker beside it (ReactAsPicker).
export function PlayAsPicker({
  own,
  borrowed,
  value,
  onChange,
}: {
  // The person's own hero, whom the box speaks for by default.
  own: string;
  // The characters they hold, each with its own player's name.
  borrowed: Array<{ id: string; name: string; owner: string }>;
  value: string | null;
  onChange: (characterId: string | null) => void;
}) {
  const t = useT();
  const options: SelectOption<string>[] = [
    { value: "", label: own, hint: t("Your own character") },
    ...borrowed.map((hero) => ({ value: hero.id, label: hero.name, hint: t("You play them for {owner}", { owner: hero.owner }) })),
  ];
  return (
    <div data-play-as className="mb-2 flex flex-wrap items-center gap-1.5 text-[11px] text-stone-400">
      <GameIcon icon={{ kind: "glyph", key: "tab-party" }} size="size-5" className="shrink-0" />
      {t("Playing as")}
      <Select
        // "" stands for the person's own hero, as in ReactAsPicker.
        value={value ?? ""}
        onChange={(next) => onChange(next || null)}
        options={options}
        label={t("Playing as")}
        size="sm"
        className={cn("w-auto min-w-[9rem] max-w-[14rem]", value && "border-amber-500/70 text-amber-100")}
      />
    </div>
  );
}
