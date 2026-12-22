// Workshop co-authors: an owner invites another account on the server to
// edit a workshop. The invite waits for that person's answer; accepted, the
// workshop is in their list marked as shared, they edit every system in it
// (its campaign routes admit them as its DM seat, and its Homebrew and
// Bestiary are the owner's shelf for them), but they cannot delete it,
// choose its co-authors or tie it to another workshop. Every save says who
// made it, an entry open in one author's editor is held from the other's
// until they take it over, and a save over another author's newer save is
// refused with that save to compare. One test per rule, through the routes.
import assert from "node:assert/strict";
import { openWorld } from "./lib/enforce-world.mjs";
import { suite } from "./lib/enforce-harness.mjs";

const { test, finish } = suite("test-workshop-coauthors");
const logic = await import("../src/lib/workshop/coauthors-logic.ts");
const claims = await import("../src/lib/workshop/editing-claims-logic.ts");
const conflict = await import("../src/lib/workshop/save-conflict-logic.ts");
const { createWorkshop } = await import("../src/lib/db/workshops.ts");
const coauthors = await import("../src/lib/db/workshop-coauthors.ts");
const { friendsWith } = await (async () => {
  const friends = await import("../src/lib/db/friends.ts");
  return {
    friendsWith: (a, b) => {
      friends.sendRequest(a.id, b.username);
      friends.acceptRequest(b.id, a.id);
    },
  };
})();

const world = await openWorld();
const owner = world.owner;
const editor = world.addUser("editor");
const stranger = world.addUser("stranger");

