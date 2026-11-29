import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  fetchProviderConfig,
  hydrateCachedProviders,
  registerProviderFromConfig,
  syncProviders,
  unregisterProvider,
  type ProviderManifest
} from "@churchapps/content-providers";
import { PROVIDER_MANIFEST_INDEX_URL, setCustomProviderIds } from "../providers";

const CUSTOM_PROVIDERS_KEY = "freeplay:custom-providers:v1";

export interface SavedCustomProvider {
  id: string;
  name: string;
  url: string;
  manifest: ProviderManifest;
  datasets: Record<string, unknown>;
  addedAt: number;
  updatedAt: number;
}

export class ProviderSyncHelper {
  private static customProviders: SavedCustomProvider[] = [];
  private static hydrated = false;

  static getCustomProviders(): SavedCustomProvider[] {
    return [...this.customProviders];
  }

  static getCustomProvider(id: string): SavedCustomProvider | undefined {
    return this.customProviders.find(p => p.id === id);
  }

  static isCustomProvider(id: string): boolean {
    return this.customProviders.some(p => p.id === id);
  }

  private static async saveCustomProviders(): Promise<void> {
    setCustomProviderIds(this.customProviders.map(p => p.id));
    await AsyncStorage.setItem(CUSTOM_PROVIDERS_KEY, JSON.stringify(this.customProviders));
  }

  private static registerCustomProvidersInMemory(): void {
    setCustomProviderIds(this.customProviders.map(p => p.id));
    for (const entry of this.customProviders) {
      try {
        registerProviderFromConfig(entry.manifest, { datasets: entry.datasets });
      } catch (error) {
        console.warn(`[ProviderSyncHelper] Failed to register cached custom provider "${entry.id}":`, error);
      }
    }
  }

  /**
   * Immediately restore both last-synced remote providers and user-added custom providers
   * from AsyncStorage with zero network calls (works completely offline).
   */
  static async hydrateAll(): Promise<void> {
    try {
      await hydrateCachedProviders({ storage: AsyncStorage });
    } catch (error) {
      console.warn("[ProviderSyncHelper] Failed to hydrate cached remote providers:", error);
    }

    try {
      const raw = await AsyncStorage.getItem(CUSTOM_PROVIDERS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          this.customProviders = parsed.filter(
            (item): item is SavedCustomProvider => !!item && typeof item.id === "string" && typeof item.url === "string" && !!item.manifest
          );
        }
      }
    } catch (error) {
      console.warn("[ProviderSyncHelper] Failed to read custom providers:", error);
      this.customProviders = [];
    }

    this.registerCustomProvidersInMemory();
    this.hydrated = true;
  }

  /**
   * Check the hosted provider index for new/updated configs and silently refresh saved custom provider URLs.
   * Safe to call in the background on launch — never throws when offline.
   */
  static async syncRemote(): Promise<void> {
    if (!this.hydrated) await this.hydrateAll();
    try {
      await syncProviders({
        indexUrl: PROVIDER_MANIFEST_INDEX_URL,
        storage: AsyncStorage,
        timeoutMs: 8000
      });
    } catch (error) {
      console.warn("[ProviderSyncHelper] Remote provider sync failed:", error);
    }

    // Ensure custom providers remain registered (even if remote sync updated/removed IDs)
    // and silently refresh any custom provider URLs that changed upstream.
    this.registerCustomProvidersInMemory();
    await this.refreshAllCustomProvidersSilently();
  }

  private static async refreshAllCustomProvidersSilently(): Promise<void> {
    if (this.customProviders.length === 0) return;
    let changed = false;
    const next: SavedCustomProvider[] = [];
    for (const entry of this.customProviders) {
      try {
        const fetched = await fetchProviderConfig(entry.url, { allowUnverified: true });
        const serializedPrev = JSON.stringify({ m: entry.manifest, d: entry.datasets });
        const serializedNext = JSON.stringify({ m: fetched.manifest, d: fetched.datasets });
        if (serializedPrev !== serializedNext) {
          changed = true;
          next.push({
            id: fetched.manifest.id,
            name: fetched.manifest.name,
            url: entry.url,
            manifest: fetched.manifest,
            datasets: fetched.datasets,
            addedAt: entry.addedAt,
            updatedAt: Date.now()
          });
        } else {
          next.push(entry);
        }
      } catch {
        // Offline or unreachable — keep the last working cached copy
        next.push(entry);
      }
    }
    if (changed) {
      this.customProviders = next;
      await this.saveCustomProviders();
    }
  }

  /**
   * Download, validate, register, and persist a custom provider from its HTTPS .json URL.
   */
  static async addCustomProvider(rawUrl: string): Promise<SavedCustomProvider> {
    if (!this.hydrated) await this.hydrateAll();
    const url = rawUrl.trim();
    if (!url) throw new Error("Please enter a provider JSON URL.");
    if (!url.startsWith("https://")) throw new Error("Provider URL must start with https://");
    try {
      new URL(url);
    } catch {
      throw new Error("Please enter a valid HTTPS URL.");
    }

    const fetched = await fetchProviderConfig(url, { allowUnverified: true });
    const now = Date.now();
    const existing = this.customProviders.find(p => p.id === fetched.manifest.id || p.url === url);
    const saved: SavedCustomProvider = {
      id: fetched.manifest.id,
      name: fetched.manifest.name,
      url,
      manifest: fetched.manifest,
      datasets: fetched.datasets,
      addedAt: existing?.addedAt ?? now,
      updatedAt: now
    };

    // If the URL changed its provider ID, unregister the old custom ID
    if (existing && existing.id !== saved.id) {
      unregisterProvider(existing.id);
    }
    this.customProviders = [
      ...this.customProviders.filter(p => p.id !== saved.id && p.url !== url),
      saved
    ];
    await this.saveCustomProviders();
    return saved;
  }

  /** Re-download and update a single saved custom provider from its stored URL. */
  static async refreshCustomProvider(id: string): Promise<SavedCustomProvider> {
    const existing = this.getCustomProvider(id);
    if (!existing) throw new Error("Custom provider not found.");
    return this.addCustomProvider(existing.url);
  }

  /** Remove a custom provider from persistent storage and the live provider registry. */
  static async removeCustomProvider(id: string): Promise<void> {
    if (!this.hydrated) await this.hydrateAll();
    this.customProviders = this.customProviders.filter(p => p.id !== id);
    await this.saveCustomProviders();
    unregisterProvider(id);
  }

  /** Reset in-memory state (for unit tests). */
  static resetForTests(): void {
    this.customProviders = [];
    this.hydrated = false;
    setCustomProviderIds([]);
  }
}
