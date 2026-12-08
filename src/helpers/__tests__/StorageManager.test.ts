import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import RNFS from "react-native-fs";
import { clearCalls, mocked } from "../../__tests__/assertHelpers";
import { DownloadIndex } from "../DownloadIndex";
import { StorageManager } from "../StorageManager";

const resolveWith = (fn: ReturnType<typeof mocked>, value: unknown) => fn.mock.mockImplementation(async () => value);
const rejectWith = (fn: ReturnType<typeof mocked>, error: Error) => fn.mock.mockImplementation(async () => { throw error; });

const MB = 1024 * 1024;

const entry = (key: string, accessed: number) => ({
  downloadKey: key,
  source: "plan",
  title: key,
  messageFiles: [{ url: `https://a.com/x/y/${key}.mp4` }],
  downloadedAt: accessed,
  lastAccessedAt: accessed
});

beforeEach(async () => {
  clearCalls(RNFS);
  await AsyncStorage.clear();
});

describe("StorageManager.getFreeBytes", () => {
  it("returns free space from the filesystem", async () => {
    resolveWith(mocked(RNFS.getFSInfo), { freeSpace: 42 });
    assert.equal(await StorageManager.getFreeBytes(), 42);
  });

  it("returns Infinity when the filesystem query fails", async () => {
    rejectWith(mocked(RNFS.getFSInfo), new Error("boom"));
    assert.equal(await StorageManager.getFreeBytes(), Number.POSITIVE_INFINITY);
  });
});

describe("StorageManager.touchEntry", () => {
  it("updates lastAccessedAt for the matching entry", async () => {
    await DownloadIndex.addEntry(entry("a", 1) as any);
    const before = Date.now();
    await StorageManager.touchEntry("a");
    const all = await DownloadIndex.getAll();
    assert.ok(all[0].lastAccessedAt >= before);
  });

  it("is a no-op for unknown keys", async () => {
    await StorageManager.touchEntry("missing");
    assert.deepEqual(await DownloadIndex.getAll(), []);
  });
});

describe("StorageManager.ensureFreeSpace", () => {
  it("does nothing when free space is above the threshold", async () => {
    resolveWith(mocked(RNFS.getFSInfo), { freeSpace: 600 * MB });
    await DownloadIndex.addEntry(entry("a", 1) as any);
    await StorageManager.ensureFreeSpace();
    assert.equal((await DownloadIndex.getAll()).length, 1);
    assert.equal(mocked(RNFS.unlink).mock.callCount(), 0);
  });

  it("evicts least-recently-used entries first and stops at the target", async () => {
    await DownloadIndex.addEntry(entry("newest", 3000) as any);
    await DownloadIndex.addEntry(entry("oldest", 1000) as any);
    await DownloadIndex.addEntry(entry("middle", 2000) as any);
    resolveWith(mocked(RNFS.getFSInfo), { freeSpace: 100 * MB });
    resolveWith(mocked(RNFS.stat), { size: 1000 * MB });
    await StorageManager.ensureFreeSpace();
    // 100MB + 1000MB reclaimed >= 1024MB target after evicting just the oldest
    const remaining = (await DownloadIndex.getAll()).map(e => e.downloadKey).sort();
    assert.deepEqual(remaining, ["middle", "newest"]);
  });

  it("keeps evicting until the target is met", async () => {
    await DownloadIndex.addEntry(entry("a", 1000) as any);
    await DownloadIndex.addEntry(entry("b", 2000) as any);
    await DownloadIndex.addEntry(entry("c", 3000) as any);
    resolveWith(mocked(RNFS.getFSInfo), { freeSpace: 100 * MB });
    resolveWith(mocked(RNFS.stat), { size: 500 * MB });
    await StorageManager.ensureFreeSpace();
    // needs 1024MB: 100 + 500 + 500 = 1100 after two evictions
    assert.deepEqual((await DownloadIndex.getAll()).map(e => e.downloadKey), ["c"]);
  });

  it("never evicts protected entries", async () => {
    await DownloadIndex.addEntry(entry("keep", 1000) as any);
    await DownloadIndex.addEntry(entry("evict", 2000) as any);
    resolveWith(mocked(RNFS.getFSInfo), { freeSpace: 100 * MB });
    resolveWith(mocked(RNFS.stat), { size: 2000 * MB });
    await StorageManager.ensureFreeSpace(["keep"]);
    assert.deepEqual((await DownloadIndex.getAll()).map(e => e.downloadKey), ["keep"]);
  });

  it("survives having no evictable entries", async () => {
    resolveWith(mocked(RNFS.getFSInfo), { freeSpace: 100 * MB });
    assert.equal(await StorageManager.ensureFreeSpace(), undefined);
  });
});
