import { after, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import RNFS from "react-native-fs";
import { getProvider } from "@churchapps/content-providers";
import { assertCalledWith, assertCalledWithMatching, callArgs, clearCalls, mocked, queueOnce } from "../../__tests__/assertHelpers";
import { CachedData } from "../CachedData";

describe("CachedData.getFilePath", () => {
  it("maps a URL to the cache path, dropping the query string", () => {
    assert.equal(CachedData.getFilePath("https://content.lessons.church/files/abc/video.mp4?token=1"), "/cache/files/abc/video.mp4");
  });

  it("returns empty string for empty url", () => {
    assert.equal(CachedData.getFilePath(""), "");
  });

  it("appends .mp4 to extensionless externalVideos URLs", () => {
    assert.equal(CachedData.getFilePath("https://api.lessons.church/externalVideos/download/9DgTnt_fXPu"), "/cache/externalVideos/download/9DgTnt_fXPu.mp4");
  });

  it("does not double-append .mp4 when externalVideos URL already has an extension", () => {
    assert.equal(CachedData.getFilePath("https://api.lessons.church/externalVideos/download/clip.mp4"), "/cache/externalVideos/download/clip.mp4");
  });

  it("gives each Google Drive file its own cache file", () => {
    assert.equal(CachedData.getFilePath("https://drive.google.com/uc?id=vid1&export=download", "video"), "/cache/drive/vid1.mp4");
    assert.equal(CachedData.getFilePath("https://drive.google.com/uc?id=aud1&export=download", "audio"), "/cache/drive/aud1.mp3");
    assert.equal(CachedData.getFilePath("https://drive.google.com/uc?id=img1&export=download", "image"), "/cache/drive/img1.jpg");
  });
});

describe("CachedData FreeShow images", () => {
  beforeEach(() => clearCalls(RNFS, getProvider));
  const url = (path: string) => `http://10.0.0.5:5506/?action=get_thumbnail&data=${encodeURIComponent(JSON.stringify({ path }))}`;

  it("gives each FreeShow image its own cache file with the source extension", () => {
    const a = CachedData.getFilePath(url("C:\\Media\\a.jpg"));
    const b = CachedData.getFilePath(url("C:\\Media\\b.jpg"));
    assert.match(a, /^\/cache\/freeshow\/\w+\.jpg$/);
    assert.notEqual(a, b);
    assert.equal(CachedData.needsRemoteSource(url("x.png")), true);
  });

  it("writes the data URL payload to disk instead of downloading the JSON", async () => {
    global.fetch = mock.fn(async () => ({ ok: true, status: 200, json: async () => ({ action: "get_thumbnail", data: "data:image/png;base64,QUJD" }) })) as unknown as typeof fetch;
    await CachedData.load({ url: url("C:\\Media\\a.png") } as any);
    assert.ok(callArgs(mocked(RNFS.writeFile)).some(a => a.length === 3 && typeof a[0] === "string" && /\.png\.part$/.test(a[0]) && a[1] === "QUJD" && a[2] === "base64"));
    assert.equal(mocked(RNFS.downloadFile).mock.callCount(), 0);
  });
});

describe("CachedData.clearFocusMemory", () => {
  beforeEach(() => {
    CachedData.lastFocusedIndex = { browse: 1, browse_sub: 2, browser: 3, downloads: 4 };
  });

  it("clears everything with no arg", () => {
    CachedData.clearFocusMemory();
    assert.deepEqual(CachedData.lastFocusedIndex, {});
  });

  it("clears exact key and prefixed children only", () => {
    CachedData.clearFocusMemory("browse");
    assert.deepEqual(CachedData.lastFocusedIndex, { browser: 3, downloads: 4 });
  });
});

// A saved index past the end made the lesson list scroll beyond its content and crash on Android.
describe("CachedData.savedFocusIndex", () => {
  beforeEach(() => {
    CachedData.lastFocusedIndex = { lessons: 13, programs: 2 };
  });

  it("returns the saved index while it still fits the list", () => {
    assert.equal(CachedData.savedFocusIndex("programs", 3), 2);
  });

  it("ignores a saved index that is past the end of a shorter list", () => {
    assert.equal(CachedData.savedFocusIndex("lessons", 9), undefined);
    assert.equal(CachedData.savedFocusIndex("programs", 2), undefined);
  });

  it("returns undefined when nothing was saved", () => {
    assert.equal(CachedData.savedFocusIndex("other", 5), undefined);
  });
});

describe("CachedData async storage", () => {
  beforeEach(() => clearCalls(RNFS, getProvider));

  it("round-trips objects through JSON", async () => {
    await CachedData.setAsyncStorage("k", { a: 1 });
    assert.deepEqual(await CachedData.getAsyncStorage("k"), { a: 1 });
  });

  it("returns null for missing keys", async () => {
    assert.equal(await CachedData.getAsyncStorage("nope"), null);
  });

  it("returns null on corrupt JSON instead of throwing", async () => {
    await AsyncStorage.setItem("bad", "{not json");
    assert.equal(await CachedData.getAsyncStorage("bad"), null);
  });

  it("loads and persists the showSlideTitles setting with a default fallback", async () => {
    await AsyncStorage.removeItem("showSlideTitles");
    assert.equal(await CachedData.loadShowSlideTitles(false), false);
    assert.equal(await CachedData.loadShowSlideTitles(true), true);
    await CachedData.setShowSlideTitles(true);
    assert.equal(CachedData.showSlideTitles, true);
    CachedData.showSlideTitles = false;
    assert.equal(await CachedData.loadShowSlideTitles(false), true);
  });
});

describe("CachedData.prefetch", () => {
  beforeEach(() => clearCalls(RNFS, getProvider));

  it("skips empty-URL files but still counts them", async () => {
    const progress: number[][] = [];
    await CachedData.prefetch(
      [{ url: "" }, { url: "https://a.com/x/y/f.mp4" }] as any,
      (c, t) => progress.push([c, t])
    );
    assert.equal(mocked(RNFS.downloadFile).mock.callCount(), 1);
    assert.deepEqual(progress, [[0, 2], [1, 2], [2, 2]]);
  });

  it("continues past a failed download", async () => {
    const failed = { promise: Promise.resolve({ statusCode: 500 }) };
    const ok = { promise: Promise.resolve({ statusCode: 200 }) };
    queueOnce(mocked(RNFS.downloadFile), () => failed, () => ok);
    const progress: number[][] = [];
    const result = await CachedData.prefetch(
      [{ url: "https://a.com/x/y/bad.mp4" }, { url: "https://a.com/x/y/good.mp4" }] as any,
      (c, t) => progress.push([c, t])
    );
    assert.deepEqual(result.map(f => f.url), ["https://a.com/x/y/bad.mp4"]);
    assert.deepEqual([...CachedData.notDownloaded], ["https://a.com/x/y/bad.mp4"]);
    assert.deepEqual(progress[progress.length - 1], [2, 2]);
    assert.equal(mocked(RNFS.downloadFile).mock.callCount(), 2);
  });

  it("downloads a private Google Drive file with the OAuth token", async () => {
    await AsyncStorage.setItem("provider_auth_googledrive", JSON.stringify({
      access_token: "tok",
      refresh_token: "rt",
      token_type: "Bearer",
      created_at: 0,
      expires_in: 3600,
      scope: ""
    }));
    await CachedData.prefetch(
      [{ url: "https://drive.google.com/uc?id=vid1&export=download", fileType: "video" }] as any,
      () => {}
    );
    assertCalledWithMatching(mocked(RNFS.downloadFile), {
      fromUrl: "https://www.googleapis.com/drive/v3/files/vid1?alt=media&supportsAllDrives=true",
      headers: { Authorization: "Bearer tok" },
      toFile: "/cache/drive/vid1.mp4.part"
    });
  });

  it("downloads a OneDrive file from its freshly resolved pre-signed url", async () => {
    await AsyncStorage.setItem("provider_auth_onedrive", JSON.stringify({
      access_token: "tok",
      refresh_token: "rt",
      token_type: "Bearer",
      created_at: Math.floor(Date.now() / 1000),
      expires_in: 3600,
      scope: ""
    }));
    const onedrive = { id: "onedrive", config: {} };
    queueOnce(mocked(getProvider), () => onedrive);
    const realFetch = global.fetch;
    global.fetch = mock.fn(async () => ({ ok: true, json: async () => ({ "@microsoft.graph.downloadUrl": "https://dl.example/abc" }) })) as any;
    try {
      await CachedData.prefetch(
        [{ url: "https://graph.microsoft.com/v1.0/me/drive/items/A!1/content", fileType: "video" }] as any,
        () => {}
      );
      assertCalledWith(mocked(global.fetch), "https://graph.microsoft.com/v1.0/me/drive/items/A!1", { headers: { Authorization: "Bearer tok" } });
      assertCalledWithMatching(mocked(RNFS.downloadFile), {
        fromUrl: "https://dl.example/abc",
        headers: undefined,
        toFile: "/cache/onedrive/A!1.mp4.part"
      });
    } finally {
      global.fetch = realFetch;
    }
  });

  it("skips downloading files already on disk", async () => {
    queueOnce(mocked(RNFS.exists), async () => true);
    await CachedData.prefetch([{ url: "https://a.com/x/y/f.mp4" }] as any, () => {});
    assert.equal(mocked(RNFS.downloadFile).mock.callCount(), 0);
  });
});

// Lessons.church keeps a file's address when it is replaced, so the TV went on playing the first copy.
describe("CachedData replaced files", () => {
  const disk = new Set<string>();
  const link = (dt: number) => ({ url: `https://content.lessons.church/files/a/intro.mp4?dt=${dt}` }) as any;
  const downloads = () => mocked(RNFS.downloadFile).mock.callCount();

  beforeEach(async () => {
    clearCalls(RNFS, getProvider);
    disk.clear();
    CachedData.currentScreen = "";
    await AsyncStorage.removeItem("fileVersions");
    await CachedData.loadFileVersions();
    mocked(RNFS.exists).mock.mockImplementation(async (p: string) => disk.has(p));
    mocked(RNFS.moveFile).mock.mockImplementation(async (_from: string, to: string) => { disk.add(to); });
    mocked(RNFS.unlink).mock.mockImplementation(async (p: string) => { disk.delete(p); });
  });
  after(() => {
    mocked(RNFS.exists).mock.mockImplementation(async () => false);
    mocked(RNFS.moveFile).mock.mockImplementation(async () => {});
    mocked(RNFS.unlink).mock.mockImplementation(async () => {});
  });

  it("treats a file from before versions were kept as current", async () => {
    disk.add("/cache/files/a/intro.mp4");
    await CachedData.load(link(100));
    assert.equal(downloads(), 0);
  });

  it("downloads the new copy, plays it and removes the old one", async () => {
    await CachedData.load(link(100));
    assert.equal(await CachedData.allFilesCached([link(200)]), false);
    await CachedData.load(link(200));
    assert.equal(downloads(), 2);
    assert.equal(CachedData.getFilePath(link(200).url), "/cache/files/a/intro-v200.mp4");
    assert.deepEqual([...disk], ["/cache/files/a/intro-v200.mp4"]);
    await CachedData.loadFileVersions();
    assert.equal(CachedData.getFilePath(link(200).url), "/cache/files/a/intro-v200.mp4");
    await CachedData.load(link(100));
    assert.equal(downloads(), 2);
  });

  it("keeps the old copy when the new one fails to download", async () => {
    await CachedData.load(link(100));
    queueOnce(mocked(RNFS.downloadFile), () => ({ promise: Promise.resolve({ statusCode: 500 }) }));
    assert.deepEqual(await CachedData.prefetch([link(200)], () => {}), []);
    assert.equal(CachedData.getFilePath(link(200).url), "/cache/files/a/intro.mp4");
    assert.deepEqual([...disk], ["/cache/files/a/intro.mp4"]);
  });

  it("leaves the old copy on disk while the player is open", async () => {
    await CachedData.load(link(100));
    CachedData.currentScreen = "player";
    await CachedData.load(link(200));
    assert.equal(disk.has("/cache/files/a/intro.mp4"), true);
    await CachedData.loadFileVersions();
    assert.deepEqual([...disk], ["/cache/files/a/intro-v200.mp4"]);
  });

  it("ignores query strings on other hosts", async () => {
    assert.equal(CachedData.fileVersion("https://cdn.example.com/a.mp4?dt=5"), "");
    assert.equal(CachedData.fileVersion("https://content.churchapps.org/a.mp4?x=1&dt=5"), "5");
  });
});

describe("CachedData.allFilesCached", () => {
  beforeEach(() => clearCalls(RNFS, getProvider));

  it("true when all files exist (empty urls ignored)", async () => {
    mocked(RNFS.exists).mock.mockImplementation(async () => true);
    assert.equal(await CachedData.allFilesCached([{ url: "" }, { url: "https://a.com/x/y/f.mp4" }] as any), true);
  });

  it("false when any file is missing", async () => {
    mocked(RNFS.exists).mock.mockImplementation(async () => false);
    assert.equal(await CachedData.allFilesCached([{ url: "https://a.com/x/y/f.mp4" }] as any), false);
  });
});

describe("CachedData.load partial downloads (#1311)", () => {
  beforeEach(() => clearCalls(RNFS, getProvider));

  it("downloads to a .part file and only moves it into place after a 200", async () => {
    await CachedData.load({ url: "https://a.com/x/y/slide.jpg" } as any);
    assertCalledWithMatching(mocked(RNFS.downloadFile), { toFile: "/cache/x/y/slide.jpg.part" });
    assertCalledWith(mocked(RNFS.moveFile), "/cache/x/y/slide.jpg.part", "/cache/x/y/slide.jpg");
  });

  it("leaves no file at the final path when the download fails", async () => {
    const failed = { promise: Promise.resolve({ statusCode: 500 }) };
    queueOnce(mocked(RNFS.downloadFile), () => failed);
    await assert.rejects(CachedData.load({ url: "https://a.com/x/y/slide.jpg" } as any));
    assert.equal(mocked(RNFS.moveFile).mock.callCount(), 0);
    assertCalledWith(mocked(RNFS.unlink), "/cache/x/y/slide.jpg.part");
  });

  it("a second load of a file still downloading waits for the first instead of starting another", async () => {
    let finish: (v: { statusCode: number }) => void = () => {};
    const pending = { promise: new Promise(r => { finish = r; }) };
    queueOnce(mocked(RNFS.downloadFile), () => pending);
    const file = { url: "https://a.com/x/y/title.jpg" } as any;
    const first = CachedData.load(file);
    await new Promise(r => setImmediate(r));
    let secondDone = false;
    const second = CachedData.load(file).then(() => { secondDone = true; });
    await new Promise(r => setImmediate(r));
    assert.equal(secondDone, false);
    finish({ statusCode: 200 });
    await Promise.all([first, second]);
    assert.equal(mocked(RNFS.downloadFile).mock.callCount(), 1);
  });
});
