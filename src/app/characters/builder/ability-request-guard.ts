// A method change, navigation, or newer request makes an older answer stale.
export function abilityRequestGuard() {
  let generation = 0;
  let pending = false;
  return {
    begin(): number | null {
      if (pending) return null;
      pending = true;
      return ++generation;
    },
    finish(id: number): boolean {
      if (generation !== id) return false;
      pending = false;
      return true;
    },
    invalidate(): void {
      generation++;
      pending = false;
    },
  };
}
