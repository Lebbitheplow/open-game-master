import { isKnockedOut } from "@/lib/dm/knockout";
import { enemyAcWithEffects } from "@/lib/dm/ac-effects";
import { type LastSave } from "@/lib/dm/last-save";
import { cuttingWordsImmunity } from "@/lib/dm/mt-srd-reach";
import { getSheetById } from "@/lib/db/sheets";
import { holdsRedirect, redirectTakers } from "@/lib/dm/redirect-target";
import { triggerRecords } from "@/lib/dm/reaction-triggers";
import type { TriggerRecordView } from "@/lib/srd/trigger-table";
import { defaultSide, type CombatSide } from "@/lib/dm/combat-sides-logic";
import { nerveBroken, sideOf } from "@/lib/dm/combatant";
import { partyLeaderFacts } from "@/lib/dm/leader-side";
import { lairChoices, legendaryProfile } from "@/lib/dm/legendary-logic";
import { enemyActionsView, type PublicEnemyActions, type PublicEnemyMovement } from "@/lib/dm/enemy-actions-view";
import { enemyMoveBudget } from "@/lib/dm/enemy-speed";
import { enemyActedThisRound, isSurprised } from "@/lib/dm/can-act";
import { getCampaignById } from "@/lib/db/campaigns";
import { castLookup, npcFace, type CastLookup } from "@/lib/db/npc-faces";
import { foeLook } from "@/lib/actor-sex-logic";
import { castPortraitFor } from "@/lib/enemy-face-logic";
import { formPlaceholder } from "@/lib/placeholders";
import { currentPhase } from "@/lib/bestiary/phase-logic";
import { seatIdentity } from "@/lib/enemy-identity-logic";
import { dmPlaysTurn } from "@/lib/dm/companion-command";
import { aiRunsTestTable } from "@/lib/workshop/test-seats-logic";
import { answerLabel, critTurnsNormal, heaviestHit, hitIdOf, openHits, reactedLate, type LastHit } from "@/lib/dm/last-hit";
import { conditionNote, conditionNoteLine, namesLookup } from "@/lib/battlemap/condition-notes";
import { translate } from "@/lib/messages-logic";
import { healthState, type HealthState } from "@/lib/bestiary/health";
import { creatureTypeOf } from "@/lib/bestiary/creature-type";
import { isRegeneratingDown } from "@/lib/dm/regeneration";
import { REGENERATION_STOPPED } from "@/lib/dm/monster-abilities";
import { getBattleMapForEncounter, getTokenByRef, listHiddenRefIds, type BattleMap } from "@/lib/db/battle-maps";
import { ENEMY_TURN_NAME, turnOwner } from "@/lib/dm/turn-owner";
import {
  getActiveEncounter,
  listEnemies,
  orderEntryId,
  type Encounter,
  type EncounterEnemy,
  type EncounterStatus,
  type EnemyStatus,
} from "@/lib/db/encounters";
import { listRemovals } from "@/lib/db/fight-removals";
import { localeOfTableLanguage } from "@/lib/i18n/locale";

// What a client is allowed to know about a fight. Split out of
// encounters.ts, which is persistence: this is the projection, and it is the
// only shape that ever leaves the server.

