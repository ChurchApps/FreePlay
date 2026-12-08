// The Providers screen, plan download screen, and ScheduleSync status all read
// package.json's version, while the store build takes branding.json's. Keep them equal.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import pkg from "../../../package.json" with { type: "json" };
import branding from "../../../branding.json" with { type: "json" };

describe("app version", () => {
  it("package.json version matches the branding.json store version", () => {
    assert.equal(pkg.version, branding.version);
  });
});
