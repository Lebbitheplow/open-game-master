// The conditions the last spell rows lay (src/lib/srd/spell-mech-last-rows.ts),
// as rows of the one registry (src/lib/srd/condition-effects.ts spreads them
// in). SRD 5.1 as printed; the type is imported as a type only, so the two
// files do not load each other.

import type { ConditionEffectRow } from "@/lib/srd/condition-effects";

export const LAST_CONDITION_EFFECTS: ConditionEffectRow[] = [
  {
    id: "blink",
    match: ["blink"],
    summary: "Blink: at the end of each of their turns the server rolls a d20; on 11 or higher they vanish to the Ethereal Plane until the start of their next turn.",
  },
  {
    id: "blinked",
    match: ["blinked", "blinked away"],
    summary: "Blinked away: on the Ethereal Plane until the start of their next turn; nothing on the Material Plane can attack or target them.",
    untargetable: true,
    noAttacks: true,
  },
  {
    id: "ethereal",
    match: ["ethereal", "etherealness"],
    summary: "Etherealness: on the Border Ethereal; they cannot affect or be affected by creatures on the Material Plane (no attacks either way).",
    untargetable: true,
    noAttacks: true,
  },
  {
    id: "see_invisibility",
    match: ["see invisibility"],
    summary: "See Invisibility: they see invisible creatures as if they were visible.",
    seesInvisible: true,
  },
  {
    id: "comprehend_languages",
    match: ["comprehend languages"],
    summary: "Comprehend Languages: they understand any language they hear and read any they touch, but speak only their own.",
  },
  {
    id: "tongues",
    match: ["tongues"],
    summary: "Tongues: they understand any language they hear, and any creature that knows a language understands them.",
  },
  {
    id: "true_seeing",
    match: ["true seeing"],
    summary: "True Seeing: truesight 120 feet: they see invisible creatures and into magical darkness.",
    seesInvisible: true,
    truesightFeet: 120,
  },
  {
    id: "feebleminded",
    match: ["feebleminded", "feeblemind"],
    summary: "Feeblemind: Intelligence and Charisma are 1; the creature cannot cast spells, activate magic items, understand language or communicate.",
    noCasting: true,
  },
  {
    id: "mazed",
    match: ["mazed", "in a maze"],
    summary: "Maze: banished into a labyrinthine demiplane; it cannot be targeted, and its action buys an Intelligence check against DC 20 to escape (take_action escape).",
    untargetable: true,
    noAttacks: true,
    noCasting: true,
  },
  {
    id: "imprisoned",
    match: ["imprisoned"],
    summary: "Imprisonment: bound by the spell until it is dispelled; it takes no actions and cannot be targeted.",
    untargetable: true,
    noAction: true,
    noAttacks: true,
    noCasting: true,
  },
  {
    id: "imprisoned_chaining",
    match: ["imprisoned (chaining)"],
    summary: "Imprisonment (chaining): chains hold it where it stands; it cannot move or be moved by any means until the spell ends.",
    noMove: true,
  },
  {
    id: "imprisoned_slumber",
    match: ["imprisoned (slumber)"],
    summary: "Imprisonment (slumber): asleep, and it cannot be awoken until the spell ends.",
    noAction: true,
  },
  {
    id: "insane_contact",
    match: ["insane (contact other plane)"],
    summary: "Insane (Contact Other Plane): no actions, no understanding of speech or writing, only gibberish, until a long rest.",
    noAction: true,
    noAttacks: true,
    noCasting: true,
  },
  {
    id: "calmed",
    match: ["calmed", "calm emotions"],
    summary: "Calm Emotions: indifferent to the creatures it was hostile to; it makes no attacks, and the calm ends when it or its allies are harmed.",
    noAttacks: true,
  },
  {
    id: "fleeing",
    match: ["fleeing"],
    summary: "Fleeing (Fear, Command's flee): on its turns it takes the Dash action and runs from the caster (take_action dash with its enemyId, then move_token); it makes no attacks and casts no spells.",
    noAttacks: true,
    noCasting: true,
  },
  {
    // Command's Grovel (SRD 5.1): "The target falls prone and then ends its
    // turn." Prone is laid beside it; this holds the rest of that turn.
    id: "groveling",
    match: ["groveling"],
    summary: "Command (Grovel): it falls prone and ends its turn: no movement and no action on it.",
    noAction: true,
    noMove: true,
    speedMultiplier: 0,
  },
  {
    // Command's Approach (SRD 5.1): "The target moves toward you by the
    // shortest and most direct route, ending its turn if it moves within 5
    // feet of you." Its walks may not take it farther from the caster
    // (enemy-aggressive.ts), and a turn played for it walks it in.
    id: "approaching",
    match: ["approaching"],
    summary: "Command (Approach): on its turn it moves toward the caster by the most direct route, and its turn ends once it is within 5 feet of them.",
  },
  {
    // Turn Undead (SRD 5.1): it runs from the cleric, its action only a Dash,
    // an escape, or a Dodge when it is cornered, and it takes no reactions,
    // so it neither attacks nor makes an opportunity attack (issue #621:
    // nothing read the condition, and a turned zombie still struck).
    id: "turned",
    match: ["turned"],
    summary: "Turned: it runs as far from whoever turned it as it can and never willingly within 30 feet of them; its action is only a Dash, an escape, or a Dodge when cornered; no reactions. Any damage ends it.",
    noAttacks: true,
    noCasting: true,
    noReactions: true,
  },
  {
    id: "freedom_of_movement",
    match: ["freedom of movement"],
    summary: "Freedom of Movement: difficult terrain does not slow them, magic cannot reduce their speed, paralyze or restrain them, and 5 feet of movement frees them from a nonmagical grapple or restraint.",
    conditionImmunitiesMagic: ["paralyzed", "restrained"],
  },
  {
    id: "spider_climb",
    match: ["spider climb"],
    summary: "Spider Climb: a climbing speed equal to their walking speed; they climb walls and ceilings with their hands free.",
  },
  // A Potion of Climbing's hour (SRD 5.1: "a climbing speed equal to your
  // walking speed for 1 hour. During this time, you have advantage on
  // Strength (Athletics) checks you make to climb"), read by the board's
  // walk (zones-movers.ts moverSpellTraits).
  {
    id: "climbing_speed",
    match: ["climbing speed"],
    summary: "Climbing speed: they climb at their walking speed, no extra movement, and have advantage on Strength (Athletics) checks to climb.",
  },
  // A Potion of Water Breathing's hour (SRD 5.1: "You can breathe underwater
  // for 1 hour"), read by suffocation and drowning (mt-species-traits.ts
  // breathOf).
  {
    id: "water_breathing",
    match: ["water breathing"],
    summary: "Water breathing: they breathe underwater and do not drown.",
  },
  {
    id: "water_walk",
    match: ["water walk"],
    summary: "Water Walk: they walk across water and other liquid as if it were solid ground.",
  },
  {
    id: "jump_spell",
    match: ["jump (spell)", "jumping"],
    summary: "Jump: their jump distance is tripled.",
    jumpMultiplier: 3,
  },
  // SRD 5.1, Longer Casting Times: a spell of a minute or more takes the
  // caster's action on each turn of it (src/lib/dm/long-casting-logic.ts).
  {
    id: "casting",
    match: ["casting"],
    summary: "Casting a spell of a minute or more: their action on each of their turns goes on it, and their concentration holds it. If the concentration breaks, the spell fails and no slot is spent; when the rounds run out it takes effect as their turn starts.",
    holdsAction: true,
  },
  {
    id: "casting_complete",
    match: ["casting complete"],
    summary: "Their casting is complete: the spell is resolved now with its tool, which spends its slot and no action; unresolved by the end of their turn, it is lost and nothing is spent.",
  },
  {
    id: "wind_walk",
    match: ["wind walk"],
    summary: "Wind Walk: a cloud of mist with a flying speed of 300 feet and resistance to nonmagical weapon damage; the only actions are Dash or reverting (a minute).",
    resistances: ["bludgeoning", "piercing", "slashing"],
    nonmagicalOnly: true,
    noAttacks: true,
    noCasting: true,
    speedSet: 300,
  },
];
