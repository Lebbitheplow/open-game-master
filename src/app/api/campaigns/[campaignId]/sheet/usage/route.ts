import { z } from "zod";
import { capsFor, isErrorResponse, isLead, requireMember } from "@/lib/campaign-api";
import { refuseDuringBreak } from "@/lib/dm/table-break";
import { allocateSeq, campaignSeats, getCampaignById } from "@/lib/db/campaigns";
import { getActiveEncounter } from "@/lib/db/encounters";
import { getSheetById, getSheetForUser, patchSheet } from "@/lib/db/sheets";
import { insertSheetAudit } from "@/lib/db/sheet-audit";
import type { FullPatchSheetInput } from "@/lib/schemas/sheet";
import { publishPersisted } from "@/lib/events";
import { spendAction } from "@/lib/dm/action-budget";
import { attacksAllowedFor, budgetFor, storeBudget } from "@/lib/dm/turn-budget";
import { canAct } from "@/lib/dm/can-act";
import { enemiesAhead, heldTurnLine, heldTurnRefusal } from "@/lib/dm/held-turn";
import { dominatedRefusal } from "@/lib/dm/companion-command";
import { recordManualTicks } from "@/lib/dm/manual-ticks";
import { engineLine } from "@/lib/i18n/engine-lines";
import { requestT } from "@/lib/request-locale";
import { cannotDoff } from "@/lib/srd/cursed-items";
import { attunementRefusal, gearChanges, gearPatch, usageLowers, usageSpendsHitDice } from "@/lib/dm/usage-rules";
import { acBreakdownFor } from "@/lib/srd";
import { armorChangeMinutes } from "@/lib/dm/don-doff";
import { gearKindOf, guessedRehand, guessStands, handsFor, handsFullError, handsFullFor, handSwaps, rehandIsAChoice, rehandLine, spendInteraction, type HandsFull } from "@/lib/dm/gear-hands";
import { dualWields } from "@/lib/dm/attack-rules";
import { hasFastHands } from "@/lib/dm/bonus-routes";
import { advanceClock } from "@/lib/db/clock";
import { settleCompanionLeaving } from "@/lib/dm/departure-turn";
import { hasHumanDm } from "@/lib/dm/viewer";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The counters on a character sheet: spell slot used counts, hit dice spent,
// class resource pools, and which gear is worn or attuned. The 5e gating
// falls out of the sheet data itself: only counters the sheet actually has
// can be adjusted (non-casters have no slots, classes without pools have no
// resources), only items they carry can be equipped, and max values never
// change here. Every write carries an audit pre-image so it can be undone.
//
// Who may do what (src/lib/dm/usage-rules.ts):
//   A player SPENDS on their own sheet: a used count may go up, never down.
//   Uses come back at rests, which the engine runs.
//   The DM (human or assistant) and the party lead CORRECT: they may lower a
//   used count, in or out of a fight, on their own sheet or on the one named
//   by `characterId`.
const usageSchema = z
  .object({
    // Players may name any sheet they own; DM/lead corrections may name any sheet.
    characterId: z.string().max(80).optional(),
    slots: z
      .record(z.string().regex(/^[1-9]$/), z.number().int().min(0).max(10))
      .optional(),
    hitDiceSpent: z.number().int().min(0).max(20).optional(),
    // Pact Magic slots used (a warlock's own pool, back on a short rest).
    pactUsed: z.number().int().min(0).max(10).optional(),
    resources: z.record(z.string().max(40), z.number().int().min(0).max(200)).optional(),
    // Worn/attuned state keyed by the exact item name on their sheet.
    // Equipping armor moves their derived AC (src/lib/srd/armor.ts).
    gear: z
      .record(
        z.string().max(80),
        // layered: worn beside another of its kind, the DM's exception to
        // the one-per-place rule (src/lib/srd/wear-slots.ts); the DM and
        // the party lead only.
        z.object({ equipped: z.boolean().optional(), attuned: z.boolean().optional(), layered: z.boolean().optional() }),
      )
      .optional(),
  })
  .refine(
    (value) =>
      value.slots !== undefined ||
      value.pactUsed !== undefined ||
      value.hitDiceSpent !== undefined ||
      value.resources !== undefined ||
      value.gear !== undefined,
    { message: "Nothing to adjust." },
  );

