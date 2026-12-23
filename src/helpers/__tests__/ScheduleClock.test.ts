import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { ScheduleClock } from "../ScheduleClock";
import type { ScheduleManifest, ScheduleOccurrence } from "../../interfaces";

const item = (cacheKey: string) => ({ cacheKey, title: cacheKey, mediaType: "image" as const, seconds: 10, loopVideo: false, resolve: "url" as const });
const at = (hhmm: string) => Date.parse(`2026-10-18T${hhmm}:00Z`);
const occ = (id: string, start: string, end: string, endBehavior: ScheduleOccurrence["endBehavior"] = "loop"): ScheduleOccurrence => (
  { id, start: `2026-10-18T${start}:00Z`, end: `2026-10-18T${end}:00Z`, endBehavior, items: [item(id + "-a"), item(id + "-b")] }
);

const manifest: ScheduleManifest = {
  timeZone: "America/Chicago",
  generatedAt: "2026-10-18T00:00:00Z",
  rev: 1,
  validUntil: "2026-10-25T00:00:00Z",
  fallback: [item("fb")],
  occurrences: [occ("service", "09:00", "10:00"), occ("countdown", "08:45", "09:00", "fallback"), occ("late", "09:30", "09:45", "holdLast")]
};

describe("ScheduleClock.resolve", () => {
  it("plays the fallback loop when nothing is scheduled", () => {
    const slot = ScheduleClock.resolve(manifest, at("08:00"));
    assert.equal(slot.key, "fallback");
    assert.deepEqual(slot.items.map(i => i.cacheKey), ["fb"]);
  });

  it("treats start as inclusive and end as exclusive", () => {
    assert.equal(ScheduleClock.resolve(manifest, at("08:45")).occurrence?.id, "countdown");
    assert.equal(ScheduleClock.resolve(manifest, at("09:00")).occurrence?.id, "service");
    assert.equal(ScheduleClock.resolve(manifest, at("10:00")).key, "fallback");
  });

  it("lets the latest start win on overlap", () => {
    assert.equal(ScheduleClock.resolve(manifest, at("09:35")).occurrence?.id, "late");
    assert.equal(ScheduleClock.resolve(manifest, at("09:50")).occurrence?.id, "service");
  });

  it("switches a finished fallback-behaviour occurrence to the fallback loop", () => {
    const finished = ScheduleClock.resolve(manifest, at("08:50")).key;
    assert.equal(ScheduleClock.resolve(manifest, at("08:50"), finished).key, "fallback");
    assert.equal(ScheduleClock.resolve(manifest, at("09:10"), finished).occurrence?.id, "service");
  });

  it("uses only the fallback once the manifest is past validUntil", () => {
    assert.equal(ScheduleClock.resolve({ ...manifest, validUntil: "2026-10-18T09:15:00Z" }, at("09:20")).key, "fallback");
  });

  it("finds the next occurrence", () => {
    assert.equal(ScheduleClock.nextOccurrence(manifest, at("08:50"))?.id, "service");
  });
});

describe("ScheduleClock.nextStep", () => {
  it("skips files that are not cached", () => {
    assert.deepEqual(ScheduleClock.nextStep(0, [true, false, true], "loop"), { index: 2 });
  });

  it("loops back to the first playable file", () => {
    assert.deepEqual(ScheduleClock.nextStep(2, [false, true, true], "loop"), { index: 1 });
    assert.deepEqual(ScheduleClock.nextStep(0, [true], "loop"), { index: 0 });
    assert.deepEqual(ScheduleClock.nextStep(-1, [false, false], "loop"), { index: -1 });
  });

  it("holds the last file or finishes at the end of a play-once list", () => {
    assert.deepEqual(ScheduleClock.nextStep(1, [true, true], "holdLast"), { hold: true });
    assert.deepEqual(ScheduleClock.nextStep(1, [true, true], "fallback"), { finished: true });
  });
});

describe("ScheduleClock.readyThrough", () => {
  it("reports the start of the first occurrence with missing files", () => {
    const cached = (key: string) => !key.startsWith("late");
    assert.equal(ScheduleClock.readyThrough(manifest, cached, at("08:00")), "2026-10-18T09:30:00.000Z");
    assert.equal(ScheduleClock.readyThrough(manifest, key => key !== "fb", at("08:00")), null);
    assert.equal(ScheduleClock.readyThrough(manifest, () => true, at("08:00")), manifest.validUntil);
  });
});

