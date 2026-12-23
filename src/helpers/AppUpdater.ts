import * as Updates from "expo-updates";
import { AppState } from "react-native";
import { CachedData } from "./CachedData";
import { ScheduleClock } from "./ScheduleClock";
import { ScheduleSync } from "./ScheduleSync";

const TICK_MS = 60 * 1000;
const CHECK_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
// Shorter than the time most TVs take to start a screensaver, which stops this app's timers.
const IDLE_MS = 3 * 60 * 1000;
const STARTING_SOON_MS = 30 * 60 * 1000;
const RESUME_KEY = "screenAfterUpdate";

// Screens a TV can be left on. Any other screen is playing, pairing, signing in, or a lesson someone just set up.
const RESTING_SCREENS = ["scheduledPlayer", "planDownload", "contentBrowser", "providers", "downloads", "settings", "offline"];

// Downloads app updates every day, and installs them (which restarts the app) only when nobody is using the TV.
// A TV that is never idle, such as one playing a loop all day, gets the downloaded update the next time it starts.
export class AppUpdater {
  private static ready = false;
  private static working = false;
  private static nextCheck = 0;
  private static lastUsed = Date.now();

  static start(): () => void {
    if (__DEV__) return () => {};
    this.tick();
    const timer = setInterval(() => this.tick(), TICK_MS);
    const appState = AppState.addEventListener("change", state => { if (state === "active") this.touch(); });
    return () => { clearInterval(timer); appState.remove(); };
  }

  // Someone used the remote, or the TV changed screens.
  static touch() {
    this.lastUsed = Date.now();
  }

  static async tick(): Promise<void> {
    if (this.working) return;
    this.working = true;
    try {
      if (Date.now() >= this.nextCheck) await this.check();
      if (this.ready && this.isIdle()) {
        this.ready = false;
        if (CachedData.currentScreen === "planDownload") await CachedData.setAsyncStorage(RESUME_KEY, "planDownload");
        await Updates.reloadAsync();
      }
    } catch (error) {
      console.log("Error installing update:", error);
    } finally {
      this.working = false;
    }
  }

  // The screen to go back to when an update just restarted the app.
  static async takeResumeScreen(): Promise<string | null> {
    const screen = await CachedData.getAsyncStorage(RESUME_KEY);
    if (screen) await CachedData.setAsyncStorage(RESUME_KEY, null);
    return screen;
  }

  private static async check(): Promise<void> {
    this.nextCheck = Date.now() + RETRY_MS;
    try {
      const update = await Updates.checkForUpdateAsync();
      if (update.isAvailable) {
        await Updates.fetchUpdateAsync();
        this.ready = true;
      }
      this.nextCheck = Date.now() + CHECK_MS;
    } catch (error) {
      console.log("Error checking for updates:", error);
    }
  }

  static isIdle(now = Date.now()): boolean {
    if (AppState.currentState !== "active" || now - this.lastUsed < IDLE_MS) return false;
    const screen = CachedData.currentScreen;
    if (!RESTING_SCREENS.includes(screen) || (screen === "scheduledPlayer" && ScheduleSync.nowPlaying)) return false;
    if (CachedData.isDownloading() || ScheduleSync.downloading) return false;
    if (ScheduleSync.isScheduled()) return !!ScheduleSync.manifest && !ScheduleClock.busyWithin(ScheduleSync.manifest, now, STARTING_SOON_MS);
    return !this.isPlanDay(now);
  }

  // Plans carry a date but no start time, so the whole day is off limits.
  private static isPlanDay(now: number): boolean {
    const match = CachedData.providerId && /^(\d{4})-(\d{2})-(\d{2})/.exec(CachedData.currentPlan?.serviceDate || "");
    return !!match && new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toDateString() === new Date(now).toDateString();
  }
}
