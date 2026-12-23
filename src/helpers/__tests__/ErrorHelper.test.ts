import { beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import * as Sentry from "@sentry/react-native";
import { callArgs, mocked } from "../../__tests__/assertHelpers";
import { ErrorHelper } from "../ErrorHelper";

const captured = () => callArgs(mocked(Sentry.captureException));

describe("ErrorHelper.reportDownload", () => {
  beforeEach(() => mocked(Sentry.captureException).mock.resetCalls());

  it("reports the host and status, never the file or its token, once per file", () => {
    const url = "https://cdn.example.com/youth/secret.mp4?token=abc";
    ErrorHelper.reportDownload(url, new Error("Download failed with status 403"));
    ErrorHelper.reportDownload(url, new Error("Download failed with status 403"));
    assert.equal(captured().length, 1);
    const [error, context] = captured()[0] as [Error, unknown];
    assert.deepEqual(context, { tags: { area: "download", host: "cdn.example.com", status: "403" } });
    assert.doesNotMatch(error.message + JSON.stringify(context), /secret|token|abc/);
  });

  it("stays quiet when the TV is just offline", () => {
    ErrorHelper.reportDownload("https://a.com/1.mp4", new Error("Unable to resolve host \"a.com\""));
    ErrorHelper.reportDownload("https://a.com/2.mp4", new Error("Network request failed"));
    assert.equal(captured().length, 0);
  });
});
