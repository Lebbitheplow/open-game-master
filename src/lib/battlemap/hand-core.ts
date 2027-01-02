// The Hand's shared vocabulary: what a card is, what a turn is, and the
// gates that stop a card being played. Split from hand.ts only to keep each
// file readable; hand.ts re-exports everything a caller needs.
import type { SpellMech } from "@/lib/srd/spell-mech-types";
import type { SpellFacts } from "@/lib/srd/spell-facts";
import {
  spendAction,
  spendAttack,
  thirstingRefusal,
  type AttackSpendOptions,
  type TurnBudget,
} from "@/lib/dm/action-budget";
import { canAct, type ActKind, type ActingEncounter, type CannotActReason } from "@/lib/dm/can-act";
import { translate } from "@/lib/messages-logic";
import type { OrderEntry } from "@/lib/db/encounters";
import type { IconRef } from "@/lib/icons";
import type { CardGlyph } from "@/lib/battlemap/spell-glyph-logic";
import type { CharacterSheet } from "@/lib/schemas/sheet";
import { standingForReroll } from "@/lib/dm/save-reroll-logic";
import { conditionBlocksReactions } from "@/lib/srd/condition-effects";
import { combatRiders } from "@/lib/srd/feature-effects";
import type { HandGearAction, HandIntentExtras } from "@/lib/battlemap/hand-intent";
import type { HandArea } from "@/lib/battlemap/hand-area";
// A type alone: the catalogue's stat blocks stay on the server.
import type { SummonCatalogue } from "@/lib/srd/summon-spells";
import { pluralOf } from "@/lib/messages-logic";

// Use the sheet's canonical name even when a card only prints the option.
export function featureArtKey(name: string, poolId?: string): string {
  return poolId === "channel_divinity" ? `Channel Divinity: ${name}` : name;
}

// "legendary" and "lair" are the GM's monsters' Hand only: a legendary
// creature's action at the end of another creature's turn, and the lair's own
// on initiative count 20 (src/lib/battlemap/monster-hand.ts).
export type HandCost = "action" | "bonus" | "reaction" | "rider" | "free" | "legendary" | "lair";
export type HandCardType = "attack" | "rider" | "spell" | "control" | "mend" | "ward" | "feature" | "basic";
export type HandTarget = "enemy" | "ally" | "self" | "none";
export type BasicActionId =
  | "dodge" | "dash" | "disengage" | "help" | "hide" | "ready" | "grapple" | "shove" | "use-object" | "end-turn"
  | "search" | "escape" | "stand-up" | "stabilize" | "dismount" | "mount" | "wake" | "study" | "steady-aim";

// What the structured commit carries beside the sentence. An optional extra
// field on the action body: a server that does not know it drops it. The
// extras (hand-intent.ts) carry what the newer rules need: a reaction's
// feature, a ki variant, a bonus-action route, Ready's trigger, the attack
// options pc_attack resolves.
export type HandIntent = (
  | { card: "attack"; weapon: string; offHand?: boolean }
  | { card: "rider"; rider: string; slotLevel?: number }
  | { card: "spell"; spell: string; slotLevel: number | null }
  | { card: "feature"; resourceId: string }
  | { card: "basic"; action: BasicActionId }
  | { card: "reaction"; feature: string; spell?: string; slotLevel?: number | null; hit?: string; variant?: string }
  // A gear card (issue #424, hand-gear.ts): a shield, a weapon, a thing
  // dropped, picked up, handed over or drunk. `item` rides as the extra.
  | { card: "gear"; action: HandGearAction }
  // A monster's card in the DM's hand (src/lib/battlemap/monster-hand.ts):
  // one of its stat block's attacks, a save ability, or breaking off. Sent
  // to the console's invoke route, never to the actions route.
  // Dash, Disengage and Dodge are take_action with its enemyId (issue #621).
  // A legendary action names its option, and the attack or ability it buys
  // (attackName, ability); a lair action its option's number and save.
  | {
      card: "monster";
      enemyId: string;
      action: "attack" | "ability" | "flee" | "legendary" | "lair" | MonsterMove;
      attackName?: string;
      ability?: MonsterAbilityUse;
      legendary?: string;
      // A legendary option's way to play when it has several, what it is
      // aimed at, the square a move or a jump needs, the spells it may cast
      // (src/lib/dm/enemy-actions-view.ts PublicLegendaryRoute).
      use?: string;
      aim?: "one" | "many";
      rows?: boolean;
      pick?: "allies" | "anyone";
      most?: number;
      square?: { feet: number; optional: boolean };
      spells?: string[];
      lair?: MonsterLairUse;
    }
) &
  HandIntentExtras;

export type MonsterMove = "dash" | "disengage" | "dodge";

// The numbers an ability card carries to cast_at_player or aoe_damage, as
// the DM projection read them off the block (src/lib/dm/enemy-actions-view.ts).
// The server re-reads the block whatever is sent; these only fill the form.
export type MonsterAbilityUse = {
  name: string;
  save: string;
  dc: number;
  damage?: string;
  damageType?: string;
  halfOnSave?: boolean;
  condition?: string;
  rounds?: number;
};

// A lair option as lair_action takes it (its number among the fight's), and
// the save it forces as aoe_damage takes it (legendary-logic.ts lairSave).
export type MonsterLairUse = {
  number: number;
  save?: { dc: number; saveAbility: string; damage?: string; type?: string; halfOnSave?: boolean; condition?: string; rounds?: number };
};