async function call(user, name, method, body, params, query = "") {
  world.signIn(user);
  const mod = await world.route(name);
  const request = new Request(`http://test/${query}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await mod[method](request, { params: Promise.resolve(params) });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, json };
}

// The owner and the editor are friends, so most invites are a pick: an
// invite by typed name costs a strike on the same meter as a friend request.
friendsWith(owner, editor);

// A fresh workshop the editor co-authors, through the invite routes.
async function shared(title = "The Drowned Abbey") {
  const workshop = createWorkshop(owner.id, { title });
  const invited = await call(owner, "workshops/[workshopId]/coauthors", "POST", { userId: editor.id }, { workshopId: workshop.id });
  assert.equal(invited.status, 201, JSON.stringify(invited.json));
  const accepted = await call(editor, "workshops/invites/[workshopId]", "POST", { accept: true }, { workshopId: workshop.id });
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  return workshop;
}

await test("the rules: a co-author edits and renames, and only the owner deletes, chooses co-authors, hands on or links", () => {
  const rows = [{ userId: "e", status: "active" }, { userId: "i", status: "invited" }];
  assert.equal(logic.workshopRole("o", rows, "o"), "owner");
  assert.equal(logic.workshopRole("o", rows, "e"), "coauthor");
  assert.equal(logic.workshopRole("o", rows, "i"), null, "an invite not yet accepted grants nothing");
  assert.equal(logic.workshopRole("o", rows, "x"), null);
  for (const action of ["edit", "rename"]) assert.ok(logic.mayDo("coauthor", action), action);
  for (const action of ["delete", "manage_coauthors", "transfer", "link_common"]) {
    assert.ok(!logic.mayDo("coauthor", action), action);
    assert.ok(logic.mayDo("owner", action), action);
  }
  assert.ok(logic.mayDo("coauthor", "leave"));
  assert.ok(!logic.mayDo("owner", "leave"), "an owner cannot leave their own workshop");
  assert.ok(!logic.mayDo(null, "edit"));
});

await test("an invite is refused for the owner, an unknown name, a repeat, and past the cap", () => {
  const rows = [{ userId: "e", status: "active" }, { userId: "i", status: "invited" }];
  assert.match(logic.inviteProblem({ ownerUserId: "o", target: { id: "o" }, coauthors: rows }), /That is you/);
  assert.match(logic.inviteProblem({ ownerUserId: "o", target: null, coauthors: rows }), /No one/);
  assert.match(logic.inviteProblem({ ownerUserId: "o", target: { id: "e" }, coauthors: rows }), /already write/);
  assert.match(logic.inviteProblem({ ownerUserId: "o", target: { id: "i" }, coauthors: rows }), /not answered/);
  const full = Array.from({ length: logic.COAUTHORS_MAX }, (_, n) => ({ userId: `u${n}`, status: "active" }));
  assert.match(logic.inviteProblem({ ownerUserId: "o", target: { id: "new" }, coauthors: full }), /at most/);
  assert.equal(logic.inviteProblem({ ownerUserId: "o", target: { id: "new" }, coauthors: rows }), null);
});

await test("an invited person waits for their answer: not in the workshop, but told in their list; declining forgets it", async () => {
  const workshop = createWorkshop(owner.id, { title: "Salt and Ash" });
  const invited = await call(owner, "workshops/[workshopId]/coauthors", "POST", { username: editor.username }, { workshopId: workshop.id });
  assert.equal(invited.status, 201);
  assert.equal(invited.json.invited.status, "invited");
  // Not admitted before the answer.
  assert.equal((await call(editor, "workshops/[workshopId]", "GET", undefined, { workshopId: workshop.id })).status, 404);
  const list = await call(editor, "workshops", "GET");
  assert.deepEqual(list.json.invites.map((row) => [row.title, row.ownerName]), [["Salt and Ash", owner.username]]);
  assert.ok(!list.json.shared.some((row) => row.id === workshop.id));
  // Nobody else can answer it.
  assert.equal((await call(stranger, "workshops/invites/[workshopId]", "POST", { accept: true }, { workshopId: workshop.id })).status, 404);
  const declined = await call(editor, "workshops/invites/[workshopId]", "POST", { accept: false }, { workshopId: workshop.id });
  assert.equal(declined.status, 200);
  assert.deepEqual((await call(editor, "workshops", "GET")).json.invites, []);
  assert.equal(coauthors.listCoauthors(workshop.id).length, 0, "a declined invite is forgotten, so the owner may ask again");
});

await test("accepted, the workshop is listed as shared with whose it is, apart from the user's own", async () => {
  const workshop = await shared("Lanterns Below");
  const list = await call(editor, "workshops", "GET");
  const row = list.json.shared.find((entry) => entry.id === workshop.id);
  assert.ok(row, "the shared workshop is listed");
  assert.equal(row.access, "coauthor");
  assert.equal(row.ownerName, owner.username);
  assert.ok(!list.json.workshops.some((entry) => entry.id === workshop.id), "never among the user's own, which the import pickers read");
  const read = await call(editor, "workshops/[workshopId]", "GET", undefined, { workshopId: workshop.id });
  assert.equal(read.status, 200);
  assert.equal(read.json.workshop.access, "coauthor");
  const mine = await call(owner, "workshops/[workshopId]", "GET", undefined, { workshopId: workshop.id });
  assert.equal(mine.json.workshop.coauthors, 1);
});

await test("a co-author renames it and retargets its party, but cannot delete it or tie it to another workshop", async () => {
  const workshop = await shared();
  const renamed = await call(editor, "workshops/[workshopId]", "PATCH", { title: "The Abbey, Drowned", targetParty: { level: 5 } }, { workshopId: workshop.id });
  assert.equal(renamed.status, 200, JSON.stringify(renamed.json));
  assert.equal(renamed.json.workshop.title, "The Abbey, Drowned");
  const linked = await call(editor, "workshops/[workshopId]", "PATCH", { commonWorkshopId: "" }, { workshopId: workshop.id });
  assert.equal(linked.status, 403);
  assert.match(linked.json.error, /owner/);
  const deleted = await call(editor, "workshops/[workshopId]", "DELETE", undefined, { workshopId: workshop.id });
  assert.equal(deleted.status, 403);
  assert.match(deleted.json.error, /Only the workshop's owner can delete it/);
  assert.equal((await call(owner, "workshops/[workshopId]", "GET", undefined, { workshopId: workshop.id })).status, 200, "still there");
});

await test("only the owner invites or removes co-authors; a co-author may only leave", async () => {
  const workshop = await shared();
  const invite = await call(editor, "workshops/[workshopId]/coauthors", "POST", { username: stranger.username }, { workshopId: workshop.id });
  assert.equal(invite.status, 403);
  const listed = await call(editor, "workshops/[workshopId]/coauthors", "GET", undefined, { workshopId: workshop.id });
  assert.equal(listed.json.canManage, false);
  assert.equal(listed.json.me, editor.id);
  const removeOwner = await call(editor, "workshops/[workshopId]/coauthors/[userId]", "DELETE", undefined, { workshopId: workshop.id, userId: owner.id });
  assert.equal(removeOwner.status, 403);
  // A stranger sees nothing of it.
  assert.equal((await call(stranger, "workshops/[workshopId]/coauthors", "GET", undefined, { workshopId: workshop.id })).status, 404);
  const left = await call(editor, "workshops/[workshopId]/coauthors/[userId]", "DELETE", undefined, { workshopId: workshop.id, userId: editor.id });
  assert.equal(left.status, 200);
  assert.equal((await call(editor, "workshops/[workshopId]", "GET", undefined, { workshopId: workshop.id })).status, 404, "gone from them at once");
});

await test("the owner removes a co-author, who loses the workshop and its campaign routes at once", async () => {
  const workshop = await shared();
  assert.equal((await call(editor, "campaigns/[campaignId]/dm/bestiary", "GET", undefined, { campaignId: workshop.id })).status, 200);
  const removed = await call(owner, "workshops/[workshopId]/coauthors/[userId]", "DELETE", undefined, { workshopId: workshop.id, userId: editor.id });
  assert.equal(removed.status, 200);
  assert.equal((await call(editor, "campaigns/[campaignId]/dm/bestiary", "GET", undefined, { campaignId: workshop.id })).status, 404);
  assert.equal(coauthors.roleInWorkshop(workshop.id, editor.id), null);
});

await test("an invite by friend pick works, and a picked id that is not a friend is refused", async () => {
  const workshop = createWorkshop(owner.id, { title: "Friends First" });
  const notFriend = await call(owner, "workshops/[workshopId]/coauthors", "POST", { userId: stranger.id }, { workshopId: workshop.id });
  assert.equal(notFriend.status, 400);
  friendsWith(owner, stranger);
  const picked = await call(owner, "workshops/[workshopId]/coauthors", "POST", { userId: stranger.id }, { workshopId: workshop.id });
  assert.equal(picked.status, 201, JSON.stringify(picked.json));
  assert.equal(picked.json.invited.username, stranger.username);
  const unknown = await call(owner, "workshops/[workshopId]/coauthors", "POST", { username: "nobody-by-this-name" }, { workshopId: workshop.id });
  assert.equal(unknown.status, 400);
});

await test("a co-author holds the workshop's DM seat, so its campaign routes (the world, the bestiary) admit them", async () => {
  const workshop = await shared();
  const worldRead = await call(editor, "campaigns/[campaignId]/world", "GET", undefined, { campaignId: workshop.id });
  assert.equal(worldRead.status, 200);
  assert.equal((await call(stranger, "campaigns/[campaignId]/world", "GET", undefined, { campaignId: workshop.id })).status, 404);
});

await test("a co-author's Homebrew and Bestiary in the workshop are the owner's shelf, and each save says who made it", async () => {
  const workshop = await shared();
  const q = `?workshop=${workshop.id}`;
  const made = await call(editor, "homebrew", "POST", { kind: "feat", name: "Tidewise", data: { desc: "You read the sea." } }, {}, q);
  assert.equal(made.status, 201, JSON.stringify(made.json));
  assert.equal(made.json.entry.userId, owner.id, "written to the owner's shelf");
  const ownerList = await call(owner, "homebrew", "GET");
  const row = ownerList.json.entries.find((entry) => entry.name === "Tidewise");
  assert.ok(row, "the owner sees it on their own shelf");
  assert.equal(row.updatedByName, editor.username);
  // Without the workshop the co-author's own shelf is untouched.
  assert.ok(!(await call(editor, "homebrew", "GET")).json.entries.some((entry) => entry.name === "Tidewise"));
  // A stranger naming the workshop keeps their own shelf.
  assert.ok(!(await call(stranger, "homebrew", "GET", undefined, {}, q)).json.entries.some((entry) => entry.name === "Tidewise"));
  // The owner edits it; the version their save replaced says it was the editor's.
  const edited = await call(owner, "homebrew/[id]", "PATCH", { data: { desc: "You read the sea, and it reads you." }, base: row.updatedAt }, { id: row.id });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  const versions = await call(owner, "homebrew/[id]/versions", "GET", undefined, { id: row.id });
  assert.equal(versions.json.versions[0].savedBy.username, editor.username);
  // Monsters: the bestiary route of the workshop reads the owner's.
  const beast = await call(editor, "campaigns/[campaignId]/dm/bestiary", "POST", { from: "cr", name: "Brine Hound", cr: 1 }, { campaignId: workshop.id });
  assert.equal(beast.status, 201, JSON.stringify(beast.json));
  const owners = await call(owner, "campaigns/[campaignId]/dm/bestiary", "GET", undefined, { campaignId: workshop.id });
  const hound = owners.json.monsters.find((monster) => monster.draft.name === "Brine Hound");
  assert.ok(hound, "the owner's bestiary has it");
  assert.equal(hound.updatedByName, editor.username);
});

await test("a co-author forgets and brings back an entry of the owner's shelf, and only the owner deletes it for good", async () => {
  const workshop = await shared("The Salt Vault");
  const q = `?workshop=${workshop.id}`;
  const made = await call(owner, "homebrew", "POST", { kind: "feat", name: "Saltblooded", data: { desc: "Brine does not sting you." } });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const id = made.json.entry.id;
  const onShelf = async () => (await call(owner, "homebrew", "GET")).json.entries.some((entry) => entry.id === id);
  const forgotten = async () => (await call(owner, "homebrew", "GET", undefined, {}, "?archived=1")).json.entries.some((entry) => entry.id === id);
  // Live or forgotten, the co-author's purge is refused and nothing goes.
  const early = await call(editor, "homebrew/[id]", "DELETE", undefined, { id }, `?purge=1&workshop=${workshop.id}`);
  assert.equal(early.status, 403, JSON.stringify(early.json));
  assert.match(early.json.error, /owner/);
  assert.ok(await onShelf(), "a refused purge took the entry off the owner's shelf");
  const forgot = await call(editor, "homebrew/[id]", "DELETE", undefined, { id }, q);
  assert.equal(forgot.status, 200, JSON.stringify(forgot.json));
  assert.ok(await forgotten(), "the co-author's forget did not archive it");
  const refused = await call(editor, "homebrew/[id]", "DELETE", undefined, { id }, `?purge=1&workshop=${workshop.id}`);
  assert.equal(refused.status, 403, JSON.stringify(refused.json));
  assert.ok(await forgotten(), "a co-author deleted the owner's entry for good");
  const back = await call(editor, "homebrew/[id]", "POST", { restore: true }, { id }, q);
  assert.equal(back.status, 200, JSON.stringify(back.json));
  assert.ok(await onShelf(), "the co-author could not bring it back");
  // The Bestiary keeps the same rule.
  const beast = await call(owner, "campaigns/[campaignId]/dm/bestiary", "POST", { from: "cr", name: "Salt Wight", cr: 2 }, { campaignId: workshop.id });
  assert.equal(beast.status, 201, JSON.stringify(beast.json));
  const monsterId = beast.json.monster.id;
  const params = { campaignId: workshop.id, monsterId };
  const beastRefused = await call(editor, "campaigns/[campaignId]/dm/bestiary/[monsterId]", "DELETE", undefined, params, "?purge=1");
  assert.equal(beastRefused.status, 403, JSON.stringify(beastRefused.json));
  assert.equal((await call(owner, "campaigns/[campaignId]/dm/bestiary/[monsterId]", "GET", undefined, params)).status, 200, "a co-author deleted the owner's monster for good");
  assert.equal((await call(editor, "campaigns/[campaignId]/dm/bestiary/[monsterId]", "DELETE", undefined, params)).status, 200, "a co-author can still forget a monster");
  // The owner, in their own workshop or their library, still deletes for good.
  assert.equal((await call(owner, "campaigns/[campaignId]/dm/bestiary/[monsterId]", "DELETE", undefined, params, "?purge=1")).status, 200);
  await call(owner, "homebrew/[id]", "DELETE", undefined, { id });
  const gone = await call(owner, "homebrew/[id]", "DELETE", undefined, { id }, `?purge=1&workshop=${workshop.id}`);
  assert.equal(gone.status, 200, JSON.stringify(gone.json));
  assert.ok(!(await forgotten()) && !(await onShelf()), "the owner's purge left the entry");
});

await test("a save over another author's newer save is refused with their version; keeping mine saves over it knowingly", async () => {
  const workshop = await shared();
  const q = `?workshop=${workshop.id}`;
  const made = await call(owner, "homebrew", "POST", { kind: "feat", name: "Undertow", data: { desc: "First." } }, {}, q);
  const opened = made.json.entry.updatedAt;
  // The editor saves first.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const theirs = await call(editor, "homebrew/[id]", "PATCH", { data: { desc: "The editor's words." }, base: opened }, { id: made.json.entry.id }, q);
  assert.equal(theirs.status, 200, JSON.stringify(theirs.json));
  // The owner, still on the version they opened, is refused.
  const refused = await call(owner, "homebrew/[id]", "PATCH", { data: { desc: "The owner's words." }, base: opened }, { id: made.json.entry.id }, q);
  assert.equal(refused.status, 409);
  assert.match(refused.json.error, new RegExp(editor.username));
  assert.equal(refused.json.conflict.entry.data.desc, "The editor's words.");
  assert.equal(refused.json.conflict.savedBy, editor.username);
  // Keep mine: saved with their save as the base.
  const kept = await call(owner, "homebrew/[id]", "PATCH", { data: { desc: "The owner's words." }, base: refused.json.conflict.entry.updatedAt }, { id: made.json.entry.id }, q);
  assert.equal(kept.status, 200);
  assert.equal(kept.json.entry.data.desc, "The owner's words.");
  // A save with no base (an older app) is not refused.
  assert.equal((await call(editor, "homebrew/[id]", "PATCH", { data: { desc: "No base." } }, { id: made.json.entry.id }, q)).status, 200);
});

await test("the stale-save rule: only a newer save by someone else refuses, never the author's own other tab", () => {
  assert.equal(conflict.staleSave(undefined, { updatedAt: "b", updatedBy: "x" }, "me"), false);
  assert.equal(conflict.staleSave("a", { updatedAt: "a", updatedBy: "x" }, "me"), false);
  assert.equal(conflict.staleSave("a", { updatedAt: "b", updatedBy: "me" }, "me"), false);
  assert.equal(conflict.staleSave("a", { updatedAt: "b", updatedBy: null }, "me"), false);
  assert.equal(conflict.staleSave("a", { updatedAt: "b", updatedBy: "x" }, "me"), true);
  const rows = conflict.differingFields({ name: "A", data: { damageDice: "1d6", notes: "", pictures: { a: 1 } } }, { name: "B", data: { damageDice: "1d8" } });
  assert.deepEqual(rows.map((row) => row.label), ["Name", "Damage dice"]);
});

await test("turns: one author holds an entry, a second is told who, may read or take over, and a lapsed hold frees it", () => {
  const ann = { userId: "ann", name: "Ann" };
  const bo = { userId: "bo", name: "Bo" };
  let step = claims.openClaim(undefined, ann, 1000);
  assert.equal(step.outcome, "mine");
  const held = step.next;
  step = claims.openClaim(held, bo, 2000);
  assert.equal(step.outcome, "held");
  assert.equal(step.holder.name, "Ann");
  assert.equal(step.changed, false);
  // Ann's own second tab is still Ann's.
  assert.equal(claims.openClaim(held, ann, 2000).outcome, "mine");
  // Bo takes over; Ann's next beat is told so.
  step = claims.takeClaim(held, bo, 3000);
  assert.equal(step.holder.name, "Bo");
  const taken = step.next;
  const annBeat = claims.beatClaim(taken, ann, 4000);
  assert.equal(annBeat.outcome, "held");
  assert.equal(annBeat.holder.name, "Bo");
  // Closing lets go; someone else's close changes nothing.
  assert.equal(claims.releaseClaim(taken, ann, 4000).next, taken);
  assert.equal(claims.releaseClaim(taken, bo, 4000).next, undefined);
  // A hold nobody beats for lapses.
  assert.equal(claims.openClaim(taken, ann, 3000 + claims.CLAIM_TTL_MS + 1).outcome, "mine");
});

await test("the editing route holds entries per workshop, for its editors only", async () => {
  const workshop = await shared();
  const opened = await call(owner, "workshops/[workshopId]/editing", "POST", { kind: "world", recordId: "npc:abc", action: "open" }, { workshopId: workshop.id });
  assert.equal(opened.status, 200);
  assert.equal(opened.json.mine, true);
  const second = await call(editor, "workshops/[workshopId]/editing", "POST", { kind: "world", recordId: "npc:abc", action: "open" }, { workshopId: workshop.id });
  assert.equal(second.json.mine, false);
  assert.equal(second.json.holder.name, owner.username);
  const listed = await call(editor, "workshops/[workshopId]/editing", "GET", undefined, { workshopId: workshop.id });
  assert.deepEqual(listed.json.claims.map((claim) => [claim.kind, claim.recordId]), [["world", "npc:abc"]]);
  const took = await call(editor, "workshops/[workshopId]/editing", "POST", { kind: "world", recordId: "npc:abc", action: "take" }, { workshopId: workshop.id });
  assert.equal(took.json.mine, true);
  assert.equal((await call(stranger, "workshops/[workshopId]/editing", "POST", { kind: "world", recordId: "npc:abc", action: "take" }, { workshopId: workshop.id })).status, 404);
  assert.equal((await call(owner, "workshops/[workshopId]/editing", "POST", { kind: "nonsense", recordId: "x", action: "open" }, { workshopId: workshop.id })).status, 400);
  // Removing the co-author lets go of what they held.
  await call(owner, "workshops/[workshopId]/coauthors/[userId]", "DELETE", undefined, { workshopId: workshop.id, userId: editor.id });
  const after = await call(owner, "workshops/[workshopId]/editing", "POST", { kind: "world", recordId: "npc:abc", action: "open" }, { workshopId: workshop.id });
  assert.equal(after.json.mine, true);
});

await test("a WorldForge entry's save records its author, and a clash names the other author", async () => {
  const workshop = await shared();
  const { createWorldEntity, worldView } = await import("../src/lib/db/world-forge.ts");
  const npcType = worldView(workshop.id).doc.types.find((type) => type.shelf === "npc");
  const created = createWorldEntity(workshop.id, { typeId: npcType.id, name: "Sister Veil" });
  assert.ok(!("error" in created), JSON.stringify(created));
  const ref = created.entity.ref;
  const first = await call(editor, "campaigns/[campaignId]/world/entities/[ref]", "PATCH", { tagline: "Keeper of the bell", base: { tagline: "" } }, { campaignId: workshop.id, ref });
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.equal(coauthors.lastEdit(workshop.id, `world:${ref}`).username, editor.username);
  const clash = await call(owner, "campaigns/[campaignId]/world/entities/[ref]", "PATCH", { tagline: "Drowned priest", base: { tagline: "" } }, { campaignId: workshop.id, ref });
  assert.equal(clash.status, 409);
  assert.equal(clash.json.savedBy, editor.username);
  assert.match(clash.json.error, new RegExp(`^${editor.username} changed`));
  const read = await call(owner, "campaigns/[campaignId]/world", "GET", undefined, { campaignId: workshop.id });
  assert.equal(read.json.edits[`world:${ref}`].username, editor.username);
});

await test("a picker in a shared workshop offers the workshop's shelf, the owner's, never the co-author's own", async () => {
  const workshop = await shared("Saltglass Reach");
  const { createHomebrew } = await import("../src/lib/db/homebrew.ts");
  const spell = { level: 1, school: "evocation", castingTime: "1 action", range: "60 feet", duration: "Instantaneous", components: "V, S", desc: "A lance of brine.", classes: ["wizard"] };
  const theirs = createHomebrew(owner.id, { kind: "spell", name: "Brine Lance", data: spell });
  createHomebrew(editor.id, { kind: "spell", name: "Brine Mist", data: spell });
  const search = (user, query) => call(user, "content/[kind]", "GET", undefined, { kind: "spells" }, query);
  const names = (answer) => answer.json.results.filter((row) => row.source === "homebrew").map((row) => row.name).sort();
  // Inside the workshop: the workshop's spell, as its class editor's spell picker asks.
  const inside = await search(editor, `?q=Brine&workshop=${workshop.id}`);
  assert.equal(inside.status, 200, JSON.stringify(inside.json));
  assert.deepEqual(names(inside), ["Brine Lance"]);
  assert.deepEqual(inside.json.unadmitted, [], "the co-author is writing here, so nothing of theirs is called left out");
  // One entry by its slug, as "start from" and the ⓘ card ask.
  const one = await call(editor, "content/[kind]/[slug]", "GET", undefined, { kind: "spells", slug: `homebrew:${theirs.id}` }, `?workshop=${workshop.id}`);
  assert.equal(one.status, 200);
  assert.equal(one.json.entry.name, "Brine Lance");
  // Outside it, the co-author's own shelf, as before.
  assert.deepEqual(names(await search(editor, "?q=Brine")), ["Brine Mist"]);
  // The owner reads their own shelf either way.
  assert.deepEqual(names(await search(owner, `?q=Brine&workshop=${workshop.id}`)), ["Brine Lance"]);
  // Somebody the workshop is not shared with is refused, never shown its shelf.
  assert.equal((await search(stranger, `?q=Brine&workshop=${workshop.id}`)).status, 404);
  // The bestiary shelf too: a creature picker in the workshop finds the owner's.
  await call(owner, "campaigns/[campaignId]/dm/bestiary", "POST", { from: "cr", name: "Reef Stalker", cr: 2 }, { campaignId: workshop.id });
  const beasts = await call(editor, "content/[kind]", "GET", undefined, { kind: "monsters" }, `?q=Reef&workshop=${workshop.id}`);
  assert.ok(beasts.json.results.some((row) => row.name === "Reef Stalker"), JSON.stringify(beasts.json.results.map((row) => row.name)));
  // The client sends that scope from every picker inside a shared workshop.
  const scope = await import("../src/lib/content-scope.tsx");
  assert.deepEqual(scope.scopedParams({ q: "Brine" }, { workshop: workshop.id }), { q: "Brine", workshop: workshop.id });
  assert.equal(scope.scopeQuery({ workshop: "w 1" }, "&"), "&workshop=w%201");
  assert.equal(scope.scopeQuery("c1"), "?campaign=c1", "a bare id is still a table");
  assert.equal(scope.scopeKey(null), "library");
  assert.notEqual(scope.scopeKey({ workshop: "x" }), scope.scopeKey("x"), "a workshop's answers are never a table's");
});

await test("a test fight a co-author starts fields the workshop's creature, not the co-author's own of that name", async () => {
  const workshop = await shared("The Tidal Vault");
  // The co-author has a creature of the same name on their own shelf, much tougher.
  const own = createWorkshop(editor.id, { title: "My Own Prep" });
  const mine = await call(editor, "campaigns/[campaignId]/dm/bestiary", "POST", { from: "cr", name: "Vault Warden", cr: 9 }, { campaignId: own.id });
  assert.equal(mine.status, 201, JSON.stringify(mine.json));
  const made = await call(editor, "campaigns/[campaignId]/dm/bestiary", "POST", { from: "cr", name: "Vault Warden", cr: 1 }, { campaignId: workshop.id });
  assert.equal(made.status, 201, JSON.stringify(made.json));
  const workshopWarden = made.json.monster;
  assert.notEqual(workshopWarden.slug, mine.json.monster.slug);
  // The simulator reads the workshop's creature for its foes.
  const sim = await call(editor, "workshops/[workshopId]/fight-sim", "POST", { creature: { monster: "Vault Warden", count: 1 } }, { workshopId: workshop.id });
  assert.equal(sim.status, 200, JSON.stringify(sim.json));
  // The test table: owned by the co-author who opened it, playing the workshop's shelf.
  const opened = await call(editor, "workshops/[workshopId]/test-fight", "POST", { creature: { monster: "Vault Warden", count: 1 }, party: { kind: "stand-ins" }, runner: "person" }, { workshopId: workshop.id });
  assert.equal(opened.status, 200, JSON.stringify(opened.json));
  const { getActiveEncounter, listEnemies } = await import("../src/lib/db/encounters.ts");
  const { getCampaignById } = await import("../src/lib/db/campaigns.ts");
  const { tableAuthors } = await import("../src/lib/db/homebrew.ts");
  const { spellAuthorsFor } = await import("../src/lib/dm/spell-authors.ts");
  const table = getCampaignById(opened.json.campaignId);
  assert.equal(table.ownerUserId, editor.id, "the test is the co-author's own table");
  assert.deepEqual(tableAuthors(table.id), [owner.id], "its shelf is the workshop's");
  assert.deepEqual(spellAuthorsFor(table), [owner.id]);
  const enemies = listEnemies(getActiveEncounter(table.id).id);
  assert.deepEqual(enemies.map((enemy) => enemy.slug), [workshopWarden.slug], "the workshop's Vault Warden, not the co-author's");
  // The owner's own test reads their shelf, as it always did.
  const ownerTest = await call(owner, "workshops/[workshopId]/test-fight", "POST", { creature: { monster: "Vault Warden", count: 1 }, party: { kind: "stand-ins" }, runner: "person" }, { workshopId: workshop.id });
  assert.equal(ownerTest.status, 200, JSON.stringify(ownerTest.json));
  assert.deepEqual(tableAuthors(ownerTest.json.campaignId), [owner.id]);
  // An ordinary table keeps whoever runs it.
  assert.deepEqual(tableAuthors(own.id), [editor.id]);
});

await test("the record rule: a base only refuses a newer save by someone else; no base (an older app) never does", () => {
  const theirs = { userId: "bo", at: "2026-12-21T10:00:00.000Z" };
  assert.equal(conflict.staleRecordSave(undefined, theirs, "ann"), false);
  assert.equal(conflict.staleRecordSave("", null, "ann"), false, "nobody saved it since sharing began");
  assert.equal(conflict.staleRecordSave("", theirs, "ann"), true, "opened before Bo's first save");
  assert.equal(conflict.staleRecordSave(theirs.at, theirs, "ann"), false, "opened on Bo's save");
  assert.equal(conflict.staleRecordSave("", { ...theirs, userId: "ann" }, "ann"), false, "Ann's own later save");
});

// Every other system a co-author edits takes turns and refuses a clashing
// save the way Homebrew does: the editing route holds it, its open says when
// it was last saved, and a save sent with that time is refused once someone
// else has saved since (src/lib/workshop/record-guard.ts).
const SYSTEMS = [
  {
    label: "a storyboard card",
    create: { route: "campaigns/[campaignId]/dm/storyboard", body: { kind: "hook", title: "The bell tolls" }, id: (json) => json.beat.id },
    hold: (id) => ["story", id],
    patch: (id, title) => ({ route: "campaigns/[campaignId]/dm/storyboard/[beatId]", params: { beatId: id }, body: { kind: "hook", title } }),
  },
  {
    label: "a prepared fight",
    create: { route: "campaigns/[campaignId]/dm/encounter-templates", body: { name: "Bell tower ambush", enemies: "goblin x2" }, id: (json) => json.template.id },
    hold: (id) => ["fight", id],
    patch: (id, name) => ({ route: "campaigns/[campaignId]/dm/encounter-templates/[templateId]", params: { templateId: id }, body: { name } }),
  },
  {
    label: "a roll table",
    create: { route: "campaigns/[campaignId]/dm/roll-tables", body: { name: "Abbey rumours", text: "1. A bell rang at night.\n2. The prior is gone." }, id: (json) => json.table.id },
    hold: (id) => ["table", id],
    patch: (id, name) => ({ route: "campaigns/[campaignId]/dm/roll-tables/[tableId]", params: { tableId: id }, body: { name } }),
  },
  {
    label: "a lore entry",
    create: { route: "campaigns/[campaignId]/lore", body: { category: "history", title: "The Flood", body: "The sea came in." }, id: (json) => json.entry.id },
    hold: (id) => ["world", `lore:${id}`],
    patch: (id, title) => ({ route: "campaigns/[campaignId]/lore/[entryId]", params: { entryId: id }, body: { title } }),
  },
  {
    label: "a cast member",
    create: { route: "campaigns/[campaignId]/dm/npcs", body: { draft: { name: "Sister Moll" } }, id: (json) => json.npc.id },
    hold: (id) => ["world", `npc:${id}`],
    patch: (id, name) => ({ route: "campaigns/[campaignId]/dm/npcs/[npcId]", params: { npcId: id }, body: { draft: { name } } }),
  },
  {
    label: "a faction",
    create: { route: "campaigns/[campaignId]/factions", body: { name: "The Bellwrights" }, id: (json) => json.faction.id },
    hold: (id) => ["world", `faction:${id}`],
    patch: (id, name) => ({ route: "campaigns/[campaignId]/factions/[factionId]", params: { factionId: id }, body: { name } }),
  },
  {
    label: "a shop",
    create: { route: "campaigns/[campaignId]/shops", body: { name: "The Salt Chandler" }, id: (json) => json.shop.id },
    hold: (id) => ["shop", id],
    patch: (id, name) => ({ route: "campaigns/[campaignId]/shops/[shopId]", params: { shopId: id }, body: { name } }),
  },
  {
    label: "a battle map",
    create: { route: "campaigns/[campaignId]/dm/maps", body: { do: "create", name: "Bell tower" }, id: (json) => json.map.id },
    hold: (id) => ["map", id],
    patch: (id, name) => ({ route: "campaigns/[campaignId]/dm/maps/[mapId]", params: { mapId: id }, body: { name } }),
  },
  {
    label: "the region map",
    create: null,
    hold: () => ["region", "home"],
    patch: (_id, notes) => ({ route: "campaigns/[campaignId]/overworld", params: {}, body: { notes } }),
  },
];

for (const system of SYSTEMS) {
  await test(`${system.label}: a co-author's turn, and a save over their newer one refused to compare, then kept knowingly`, async () => {
    const workshop = await shared(`Turns on ${system.label}`);
    const where = { campaignId: workshop.id };
    let id = "";
    if (system.create) {
      const made = await call(owner, system.create.route, "POST", system.create.body, where);
      assert.ok(made.status === 200 || made.status === 201, `${system.label}: ${JSON.stringify(made.json)}`);
      id = system.create.id(made.json);
    } else {
      assert.equal((await call(owner, "campaigns/[campaignId]/overworld", "GET", undefined, where)).status, 200);
    }
    const [kind, recordId] = system.hold(id);
    const editing = (user, action) => call(user, "workshops/[workshopId]/editing", "POST", { kind, recordId, action }, { workshopId: workshop.id });
    const save = (user, value, extra = {}) => {
      const sent = system.patch(id, value);
      return call(user, sent.route, "PATCH", { ...sent.body, ...extra }, { ...where, ...sent.params });
    };
    // Both open it before anyone saves: the owner holds it, the co-author is told.
    const mine = await editing(owner, "open");
    assert.equal(mine.json.mine, true);
    assert.equal(mine.json.saved, null);
    const second = await editing(editor, "open");
    assert.equal(second.json.mine, false);
    assert.equal(second.json.holder.name, owner.username);
    // The co-author takes over and saves on the record as they opened it.
    assert.equal((await editing(editor, "take")).json.mine, true);
    const theirs = await save(editor, "The editor's version", { base: "" });
    assert.equal(theirs.status, 200, `${system.label}: ${JSON.stringify(theirs.json)}`);
    // The owner's save, made on the record as it stood before, is refused with theirs.
    const refused = await save(owner, "The owner's version", { base: mine.json.saved?.at ?? "" });
    assert.equal(refused.status, 409, `${system.label}: ${JSON.stringify(refused.json)}`);
    assert.equal(refused.json.conflict.savedBy, editor.username);
    assert.ok(refused.json.conflict.record, "their record comes back to compare");
    assert.match(refused.json.error, new RegExp(editor.username));
    // Keep mine: saved over theirs knowingly.
    const kept = await save(owner, "The owner's version", { base: refused.json.conflict.savedAt });
    assert.equal(kept.status, 200, `${system.label}: ${JSON.stringify(kept.json)}`);
    // The next open says whose save the record now stands on.
    assert.equal((await editing(editor, "open")).json.saved.name, owner.username);
    // An app that sends no base is never refused.
    assert.equal((await save(editor, "From an older app")).status, 200);
  });
}

world.close();
finish();
