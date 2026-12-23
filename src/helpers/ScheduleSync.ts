import AsyncStorage from "@react-native-async-storage/async-storage";
import RNFS from "react-native-fs";
import { ContentFile, FreeShowProvider, networkInstanceToAuth } from "@churchapps/content-providers";
import { ScheduleItem, ScheduleManifest } from "../interfaces";
import { ApiHelper } from "./ApiHelper";
import { CachedData } from "./CachedData";
import { DeviceHelper } from "./DeviceHelper";
import { ErrorHelper } from "./ErrorHelper";
import { ProviderAuthHelper } from "./ProviderAuthHelper";
import { ScheduleClock } from "./ScheduleClock";
import { StorageManager } from "./StorageManager";
import { Utilities } from "./Utilities";
import { getProvider } from "../providers";

const MODE_KEY = "playMode";
const GROUP_KEY = "screenGroupId";
const MANIFEST_KEY = "scheduleManifest";
const PREFETCH_HOURS = 72;
const MIN_FREE_BYTES = 300 * 1024 * 1024;

const folder = () => RNFS.CachesDirectoryPath + "/schedule";

const extensionFor = (item: ScheduleItem) => {
  const fromUrl = (item.url || "").split("?")[0].match(/\.(mp4|mov|m4v|webm|mkv|m3u8|mp3|m4a|wav|aac|ogg|jpe?g|png|gif|webp)$/i)?.[0];
  if (fromUrl) return fromUrl.toLowerCase();
  if (item.mediaType === "audio") return ".mp3";
  return item.mediaType === "image" ? ".jpg" : ".mp4";
};

const MAX_RECENT_EVENTS = 10;
const MANIFEST_SYNC_MS = 4 * 60 * 60 * 1000;
const PROVIDER_FOLDER_SYNC_MS = 15 * 60 * 1000;
const STARTING_SOON_MS = 30 * 60 * 1000;
const WAKE_SYNC_COOLDOWN_MS = 60 * 1000;

interface StatusResponse {
  contentType?: string | null;
  contentId?: string | null;
  configHash?: string | null;
  hasProviderFolder?: boolean;
}

let queue: Promise<unknown> = Promise.resolve();

export class ScheduleSync {
  static readonly MANIFEST_SYNC_MS = MANIFEST_SYNC_MS;
  static readonly PROVIDER_FOLDER_SYNC_MS = PROVIDER_FOLDER_SYNC_MS;
  static readonly WAKE_SYNC_COOLDOWN_MS = WAKE_SYNC_COOLDOWN_MS;
  static mode: "scheduled" | null = null;
  static screenGroupId: string | null = null;
  static manifest: ScheduleManifest | null = null;
  static lastChecked = 0;
  static lastManifestSync = 0;
  static lastConfigHash: string | null = null;
  static missing: string[] = [];
  static nowPlaying: { occurrenceId: string | null; cacheKey: string; title: string; thumbnail?: string } | null = null;
  static recent: { date: string; message: string }[] = [];
  static switchTarget: { page: string; data?: any } | null = null;
  // Files of a teacher paced lesson still on screen past its end time; kept out of eviction until it lets go.
  static holding: ScheduleItem[] = [];
  private static cached = new Set<string>();
  private static listeners = new Set<() => void>();

  static recordEvent(message: string) {
    if (!message) return;
    this.recent = [{ date: new Date().toISOString(), message }, ...this.recent].slice(0, MAX_RECENT_EVENTS);
  }

  static isScheduled() {
    return this.mode === "scheduled";
  }

  static subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private static emit() {
    this.listeners.forEach(l => l());
  }

  static localPath(item: ScheduleItem) {
    return folder() + "/" + item.cacheKey.replace(/[^\w-]/g, "_") + extensionFor(item);
  }

  static isCached(cacheKey: string) {
    return this.cached.has(cacheKey);
  }

  // A file that is on disk but will not play: take it out of rotation and download it again.
  static markBroken(item: ScheduleItem): Promise<void> {
    this.cached.delete(item.cacheKey);
    const label = item.title || item.cacheKey;
    if (!this.missing.includes(label)) this.missing = [...this.missing, label];
    this.recordEvent(`Re-downloading failed file: ${label}`);
    this.emit();
    return RNFS.unlink(this.localPath(item)).catch(() => {}).then(() => this.sync());
  }

