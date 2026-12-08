import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import RNFS from "react-native-fs";
import { clearCalls, mocked, queueOnce } from "../../__tests__/assertHelpers";
import { DownloadIndex } from "../DownloadIndex";

const resolveWith = (fn: ReturnType<typeof mocked>, value: unknown) => fn.mock.mockImplementation(async () => value);

const entry = (key: string, over: any = {}) => ({
  downloadKey: key,
  source: "plan",
  title: key,
  messageFiles: [{ url: `https://a.com/x/y/${key}.mp4` }],
  downloadedAt: 1000,
  ...over
});

beforeEach(async () => {
  clearCalls(RNFS);
  await AsyncStorage.clear();
});

describe("DownloadIndex.generateKey", () => {
  it("joins source and non-empty ids", () => {
    assert.equal(DownloadIndex.generateKey("plan", { planId: "p1", contentPath: "c1" }), "plan:p1:c1");
  });

  it("filters out empty id values", () => {
    assert.equal(DownloadIndex.generateKey("lesson", { a: "", b: "x" }), "lesson:x");
  });
});

describe("DownloadIndex entries", () => {
  it("getAll returns [] when index missing or not an array", async () => {
    assert.deepEqual(await DownloadIndex.getAll(), []);
    await AsyncStorage.setItem("downloadIndex", JSON.stringify({ nope: true }));
    assert.deepEqual(await DownloadIndex.getAll(), []);
  });

  it("addEntry prepends new entries and stamps lastAccessedAt", async () => {
    await DownloadIndex.addEntry(entry("a") as any);
    await DownloadIndex.addEntry(entry("b") as any);
    const all = await DownloadIndex.getAll();
    assert.deepEqual(all.map(e => e.downloadKey), ["b", "a"]);
    assert.equal(all[0].lastAccessedAt, 1000);
  });

  it("addEntry replaces an existing entry with the same key", async () => {
    await DownloadIndex.addEntry(entry("a") as any);
    await DownloadIndex.addEntry(entry("a", { title: "updated" }) as any);
    const all = await DownloadIndex.getAll();
    assert.equal(all.length, 1);
    assert.equal(all[0].title, "updated");
  });

  it("removeEntry removes only the matching key", async () => {
    await DownloadIndex.addEntry(entry("a") as any);
    await DownloadIndex.addEntry(entry("b") as any);
    await DownloadIndex.removeEntry("a");
    assert.deepEqual((await DownloadIndex.getAll()).map(e => e.downloadKey), ["b"]);
  });
});

describe("DownloadIndex.verifyFiles / getVerifiedEntries", () => {
  it("verifyFiles is true when files exist, ignoring empty urls", async () => {
    resolveWith(mocked(RNFS.exists), true);
    const e = entry("a", { messageFiles: [{ url: "" }, { url: "https://a.com/x/y/a.mp4" }] });
    assert.equal(await DownloadIndex.verifyFiles(e as any), true);
  });

  it("getVerifiedEntries prunes entries with missing files when asked", async () => {
    await DownloadIndex.addEntry(entry("good") as any);
    await DownloadIndex.addEntry(entry("bad") as any);
    mocked(RNFS.exists).mock.mockImplementation(async (p: string) => p.includes("good"));
    const verified = await DownloadIndex.getVerifiedEntries(true);
    assert.deepEqual(verified.map(e => e.downloadKey), ["good"]);
    assert.deepEqual((await DownloadIndex.getAll()).map(e => e.downloadKey), ["good"]);
  });

  it("getVerifiedEntries without prune keeps the index intact", async () => {
    await DownloadIndex.addEntry(entry("bad") as any);
    resolveWith(mocked(RNFS.exists), false);
    assert.deepEqual(await DownloadIndex.getVerifiedEntries(), []);
    assert.equal((await DownloadIndex.getAll()).length, 1);
  });
});

describe("DownloadIndex.deleteFiles", () => {
  it("unlinks files and totals reclaimed bytes, ignoring missing files", async () => {
    queueOnce(mocked(RNFS.stat), async () => ({ size: 100 }), async () => { throw new Error("gone"); });
    const e = entry("a", { messageFiles: [{ url: "https://a.com/x/y/1.mp4" }, { url: "https://a.com/x/y/2.mp4" }] });
    assert.equal(await DownloadIndex.deleteFiles(e as any), 100);
    assert.equal(mocked(RNFS.unlink).mock.callCount(), 1);
  });
});