export type HandCard = {
  id: string;
  type: HandCardType;
  name: string;
  // Canonical phrase name when the card itself already carries a read label.
  engineName?: string;

  cost: HandCost;
  range: string;
  // The headline line ("1d8+3 slashing", "heals 1d8+3", "WIS save DC 13").
  dice: string;
  // The roll line under it ("+5 to hit", "no roll", "on a hit").
  roll: string;
  rules: string;
  // Full hover text when the card face uses a shortened summary.
  description?: string;
  // Slot, uses or ammunition ("Slot 1 · 3/4"); "" when the card costs nothing.
  resource: string;
  // The condition applied, or "Concentration".
  condition: string;
  // A carried weapon's place on a sheet that says what it holds: in hand, or
  // packed away so the attack draws it with the turn's free object
  // interaction (src/lib/dm/gear-hands.ts). Absent on every other card.
  wield?: "in-hand" | "stowed";
  icon: IconRef;
  // A spell or ability card's glyph and the words beside it (issue 845,
  // spell-glyph-logic.ts): the primary effect, and the area or the
  // creatures it takes. The card face draws these in place of the icon.
  glyph?: CardGlyph;
  targetWords?: string;
  target: HandTarget;
  toHit: number | null;
  // Dice the attack roll adds beside its bonus ("+1d4" while blessed), and
  // the advantage a held condition gives it (True Strike), as the roll is
  // made (hand-attack-lines.ts attackRollLine). Absent when none.
  toHitDice?: string;
  rollAdvantage?: Array<"advantage" | "disadvantage">;
  // A ranged or thrown attack's reach in feet: its melee reach (0 for a
  // ranged weapon), its normal and its long range. The preview reads the
  // board's distance against them (hand-attack-lines.ts attackReach).
  shot?: { reachFt: number; normalFt: number; longFt: number; thrown: boolean };
  // A dice expression the preview can average; null when nothing is rolled.
  damage: string | null;
  // A melee weapon thrown past its reach: what that ranged attack rolls,
  // without Rage or a melee hit's riders. Absent when it is the same.
  thrownDamage?: string;
  damageType: string;
  // The second type of a spell that deals two at once (Ice Storm's cold).
  secondType?: string;
  heals: boolean;
  save: { ability: string; dc: number } | null;
  melee: boolean;
  // Why the card cannot be played right now; null when it can.
  disabled: string | null;
  // The reason is that something ran out, so the card dims rather than greys.
  spent: boolean;
  // The sentence needs finishing by hand (a Ready trigger, a Lay on Hands
  // amount), so the card fills the composer instead of sending.
  compose: boolean;
  // What a composed spend is counted in ("ki" for Touch of the Long Death);
  // hit points when absent (Lay on Hands).
  unit?: string;
  intent: HandIntent;
  // An ally card the holder cannot aim at themselves (Blessing of the
  // Trickster's "other than yourself"): the aim bar leaves out their chip.
  othersOnly?: boolean;
  // A card for an ally that a creature of the other side may be picked for
  // too, which then saves (Polymorph, Enlarge/Reduce): the save it makes and
  // the choice the card starts on, both shown once it is aimed at one
  // (hand-odds.ts aimedCard). `effect` is what that choice does, which the
  // preview shows in place of the other's while it is the one picked.
  eitherSide?: { save: NonNullable<HandCard["save"]>; choice: string | null; effect?: string };
  // An ally card whose engine takes the dead, never the living (Revivify,
  // Hand of Ultimate Mercy: src/lib/srd/dead-targets.ts): the aim bar offers
  // the dead allies' chips and no others.
  takesTheDead?: boolean;
  // A card that takes "a creature you can see" (its spend's sight flag, the
  // one use_resource gates on): the aim bar leaves out the chip of a creature
  // the board says the holder cannot see, or, for "seesHolder", one that
  // cannot see the holder (hand-play.ts aimUnseen).
  sight?: true | "seesHolder";
  // A card that reaches only a creature holding this condition (Alter
  // Memories' "charmed"): the aim bar leaves out the chips of the others
  // (hand-play.ts aimLacks).
  aimHolds?: string;
  // The only creatures the card reaches, by id, when the turn's own record
  // names them (the creature an unarmed strike just hit): the aim bar offers
  // these and no others.
  aimAmong?: string[];
  // A feature that moves another creature, played on a live board: those it
  // reaches now (characters, and allies on a stat block), and what the card
  // must carry before it goes (hand-paid-move.ts). The aim bar offers these
  // and no others.
  // `when`: the one option of the card's pick the move belongs to; with
  // another option picked the card goes as it always did.
  moves?: { needs: "both" | "square" | "either"; among: string[]; when?: string };
  // The class options this attack may carry, each already judged by the
  // engine's checkAttackOptions (Reckless Attack, Stunning Strike, knock out).
  options?: HandAttackOption[];
  // The card needs a line from the player before it can go: Ready's trigger.
  asks?: "trigger";
  // A reaction card's reason to be offered now ("Goblin 2's scimitar hit
  // you for 7").
  prompt?: string;
  // One pick the card needs beside its target: a spell's form (Command's
  // word, Bestow Curse's curse, Heat Metal on worn armor), the condition a
  // restoration ends, the spell a Ready holds. Sent under the tool
  // argument's own name (hand-intent.ts).
  choice?: HandChoice;
  // A summoning spell that calls more than one creature at this slot
  // (issue 685, hand-summon.ts): its choice is the creature, and this says
  // how many of each the casting may bring.
  summon?: HandSummon;
  // The card is the turn's object interaction (hand-gear.ts): a draw, a
  // stow, a pick-up, a hand-over.
  interaction?: boolean;
  // An attack that is the whole action, not a swing of the Attack action
  // (Flame Blade, hand-granted.ts): afterCommit spends the action for it.
  wholeAction?: boolean;
  // A spell cast through a weapon (Booming Blade, src/lib/srd/weapon-spell.ts):
  // the kind of weapon, the spell's dice on a hit at the caster's level, and
  // its range. deriveHand gives the card the swing of the weapon pc_attack
  // casts it through (hand-weapon-spell.ts). Absent on every other card.
  castThrough?: { reach: "melee" | "ranged"; extra: { dice: string; type: string } | null; range: { kind: string; feet?: number; areaFeet?: number } | null };
  // A card that is a weapon attack though it is played as a spell (a
  // workshop action's strike, src/lib/srd/feature-actions.ts actionStrike):
  // the riders a swing takes ride it (Divine Smite), sent with its call.
  ridden?: boolean;
  // A cantrip that is one attack of the Attack action (the Bladesinger's
  // Extra Attack, src/lib/dm/ar-ws-cantrip-attack.ts): afterCommit counts it
  // as the engine does.
  attackCantrip?: boolean;
  // The magic item a spell card casts from: Items shows a section per item with
  // what it has left (hand-groups.ts), as Spells shows one per level with its slots.
  fromItem?: { key: string; label: string; note: string };
  // A spell that leaves an area on the battle map: the square it is laid on
  // is picked on the board (src/lib/battlemap/hand-area.ts) and sent as the
  // tool's atX/atY/towardX/towardY.
  area?: HandArea;
  // A casting that can be shared out among several creatures (issue 570):
  // how many it holds at this slot and level, what one of them is called,
  // and whether one creature may take several (darts, rays, beams) or each
  // is taken once (Bless, Hold Person). Absent for a casting that holds one.
  shares?: HandShares;
  // A spell card's own level (0 for a cantrip) and whether it is held by
  // concentration: the Spells group's sections and its Concentration filter
  // (hand-groups.ts, issue 528).
  level?: number;
  concentration?: boolean;
  // The counter the card spends from, by resource id (ki, superiority dice,
  // a Channel Divinity use): cards that share one gather under one card.
  pool?: string;
  // Another of the player's characters takes this card: a reaction offered
  // to a hero who is not the one acting (hand-react.ts offTurnReactionCards).
  // Absent, the card is the acting character's.
  actor?: { id: string; name: string };
  // The hit a reaction card answers (hand-react.ts): the character hit, the
  // hit's id when the host gives one, and who made it. Its aim is fixed by
  // it (reactionAim), not picked.
  // `andLater`: it covers every hit after that one too (Shield's +5).
  answers?: { characterId: string; hitId?: string; attackerId: string | null; attacker: string; andLater?: true };
  // A reaction whose creature the player picks, from those this near the holder
  // other than the attacker (Misdirection): no aim is fixed by the hit
  // (reactionPicks).
  pickWithin?: number;
  // The very creatures a redirect may turn the blow onto, as the server reads
  // the board (PublicLastHit.turnsOnto): the player picks one of these. Absent
  // from an older host, and when the board leaves nothing to pick.
  pickOf?: string[];
  // A reaction aimed at any enemy this near the holder, the attacker too (a
  // caught missile thrown back): the player's pick, not the hit's attacker.
  pickAny?: number;
};

