// Render Message as a plain function call with hooks stubbed and fail its video. A stream that drops used to be skipped after three seconds.
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";

const actualReact = (await import("react")).default;
const reactMock = {
  ...actualReact,
  useState: (init: any) => [init, () => {}],
  useRef: (init: any) => ({ current: init }),
  useMemo: (fn: () => any) => fn(),
  useEffect: () => {},
  useImperativeHandle: () => {}
};
mock.module("react", { exports: { ...reactMock, default: reactMock } });
mock.module("react-native", {
  exports: {
    Dimensions: { get: () => ({ width: 1920, height: 1080 }), addEventListener: () => ({ remove: () => {} }) },
    Platform: { OS: "android", isTV: true, select: (o: any) => o.android ?? o.default },
    StyleSheet: { create: (s: any) => s, flatten: (s: any) => s, absoluteFillObject: {} },
    ActivityIndicator: "ActivityIndicator",
    Image: "Image",
    View: "View",
    Text: "Text"
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
mock.module("react-native-video", { exports: { default: "Video" } });
mock.module("../../helpers", { exports: { CachedData: { needsRemoteSource: () => false, getFilePath: () => "/cache/a.mp4" }, UsageHelper: { trackStep: () => {} } } });

const { Message } = await import("../Message");

function findVideo(node: any): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const f = findVideo(n); if (f) return f; } return null; }
  return node.type === "Video" ? node : findVideo(node.props?.children);
}

const failVideo = (downloaded: boolean) => {
  const onError = mock.fn();
  const tree = (Message as any).render({ file: { url: "https://a.com/a.mp4", fileType: "video" }, downloaded, paused: false, onError }, null);
  findVideo(tree).props.onError({});
  mock.timers.tick(5000);
  return onError.mock.callCount();
};

describe("Message progress", () => {
  const progressAfter = (load: any, progress: any) => {
    const onProgress = mock.fn<(data: any) => void>();
    const tree = (Message as any).render({ file: { url: "https://a.com/a.mp4", fileType: "video" }, downloaded: false, paused: false, onProgress }, null);
    const video = findVideo(tree);
    if (load) video.props.onLoad(load);
    video.props.onProgress(progress);
    return onProgress.mock.calls[0].arguments[0];
  };

  it("reports the video's full length, not how much has buffered", () => {
    assert.deepEqual(progressAfter({ duration: 300 }, { currentTime: 30, playableDuration: 45, seekableDuration: 300 }), { currentTime: 30, duration: 300 });
  });

  it("falls back to the seekable length when the load event had none", () => {
    assert.deepEqual(progressAfter(null, { currentTime: 30, playableDuration: 45, seekableDuration: 300 }), { currentTime: 30, duration: 300 });
  });
});

describe("Message when a video fails", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("reconnects a stream instead of moving on", () => assert.equal(failVideo(false), 0));

  it("still moves past a damaged download", () => assert.equal(failVideo(true), 1));
});