const clampUsed = (value: number, max: number) => Math.max(0, Math.min(value, max));

const refuse = (error: string, status = 409) => Response.json({ error }, { status });

export async function POST(
  request: Request,
  { params }: { params: Promise<{ campaignId: string }> },
) {
  const { campaignId } = await params;
  const context = await requireMember(campaignId);
  if (isErrorResponse(context)) {
    return context;
  }
  const t = requestT(request);

  const raw = await request.json().catch(() => ({}));
  // The DM seats hold no character of their own, so the sheet has to be
  // found before the body is judged: a correction names it.
  const corrects = capsFor(context).role === "dm" || isLead(context);
  const named =
    raw && typeof raw === "object" && typeof raw.characterId === "string"
      ? getSheetById(raw.characterId)
      : null;
  if (raw?.characterId && (!named || named.campaignId !== campaignId || (!corrects && (named.userId !== context.user.id || named.isCompanion)))) {
    return Response.json({ error: "Character not found." }, { status: 404 });
  }
  const sheet = named ?? getSheetForUser(campaignId, context.user.id);
  if (!sheet) {
    return Response.json({ error: "You have no character in this campaign." }, { status: 404 });
  }

  const parsed = usageSchema.safeParse(raw);
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message || "Invalid adjustment." },
      { status: 400 },
    );
  }
  // Gear changes spend the turn's action or interaction in a fight and pass
  // minutes out of one: play, which waits out a break. Marking a counter
  // spent, or a correction, is record keeping and goes on.
  if (parsed.data.gear) {
    const paused = refuseDuringBreak(campaignId);
    if (paused) {
      return paused;
    }
  }

  const encounter = getActiveEncounter(campaignId);
  const lead = "Ask the GM or the party lead if the count needs correcting.";

  if (!corrects) {
    if (sheet.deathSaves?.dead) {
      return refuse(`${sheet.name} is dead and spends nothing. ${lead}`);
    }
    const pact = sheet.spellcasting?.pact;
    if (usageLowers(sheet, parsed.data) || (pact && (parsed.data.pactUsed ?? pact.used) < pact.used)) {
      return refuse(
        `Spell slots, hit dice and class features come back at rests, so a player can only mark them spent. ${lead}`,
      );
    }
    // SRD 5.1: hit dice are spent at the end of a short rest, and the rest
    // is the engine's (take_rest with a short rest rolls them and heals).
    // A counter a player could tick outside one is a die spent for nothing,
    // or a rest that never happened.
    if (usageSpendsHitDice(sheet, parsed.data)) {
      return refuse(
        `Hit dice are spent at the end of a short rest, which the GM runs; ask the GM for a short rest and ${sheet.name} spends them there.`,
      );
    }
  }

  // Gear has its own clock, and it binds whoever is asking: putting armor
  // on is not a correction. A wrong flag is fixed through the lead's sheet
  // edit or the DM's update_sheet.
  const changes = parsed.data.gear
    ? gearChanges(sheet, parsed.data.gear)
    : { armor: [], shields: [], attunement: [], held: [] };
  let wornEquipment: FullPatchSheetInput["equipment"] | null = null;
  if (parsed.data.gear) {
    // In a fight, drawing a weapon or strapping on a shield is the character
    // acting, which a dominated character's player no longer does: the GM
    // plays them until the charm ends (src/lib/dm/companion-command.ts).
    const held = encounter && !corrects ? dominatedRefusal(campaignId, sheet) : null;
    if (held) {
      return Response.json({ error: engineLine(held, t), dominated: true }, { status: 409 });
    }
    if (Object.keys(parsed.data.gear).some((name) => !sheet.equipment.some((item) => item.name === name))) {
      return Response.json(
        { error: `${sheet.name} does not carry one of those items.` },
        { status: 400 },
      );
    }
    if (sheet.deathSaves?.dead && (changes.armor.length || changes.shields.length || changes.attunement.length)) {
      return refuse(`${sheet.name} is dead and cannot change what they wear or are attuned to.`);
    }
    const attuneProblem = attunementRefusal(sheet, parsed.data.gear);
    if (attuneProblem) {
      return refuse(attuneProblem);
    }
    // Demon Armor stays on its wearer until remove curse frees them.
    const stuck = sheet.equipment.find((item) => parsed.data.gear?.[item.name]?.equipped === false && cannotDoff(item, sheet.equipment));
    if (stuck) {
      return refuse(t("{item} is cursed: {name} cannot take it off until remove curse or similar magic is cast on them.", { item: stuck.name, name: sheet.name }));
    }
    // Equipping is opt-in per sheet; what a never-touched sheet wore stays
    // on when it first says, and a second cloak, pair of boots or helmet is
    // refused with the rows to take off (src/lib/dm/usage-rules.ts).
    const armor = acBreakdownFor(sheet);
    const worn = gearPatch(sheet, parsed.data.gear, {
      corrects,
      armor: { armorName: armor.armorName, shieldName: armor.shieldName },
    });
    if ("error" in worn) {
      return Response.json(
        { error: worn.error, ...("conflict" in worn ? { wearConflict: worn.conflict } : {}) },
        { status: worn.status },
      );
    }
    wornEquipment = worn.equipment;
  }
  // While the hands are still the engine's guess (src/lib/dm/held-default.ts)
  // the first weapon taken up or put away is free, and one taken up puts the
  // guessed weapons in its way away with it, as the Hand and handle_item do
  // (gear-hands.ts guessedRehand).
  const gearAsked = Object.entries(parsed.data.gear ?? {});
  const guess = guessStands(sheet.equipment);
  const guessing = guess && gearAsked.length === 1;
  const [asked, askedChange] = gearAsked[0] ?? [];
  const askedRow = guessing ? sheet.equipment.find((item) => item.name === asked) : undefined;
  const offered = askedRow && askedChange?.equipped === true ? guessedRehand(sheet.equipment, askedRow) : null;
  // The sheet puts weapons away unasked only where there was nothing to
  // choose (issue 1105): an archer's sword for her bow, both blades for a
  // greatsword. A dagger dragged onto a scimitar and a shortsword put the
  // shortsword away because it came last in the pack; with more than one
  // weapon that would do, the hands-full check below asks which instead.
  const rehand = offered && askedRow && !rehandIsAChoice(sheet.equipment, askedRow, offered) ? offered : null;
  // The answer to that question is the same free first change: one weapon
  // taken up and the ones named put away for it, in one request.
  const answered = gearAsked.map(([name, change]) => ({ change, row: sheet.equipment.find((item) => item.name === name) }));
  const swapByGuess =
    guess &&
    answered.length > 1 &&
    answered.every(({ row, change }) => row && gearKindOf(row) === "weapon" && change.equipped !== undefined && change.attuned === undefined) &&
    answered.filter(({ change }) => change.equipped === true).length === 1;
  const freeByGuess = swapByGuess || Boolean(askedRow && gearKindOf(askedRow) === "weapon" && (rehand || askedChange?.equipped === false));
  if (rehand) {
    wornEquipment = rehand.equipment;
  }
  if (parsed.data.gear) {
    // Two hands: a weapon or a shield taken up needs one free, as the DM's
    // handle_item and the Hand ask (src/lib/dm/gear-hands.ts), in a fight or
    // out of one, so the sheet never says three hands hold something.
    const after = wornEquipment ?? sheet.equipment;
    for (const [name, change] of Object.entries(parsed.data.gear)) {
      const row = after.find((item) => item.name === name);
      const kind = row ? gearKindOf(row) : null;
      if (!row || change?.equipped !== true || (kind !== "weapon" && kind !== "shield")) {
        continue;
      }
      const full = handsFullFor(after, row);
      if (full.length) {
        const verb = kind === "shield" ? "strapped on" : "drawn";
        // Where making room costs nothing, the refusal says so and carries
        // the choices, so the sheet asks which weapon to put away rather
        // than ending in words about an object interaction no fight is
        // charging (issue 1105). Out of a fight that is any row; in one,
        // a weapon while the hands are still the engine's guess (a shield
        // is an action either way).
        const free = !encounter ? "atEase" : guess && kind === "weapon" ? "firstChange" : null;
        const swaps = free ? handSwaps(after, row) : [];
        // In a fight the weapon's refusal names its parts too, so the sheet
        // can say it in the reader's language as the Hand's card does.
        const handsFull: HandsFull | null = swaps.length || (!free && kind === "weapon") ? { item: name, holding: full, swaps } : null;
        return Response.json(
          { error: handsFullError(sheet.name, name, full, verb, free ?? "player"), ...(handsFull ? { handsFull } : {}) },
          { status: 409 },
        );
      }
    }
  }
  let shieldBudget: ReturnType<typeof spendAction> | null = null;
  if (encounter && parsed.data.gear) {
    if (changes.armor.length) {
      return refuse(
        `Armor takes minutes to put on or take off, so ${changes.armor[0]} cannot change during a fight. A shield takes one action, and a weapon the free object interaction.`,
      );
    }
    if (changes.attunement.length) {
      return refuse(
        `Attuning to an item, or ending it, takes a short rest, so ${changes.attunement[0]} cannot change during a fight.`,
      );
    }
    if (changes.shields.length) {
      const able = canAct({ sheet, encounter, kind: "action" });
      if (!able.ok) {
        return refuse(engineLine(able.error, t));
      }
      // In the player's words: heldTurnRefusal's sentence is the model's.
      if (heldTurnRefusal(encounter, sheet)) {
        return refuse(engineLine(heldTurnLine(sheet.name, encounter ? enemiesAhead(encounter, sheet.id) : [], "acts"), t));
      }
      const budget = budgetFor(encounter, sheet.id, attacksAllowedFor(sheet));
      if (!budget) {
        return refuse(
          `Putting on or taking off a shield takes an action, so ${sheet.name} can do it on their own turn.`,
        );
      }
      shieldBudget = spendAction(budget, "action", "Handling a shield", sheet.name);
      if (!shieldBudget.ok) {
        return refuse(shieldBudget.error);
      }
    }
    // A weapon drawn or stowed, a ring or a cloak put on: the turn's free
    // object interaction, a second the Use an Object action (issue #424).
    // Dual Wielder draws two one-handed weapons with the one.
    if (changes.held.length) {
      const able = canAct({ sheet, encounter, kind: "free" });
      if (!able.ok) {
        return refuse(engineLine(able.error, t));
      }
      // In the player's words: heldTurnRefusal's sentence is the model's.
      if (heldTurnRefusal(encounter, sheet)) {
        return refuse(engineLine(heldTurnLine(sheet.name, encounter ? enemiesAhead(encounter, sheet.id) : [], "acts"), t));
      }
      let budget = shieldBudget?.ok ? shieldBudget.budget : budgetFor(encounter, sheet.id, attacksAllowedFor(sheet));
      if (!budget) {
        return refuse(`Drawing, stowing or putting something on happens on ${sheet.name}'s own turn.`);
      }
      for (const name of changes.held) {
        const row = sheet.equipment.find((item) => item.name === name);
        if (!row || freeByGuess) {
          continue;
        }
        const on = parsed.data.gear[name]?.equipped === true;
        const spent = spendInteraction(budget, {
          what: `${on ? "drawing" : "putting away"} ${name}`,
          who: sheet.name,
          oneHandedWeapon: gearKindOf(row) === "weapon" && handsFor(row) === 1,
          dualWielder: dualWields(sheet.feats, sheet.campaignId),
          fastHands: hasFastHands(sheet),
        });
        if (!spent.ok) {
          return refuse(spent.error);
        }
        budget = spent.budget;
      }
      shieldBudget = { ok: true, budget };
    }
  }

  const patch: FullPatchSheetInput = {};

  if (parsed.data.slots) {
    if (!sheet.spellcasting) {
      return Response.json({ error: `${sheet.name} has no spell slots.` }, { status: 403 });
    }
    const slots = { ...sheet.spellcasting.slots };
    let changed = false;
    for (const [level, used] of Object.entries(parsed.data.slots)) {
      const existing = slots[level];
      if (!existing) {
        continue;
      }
      slots[level] = { max: existing.max, used: clampUsed(used, existing.max) };
      // A slot marked spent by hand pays for the cast it was ticked for
      // (src/lib/dm/manual-ticks.ts).
      recordManualTicks(sheet.id, Number(level), slots[level].used - existing.used);
      changed = true;
    }
    if (changed) {
      patch.spellcasting = { ...sheet.spellcasting, slots };
    }
  }

  // The pact pool is its own counter beside the shared slots.
  if (parsed.data.pactUsed !== undefined && sheet.spellcasting?.pact) {
    const pact = sheet.spellcasting.pact;
    const casting = patch.spellcasting ?? sheet.spellcasting;
    patch.spellcasting = { ...casting, pact: { ...pact, used: clampUsed(parsed.data.pactUsed, pact.max) } };
  }

  if (parsed.data.hitDiceSpent !== undefined) {
    patch.hitDice = {
      ...sheet.hitDice,
      spent: clampUsed(parsed.data.hitDiceSpent, sheet.hitDice.total),
    };
  }

  if (parsed.data.resources) {
    const resources = { ...sheet.resources };
    let changed = false;
    for (const [id, used] of Object.entries(parsed.data.resources)) {
      const existing = resources[id];
      if (!existing) {
        continue;
      }
      resources[id] = { max: existing.max, used: clampUsed(used, existing.max) };
      changed = true;
    }
    if (changed) {
      patch.resources = resources;
    }
  }

  if (wornEquipment) {
    patch.equipment = wornEquipment;
  }

  if (!Object.keys(patch).length) {
    return Response.json(
      { error: "None of those counters exist on this character." },
      { status: 400 },
    );
  }

  const updated = patchSheet(sheet.id, patch);
  if (!updated) {
    return Response.json({ error: "Character not found." }, { status: 404 });
  }
  // Charged only once the write is in, so a refusal never costs the action.
  if (encounter && shieldBudget?.ok) {
    storeBudget(encounter, shieldBudget.budget);
  }
  // Out of a fight armor takes minutes to put on or take off, and ending an
  // attunement a short rest spent with the item; the clock moves by them
  // (SRD 5.1, Getting Into and Out of Armor; Attunement).
  const dressing = parsed.data.gear && !encounter ? armorChangeMinutes(sheet.equipment, parsed.data.gear) : null;
  if (dressing?.minutes) {
    advanceClock(campaignId, dressing.minutes, "minutes");
    // A companion's ultimatum whose deadline those minutes passed is the
    // breaking point now (issue 615), as when the GM moves the clock: at a
    // table a person runs, nothing else would settle it before the GM's
    // next console call. What the server has the companion do posts its own
    // line for the table; the GM's notes it returns stay out of a player's
    // answer. Where the AI runs the turns, the turn that answers next
    // settles it as it starts and narrates it from those notes, which
    // settling it here would take from it.
    if (hasHumanDm(campaignSeats(context.campaign))) {
      settleCompanionLeaving(getCampaignById(campaignId) ?? context.campaign);
    }
  }

  const own = sheet.userId === context.user.id;
  const entry = insertSheetAudit({
    campaignId,
    characterId: sheet.id,
    turnId: null,
    actor: own ? "player" : "lead",
    kind: own ? "player_adjust" : "lead_edit",
    delta: patch as Record<string, unknown>,
    reason: `${own ? "Adjusted" : "Corrected"} by ${context.user.username}`,
    seq: allocateSeq(campaignId),
    before: sheet,
    patch: patch as Record<string, unknown>,
  });
  publishPersisted(campaignId, "sheet_audit", { entry, characterName: sheet.name });
  publishPersisted(campaignId, "sheet_updated", { sheet: updated });

  // What the free first change did, said plainly (gear-hands.ts rehandLine).
  const note = rehand && askedRow ? rehandLine(sheet.name, rehand.putAway, askedRow.name, Boolean(encounter)) : null;
  return Response.json({ sheet: updated, ...(dressing?.minutes ? { timePassed: dressing.lines.join(" ") } : {}), ...(note ? { note } : {}) });
}
