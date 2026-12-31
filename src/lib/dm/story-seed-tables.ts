// What a new story is drawn from (story-seed-logic.ts). A local model asked
// to invent a campaign from an empty page writes the same one: of 88 plans
// one narrator wrote, 78 had something ancient sealed under something, and
// Maren and Aldric were in 54 each (captures of 2026-12-27 to 28). A person
// running a table reaches for a random table then, and so does this.
//
// Each line is worded for any world: no magic, no century, no crown, so a
// line drawn for a harbor town works in a sprawl or a wasteland. None names
// a person, a place or a thing a planner could copy into its plan as it is
// (nameRegisterHint in genres.ts met the same fault): they say what sort of
// trouble it is, never what it is called.

// What is wrong when the story begins.
export const TROUBLES: readonly string[] = [
  "a debt nobody alive agreed to has come due for a whole community",
  "someone well loved has come home after years away, and is not lying about who they are, only about why",
  "two sides have both buried the same dead person and both are telling the truth",
  "a thing everyone depends on every day is running out, and the only person who knows has started selling theirs",
  "a peace is to be signed in a few days, and somebody needs it to fail without being seen to want that",
  "children are coming back from somewhere with skills nobody taught them",
  "a road, a bridge or a crossing has begun to take payment, and people pay without being able to say what they gave",
  "an honest official has been replaced by a kinder one, and things get steadily worse",
  "people are being invited to something by name, and the ones who refuse are the ones who disappear",
  "a whole district is being bought, house by house, at a price that is far too good",
  "a famous rescue never happened, and the last witness has decided to say so",
  "someone is quietly undoing one family's good deeds, one at a time, back through the years",
  "a working animal, machine or tool that everyone relies on has begun refusing one particular person",
  "a condemned prisoner is the only one telling the truth, and has a week",
  "the winner of an old contest is being hunted by the people who lost it",
  "a healer's cures hold, and each cured person has stopped caring about one thing they used to love",
  "a border has moved overnight, and there are papers to show it was always there",
  "a message meant to be delivered long ago has arrived, and somebody is killing to keep it unread",
  "a town has agreed on a lie to protect one of its own, and a stranger has been hurt by it",
  "a harvest, haul or season has been too good, and the neighbors want to know where theirs went",
  "a guard, a crew or a company has deserted together and will not say what they were ordered to do",
  "somebody is collecting ordinary objects that belonged to ordinary people, and paying very well",
  "a marriage, an heir or a will has been arranged that nobody named in it asked for",
  "a building, ship or station is being repaired by workers nobody hired",
  "a person everyone remembers has no grave, no house and no portrait",
  "the wrong person has been given a great honor and cannot refuse it safely",
  "a rival crew has been doing good works in the party's name, for a reason",
  "a game that everyone in the area plays has started to have consequences",
  "someone is teaching the poor to do a thing only the powerful were allowed to do, and it is working",
  "a disaster was foreseen exactly, and the person who foresaw it stood to gain",
  "a long-running feud has gone silent, and both sides are arming",
  "refugees are arriving from a place that sends cheerful letters",
];

// What the one behind it wants. A reason a decent person could have.
export const MOTIVES: readonly string[] = [
  "to keep a promise made to someone who died believing it",
  "to be forgiven by one person who will never do it",
  "to stop something worse that nobody else has believed them about",
  "to give back what their family took, whoever has to pay for it now",
  "to be the last of their trade, so that nobody has to do it again",
  "to protect a child who does not know they are in danger, or why",
  "to win an argument they lost in public years ago",
  "to hold together a community that would tear itself apart if it knew the truth",
  "to be left alone, at any cost to anybody who comes near",
  "to finish what a beloved teacher began, though the teacher begged them to stop",
  "to get home, by a way that closes behind them",
  "to prove that everybody has a price, having once sold something dear for theirs",
  "to pay off a creditor far worse than they are, a little at a time",
  "to be remembered as the hero of the thing they caused",
  "to free people who have grown used to not being free, and do not want it",
  "to keep somebody alive who has asked to be let go",
  "to make the powerful feel, once, what an ordinary bad year is like",
  "to hide a mistake that was small when it was made",
  "to have the choice that was taken from them, by taking it from everybody",
  "to save the thing they were hired to destroy",
  "to outlive a prophecy, diagnosis or sentence by a single day",
  "to be useful again, after being thanked and sent away",
  "to keep two people they love from ever meeting",
  "to buy back a name, a face or a past",
];

