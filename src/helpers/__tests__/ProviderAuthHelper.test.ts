import { after, beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getProvider } from "@churchapps/content-providers";
import { type AnyFn, assertCalledWith, assertObjectContains, clearCalls, mocked, objectContains } from "../../__tests__/assertHelpers";

const ApiHelper = { post: mock.fn<AnyFn>() };
mock.module("../ApiHelper", { exports: { ApiHelper } });

const { ProviderAuthHelper, authIsExpired } = await import("../ProviderAuthHelper");

const realFetch = global.fetch;
const fetchMock = mock.fn<AnyFn>();
const returnProvider = (provider: unknown) => mocked(getProvider).mock.mockImplementation(() => provider);

// The token endpoint answers with `auth`, or a network failure when null.
function mockDeviceRefresh(auth: any) {
  fetchMock.mock.mockImplementation(async () => {
    if (!auth) throw new Error("Network request failed");
    return { ok: true, status: 200, statusText: "", json: async () => auth };
  });
}

const nowSec = () => Math.floor(Date.now() / 1000);

function liveAuth(extra: Record<string, unknown> = {}) {
  return {
    access_token: "tok",
    refresh_token: "rt",
    token_type: "Bearer",
    created_at: nowSec(),
    expires_in: 3600,
    scope: "",
    ...extra
  } as any;
}

function expiredAuth(extra: Record<string, unknown> = {}) {
  return liveAuth({ created_at: nowSec() - 100, expires_in: 10, ...extra });
}

beforeEach(async () => {
  clearCalls(ApiHelper, fetchMock, getProvider);
  await AsyncStorage.clear();
  global.fetch = fetchMock as any;
  mockDeviceRefresh(null);
});

after(() => { global.fetch = realFetch; });

describe("authIsExpired", () => {
  it("treats a freshly issued 10s token as valid", () => {
    const now = Date.now();
    assert.equal(authIsExpired({ created_at: Math.floor(now / 1000), expires_in: 10 } as any, now), false);
  });

  it("treats a 10s token as expired after its lifetime", () => {
    const now = Date.now();
    assert.equal(authIsExpired({ created_at: Math.floor(now / 1000) - 11, expires_in: 10 } as any, now), true);
  });
});

describe("auth CRUD", () => {
  it("round-trips auth data per provider", async () => {
    const auth = liveAuth();
    await ProviderAuthHelper.setAuth("p1", auth);
    assert.deepEqual(await ProviderAuthHelper.getAuth("p1"), auth);
    assert.equal(await ProviderAuthHelper.getAuth("p2"), null);
  });

  it("clearAuth removes stored auth", async () => {
    await ProviderAuthHelper.setAuth("p1", liveAuth());
    await ProviderAuthHelper.clearAuth("p1");
    assert.equal(await ProviderAuthHelper.getAuth("p1"), null);
  });

  it("getAuth returns null on corrupt data", async () => {
    await AsyncStorage.setItem("provider_auth_p1", "{bad");
    assert.equal(await ProviderAuthHelper.getAuth("p1"), null);
  });
});

describe("connection state", () => {
  it("persists per-provider connection flags", async () => {
    await ProviderAuthHelper.setConnectionState("p1", true);
    await ProviderAuthHelper.setConnectionState("p2", false);
    assert.deepEqual(await ProviderAuthHelper.getConnectionStates(), { p1: true, p2: false });
  });
});

