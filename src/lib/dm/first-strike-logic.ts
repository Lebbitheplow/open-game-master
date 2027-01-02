// A hero who strikes first. The check for a fight told with no
// start_encounter (engine-boundary.ts fightAnnounced) reads the narration for
// foes attacking a hero, and says nothing when a hero attacks and the
// narration lets it come to nothing: "I raise my shield and attack" before
// four ghouls became a swing at the dark, and "I lunge" at a captain on guard
// was answered "at whom?" (five of 23 openings, 2026-12-31). So the player's
// own words are read for it, here in English, and by the word reader at any
// other table (player-word-read.ts `strikes`), after a look for a word of
// attacking in its language (mayStrike).
//
// Narrow on purpose. What it finds may send the narrator back to
// start_encounter, and a false alarm starts a fight nobody wanted, where a
// miss leaves the table as it was. So a strike is one said in the present, by
// the hero, in a sentence that neither asks nor weighs nor threatens, at
// somebody the last passage has standing there. Pure: no database, no model.
import { SRD_CREATURES } from "@/lib/srd/srd-creatures";
import { textKey, words } from "@/lib/language/text-logic";
import type { TableLanguage } from "@/lib/schemas/game-settings-options";

export type Strike = {
  // The player's sentence, as they wrote it.
  quote: string;
  // Whom it names, as the passage calls them; null when it names nobody
  // ("I lunge.", "I shoot the first one.").
  target: string | null;
};

export type StrikeScene = {
  // The GM's last passage.
  passage: string;
  // The hero's own name, for a player who writes "Bram lunges".
  name: string;
  // Who is on the party's side, by name: never a foe.
  friends: readonly string[];
  // People of the story by name, for a target called by one.
  people?: readonly string[];
};

// ---- who is there ---------------------------------------------------------------

// Words for a person who could fight back, beside the creatures of the SRD.
const PERSON_WORDS =
  "man woman men women person people boy lad figure stranger guard guards guardsman guardsmen bodyguard sentry sentinel soldier trooper captain sergeant lieutenant commander general officer constable watchman watchmen warden gaoler jailer jailor bandit brigand robber highwayman thief cutpurse pickpocket burglar smuggler pirate raider marauder reaver outlaw rogue thug bruiser bravo ruffian goon henchman henchmen minion enforcer cutthroat killer assassin murderer mercenary sellsword knight squire warrior fighter swordsman duelist duellist archer crossbowman spearman rider horseman scout hunter poacher villager farmer farmhand peasant miller smith blacksmith baker cook butcher merchant trader pedlar peddler shopkeeper innkeeper landlord barkeep bartender bouncer docker dockhand sailor bosun boatman ferryman tollman steward butler servant footman courier messenger herald envoy noble lord lady baron baroness duke duchess count countess prince princess king queen emperor chief chieftain boss leader ringleader priest priestess abbot monk nun acolyte cultist zealot prophet shaman druid wizard witch warlock sorcerer mage necromancer spy agent informant prisoner captive beggar drunk drunkard jester bard overseer foreman slaver executioner hangman champion challenger opponent foe enemy attacker assailant ambusher intruder monster creature beast thing brute hound dog wolfhound corpse undead thrall golem construct automaton statue lizardfolk goblinoid demon devil fiend dragon giant spirit spectre specter phantom shade shape horror yeti ogre abomination monstrosity attackers".split(" ");
// Last words of SRD names that are things or plain words first ("Flying
// Sword", "Rug of Smothering"), and the beasts a party shoots for supper or
// rides: an arrow loosed at a deer opens no fight.
const NO_FOE =
  "sword armor rug fungus shrieker swarm form small large medium huge young adult ancient deer elk goat rabbit hare boar horse pony mule camel donkey cat frog toad raven owl hawk eagle fish seahorse quipper crab lizard weasel badger bat rat scorpion spider mammoth elephant mastiff ape baboon vulture jackal hyena bear tiger lion panther wolf crocodile snake plant tree shrub blight mote light elemental ooze cube pudding jelly mold".split(" ");