// What turns it over halfway.
export const TURNS: readonly string[] = [
  "the party's employer has told them nothing false, and left out the one thing that matters",
  "the victims planned it",
  "it already worked, some time ago, and this is what success looks like",
  "the person they are looking for has been helping them from the first scene",
  "there are two culprits who do not know about each other",
  "the proof is genuine and the conclusion everybody draws from it is wrong",
  "stopping it is easy, and the people it would fall on have done nothing",
  "the party's first good deed is what made the rest possible",
  "someone they beat comes to them for shelter, from something real",
  "the thing everyone is fighting over was destroyed before the story began",
  "the villain is winning because more people agree with them every day",
  "the one who asked for help is the one who will lose most if they succeed",
  "the danger is real, and the date everybody has been told is a lie",
  "the enemy has been keeping a rule all along, and it is one that can be used",
  "somebody has been paying for the party's luck",
  "the captive has had the keys for weeks",
  "the two sides are led by the same family",
  "the record was changed by the person who kept it, out of kindness",
  "the monster is the only witness",
  "what was stolen has been put back, slightly different",
  "the traitor told them so to their faces, early, and was taken for joking",
  "the last piece is something one of the heroes has carried from the start",
];

// Where it is felt: a scene the story should hold somewhere.
export const STAGES: readonly string[] = [
  "a celebration that has to go on whatever happens",
  "a place of work in the middle of a shift, with people who cannot stop",
  "a crossing by water, rail, rope or ice that cannot be turned back",
  "a public hearing where everyone is allowed to speak once",
  "an auction where the party has something others want",
  "a house where every room belongs to somebody who is not speaking to the others",
  "a contest the heroes have to lose convincingly",
  "a market that is only open for an hour",
  "a kitchen, during the most important meal of the year",
  "a place built for many people with only three left in it",
  "a funeral with the wrong mourners",
  "a school, on the day of an examination",
  "a storehouse of things that were confiscated",
  "a long queue in which something is badly wrong",
  "a workshop where the thing being made is not what anybody ordered",
  "a performance whose script has been changed",
  "a siege in which both sides are waiting for the same person",
  "a garden, farm or tank room kept by somebody who trusts nobody else with it",
  "a hospital, sickhouse or shelter where one patient should not be there",
  "a village or block on the one day it may break its own rules",
  "a high place in bad weather, with somebody who will not come down",
  "a tavern, canteen or bar that both sides have agreed is neutral",
];

// What winning asks for.
export const PRICES: readonly string[] = [
  "someone good has to be told a thing that will change how they see their whole life",
  "a wrong has to be left standing so that a greater one can be put right",
  "the party has to give credit for it to somebody who does not deserve it",
  "a place people love cannot be saved along with the people in it",
  "an enemy has to be trusted with something, and there is no way to be sure",
  "the truth ends a peace that was built on the lie",
  "somebody has to stay behind and do the job from now on",
  "what was lost can come back, though not as it was",
  "the person who helped them most has to answer for what they did before",
  "a useful power, tool or friend has to be given up for good",
  "everybody gets what they asked for, and one of them should not",
  "the heroes have to break a promise they made in the first act",
  "winning makes them responsible for what comes next",
  "two people who both deserve it need the same thing",
  "the villain has to be allowed to be right about something",
  "it can be stopped only by someone it has been good to",
];

