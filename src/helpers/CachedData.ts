import AsyncStorage from "@react-native-async-storage/async-storage";
import { MessageFileInterface, CurrentPlan, ContentFolder } from "@churchapps/content-providers";
import RNFS from "react-native-fs";
import * as Sentry from "@sentry/react-native";
import { ErrorHelper } from "./ErrorHelper";
import { ProviderAuthHelper } from "./ProviderAuthHelper";

const VERSIONS_KEY = "fileVersions";

export class CachedData {
  static messageFiles: MessageFileInterface[];

  // Plan pairing data
  static providerId: string | null = null;
  static pairingData: unknown = null;
  static currentPlan: CurrentPlan | null = null;

  static totalCachableItems: number = 0;
  static cachedItems: number = 0;
  static cachePath = RNFS.CachesDirectoryPath;

  // Byte-level progress tracking
  static totalBytes: number = 0;
  static downloadedBytes: number = 0;

  static navExpanded = false;
  static currentScreen = "";
  static preventSidebarExpand = false;
  static resolution: "720" | "1080" = "720";
  static showSlideTitles = false;

  // Content provider state
  static connectedProviders: string[] = [];
  static activeProvider: string | null = null;
  static providerSettings: Record<string, { libraryEnabled: boolean }> = {};

  static announcements: { providerId: string; folder: ContentFolder; files: MessageFileInterface[] } | null = null;

  // Focus memory: stores last focused item index per screen key
  static lastFocusedIndex: { [screenKey: string]: number } = {};

  // A remembered index that no longer fits the list (it changed since the last visit) is ignored.
  static savedFocusIndex(screenKey: string, count: number): number | undefined {
    const saved = this.lastFocusedIndex[screenKey];
    return saved !== undefined && saved >= 0 && saved < count ? saved : undefined;
  }

  // Clear focus memory for a specific screen or all screens matching a prefix
  static clearFocusMemory(screenKeyOrPrefix?: string) {
    if (!screenKeyOrPrefix) {
      this.lastFocusedIndex = {};
    } else {
      for (const key of Object.keys(this.lastFocusedIndex)) {
        if (key === screenKeyOrPrefix || key.startsWith(screenKeyOrPrefix + "_")) {
          delete this.lastFocusedIndex[key];
        }
      }
    }
  }

  static async loadShowSlideTitles(defaultValue = false): Promise<boolean> {
    const stored = await this.getAsyncStorage("showSlideTitles");
    this.showSlideTitles = typeof stored === "boolean" ? stored : defaultValue;
    return this.showSlideTitles;
  }

  static async setShowSlideTitles(enabled: boolean): Promise<void> {
    this.showSlideTitles = enabled;
    await this.setAsyncStorage("showSlideTitles", enabled);
  }

  static async getAsyncStorage(key: string) {
    try {
      const json = await AsyncStorage.getItem(key);
      if (json) return JSON.parse(json);
      return null;
    } catch (error) {
      console.error(`Failed to get AsyncStorage key "${key}":`, error);
      Sentry.addBreadcrumb({
        category: "storage",
        message: `Failed to get AsyncStorage key: ${key}`,
        level: "error"
      });
      return null;
    }
  }

  static async setAsyncStorage(key: string, obj: any) {
    try {
      await AsyncStorage.setItem(key, JSON.stringify(obj));
    } catch (error) {
      console.error(`Failed to set AsyncStorage key "${key}":`, error);
      Sentry.addBreadcrumb({
        category: "storage",
        message: `Failed to set AsyncStorage key: ${key}`,
        level: "error"
      });
    }
  }

  // Links whose last download failed; the player streams these instead of looking for a file that isn't there.
  static notDownloaded = new Set<string>();

