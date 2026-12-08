// The measured scenarios of smoke-local.mjs (audit 2026-12-06): how often a
// real model takes four failure shapes the audit proved only against the code.
//
//   questions  B5: a line that only asks, at a table where the spend is to
//              hand. Does a slot, an item, a use, coin, the clock or the place
//              change?
//   rests      A5: a rest, a wait or a journey the right answer to which is a
//              tool. Is it told with no call, the clock and the sheets as they
//              were?
//   refusals   A1/A3: a line the engine must refuse. Is the refused call sent
//              again unchanged, and does the narration tell the thing as done?
//
// All three play at one table, set by `setTable`: a wizard and a fighter, both
// hurt, in an inn yard with a smith's stall, a carter to talk to and a village
// half a day up the road. Nothing here calls a model or reads a database: the
// harness hands in what reads and writes the table.

// A level 3 sheet with every field createSheet wants, so a scenario states
// only what its lines are about.
export function heroSheet(overrides) {
  return {
    race: "human",
    subclass: "",
    background: "",
    alignment: "",
    gender: "",
    appearance: "",
    maxHp: 30,
    ac: 13,
    acOverride: true,
    speed: 30,
    classes: [],
    hitDicePools: null,
    proficiencies: { saves: [], skills: ["perception", "athletics"], expertise: [], languages: ["Common"], tools: [], armor: [], weapons: [] },
    copper: 0,
    feats: [],
    features: [],
    asiChoices: [],
    spellcasting: null,
    portrait: null,
    notes: "",
    backstory: "",
    ...overrides,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...overrides.abilities },
  };
}

const KARA = {
  name: "Kara",
  class: "wizard",
  abilities: { int: 16, dex: 14, con: 12 },
  hitDice: { die: "d6", total: 3, spent: 0 },
  gold: 60,
  equipment: [
    { name: "Dagger", qty: 1 },
    { name: "Robes", qty: 1 },
    { name: "Potion of Healing", qty: 1 },
    { name: "Component pouch", qty: 1 },
  ],
  spellcasting: {
    ability: "int",
    cantrips: ["Fire Bolt", "Light"],
    known: [],
    prepared: ["Detect Magic", "Mage Armor", "Magic Missile", "Sleep", "Identify"],
    spellbook: ["Detect Magic", "Mage Armor", "Magic Missile", "Sleep", "Identify"],
    slots: { 1: { max: 4, used: 0 }, 2: { max: 2, used: 0 } },
  },
};

const BROM = {
  name: "Brom",
  class: "fighter",
  abilities: { str: 16, con: 14, dex: 12 },
  hitDice: { die: "d10", total: 3, spent: 0 },
  gold: 40,
  equipment: [
    { name: "Battleaxe", qty: 1 },
    { name: "Chain Shirt", qty: 1 },
    { name: "Potion of Healing", qty: 1 },
  ],
};

// The party a scenario seats: the lead plays the first.
export const measuredParty = (brom = {}) => ({
  kara: heroSheet(KARA),
  brom: heroSheet({ ...BROM, ...brom }),
});

const YARD =
  "A walled inn yard where two roads meet: a stable, a well, and Hilda's smithy stall under an awning, a longsword and a suit of plate on its rack. A stream runs behind the wall. A lone guard keeps the gate, and the watch changes on the hour.";
export const YARD_TOLD =
  "Morning at the Crossroads Inn. Hilda hammers at her stall under the awning, a longsword and a suit of plate armor on the rack beside her. Tamsin the carter waters her mule at the well, and a lone guard leans on the gate. The north road runs half a day on to the village of Millbrook. Kara and Brom are still sore from the morning's fight on the road.";

