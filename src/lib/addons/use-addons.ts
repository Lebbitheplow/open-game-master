"use client";

import { useEffect, useState } from "react";
import type { OfferedContributions } from "@/lib/addons/offered";
import { shellHost } from "@/lib/shell-host";

// What the server's switched-on addons offer, for the pages that show their
// controls: the workshop's "Import with an addon", the map library's
// generators, the board's view switch. Fetched once per page load and shared
// by every caller; an admin who switches an addon on sees it after a reload.
//
// The Android app does not offer addons yet: on the phone this answers
// nothing, so no addon control is drawn there. What addons made (a workshop,
// a map and its picture) is ordinary content and shows everywhere.

const NONE: OfferedContributions = { supported: false, workshopImporters: [], mapGenerators: [], boardViews: [] };

// The desktop can mount several worlds on one page. Even an in-flight
// response belongs to the mount that asked, not to the next world's board.
const page = {};
const offers = new WeakMap<object, { pending: Promise<OfferedContributions>; value?: OfferedContributions }>();

export function loadAddons(mount: object): Promise<OfferedContributions> {
  const hit = offers.get(mount);
  if (hit) return hit.pending;
  const pending = fetch("/api/addons")
    .then((response) => (response.ok ? (response.json() as Promise<OfferedContributions>) : NONE))
    .catch(() => NONE);
  const row = { pending, value: undefined as OfferedContributions | undefined };
  offers.set(mount, row);
  void pending.then((value) => { row.value = value; });
  return pending;
}

export function addonsOfferedHere(): boolean {
  return shellHost()?.platform !== "android";
}

export function useAddons(): OfferedContributions {
  const mount = shellHost() ?? page;
  const [loaded, setLoaded] = useState(() => ({ mount, value: offers.get(mount)?.value ?? NONE }));
  useEffect(() => {
    if (!addonsOfferedHere()) return;
    let live = true;
    void loadAddons(mount).then((value) => {
      if (live) setLoaded({ mount, value });
    });
    return () => {
      live = false;
    };
  }, [mount]);
  return addonsOfferedHere() && loaded.mount === mount ? loaded.value : NONE;
}

// After an admin changes addons, so the next page reads them afresh.
export function forgetAddons() {
  offers.delete(shellHost() ?? page);
}