// `min`: how many the card must name before it can go (Infectious Fury's
// cursed creature and the one it attacks); absent, the aim alone will do.
// `attacks`: the second creature is the one the aimed creature is made to
// attack, not one more taken by the same effect, and the aim bar asks it so.
export type HandShares = { count: number; unit: "dart" | "ray" | "beam" | "strike" | "creature"; stack: boolean; min?: number; attacks?: boolean };

// "Each creature of your choice" within an area feature's reach: the player
// aims at one and adds the others (Order's Demand, Champion Challenge,
// Conquering Presence, Dreadful Aspect). The engine refuses any outside the reach. Twelve is the most a
// card's intent carries (hand-intent.ts shares).
export const CHOSEN_CREATURES: HandShares = { count: 12, unit: "creature", stack: false };

// Each creature a summoning card's choice offers: the numbers it may come
// in from the card's slot, fewest first (the last is the most, what the
// engine brings when no number is picked), and the challenge rating it is
// listed under when the spell calls by rating ("CR 1/4").
export type HandSummon = {
  // `kind`: the one of the kinds below the form already is (an imp, a fiend).
  forms: Record<string, { counts: number[]; group?: string; kind?: string }>;
  // The kinds the creature may be instead of its own (Find Steed's
  // celestial, fey or fiend); with none picked, the form's own, else the first.
  kinds?: Array<{ value: string; label: string }>;
  // A spell whose targets each take their own form (Animate Dead, Animate
  // Objects): the budget the forms share at this slot, and each one's cost.
  mix?: { budget: number; cost: Record<string, number> };
};

export type HandChoice = {
  arg: "condition" | "variant" | "readySpell" | "item" | "mount";
  label: string;
  // `note` is the option's longer words, shown on hover or focus; `detail`
  // a few words the chip itself shows, for what a finger on a phone must see
  // before it picks (what a loaf or a potion heals).
  options: Array<{ value: string; label: string; engineLabel?: string; note?: string; detail?: string }>;
  // What is sent when the player picks none (the first option otherwise).
  fallback?: string;
  // A readied spell's slot level, by spell name (take_action's `level`).
  levels?: Record<string, number>;
};

// The toggles an attack card carries. Open Hand Technique is one choice of
// three, so its ids carry the rider after a colon and share a group.
export type HandAttackOptionId =
  | "reckless"
  | "stunningStrike"
  | "nonlethal"
  | "useInspiration"
  | "strokeOfLuck"
  | "hurlThroughHell"
  | "rapidStrike"
  // The feats' choices on a swing (hand-feats.ts): the accuracy-for-damage
  // trade, a luck point, a ranged crit that stuns.
  | "powerAttack"
  | "luck"
  | "stunShot"
  | "openHand:prone"
  | "openHand:push"
  | "openHand:no reactions";

export type HandAttackOption = {
  id: HandAttackOptionId;
  label: string;
  // What choosing it does, for the toggle's tooltip.
  note: string;
  // The engine's refusal when it cannot ride this swing now.
  disabled: string | null;
  // Options of one group exclude each other (Open Hand's three riders).
  group?: "openHand";
  // Open only on a swing with advantage (Rapid Strike): shut as dealt, and
  // judged again against the creature aimed at (hand-odds.ts aimedCard).
  needsAdvantage?: true;
  // What choosing it does to the roll, for the preview's odds (the power
  // attack's -5/+10, or Powerful Attacker's disadvantage for +10).
  trade?: { toHit: number; damage: number; disadvantage?: boolean };
};

// The turn so far, read from the engine's TurnBudget
// (src/lib/dm/action-budget.ts) through the encounter's public projection
// (hand-table.ts turnFromEncounter). The Hand keeps no ledger of its own: a
// card sent is spent when the engine says so.
export type HandTurn = {
  myTurn: boolean;
  // Whose turn it is when it is not mine, for the tooltip.
  currentName?: string;
  actionUsed: boolean;
  bonusUsed: boolean;
  reactionUsed: boolean;
  attacksMade: number;
  // The engine's count of the Attack action's swings this turn, once its
  // budget exists: what the sheet alone cannot say (a pact weapon's Thirsting
  // Blade, a beast form's Multiattack, Dread Ambusher's first-round swing, an
  // attack a feature added). Absent before the turn spent anything.
  attacksAllowed?: number;
  extraActions?: number;
  // Action Surge's additional action, not yet spent.
  grantedActions?: number;
  // The engine budget's once-per-turn marks (Martial Arts' strike open, a
  // levelled or bonus-action spell cast, Sneak Attack spent).
  marks?: string[];
  // Flurry of Blows strikes bought and not made.
  flurryStrikes?: number;
  // Slow: an action or a bonus action, one attack, no reaction.
  slowed?: boolean;
  // Strife: an action or a bonus action, attacks and reactions untouched.
  either?: boolean;
  // This turn's action went on an attack-roll spell, so Extra Attack is gone.
  castThisAction?: boolean;
  // What the Attack action was made with, for the off-hand swing (issue
  // 210). Absent from a server too old to send them.
  lightMeleeAttack?: boolean;
  oneHandMeleeAttack?: boolean;
  // The turn's free object interaction is spent (issue #424).
  interactionUsed?: boolean;
  // A Dash was taken this turn: what opens Charger's bonus attack and shove.
  dashed?: boolean;
  // The engine's reading of the fight, so the gates ask canAct itself.
  table?: HandTable | null;
  // Whether a save this character failed is open on the record
  // (PublicEncounter.lastSaves): never out of a fight, where nothing is
  // recorded. Undefined from a caller that does not read the record.
  failedSave?: boolean;
  // A creature of the fight carries a Quivering Palm's vibrations: the card
  // that ends them is dealt while one does.
  vibrating?: boolean;
};

