// Render ProviderSettingsScreen as a plain function call with hooks stubbed, then press the Announcements and
// Browse Library rows. Both change what the sidebar lists, and the sidebar only re-reads CachedData when the
// Navigator redraws, so each toggle must ask it to redraw once the change is saved.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

const mockAnnouncements: any = { providerId: "lessonschurch", folder: { title: "Lobby" }, files: [{ id: "1" }] };
const mockCachedData: any = { announcements: mockAnnouncements, connectedProviders: [] };
let order: string[] = [];
const actualReact = (await import("react")).default;
const reactMock = {
  ...actualReact,
  useState: (init: any) => [init, () => {}],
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
    Image: "Image",
    TouchableHighlight: "TouchableHighlight",
    BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    Alert: { alert: () => {} }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
mock.module("react-native-svg", { exports: { SvgUri: "SvgUri" } });
const styles = await import("../../helpers/Styles");
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Colors: styles.Colors,
    Typography: styles.Typography,
    CachedData: mockCachedData,
    ProviderAuthHelper: {},
    ProviderSettingsHelper: {
      getLibraryEnabled: async () => true,
      isAutoDownloadEnabled: () => false,
      setLibraryEnabled: async () => { order.push("setLibraryEnabled"); }
    },
    ProviderSyncHelper: { getCustomProvider: () => null },
    AnnouncementsHelper: { clear: async () => { mockCachedData.announcements = null; order.push("clear"); } }
  }
});
mock.module("../../components", { exports: { MenuHeader: "MenuHeader" } });
mock.module("../../providers", { exports: { getProvider: () => null, getFreePlayProviders: () => [] } });
const branding = await import("../../branding");
mock.module("../../branding", { exports: { ...branding, isLocked: false } });

const { ProviderSettingsScreen } = await import("../ProviderSettingsScreen");

function find(node: any, testID: string): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const f = find(n, testID); if (f) return f; } return null; }
  if (node.props?.testID === testID) return node;
  return find(node.props?.children, testID);
}

function render() {
  const refreshNav = mock.fn(() => { order.push("refreshNav"); });
  const tree = (ProviderSettingsScreen as any)({ navigateTo: () => {}, sidebarState: () => {}, sidebarExpanded: false, providerId: "lessonschurch", refreshNav });
  return { tree, refreshNav };
}

describe("ProviderSettingsScreen redraws the sidebar", () => {
  it("after turning announcements off, so Announcements leaves the sidebar right away", async () => {
    order = [];
    mockCachedData.announcements = mockAnnouncements;
    const { tree } = render();
    await find(tree, "provider-settings-announcements").props.onPress();
    assert.deepEqual(order, ["clear", "refreshNav"]);
  });

  it("after turning Browse Library off, so the provider leaves the sidebar right away", async () => {
    order = [];
    const { tree } = render();
    await find(tree, "provider-settings-library").props.onPress();
    assert.deepEqual(order, ["setLibraryEnabled", "refreshNav"]);
  });
});
