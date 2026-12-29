import type { CatalogEntry } from "@/lib/dm/catalog-types";

// The binder's entries in the human DM's console (docs/vtt-parity-
// implementation-plan.md sections 5.2 and 5.7), alongside the same tools
// the model holds.

export const FACTION_ADJUDICATIONS: CatalogEntry[] = [
  {
    name: "adjust_reputation",
    label: "Adjust standing with a faction",
    category: "social",
    summary: "Move the party's reputation with a faction a step or two, minus five to five, or a worshipper's favour with a god. Their members' social checks lean on it, and a rank reached pays what it promises.",
    fields: [
      { name: "faction", label: "Faction", kind: "text", required: true, placeholder: "The Reed Court" },
      { name: "delta", label: "Change", kind: "number", required: true, min: -2, max: 2 },
      { name: "reason", label: "Why", kind: "text", required: true, placeholder: "They returned the abbot's seal" },
      { name: "character", label: "Whose favour", kind: "character", help: "A god only: the worshipper whose favour moves. Left empty, every worshipper's does." },
    ],
  },
  {
    name: "faction_note",
    label: "Note a faction move or a place's fate",
    category: "world",
    summary: "Record what a faction did as a world fact. With a place and its state, it changes what has become of that place instead, as the place's own menu in the Map tab does, and the party's doing moves its standing with the factions that had a stake there.",
    fields: [
      { name: "faction", label: "Faction", kind: "text", help: "Whom the fact is about. For a place: who holds it or is behind it." },
      { name: "note", label: "The fact, or why", kind: "text", required: true },
      { name: "secret", label: "GM only for now", kind: "boolean", help: "A fact only. Whether the party knows of a place's change follows where it stands and who did it." },
      { name: "place", label: "Place", kind: "text", placeholder: "Millbrook", host: { feature: "placeCredit" } },
      {
        name: "state",
        label: "What has become of it",
        kind: "select",
        options: [
          { value: "held", label: "Held by the faction" },
          { value: "besieged", label: "Besieged" },
          { value: "razed", label: "Razed" },
          { value: "ruined", label: "In ruins" },
          { value: "plagued", label: "Stricken by plague" },
          { value: "abandoned", label: "Abandoned" },
          { value: "normal", label: "At peace again" },
        ],
        host: { feature: "placeCredit" },
      },
      {
        name: "by",
        label: "Who did it",
        kind: "select",
        options: [
          { value: "world", label: "The world, or the faction named" },
          { value: "party", label: "The party" },
        ],
        host: { feature: "placeCredit" },
      },
      { name: "character", label: "Or one character alone", kind: "character", help: "A place only: the one character whose doing it was. Their own god weighs it.", host: { feature: "placeCredit" } },
    ],
  },
  {
    name: "story_mark",
    label: "Mark a clue, secret or clock",
    category: "story",
    summary: "Records a clue the party was given, a secret they worked out, or a progress clock that moved.",
    fields: [
      { name: "clue", label: "Clue given (its words)", kind: "text" },
      { name: "learned", label: "Secret learned (its title)", kind: "text" },
      { name: "clock", label: "Clock moved (its name)", kind: "text" },
      { name: "by", label: "Segments", kind: "number", help: "Default 1; a negative number sets the clock back." },
      { name: "why", label: "What happened", kind: "text" },
    ],
  },
];

export const BINDER_ADJUDICATIONS: CatalogEntry[] = [
  {
    name: "show_handout",
    label: "Show a handout",
    category: "table",
    summary: "Put a lore entry or a picture on every player's screen until you take it down.",
    fields: [
      { name: "lore", label: "Lore entry", kind: "text", placeholder: "Its title, or use Show this now in the binder" },
      { name: "imagePath", label: "Or an uploaded picture", kind: "text", placeholder: "/uploads/..." },
      { name: "caption", label: "Caption", kind: "text", placeholder: "Found in the abbot's desk" },
    ],
  },
  {
    name: "dismiss_handout",
    label: "Take the handout down",
    category: "table",
    summary: "Clears the handout from every screen.",
    fields: [{ name: "handoutId", label: "Handout id (blank for the current one)", kind: "text" }],
  },
  {
    name: "set_quest",
    label: "Write a quest",
    category: "story",
    summary: "Add a quest to the party's log, or change one: its title, objectives and status.",
    fields: [
      { name: "quest", label: "Quest to change (its title)", kind: "text" },
      { name: "title", label: "Title", kind: "text", placeholder: "Find the miller's daughter" },
      { name: "objectives", label: "Objectives, one per line", kind: "longtext", placeholder: "Ask at the mill\nSearch the weir" },
      {
        name: "status",
        label: "Status",
        kind: "select",
        options: [
          { value: "active", label: "Active" },
          { value: "done", label: "Done" },
          { value: "failed", label: "Failed" },
        ],
      },
      { name: "reward", label: "Promised pay", kind: "text", placeholder: "50 gp each from Mira", help: "Say \"each\" for a sum to every hero; without it the sum is shared. Pay it from the quest log when it is earned.", host: { feature: "questPay" } },
      {
        name: "visibility",
        label: "Who reads it",
        kind: "select",
        options: [
          { value: "party", label: "The party" },
          { value: "dm", label: "Only me" },
        ],
      },
    ],
  },
  {
    name: "tick_objective",
    label: "Tick an objective",
    category: "story",
    summary: "Mark one step of a quest done. When every step is done the quest is.",
    fields: [
      { name: "quest", label: "Quest (its title)", kind: "text", required: true },
      { name: "objective", label: "Objective (its text)", kind: "text", required: true },
      { name: "done", label: "Done", kind: "boolean", default: true },
    ],
  },
];