// What an act can be made harder or stranger by, for the acts written once
// play is under way (arc.ts detailNextAct).
export const WRINKLES: readonly string[] = [
  "someone the party helped comes back, and wants more than thanks",
  "a rival is after the same thing for a better reason",
  "the obvious way in is open, because nobody expects it to be used",
  "an ally has made a deal on the party's behalf without telling them",
  "the weather, the season or the hour is on nobody's side",
  "somebody has to be moved who cannot be moved quickly",
  "the locals have a name for the party already, and it is not flattering",
  "the thing they came for is being used for something decent",
  "a minor enemy wants out, and knows something",
  "two people who matter each ask the party not to tell the other",
  "the place has a rule that sounds foolish and is not",
  "word of what they did last arrived before them, badly told",
  "someone is pretending to be hurt, or pretending not to be",
  "what looks like a trap is a cry for help, or the other way round",
  "they are mistaken for someone, and it is useful until it is not",
  "the enemy offers a fair price",
  "a child, a servant or a clerk has seen everything and has not been asked",
  "an old friend of one side is on duty for the other",
  "something they left behind is found by the wrong person",
  "help arrives, and it is the last person they would have asked",
  "the person in charge would like very much to be told what to do",
  "the prize is alive, or has an opinion",
  "a thing that was easy last time does not work any more",
  "there is a second door, and somebody has just come through it",
];

// Names for the people and places a plan invents, for the English tables of
// the plain genres, where the model has only its own few to reach for. A
// world pack or a table's own genre brings names of its own. f, m, n: she,
// he, either. No pool holds a name of WORN_NAMES, and each is longer than
// its list there, so that every worn name has one of its own to become.
export type NamePool = Readonly<Record<"f" | "m" | "n" | "family" | "place", readonly string[]>>;

const words = (text: string): string[] => text.trim().split(/\s*,\s*/);

