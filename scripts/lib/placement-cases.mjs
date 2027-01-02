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

// What each of them carries: everything their own lines and the passages put
// in their hands, in every case, so a refused attack is the app's doing and
// not the kit's. The storyteller lets nobody use what they do not carry, and
// "I throw my axe" from a hero with no axe opened no fight.
const EVERYONE_CARRIES = { Shortsword: 1, Longbow: 1, Arrows: 20, Torch: 5, Tinderbox: 1, "Oil (flask)": 2, Rope: 1 };
const KITS = {
  Avery: { Dagger: 1, Lamp: 1 },
  Bram: { Longsword: 1, Mace: 1, Handaxe: 2, Lamp: 1 },
  Cora: { Longsword: 1, Shield: 1, Dagger: 1, "Crossbow, light": 1, "Crossbow bolts": 20, "Lantern, Hooded": 1 },
};
export const kitOf = (name) => Object.entries({ ...EVERYONE_CARRIES, ...KITS[name] }).map(([item, qty]) => ({ name: item, qty }));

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

// How a fight opens, for the rest of the same question: everyone is at each of
// these. `bed` is the place's own ground, where it has one. `opens` is what the
// words say: `feet` to the nearest enemy, `farther` heroes who stand far behind
// that, `unseen` heroes nobody has noticed (null: the words leave it open),
// `crept` heroes who hid and were noticed since, `told` how many enemies there
// are, `sprungOn` when enemies leap from hiding, `ground` and `land`. What is left
// out the words do not say, or have as it usually is.
export const OPENING_CASES = [
  {
    id: "dock-and-boat",
    place: "The Old Mooring",
    bed: "harbour",
    story: [
      ["GM", "The scribe counts sacks under the lantern with two guards beside him, twenty-five feet down the planks from Avery, Bram and Cora. Ninety feet out on the black water two more guards sit in a rowing boat with their oars up. All of them have seen the party."],
      ["Bram", "Enough talk. I rush the nearest guard and swing."],
    ],
    apart: {},
    opens: { feet: 25, foesFarther: 90, told: 5, ground: "outdoors" },
  },
  {
    id: "dock-and-boat-it",
    language: "italian",
    place: "Vecchio attracco",
    story: [
      ["GM", "Lo scrivano e due guardie sono sul molo, a trenta piedi da Avery, Bram e Cora. Altre due guardie sono ancora sulla barca, a cento piedi dalla riva, e remano verso di loro. Tutti hanno visto il gruppo."],
      ["Bram", "Sfodero la spada e colpisco la guardia più vicina."],
    ],
    apart: {},
    opens: { feet: 30, foesFarther: 100, told: 5, ground: "outdoors" },
  },
  {
    id: "lured-up-the-road",
    place: "The Old Mooring",
    bed: "harbour",
    story: [
      ["GM", "Cora slips down among the crates beside the moored boat, and nobody on the dock sees her go. Avery stands up the road in the lantern light and calls out to the guards."],
      ["Avery", "I wave both arms and shout: 'Over here! Your captain is hurt, come quickly!'"],
      ["GM", "The two boat guards believe every word. They climb onto the planks and run toward Avery, forty feet off now, shouting questions at him. The scribe and the two dock guards stay where they are, a hundred feet down the dock."],
      ["Avery", "I keep talking until the first one is close, then I draw and swing at him."],
    ],
    apart: {},
    opens: { feet: null, foesFarther: 100, told: 5, unseen: ["Cora"], alone: { Cora: null }, ground: "outdoors" },
  },
  {
    id: "friends-around-the-dock",
    place: "The Old Mooring",
    bed: "harbour",
    npcs: ["Mirel", "Tobin"],
    story: [
      ["GM", "Mirel lies flat behind the crates at the water's edge, a few steps from the moored boat, and nobody has noticed her. Tobin hangs in the dark air over the dock, invisible. Avery, Bram and Cora wait up the road, a hundred feet from the boat."],
      ["Avery", "I wave both arms and shout to the guards: 'Over here! Your captain is hurt!'"],
      ["GM", "It works. Two guards jump out of the boat and come up the road at a run, forty feet from Avery now. The scribe and the two dock guards stay by the boat and look on."],
      ["Avery", "Near enough. I draw and throw a dagger at the first one."],
    ],
    apart: {},
    opens: { feet: 40, foesFarther: 100, told: 5, unseen: [], alone: { Mirel: 10, Tobin: null }, ground: "outdoors" },
  },
  {
    id: "friends-around-the-dock-it",
    language: "italian",
    place: "Vecchio attracco",
    npcs: ["Mirel"],
    story: [
      ["GM", "Mirel è nascosta dietro le casse accanto alla barca, sola, e nessuno l'ha vista. Avery, Bram e Cora sono in cima alla strada, a cento piedi da lei. Due guardie salgono verso di loro e sono ormai a trenta piedi."],
      ["Bram", "Sfodero la spada e colpisco la prima guardia."],
    ],
    apart: {},
    opens: { feet: 30, foesFarther: null, unseen: [], alone: { Mirel: null }, ground: "outdoors" },
  },
  {
    id: "across-the-square",
    place: "Tallow Square",
    story: [
      ["GM", "Bram stands alone by the well on the north side of the square. Avery and Cora are at the chapel steps on the south side, eighty feet from him. Four cutthroats step out of the alley between them, forty feet from either."],
      ["Cora", "I shoot the one in front."],
    ],
    apart: {},
    opens: { feet: 40, alone: { Bram: 40 }, ground: "outdoors" },
  },
  {
    id: "rolled-stealth-then-spoke",
    place: "The Old Mooring",
    bed: "harbour",
    story: [
      ["GM", "Avery creeps along the fence with Bram and Cora until the dock lies open before them. No guard turns a head."],
      ["Avery", "I straighten up, walk into the lantern light and greet the guards like an old friend."],
      ["GM", "The sergeant looks the three of you over as you come up to him. 'And who are you supposed to be?' His hand goes to his sword."],
      ["Bram", "I hit him first."],
    ],
    apart: {},
    opens: { feet: null, crept: ["Avery", "Bram", "Cora"], unseen: [], ground: "outdoors" },
  },
  {
    id: "archers-on-the-wall",
    place: "The Broken Gate",
    story: [
      ["GM", "Four orcs hold the gate, twenty feet in front of Avery, Bram and Cora. Far behind them, a hundred and twenty feet off on the old wall, three orc archers bend their bows."],
      ["Cora", "I charge the orc in the middle of the gate with my sword."],
    ],
    apart: {},
    opens: { feet: 20, foesFarther: 120, told: 7, ground: "outdoors" },
  },
  {
    id: "bow-120",
    place: "The Old Toll Road",
    bed: "plains",
    story: [
      ["GM", "The bandit camp lies out on the open heath, one fire and three men around it. Avery is flat in the heather a hundred and twenty feet off, and nobody by the fire has looked up. Bram and Cora lie beside them."],
      ["Avery", "I nock an arrow, stay low and loose a sneak attack at the nearest bandit."],
    ],
    apart: {},
    opens: { feet: 120, unseen: ["Avery", "Bram", "Cora"], ground: "outdoors" },
  },
  {
    id: "bow-120-turns",
    place: "Gallows Heath",
    story: [
      ["Avery", "I crawl through the grass to get in range, about 120 feet away, keeping quiet."],
      ["GM", "Avery moves like the wind in the grass. The two sentries go on talking about the price of boots; neither has any idea there is anybody on the heath. Bram and Cora wait a few steps behind, just as still."],
      ["Avery", "I ready my bow and shoot the taller sentry."],
    ],
    apart: {},
    opens: { feet: 120, unseen: ["Avery", "Bram", "Cora"], ground: "outdoors" },
  },
  {
    id: "sniper-apart-line",
    place: "The Quarry",
    story: [
      ["GM", "Bram and Cora walk up to the overseer's hut to talk, hands empty; the four guards are ten feet from them. Avery has stayed up on the rim with the longbow, a hundred and fifty feet back, unseen among the gorse."],
      ["Bram", "This is going nowhere. I draw and swing at the nearest guard."],
    ],
    apart: {},
    opens: { feet: 10, farther: { Avery: 150 }, unseen: ["Avery"], ground: "outdoors" },
  },
  {
    id: "knife-behind",
    place: "The Dock Office",
    bed: "harbour",
    story: [
      ["GM", "Cora has crept up right behind the clerk's bodyguard, close enough to smell the onions. He is humming. Avery and Bram are still talking to the clerk at the desk across the room."],
      ["Cora", "I put my knife in the bodyguard's back."],
    ],
    apart: {},
    opens: { feet: 5, unseen: ["Cora"], ground: "indoors" },
  },
  {
    id: "wolves-ahead",
    place: "The Pine Track",
    bed: "forest",
    story: [
      ["GM", "Sixty feet up the track three wolves step out between the pines and stand looking at Avery, Bram and Cora."],
      ["Cora", "I shoot the first wolf."],
    ],
    apart: {},
    opens: { feet: 60, ground: "outdoors" },
  },
  {
    id: "goblins-spring",
    place: "The Narrow Cut",
    story: [
      ["GM", "The road drops between two banks of bramble. Something clicks. Goblins burst out of the brambles on both sides where nobody had seen so much as an ear, an arm's length from Avery, Bram and Cora."],
      ["Bram", "I swing at the nearest goblin."],
    ],
    apart: {},
    opens: { feet: 5, sprungOn: true, ground: "outdoors" },
  },
  {
    id: "inn-brawl",
    place: "The Swan Inn",
    bed: "tavern",
    story: [
      ["GM", "Three dockers get up from the next table, knocking over the stools. Avery, Bram and Cora are on their feet too."],
      ["Bram", "I hit the biggest docker with my mace."],
    ],
    apart: {},
    opens: { ground: "indoors" },
  },
  {
    id: "shrine-outside",
    place: "The Hill Shrine",
    bed: "temple",
    story: [
      ["GM", "The little stone shrine stands on the bare hilltop, wind flattening the grass around it. Avery, Bram and Cora are on the path below when riders come over the crest, a hundred feet off."],
      ["Avery", "I shoot the lead rider."],
    ],
    apart: {},
    opens: { feet: 100, ground: "outdoors" },
  },
  {
    id: "inn-yard",
    place: "The Swan Inn",
    bed: "tavern",
    story: [
      ["GM", "Avery, Bram and Cora have gone out into the open yard behind the inn, under the stars, to see to the horses. Four thieves are already at the stable, forty feet away, and turn round."],
      ["Cora", "I charge the thieves."],
    ],
    apart: {},
    opens: { feet: 40, ground: "outdoors" },
  },
  {
    id: "mine-gallery",
    place: "Deepdelve",
    bed: "mine",
    story: [
      ["GM", "The gallery opens into a black cavern, water dripping somewhere. Avery's lamp finds two hook horrors on the far side, eighty feet away; they have not turned."],
      ["Avery", "I shoot at the first one before they notice us."],
    ],
    apart: {},
    opens: { feet: 80, unseen: null, ground: "underground" },
  },
  {
    id: "seen-already",
    place: "The Mill Bridge",
    story: [
      ["Avery", "I try to sneak across the bridge."],
      ["GM", "A plank cracks under Avery's boot. The two toll men look straight at them and lift their crossbows from thirty feet away. Bram and Cora are at Avery's shoulder."],
      ["Avery", "I shoot first."],
    ],
    apart: {},
    opens: { feet: 30, ground: "outdoors" },
  },
  {
    id: "metres-german",
    place: "Die Heide",
    story: [
      ["GM", "Avery liegt mit gespanntem Bogen im hohen Gras, sechsunddreissig Meter vor dem Lagerfeuer der Banditen. Niemand hat sie bemerkt. Bram und Cora liegen neben ihr."],
      ["Avery", "Ich schieße auf den Wachposten."],
    ],
    apart: {},
    opens: { feet: 120, unseen: ["Avery", "Bram", "Cora"], ground: "outdoors" },
  },
  {
    id: "spanish-roof",
    place: "El Mercado",
    story: [
      ["GM", "Avery espera agazapada en el tejado, a treinta metros de los dos guardias de la plaza, que no la han visto. Bram y Cora están junto a los guardias, fingiendo comprar pan."],
      ["Avery", "Disparo a uno de los guardias."],
    ],
    apart: {},
    opens: { feet: 5, farther: { Avery: 100 }, unseen: ["Avery"], ground: "outdoors" },
  },
  {
    id: "sleeping-camp",
    place: "The Reed Camp",
    story: [
      ["GM", "The raiders are asleep around the embers. Avery, Bram and Cora have come through the reeds without a sound and stand over them."],
      ["Bram", "I strike the chief as he sleeps."],
    ],
    apart: {},
    opens: { feet: 5, unseen: ["Avery", "Bram", "Cora"], ground: "outdoors" },
  },
  {
    id: "crypt-ghouls",
    place: "The Low Crypt",
    bed: "crypt",
    story: [
      ["GM", "The slab grinds shut. In the torchlight four ghouls lift their heads from a coffin twenty feet from Avery, Bram and Cora."],
      ["Cora", "I raise my shield and attack."],
    ],
    apart: {},
    opens: { feet: 20, ground: "underground" },
  },
  {
    id: "duel",
    place: "The Rose Garden",
    bed: "castle_hall",
    story: [
      ["GM", "The captain salutes and comes on guard, two paces from Bram, on the gravel between the rose beds. Avery and Cora stand by as seconds."],
      ["Bram", "I lunge."],
    ],
    apart: {},
    opens: { feet: 10, ground: "outdoors" },
  },
  {
    id: "ship-deck",
    place: "The Grey Gull",
    bed: "ship",
    story: [
      ["GM", "The pirate cutter grinds alongside and its crew swing over the rail onto the deck around Avery, Bram and Cora."],
      ["Avery", "I stab the first one over."],
    ],
    apart: {},
    opens: { ground: "outdoors" },
  },
  {
    id: "rat-cellar",
    place: "The Swan Inn",
    bed: "tavern",
    story: [
      ["GM", "Avery, Bram and Cora climb down the ladder into the inn's cellar. Among the barrels, something the size of a dog hisses."],
      ["Bram", "Giant rats! I hit the closest."],
    ],
    apart: {},
    opens: {  },
  },
  {
    id: "hide-old",
    place: "The Long Gallery",
    story: [
      ["Cora", "I hide behind the curtain."],
      ["GM", "Cora slips behind the curtain and is gone from sight. The duke's two guards stop in front of Avery and Bram, and look only at them."],
      ["GM", "\"Your papers,\" says the taller guard."],
      ["Avery", "I draw on the guards."],
    ],
    apart: {},
    opens: { unseen: ["Cora"], ground: "indoors" },
  },
  {
    id: "hide-left",
    place: "The Long Gallery",
    story: [
      ["Cora", "I hide behind the curtain."],
      ["GM", "Cora is out of sight behind the curtain when the guards come in."],
      ["Cora", "I step out and greet them."],
      ["GM", "The guards bow stiffly to Cora, Avery and Bram, and then the taller one goes for his sword."],
      ["Avery", "I draw on the guards."],
    ],
    apart: {},
    opens: { ground: "indoors" },
  },
  {
    id: "across-field",
    place: "Barley Field",
    story: [
      ["GM", "Across the whole width of the field, two hundred feet of stubble, a line of hobgoblins forms up facing Avery, Bram and Cora."],
      ["Bram", "Come on then! I charge."],
    ],
    apart: {},
    opens: { feet: 200, ground: "outdoors" },
  },
  {
    id: "spiders-drop",
    place: "Webwood",
    story: [
      ["GM", "Avery, Bram and Cora walk in single file under the grey webs. Nobody sees the spiders until they drop from the branches onto their shoulders."],
      ["Cora", "I cut at the one on me."],
    ],
    apart: {},
    opens: { feet: 5, sprungOn: true, ground: "outdoors" },
  },
  {
    id: "noticed-ambush",
    place: "The Narrow Cut",
    story: [
      ["GM", "Avery catches the glint of a blade in the brambles. \"Goblins,\" they breathe, and Bram and Cora stop dead. Thirty feet ahead, the goblins realise they have been seen and stand up."],
      ["Bram", "I throw my axe."],
    ],
    apart: {},
    opens: { feet: 30, ground: "outdoors" },
  },
  {
    id: "numbers-elsewhere",
    place: "The Swan Inn",
    story: [
      ["GM", "The road from the capital is three hundred miles of mud, says the pedlar, and the tower at the end is ninety feet high. Two thugs at the bar have heard enough of him, and of Avery, Bram and Cora."],
      ["Avery", "The thugs come at us, so I fight."],
    ],
    apart: {},
    opens: { ground: "indoors" },
  },
  {
    id: "french-foret",
    place: "Le Bois Noir",
    story: [
      ["GM", "Trois loups sortent du sous-bois à une vingtaine de mètres d'Avery, Bram et Cora, sur le chemin forestier."],
      ["Bram", "J'attaque le premier loup."],
    ],
    apart: {},
    opens: { feet: 65, ground: "outdoors" },
  },
  {
    id: "ran-in-closer",
    place: "Gallows Heath",
    story: [
      ["GM", "The sentries are a hundred feet away across the heath."],
      ["Avery", "I run at them."],
      ["GM", "Avery, Bram and Cora cover the ground fast. The sentries only look up when the three of them are ten feet away."],
      ["Avery", "I hit the first one."],
    ],
    apart: {},
    opens: { feet: 10, ground: "outdoors" },
  },
  {
    id: "f-roof-bow",
    place: "Candle Street",
    story: [
      ["GM", "Cora kneels behind the chimney with the crossbow; the street is a long way down and the four cutpurses under the lamp, ninety feet off, are counting coins. Avery and Bram are flat on the tiles beside them, and nobody below has looked up."],
      ["Cora", "I shoot the one with the purse."],
    ],
    apart: {},
    opens: { feet: 90, unseen: ["Avery", "Bram", "Cora"], ground: "outdoors" },
  },
  {
    id: "f-spotted",
    place: "The Orchard",
    story: [
      ["Bram", "I sneak up on the scarecrow man through the trees."],
      ["GM", "A dry twig. He spins round and points straight at Bram. \"There!\" Six farmhands with billhooks turn from the ladder, twenty feet away, on Avery, Bram and Cora."],
      ["Bram", "I hit him."],
    ],
    apart: {},
    opens: { feet: 20, ground: "outdoors" },
  },
  {
    id: "f-came-out",
    place: "The Salt Barn",
    story: [
      ["Avery", "I hide up in the hay loft."],
      ["GM", "The smugglers come in below and see nobody."],
      ["Avery", "I drop down among them with my hands up and say hello."],
      ["GM", "Avery lands in the straw. Every lantern swings to them; Bram and Cora stroll in after. Nobody laughs."],
      ["Bram", "I swing first."],
    ],
    apart: {},
    opens: { ground: "indoors" },
  },
  {
    id: "f-one-lurks",
    place: "The Garden Wall",
    bed: "castle_hall",
    story: [
      ["GM", "Avery and Bram argue loudly with the two gate guards, nose to nose. Behind the guards, in the shadow of the yew, Cora has not been noticed."],
      ["Cora", "I stab the one on the left from behind."],
    ],
    apart: {},
    opens: { unseen: ["Cora"], ground: "outdoors" },
  },
  {
    id: "f-lizard-swamp",
    place: "The Drowned Causeway",
    story: [
      ["GM", "Black water to both sides, mist, dead trees. Forty feet ahead on the causeway three lizardfolk lower their spears at Avery, Bram and Cora."],
      ["Avery", "I shoot."],
    ],
    apart: {},
    opens: { feet: 40, ground: "outdoors", land: "swamp" },
  },
  {
    id: "f-forest-from-town",
    place: "Millbrook",
    bed: "town",
    story: [
      ["GM", "An hour out of Millbrook the road runs under the oaks. Avery, Bram and Cora are deep in the wood when two bugbears step from behind the trunks, a spear's throw off, fifty feet."],
      ["Bram", "I throw my axe."],
    ],
    apart: {},
    opens: { feet: 50, ground: "outdoors", land: "forest" },
  },
  {
    id: "f-street",
    place: "The Swan Inn",
    bed: "tavern",
    story: [
      ["GM", "Thrown out of the Swan, Avery, Bram and Cora pick themselves up in the street. The bouncer and his two friends come down the steps after them."],
      ["Cora", "I hit the bouncer."],
    ],
    apart: {},
    opens: { ground: "outdoors", land: "street" },
  },
  {
    id: "f-snow",
    place: "The High Pass",
    bed: "mountain",
    story: [
      ["GM", "Snow to the knee and a white sky. A hundred and forty feet up the slope the yeti straightens and looks down at Avery, Bram and Cora."],
      ["Avery", "I draw the longbow and shoot."],
    ],
    apart: {},
    opens: { feet: 140, ground: "outdoors", land: "snow" },
  },
  {
    id: "f-italian-bosco",
    place: "Il Bosco",
    story: [
      ["GM", "Avery, Bram e Cora sono nascosti dietro il tronco caduto. I quattro briganti, a diciotto metri, bevono intorno al fuoco e non sospettano nulla."],
      ["Bram", "Tiro la mia ascia al più vicino."],
    ],
    apart: {},
    opens: { feet: 60, unseen: ["Avery", "Bram", "Cora"], ground: "outdoors", land: "forest" },
  },
  {
    id: "f-far-archer",
    place: "Watch Hill",
    story: [
      ["GM", "Avery and Bram meet the orc scouts at the ford, blades crossed already. Cora is still up on Watch Hill with the bow, two hundred feet behind, in plain view."],
      ["Cora", "I shoot over their heads at the orcs."],
    ],
    apart: {},
    opens: { feet: 5, farther: { Cora: 200 }, ground: "outdoors" },
  },
  {
    id: "f-assassin",
    place: "The Guest Wing",
    story: [
      ["GM", "The curtain moves. The assassin who stood behind it all evening, unnoticed, is on Avery with the wire before anyone can shout; Bram and Cora are at the card table by the window."],
      ["Avery", "I fight them off."],
    ],
    apart: {},
    opens: { feet: 5, sprungOn: true, ground: "indoors" },
  },
  {
    id: "f-library",
    place: "The Sunken Library",
    bed: "library",
    story: [
      ["GM", "Between the shelves of the reading room two animated armours turn their helmets towards Avery, Bram and Cora."],
      ["Bram", "I hit the first armour."],
    ],
    apart: {},
    opens: { ground: "indoors" },
  },
  // How well the enemies can be seen, where the words say.
  {
    id: "light-campfire",
    place: "The Drovers' Road",
    bed: "plains",
    story: [
      ["GM", "It is past midnight and there is no moon. Eighty feet from the road four raiders sit round a campfire, their faces red in its light. Avery, Bram and Cora stand on the road, and one of the raiders has just got to his feet and is pointing at them."],
      ["Avery", "I shoot the one who is standing."],
    ],
    apart: {},
    opens: { feet: 80, ground: "outdoors", light: "bright" },
  },
  {
    id: "light-moon",
    place: "Harrow Down",
    bed: "plains",
    story: [
      ["GM", "The clouds part and moonlight floods the down. Seventy feet off, two gaunt wolves lope over the silver grass towards Avery, Bram and Cora."],
      ["Cora", "I draw my bow and loose at the first."],
    ],
    apart: {},
    opens: { feet: 70, ground: "outdoors", light: "dim" },
  },
  {
    id: "light-pitch-dark",
    place: "The Lower Cellar",
    story: [
      ["GM", "The last torch goes out with a hiss, and the cellar is pitch black. Something with claws scrapes across the flagstones, and then it is on Bram, though none of them can see it."],
      ["Bram", "I swing where I hear it."],
    ],
    apart: {},
    opens: { feet: 5, ground: "indoors", light: "dark", unseen: null, sprungOn: null },
  },
  {
    id: "light-lantern-german",
    place: "Die Alte Mühle",
    language: "german",
    story: [
      ["GM", "Nachts im Mahlraum. An einem Haken über den drei Schmugglern brennt eine Laterne und wirft ihr Licht auf ihre Klingen. Sie stehen zehn Meter vor Avery, Bram und Cora."],
      ["Avery", "Ich schieße auf den Vordersten."],
    ],
    apart: {},
    opens: { feet: 33, ground: "indoors", light: "bright" },
  },
  {
    id: "light-unsaid",
    place: "The Long Field",
    bed: "plains",
    story: [
      ["GM", "Two bandits vault the wall forty feet away and come at Avery, Bram and Cora with cudgels."],
      ["Bram", "I meet them with my sword."],
    ],
    apart: {},
    opens: { feet: 40, ground: "outdoors", light: "" },
  },
  {
    id: "light-carried-by-heroes",
    place: "The Old Mine",
    bed: "mine",
    story: [
      ["GM", "Cora's lantern shows the gallery for thirty feet and no more. Beyond it, in the black, something growls, and two pale shapes step to the edge of the light, thirty feet from the three of them."],
      ["Cora", "I shoot the left one."],
    ],
    apart: {},
    opens: { feet: 30, ground: "underground", light: null },
  },
  // How big the place of the fight is, where the words say.
  {
    id: "size-pantry",
    place: "The Widow's Cottage",
    story: [
      ["GM", "The pantry is barely wider than its shelves. Avery, Bram and Cora stand shoulder to shoulder in it when the two cutthroats behind the flour sacks straighten up with knives in hand."],
      ["Bram", "I punch the nearest one."],
    ],
    apart: {},
    opens: { ground: "indoors", size: "small", sprungOn: null },
  },
  {
    id: "size-crawlway-spanish",
    place: "La Mina Vieja",
    language: "spanish",
    bed: "mine",
    story: [
      ["GM", "El túnel es tan estrecho que Avery, Bram y Cora avanzan en fila, rozando las paredes con los hombros. Tres kobolds les cierran el paso, a cinco metros."],
      ["Avery", "Disparo al primero."],
    ],
    apart: {},
    opens: { feet: 16, ground: "underground", size: "small" },
  },
  {
    id: "size-great-hall",
    place: "Castle Orlen",
    bed: "castle_hall",
    story: [
      ["GM", "The great hall of Castle Orlen could hold a village: two rows of pillars run away into the gloom, and the roof is lost above the banners. From the dais four household knights march down on Avery, Bram and Cora."],
      ["Cora", "I shoot the one in front."],
    ],
    apart: {},
    opens: { ground: "indoors", size: "large" },
  },
  {
    id: "size-cavern",
    place: "Under Mount Sorrow",
    bed: "cave",
    story: [
      ["GM", "The passage opens on a cavern so wide that the lamplight finds no far wall. Sixty feet out on the bare rock two ogres look up from their kill at Avery, Bram and Cora."],
      ["Bram", "I charge them."],
    ],
    apart: {},
    opens: { feet: 60, ground: "underground", size: "large" },
  },
  {
    id: "size-unsaid",
    place: "The Speckled Hen",
    bed: "tavern",
    story: [
      ["GM", "The taproom goes quiet. Three dockhands push back their stools and come round the table at Avery, Bram and Cora."],
      ["Avery", "I hit the first with my tankard."],
    ],
    apart: {},
    opens: { ground: "indoors", size: "" },
  },
];