  static allItems(manifest: ScheduleManifest | null = this.manifest): ScheduleItem[] {
    if (!manifest) return [];
    const now = Date.now();
    const horizon = now + PREFETCH_HOURS * 3600 * 1000;
    const upcoming = (manifest.occurrences || []).filter(o => Date.parse(o.end) > now).sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    const soon = upcoming.filter(o => Date.parse(o.start) < horizon);
    const later = upcoming.filter(o => Date.parse(o.start) >= horizon);
    const ordered = [...(manifest.fallback || []), ...soon.flatMap(o => o.items || []), ...later.flatMap(o => o.items || [])];
    const seen = new Set<string>();
    return ordered.filter(i => !seen.has(i.cacheKey) && seen.add(i.cacheKey));
  }

  static async load(): Promise<void> {
    this.mode = await CachedData.getAsyncStorage(MODE_KEY);
    this.screenGroupId = await CachedData.getAsyncStorage(GROUP_KEY);
    this.manifest = await CachedData.getAsyncStorage(MANIFEST_KEY);
    for (const item of this.allItems()) {
      if (await RNFS.exists(this.localPath(item))) this.cached.add(item.cacheKey);
    }
  }

  static async setPaired(screenGroupId: string): Promise<void> {
    this.mode = "scheduled";
    this.screenGroupId = screenGroupId;
    this.lastConfigHash = null;
    this.lastManifestSync = 0;
    this.switchTarget = null;
    await CachedData.setAsyncStorage(MODE_KEY, this.mode);
    await CachedData.setAsyncStorage(GROUP_KEY, screenGroupId);
    this.emit();
  }

  static async unpair(switchTarget: { page: string; data?: any } | null = null): Promise<void> {
    this.mode = null;
    this.screenGroupId = null;
    this.manifest = null;
    this.lastConfigHash = null;
    this.lastManifestSync = 0;
    this.switchTarget = switchTarget;
    await AsyncStorage.multiRemove([MODE_KEY, GROUP_KEY, MANIFEST_KEY]);
    await this.evict([]);
    this.emit();
  }

  static sync(): Promise<void> {
    if (!this.isScheduled()) return Promise.resolve();
    const run = queue.then(() => this.runSync());
    queue = run;
    return run;
  }

  // Trigger a full manifest sync when the TV wakes from sleep / foregrounds, throttled against rapid AppState flickers.
  static syncOnWake(): Promise<void> {
    if (!this.isScheduled()) return Promise.resolve();
    if (this.lastManifestSync && Date.now() - this.lastManifestSync < this.WAKE_SYNC_COOLDOWN_MS) return Promise.resolve();
    return this.sync();
  }

  // Lightweight DB-only check-in: keeps Online status fresh and pulls a full manifest only when
  // FreePlayAdmin config changed, files are missing, or the 4-hour 3rd-party refresh window elapsed.
  static heartbeat(): Promise<void> {
    if (!this.isScheduled()) return Promise.resolve();
    const run = queue.then(() => this.runHeartbeat());
    queue = run;
    return run;
  }

  private static async runHeartbeat(): Promise<void> {
    const deviceId = await DeviceHelper.getDeviceId();
    const headers = { "x-device-secret": await DeviceHelper.getSecret() };
    let res: StatusResponse | null;
    try {
      res = await this.sendStatus(deviceId, headers);
    } catch (err) {
      console.log("[ScheduleSync] heartbeat failed:", err?.message);
      const transition = await this.checkPairingTransition(deviceId);
      if (transition === "unpaired") return this.unpair();
      if (transition && typeof transition === "object") return this.unpair(transition);
      return;
    }

    this.lastChecked = Date.now();
    // Backward compatibility with an older Api that returns {} without configHash.
    if (!res || typeof res !== "object" || !("configHash" in res)) {
      await this.runSync();
      return;
    }

    if (res.contentType !== "freeplayScreen" || !res.contentId) {
      const transition = await this.checkPairingTransition(deviceId);
      if (transition === "unpaired") return this.unpair();
      if (transition && typeof transition === "object") return this.unpair(transition);
      return;
    }

    const groupChanged = res.contentId !== this.screenGroupId;
    if (groupChanged) {
      this.screenGroupId = res.contentId;
      await CachedData.setAsyncStorage(GROUP_KEY, res.contentId);
    }

    const now = Date.now();
    const active = !!this.nowPlaying || !!ScheduleClock.activeOccurrence(this.manifest, now);
    const upcoming = ScheduleClock.nextOccurrence(this.manifest, now);
    const startingSoon = !!upcoming && Date.parse(upcoming.start) - now <= STARTING_SOON_MS;
    const refreshIntervalMs = res.hasProviderFolder && (active || startingSoon)
      ? this.PROVIDER_FOLDER_SYNC_MS
      : this.MANIFEST_SYNC_MS;

    const configChanged = res.configHash === null || res.configHash !== this.lastConfigHash;
    const syncDue = !this.manifest || !this.lastManifestSync || (now - this.lastManifestSync >= refreshIntervalMs);
    const hasMissing = this.missing.length > 0;

    if (groupChanged || configChanged || syncDue || hasMissing) {
      await this.runSync(res.configHash ?? null);
      return;
    }

    this.emit();
  }

