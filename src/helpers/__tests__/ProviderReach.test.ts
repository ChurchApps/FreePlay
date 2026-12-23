import { after, afterEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { ProviderReach } from "../ProviderReach";

let answer: () => Promise<Response> = async () => new Response("[]");
const realFetch = globalThis.fetch;
globalThis.fetch = () => answer();
after(() => { globalThis.fetch = realFetch; });

// Like content-providers: any failed request comes back as an empty list.
const browse = async (): Promise<unknown[]> => {
  try {
    const response = await fetch("https://provider.test/list");
    return response.ok ? await response.json() as unknown[] : [];
  } catch {
    return [];
  }
};

describe("ProviderReach", () => {
  afterEach(() => mock.timers.reset());

  const cases: { name: string; answer: () => Promise<Response>; unreachable: boolean }[] = [
    { name: "an empty folder", answer: async () => new Response("[]"), unreachable: false },
    { name: "a folder that is gone", answer: async () => new Response("", { status: 404 }), unreachable: false },
    { name: "a provider answering with server errors", answer: async () => new Response("", { status: 503 }), unreachable: true },
    { name: "no network", answer: async () => { throw new TypeError("Network request failed"); }, unreachable: true }
  ];
  for (const c of cases) {
    it(`${c.unreachable ? "reports" : "does not report"} ${c.name} as unreachable`, async () => {
      answer = c.answer;
      assert.equal((await ProviderReach.watch(browse)).unreachable, c.unreachable);
    });
  }

  it("keeps content that loaded even if another request failed", async () => {
    answer = async () => new Response("", { status: 500 });
    const { result, unreachable } = await ProviderReach.watch(async () => { await browse(); return ["a"]; });
    assert.deepEqual(result, ["a"]);
    assert.equal(unreachable, false);
  });

  it("gives up on a provider that never answers", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    answer = () => new Promise(() => {});
    const pending = ProviderReach.watch(browse);
    mock.timers.tick(30000);
    assert.deepEqual(await pending, { result: null, unreachable: true });
  });
});
