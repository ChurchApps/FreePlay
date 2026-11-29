jest.mock("expo/virtual/env", () => ({ env: process.env }), { virtual: true });
jest.mock("../../../modules/mdns", () => ({
  browse: jest.fn(async () => [])
}));
jest.mock("@churchapps/content-providers", () => require("../../../node_modules/@churchapps/content-providers/dist/index.cjs"));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { getProvider, unregisterProvider } from "@churchapps/content-providers";
import { ProviderSyncHelper } from "../ProviderSyncHelper";
import { getFreePlayProviders } from "../../providers";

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
    await expect(ProviderSyncHelper.addCustomProvider("")).rejects.toThrow(/enter a provider/i);
    await expect(ProviderSyncHelper.addCustomProvider("http://example.com/p.json")).rejects.toThrow(/https:\/\//i);
    await expect(ProviderSyncHelper.addCustomProvider("https://")).rejects.toThrow(/valid HTTPS URL/i);
  });

  it("downloads, validates, registers, persists, and hydrates a custom provider offline", async () => {
    const files: Record<string, unknown> = {
      "https://media.example.org/provider.json": sampleManifest,
      "https://media.example.org/data/catalog.json": sampleDataset
    };
    global.fetch = jest.fn(async (url: unknown) => {
      const body = files[String(url)];
      return body
        ? { ok: true, status: 200, text: async () => JSON.stringify(body) } as unknown as Response
        : { ok: false, status: 404, text: async () => "" } as unknown as Response;
    }) as unknown as typeof fetch;

    const saved = await ProviderSyncHelper.addCustomProvider("https://media.example.org/provider.json");
    expect(saved.id).toBe("custom-church-media");
    expect(saved.name).toBe("Custom Church Media");
    expect(ProviderSyncHelper.isCustomProvider("custom-church-media")).toBe(true);
    expect(getFreePlayProviders().some(p => p.id === "custom-church-media")).toBe(true);

    // Simulate app restart completely offline (clear in-memory state & fail all network calls)
    unregisterProvider("custom-church-media");
    ProviderSyncHelper.resetForTests();
    expect(getProvider("custom-church-media")).toBeNull();
    global.fetch = jest.fn(async () => { throw new Error("Offline"); }) as unknown as typeof fetch;

    await ProviderSyncHelper.hydrateAll();
    const restored = getProvider("custom-church-media");
    expect(restored).not.toBeNull();
    expect(getFreePlayProviders().some(p => p.id === "custom-church-media")).toBe(true);

    const root = await restored!.browse("/");
    expect(root).toHaveLength(1);
    expect(root[0].title).toBe("Sunday Kids");

    const playlist = await restored!.getPlaylist!("/ep1");
    expect(playlist?.[0].url).toBe("https://media.example.org/sunday.mp4");
  });

  it("removes a custom provider from storage and registry", async () => {
    global.fetch = jest.fn(async (url: unknown) => {
      const body = String(url).endsWith("catalog.json") ? sampleDataset : sampleManifest;
      return { ok: true, status: 200, text: async () => JSON.stringify(body) } as unknown as Response;
    }) as unknown as typeof fetch;

    await ProviderSyncHelper.addCustomProvider("https://media.example.org/provider.json");
    expect(getProvider("custom-church-media")).not.toBeNull();

    await ProviderSyncHelper.removeCustomProvider("custom-church-media");
    expect(getProvider("custom-church-media")).toBeNull();
    expect(ProviderSyncHelper.isCustomProvider("custom-church-media")).toBe(false);
    expect(getFreePlayProviders().some(p => p.id === "custom-church-media")).toBe(false);

    // Confirm removal persisted across restart
    ProviderSyncHelper.resetForTests();
    await ProviderSyncHelper.hydrateAll();
    expect(getProvider("custom-church-media")).toBeNull();
  });
});
