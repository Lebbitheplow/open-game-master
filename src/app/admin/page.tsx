"use client";

import { Flag, Gauge, Globe2, Puzzle, ScrollText, Settings2, Users, Wand2 } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { ui } from "@/lib/ui";
import { PageLoading, PageNotice, PageShell } from "@/components/PageShell";
import { SegmentedControl, type SegmentedOption } from "@/components/ui/SegmentedControl";
import { AdminReportsPanel } from "@/app/admin/AdminReportsPanel";
import { AdminSettingsPanel } from "@/app/admin/AdminSettingsPanel";
import { AdminUsagePanel } from "@/app/admin/AdminUsagePanel";
import { AdminUsersPanel } from "@/app/admin/AdminUsersPanel";
import { AdminWorldsPanel } from "@/app/admin/AdminWorldsPanel";
import { AdminAddonsPanel } from "@/app/admin/AdminAddonsPanel";
import { AdminServerLogPanel } from "@/app/admin/AdminServerLogPanel";
import { addonsOfferedHere } from "@/lib/addons/use-addons";
import { markSeen, readSeenList, unseenIds } from "@/lib/addons/discovery-logic";
import type { AdminAddonsState } from "@/lib/addons/admin-view";
import { MeLoadProblem } from "@/components/MeLoadProblem";
import { useT } from "@/lib/locale";
import { useMe } from "@/lib/use-me";
import type { MessageKey } from "@/lib/messages-logic";

type Me = {
  id: string;
  username: string;
  avatar?: { url: string } | null;
  isAdmin: boolean;
};

type Tab = "settings" | "worlds" | "addons" | "users" | "usage" | "reports" | "log";

// Which addons on the catalog this device has already shown its admin, so
// the Addons tab's dot marks only news (src/lib/addons/discovery-logic.ts).
const SEEN_KEY = "odm.addonsSeen";

function readSeen(): string[] {
  try {
    return readSeenList(window.localStorage.getItem(SEEN_KEY));
  } catch {
    return [];
  }
}

// The tabs' labels live in the dictionaries under admin.tab.*; the ids are
// the stable union the panels switch on.
const TAB_KEYS: Record<Tab, MessageKey> = {
  settings: "Server settings",
  worlds: "Campaign plugins",
  addons: "Addons",
  users: "Users",
  usage: "Usage",
  reports: "Reports",
  log: "Server log",
};

const TABS: SegmentedOption<Tab>[] = [
  { value: "settings", label: "", icon: Settings2 },
  { value: "worlds", label: "", icon: Globe2 },
  { value: "addons", label: "", icon: Puzzle },
  { value: "users", label: "", icon: Users },
  { value: "usage", label: "", icon: Gauge },
  { value: "reports", label: "", icon: Flag },
  { value: "log", label: "", icon: ScrollText },
];

