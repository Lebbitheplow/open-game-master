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
// fight, so a table without one reads nothing new. Offered "hold back" beside
// every attack, the model held every ally back in every round of an arc, at
// the cost of a call each (arc run 2026-12-28), so holding is said as the
// exception it is, and a turn left is one they strike on.
//
// Pure, no "@/" imports.

type Named = { enemyId: string; name: string };

const tagged = (ally: Named) => `${ally.name} [enemyId=${ally.enemyId}]`;
const listed = (names: readonly string[]) => (names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

// The line for the allies whose turns come before the hero now up.
// `after`: what follows their turns, said here when no foe's line says it.
export function alliesDueLine(allies: readonly Named[], before: string, after = ""): string {
  const one = allies.length === 1;
  return `${listed(allies.map(tagged))} ${one ? "fights" : "fight"} beside the party, of their own will, and ${one ? "takes a turn" : "take their turns"} before ${before}. They take part: enemy_attack with their enemyId against a foe (the foe's enemyId as targetCharacterId), or leave it and they make a plain attack of their own after your narration, so never narrate a turn you leave. end_turn with their enemyId as characterId holds them back for that turn: only for one ordered to hold, or who would not fight.${after}`;
}

// What start_encounter's result says of who stands beside the party.
// `aside`: friends of the scene who are no fighters. Whoever is in neither
// list is bound or senseless.
export function alliesFieldedNote(every: readonly string[], fighting: readonly string[], aside: readonly string[]): string {
  return [
    `${listed(every)} ${every.length === 1 ? "stands" : "stand"} on the party's side of the board with a token and initiative: foes may strike them.`,
    fighting.length
      ? `${listed(fighting)} ${fighting.length === 1 ? "takes" : "take"} part: on their turn play them with enemy_attack against a foe, or leave it and they make a plain attack of their own (a prisoner in bonds does nothing). end_turn with their enemyId holds them back that turn, when someone orders it.`
      : "",
    aside.length ? `${listed(aside)} ${aside.length === 1 ? "keeps" : "keep"} out of the fighting until you play them with enemy_attack.` : "",
    "If one falls, their record follows when the fight ends. One the story left behind earlier is not here: send npc_state withParty false for them (for a prisoner, heldBy whoever holds them now) so no later fight fields them.",
  ]
    .filter(Boolean)
    .join(" ");
}

// The Sides entry of an ally: how she is played and how she is targeted.
export function allySidesEntry(ally: Named): string {
  return `${tagged(ally)} is an ALLY at the party's side of their own will, controlled by nobody: on their turn enemy_attack takes a foe's enemyId as targetCharacterId; a foe's enemy_attack takes ${ally.enemyId} as targetCharacterId, and the party's buffs reach them (cast_buff targetCharacterIds)`;
}

// Under the foes' count: who else is in the fight, and on which side.
export function alliesRosterLine(names: readonly string[]): string {
  return names.length ? `Beside the party in this fight: ${listed(names)}. Never count or play them as a foe.` : "";
}

// What end_turn's result adds for the allies the pass handed over.
export function alliesHandedLine(names: readonly string[]): string {
  return names.length
    ? ` ${listed(names)} ${names.length === 1 ? "fights" : "fight"} beside the party: play ${names.length === 1 ? "them" : "each"} against the foes with enemy_attack, or leave it and they strike on their own.`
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
