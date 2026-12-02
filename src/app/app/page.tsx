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

const TABS = [
  { id: "browse", label: "All tools" },
  { id: "listings", label: "My listings" },
  { id: "requests", label: "My requests" },
  { id: "incoming", label: "Incoming requests" },
  { id: "admin", label: "Admin", adminOnly: true },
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

  if (isLoading || (isAuthenticated && me === undefined)) return <Loading />;
  if (!isAuthenticated || !me)
    return (
      <div className="card p-8 text-center text-sm text-zinc-600">
        Connecting your account… If this persists, check that Clerk&apos;s Convex integration is enabled (see README).
      </div>
    );

  const isAdmin = me.role === "admin";
  const requested = params.get("tab") as TabId | null;
  const tab: TabId = TABS.some((t) => t.id === requested && (!("adminOnly" in t) || isAdmin)) ? requested! : "browse";

  return (
    <>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hi {me.name.split(" ")[0]} 👋</h1>
          <p className="mt-1 flex items-center gap-2 text-sm text-zinc-500">
            {isAdmin ? "You are an admin." : "Borrow from your neighbors, lend what you don't use."}
            {me.trustedLender && <TrustedBadge />}
          </p>
        </div>
      </div>
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-black/10" aria-label="Sections">
        {TABS.filter((t) => !("adminOnly" in t) || isAdmin).map((t) => (
          <button
            key={t.id}
            onClick={() => router.replace(`/app?tab=${t.id}`)}
            aria-current={tab === t.id ? "page" : undefined}
            className={`-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${tab === t.id ? "border-brand-600 text-brand-700" : "border-transparent text-zinc-500 hover:text-zinc-800"}`}
          >
            {t.label}
          </button>
        ))}
      </nav>
      {tab === "browse" && <Browse isAdmin={isAdmin} />}
      {tab === "listings" && <Listings />}
      {tab === "requests" && <MyRequests />}
      {tab === "incoming" && <Incoming />}
      {tab === "admin" && isAdmin && <Admin />}
    </>
  );
}
