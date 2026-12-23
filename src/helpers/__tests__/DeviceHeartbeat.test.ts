import { beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { type AnyFn } from "../../__tests__/assertHelpers";

const ApiHelper = { getAnonymous: mock.fn<AnyFn>(async () => null), post: mock.fn<AnyFn>(async () => ({})) };
let secret = "s";
mock.module("../ApiHelper", { exports: { ApiHelper } });
mock.module("../DeviceHelper", { exports: { DeviceHelper: { getDeviceId: async () => "dev1", getSecret: async () => secret } } });
mock.module("../../providers", { exports: { getProvider: () => null } });

const { CachedData } = await import("../CachedData");
const { DeviceHeartbeat } = await import("../DeviceHeartbeat");
const { DeviceMode } = await import("../DeviceMode");
const { ScheduleSync } = await import("../ScheduleSync");

const serve = (contentType: string | null, contentId = "") => ApiHelper.post.mock.mockImplementation(async () => ({ contentType, contentId }));
const switches: any[] = [];
DeviceHeartbeat.onSwitch(target => switches.push(target));

describe("DeviceHeartbeat", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    ScheduleSync.mode = null;
    ScheduleSync.screenGroupId = null;
    DeviceMode.stopped = false;
    CachedData.currentScreen = "contentBrowser";
    CachedData.connectedProviders = [];
    CachedData.pairingData = null;
    secret = "s";
    switches.length = 0;
    ApiHelper.post.mock.resetCalls();
  });

  it("reports a Manual TV and leaves it where it is", async () => {
    serve("b1church");
    await DeviceHeartbeat.beat();
    await DeviceHeartbeat.beat();
    assert.equal(ApiHelper.post.mock.callCount(), 2);
    assert.equal(ApiHelper.post.mock.calls[0].arguments[0], "/screens/status/dev1");
    assert.deepEqual(switches, []);
  });

  it("follows a change to a calendar, but not while something is playing", async () => {
    serve("b1church");
    await DeviceHeartbeat.beat();
    serve("freeplayScreen", "G1");
    CachedData.currentScreen = "player";
    await DeviceHeartbeat.beat();
    assert.deepEqual(switches, []);
    CachedData.currentScreen = "contentBrowser";
    await DeviceHeartbeat.beat();
    assert.deepEqual(switches, [{ page: "scheduledPlayer" }]);
    assert.equal(ScheduleSync.screenGroupId, "G1");
  });

  it("follows a change from a plan to Manual", async () => {
    CachedData.pairingData = { planTypeId: "PT1" };
    await DeviceMode.remember("lessonschurch", "PT1");
    serve("b1church");
    await DeviceHeartbeat.beat();
    assert.equal(CachedData.pairingData, null);
    assert.deepEqual(switches, [{ page: "providers" }]);
  });

  it("doesn't put a TV back on a calendar someone took it off", async () => {
    await ScheduleSync.setPaired("G1");
    await ScheduleSync.unpair();
    serve("freeplayScreen", "G1");
    await DeviceHeartbeat.beat();
    await DeviceHeartbeat.beat();
    assert.deepEqual(switches, []);
    assert.equal(ApiHelper.post.mock.callCount(), 1);
  });

  it("stays silent on a TV that isn't paired", async () => {
    secret = "";
    await DeviceHeartbeat.beat();
    assert.equal(ApiHelper.post.mock.callCount(), 0);
    secret = "s";
    ApiHelper.post.mock.mockImplementation(async () => { throw Object.assign(new Error("401"), { originalError: { status: 401 } }); });
    await DeviceHeartbeat.beat();
    await DeviceHeartbeat.beat();
    assert.equal(ApiHelper.post.mock.callCount(), 1);
  });
});