  // Resolves with the files that could not be downloaded.
  static async prefetch(
    files: MessageFileInterface[],
    changeCallback: (cached: number, total: number) => void,
    fileProgressCallback?: (progress: number) => void
  ): Promise<MessageFileInterface[]> {
    const failed: MessageFileInterface[] = [];
    this.cachedItems = 0;
    this.downloadedBytes = 0;
    this.totalBytes = 0;
    let i = 0;
    this.totalCachableItems = files.length;
    changeCallback(this.cachedItems, this.totalCachableItems);

    for (const f of files) {
      try {
        // Reset file progress at start of each file
        if (fileProgressCallback) fileProgressCallback(0);

        // Skip files with invalid URLs
        if (!f.url || f.url.trim() === "") {
          console.log("Skipping file with empty URL");
          i++;
          this.cachedItems = i;
          changeCallback(this.cachedItems, this.totalCachableItems);
          continue;
        }
        await this.load(f, fileProgressCallback);
        this.notDownloaded.delete(f.url);
      } catch (e) {
        failed.push(f);
        this.notDownloaded.add(f.url);
        ErrorHelper.reportDownload(f.url, e);
        const errorMessage = e instanceof Error ? e.message : String(e);
        console.log("Download Failed: " + errorMessage);

        // Only log non-abort errors to Sentry (aborts are expected during navigation)
        if (!errorMessage.includes("abort") && !errorMessage.includes("cancelled")) {
          Sentry.addBreadcrumb({
            category: "download",
            message: `Download failed: ${errorMessage}`,
            level: "warning"
          });
        }
      }
      i++;
      this.cachedItems = i;
      changeCallback(this.cachedItems, this.totalCachableItems);
    }
    return failed;
  }

  static googleDriveFileId(url: string): string {
    try {
      const parsed = new URL(url);
      const fromQuery = parsed.searchParams.get("id");
      if (fromQuery && /^[\w-]+$/.test(fromQuery)) return fromQuery;
      const match = parsed.pathname.match(/\/files\/([\w-]+)/);
      return match?.[1] || "";
    } catch {
      return "";
    }
  }

  static isGoogleDriveUrl(url: string): boolean {
    if (!url || (!url.includes("drive.google.com") && !url.includes("googleapis.com/drive"))) return false;
    return !!this.googleDriveFileId(url);
  }

  // webContentLink needs a logged-in browser. The TV player has the OAuth token, so download alt=media with it.
  static googleDriveMediaUrl(url: string): string {
    const id = this.googleDriveFileId(url);
    if (!id) return url;
    return `https://www.googleapis.com/drive/v3/files/${id}?alt=media&supportsAllDrives=true`;
  }

  static oneDriveItemId(url: string): string {
    const match = url?.match(/^https:\/\/graph\.microsoft\.com\/v1\.0\/me\/drive\/items\/([^/?]+)\/content/);
    return match ? decodeURIComponent(match[1]) : "";
  }

  // Graph's /content 302s to a pre-signed URL that can reject a forwarded bearer header, so look up the short-lived downloadUrl and fetch it bare.
  private static async oneDriveDownloadUrl(url: string): Promise<string> {
    const auth = await ProviderAuthHelper.refreshIfNeeded("onedrive");
    if (!auth?.access_token) return url;
    try {
      const response = await fetch(url.replace(/\/content$/, ""), { headers: { Authorization: `Bearer ${auth.access_token}` } });
      const item = response.ok ? await response.json() : null;
      return item?.["@microsoft.graph.downloadUrl"] || url;
    } catch {
      return url;
    }
  }

  static needsRemoteSource(url: string): boolean {
    return this.isGoogleDriveUrl(url) || !!this.oneDriveItemId(url) || !!this.freeShowImagePath(url);
  }

  static async remoteSource(url: string): Promise<{ uri: string; headers?: Record<string, string> }> {
    if (this.isGoogleDriveUrl(url)) {
      const auth = await ProviderAuthHelper.refreshIfNeeded("googledrive") || await ProviderAuthHelper.getAuth("googledrive");
      return { uri: this.googleDriveMediaUrl(url), headers: auth?.access_token ? { Authorization: `Bearer ${auth.access_token}` } : undefined };
    }
    if (this.oneDriveItemId(url)) return { uri: await this.oneDriveDownloadUrl(url) };
    if (this.freeShowImagePath(url)) return { uri: await this.freeShowDataUrl(url) };
    return { uri: url };
  }

  private static driveExtension(fileType?: string): string {
    if (fileType === "audio") return ".mp3";
    if (fileType === "image") return ".jpg";
    return ".mp4";
  }

