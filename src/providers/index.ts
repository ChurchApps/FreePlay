import { Branding, isLocked, lockedProviderId } from "../branding";
import { browse } from "../../modules/mdns";
import {
  DEFAULT_MANIFEST_INDEX_URL,
  freeShowServicesToInstances,
  getAllProviders,
  getAvailableProviders,
  getProvider,
  onProvidersChanged,
  setMdnsScanner,
  setProviderSecret,
  type FreeShowProvider,
  type GoCurriculumProvider,
  type ProviderInfo
} from "@churchapps/content-providers";
import { ApiHelper } from "../helpers/ApiHelper";

setProviderSecret("gocurriculum", process.env.EXPO_PUBLIC_GOCURRICULUM_CLIENT_SECRET || "");
setProviderSecret("googledrive", process.env.EXPO_PUBLIC_GOOGLEDRIVE_CLIENT_SECRET || "");
setProviderSecret("onedrive", process.env.EXPO_PUBLIC_ONEDRIVE_CLIENT_SECRET || "");

// Global mDNS scanner so any LAN provider (bundled, remotely synced, or custom) can discover local servers
setMdnsScanner((serviceType) => browse(serviceType, 3000));

function attachProviderHooks(): void {
  (getProvider("freeshow") as FreeShowProvider | null)?.setDiscoverer(async () => freeShowServicesToInstances(await browse("_freeshow._udp", 3000)));
  // Go's feed URLs are private to the Api, so the catalog comes through the relay with the device's Go token
  (getProvider("gocurriculum") as GoCurriculumProvider | null)?.setCatalogLoader((groupId, auth) => ApiHelper.post("/oauth/relay/gocurriculum/catalog", { groupId, accessToken: auth.access_token }, "RelayApi"));
}

attachProviderHooks();
// Re-attach host hooks whenever remote sync or custom providers replace/register a ManifestProvider instance
onProvidersChanged(attachProviderHooks);

// Snapshot the bundled provider IDs before any remote sync or custom provider hydration runs,
// so newly published remote providers automatically appear without unhiding excluded bundled ones.
const BUNDLED_PROVIDER_IDS = new Set<string>(getAllProviders().map(p => p.id));
let customProviderIds = new Set<string>();

export function setCustomProviderIds(ids: Iterable<string>): void {
  customProviderIds = new Set(ids);
}

/** Provider IDs configured in branding.json (curated order, or 1 ID for white-label locked forks). */
export const FREEPLAY_PROVIDER_IDS: string[] = Branding.providerIds;

/** Hosted manifest index URL checked on launch for new/updated providers. */
export const PROVIDER_MANIFEST_INDEX_URL: string = process.env.EXPO_PUBLIC_PROVIDER_INDEX_URL || DEFAULT_MANIFEST_INDEX_URL;

/**
 * Providers visible in FreePlay:
 * - Locked forks: strictly their single locked provider.
 * - Standard FreePlay: branding.json providers (in curated order) + any newly synced remote providers + user-added custom providers.
 */
export function getFreePlayProviders(): ProviderInfo[] {
  if (isLocked && lockedProviderId) {
    return getAvailableProviders([lockedProviderId]);
  }
  const all = getAvailableProviders();
  const byId = new Map(all.map(p => [p.id, p]));
  const result: ProviderInfo[] = [];
  const seen = new Set<string>();

  for (const id of FREEPLAY_PROVIDER_IDS) {
    const info = byId.get(id);
    if (info && !seen.has(id)) {
      result.push(info);
      seen.add(id);
    }
  }
  for (const info of all) {
    if (seen.has(info.id)) continue;
    if (customProviderIds.has(info.id) || (info.implemented && !BUNDLED_PROVIDER_IDS.has(info.id))) {
      result.push(info);
      seen.add(info.id);
    }
  }
  return result;
}

export {
  getProvider,
  getAllProviders,
  registerProvider,
  unregisterProvider,
  getProviderConfig,
  getAvailableProviders,
  onProvidersChanged,
  networkInstanceToAuth,
  type IProvider,
  type Instructions,
  type InstructionItem,
  type ContentFile,
  type ContentFolder,
  type ContentItem,
  type NetworkInstance,
  type ProviderManifest
} from "@churchapps/content-providers";