// What canAct needs to know about the fight, off the public encounter.
export type HandTable = {
  round: number;
  orderReady: boolean;
  // The combatant the pointer rests on; `id` is empty unless a character.
  acting: { id: string; name: string } | null;
  surprised: { acting: string[]; reacting: string[] };
};

export const FRESH_TURN: HandTurn = {
  myTurn: true,
  actionUsed: false,
  bonusUsed: false,
  reactionUsed: false,
  attacksMade: 0,
};

// The translator idiom the Hand's builders share: a caller with a locale
// passes its t, everyone else reads the English line (see the top of
// hand.ts, which carries its own copy for its own file).
type T = (key: string, vars?: Record<string, string | number>) => string;
const enT: T = (key, vars) => translate("en", key, vars);

// What the content pack says about a spell. Fetched by the component; the
// authored rows cover a table without the pack.
export type SpellFact = {
  level: number;
  school: string;
  castingTime: string;
  range: string;
  desc: string;
  higherLevel: string;
  concentration: boolean;
  // A table's workshop spell: its own block (which the cast tools read before
  // any published row), the published spell it runs as (its area, its
  // melee touch), and its casting facts (its material and price), so its
  // card says what the server will do.
  mech?: SpellMech;
  runsAs?: string;
  facts?: SpellFacts;
  // The engine plays this spell from mechanics it read from the text that
  // nobody checked (src/lib/content/reading-logic.ts): its card says so.
  bestEffort?: boolean;
};

export type HandOptions = {
  spells?: Record<string, SpellFact>;
  // The creatures each summoning spell on the sheet can call, by the
  // spell's name as the sheet holds it (textKey), read from the server's
  // own catalogue (GET /api/campaigns/[id]/summons, issue 685). Absent on a
  // host that has none, whose summon cards ask nothing as before.
  summons?: Record<string, SummonCatalogue>;
  // The table's ammunition variant rule. Undefined = unknown: the count is
  // shown but an empty quiver only warns.
  trackAmmo?: boolean;
  // What the gear cards need beyond the sheet (hand-gear.ts).
  gear?: HandGearContext;
  // Whether an instant blast's card is laid on the battle map (issue 570):
  // false for a host too old to catch the creatures in it, whose blasts are
  // aimed at one enemy as before. Absent means it is.
  blasts?: boolean;
  // Whether the spells items cast are dealt as cards (hand-items.ts): false
  // for a host too old to resolve them (src/lib/capabilities.ts
  // handItemCasts). Absent means they are.
  items?: boolean;
  // Whether a weapon's card offers the magic ammunition it can fire
  // (hand-ammo.ts): false for a host that does not read the pick
  // (src/lib/capabilities.ts magicAmmo). Absent means it does.
  magicAmmo?: boolean;
  // Whether the host strikes with the Flurry of Blows card itself, both
  // strikes at the creature it names (capabilities.ts flurryAims). Absent
  // means it does; an older host only spends the ki.
  flurryAims?: boolean;
  // Whether a Flame Tongue is lit by its command word (hand-gear.ts): false
  // for a host whose blade always burns (src/lib/capabilities.ts
  // kindledWeapons). Absent means it is.
  kindles?: boolean;
  // Whether a rogue's Steady Aim is dealt: false for a host that does not
  // resolve it (src/lib/capabilities.ts steadyAim). Absent means it is.
  steadyAim?: boolean;
  // What the board says of the character's own square (PlayerMapView.self).
  board?: HandBoardFacts;
};

// The engine's own verdicts on the square a character stands on, sent by
// the board view for the viewer's own token (src/lib/battlemap/view.ts):
// take_action's refusal of a Hide there (hide-traits.ts hideRefusal), and
// the Silence it stands in, by who cast it ("" for nobody named;
// zone-rules.ts silenceAround). Absent off the map and from an older host,
// whose cards are dealt as before.
// `bright`: the square is in bright light, said as the refusal's opening
// (one-with-shadows.ts brightSquare), where a feature of dim light or darkness
// is refused (Steps of Night, One with Shadows, Shadow Step, Cloak of Shadows).
// `attackAura`: what an ally's aura adds to this character's attack rolls
// where they stand (src/lib/dm/genre-b-auras.ts genreBAuraAttack: Warlord of
// the Wastes), which pc_attack adds and the attack cards print.
// `walled`: the creatures within 5 feet a wall stands between, by id
// (attack-spatial.ts wallsBeside): take_action refuses to shake one awake
// through it, so the Wake card is not dealt for them.
// `alone`: the character's spends that take the allies they can see and find
// none in reach (allies-in-reach.ts alliesSeen: Mantle of Inspiration), which
// use_resource refuses, so their cards are shut.
// `moved`: the character has walked this turn, which shuts Steady Aim
// (src/lib/dm/steady-aim.ts). Sent only to a character who holds it.
// `markMoves`: the spells (Hunter's Mark, Hex) whose marked creature has fallen,
// by text key: their card moves the mark for a bonus action and no slot
// (src/lib/dm/mark-move.ts).
// `moves`: for each of the character's features that move another creature
// (src/lib/srd/paid-move-rows.ts, by its key), the characters on the board it
// reaches now (willing-move.ts movableNow). Present only while the character
// stands on a live board: the card then picks the creature and the square
// (hand-paid-move.ts).
export type HandBoardFacts = { hide?: string; silence?: { by: string }; bright?: string; attackAura?: { bonus: number; features: string[] }; walled?: string[]; alone?: string[]; moved?: boolean; markMoves?: string[]; moves?: Record<string, string[]> };

// The board and the party as the gear cards read them: what lies on the
// ground near this character (the board view's drops), the mount they ride,
// how many allies could take something handed over, and who is dying.
export type HandGearContext = {
  drops?: Array<{ id: string; name: string; reach: boolean }>;
  mount?: string | null;
  // The creatures this character could get onto now (hand-mount-logic.ts
  // mountableSteeds): the Mount card. Absent from a host whose actions
  // route does not know the card (capabilities.ts mountCard).
  steeds?: Array<{ name: string }>;
  allies?: number;
  dying?: Array<{ id: string; name: string }>;
  // Allies held by Sleep or Hypnotic Pattern (shake-awake-logic.ts), with
  // their feet from this character where the board measures them: the Wake
  // card. Absent from a host that does not resolve it (capabilities.ts
  // shakeAwake).
  sleepers?: Array<{ id: string; name: string; feet?: number }>;
  // The enemy in sight is a group the party has not read for a leader
  // (encounter-view.ts leaderUnread): the Study card. The server says so
  // whether or not there is a leader to find, and a host that does not
  // resolve the study never says it, so the card needs no capability.
  unreadFoes?: boolean;
};