  private static async runSync(expectedConfigHash?: string | null): Promise<void> {
    const deviceId = await DeviceHelper.getDeviceId();
    const headers = { "x-device-secret": await DeviceHelper.getSecret() };
    let manifestFetched = false;
    try {
      const manifest: ScheduleManifest = await ApiHelper.getAnonymous(`/screens/manifest/${deviceId}`, "DoingApi", headers);
      const now = Date.now();
      this.lastChecked = now;
      this.lastManifestSync = now;
      manifestFetched = true;
      if (manifest) {
        const changed = manifest.rev !== this.manifest?.rev;
        // Always refresh validUntil / metadata even when rev matches so readyThrough & expiry keep sliding forward.
        if (changed || manifest.validUntil !== this.manifest?.validUntil || manifest.screenGroupName !== this.manifest?.screenGroupName) {
          this.manifest = manifest;
          await CachedData.setAsyncStorage(MANIFEST_KEY, manifest);
          if (changed) this.recordEvent(manifest.screenGroupName ? `Updated schedule (${manifest.screenGroupName})` : "Updated schedule");
          this.emit();
        }
      }
    } catch (err) {
      console.log("[ScheduleSync] manifest fetch failed:", err?.message);
      const transition = await this.checkPairingTransition(deviceId);
      if (transition === "unpaired") return this.unpair();
      if (transition && typeof transition === "object") return this.unpair(transition);
    }

    const items = this.allItems();
    for (const providerId of new Set(items.map(i => i.providerId).filter(Boolean))) Utilities.trackCurriculum(providerId, "schedule");
    const beforeCached = this.cached.size;
    if (items.some(i => !this.cached.has(i.cacheKey))) await this.downloadAll(items);
    const downloadedCount = this.cached.size - beforeCached;
    if (downloadedCount > 0) this.recordEvent(`Downloaded ${downloadedCount} file${downloadedCount === 1 ? "" : "s"}`);
    await this.evict(items.concat(this.holding));
    this.missing = items.filter(i => !this.cached.has(i.cacheKey)).map(i => i.title || i.cacheKey);
    this.emit();
    const statusRes = await this.postStatus(deviceId, headers);
    if (manifestFetched) {
      if (expectedConfigHash !== undefined) {
        this.lastConfigHash = expectedConfigHash;
      } else if (statusRes && typeof statusRes === "object" && "configHash" in statusRes) {
        this.lastConfigHash = statusRes.configHash ?? null;
      }
    }
  }

  // Distinguish truly unpaired devices from devices an admin switched to Manual or Plan mode.
  private static async checkPairingTransition(deviceId: string): Promise<null | "unpaired" | { page: string; data?: any }> {
    try {
      const status = await ApiHelper.getAnonymous(`/devices/status/${deviceId}`, "MessagingApi");
      if (!status) return null;
      if (!status.paired) return "unpaired";
      Utilities.setChurch(status.churchId);
      if (status.contentType === "freeplayScreen") return null;
      if (status.contentType && status.contentId) {
        CachedData.providerId = status.contentType;
        CachedData.pairingData = { planTypeId: status.contentId };
        await CachedData.setAsyncStorage("providerId", CachedData.providerId);
        await CachedData.setAsyncStorage("pairingData", CachedData.pairingData);
        getProvider(CachedData.providerId)?.setPairingData?.(CachedData.pairingData);
        return { page: "planDownload" };
      }
      // Switched to Manual mode in FreePlayAdmin: leave schedule without calling enrollAnon (preserves church pairing).
      const firstProvider = CachedData.connectedProviders[0];
      if (firstProvider) {
        CachedData.activeProvider = firstProvider;
        return { page: "contentBrowser", data: { providerId: firstProvider, folderStack: [] } };
      }
      return { page: "providers" };
    } catch {
      return null;
    }
  }