// Server control panel. The page only decides what to render; every admin
// API route re-checks the is_admin flag server-side.
function AdminPageInner() {
  const t = useT();
  const { me, loading, error, retry } = useMe<Me>();
  // A link from elsewhere can open one tab (the board's "More views" and the
  // guided setup's Addons row send ?tab=addons). A query rather than a
  // #hash, which the apps' router does not carry.
  const asked = useSearchParams().get("tab");
  const [tab, setTab] = useState<Tab>(() =>
    asked && asked in TAB_KEYS && (asked !== "addons" || addonsOfferedHere()) ? (asked as Tab) : "settings",
  );
  // Addons on the catalog this admin has not been shown yet: a dot on the
  // tab until they open it.
  const [catalog, setCatalog] = useState<AdminAddonsState | null>(null);
  const [unseen, setUnseen] = useState<string[]>([]);
  const [visited, setVisited] = useState(tab === "addons");
  // A world one of the apps hosts sets itself up on the app's Story AI
  // screen, so the guided setup is not offered there.
  const [deviceWorld, setDeviceWorld] = useState(true);

  useEffect(() => {
    fetch("/api/auth/providers")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => setDeviceWorld(data?.deviceWorld === true))
      .catch(() => undefined);
  }, []);

  const isAdmin = me?.isAdmin === true;
  useEffect(() => {
    if (!isAdmin || !addonsOfferedHere()) return;
    let live = true;
    fetch("/api/admin/addons")
      .then((response) => (response.ok ? (response.json() as Promise<AdminAddonsState>) : null))
      .catch(() => null)
      .then((state) => {
        if (!live || !state) return;
        setCatalog(state);
        setUnseen(unseenIds(state, readSeen()));
      });
    return () => {
      live = false;
    };
  }, [isAdmin]);

  // Opening the tab is seeing what is on the list.
  useEffect(() => {
    if (tab !== "addons" || !catalog) return;
    try {
      window.localStorage.setItem(SEEN_KEY, JSON.stringify(markSeen(catalog, readSeen())));
    } catch {
      // A private window shows the dot again next time; nothing else.
    }
  }, [tab, catalog]);
  const fresh = unseen.length > 0 && !visited;

  if (loading) {
    return <PageLoading />;
  }

  // Not "Admins only.": nothing said this account is not an admin.
  if (error) {
    return (
      <PageNotice user={null}>
        <MeLoadProblem error={error} onRetry={retry} />
      </PageNotice>
    );
  }

  if (!me?.isAdmin) {
    return (
      <PageNotice user={me ?? null}>
        {t("Admins only.")}{" "}
        <Link href="/" className="text-amber-200 hover:text-amber-400">
          {t("Back to campaigns")}
        </Link>
      </PageNotice>
    );
  }

  return (
    <PageShell
      user={me}
      glyph="tab-admin"
      title={t("Admin panel", { context: "admin.title" })}
      blurb={t("Signed in as {name}", { name: me.username, context: "admin.signedInAs" })}
    >
      {/* Seven long labels do not fit 360 px: the row scrolls rather than clipping the last mode. */}
      {/* The same settings, asked one question at a time, with what runs on
          this computer found and filled in (src/app/setup). */}
      {deviceWorld ? null : (
      <div className="panel reveal flex flex-wrap items-center gap-3 rounded-xl px-4 py-3">
        <span className="min-w-0 flex-1 text-sm text-stone-300">
          <span className="block text-stone-100">{t("Guided setup", { context: "admin.setup.card" })}</span>
          <span className="block text-xs text-stone-500">
            {t("Storyteller, pictures, voice, players and your own agent, one question at a time.")}
          </span>
        </span>
        <Link href="/setup" className={ui.btnSecondary}>
          <Wand2 className="size-4" /> {t("Run it", { context: "admin.setup.run" })}
        </Link>
      </div>
      )}

      <div className="-mx-1 overflow-x-auto overflow-y-hidden overscroll-x-contain px-1 pb-1 [scrollbar-width:none]">
        <SegmentedControl
          // The Android app does not offer addons yet (src/lib/addons/use-addons.ts).
          options={(addonsOfferedHere() ? TABS : TABS.filter((option) => option.value !== "addons")).map((option) => ({
            ...option,
            label:
              option.value === "addons" && fresh ? (
                <>
                  {t(TAB_KEYS[option.value])}
                  <span aria-hidden="true" className="live-in ml-1.5 inline-block size-1.5 rounded-full bg-amber-400" data-addons-new="" />
                  <span className="sr-only"> ({t("new addons on the list", { context: "admin.tab.addonsNew" })})</span>
                </>
              ) : (
                t(TAB_KEYS[option.value])
              ),
          }))}
          value={tab}
          onChange={(next) => {
            if (next === "addons") setVisited(true);
            setTab(next);
          }}
          label={t("Admin section")}
          className="w-max"
        />
      </div>

      <div key={tab} className="motion-tab space-y-4">
        {tab === "settings" ? (
          <AdminSettingsPanel />
        ) : tab === "worlds" ? (
          <AdminWorldsPanel />
        ) : tab === "addons" ? (
          <AdminAddonsPanel />
        ) : tab === "reports" ? (
          <AdminReportsPanel />
        ) : tab === "usage" ? (
          <AdminUsagePanel />
        ) : tab === "log" ? (
          <AdminServerLogPanel />
        ) : (
          <AdminUsersPanel meId={me.id} />
        )}
      </div>
    </PageShell>
  );
}

// useSearchParams needs a Suspense boundary during prerender in Next 16.
export default function AdminPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <AdminPageInner />
    </Suspense>
  );
}
