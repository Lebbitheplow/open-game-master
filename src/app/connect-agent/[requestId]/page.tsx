"use client";

import { Loader2, Plug } from "lucide-react";
import { use, useEffect, useState } from "react";
import AuthForm from "@/app/AuthForm";
import { agentScopeHint, agentScopeLabel, type AgentScopeId } from "@/app/settings/ConnectedAgentsSection";
import { PageLoading, PageNotice, PageSection, PageShell } from "@/components/PageShell";
import { MeLoadProblem } from "@/components/MeLoadProblem";
import { Select } from "@/components/ui/Select";
import { Switch } from "@/components/ui/Switch";
import type { SessionUser } from "@/lib/campaign-types";
import { useT } from "@/lib/locale";
import { ui } from "@/lib/ui";
import { useMe } from "@/lib/use-me";

// Where an app that signs in with OAuth (a Claude custom connector, for
// one) sends the player: they sign in if they are not, read which app is
// asking and where it will return, tick what it may do and pick a campaign,
// exactly as Settings > Connected agents offers, and approve or decline.
// The app then holds a connection like any other (src/lib/agents/oauth.ts).
type WaitingRequest = {
  clientName: string;
  redirectHost: string;
  scopes: AgentScopeId[];
  // What starts ticked: read and play of what the app asked for, so Game
  // Master powers are never handed over on one click (oauth-logic.ts).
  ticked: AgentScopeId[];
  expiresAt: number;
};

type Campaign = { id: string; title: string };

export default function ConnectAgentPage({ params }: { params: Promise<{ requestId: string }> }) {
  const t = useT();
  const { requestId } = use(params);
  const { me, loading, error: meError, setMe, retry } = useMe<SessionUser>();
  const [request, setRequest] = useState<WaitingRequest | null>(null);
  const [problem, setProblem] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const signedIn = Boolean(me);
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    fetch(`/api/oauth/requests/${encodeURIComponent(requestId)}`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok || !data?.request) {
          setProblem(data?.error || t("This sign-in has expired. Start it again from the app."));
          return;
        }
        setRequest(data.request as WaitingRequest);
        const waiting = data.request as WaitingRequest;
        setScopes(waiting.ticked);
      })
      .catch(() => {
        if (!cancelled) setProblem(t("Could not reach the server. Try again."));
      });
    fetch("/api/campaigns")
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => {
        if (cancelled) return;
        const list = (data?.campaigns ?? []) as Array<{ id: string; title: string }>;
        setCampaigns(list.map((campaign) => ({ id: campaign.id, title: campaign.title })));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [signedIn, requestId, t]);

  async function answer(approve: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/oauth/requests/${encodeURIComponent(requestId)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(approve ? { approve, scopes, campaignId: campaignId || null } : { approve }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || typeof data?.redirect !== "string") {
        setError(data?.error || t("Could not reach the server. Try again."));
        setBusy(false);
        return;
      }
      // A script navigation, not a form: the page's form-action policy
      // keeps forms on this server, and the app's address is elsewhere.
      window.location.assign(data.redirect);
    } catch {
      setError(t("Could not reach the server. Try again."));
      setBusy(false);
    }
  }

  if (loading) {
    return <PageLoading width="narrow" />;
  }
  if (meError) {
    return (
      <PageNotice width="narrow" user={null}>
        <MeLoadProblem error={meError} onRetry={retry} />
      </PageNotice>
    );
  }
  if (!me) {
    return (
      <PageShell width="narrow" user={null} glyph="system-share" title={t("Connect an app")} blurb={t("Sign in to choose what the app may do as you.")}>
        <AuthForm onAuthed={setMe} returnTo={`/connect-agent/${requestId}`} />
      </PageShell>
    );
  }
  if (problem) {
    return (
      <PageNotice width="narrow" user={me}>
        {problem}
      </PageNotice>
    );
  }
  if (!request) {
    return <PageLoading width="narrow" />;
  }

  return (
    <PageShell width="narrow" user={me} glyph="system-share" title={t("Connect an app")}>
      <PageSection
        heading={t("{name} wants to act as you", { name: request.clientName })}
        glyph="system-share"
        intro={t(
          "Approving lets this app use the parts you tick, with the access your account has, until you revoke it in Settings > Connected agents. It never sees your password or the server's settings. You will return to {host}.",
          { host: request.redirectHost },
        )}
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <span className="block text-xs font-medium text-stone-400">{t("What it may do")}</span>
            {request.scopes.map((scope) => {
              const on = scopes.includes(scope);
              return (
                <label key={scope} className="flex items-start gap-3 text-sm text-stone-300">
                  <Switch
                    label={agentScopeLabel(t, scope)}
                    on={on}
                    onChange={(next) => setScopes((current) => (next ? [...current, scope] : current.filter((entry) => entry !== scope)))}
                  />
                  <span>
                    {agentScopeLabel(t, scope)}
                    <span className="block text-xs text-stone-500">{agentScopeHint(t, scope)}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <div role="group" aria-label={t("Limit to one campaign")}>
            <span className="mb-1 block text-xs font-medium text-stone-400">{t("Limit to one campaign")}</span>
            <Select
              value={campaignId}
              onChange={setCampaignId}
              label={t("Limit to one campaign")}
              options={[{ value: "", label: t("Any campaign I belong to") }, ...campaigns.map((campaign) => ({ value: campaign.id, label: campaign.title }))]}
            />
          </div>
          {error ? (
            <p role="alert" className="motion-shake text-sm text-red-400">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={ui.btnPrimary}
              onClick={() => answer(true)}
              disabled={busy || scopes.length === 0}
              aria-busy={busy}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Plug className="size-4" />} {t("Approve")}
            </button>
            <button type="button" className={ui.btnSecondary} onClick={() => answer(false)} disabled={busy}>
              {t("Decline")}
            </button>
          </div>
        </div>
      </PageSection>
    </PageShell>
  );
}
