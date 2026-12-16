import type { NpcPersonality } from "@/lib/dm/npc-logic";

// Ready-made fights and people to start from (src/lib/workshop/starters/
// index.ts). Original to this project; the creatures are the SRD's, by the
// names the bundled book and the content pack both answer to, so each one
// can be fought with no pack installed. Written to sit in any setting: a
// fight names ground and intent and leaves the where and the who open.

export type FightStarter = {
  id: string;
  name: string;
  // The level four heroes find it a fair fight at, for the line under it.
  level: number;
  enemies: Array<{ monster: string; count: number }>;
  battlefield: string;
  scene: string;
  notes: string;
};

export const FIGHT_STARTERS: FightStarter[] = [
  { id: "toll", name: "The toll nobody agreed to", level: 1, enemies: [{ monster: "bandit", count: 3 }, { monster: "thug", count: 1 }], battlefield: "a narrow bridge with a cart pulled across it", scene: "river", notes: "They want coin, not blood. The thug does the talking. If half of them fall, the rest offer to let everyone pass." },
  { id: "pack", name: "Hungry pack", level: 1, enemies: [{ monster: "wolf", count: 3 }], battlefield: "a clearing with one good tree to climb", scene: "forest", notes: "They go for whoever is alone or smallest. Fire or a loud noise buys a round. They leave with the first food thrown to them." },
  { id: "ambush", name: "Ambush from both sides", level: 2, enemies: [{ monster: "goblin", count: 4 }, { monster: "hobgoblin", count: 1 }], battlefield: "a sunken road between two banks", scene: "forest", notes: "Two shoot from each bank while the leader holds the road. Without the leader they scatter." },
  { id: "dead", name: "The dead will not stay down", level: 2, enemies: [{ monster: "skeleton", count: 3 }, { monster: "zombie", count: 3 }], battlefield: "open graves and a chapel with one door", scene: "graveyard", notes: "They guard something and do not follow past the gate. Whatever called them is still inside." },
  { id: "nest", name: "Something in the ceiling", level: 3, enemies: [{ monster: "giant spider", count: 3 }], battlefield: "a tall cellar strung with webs", scene: "cave", notes: "One drops on the last in line. A victim already wrapped up is alive, and has a reason to have come down here." },
  { id: "guards", name: "Caught where you should not be", level: 3, enemies: [{ monster: "guard", count: 3 }, { monster: "veteran", count: 1 }], battlefield: "a courtyard with two gates, one of them closing", scene: "keep", notes: "They want prisoners, not bodies. The second gate shuts at the end of round three. Their captain can be reasoned with once weapons are down." },
  { id: "brute", name: "It was bigger than the tracks", level: 4, enemies: [{ monster: "troll", count: 1 }], battlefield: "a muddy ford with a dead fire on the bank", scene: "swamp", notes: "It stops to eat whatever it has downed. Fire and acid keep it from healing, and there is lamp oil in the abandoned packs." },
  { id: "rite", name: "Stop the rite", level: 5, enemies: [{ monster: "cultist", count: 4 }, { monster: "cult fanatic", count: 2 }], battlefield: "a ring of candles around a stone table", scene: "temple", notes: "The rite ends after four rounds. Each candle put out delays it by one. The cultists die for it; the fanatics would rather not." },
  { id: "statues", name: "The statues moved", level: 5, enemies: [{ monster: "gargoyle", count: 3 }], battlefield: "a broken rooftop with a long way down", scene: "ruins", notes: "They wait until the party is spread out. One tries to carry someone over the edge. They will not go below the roofline." },
  { id: "hired", name: "Somebody paid for this", level: 9, enemies: [{ monster: "assassin", count: 1 }, { monster: "spy", count: 3 }], battlefield: "a crowded street at dusk", scene: "city", notes: "They know who they came for. The spies clear the crowd, the assassin strikes once and runs. One of them carries half of a torn letter." },
];

export type PersonStarter = {
  id: string;
  // What the card says, and what is left for the author to name.
  label: string;
  role: string;
  attitude: "hostile" | "indifferent" | "friendly";
  trait: string;
  scene: string;
  session: string;
  ambition: string;
  personality: NpcPersonality;
  statBlock?: string;
};

