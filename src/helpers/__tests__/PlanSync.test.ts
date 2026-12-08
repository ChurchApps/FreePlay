import { beforeEach, it, mock } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type AnyFn, assertCalledWith, clearCalls, queueOnce } from "../../__tests__/assertHelpers";

const getProvider = mock.fn<AnyFn>();
const ProviderAuthHelper = { refreshIfNeeded: mock.fn(async () => null) };
mock.module("../../providers", { exports: { getProvider } });
mock.module("../ProviderAuthHelper", { exports: { ProviderAuthHelper } });

const { CachedData } = await import("../CachedData");
const { DownloadIndex } = await import("../DownloadIndex");
const { PlanSync } = await import("../PlanSync");

const plan = (id: string, urls: string[]) => ({ id, title: "Plan " + id, files: urls.map(url => ({ url })) });

beforeEach(async () => {
  clearCalls(getProvider, ProviderAuthHelper);
  await AsyncStorage.clear();
  CachedData.providerId = null;
  CachedData.currentPlan = null;
  CachedData.currentScreen = "";
  CachedData.messageFiles = [];
});

it("does nothing without a paired provider", async () => {
  await PlanSync.syncCurrentPlan();
  assert.equal(getProvider.mock.callCount(), 0);
});

it("defers to PlanDownloadScreen when it is active", async () => {
  CachedData.providerId = "p1";
  CachedData.currentScreen = "planDownload";
  await PlanSync.syncCurrentPlan();
  assert.equal(getProvider.mock.callCount(), 0);
});

it("does nothing when provider has no current plan", async () => {
  CachedData.providerId = "p1";
  getProvider.mock.mockImplementation(() => ({ getCurrentPlan: mock.fn(async () => null) }));
  await PlanSync.syncCurrentPlan();
  assert.equal(CachedData.currentPlan, null);
});

it("persists and indexes a new plan", async () => {
  CachedData.providerId = "p1";
  const newPlan = plan("plan1", ["https://a.com/x/y/f1.mp4"]);
  getProvider.mock.mockImplementation(() => ({ getCurrentPlan: mock.fn(async () => newPlan) }));
  await PlanSync.syncCurrentPlan();
  assert.deepEqual(CachedData.currentPlan, newPlan);
  assert.deepEqual(await CachedData.getAsyncStorage("currentPlan"), newPlan);
  assert.deepEqual(await CachedData.getAsyncStorage("messageFiles"), newPlan.files);
  const entries = await DownloadIndex.getAll();
  assert.equal(entries.length, 1);
  assert.equal(entries[0].downloadKey, "plan:plan1:plan1");
  assertCalledWith(ProviderAuthHelper.refreshIfNeeded, "p1");
});

it("skips persisting when the plan is unchanged", async () => {
  CachedData.providerId = "p1";
  CachedData.currentPlan = plan("plan1", ["https://a.com/x/y/f1.mp4"]) as any;
  getProvider.mock.mockImplementation(() => ({ getCurrentPlan: mock.fn(async () => plan("plan1", ["https://a.com/x/y/f1.mp4"])) }));
  const spy = mock.method(CachedData, "setAsyncStorage");
  await PlanSync.syncCurrentPlan();
  assert.equal(spy.mock.callCount(), 0);
  spy.mock.restore();
});

it("re-downloads when a file URL changes on the same plan", async () => {
  CachedData.providerId = "p1";
  CachedData.currentPlan = plan("plan1", ["https://a.com/x/y/old.mp4"]) as any;
  const newPlan = plan("plan1", ["https://a.com/x/y/new.mp4"]);
  getProvider.mock.mockImplementation(() => ({ getCurrentPlan: mock.fn(async () => newPlan) }));
  await PlanSync.syncCurrentPlan();
  assert.deepEqual(CachedData.currentPlan, newPlan);
});

it("recovers after a provider error so the next sync still runs", async () => {
  CachedData.providerId = "p1";
  const good = plan("plan2", ["https://a.com/x/y/f.mp4"]);
  const getCurrentPlan = mock.fn<AnyFn>();
  queueOnce(getCurrentPlan, async () => { throw new Error("network down"); }, async () => good);
  getProvider.mock.mockImplementation(() => ({ getCurrentPlan }));
  await PlanSync.syncCurrentPlan();
  assert.equal(CachedData.currentPlan, null);
  await PlanSync.syncCurrentPlan();
  assert.deepEqual(CachedData.currentPlan, good);
});
