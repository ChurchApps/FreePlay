// Render DownloadsScreen as a plain function call with hooks stubbed and a card focused, then check how the
// highlighted card offers delete. A TV remote cannot move onto a focusable nested inside the focused card, so the
// card must point at the hold-OK path, and every delete must go through the same confirmation.
import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";

const entry: any = { downloadKey: "k1", title: "Week 1", description: "Lesson", image: "", messageFiles: [], providerId: "p" };
let mockState: any[] = [];
let call = 0;
const actualReact = (await import("react")).default;
const reactMock = {
  ...actualReact,
  useState: (init: any) => {
    const value = call < mockState.length ? mockState[call] : init;
    call++;
    return [value, () => {}];
  },
  useRef: (init: any) => ({ current: init }),
  useEffect: () => {}
};
mock.module("react", { exports: { ...reactMock, default: reactMock } });
const mockAlert = mock.fn();
mock.module("react-native", {
  exports: {
    Dimensions: { get: () => ({ width: 1920, height: 1080 }), addEventListener: () => ({ remove: () => {} }) },
    Platform: { OS: "android", isTV: true, select: (o: any) => o.android ?? o.default },
    StyleSheet: { create: (s: any) => s, flatten: (s: any) => s },
    Image: "Image",
    View: "View",
    FlatList: "FlatList",
    Text: "Text",
    TouchableHighlight: "TouchableHighlight",
    Pressable: "Pressable",
    BackHandler: { addEventListener: () => ({ remove: () => {} }) },
    Alert: { alert: (...args: any[]) => mockAlert(...args) }
  }
});
mock.module("react-i18next", { exports: { useTranslation: () => ({ t: (key: string) => key }) } });
mock.module("react-native-vector-icons/MaterialIcons", { exports: { default: "Icon" } });
const mockDeleteFiles = mock.fn(async () => 0);
const mockRemoveEntry = mock.fn(async () => {});
const styles = await import("../../helpers/Styles");
mock.module("../../helpers", {
  exports: {
    Styles: styles.Styles,
    Colors: styles.Colors,
    CachedData: {},
    DownloadIndex: { getVerifiedEntries: async () => [], deleteFiles: mockDeleteFiles, removeEntry: mockRemoveEntry },
    StorageManager: { touchEntry: () => {} },
    Utilities: { trackCurriculum: () => {} }
  }
});
mock.module("../../components", { exports: { MenuHeader: "MenuHeader", EmptyState: "EmptyState", SkeletonCard: "SkeletonCard", SectionTutorial: "SectionTutorial" } });

const { DownloadsScreen } = await import("../DownloadsScreen");

function findAll(node: any, pred: (n: any) => boolean, out: any[] = []): any[] {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { node.forEach(n => findAll(n, pred, out)); return out; }
  if (pred(node)) out.push(node);
  findAll(node.props?.children, pred, out);
  return out;
}

function renderFocusedCard() {
  call = 0;
  mockState = [[entry], false, entry.downloadKey];
  const tree: any = (DownloadsScreen as any)({ navigateTo: () => {}, sidebarState: () => {} });
  const list = findAll(tree, n => n.type === "FlatList")[0];
  return list.props.renderItem({ item: entry, index: 0 });
}

const isTouchable = (n: any) => n.type === "TouchableHighlight" || n.type === "Pressable";
const textOf = (n: any) => findAll(n, x => x.type === "Text").map(x => x.props.children).flat().join(" ");

describe("Downloads card delete with a TV remote", () => {
  it("does not hide a second focus target inside the highlighted card", () => {
    const card = renderFocusedCard();
    assert.equal(findAll(card.props.children, isTouchable).length, 0);
  });

  it("tells the viewer to hold OK to delete", () => {
    const card = renderFocusedCard();
    assert.match(textOf(card), /downloads\.holdToDelete/);
  });

  it("asks for confirmation before deleting when the card is held", async () => {
    mockAlert.mock.resetCalls();
    const card = renderFocusedCard();
    card.props.onLongPress();
    assert.equal(mockAlert.mock.callCount(), 1);
    assert.equal(mockDeleteFiles.mock.callCount(), 0);
  });
});

describe("Downloads card delete by touch", () => {
  it("tapping the hint asks for confirmation instead of deleting straight away", () => {
    mockAlert.mock.resetCalls();
    mockDeleteFiles.mock.resetCalls();
    const card = renderFocusedCard();
    const hint = findAll(card.props.children, n => typeof n.props?.onResponderRelease === "function")[0];
    assert.ok(hint);
    hint.props.onResponderRelease();
    assert.equal(mockAlert.mock.callCount(), 1);
    assert.equal(mockDeleteFiles.mock.callCount(), 0);
  });
});
