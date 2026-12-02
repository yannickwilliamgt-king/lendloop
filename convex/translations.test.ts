/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function setup() {
  const t = convexTest(schema, modules);
  const alice = t.withIdentity({ subject: "alice", tokenIdentifier: "clerk|alice", name: "Alice", email: "alice@example.com" });
  const bob = t.withIdentity({ subject: "bob", tokenIdentifier: "clerk|bob", name: "Bob", email: "bob@example.com" });
  await alice.mutation(api.users.store, { locale: "en" });
  await bob.mutation(api.users.store, { locale: "fr" });
  const tent = await alice.mutation(api.tools.create, { name: "4-person tent", category: "camping", condition: "good", description: "Easy setup, rainfly included." });
  const drill = await alice.mutation(api.tools.create, { name: "Perceuse", category: "power_tools", condition: "good", description: "" });
  return { t, alice, bob, tent, drill };
}

/** Fake DeepL: translates by prefixing "[FR] ", detects French when the text starts with "Perceuse". */
function fakeDeepL() {
  const calls: { url: string; auth: string | null; body: { text: string[]; target_lang: string } }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      calls.push({ url, auth: new Headers(init.headers).get("Authorization"), body });
      return new Response(
        JSON.stringify({
          translations: body.text.map((s: string) => ({
            detected_source_language: s.startsWith("Perceuse") ? "FR" : "EN",
            text: `[${body.target_lang}] ${s}`,
          })),
        }),
        { status: 200 },
      );
    }),
  );
  return calls;
}

describe("listing translation (DeepL)", () => {
  test("a French reader gets English listings translated, once, and cached", async () => {
    const { bob, tent } = await setup();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    const calls = fakeDeepL();

    let [tentRow] = (await bob.query(api.tools.list, { lang: "fr" })).filter((x) => x._id === tent);
    expect(tentRow.translation).toBeNull();
    expect(tentRow.translationPending).toBe(true);

    const ids = (await bob.query(api.tools.list, { lang: "fr" })).map((x) => x._id);
    expect(await bob.action(api.translations.ensure, { toolIds: ids, lang: "fr" })).toEqual({ status: "done", translated: 2 });
    expect(calls).toHaveLength(1); // one request for the whole batch
    expect(calls[0].url).toBe("https://api-free.deepl.com/v2/translate"); // ":fx" keys use the free host
    expect(calls[0].auth).toBe("DeepL-Auth-Key test-key:fx");
    expect(calls[0].body.target_lang).toBe("FR");

    [tentRow] = (await bob.query(api.tools.list, { lang: "fr" })).filter((x) => x._id === tent);
    expect(tentRow.translation).toEqual({ name: "[FR] 4-person tent", description: "[FR] Easy setup, rainfly included.", from: "EN" });
    expect(tentRow.name).toBe("4-person tent"); // the original stays available

    // Cached: asking again does not call DeepL.
    expect(await bob.action(api.translations.ensure, { toolIds: ids, lang: "fr" })).toEqual({ status: "done", translated: 0 });
    expect(calls).toHaveLength(1);
  });

  test("the source language comes from the description when there is one", async () => {
    const { bob, tent } = await setup();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    // Short name detected as Dutch, the longer description as English.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({ translations: body.text.map((s: string, i: number) => ({ detected_source_language: i % 2 === 0 ? "NL" : "EN", text: `[FR] ${s}` })) }),
          { status: 200 },
        );
      }),
    );
    await bob.action(api.translations.ensure, { toolIds: [tent], lang: "fr" });
    const [row] = (await bob.query(api.tools.list, { lang: "fr" })).filter((x) => x._id === tent);
    expect(row.translation?.from).toBe("EN");
  });

  test("a listing already in the reader's language is not shown as translated", async () => {
    const { bob, drill } = await setup();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    fakeDeepL();
    await bob.action(api.translations.ensure, { toolIds: [drill], lang: "fr" });
    const [row] = (await bob.query(api.tools.list, { lang: "fr" })).filter((x) => x._id === drill);
    expect(row.translation).toBeNull();
    expect(row.translationPending).toBe(false);
  });

  test("editing a listing drops its translations", async () => {
    const { alice, bob, tent } = await setup();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    fakeDeepL();
    await bob.action(api.translations.ensure, { toolIds: [tent], lang: "fr" });
    await alice.mutation(api.tools.update, { toolId: tent, name: "6-person tent", category: "camping", condition: "good", description: "Bigger." });
    const [row] = (await bob.query(api.tools.list, { lang: "fr" })).filter((x) => x._id === tent);
    expect(row.translation).toBeNull();
    expect(row.translationPending).toBe(true);
  });

  test("anonymous visitors and a missing key never call DeepL", async () => {
    const { t, bob, tent } = await setup();
    const calls = fakeDeepL();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    expect(await t.action(api.translations.ensure, { toolIds: [tent], lang: "fr" })).toEqual({ status: "disabled", translated: 0 });
    vi.stubEnv("DEEPL_API_KEY", "");
    expect(await bob.action(api.translations.ensure, { toolIds: [tent], lang: "fr" })).toEqual({ status: "disabled", translated: 0 });
    expect(calls).toHaveLength(0);
  });

  test("a DeepL failure (e.g. quota reached) leaves the original text", async () => {
    const { bob, tent } = await setup();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Quota exceeded", { status: 456 })));
    expect(await bob.action(api.translations.ensure, { toolIds: [tent], lang: "fr" })).toEqual({ status: "error", translated: 0 });
    const [row] = (await bob.query(api.tools.list, { lang: "fr" })).filter((x) => x._id === tent);
    expect(row.translation).toBeNull();
  });

  test("the public page shows cached translated names, owners always see their own text", async () => {
    const { t, alice, bob, tent } = await setup();
    vi.stubEnv("DEEPL_API_KEY", "test-key:fx");
    fakeDeepL();
    await bob.action(api.translations.ensure, { toolIds: [tent], lang: "fr" });
    const pub = await t.query(api.tools.listPublic, { lang: "fr" });
    expect(pub.find((x) => x._id === tent)?.name).toBe("[FR] 4-person tent");
    const own = (await alice.query(api.tools.list, { lang: "fr" })).find((x) => x._id === tent)!;
    expect(own.translation).toBeNull();
  });
});
