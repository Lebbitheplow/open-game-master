// The rim of typed-feature-logic.ts: the counters a hero's sheet holds, with
// what the table calls them, and what the engine already spent this turn.
import { contentName } from "@/lib/content/names";
import type { DmTurn } from "@/lib/db/dm-turns";
import type { CampaignMessage } from "@/lib/db/messages";
import { DIRECT_CALL_ID_PREFIX, type DirectCall } from "@/lib/dm/intent-logic";
import { saidAloud } from "@/lib/dm/ooc-question";
import type { ToolResult } from "@/lib/dm/tool-errors";
import type { TurnContext } from "@/lib/dm/turn-context";
import { sameSpend, typedFeature, wholeUse, type TypedCounter } from "@/lib/dm/typed-feature-logic";
import { localeOfTableLanguage } from "@/lib/i18n/locale";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { sheetCounter } from "@/lib/srd/class-resources";
import { foreignLanguageOf } from "@/lib/story-translation-logic";
import { textKey } from "@/lib/language/text-logic";

function countersOf(sheet: CharacterSheet, language: Parameters<typeof localeOfTableLanguage>[0]): TypedCounter[] {
  const locale = localeOfTableLanguage(language);
  return Object.keys(sheet.resources ?? {}).flatMap((id) => {
    const def = sheetCounter(id, sheet);
    if (!def || !wholeUse(def)) {
      return [];
    }
    const written = [def.displayName, ...def.match];
    return [{ def, names: [...new Set([...written, ...written.map((name) => contentName("classFeatures", name, locale))])] }];
  });
}

// The call a typed line asks for in full, or null for the model to judge.
export function typedFeatureCall(context: TurnContext, message: CampaignMessage): DirectCall | null {
  const sheet = message.characterId && !message.intent ? context.sheetsById.get(message.characterId) : undefined;
  if (!sheet || saidAloud(message.content) || message.content.startsWith("(ooc)")) {
    return null;
  }
  const { tableLanguage } = context.campaign.gameSettings;
  const language = foreignLanguageOf(message.content, tableLanguage) ?? tableLanguage;
  if (language === "other") {
    return null;
  }
  const own = [sheet.name, sheet.name.split(/\s+/)[0]];
  const counter = typedFeature(message.content, countersOf(sheet, language), own, language);
  return counter ? { name: "use_resource", args: { characterId: sheet.id, resource: counter } } : null;
}

type Use = { characterId?: unknown; resource?: unknown; variant?: unknown; targetEnemyId?: unknown; targetCharacterId?: unknown };

// The answer of the feature the engine already spent this turn, for a model
// that calls use_resource for it once more: a second Divine Sense went for
// one the player asked for once. Null for any other use.
export function alreadySpent(context: TurnContext, conversation: DmTurn["conversation"], rawArguments: string): ToolResult | null {
  const read = (raw: unknown): Use | null => {
    try {
      return JSON.parse(typeof raw === "string" ? raw : "{}") as Use;
    } catch {
      return null;
    }
  };
  const spend = (use: Use) => {
    const sheet = typeof use.characterId === "string" ? context.sheetsById.get(use.characterId) : undefined;
    return {
      characterId: use.characterId,
      counter: sheet && typeof use.resource === "string" ? (sheetCounter(use.resource, sheet)?.id ?? null) : null,
      variant: typeof use.variant === "string" && use.variant.trim() ? textKey(use.variant) : null,
      target: use.targetEnemyId ?? (use.targetCharacterId === use.characterId ? null : use.targetCharacterId),
    };
  };
  const asked = read(rawArguments);
  if (!asked) {
    return null;
  }
  for (const message of conversation) {
    for (const call of Array.isArray(message.tool_calls) ? (message.tool_calls as Array<{ id?: string; function?: { name?: string; arguments?: string } }>) : []) {
      if (!call.id?.startsWith(DIRECT_CALL_ID_PREFIX) || call.function?.name !== "use_resource") {
        continue;
      }
      const made = read(call.function.arguments);
      const answer = conversation.find((entry) => entry.role === "tool" && entry.tool_call_id === call.id);
      const result = read(answer?.content) as Record<string, unknown> | null;
      if (made && answer && result && !result.error && sameSpend(spend(made), spend(asked))) {
        return { ...result, note: "The engine already spent this for the player's own words this turn. This is that use's result: nothing more was spent. Narrate it." };
      }
    }
  }
  return null;
}
