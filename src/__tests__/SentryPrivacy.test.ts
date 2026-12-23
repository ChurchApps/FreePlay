// TVs are often in classrooms, so error reports must never come with a screen recording or personal details.
import { it, mock } from "node:test";
import assert from "node:assert/strict";
import * as SentryMock from "@sentry/react-native";

const init = mock.fn();
const mobileReplayIntegration = mock.fn(() => ({ name: "MobileReplay" }));
mock.module("@sentry/react-native", { exports: { ...SentryMock, init, mobileReplayIntegration, wrap: (c: unknown) => c } });
mock.module("react-native", { exports: { LogBox: { ignoreLogs: () => {} }, AppState: {} } });
mock.module("expo-updates", { exports: {} });
mock.module("../i18n", { exports: {} });
mock.module("../helpers/EnvironmentHelper", { exports: { EnvironmentHelper: { init: () => {} } } });
for (const name of ["ErrorHelper", "PlanSync", "DeviceHeartbeat", "ScheduleSync"]) mock.module(`../helpers/${name}`, { exports: { [name]: {} } });
mock.module("../navigation/Navigator", { exports: { Navigator: () => null } });

it("reports errors without session replay or personal details", async () => {
  await import("../../App");
  const options = init.mock.calls[0].arguments[0] as Record<string, unknown>;
  assert.ok(options.dsn);
  assert.equal(options.sendDefaultPii, false);
  assert.equal(mobileReplayIntegration.mock.callCount(), 0);
  assert.deepEqual(Object.keys(options).filter(k => /replay/i.test(k)), []);
});
