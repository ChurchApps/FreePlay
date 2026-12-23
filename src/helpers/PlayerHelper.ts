

import { MessageFileInterface } from "../interfaces";

export type PlayerRemoteAction =
  | "next"
  | "previous"
  | "seekForward"
  | "seekBack"
  | "overview"
  | "back"
  | "playPause"
  | "pause"
  | "play";

export class PlayerHelper {
  static timer: NodeJS.Timeout = null;

  static isVideoFile(file: MessageFileInterface): boolean {
    if (!file || !file.url) return false;
    if (file.fileType === "video" || file.fileType === "audio") return true;
    const parts = file.url.split("?")[0].split(".");
    const ext = parts[parts.length - 1].toLowerCase();
    return ext === "webm" || ext === "mp4" || file.url.includes("externalVideos") || file.url.includes("stream.mux.com");
  }

  // Maps TV remote events to player actions. Ignores ACTION_DOWN (0) so presses only fire once.
  static remoteAction(eventType: string, eventKeyAction?: number): PlayerRemoteAction | null {
    if (eventKeyAction === 0) return null;
    switch (eventType) {
      case "right": return "next";
      case "fastForward": return "seekForward";
      case "left": return "previous";
      case "rewind": return "seekBack";
      case "up": return "overview";
      case "previous":
      case "info":
      case "down": return "back";
      case "select":
      case "playPause": return "playPause";
      case "pause": return "pause";
      case "play": return "play";
      default: return null;
    }
  }

  // 0 means wait for the video's onEnd instead of a timer.
  static slideSeconds(file: MessageFileInterface): number {
    if (!file) return 0;
    if (file.seconds && file.seconds > 0) return file.seconds;
    return this.isVideoFile(file) ? 0 : 5;
  }

  // Scheduled playback lets non-looping videos play to onEnd instead of cutting them off with a metadata duration timer.
  static scheduledSlideSeconds(file: MessageFileInterface): number {
    if (!file) return 0;
    if (this.isVideoFile(file)) return file.loopVideo && file.seconds > 0 ? file.seconds : 0;
    return file.seconds && file.seconds > 0 ? file.seconds : 10;
  }

  // A looping video has no onEnd, so with no countdown it repeats until the teacher moves on.
  static manualSlideSeconds(file: MessageFileInterface): number {
    if (file?.loopVideo && this.isVideoFile(file)) return 0;
    return this.slideSeconds(file);
  }

  // How long to wait before reconnecting a stream that stalled, or null to give up. Something that was already playing gets
  // one to two minutes; something that never started is more likely broken, so it gets two quick tries.
  static reconnectDelay(attempt: number, hasPlayed: boolean): number | null {
    if (attempt >= (hasPlayed ? 6 : 2)) return null;
    return Math.min(1000 * 2 ** attempt, 15000);
  }

  // Duration is 0 or missing until the video reports it, so only clamp at the end once it is known.
  static seekTarget(position: number, delta: number, duration?: number): number {
    const target = Math.max(0, position + delta);
    return duration > 0 ? Math.min(duration, target) : target;
  }

}
