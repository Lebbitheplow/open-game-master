import { z } from "zod";
import type { Campaign } from "@/lib/db/campaigns";
import { getCurrentLocation } from "@/lib/db/locations";
import { roadAt } from "@/lib/dm/march-place";
import { populateSettlement } from "@/lib/dm/settlement";
import { SETTLEMENT_SIZES, SETTLEMENT_TERRAINS } from "@/lib/overworld/settlement";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";

// The generate_settlement tool (docs/vtt-parity-implementation-plan.md
// 12.1): when the party arrives somewhere the world has not written, the
// model asks for a place and the server writes one it can then narrate.

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const SETTLEMENT_TOOL_NAMES = ["generate_settlement"] as const;

export const settlementTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "generate_settlement",
      description:
        "Populate the village or town the party is in when nothing is written for it, once on arrival somewhere new: the server invents its people, its shops, two rumours and a hook. The people join the cast, the shops come stocked, the rumours as a roll table; the hook is yours alone. Then narrate from the result and GAME STATE.",
      parameters: {
        type: "object",
        properties: {
          size: { type: "string", enum: [...SETTLEMENT_SIZES] },
          terrain: { type: "string", enum: [...SETTLEMENT_TERRAINS] },
        },
      },
    },
  },
];

const schema = z.object({ size: z.string().optional(), terrain: z.string().optional() });

export function handleGenerateSettlement(campaign: Campaign, rawArguments: string): ToolResult {
  let args: z.infer<typeof schema>;
  try {
    args = schema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: generate_settlement takes an optional size and terrain.", error, rawArguments);
  }
  const location = getCurrentLocation(campaign.id);
  if (!location) {
    return { error: "The party is nowhere yet; call move_party first.", retry: true };
  }
  // The town a coach had reached was peopled on the road itself: six people
  // and two shops of "The Open Road" (live session, 2027-01-02).
  if (roadAt(campaign.id, location.id)) {
    return { error: `They are on the way still, at ${location.name}, and nobody lives there. Nothing was recorded. Where they have reached a town, call move_party with its name first, then this.`, retry: true };
  }
  const outcome = populateSettlement(campaign, location, { size: args.size, terrain: args.terrain });
  if ("error" in outcome) {
    return outcome;
  }
  const { settlement, place } = outcome;
  return {
    ok: true,
    place: settlement.name,
    // Built on the town, when the party stands in one of its houses.
    ...(place.id !== location.id ? { builtOn: `${place.name}, which ${location.name} is part of: the people and the shops are the town's, at hand from its streets.` } : {}),
    layout: settlement.layoutDescription,
    people: settlement.npcs.map((npc) => `${npc.name} (${npc.role}, ${npc.attitude}): ${npc.trait}`),
    shops: settlement.shops.map((shop) => `${shop.name} (${shop.kind}, kept by ${shop.keeper})`),
    rumours: settlement.rumours.map((entry) => entry.text),
    hook: `${settlement.hook.title}: ${settlement.hook.body}`,
  };
}
