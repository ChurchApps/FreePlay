import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import analytics from "@react-native-firebase/analytics";

const { Utilities } = await import("../Utilities");
const { CachedData } = await import("../CachedData");
const a = analytics as any;

beforeEach(() => {
  a.logEvent.mock.resetCalls();
  a.setUserProperty.mock.resetCalls();
  (Utilities as any).curriculumLogged.clear();
  CachedData.activeProvider = null;
});

describe("Utilities.trackCurriculum", () => {
  it("logs curriculum_used once per provider per day", async () => {
    await Utilities.trackCurriculum("lessonschurch", "player");
    await Utilities.trackCurriculum("lessonschurch", "schedule");
    await Utilities.trackCurriculum("brite", "schedule");
    assert.equal(a.logEvent.mock.callCount(), 2);
    assert.deepEqual(a.logEvent.mock.calls[0].arguments, ["curriculum_used", { provider_id: "lessonschurch", provider: "lessonschurch", source: "player" }]);
    assert.equal(a.logEvent.mock.calls[1].arguments[1].provider_id, "brite");
  });

  it("does not let the active provider overwrite the curriculum", async () => {
    CachedData.activeProvider = "other";
    await Utilities.trackCurriculum("lessonschurch", "player");
    assert.equal(a.logEvent.mock.calls[0].arguments[1].provider, "lessonschurch");
  });

  it("ignores a missing provider", async () => {
    await Utilities.trackCurriculum(undefined, "player");
    assert.equal(a.logEvent.mock.callCount(), 0);
  });
});

describe("Utilities.setChurch", () => {
  it("sets the church_id user property only when known", async () => {
    await Utilities.setChurch(undefined);
    await Utilities.setChurch("CHU00000001");
    assert.equal(a.setUserProperty.mock.callCount(), 1);
    assert.deepEqual(a.setUserProperty.mock.calls[0].arguments, ["church_id", "CHU00000001"]);
  });
});

describe("Utilities.formatServiceDate", () => {
  it("shows the plan's calendar day in a US time zone", () => {
    const tz = process.env.TZ;
    process.env.TZ = "America/Chicago";
    try {
      assert.equal(Utilities.formatServiceDate("2026-12-13T00:00:00.000Z"), new Date(2026, 11, 13).toLocaleDateString());
      assert.equal(Utilities.formatServiceDate(new Date("2026-12-13T00:00:00.000Z")), new Date(2026, 11, 13).toLocaleDateString());
    } finally {
      process.env.TZ = tz;
    }
  });
});