export const NAME_POOLS: Readonly<Record<"old" | "town" | "late", NamePool>> = {
  // Swords and kingdoms.
  old: {
    f: words("Aldusa, Annik, Bethoc, Brisa, Cateline, Dagny, Demelza, Dorrit, Ebba, Edony, Emmot, Estrild, Fenna, Frideswid, Gisla, Godeleva, Grissel, Gunnora, Hawis, Hilla, Idony, Ingrith, Isemay, Jacomine, Jorunn, Katla, Keziah, Lettice, Lovota, Mabily, Marsilla, Merewen, Muriella, Nesta, Odile, Orabel, Pernel, Philippa, Quenell, Ragna, Richenda, Rohese, Sabeline, Sanchia, Sidony, Sunniva, Tamsin, Tephany, Thora, Tibba, Ulrica, Ursley, Winifred, Wymarca, Yolande, Zita"),
    m: words("Achard, Amis, Anketil, Baldric, Bartram, Berthold, Bogdan, Brice, Cuthwin, Diggory, Drogo, Eadric, Emeric, Everard, Faramund, Fulk, Gamelin, Gervase, Gilpin, Godric, Grimbald, Guiscard, Hamo, Havelock, Hob, Ingram, Ivo, Jankin, Jory, Kester, Lambert, Leofric, Lubin, Marmaduke, Mauger, Nichol, Odo, Osbert, Peverell, Piers, Quentin, Radulf, Reynard, Roald, Rufus, Sewal, Sigbert, Tancred, Tobit, Torold, Ulf, Umfrey, Walerand, Wat, Wendel, Wystan"),
    n: words("Averill, Bay, Blaise, Corin, Dace, Emlyn, Fennick, Gale, Hollis, Jessamy, Larkin, Lorne, Merrion, Nevin, Perrin, Quill, Reeve, Sorrel, Tansy, Tully, Vesper, Wren"),
    family: words("Applegarth, Arkwright, Barleycorn, Bellwether, Birdsall, Bonecutter, Bramhall, Brokenshire, Candlish, Cartwright, Chandler, Clutterbuck, Cordwainer, Crickmore, Culpepper, Dabney, Dunnock, Eelmonger, Fairweather, Farthing, Fettiplace, Fullalove, Gaunt, Giltspur, Goodenough, Gosling, Hardcastle, Harkaway, Honeycutt, Hurdle, Inkpen, Kettleburn, Lackland, Larkrise, Lightfoot, Lovejoy, Makepeace, Merriweather, Mudge, Nettlefold, Oatway, Ormerod, Outlaw, Pargeter, Pennyfather, Quartermain, Ragwort, Ropewalk, Saltonstall, Scattergood, Shacklock, Shoesmith, Spurling, Standfast, Swithin, Tallow, Threadgold, Tolliver, Twelvetrees, Underhay, Wainwright, Weatherhead, Woolgar, Yarrow"),
    place: words("Abbot's Leap, Amberley Stair, Barrowdine, Beggar's Mercy, Birkrigg, Bitterwell, Brackenrigg, Candlewick Reach, Carrow, Cattlegate, Chalkhythe, Cinder Row, Copperas, Corbel, Cradlemoor, Dimity, Drumlin, Dunmarrow, Eelpie, Farrowdale, Ferrybridge, Fiddler's Rest, Four Bells, Gannet Head, Goosegate, Greywether, Hagworthy, Hartsease, Herringfleet, High Garth, Honister, Kettlewick, Lanternhythe, Larkbarrow, Long Sutter, Lowmoor, Marrick, Millrace, Nine Acre, Oxhythe, Pennyquick, Pilgrim's Hatch, Quarrendon, Redgorse, Rook's Nest, Saltersgate, Scarrowby, Sheepwash, Skelling, Slaughterford, Southernhay, Spindle Cross, Starling Cote, Sweetmarsh, Tanner's Yard, Threepenny, Tollard, Turnagain, Weighbridge, Whinfell, Widow's Acre, Withy Beck, Wrangle"),
  },
  // Manors, gaslight and small towns.
  town: {
    f: words("Adelaide, Agatha, Beatrix, Bertha, Cecily, Clementine, Constance, Cordelia, Dorothea, Edith, Effie, Enid, Ernestine, Euphemia, Fanny, Florence, Geraldine, Gwendolen, Harriet, Hester, Hyacinth, Imogen, Josephine, Lavinia, Letitia, Lottie, Mabel, Millicent, Muriel, Nell, Octavia, Olive, Prudence, Rosamund, Sybil, Tabitha, Ursula, Vera, Winifred, Zillah"),
    m: words("Abel, Albert, Ambrose, Archibald, Augustus, Barnaby, Bertram, Cedric, Clement, Cornelius, Cuthbert, Digby, Ebenezer, Edmund, Ephraim, Ernest, Ezra, Fergus, Frederick, Gilbert, Hector, Horace, Humphrey, Jabez, Jasper, Josiah, Lionel, Montague, Mortimer, Nathaniel, Neville, Obadiah, Oswald, Percival, Reginald, Rupert, Silas, Thaddeus, Wilfred, Zachary"),
    n: words("Auberon, Beverley, Clary, Darcy, Evelyn, Frances, Hilary, Jocelyn, Kit, Lindsay, Marion, Sidney, Vivian, Winter"),
    family: words("Abernathy, Attwater, Babbage, Bagshot, Bickerstaff, Birtwhistle, Cadwallader, Catchpole, Clegg, Crabtree, Dalrymple, Dewhurst, Entwistle, Fothergill, Garside, Grimshaw, Hathersage, Higginbottom, Hobday, Jessop, Kershaw, Leadbetter, Lumley, Micklethwaite, Murgatroyd, Nuttall, Oldroyd, Peabody, Pettigrew, Pomfret, Quigley, Ramsbottom, Satterthwaite, Sidebotham, Snodgrass, Strickland, Tattersall, Twelvetrees, Undershaw, Wigglesworth, Winstanley"),
    place: words("Almoner's Lane, Bellchamber House, Bridlesmith Gate, Brindlesea, Canal Terrace, Cheyney Court, Clockmaker's Row, Dunstan's Quay, Eastcote Halt, Ferncliffe, Foundry Hill, Gallowtree, Hatherley Hall, Hexton, Inkerman Street, Jubilee Wharf, Kelmsworth, Lamplighter's Rise, Linden Lodge, Marchmont, Netherby, Orchard Yard, Paternoster Steps, Quayside, Ropemaker's Fields, St Audrey's, Tinderbox Lane, Upper Slade, Vinegar Hill, Wexcombe"),
  },
  // After now: cities of glass, and what is left of them.
  late: {
    f: words("Adaeze, Amparo, Anjali, Bogna, Chidi, Dilnoza, Esi, Farida, Graciela, Hanako, Ifeoma, Ilse, Jadwiga, Kamala, Leocadia, Lupe, Makena, Marisol, Mehwish, Nadezhda, Ngozi, Oksana, Paloma, Priya, Ramona, Rukmini, Saoirse, Shanelle, Soledad, Tamika, Thandiwe, Umeko, Wanda, Xiomara, Yevgenia, Zuleikha"),
    m: words("Abiodun, Arturo, Bao, Benedikt, Casimir, Demetrius, Dong-hyun, Emeka, Esteban, Farouk, Gennady, Goran, Hiroshi, Ibrahim, Jamal, Joaquin, Kwame, Lamar, Lech, Mateusz, Mehmet, Nasir, Obinna, Osvaldo, Pavel, Quang, Rashid, Rogelio, Samir, Stellan, Tariq, Tevita, Ulises, Viktor, Yusuf, Zoltan"),
    n: words("Bit, Chalk, Dime, Echo, Fuse, Gauge, Halfpint, Jukebox, Ledger, Magpie, Nickel, Pepper, Shim, Tick"),
    family: words("Abascal, Adeyemi, Bakare, Balogun, Castellanos, Chaudhry, Dragomir, Eriksen, Fonseca, Gutierrez, Hashimoto, Ivanenko, Jankowski, Kaplan, Karimov, Lindqvist, Mbeki, Medeiros, Nakagawa, Nguyen, Obrador, Okonkwo, Papadakis, Quispe, Rahman, Sandoval, Szabo, Tanaka, Tembo, Ueda, Villanueva, Wierzbicki, Yilmaz, Zapata"),
    place: words("Arcade Nine, Ballast, Breaker Street, Cold Storage, Dogleg, Eastpipe, Ferrous Market, Floodgate Six, Glasshouse, Halflight, Interchange, Junction Forty, Kiln Town, Lower Deck, Mile Marker 12, Nightingale Court, Overpass, Pump House, Quarter Turn, Radio Hill, Saltworks, Signal Row, Switchyard, Terrace Eleven, Turbine Hall, Undertow, Vacancy Row, Water Street, Yard Five, Zero Mile"),
  },
};

