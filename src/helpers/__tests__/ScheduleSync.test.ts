import { beforeEach, it, mock } from "node:test";
import assert from "node:assert/strict";
import RNFS from "react-native-fs";
import { type AnyFn, assertCalledWithMatching, clearCalls, mocked } from "../../__tests__/assertHelpers";

const ApiHelper = { getAnonymous: mock.fn<AnyFn>(), post: mock.fn(async () => ({})) };
const DeviceHelper = { getDeviceId: mock.fn(async () => "dev1"), getSecret: mock.fn(async () => "secret") };
const getProvider = mock.fn<AnyFn>();
mock.module("../ApiHelper", { exports: { ApiHelper } });
mock.module("../DeviceHelper", { exports: { DeviceHelper } });
mock.module("../../providers", { exports: { getProvider } });

const { CachedData } = await import("../CachedData");
const { ScheduleClock } = await import("../ScheduleClock");
const { ScheduleSync } = await import("../ScheduleSync");

const slide = { cacheKey: "kids-04", title: "04-kids-church.png", mediaType: "image", seconds: 8, loopVideo: false, url: "https://dl.example.com/04.png", headers: { Authorization: "Bearer t" }, resolve: "url" } as any;
const manifest = { timeZone: "America/Chicago", screenGroupName: "Kids", generatedAt: "", rev: "r1", validUntil: "", fallbackTitle: "Loop", fallback: [slide], occurrences: [] } as any;

beforeEach(async () => {
  clearCalls(ApiHelper, DeviceHelper, getProvider, RNFS);
  (RNFS as any).moveFile = mock.fn(async () => {});
  (RNFS as any).readDir = mock.fn(async () => []);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);
  mocked(RNFS.exists).mock.mockImplementation(async () => true);
  await ScheduleSync.setPaired("G");
  await CachedData.setAsyncStorage("scheduleManifest", manifest);
  await ScheduleSync.load();
});

// Issue #1297: a cached file that fails to play must not be picked again, and must be downloaded again.
it("takes a file that failed to play out of rotation and downloads it again", async () => {
  assert.equal(ScheduleSync.isCached("kids-04"), true);
  const retry = ScheduleSync.markBroken(slide);
  assert.deepEqual(ScheduleClock.nextStep(0, [ScheduleSync.isCached("kids-04")], "loop"), { index: -1 });
  await retry;
  assertCalledWithMatching(mocked(RNFS.downloadFile), { fromUrl: slide.url });
  assert.equal(ScheduleSync.isCached("kids-04"), true);
});

it("refreshes validUntil even when manifest rev is unchanged and posts usedBytes + recent", async () => {
  const refreshed = { ...manifest, validUntil: "2026-12-20T00:00:00Z" };
  ApiHelper.getAnonymous.mock.mockImplementation(async () => refreshed);
  (RNFS as any).readDir = mock.fn(async () => [{ name: "kids-04.png", size: 2048 }]);
  await ScheduleSync.sync();
  assert.equal(ScheduleSync.manifest?.validUntil, "2026-12-20T00:00:00Z");
  const statusBody = ApiHelper.post.mock.calls.at(-1)?.arguments[1] as any;
  assert.equal(statusBody.usedBytes, 2048);
  assert.ok(Array.isArray(statusBody.recent));
});

it("leaves schedule cleanly without unpairing when admin switches device to manual mode", async () => {
  CachedData.connectedProviders = [];
  ApiHelper.getAnonymous.mock.mockImplementation(async (path: string) => {
    if (path.startsWith("/screens/manifest/")) throw new Error("404");
    if (path.startsWith("/devices/status/")) return { paired: true, contentType: "b1church", contentId: "" };
    return null;
  });
  await ScheduleSync.sync();
  assert.equal(ScheduleSync.isScheduled(), false);
  assert.deepEqual(ScheduleSync.switchTarget, { page: "providers" });
});