// The fan's seats, End turn's included (src/lib/battlemap/hand-layout.ts).
export { HAND_FAN_CAP } from "@/lib/battlemap/hand-layout";


export function signed(value: number): string {
  return value >= 0 ? `+${value}` : `${value}`;
}

export function addFlat(expression: string, bonus: number): string {
  if (!bonus) return expression;
  return `${expression}${bonus > 0 ? "+" : "-"}${Math.abs(bonus)}`;
}

export function feet(range: string, t: T = enT): string {
  const match = /^(\d+)\s*(feet|foot|ft)/i.exec(range.trim());
  if (match) return t("{feet} ft", { feet: match[1] });
  return range.trim() ? range.trim().replace(/^./, (c) => c.toUpperCase()) : "";
}

export function primaryClass(sheet: CharacterSheet): string {
  return (sheet.classes[0]?.id ?? sheet.class).toLowerCase();
}

// ---- what stops a card ----

export type Gate = { reason: string; spent: boolean } | null;

// A reroll of a save the holder failed (Indomitable, Diamond Soul, Fanatical
// Focus): shut while no failed save of theirs is on record, as the engine
// refuses it then ("has no failed saving throw to reroll"). Out of a fight
// nothing is recorded, so the card is shut there too. SRD 5.1
// fighter, Indomitable: "you can reroll a saving throw that you fail."
export function failedSaveGate(name: string, turn: Pick<HandTurn, "failedSave">, t: T = enT): Gate {
  return turn.failedSave === false ? { reason: t("{name} rerolls a saving throw you have just failed, and there is none on record.", { name }), spent: false } : null;
}

// The fight as canAct reads it, built from the public projection. The order
// is reduced to the one entry canAct looks at (the pointer's), and the
// surprise list is the server's own answer for this kind of act, so the
// verdict is the one the server will give.
export function actingEncounter(turn: HandTurn, kind: ActKind): ActingEncounter | null {
  const table = turn.table;
  if (!table) {
    // No projection (a test, an older server): the floor's word decides.
    if (turn.myTurn) return null;
    return {
      orderReady: true,
      round: 2,
      turnIndex: 0,
      surprisedIds: [],
      order: [{ kind: "npc", npcId: "", name: turn.currentName ?? "someone else", initiative: 0 }],
    };
  }
  const current: OrderEntry[] = table.acting
    ? [
        table.acting.id
          ? { kind: "pc", characterId: table.acting.id, userId: "", name: table.acting.name, initiative: 0 }
          : { kind: "npc", npcId: "", name: table.acting.name, initiative: 0 },
      ]
    : [];
  return {
    orderReady: table.orderReady,
    round: table.round,
    turnIndex: 0,
    order: current,
    surprisedIds: kind === "reaction" ? table.surprised.reacting : table.surprised.acting,
  };
}

// Whether this character may act at all right now, in the engine's words
// (src/lib/dm/can-act.ts): dead, at 0 HP, incapacitated, surprised, the
// order not rolled, or somebody else's turn. A reaction is asked as one, so
// it is open on anyone's turn.
export function standingGate(sheet: CharacterSheet, turn: HandTurn, kind: ActKind = "action", t: T = enT): Gate {
  const verdict = canAct({ sheet, encounter: actingEncounter(turn, kind), kind });
  return verdict.ok ? null : { reason: standingReason(sheet, turn, kind, verdict, t), spent: false };
}

// The same for a reroll of a save they failed (src/lib/dm/save-reroll-logic.ts):
// open on anyone's turn, and to a hero the failure paralyzed.
export function rerollGate(sheet: CharacterSheet, turn: HandTurn, t: T = enT): Gate {
  return standingGate(standingForReroll(sheet), { ...turn, myTurn: true, table: null }, "free", t);
}

// canAct's own words for each kind of act (src/lib/dm/can-act.ts
// KIND_WORDS, mirrored here so its sentences can be matched exactly). If
// that table drifts, the match misses and the refusal falls back to the
// engine's English rather than mistranslating.
const KIND_WORDS: Record<ActKind, string> = {
  action: "take an action",
  bonus: "take a bonus action",
  reaction: "take a reaction",
  attack: "attack",
  cast: "cast a spell",
  move: "move",
  free: "act",
};

const KIND_KEY: Record<ActKind, string> = {
  action: "take an action",
  bonus: "take a bonus action",
  reaction: "take a reaction",
  attack: "attack",
  cast: "cast a spell",
  move: "move",
  free: "act",
};

