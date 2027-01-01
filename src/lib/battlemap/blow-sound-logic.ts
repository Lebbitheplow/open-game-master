// What an attack sounds like beyond "a blade" and "an arrow". Every ranged
// attack once played the arrow: a pistol, a plasma rifle and a Fire Bolt alike.
// Pure: names and a category come in, so scripts/test-fx-plan.mjs drives it.

// A gun's report and an energy weapon's discharge are heard hit or miss; a
// spell sounds of its own damage.
export type BlowSound = "gun" | "energy" | "spell";

// A bow or a blowgun is no gun, whatever else its name says ("Pistol
// Crossbow"), and neither is a tool that throws a net or a line.
const NO_GUN = /\b(?:(?:cross|long|short)?bow|blowgun|sling|net|grapp\w+|harpoon|stim|glue)\b/i;
const ENERGY = /\b(?:laser|plasma|blaster|ray ?gun|railgun|rail gun|coilgun|gauss|disruptor|maser|(?:arc|beam|energy|ion|particle|pulse) (?:cannon|carbine|gun|pistol|rifle))s?\b/i;
const GUN =
  /\b(?:autocannon|blunderbuss|cannon|carbine|derringer|firearm|flintlock|gun|gunshot|handgun|machine ?gun|minigun|musket|pistol|revolver|rifle|scattergun|shotgun|sidearm|smg|turret)s?\b/i;

// `names` are the English ones the attack has: the weapon's own row and what
// the stat block or the sheet calls it. A name in another language falls back
// to the arrow unless its row is a firearm.
export function weaponSound(attack: { ranged: boolean; firearm?: boolean; names: ReadonlyArray<string | null | undefined> }): BlowSound | undefined {
  if (!attack.ranged) {
    return undefined;
  }
  const said = attack.names.filter(Boolean).join(" / ");
  if (ENERGY.test(said)) {
    return "energy";
  }
  return attack.firearm || (GUN.test(said) && !NO_GUN.test(said)) ? "gun" : undefined;
}
