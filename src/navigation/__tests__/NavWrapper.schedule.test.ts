import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

// Render NavWrapper as a plain function call with hooks stubbed; NavItem is a host string so its props stay in the tree.
let mockScheduled = false;
let pressKey: (evt: any) => void = () => {};
const mockI18nManager = { isRTL: false };
const actualReact = (await import("react")).default;
const reactMock = {
  ...actualReact,
  useRef: (init: any) => ({ current: init }),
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
    Animated: { View: "Animated.View", Value: function () { return { interpolate: () => "8%" }; }, timing: () => ({ start: () => {} }) },
    Easing: { out: () => {}, cubic: () => {} },
    findNodeHandle: () => null,
    I18nManager: mockI18nManager,
    useTVEventHandler: (handler: any) => { pressKey = handler; }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
const styles = await import("../../helpers/Styles");
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Colors: styles.Colors,
    CachedData: { currentScreen: "contentBrowser", connectedProviders: [], announcements: null, providerId: null },
    ProviderSettingsHelper: { getLibraryEnabledSync: () => true },
    ScheduleSync: { isScheduled: () => mockScheduled }
  }
});
mock.module("../../helpers/SoundHelper", { exports: { SoundHelper: { playWhoosh: () => {} } } });
mock.module("../NavItem", { exports: { NavItem: "NavItem" } });
mock.module("../../providers", { exports: { getProvider: () => null } });
mock.module("../../components", { exports: { FreePlayLogo: "FreePlayLogo" } });

const { NavWrapper } = await import("../NavWrapper");

function find(node: any, testID: string): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const f = find(n, testID); if (f) return f; } return null; }
  if (node.props?.testID === testID) return node;
  return find(node.props?.children, testID);
}

function render(navigateTo = mock.fn()) {
  return NavWrapper({ screen: null as any, navigateTo, sidebarState: () => {}, sidebarExpanded: true }) as any;
}

describe("NavWrapper Now Playing item", () => {
  it("shows the schedule item on a TV paired to a calendar and opens the scheduled player", () => {
    mockScheduled = true;
    const navigateTo = mock.fn();
    const item = find(render(navigateTo), "nav-item-schedule");
    assert.notEqual(item, null);
    item.props.onPress();
    assert.deepEqual(navigateTo.mock.calls.map((c) => c.arguments), [["scheduledPlayer"]]);
  });

  it("hides the schedule item when the TV is not paired to a calendar", () => {
    mockScheduled = false;
    assert.equal(find(render(), "nav-item-schedule"), null);
    assert.notEqual(find(render(), "nav-item-settings"), null);
  });
});

describe("NavWrapper sidebar keys", () => {
  for (const [isRTL, closes, ignored] of [[false, "right", "left"], [true, "left", "right"]] as const) {
    it(`${closes} closes the sidebar when the layout is ${isRTL ? "right-to-left" : "left-to-right"}`, () => {
      mockI18nManager.isRTL = isRTL;
      const sidebarState = mock.fn();
      NavWrapper({ screen: null as any, navigateTo: () => {}, sidebarState, sidebarExpanded: true });
      pressKey({ eventType: ignored });
      assert.equal(sidebarState.mock.callCount(), 0);
      pressKey({ eventType: closes });
      assert.deepEqual(sidebarState.mock.calls.map((c) => c.arguments), [[false]]);
      mockI18nManager.isRTL = false;
    });
  }
});