// Client-safe projection: vague health states only, no HP numbers, no stats.
//
// The one exception is the person running the fight. A human DM cannot run
// an encounter from "bloodied", so when `enemyNumbers` is granted the real
// hit points, AC and initiative ride along. That grant comes from
// src/lib/dm/viewer.ts and is never a raw id comparison here.
export type PublicEncounter = {
  id: string;
  status: EncounterStatus;
  round: number;
  turnIndex: number;
  orderReady: boolean;
  // DM view only. While the order is collected: who has rolled so far.
  staged?: Array<{ name: string; initiative: number }>;
  // DM view only: the enemies the pointer walked past that are due before
  // the player up next, the floor held for them (src/lib/dm/enemies-due.ts);
  // `acted` once one has taken its action.
  enemiesDue?: Array<{ id: string; name: string; acted: boolean }>;
  // Every view: the floor is held for the enemies' turns, which a hold for
  // table talk wrapping the fight's floor (held responses) is not.
  enemyTurns?: boolean;
  // DM view only: an AI companion is up, and nobody at the table holds it.
  companionTurn?: { id: string; name: string };
  // The creatures taken out of this fight that can still be put back
  // (src/lib/dm/fight-return.ts). One the table never saw is in the view of
  // whoever runs the fight alone. Absent when there are none, and from an
  // older server.
  takenOut?: Array<{ id: string; name: string }>;
  order: Array<{
    kind: "pc" | "enemy" | "npc";
    id: string;
    name: string;
    hidden: boolean;
    // An "npc" entry the Cast knows: their portrait or the plate their
    // role, race and gender pick (src/lib/db/npc-faces.ts).
    face?: string;
    // DM view only, like the enemy numbers below.
    initiative?: number;
    // Thief's Reflexes: the thief's second turn in the first round, a
    // second entry with the same id (so rows are keyed by position).
    reflex?: boolean;
    // The feature behind an extra turn taken at once (Strength before Death).
    extra?: string;
  }>;
  enemies: Array<{
    id: string;
    name: string;
    health: HealthState;
    status: EnemyStatus;
    cr: number;
    // SRD creature type off the snapshot, for the thumbnail. On a seat that
    // does not run the fight it is what the table sees: an enemy met as a
    // person is a humanoid until revealed (src/lib/enemy-identity-logic.ts).
    type: string;
    // The stat block's slug (the SRD slug a reskin fights as, "custom" for
    // an invented enemy, "summon:<form>" for a summon turned hostile), so the
    // thumbnail can draw the creature's own family plate
    // (monsterPlaceholder in src/lib/placeholders.ts). The person running the
    // fight always has it. Any other seat has it only where the enemy's card
    // already shows it (revealed, named as the creature, or drawn as its own
    // plate): it went to every seat, and told a table that The Good Doctor
    // fights as a werewolf (enemy-identity-logic.ts). Absent otherwise, with
    // `face` in its place, and from an older server.
    slug?: string;
    // Who a humanoid foe is, for the face (enemyNpcPlaceholder): an SRD
    // race id and a gender. A Cast NPC's come from their record, so an edit
    // there shows at once; a nameless foe's from start_encounter. Absent
    // when unrecorded, and nothing a player could not already see.
    race?: string;
    gender?: string;
    // The table has seen what a disguised creature really is (reveal_enemy):
    // its thumbnail is the creature it fights as, not the genre's person
    // (monsterPlaceholder's `revealed`). Absent while the disguise holds,
    // and from an older server.
    revealed?: true;
    // The picture to draw in place of the plate the screen would find. The
    // portrait the Cast painted for an enemy who is a Cast member, read from
    // their record as the view is built, so a face painted or changed there
    // shows in a running fight; only where this seat may see it
    // (castPortraitFor in src/lib/enemy-face-logic.ts), so not for a person
    // the table does not know yet nor for one fighting under another name.
    // And, on a seat that is not sent the stat block, the plate the server
    // found with it. Absent once revealed, and where the slug is sent. The
    // screens draw it until the enemy is revealed (enemyFace).
    face?: string;
    // The form a Polymorph or True Polymorph holds it in, by the form table's
    // name ("Goat"), read from the swapped block's polymorphedFrom so it is
    // there exactly as long as the form is: every way the spell ends gives
    // the own block back (restoreOwnForm) and this goes with it. The screens
    // draw the form's plate before any other face (enemyFace). Absent in its
    // own form, and from an older server. Nothing a seat did not have: the
    // polymorphed condition and the form's creature type are already here.
    form?: string;
    // The phase its block is in (src/lib/bestiary/phase-logic.ts), by the
    // author's name for it, so every seat sees the change the table was told
    // of. Absent before the first, and from an older server.
    phase?: string;
    // The enemy this one rides (issue 1055): the two stand on one token, the
    // rider's, so a tap on it has to ask which of them is meant. Absent on
    // foot, and when the mount is not in this viewer's list.
    ridesEnemyId?: string;
    // Kept off the players' board and tracker by the DM. Only ever true in
    // the DM's own projection: a hidden enemy is absent from a player's.
    hidden: boolean;
    // The mob this one belongs to: every enemy from the same stat block in
    // this fight shares it. Initiative never stopped on enemies
    // individually (advanceOrder walks past them all to the next PC), so
    // this is what lets the panel show a mob as one line the DM can open up
    // rather than four rows of the same goblin. The slug, or on a seat that
    // is not sent the slug the name the mob shares (enemy-identity-logic.ts).
    groupKey: string;
    // Alive at 0 hit points after a nonlethal blow: out of the fight.
    knockedOut?: boolean;
    // Down at 0 hit points waiting to regenerate (a troll, regeneration.ts):
    // it rises at its turn, or dies then when `stopped` (acid or fire landed).
    regenerating?: { stopped: boolean };
    conditions: string[];
    conditionRounds: Record<string, number>;
    // "until Kael's turn", "save ends (WIS 13)", "from Kael", per condition.
    conditionNotes?: Record<string, string>;
    // DM view only; absent for every player.
    currentHp?: number;
    maxHp?: number;
    ac?: number;
    initiative?: number | null;
    // DM view only: its nerve failed a morale save (src/lib/dm/morale.ts), so
    // it runs or yields until the person running the fight steadies it
    // (/dm/steady). Absent while it holds, and from an older server, so a
    // screen that sees it always has the route behind it.
    broken?: true;
    // It leads its side, and this seat may know it (issue 1501, step 5,
    // src/lib/dm/leader-logic.ts): a leader plain to see, or one the party
    // found by studying the enemy or by catching its rally. The person
    // running the fight always has it. Absent otherwise, and from an older
    // server.
    leader?: true;
    // DM view only: it leads its side and the party has not found it yet, so
    // no player's screen marks it.
    leaderUnfound?: true;
    // DM view only: legendary actions left this round and resistances
    // left this fight (docs/vtt-parity-implementation-plan.md 4.1).
    legendary?: { actions: number; actionsMax: number; resistances: number; resistancesMax: number };
    // DM view only: what it can do on its turn, as cards for the person
    // running it (src/lib/dm/enemy-actions-view.ts, issue #108).
    actions?: PublicEnemyActions;
  }>;
  // Whether the lair acts on initiative 20, and whether it has this round.
  lair?: { active: boolean; usedThisRound: boolean };
  // Every view: the party could still learn who leads the enemy by studying
  // it (leader-logic.ts LeaderFacts.open). The Hand deals its Study card on
  // this. True for a group with a leader to find and for one that has none
  // alike, so it tells a player nothing by being there. Absent otherwise,
  // and from an older server.
  leaderUnread?: true;
  // Every view: when the turn under way began, in ms, the enemies' pass
  // before a player counting as its own turn (encounters.ts timedTurnKey).
  // What the GM's turn timer counts from. Absent from an older server.
  turnSince?: number;
  // What the character whose turn it is has spent (src/lib/dm/action-budget.ts),
  // so the Hand and the board's turn pips show the engine's count rather than
  // a guess. Only ever a player character's: nothing here is hidden from the
  // table, and an enemy's economy stays the DM's.
  turn?: PublicTurn;
  // Whose turn it is, so a client can ask the engine's own canAct
  // (src/lib/dm/can-act.ts) the question the server will ask. The id is a
  // character's; any other combatant is named but not identified. While the
  // enemies the pointer walked past still have their turns, it is theirs and
  // not the player's the pointer already rests on (src/lib/dm/turn-owner.ts):
  // the enemy side is named then, with no id and nobody's name.
  acting?: { id: string; name: string } | null;
  // While the enemies hold the turn: the player whose turn follows theirs.
  upNext?: { id: string; name: string };
  // Every view: the character whose End Turn is in while the move waits on a
  // watcher's stop (src/lib/dm/turn-hold.ts), and the watcher it waits on.
  // The End Turn controls show it; absent on an older server.
  turnHeld?: { characterId: string; watcher: string };
  // While the enemies hold the turn: the ones it is held for, by id, as this
  // viewer may know them (a hidden one is left out of a player's), so the
  // trackers light their rows.
  enemiesUp?: string[];
  // Characters surprised in round 1: those who may not act yet, and those who
  // may not react yet (isSurprised in can-act.ts, asked on the server).
  surprised?: { acting: string[]; reacting: string[] };
  // Characters whose reaction is spent until their next turn starts. A
  // reaction is spent on somebody else's turn, so it lives here and not in
  // the turn budget.
  reactionsUsed?: string[];
  // Every view: the combatants fighting on the side their kind does not (a
  // companion turned on the party: "foe"; a creature the party dominates:
  // "party"), by id, so the tracker and the board's token rims follow the
  // server (src/lib/dm/combatant.ts). Absent when everyone is on their
  // kind's side; a combatant hidden from this viewer is left out.
  sides?: Record<string, CombatSide>;
  // The attacks a reaction may still answer (src/lib/dm/last-hit.ts): every
  // hit still open on each character, oldest first, while the engine would
  // accept a reaction to it. Absent keys mean nothing to answer.
  lastHits?: PublicLastHit[];
  // The triggers open now that no hit record holds (src/lib/dm/last-save.ts,
  // reaction-triggers.ts triggerRecords): saves made or failed and who forced
  // them, deaths, a turn's end and the next one's start, casts, a pet's damage,
  // the running turn's weapon hits and Action Surge. Named for the first of
  // them it carried (a save, for Vigilant Rebuke); an entry with no kind is a
  // save made. A creature hidden from this viewer is left out.
  lastSaves?: PublicSave[];
};

