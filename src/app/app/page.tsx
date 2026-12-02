"use client";

import { useConvexAuth, useQuery } from "convex/react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { api } from "../../../convex/_generated/api";
import { Header } from "@/components/Header";
import { Loading, TrustedBadge } from "@/components/ui";
import { Browse } from "@/components/dashboard/Browse";
import { Listings } from "@/components/dashboard/Listings";
import { Incoming, MyRequests } from "@/components/dashboard/Loans";
import { Admin } from "@/components/dashboard/Admin";
import { useI18n } from "@/i18n/I18nProvider";

const TABS = [
  { id: "browse" },
  { id: "listings" },
  { id: "requests" },
  { id: "incoming" },
  { id: "admin", adminOnly: true },
] as const;
type TabId = (typeof TABS)[number]["id"];

export default function AppPage() {
  return (
    <>
      <Header />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Suspense fallback={<Loading />}>
          <Dashboard />
        </Suspense>
      </main>
    </>
  );
}

function Dashboard() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const params = useSearchParams();
  const router = useRouter();
  const { t } = useI18n();

  if (isLoading || (isAuthenticated && me === undefined)) return <Loading />;
  if (!isAuthenticated || !me)
    return (
      <div className="card p-8 text-center text-sm text-zinc-600">
        {t.dashboard.connecting}
      </div>
    );

  const isAdmin = me.role === "admin";
  const requested = params.get("tab") as TabId | null;
  const current: TabId = TABS.some((tb) => tb.id === requested && (!("adminOnly" in tb) || isAdmin)) ? requested! : "browse";

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t.dashboard.hi(me.name.split(" ")[0])}</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-zinc-500">
            {isAdmin ? t.dashboard.adminHint : t.dashboard.userHint}
            {me.trustedLender && <TrustedBadge />}
          </p>
        </div>
      </div>
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-black/10" aria-label={t.dashboard.sections}>
        {TABS.filter((tb) => !("adminOnly" in tb) || isAdmin).map((tab) => (
          <button
            key={tab.id}
            onClick={() => router.replace(`/app?tab=${tab.id}`)}
            aria-current={current === tab.id ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${current === tab.id ? "border-brand-600 text-brand-700" : "border-transparent text-zinc-500 hover:text-zinc-800"}`}
          >
            {t.dashboard.tabs[tab.id]}
          </button>
        ))}
      </nav>
      {current === "browse" && <Browse isAdmin={isAdmin} />}
      {current === "listings" && <Listings />}
      {current === "requests" && <MyRequests />}
      {current === "incoming" && <Incoming />}
      {current === "admin" && isAdmin && <Admin />}
    </>
  );
}
