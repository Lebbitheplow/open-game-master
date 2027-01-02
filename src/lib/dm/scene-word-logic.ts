// The scene a fight is fought on, from the word a call gave for it. The
// scene only picks the board's ground and the room's sound, and a fight has
// both without it, so a word that is no scene of the catalogue is never a
// reason to refuse the fight (arc run F42: start_encounter with scene
// "underdark" was refused with the list of scenes, and the fight was sent a
// second time as "dungeon"). A near word is the scene it means; any other
// is left out, and the result says so.
//
// Pure: the catalogue's ids come in.

// Words a GM reaches for that the catalogue files under another id.
const NEAR: Record<string, string> = {
  underdark: "cave", cavern: "cave", caverns: "cave", caves: "cave", grotto: "cave", tunnel: "cave", tunnels: "cave",
  catacomb: "crypt", catacombs: "crypt", tomb: "crypt", barrow: "crypt", vault: "crypt",
  cellar: "dungeon", undercroft: "dungeon", dungeons: "dungeon",
  sewers: "sewer", mines: "mine", ruin: "ruins",
  chapel: "temple", church: "temple", shrine: "temple",
  woods: "forest", woodland: "forest", marsh: "swamp", bog: "swamp",
  beach: "coast", shore: "coast", lake: "river", stream: "river",
  boat: "ship", village: "town", street: "city", streets: "city", alley: "city", inn: "tavern",
  castle: "keep", fortress: "keep", cemetery: "graveyard", jail: "prison", docks: "harbour", wharf: "harbour", port: "harbour", harbor: "harbour",
  laboratory: "alchemy_lab", lab: "alchemy_lab", stables: "stable", barn: "stable", kitchens: "kitchen", train: "train_car", railcar: "train_car",
  spaceship: "starship", colosseum: "arena", coliseum: "arena", stadium: "arena", wastes: "wasteland", wastelands: "wasteland",
};

export type SceneRead = { scene: string | undefined; note: string | null };

export function sceneFromWord(word: string | undefined, known: readonly string[]): SceneRead {
  const asked = (word ?? "").trim();
  if (!asked) {
    return { scene: undefined, note: null };
  }
  const id = asked.toLowerCase().replace(/[\s-]+/g, "_");
  if (known.includes(id)) {
    return { scene: id, note: null };
  }
  const near = NEAR[id];
  if (near && known.includes(near)) {
    return { scene: near, note: `Scene "${asked}" was read as "${near}".` };
  }
  return { scene: undefined, note: `"${asked}" is no scene the board knows, so the fight opened on the place's own ground. Scenes: ${known.join(", ")}.` };
}