export type PublicSave = TriggerRecordView;

export type PublicTurn = {
  ownerId: string;
  actionUsed: boolean;
  bonusUsed: boolean;
  reactionUsed: boolean;
  attacksMade: number;
  attacksAllowed: number;
  extraActions?: number;
  // Action Surge's additional action, still to spend.
  grantedActions?: number;
  // The budget's once-per-turn marks (Sneak Attack spent, Martial Arts'
  // bonus strike open, a levelled or bonus-action spell cast, the creatures
  // attacked), so the Hand can ask the engine's own spend and cast rules.
  marks?: string[];
  // Flurry of Blows strikes bought and not yet made.
  flurryStrikes?: number;
  // Slow holds the turn to an action or a bonus action and one attack, and
  // takes the reaction (action-budget.ts slowedProblem). Without it the Hand
  // offered a slowed fighter the bonus action and the swings the engine
  // refused.
  slowed?: boolean;
  // Strife's half of it (src/lib/srd/level-up-conditions.ts): the first rule alone.
  either?: boolean;
  dashed?: boolean;
  // How many Dashes the turn has taken, when more than one.
  dashes?: number;
  disengaged?: boolean;
  // A levelled spell already cast this turn with this kind of action.
  castThisAction?: boolean;
  // What the Attack action was made with, which is what opens the off-hand
  // swing of two-weapon fighting (attack-rules.ts offHandProblem). Always
  // sent, so a Hand can tell "not earned" from a server too old to say
  // (issue 210).
  lightMeleeAttack?: boolean;
  oneHandMeleeAttack?: boolean;
  // The turn's free object interaction is spent (issue #424): a draw, a
  // pick-up or a hand-over now takes the Use an Object action.
  interactionUsed?: boolean;
};

