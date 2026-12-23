// Render ContentBrowserScreen as a plain function call with hooks stubbed, then check the FlatList it mounts.
// React reuses the skeleton's native list for the real one, so both must pin removeClippedSubviews to false:
// leaving it undefined (Android's default) and flipping it later drops every tile on Android TV.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { assertCalledWith } from "../../__tests__/assertHelpers";

let mockState: any[] = [];
const actualReact = (await import("react")).default;
let call = 0;
const reactMock = {
  ...actualReact,
  useState: (init: any) => {
    const value = call < mockState.length ? mockState[call] : init;
    call++;
    return [value, () => {}];
  },
  useRef: (init: any) => ({ current: init }),
  useEffect: () => {},
  __resetCalls: () => { call = 0; }
};
mock.module("react", { exports: { ...reactMock, default: reactMock } });
mock.module("react-native", {
  exports: {
    Dimensions: { get: () => ({ width: 1920, height: 1080 }), addEventListener: () => ({ remove: () => {} }) },
    Platform: { OS: "android", isTV: true, select: (o: any) => o.android ?? o.default },
    StyleSheet: { create: (s: any) => s, flatten: (s: any) => s },
    ActivityIndicator: "ActivityIndicator",
    Image: "Image",
    View: "View",
    FlatList: "FlatList",
    Text: "Text",
    TouchableHighlight: "TouchableHighlight",
    BackHandler: { addEventListener: () => ({ remove: () => {} }) }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
mock.module("react-native-svg", { exports: { SvgUri: "SvgUri" } });
const styles = await import("../../helpers/Styles");
const { ProviderReach } = await import("../../helpers/ProviderReach");
let downloads: any[] = [];
const provider = { name: "Test Provider", logos: { dark: "" }, requiresAuth: true, authTypes: ["device_flow"], getPlaylist: async (): Promise<any> => null };
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Colors: styles.Colors,
    Typography: styles.Typography,
    CachedData: { lastFocusedIndex: {}, savedFocusIndex: () => undefined },
    ProviderAuthHelper: { refreshIfNeeded: async () => ({ access_token: "t" }), getAuth: async () => ({}) },
    ProviderReach,
    DownloadIndex: { generateKey: (_: string, ids: any) => ids.providerId + ":" + ids.title, getVerifiedEntries: async () => downloads },
    ProviderSettingsHelper: {},
    AnnouncementsHelper: {}
  }
});
mock.module("../../interfaces", { exports: { ContentItem: undefined, ContentFolder: undefined, ContentFile: undefined, isContentFolder: (i: any) => i.type === "folder", isContentFile: (i: any) => i.type === "file" } });
mock.module("../../components", { exports: { CantConnect: "CantConnect", MenuHeader: "MenuHeader", SkeletonCard: "SkeletonCard", EmptyState: "EmptyState", SectionTutorial: "SectionTutorial" } });
mock.module("../../providers", { exports: { getProvider: () => provider } });

const { default: React } = await import("react");
const { ContentBrowserScreen } = await import("../ContentBrowserScreen");

function findType(node: any, type: string): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const f = findType(n, type); if (f) return f; } return null; }
  if (node.type === type) return node;
  return findType(node.props?.children, type);
}

function render(state: any[], navigateTo: (page: string, data?: any) => void = () => {}) {
  mockState = state;
  (React as any).__resetCalls();
  return ContentBrowserScreen({ navigateTo, sidebarState: () => {}, providerId: "test" }) as any;
}

function findText(node: any, text: string): boolean {
  if (node === text) return true;
  if (!node || typeof node !== "object") return false;
  if (Array.isArray(node)) return node.some(n => findText(n, text));
  return Object.values(node.props || {}).some(v => findText(v, text));
}

describe("ContentBrowserScreen list on Android TV", () => {
  it("mounts the skeleton list with subview clipping off", () => {
    const list = findType(render([]), "FlatList");
    assert.equal(list.props.data[0].id, "skeleton-0");
    assert.equal(list.props.removeClippedSubviews, false);
  });

  it("keeps subview clipping off once the items load", () => {
    const items = [{ type: "folder", id: "f1", title: "Folder 1", path: "/f1" }];
    const list = findType(render([items, false]), "FlatList");
    assert.equal(list.props.data, items);
    assert.equal(list.props.removeClippedSubviews, false);
  });
});

describe("ContentBrowserScreen after the server refuses the pairing", () => {
  // useState order: items, loading, fetching, focusedItemId, connectionExpired
  const expiredState = [[], false, false, null, true];

  it("says the connection expired instead of showing an empty library", () => {
    const tree = render(expiredState);
    assert.equal(findText(tree, "contentBrowser.connectionExpired"), true);
    assert.equal(findText(tree, "contentBrowser.noContent"), false);
  });

  it("offers a button that starts pairing again", () => {
    const navigateTo = mock.fn();
    const button = findType(render(expiredState, navigateTo), "TouchableHighlight");
    assert.equal(findText(button, "contentBrowser.pairAgain"), true);
    button.props.onPress();
    assertCalledWith(navigateTo, "providerDeviceAuth", { providerId: "test" });
  });
});

describe("ContentBrowserScreen when the provider is down", () => {
  it("says it can't connect instead of showing an empty folder", () => {
    const tree = render([[], false, false, null, false, {}]);
    assert.equal(findType(tree, "CantConnect").props.name, "Test Provider");
    assert.equal(findText(tree, "contentBrowser.noContent"), false);
  });

  const openLesson = async () => {
    const folder = { type: "folder", id: "f1", title: "Week 1", path: "/lessons/week1", isLeaf: true };
    const navigateTo = mock.fn<(page: string, data?: any) => void>();
    const list = findType(render([[folder], false], navigateTo), "FlatList");
    list.props.renderItem({ item: folder, index: 0 }).props.onPress();
    await new Promise(resolve => setTimeout(resolve, 20));
    return navigateTo.mock.calls.map(c => c.arguments[0]);
  };

  it("opens a lesson that is already downloaded", async () => {
    const fetchMock = mock.method(globalThis, "fetch", async () => { throw new TypeError("Network request failed"); });
    provider.getPlaylist = async () => { await fetch("https://provider.test").catch(() => {}); return null; };
    downloads = [{ downloadKey: "test:/lessons/week1", messageFiles: [{ url: "https://a.com/1.mp4" }] }];
    assert.deepEqual(await openLesson(), ["providerDownload"]);
    downloads = [];
    assert.deepEqual(await openLesson(), []);
    fetchMock.mock.restore();
  });
});
