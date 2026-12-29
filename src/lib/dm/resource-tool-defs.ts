// The tool definitions the model sees for the resource engine (use_item,
// purchase, use_resource). Kept apart from the handlers in resource-tools.ts:
// mutations.ts spreads this list while it loads, and the handlers' imports
// reach back to mutations.ts through the clock, so the list must not wait on
// them. purchase is every trade (issue #471): a shop's sale reaches the shop
// (src/lib/dm/shop-tools.ts tradeCall).

import { waypointProperty } from "@/lib/dm/waypoint-logic";

export type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const resourceTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "use_item",
      description:
        "Resolve a character using up ONE consumable they carry (potion, scroll, ration, torch); one taken in the same action (from a chest, off a fallen foe) is given with grant_item first. In a fight it is the Use an Object action; a flask thrown at a creature is an attack, made with pc_attack. Kept items (weapons, armor) are refused, unless they cast a spell. Never narrate a consumable's use without calling it.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          item: { type: "string", description: "Item name from their equipment." },
          targetCharacterId: {
            type: "string",
            description: "Who receives the effect when fed to someone else: exact characterId from GAME STATE. Default: the user.",
          },
          charges: {
            type: "integer",
            minimum: 1,
            maximum: 50,
            description:
              "For an item with charges (a wand, a staff, a once-a-day power): how many this use spends. The server keeps the count and refuses a use the item cannot pay for.",
          },
          spell: {
            type: "string",
            description:
              "The spell the item casts (Wand of Fireballs: Fireball) or the property used (Thunderclap). A Ring of Spell Storing casts one it holds; a scroll needs none.",
          },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["characterId", "item"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "purchase",
      description:
        "Resolve a character buying or selling items in one audited step. A shop standing here that stocks the item (or buys it) trades from its own shelf at its own prices; anywhere else the list price is paid, and a seller gets half. Goods no list has, a scroll too, are bought here with price and tags: coin and goods move together.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          ...waypointProperty,
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          action: { type: "string", enum: ["buy", "sell"] },
          shop: {
            type: "string",
            description: "A shop in SHOPS HERE the party picks. Omit it and the server picks one that stocks (or buys) it.",
          },
          // As grant_item's: no additionalProperties on the entries, and a
          // price's bounds left to the handler's schema, for the compact
          // first call of a 16K window (src/lib/dm/mutations.ts).
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                item: { type: "string", description: "Item name, without its price." },
                qty: { type: "integer", minimum: 1, maximum: 99 },
                srdName: {
                  type: "string",
                  description:
                    "The SRD or pack item's English name ('Longsword') when item is in other words. Sent with the first call, as the server prices an item by it alone.",
                },
                price: { type: "number", description: "Gold each, for a thing no shelf or list prices." },
                // What goods no list has are, and a scroll's spell (issue
                // 1317), as grant_item's: the handler's schema holds a tag to
                // the list, which a 16K window has no room to spell out. The
                // compact set leaves both off (tool-profiles.ts COMPACT_OMITS)
                // and the gate's refusal names them.
                tags: { type: "array", items: { type: "string" }, description: "As grant_item's." },
                spell: { type: "string", description: "A scroll's spell." },
              },
              required: ["item"],
            },
          },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["characterId", "action", "items"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "use_resource",
      description:
        "Resolve a character spending a limited-use class feature tracked in their Resources list, or a subclass feature the server resolves (resource). It refuses at 0 uses left.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          characterId: { type: "string", description: "Exact characterId from GAME STATE." },
          resource: {
            type: "string",
            description:
              "Resource name from their Resources list ('Rage', 'Ki Points'). Subclass features the server resolves go by their own name, no counter needed: Kensei's Shot, Shadow Step, Symbiotic Entity, Visage of the Astral Self, Sharpen the Blade (amount), Planar Warrior, Otherworldly Wings, Umbral Form, Fanatical Focus, Summon Wildfire Spirit, Slayer's Prey (targetEnemyId), Gathered Swarm (variant 'push', targetEnemyId), Arcane Jolt (variant 'burn' and targetEnemyId, or 'heal' and targetCharacterId), Peerless Skill, Quivering Palm (targetEnemyId; again to end the vibrations), Draconic Presence (variant 'fear' or 'charm'), Dragon Wings (out, or away again), Elemental Affinity (1 sorcery point: an hour's resistance), Hide in Plain Sight, Primeval Awareness (amount: the slot level).",
          },
          amount: {
            type: "integer",
            minimum: 1,
            maximum: 100,
            description: "Uses or points to spend. Default: 1. Lay on Hands spends HP from its pool.",
          },
          targetCharacterId: {
            type: "string",
            description:
              "Who a feature that touches someone else is aimed at: exact characterId from GAME STATE. E.g. Lay on Hands, Bardic Inspiration. Default: the user.",
          },
          onNpc: { type: "string", description: "Who a healing feature is used on when they have no sheet. A villager or a stray dog, by name, instead of targetCharacterId." },
          targetEnemyId: {
            type: "string",
            description:
              "The creature a feature is aimed at: exact enemyId from GAME STATE. Intimidating Presence and the subclass features aimed at a creature use it (Touch of the Long Death, Psychic Blades, Unsettling Words, Hound of Ill Omen, Versatile Trickster, Mighty Impel, Elemental Fury, Storm Aura's sea, Insightful Fighting, Cauterizing Flames' burn): the server rolls their saves and damage.",
          },
          targetEnemyIds: {
            type: "array",
            items: { type: "string" },
            description: "The creatures of the user's choice an area feature takes, exact enemyIds. Default: every foe in reach.",
          },
          form: {
            type: "string",
            description: "Wild Shape only: the beast being assumed ('dire wolf').",
          },
          variant: {
            type: "string",
            description:
              "The chosen option; Ki Points: 'patient defense', 'step of the wind'. Features with a choice: Starry Form's archer/chalice/dragon, Spirit Totem's bear/hawk/unicorn; Totem Spirit or Transmuter's Stone, outside a fight. Flurry of Blows is pc_attack's attacks with feature \"Flurry of Blows\"; 'step of the wind dash' to Dash. The server spends the ki and the bonus action and applies the effect.",
          },
          formHp: {
            type: "integer",
            minimum: 1,
            maximum: 300,
            description: "Wild Shape only: the beast form's HP from its stat block.",
          },
          formAc: {
            type: "integer",
            minimum: 1,
            maximum: 30,
            description: "Wild Shape only: the beast form's armor class.",
          },
          formCr: {
            type: "number",
            minimum: 0,
            maximum: 30,
            description:
              "Wild Shape only, for a beast the server lacks: its challenge rating (0.25 for 1/4). Take it from its stat block. The druid's level caps it.",
          },
          formFlies: {
            type: "boolean",
            description: "Wild Shape only, for a beast the server lacks: it has a flying speed.",
          },
          formSwims: {
            type: "boolean",
            description: "Wild Shape only, for a beast the server lacks: it has a swimming speed.",
          },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["characterId", "resource"],
      },
    },
  },
];