// What the Shield spell adds to AC (SRD 5.1).
const SHIELD_AC = 5;

export type PublicLastHit = {
  // The hit's id, which a reaction card sends to answer this hit and no
  // other (use_reaction's `hit`). Absent from an older host, which kept one
  // hit per character.
  id?: string;
  characterId: string;
  attacker: string;
  // The enemy that made it, when the player may know it (not hidden).
  attackerId: string | null;
  // The hit a one-attack reaction answers (the heaviest, as Uncanny Dodge
  // takes it): its attack, damage type and damage. A multiattack's other
  // hits are counted in hits, not added to the damage.
  attack: string;
  type: string;
  ranged: boolean;
  source: "attack" | "fall" | "missile" | "effect";
  // The creature that rolled an effect's damage (its spell, its breath), when
  // the player may know it: what Cutting Words answers with no attack made.
  dealer?: { id: string; name: string };
  // Cutting Words does nothing to the creature that made it: it cannot hear
  // the bard, or cannot be charmed (SRD 5.1). Absent from an older host.
  deafToWords?: true;
  // It was rolled with advantage (Shadowy Dodge answers no such attack).
  advantaged?: true;
  // Whom a redirect the character holds (Misdirection, Instinctive Charm)
  // may turn it onto, by id; absent when they hold none, or from an older host.
  turnsOnto?: string[];
  // The hit named above was a spell's attack (ICE Pick answers no other).
  spell?: boolean;
  // Every attack of it that hit hits all the same at 5 more AC (Shield's): a
  // natural 20, or a total that clears it. Absent from an older host.
  pastShield?: true;
  // Whether any swing hit, and how many did.
  hit: boolean;
  hits: number;
  damage: number;
  // The heaviest critical among its swings that can become a normal hit
  // (Sentinel at Death's Door), which need not be the hit named above.
  crit?: { attack: string; damage: number };
  // Reactions already taken against it, by name. `answeredBy` keeps who took
  // each (last-hit.ts answerKey), so a second holder of the same feature is
  // still offered it; an older host sends names only.
  answered: string[];
  answeredBy?: string[];
  // Reactions their players were offered as every hit of it landed, before the
  // damage was rolled (last-hit.ts SwingRecord.asked): no card comes again for
  // them. Absent when nobody was, or from an older host.
  asked?: string[];
  // How the character stood as it landed: up or already at 0, and their
  // conditions then. A reaction that answers the hit is asked of them as
  // they stood (src/lib/dm/reaction-gate.ts), so a card for one the hit
  // dropped reads this, not the fall. Absent from an older host.
  stood?: { up: boolean; conditions: string[] };
};

function turnView(encounter: Encounter): { turn?: PublicTurn } {
  const budget = encounter.turnBudget;
  if (!budget || budget.round !== encounter.round) {
    return {};
  }
  if (!encounter.order.some((entry) => entry.kind === "pc" && entry.characterId === budget.ownerId)) {
    return {};
  }
  return {
    turn: {
      ownerId: budget.ownerId,
      actionUsed: budget.actionUsed,
      bonusUsed: budget.bonusUsed,
      reactionUsed: budget.reactionUsed,
      attacksMade: budget.attacksMade,
      attacksAllowed: budget.attacksAllowed,
      ...(budget.extraActions ? { extraActions: budget.extraActions } : {}),
      ...(budget.grantedActions ? { grantedActions: budget.grantedActions } : {}),
      ...(budget.oncePerTurn.length ? { marks: budget.oncePerTurn } : {}),
      ...(budget.flurryStrikes ? { flurryStrikes: budget.flurryStrikes } : {}),
      ...(budget.slowed ? { slowed: true } : {}),
      ...(budget.either ? { either: true } : {}),
      ...(budget.dashed ? { dashed: true } : {}),
      ...((budget.dashes ?? 0) > 1 ? { dashes: budget.dashes } : {}),
      ...(budget.disengaged ? { disengaged: true } : {}),
      ...(budget.castThisAction ? { castThisAction: true } : {}),
      lightMeleeAttack: Boolean(budget.lightMeleeAttack),
      oneHandMeleeAttack: Boolean(budget.oneHandMeleeAttack ?? budget.lightMeleeAttack),
      ...(budget.interaction ? { interactionUsed: true } : {}),
    },
  };
}

