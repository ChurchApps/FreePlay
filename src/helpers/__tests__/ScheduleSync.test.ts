import { beforeEach, describe, it, mock } from "node:test";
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

it("heartbeat skips manifest fetch when configHash is unchanged and within 4 hours", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));
  ScheduleSync.nowPlaying = null;
  await ScheduleSync.sync();
  clearCalls(ApiHelper);
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));

  await ScheduleSync.heartbeat();
  assert.equal(ApiHelper.post.mock.callCount(), 1);
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 0);
  const statusBody = ApiHelper.post.mock.calls[0]?.arguments[1] as any;
  assert.equal(statusBody.idle, true);
});

it("heartbeat triggers manifest sync immediately when configHash or screen group changes", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));
  await ScheduleSync.sync();
  clearCalls(ApiHelper);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G2", configHash: "hash2" }));

  await ScheduleSync.heartbeat();
  assert.equal(ScheduleSync.screenGroupId, "G2");
  assert.equal(ScheduleSync.lastConfigHash, "hash2");
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 1);
  assert.equal(ApiHelper.getAnonymous.mock.calls[0]?.arguments[0], "/screens/manifest/dev1?unresolved=1");
});

it("heartbeat triggers manifest sync after 4-hour refresh window even when configHash matches", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));
  await ScheduleSync.sync();
  ScheduleSync.lastManifestSync = Date.now() - ScheduleSync.MANIFEST_SYNC_MS - 1000;
  clearCalls(ApiHelper);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));

  await ScheduleSync.heartbeat();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 1);
});

it("heartbeat triggers manifest sync when files are missing", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));
  await ScheduleSync.sync();
  ScheduleSync.missing = ["04-kids-church.png"];
  clearCalls(ApiHelper);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));

  await ScheduleSync.heartbeat();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 1);
});

it("heartbeat leaves schedule cleanly when admin switches device to manual mode", async () => {
  CachedData.connectedProviders = [];
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "b1church", contentId: "", configHash: null }));
  ApiHelper.getAnonymous.mock.mockImplementation(async (path: string) => {
    if (path.startsWith("/devices/status/")) return { paired: true, contentType: "b1church", contentId: "" };
    return null;
  });

  await ScheduleSync.heartbeat();
  assert.equal(ScheduleSync.isScheduled(), false);
  assert.deepEqual(ScheduleSync.switchTarget, { page: "providers" });
});

it("heartbeat unpairs cleanly when status returns 401 and device is unpaired", async () => {
  ApiHelper.post.mock.mockImplementation(async () => { throw new Error("401"); });
  ApiHelper.getAnonymous.mock.mockImplementation(async (path: string) => {
    if (path.startsWith("/devices/status/")) return { paired: false };
    return null;
  });

  await ScheduleSync.heartbeat();
  assert.equal(ScheduleSync.isScheduled(), false);
  assert.equal(ScheduleSync.switchTarget, null);
});

it("heartbeat falls back to full sync against an older Api that omits configHash", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({}));
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);

  await ScheduleSync.heartbeat();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 1);
});

it("heartbeat triggers manifest sync after 15 minutes when actively playing a providerFolder group, but waits 4 hours when idle", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1", hasProviderFolder: true }));
  await ScheduleSync.sync();

  // Idle (nothing playing, no upcoming occurrence): 20 min elapsed should NOT re-fetch manifest.
  ScheduleSync.nowPlaying = null;
  ScheduleSync.lastManifestSync = Date.now() - ScheduleSync.PROVIDER_FOLDER_SYNC_MS - 5 * 60 * 1000;
  clearCalls(ApiHelper);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1", hasProviderFolder: true }));
  await ScheduleSync.heartbeat();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 0);

  // Actively playing with hasProviderFolder: 20 min elapsed SHOULD re-fetch manifest.
  ScheduleSync.nowPlaying = { occurrenceId: null, cacheKey: "kids-04", title: "04-kids-church.png" };
  clearCalls(ApiHelper);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1", hasProviderFolder: true }));
  await ScheduleSync.heartbeat();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 1);
  ScheduleSync.nowPlaying = null;
});

it("syncOnWake throttles within cooldown and syncs once cooldown has passed", async () => {
  ApiHelper.post.mock.mockImplementation(async () => ({ contentType: "freeplayScreen", contentId: "G", configHash: "hash1" }));
  await ScheduleSync.sync();
  clearCalls(ApiHelper);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => manifest);

  await ScheduleSync.syncOnWake();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 0);

  ScheduleSync.lastManifestSync = Date.now() - ScheduleSync.WAKE_SYNC_COOLDOWN_MS - 1000;
  await ScheduleSync.syncOnWake();
  assert.equal(ApiHelper.getAnonymous.mock.callCount(), 1);
});

