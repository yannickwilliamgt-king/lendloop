"use client";

import { Show, SignInButton } from "@clerk/nextjs";
import { useQuery } from "convex/react";
import Link from "next/link";
import { api } from "../../convex/_generated/api";
import { Header } from "@/components/Header";
import { CATEGORY_ICON, CATEGORY_LABEL } from "@/lib/labels";

export default function Home() {
  const tools = useQuery(api.tools.listPublic);

  return (
    <>
      <Header />
      <main className="flex-1">
        <section className="mx-auto max-w-6xl px-4 pt-16 pb-10">
          <p className="text-sm font-semibold uppercase tracking-widest text-brand-600">Neighborhood tool library</p>
          <h1 className="mt-3 max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl">
            Borrow what you need. <span className="text-brand-600">Lend what you don&apos;t.</span>
          </h1>
          <p className="mt-4 max-w-xl text-zinc-600">
            Drills, ladders, tents and pasta makers sit unused most of the year. LendLoop lets neighbors share them,
            with reminders handled for you.
          </p>
          <div className="mt-6">
            <Show when="signed-out">
              <SignInButton mode="modal" forceRedirectUrl="/app" signUpForceRedirectUrl="/app">
                <button className="btn bg-brand-600 px-5 py-2.5 text-white hover:bg-brand-700">Sign in to lend or borrow</button>
              </SignInButton>
            </Show>
            <Show when="signed-in">
              <Link href="/app" className="btn bg-brand-600 px-5 py-2.5 text-white hover:bg-brand-700">
                Go to my dashboard →
              </Link>
            </Show>
          </div>
        </section>

        <section className="mx-auto max-w-6xl px-4 pb-16">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 className="text-lg font-semibold">Available right now</h2>
            {tools && <span className="text-sm text-zinc-500">{tools.length} tools</span>}
          </div>
          {tools === undefined ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="card h-16 animate-pulse" />
              ))}
            </div>
          ) : tools.length === 0 ? (
            <div className="card p-8 text-center text-zinc-500">No tools listed yet. Be the first to lend one!</div>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {tools.map((t) => (
                <li key={t._id} className="card flex items-center gap-3 p-4">
                  <span className="grid size-10 place-items-center rounded-lg bg-brand-50 text-xl" aria-hidden>
                    {CATEGORY_ICON[t.category]}
                  </span>
                  <div>
                    <p className="font-medium">{t.name}</p>
                    <p className="text-sm text-zinc-500">{CATEGORY_LABEL[t.category]}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <footer className="border-t border-black/5 py-6 text-center text-xs text-zinc-500">
        LendLoop is a fictional company — demo project.
      </footer>
    </>
  );
}
