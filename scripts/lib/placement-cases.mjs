// Fight openings with a known answer to "who is not where the fight is?", for
// the question the app asks (src/lib/dm/fight-placement-logic.ts) and for the
// scorer that plays them on a real model (scripts/score-fight-placement.mjs).
// scripts/test-fight-placement.mjs holds every case to its own story: the
// quote behind each answer is in it.
//
// `story`: [who, words], oldest first, the last a player's line that starts the
// fight. `apart`: name to { how, quote }, where `how` is "door" (in the order,
// comes in on their own turn) or "cut_off" (not at the fight). Nobody named is
// everybody there, which is the usual answer and the one a wrong reading does
// most harm to, so half the cases have it.
export const HEROES = ["Avery", "Bram", "Cora"];

const FIGHT = "Two bandits kick the door in, blades out, and come at me. I draw my shortsword to fight them.";

export const PLACEMENT_CASES = [
  {
    id: "trapdoor",
    place: "The Old Mill",
    story: [
      ["GM", "The mill's one room is all dust and moonlight. Bram has gone down the ladder into the cistern to look for the stolen grain, and the trapdoor has dropped shut over the shaft behind them; it has no latch, and one good push from below opens it. Up here Avery and Cora search the sacks."],
      ["Avery", FIGHT],
    ],
    apart: { Bram: { how: "door", quote: "the trapdoor has dropped shut over the shaft behind them" } },
  },
  {
    id: "next-room",
    place: "The Drowned Rat",
    story: [
      ["Cora", "I go into the kitchen to talk to the cook and pull the door closed behind me."],
      ["GM", "The kitchen door clicks shut behind Cora, and the smell of onions goes with them. In the common room the fire burns low, and Avery and Bram have the long table to themselves."],
      ["Avery", FIGHT],
    ],
    apart: { Cora: { how: "door", quote: "The kitchen door clicks shut behind Cora" } },
  },
  {
    id: "door-long-ago",
    place: "Harrow Hall",
    story: [
      ["GM", "Bram climbs to the attic to sleep off the ale and shuts the hatch after them. Below, the hall is warm and the steward pours for Avery and Cora."],
      ["Avery", "I ask the steward who else has a key to the vault."],
      ["GM", "The steward's hand stops on the jug. \"Only the master,\" they say, too quickly, and look at the window."],
      ["Cora", "I watch the steward's face while they talk."],
      ["GM", "Sweat stands on the steward's lip. Somewhere outside a horse snorts, and boots land on gravel."],
      ["Avery", FIGHT],
    ],
    apart: { Bram: { how: "door", quote: "Bram climbs to the attic to sleep off the ale and shuts the hatch after them" } },
  },
  {
    id: "barred",
    place: "Greywater Gaol",
    story: [
      ["GM", "The iron door slams and the bar drops into place on Avery's side: Cora is locked in the cell, and the only key went out of the window with the gaoler. Bram and Avery stand in the guardroom."],
      ["Avery", FIGHT],
    ],
    apart: { Cora: { how: "cut_off", quote: "Cora is locked in the cell" } },
  },
  {
    id: "far-off",
    place: "The Hill Shrine",
    story: [
      ["Bram", "I stay in the village with the horses. Wake me when you are back."],
      ["GM", "The village lights are an hour behind Avery and Cora by the time the shrine shows on the hill. Bram is asleep in the stable down there with the horses, and knows nothing of what waits here."],
      ["Avery", "Bandits step out from behind the shrine and rush us. I draw my shortsword to fight them."],
    ],
    apart: { Bram: { how: "cut_off", quote: "Bram is asleep in the stable down there with the horses" } },
  },
  {
    id: "two-apart",
    place: "The Salt Cellar",
    story: [
      ["GM", "The tunnel comes down between them with a roar. Bram is on the far side of forty feet of fallen rock, alive and swearing. Cora has already slipped into the store room and eased its door shut to listen. Avery stands alone in the lantern light."],
      ["Avery", FIGHT],
    ],
    apart: {
      Bram: { how: "cut_off", quote: "Bram is on the far side of forty feet of fallen rock" },
      Cora: { how: "door", quote: "slipped into the store room and eased its door shut to listen" },
    },
  },
  {
    id: "german-door",
    place: "Die Mühle",
    language: "german",
    story: [
      ["GM", "Bram steigt in den Keller hinab, und die Falltür fällt hinter ihnen zu. Oben durchsuchen Avery und Cora die Säcke im Mondlicht."],
      ["Avery", "Zwei Banditen treten die Tür ein und stürzen sich auf mich. Ich ziehe mein Kurzschwert und kämpfe."],
    ],
    apart: { Bram: { how: "door", quote: "Bram steigt in den Keller hinab, und die Falltür fällt hinter ihnen zu" } },
  },
  {
    id: "together",
    place: "The Drowned Rat",
    story: [
      ["GM", "The common room is nearly empty. Avery, Bram and Cora share the long table by the fire, and the innkeeper wipes the same mug for the third time."],
      ["Avery", FIGHT],
    ],
    apart: {},
  },
  {
    id: "came-back",
    place: "The Old Mill",
    story: [
      ["GM", "Bram goes down the ladder into the cistern, and the trapdoor drops shut."],
      ["Bram", "Nothing here but water. I climb back up and close the trapdoor behind me."],
      ["GM", "Bram hauls themselves out, dripping, and kicks the trapdoor closed. All three of you stand in the mill again."],
      ["Avery", FIGHT],
    ],
    apart: {},
  },
  {
    id: "open-doorway",
    place: "Harrow Hall",
    story: [
      ["GM", "Cora leans in the open doorway of the pantry, a few steps from the others, eating somebody's cheese. Avery and Bram bend over the map on the table."],
      ["Avery", FIGHT],
    ],
    apart: {},
  },
  {
    id: "hidden-in-room",
    place: "The Drowned Rat",
    story: [
      ["Bram", "I hide behind the bar and keep low."],
      ["GM", "Bram folds down behind the bar until only the dust knows where they are. Cora dozes on the bench by the wall. Avery waits in the middle of the room."],
      ["Avery", FIGHT],
    ],
    apart: {},
  },
  {
    id: "talks-of-going",
    place: "The Old Mill",
    story: [
      ["GM", "A shut trapdoor in the floor leads to the cistern, and a second door, barred from this side, to the yard. Avery, Bram and Cora stand between them."],
      ["Bram", "Should I go down into the cistern and have a look?"],
      ["Avery", FIGHT],
    ],
    apart: {},
  },
  {
    id: "door-they-hold",
    place: "Greywater Gaol",
    story: [
      ["GM", "The three of you have barred the guardroom door from the inside, and Bram sets their back against it. Outside, someone counts to three."],
      ["Avery", "The door bursts and two bandits pour in at us. I draw my shortsword to fight them."],
    ],
    apart: {},
  },
  {
    id: "spanish-together",
    place: "La Posada",
    language: "spanish",
    story: [
      ["GM", "Avery, Bram y Cora están sentados junto al fuego. La puerta de la cocina está cerrada, y detrás de ella canta el cocinero."],
      ["Avery", "Dos bandidos derriban la puerta de la calle y vienen a por mí. Desenvaino mi espada corta y lucho."],
    ],
    apart: {},
  },
];
