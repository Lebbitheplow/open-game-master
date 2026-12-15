// A hero's End Turn that hands the fight straight to another player's hero
// leaves the storyteller nothing to tell: what the hero did was narrated when
// they did it, and the table's own note says whose turn it is now. The GM
// turn the button woke anyway read the whole fight to write a line of filler
// before the next player could act: 43 to 70 seconds each on a 16 GB local
// narrator at the live table of 2026-12-12, once per hero per round. Pure:
// quiet-handoff.ts reads the fight and the log into these facts.

export type HandOff = {
  // The round the button was pressed in, and the round the pointer is in now:
  // a round turning over brings what the storyteller tells (conditions that
  // tick, a lair, a prepared event).
  roundBefore: number;
  round: number;
  // The combatant now up is a hero their own player plays: no companion the
  // GM runs, nobody a foe dominates.
  playerUp: boolean;
  // Something on the foes' side is owed before that hero acts: enemies the
  // pointer walked past, a legendary action, a lair, a held move.
  foesOwed: boolean;
  // A foe still stands: with none left, the fight's end is the GM's to tell.
  foeStanding: boolean;
  // A hero is down: the death saves the pass rolled are told.
  heroDown: boolean;
  // The fight's plan still holds an event.
  eventsArmed: boolean;
  // What the log holds below the GM's last passage: how many lines, and
  // whether a player wrote any of them. One line is the pass note alone; a
  // second is something the pass brought (a save, a turn's start) or a move
  // nobody has told yet.
  linesSince: number;
  playerSpoke: boolean;
  // A whisper to the GM waits unanswered.
  whisperWaits: boolean;
};

export function handOffNeedsNoTelling(handOff: HandOff): boolean {
  return (
    handOff.round === handOff.roundBefore &&
    handOff.playerUp &&
    !handOff.foesOwed &&
    handOff.foeStanding &&
    !handOff.heroDown &&
    !handOff.eventsArmed &&
    handOff.linesSince === 1 &&
    !handOff.playerSpoke &&
    !handOff.whisperWaits
  );
}