// The engine's own reading of whose turn it is, surprise and spent
// reactions, for the characters only: an enemy's id or its reaction is the
// DM's business, and a hidden one must not be given away. Whose turn it is
// comes from turnOwner, which the board's turn name and token read too, so
// the two projections cannot disagree: they used to name the player up next
// while the enemies before them still had their turns.
function actingView(encounter: Encounter, hidden: Set<string>, showNumbers: boolean) {
  const pcIds = encounter.order
    .filter((entry) => entry.kind === "pc")
    .map((entry) => orderEntryId(entry));
  const owner = turnOwner(encounter);
  const current = owner.next;
  const concealed = current && !showNumbers && hidden.has(orderEntryId(current));
  const pointer = current
    ? { id: current.kind === "pc" ? current.characterId : "", name: concealed ? "someone unseen" : current.name }
    : null;
  const enemiesFirst = owner.enemies.length > 0;
  return {
    acting: enemiesFirst ? { id: "", name: ENEMY_TURN_NAME } : pointer,
    // Every view: the floor is held for the enemies' turns.
    ...(enemiesFirst ? { enemyTurns: true } : {}),
    ...(enemiesFirst && pointer ? { upNext: pointer } : {}),
    ...(enemiesFirst ? { enemiesUp: owner.enemies.filter((id) => showNumbers || !hidden.has(id)) } : {}),
    ...(encounter.legendary.heldMove ? { turnHeld: { characterId: encounter.legendary.heldMove.characterId, watcher: encounter.legendary.heldMove.watcher } } : {}),
    surprised: {
      acting: pcIds.filter((id) => isSurprised(encounter, id)),
      reacting: pcIds.filter((id) => isSurprised(encounter, id, true)),
    },
    // A character who answered the enemies' pass after their turn began has
    // their reaction back for that turn, and no second one for the pass
    // (last-hit.ts reactedLate): the Hand offered one the engine refused.
    reactionsUsed: pcIds.filter((id) => encounter.reactionsUsed.includes(id) || reactedLate(encounter.campaignId, encounter, id)),
  };
}

function lastHitView(encounter: Encounter, record: LastHit, hidden: Set<string>, showNumbers: boolean, enemies: EncounterEnemy[]): PublicLastHit {
  // Whose roll a bard's words would answer (reaction-tools.ts cuttingWords).
  const maker = enemies.find((enemy) => enemy.id === (record.source === "attack" ? record.attacker.id : record.dealer?.id));
  const attackerId = record.attacker.id;
  const index = heaviestHit(record.swings);
  const answered = index >= 0 ? record.swings[index] : null;
  const critical = record.swings[heaviestHit(record.swings, (swing) => critTurnsNormal(record, swing))];
  const holder = record.source === "attack" ? getSheetById(record.characterId) : null;
  const onto = holder && holdsRedirect(holder) ? redirectTakers(encounter.campaignId, encounter, holder, { id: attackerId, name: record.attacker.name }) : null;
  const landed = record.swings.filter((swing) => swing.hit);
  const asked = (landed[0]?.asked ?? []).filter((key) => landed.every((swing) => swing.asked?.includes(key)));
  return {
    id: hitIdOf(record),
    characterId: record.characterId,
    attacker: record.attacker.name,
    attackerId: attackerId && (showNumbers || !hidden.has(attackerId)) ? attackerId : null,
    attack: answered?.attack ?? record.attack,
    type: answered?.type || record.type,
    // That hit's own reach: the record's is its last swing's, so a routine
    // that shot first and stabbed last offered no Deflect Missiles against
    // the arrow it named.
    ranged: answered?.ranged ?? record.ranged,
    ...(answered?.flags?.spell ? { spell: true } : {}),
    source: record.source,
    ...(record.dealer && (showNumbers || !hidden.has(record.dealer.id)) ? { dealer: { id: record.dealer.id, name: record.dealer.name } } : {}),
    ...(maker && cuttingWordsImmunity(maker) ? { deafToWords: true as const } : {}),
    ...(answered?.advantage === "advantage" ? { advantaged: true as const } : {}),
    ...(onto ? { turnsOnto: onto.filter((id) => showNumbers || !hidden.has(id)) } : {}),
    ...(record.source === "attack" && record.swings.some((swing) => swing.hit) && record.swings.every((swing) => !swing.hit || swing.natural === 20 || swing.total >= swing.vsAc + SHIELD_AC) ? { pastShield: true as const } : {}),
    hit: record.source === "fall" || record.source === "effect" || record.swings.some((swing) => swing.hit),
    hits: record.swings.filter((swing) => swing.hit).length,
    damage: answered?.raw ?? 0,
    ...(critical ? { crit: { attack: critical.attack ?? record.attack, damage: critical.raw } } : {}),
    answered: [...new Set(record.answered.map(answerLabel))],
    answeredBy: record.answered,
    ...(asked.length ? { asked } : {}),
    stood: { up: record.before.currentHp > 0, conditions: record.before.conditions },
  };
}


// The face an initiative entry for a tracked NPC draws (npc-faces.ts).
function entryFace(cast: CastLookup, npcId: string, name: string): { face?: string } {
  const npc = cast.byId(npcId) ?? cast.byName(name);
  return npc ? { face: npcFace(npc) } : {};
}

// Who a foe is, for its face: a Cast NPC's own record, read live so an edit
// there shows in a running fight, else its row's look, the one a 3D board
// view's model reads too (src/lib/actor-sex-logic.ts).
function lookOf(cast: CastLookup, enemy: EncounterEnemy, runsTheFight: boolean): { race?: string; gender?: string; revealed?: true; face?: string; form?: string } {
  const npc = cast.byId(enemy.npcId);
  const { race, gender } = foeLook(enemy, npc);
  const face = castPortraitFor(enemy, npc, runsTheFight);
  return {
    ...(race ? { race } : {}),
    ...(gender ? { gender } : {}),
    ...(enemy.revealed ? { revealed: true as const } : {}),
    ...(face ? { face } : {}),
    ...(enemy.stats.polymorphedFrom?.form ? { form: enemy.stats.polymorphedFrom.form } : {}),
  };
}

