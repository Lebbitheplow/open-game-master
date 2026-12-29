// An ally's turn, in the words the GM reads.
//
// An NPC who travels with the party takes the field as an enemy row on the
// party's side (src/lib/dm/party-npcs-fight.ts), and every line of GAME STATE
// that named her was written for a foe: "Vesh acts before Tobin ... any you
// leave make their default attack", "Foes still in this fight: 2 (The
// Wardenless, Vesh)", "Vesh fights FOR the party while it is dominated". The
// model read a loyal ally as a puppet, wrote "dominated: her body lunges on
// strings not her own" as her advantage, and played her so for two acts; on
// other turns it reached for end_turn with her id, was told the id was
// unknown, and her turn was lost (arc run 2026-12-26, F79, F86, F156, F161,
// F166). These are her own words. They appear only while an ally is in the
// fight, so a table without one reads nothing new.
//
// Pure, no "@/" imports.

type Named = { enemyId: string; name: string };

const tagged = (ally: Named) => `${ally.name} [enemyId=${ally.enemyId}]`;
const listed = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The line for the allies whose turns come before the hero now up.
// `after`: what follows their turns, said here when no foe's line says it.
export function alliesDueLine(allies: readonly Named[], before: string, after = ""): string {
  const one = allies.length === 1;
  return `${listed(allies.map(tagged))} ${one ? "fights" : "fight"} beside the party, of their own will, and ${one ? "takes a turn" : "take their turns"} before ${before}. Play ${one ? "it" : "each"} as that person would act: enemy_attack with their enemyId against a foe (the foe's enemyId as targetCharacterId), or end_turn with their enemyId as characterId when they hold back. A turn you leave, they do as on the last one you played: strike a foe already within reach if they struck then (never walking in), hold back otherwise; never narrate a turn you leave.${after}`;
}

// The Sides entry of an ally: how she is played and how she is targeted.
export function allySidesEntry(ally: Named): string {
  return `${tagged(ally)} is an ALLY at the party's side of their own will, controlled by nobody: on their turn enemy_attack takes a foe's enemyId as targetCharacterId, or end_turn with characterId=${ally.enemyId} holds them back; a foe's enemy_attack takes ${ally.enemyId} as targetCharacterId, and the party's buffs reach them (cast_buff targetCharacterIds)`;
}

// Under the foes' count: who else is in the fight, and on which side.
export function alliesRosterLine(names: readonly string[]): string {
  return names.length ? `Beside the party in this fight: ${listed(names)}. Never count or play them as a foe.` : "";
}

// What end_turn's result adds for the allies the pass handed over.
export function alliesHandedLine(names: readonly string[]): string {
  return names.length
    ? ` ${listed(names)} ${names.length === 1 ? "fights" : "fight"} beside the party: play ${names.length === 1 ? "them" : "each"} against the foes with enemy_attack, or end_turn with their enemyId to hold back.`
    : "";
}

// The table's lines for an ally's turn nobody played.
export function allyHoldsLine(name: string, why: "held" | "unarmed" | "out_of_reach"): string {
  switch (why) {
    case "held":
      return `${name} holds back this turn.`;
    case "unarmed":
      return `${name} keeps out of the fighting.`;
    case "out_of_reach":
      return `${name} holds their ground: no foe is within their reach.`;
  }
}

// The refusal for end_turn sent with a foe's id: enemies have no end_turn.
export function foeEndTurnRefusal(name: string): string {
  return `${name} is an enemy, and an enemy's turn is not ended with end_turn. Play it with enemy_attack (or cast_at_player / aoe_damage with casterEnemyId), or leave it: it makes its default attack after your narration. end_turn takes a party character's id, or an ally's enemyId to hold them back.`;
}
