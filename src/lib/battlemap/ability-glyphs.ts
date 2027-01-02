// Effects the Hand deals synchronously are addressed by the same canonical key on the sheet
// and in the Hand. Index the names once, without loading all the class rules
// or trying to infer mechanics from translated card text.
import table from "@/lib/battlemap/hand-glyph-table.json";
import type { HandCard } from "@/lib/battlemap/hand-core";
import { conditionGlyph, damageGlyph, glyphKey, spellTargetWords, type CardGlyph } from "@/lib/battlemap/spell-glyph-logic";
import { listedSpellGlyph } from "@/lib/battlemap/spell-glyph-table";
import { pluralOf } from "@/lib/messages-logic";
import type { IconRef } from "@/lib/icons";
import { iconSlug } from "@/lib/icon-slug";

const byName = new Map<string, CardGlyph>();
for (const glyph of Object.keys(table) as Array<keyof typeof table>) {
  for (const name of table[glyph]) byName.set(name, glyph);
}

export function listedAbilityGlyph(name: string): CardGlyph {
  const key = iconSlug(name);
  return byName.get(key) ?? listedSpellGlyph(name);
}

// A monster's save, spell attack or lair action carries its own mechanics.
// It can hit everyone in an area, so never infer a count from its picker.
// A save with neither (a stone golem's Slow, a young gold dragon's Weakening
// Breath) still hinders whoever fails it.
export function monsterEffectGlyph(damageType?: string, condition?: string, save = false): CardGlyph {
  const damage = damageType && damageGlyph(damageType.split("/")[0]);
  if (damage) return damage;
  return conditionGlyph(condition) ?? (condition || save ? "debuff" : "utility");
}

// A Workshop action has its own ordered steps. Read the defining effect
// from them even when the author reuses the name of a published feature.
// Workshop drafts may be incomplete, so accept only fields we can read.
export function actionGlyph(steps: unknown): CardGlyph {
  if (!Array.isArray(steps)) return "unknown";
  const step = (kind: string) => steps.find((part) => part?.kind === kind);
  const condition = step("condition")?.condition;
  if (step("heal")) return "heal";
  if (step("temp_hp")) return "guard";
  if (step("end_condition")) return "restore";
  if (step("summon")) return "summon";
  if (step("move")) return "push";
  if (condition === "blessed") return "buff";
  if (typeof condition === "string") return monsterEffectGlyph(undefined, condition);
  const damage = step("damage")?.type;
  if (typeof damage === "string") return damageGlyph(damage) ?? "unknown";
  return step("attack")?.wielded ? "physical" : "unknown";
}

// A feature with several actions can only have one chip. Use a shared
// effect when they agree, or the neutral utility glyph for mixed effects.
// An action nobody can read yet leaves the ability to its name, then to its
// family's emblem.
export function abilityIcon(kind: "feat" | "feature", name: string, actions?: unknown, family?: string): IconRef {
  const named: IconRef = { kind, key: name, ...(family ? { family } : {}) };
  if (!Array.isArray(actions) || !actions.length) return named;
  const glyphs = actions.map((action) => actionGlyph(action?.steps));
  const glyph = glyphs.every((g) => g === glyphs[0]) ? glyphs[0] : "utility";
  if (glyph === "unknown") return named;
  return { kind: "glyph", key: glyphKey(glyph) };
}

type T = (key: string, vars?: Record<string, string | number>) => string;

// Riders and reactions often have no target picker. Their cue describes
// the effect on the existing target. Use the reader's units for distances.
function abilityWords(card: HandCard, t: T): string {
  if (card.area || card.shares) return spellTargetWords(card, t);
  const name = iconSlug(card.icon.key).replace(/^(maneuver|channel-divinity)-/, "");
  switch (name) {
    case "menacing-attack":
    case "grappling-strike":
    case "goading-attack": return t("1 creature");
    case "disarming-attack": return pluralOf(t)("{count} item", "{count} items", { count: 1 });
    case "lunging-attack": return `+${t("{feet} ft", { feet: 5 })}`;
    case "trip-attack": return t("Prone");
    case "pushing-attack": return t("{feet} ft", { feet: 15 });
    case "precision-attack": return t("To hit");
    case "distracting-strike":
    case "maneuvering-attack":
    case "intercept-protocol": return t("Ally");
    case "sacred-weapon": return t("Weapon");
    case "preserve-life":
    case "psychic-whispers":
    case "watchers-will": return t("Allies");
    case "command-beast":
    case "blood-bond": return t("Beast", { context: "workshop.adjust.creature" });
    case "ice-pick":
    case "feinting-attack":
    case "cloak-of-shadows": return t("You");
    case "whirl-of-edges":
    case "balm-of-peace": return t("{feet} ft", { feet: 5 });
    case "ashen-hymn":
    case "candlelight-vigil": return t("{feet} ft", { feet: 10 });
    case "radiance-of-the-dawn":
    case "turn-undead":
    case "turn-the-unholy":
    case "turn-the-faithless":
    case "abjure-the-extraplanar":
    case "twilight-sanctuary":
    case "charm-animals-and-plants":
    case "orders-demand":
    case "turn-the-tide":
    case "inspiring-smite":
    case "champion-challenge":
    case "conquering-presence":
    case "dreadful-aspect": return t("{feet} ft", { feet: 30 });
    default: return spellTargetWords(card, t);
  }
}

const WEAPON_GLYPHS = new Set<CardGlyph>(["physical", "bludgeoning", "piercing", "slashing"]);

// Spells and workshop actions already carry the result of their own
// mechanics. Never replace it with a name lookup or change a card's aim.
export function withAbilityGlyph(card: HandCard, t: T): HandCard {
  const given = card.glyph && card.glyph !== "unknown" ? card.glyph : undefined;
  if (given && given !== "physical") return card;
  const { kind, key } = card.icon;
  if (kind !== "feature" && kind !== "option" && kind !== "feat" && kind !== "spell") return card;
  const listed = given ?? (kind === "spell" ? listedSpellGlyph(key) : listedAbilityGlyph(key));
  // A move made with a weapon or a fist takes the type it is dealt with, so a
  // monk striking with claws or with force never wears the hammer. Tactical
  // glyphs (Trip Attack, for example) stay even when the hit has damage.
  const glyph = WEAPON_GLYPHS.has(listed) && card.damageType ? damageGlyph(card.damageType) ?? listed : listed;
  if (given) return glyph === given ? card : { ...card, glyph };
  if (glyph === "unknown" && kind !== "spell" && card.icon.family) return { ...card, glyph: undefined };
  const words = card.targetWords ?? abilityWords(card, t);
  return { ...card, glyph, ...(words ? { targetWords: words } : {}) };
}