// canAct's refusal in the reader's words. The sentences are matched exactly
// and carried into the keys, so the card says what the server will say and
// says it in the table's language. Each mapping, refusal → key:
//   dead                           → table.hand.gate.dead
//   down (0 HP)                    → table.hand.gate.down
//   incapacitated, by a condition  → table.hand.gate.stopped
//   incapacitated, by a spell's hold → table.hand.gate.spellHeld
//   surprised, a reaction          → table.hand.gate.surprisedReaction
//   surprised, the first round     → table.hand.gate.surprised
//   no_initiative                  → table.hand.gate.noInitiative
//   not_your_turn                  → table.hand.gate.notYourTurn
// A sentence the mirror has drifted from keeps the engine's English.
function standingReason(sheet: CharacterSheet, turn: HandTurn, kind: ActKind, verdict: { reason: CannotActReason; error: string }, t: T): string {
  const what = t(KIND_KEY[kind]);
  const name = sheet.name;
  switch (verdict.reason) {
    case "dead":
      if (verdict.error === `${name} is dead and cannot ${KIND_WORDS[kind]}. Only magic that raises the dead brings them back.`) {
        return t("{name} is dead and cannot {what}. Only magic that raises the dead brings them back.", { name, what });
      }
      break;
    case "down":
      if (verdict.error === `${name} is at 0 HP and cannot ${KIND_WORDS[kind]}. They act again once they are healed above 0.`) {
        return t("{name} is at 0 HP and cannot {what}. They act again once they are healed above 0.", { name, what });
      }
      break;
    case "incapacitated": {
      const prefix = `${name} is `;
      const stoppedTail = ` and cannot ${KIND_WORDS[kind]} until the condition ends.`;
      if (verdict.error.startsWith(prefix) && verdict.error.endsWith(stoppedTail)) {
        const condition = verdict.error.slice(prefix.length, verdict.error.length - stoppedTail.length);
        if (condition) {
          return t("{name} is {condition} and cannot {what} until the condition ends.", { name, condition, what });
        }
      }
      const heldTail = ` and cannot ${KIND_WORDS[kind]} while it lasts.`;
      if (verdict.error.startsWith(prefix) && verdict.error.endsWith(heldTail)) {
        const held = verdict.error.slice(prefix.length, verdict.error.length - heldTail.length);
        if (held) {
          return t("{name} is {held} and cannot {what} while it lasts.", { name, held, what });
        }
      }
      break;
    }
    case "surprised":
      if (verdict.error === `${name} is surprised and has no reaction until their first turn has passed.`) {
        return t("{name} is surprised and has no reaction until their first turn has passed.", { name });
      }
      if (verdict.error === `${name} is surprised and cannot ${KIND_WORDS[kind]} in the first round. They act from round 2.`) {
        return t("{name} is surprised and cannot {what} in the first round. They act from round 2.", { name, what });
      }
      break;
    case "no_initiative":
      if (verdict.error === `Initiative is still being rolled, so ${name} cannot ${KIND_WORDS[kind]} yet. Roll initiative for every character first.`) {
        return t("Initiative is still being rolled, so {name} cannot {what} yet. Roll initiative for every character first.", { name, what });
      }
      break;
    case "not_your_turn": {
      const acting = actingEncounter(turn, kind)?.order[0]?.name;
      const who = acting ?? "someone else";
      if (verdict.error === `It is ${who}'s turn, not ${name}'s. Off their own turn a character can only use their reaction. What they declared waits for their turn.`) {
        if (who === "the enemy") {
          return t("It is the enemy's turn, not {name}'s. Off their own turn a character can only use their reaction. What they declared waits for their turn.", { name });
        }
        return t("It is {who}'s turn, not {name}'s. Off their own turn a character can only use their reaction. What they declared waits for their turn.", { who: acting ? acting : t("someone else"), name });
      }
      break;
    }
  }
  return verdict.error;
}

// A hand that is only waiting: the one thing in this character's way is
// that it is somebody else's turn, or that initiative is still being
// rolled. Nothing about the cards is wrong, so they are still worth reading
// (issue 96). `note` is the engine's sentence for it; `sentences` are every
// wording of it a card may carry (canAct names the act: "cannot attack yet",
// "cannot cast a spell yet"), which is how the hand tells a card held by the
// wait from one held by something of its own. Null on the character's own
// turn, and when something worse stops them first (down, stunned, surprised).
const WAITING: ReadonlySet<string> = new Set(["not_your_turn", "no_initiative"]);
const ACT_KINDS: ActKind[] = ["action", "attack", "bonus", "move", "free", "cast"];

export function waitingHand(sheet: CharacterSheet, turn: HandTurn, t: T = enT): { note: string; sentences: Set<string> } | null {
  let note = "";
  const sentences = new Set<string>();
  for (const kind of ACT_KINDS) {
    const verdict = canAct({ sheet, encounter: actingEncounter(turn, kind), kind });
    if (verdict.ok) {
      continue;
    }
    if (!WAITING.has(verdict.reason)) {
      return null;
    }
    // The same mapping the cards' own gates read through (standingReason), so
    // the sentences match the disabled reasons card by card.
    const reason = standingReason(sheet, turn, kind, verdict, t);
    note ||= reason;
    sentences.add(reason);
  }
  return sentences.size ? { note, sentences } : null;
}

// handsRuling's refusal (src/lib/dm/attack-rules.ts) as the Hand asks it —
// a two-handed weapon beside a shield, never a lance on foot — matched
// exactly and carried into the reader's words. Mapping: the needs-both-hands
// refusal → table.hand.gate.needsBothHands. Any other wording keeps the
// engine's English.
export function handsRulingReason(error: string, weapon: string, who: string, shieldName: string | null, t: T): string {
  if (
    shieldName &&
    error ===
      `${weapon} needs both hands, and ${who} has ${shieldName} on one arm. They put the shield away first (unequip it on the sheet) or attack with a one-handed weapon.`
  ) {
    return t("{weapon} needs both hands, and {name} has {shield} on one arm. They put the shield away first (unequip it on the sheet) or attack with a one-handed weapon.", { weapon, name: who, shield: shieldName });
  }
  return error;
}

// offHandProblem's refusals (src/lib/dm/attack-rules.ts), matched exactly
// and carried into the reader's words; a sentence the mapping has not met
// keeps the engine's English. Each mapping, refusal → key:
//   not one-handed (Dual Wielder)      → table.hand.attack.offhandNotOneHanded
//   not a light weapon                 → table.hand.attack.offhandNotLight
//   a shield in the other hand         → table.hand.attack.offhandShield
//   no second weapon in the pack       → table.hand.attack.offhandCarries
//   not their turn                     → table.hand.attack.offhandNotYourTurn
//   no Attack action yet               → table.hand.attack.offhandAfterAttack
//   earned by a light swing            → table.hand.attack.offhandEarned
// The noun phrases live under table.hand.attack.offhand.word.*; the rest of
// the sentence keys around them.
export function offHandProblemReason(error: string, weapon: string, who: string, shieldName: string | null, dualWielder: boolean, t: T): string {
  const word = {
    weapon: t("weapon", { context: "table.hand.attack.offhand.word.weapon" }),
    light: t("light weapon"),
    oneHanded: t("one-handed melee weapon"),
    lightMelee: t("light melee weapon"),
    oneHandHeld: t("a melee weapon held in one hand"),
    earnedLight: t("a light melee weapon"),
  };
  if (dualWielder && error === `The off-hand attack of two-weapon fighting is made with a melee weapon held in one hand, and ${weapon} is not one. Dual Wielder lifts the need for a light weapon, not for a one-handed one.`) {
    return t("The off-hand attack of two-weapon fighting is made with a melee weapon held in one hand, and {weapon} is not one. Dual Wielder lifts the need for a light weapon, not for a one-handed one.", { weapon });
  }
  if (error === `The off-hand attack of two-weapon fighting is made with a light melee weapon, and ${weapon} is not one. ${who} can make it with a dagger, shortsword, handaxe or another light weapon.`) {
    return t("The off-hand attack of two-weapon fighting is made with a light melee weapon, and {weapon} is not one. {name} can make it with a dagger, shortsword, handaxe or another light weapon.", { weapon, name: who });
  }
  if (shieldName && error === `${who} has ${shieldName} in their other hand, so there is no second weapon to strike with. Two-weapon fighting needs a ${dualWielder ? "weapon" : "light weapon"} in each hand.`) {
    return t("{name} has {shield} in their other hand, so there is no second weapon to strike with. Two-weapon fighting needs a {word} in each hand.", { name: who, shield: shieldName, word: dualWielder ? word.weapon : word.light });
  }
  if (error === (dualWielder
    ? `Two-weapon fighting needs a one-handed melee weapon in each hand, and ${who} carries only one.`
    : `Two-weapon fighting needs a light melee weapon in each hand, and ${who} carries only one.`)) {
    return t("Two-weapon fighting needs a {word} in each hand, and {name} carries only one.", { word: dualWielder ? word.oneHanded : word.lightMelee, name: who });
  }
  if (error === `The off-hand attack is a bonus action on ${who}'s own turn; it is not their turn. What they declared waits for their turn.`) {
    return t("The off-hand attack is a bonus action on {name}'s own turn; it is not their turn. What they declared waits for their turn.", { name: who });
  }
  if (error === `The off-hand attack follows the Attack action: ${who} attacks with the weapon in their main hand first, then makes the off-hand attack as a bonus action.`) {
    return t("The off-hand attack follows the Attack action: {name} attacks with the weapon in their main hand first, then makes the off-hand attack as a bonus action.", { name: who });
  }
  if (error === (dualWielder
    ? `The off-hand attack is earned by attacking with a melee weapon held in one hand, and ${who}'s Attack action this turn was made with something else.`
    : `The off-hand attack is earned by attacking with a light melee weapon, and ${who}'s Attack action this turn was made with something else.`)) {
    return t("The off-hand attack is earned by attacking with {word}, and {name}'s Attack action this turn was made with something else.", { word: dualWielder ? word.oneHandHeld : word.earnedLight, name: who });
  }
  return error;
}

