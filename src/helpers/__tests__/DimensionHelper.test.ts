import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { DimensionHelper } from "../DimensionHelper";

describe("DimensionHelper", () => {
  it("wp converts a percentage of the 1920px window width", () => {
    assert.equal(DimensionHelper.wp("50%"), 960);
    assert.equal(DimensionHelper.wp("100%"), 1920);
  });

  it("hp converts a percentage of the 1080px window height", () => {
    assert.equal(DimensionHelper.hp("10%"), 108);
  });
});
