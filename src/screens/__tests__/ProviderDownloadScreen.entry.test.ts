// Render ProviderDownloadScreen as a plain function call with hooks stubbed, press Download, and check the entry it
// saves for the Downloads screen. A lesson's venue folder (e.g. "Midweek / Classroom") has no image of its own, so the
// card must keep the cover image the download screen shows, name the lesson, and not share a key with the same venue
// under another lesson.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

const actualReact = (await import("react")).default;
const reactMock = {
  ...actualReact,
  useState: (init: any) => [init, init === "choosing" ? mockSetMode : () => {}],
  useRef: (init: any) => ({ current: init }),
  useMemo: (fn: () => any) => fn(),
  useEffect: () => {}
};
mock.module("react", { exports: { ...reactMock, default: reactMock } });
mock.module("react-native", {
  exports: {
    Dimensions: { get: () => ({ width: 1920, height: 1080 }), addEventListener: () => ({ remove: () => {} }) },
    Platform: { OS: "android", isTV: true, select: (o: any) => o.android ?? o.default },
    StyleSheet: { create: (s: any) => s, flatten: (s: any) => s },
    View: "View",
    Text: "Text",
    TouchableHighlight: "TouchableHighlight",
    ImageBackground: "ImageBackground",
    Animated: { View: "Animated.View", Value: class { constructor(public v: number) {} }, timing: () => ({ start: () => {} }) },
    BackHandler: { addEventListener: () => ({ remove: () => {} }) }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
mock.module("react-native-linear-gradient", { exports: { default: "LinearGradient" } });
mock.module("react-native-svg", { exports: { SvgUri: "SvgUri" } });
mock.module("../../providers", { exports: { getProvider: () => ({ name: "Lessons.church", logos: { dark: "https://example.com/logo.svg" } }) } });

const files = [{ id: "f1", url: "https://example.com/a.mp4", name: "a" }];
let failedFiles: any[] = [];
const mockSetMode = mock.fn();
const mockAddEntry = mock.fn(async (_entry: any) => {});
const styles = await import("../../helpers/Styles");
const { DownloadIndex } = await import("../../helpers/DownloadIndex");
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Colors: styles.Colors,
    CachedData: { messageFiles: files, totalCachableItems: 1, cachedItems: 0, prefetch: async () => failedFiles, allFilesCached: async () => false },
    DownloadIndex: { generateKey: DownloadIndex.generateKey, addEntry: mockAddEntry },
    StorageManager: { ensureFreeSpace: async () => {}, touchEntry: () => {} }
  }
});

const { ProviderDownloadScreen } = await import("../ProviderDownloadScreen");

function findAll(node: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { node.forEach(n => findAll(n, pred, out)); return out; }
  if (pred(node)) out.push(node);
  findAll(node.props?.children, pred, out);
  return out;
}

const folder = (id: string, title: string, path: string, thumbnail?: string) => ({ type: "folder" as const, id, title, path, thumbnail });

function lessonStack(lesson: string, lessonPath: string) {
  return [
    folder("lessons", "Lessons", "/lessons", "https://example.com/lessons.png"),
    folder("ark", "Ark Kids Junior", "/lessons/ark", "https://example.com/ark.png"),
    folder(lessonPath, lesson, "/lessons/ark/" + lessonPath, "https://example.com/" + lessonPath + ".png"),
    folder("venue", "Midweek / Classroom", "/lessons/ark/" + lessonPath + "/venue")
  ];
}

async function download(folderStack: any[], description?: string) {
  mockAddEntry.mock.resetCalls();
  const leaf = folderStack[folderStack.length - 1];
  const tree: any = (ProviderDownloadScreen as any)({
    navigateTo: () => {},
    providerId: "lessonschurch",
    coverImage: leaf.thumbnail,
    title: leaf.title,
    description,
    startIndex: 0,
    folderStack
  });
  const btn = findAll(tree, n => n.props?.testID === "pd-download-btn")[0];
  btn.props.onPress();
  for (let i = 0; i < 10 && mockAddEntry.mock.callCount() === 0; i++) await new Promise(r => setImmediate(r));
  assert.equal(mockAddEntry.mock.callCount(), 1);
  return mockAddEntry.mock.calls[0].arguments[0];
}

describe("ProviderDownloadScreen saved download entry", () => {
  it("keeps the lesson cover image when the venue folder has none", async () => {
    const entry = await download(lessonStack("Better to Give Week 1", "week1"));
    assert.equal(entry.image, "https://example.com/week1.png");
  });

  it("titles the card with the lesson and puts the venue underneath", async () => {
    const entry = await download(lessonStack("Better to Give Week 1", "week1"));
    assert.equal(entry.title, "Better to Give Week 1");
    assert.equal(entry.description, "Midweek / Classroom");
  });

  it("gives the same venue under two lessons different download keys", async () => {
    const first = await download(lessonStack("Better to Give Week 1", "week1"));
    const second = await download(lessonStack("Better to Give Week 2", "week2"));
    assert.notEqual(first.downloadKey, second.downloadKey);
  });

  it("does not save the provider logo as the card image", async () => {
    const entry = await download([folder("venue", "Midweek / Classroom", "/venue")]);
    assert.equal(entry.image, undefined);
    assert.equal(entry.title, "Midweek / Classroom");
  });

  it("keeps an add-on's own title, description and image", async () => {
    const entry = await download([
      folder("addons", "Add-Ons", "/addons"),
      folder("worship", "Worship", "/addons/Worship"),
      folder("song1", "My Addon", "/addons/Worship/song1", "https://example.com/addon.png")
    ], "Track");
    assert.equal(entry.title, "My Addon");
    assert.equal(entry.description, "Track");
    assert.equal(entry.image, "https://example.com/addon.png");
  });

  it("keeps a nested non-lessons folder's own title and falls back to the parent image", async () => {
    const entry = await download([
      folder("sermons", "Sermons", "/sermons", "https://example.com/sermons.png"),
      folder("2024", "2024", "/sermons/2024")
    ], "Notes");
    assert.equal(entry.title, "2024");
    assert.equal(entry.description, "Notes");
    assert.equal(entry.image, "https://example.com/sermons.png");
  });
});

// A failed file used to be counted as done, so the screen offered Start as if everything was on the TV.
describe("ProviderDownloadScreen with a failed file", () => {
  const modes = () => mockSetMode.mock.calls.map(c => c.arguments[0]);

  it("says the download is incomplete", async () => {
    failedFiles = files;
    mockSetMode.mock.resetCalls();
    await download(lessonStack("Better to Give Week 1", "week1"));
    assert.deepEqual(modes(), ["downloading", "incomplete"]);
  });

  it("does not when every file downloaded", async () => {
    failedFiles = [];
    mockSetMode.mock.resetCalls();
    await download(lessonStack("Better to Give Week 1", "week1"));
    assert.deepEqual(modes(), ["downloading"]);
  });
});