// How far an enemy may still walk this turn, for the person running it: the
// Monster Hand's roster and its Dash card (issue #621). Undefined with no
// board or no rounds to count.
function movementView(encounter: Encounter, enemy: EncounterEnemy, map: BattleMap | null): PublicEnemyMovement | undefined {
  const token = map && encounter.kind !== "scene" && enemy.status === "alive" ? getTokenByRef(map.id, enemy.id) : null;
  if (!token) {
    return undefined;
  }
  const budget = enemyMoveBudget(encounter, enemy, token);
  return { speedFeet: budget.speedTiles * 5, leftFeet: budget.tilesLeft * 5, dashes: budget.dashes, disengaged: budget.disengaged };
}

function takenOutView(encounterId: string, showNumbers: boolean): Pick<PublicEncounter, "takenOut"> {
  const takenOut = listRemovals(encounterId)
    .filter((removal) => showNumbers || !removal.hidden)
    .map((removal) => ({ id: removal.enemyId, name: removal.name }));
  return takenOut.length ? { takenOut } : {};
}

export function publicEncounter(
  encounter: Encounter,
  enemies: EncounterEnemy[],
  options: { enemyNumbers?: boolean; hiddenRefIds?: string[]; lastHits?: LastHit[]; lastSaves?: LastSave[] } = {},
): PublicEncounter {
  const showNumbers = options.enemyNumbers === true;
  const board = showNumbers ? getBattleMapForEncounter(encounter.id) : null;
  // The lair's options while it may act, numbered across the whole fight as
  // lair_action numbers them: each creature's card carries its own.
  const lair = showNumbers ? lairChoices(enemies, encounter.legendary) : null;
  // Hidden is one flag on the board token (src/lib/db/battle-maps.ts) and it
  // means the same thing in both places: an ambusher the players have not
  // met yet is neither on the map nor on the tracker.
  const hidden = new Set(options.hiddenRefIds ?? []);
  const cast = castLookup(encounter.campaignId);
  const campaign = getCampaignById(encounter.campaignId);
  const language = campaign?.gameSettings.tableLanguage ?? "english";
  const t = (key: string, vars?: Record<string, string | number>) => translate(localeOfTableLanguage(language), key, vars);
  // Names a condition's "until X's turn" or "from X" may show: the order as
  // this viewer sees it.
  const nameOf = namesLookup(
    encounter.order
      .filter((entry) => showNumbers || !hidden.has(orderEntryId(entry)))
      .map((entry) => ({ id: orderEntryId(entry), name: entry.name })),
  );
  // Who leads the enemy, as the party knows it: the same answer on every
  // seat, with the leader's own row marked for whoever may see the mark.
  const led = encounter.status === "active" && encounter.kind !== "scene" ? partyLeaderFacts(encounter, enemies, hidden) : null;
  return {
    id: encounter.id,
    status: encounter.status,
    round: encounter.round,
    turnIndex: encounter.turnIndex,
    orderReady: encounter.orderReady,
    order: encounter.orderReady
      ? encounter.order
          // A hidden combatant is not on the players' tracker at all. The DM
          // gets the whole order, marked, because they are the one hiding it.
          .filter((entry) => showNumbers || !hidden.has(orderEntryId(entry)))
          .map((entry) => ({
            kind: entry.kind,
            id: orderEntryId(entry),
            name: entry.name,
            hidden: hidden.has(orderEntryId(entry)),
            // The count itself rides along only for the seat that may edit
            // it. Players hear initiative announced; they do not need a
            // column of it, and the tracker has never shown one.
            ...(showNumbers ? { initiative: entry.initiative } : {}),
            ...(entry.kind === "pc" && entry.reflex ? { reflex: true } : {}),
            ...(entry.kind === "pc" && entry.extra ? { extra: entry.extra } : {}),
            ...(entry.kind === "npc" ? entryFace(cast, entry.npcId, entry.name) : {}),
          }))
      : [],
    enemies: enemies
      .filter((enemy) => showNumbers || !hidden.has(enemy.id))
      .map((enemy) => {
      const look = lookOf(cast, enemy, showNumbers);
      const type = creatureTypeOf(enemy.stats);
      // A phase that changes how it looks draws the creature it picked,
      // under a Cast portrait, which is who the table knows it as.
      const phase = currentPhase(enemy.stats);
      if (phase?.look && !look.face) {
        look.face = formPlaceholder(phase.look, type, { genre: campaign?.genre ?? undefined, seed: enemy.displayName });
      }
      // What this seat is told the enemy is: the stat block for the person
      // running the fight, and for anyone else only what its card shows.
      const known = showNumbers
        ? { slug: enemy.slug, type, groupKey: enemy.slug, face: look.face }
        : seatIdentity({ id: enemy.id, slug: enemy.slug, name: enemy.displayName, cr: enemy.cr, type, race: look.race, gender: look.gender, revealed: enemy.revealed, portrait: look.face, form: look.form }, campaign?.genre);
      return {
      id: enemy.id,
      hidden: hidden.has(enemy.id),
      name: enemy.displayName,
      // Alive at 0 (knocked out, a troll that will rise) is not dead: the word
      // stays one a client already knows, and knockedOut or regenerating says
      // the rest.
      health: enemy.status === "fled" ? "healthy" : enemy.status === "alive" && enemy.currentHp <= 0 ? "near death" : healthState(enemy.currentHp, enemy.maxHp),
      status: enemy.status,
      cr: enemy.cr,
      type: known.type,
      ...(known.slug ? { slug: known.slug } : {}),
      ...look,
      ...(known.face ? { face: known.face } : {}),
      ...(phase ? { phase: phase.name } : {}),
      ...(enemy.ridesEnemyId && (showNumbers || !hidden.has(enemy.ridesEnemyId)) ? { ridesEnemyId: enemy.ridesEnemyId } : {}),
      groupKey: known.groupKey,
      // Knocked out by a nonlethal blow (src/lib/dm/knockout.ts): alive at
      // 0 hit points, out of the fight, not dying.
      ...(knockedOut(enemy) ? { knockedOut: true } : {}),
      ...(led?.leaderId === enemy.id && (showNumbers || led.known) ? { leader: true as const } : {}),
      ...(led?.leaderId === enemy.id && showNumbers && !led.known ? { leaderUnfound: true as const } : {}),
      ...(enemy.status === "alive" && isRegeneratingDown(enemy)
        ? { regenerating: { stopped: enemy.conditions.includes(REGENERATION_STOPPED) } }
        : {}),
      conditions: enemy.status === "alive" ? enemy.conditions : [],
      conditionRounds:
        enemy.status === "alive"
          ? Object.fromEntries(
              Object.entries(enemy.conditionMeta)
                .filter(([, meta]) => typeof meta.rounds === "number")
                .map(([name, meta]) => [name, meta.rounds as number]),
            )
          : {},
      // The rest of what each condition's metadata says: a turn it ends on,
      // the save that ends it, who laid it (condition-notes.ts).
      conditionNotes:
        enemy.status === "alive"
          ? Object.fromEntries(
              enemy.conditions.flatMap((name) => {
                const line = conditionNoteLine(conditionNote(name, enemy.conditionMeta[name], nameOf, enemy.id, t), {
                  skipCounted: true,
                });
                return line ? [[name, line]] : [];
              }),
            )
          : {},
      ...(showNumbers
        ? {
            currentHp: enemy.currentHp,
            maxHp: enemy.maxHp,
            // What its attackers roll against, as GAME STATE says it.
            ac: enemyAcWithEffects(encounter.campaignId, enemy),
            initiative: enemy.initiative,
            ...(enemy.status === "alive" && nerveBroken(encounter, enemy) ? { broken: true as const } : {}),
            ...legendaryView(encounter, enemy),
            actions: enemyActionsView(encounter, enemy, movementView(encounter, enemy, board), lair ?? undefined),
          }
        : {}),
      };
    }),
    ...(encounter.legendary.lair
      ? { lair: { active: true, usedThisRound: encounter.legendary.lairUsedRound === encounter.round } }
      : {}),
    ...(led?.open ? { leaderUnread: true as const } : {}),
    ...turnView(encounter),
    // When the turn under way began (saveEncounter): every screen counts the
    // GM's turn timer from it, so a reload or a late joiner reads the same
    // time left (src/lib/dm/table-timer-logic.ts).
    ...(encounter.turnSince !== undefined ? { turnSince: encounter.turnSince } : {}),
    ...actingView(encounter, hidden, showNumbers),
    ...(showNumbers ? dmTurnView(encounter, enemies) : {}),
    ...(options.lastHits?.length
      ? { lastHits: options.lastHits.map((record) => lastHitView(encounter, record, hidden, showNumbers, enemies)) }
      : {}),
    ...sidesView(encounter, enemies, hidden, showNumbers),
    ...takenOutView(encounter.id, showNumbers),
    ...savesView(options.lastSaves, hidden, showNumbers, enemies),
  };
}

