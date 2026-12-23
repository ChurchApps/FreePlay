// Render PlanDownloadScreen as a plain function call with hooks stubbed. A TV that starts without internet has its plan
// saved, but the failed refresh used to replace it with an error screen.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

const actualReact = (await import("react")).default;
let state: any[] = [];
let call = 0;
const reactMock = {
  ...actualReact,
  useState: (init: any) => [call < state.length ? state[call++] : init, () => {}],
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
    ActivityIndicator: "ActivityIndicator",
    ImageBackground: "ImageBackground",
    BackHandler: { addEventListener: () => ({ remove: () => {} }) }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
mock.module("react-native-linear-gradient", { exports: { default: "LinearGradient" } });
mock.module("../../providers", { exports: { getProvider: () => null } });
const styles = await import("../../helpers/Styles");
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Typography: styles.Typography,
    Colors: styles.Colors,
    ProviderReach: {},
    CachedData: { fileKey: (f: any) => f.url },
    DownloadIndex: { generateKey: () => "key" },
    ProviderAuthHelper: {},
    StorageManager: {},
    Utilities: { formatServiceDate: (d: string) => d }
  }
});
mock.module("../../components/CantConnect", { exports: { CantConnect: "CantConnect" } });
mock.module("../../components/IncompleteDownload", { exports: { IncompleteDownload: "IncompleteDownload" } });

const { PlanDownloadScreen } = await import("../PlanDownloadScreen");

const plan = { id: "p1", title: "Sunday", files: [{ url: "https://a.com/1.mp4" }, { url: "https://a.com/2.mp4" }] };

// State order: plan, totalItems, cachedItems, ready, failedCount, refreshKey, loadFailed, loading, offlineCheck, cantConnect
function render(values: any[]) {
  state = values;
  call = 0;
  return JSON.stringify((PlanDownloadScreen as any)({ navigateTo: () => {}, sidebarState: () => {} }));
}

describe("PlanDownloadScreen", () => {
  it("offers the saved plan when a newer one can't be loaded", () => {
    const tree = render([
      plan, 2, 2, true, 0, "", true, false, true
    ]);
    assert.match(tree, /plan-download-start-btn/);
    assert.match(tree, /planDownload\.showingSaved/);
    assert.doesNotMatch(tree, /plan-download-load-failed/);
  });

  it("shows the error when nothing is saved", () => {
    assert.match(render([
      null, 0, 0, false, 0, "", true, false, true
    ]), /plan-download-load-failed/);
  });

  it("says it can't connect, not that no plan is scheduled, when the provider is down", () => {
    const tree = render([
      null, 0, 0, false, 0, "", true, false, true, true
    ]);
    assert.match(tree, /"CantConnect"/);
    assert.doesNotMatch(tree, /planDownload\.loadFailed/);
  });

  it("keeps offering the saved plan while the provider is down", () => {
    assert.match(render([
      plan, 2, 2, true, 0, "", true, false, true, true
    ]), /plan-download-start-btn/);
  });

  it("does not offer a plain Start when files are missing", () => {
    const tree = render([
      plan, 2, 2, true, 1, "", false, false, false
    ]);
    assert.match(tree, /IncompleteDownload/);
    assert.doesNotMatch(tree, /plan-download-start-btn/);
  });
});