describe("ScheduleClock teacher paced", () => {
  const paced = { ...manifest, occurrences: [occ("lesson", "09:00", "10:00", "teacherPaced"), occ("music", "10:00", "11:00")] };
  const lessonKey = "lesson|2026-10-18T09:00:00Z";

  it("holds the last item instead of looping or finishing", () => {
    assert.deepEqual(ScheduleClock.nextStep(0, [true, true], "teacherPaced"), { index: 1 });
    assert.deepEqual(ScheduleClock.nextStep(1, [true, true], "teacherPaced"), { hold: true });
  });

  const lesson = ScheduleClock.resolve(paced, at("09:10"));

  it("keeps a teacher paced lesson on screen past its end time until the teacher lets it go", () => {
    assert.equal(lesson.key, lessonKey);
    assert.equal(ScheduleClock.resolve(paced, at("10:15")).occurrence?.id, "music");
    assert.equal(ScheduleClock.resolve(paced, at("10:15"), null, lesson).key, lessonKey);
    assert.equal(ScheduleClock.resolve(paced, at("12:00"), null, lesson).behavior, "teacherPaced");
  });

  it("keeps the lesson after a refreshed manifest drops the ended occurrence", () => {
    const refreshed = { ...paced, occurrences: [paced.occurrences[1]] };
    const kept = ScheduleClock.resolve(refreshed, at("10:15"), null, lesson);
    assert.equal(kept.key, lessonKey);
    assert.deepEqual(kept.items.map(i => i.cacheKey), ["lesson-a", "lesson-b"]);
  });

  it("only stays on slots that are teacher paced and have started", () => {
    const service = ScheduleClock.resolve(manifest, at("09:10"));
    assert.equal(ScheduleClock.resolve(manifest, at("10:15"), null, service).key, "fallback");
    assert.equal(ScheduleClock.resolve(paced, at("08:30"), null, lesson).key, "fallback");
  });

  it("plays a schedule saved as hold last the same way as teacher paced", () => {
    const saved = { ...manifest, occurrences: [occ("lesson", "09:00", "10:00", "holdLast"), occ("music", "10:00", "11:00")] };
    const lesson = ScheduleClock.resolve(saved, at("09:10"));
    assert.equal(lesson.behavior, "teacherPaced");
    assert.equal(ScheduleClock.keepsSlot(lesson, 0, [true, true], false), true);
    assert.equal(ScheduleClock.resolve(saved, at("10:15")).occurrence?.id, "music");
    const kept = ScheduleClock.resolve(saved, at("10:15"), null, lesson);
    assert.equal(kept.key, lessonKey);
    assert.equal(kept.behavior, "teacherPaced");
    assert.equal(ScheduleClock.autoAdvance(false, false, lesson.behavior, true), false);
  });

  it("lets the slot go only once the teacher is on the last item and it is done", () => {
    const slot = ScheduleClock.resolve(paced, at("09:10"));
    assert.equal(ScheduleClock.keepsSlot(slot, 0, [true, true], false), true);
    assert.equal(ScheduleClock.keepsSlot(slot, 1, [true, true], false), true);
    assert.equal(ScheduleClock.keepsSlot(slot, 1, [true, true], true), false);
    assert.equal(ScheduleClock.keepsSlot(slot, 0, [true, false], true), false);
    assert.equal(ScheduleClock.keepsSlot(ScheduleClock.resolve(paced, at("10:10")), 0, [true, true], false), false);
  });
});

describe("ScheduleClock remote control", () => {
  it("maps the remote the same way the manual player does, with select pausing and up opening the slide overview", () => {
    assert.equal(ScheduleClock.remoteAction("playPause", false), "playPause");
    assert.equal(ScheduleClock.remoteAction("pause", false), "pause");
    assert.equal(ScheduleClock.remoteAction("play", false), "play");
    assert.equal(ScheduleClock.remoteAction("pause", false, false, 0), null);
    assert.equal(ScheduleClock.remoteAction("playPause", false, false, 1), "playPause");
    assert.equal(ScheduleClock.remoteAction("right", false), "next");
    assert.equal(ScheduleClock.remoteAction("left", false), "previous");
    assert.equal(ScheduleClock.remoteAction("select", false), "playPause");
    assert.equal(ScheduleClock.remoteAction("select", false, false, 0), null);
    assert.equal(ScheduleClock.remoteAction("up", false), "overview");
    assert.equal(ScheduleClock.remoteAction("down", false), null);
  });

  it("maps fast forward and rewind to a seek within the video", () => {
    assert.equal(ScheduleClock.remoteAction("fastForward", false), "seekForward");
    assert.equal(ScheduleClock.remoteAction("rewind", false), "seekBack");
    assert.equal(ScheduleClock.remoteAction("fastForward", true), "panel");
  });

  it("leaves the remote to the panel while it is open", () => {
    assert.equal(ScheduleClock.remoteAction("right", true), "panel");
    assert.equal(ScheduleClock.remoteAction("playPause", true), "panel");
    assert.equal(ScheduleClock.remoteAction("select", true), "panel");
  });

  it("leaves the remote to the slide overview while it is open", () => {
    assert.equal(ScheduleClock.remoteAction("up", false, true), null);
    assert.equal(ScheduleClock.remoteAction("select", false, true), null);
    assert.equal(ScheduleClock.remoteAction("right", false, true), null);
    assert.equal(ScheduleClock.remoteAction("playPause", false, true), null);
    assert.equal(ScheduleClock.remoteAction("fastForward", false, true), null);
    assert.equal(ScheduleClock.remoteAction("rewind", false, true), null);
  });

  it("jumps to the chosen slide, clamped to the slot", () => {
    const slot = ScheduleClock.resolve(manifest, at("09:15"));
    assert.equal(ScheduleClock.jumpTo(slot, 1), 1);
    assert.equal(ScheduleClock.jumpTo(slot, 5), 1);
    assert.equal(ScheduleClock.jumpTo(slot, -2), 0);
    assert.equal(ScheduleClock.jumpTo({ ...slot, items: [] }, 3), -1);
  });

  it("steps to the next or previous playable item inside the slot", () => {
    assert.equal(ScheduleClock.skip(0, [true, false, true], 1, "teacherPaced"), 2);
    assert.equal(ScheduleClock.skip(2, [true, false, true], -1, "teacherPaced"), 0);
    assert.equal(ScheduleClock.skip(2, [true, false, true], 1, "teacherPaced"), 2);
    assert.equal(ScheduleClock.skip(0, [true, true], -1, "holdLast"), 0);
    assert.equal(ScheduleClock.skip(1, [true, true], 1, "loop"), 0);
    assert.equal(ScheduleClock.skip(0, [true, true], -1, "loop"), 1);
  });
});

