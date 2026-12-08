import { beforeEach, it, mock } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type AnyFn, clearCalls, queueOnce } from "../../__tests__/assertHelpers";

const getProvider = mock.fn<AnyFn>();
const ProviderAuthHelper = { refreshIfNeeded: mock.fn(async () => null) };
mock.module("../../providers", { exports: { getProvider } });
mock.module("../ProviderAuthHelper", { exports: { ProviderAuthHelper } });

const { CachedData } = await import("../CachedData");
const { AnnouncementsHelper } = await import("../AnnouncementsHelper");

const folder = { type: "folder", id: "f1", title: "Announcements", path: "/f1" } as any;
const file = (id: string, extra: object = {}) => ({ type: "file", id, title: id, mediaType: "image", url: `https://a.com/x/${id}.jpg`, ...extra });

beforeEach(async () => {
  clearCalls(getProvider, ProviderAuthHelper);
  await AsyncStorage.clear();
  CachedData.announcements = null;
});

it("loops slides, keeping assigned durations and defaulting the rest to 15s", async () => {
  const browse = mock.fn(async () => [file("a", { seconds: 8 }), file("b"), file("v", { mediaType: "video" }), { type: "folder", id: "sub" }]);
  getProvider.mock.mockImplementation(() => ({ browse }));
  assert.equal(await AnnouncementsHelper.setFolder("p1", folder), true);
  const files = CachedData.announcements!.files;
  assert.deepEqual(files.map(f => f.seconds), [8, 15, undefined]);
  assert.equal(files.every(f => f.loop), true);
  assert.equal((await CachedData.getAsyncStorage("announcements")).files.length, 3);
});

it("keeps the current slides when the folder listing comes back empty", async () => {
  const browse = mock.fn<AnyFn>();
  queueOnce(browse, async () => [file("a")], async () => []);
  getProvider.mock.mockImplementation(() => ({ browse }));
  await AnnouncementsHelper.setFolder("p1", folder);
  assert.equal(await AnnouncementsHelper.sync(), false);
  assert.equal(CachedData.announcements!.files.length, 1);
});
