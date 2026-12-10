import analytics from "@react-native-firebase/analytics";
import { CachedData } from "./CachedData";

export class Utilities {

  // providerId -> last day (YYYY-MM-DD) a curriculum_used event was logged, so long-running screens log once a day.
  private static curriculumLogged = new Map<string, string>();

  static async trackEvent(name: string, data?: any) {
    try {
      const props: Record<string, any> = data ? { ...data } : {};
      if (props.provider === undefined && CachedData.activeProvider) props.provider = CachedData.activeProvider;
      await analytics().logEvent(name, props);
    } catch {
      // Silently fail if analytics unavailable
    }
  }

  // Counts which curricula are in use. Report on customEvent:provider_id, joined with customUser:church_id for paired screens.
  static async trackCurriculum(providerId: string | null | undefined, source: "player" | "schedule") {
    if (!providerId) return;
    const today = new Date().toISOString().slice(0, 10);
    if (Utilities.curriculumLogged.get(providerId) === today) return;
    Utilities.curriculumLogged.set(providerId, today);
    await Utilities.trackEvent("curriculum_used", { provider_id: providerId, provider: providerId, source });
  }

  // Tags this device with the church it is paired to so curriculum usage can be counted per church.
  static async setChurch(churchId: string | null | undefined) {
    if (!churchId) return;
    try {
      await analytics().setUserProperty("church_id", churchId);
    } catch {
      // Silently fail if analytics unavailable
    }
  }

  // A plan's service date is a calendar day (sent as midnight UTC); show that day in the device's date format.
  static formatServiceDate(serviceDate: string | Date) {
    const iso = serviceDate instanceof Date ? (isNaN(serviceDate.getTime()) ? "" : serviceDate.toISOString()) : String(serviceDate);
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!match) return new Date(serviceDate).toLocaleDateString();
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString();
  }

}