  private static async downloadAll(items: ScheduleItem[]) {
    if (!await RNFS.exists(folder())) await RNFS.mkdir(folder()).catch(() => {});
    const lanPlaylists = new Map<string, Promise<ContentFile[]>>();
    for (const item of items) {
      if (this.cached.has(item.cacheKey)) continue;
      if (await StorageManager.getFreeBytes() < MIN_FREE_BYTES) {
        await StorageManager.ensureFreeSpace();
        if (await StorageManager.getFreeBytes() < MIN_FREE_BYTES) return;
      }
      const target = this.localPath(item);
      const part = target + ".part";
      try {
        const url = item.resolve === "lan" ? await this.lanUrl(item, lanPlaylists) : item.url;
        if (!url) throw new Error("No url for " + item.cacheKey);
        if (item.headers) {
          const result = await RNFS.downloadFile({ fromUrl: url, headers: item.headers, toFile: part }).promise;
          if (result.statusCode !== 200) throw new Error(`Download failed with status ${result.statusCode}`);
        } else {
          await CachedData.download({ url, fileType: item.mediaType }, part);
        }
        await RNFS.moveFile(part, target);
        this.cached.add(item.cacheKey);
        this.emit();
      } catch (err) {
        console.log("[ScheduleSync] download failed:", item.cacheKey, err?.message);
        ErrorHelper.reportDownload(item.url, err);
        await RNFS.unlink(part).catch(() => {});
      }
    }
  }

  private static async lanUrl(item: ScheduleItem, playlists: Map<string, Promise<ContentFile[]>>): Promise<string> {
    const provider = getProvider(item.providerId || "freeshow") as FreeShowProvider | null;
    if (!provider?.getPlaylist || !item.providerPath) return "";
    if (!playlists.has(item.providerPath)) {
      playlists.set(item.providerPath, (async () => {
        let auth = await ProviderAuthHelper.refreshIfNeeded(provider.id);
        if (!auth && provider.discoverInstances) {
          const [instance] = await provider.discoverInstances();
          if (instance) auth = networkInstanceToAuth(instance);
        }
        return (await provider.getPlaylist(item.providerPath, auth)) || [];
      })());
    }
    const files = await playlists.get(item.providerPath);
    const match = files.find(f => item.fileId && f.id === item.fileId) || files.find(f => f.title === item.title) || (files.length === 1 ? files[0] : null);
    return match?.url || "";
  }

  private static async evict(keep: ScheduleItem[]) {
    const keys = new Set(keep.map(i => i.cacheKey));
    this.cached.forEach(key => { if (!keys.has(key)) this.cached.delete(key); });
    if (!await RNFS.exists(folder())) return;
    const names = new Set(keep.map(i => this.localPath(i).split("/").pop()));
    for (const entry of await RNFS.readDir(folder())) {
      if (!names.has(entry.name)) await RNFS.unlink(entry.path).catch(() => {});
    }
  }

  private static async getUsedBytes(): Promise<number | null> {
    try {
      if (!await RNFS.exists(folder())) return 0;
      const entries = await RNFS.readDir(folder());
      return entries.reduce((sum, entry) => sum + (Number(entry.size) || 0), 0);
    } catch {
      return null;
    }
  }

  static async reportStatus(): Promise<void> {
    if (!this.isScheduled()) return;
    const deviceId = await DeviceHelper.getDeviceId();
    const headers = { "x-device-secret": await DeviceHelper.getSecret() };
    await this.postStatus(deviceId, headers);
  }

  private static async sendStatus(deviceId: string, headers: Record<string, string>): Promise<StatusResponse | null> {
    const [free, used] = await Promise.all([StorageManager.getFreeBytes(), this.getUsedBytes()]);
    const body = {
      manifestRev: this.manifest?.rev ?? null,
      readyThrough: ScheduleClock.readyThrough(this.manifest, k => this.cached.has(k), Date.now()),
      missing: this.missing,
      freeBytes: Number.isFinite(free) ? free : null,
      usedBytes: used,
      nowPlaying: this.nowPlaying,
      idle: !this.nowPlaying,
      recent: this.recent,
      appVersion: require("../../package.json").version
    };
    return await ApiHelper.post(`/screens/status/${deviceId}`, body, "DoingApi", headers);
  }

  private static async postStatus(deviceId: string, headers: Record<string, string>): Promise<StatusResponse | null> {
    try {
      return await this.sendStatus(deviceId, headers);
    } catch (err) {
      console.log("[ScheduleSync] status post failed:", err?.message);
      return null;
    }
  }
}
