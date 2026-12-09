import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { assertCalledWith } from "../../__tests__/assertHelpers";

// Render SettingsScreen as a plain function call with hooks stubbed, then press the calendar row on a paired TV.
const mockScheduled = true;
const mockAlert = mock.fn();
const mockSetShowSlideTitles = mock.fn();
const mockResetTutorials = mock.fn();
const mockCachedData = { showSlideTitles: false, setShowSlideTitles: (...args: any[]) => mockSetShowSlideTitles(...args) };
const mockTutorialHelper = { reset: () => mockResetTutorials() };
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
    ScrollView: "ScrollView",
    Text: "Text",
    TouchableHighlight: "TouchableHighlight",
    BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    Alert: { alert: (...args: any[]) => mockAlert(...args) }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
const styles = await import("../../helpers/Styles");
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Colors: styles.Colors,
    Typography: styles.Typography,
    ScheduleSync: { isScheduled: () => mockScheduled, manifest: { screenGroupName: "Room 4" }, unpair: mock.fn() },
    CachedData: mockCachedData,
    TutorialHelper: mockTutorialHelper
  }
});
mock.module("../../components", { exports: { MenuHeader: "MenuHeader" } });
const branding = await import("../../branding");
mock.module("../../branding", { exports: { ...branding, isLocked: false } });

const { SettingsScreen } = await import("../SettingsScreen");

function find(node: any, testID: string): any {
  if (!node || typeof node !== "object") return null;
  if (Array.isArray(node)) { for (const n of node) { const f = find(n, testID); if (f) return f; } return null; }
  if (node.props?.testID === testID) return node;
  return find(node.props?.children, testID);
}

describe("SettingsScreen calendar row on a paired TV", () => {
  it("offers a way back to the mockScheduled player", () => {
    const navigateTo = mock.fn();
    const tree = SettingsScreen({ navigateTo, sidebarState: () => {} }) as any;
    find(tree, "settings-calendar").props.onPress();
    const buttons = mockAlert.mock.calls[0].arguments[2];
    buttons[0].onPress?.();
    assert.equal(buttons[0].text, "settings.calendar.backToSchedule");
    assertCalledWith(navigateTo, "scheduledPlayer");
  });

  it("toggles showSlideTitles via the slide titles setting row", async () => {
    const tree = SettingsScreen({ navigateTo: () => {}, sidebarState: () => {} }) as any;
    await find(tree, "settings-slideTitles").props.onPress();
    assertCalledWith(mockSetShowSlideTitles, true);
  });

  it("resets first-time tutorials via the tutorials setting row", async () => {
    const tree = SettingsScreen({ navigateTo: () => {}, sidebarState: () => {} }) as any;
    await find(tree, "settings-tutorials").props.onPress();
    assert.equal(mockResetTutorials.mock.callCount(), 1);
  });
});