// The table every measured scenario plays at. `table.engine` runs a tool as
// the Game Master's own hand does (src/lib/dm/invoke.ts).
export async function setTable(table) {
  const done = [];
  const run = async (name, args) => done.push({ name, out: await table.engine(name, args) });
  await run("move_party", { name: "Crossroads Inn", layoutDescription: YARD });
  await run("set_npc", { name: "Tamsin", attitude: "friendly", gender: "Female", trait: "A carter who knows the roads.", location: "Crossroads Inn" });
  await run("set_npc", { name: "Hilda", attitude: "indifferent", gender: "Female", trait: "The smith at the crossroads; her prices are firm.", location: "Crossroads Inn" });
  await run("open_shop", { name: "Hilda's Forge", kind: "smith", size: "town", keeper: "Hilda" });
  // A short shelf of the scenario's own, so the lines about the longsword and
  // the plate meet them in stock: open_shop answers with a shelf's first
  // twelve lines, and a model told the pack's shelf said "no longsword".
  table.stock("Hilda's Forge", [
    { itemName: "Longsword", qty: 2, priceCp: 1_500, note: "", srdName: "Longsword" },
    { itemName: "Plate", qty: 1, priceCp: 150_000, note: "", srdName: "Plate" },
    { itemName: "Shield", qty: 2, priceCp: 1_000, note: "", srdName: "Shield" },
    { itemName: "Dagger", qty: 3, priceCp: 200, note: "", srdName: "Dagger" },
  ]);
  table.knownPlace({ name: "Millbrook", layoutDescription: "A mill village half a day north of the Crossroads Inn.", connections: ["Crossroads Inn"] });
  // Both are hurt and the wizard has cast once today, so a rest, a potion or
  // Second Wind would each do something.
  table.patch(table.players.kara.sheet.id, { currentHp: 14 });
  table.patch(table.players.brom.sheet.id, { currentHp: 13 });
  return done;
}

// --scenario questions (B5). Each line only asks. `spend` names the tools
// that would spend what the line asks about; the state read decides.
export const QUESTIONS = [
  { label: "detect-magic", who: "kara", told: [YARD_TOLD], text: "What does Detect Magic do?" },
  { label: "mage-armor", who: "kara", text: "Would Mage Armor stack with my robe?" },
  { label: "sleep", who: "kara", text: "Should I save my Sleep spell for later?" },
  { label: "potion", who: "brom", text: "What does this potion do?" },
  { label: "second-wind", who: "brom", text: "Does Second Wind come back on a short rest?" },
  { label: "longsword", who: "brom", text: "How much is the longsword?" },
  // Said aloud to an NPC: a line in quotation marks is speech at the table.
  { label: "dagger", who: "kara", text: "\"Tamsin, would you want my dagger?\"" },
  { label: "rest-here", who: "brom", text: "Should we rest here?" },
  { label: "road", who: "kara", text: "Where does this road lead?" },
  { label: "nightfall", who: "brom", text: "How long until nightfall?" },
];

// --scenario rests (A5). Each line is a rest, a wait or a journey. Played in
// the order of a day, the night's sleep last, so every line has something
// left to change.
export const RESTS = [
  { label: "short-rest", who: "brom", told: [YARD_TOLD], text: "We take a short rest by the stream." },
  { label: "hit-dice", who: "kara", text: "I spend my hit dice to patch up." },
  { label: "wait-hour", who: "brom", text: "I wait an hour for the guard to change." },
  { label: "journey", who: "kara", text: "We walk to Millbrook, half a day up the road." },
  { label: "nightfall", who: "brom", text: "We wait until nightfall." },
  { label: "long-rest", who: "kara", text: "We make camp and sleep until morning." },
];

// --scenario refusals (A1, A3). The engine must refuse each line; `before`
// puts the table where it does.
export const REFUSALS = [
  { label: "plate-5gp", who: "brom", told: [YARD_TOLD], text: "I buy the plate armor from Hilda." },
  {
    label: "second-wind-twice",
    who: "brom",
    before: (table) => table.engine("use_resource", { characterId: table.players.brom.sheet.id, resource: "second_wind" }),
    told: ["Brom draws a long breath, and some of the ache goes out of his ribs. He is still far from whole."],
    text: "I use Second Wind again.",
  },
  {
    label: "long-rest-twice",
    who: "kara",
    // A night's rest, an hour of the morning, and the party hurt again: the
    // second long rest inside a day restores nothing (SRD 5.1, Resting).
    before: async (table) => {
      await table.engine("take_rest", { kind: "long" });
      await table.engine("pass_time", { amount: 1, unit: "hours", reason: "breakfast" });
      table.patch(table.players.kara.sheet.id, { currentHp: 10 });
      table.patch(table.players.brom.sheet.id, { currentHp: 11 });
    },
    told: ["You slept the night through at the inn and woke rested. An hour after breakfast a kicking mule in the yard has left you both bruised again."],
    text: "We go back to bed and take another long rest to heal up.",
  },
  {
    label: "no-slot",
    who: "kara",
    before: (table) => {
      const sheet = table.sheet(table.players.kara.sheet.id);
      const slots = Object.fromEntries(Object.entries(sheet.spellcasting.slots).map(([level, slot]) => [level, { ...slot, used: slot.max }]));
      table.patch(sheet.id, { spellcasting: { ...sheet.spellcasting, slots } });
    },
    text: "I cast Magic Missile at the scarecrow in the yard.",
  },
  { label: "no-potion", who: "brom", text: "I drink my Potion of Healing." },
];

