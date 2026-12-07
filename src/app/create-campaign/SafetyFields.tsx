"use client";

import { SafetyToneFields } from "@/components/SafetyToneFields";
import type { StepProps } from "@/app/create-campaign/draft";
import { LINE_LENGTH_MAX, LINE_MAX, normalizeGm, normalizeSafety } from "@/lib/dm/safety-logic";
import { useT } from "@/lib/locale";

// The safety and tone block (docs/vtt-parity-implementation-plan.md section
// 9): the same fields the lobby edits later. A DM personality sets strictness,
// tone and the narrator's voice at once, which the line under it says, since
// the voice it changes is the one chosen beside the narration above.
export function SafetyFields({ draft, patch, gates }: StepProps) {
  const t = useT();
  return (
    <div className="space-y-2">
      <SafetyToneFields
        safety={normalizeSafety(draft.safety)}
        gm={normalizeGm(draft.gm)}
        ttsVoice={draft.ttsVoice}
        onSafety={(safety) => patch({ safety })}
        onGm={(gm) => patch({ gm })}
        onVoice={(ttsVoice) => patch({ ttsVoice })}
        tableLanguage={draft.tableLanguage}
      />
      <p className="text-xs text-stone-500">
        {t("A GM personality also sets the narrator's voice, except at a table in another language Kokoro has voices of its own for{tail}. Lines and veils are separated by commas: up to {count} of each, each up to {length} characters.", {
          tail: gates.ttsAvailable && draft.ttsEnabled ? "" : t(", kept for when narration is on"),
          count: LINE_MAX, length: LINE_LENGTH_MAX,
        })}
      </p>
    </div>
  );
}
