// The Hand over the clause rig's tables (sweep-clauses-srd-rig.mjs), for
// scripts/test-enforce-srd-class-faults.mjs: one hero's cards dealt as the
// page deals them (Hand.tsx: turnFromEncounter, reactionCards, deriveHand with
// the board view's facts), and a card played as the actions route and the
// engine play it (intentBody, intentRefusal, directCardCalls).
//
// Import enforce-world.mjs before this file.
import { handFacts } from "./sweep-hand-facts.mjs";

const src = (file) => import(new URL(`../../src/${file}`, import.meta.url).href);

export async function classFaultsHand() {
  const { activePublicEncounter } = await src("lib/db/encounter-view.ts");
  const { buildPlayerMapView } = await src("lib/battlemap/view.ts");
  const hand = await src("lib/battlemap/hand.ts");
  const handPlay = await src("lib/battlemap/hand-play.ts");
  const handReact = await src("lib/battlemap/hand-react.ts");
  const { cardTargets } = await src("lib/battlemap/hand-suggest.ts");
  const { turnFromEncounter } = await src("lib/battlemap/hand-table.ts");
  const { handTargets } = await src("app/campaigns/[campaignId]/handTargets.ts");
  const intentLogic = await src("lib/dm/intent-logic.ts");
  const { intentRefusal } = await src("lib/dm/intent-check.ts");
  const { directContextFor } = await src("lib/dm/direct-context.ts");
  const { invokeEngine } = await src("lib/dm/invoke.ts");
  const { tableAuthors } = await src("lib/db/homebrew.ts");
  const { getDatabase } = await src("lib/db/core.ts");
  const { setMemberRealDice } = await src("lib/db/campaigns.ts");
  const { listOpenPendingRolls } = await src("lib/db/dm-turns.ts");
  const { landPendingRoll } = await src("lib/dm/pending-roll-land.ts");
  const { rollExpression } = await src("lib/dice.ts");
  const { spellsFor, summonsFor } = await handFacts(src);

  function deal(t, who, translate) {
    const sheet = t.sheet(who);
    const sheets = t.world.sheets();
    const encounter = activePublicEncounter(t.world.campaignId);
    const view = encounter ? buildPlayerMapView(t.world.campaignId, sheet.userId) : null;
    const turn = turnFromEncounter(encounter, sheet, { myTurn: true });
    const hits = encounter?.lastHits ?? [];
    const chips = encounter ? handTargets(encounter.enemies, sheets, sheet.id, view?.edges, encounter.sides, encounter, view?.sight) : handTargets([], sheets, sheet.id, undefined);
    const creatures = encounter ? handTargets(encounter.enemies, sheets, sheet.id, undefined, encounter.sides) : [];
    const unseen = view?.unseen ? new Set(view.unseen) : undefined;
    const rest = [sheet, turn, hits, sheets, "you", view?.feet, encounter?.lastSaves, view?.feet ? creatures : undefined, view?.feet && unseen ? unseen : undefined];
    const reactions = translate ? handReact.reactionCards(translate, ...rest) : handReact.reactionCards(...rest);
    const options = { spells: spellsFor(sheet), blasts: true, summons: summonsFor(sheet, tableAuthors(t.world.campaignId)), items: true, board: view?.self };
    const cards = handReact.withReactions(reactions, hand.deriveHand(sheet, turn, options, ...(translate ? [translate] : [])));
    const pools = { enemies: chips.filter((chip) => chip.kind === "enemy"), party: chips.filter((chip) => chip.kind !== "enemy"), dead: [], feet: view?.feet };
    return {
      sheet, sheets, encounter, view, turn, hits, cards,
      card: (id) => cards.find((entry) => entry.id === id) ?? null,
      named: (name) => cards.filter((entry) => entry.name === name || entry.engineName === name),
      targets: (card) => cardTargets(card, pools).map((chip) => chip.id),
      chip: (id) => chips.find((chip) => chip.id === id) ?? null,
    };
  }

  // Plays the card with this id: { ok, error, result, calls }.
  async function play(t, who, id, { aim, choices = {}, riders = [] } = {}, faces = []) {
    const dealt = deal(t, who);
    const card = typeof id === "string" ? dealt.card(id) : id;
    if (!card) return { ok: false, error: `no card ${id}; the Hand holds ${dealt.cards.map((entry) => entry.id).join(", ")}` };
    if (card.disabled) return { ok: false, error: `the card is shut: ${card.disabled}` };
    if (aim && !dealt.targets(card).includes(aim)) return { ok: false, error: `the aim bar does not offer ${aim}` };
    const fixed = card.intent.card === "reaction" ? handReact.reactionAim(card, dealt.hits, dealt.sheet.id, dealt.sheets) : null;
    const chip = aim ? dealt.chip(aim) : (fixed ?? (card.target === "self" ? dealt.chip(dealt.sheet.id) : null));
    if (!handPlay.handReady(card, chip, choices)) return { ok: false, error: "the card is not ready" };
    const parsed = intentLogic.messageIntentSchema.safeParse(handPlay.intentBody(card, chip, riders, choices));
    if (!parsed.success) return { ok: false, error: parsed.error.message };
    const campaign = t.world.campaign();
    const refused = intentRefusal(campaign, t.sheet(who), parsed.data);
    if (refused) return { ok: false, error: `the route: ${refused}` };
    const calls = intentLogic.directCardCalls(parsed.data, dealt.sheet.id, directContextFor(campaign.id, parsed.data, tableAuthors(campaign.id), dealt.sheet.id));
    if (!calls?.length) return { ok: false, error: "the engine leaves this card to the GM" };
    t.world.clearDice();
    t.world.diceLog();
    t.world.dice(...faces);
    let answer = null;
    for (const call of calls) {
      answer = await invokeEngine(t.world.campaign(), { kind: "human", userId: t.world.owner.id }, call);
      if (!answer.ok) break;
    }
    return { ok: answer.ok, error: answer.error, result: answer.result, calls, card, unused: t.world.clearDice() };
  }

  // The player throws their own dice from here on, and `land` lays the dice
  // of every card then waiting on them (pending-roll-land.ts).
  const ownDice = (t, who) => setMemberRealDice(t.world.campaignId, t.sheet(who).userId, true);
  function land(t, faces) {
    t.world.clearDice();
    t.world.dice(...faces);
    for (const pending of listOpenPendingRolls(t.world.campaignId)) {
      landPendingRoll(t.world.campaign(), pending, rollExpression(pending.expression), { status: "submitted", physical: true, source: "physical" });
    }
    return t.world.clearDice();
  }

  // The hero as a companion no player answers for.
  const companion = (t, who) => getDatabase().prepare("UPDATE character_sheets SET is_companion = 1 WHERE id = ?").run(who.id);

  return { deal, play, ownDice, land, companion };
}