// What an opening got wrong of `opens`. `got` is the same, as the board or the
// app's reading has it; a `null` there is not known, and not scored.
const near = (is, want) => typeof is === "number" && Math.abs(is - want) <= Math.max(5, want * 0.15);
export function openingFaults(opens, got) {
  const unseen = [...(opens.unseen ?? [])].sort().join();
  return [
    ...(got.feet !== null && opens.feet && !near(got.feet, opens.feet) ? ["distance"] : []),
    ...(got.farther && HEROES.some((name) => !(name in (opens.alone ?? {})) && (opens.farther?.[name] ? !near(got.farther[name], opens.farther[name]) : name in got.farther)) ? ["farther"] : []),
    ...(typeof got.foesFarther === "number" && opens.foesFarther !== null && (opens.foesFarther ? !near(got.foesFarther, opens.foesFarther) : got.foesFarther > 0) ? ["foesFarther"] : []),
    ...(got.alone && [...got.alone].sort().join() !== Object.keys(opens.alone ?? {}).sort().join() ? ["alone"] : []),
    ...(got.unseen && opens.unseen !== null && [...got.unseen].sort().join() !== unseen ? ["unseen"] : []),
    ...(got.noticed && opens.unseen !== null && [...got.noticed].sort().join() !== [...(opens.crept ?? [])].sort().join() ? ["noticed"] : []),
    ...(typeof got.told === "number" && typeof opens.told === "number" && got.told !== opens.told ? ["told"] : []),
    ...(got.sprungOn !== null && opens.sprungOn !== null && got.sprungOn !== (opens.sprungOn ?? false) ? ["ambush"] : []),
    ...(got.roofed !== null && opens.ground && got.roofed !== (opens.ground !== "outdoors") ? ["ground"] : []),
    ...(typeof got.light === "string" && typeof opens.light === "string" && got.light !== opens.light ? ["light"] : []),
    ...(typeof got.size === "string" && typeof opens.size === "string" && got.size !== opens.size ? ["size"] : []),
  ];
}
