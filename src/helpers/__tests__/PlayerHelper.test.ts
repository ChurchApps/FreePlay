import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { PlayerHelper } from "../PlayerHelper";

describe("PlayerHelper.seekTarget", () => {
  it("moves the position by the delta", () => {
    assert.equal(PlayerHelper.seekTarget(30, 10, 120), 40);
    assert.equal(PlayerHelper.seekTarget(30, -10, 120), 20);
  });

  it("never rewinds before the start", () => {
    assert.equal(PlayerHelper.seekTarget(4, -10, 120), 0);
  });

  it("never fast forwards past the end", () => {
    assert.equal(PlayerHelper.seekTarget(115, 10, 120), 120);
  });

  it("has no upper bound while the duration is unknown", () => {
    assert.equal(PlayerHelper.seekTarget(115, 10), 125);
    assert.equal(PlayerHelper.seekTarget(115, 10, 0), 125);
  });
});

describe("PlayerHelper.manualSlideSeconds", () => {
  const clip = { url: "https://x/title.mp4", seconds: 50 } as any;

  it("gives a looping video no countdown so it repeats until the teacher moves on", () => {
    assert.equal(PlayerHelper.manualSlideSeconds({ ...clip, loopVideo: true }), 0);
  });

  it("keeps the clip's own length when it does not loop", () => {
    assert.equal(PlayerHelper.manualSlideSeconds({ ...clip, loopVideo: false }), 50);
  });

  it("keeps the timer on an image, even one flagged to loop", () => {
    assert.equal(PlayerHelper.manualSlideSeconds({ url: "https://x/slide.png", seconds: 8, loopVideo: true } as any), 8);
  });
});

describe("PlayerHelper.scheduledSlideSeconds", () => {
  it("waits for onEnd on non-looping videos instead of cutting them off with metadata seconds", () => {
    assert.equal(PlayerHelper.scheduledSlideSeconds({ url: "https://x/clip.mp4", fileType: "video", seconds: 60, loopVideo: false } as any), 0);
  });

  it("keeps the timer on looping videos with an explicit duration and on images", () => {
    assert.equal(PlayerHelper.scheduledSlideSeconds({ url: "https://x/loop.mp4", fileType: "video", seconds: 30, loopVideo: true } as any), 30);
    assert.equal(PlayerHelper.scheduledSlideSeconds({ url: "https://x/slide.png", fileType: "image", seconds: 12 } as any), 12);
    assert.equal(PlayerHelper.scheduledSlideSeconds({ url: "https://x/slide.png", fileType: "image" } as any), 10);
  });
});

describe("PlayerHelper.remoteAction", () => {
  it("handles playPause, dedicated pause/play keys, and select for Google TV remotes", () => {
    assert.equal(PlayerHelper.remoteAction("playPause"), "playPause");
    assert.equal(PlayerHelper.remoteAction("select"), "playPause");
    assert.equal(PlayerHelper.remoteAction("pause"), "pause");
    assert.equal(PlayerHelper.remoteAction("play"), "play");
  });

  it("ignores ACTION_DOWN (0) events so presses never double-toggle", () => {
    assert.equal(PlayerHelper.remoteAction("select", 0), null);
    assert.equal(PlayerHelper.remoteAction("playPause", 0), null);
    assert.equal(PlayerHelper.remoteAction("pause", 0), null);
    assert.equal(PlayerHelper.remoteAction("playPause", 1), "playPause");
    assert.equal(PlayerHelper.remoteAction("pause", 1), "pause");
  });

  it("maps navigation and seek keys", () => {
    assert.equal(PlayerHelper.remoteAction("right"), "next");
    assert.equal(PlayerHelper.remoteAction("left"), "previous");
    assert.equal(PlayerHelper.remoteAction("fastForward"), "seekForward");
    assert.equal(PlayerHelper.remoteAction("rewind"), "seekBack");
    assert.equal(PlayerHelper.remoteAction("up"), "overview");
    assert.equal(PlayerHelper.remoteAction("down"), "back");
    assert.equal(PlayerHelper.remoteAction("unknown"), null);
  });
});

describe("PlayerHelper.reconnectDelay", () => {
  const delays = (hasPlayed: boolean) => {
    const out: number[] = [];
    for (let d = PlayerHelper.reconnectDelay(0, hasPlayed); d !== null; d = PlayerHelper.reconnectDelay(out.length, hasPlayed)) out.push(d);
    return out;
  };

  it("keeps trying longer for a stream that was already playing", () => {
    assert.deepEqual(delays(true), [1000, 2000, 4000, 8000, 15000, 15000]);
    assert.deepEqual(delays(false), [1000, 2000]);
  });
});