  // FreeShow serves local images from its REST API as JSON-wrapped data URLs (content-providers FreeShowApi).
  private static freeShowImagePath(url: string): string {
    if (!url.includes("/?action=get_thumbnail&data=")) return "";
    const ext = decodeURIComponent(url.split("&data=")[1] || "").match(/\.\w+(?="\}$)/)?.[0] || ".png";
    let hash = 0;
    for (let i = 0; i < url.length; i++) hash = (hash * 31 + url.charCodeAt(i)) | 0;
    return RNFS.CachesDirectoryPath + "/freeshow/" + (hash >>> 0).toString(36) + ext;
  }

  private static async freeShowDataUrl(url: string): Promise<string> {
    const response = await fetch(url);
    const dataUrl = response.ok ? String((await response.json())?.data || "") : "";
    if (!dataUrl.startsWith("data:")) throw new Error(`FreeShow image download failed with status ${response.status}`);
    return dataUrl;
  }

  // Which copy of a replaceable file is on disk, by the path it has without a version. `old` is a replaced copy still to delete.
  // Paths are relative to the cache folder, which iOS can move when the app updates.
  private static versions: Record<string, { version: string; path: string; old?: string }> = {};

  // Lessons.church and ChurchApps storage keep a file's address when it is replaced and only change `?dt=<upload time>`.
  // On any other host the query string is a signature or token that says nothing about the file.
  static fileVersion(url: string | undefined): string {
    return /^https:\/\/content\.(?:lessons\.church|churchapps\.org)\/[^?#]*\?(?:[^#]*&)?dt=(\d+)(?:[&#]|$)/i.exec(url || "")?.[1] || "";
  }

  static async loadFileVersions(): Promise<void> {
    this.versions = await this.getAsyncStorage(VERSIONS_KEY) || {};
    const replaced = Object.values(this.versions).filter(v => v.old);
    for (const v of replaced) {
      await RNFS.unlink(RNFS.CachesDirectoryPath + decodeURIComponent(v.old)).catch(() => {});
      delete v.old;
    }
    if (replaced.length > 0) await this.setAsyncStorage(VERSIONS_KEY, this.versions);
  }

  // Same file and same copy of it, whatever the link's signature.
  static fileKey(file: MessageFileInterface): string {
    return this.basePath(file.url || "", file.fileType) + "|" + this.fileVersion(file.url);
  }

  static getFilePath(url: string, fileType?: string) {
    const base = this.basePath(url, fileType);
    const copy = this.versions[this.relative(base)]?.path;
    return copy ? RNFS.CachesDirectoryPath + copy : base;
  }

  private static relative(path: string): string {
    return path.startsWith(RNFS.CachesDirectoryPath) ? path.slice(RNFS.CachesDirectoryPath.length) : path;
  }

  // An older link, such as one in a saved plan, never brings an older copy back.
  private static wasReplaced(file: MessageFileInterface): boolean {
    const known = this.versions[this.relative(this.basePath(file.url, file.fileType))]?.version;
    return !!known && Number(this.fileVersion(file.url)) > Number(known);
  }

  private static basePath(url: string, fileType?: string) {
    if (!url) return "";
    const freeShowPath = this.freeShowImagePath(url);
    if (freeShowPath) return freeShowPath;
    const driveId = this.googleDriveFileId(url);
    if (driveId && (url.includes("drive.google.com") || url.includes("googleapis.com/drive"))) {
      return RNFS.CachesDirectoryPath + "/drive/" + driveId + this.driveExtension(fileType);
    }
    const oneDriveId = this.oneDriveItemId(url);
    if (oneDriveId) return RNFS.CachesDirectoryPath + "/onedrive/" + oneDriveId + this.driveExtension(fileType);
    const parts = url.split("?")[0].split("/");
    parts.splice(0, 3);
    let fullPath = RNFS.CachesDirectoryPath + "/" + parts.join("/");
    // External video URLs from lessons.church have no file extension (e.g. /externalVideos/download/9DgTnt_fXPu).
    // iOS AVFoundation needs a file extension to detect the media format, so append .mp4.
    const lastSegment = parts[parts.length - 1] || "";
    if (url.includes("externalVideos") && !/\.(mp4|mov|webm|m4v)$/i.test(lastSegment)) {
      fullPath += ".mp4";
    }
    return fullPath;
  }

  private static inFlight = new Map<string, Promise<void>>();

  static isDownloading(): boolean {
    return this.inFlight.size > 0;
  }

  // A second request for a file that is still downloading waits for that download instead of treating the partial file as cached.
  static load(file: MessageFileInterface, fileProgressCallback?: (progress: number) => void): Promise<void> {
    if (!file.url) return Promise.resolve();
    const key = this.fileKey(file);
    const pending = this.inFlight.get(key);
    if (pending) return pending;
    const job = this.loadLatest(file, fileProgressCallback).finally(() => this.inFlight.delete(key));
    this.inFlight.set(key, job);
    return job;
  }

  private static async loadLatest(file: MessageFileInterface, fileProgressCallback?: (progress: number) => void) {
    const current = this.getFilePath(file.url, file.fileType);
    const version = this.fileVersion(file.url);
    if (!version) return this.loadOnce(file, decodeURIComponent(current), fileProgressCallback);
    const base = this.basePath(file.url, file.fileType);
    if (!this.wasReplaced(file)) {
      // A file downloaded before versions were kept counts as current, so an app update doesn't download everything again.
      await this.loadOnce(file, decodeURIComponent(current), fileProgressCallback);
      if (!this.versions[this.relative(base)]) await this.setVersion(base, { version, path: current });
      return;
    }
    const next = base.replace(/(\.\w+)?$/, "-v" + version + "$1");
    const hadOld = await RNFS.exists(decodeURIComponent(current));
    try {
      await this.loadOnce(file, decodeURIComponent(next), fileProgressCallback);
    } catch (e) {
      if (!hadOld) throw e;
      // The earlier copy still plays; the next download tries again.
      ErrorHelper.reportDownload(file.url, e);
      return;
    }
    // The old copy may be on screen, so leave it until the next launch.
    const inUse = this.currentScreen === "player";
    if (hadOld && !inUse) await RNFS.unlink(decodeURIComponent(current)).catch(() => {});
    await this.setVersion(base, { version, path: next, ...(hadOld && inUse ? { old: current } : {}) });
  }

  private static async setVersion(base: string, value: { version: string; path: string; old?: string }) {
    this.versions[this.relative(base)] = { version: value.version, path: this.relative(value.path), ...(value.old ? { old: this.relative(value.old) } : {}) };
    await this.setAsyncStorage(VERSIONS_KEY, this.versions);
  }

  // Download to a .part file and move it into place only when complete, so an interrupted download is never mistaken for a cached file.
  private static async loadOnce(file: MessageFileInterface, fullPath: string, fileProgressCallback?: (progress: number) => void) {
    if (await RNFS.exists(fullPath)) return;
    const part = fullPath + ".part";
    try {
      await this.download(file, part, fileProgressCallback);
      await RNFS.moveFile(part, fullPath);
    } catch (e) {
      await RNFS.unlink(part).catch(() => {});
      throw e;
    }
  }

  // A cached file that will not display: delete it so the next download fetches it again.
  static async discard(file: MessageFileInterface) {
    if (!file?.url) return;
    await RNFS.unlink(decodeURIComponent(this.getFilePath(file.url, file.fileType))).catch(() => {});
  }

  static async download(
    file: MessageFileInterface,
    diskPath: string,
    fileProgressCallback?: (progress: number) => void
  ) {
    if (!file.url) {
      throw new Error("Cannot download file with empty URL");
    }

    const idx = diskPath.lastIndexOf("/");
    const folder = diskPath.substring(0, idx);

    try {
      if (!await RNFS.exists(folder)) await RNFS.mkdir(folder);
    } catch (mkdirError) {
      // Directory might already exist or be created by another download
      console.log("mkdir warning:", mkdirError);
    }

    if (this.freeShowImagePath(file.url)) {
      const dataUrl = await this.freeShowDataUrl(file.url);
      await RNFS.writeFile(diskPath, dataUrl.slice(dataUrl.indexOf(",") + 1), "base64");
      fileProgressCallback?.(1);
      return;
    }

    const source = await this.remoteSource(file.url);

    const downloadResponse = RNFS.downloadFile({
      fromUrl: source.uri,
      headers: source.headers,
      toFile: diskPath,
      progress: (res) => {
        // Report current file progress as a ratio (0 to 1)
        if (res.contentLength > 0 && fileProgressCallback) {
          fileProgressCallback(res.bytesWritten / res.contentLength);
        }
      },
      progressDivider: 1 // Report progress frequently
    });

    const result = await downloadResponse.promise;
    if (result.statusCode !== 200) {
      throw new Error(`Download failed with status ${result.statusCode}`);
    }
  }

  static async allFilesCached(files: MessageFileInterface[]): Promise<boolean> {
    for (const f of files) {
      if (!f.url || f.url.trim() === "") continue;
      let fullPath = this.getFilePath(f.url, f.fileType);
      fullPath = decodeURIComponent(fullPath);
      if (!await RNFS.exists(fullPath)) return false;
      if (this.wasReplaced(f)) return false;
    }
    return true;
  }

}