describe("isConnected", () => {
  it("false for unknown provider", async () => {
    returnProvider(null);
    assert.equal(await ProviderAuthHelper.isConnected("nope"), false);
  });

  it("false when explicitly disconnected", async () => {
    returnProvider({ requiresAuth: true });
    await ProviderAuthHelper.setConnectionState("p1", false);
    assert.equal(await ProviderAuthHelper.isConnected("p1"), false);
  });

  it("no-auth provider follows explicit connection flag", async () => {
    returnProvider({ requiresAuth: false });
    assert.equal(await ProviderAuthHelper.isConnected("p1"), false);
    await ProviderAuthHelper.setConnectionState("p1", true);
    assert.equal(await ProviderAuthHelper.isConnected("p1"), true);
  });

  it("auth provider marked connected requires stored auth", async () => {
    returnProvider({ requiresAuth: true, config: {} });
    await ProviderAuthHelper.setConnectionState("p1", true);
    assert.equal(await ProviderAuthHelper.isConnected("p1"), false);
    await ProviderAuthHelper.setAuth("p1", liveAuth());
    assert.equal(await ProviderAuthHelper.isConnected("p1"), true);
  });

  it("refreshes an expired token with no connection flag instead of treating it as disconnected", async () => {
    returnProvider({ requiresAuth: true, config: {} });
    const next = liveAuth({ access_token: "new" });
    await ProviderAuthHelper.setAuth("p1", expiredAuth());
    mockDeviceRefresh(next);
    assert.equal(await ProviderAuthHelper.isConnected("p1"), true);
    assert.ok(fetchMock.mock.callCount() > 0);
  });

  it("expired token, no connection flag, failed refresh is disconnected", async () => {
    returnProvider({ requiresAuth: true, config: {} });
    await ProviderAuthHelper.setAuth("p1", expiredAuth());
    mockDeviceRefresh(null);
    assert.equal(await ProviderAuthHelper.isConnected("p1"), false);
  });
});

