// What a magic item's own text gives its wearer's ability checks, read by
// scripts/generate-magic-items.mjs into each row's `checks` and applied by
// src/lib/srd/item-check-riders.ts on every check the character makes
// (request_roll, a haggle, a social check, a passive score). Before this only
// seven SRD items rode checks, from a hand table, so a pack item that says
// "you have advantage on Charisma (Persuasion) checks made to interact with
// humanoids and fey" (Vault of Magic's Glazed Blade, issue #1416) did nothing.
//
// One clause at a time, and only a standing benefit to the one who wears,
// holds or carries the item: "you have advantage on ...", "you gain a +5
// bonus to ...", "you have disadvantage on ...". A clause whose subject is
// someone else ("the target has disadvantage"), that a duration, an action or
// a circumstance the engine does not track limits ("for 1 hour", "while
// flying", "while on a boat"), or whose narrowing words name none of the
// fixed choices a check carries (src/lib/dm/roll-about.ts) is left to the GM,
// as the rest of an item's prose is. The narrowing words the table reads are:
//
//   - the ordinary use of the skill ("that rely on sight", "made to hide",
//     "while wearing this mask"): no key, as the hand table always read them;
//   - "that rely on smell": about 'smell';
//   - a creature ("made to interact with humanoids and fey", "against ooze
//     creatures", "to find elephants"): its creatures, which the check names;
//   - tracking, telling a lie, climbing or keeping one's footing, swimming,
//     grappling or shoving: the check's `about`;
//   - "in forest terrain": the check's terrain.
//
// Pure: no I/O.

const ABILITY = {
  strength: "str",
  dexterity: "dex",
  constitution: "con",
  intelligence: "int",
  inteligence: "int",
  wisdom: "wis",
  charisma: "cha",
};

// The skills by the words the pack writes them in, onto the engine's ids.
const SKILLS = {
  acrobatics: "acrobatics",
  "animal handling": "animal_handling",
  arcana: "arcana",
  athletics: "athletics",
  deception: "deception",
  history: "history",
  insight: "insight",
  intimidation: "intimidation",
  investigation: "investigation",
  medicine: "medicine",
  nature: "nature",
  perception: "perception",
  performance: "performance",
  persuasion: "persuasion",
  religion: "religion",
  "sleight of hand": "sleight_of_hand",
  stealth: "stealth",
  survival: "survival",
};

const TERRAINS = ["arctic", "coast", "desert", "forest", "grassland", "mountain", "swamp", "underdark"];

// A sentence a benefit is never read from: a table cell, a duration, an
// example, a circumstance nothing tracks.
const NOT_STANDING =
  /\||\bfor 1 (?:hour|minute)|\bfor \d+ (?:hours|minutes|rounds)|\bfor the next |\bduring this time\b|until the (?:start|end) of|\bdim light or darkness|\bfor example\b|\binstead of\b/i;

// The opening clause a sentence may carry and still be a standing benefit:
// the item worn, held, carried, wielded, attuned to or affixed. Anything else
// before the benefit ("While on a boat", "While in shadow form", "If the ring
// has a charge", "When you drink") limits it.
const WEARING = /\b(?:wear|wears|wearing|hold|holding|carry|carrying|wield|wielding|attuned to|on your person|affixed)\b/i;
const LIMITING = /\b(?:in|on|under|underwater|during|flying|form|standing|while in|while on)\b/i;

// A clause opens on the wearer: "you have", "and gain", "but have".
const SUBJECT = /(?:^|[,;:]\s*|[-*•]\s+|\band\s+|\bbut\s+)(?:you\s+)?(?:also\s+|still\s+)?(?:have|gain)\s+(?:an?\s+)?$/i;

