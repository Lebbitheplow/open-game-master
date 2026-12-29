// SRD 5.1, Attunement: "A creature's attunement to an item ends ... if the
// creature dies". Kept in one place, called by the one writer of a sheet
// (src/lib/db/sheets.ts patchSheet), so it holds whichever blow, save or
// disease killed them.
//
// A death can be taken back: a reaction that lowers the blow, an undo. The
// creature never died then, so nothing ended. A row's `attunedBy` already
// says whose attunement a thing holds while it is out of their hands
// (mutation-math.ts handedOverRow); the dead's own id there is the mark of
// the attunement their death ended, read back only when the death is undone.
// A creature raised from the dead has it taken off for good (`unattuned`).
type Bound = { attuned?: boolean; attuning?: boolean; attunedBy?: string };

export function attunementAtDeath<T extends Bound>(equipment: T[], who: string, was: boolean, is: boolean): T[] {
  if (was === is) {
    return equipment;
  }
  return is
    ? equipment.map((row) => {
        if (!row.attuned) {
          return row;
        }
        const { attuned: _attuned, ...rest } = row;
        void _attuned;
        return { ...rest, attunedBy: who } as T;
      })
    : equipment.map((row) => {
        if (row.attunedBy !== who) {
          return row;
        }
        const { attunedBy: _mark, ...rest } = row;
        void _mark;
        return { ...rest, attuned: true } as T;
      });
}

// The pack of one who came back from the dead: attuned to nothing, and
// waiting on nothing. Null when it already is.
export function unattuned<T extends Bound>(equipment: T[], who: string): T[] | null {
  if (!equipment.some((row) => row.attuned || row.attuning || row.attunedBy === who)) {
    return null;
  }
  return equipment.map((row) => {
    const { attuned: _held, attuning: _waiting, attunedBy, ...rest } = row;
    void _held;
    void _waiting;
    return (attunedBy && attunedBy !== who ? { ...rest, attunedBy } : rest) as T;
  });
}