describe("refreshIfNeeded", () => {
  it("returns null when provider or auth is missing", async () => {
    returnProvider(null);
    assert.equal(await ProviderAuthHelper.refreshIfNeeded("p1"), null);
    returnProvider({ config: {} });
    assert.equal(await ProviderAuthHelper.refreshIfNeeded("p1"), null);
  });

  it("returns stored auth while still valid", async () => {
    returnProvider({ config: {} });
    const auth = liveAuth();
    await ProviderAuthHelper.setAuth("p1", auth);
    assert.deepEqual(await ProviderAuthHelper.refreshIfNeeded("p1"), auth);
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it("refreshes an expired token and persists the new auth", async () => {
    const newAuth = liveAuth({ access_token: "new" });
    returnProvider({ config: {} });
    await ProviderAuthHelper.setAuth("p1", expiredAuth());
    mockDeviceRefresh(newAuth);
    assert.deepEqual(await ProviderAuthHelper.refreshIfNeeded("p1"), newAuth);
    assert.deepEqual(await ProviderAuthHelper.getAuth("p1"), newAuth);
  });

  it("returns null when refresh fails", async () => {
    returnProvider({ config: {} });
    await ProviderAuthHelper.setAuth("p1", expiredAuth());
    mockDeviceRefresh(null);
    assert.equal(await ProviderAuthHelper.refreshIfNeeded("p1"), null);
  });

  it("only hits the network once when two refreshes race", async () => {
    returnProvider({ config: {} });
    await ProviderAuthHelper.setAuth("p1", expiredAuth());
    let resolveRefresh: (v: any) => void = () => {};
    const pending = new Promise((resolve) => { resolveRefresh = resolve; });
    fetchMock.mock.mockImplementation(() => pending);
    const a = ProviderAuthHelper.refreshIfNeeded("p1");
    const b = ProviderAuthHelper.refreshIfNeeded("p1");
    const next = liveAuth({ access_token: "new" });
    resolveRefresh({ ok: true, status: 200, statusText: "", json: async () => next });
    assert.deepEqual(await a, next);
    assert.deepEqual(await b, next);
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  it("leaves a live OneDrive token on the device", async () => {
    returnProvider({ config: {} });
    const auth = liveAuth();
    await ProviderAuthHelper.setAuth("onedrive", auth);
    assert.deepEqual(await ProviderAuthHelper.refreshIfNeeded("onedrive"), auth);
    assert.equal(ApiHelper.post.mock.callCount(), 0);
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it("refreshes OneDrive and Google Drive through the relay and stores the rotated refresh token", async () => {
    returnProvider({ config: { clientId: "cid", clientSecret: "secret" } });
    ApiHelper.post.mock.mockImplementation(async () => ({
      access_token: "new",
      refresh_token: "rotated",
      token_type: "Bearer",
      expires_in: 3600,
      scope: "Files.Read.All offline_access",
      created_at: 1710000000
    }));
    for (const providerId of ["onedrive", "googledrive"]) {
      await ProviderAuthHelper.setAuth(providerId, expiredAuth());
      const stored = await ProviderAuthHelper.refreshIfNeeded(providerId);
      assertObjectContains(stored, { access_token: "new", refresh_token: "rotated", created_at: 1710000000 });
      assert.deepEqual(await ProviderAuthHelper.getAuth(providerId), stored);
    }
    assertCalledWith(ApiHelper.post, "/oauth/relay/refresh", { provider: "onedrive", refreshToken: "rt" }, "RelayApi");
    assertCalledWith(ApiHelper.post, "/oauth/relay/refresh", { provider: "googledrive", refreshToken: "rt" }, "RelayApi");
    assert.equal(fetchMock.mock.callCount(), 0);
  });

  it("refreshes Dropbox and Go Curriculum on the device", async () => {
    returnProvider({ config: {} });
    const newAuth = liveAuth({ access_token: "device" });
    mockDeviceRefresh(newAuth);
    for (const providerId of ["dropbox", "gocurriculum"]) {
      await ProviderAuthHelper.setAuth(providerId, expiredAuth());
      assert.deepEqual(await ProviderAuthHelper.refreshIfNeeded(providerId), newAuth);
    }
    assert.equal(ApiHelper.post.mock.callCount(), 0);
    assert.equal(fetchMock.mock.callCount(), 2);
  });

  it("keeps the stored token when the relay rejects the refresh", async () => {
    returnProvider({ config: {} });
    const auth = expiredAuth();
    await ProviderAuthHelper.setAuth("onedrive", auth);
    const error = new Error("Request failed with status code 400");
    (error as any).originalError = { response: { status: 400, data: { error: "invalid_grant", error_description: "provider rejected the refresh" } } };
    ApiHelper.post.mock.mockImplementation(async () => { throw error; });
    const spy = mock.method(console, "error", () => {});
    assert.equal(await ProviderAuthHelper.refreshIfNeeded("onedrive"), null);
    assert.deepEqual(await ProviderAuthHelper.getAuth("onedrive"), auth);
    assertCalledWith(spy, "Token refresh failed for onedrive:", "invalid_grant", "provider rejected the refresh");
    spy.mock.restore();
  });
});

describe("a refused B1 renewal", () => {
  const b1 = { requiresAuth: true, config: { clientId: "nsowldn58dk", oauthBase: "https://api.churchapps.org/membership/oauth", tokenEncoding: "json" } };
  function respond(status: number, body: any) {
    fetchMock.mock.mockImplementation(async () => ({ ok: status < 400, status, statusText: "", json: async () => body }));
  }

  it("drops the dead pairing when the server refuses the refresh token", async () => {
    returnProvider(b1);
    await ProviderAuthHelper.setAuth("b1church", expiredAuth());
    await ProviderAuthHelper.setConnectionState("b1church", true);
    respond(400, { error: "invalid_client" });
    const spy = mock.method(console, "warn", () => {});
    assert.equal(await ProviderAuthHelper.refreshIfNeeded("b1church"), null);
    assert.equal(await ProviderAuthHelper.getAuth("b1church"), null);
    assert.equal(await ProviderAuthHelper.isConnected("b1church"), false);
    spy.mock.restore();
  });

  it("keeps the pairing when the refresh fails for a network reason", async () => {
    returnProvider(b1);
    const auth = expiredAuth();
    await ProviderAuthHelper.setAuth("b1church", auth);
    await ProviderAuthHelper.setConnectionState("b1church", true);
    mockDeviceRefresh(null);
    assert.equal(await ProviderAuthHelper.refreshIfNeeded("b1church"), null);
    assert.deepEqual(await ProviderAuthHelper.getAuth("b1church"), auth);
    assert.equal(await ProviderAuthHelper.isConnected("b1church"), true);
  });

  it("stores the renewed token the server returns", async () => {
    returnProvider(b1);
    await ProviderAuthHelper.setAuth("b1church", expiredAuth({ planTypeId: "pt1" }));
    respond(200, { access_token: "new", refresh_token: "rotated", token_type: "Bearer", expires_in: 604800 });
    const next = await ProviderAuthHelper.refreshIfNeeded("b1church");
    assertObjectContains(next, { access_token: "new", refresh_token: "rotated", planTypeId: "pt1" });
    assert.ok(fetchMock.mock.calls.some(({ arguments: a }) => a.length === 2 && a[0] === "https://api.churchapps.org/membership/oauth/token" && objectContains(a[1], {
      method: "POST",
      body: JSON.stringify({ grant_type: "refresh_token", refresh_token: "rt", client_id: "nsowldn58dk" })
    })));
  });
});
