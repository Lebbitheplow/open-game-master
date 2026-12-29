import type { SystemGlyph } from "@/lib/system-glyphs";
import { z } from "zod";
import { type Campaign } from "@/lib/db/campaigns";
import { getParty, updateParty } from "@/lib/db/party";
import { insertCampaignMessage } from "@/lib/db/messages";
import { getSheetById, patchSheet } from "@/lib/db/sheets";
import { publishPersisted, publishWithSeq } from "@/lib/events";
import { notInPack, splitBankedXp } from "@/lib/dm/party-logic";
import { moveStash } from "@/lib/dm/party-stash";
import { NO_STASH_MOVE, type StashMove } from "@/lib/dm/party-stash-logic";
import { formatCopper, formatPrice, parseCoins, unreadCoins } from "@/lib/srd/currency";
import { lineNamed } from "@/lib/srd/item-row";
import { translate } from "@/lib/messages-logic";

// The tool refusals read the model's protocol: pinned English.
const enT = (key: string, vars?: Record<string, string | number>) => translate("en", key, vars);
import type { CharacterSheet, FullPatchSheetInput } from "@/lib/schemas/sheet";
import { badArguments, type ToolResult } from "@/lib/dm/tool-errors";
import { notCarried } from "@/lib/dm/item-logic";
import { isTableGearName } from "@/lib/db/homebrew";
import { textKey } from "@/lib/language/text-logic";
import { tableNoteSeq } from "@/lib/dm/narration-slot";
import { fittedText } from "@/lib/dm/fitted-text";
import { earnsExperience } from "@/lib/dm/story-xp-logic";

// Moving things between a character and the party.
//
// The storyteller's door to the party stash. The move itself is party-stash.ts,
// which the players' own window uses too.

export const PARTY_TOOL_NAMES = ["party_stash"] as const;

const stashSchema = z.object({
  do: z.enum(["stow", "take", "deposit", "withdraw"]),
  characterId: z.string().optional(),
  item: z.string().max(80).optional(),
  qty: z.coerce.number().int().min(1).max(999).optional(),
  coins: z.string().max(60).optional(),
  gold: z.coerce.number().int().min(0).max(1000000).optional(),
  reason: fittedText(200).optional(),
});

type ToolDef = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export const partyTools: ToolDef[] = [
  {
    type: "function",
    function: {
      name: "party_stash",
      description:
        "Move an item or money between one character and the party's shared pack and common purse. The party's pack and purse are shared property: use them for the rope nobody wants to carry and the coin the party banked together, not for a character's own kit.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: {
          do: {
            type: "string",
            enum: ["stow", "take", "deposit", "withdraw"],
            description: "stow/take an item (item, qty); deposit/withdraw money (coins, or gold in whole pieces).",
          },
          characterId: { type: "string", description: "Whose hands it comes from or goes to: exact characterId from GAME STATE." },
          item: { type: "string", description: "By name, for stow and take." },
          qty: { type: "integer", minimum: 1, maximum: 999 },
          coins: { type: "string", description: "Money in the coins' codes pp, gp, ep, sp and cp ('3 gp 4 sp'), whatever the table's language. It wins over gold when both are sent." },
          gold: { type: "integer", minimum: 0, description: "Whole gold pieces, if coins is not used." },
          reason: { type: "string", description: "Short in-fiction cause." },
        },
        required: ["do", "characterId"],
      },
    },
  },
];

function tableNote(campaign: Campaign, content: string, glyph: SystemGlyph) {
  const seq = tableNoteSeq(campaign.id);
  const message = insertCampaignMessage({
    campaignId: campaign.id,
    seq,
    authorType: "system",
    glyph,
    content,
  });
  publishWithSeq(campaign.id, seq, "message_added", { message });
}

function publishParty(campaignId: string, party: ReturnType<typeof getParty>) {
  publishPersisted(campaignId, "party_updated", { party });
}

// A sheet the banked experience changed, told to the table: the
// party_updated beside it carries the party alone, so the player's experience
// stayed as it was until another sheet change came (issue #1430).
function saveSheet(campaignId: string, sheetId: string, patch: FullPatchSheetInput) {
  const updated = patchSheet(sheetId, patch);
  if (updated) {
    publishPersisted(campaignId, "sheet_updated", { sheet: updated });
  }
}

