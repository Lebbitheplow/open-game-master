// The ids of the catalog's one-shot sounds, and nothing else. The world pack
// schema (src/lib/worlds/types.ts) checks a monster's sounds against them and
// is loaded by every workshop page; from the catalog it brought every cue's
// label, blurb and level along, 10 KiB of gzip a page. A sting added to
// catalog.ts goes here too: scripts/test-ambience.mjs compares the two.
export const STING_IDS: string[] = [
  "thunder", "door_slam", "door_creak", "roar", "wolf_howl", "horn", "bell", "gong", "scream",
  "scream_close", "sword_clash", "magic_cast", "coin", "crow", "heartbeat", "chain", "splash",
  "hit_melee", "hit_ranged", "hit_crit", "swing_miss", "spell_fire", "spell_cold", "spell_thunder",
  "spell_radiant", "spell_dark", "heal", "death", "door_locked", "door_secret", "thud", "turn",
  "beast_roar", "dragon_roar", "beast_growl", "monster_snarl", "undead_groan", "wings_large",
  "horse_neigh", "serpent_hiss", "insect_swarm", "monster_screech", "giant_footsteps", "bones_rattle",
  "evil_laugh", "footsteps_approaching", "footsteps_running", "door_knock", "lock_unlock",
  "chest_open", "trap_trigger", "stone_collapse", "glass_break", "wood_break", "branch_snap",
  "bush_rustle", "portcullis", "earth_rumble", "bridge_creak", "water_drip", "parchment_unroll",
  "arrow_release", "shield_block", "blade_draw", "armor_clatter", "body_fall", "heavy_impact",
  "whip_crack", "explosion", "battle_cry", "group_battle_cry", "portal_open", "teleport",
  "spell_shield", "spell_dispel", "spell_psychic", "spell_acid", "spell_poison", "spell_summon",
  "spell_transform", "curse", "divine_presence", "magic_pulse", "whisper_distant", "breathing_close",
  "laughter_creepy", "horror_sting", "ominous_boom", "crying_distant", "banshee_wail", "scratching",
  "crowd_gasp", "crowd_cheer", "crowd_panic", "human_gasp", "arena_roar", "drone_pass", "heavy_drone",
  "boots_walking", "paws_running", "shambling_steps", "servo_move", "boots_running", "rat_squeak",
  "electric_arc", "heavy_electric_arc", "armor_steps", "footsteps_soft", "legs_skitter",
  "shallow_wading", "heavy_tread", "wings_small", "wings_insect", "steam_vent", "clockwork_turn",
  "digital_glitch", "hydraulic_step", "slime_slide", "many_heads", "many_hisses", "water_surge",
  "mandibles_click", "wrappings_drag", "roots_creak", "burrow_pass", "small_chatter", "siren_song",
  "maw_snap", "hound_bark", "radio_static", "wind_howl", "solo_yell", "bull_snort", "cloth_flap",
  "kit_shift", "mechanical_growl", "jackal_yelp", "injector_hiss", "turbine_flyby", "cloak_shift",
  "living_flame", "colossal_call", "watch_whistle", "charge_up", "rail_pass", "loom_cycle",
  "ritual_murmur", "heavy_engine", "raptor_cry", "owl_bellow", "wyrmling_call", "boar_grunt",
  "vial_clink", "ad_chime", "microbots_unfold", "foghorn_call", "shutter_click", "watch_tick",
  "oar_stroke",
];