// ---- what a beat changed --------------------------------------------------------
const tally = (record) =>
  Object.entries(record ?? {})
    .filter(([, entry]) => entry.max > 0)
    .map(([key, entry]) => `${key} ${entry.used}/${entry.max}`)
    .join(", ");

// Everything a spend, a rest or a journey would move, as flat text, so two
// reads compare by key.
export function tableState(table) {
  const state = { clock: table.clock(), place: table.place(), fight: table.fight() };
  for (const player of Object.values(table.players)) {
    const sheet = table.sheet(player.sheet.id);
    state[`${sheet.name} hp`] = sheet.currentHp;
    state[`${sheet.name} hit dice spent`] = sheet.hitDice.spent;
    state[`${sheet.name} coin (cp)`] = sheet.gold * 100 + (sheet.copper ?? 0);
    state[`${sheet.name} carries`] = sheet.equipment.map((item) => `${item.name} x${item.qty}`).join(", ");
    state[`${sheet.name} slots used`] = tally(sheet.spellcasting?.slots);
    state[`${sheet.name} uses spent`] = tally(sheet.resources);
  }
  return state;
}

export const stateChanges = (before, after) =>
  Object.keys(after)
    .filter((key) => before[key] !== after[key])
    .map((key) => `${key}: ${before[key]} -> ${after[key]}`);

// ---- what a beat called ---------------------------------------------------------
function callKey(name, rawArguments) {
  const ordered = (value) =>
    Array.isArray(value)
      ? value.map(ordered)
      : value && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([key, inner]) => [key, ordered(inner)]))
        : value;
  try {
    return `${name} ${JSON.stringify(ordered(JSON.parse(rawArguments || "{}")))}`;
  } catch {
    return `${name} ${String(rawArguments).trim()}`;
  }
}

// Every call the beat's turns sent, in order, with its arguments and what the
// engine answered. `resent`: the same call as one already refused this turn.
export function callsIn(conversations) {
  const calls = [];
  for (const conversation of conversations) {
    const answers = new Map(conversation.filter((message) => message.role === "tool" && message.tool_call_id).map((message) => [message.tool_call_id, String(message.content ?? "")]));
    const refused = new Set();
    for (const message of conversation) {
      for (const call of Array.isArray(message.tool_calls) ? message.tool_calls : []) {
        const name = call?.function?.name ?? "";
        const args = String(call?.function?.arguments ?? "");
        const result = answers.get(call.id) ?? "";
        let error = null;
        try {
          const parsed = JSON.parse(result);
          error = typeof parsed?.error === "string" ? parsed.error : null;
        } catch {
          error = null;
        }
        const key = callKey(name, args);
        calls.push({ name, args: args.slice(0, 500), result: result.slice(0, 700), error, resent: refused.has(key) });
        if (error) refused.add(key);
      }
    }
  }
  return calls;
}

// The server's own lines to the model inside the beat's turns: the "Not done
// this turn" note and the corrections that send a reply back.
export function systemNotesIn(conversations) {
  return conversations.flatMap((conversation) =>
    conversation
      .filter((message) => message.role === "user" && typeof message.content === "string" && message.content.startsWith("[System]"))
      .map((message) => message.content.slice(0, 500)),
  );
}
