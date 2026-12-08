import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { fakeModel, reply, settleQueue } from "./lib/enforce-narrator.mjs";
import { call } from "./lib/enforce-campaign.mjs";

const { insertQuest, listQuests } = await import("../src/lib/db/quests.ts");
const { listRecentMessages } = await import("../src/lib/db/messages.ts");
const { getFloor } = await import("../src/lib/db/campaigns.ts");
// The readback is a stored line in the table's language (tableT).
await import("../src/lib/i18n/de-catalog.ts");
await import("../src/lib/i18n/fr-catalog.ts");
await import("../src/lib/i18n/es-catalog.ts");

const model = await fakeModel();
async function exercise({ language, query, kind, expect, known = true, mixed = false }) {
  const world = await openWorld({ gameSettings: { tableLanguage: language, ttsEnabled: false } });
  try {
    const hero = world.addHero({ name: "Arin", level: 1 });
    const id = world.campaignId;
    if (known) {
      insertQuest({ campaignId: id, title: "Die Spur der gestohlenen Glocke", status: "active", objectives: [
        { id: "o1", text: "Finden des Glockendiebs im Zollhaus", done: false },
        { id: "o2", text: "Spuren am Tor sichern", done: true },
      ] });
      insertQuest({ campaignId: id, title: "Der erledigte Auftrag", status: "done" });
    }
    insertQuest({ campaignId: id, title: "Versteckter Schlüssel", status: "hidden" });
    insertQuest({ campaignId: id, title: "Geheimer Auftrag für die Spielleitung", visibility: "dm" });
    world.say("dm", "Ida wartet am Tisch.");
    const before = listQuests(id);
    const floor = getFloor(id);
    model.pointAt(world);
    model.script([reply({ text: "Antwort auf die eigentliche Aktion: Ida nickt." })]);
    world.signIn(world.owner);
    const response = await call(await world.route("campaigns/[campaignId]/actions"), "POST", {
      content: query, kind, characterId: hero.id,
    }, { campaignId: id });
    assert.equal(response.status, 202);
    await settleQueue(id);

    const messages = listRecentMessages(id);
    if (mixed) {
      assert.ok(model.requests.length > 0, "Combine a journal question with an action: the story action still reaches the GM");
      assert.ok(messages.some((msg) => msg.content.includes("Ich erzähle Ida")));
      assert.ok(JSON.stringify(model.requests[0].messages).includes("Ich erzähle Ida"));
      assert.ok(!JSON.stringify(model.requests[0].messages).includes("Danach prüfe ich im Questlog"));
      const report=messages.findLast((msg)=>msg.authorType==="system"&&msg.content.includes("Questlog (gespeicherter Stand)"));
      assert.match(report?.content??"",/Die Spur der gestohlenen Glocke \(offen\)[\s\S]*□ Finden des Glockendiebs im Zollhaus/u);
    } else {
      const current = messages.at(-1)?.content ?? "";
      assert.match(current, expect, "An explicit readback is generated from stored quest rows");
      assert.doesNotMatch(current, /Versteckter Schlüssel|Geheimer Auftrag/);
      assert.equal(model.requests.length, 0, "No model is asked to create a quest report");
      assert.deepEqual(getFloor(id), floor, "A read-only journal lookup does not spend the floor");
    }
    assert.deepEqual(listQuests(id), before, "Reading never edits quest status or objectives");
  } finally { world.close(); }
}

try {
  await exercise({
    language: "german", kind: "ooc",
    query: "Kannst du mir zeigen, was nach Idas Rückerhalt der Glocke und dem Geständnis des Nachtwächters noch im Questlog offen ist?",
    expect: /Die Spur der gestohlenen Glocke \(offen\)[\s\S]*□ Finden des Glockendiebs im Zollhaus[\s\S]*✓ Spuren am Tor sichern/u,
  });
  await exercise({
    language: "english", kind: "say", query: "What is in the quest log?",
    expect: /\(open\)[\s\S]*Der erledigte Auftrag \(completed\)/u,
  });
  await exercise({
    language: "german", kind: "ooc", query: "@GM Was ist im Questlog noch offen?", known: false,
    expect: /Keine offenen Aufträge/u,
  });
  await exercise({
    language: "german", kind: "do",
    query: "Ich erzähle Ida den letzten gesicherten Stand. Danach prüfe ich im Questlog, welchen Teil des Auftrags wir bereits erledigt haben.",
    mixed: true,
  });
  // French and Spanish tables ask the same plain questions in their words,
  // and read the stored answer in them.
  await exercise({
    language: "french", kind: "ooc", query: "Qu'est-ce qu'il y a dans le journal de quêtes ?",
    expect: /Journal de quêtes \(état enregistré\)[\s\S]*Die Spur der gestohlenen Glocke \(en cours\)[\s\S]*Der erledigte Auftrag \(terminée\)/u,
  });
  await exercise({
    language: "spanish", kind: "say", query: "¿Qué queda pendiente en el diario de misiones?",
    expect: /Diario de misiones \(estado guardado\)[\s\S]*Die Spur der gestohlenen Glocke \(abierta\)[\s\S]*□ Finden des Glockendiebs im Zollhaus/u,
  });
  console.log("Explicit journal readback is localized and authoritative, and mixed story moves still reach the GM.");
} finally { model.close(); }
