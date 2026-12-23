// A spell the story cast with no tool behind it (issue 570). The guard
// used to ask the model to write it out of the story (engine-boundary.ts
// ruleClaims "spell"), so a spell the player had asked for quietly
// vanished. Now one its caster's player asked for gets cast: the turn sends
// the model back to the spell's tool once (unpaidCastPrompt), and a cast
// still unpaid when the turn ends is cast by the engine itself when the
// player's own words fix the whole call (slotlessCastCall), the narration
// then told the real result. One the player never asked for is still
// written out: the model never acts for a player.
//
// Pure: the claims, the player's lines and the spell's mechanics in, the
// call and the prompt out.
import { stems } from "@/lib/language/language";
import { containsPhrase, namesPattern, textKey } from "@/lib/language/text-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import type { DirectCall, MessageIntent } from "@/lib/dm/intent-logic";
import { declaringWords } from "@/lib/dm/player-word-logic";

// A line the caster's player posted this turn, with the card it came on.
export type PlayerLine = { content: string; intent?: MessageIntent | null };

// A creature the player's words may name: a foe, an ally, the caster, or a
// stranger: someone of the story with no sheet and no stat block (a villager,
// a stray dog), known by name alone.
export type CastCreature = { id: string; name: string; kind: "enemy" | "ally" | "self" | "stranger" };

// Whether words say a name, in any of its table language's cases: "кастую
// Волшебную стрелу" names "Волшебная стрела", "лечу Кару" names Kara as "Кара".
// Every word of the name by its stem, side by side. English names have no
// cases, and are read as they are written.
export function saysName(text: string, name: string, language: TableLanguage): boolean {
  if (containsPhrase(text, name)) {
    return true;
  }
  if (language === "english") {
    return false;
  }
  const wanted = stems(name, language);
  const said = stems(text, language);
  return wanted.length > 0 && said.some((_, at) => wanted.every((stem, step) => said[at + step] === stem));
}

// What a spell's own name stands as while its line is read for a refusal: a
// word no language has.
const NAMED = "xspellx";

// Whether the caster's player asked for the spell this turn: a card with
// it, or their own words naming it in a line that does more than ask about
// it, and not to turn it down (player-word-logic.ts declaringWords: "Would
// Detect Magic show anything in here?" and "I don't want to waste Detect
// Magic here" ask for no cast). `names`: the spell's English name first, then
// what the table's language calls it (cast-asked.ts spellNamesAt). Looked for
// by its English name alone, a Russian player's "применяя заклинание Лечение
// ран" asked for nothing, and Cure Wounds was told with no slot spent (issue
// 1568). `language`: the table's, as the other readers of a player's words
// take it.
export function castDeclared(names: readonly string[], lines: readonly PlayerLine[], language: TableLanguage = "english"): boolean {
  return names.some((name) => castCarded(name, lines) || lines.some((line) => {
    // The name itself is no refusal: "Pass Without Trace" and "Görünmezlik"
    // (Invisibility) hold a "not", and read with the rest of the line they
    // turned themselves down. It stands as one plain word meanwhile.
    const told = line.content.replace(namesPattern([name], "giu"), NAMED);
    return saysName(declaringWords([told], language), told === line.content ? name : NAMED, language);
  }));
}

