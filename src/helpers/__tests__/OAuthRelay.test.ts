import { beforeEach, describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import { type AnyFn, assertCalledWith, assertObjectContains, clearCalls } from "../../__tests__/assertHelpers";

const ApiHelper = { post: mock.fn<AnyFn>(), get: mock.fn<AnyFn>(), getAnonymous: mock.fn<AnyFn>() };
mock.module("../ApiHelper", { exports: { ApiHelper } });

const { createRelaySession, exchangeRelaySession, interpretExchangeBody, oauthRelayErrorKey, readOAuthRelayError, refreshRelayToken, toStoredAuth, usesServerTokenExchange } = await import("../OAuthRelay");

const post = ApiHelper.post;

beforeEach(() => { clearCalls(ApiHelper); });

describe("usesServerTokenExchange", () => {
  it("is only OneDrive and Google Drive", () => {
    assert.equal(usesServerTokenExchange("onedrive"), true);
    assert.equal(usesServerTokenExchange("googledrive"), true);
    assert.equal(usesServerTokenExchange("gocurriculum"), false);
    assert.equal(usesServerTokenExchange("dropbox"), false);
  });
});

describe("toStoredAuth", () => {
  it("stores token fields and drops exchange status", () => {
    const auth = toStoredAuth({
      status: "completed",
      access_token: "a",
      refresh_token: "r",
      token_type: "Bearer",
      expires_in: 3600,
      scope: "Files.Read.All",
      created_at: 1710000000
    });
    assert.deepEqual(auth, {
      access_token: "a",
      refresh_token: "r",
      token_type: "Bearer",
      expires_in: 3600,
      scope: "Files.Read.All",
      created_at: 1710000000
    });
  });

  it("keeps the previous refresh token when the provider does not rotate it", () => {
    assert.equal(toStoredAuth({ access_token: "a", created_at: 5, expires_in: 10 }, "previous")?.refresh_token, "previous");
  });

  it("returns null without an access token", () => {
    assert.equal(toStoredAuth({ status: "pending", expiresIn: 10 }), null);
  });
});

describe("interpretExchangeBody", () => {
  it("treats a pending poll as not ready", () => {
    assert.deepEqual(interpretExchangeBody({ status: "pending", expiresIn: 842 }), { kind: "pending", expiresIn: 842 });
  });

  it("returns tokens once the exchange completes", () => {
    const outcome = interpretExchangeBody({ status: "completed", access_token: "a", refresh_token: "r", created_at: 5, expires_in: 3600 });
    assert.equal(outcome.kind, "tokens");
    if (outcome.kind === "tokens") assert.equal(outcome.auth.access_token, "a");
  });
});

describe("oauth errors", () => {
  function apiError(status: number, error: string, error_description: string) {
    const err = new Error("Request failed");
    (err as any).originalError = { response: { status, data: { error, error_description } } };
    return err;
  }

  it("reads the relay error body off the ApiHelper wrapper", () => {
    assert.deepEqual(readOAuthRelayError(apiError(400, "invalid_grant", "verifier does not match")), {
      status: 400,
      error: "invalid_grant",
      error_description: "verifier does not match"
    });
  });

  it("maps documented error codes to connect-screen messages", () => {
    assert.equal(oauthRelayErrorKey(apiError(400, "invalid_request", "x")), "providerOAuth.invalidRequest");
    assert.equal(oauthRelayErrorKey(apiError(400, "invalid_grant", "x")), "providerOAuth.invalidGrant");
    assert.equal(oauthRelayErrorKey(apiError(400, "unsupported_provider", "x")), "providerOAuth.unsupportedProvider");
    assert.equal(oauthRelayErrorKey(apiError(404, "not_found", "x")), "providerOAuth.sessionExpired");
    assert.equal(oauthRelayErrorKey(apiError(500, "server_error", "x")), "providerOAuth.serverError");
    assert.equal(oauthRelayErrorKey(new Error("network")), null);
  });
});

describe("relay requests", () => {
  it("sends the PKCE challenge when the provider exchanges on the server", async () => {
    post.mock.mockImplementation(async () => ({ sessionCode: "ABCD2345" }));
    await createRelaySession("onedrive", "challenge");
    assertCalledWith(post, "/oauth/relay/sessions", { provider: "onedrive", codeChallenge: "challenge" }, "RelayApi");
  });

  it("omits the challenge for on-device providers", async () => {
    post.mock.mockImplementation(async () => ({}));
    await createRelaySession("dropbox");
    assertCalledWith(post, "/oauth/relay/sessions", { provider: "dropbox" }, "RelayApi");
  });

  it("posts only the verifier to the exchange endpoint", async () => {
    post.mock.mockImplementation(async () => ({ status: "pending", expiresIn: 100 }));
    await exchangeRelaySession("ABCD2345", "verifier-value");
    assertCalledWith(post, "/oauth/relay/sessions/ABCD2345/exchange", { codeVerifier: "verifier-value" }, "RelayApi");
    assert.ok(!Object.hasOwn(post.mock.calls[0].arguments[1], "code"));
    assert.equal(ApiHelper.getAnonymous.mock.callCount(), 0);
    assert.equal(ApiHelper.get.mock.callCount(), 0);
  });

  it("refreshes with the provider and refresh token and stores the rotated token", async () => {
    post.mock.mockImplementation(async () => ({
      access_token: "new",
      refresh_token: "rotated",
      token_type: "Bearer",
      expires_in: 3600,
      scope: "Files.Read.All",
      created_at: 1710000000
    }));
    const auth = await refreshRelayToken("googledrive", "old");
    assertCalledWith(post, "/oauth/relay/refresh", { provider: "googledrive", refreshToken: "old" }, "RelayApi");
    assertObjectContains(auth, { access_token: "new", refresh_token: "rotated", created_at: 1710000000 });
  });
});
