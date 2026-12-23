import { ScheduleEndBehavior, ScheduleItem, ScheduleManifest, ScheduleOccurrence } from "../interfaces";

export interface ScheduleSlot {
  key: string;
  occurrence: ScheduleOccurrence | null;
  items: ScheduleItem[];
  behavior: ScheduleEndBehavior;
}

export type ScheduleStep = { index: number } | { hold: true } | { finished: true };
export type RemoteAction = "panel" | "overview" | "playPause" | "pause" | "play" | "next" | "previous" | "seekForward" | "seekBack";

const time = (iso: string) => Date.parse(iso);
const NO_ITEMS: ScheduleItem[] = [];

export class ScheduleClock {
  static isExpired(manifest: ScheduleManifest, now: number): boolean {
    return !!manifest.validUntil && now >= time(manifest.validUntil);
  }

  static activeOccurrence(manifest: ScheduleManifest | null, now: number): ScheduleOccurrence | null {
    if (!manifest || this.isExpired(manifest, now)) return null;
    let active: ScheduleOccurrence | null = null;
    for (const occ of manifest.occurrences || []) {
      if (time(occ.start) <= now && now < time(occ.end) && (!active || time(occ.start) >= time(active.start))) active = occ;
    }
    return active;
  }

  static nextOccurrence(manifest: ScheduleManifest | null, now: number): ScheduleOccurrence | null {
    if (!manifest || this.isExpired(manifest, now)) return null;
    const upcoming = (manifest.occurrences || []).filter(o => time(o.start) > now);
    upcoming.sort((a, b) => time(a.start) - time(b.start));
    return upcoming[0] || null;
  }

  // Nothing to show because the schedule, or what is scheduled now, could not be loaded, rather than because nothing is scheduled.
  static cantConnect(manifest: ScheduleManifest | null, now: number, unreachable: boolean): boolean {
    if (!manifest || this.isExpired(manifest, now)) return unreachable;
    return (manifest.unfilled || []).some(o => time(o.start) <= now && now < time(o.end));
  }

  // "Play once, then hold the last slide" is retired. A saved holdLast row plays as teacher paced.
  static playbackBehavior(behavior: ScheduleEndBehavior): ScheduleEndBehavior {
    return behavior === "holdLast" ? "teacherPaced" : behavior;
  }

  // An occurrence whose endBehavior is "fallback" hands over to the fallback loop once it has played through.
  // stayOn is a teacher paced slot the teacher has not finished; it stays on screen past its end time,
  // even after a refreshed manifest has dropped the ended occurrence.
  static resolve(manifest: ScheduleManifest | null, now: number, finishedKey: string | null = null, stayOn: ScheduleSlot | null = null): ScheduleSlot {
    if (stayOn?.occurrence && this.playbackBehavior(stayOn.behavior) === "teacherPaced" && time(stayOn.occurrence.start) <= now) {
      const fresh = (manifest?.occurrences || []).find(o => o.id + "|" + o.start === stayOn.key);
      return fresh
        ? { key: stayOn.key, occurrence: fresh, items: fresh.items || NO_ITEMS, behavior: this.playbackBehavior(fresh.endBehavior) }
        : { ...stayOn, behavior: this.playbackBehavior(stayOn.behavior) };
    }
    const occ = this.activeOccurrence(manifest, now);
    const key = occ ? occ.id + "|" + occ.start : "fallback";
    if (occ && !(occ.endBehavior === "fallback" && finishedKey === key)) {
      return { key, occurrence: occ, items: occ.items || NO_ITEMS, behavior: this.playbackBehavior(occ.endBehavior) };
    }
    return { key: "fallback", occurrence: null, items: manifest?.fallback || NO_ITEMS, behavior: "loop" };
  }

  static nextStep(index: number, playable: boolean[], behavior: ScheduleEndBehavior): ScheduleStep {
    for (let i = index + 1; i < playable.length; i++) if (playable[i]) return { index: i };
    if (behavior === "loop") {
      for (let i = 0; i <= Math.min(index, playable.length - 1); i++) if (playable[i]) return { index: i };
      return { index: -1 };
    }
    return behavior === "fallback" ? { finished: true } : { hold: true };
  }

  // A teacher paced slot holds the screen until the teacher is on its last item and that item is done.
  static keepsSlot(slot: ScheduleSlot, index: number, playable: boolean[], lastDone: boolean): boolean {
    if (this.playbackBehavior(slot.behavior) !== "teacherPaced" || index < 0) return false;
    const onLast = !playable.slice(index + 1).some(Boolean);
    return !(onLast && lastDone);
  }

