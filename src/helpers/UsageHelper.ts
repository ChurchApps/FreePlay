import AsyncStorage from "@react-native-async-storage/async-storage";
import { getAnalytics, logEvent } from "@react-native-firebase/analytics";

// Where people get to in the app. Never pass anything that identifies a person or a church.
export class UsageHelper {
  // The app is one activity, so Firebase can't tell its screens apart by itself.
  static async trackScreen(name: string) {
    try {
      await logEvent(getAnalytics(), "screen_view", { screen_name: name, screen_class: name });
    } catch {
      // Silently fail if analytics unavailable
    }
  }

  private static stepsLogged = new Set<string>();

  // Logs a setup step the first time this TV reaches it, to show where new users stop.
  static async trackStep(name: "tv_paired" | "first_provider_connected" | "first_playback", data: Record<string, string> = {}) {
    if (UsageHelper.stepsLogged.has(name)) return;
    UsageHelper.stepsLogged.add(name);
    const key = "step_" + name;
    if (await AsyncStorage.getItem(key).catch(() => null)) return;
    await AsyncStorage.setItem(key, "1").catch(() => {});
    try {
      // Not Utilities.trackEvent: that adds the active provider, and a custom provider can be named after a church.
      await logEvent(getAnalytics(), name, data);
    } catch {
      // Silently fail if analytics unavailable
    }
  }
}