describe("ScheduleClock.autoAdvance", () => {
  it("moves a timed slide on only when it is playing, not teacher paced, and the overview is closed", () => {
    assert.equal(ScheduleClock.autoAdvance(false, false, "loop", true), true);
    assert.equal(ScheduleClock.autoAdvance(false, false, "holdLast", true), false);
    assert.equal(ScheduleClock.autoAdvance(false, false, "fallback", true), true);
    assert.equal(ScheduleClock.autoAdvance(true, false, "loop", true), false);
    assert.equal(ScheduleClock.autoAdvance(false, true, "loop", true), false);
    assert.equal(ScheduleClock.autoAdvance(false, false, "teacherPaced", true), false);
    assert.equal(ScheduleClock.autoAdvance(false, false, "loop", false), false);
    assert.equal(ScheduleClock.autoAdvance(true, true, "teacherPaced", false), false);
  });
});

describe("ScheduleClock.showPlayer", () => {
  it("unmounts the player while the slide overview is open", () => {
    assert.equal(ScheduleClock.showPlayer(true, true), false);
    assert.equal(ScheduleClock.showPlayer(true, false), true);
    assert.equal(ScheduleClock.showPlayer(false, false), false);
    assert.equal(ScheduleClock.showPlayer(false, true), false);
  });
});

describe("ScheduleClock.returnsToSchedule", () => {
  it("sends a paired TV that comes back to the foreground to its schedule", () => {
    assert.equal(ScheduleClock.returnsToSchedule(true, "contentBrowser", "background", "active"), true);
    assert.equal(ScheduleClock.returnsToSchedule(true, "player", "inactive", "active"), true);
  });

  it("leaves the screen alone when unpaired, pairing, already scheduled, or not resuming", () => {
    assert.equal(ScheduleClock.returnsToSchedule(false, "contentBrowser", "background", "active"), false);
    assert.equal(ScheduleClock.returnsToSchedule(true, "scheduledPlayer", "background", "active"), false);
    assert.equal(ScheduleClock.returnsToSchedule(true, "schedulePairing", "background", "active"), false);
    assert.equal(ScheduleClock.returnsToSchedule(true, "splash", "background", "active"), false);
    assert.equal(ScheduleClock.returnsToSchedule(true, "", "background", "active"), false);
    assert.equal(ScheduleClock.returnsToSchedule(true, "contentBrowser", "active", "background"), false);
  });
});

describe("ScheduleClock.cantConnect", () => {
  it("is true when the schedule itself never loaded or ran out while offline", () => {
    assert.equal(ScheduleClock.cantConnect(null, at("09:00"), true), true);
    assert.equal(ScheduleClock.cantConnect({ ...manifest, validUntil: "2026-10-18T08:00:00Z" }, at("09:00"), true), true);
    assert.equal(ScheduleClock.cantConnect(null, at("09:00"), false), false);
  });

  it("is true while an event whose content could not be looked up is on", () => {
    const outage = { ...manifest, occurrences: [], unfilled: [{ title: "Kids", start: "2026-10-18T09:00:00Z", end: "2026-10-18T10:00:00Z" }] };
    assert.equal(ScheduleClock.cantConnect(outage, at("09:30"), false), true);
    assert.equal(ScheduleClock.cantConnect(outage, at("10:00"), false), false);
  });

  it("is false when a loaded schedule simply has nothing on", () => {
    assert.equal(ScheduleClock.cantConnect(manifest, at("12:00"), true), false);
  });
});
