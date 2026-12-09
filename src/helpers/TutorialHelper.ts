import AsyncStorage from "@react-native-async-storage/async-storage";

const SEEN_KEY = "tutorial_seen_sections";

export type TutorialSection = "providers" | "contentBrowser" | "player" | "scheduledPlayer" | "downloads";

export class TutorialHelper {
  private static seen: Record<string, boolean> = {};
  private static loaded = false;

  static async load(): Promise<Record<string, boolean>> {
    try {
      const raw = await AsyncStorage.getItem(SEEN_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      this.seen = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch (error) {
      console.error("Failed to load tutorial state:", error);
      this.seen = {};
    }
    this.loaded = true;
    return this.seen;
  }

  static hasSeen(section: TutorialSection): boolean {
    return !!this.seen[section];
  }

  static async shouldShow(section: TutorialSection): Promise<boolean> {
    if (!this.loaded) await this.load();
    return !this.seen[section];
  }

  static async markSeen(section: TutorialSection): Promise<void> {
    if (!this.loaded) await this.load();
    this.seen = { ...this.seen, [section]: true };
    try {
      await AsyncStorage.setItem(SEEN_KEY, JSON.stringify(this.seen));
    } catch (error) {
      console.error("Failed to persist tutorial state:", error);
    }
  }

  static async reset(): Promise<void> {
    this.seen = {};
    this.loaded = true;
    try {
      await AsyncStorage.removeItem(SEEN_KEY);
    } catch (error) {
      console.error("Failed to reset tutorial state:", error);
    }
  }
}
