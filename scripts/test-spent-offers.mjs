// The count of what a hero has left on their turn, and the offers of a swing
// or a bonus action that are already gone (full arc run 2026-12-28, #61). The
// sentences are the run's own.
import { describe, expect, it } from "vitest";
import { withoutSpentOffers } from "../src/lib/dm/spent-offers-logic.ts";

const names = ["Sarnivax", "Isk", "the paladin"];
const OVER = { names, attacks: true, bonus: false };
const NO_BONUS = { names: ["Ode", "Isk"], attacks: false, bonus: true };
const STORY = "The blade comes down across the veteran's shoulder and the man folds over his own shield, breath gone out of him.";
const cut = (tail, spent) => withoutSpentOffers([`${STORY} ${tail}`], spent)[0];

describe("a swing that is not there", () => {
  it.each([
    "He has one more strike in him this turn.",
    "Sarnivax has one more swing this turn.",
    "Isk has one more attack this turn.",
    "He still has one attack left this turn.",
    "Sarnivax has one more swing this turn — what does he make of it?",
    "He has one more swing in him this turn. What does he make of it — another strike, a shove, or does he step back?",
    "The paladin has one more swing in him this turn.",
  ])("goes: %s", (tail) => expect(cut(tail, OVER)).toBe(STORY));

  it("leaves what else the sentence tells", () => {
    expect(cut("Isk has one more swing in him this turn, and Mother Quill's hand is still in his.", OVER)).toBe(`${STORY} Mother Quill's hand is still in his.`);
    expect(cut("Sarnivax has one more swing in him this turn, a bonus action, and a little movement left.", OVER)).toBe(`${STORY} Sarnivax has a bonus action, and a little movement left.`);
  });

  it("stands while the engine still counts it", () => {
    const told = [`${STORY} Isk has one more swing in him this turn.`];
    expect(withoutSpentOffers(told, { names, attacks: false, bonus: false })).toEqual(told);
  });
});

describe("a bonus action that is spent", () => {
  it("goes, and the movement stays", () => {
    expect(cut("Ode still has her movement and her bonus action.", NO_BONUS)).toBe(`${STORY} Ode still has her movement.`);
    expect(cut("Her movement is still in hand, and so is her bonus action.", { ...NO_BONUS, names: ["Her movement"] })).toBe(`${STORY} Her movement is still in hand.`);
    expect(cut("Isk has a bonus action left.", NO_BONUS)).toBe(STORY);
  });
});

describe("story that only sounds like an offer", () => {
  it.each([
    "Isk has two cuts across his arm, and neither is deep.",
    "Isk's second strike lands clean and hard, and the plate rings like a struck bell.",
    "The Warden has one more swing in it this turn.",
    "“He has one more swing in him,” says the sergeant.",
    "Isk has one shot in the old pistol and no powder.",
    "Ode has her movement and no bonus action left to spend.",
  ])("stays: %s", (tail) => {
    expect(cut(tail, OVER)).toBe(`${STORY} ${tail}`);
    expect(cut(tail, NO_BONUS)).toBe(`${STORY} ${tail}`);
  });
});