function savesView(saves: LastSave[] | undefined, hidden: Set<string>, showNumbers: boolean, enemies: EncounterEnemy[]): { lastSaves?: PublicSave[] } {
  const shown = (saves ?? []).filter((save) => showNumbers || !hidden.has(save.forcer.id));
  // The space a foe fills is on the board already: its size keeps Perfected
  // Armor's card off a Gargantuan one ending its turn.
  const sizeOf = (save: LastSave) => (save.kind === "turn_end" ? enemies.find((enemy) => enemy.id === save.forcer.id)?.stats.size : undefined);
  return shown.length
    ? {
        lastSaves: shown.map((save) => ({
          id: save.id,
          characterId: save.characterId,
          ability: save.ability,
          forcerId: save.forcer.id,
          forcer: save.forcer.name,
          ...(save.kind ? { kind: save.kind } : {}),
          ...(save.success !== undefined ? { success: save.success } : {}),
          ...(save.dc !== undefined ? { dc: save.dc } : {}),
          ...(save.against ? { against: save.against } : {}),
          ...(save.damage ? { damage: save.damage } : {}),
          ...(save.petName ? { petName: save.petName } : {}),
          ...(save.gone?.landed ? { landed: true } : {}),
          ...(save.creatureType !== undefined ? { creatureType: save.creatureType } : {}),
          ...(sizeOf(save) ? { size: sizeOf(save) } : {}),
          ...(save.killerId !== undefined ? { killerId: save.killerId } : {}),
          ...(save.spell ? { spell: save.spell } : {}),
          ...(save.enemy !== undefined ? { enemy: save.enemy } : {}),
          ...(save.level !== undefined ? { level: save.level } : {}),
          ...(save.how ? { how: save.how } : {}),
          ...(save.feet !== undefined ? { feet: save.feet } : {}),
          ...(save.fromFeet !== undefined ? { fromFeet: save.fromFeet } : {}),
          ...(save.answered?.length ? { answered: save.answered } : {}),
        })),
      }
    : {};
}

