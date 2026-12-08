import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { reexportedNames } from "../../../test/mocks/content-providers.mjs";

// The real package (its CommonJS build, as before), in place of the test/mocks stand-in.
const realProviders = createRequire(import.meta.url)("../../../node_modules/@churchapps/content-providers/dist/index.cjs");
mock.module("../../../modules/mdns", { exports: { browse: mock.fn(async () => []) } });
mock.module("@churchapps/content-providers", { exports: { ...reexportedNames, ...realProviders } });

const { getProvider, unregisterProvider } = await import("@churchapps/content-providers");
const { ProviderSyncHelper } = await import("../ProviderSyncHelper");
const { getFreePlayProviders } = await import("../../providers");

const sampleManifest = {
  engine: 1,
  id: "custom-church-media",
  name: "Custom Church Media",
  logos: { light: "https://media.example.org/l.png", dark: "https://media.example.org/d.png" },
  hosts: ["media.example.org"],
  requiresAuth: false,
  capabilities: { browse: true, playlist: true, instructions: false, mediaLicensing: false },
  apiBase: "https://media.example.org",
  datasets: {
    catalog: "data/catalog.json"
  },
  routes: [
    { path: "/", browse: "map(datasets.catalog, c => folder(c.id, c.title, '/' + c.id, undefined, true))" },
    { path: "/:id", playlist: "with(find(datasets.catalog, c => c.id == params.id), item => item ? [file(item.id, item.title, item.url)] : null)" }
  ]
};

const sampleDataset = [
  { id: "ep1", title: "Sunday Kids", url: "https://media.example.org/sunday.mp4" }
];

describe("ProviderSyncHelper", () => {
  const realFetch = global.fetch;

  beforeEach(async () => {
    await AsyncStorage.clear();
    ProviderSyncHelper.resetForTests();
    unregisterProvider("custom-church-media");
  });

  afterEach(() => {
    global.fetch = realFetch;
    unregisterProvider("custom-church-media");
  });

  it("rejects empty, non-HTTPS, and malformed URLs", async () => {
    await assert.rejects(ProviderSyncHelper.addCustomProvider(""), /enter a provider/i);
    await assert.rejects(ProviderSyncHelper.addCustomProvider("http://example.com/p.json"), /https:\/\//i);
    await assert.rejects(ProviderSyncHelper.addCustomProvider("https://"), /valid HTTPS URL/i);
  });

  it("downloads, validates, registers, persists, and hydrates a custom provider offline", async () => {
    const files: Record<string, unknown> = {
      "https://media.example.org/provider.json": sampleManifest,
      "https://media.example.org/data/catalog.json": sampleDataset
    };
    global.fetch = mock.fn(async (url: unknown) => {
      const body = files[String(url)];
      return body
        ? { ok: true, status: 200, text: async () => JSON.stringify(body) } as unknown as Response
        : { ok: false, status: 404, text: async () => "" } as unknown as Response;
    }) as unknown as typeof fetch;

    const saved = await ProviderSyncHelper.addCustomProvider("https://media.example.org/provider.json");
    assert.equal(saved.id, "custom-church-media");
    assert.equal(saved.name, "Custom Church Media");
    assert.equal(ProviderSyncHelper.isCustomProvider("custom-church-media"), true);
    assert.equal(getFreePlayProviders().some(p => p.id === "custom-church-media"), true);

    // Simulate app restart completely offline (clear in-memory state & fail all network calls)
    unregisterProvider("custom-church-media");
    ProviderSyncHelper.resetForTests();
    assert.equal(getProvider("custom-church-media"), null);
    global.fetch = mock.fn(async () => { throw new Error("Offline"); }) as unknown as typeof fetch;

    await ProviderSyncHelper.hydrateAll();
    const restored = getProvider("custom-church-media");
    assert.notEqual(restored, null);
    assert.equal(getFreePlayProviders().some(p => p.id === "custom-church-media"), true);

    const root = await restored!.browse("/");
    assert.equal(root.length, 1);
    assert.equal(root[0].title, "Sunday Kids");

    const playlist = await restored!.getPlaylist!("/ep1");
    assert.equal(playlist?.[0].url, "https://media.example.org/sunday.mp4");
  });

  it("removes a custom provider from storage and registry", async () => {
    global.fetch = mock.fn(async (url: unknown) => {
      const body = String(url).endsWith("catalog.json") ? sampleDataset : sampleManifest;
      return { ok: true, status: 200, text: async () => JSON.stringify(body) } as unknown as Response;
    }) as unknown as typeof fetch;

    await ProviderSyncHelper.addCustomProvider("https://media.example.org/provider.json");
    assert.notEqual(getProvider("custom-church-media"), null);

    await ProviderSyncHelper.removeCustomProvider("custom-church-media");
    assert.equal(getProvider("custom-church-media"), null);
    assert.equal(ProviderSyncHelper.isCustomProvider("custom-church-media"), false);
    assert.equal(getFreePlayProviders().some(p => p.id === "custom-church-media"), false);

    // Confirm removal persisted across restart
    ProviderSyncHelper.resetForTests();
    await ProviderSyncHelper.hydrateAll();
    assert.equal(getProvider("custom-church-media"), null);
  });
});