// The names language models give everyone. The first few of each list were
// counted in this game's own captures; the rest are the ones any reader of a
// model's stories has met. Listed by who they are given to, so that the name
// that takes one's place still fits. A name the table wrote is never one.
export const WORN_NAMES: NamePool = {
  f: words("Maren, Marin, Elara, Elira, Seraphine, Seraphina, Lyra, Lysandra, Isolde, Mira, Mirelle, Elowen, Aria, Aurelia, Sera, Serah, Lira, Nyra, Selene, Thessaly"),
  m: words("Aldric, Cael, Caelen, Corwin, Corvane, Edric, Kael, Kaelen, Garrick, Gareth, Theron, Thorne, Alaric, Draven, Malachar, Malachi, Lucian, Orin, Bram, Severin, Serath"),
  n: words("Vael, Vaelin, Vaelith, Vaelthorn, Vaelthorne, Vaelthos, Zephyr"),
  family: words("Voss, Vane, Vex, Blackwood, Ashford, Nightshade, Duskmantle, Ironwood, Stormwind, Halloway, Holloway, Thornfield, Ravencroft, Ashmouth"),
  place: words("Thornhaven, Thornwick, Thornhollow, Millbrook, Ravenhollow, Hollowmere, Oakhaven, Eldoria, Silverbrook, Willowbrook, Willowmere, Ashenmere, Ashenmoor, Shadowfen, Blackmoor, Greenhollow, Whispering Woods, Whispering Wood"),
};