// Of those, what does fight back where a passage has it face the party.
const WILD = "boar rat bat scorpion spider ape bear tiger lion panther wolf crocodile snake blight elemental ooze cube pudding jelly mastiff hyena jackal lizard shrub armor armour crab swarm".split(" ");
const IRREGULAR: Readonly<Record<string, string>> = { wolves: "wolf", men: "man", women: "woman", thieves: "thief", guardsmen: "guardsman", watchmen: "watchman", henchmen: "henchman", archmages: "archmage", bodies: "body" };

function singular(word: string): string {
  return IRREGULAR[word] ?? (word.length > 3 && word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") ? (word.endsWith("ies") ? `${word.slice(0, -3)}y` : word.slice(0, -1)) : word);
}

let creatures: ReadonlySet<string> | null = null;
function creatureWords(): ReadonlySet<string> {
  if (!creatures) {
    const named = SRD_CREATURES.map((creature) => words(creature.name.replace(/\(.*\)|,.*/g, "")).map(textKey).at(-1) ?? "").filter((word) => word.length > 2 && !NO_FOE.includes(word));
    creatures = new Set([...named, ...PERSON_WORDS.map(singular), ...WILD]);
  }
  return creatures;
}

// Words of a creature that stand for something else where they are: on guard,
// the size of a dog, like a wolf, the shadow of a yew, bearing down, counting.
const NO_CREATURE =
  /\b(?:on|off|stands?|standing|keeps?|keeping) guard\b|\bsize of an? [\w-]+(?: \w+)?|\blike an? [\w-]+(?: \w+)?|\b(?:shadows?|shades?|shapes?) of\b|\bbears? (?:down|up|in|on|the|no|a|his|her|their)\b|\bcounts? (?:to|on|out|up|off|the|his|her|their)\b|\b(?:him|her|it|them)self\b/gi;

const CREATURE_GONE = /\b(?:gone|vanish\w*|disappear\w*|fled|flees?|leaves?|left|rides? (?:off|away)|walks? (?:off|away)|runs? (?:off|away)|dead|slain|corpses?|no sign|nobody (?:is|here|there|left|in sight)|no one (?:is|here|there|left|in sight)|out of sight|lies still)\b/i;

// The creatures a passage has standing there, each by its own word and as the
// passage writes it, the party's side and whoever its own sentence sees off
// left out.
export function foesIn(passage: string, scene: Pick<StrikeScene, "friends" | "people">): Map<string, string> {
  return sceneOf(passage, scene).here;
}

type Scene = {
  here: Map<string, string>;
  // Whoever a word may not stand for: seen off by the passage, or a friend.
  not: Set<string>;
};

function sceneOf(passage: string, scene: Pick<StrikeScene, "friends" | "people">): Scene {
  const friends = new Set(scene.friends.flatMap((name) => words(name).map(textKey)));
  const found = new Map<string, string>();
  const not = new Set([...friends].map(singular));
  for (const sentence of passage.replace(/["“«„][^"“”«»„]*["”»“]/g, " ").replace(NO_CREATURE, " ").split(/(?<=[.!?;])\s+/)) {
    const gone = CREATURE_GONE.test(sentence);
    for (const word of words(sentence)) {
      const key = singular(textKey(word));
      if (!creatureWords().has(key) || friends.has(textKey(word))) {
        continue;
      }
      if (gone) {
        found.delete(key);
        not.add(key);
      } else if (!found.has(key)) {
        found.set(key, textKey(word));
      }
    }
    for (const name of scene.people ?? []) {
      const first = words(name).map(textKey);
      if (first.length && !friends.has(first[0]) && ` ${words(sentence).map(textKey).join(" ")} `.includes(` ${first.join(" ")} `)) {
        if (gone) {
          found.delete(name);
        } else {
          found.set(name, name);
        }
      }
    }
  }
  return { here: found, not };
}

// ---- what the player says ---------------------------------------------------------

// What a sentence holds when it is no blow struck now: it asks, weighs, plans,
// waits on something, plays at it, tells of the past, or is another's deed.
const WEIGHED_BEFORE =
  /\b(?:if|unless|when|whenever|until|till|once|before|after|while|should|would|could|might|may|can|can['’]?t|cannot|not|never|don['’]?t|do not|doesn['’]?t|won['’]?t|wouldn['’]?t|no longer|without|instead|rather|almost|nearly|stop|avoid|refuse\w*|refrain\w*|say|says|tell|tells|ask|asks|order|orders|shout|shouts|yell|yells|call|calls|whisper\w*|sign|signal\w*|think|thinks|wonder\w*|remember\w*|recall\w*|imagine\w*|dream\w*|consider\w*|plan|plans|hope|hopes|wish|wishes|threaten\w*|warn\w*|promise\w*|swear|swears|offer\w*|pretend\w*|feign\w*|mime\w*|bluff\w*|practi[cs]e\w*|train\w*|watch\w*|see|sees|hear|hears|notice\w*|let|lets|make|makes|help|helps|want (?:him|her|them|you|the|us)|about to|ready to|prepare\w*|aim\w*|able to|used to|how|why|what|who|whose|which|that)\b/i;
const WEIGHED_AFTER = /\b(?:if|unless|when|whenever|once|as soon as|the moment|but|yesterday|earlier|ago|last (?:night|week|year|time|spring|summer|autumn|winter)|in case|later|tomorrow|tonight|next time|someday|one day|non[- ]?lethal joke)\b/i;
const PLAYED = /\b(?:spar\w*|train\w*|practi[cs]\w*|drill\w*|dummy|dummies|wooden sword|blunted?|mock|playful\w*|jokingly|friendly|gently|lightly|pretend\w*|arm[- ]?wrestl\w*|pillow\w*|snowballs?|hunt\w*|dinner|supper|breakfast|meal|for (?:food|meat)|game trail|tournament|target|bullseye|archery)\b/i;
const OUT_OF_CHARACTER = /^\s*(?:\(|\[|\/\/|ooc\b)/i;
const QUOTED = /["“«„][^"“”«»„]*["”»“]?|(?<![\p{L}])['‘][^'’\n]{2,}[.,!?…]['’](?![\p{L}])/gu;

// Verbs of a blow at somebody. `bare`: may stand with no target said.
// A blow called by its name in the rules is the same blow: "I sneak attack the
// bandit" and "I use sneak attack on him" opened nothing (a player's report,
// 2027-01-02).
const NAMED = "(?:sneak|surprise)[- ]?attack";
const BARE = `${NAMED}|attack|lunge|charge|strike|fight|shoot|fire|swing|stab|slash`;
const STRUCK = `${BARE}|hit|punch|kick|cut|slice|thrust|smash|bash|smite|backstab|ambush|pounce|cleave|headbutt|behead|kill|slay|murder|assassinate|rush|tackle|stamp|stomp`;
const WEAPON = "axe|handaxe|hatchet|dagger|knife|knives|spear|javelin|dart|hammer|trident|arrow|bolt|sword|shortsword|longsword|blade|mace|rapier|scimitar|club|staff|stone|rock|star|stars";
// "I", "we", or the hero by name; then only words of manner before the verb.
const MANNER = String.raw`(?:(?:\w+ly|just|then|also|now|simply|first|immediately|at once|again|both|all)\s+)*`;
const MEANS_TO = String.raw`(?:(?:['’]ll|will|['’]m going to|am going to|are going to|try to|tries to|attempt to|attempts to|want to|wants to|['’]d like to|would like to|decide to|decides to|go to|move to|step (?:in|up|forward) to|turn to)\s+)?`;
const ORDINALS = "first|second|third|next|last|nearest|closest|farthest|furthest|biggest|largest|smallest|tallest|taller|shorter|bigger|smaller|other|left|right|front|leading|lead|same";
const STOPS = "with|in|from|and|then|before|as|while|off|again|hard|on|at|where|twice|once|through|across|over|right|straight|until|till|who|that|which|by|near|behind|beside|under|standing|coming|holding|using|for|so|to|into|after|back|first|down|now|up|against|out|around|because|without|of|instead|aiming|here|there|too";
const NO_TARGET_TAIL = new RegExp(String.raw`^(?:\s*(?:first|again|now|back(?=\s*[.,;!]|\s*$|\s+(?:at|with|against)\b)|hard|at once|immediately|quickly|wildly|blindly|together|where i (?:hear|heard|saw|see|think)|before (?:they|he|she|it|anyone|the)|while|as (?:they|he|she|it|the|fast|hard)|and\b|then\b|with (?:my|both|all|everything)\b|with (?:the|an?) (?:\w+ )?(?:${WEAPON})\b|using\b|[,;:.!]|$))`, "i");
const BODY = "back|throat|neck|head|chest|face|gut|guts|belly|stomach|leg|legs|knee|knees|arm|arms|shoulder|side|flank|heart|ribs|eye|eyes|jaw|nose|hand|thigh|foot|heel|spine|shin|groin|skull|temple|mouth|chin|wrist|ankle|tail|wing|wings";

// Words of a blow that are none: a glance thrown at somebody, a price charged,
// a question they are hit with, a friend rushed to the healer, a man cut down
// from the rope.
const NOT_THROWN = /\b(?:glances?|looks?|smiles?|winks?|grins?|eyes?|kiss(?:es)?|insults?|coins?|gold|silver|coppers?|money|words?|questions?|jokes?|accusations?|remarks?|comments?|glares?|salutes?|gestures?|dice|balls?|ropes?|lines?|bread|apples?|bones?|meat|food|scraps?|purses?|pouch(?:es)?|keys?|flowers?|party|parties|tantrum|fit|waves?|nods?|compliments?|taunts?|doubt|shadows?|lots?)\b/i;
const HARMFUL_SPELL = /\b(?:bolt|blast|ray|missiles?|fire|flames?|fireball|frost|sacred|shatter|smite|hex|strike|spray|lightning|thunder|thunderwave|burning|hands|mockery|arrow|grasp|touch|splash|wounds|smiting|whip|hold|sleep|web|harm|blight|spell|curse|bane)\b/i;
const NO_BLOW: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/^charge$/i, /\b(?:for|gold|silver|coppers?|coins?|double|half|price|rent|toll|fee)\b/i],
  [/^hit$/i, /^\s*(?:on\b|it off\b)|\bup for\b/i],
  [/^rush$/i, /\b(?:to|inside|into|out|back|away|through|past|off|along)\b/i],
  [/^(?:cut|slice)$/i, /\b(?:off|down|loose|free|out|from|in)\b(?!\s+(?:with|where))/i],
  [/./, /\bwith (?:(?:my|an?|the|some)\s+)?(?:\w+\s+)?(?:questions?|smiles?|news|truth|charm|jokes?|insults?|compliments?|kindness|hugs?|grin|look|glare|words|stories|facts|proof|evidence|offer)\b/i],
];

type Aim = { target: string | null } | null;

// Whom the words after the verb are aimed at: somebody of the scene, nobody
// named, or (null) a thing, a way or somebody who is not there.
function aimOf(after: string, bare: boolean, foes: Scene): Aim {
  if (bare && NO_TARGET_TAIL.test(after)) {
    return { target: null };
  }
  const rest = after.replace(/^\s+/, "").replace(/^(?:right|straight|back|out|wildly|hard|again|a (?:sneak )?(?:attack|blow|punch|kick|shot|arrow|strike)|an arrow|(?:my|the) \w+)\s+(?=(?:at|into|against)\s)/i, "").replace(/^(?:at|into|against|on|for)\s+/i, "");
  const plain = new RegExp(String.raw`^(?:him|her|them|it|one of them|both(?: of them)?|all of them|one|the ones?(?=\s+\w+ing\b)|the one|the ones)(?=\s*[.,;:!]|\s*$|\s+(?:${STOPS}|\w+ing)\b)`, "i").exec(rest);
  if (plain) {
    return /^it$/i.test(plain[0]) && !/^\s*(?:at\s+)?it/i.test(after) ? null : { target: null };
  }
  if (new RegExp(String.raw`^the\s+(?:${ORDINALS})(?:\s+(?:one|two|of them))?(?=\s*[.,;:!]|\s*$|\s+(?:${STOPS})\b)`, "i").test(rest)) {
    return { target: null };
  }
  const named = [...foes.here].find(([key, said]) => key === said && /\p{Lu}/u.test(said) && new RegExp(String.raw`^${said.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\p{L}])`, "iu").test(rest));
  if (named) {
    return { target: named[1] };
  }
  // A noun phrase: its words up to the next joining word. Its last is who is
  // struck; with a 's the rest must be part of them, not their purse.
  const phrase = new RegExp(String.raw`^(?:(?:the|a|an|this|that|these|those|one of the|both|all|any|his|her|their|two|three|four)\s+)+(.*)$`, "is").exec(rest)?.[1] ?? "";
  const body = new RegExp(String.raw`^((?:\w+\s+){0,3}?\w+)(?:['’]s|s['’])\s+(?:\w+\s+)?(?:${BODY})\b`, "i").exec(phrase);
  const head = body ? body[1] : phrase.split(new RegExp(String.raw`[.,;:!?]|\s(?:${STOPS})(?=\s|[.,;:!?]|$)`, "i"))[0].trim();
  const last = singular(textKey(words(head).at(-1) ?? ""));
  if (!last || words(head).length > 6) {
    return null;
  }
  // Somebody the passage did not name beside those it did ("the chief" of the
  // raiders asleep) is there on the player's word.
  return foes.here.has(last) || (creatureWords().has(last) && !foes.not.has(last)) ? { target: foes.here.get(last) ?? last } : null;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function subjectOf(name: string): string {
  const own = words(name)[0] ?? "";
  return String.raw`(?:\bI\b|\bwe\b${own ? String.raw`|\b${escaped(own)}\b` : ""})`;
}

function strikeIn(sentence: string, foes: Scene, name: string): Aim {
  const subject = subjectOf(name);
  const verbs = [
    // "I attack", "I raise my shield and attack": the first verb of the
    // sentence or a later one of the same "I".
    { pattern: new RegExp(String.raw`(?:${subject}(?:\s+|(?=['’]))|[,;]\s*(?:and\s+|then\s+|and then\s+)?|\b(?:and|then)\s+)${MANNER}${MEANS_TO}${MANNER}(${STRUCK})(?:e?s)?\b`, "gi"), bare: true },
    // "I use sneak attack on him", "I want to start with a sneak attack", "I
    // make an attack with my bow": the blow said as a thing that is done.
    { pattern: new RegExp(String.raw`(?:${subject}(?:\s+|(?=['’]))|[,;]\s*(?:and\s+|then\s+|and then\s+)?|\b(?:and|then)\s+)${MANNER}${MEANS_TO}${MANNER}(?:(?:['’]m|['’]re|am|are|is)\s+)?(?:us(?:e|ing)|mak(?:e|ing)|do(?:ing)?|attempt(?:ing)?|try(?:ing)?|perform(?:ing)?|go(?:ing)? for|(?:start|open|begin)(?:ing)?(?: off)?(?: with)?|launch(?:ing)?|tries|goes for)(?:e?s)?\s+(?:(?:my|an?|the)\s+)?(${NAMED}|(?<=\b(?:my|an?)\s+)(?:(?:first|quick|melee|ranged|stealth|dagger|sword|bow)\s+)?attack)\b`, "gi"), bare: true },
    // "I throw my axe", "I loose a sneak attack at": a weapon sent at somebody.
    { pattern: new RegExp(String.raw`(?:${subject}(?:\s+|(?=['’]))|[,;]\s*(?:and\s+|then\s+|and then\s+)?|\b(?:and|then)\s+)${MANNER}${MEANS_TO}${MANNER}(throw|hurl|fling|loose|launch|cast)(?:e?s)?\s+(?:(?:my|an|a|the|another|one)\s+(?:\w+\s+)?(?:${WEAPON}|attack|shot)\b)?`, "gi"), bare: false },
    // "I draw my shortsword to fight them", "I meet them with my blade".
    { pattern: new RegExp(String.raw`(?:${subject}|\b(?:and|then))\s+${MANNER}(?:draws?|raises?|lifts?|ready|readies|grabs?|snatch(?:es)?|unslings?)\s+[^.,;]{0,40}?\s*,?\s*(?:to|and)\s+(fight)\b`, "gi"), bare: true },
    { pattern: new RegExp(String.raw`(?:${subject}|\b(?:and|then)|,)\s+${MANNER}(meet)s?(?=\s+(?:\w+\s+){1,4}with\s+(?:my|his|her|a|the|cold|drawn)?\s*(?:\w+\s+)?(?:${WEAPON}|steel)\b)`, "gi"), bare: false },
    // "I put my knife in the bodyguard's back."
    { pattern: new RegExp(String.raw`(?:${subject}\s+|\b(?:and|then)\s+)${MANNER}${MEANS_TO}(put|drive|plunge|sink|bury|ram|stick|run)(?:e?s)?\s+(?:my|a|the)\s+(?:\w+\s+)?(?:${WEAPON})\s+(?=(?:in|into|through)\s)`, "gi"), bare: false },
  ];
  const starts = new RegExp(String.raw`(?:^|[,;:]\s*|\b(?:so|and|then|but)\s+)${subject}(?:\s|['’])`, "i").exec(sentence);
  if (!starts) {
    // "Sneak attack!" is a whole sentence of a player's, with no "I" in it.
    const called = new RegExp(`^(?:an?\\s+)?${NAMED}\\b`, "i").exec(sentence);
    const after = sentence.slice(called?.[0].length ?? 0);
    return called && !WEIGHED_BEFORE.test(after) && !WEIGHED_AFTER.test(after) ? aimOf(after, true, foes) : null;
  }
  for (const { pattern, bare } of verbs) {
    for (const match of sentence.matchAll(pattern)) {
      const before = sentence.slice(0, match.index);
      const after = sentence.slice(match.index + match[0].length);
      if (match.index < starts.index || WEIGHED_BEFORE.test(before.slice(Math.max(0, starts.index))) || /\b(?:if|when|unless)\b/i.test(before) || WEIGHED_BEFORE.test(match[0].replace(/would like to|\bmak(?:es?|ing)\b/gi, "")) || WEIGHED_AFTER.test(after) || NO_BLOW.some(([verb, rest]) => verb.test(match[1]) && rest.test(after))) {
        continue;
      }
      // A weapon thrown with nothing more said goes at whoever is there; one
      // put away, down or to somebody does not.
      const sent = /^(?:throw|hurl|fling|loose|launch)$/i.test(match[1]) && new RegExp(String.raw`(?:${WEAPON}|shot)$`, "i").test(match[0].trim()) && NO_TARGET_TAIL.test(after);
      if (sent) {
        return { target: null };
      }
      if (/^(?:throw|hurl|fling|loose|launch|cast)$/i.test(match[1]) && !/^\s*(?:\w+\s+){0,3}?at\s/i.test(after)) {
        continue;
      }
      const sentAt = /^.*?(?=\bat\s)/i.exec(after)?.[0] ?? "";
      if (/^cast$/i.test(match[1]) ? !HARMFUL_SPELL.test(match[0] + sentAt) : /^(?:throw|hurl|fling|loose|launch)$/i.test(match[1]) && NOT_THROWN.test(sentAt)) {
        continue;
      }
      const aim = aimOf(/^(?:put|drive|plunge|sink|bury|ram|stick|run)$/i.test(match[1]) ? after.replace(/^\s*(?:in|into|through)\s/i, " ") : after.replace(/^.*?\s(?=at\s)/i, (lead) => (/^(?:throw|hurl|fling|loose|launch|cast)$/i.test(match[1]) ? " " : lead)), bare && new RegExp(`^(?:${BARE})$`, "i").test(match[1]), foes);
      if (aim) {
        return aim;
      }
    }
  }
  return null;
}

// The blow an English line declares now at somebody the scene holds, or null.
export function declaredStrike(line: string, scene: StrikeScene): Strike | null {
  const text = line.replace(/[’]/g, "'");
  if (OUT_OF_CHARACTER.test(text) || PLAYED.test(text) || PLAYED.test(lastLines(scene.passage))) {
    return null;
  }
  const said = text.replace(QUOTED, " ");
  // A player may tell who comes at them ("Two thugs burst in and I attack
  // them"): whoever stands before the "I" of a sentence is there as well. The
  // one they only aim at is not, or any word of theirs would put a foe there.
  const sentences = (said.match(/[^.!?\n]+[.!?]*/g) ?? []).filter((sentence) => !sentence.includes("?"));
  const own = new RegExp(subjectOf(scene.name), "i");
  const told = sentences.map((sentence) => sentence.slice(0, own.exec(sentence)?.index ?? sentence.length)).join(" ");
  const foes = sceneOf(`${scene.passage}\n${told}`, scene);
  if (!foes.here.size) {
    return null;
  }
  for (const sentence of sentences) {
    const aim = strikeIn(sentence.trim(), foes, scene.name);
    // "I shoot back" beside something said is an answer, not a shot.
    if (aim && !(said !== text && /\b(?:shoots?|fires?)\s+back\b/i.test(sentence))) {
      // One kind of foe in the scene is whom they mean, said or not.
      return { quote: sentence.trim(), target: aim.target ?? (foes.here.size === 1 ? [...foes.here.values()][0] : null) };
    }
  }
  return null;
}

// Whether what is played at in the passage is played at where it ends.
function lastLines(passage: string): string {
  return (passage.match(/[^.!?\n]+[.!?]*/g) ?? []).slice(-3).join(" ");
}

// A narrator's own words for an attack that cannot be made: the foe gone, too
// far off, or on the party's side. Told so, the strike was ruled on and is not
// sent back. English; another language's narrator has the correction's way out.
const RULED_OUT =
  /\b(?:out of (?:range|reach)|beyond (?:the )?(?:range|reach)|too far (?:away|off|for)|(?:is|are|has|have) (?:already )?(?:gone|fled|left|vanished)|long gone|(?:is|are) (?:a|your) (?:friend|ally|allies|friends)|on your side|already (?:dead|down|unconscious)|an illusion|no weapon can reach)\b/i;

export function ruledOut(reply: string): boolean {
  return RULED_OUT.test(reply);
}

// ---- what they carry ----------------------------------------------------------------

// What a line may name as used for the blow, and the words of a sheet's item
// that answer to it.
const GEAR: ReadonlyArray<readonly [RegExp, RegExp]> = [
  [/\b(?:hand ?axe|battle ?axe|great ?axe|axe|hatchet)\b/i, /axe|hatchet/i],
  [/\bshields?\b/i, /shield|buckler/i],
  [/\b(?:cross ?bow)\b/i, /crossbow/i],
  [/\b(?:long ?bow|short ?bow|bow)\b/i, /bow/i],
  [/\b(?:dagger|knife)\b/i, /dagger|knife|dirk|stiletto/i],
  [/\b(?:spear|javelin|pike|halberd|glaive|lance|trident)\b/i, /spear|javelin|pike|halberd|glaive|lance|trident/i],
  [/\b(?:mace|club|war ?hammer|hammer|flail|morningstar|maul)\b/i, /mace|club|hammer|flail|morningstar|maul/i],
  [/\b(?:rapier|scimitar|(?:long|short|great)? ?sword)\b/i, /sword|rapier|scimitar|sabre|saber|blade|katana|cutlass|falchion/i],
  [/\b(?:staff|quarterstaff)\b/i, /staff/i],
  [/\bwhip\b/i, /whip/i],
  [/\bsling\b/i, /sling/i],
];

// The gear of the blow a line names as the hero's own that nothing they have
// answers to. `carried`: items, spells, cantrips and features by name (Shield
// the spell is a raised shield to the one who casts it).
export function gearNotCarried(line: string, carried: readonly string[]): string[] {
  const said = line.replace(/[’]/g, "'").replace(QUOTED, " ");
  return GEAR.flatMap(([word, item]) => {
    const own = new RegExp(String.raw`\b(?:my|an?|the)\s+(?:\w+\s+)?(${word.source})`, "i").exec(said)?.[1];
    return own && !carried.some((name) => item.test(name)) ? [own.toLowerCase()] : [];
  });
}

// ---- what the narrator is told --------------------------------------------------------

export type StrikeFacts = { name: string; strike: Strike; missing: readonly string[]; carries: readonly string[] };

export const STRIKE_NOTE_OPENING = "An attack a player declared goes ahead";

// Said before the story is asked for, and only where the attack could be lost
// to something small: a thing named that is not carried, or nobody named. A
// line that holds neither costs the prompt nothing.
export function strikeNote(facts: readonly StrikeFacts[]): string {
  const each = facts.flatMap(({ name, strike, missing, carries }) => {
    const parts = [
      ...(missing.length ? [`${name} has no ${missing.join(" or ")}: say so in half a sentence, and they strike with what they do carry${carries.length ? ` (${carries.join(", ")})` : ""}`] : []),
      ...(strike.target && !mentions(strike.quote, strike.target) ? [`${name} named nobody, and it can only be the ${strike.target} of your last passage`] : []),
    ];
    return parts;
  });
  return each.length ? `[System] ${STRIKE_NOTE_OPENING}. ${each.join(". ")}. Ask no one whom they mean or what with: start_encounter, then the story.` : "";
}

function mentions(quote: string, target: string): boolean {
  const said = new Set(words(quote).map((word) => singular(textKey(word))));
  return words(target).some((word) => said.has(singular(textKey(word))));
}

// What the turn loop sends back when a strike opened nothing: the same one
// correction as for a fight told with no start_encounter, and the same way
// out (engine-boundary.ts fakeEncounterPrompt).
export function unopenedStrikePrompt(name: string, strike: Strike): string {
  // Struck from hiding, as they said it: the tool's own word for that is
  // `unseen`, and without it the fight opens with them in plain sight.
  const sneaks = /\b(?:sneak|creep|crept|steal(?:th)?|surprise|hid(?:e|den|ing))\w*\b/i.test(strike.quote);
  return `[System] Your narration leaves ${name}'s attack ("${strike.quote}") with no start_encounter and no roll, so it has not happened. If it is aimed at anyone who could fight back${strike.target ? ` (the ${strike.target})` : ""}, call start_encounter now with them as the enemies, then narrate the fight breaking out from the tool results.${sneaks ? ` They strike from hiding: send unseen ["${name}"] unless the foe already sees them.` : ""} Something they named and do not carry costs them only that: they strike with what they have. If there is nobody to fight (they are gone, out of reach, a friend, or it is no creature), call no tool and give the same narration again.`;
}

// ---- other languages ------------------------------------------------------------------

// The stems of attacking, shooting, striking and throwing at every other
// table, a sneak attack's own noun with them ("ich mache einen
// Schleichangriff" holds no verb of a blow): a word of one of them sends the line to the word reader, and a line
// with none is never read, so an ordinary turn costs nothing.
const STRIKE_STEMS: Partial<Record<TableLanguage, string>> = {
  danish: "angrib|angreb|snigangreb|slår|hugger|stikker|skyder|kaster|kæmper",
  dutch: "aanval|sluipaanval|val\\p{L}* .{0,30}aan|sla|steek|schiet|gooi|werp|hak|vecht",
  finnish: "hyökkä|salahyökkä|yllätyshyökkä|lyö|isken|ammun|heitän|pist|taistel",
  french: "attaqu|frapp|tire|tirons|lance|poignard|charge|fonce|cogne|bats|battons|fends|assène|tranche",
  german: "greif\\p{L}*|angriff|schleichangriff|überraschungsangriff|attackier|schlag|schläg|stech|stich|stoß|schieß|schiess|werf|wirf|hau(?!pt|s)|kämpf|stürm|stürz",
  hungarian: "támad|orvtámad|üt|vág|szúr|lő|lövö|dob|harcol",
  indonesian: "serang|menyerang|pukul|memukul|tusuk|menusuk|tembak|menembak|lempar|melempar|tebas|menebas|bertarung",
  irish: "ionsa|ionsai|buail|sáigh|sáim|scaoil|caith|troid",
  italian: "attacc|colpis|tiro|lanci|pugnal|trafig|scocc|caric|combatt|affond|fendent|assal|picchi",
  norwegian: "angrip|angrep|snikangrep|slår|hugger|stikker|skyter|kaster|kjemper",
  portuguese: "atac|ataco|ataque|golpe|atir|dispar|lanço|lanc|apunhal|invist|luto|acerto|esfaque|bato",
  russian: "атак|напада|бью|удар|стреля|выстрел|броса|мета|руб|кол[юе]|сража|вонза|дерусь|броша",
  spanish: "atac|ataque|golpe|dispar|lanz|apuñal|carg|luch|embist|arremet|clav|pele|pego",
  swedish: "angrip|attack|smygattack|anfall|slår|hugger|sticker|skjuter|kastar|strider",
  turkish: "saldır|vur|saplı|fırlat|ateş|savur|dövüş|atıyorum|okumu",
};

export function mayStrike(text: string, language: TableLanguage): boolean {
  const stems = STRIKE_STEMS[language];
  return stems !== undefined && new RegExp(`(?<!\\p{L})(?:${stems})`, "iu").test(text);
}
