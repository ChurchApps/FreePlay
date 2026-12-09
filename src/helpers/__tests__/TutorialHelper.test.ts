import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { TutorialHelper } from "../TutorialHelper";

beforeEach(async () => {
  await AsyncStorage.clear();
  await TutorialHelper.reset();
});

describe("TutorialHelper", () => {
  it("shows each section once and persists seen state", async () => {
    assert.equal(await TutorialHelper.shouldShow("player"), true);
    assert.equal(await TutorialHelper.shouldShow("contentBrowser"), true);

    await TutorialHelper.markSeen("player");
    assert.equal(TutorialHelper.hasSeen("player"), true);
    assert.equal(await TutorialHelper.shouldShow("player"), false);
    assert.equal(await TutorialHelper.shouldShow("contentBrowser"), true);

    // Reloading from AsyncStorage preserves seen sections
    await TutorialHelper.load();
    assert.equal(await TutorialHelper.shouldShow("player"), false);
    assert.equal(await TutorialHelper.shouldShow("contentBrowser"), true);
  });

  it("reset clears all seen sections so tutorials show again", async () => {
    await TutorialHelper.markSeen("player");
    await TutorialHelper.markSeen("providers");
    assert.equal(await TutorialHelper.shouldShow("player"), false);

    await TutorialHelper.reset();
    assert.equal(await TutorialHelper.shouldShow("player"), true);
    assert.equal(await TutorialHelper.shouldShow("providers"), true);
  });

  it("tolerates corrupt storage without throwing", async () => {
    await AsyncStorage.setItem("tutorial_seen_sections", "{not-json");
    assert.deepEqual(await TutorialHelper.load(), {});
    assert.equal(await TutorialHelper.shouldShow("player"), true);
  });
});