// Only a single, addressed imperative gives the guard enough information
// to recover an AI companion ritual. Questions, conditional requests, a
// quoted command reported to someone else, and multiple orders stay with
// the GM. Allow a short assurance about the time before the command. Each
// language takes its everyday imperatives: "wirk" and "zaubere" beside
// "wirke", the "vous" of a French table ("lancez", "comme rituel"), and
// Spanish "lance" and "como un ritual", which read as no order before.
const RITUAL_ORDER = [
  /^(?:please )?cast (.+?) (?:now )?as (?:a )?ritual(?: now)?(?: please)?$/,
  /^(?:bitte )?(?:wirke?|zaubere?) (.+?) (?:jetzt )?als ritual(?: jetzt)?(?: bitte)?$/,
  /^(?:s il (?:te|vous) plaît )?lancez? (.+?) (?:maintenant )?(?:en|comme) rituel(?: maintenant)?(?: s il (?:te|vous) plaît)?$/,
  /^(?:por favor )?lan[cz][ae] (.+?) (?:ahora )?como (?:un )?ritual(?: ahora)?(?: por favor)?$/,
];
const TIME_ASSURANCE = /^(?:(?:here )?we have (?:enough|plenty of) time|(?:hier )?wir haben genug zeit|nous avons assez de temps|tenemos tiempo suficiente)$/;
const QUOTED = /^["'“”‘’„‚«»‹›]+|["'“”‘’„‚«»‹›]+$/gu;

export function companionRitualRequest(line: string, caster: string, spellNames: readonly string[]): boolean {
  const spoken = line.trim().replace(QUOTED, "").trim();
  if (/[?？\r\n]/u.test(spoken)) return false;
  const addressed = /^([^,:.!]+)[,:]\s*(.+)$/u.exec(spoken);
  if (!addressed || !textKey(caster) || textKey(addressed[1]) !== textKey(caster)) return false;
  const clauses = addressed[2].split(/[.!]/u).map(textKey).filter(Boolean);
  if (clauses.length !== 1 && !(clauses.length === 2 && TIME_ASSURANCE.test(clauses[0]))) return false;
  return RITUAL_ORDER.some((form) => {
    const order = form.exec(clauses[clauses.length - 1]);
    return order && spellNames.some((name) => order[1] === textKey(name));
  });
}

// Whether a card the player played this turn carries the spell: the card
// is then the turn's to settle (it goes back if nothing carried it out).
export function castCarded(spell: string, lines: readonly PlayerLine[]): boolean {
  return lines.some((line) => Boolean(line.intent?.spell) && textKey(line.intent?.spell ?? "") === textKey(spell));
}

// The one creature the player's words name, when they name exactly one.
export function namedCreature(lines: readonly PlayerLine[], creatures: readonly CastCreature[], language: TableLanguage = "english"): CastCreature | null {
  const named = creatures.filter((creature) => lines.some((line) => saysName(line.content, creature.name, language)));
  return named.length === 1 ? named[0] : null;
}

// Healing and buffs land on a sheet, or on an enemy of the fight. On anyone
// else the slot spent is the whole of what the server does (cast-redirect.ts
// NPC_CAST).
const ON_NPC = " (or, when it lands on someone with no sheet, use_spell_slot with onNpc naming them)";

// The tool a spell is cast with, in the words the model reads.
export function castToolHint(mech: SpellMech | null, area: boolean): string {
  switch (mech?.resolution) {
    case "attack":
      return "pc_attack with the spell in each entry of attacks";
    case "save":
    case "auto":
      return area ? "aoe_damage with spell and casterCharacterId" : "cast_at_enemy";
    case "heal":
      return `heal with casterId${ON_NPC}`;
    case "buff":
      return mech.buff?.target === "self" ? "cast_buff" : `cast_buff${ON_NPC}`;
    default:
      return "use_spell_slot";
  }
}

// The call that casts it, when the player's words fix every choice: a
// spell with nothing to aim (a utility spell, a summon, a buff on oneself)
// spends its slot; one aimed at a creature needs the one creature the words
// name. Healing or a buff on a stranger spends its slot too, and what it does
// for them is the story's: the dog a druid healed had no sheet to heal, so no
// call could cast it (issue 1568). An area is the model's to lay. Null leaves the cast to the guard's
// rewrite, as before.
export function slotlessCastCall(mech: SpellMech | null, casterId: string, spell: string, target: CastCreature | null, area: boolean): DirectCall | null {
  const resolution = mech?.resolution ?? "utility";
  if (area && (resolution === "save" || resolution === "auto")) {
    return null;
  }
  if (target?.kind === "stranger" && (resolution === "heal" || (resolution === "buff" && mech?.buff?.target !== "self"))) {
    return { name: "use_spell_slot", args: { characterId: casterId, spell, onNpc: target.name } };
  }
  switch (resolution) {
    case "attack":
      return target?.kind === "enemy" ? { name: "pc_attack", args: { characterId: casterId, targetEnemyId: target.id, spell } } : null;
    case "save":
    case "auto":
      return target?.kind === "enemy" ? { name: "cast_at_enemy", args: { characterId: casterId, targetEnemyId: target.id, spell } } : null;
    case "heal":
      return target && target.kind !== "enemy" ? { name: "heal", args: { characterId: target.id, casterId, spell } } : null;
    case "buff":
      if (mech?.buff?.target === "self") {
        return { name: "cast_buff", args: { characterId: casterId, spell } };
      }
      if (!target) {
        return null;
      }
      return target.kind === "enemy"
        ? { name: "cast_buff", args: { characterId: casterId, spell, targetEnemyId: target.id } }
        : { name: "cast_buff", args: { characterId: casterId, spell, targetCharacterIds: [target.id] } };
    default:
      return { name: "use_spell_slot", args: { characterId: casterId, spell } };
  }
}

// Whether a cast rolled something the narration has to follow now: an
// attack, a save, healing.
export function castRolled(toolName: string): boolean {
  return toolName === "pc_attack" || toolName === "cast_at_enemy" || toolName === "heal";
}

// The one corrective call for a cast the reply narrated with nothing behind
// it, which its caster's player asked for.
// A spell a ring they carry holds is cast from the ring, or from their own
// slots if they have them: sending the model straight to the spell's tool
// would spend a real slot on a spell the player meant to take from the ring.
export function storedCastHint(ring: { name: string }, spell: string, tool: string): string {
  return `use_item with item "${ring.name}" and spell "${spell}" if it comes from the ring, and then ${tool}; or, if it does not, ${tool}`;
}

export function unpaidCastPrompt(cast: { caster: string; casterId: string; spell: string; quote: string }, tool: string): string {
  return `[System] Your narration has ${cast.caster} casting ${cast.spell} ("${cast.quote}"), but no tool cast it this turn, so it has not happened: no slot was spent and nothing was rolled. ${cast.caster}'s player asked for it: cast it now with ${tool} for characterId=${cast.casterId}, then narrate from the result. If the rules forbid it, the tool refuses and that refusal is what you narrate.`;
}