const lobby = { cacheKey: "lobby-01", title: "Lobby slide", mediaType: "image", seconds: 8, loopVideo: false, url: "https://dl.example.com/l.png", resolve: "url" } as any;
const inHours = (h: number) => new Date(Date.now() + h * 3600000).toISOString();
const sunday = (more: object) => ({ id: "A-1", title: "Lobby", start: inHours(24), end: inHours(26), endBehavior: "loop", source: "folder:1", items: [lobby], ...more });
const lastStatus = () => (ApiHelper.post.mock.calls.at(-1) as any).arguments[1];

it("keeps the files and the event when the provider can't be reached, and says so", async () => {
  const validUntil = inHours(160);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => ({ ...manifest, rev: "r2", validUntil, occurrences: [sunday({})] }));
  await ScheduleSync.sync();
  assert.deepEqual(lastStatus().stale, []);

  ApiHelper.getAnonymous.mock.mockImplementation(async () => ({ ...manifest, rev: "r3", validUntil, occurrences: [sunday({ id: "A-2", items: [], unresolved: true })] }));
  await ScheduleSync.sync();
  assert.deepEqual(ScheduleSync.manifest?.occurrences[0].items, [lobby]);
  assert.equal(ScheduleSync.isCached("lobby-01"), true);
  assert.deepEqual(lastStatus().stale, ["Lobby"]);
  assert.equal(lastStatus().readyThrough, validUntil);
});

it("still drops an event the church removed", async () => {
  ApiHelper.getAnonymous.mock.mockImplementation(async () => ({ ...manifest, rev: "r2", occurrences: [sunday({})] }));
  await ScheduleSync.sync();
  ApiHelper.getAnonymous.mock.mockImplementation(async () => ({ ...manifest, rev: "r3" }));
  await ScheduleSync.sync();
  assert.equal(ScheduleSync.isCached("lobby-01"), false);
});

it("is only ready up to an event it has no earlier copy of", async () => {
  const start = inHours(24);
  ApiHelper.getAnonymous.mock.mockImplementation(async () => ({ ...manifest, rev: "r4", validUntil: inHours(160), occurrences: [sunday({ start, items: [], unresolved: true })] }));
  await ScheduleSync.sync();
  assert.deepEqual(ScheduleSync.manifest?.occurrences, []);
  assert.equal(lastStatus().readyThrough, start);
  assert.deepEqual(lastStatus().stale, ["Lobby"]);
});

describe("a file replaced under the same address", () => {
  const withVersion = (version: string) => ({ ...slide, headers: undefined, version });
  const serve = (version: string) => ApiHelper.getAnonymous.mock.mockImplementation(async () => ({ ...manifest, rev: "v" + version, fallback: [withVersion(version)] }));

  it("is downloaded next to the old copy, which plays until the new one is complete", async () => {
    serve("1");
    await ScheduleSync.sync();
    // Already on disk from before versions existed: nothing to download.
    assert.equal(mocked(RNFS.downloadFile).mock.callCount(), 0);
    const old = ScheduleSync.localPath(slide);

    serve("2");
    mocked(RNFS.downloadFile).mock.mockImplementationOnce(() => ({ jobId: 1, promise: Promise.resolve({ jobId: 1, statusCode: 500, bytesWritten: 0 }) }));
    await ScheduleSync.sync();
    assert.equal(ScheduleSync.localPath(slide), old);
    assert.equal(ScheduleSync.isCached("kids-04"), true);
    assert.deepEqual(ScheduleSync.missing, ["04-kids-church.png"]);

    ScheduleSync.playingPath = old;
    (RNFS as any).readDir = mock.fn(async () => [{ name: "kids-04.png", path: old, size: 1 }]);
    await ScheduleSync.sync();
    assert.match(ScheduleSync.localPath(slide), /kids-04-v2\.png$/);
    assert.deepEqual(ScheduleSync.missing, []);
    assert.ok(!mocked(RNFS.unlink).mock.calls.some(c => c.arguments[0] === old), "the copy on screen stays");

    ScheduleSync.playingPath = null;
    await ScheduleSync.sync();
    assert.ok(mocked(RNFS.unlink).mock.calls.some(c => c.arguments[0] === old));
  });
});
