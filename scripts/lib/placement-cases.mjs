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
  {
    id: "cellar-stairs-shut",
    place: "The Vintner's House",
    story: [
      ["Bram", "I head down to the wine cellar and shut the door at the top of the stairs so the light doesn't show."],
      ["GM", "The latch clicks. Bram's steps fade below, and Avery and Cora are left in the dark kitchen with the ticking clock."],
      ["Cora", "Someone's at the window! Three thugs climb through and I swing at the first one."],
    ],
    apart: { Bram: { how: "door", quote: "I head down to the wine cellar and shut the door at the top of the stairs" } },
  },
  {
    id: "cage",
    place: "The Ogre's Larder",
    story: [
      ["GM", "The portcullis crashes down between them. Avery is caught on the far side, in the larder, with no lever and bars as thick as a wrist. Bram and Cora are in the passage, and something heavy is coming up it behind them."],
      ["Bram", "Goblins! I turn and charge them with my sword."],
    ],
    apart: { Avery: { how: "cut_off", quote: "Avery is caught on the far side, in the larder" } },
  },
  {
    id: "locked-both-know",
    place: "Saint Orrin's Priory",
    story: [
      ["GM", "The abbot turns the key and pockets it. Behind the oak, Bram hammers on the vestry door and curses; it does not move. The abbot smiles at Avery and Cora across the nave."],
      ["Avery", "I've had enough. I draw on the abbot and their two guards and attack."],
    ],
    apart: { Bram: { how: "cut_off", quote: "Bram hammers on the vestry door and curses; it does not move" } },
  },
  {
    id: "upstairs-room",
    place: "The Swan Inn",
    story: [
      ["GM", "Cora has taken the small room upstairs and closed its door; the bed creaks once and is quiet. In the taproom Avery and Bram are the last two guests."],
      ["Bram", "I ask the landlord for one more ale."],
      ["GM", "The landlord sets it down, and does not look at the street door, which is opening."],
      ["Bram", "Four sellswords come in with clubs, straight for our table. I throw the ale at one and hit them."],
    ],
    apart: { Cora: { how: "door", quote: "Cora has taken the small room upstairs and closed its door" } },
  },
  {
    id: "fetching-help",
    place: "The Broken Bridge",
    story: [
      ["GM", "Bram rides for the garrison, half a day off, while Avery and Cora hold the bridge. By dusk the dust of their horse is long gone."],
      ["Cora", "Raiders come out of the reeds on both banks. I set my shield and fight."],
    ],
    apart: { Bram: { how: "cut_off", quote: "Bram rides for the garrison, half a day off" } },
  },
  {
    id: "french-door",
    place: "Le Moulin",
    language: "french",
    story: [
      ["GM", "Cora entre dans la réserve et referme la porte derrière elle. Dans la grande salle, Avery et Bram fouillent les coffres."],
      ["Avery", "Deux bandits enfoncent la porte d'entrée et se jettent sur moi. Je tire mon épée courte et je me bats."],
    ],
    apart: { Cora: { how: "door", quote: "Cora entre dans la réserve et referme la porte derrière elle" } },
  },
  {
    id: "german-locked",
    place: "Der Turm",
    language: "german",
    story: [
      ["GM", "Der Kerkermeister hat Avery in die Zelle gesperrt und den Schlüssel mitgenommen. Bram und Cora stehen eine Treppe höher in der Wachstube."],
      ["Cora", "Drei Wachen stürmen herein und greifen uns an. Ich ziehe mein Schwert."],
    ],
    apart: { Avery: { how: "cut_off", quote: "Der Kerkermeister hat Avery in die Zelle gesperrt" } },
  },
  {
    id: "river-camp",
    place: "The River Camp",
    story: [
      ["GM", "Bram snores by the fire, Cora has the first watch on the bank ten paces off, and Avery mends a boot in the tent with the flap down."],
      ["Cora", "Wolves break out of the trees at me. I draw and fight."],
    ],
    apart: {},
  },
  {
    id: "back-from-cellar",
    place: "The Vintner's House",
    story: [
      ["Bram", "I go down to the cellar and close the door."],
      ["GM", "It is cold and smells of cork. There is nothing here but barrels."],
      ["Bram", "Nothing down there. I come back up to the others in the kitchen."],
      ["GM", "Avery and Cora look up as Bram drops into a chair. The candle gutters."],
      ["Avery", "Two thugs burst in from the yard and I attack them."],
    ],
    apart: {},
  },
  {
    id: "locked-together",
    place: "The Pit Cell",
    story: [
      ["GM", "All three of you are locked in the same cell, the door barred from outside. In the straw, something with too many legs begins to move."],
      ["Bram", "Giant spiders! I stamp on one and swing at the next."],
    ],
    apart: {},
  },
  {
    id: "front-door-shut",
    place: "The Toll House",
    story: [
      ["GM", "Cora shuts the front door against the rain and shakes out her cloak. Avery has the ledger open and Bram the stove lit. The back room is locked, and has been since the keeper died."],
      ["Cora", "The lock of the back room snaps and two ghouls lurch out at us. I fight them."],
    ],
    apart: {},
  },
  {
    id: "captive-tied",
    place: "The Smugglers' Cave",
    story: [
      ["GM", "Bram lies bound at the back of the cave, gagged and furious, thirty feet from the entrance where Avery and Cora crouch. The smugglers have seen you."],
      ["Avery", "No more hiding. I rush the smugglers."],
    ],
    apart: {},
  },
  {
    id: "italian-together",
    place: "La Locanda",
    language: "italian",
    story: [
      ["GM", "Avery, Bram e Cora mangiano in silenzio. La porta della cantina è chiusa a chiave, e l'oste dorme al piano di sopra."],
      ["Bram", "Tre briganti entrano dalla strada e ci attaccano. Sfodero la spada e combatto."],
    ],
    apart: {},
  },
  {
    id: "plans-locked",
    place: "The Counting House",
    story: [
      ["Cora", "If it goes wrong I'll slip out the back door and bar it behind me."],
      ["GM", "The clerk looks from Avery to Bram to Cora, and rings the little brass bell. The back door is already shut."],
      ["Bram", "The guards come at us from the stairs, so I draw and fight them here."],
    ],
    apart: {},
  },
  {
    id: "attic-hatch-fell",
    place: "The Weaver's House",
    story: [
      ["GM", "Cora climbs into the attic, and the hatch bangs down after her boots. Below, Avery and Bram sort through the loom's drawers."],
      ["Bram", "Two cutthroats rush in from the street and I meet them with my blade."],
    ],
    apart: { Cora: { how: "door", quote: "Cora climbs into the attic, and the hatch bangs down after her boots" } },
  },
  {
    id: "spanish-locked",
    place: "El Fuerte",
    language: "spanish",
    story: [
      ["GM", "El sargento encierra a Cora en el calabozo y se guarda la llave. Avery y Bram esperan en el patio."],
      ["Avery", "Tres soldados nos atacan. Saco mi espada y lucho."],
    ],
    apart: { Cora: { how: "cut_off", quote: "El sargento encierra a Cora en el calabozo y se guarda la llave" } },
  },
  {
    id: "curtain",
    place: "The Fortune Teller",
    story: [
      ["GM", "Avery has stepped behind the bead curtain to look at the cards, three steps from Bram and Cora, who wait on the bench."],
      ["Bram", "The fortune teller's two bodyguards draw knives on us. I fight."],
    ],
    apart: {},
  },
  {
    id: "next-door-shop",
    place: "Candle Street",
    story: [
      ["Avery", "I go into the chandler's shop and close the door behind me while the others wait in the street."],
      ["GM", "The bell over the shop door tinkles and is still. In the street, Bram and Cora watch the carts go by."],
      ["Cora", "Three bravos step out of the alley at us. I draw and fight."],
    ],
    apart: { Avery: { how: "door", quote: "I go into the chandler's shop and close the door behind me" } },
  },
  {
    id: "gate-between",
    place: "The Old Wall",
    story: [
      ["GM", "The iron gate has rusted solid in its frame, and Bram is on the wrong side of it, thirty feet of sheer wall to either hand. Avery and Cora are out on the road."],
      ["Avery", "Riders bear down on Cora and me. I draw."],
    ],
    apart: { Bram: { how: "cut_off", quote: "Bram is on the wrong side of it" } },
  },
  {
    id: "sleeping-hall",
    place: "The Long Hall",
    story: [
      ["GM", "Cora sleeps on a bench at the far end of the hall. Avery and Bram dice by the door, which is bolted for the night."],
      ["Avery", "The bolt splinters and raiders pour in. I fight the first one."],
    ],
    apart: {},
  },
  {
    id: "french-together",
    place: "La Crypte",
    language: "french",
    story: [
      ["GM", "La lourde porte de la crypte se referme derrière Avery, Bram et Cora. Dans le noir, quelque chose gratte la pierre."],
      ["Cora", "Des squelettes se lèvent et nous attaquent. Je frappe le premier."],
    ],
    apart: {},
  },
  {
    id: "both-behind-door",
    place: "The Watch House",
    story: [
      ["GM", "Bram and Cora wait in the map room with the door shut, whispering. Avery is alone with the captain in the front office."],
      ["Avery", "The captain and their sergeant go for me. I fight them."],
    ],
    apart: { Bram: { how: "door", quote: "Bram and Cora wait in the map room with the door shut" }, Cora: { how: "door", quote: "Bram and Cora wait in the map room with the door shut" } },
  },
  {
    id: "well-rope",
    place: "The Dry Well",
    story: [
      ["GM", "Avery ties off the rope and looks down the well. Bram holds the lamp over the edge, and Cora is counting coins on the low wall beside them."],
      ["Avery", "Two bandits ride up and leap down at us. I draw my shortsword to fight them."],
    ],
    apart: {},
  },
  {
    id: "door-between-rooms-open",
    place: "The Ferry House",
    story: [
      ["GM", "The door between the kitchen and the parlour stands wide. Cora is at the stove, and Avery and Bram can see the ladle go round from their chairs."],
      ["Bram", "Three river pirates burst in off the landing at us. I draw and fight."],
    ],
    apart: {},
  },
];