// The turn as the engine's own TurnBudget, so a cost is judged by the same
// spend functions pc_attack, take_action and the cast guard call, and a
// refusal reads in their words.
export function budgetOf(turn: HandTurn, sheet: Pick<CharacterSheet, "id">, allowed = 1): TurnBudget {
  return {
    ownerId: sheet.id,
    round: turn.table?.round ?? 1,
    actionUsed: turn.actionUsed,
    bonusUsed: turn.bonusUsed,
    reactionUsed: turn.reactionUsed,
    attacksMade: turn.attacksMade,
    attacksAllowed: Math.max(1, allowed),
    oncePerTurn: turn.marks ?? [],
    dashed: Boolean(turn.dashed),
    disengaged: false,
    ...(turn.extraActions ? { extraActions: turn.extraActions } : {}),
    ...(turn.grantedActions ? { grantedActions: turn.grantedActions } : {}),
    ...(turn.flurryStrikes ? { flurryStrikes: turn.flurryStrikes } : {}),
    ...(turn.slowed ? { slowed: true } : {}),
    ...(turn.either ? { either: true } : {}),
    ...(turn.castThisAction ? { castThisAction: true } : {}),
    ...(turn.lightMeleeAttack ? { lightMeleeAttack: true } : {}),
    ...(turn.oneHandMeleeAttack ? { oneHandMeleeAttack: true } : {}),
    ...(turn.interactionUsed ? { interaction: { what: "an object", weapons: 2 } } : {}),
  };
}

// spendAction's refusals (src/lib/dm/action-budget.ts), matched exactly and// carried into the reader's words; a sentence the mapping has not met keeps
// the engine's English. Each mapping, refusal → key:
//   the action gone (with the Haste tail when it applies) → table.hand.gate.actionSpent
//   the bonus action gone → table.hand.gate.bonusSpent
//   the reaction gone     → table.hand.gate.reactionSpent
//   slowed, both halves spent → table.hand.gate.slowedBoth
function spendActionReason(budget: TurnBudget, kind: "action" | "bonus" | "reaction", what: string, who: string, error: string, t: T, shown: string): string {
  const other = kind === "bonus" ? "action" : "bonus action";
  if (error === `${who} is slowed: an action or a bonus action this turn, not both, and the ${other} is already spent. ${what} does not happen.`) {
    return t("{name} is slowed: an action or a bonus action this turn, not both, and the {other} is already spent. {what} does not happen.", {
      name: who,
      other: (other === "action" ? t("action", { context: "table.hand.gate.word.action" }) : t("bonus action", { context: "table.hand.gate.word.bonus" })),
      what: shown,
    });
  }
  if (error === `${who} is worn down by strife: an action or a bonus action this turn, not both, and the ${other} is already spent. ${what} does not happen.`) {
    return t("{name} is worn down by strife: an action or a bonus action this turn, not both, and the {other} is already spent. {what} does not happen.", {
      name: who,
      other: (other === "action" ? t("action", { context: "table.hand.gate.word.action" }) : t("bonus action", { context: "table.hand.gate.word.bonus" })),
      what: shown,
    });
  }
  if (kind === "action") {
    const hasted = (budget.extraActions ?? 0) > 0;
    const bonusLeft = !budget.bonusUsed;
    if (
      error ===
      `${who} has already used their action this turn; ${what} needs one.${
        hasted ? " The extra action from Haste is only for one weapon attack, Dash, Disengage, Hide or Use an Object." : ""
      } They can still move${bonusLeft ? " or take a bonus action" : ""}, or end their turn.`
    ) {
      return t("{name} has already used their action this turn; {what} needs one.{haste} They can still move{bonus}, or end their turn.", {
        name: who,
        what: shown,
        haste: hasted ? t(" The extra action from Haste is only for one weapon attack, Dash, Disengage, Hide or Use an Object.") : "",
        bonus: bonusLeft ? t(" or take a bonus action") : "",
      });
    }
  }
  if (kind === "bonus") {
    if (error === `${who} has already used their bonus action this turn; ${what} needs one.`) {
      return t("{name} has already used their bonus action this turn; {what} needs one.", { name: who, what: shown });
    }
  }
  if (kind === "reaction") {
    if (error === `${who} has already used their reaction; it comes back at the start of their next turn. ${what} does not happen.`) {
      return t("{name} has already used their reaction; it comes back at the start of their next turn. {what} does not happen.", { name: who, what: shown });
    }
  }
  return error;
}

