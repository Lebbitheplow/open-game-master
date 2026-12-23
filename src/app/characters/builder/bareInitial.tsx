"use client";

import { useCallback, useMemo } from "react";
import { GameIcon } from "@/components/ui/GameIcon";
import { extraFeatLabel } from "@/components/sheet/extra-feat-words";
import { useLocale, useT } from "@/lib/locale";
import type { CreateSheetInput } from "@/lib/schemas/sheet";
import { appliedExtras, withoutExtraFeats } from "@/lib/srd/extra-feats";
import { authoredFeatDesc, tableFeat } from "@/lib/srd/feat-effects";
import type { BuilderResult } from "./submit";

// A builder works on what the character's level and species gave it: an extra
// feat's point and training (issue 1542) are no pick of the build, and left
// in they read as a score out of place. They come off here and the server
// puts them back on the saved build (src/lib/characters/extra-feats.ts
// extrasAtDoor); the empty field on what is sent says they were off.
export function useBareInitial({
  initial,
  level = 1,
  campaignId = null,
  onSubmit,
}: {
  initial: CreateSheetInput | undefined;
  level?: number;
  campaignId?: string | null;
  onSubmit: (result: BuilderResult) => void;
}): { initial: CreateSheetInput | undefined; onSubmit: (result: BuilderResult) => void } {
  const extra = Boolean(initial?.extraFeats?.length);
  const bare = useMemo(
    () =>
      initial && extra
        ? withoutExtraFeats(initial, level, {
            classOf: () => null,
            featOf: (name) => {
              const own = tableFeat(name, campaignId);
              return { name, prerequisite: "", desc: authoredFeatDesc(name) ?? own?.desc ?? "", runsAs: own?.runsAs };
            },
            spellOf: () => null,
          }).sheet
        : initial,
    [initial, extra, level, campaignId],
  );
  const submit = useCallback(
    (result: BuilderResult) => onSubmit(extra ? { ...result, sheet: { ...result.sheet, extraFeats: [] } } : result),
    [extra, onSubmit],
  );
  return { initial: bare, onSubmit: submit };
}

// Said above the builder, where the feats would otherwise seem lost.
export function ExtraFeatsStay({ sheet }: { sheet: CreateSheetInput | undefined }) {
  const t = useT();
  const locale = useLocale();
  const extras = sheet ? appliedExtras(sheet) : [];
  if (!extras.length) {
    return null;
  }
  return (
    <p className="reveal mb-3 flex items-center gap-2 rounded-lg border border-amber-500/25 bg-stone-950/60 px-3 py-2 text-xs text-stone-300" data-extra-feats-stay>
      <GameIcon icon={{ kind: "feat", key: extras[0].feat }} size="size-7" className="shrink-0" />
      <span>
        {t("Extra feats are not part of the build: {list} comes back with everything it gives when you save.", { list: extras.map((entry) => extraFeatLabel(entry, locale)).join(", ") })}
      </span>
    </p>
  );
}
