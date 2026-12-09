import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

// Cancel/back on the provider auth screens: an unlocked app returns to the providers list,
// a single-provider (locked) build opens the sidebar instead. Each screen is rendered as a plain
// function call with hooks stubbed, then its cancel button is pressed.
const actualReact = (await import("react")).default;
const reactMock = {
  ...actualReact,
  useState: (init: any) => {
    // Device auth and OAuth start in "loading"; jump straight to the state that shows Cancel.
    if (init && init.status === "loading") return [mockFlowState, () => {}];
    return [init, () => {}];
  },
  useRef: (init: any) => ({ current: init }),
  useEffect: () => {}
};
let mockFlowState: any = null;
mock.module("react", { exports: { ...reactMock, default: reactMock } });
mock.module("react-native", {
  exports: {
    Dimensions: { get: () => ({ width: 1920, height: 1080 }), addEventListener: () => ({ remove: () => {} }) },
    Platform: { OS: "android", isTV: true, select: (o: any) => o.android ?? o.default },
    StyleSheet: { create: (s: any) => s, flatten: (s: any) => s },
    View: "View",
    Text: "Text",
    TextInput: "TextInput",
    KeyboardAvoidingView: "KeyboardAvoidingView",
    TouchableHighlight: "TouchableHighlight",
    ActivityIndicator: "ActivityIndicator",
    BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    Animated: { View: "Animated.View", Value: function () {}, loop: () => ({ start: () => {} }), sequence: () => ({}), timing: () => ({ start: () => {} }) },
    Easing: { inOut: () => {}, out: () => {}, sin: () => {}, cubic: () => {} }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-linear-gradient", { exports: { default: "LinearGradient" } });
mock.module("react-native-qrcode-svg", { exports: { default: "QRCode" } });
mock.module("expo-crypto", { exports: {} });
const styles = await import("../../helpers/Styles");
mock.module("../../helpers", { exports: { Styles: styles.Styles, Colors: styles.Colors, Typography: styles.Typography, CachedData: {}, ProviderAuthHelper: {} } });
mock.module("../../helpers/SoundHelper", { exports: { SoundHelper: {} } });
mock.module("../../helpers/ApiHelper", { exports: { ApiHelper: {} } });
mock.module("../../helpers/OAuthRelay", {
  exports: {
    createRelaySession: () => {},
    exchangeRelaySession: () => {},
    interpretExchangeBody: () => {},
    oauthRelayErrorKey: () => {},
    readOAuthRelayError: () => {},
    usesServerTokenExchange: () => false
  }
});
mock.module("../../interfaces", { exports: { DeviceFlowHelper: function () {} } });
mock.module("../../providers", { exports: { getProvider: () => ({ config: { name: "B1.Church" } }) } });
mock.module("../../components", { exports: { ...await import("../../components/PairingCode") } });

const { default: React } = await import("react");

// Load a fresh copy of each screen with branding.isLocked set to the given value.
let brandingMock: { restore(): void } | null = null;
async function loadScreens(locked: boolean, tag: string) {
  brandingMock?.restore();
  brandingMock = mock.module("../../branding", { exports: { isLocked: locked, lockedProviderId: locked ? "b1church" : null, Branding: { providerIds: [] } } });
  const deviceAuth = await import(`../ProviderDeviceAuthScreen.tsx?${tag}`);
  const formLogin = await import(`../ProviderFormLoginScreen.tsx?${tag}`);
  const oauth = await import(`../ProviderOAuthScreen.tsx?${tag}`);
  return { deviceAuth: deviceAuth.ProviderDeviceAuthScreen, formLogin: formLogin.ProviderFormLoginScreen, oauth: oauth.ProviderOAuthScreen };
}
const unlocked = await loadScreens(false, "unlocked");
const locked = await loadScreens(true, "locked");

function expand(node: any): any {
  if (node == null || typeof node === "boolean") return null;
  if (typeof node === "string" || typeof node === "number") return node;
  if (Array.isArray(node)) return node.map(expand);
  if (typeof node.type === "function") return expand(node.type(node.props));
  if (node.type === React.Fragment) return expand(node.props.children);
  return { type: node.type, props: { ...node.props, children: expand(node.props.children) } };
}
const kids = (n: any): any[] => [n.props.children].flat(Infinity).filter((c) => c != null);
const text = (n: any): string => (typeof n === "string" || typeof n === "number" ? String(n) : n && n.props ? kids(n).map(text).join("") : "");
function find(n: any, pred: (n: any) => boolean): any {
  if (!n || typeof n !== "object" || !n.props) return null;
  if (pred(n)) return n;
  for (const c of kids(n)) {
    const r = find(c, pred);
    if (r) return r;
  }
  return null;
}

type Screen = (props: any) => any;
const cases: { name: string; state: any; pick: (screens: typeof unlocked) => Screen; button: (n: any) => boolean }[] = [
  {
    name: "ProviderDeviceAuthScreen cancel",
    state: { status: "code", deviceAuth: { device_code: "d", user_code: "ABCD-EFGH", verification_uri: "https://b1.church/device", expires_in: 900, interval: 5 } },
    pick: (s) => s.deviceAuth,
    button: (n) => n.props.testID === "provider-device-auth-cancel"
  },
  {
    name: "ProviderFormLoginScreen back",
    state: null,
    pick: (s) => s.formLogin,
    button: (n) => n.type === "TouchableHighlight" && text(n) === "providerFormLogin.cancel"
  },
  {
    name: "ProviderOAuthScreen back",
    state: { status: "awaiting_user", authUrl: "https://b1.church/oauth", expiresIn: 900 },
    pick: (s) => s.oauth,
    button: (n) => n.type === "TouchableHighlight" && text(n) === "providerOAuth.cancel"
  }
];

function press(screen: Screen, state: any, isButton: (n: any) => boolean) {
  mockFlowState = state;
  const navigateTo = mock.fn();
  const sidebarState = mock.fn();
  const tree = expand(screen({ navigateTo, sidebarState, providerId: "b1church" }));
  const button = find(tree, (n) => n.type === "TouchableHighlight" && typeof n.props.onPress === "function" && isButton(n));
  assert.notEqual(button, null, "cancel button not rendered");
  button.props.onPress();
  return { navigateTo, sidebarState };
}
for (const c of cases) {
  describe(c.name, () => {
    it("returns to the providers list on an unlocked app", () => {
      const { navigateTo, sidebarState } = press(c.pick(unlocked), c.state, c.button);
      assert.deepEqual(navigateTo.mock.calls.map((call) => call.arguments), [["providers"]]);
      assert.equal(sidebarState.mock.callCount(), 0);
    });

    it("opens the sidebar on a locked single-provider app", () => {
      const { navigateTo, sidebarState } = press(c.pick(locked), c.state, c.button);
      assert.deepEqual(sidebarState.mock.calls.map((call) => call.arguments), [[true]]);
      assert.equal(navigateTo.mock.callCount(), 0);
    });
  });
}
