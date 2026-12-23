import AsyncStorage from "@react-native-async-storage/async-storage";
import { ApiHelper } from "./ApiHelper";
import { CachedData } from "./CachedData";
import { DeviceHelper } from "./DeviceHelper";
import { DeviceMode, SwitchTarget } from "./DeviceMode";
import { ScheduleSync } from "./ScheduleSync";
import { StorageManager } from "./StorageManager";

// Never pull a TV away from something playing, or from a pairing in progress; the next beat tries again.
const BUSY_SCREENS = ["splash", "player", "planPairing", "schedulePairing"];

// Check-in for a paired TV that is not on a calendar (Manual or a plan): shows it online in FreePlayAdmin and picks up a
// mode change made there. TVs on a calendar use ScheduleSync.heartbeat instead.
export class DeviceHeartbeat {
  private static listener: ((target: SwitchTarget) => void) | null = null;

  static onSwitch(listener: (target: SwitchTarget) => void) {
    this.listener = listener;
    return () => { this.listener = null; };
  }

  static async beat(): Promise<void> {
    if (DeviceMode.stopped || ScheduleSync.isScheduled()) return;
    const secret = await DeviceHelper.getSecret();
    if (!secret) return;
    let res: { contentType?: string | null; contentId?: string | null } | null;
    try {
      const free = await StorageManager.getFreeBytes();
      const body = { idle: CachedData.currentScreen !== "player", freeBytes: Number.isFinite(free) ? free : null, appVersion: require("../../package.json").version };
      res = await ApiHelper.post(`/screens/status/${await DeviceHelper.getDeviceId()}`, body, "DoingApi", { "x-device-secret": secret });
    } catch (err) {
      // Not paired to a church: nothing to report until it is paired again or restarted.
      if (err?.originalError?.status === 401) DeviceMode.stopped = true;
      return;
    }
    if (!res || typeof res !== "object" || !("contentType" in res)) return;

    const mode = DeviceMode.key(res.contentType, res.contentId);
    const known = await DeviceMode.known();
    if (known && known !== mode) {
      if (BUSY_SCREENS.includes(CachedData.currentScreen) || ScheduleSync.isScheduled()) return;
      await DeviceMode.remember(res.contentType, res.contentId);
      const target = await this.follow(res.contentType, res.contentId);
      if (target) this.listener?.(target);
      return;
    }
    if (!known) await DeviceMode.remember(res.contentType, res.contentId);
    // Someone took this TV off its calendar with the remote. Reporting in would make that calendar look covered.
    if (res.contentType === "freeplayScreen") DeviceMode.stopped = true;
  }

  private static async follow(contentType?: string | null, contentId?: string | null): Promise<SwitchTarget | null> {
    if (!contentType) return null;
    if (contentType === "freeplayScreen") {
      if (!contentId) return null;
      await ScheduleSync.setPaired(contentId);
      ScheduleSync.sync();
      return { page: "scheduledPlayer" };
    }
    if (!contentId && CachedData.pairingData) {
      // Manual replaces the plan this TV was following.
      CachedData.providerId = null;
      CachedData.pairingData = null;
      CachedData.currentPlan = null;
      await AsyncStorage.multiRemove(["providerId", "pairingData", "currentPlan"]);
    }
    return DeviceMode.destination(contentType, contentId);
  }
}
