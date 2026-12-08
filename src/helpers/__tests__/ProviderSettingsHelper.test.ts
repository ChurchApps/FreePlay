import { beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type AnyFn, clearCalls } from "../../__tests__/assertHelpers";

const PlanSync = { syncCurrentPlan: mock.fn<AnyFn>() };
mock.module("../PlanSync", { exports: { PlanSync } });

const { CachedData } = await import("../CachedData");
const { ProviderSettingsHelper } = await import("../ProviderSettingsHelper");

beforeEach(async () => {
  clearCalls(PlanSync);
  await AsyncStorage.clear();
  CachedData.providerSettings = {};
  CachedData.providerId = null;
  CachedData.currentPlan = null;
  CachedData.messageFiles = [];
});

describe("library enabled", () => {
  it("defaults to true for unknown providers", () => {
    assert.equal(ProviderSettingsHelper.getLibraryEnabledSync("p1"), true);
  });

  it("persists a disabled flag and reloads it", async () => {
    await ProviderSettingsHelper.setLibraryEnabled("p1", false);
    assert.equal(ProviderSettingsHelper.getLibraryEnabledSync("p1"), false);
    CachedData.providerSettings = {};
    assert.equal(await ProviderSettingsHelper.getLibraryEnabled("p1"), false);
  });

  it("clearSettings restores the default", async () => {
    await ProviderSettingsHelper.setLibraryEnabled("p1", false);
    await ProviderSettingsHelper.clearSettings("p1");
    assert.equal(ProviderSettingsHelper.getLibraryEnabledSync("p1"), true);
  });

  it("loadAll tolerates corrupt storage", async () => {
    await AsyncStorage.setItem("provider_settings", "{bad");
    assert.deepEqual(await ProviderSettingsHelper.loadAll(), {});
  });
});

describe("auto-download", () => {
  it("enabling sets the active plan provider and kicks off a sync", async () => {
    await ProviderSettingsHelper.setAutoDownloadEnabled("p1", true);
    assert.equal(CachedData.providerId, "p1");
    assert.equal(await CachedData.getAsyncStorage("providerId"), "p1");
    assert.ok(PlanSync.syncCurrentPlan.mock.callCount() > 0);
    assert.equal(ProviderSettingsHelper.isAutoDownloadEnabled("p1"), true);
  });

  it("disabling clears plan state only for the active provider", async () => {
    await ProviderSettingsHelper.setAutoDownloadEnabled("p1", true);
    await ProviderSettingsHelper.setAutoDownloadEnabled("p2", false);
    assert.equal(CachedData.providerId, "p1");
    await ProviderSettingsHelper.setAutoDownloadEnabled("p1", false);
    assert.equal(CachedData.providerId, null);
    assert.equal(CachedData.currentPlan, null);
    assert.equal(await AsyncStorage.getItem("providerId"), null);
  });
});