// `what` is the card's name as the engine would name the spend ("Dash",
// "Longsword"): Haste's extra action pays only for the ones it allows, so it
// stays English. `shown` is the same name as the reader reads it.
export function costGate(cost: HandCost, turn: HandTurn, sheet: CharacterSheet, what = "that", t: T = enT, shown = what): Gate {
  if (cost === "reaction") {
    const blocked = conditionBlocksReactions(sheet.conditions);
    if (blocked) {
      // conditionBlocksReactions' sentence ("{name} is {condition} and cannot
      // take a reaction."), carried into the reader's words (mapping: a
      // condition that blocks reactions → table.hand.gate.reactionBlocked).
      return { reason: t("{name} is {condition} and cannot take a reaction.", { name: sheet.name, condition: blocked }), spent: false };
    }
    const budget = budgetOf(turn, sheet);
    const result = spendAction(budget, "reaction", what, sheet.name);
    return result.ok ? null : { reason: spendActionReason(budget, "reaction", what, sheet.name, result.error, t, shown), spent: true };
  }
  if (cost === "action" || cost === "bonus") {
    const budget = budgetOf(turn, sheet);
    const result = spendAction(budget, cost, what, sheet.name);
    return result.ok ? null : { reason: spendActionReason(budget, cost, what, sheet.name, result.error, t, shown), spent: true };
  }
  return null;
}

// The Attack action stays open until every swing it grants is made, which
// is what lets a fighter play the same card twice. Asked of spendAttack
// itself: Action Surge's action, Haste's one weapon attack and Flurry of
// Blows' unarmed strikes count exactly as the engine counts them.
export function attackGate(
  turn: HandTurn,
  allowed: number,
  sheet: Pick<CharacterSheet, "id" | "name">,
  options: AttackSpendOptions = {},
  t: T = enT,
): Gate {
  const tp = pluralOf(t);
  const result = spendAttack(budgetOf(turn, sheet, allowed), sheet.name, options);
  if (result.ok) {
    return null;
  }
  // spendAttack's refusals (src/lib/dm/action-budget.ts), matched exactly
  // and carried into the reader's words; a sentence the mapping has not met
  // keeps the engine's English. Each mapping, refusal → key:
  //   slowed, one attack a turn          → table.hand.gate.slowedOneAttack
  //   the action went on a casting       → table.hand.gate.castAction
  //   every swing of the action is made  → table.hand.gate.attacksGone (_one/_other)
  //   the action spent on something else → table.hand.gate.attackActionSpent
  const who = sheet.name;
  const error = result.error;
  if (error === `${who} is slowed and makes no more than one attack a turn. Another attack does not happen.`) {
    return { reason: t("{name} is slowed and makes no more than one attack a turn. Another attack does not happen.", { name: who }), spent: true };
  }
  if (error === `${who} spent this turn's action casting a spell, so they cannot also take the Attack action. Extra Attack belongs to the Attack action.`) {
    return { reason: t("{name} spent this turn's action casting a spell, so they cannot also take the Attack action. Extra Attack belongs to the Attack action.", { name: who }), spent: true };
  }
  if (
    error ===
    `${who} has already made all ${allowed} of their attack${allowed === 1 ? "" : "s"} this turn. They cannot attack again; move, take a bonus action, or end their turn.`
  ) {
    return { reason: tp("{name} has already made all {count} of their attack this turn. They cannot attack again; move, take a bonus action, or end their turn.", "{name} has already made all {count} of their attacks this turn. They cannot attack again; move, take a bonus action, or end their turn.", { name: who, count: allowed }), spent: true };
  }
  if (error === thirstingRefusal(who)) {
    return { reason: t("{name} has made the attacks of their Attack action. Thirsting Blade adds a second one with the pact weapon, after a first one with it, and none with anything else.", { name: who }), spent: true };
  }
  if (error === `${who} has already used their action this turn, so they cannot take the Attack action.`) {
    return { reason: t("{name} has already used their action this turn, so they cannot take the Attack action.", { name: who }), spent: true };
  }
  return { reason: error, spent: true };
}

export function gated<T extends HandCard>(card: T, ...gates: Gate[]): T {
  const hit = gates.find((gate) => gate !== null) ?? null;
  return hit ? { ...card, disabled: hit.reason, spent: hit.spent } : card;
}

export type SlotPick = { level: number; left: number; max: number; pact: boolean };

// The lowest slot that can carry a spell of this level, pact slots included.
export function lowestSlot(sheet: CharacterSheet, spellLevel: number): SlotPick | null {
  const casting = sheet.spellcasting;
  if (!casting) return null;
  const picks: SlotPick[] = [];
  for (const [key, slot] of Object.entries(casting.slots)) {
    const level = Number(key);
    if (level >= spellLevel && slot.max - slot.used > 0) {
      picks.push({ level, left: slot.max - slot.used, max: slot.max, pact: false });
    }
  }
  if (casting.pact && casting.pact.level >= spellLevel && casting.pact.max - casting.pact.used > 0) {
    picks.push({ level: casting.pact.level, left: casting.pact.max - casting.pact.used, max: casting.pact.max, pact: true });
  }
  picks.sort((a, b) => a.level - b.level);
  return picks[0] ?? null;
}

export function slotLine(slot: SlotPick, t: T = enT): string {
  return t("{kind} {level} · {left}/{max}", {
    kind: t(slot.pact ? "Pact" : "Slot"),
    level: slot.level,
    left: slot.left,
    max: slot.max,
  });
}


export const SAVE_LABEL: Record<string, string> = { str: "STR", dex: "DEX", con: "CON", int: "INT", wis: "WIS", cha: "CHA" };

// The once-a-turn mark pc_attack leaves when a granted strike rode its
// activation (pc-attack-spend.ts). Here rather than in hand-granted.ts so the
// board's aim (hand-play.ts) reads it without the granted cards, which reach
// the spell cards (hand-spells.ts), in the table display page's first load.
export function grantedRideMark(name: string): string {
  return `granted:${name.toLowerCase()}`;
}

// Swings the Attack action grants this character (1 + Extra Attack), which
// is what afterCommit needs to know when the action closes. Here rather than
// in hand.ts so the board's token menu (hand-hud.ts) asks it without pulling
// every card builder into the board's first load: the table display page
// loads the board and never deals a hand.
// The engine's own count wins once its budget has one: read from the sheet
// alone, a warlock's Thirsting Blade swing or a druid bear's second claw was
// greyed out as "already made all 1 of their attacks" while the engine
// allowed it.
export function attacksAllowed(sheet: CharacterSheet, turn?: Pick<HandTurn, "attacksAllowed">): number {
  return Math.max(1 + combatRiders(sheet).extraAttacks, turn?.attacksAllowed ?? 0);
}
