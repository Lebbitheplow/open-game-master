// Ready-made places to start from (src/lib/workshop/starters/index.ts):
// the kind of spot every region has somewhere, written to sit in any
// setting. A name and what a traveller would say about it, the two things
// a new place on the region map asks for. Original to this project.

export type PlaceStarter = { id: string; name: string; blurb: string };

export const PLACE_STARTERS: PlaceStarter[] = [
  { id: "crossroads-inn", name: "The Crossroads Inn", blurb: "Four roads, one roof, and a landlord who remembers every face that paid late." },
  { id: "ferry", name: "The Old Ferry", blurb: "The bridge washed out years ago. The crossing costs whatever you look able to pay." },
  { id: "watchtower", name: "The Broken Watchtower", blurb: "Nobody has kept watch here in a generation, but the fire on top was lit last night." },
  { id: "market-town", name: "Market Cross", blurb: "Busy on the seventh day, empty on the rest, and full of strangers either way." },
  { id: "shrine", name: "The Roadside Shrine", blurb: "Travellers leave a coin and take a blessing. Lately the coins have stopped vanishing." },
  { id: "mine", name: "The Flooded Mine", blurb: "Closed since the water came up. Some say the water came up for a reason." },
  { id: "manor", name: "Greywall Manor", blurb: "The family still lives there. Nobody in the village has seen them in a year." },
  { id: "camp", name: "The Drovers' Camp", blurb: "Herders stop here between the hills and the market, and trade news for salt." },
];
