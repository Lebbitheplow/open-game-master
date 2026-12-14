import { contentName } from "@/lib/content/names";
import { READIED_WORDS, RELEASE_TOOLS, type Readiable, type ReadiedHeld } from "@/lib/dm/readied-kinds";
import { readiedLine } from "@/lib/dm/gm-tracker-logic";
import { translate, translateContext, type Locale } from "./translate";
import { displayText } from "./display";
import { describeConditionDuration } from "@/lib/dm/condition-logic";
import { conditionWord } from "@/lib/battlemap/hand-display";
import { conditionEffectsFor } from "@/lib/srd/condition-effects";

export function gmTableErrorDisplay(error: string, locale: Locale): string {
  if (locale !== "ru") return error;
  const timer = /^(That is not something the timer does\. )?A timer runs from (\d+) seconds to an hour\.$/.exec(error);
  if (timer) return translate(locale, timer[1] ? "That is not something the timer does. A timer runs from {seconds} seconds to an hour." : "A timer runs from {seconds} seconds to an hour.", { seconds: timer[2] });
  return displayText(locale, error);
}

// The enum identifies the system action. The GM's trigger is free text and
// remains exactly what they entered, including mixed-language names.
export function readiedDisplayLine(held: ReadiedHeld, locale: Locale): string {
  if (locale !== "ru") return readiedLine(held);
  const action = held.spell
    ? contentName("spells", held.spell, locale)
    : translateContext(locale, READIED_WORDS[held.holds], "gm.tracker.readied");
  return `${action}, ${held.trigger}`;
}

export function gmCatalogResultDisplay(tool: string, result: unknown, locale: Locale, args: Record<string, unknown> = {}): unknown {
  if (locale !== "ru" || !result || typeof result !== "object" || Array.isArray(result)) return result;
  const raw = result as Record<string, unknown>;
  const t = Object.assign((key: string, vars?: Record<string, string | number>) => translate(locale, key, vars), { locale });
  let shown = raw;
  const set = (key: string, value: string) => {
    if (value === raw[key]) return;
    if (shown === raw) shown = { ...raw };
    shown[key] = value;
  };
  if (["take_action", "pc_attack", "cast_at_enemy", "cast_buff", "use_item", "heal", "use_resource", "stabilize"].includes(tool) && typeof raw.cost === "string") {
    for (const [holds, word] of Object.entries(READIED_WORDS)) {
      const prefix = `their reaction: the readied ${word} (`;
      if (raw.cost.startsWith(prefix) && raw.cost.endsWith(")")) {
        set("cost", t("Reaction: readied {action} (trigger: {trigger})", { action: translateContext(locale, READIED_WORDS[holds as Readiable], "gm.tracker.readied"), trigger: raw.cost.slice(prefix.length, -1) }));
        break;
      }
    }
  }
  if (tool === "take_action" && typeof raw.action === "string" && Object.values(READIED_WORDS).includes(raw.action)) {
    set("action", translateContext(locale, raw.action, "gm.tracker.readied"));
  }
  if (tool === "set_condition" || tool === "clear_condition") {
    for (const key of ["condition", "cleared"]) {
      const value = raw[key];
      if (typeof value !== "string") continue;
      const parts = value.split(", ");
      if (parts.every(part => Boolean(conditionEffectsFor(part)) || contentName("conditions", part, locale) !== part)) {
        set(key, parts.map(part => {
          const shown = conditionWord(part, t, locale);
          return shown === part ? contentName("conditions", part, locale) : shown;
        }).join(", "));
      }
    }
    const rounds = args.rounds;
    if (typeof rounds === "number" && rounds > 0 && (raw.duration === `${describeConditionDuration(rounds)}, expires automatically` || raw.duration === `${rounds} rounds, expires automatically`)) {
      set("duration", t("{duration}, expires automatically", { duration: describeConditionDuration(rounds, t) }));
    }
    if (typeof args.saveAbility === "string" && typeof args.saveDc === "number") {
      const ability = args.saveAbility.toUpperCase(), dc = args.saveDc;
      const limit = typeof rounds === "number" && rounds > 0 ? `, and at most ${describeConditionDuration(rounds)}` : "";
      if (raw.duration === `until they succeed on a ${ability} save (DC ${dc}), re-rolled automatically at the end of each of their turns in combat and each time the clock moves outside it${limit}`) {
        set("duration", t("Until a successful {ability} save (DC {dc}); repeated at the end of each turn in combat and each time the clock advances outside it{limit}", { ability: t(ability, { context: "sheet.ability.short" }), dc, limit: limit ? t(", at most {duration}", { duration: describeConditionDuration(rounds as number, t) }) : "" }));
      } else if (raw.duration === `until it succeeds on a ${ability} save (DC ${dc}), re-rolled automatically at the end of each of its turns`) {
        set("duration", t("Until a successful {ability} save (DC {dc}); repeated at the end of each turn", { ability: t(ability, { context: "sheet.ability.short" }), dc }));
      }
    }
  }
  if (tool === "take_action" && raw.action === "Ready" && typeof raw.readied === "string" && Object.hasOwn(READIED_WORDS, raw.readied) && typeof raw.trigger === "string" && typeof raw.applied === "string") {
    const holds = raw.readied as Readiable;
    const tail = ` has readied ${READIED_WORDS[holds]} until the start of their next turn, for: ${raw.trigger}. You judge the trigger. When it happens, release it off their turn with ${RELEASE_TOOLS[holds]}: the server spends their reaction and nothing of the acting combatant's turn. Any other action, or a second release, is refused. If the trigger never comes, the readied action is lost.`;
    if (raw.applied.endsWith(tail) && raw.applied.length > tail.length) {
      const action = translateContext(locale, READIED_WORDS[holds], "gm.tracker.readied");
      set("action", t("Ready", { context: "gm.tracker.action" }));
      set("readied", action);
      set("applied", t("{name} readies {action} until the start of their next turn. Trigger: {trigger}. The GM judges when it happens. Release it off their turn with their reaction; the acting combatant spends nothing. Another action or a second release is refused. If the trigger never happens, the readied action is lost.", { name: raw.applied.slice(0, -tail.length), action, trigger: raw.trigger }));
    }
  }
  return shown;
}