export const PERSON_STARTERS: PersonStarter[] = [
  { id: "informer", label: "The one who knows everyone", role: "innkeeper", attitude: "friendly", trait: "Polishes the same glass the whole time you talk, and never looks at it.", scene: "Wants to hear who you are before saying anything useful.", session: "Find out who has been asking about the old owner.", ambition: "To own the whole street and never have to leave it.", personality: { drive: 1, diligence: 1, boldness: 0, warmth: 2, empathy: 1, composure: 1 }, statBlock: "commoner" },
  { id: "official", label: "The official with a rule for it", role: "noble", attitude: "indifferent", trait: "Writes everything down in a book nobody else may read.", scene: "Wants you to fill in the right form and go away.", session: "Get through the week without their superior hearing about the missing records.", ambition: "To be remembered as the one who finally put this place in order.", personality: { drive: 1, diligence: 2, boldness: -1, warmth: -1, empathy: -1, composure: 1 }, statBlock: "noble" },
  { id: "debtor", label: "The friend in trouble", role: "merchant", attitude: "friendly", trait: "Laughs too quickly and keeps an eye on the door.", scene: "Wants you to stay until a certain person has walked past.", session: "Pay back a debt before the lender comes to collect in person.", ambition: "To go home again without being ashamed of it.", personality: { drive: 1, diligence: -1, boldness: -1, warmth: 2, empathy: 1, composure: -2 }, statBlock: "commoner" },
  { id: "rival", label: "The rival who got here first", role: "mercenary", attitude: "indifferent", trait: "Wears a trophy from the last job you lost to them.", scene: "Wants you to admit they are ahead.", session: "Finish the same job you are on, one day sooner.", ambition: "To be the name people ask for.", personality: { drive: 2, diligence: 0, boldness: 2, warmth: 0, empathy: -1, composure: 1 }, statBlock: "veteran" },
  { id: "believer", label: "The true believer", role: "priest", attitude: "friendly", trait: "Speaks quietly and never blinks first.", scene: "Wants to know what you would give up for something greater.", session: "Bring one more person to the next gathering.", ambition: "To be there on the day it all comes true.", personality: { drive: 2, diligence: 1, boldness: 1, warmth: 1, empathy: -1, composure: 2 }, statBlock: "cult fanatic" },
  { id: "guard", label: "The tired guard", role: "guard", attitude: "indifferent", trait: "Leans on everything and knows every shortcut.", scene: "Wants the shift to end without paperwork.", session: "Find out which of the others is taking bribes, and decide what to do about it.", ambition: "A small house with a view of water and no stairs.", personality: { drive: -1, diligence: 0, boldness: 0, warmth: 1, empathy: 1, composure: 1 }, statBlock: "guard" },
  { id: "scholar", label: "The scholar who asks too much", role: "scholar", attitude: "friendly", trait: "Finishes your sentences, usually wrongly.", scene: "Wants to see the thing you are carrying, just for a moment.", session: "Get hold of the one book that proves the theory.", ambition: "To be right about something nobody believed.", personality: { drive: 2, diligence: 2, boldness: 0, warmth: 0, empathy: -1, composure: -1 }, statBlock: "commoner" },
  { id: "boss", label: "The boss who is never seen angry", role: "thief", attitude: "hostile", trait: "Pours you a drink before telling you how badly this will go.", scene: "Wants to offer you work, once.", session: "Take over the last part of town that still says no.", ambition: "To be respected by the people who once would not let them in.", personality: { drive: 2, diligence: 1, boldness: 1, warmth: 0, empathy: -2, composure: 2 }, statBlock: "bandit captain" },
  { id: "child", label: "The child who saw it happen", role: "commoner", attitude: "indifferent", trait: "Counts under their breath when frightened.", scene: "Wants to know if you are going to tell anyone.", session: "Keep the thing they found hidden until someone deserves it.", ambition: "To be big enough that nobody can make them leave.", personality: { drive: 0, diligence: 0, boldness: 1, warmth: 0, empathy: 1, composure: -1 } },
  { id: "hermit", label: "The hermit who left for a reason", role: "commoner", attitude: "hostile", trait: "Talks to the weather more readily than to you.", scene: "Wants you off this land before dark.", session: "Mend what is broken before whatever is out there comes back.", ambition: "To be forgiven by someone who is no longer alive.", personality: { drive: 0, diligence: 2, boldness: 1, warmth: -2, empathy: 1, composure: 0 }, statBlock: "druid" },
];
