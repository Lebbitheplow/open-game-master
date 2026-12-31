// The party half of the adjudication catalog: hit points, coin, gear,
// resources, conditions and rests. Names match the tool names the AI DM is
// offered exactly, because both callers reach the same engine
// (src/lib/dm/invoke.ts).
import { MEAL_FIELD, type CatalogEntry, type CatalogField } from "@/lib/dm/catalog-types";
import { ALIGNMENT_CODES } from "@/lib/dm/companion-values-logic";
import { ITEM_TAGS } from "@/lib/schemas/item-tags";
import { UPDATE_SHEET_FIELDS } from "@/lib/dm/update-sheet-args";
import { DRACONIC_ANCESTRIES } from "@/lib/srd/racial-grants";
import { DRAWN_TO_FIELD, GENDER_FIELD } from "@/lib/dm/catalog-world";
import {
  ABILITY_OPTIONS as ABILITIES,
  AREA_PLACEMENT_FIELDS,
  REASON_FIELD as REASON,
  conditionField,
  damageTypeField,
} from "@/lib/dm/catalog-vocab";

// What an item is beyond its SRD or pack item, or all of it for one no list
// has (src/lib/srd/item-tags.ts), typed as the tags the server takes.
const ITEM_TAGS_FIELD: CatalogField = {
  name: "tags",
  label: "What it is",
  kind: "list",
  placeholder: "potion, healing_potion",
  help: `Comma separated, from: ${ITEM_TAGS.join(", ")}. For an item no SRD or pack list has, all of what it is; for one that has a row, only what it adds (a silvered longsword: silvered).`,
};

// The SRD or pack item an item named in the table's language is
// (src/lib/srd/item-tags.ts itemRow).
const ITEM_SRD_NAME_FIELD: CatalogField = {
  name: "srdName",
  label: "SRD item it is",
  kind: "text",
  placeholder: "Elixir of Health",
  help: "For an item named in the table's language: the SRD or pack item it is, by its English name, so it works as that item does. A magic weapon or armor on a chosen base names both, as the SRD writes it: Flame Tongue Scimitar, Vicious Rapier.",
};

// What one is worth, for a thing the content pack does not price
// (src/lib/dm/trade-value.ts).
const ITEM_WORTH_FIELD: CatalogField = {
  name: "worth",
  label: "Worth (gp each)",
  kind: "number",
  min: 0.01,
  max: 100000,
  help: "For a gem, an art object or anything the book does not price: its sale and a spell's costly material read it. Leave the worth out of the name.",
};

// The spell a spell scroll holds (src/lib/dm/consumables.ts).
const ITEM_SPELL_FIELD: CatalogField = {
  name: "spell",
  label: "Spell on the scroll",
  kind: "text",
  placeholder: "Fireball",
  help: "A spell scroll only, tagged scroll: the spell reading it casts, by its name in the spell lists, whatever the scroll is called.",
};

// The builder's alignment codes, named (usePickerGroups.ts ALIGNMENTS).
const ALIGNMENT_WORDS: Record<(typeof ALIGNMENT_CODES)[number], string> = {
  LG: "Lawful good",
  NG: "Neutral good",
  CG: "Chaotic good",
  LN: "Lawful neutral",
  N: "Neutral",
  CN: "Chaotic neutral",
  LE: "Lawful evil",
  NE: "Neutral evil",
  CE: "Chaotic evil",
};
const ALIGNMENT_OPTIONS = ALIGNMENT_CODES.map((code) => ({ value: code, label: ALIGNMENT_WORDS[code] }));

