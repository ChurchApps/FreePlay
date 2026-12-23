import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import analytics from "@react-native-firebase/analytics";
import { CachedData } from "../CachedData";
import { ProviderAuthHelper } from "../ProviderAuthHelper";
import { UsageHelper } from "../UsageHelper";

const a = analytics as any;
const events = () => a.logEvent.mock.calls.map((c: any) => c.arguments);

describe("UsageHelper first steps and screens", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    a.logEvent.mock.resetCalls();
    (UsageHelper as any).stepsLogged.clear();
  });

  it("logs a step once per TV, even after a restart", async () => {
    await UsageHelper.trackStep("tv_paired", { mode: "plan" });
    await UsageHelper.trackStep("tv_paired", { mode: "manual" });
    (UsageHelper as any).stepsLogged.clear();
    await UsageHelper.trackStep("tv_paired", { mode: "manual" });
    assert.deepEqual(events(), [["tv_paired", { mode: "plan" }]]);
  });

  it("logs the first connected provider without naming it", async () => {
    CachedData.activeProvider = "grace-church-custom";
    await ProviderAuthHelper.setConnectionState("grace-church-custom", false);
    assert.deepEqual(events(), []);
    await ProviderAuthHelper.setConnectionState("grace-church-custom", true);
    await new Promise(r => setImmediate(r));
    assert.deepEqual(events(), [["first_provider_connected", {}]]);
    CachedData.activeProvider = null;
  });

  it("names the screen", async () => {
    await UsageHelper.trackScreen("providers");
    assert.deepEqual(events(), [["screen_view", { screen_name: "providers", screen_class: "providers" }]]);
  });
});
