// Ready-made shops and roll tables to start from (src/lib/workshop/starters/
// index.ts). Original to this project. A shelf's items are the SRD's own, at
// the SRD's prices in copper, by the names the engines know them by.

export type ShopStarter = {
  id: string;
  name: string;
  about: string;
  kind: "general" | "smith" | "apothecary" | "outfitter" | "curiosities";
  size: "hamlet" | "village" | "town" | "city";
  stock: Array<{ itemName: string; qty: number; priceCp: number }>;
};

const item = (itemName: string, qty: number, priceCp: number) => ({ itemName, qty, priceCp });

export const SHOP_STARTERS: ShopStarter[] = [
  { id: "roadside", name: "The Last Dry Stop", about: "What a traveller ran out of, and little else.", kind: "general", size: "hamlet", stock: [item("Rations (1 day)", 20, 50), item("Waterskin", 6, 20), item("Torch", 30, 1), item("Tinderbox", 5, 50), item("Blanket", 6, 50), item("Oil (flask)", 10, 10), item("Rope, Hempen (50 feet)", 4, 100)] },
  { id: "expedition", name: "Up, Down and Back Again", about: "Everything for a climb, a cave or a bad idea.", kind: "outfitter", size: "town", stock: [item("Climber's Kit", 2, 2500), item("Grappling Hook", 4, 200), item("Rope, Hempen (50 feet)", 8, 100), item("Lantern, Hooded", 4, 500), item("Oil (flask)", 20, 10), item("Crowbar", 3, 200), item("Tent, Two-Person", 3, 200), item("Pole (10-foot)", 5, 5)] },
  { id: "healer", name: "Salt and Sage", about: "A healer's back room. Asks what happened, believes none of it.", kind: "apothecary", size: "village", stock: [item("Healer's Kit", 4, 500), item("Potion of Healing", 3, 5000), item("Antitoxin (vial)", 2, 5000), item("Vial", 12, 100), item("Candle", 20, 1)] },
  { id: "blackmarket", name: "Ask for the Cellar", about: "Not on any map. Nobody here has a name.", kind: "curiosities", size: "city", stock: [item("Thieves' Tools", 2, 2500), item("Poison, Basic (vial)", 2, 10000), item("Acid (vial)", 3, 2500), item("Manacles", 3, 200), item("Lock", 2, 1000), item("Caltrops (bag of 20)", 4, 100)] },
  { id: "watch", name: "The Quartermaster's Window", about: "Guard surplus, sold through a hatch.", kind: "smith", size: "town", stock: [item("Spear", 8, 100), item("Crossbow, Light", 3, 2500), item("Shield", 4, 1000), item("Chain Shirt", 2, 5000), item("Manacles", 5, 200), item("Lantern, Hooded", 3, 500)] },
  { id: "holy", name: "Alms and Oddments", about: "Run by a temple, priced by conscience.", kind: "general", size: "village", stock: [item("Holy Water (flask)", 4, 2500), item("Candle", 40, 1), item("Healer's Kit", 2, 500), item("Blanket", 8, 50), item("Rations (1 day)", 12, 50), item("Book", 2, 2500)] },
];

export type TableStarter = { id: string; name: string; rows: string[] };

export const TABLE_STARTERS: TableStarter[] = [
  { id: "rumours", name: "Rumours worth half a drink", rows: ["Someone is buying old maps of this place and burning them.", "The well went sour the night the stranger arrived.", "There is a reward for the missing dog. Nobody offers that much for a dog.", "The keeper of the gate sleeps at noon. Everyone knows. Nobody says why.", "A light was seen in the house that has no doors.", "They found the boat. They did not find the crew, or their shoes.", "The new neighbour has never been seen to eat.", "Do not take the short road this week."] },
  { id: "journey", name: "On the road today", rows: ["The way ahead is blocked, and the block was built, not fallen.", "Someone has been walking in your footprints.", "A fellow traveller asks to share the fire and will not say where they are going.", "Fresh tracks cross the road and stop in the middle of it.", "The weather turns an hour before anyone expected it.", "A marker points the wrong way. The nails are new.", "You find a camp, still warm, with food for one more.", "Nothing happens, which by evening has everyone on edge."] },
  { id: "complication", name: "Something goes wrong", rows: ["Somebody you trusted is early.", "The thing you came for has already been moved.", "A bystander recognises one of you.", "The way out closes behind you.", "Two groups want the same thing at the same time.", "What you brought for this does not work here.", "It starts to rain, and that matters.", "The person in charge is not who you were told."] },
  { id: "pockets", name: "In their pockets", rows: ["A key with the teeth filed off.", "Half a letter, torn through the name.", "Three buttons that match nothing they are wearing.", "A child's drawing, folded very small.", "A receipt for something that was never delivered.", "A list of names. Two are crossed out.", "Dried flowers wrapped in a handkerchief.", "More money than someone like this should have."] },
  { id: "room", name: "What stands out in this room", rows: ["Everything is clean except one chair.", "There is a draught, and no window.", "The clock has been stopped on purpose.", "Scratches on the inside of the door.", "Two cups, one still warm.", "A picture turned to face the wall.", "The floor sounds hollow in one corner.", "Someone left in a hurry and took only one shoe."] },
  { id: "wants", name: "What they want right now", rows: ["To be somewhere else before nightfall.", "To find out what you know without asking.", "Somebody to blame.", "One honest answer.", "A favour they are too proud to name.", "To be seen talking to you.", "Not to be seen talking to you.", "Dinner, and no more questions."] },
  { id: "omens", name: "Small omens", rows: ["Every bird leaves at once.", "Your shadow is a moment late.", "The fire burns the wrong colour, then pretends it did not.", "Someone says your name in an empty room.", "Milk turns while you are looking at it.", "The same stranger, for the third time today.", "All the dogs face the same way.", "You remember this conversation, and how it ends."] },
  { id: "twist", name: "It was not what it seemed", rows: ["The victim arranged it.", "There are two of them.", "It was a test, and you are still in it.", "The reward was never real. The danger was.", "It happened before, and was covered up.", "They are protecting someone worse.", "Your employer already knew.", "It is not over. It has not started yet."] },
  { id: "treasure", name: "Odd things of small worth", rows: ["@item: Spyglass", "A ring too large for any finger in the room.", "@item: Lock", "A bottle of something very old, half full.", "A fine cloak with somebody else's crest picked out of it.", "@item: Book", "A music box that plays all but the last note.", "A coin nobody here has seen before."] },
  { id: "crowd", name: "Faces in the crowd", rows: ["A performer who has noticed they are losing their audience to you.", "Two old friends pretending to argue.", "A messenger with the wrong address.", "Somebody selling the same thing as the stall beside them, cheaper, and nervous.", "A guard off duty and determined to stay that way.", "A visitor who asks you for directions you do not know either.", "A child following you at what they think is a distance.", "Someone who looks away a moment too late."] },
];