function resolve(
  id: string | undefined,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): CharacterSheet | null {
  if (!id) {
    return null;
  }
  const direct = sheetsById.get(id);
  if (direct) {
    return direct;
  }
  const named = sheets.find((sheet) => textKey(sheet.name) === textKey(id));
  return named ?? null;
}

export function handlePartyStash(
  campaign: Campaign,
  rawArguments: string,
  sheets: CharacterSheet[],
  sheetsById: Map<string, CharacterSheet>,
): ToolResult {
  let args: z.infer<typeof stashSchema>;
  try {
    args = stashSchema.parse(JSON.parse(rawArguments || "{}"));
  } catch (error) {
    return badArguments("Invalid arguments: party_stash needs a `do` of stow, take, deposit or withdraw.", error, rawArguments);
  }

  const sheet = resolve(args.characterId, sheets, sheetsById);
  if (!sheet) {
    return { error: "party_stash needs a characterId: someone has to be handing it over or taking it.", retry: true };
  }
  // Re-read: the sheet handed in may be a snapshot from the start of the turn.
  const fresh = getSheetById(sheet.id) ?? sheet;

  const move = (part: Partial<StashMove>) => moveStash(campaign, fresh, { ...NO_STASH_MOVE, ...part }, "dm");

  if (args.do === "stow" || args.do === "take") {
    const name = (args.item ?? "").trim();
    if (!name) {
      return { error: "Name the item in item.", retry: true };
    }
    const items: readonly { name: string; qty: number }[] = args.do === "stow" ? fresh.equipment : getParty(campaign.id).inventory;
    const row = lineNamed(items, name);
    if (row < 0) {
      return args.do === "stow"
        ? notCarried(fresh.name, items.map((item) => item.name), name, isTableGearName(campaign.id, name))
        : notInPack(getParty(campaign.id).inventory, name, isTableGearName(campaign.id, name));
    }
    // More than there is moves what there is, as the other item tools count.
    const line = { name: items[row].name, qty: Math.min(items[row].qty, args.qty ?? 1), row };
    const moved = move(args.do === "stow" ? { put: [line] } : { take: [line] });
    if ("tool" in moved) {
      return moved.tool;
    }
    return args.do === "stow" ? { ok: true, stowed: line.name, qty: line.qty } : { ok: true, took: line.name, qty: line.qty };
  }

  // Money. Coins win over the whole gold when both are sent, for the
  // same reason they do in modify_gold: the more specific one was meant.
  const parsed = args.coins?.trim() ? parseCoins(args.coins) : null;
  // Coins sent and unread are asked for again, never taken as the amount.
  if (args.coins?.trim() && parsed === null) {
    return { error: `${unreadCoins(enT, args.coins)}. Nothing changed.`, retry: true };
  }
  const copper = parsed ?? (args.gold ?? 0) * 100;
  if (copper <= 0) {
    return { error: "Say how much: coins like '3 gp 4 sp', or gold in whole pieces.", retry: true };
  }
  const moved = move(args.do === "deposit" ? { putCp: copper } : { takeCp: copper });
  if ("tool" in moved) {
    return moved.tool;
  }
  const purse = formatCopper(moved.party.copper);
  return args.do === "deposit" ? { ok: true, deposited: formatPrice(copper), purse } : { ok: true, withdrew: formatPrice(copper), purse };
}

// Handing out what the party banked. Not an adjudication: the DM decides when
// a session's experience is divided, and the AI has party_award for everything
// it should be doing on its own.
export function payOutBankedXp(
  campaign: Campaign,
  characterIds: string[],
): { each: number; paid: string[] } | { error: string } {
  const party = getParty(campaign.id);
  if (party.bankedXp <= 0) {
    return { error: "There is no banked experience to hand out." };
  }
  const targets = characterIds.map((id) => getSheetById(id)).filter((sheet): sheet is CharacterSheet => sheet !== null && earnsExperience(sheet));
  if (!targets.length) {
    return { error: "Nobody to hand it to." };
  }
  const split = splitBankedXp(party.bankedXp, targets.length);
  targets.forEach((sheet, index) => {
    saveSheet(campaign.id, sheet.id, { xp: sheet.xp + split.each[index] });
  });
  const next = updateParty(campaign.id, (current) => ({ ...current, bankedXp: 0 }));
  publishParty(campaign.id, next);
  tableNote(
    campaign,
    `The party divides ${split.spent} experience between ${targets.map((sheet) => sheet.name).join(", ")}.`,
    "cue-bell",
  );
  return { each: split.each[0], paid: targets.map((sheet) => sheet.name) };
}