// The side exceptions every client draws, a domination's included.
function sidesView(encounter: Encounter, enemies: EncounterEnemy[], hidden: Set<string>, showNumbers: boolean): { sides?: Record<string, CombatSide> } {
  const sides: Record<string, CombatSide> = {};
  const seen = new Set<string>();
  const note = (kind: "sheet" | "enemy", id: string, holder?: EncounterEnemy) => {
    if (seen.has(id) || (!showNumbers && hidden.has(id))) {
      return;
    }
    seen.add(id);
    const side = sideOf(encounter, kind, id, holder);
    if (side !== defaultSide(kind)) {
      sides[id] = side;
    }
  };
  for (const entry of encounter.order) {
    if (entry.kind === "pc") {
      note("sheet", entry.characterId);
    }
  }
  for (const enemy of enemies) {
    note("enemy", enemy.id, enemy);
  }
  return Object.keys(sides).length ? { sides } : {};
}

// What the person running the fight is waiting on: the rolls so far while
// the order is collected, the enemies due, an AI companion up.
function dmTurnView(encounter: Encounter, enemies: EncounterEnemy[]) {
  if (!encounter.orderReady) {
    const staged = encounter.order.flatMap((entry) =>
      entry.kind === "pc" ? [{ name: entry.name, initiative: entry.initiative }] : [],
    );
    return staged.length ? { staged } : {};
  }
  const names = new Map(enemies.map((enemy) => [enemy.id, enemy.displayName]));
  const due = (encounter.legendary.due ?? []).flatMap((id) =>
    names.has(id) ? [{ id, name: names.get(id) as string, acted: enemyActedThisRound(encounter, id) }] : [],
  );
  const current = encounter.order[encounter.turnIndex];
  const campaign = getCampaignById(encounter.campaignId);
  return {
    ...(due.length ? { enemiesDue: due } : {}),
    // A companion turn for the DM to play; one a player commands is theirs,
    // and at a test the AI GM runs the AI plays it (issue 685), so the
    // author's tracker offers no button to play it twice.
    ...(current?.kind === "pc" && campaign && !aiRunsTestTable(campaign) && dmPlaysTurn(campaign, current)
      ? { companionTurn: { id: current.characterId, name: current.name } }
      : {}),
  };
}

// The one test of a knock-out (knockout.ts), which reads the conditions
// list as well as the meta: this copy read the meta alone (issue #667).
function knockedOut(enemy: EncounterEnemy): boolean {
  return isKnockedOut(enemy);
}

function legendaryView(encounter: Encounter, enemy: EncounterEnemy) {
  const pool = encounter.legendary.pools[enemy.id];
  const profile = pool ? legendaryProfile(enemy.stats) : null;
  if (!pool || !profile) {
    return {};
  }
  return {
    legendary: {
      actions: pool.actions,
      actionsMax: profile.actionsPerRound,
      resistances: pool.resistances,
      resistancesMax: profile.resistances,
    },
  };
}

export function activePublicEncounter(
  campaignId: string,
  options: { enemyNumbers?: boolean } = {},
): PublicEncounter | null {
  const encounter = getActiveEncounter(campaignId);
  if (!encounter) {
    return null;
  }
  const map = getBattleMapForEncounter(encounter.id);
  // Only records a reaction may still answer: the engine's own freshness
  // rule, asked per character in the order, every open hit of each. Once per
  // character: an extra turn (Strength before Death, Thief's Reflexes) puts
  // them in the order twice, and each of their hits came twice with its cards.
  const heroes = [...new Set(encounter.order.flatMap((entry) => (entry.kind === "pc" ? [entry.characterId] : [])))];
  const lastHits = heroes.flatMap((id) => openHits(campaignId, id));
  return publicEncounter(encounter, listEnemies(encounter.id), {
    ...options,
    lastHits,
    lastSaves: triggerRecords(campaignId),
    hiddenRefIds: map ? listHiddenRefIds(map.id) : [],
  });
}