  // The slide overview handles its own focus, so the player ignores the remote while it is open.
  // Center pauses like the manual player; Back opens the panel.
  static remoteAction(eventType: string, panelVisible: boolean, overviewVisible = false, eventKeyAction?: number): RemoteAction | null {
    if (eventKeyAction === 0 || overviewVisible) return null;
    if (panelVisible) return "panel";
    switch (eventType) {
      case "up": return "overview";
      case "select":
      case "playPause": return "playPause";
      case "pause": return "pause";
      case "play": return "play";
      case "right": return "next";
      case "left": return "previous";
      case "fastForward": return "seekForward";
      case "rewind": return "seekBack";
      default: return null;
    }
  }

  // A timed slide moves on by itself unless it is paused, teacher paced, or the slide overview is open.
  static autoAdvance(overviewVisible: boolean, paused: boolean, behavior: ScheduleEndBehavior, hasTimedSlide: boolean): boolean {
    return hasTimedSlide && !paused && this.playbackBehavior(behavior) !== "teacherPaced" && !overviewVisible;
  }

  // The player is unmounted under the slide overview, so nothing plays or ends there; closing it restarts the item.
  static showPlayer(hasFile: boolean, overviewVisible: boolean): boolean {
    return hasFile && !overviewVisible;
  }

  // Manual next/previous stays inside the slot; only a looping slot wraps around.
  static skip(index: number, playable: boolean[], direction: 1 | -1, behavior: ScheduleEndBehavior): number {
    const n = playable.length;
    for (let step = 1; step < n; step++) {
      const i = index + direction * step;
      if (i < 0 || i >= n) {
        if (behavior !== "loop") break;
        const wrapped = (i + n) % n;
        if (playable[wrapped]) return wrapped;
      } else if (playable[i]) return i;
    }
    return index;
  }

  // A paired TV that comes back to the foreground returns to its schedule, unless it is pairing or still starting up.
  static returnsToSchedule(scheduled: boolean, currentScreen: string, prevState: string, nextState: string): boolean {
    if (!scheduled || !currentScreen || nextState !== "active" || !/inactive|background/.test(prevState)) return false;
    return ["scheduledPlayer", "schedulePairing", "splash"].indexOf(currentScreen) === -1;
  }

  static jumpTo(slot: ScheduleSlot, index: number): number {
    if (slot.items.length === 0) return -1;
    return Math.min(Math.max(index, 0), slot.items.length - 1);
  }

  // An event the Api could not look up keeps the files this TV already has for it, as long as it still points at the same content.
  static keepUnresolved(next: ScheduleManifest, previous: ScheduleManifest | null): ScheduleManifest {
    if (!(next.occurrences || []).some(o => o.unresolved)) return next;
    const entryId = (o: ScheduleOccurrence) => o.id.replace(/-\d+$/, "");
    const unfilled: ScheduleManifest["unfilled"] = [];
    const occurrences = next.occurrences.flatMap(occ => {
      if (!occ.unresolved) return [occ];
      const kept = (previous?.occurrences || []).find(o => entryId(o) === entryId(occ) && o.items?.length && (!o.source || o.source === occ.source));
      if (kept) return [{ ...occ, title: kept.title || occ.title, items: kept.items }];
      if (occ.items?.length) return [occ];
      unfilled.push({ title: occ.title, start: occ.start, end: occ.end });
      return [];
    });
    return { ...next, occurrences, unfilled };
  }

  // Upcoming events playing an earlier copy, or nothing, because their content could not be looked up.
  static staleTitles(manifest: ScheduleManifest | null, now: number): string[] {
    const stale = [...(manifest?.occurrences || []).filter(o => o.unresolved), ...(manifest?.unfilled || [])].filter(o => time(o.end) > now);
    return [...new Set(stale.map(o => o.title || ""))];
  }

  static readyThrough(manifest: ScheduleManifest | null, isCached: (cacheKey: string) => boolean, now: number): string | null {
    if (!manifest) return null;
    const ready = (items: ScheduleItem[] | null) => (items || []).every(i => isCached(i.cacheKey));
    if (!ready(manifest.fallback)) return null;
    const pending = (manifest.occurrences || []).filter(o => time(o.end) > now).sort((a, b) => time(a.start) - time(b.start));
    const gap = [...pending.filter(o => !ready(o.items)), ...(manifest.unfilled || []).filter(o => time(o.end) > now)].sort((a, b) => time(a.start) - time(b.start))[0];
    if (!gap) return manifest.validUntil;
    return new Date(Math.max(now, time(gap.start))).toISOString();
  }

  // Something is scheduled now or starts within `ms`, counting events whose content could not be looked up yet.
  static busyWithin(manifest: ScheduleManifest, now: number, ms: number): boolean {
    return [...(manifest.occurrences || []), ...(manifest.unfilled || [])].some(o => time(o.start) <= now + ms && time(o.end) > now);
  }
}