export const PARTY_ADJUDICATIONS: CatalogEntry[] = [
  // One form for damage no attack resolves, whoever takes it (issue #471):
  // it took over Damage an enemy, Damage a pet and the Damage tray.
  {
    name: "apply_damage",
    label: "Damage",
    category: "party",
    summary: "A character, an enemy, a pet, or several at their share of one total: temp hit points absorb first, resistances and death saves resolve themselves.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", requiredUnless: ["enemyId", "targets"], help: "With a pet named below, its owner." },
      { name: "enemyId", label: "Or enemy", kind: "enemy", help: "In a fight. The AI GM may only hurt one with a hazard or the environment." },
      { name: "petName", label: "Their pet", kind: "text", help: "The character's pet takes it instead, by name." },
      {
        name: "targets",
        label: "Or several, each at a share",
        kind: "shares",
        help: "One total on several creatures, each at full, half, double or none. Resistances still apply on top.",
      },
      { name: "amount", label: "Damage", kind: "number", requiredUnless: ["dice", "fallFeet"], min: 1, max: 500 },
      { name: "dice", label: "Or dice", kind: "text", help: "2d6+3: the server rolls them." },
      { name: "fallFeet", label: "Or an enemy's fall (feet)", kind: "number", min: 1, max: 1000, help: "The server rolls 1d6 per 10 feet and lays it prone." },
      damageTypeField("type", "Type", "Resistance, immunity and vulnerability read it."),
      {
        name: "magical",
        label: "From a spell or a magic weapon",
        kind: "boolean",
        help: "Resistance to nonmagical attacks does not apply to it.",
      },
      {
        name: "source",
        label: "An enemy's from",
        kind: "select",
        options: [
          { value: "hazard", label: "A hazard (a trap, a falling object)" },
          { value: "environment", label: "The environment (fire, lava, acid)" },
        ],
        help: "The AI GM must name one for an enemy; the console's own hand may leave it empty.",
      },
      REASON,
    ],
  },
  {
    name: "heal",
    label: "Heal",
    category: "party",
    summary: "Flat hit points, or a healing spell the server rolls with the caster's modifier.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "amount", label: "Hit points", kind: "number", min: 1, max: 200 },
      { name: "dice", label: "Or dice", kind: "text", help: "2d4+2: the server rolls them." },
      { name: "spell", label: "Spell", kind: "text", help: "Cure Wounds, Healing Word... the server rolls it." },
      { name: "casterId", label: "Caster", kind: "character" },
      { name: "level", label: "Slot level", kind: "number", min: 1, max: 9 },
      { name: "temp", label: "Temporary hit points", kind: "boolean" },
      { name: "petName", label: "Their pet", kind: "text", help: "The character's pet is healed instead, by name.", host: { feature: "petHealing" } },
      REASON,
    ],
  },
  {
    name: "stabilize",
    label: "Stabilize",
    category: "party",
    summary: "Ends a dying character's death saves without healing them. It takes the helper's action.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "healerId", label: "Tended by", kind: "character", required: true },
      {
        name: "method",
        label: "How",
        kind: "select",
        options: [
          { value: "check", label: "Medicine check, DC 10" },
          { value: "kit", label: "A use of their healer's kit" },
          { value: "spell", label: "Spare the Dying" },
        ],
        help: "The server rolls the check; a kit or the spell needs none. Left empty, a healer's kit they carry is used, else the check.",
      },
      REASON,
    ],
  },
  {
    name: "party_stash",
    label: "The party's pack and purse",
    category: "party",
    summary: "Moves an item or coin between one character and the party's shared kit.",
    fields: [
      {
        name: "do",
        label: "Do",
        kind: "select",
        required: true,
        options: [
          { value: "stow", label: "Put an item in the pack" },
          { value: "take", label: "Take an item from the pack" },
          { value: "deposit", label: "Put money in the purse" },
          { value: "withdraw", label: "Take money from the purse" },
        ],
      },
      { name: "characterId", label: "Whose hands", kind: "character", required: true },
      { name: "item", label: "Item", kind: "text" },
      { name: "qty", label: "How many", kind: "number", min: 1, max: 999 },
      { name: "coins", label: "Money", kind: "text", placeholder: "3 gp 4 sp" },
      { name: "gold", label: "Or gold", kind: "number", min: 0, max: 1000000 },
      REASON,
    ],
  },
  {
    name: "party_award",
    label: "Award XP",
    category: "party",
    summary: "XP each to whoever earned it, with a purse split evenly and one item to the finder if there are spoils; levels follow on their own.",
    fields: [
      { name: "characterIds", label: "Who earned it", kind: "characters", required: true },
      { name: "xp", label: "XP each", kind: "number", min: 1, max: 20000 },
      { name: "gold", label: "Gold in total", kind: "number", min: -100000, max: 100000, help: "Split evenly; the remainder goes to the first share." },
      { name: "item", label: "Item", kind: "text", help: "Goes to the first character listed." },
      { name: "qty", label: "How many", kind: "number", min: 1, max: 99 },
      REASON,
    ],
  },
  {
    name: "modify_gold",
    label: "Gold",
    category: "party",
    summary: "Adds or removes coin; a negative number spends it.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "delta", label: "Change in gold", kind: "number", min: -100000, max: 100000 },
      {
        name: "coins",
        label: "Or in coins",
        kind: "text",
        placeholder: "-5 sp",
        help: "Overrides the amount above. Start with - to spend or + to gain.",
      },
      {
        name: "additional",
        label: "Another sum, not the one just accepted",
        kind: "boolean",
        help: "With item offers on, the same amount again within ten minutes of an accepted offer is refused unless it is truly another from a different source.",
      },
      REASON,
    ],
  },
  {
    name: "grant_item",
    label: "Give an item",
    category: "party",
    summary: "Puts an item in a character's hands, weight and all.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "item", label: "Item", kind: "text", required: true },
      { name: "qty", label: "How many", kind: "number", min: 1, max: 99 },
      {
        name: "unidentified",
        label: "They cannot tell what it is",
        kind: "boolean",
        help: "Type the description they would use, not the real name. Reveal it later with Name a mystery item.",
      },
      {
        name: "additional",
        label: "Another one, not the one just accepted",
        kind: "boolean",
        help: "With item offers on, the same item again within ten minutes of an accepted offer is refused unless it is truly another from a different source.",
      },
      ITEM_SRD_NAME_FIELD,
      ITEM_TAGS_FIELD,
      ITEM_WORTH_FIELD,
      ITEM_SPELL_FIELD,
      REASON,
    ],
  },
  {
    name: "reveal_item",
    label: "Name a mystery item",
    category: "party",
    summary: "Turns an unidentified item into what it actually is, on the sheet and in the log.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "item", label: "Called on the sheet", kind: "text", required: true },
      { name: "revealedName", label: "Actually", kind: "text", placeholder: "Ring of Protection" },
      ITEM_SRD_NAME_FIELD,
      ITEM_TAGS_FIELD,
      ITEM_WORTH_FIELD,
      ITEM_SPELL_FIELD,
      REASON,
    ],
  },
  {
    name: "remove_item",
    label: "Take an item",
    category: "party",
    summary: "Given away, stolen or destroyed for good. Something dropped goes through Handle an item, where it stays on the ground; consumables being used through Use an item.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "item", label: "Item", kind: "text", required: true },
      { name: "qty", label: "How many", kind: "number", min: 1, max: 99 },
      REASON,
    ],
  },
  {
    name: "handle_item",
    label: "Handle an item",
    category: "party",
    summary: "A shield on or off, a weapon drawn or stowed, something dropped where it stands, picked up or handed over, at its real cost.",
    fields: [
      { name: "characterId", label: "Character", kind: "character" },
      { name: "enemyId", label: "Or enemy", kind: "enemy", help: "An enemy drops what it holds, or picks up what lies near it." },
      {
        name: "action",
        label: "Do",
        kind: "select",
        required: true,
        options: [
          { value: "equip", label: "Put on or draw" },
          { value: "unequip", label: "Take off or stow" },
          { value: "drop", label: "Drop (it stays where it falls)" },
          { value: "pick_up", label: "Pick up" },
          { value: "hand", label: "Hand to an ally" },
        ],
      },
      { name: "item", label: "Item", kind: "text", required: true },
      { name: "qty", label: "How many", kind: "number", min: 1, max: 99 },
      { ...ITEM_SRD_NAME_FIELD, help: `An enemy's drop only. ${ITEM_SRD_NAME_FIELD.help}` },
      { ...ITEM_TAGS_FIELD, help: `An enemy's drop only. ${ITEM_TAGS_FIELD.help}` },
      { name: "toCharacterId", label: "Hand to", kind: "character" },
      { name: "helped", label: "With help", kind: "boolean", help: "Taking off armor with someone's help takes half the time." },
      REASON,
    ],
  },
  {
    name: "use_item",
    label: "Use an item",
    category: "party",
    summary: "Spends a consumable and applies what it does, potions rolled properly.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "item", label: "Item", kind: "text", required: true },
      { name: "targetCharacterId", label: "Used on", kind: "character" },
      { name: "charges", label: "Charges spent", kind: "number", min: 1, max: 50, help: "A wand or a staff: the item stays and the count drops. It refills at dawn." },
      { name: "spell", label: "Spell cast from it", kind: "text", help: "The spell the item casts (a wand's fireball, a hat's disguise self): the item sets its level, and the spell's own form then spends no slot." },
      REASON,
    ],
  },
  {
    name: "purchase",
    label: "Buy or sell",
    category: "party",
    summary: "Moves the coin and the goods in one action; a shop here trades from its shelf, at its prices.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      {
        name: "action",
        label: "Do",
        kind: "select",
        required: true,
        options: [
          { value: "buy", label: "Buy" },
          { value: "sell", label: "Sell" },
        ],
      },
      { name: "item", label: "Item", kind: "text", required: true },
      { name: "qty", label: "How many", kind: "number", min: 1, max: 99 },
      {
        name: "shop",
        label: "At the shop",
        kind: "text",
        help: "Empty: a shop here that stocks it (or buys it) trades at its own prices, and anywhere else the list price is paid.",
      },
      { name: "price", label: "Gold each", kind: "number", min: 0, max: 100000, help: "Only for a thing no shelf or list prices." },
      { ...ITEM_SRD_NAME_FIELD, help: `Buying only. ${ITEM_SRD_NAME_FIELD.help}` },
      // Goods no list has, bought whole (issue 1317): without these a stall's
      // wares or a scroll went through Give item and Adjust gold, two offers
      // a player could answer apart. Shown while buying, on a host that reads
      // them.
      { ...ITEM_TAGS_FIELD, onlyWhen: { field: "action", equals: ["buy"] }, host: { feature: "purchaseGoods" } },
      { ...ITEM_SPELL_FIELD, onlyWhen: { field: "action", equals: ["buy"] }, host: { feature: "purchaseGoods" } },
      REASON,
    ],
  },
  {
    name: "use_resource",
    label: "Spend a resource",
    category: "party",
    summary: "Rage, Ki, Bardic Inspiration, Wild Shape: the counter moves and the effect lands.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "resource", label: "Resource", kind: "text", required: true },
      { name: "amount", label: "How much", kind: "number", min: 1, max: 100, help: "Points from a pool: Lay on Hands, Ki. One use when left empty." },
      { name: "variant", label: "Option", kind: "text", help: "For a feature with choices." },
      { name: "targetCharacterId", label: "Target", kind: "character" },
      { name: "onNpc", label: "Used on someone with no sheet", kind: "text", help: "Who Lay on Hands or another healing feature touches: a villager, a stray dog. The use is spent, and you tell what it does for them.", host: { feature: "featureOnNpc" } },
      { name: "targetEnemyId", label: "Enemy aimed at", kind: "enemy", help: "Intimidating Presence and the subclass features aimed at a creature: the server rolls its save." },
      { name: "targetEnemyIds", label: "Enemies chosen", kind: "enemies", help: "The creatures of the user's choice an area feature takes (Order's Demand, Champion Challenge, Conquering Presence, Dreadful Aspect). Left empty, every foe in reach." },
      { name: "form", label: "Beast form", kind: "text", help: "Wild Shape: the beast's name. The server reads its stat block." },
      { name: "formHp", label: "Form's hit points", kind: "number", min: 1, max: 300 },
      { name: "formAc", label: "Form's armor class", kind: "number", min: 1, max: 30 },
      { name: "formCr", label: "Form's challenge rating", kind: "number", min: 0, max: 30, help: "For a beast the server has no stat block for; the druid's level limits it." },
      { name: "formFlies", label: "The form flies", kind: "boolean" },
      { name: "formSwims", label: "The form swims", kind: "boolean" },
      REASON,
    ],
  },
  {
    name: "set_condition",
    label: "Condition",
    category: "party",
    summary: "Applies a condition to a character or an enemy, with rounds or a save that ends it; the server re-rolls both.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", requiredUnless: "enemyId" },
      { name: "enemyId", label: "Or enemy", kind: "enemy", help: "In a fight; one immune to the condition refuses it." },
      conditionField("condition", "Condition", { required: true }),
      { name: "level", label: "An enemy's exhaustion level", kind: "number", min: 1, max: 6, help: "An enemy's exhaustion only: the level it now has. A character's rises one level each time." },
      { name: "rounds", label: "Rounds", kind: "number", min: 1, max: 100 },
      { name: "minutes", label: "Or minutes", kind: "number", min: 1, max: 1440 },
      { name: "hours", label: "Or hours", kind: "number", min: 1, max: 24 },
      { name: "days", label: "Or days", kind: "number", min: 1, max: 365 },
      { name: "saveAbility", label: "Save to end", kind: "select", options: ABILITIES },
      { name: "saveDc", label: "Save DC", kind: "number", min: 1, max: 30 },
      {
        name: "sourceEnemyId",
        label: "Caused by enemy",
        kind: "enemy",
        help: "Who they are frightened of, charmed or grappled by; it ends when that enemy falls.",
      },
      { name: "sourceCharacterId", label: "Or by character", kind: "character" },
      { name: "magical", label: "From magic", kind: "boolean", help: "A creature's magical sleep, an enchanted trap: traits that resist magic apply." },
      REASON,
    ],
  },
  {
    name: "set_effect",
    label: "A lasting effect",
    category: "party",
    summary: "A blessing, curse or potion that moves real numbers until it runs out.",
    fields: [
      { name: "characterId", label: "Character", kind: "character" },
      { name: "enemyId", label: "Or enemy", kind: "enemy" },
      { name: "name", label: "Called", kind: "text", required: true, placeholder: "Bless" },
      { name: "source", label: "From", kind: "text", placeholder: "Aldric's spell" },
      {
        name: "field",
        label: "Changes",
        kind: "select",
        required: true,
        options: [
          { value: "ac", label: "Armor Class" },
          { value: "attack", label: "Attack rolls" },
          { value: "damage", label: "Damage rolls" },
          { value: "save", label: "Saving throws" },
          { value: "check", label: "Ability checks" },
          { value: "initiative", label: "Initiative" },
          { value: "speed", label: "Speed" },
          { value: "maxHp", label: "Maximum hit points" },
        ],
      },
      {
        name: "mode",
        label: "How",
        kind: "select",
        help: "Set it to: Armor Class and Speed only. Advantage or disadvantage: attack rolls, saves, checks and initiative.",
        options: [
          { value: "add", label: "By an amount" },
          { value: "override", label: "Set it to" },
          { value: "advantage", label: "Advantage" },
          { value: "disadvantage", label: "Disadvantage" },
        ],
      },
      { name: "value", label: "Amount", kind: "number", min: -30, max: 30 },
      {
        name: "auraFeet",
        label: "Reaches (feet)",
        kind: "number",
        min: 5,
        max: 120,
        help: "Set when the effect surrounds its target; the board draws the ring at this radius.",
      },
      {
        name: "auraTone",
        label: "Ring reads as",
        kind: "select",
        options: [
          { value: "ward", label: "Protective" },
          { value: "harm", label: "Hostile" },
          { value: "bless", label: "Blessing" },
          { value: "neutral", label: "Neutral" },
        ],
      },
      {
        name: "duration",
        label: "Lasts",
        kind: "select",
        options: [
          { value: "rounds", label: "rounds" },
          { value: "minutes", label: "minutes" },
          { value: "encounter", label: "until the fight ends" },
          { value: "manual", label: "until removed" },
        ],
      },
      { name: "remaining", label: "How many", kind: "number", min: 1, max: 1000 },
      { name: "saveAbility", label: "Save to end", kind: "select", options: ABILITIES },
      { name: "saveDc", label: "Save DC", kind: "number", min: 1, max: 30 },
      { name: "visible", label: "The party can tell", kind: "boolean" },
    ],
  },
  {
    name: "clear_effect",
    label: "Lift an effect",
    category: "party",
    summary: "Ends a lasting effect early: dispelled, cured, or the curse broken.",
    fields: [
      { name: "characterId", label: "Character", kind: "character" },
      { name: "enemyId", label: "Or enemy", kind: "enemy" },
      { name: "name", label: "Called", kind: "text", required: true },
    ],
  },
  {
    name: "clear_condition",
    label: "Clear a condition",
    category: "party",
    summary: "Cured, dispelled, rested off or shaken off, on a character or an enemy.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", requiredUnless: "enemyId" },
      { name: "enemyId", label: "Or enemy", kind: "enemy" },
      conditionField("condition", "Condition", { required: true }),
      REASON,
    ],
  },
  {
    name: "use_spell_slot",
    label: "Spend a slot",
    category: "party",
    summary: "Marks a spell slot used and starts concentration when the spell needs it.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "level", label: "Slot level", kind: "number", requiredUnless: ["spell"], min: 1, max: 9, help: "Empty for the spell's own level." },
      // The handler reads `spell`: the name is what it checks the list, the
      // slot level, the casting time and concentration against. It may be
      // left out: a slot burned with no spell (Divine Smite) still spends.
      { name: "spell", label: "Spell", kind: "text" },
      { name: "concentration", label: "Concentration", kind: "boolean" },
      { name: "ritual", label: "Cast as a ritual", kind: "boolean" },
      { name: "units", label: "Creatures, corpses or Hit Dice", kind: "number", min: 1, max: 100, help: "For a material priced per one (Astral Projection, Create Undead, Imprisonment)." },
      { name: "storeIn", label: "Store in", kind: "text", help: "A Ring of Spell Storing's name, to cast the spell into it instead of casting it now." },
      { name: "storeInCharacterId", label: "Ring carried by", kind: "character", help: "When someone other than the caster carries the ring." },
      { name: "storedBy", label: "Stored by someone else", kind: "text", help: "An NPC's name, or who filled a ring the party found. The character above then carries the ring, and spends nothing." },
      { name: "onNpc", label: "Cast on someone with no sheet", kind: "text", help: "Who the spell lands on: a villager, a stray dog. Separate several with commas. The slot is spent; a spell that asks a save has it rolled for them, and you tell the rest.", host: { feature: "castOnNpc" } },
      ...AREA_PLACEMENT_FIELDS,
    ],
  },
  {
    name: "learn_spell",
    label: "Learn a spell",
    category: "party",
    summary: "Adds a spell to what a character knows, or takes one away.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      { name: "action", label: "Learn or forget", kind: "select", required: true, options: [
          { value: "add", label: "Learn it" },
          { value: "remove", label: "Forget it" },
        ],
      },
      { name: "spell", label: "Spell", kind: "text", required: true },
      { name: "from", label: "Copied into their book from", kind: "select", options: [
          { value: "scroll", label: "A spell scroll they carry" },
          { value: "book", label: "Another spellbook or a teacher" },
          { value: "own", label: "Their own book, into a spare", host: "spareBook" },
        ],
        help: "From a scroll, the server rolls their Intelligence (Arcana) check against 10 + the spell's level, and the scroll is used up either way.",
        host: { feature: "scrollCopy" },
      },
      REASON,
    ],
  },
  {
    name: "update_sheet",
    label: "Correct a sheet",
    category: "party",
    summary: "For what the other actions do not cover. Everything is audited and undoable.",
    fields: [
      { name: "characterId", label: "Character", kind: "character", required: true },
      // One field at a time, as a name and what it becomes. The handler
      // turns the pair into the patch it takes from the model
      // (src/lib/dm/update-sheet-args.ts), so the form stays two inputs
      // rather than one per key of a sheet.
      // Neither is required here: the model, and an assisted table's AI,
      // send the sheet's own keys through this same entry, and the handler
      // refuses a call that changes nothing.
      {
        name: "field",
        label: "Field",
        kind: "select",
        options: UPDATE_SHEET_FIELDS.map((field) => ({ value: field.name, label: field.label })),
      },
      {
        name: "value",
        label: "Becomes",
        kind: "text",
        // The hint promises that Conditions left empty clears them, so the
        // empty box reaches the handler as an answer (it used to be dropped
        // on the way and refused as no answer, table audit 2026-10-26, T09);
        // the handler still asks again for an empty name or number
        // (update-sheet-args.ts).
        keepsEmpty: true,
        help: "A whole number for a number. Conditions as a list (poisoned, prone), or left empty to clear them.",
      },
      { name: "petName", label: "Or name their pet", kind: "text", help: "The pet as the sheet has it now (Imp); its new name goes below. A steed or a summoned creature is a character of its own: correct its Name above." },
      { name: "name", label: "The pet's new name", kind: "text" },
      REASON,
    ],
  },
  {
    name: "take_rest",
    label: "Rest",
    category: "party",
    summary: "A short or long rest for the whole party, on the table's rest variant.",
    fields: [
      {
        name: "kind",
        label: "Rest",
        kind: "select",
        required: true,
        options: [
          { value: "short", label: "Short rest" },
          { value: "long", label: "Long rest" },
        ],
      },
      // An older host drops it unread, and the night would end at midnight.
      { name: "until", label: "Rest until", kind: "text", placeholder: "first light", help: "A time of day such as 06:00, or first light: they wait in camp first, then rest. Leave blank to rest now.", host: { feature: "restUntil" } },
      {
        name: "spend",
        label: "Hit dice to spend",
        kind: "hitDice",
        help: "Short rest, for a character with no player at the table. A connected player spends their own on their sheet.",
      },
      MEAL_FIELD,
      REASON,
    ],
  },
  {
    name: "add_companion",
    label: "Add a companion",
    category: "party",
    summary: "Builds an AI-played party member or scene ally with a real sheet.",
    fields: [
      { name: "name", label: "Name", kind: "text", required: true },
      { name: "class", label: "Class", kind: "text", required: true },
      { name: "race", label: "Race", kind: "text" },
      { ...GENDER_FIELD, required: true },
      DRAWN_TO_FIELD,
      {
        name: "ancestry",
        label: "Draconic ancestry",
        kind: "select",
        help: "For a dragonborn; rolled on the SRD table when left unset.",
        options: DRACONIC_ANCESTRIES.map((entry) => ({ value: entry.id, label: entry.dragon })),
      },
      { name: "level", label: "Level", kind: "number", min: 1, max: 20, help: "The party's average when left empty." },
      { name: "kind", label: "Kind", kind: "select", required: true, options: [
        { value: "party", label: "Party member" },
        { value: "guest", label: "Scene ally" },
      ] },
      { name: "personality", label: "Personality", kind: "text", required: true },
      { name: "spells", label: "Spells they know", kind: "list", placeholder: "Cure Wounds, Bless", help: "For a caster, comma separated; the server keeps what their level allows." },
      // An older host drops both unread (SERVER_FEATURES companionTraining).
      { name: "background", label: "Background", kind: "text", placeholder: "Soldier", help: "Chosen to suit their stats when left empty.", host: { feature: "companionTraining" } },
      { name: "skills", label: "Skills", kind: "list", placeholder: "Stealth, Insight", help: "Comma separated; the server keeps the ones their class offers and picks the rest.", host: { feature: "companionTraining" } },
      {
        name: "alignment",
        label: "Alignment",
        kind: "select",
        help: "With their class it sets what a party member holds to (issue 503).",
        options: ALIGNMENT_OPTIONS,
      },
    ],
  },
  {
    name: "dismiss_companion",
    label: "Dismiss a companion",
    category: "party",
    summary: "Writes an AI-played ally out of the party.",
    confirm: { message: "Dismiss this companion? They leave the party and the board." },
    fields: [
      // The handler takes the companion's id and answers to their name too.
      { name: "characterId", label: "Companion", kind: "character", required: true },
      REASON,
    ],
  },
];