function plainText(text) {
  return text
    .replace(/\*\*[^*]+\*\*\s*/g, "")
    .replace(/[_*]/g, "")
    .replace(/[’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

// Sentences, with a quotation's closing mark kept on its own sentence
// ("... go not astray." While wearing the hat, ...).
function sentencesOf(desc) {
  return plainText(desc)
    .split(/(?<=[.!?]["”']?)\s+/)
    .map((sentence) => sentence.replace(/^[-*•]\s*/, "").trim())
    .filter(Boolean);
}

// What a check's words name: its skills ("Charisma (Deception, Intimidation,
// and Persuasion)", "Insight and Perception"), else its abilities
// ("Intelligence and Wisdom"), else every check ("ability", "any"). Null
// when the words hold anything else ("attack rolls and Wisdom (Perception)").
function checkTarget(words) {
  const text = words.toLowerCase().replace(/^(?:all|any)\s+/, "").trim();
  if (!text || text === "ability") {
    return {};
  }
  if (text === "grapple") {
    return { skills: ["athletics"], about: "grapple_shove" };
  }
  const skills = [];
  const abilities = [];
  let rest = text;
  for (const [name, id] of Object.entries(SKILLS)) {
    if (new RegExp(`\\b${name}\\b`).test(rest)) {
      skills.push(id);
      rest = rest.replace(new RegExp(`\\b${name}\\b`, "g"), " ");
    }
  }
  for (const [name, id] of Object.entries(ABILITY)) {
    if (new RegExp(`\\b${name}\\b`).test(rest)) {
      if (!abilities.includes(id)) {
        abilities.push(id);
      }
      rest = rest.replace(new RegExp(`\\b${name}\\b`, "g"), " ");
    }
  }
  if (rest.replace(/\b(?:and|or|all|any)\b|[(),]/g, "").trim()) {
    return null;
  }
  if (skills.length) {
    return { skills };
  }
  return abilities.length ? { abilities } : null;
}

// "humanoids and fey", "beasts, giants, and humanoids", "fey creatures",
// "dwarves", "bearfolk", "horses": one word each, in the singular. Null when
// any is more than a word ("humanoids of a higher social rank") or names
// nobody in particular ("anyone but your allies").
const NOBODY_IN_PARTICULAR = new Set(["anyone", "anybody", "everyone", "others", "creature", "creatures", "them"]);
function creatureList(words) {
  const out = [];
  for (const part of words.split(/,\s*(?:and\s+|or\s+)?|\s+(?:and|or)\s+/)) {
    const word = part.trim().toLowerCase().replace(/\s+creatures?$/, "");
    if (!/^[a-z-]+$/.test(word) || NOBODY_IN_PARTICULAR.has(word)) {
      return null;
    }
    out.push(word === "dwarves" ? "dwarf" : word === "elves" ? "elf" : word.replace(/(?<=[^s])s$/, ""));
  }
  return out.length ? out : null;
}

// The key a clause's narrowing words name, {} for none, or null when they
// narrow it in a way no check names.
function qualifierKey(words) {
  const text = words.trim().replace(/^,\s*/, "").toLowerCase();
  if (!text) {
    return {};
  }
  // The ordinary use of the skill, as the hand table reads it.
  if (/^(?:that rely on (?:sight|hearing|hearing or smell|moving silently)|(?:made )?to (?:hide|move silently|remain unheard)|while (?:you )?(?:wear|wearing|hold|holding|carry|carrying)\b[^,]*)$/.test(text)) {
    return {};
  }
  if (/^that rely on smell$/.test(text)) {
    return { about: "smell" };
  }
  if (/^to determine if a creature is lying\b/.test(text)) {
    return { about: "lies" };
  }
  if (/^(?:made )?(?:to climb|to keep your balance|to jump\b|for slippery or difficult surfaces)/.test(text)) {
    return { about: "footing" };
  }
  if (/^(?:made )?to swim(?: or stay afloat)?$/.test(text)) {
    return { about: "swimming" };
  }
  if (/^(?:made )?to (?:grapple|shove)\b/.test(text)) {
    return { about: "grapple_shove" };
  }
  if (/^(?:made )?to pick locks?\b/.test(text)) {
    return { about: "locks" };
  }
  const tracks = /^(?:made )?to (?:track|follow tracks)(?: left by (.+))?$/.exec(text);
  if (tracks) {
    const creatures = tracks[1] ? creatureList(tracks[1]) : [];
    return creatures ? { about: "tracking", ...(creatures.length ? { creatures } : {}) } : null;
  }
  const who =
    /^(?:made |when )?(?:to )?(?:influence or )?interact(?:ing)?(?: socially)? with (.+)$/.exec(text) ??
    /^(?:made )?against (.+)$/.exec(text) ??
    /^(?:you make )?to find (.+)$/.exec(text) ??
    /^when interacting with (.+)$/.exec(text);
  if (who) {
    const creatures = creatureList(who[1]);
    return creatures ? { creatures } : null;
  }
  return null;
}

// The clause after "checks" up to where it ends: the next clause of the
// sentence, a list joined on to it, or the sentence's end. A clause shared
// with saving throws ("ability checks and saving throws made to escape a
// grapple") is narrowed by what follows the saves.
function clauseTail(after) {
  let tail = after;
  const saves = /^\s*and saving throws\b/i.exec(tail);
  if (saves) {
    tail = tail.slice(saves[0].length);
  }
  // A comma ends it only where a new clause starts: "beasts, giants, and
  // humanoids" is one list.
  const end = /;|,\s*(?:and\s+|but\s+)?(?:you|the|it|which|as|such|while|so|even|provided|if|this)\b|\s+and (?:on|you|can|the)\b|\s+but\b/i.exec(tail);
  const qualifier = (end ? tail.slice(0, end.index) : tail).replace(/[.!?"”']+\s*$/, "").trim();
  return { qualifier, rest: end ? tail.slice(end.index) : "" };
}

// The opening clause of a sentence, for what limits the whole of it.
function leadOf(sentence) {
  const text = sentence.replace(/^in addition,\s*/i, "");
  if (/^(?:if|when|once|after|until)\b/i.test(text)) {
    return { ok: false };
  }
  const lead = /^while\b([^,]*),/i.exec(text);
  if (!lead) {
    return { ok: true };
  }
  let words = lead[1];
  const terrain = new RegExp(`\\bin (${TERRAINS.join("|")}) terrain\\b`, "i").exec(words);
  if (terrain) {
    words = words.replace(terrain[0], " ");
  }
  const clean = words.replace(/\bon your person\b/i, " ").replace(/\bwith its hood up\b/i, " ");
  if (!WEARING.test(words) || LIMITING.test(clean)) {
    return { ok: false };
  }
  return { ok: true, ...(terrain ? { terrains: [terrain[1].toLowerCase()] } : {}) };
}

// The check riders one item's description gives, and whether it works from
// the pack ("While it is on your person"). `read` holds the sentences each
// came from, for --explain.
export function parseCheckRiders(desc, category) {
  const riders = [];
  const read = [];
  let carried = false;
  if (/potion|scroll|ammunition|arrow/i.test(category)) {
    return { riders, carried, read };
  }
  for (const sentence of sentencesOf(desc)) {
    if (NOT_STANDING.test(sentence)) {
      continue;
    }
    const lead = leadOf(sentence);
    if (!lead.ok) {
      continue;
    }
    const found = [];
    // Advantage and bonus apart, so "a +1 bonus to AC, and you have
    // advantage on grapple checks" is not read as one bonus to "AC, and ...".
    const clauses = [
      ...sentence.matchAll(/\b(advantage|disadvantage) on\s+((?:(?!\bchecks\b)[^.;])*?)\s*\bchecks\b/gi),
      ...sentence.matchAll(/\+(\d+) bonus to\s+((?:(?!\bchecks\b)[^.;,])*?)\s*\bchecks\b/gi),
    ];
    for (const match of clauses) {
      const advantage = /^(?:dis)?advantage$/i.test(match[1]) ? match[1].toLowerCase() : null;
      const before = sentence.slice(0, match.index);
      // "you have advantage on" and "gain a +5 bonus to": the wearer's own.
      if (!SUBJECT.test(before)) {
        continue;
      }
      const target = checkTarget(match[2]);
      if (!target) {
        continue;
      }
      const { qualifier, rest } = clauseTail(sentence.slice(match.index + match[0].length));
      // "climb or swim": a climb and a swim, each its own key.
      const keys = /^\s*made to climb or swim\s*$/i.test(qualifier) ? [{ about: "footing" }, { about: "swimming" }] : [qualifierKey(qualifier)];
      if (keys.some((key) => key === null)) {
        continue;
      }
      // A clause that already names what it is about keeps its own key.
      const gives = advantage ? { [advantage]: true } : { bonus: Number(match[1]) };
      for (const key of keys) {
        found.push({ ...target, ...gives, ...(lead.terrains ? { terrains: lead.terrains } : {}), ...key });
      }
      // "advantage on Wisdom (Perception) checks and on rolls for
      // initiative" (Rod of Alertness).
      if (advantage && /^\s*and on rolls for initiative\b/i.test(rest)) {
        found.push({ initiative: true, [advantage]: true });
      }
    }
    if (found.length) {
      riders.push(...found);
      read.push(sentence);
      if (/\bon your person\b|\bcarry(?:ing)?\b/i.test(sentence)) {
        carried = true;
      }
    }
  }
  return { riders, carried, read };
}
