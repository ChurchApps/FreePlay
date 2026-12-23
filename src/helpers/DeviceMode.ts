import { CachedData } from "./CachedData";
import { getProvider } from "../providers";

export interface SwitchTarget { page: string; data?: any }

const MODE_KEY = "serverMode";

// What FreePlayAdmin last told this TV to follow. Kept apart from DeviceHeartbeat so ScheduleSync can use it without a require cycle.
export class DeviceMode {
  // The Api no longer knows this TV, so it stops checking in until it is paired again or restarted.
  static stopped = false;

  static key(contentType?: string | null, contentId?: string | null): string {
    return (contentType || "") + "|" + (contentId || "");
  }

  static known(): Promise<string | null> {
    return CachedData.getAsyncStorage(MODE_KEY);
  }

  // The mode this TV already follows, so only a later change moves it.
  static async remember(contentType?: string | null, contentId?: string | null): Promise<void> {
    this.stopped = false;
    await CachedData.setAsyncStorage(MODE_KEY, this.key(contentType, contentId));
  }

  // Where a TV goes when it follows a plan or is in Manual mode.
  static async destination(contentType?: string | null, contentId?: string | null): Promise<SwitchTarget> {
    if (contentType && contentId) {
      CachedData.providerId = contentType;
      CachedData.pairingData = { planTypeId: contentId };
      await CachedData.setAsyncStorage("providerId", CachedData.providerId);
      await CachedData.setAsyncStorage("pairingData", CachedData.pairingData);
      getProvider(CachedData.providerId)?.setPairingData?.(CachedData.pairingData);
      return { page: "planDownload" };
    }
    const firstProvider = CachedData.connectedProviders[0];
    if (!firstProvider) return { page: "providers" };
    CachedData.activeProvider = firstProvider;
    return { page: "contentBrowser", data: { providerId: firstProvider, folderStack: [] } };
  }
}
