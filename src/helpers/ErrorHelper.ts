import * as Sentry from "@sentry/react-native";

// A TV that is simply offline is expected; only failures with the internet up are worth a report.
const CONNECTIVITY = /network|resolve host|unknownhost|timed? ?out|abort|cancel|offline|internet|connection|unreachable|socket/i;

export class ErrorHelper {
  private static reported = new Set<string>();

  static init() {
    // Initialize error handling - Sentry is handled in App.tsx
  }

  // Reports each file once per launch. File names and links can hold church content or access tokens, so only the host goes out.
  static reportDownload(url: string | undefined, error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    if (CONNECTIVITY.test(message) || this.reported.has(url || "")) return;
    this.reported.add(url || "");
    const host = /^https?:\/\/([^/:?#]+)/i.exec(url || "")?.[1] || "none";
    const status = /status (\d{3})/.exec(message)?.[1] || "none";
    Sentry.captureException(new Error(`File download failed (${status === "none" ? "no status" : status})`), { tags: { area: "download", host, status } });
  }
}
