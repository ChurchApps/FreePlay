import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { type AnyFn } from "../../__tests__/assertHelpers";

const Updates = {
  checkForUpdateAsync: mock.fn<AnyFn>(async () => ({ isAvailable: true })),
  fetchUpdateAsync: mock.fn<AnyFn>(async () => ({ isNew: true })),
  reloadAsync: mock.fn<AnyFn>(async () => {})
};
const AppState = { currentState: "active", addEventListener: () => ({ remove: () => {} }) };
const CachedData: any = { isDownloading: () => false, getAsyncStorage: async (k: string) => stored[k] ?? null, setAsyncStorage: async (k: string, v: any) => { stored[k] = v; } };
const ScheduleSync: any = { isScheduled: () => scheduled };
let stored: Record<string, any> = {};
let scheduled = false;
mock.module("expo-updates", { exports: Updates });
mock.module("react-native", { exports: { AppState } });
mock.module("../CachedData", { exports: { CachedData } });
mock.module("../ScheduleSync", { exports: { ScheduleSync } });

const { AppUpdater } = await import("../AppUpdater");

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const NOW = new Date(2026, 11, 23, 9, 0).getTime();
const iso = (offset: number) => new Date(NOW + offset).toISOString();
const manifestWith = (...occurrences: { start: string; end: string }[]) => ({ occurrences, fallback: [] });
const reloads = () => Updates.reloadAsync.mock.callCount();

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: NOW });
  for (const fn of Object.values(Updates)) fn.mock.resetCalls();
  Updates.checkForUpdateAsync.mock.mockImplementation(async () => ({ isAvailable: true }));
  stored = {};
  scheduled = false;
  AppState.currentState = "active";
  Object.assign(CachedData, { currentScreen: "contentBrowser", providerId: null, currentPlan: null });
  Object.assign(ScheduleSync, { nowPlaying: null, manifest: null, downloading: false });
  Object.assign(AppUpdater, { ready: false, nextCheck: 0, lastUsed: NOW - HOUR });
});
afterEach(() => mock.timers.reset());

describe("AppUpdater install", () => {
  it("installs on a TV nobody is using", async () => {
    await AppUpdater.tick();
    assert.equal(reloads(), 1);
  });

  it("downloads but waits while a lesson plays, then installs once it is over", async () => {
    CachedData.currentScreen = "player";
    await AppUpdater.tick();
    assert.equal(Updates.fetchUpdateAsync.mock.callCount(), 1);
    assert.equal(reloads(), 0);
    CachedData.currentScreen = "contentBrowser";
    await AppUpdater.tick();
    assert.equal(reloads(), 1);
  });

  const busy: Record<string, () => void> = {
    "just after the remote was used": () => AppUpdater.touch(),
    "while a calendar is playing": () => { scheduled = true; ScheduleSync.manifest = manifestWith(); CachedData.currentScreen = "scheduledPlayer"; ScheduleSync.nowPlaying = { cacheKey: "a" }; },
    "30 minutes before an event": () => { scheduled = true; ScheduleSync.manifest = manifestWith({ start: iso(29 * MINUTE), end: iso(2 * HOUR) }); },
    "during an event, even with the settings open": () => { scheduled = true; ScheduleSync.manifest = manifestWith({ start: iso(-HOUR), end: iso(HOUR) }); CachedData.currentScreen = "settings"; },
    "before the calendar has loaded": () => { scheduled = true; },
    "on the day of the paired plan": () => { CachedData.providerId = "b1church"; CachedData.currentPlan = { serviceDate: "2026-12-23T00:00:00.000Z" }; CachedData.currentScreen = "planDownload"; },
    "while pairing": () => { CachedData.currentScreen = "planPairing"; },
    "while calendar files download": () => { ScheduleSync.downloading = true; },
    "in the background": () => { AppState.currentState = "background"; }
  };
  for (const [name, setup] of Object.entries(busy)) {
    it(`does not install ${name}`, async () => {
      setup();
      await AppUpdater.tick();
      assert.equal(Updates.fetchUpdateAsync.mock.callCount(), 1);
      assert.equal(reloads(), 0);
    });
  }

  it("installs on a calendar TV with nothing on for the next half hour", async () => {
    scheduled = true;
    ScheduleSync.manifest = manifestWith({ start: iso(2 * HOUR), end: iso(3 * HOUR) });
    CachedData.currentScreen = "scheduledPlayer";
    await AppUpdater.tick();
    assert.equal(reloads(), 1);
  });

  it("returns to the plan screen after the restart, once", async () => {
    CachedData.currentScreen = "planDownload";
    await AppUpdater.tick();
    assert.equal(reloads(), 1);
    assert.equal(await AppUpdater.takeResumeScreen(), "planDownload");
    assert.equal(await AppUpdater.takeResumeScreen(), null);
  });
});

describe("AppUpdater check", () => {
  const checks = () => Updates.checkForUpdateAsync.mock.callCount();

  it("checks once a day on a TV that stays on", async () => {
    Updates.checkForUpdateAsync.mock.mockImplementation(async () => ({ isAvailable: false }));
    await AppUpdater.tick();
    mock.timers.setTime(NOW + 23 * HOUR);
    await AppUpdater.tick();
    assert.equal(checks(), 1);
    mock.timers.setTime(NOW + 24 * HOUR);
    await AppUpdater.tick();
    assert.equal(checks(), 2);
    assert.equal(reloads(), 0);
  });

  it("tries again in an hour when the check fails", async () => {
    Updates.checkForUpdateAsync.mock.mockImplementation(async () => { throw new Error("offline"); });
    await AppUpdater.tick();
    mock.timers.setTime(NOW + HOUR);
    await AppUpdater.tick();
    assert.equal(checks(), 2);
  });
});
