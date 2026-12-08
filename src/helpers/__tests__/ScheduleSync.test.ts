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
