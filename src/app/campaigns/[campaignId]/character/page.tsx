"use client";

import { Suspense, use, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { PageSkeleton } from "@/components/PageSkeleton";
import { forwardedCharacterHref } from "@/app/campaigns/[campaignId]/character-view-logic";

// The builder's old address. The builder is a view of the campaign page now
// (?view=character, issue 1186), so the page and the table's voice call stay
// up while a player builds; links saved or shared with this address, and
// "Use in a campaign" from an older app, land there with their mode.
function Forward({ campaignId }: { campaignId: string }) {
  const search = useSearchParams();
  const router = useRouter();
  const to = forwardedCharacterHref(campaignId, search);
  useEffect(() => {
    router.replace(to);
  }, [router, to]);
  return <Skeleton />;
}

function Skeleton() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">
      <PageSkeleton kind="flat" className="px-0 py-2" />
    </main>
  );
}

// useSearchParams needs a Suspense boundary during prerender in Next 16.
export default function CampaignCharacterPage({
  params,
}: {
  params: Promise<{ campaignId: string }>;
}) {
  const { campaignId } = use(params);
  return (
    <Suspense fallback={<Skeleton />}>
      <Forward campaignId={campaignId} />
    </Suspense>
  );
}
